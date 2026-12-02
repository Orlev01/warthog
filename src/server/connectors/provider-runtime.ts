import { createHash, randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import { withTransaction, type Db } from "../db/index";
import { encrypt, decrypt } from "../crypto/envelope";
import {
  createConnection,
  getConnectionCredentials,
  getConnectionById,
  listConnectionsForUser,
  updateConnectionCredentials,
  updateConnectionStatus,
  type Connection,
} from "../db/connections";
import { createRedactingRecorder } from "../mcp/recorder";
import type { ConnectorToolDeclaration } from "../mcp/tools/registry";
import type { Session } from "../auth/session";
import type { Clock } from "../seams/clock";
import type { CatalogueIndex } from "./catalogue";
import { HttpError, parseParams } from "../http/validate";
import { cleanShortText } from "../../domain/content/untrusted";
import { carriesCardData } from "../../domain/content/card-data";
import type { CatalogueEntry } from "../../domain/catalogue/schema";
import type { Tool } from "@modelcontextprotocol/client";

// A provider's own tool description reaches the agent before any approval, so it is
// cleaned of hidden characters and capped (read-side protection). The schema cap matches
// discovery's own per-tool limit, so a provider's schema is never cut off mid-way (a
// checkout update must resend the whole document).
const MAX_PROVIDER_DESCRIPTION = 2000;
const MAX_PROVIDER_SCHEMA = 32_000;
import {
  callProviderTool,
  createGuardedMcpFetch,
  startProviderAuthorization,
  finishProviderAuthorization,
  discoverProviderTools,
  type ProviderState,
} from "./provider-client";

export interface ProviderFlow {
  connectorId: string;
  accountLabel: string;
  codeVerifier: string;
  providerState: ProviderState;
  reconnectId?: string;
}
const hash = (state: string) =>
  createHash("sha256").update(state).digest("hex");
const FLOW_TABLE = "provider_mcp_flows";
export const providerArgumentsSchema = z
  .object({
    arguments: z.record(z.string(), z.unknown()).default({}),
    reason: z.string().max(2000).optional(),
  })
  .refine(
    (v) => Buffer.byteLength(JSON.stringify(v)) <= 64_000,
    "Provider arguments are too large",
  )
  // Card details never pass through Warthog to a provider (a checkout schema can ask for
  // them); refused here, before any approval could hold them, and recorded as rejected.
  .refine(
    (v) => !carriesCardData(v.arguments),
    "Card details can't be sent to a service through Warthog. To pay, open the shop's own checkout page and use a card released in Warthog.",
  );

// The catalogue's allowlist, when the entry has one, is the only set of provider tools
// Warthog offers or calls (provider-mcp-client ADR amendment, 2 December 2026).
function offered(entry: CatalogueEntry, tool: string): boolean {
  const allowed = entry.provider_mcp?.tools;
  return !allowed || allowed.includes(tool);
}

// A provider tool is a read only when Warthog's catalogue declares it one AND the provider
// itself marks it read-only and not destructive (brief: "reads only when the provider
// itself marks it read-only"). Everything else counts as a change and always asks first.
export function isDeclaredRead(entry: CatalogueEntry, tool: Pick<Tool, "name" | "annotations">): boolean {
  return (
    entry.provider_mcp?.reads?.includes(tool.name) === true &&
    tool.annotations?.readOnlyHint === true &&
    tool.annotations?.destructiveHint !== true
  );
}

const withoutSignIn = (entry: CatalogueEntry) => entry.provider_mcp?.sign_in === "none";

export function createProviderRuntime(deps: {
  db: Db;
  catalogue: CatalogueIndex;
  clock: Clock;
  publicBaseUrl: string;
  dekFor: (userId: string) => Promise<Uint8Array>;
  fetch?: typeof fetch;
}) {
  const { db, clock, publicBaseUrl } = deps;
  const request = deps.fetch ?? createGuardedMcpFetch();
  function entryFor(id: string) {
    const entry = deps.catalogue.get(id);
    if (!entry || entry.auth_kind !== "provider_mcp")
      throw new HttpError(400, "Unknown provider MCP service.");
    return entry;
  }
  const settings = (id: string) => {
    const entry = entryFor(id);
    return {
      serverUrl: entry.base_url,
      publicBaseUrl,
      ...(entry.provider_mcp?.protocol ? { protocol: entry.provider_mcp.protocol } : {}),
      ...(withoutSignIn(entry) ? { anonymous: true } : {}),
    };
  };
  // Store a connection's provider state (new, or in place for a reconnect) and record it.
  async function saveConnection(
    tx: Db,
    input: {
      userId: string;
      entry: CatalogueEntry;
      dek: Uint8Array;
      accountLabel: string;
      state: ProviderState;
      reconnectId?: string;
    },
  ): Promise<Connection> {
    let connection: Connection;
    const credentials = { providerMcp: input.state };
    if (input.reconnectId) {
      await tx.query(
        "SELECT id FROM connections WHERE user_id = $1 AND id = $2 FOR UPDATE",
        [input.userId, input.reconnectId],
      );
      const existing = await getConnectionById(tx, input.userId, input.reconnectId);
      if (!existing || existing.connectorId !== input.entry.id)
        throw new HttpError(404, "Service connection not found.");
      await updateConnectionCredentials(
        tx,
        { userId: input.userId, id: existing.id, credentials },
        input.dek,
      );
      connection = await updateConnectionStatus(tx, {
        userId: input.userId,
        id: existing.id,
        status: "connected",
      });
    } else {
      connection = await createConnection(
        tx,
        {
          userId: input.userId,
          connectorId: input.entry.id,
          accountLabel: input.accountLabel,
          credentials,
        },
        input.dek,
        clock,
      );
    }
    await createRedactingRecorder({
      db: tx,
      clock,
      dekFor: async () => input.dek,
    }).record({
      userId: input.userId,
      kind: "connection_change",
      source: "warthog",
      connectorId: input.entry.id,
      outcome: input.reconnectId ? "reconnected" : "connected",
      payload: { service: input.entry.name, connectionId: connection.id },
    });
    return connection;
  }
  // Tokens are bound to the server they were issued for: after a catalogue entry moves to
  // another address, the old state is never presented there (a missing address predates
  // the binding and is the entry's current one).
  function issuedFor(state: ProviderState, entry: CatalogueEntry): boolean {
    return state.serverUrl === undefined || state.serverUrl === entry.base_url;
  }
  return {
    async begin(
      session: Session,
      connectorId: string,
      reconnectId?: string,
    ): Promise<{ url: string }> {
      const entry = entryFor(connectorId),
        dek = await deps.dekFor(session.userId);
      const existing = reconnectId
        ? await getConnectionById(db, session.userId, reconnectId)
        : null;
      if (reconnectId && (!existing || existing.connectorId !== connectorId))
        throw new HttpError(404, "Service connection not found.");
      if (withoutSignIn(entry)) {
        // No sign-in: discover the tools directly (outside any transaction, so a slow
        // provider holds no lock), then store them on the person's one connection.
        const tools = await discoverProviderTools(
          settings(connectorId),
          {},
          request,
          async () => {},
        );
        const refreshed = await withTransaction(db, async (tx) => {
          await tx.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [
            session.userId,
          ]);
          const current =
            existing ??
            (await listConnectionsForUser(tx, session.userId)).find(
              (connection) => connection.connectorId === connectorId,
            ) ??
            null;
          await saveConnection(tx, {
            userId: session.userId,
            entry,
            dek,
            accountLabel: current?.accountLabel ?? entry.name,
            state: { tools, serverUrl: entry.base_url },
            ...(current ? { reconnectId: current.id } : {}),
          });
          return current !== null;
        });
        return {
          url: `/connectors?view=connected&notice=${refreshed ? "tools-refreshed" : "connected"}`,
        };
      }
      const state = randomBytes(32).toString("base64url"),
        providerState: ProviderState = {};
      const url = await startProviderAuthorization(
        { ...settings(connectorId), state },
        providerState,
        request,
      );
      const id = randomUUID();
      const flow: ProviderFlow = {
        connectorId,
        accountLabel: existing?.accountLabel ?? entry.name,
        codeVerifier: "",
        providerState,
        ...(reconnectId ? { reconnectId } : {}),
      };
      const payload = await encrypt(
        dek,
        FLOW_TABLE,
        "payload",
        id,
        JSON.stringify(flow),
      );
      await withTransaction(db, async (tx) => {
        await tx.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [
          session.userId,
        ]);
        await tx.query(
          "DELETE FROM provider_mcp_flows WHERE expires_at <= $1",
          [clock.now().toISOString()],
        );
        const counts = await tx.query(
          "SELECT count(*) AS total, count(*) FILTER (WHERE user_id = $1) AS own FROM provider_mcp_flows",
          [session.userId],
        );
        if (
          Number(counts.rows[0]?.own) >= 5 ||
          Number(counts.rows[0]?.total) >= 1000
        )
          throw new HttpError(
            429,
            "Too many pending connections. Try again later.",
          );
        await tx.query(
          "INSERT INTO provider_mcp_flows (id,user_id,session_id,state_hash,payload,expires_at) VALUES ($1,$2,$3,$4,$5,$6)",
          [
            id,
            session.userId,
            session.id,
            hash(state),
            payload,
            new Date(clock.now().getTime() + 600_000).toISOString(),
          ],
        );
      });
      return { url };
    },
    async take(
      userId: string,
      sessionId: string,
      state: string,
    ): Promise<ProviderFlow | null> {
      const row = (
        await db.query(
          "DELETE FROM provider_mcp_flows WHERE user_id = $1 AND session_id = $2 AND state_hash = $3 AND expires_at > $4 RETURNING id,payload",
          [userId, sessionId, hash(state), clock.now().toISOString()],
        )
      ).rows[0];
      if (!row) return null;
      const dek = await deps.dekFor(userId);
      return JSON.parse(
        await decrypt(
          dek,
          FLOW_TABLE,
          "payload",
          row.id as string,
          row.payload as string,
        ),
      ) as ProviderFlow;
    },
    async complete(
      input: ProviderFlow & {
        userId: string;
        state: string;
        code: string;
        iss?: string;
      },
    ): Promise<Connection> {
      const state = input.providerState,
        entry = entryFor(input.connectorId),
        config = settings(entry.id);
      if (withoutSignIn(entry))
        throw new HttpError(400, "This service connects without signing in.");
      await finishProviderAuthorization(
        { ...config, code: input.code, iss: input.iss },
        state,
        request,
      );
      state.tools = await discoverProviderTools(
        config,
        state,
        request,
        async () => {},
      );
      state.serverUrl = entry.base_url;
      const dek = await deps.dekFor(input.userId);
      return withTransaction(db, (tx) =>
        saveConnection(tx, {
          userId: input.userId,
          entry,
          dek,
          accountLabel: input.accountLabel,
          state,
          ...(input.reconnectId ? { reconnectId: input.reconnectId } : {}),
        }),
      );
    },
    async toolsets(
      userId: string,
      connections: readonly Pick<Connection, "id" | "connectorId" | "status">[],
    ): Promise<Record<string, readonly ConnectorToolDeclaration[]>> {
      return readProviderToolsets(db, deps.catalogue, userId, connections, await deps.dekFor(userId));
    },
    async execute(
      userId: string,
      connectionId: string,
      tool: string,
      input: unknown,
    ): Promise<unknown> {
      const parsed = parseParams(providerArgumentsSchema, input),
        dek = await deps.dekFor(userId);
      const owned = await getConnectionById(db, userId, connectionId);
      if (!owned || owned.status !== "connected")
        throw new HttpError(409, "Reconnect this service.");
      const entry = entryFor(owned.connectorId);
      if (!offered(entry, tool))
        throw new HttpError(409, "Reconnect this service to refresh its tools.");
      if (withoutSignIn(entry)) {
        // No sign-in: nothing to rotate, so no transaction or row lock is held across the
        // provider call, and a provider failure never marks the connection for reconnecting.
        const state = (
          await getConnectionCredentials(db, userId, connectionId, dek)
        )?.providerMcp as ProviderState | undefined;
        const declared = state?.tools?.find((t) => t.name === tool);
        if (!state || !declared || !issuedFor(state, entry))
          throw new HttpError(409, "Reconnect this service to refresh its tools.");
        return callProviderTool(
          settings(entry.id),
          {},
          request,
          async () => {},
          declared,
          parsed.arguments,
        );
      }
      // Serialize refresh-token rotation for this connection across requests.
      const outcome = await withTransaction(db, async (tx) => {
        await tx.query(
          "SELECT id FROM connections WHERE user_id = $1 AND id = $2 FOR UPDATE",
          [userId, connectionId],
        );
        const connection = await getConnectionById(tx, userId, connectionId);
        if (!connection || connection.status !== "connected")
          throw new HttpError(409, "Reconnect this service.");
        const state = (
          await getConnectionCredentials(tx, userId, connectionId, dek)
        )?.providerMcp as ProviderState | undefined;
        const declared = state?.tools?.find((t) => t.name === tool);
        if (!state?.tokens || !declared)
          throw new HttpError(
            409,
            "Reconnect this service to refresh its tools.",
          );
        const save = () =>
          updateConnectionCredentials(
            tx,
            { userId, id: connectionId, credentials: { providerMcp: state } },
            dek,
          ).then(() => {});
        if (!issuedFor(state, entry)) {
          await updateConnectionStatus(tx, {
            userId,
            id: connectionId,
            status: "needs_reconnect",
          });
          return {
            ok: false as const,
            error: new HttpError(409, "Reconnect this service."),
          };
        }
        if (state.serverUrl === undefined) {
          state.serverUrl = entry.base_url;
          await save();
        }
        try {
          const value = await callProviderTool(
            settings(connection.connectorId),
            state,
            request,
            save,
            declared,
            parsed.arguments,
          );
          return { ok: true as const, value };
        } catch (error) {
          // A failed tool call must not roll back an already rotated refresh token.
          await save();
          if (!state.tokens)
            await updateConnectionStatus(tx, {
              userId,
              id: connectionId,
              status: "needs_reconnect",
            });
          return { ok: false as const, error };
        }
      });
      if (!outcome.ok) throw outcome.error;
      return outcome.value;
    },
  };
}

/** Cached discovery only: rendering permissions does not call a provider. */
export async function readProviderToolsets(db: Db, catalogue: CatalogueIndex, userId: string,
  connections: readonly Pick<Connection, "id" | "connectorId" | "status">[], dek: Uint8Array,
): Promise<Record<string, readonly ConnectorToolDeclaration[]>> {
      const result: Record<string, readonly ConnectorToolDeclaration[]> = {};
      for (const connection of connections) {
        const entry = catalogue.get(connection.connectorId);
        if (connection.status !== "connected" || entry?.auth_kind !== "provider_mcp")
          continue;
        const state = (
          await getConnectionCredentials(db, userId, connection.id, dek)
        )?.providerMcp as ProviderState | undefined;
        // Classified against the catalogue as listed, so a catalogue deploy re-classifies
        // existing connections without a reconnect.
        result[connection.id] = (state?.tools ?? [])
          .filter((tool) => offered(entry, tool.name))
          .map((tool) => {
            const read = isDeclaredRead(entry, tool);
            return {
              name: tool.name,
              description: `${cleanShortText(tool.description ?? tool.name, MAX_PROVIDER_DESCRIPTION)}\nPass the provider's fields in arguments. Provider schema: ${cleanShortText(JSON.stringify(tool.inputSchema), MAX_PROVIDER_SCHEMA)}`,
              makesChange: !read,
              requiresApproval: !read,
              providerHosted: true,
              schema: providerArgumentsSchema,
            };
          });
      }
      return result;
}

import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { freshDb } from "../../test/db";
import { providerFixture, settings } from "../../test/provider-mcp";
import { createUser } from "../db/users";
import {
  createConnection,
  getConnectionCredentials,
  getConnectionById,
  listConnectionsForUser,
} from "../db/connections";
import type { CatalogueEntry } from "../../domain/catalogue/schema";
import { loadCatalogue } from "./catalogue";
import { createProviderRuntime, isDeclaredRead, readProviderToolsets } from "./provider-runtime";
import { fixedClock } from "../seams/clock";

test("provider sign-in survives runtime recreation, isolates sessions, encrypts secrets, and reconnects in place", async () => {
  const db = await freshDb();
  try {
    const dek = randomBytes(32),
      user = await createUser(db, {
        email: "provider@warthog.test",
        wrappedDek: "unused",
      });
    const fixture = providerFixture(),
      base = loadCatalogue({
        dir: "catalogue/connectors",
        isOAuthClientConfigured: () => false,
      });
    const catalogue = {
      ...base,
      get: (id: string) => {
        const e = base.get(id);
        return e ? { ...e, base_url: settings.serverUrl } : undefined;
      },
    };
    const clock = fixedClock(new Date("2026-11-11T00:00:00Z"));
    const deps = {
      db,
      catalogue,
      clock,
      publicBaseUrl: settings.publicBaseUrl,
      dekFor: async () => dek,
      fetch: fixture.fetch,
    };
    const session = {
      id: randomUUID(),
      userId: user.id,
      createdAt: clock.now(),
      lastSeenAt: clock.now(),
      steppedUpAt: null,
    };
    const runtime = createProviderRuntime(deps);
    const url = new URL((await runtime.begin(session, "notion")).url),
      state = url.searchParams.get("state")!;
    assert.equal(
      (
        await db.query("SELECT payload FROM provider_mcp_flows")
      ).rows[0]?.payload
        ?.toString()
        .includes("registered"),
      false,
    );
    assert.equal(await runtime.take(user.id, randomUUID(), state), null);
    assert.equal(await runtime.take(randomUUID(), session.id, state), null);
    const restarted = createProviderRuntime(deps),
      flow = await restarted.take(user.id, session.id, state);
    assert.ok(flow);
    assert.equal(await runtime.take(user.id, session.id, state), null);
    const connection = await restarted.complete({
      ...flow,
      userId: user.id,
      state,
      code: "code",
      iss: "https://auth.example.test",
    });
    assert.equal(connection.status, "connected");
    const credentials = await getConnectionCredentials(
      db,
      user.id,
      connection.id,
      dek,
    );
    assert.ok(credentials?.providerMcp);
    const raw = (
      await db.query("SELECT credentials FROM connections WHERE id = $1", [
        connection.id,
      ])
    ).rows[0]?.credentials as string;
    assert.ok(!raw.includes("access") && !raw.includes("refresh"));
    const toolsets = await restarted.toolsets(user.id, [connection]);
    assert.equal(toolsets[connection.id]?.[0]?.requiresApproval, true);
    assert.equal(toolsets[connection.id]?.[0]?.makesChange, true);
    fixture.expire();
    fixture.failCalls(true);
    await assert.rejects(() =>
      restarted.execute(user.id, connection.id, "search", {
        arguments: { query: "hello" },
      }),
    );
    assert.equal(
      (
        (await getConnectionCredentials(db, user.id, connection.id, dek))
          ?.providerMcp as { tokens: { access_token: string } }
      ).tokens.access_token,
      "renewed",
    );
    fixture.failCalls(false);
    await restarted.execute(user.id, connection.id, "search", {
      arguments: { query: "retry" },
    });
    assert.equal(fixture.refreshes(), 1);
    await assert.rejects(() =>
      restarted.execute(randomUUID(), connection.id, "search", {
        arguments: {},
      }),
    );
    await assert.rejects(() =>
      restarted.execute(user.id, connection.id, "unknown", { arguments: {} }),
    );
    const again = new URL(
        (await runtime.begin(session, "notion", connection.id)).url,
      ),
      state2 = again.searchParams.get("state")!;
    const flow2 = await runtime.take(user.id, session.id, state2);
    assert.ok(flow2);
    const renewed = await runtime.complete({
      ...flow2,
      userId: user.id,
      state: state2,
      code: "another-code",
    });
    assert.equal(renewed.id, connection.id);
    assert.equal((await listConnectionsForUser(db, user.id)).length, 1);
    assert.equal(
      (await getConnectionById(db, user.id, connection.id))?.status,
      "connected",
    );
    const expiring = new URL(
      (await runtime.begin(session, "notion")).url,
    ).searchParams.get("state")!;
    const later = createProviderRuntime({
      ...deps,
      clock: fixedClock(new Date(clock.now().getTime() + 600_001)),
    });
    assert.equal(await later.take(user.id, session.id, expiring), null);
  } finally {
    await db.close();
  }
});

// ---------------------------------------------------------------------------
// Declared reads, the allowlist, the schema cap and server binding (provider-mcp-client ADR
// amendment, 2 December 2026).
// ---------------------------------------------------------------------------

const declaredEntry: CatalogueEntry = {
  id: "shop",
  name: "Shop",
  aliases: [],
  category: "shopping",
  auth_kind: "provider_mcp",
  base_url: "https://shop.example.test",
  auth: {},
  provider_mcp: { sign_in: "none", tools: ["listed", "other", "big"], reads: ["listed"] },
};

test("a provider tool is a read only when the catalogue declares it AND the provider marks it read-only and not destructive", () => {
  const cases: Array<[string, Record<string, unknown> | undefined, boolean]> = [
    ["listed", { readOnlyHint: true }, true],
    ["listed", { readOnlyHint: true, destructiveHint: false }, true],
    ["listed", { readOnlyHint: true, destructiveHint: true }, false],
    ["listed", { readOnlyHint: false }, false],
    ["listed", undefined, false],
    ["other", { readOnlyHint: true }, false],
  ];
  for (const [name, annotations, expected] of cases)
    assert.equal(isDeclaredRead(declaredEntry, { name, annotations } as never), expected, `${name} ${JSON.stringify(annotations)}`);
  // An entry without the block (Notion and the other provider-hosted services) has no reads.
  assert.equal(isDeclaredRead({ ...declaredEntry, provider_mcp: undefined }, { name: "listed", annotations: { readOnlyHint: true } }), false);
});

test("listing applies the allowlist and the read rule, and never cuts a provider schema short", async () => {
  const db = await freshDb();
  try {
    const dek = randomBytes(32);
    const user = await createUser(db, { email: "lists@warthog.test", wrappedDek: "unused" });
    const big = { type: "object", properties: { checkout: { type: "object", description: "d".repeat(20_000) } } };
    const connection = await createConnection(db, {
      userId: user.id, connectorId: "shop", accountLabel: "Shop",
      credentials: { providerMcp: { serverUrl: declaredEntry.base_url, tools: [
        { name: "listed", inputSchema: { type: "object" }, annotations: { readOnlyHint: true } },
        { name: "other", inputSchema: { type: "object" }, annotations: { readOnlyHint: true } },
        { name: "big", inputSchema: big },
        { name: "hidden", inputSchema: { type: "object" }, annotations: { readOnlyHint: true } },
      ] } },
    }, dek, fixedClock(new Date("2026-12-02T00:00:00Z")));
    const base = loadCatalogue({ dir: "catalogue/connectors", isOAuthClientConfigured: () => false });
    const catalogue = { ...base, get: (id: string) => (id === "shop" ? declaredEntry : base.get(id)) };
    const listed = (await readProviderToolsets(db, catalogue, user.id, [connection], dek))[connection.id]!;
    assert.deepEqual(listed.map((t) => [t.name, t.makesChange, t.requiresApproval, t.providerHosted]), [
      ["listed", false, false, true],
      ["other", true, true, true],
      ["big", true, true, true],
    ]);
    assert.ok(listed[2]!.description!.includes(JSON.stringify(big)), "the whole schema reaches the agent");
    // Notion, with no provider_mcp block, is listed exactly as before: every tool asks first.
    const notion = await createConnection(db, {
      userId: user.id, connectorId: "notion", accountLabel: "Notion",
      credentials: { providerMcp: { tools: [{ name: "notion-search", inputSchema: { type: "object" }, annotations: { readOnlyHint: true } }] } },
    }, dek, fixedClock(new Date("2026-12-02T00:00:00Z")));
    const notionTools = (await readProviderToolsets(db, base, user.id, [notion], dek))[notion.id]!;
    assert.deepEqual(notionTools.map((t) => [t.name, t.makesChange, t.requiresApproval]), [["notion-search", true, true]]);
  } finally {
    await db.close();
  }
});

test("tokens issued for one server are never sent after the entry moves to another", async () => {
  const db = await freshDb();
  try {
    const dek = randomBytes(32);
    const user = await createUser(db, { email: "moved@warthog.test", wrappedDek: "unused" });
    const fixture = providerFixture();
    const base = loadCatalogue({ dir: "catalogue/connectors", isOAuthClientConfigured: () => false });
    const catalogue = { ...base, get: (id: string) => { const e = base.get(id); return e ? { ...e, base_url: settings.serverUrl } : undefined; } };
    const connection = await createConnection(db, {
      userId: user.id, connectorId: "notion", accountLabel: "Notion",
      credentials: { providerMcp: {
        serverUrl: "https://old.example.test/mcp",
        tokens: { access_token: "access", token_type: "Bearer" },
        tools: [{ name: "search", inputSchema: { type: "object" } }],
      } },
    }, dek, fixedClock(new Date("2026-12-02T00:00:00Z")));
    const runtime = createProviderRuntime({ db, catalogue, clock: fixedClock(new Date("2026-12-02T00:00:00Z")),
      publicBaseUrl: settings.publicBaseUrl, dekFor: async () => dek, fetch: fixture.fetch });
    await assert.rejects(() => runtime.execute(user.id, connection.id, "search", { arguments: {} }));
    assert.equal(fixture.calls.filter((c) => c.headers.get("authorization")).length, 0);
    assert.equal((await getConnectionById(db, user.id, connection.id))?.status, "needs_reconnect");
  } finally {
    await db.close();
  }
});

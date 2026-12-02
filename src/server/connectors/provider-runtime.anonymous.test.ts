// A provider-hosted service that needs no sign-in (Shop; provider-mcp-client ADR
// amendment, 2 December 2026): connecting stores no credential, calls carry none, the
// catalogue's allowlist is enforced at call time, and a provider failure never marks
// the connection for reconnecting.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { freshDb } from "../../test/db";
import { modernAnonymousFixture, modernServerUrl } from "../../test/provider-mcp";
import { createUser } from "../db/users";
import {
  createConnection,
  getConnectionById,
  getConnectionCredentials,
  listConnectionsForUser,
} from "../db/connections";
import type { CatalogueEntry } from "../../domain/catalogue/schema";
import { loadCatalogue } from "./catalogue";
import { createProviderRuntime } from "./provider-runtime";
import { fixedClock } from "../seams/clock";
import { HttpError } from "../http/validate";

const shop: CatalogueEntry = {
  id: "shop",
  name: "Shop",
  aliases: ["shop app"],
  category: "shopping",
  auth_kind: "provider_mcp",
  base_url: modernServerUrl,
  auth: {},
  provider_mcp: {
    protocol: "2026-07-28",
    sign_in: "none",
    tools: ["search_catalog", "create_cart"],
    reads: ["search_catalog"],
  },
};

async function setup(entry: CatalogueEntry = shop) {
  const db = await freshDb();
  const dek = randomBytes(32);
  const user = await createUser(db, { email: "shopper@warthog.test", wrappedDek: "unused" });
  const fixture = modernAnonymousFixture();
  const base = loadCatalogue({ dir: "catalogue/connectors", isOAuthClientConfigured: () => false });
  const catalogue = { ...base, get: (id: string) => (id === entry.id ? entry : base.get(id)) };
  const clock = fixedClock(new Date("2026-12-02T00:00:00Z"));
  const deps = { db, catalogue, clock, publicBaseUrl: "https://warthog.example.test", dekFor: async () => dek, fetch: fixture.fetch };
  const session = { id: randomUUID(), userId: user.id, createdAt: clock.now(), lastSeenAt: clock.now(), steppedUpAt: null };
  return { db, dek, user, fixture, deps, session, runtime: createProviderRuntime(deps) };
}

test("connecting a service without sign-in stores its tools and no credential, in one step", async () => {
  const { db, dek, user, fixture, session, runtime } = await setup();
  try {
    const { url } = await runtime.begin(session, "shop");
    assert.equal(url, "/connectors?view=connected&notice=connected");
    assert.equal(Number((await db.query("SELECT count(*) AS n FROM provider_mcp_flows")).rows[0]?.n), 0);
    const [connection] = await listConnectionsForUser(db, user.id);
    assert.equal(connection?.status, "connected");
    assert.equal(connection?.accountLabel, "Shop");
    const credentials = (await getConnectionCredentials(db, user.id, connection!.id, dek))?.providerMcp as Record<string, unknown>;
    assert.equal(credentials.tokens, undefined);
    assert.equal(credentials.client, undefined);
    assert.equal(credentials.serverUrl, modernServerUrl);
    assert.equal((credentials.tools as unknown[]).length, 3);
    const activity = await db.query(
      "SELECT kind FROM activity_entries WHERE user_id = $1 AND connector_id = 'shop'",
      [user.id],
    );
    assert.equal(activity.rows.length, 1);
    assert.equal(fixture.authorizationHeaders(), 0);
    assert.equal(fixture.wellKnownHits(), 0);
  } finally {
    await db.close();
  }
});

test("connecting again, or reconnecting, refreshes the tools on the same connection", async () => {
  const { db, user, session, runtime } = await setup();
  try {
    await runtime.begin(session, "shop");
    const [first] = await listConnectionsForUser(db, user.id);
    const again = await runtime.begin(session, "shop");
    assert.equal(again.url, "/connectors?view=connected&notice=tools-refreshed");
    const reconnected = await runtime.begin(session, "shop", first!.id);
    assert.equal(reconnected.url, "/connectors?view=connected&notice=tools-refreshed");
    const all = await listConnectionsForUser(db, user.id);
    assert.equal(all.length, 1);
    assert.equal(all[0]!.id, first!.id);
  } finally {
    await db.close();
  }
});

test("only allowlisted tools run, a failure keeps the connection, and another person is refused", async () => {
  const { db, user, fixture, session, runtime } = await setup();
  try {
    await runtime.begin(session, "shop");
    const [connection] = await listConnectionsForUser(db, user.id);
    const result = (await runtime.execute(user.id, connection!.id, "search_catalog", { arguments: { catalog: { query: "tea" } } })) as { content: unknown[] };
    assert.equal(result.content.length, 1);
    // Discovered, but not on the catalogue's allowlist (a signed-in-only tool).
    await assert.rejects(
      () => runtime.execute(user.id, connection!.id, "get_account", { arguments: {} }),
      (error: unknown) => error instanceof HttpError && error.status === 409,
    );
    await assert.rejects(
      () => runtime.execute(user.id, connection!.id, "unknown", { arguments: {} }),
      (error: unknown) => error instanceof HttpError && error.status === 409,
    );
    fixture.failCalls(true);
    await assert.rejects(() => runtime.execute(user.id, connection!.id, "create_cart", { arguments: {} }));
    assert.equal((await getConnectionById(db, user.id, connection!.id))?.status, "connected");
    fixture.failCalls(false);
    await assert.rejects(() => runtime.execute(randomUUID(), connection!.id, "search_catalog", { arguments: {} }));
    assert.equal(fixture.authorizationHeaders(), 0);
  } finally {
    await db.close();
  }
});

test("a tool taken off the allowlist after a call was held is refused when it runs", async () => {
  const { db, user, session, deps } = await setup();
  try {
    const runtime = createProviderRuntime(deps);
    await runtime.begin(session, "shop");
    const [connection] = await listConnectionsForUser(db, user.id);
    const narrowed: CatalogueEntry = { ...shop, provider_mcp: { ...shop.provider_mcp, tools: ["search_catalog"], reads: ["search_catalog"] } };
    const later = createProviderRuntime({ ...deps, catalogue: { ...deps.catalogue, get: (id: string) => (id === "shop" ? narrowed : deps.catalogue.get(id)) } });
    await assert.rejects(
      () => later.execute(user.id, connection!.id, "create_cart", { arguments: {} }),
      (error: unknown) => error instanceof HttpError && error.status === 409,
    );
  } finally {
    await db.close();
  }
});

test("the browser sign-in completion refuses a service without sign-in", async () => {
  const { db, user, runtime } = await setup();
  try {
    await assert.rejects(
      () => runtime.complete({ connectorId: "shop", accountLabel: "Shop", codeVerifier: "", providerState: {}, userId: user.id, state: "s", code: "c" }),
      (error: unknown) => error instanceof HttpError && error.status === 400,
    );
  } finally {
    await db.close();
  }
});

test("a discovery failure stores nothing", async () => {
  const { db, user, session, deps } = await setup();
  try {
    const broken = createProviderRuntime({ ...deps, fetch: (async () => new Response(null, { status: 503 })) as typeof fetch });
    await assert.rejects(() => broken.begin(session, "shop"));
    assert.equal((await listConnectionsForUser(db, user.id)).length, 0);
  } finally {
    await db.close();
  }
});

test("tokens stored before an entry stopped needing sign-in are never sent", async () => {
  const { db, dek, user, fixture, runtime } = await setup();
  try {
    const connection = await createConnection(
      db,
      {
        userId: user.id,
        connectorId: "shop",
        accountLabel: "Shop",
        credentials: {
          providerMcp: {
            tokens: { access_token: "stale", token_type: "Bearer" },
            serverUrl: modernServerUrl,
            tools: [{ name: "search_catalog", inputSchema: { type: "object" }, annotations: { readOnlyHint: true } }],
          },
        },
      },
      dek,
      fixedClock(new Date("2026-12-02T00:00:00Z")),
    );
    await runtime.execute(user.id, connection.id, "search_catalog", { arguments: {} });
    assert.equal(fixture.authorizationHeaders(), 0);
  } finally {
    await db.close();
  }
});

test("slow calls to a service without sign-in do not hold the database", async () => {
  const { db, user, fixture, session, runtime } = await setup();
  try {
    await runtime.begin(session, "shop");
    const [connection] = await listConnectionsForUser(db, user.id);
    fixture.delay(400);
    const calls = Promise.all(
      Array.from({ length: 12 }, () => runtime.execute(user.id, connection!.id, "search_catalog", { arguments: {} })),
    ).then(() => "calls");
    await new Promise((resolve) => setTimeout(resolve, 50));
    const query = db.query("SELECT 1").then(() => "query");
    assert.equal(await Promise.race([query, calls]), "query");
    await calls;
  } finally {
    await db.close();
  }
});

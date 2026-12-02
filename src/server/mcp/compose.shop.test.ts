// Shop through the real MCP dispatch (docs/adr/shop-connector.md; provider-mcp-client ADR
// amendment, 2 December 2026). Pins BEHAVIOUR:
//   - Shop's declared reads run without approval for an agent the person lets read, and
//     never carry a credential; its cart, checkout and ask-a-shop tools always ask first;
//   - the reads stay offered when the person turns the agent's changes off;
//   - a provider read opens the "recently read" window like any read of others' content;
//   - never-allow rules still bind: a rule on the service refuses a read, and a rule against
//     sending messages refuses asking a shop a question;
//   - card details in a provider tool's arguments are refused before any approval holds them,
//     and the refusal is recorded.

import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";

import { createMcpDispatch } from "./compose";
import { loadConfig, type Config } from "../config";
import { localAesKeyWrapper } from "../crypto/key-wrapper";
import { fixedClock } from "../seams/clock";
import { createUser } from "../db/users";
import { createAgent } from "../db/agents";
import { createConnection } from "../db/connections";
import { createRule } from "../db/rules";
import { freshDb } from "../../test/db";
import { mcpRequest } from "../../test/mcp-request";
import { modernAnonymousFixture } from "../../test/provider-mcp";
import { adoptStandIn, grantServices } from "../../test/grants";
import type { Db } from "../db/index";

const NOW = new Date("2026-12-02T00:00:00.000Z");
const SHOP = "https://mcp.shop.com";

function devConfig(): Config {
  return loadConfig({
    NODE_ENV: "development",
    PUBLIC_BASE_URL: "https://warthog.example",
    WEBAUTHN_RP_ID: "localhost",
    DATABASE_URL: "pglite:memory",
    WARTHOG_HMAC_KEY: Buffer.alloc(48, 0x2a).toString("base64"),
    WARTHOG_DEV_KEK: Buffer.alloc(32, 0x5c).toString("base64"),
  } as NodeJS.ProcessEnv);
}

type Rpc = { result?: { content?: { text?: string }[]; isError?: boolean; structuredContent?: Record<string, unknown>; tools?: { name: string; annotations?: Record<string, unknown> }[] } };

async function rpc(dispatch: ReturnType<typeof createMcpDispatch>, connectionId: string, method: string, params: unknown): Promise<Rpc> {
  const res = await dispatch(connectionId, mcpRequest({ jsonrpc: "2.0", id: 1, method, params }));
  const text = await res.text();
  const frame = (res.headers.get("content-type") ?? "").includes("text/event-stream")
    ? text.split(/\r?\n/).filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trim()).filter(Boolean).at(-1)!
    : text;
  return JSON.parse(frame) as Rpc;
}
const call = (dispatch: ReturnType<typeof createMcpDispatch>, connectionId: string, name: string, args: unknown) =>
  rpc(dispatch, connectionId, "tools/call", { name, arguments: args });

// Shop's tools as its server lists them (annotations as of 2 December 2026).
const SHOP_TOOLS = [
  { name: "search_catalog", inputSchema: { type: "object" }, annotations: { readOnlyHint: true, destructiveHint: false } },
  { name: "create_cart", inputSchema: { type: "object" }, annotations: { readOnlyHint: false, destructiveHint: true } },
  { name: "create_checkout", inputSchema: { type: "object" }, annotations: { readOnlyHint: false, destructiveHint: true } },
  { name: "ask_business", inputSchema: { type: "object" }, annotations: { readOnlyHint: true, destructiveHint: false } },
  { name: "complete_checkout", inputSchema: { type: "object" }, annotations: { readOnlyHint: false, destructiveHint: true } },
];

// A Gmail that has only ever sent to the accountant, for the recently-read check.
function routes() {
  const shop = modernAnonymousFixture({ serverUrl: SHOP, tools: SHOP_TOOLS });
  const gmailSends: string[] = [];
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.origin === SHOP) return shop.fetch(input, init);
    if (url.pathname.endsWith("/messages") && url.searchParams.get("q")?.startsWith("in:sent")) return Response.json({});
    if (String(init?.method ?? "GET") === "POST") gmailSends.push(url.pathname);
    return Response.json({ id: "done" });
  }) as typeof globalThis.fetch;
  return { fetch, shop, gmailSends };
}

async function seed(db: Db, config: Config, changeTools: "allow" | "ask_first" | "off") {
  const dek = randomBytes(32);
  const user = await createUser(db, { email: `s-${randomUUID()}@warthog.com.au`, wrappedDek: await localAesKeyWrapper(config.devKek!).wrap(dek) });
  const connectionId = randomUUID();
  await createAgent(db, { userId: user.id, connectionId, displayName: "Claude", platform: "claude" }, fixedClock(NOW));
  await grantServices(db, {
    userId: user.id, connectionId, grantedConnectors: ["shop", "google-gmail"], readTools: true, changeTools, identityAccess: true,
    highTierAccess: false, cardAccess: false, cardBudget: null, skillsScope: [], memoryRead: true, sharing: false, rulesScope: [], rateLimit: 120,
  });
  const shop = await createConnection(db, { userId: user.id, connectorId: "shop", accountLabel: "Shop", credentials: { providerMcp: { serverUrl: SHOP, tools: SHOP_TOOLS } } }, dek, fixedClock(NOW));
  await adoptStandIn(db, user.id, "shop", shop.id);
  const gmail = await createConnection(db, { userId: user.id, connectorId: "google-gmail", accountLabel: "sam@example.com", credentials: { access_token: "tok" } }, dek, fixedClock(NOW));
  await adoptStandIn(db, user.id, "google-gmail", gmail.id);
  return { userId: user.id, connectionId, dek };
}

test("Shop's reads run without approval and carry no credential; carts, checkouts and questions to a shop ask first", async () => {
  const db = await freshDb();
  try {
    const config = devConfig();
    const { connectionId } = await seed(db, config, "allow");
    const r = routes();
    const dispatch = createMcpDispatch({ db, config, fetch: r.fetch });

    const listed = await rpc(dispatch, connectionId, "tools/list", {});
    const names = (listed.result?.tools ?? []).map((t) => t.name).filter((n) => n.startsWith("shop__"));
    assert.deepEqual(names.sort(), ["shop__ask_business", "shop__create_cart", "shop__create_checkout", "shop__search_catalog"], "complete_checkout is never offered");
    assert.equal(listed.result?.tools?.find((t) => t.name === "shop__search_catalog")?.annotations?.readOnlyHint, true);

    const search = await call(dispatch, connectionId, "shop__search_catalog", { arguments: { catalog: { query: "headphones" } } });
    assert.notEqual(search.result?.structuredContent?.status, "pending_approval");
    assert.equal(search.result?.isError, undefined);
    assert.equal(r.shop.toolCalls(), 1);
    for (const tool of ["shop__create_cart", "shop__ask_business"]) {
      const held = await call(dispatch, connectionId, tool, { arguments: { shop: "buymobile.com.au" } });
      assert.equal(held.result?.structuredContent?.status, "pending_approval", tool);
    }
    assert.equal(r.shop.toolCalls(), 1, "nothing held was sent");
    assert.equal(r.shop.authorizationHeaders(), 0);
    const hidden = await call(dispatch, connectionId, "shop__complete_checkout", { arguments: {} });
    assert.equal(hidden.result?.isError ?? true, true);
  } finally { await db.close(); }
});

test("with the agent's changes off, Shop's reads are still offered and nothing else is", async () => {
  const db = await freshDb();
  try {
    const config = devConfig();
    const { connectionId } = await seed(db, config, "off");
    const dispatch = createMcpDispatch({ db, config, fetch: routes().fetch });
    const listed = await rpc(dispatch, connectionId, "tools/list", {});
    const names = (listed.result?.tools ?? []).map((t) => t.name).filter((n) => n.startsWith("shop__"));
    assert.deepEqual(names, ["shop__search_catalog"]);
  } finally { await db.close(); }
});

test("after reading Shop results, a send to a new address is held like after any read of others' content", async () => {
  const db = await freshDb();
  try {
    const config = devConfig();
    const { connectionId } = await seed(db, config, "allow");
    const r = routes();
    const dispatch = createMcpDispatch({ db, config, fetch: r.fetch });
    await call(dispatch, connectionId, "shop__search_catalog", { arguments: { catalog: { query: "headphones" } } });
    const held = await call(dispatch, connectionId, "google-gmail__send", { to: ["seller@shop.example"], subject: "Order", text: "Here are my details." });
    assert.equal(held.result?.structuredContent?.status, "pending_approval");
    assert.deepEqual(r.gmailSends, []);
  } finally { await db.close(); }
});

test("never-allow rules still bind Shop: on the service, a read is refused; against messages, asking a shop is refused", async () => {
  const db = await freshDb();
  try {
    const config = devConfig();
    const { userId, connectionId, dek } = await seed(db, config, "allow");
    await createRule(db, { userId, kind: "never_allow", scope: { type: "any_agent" }, action: { type: "send_message", channel: "email" } }, dek);
    const r = routes();
    const dispatch = createMcpDispatch({ db, config, fetch: r.fetch });
    const asked = await call(dispatch, connectionId, "shop__ask_business", { arguments: { shop: "buymobile.com.au", ask: { query: "Do you ship to Perth?" } } });
    assert.equal(asked.result?.isError, true, "a question to a shop is a message, so the rule refuses it");
    const search = await call(dispatch, connectionId, "shop__search_catalog", { arguments: { catalog: { query: "headphones" } } });
    assert.notEqual(search.result?.isError, true, "a declared read sends no message");

    await createRule(db, { userId, kind: "never_allow", scope: { type: "any_agent" }, action: { type: "service_tool", service: "shop" } }, dek);
    const refused = await call(dispatch, connectionId, "shop__search_catalog", { arguments: { catalog: { query: "headphones" } } });
    assert.equal(refused.result?.isError, true);
    assert.equal(r.shop.toolCalls(), 1, "only the read before the service rule reached Shop");
  } finally { await db.close(); }
});

test("card details in a Shop checkout are refused before any approval holds them, and the refusal is recorded", async () => {
  const db = await freshDb();
  try {
    const config = devConfig();
    const { userId, connectionId } = await seed(db, config, "allow");
    const r = routes();
    const dispatch = createMcpDispatch({ db, config, fetch: r.fetch });
    const refused = await call(dispatch, connectionId, "shop__create_checkout", { arguments: {
      shop: "buymobile.com.au",
      checkout: { line_items: [{ item: { id: "gid://shopify/ProductVariant/44093682909299" }, quantity: 1 }] },
      payment: { instruments: [{ credential: { type: "card", number: "4111111111111111" } }] },
    } });
    assert.equal(refused.result?.isError, true);
    assert.equal(Number((await db.query("SELECT count(*) AS n FROM approvals WHERE user_id = $1", [userId])).rows[0]?.n), 0);
    assert.equal(Number((await db.query("SELECT count(*) AS n FROM held_requests WHERE user_id = $1", [userId])).rows[0]?.n), 0);
    const rejected = await db.query("SELECT tool FROM activity_entries WHERE user_id = $1 AND kind = 'tool_rejected'", [userId]);
    assert.deepEqual(rejected.rows.map((row) => row.tool), ["shop__create_checkout"]);
    assert.equal(r.shop.toolCalls(), 0);
    // The same checkout without card details is held for the person to approve.
    const held = await call(dispatch, connectionId, "shop__create_checkout", { arguments: {
      shop: "buymobile.com.au",
      checkout: { line_items: [{ item: { id: "gid://shopify/ProductVariant/44093682909299" }, quantity: 1 }] },
    } });
    assert.equal(held.result?.structuredContent?.status, "pending_approval");
  } finally { await db.close(); }
});

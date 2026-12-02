import { test } from "node:test";
import assert from "node:assert/strict";
import {
  callProviderTool,
  discoverProviderTools,
  startProviderAuthorization,
  finishProviderAuthorization,
  useProviderClient,
  type ProviderState,
} from "./provider-client";

import { modernAnonymousFixture, modernSettings, providerFixture, settings } from "../../test/provider-mcp";
const issuer = "https://auth.example.test";
test("provider OAuth completes PKCE, binds issuer, discovers and calls tools, and refreshes credentials", async () => {
  const fixture = providerFixture();
  const state: ProviderState = {};
  let saved = 0;
  const url = new URL(
    await startProviderAuthorization(settings, state, fixture.fetch),
  );
  assert.equal(url.searchParams.get("state"), settings.state);
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.ok(state.verifier);
  assert.ok(state.discovery);
  await assert.rejects(() =>
    finishProviderAuthorization(
      { ...settings, code: "code", iss: "https://wrong.example.test" },
      structuredClone(state),
      fixture.fetch,
    ),
  );
  await finishProviderAuthorization(
    { ...settings, code: "code", iss: issuer },
    state,
    fixture.fetch,
  );
  const tools = await useProviderClient(
    settings,
    state,
    fixture.fetch,
    async () => {
      saved++;
    },
    (client) => client.listTools(),
  );
  assert.equal(tools.tools[0]!.name, "search");
  fixture.expire();
  const result = await useProviderClient(
    settings,
    state,
    fixture.fetch,
    async () => {
      saved++;
    },
    (client) =>
      client.callTool({ name: "search", arguments: { query: "test" } }),
  );
  assert.equal(result.content?.[0]?.type, "text");
  assert.equal(fixture.refreshes(), 1);
  assert.ok(saved > 0);
  assert.equal(state.tokens?.access_token, "renewed");
});

test("provider fetch streams SSE and enforces HTTPS and response bounds", async () => {
  const { createGuardedMcpFetch } = await import("./provider-client");
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(new TextEncoder().encode("data: first\n\n"));
    },
    cancel() {
      cancelled = true;
    },
  });
  const request = createGuardedMcpFetch(
    (async () =>
      new Response(stream, {
        headers: { "content-type": "text/event-stream" },
      })) as typeof fetch,
  );
  const response = await request("https://public.example.test/mcp");
  const reader = response.body!.getReader();
  assert.equal(
    new TextDecoder().decode((await reader.read()).value),
    "data: first\n\n",
  );
  await reader.cancel();
  assert.ok(cancelled);
  await assert.rejects(() => request("http://public.example.test/mcp"));
  const large = createGuardedMcpFetch(
    (async () =>
      new Response("oversize", {
        headers: { "content-length": "2000000" },
      })) as typeof fetch,
  );
  await assert.rejects(
    () => large("https://public.example.test/mcp"),
    /too large/,
  );
});

// ---------------------------------------------------------------------------
// A service with no sign-in, pinned to MCP 2026-07-28 (Shop; provider-mcp-client ADR
// amendment, 2 December 2026).
// ---------------------------------------------------------------------------

test("a pinned service without sign-in discovers and calls tools with no credential and no auth discovery", async () => {
  const fixture = modernAnonymousFixture();
  // Even a state that somehow holds tokens never reaches the wire for such a service.
  const state: ProviderState = { tokens: { access_token: "leak", token_type: "Bearer" } };
  const tools = await discoverProviderTools(modernSettings, state, fixture.fetch, async () => {});
  assert.deepEqual(tools.map((t) => t.name), ["search_catalog", "create_cart", "get_account"]);
  const result = await callProviderTool(modernSettings, state, fixture.fetch, async () => {}, tools[0]!, { catalog: { query: "headphones" } });
  assert.equal(result.content?.[0]?.type, "text");
  assert.equal(fixture.authorizationHeaders(), 0);
  assert.equal(fixture.wellKnownHits(), 0);
  assert.ok(!fixture.bodies.some((b) => b.method === "initialize"), "no legacy initialize is sent");
  assert.ok(fixture.bodies.some((b) => b.method === "server/discover"));
});

test("without the pin, a service that only speaks 2026-07-28 fails", async () => {
  const fixture = modernAnonymousFixture();
  await assert.rejects(() =>
    discoverProviderTools({ ...modernSettings, protocol: undefined }, {}, fixture.fetch, async () => {}),
  );
});

test("an unpinned service still starts with the legacy initialize handshake", async () => {
  const fixture = providerFixture();
  const state: ProviderState = {};
  await startProviderAuthorization(settings, state, fixture.fetch);
  await finishProviderAuthorization({ ...settings, code: "code", iss: issuer }, state, fixture.fetch);
  fixture.calls.length = 0;
  await discoverProviderTools(settings, state, fixture.fetch, async () => {});
  const first = fixture.calls.find((c) => new URL(c.url).pathname === "/mcp" && c.method === "POST")!;
  assert.equal(((await first.json()) as { method: string }).method, "initialize");
  assert.equal(first.headers.get("mcp-method"), null);
});

test("a header-mismatch refusal is not retried: exactly one tools/call goes out", async () => {
  const fixture = modernAnonymousFixture();
  const tools = await discoverProviderTools(modernSettings, {}, fixture.fetch, async () => {});
  fixture.rejectCallsWith(-32020);
  await assert.rejects(() =>
    callProviderTool(modernSettings, {}, fixture.fetch, async () => {}, tools[1]!, { shop: "example.com" }),
  );
  assert.equal(fixture.toolCalls(), 1);
});

test("an input_required answer is not fulfilled or re-sent: exactly one tools/call goes out", async () => {
  const fixture = modernAnonymousFixture();
  const tools = await discoverProviderTools(modernSettings, {}, fixture.fetch, async () => {});
  fixture.respondToCalls({ resultType: "input_required", requestState: "opaque" });
  await assert.rejects(() =>
    callProviderTool(modernSettings, {}, fixture.fetch, async () => {}, tools[1]!, { shop: "example.com" }),
  );
  assert.equal(fixture.toolCalls(), 1);
});

test("a stored output schema is not enforced after a call has already run", async () => {
  const fixture = modernAnonymousFixture();
  const [tool] = await discoverProviderTools(modernSettings, {}, fixture.fetch, async () => {});
  const withOutput = { ...tool!, outputSchema: { type: "object" as const, properties: { never: { type: "string" } }, required: ["never"] } };
  const result = await callProviderTool(modernSettings, {}, fixture.fetch, async () => {}, withOutput, {});
  assert.equal(result.isError, false);
});

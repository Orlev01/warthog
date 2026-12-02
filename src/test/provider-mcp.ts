import assert from "node:assert/strict";
const serverUrl = "https://service.example.test/mcp",
  issuer = "https://auth.example.test";
export function providerFixture() {
  const calls: Request[] = [];
  let expired = false;
  let refreshes = 0;
  let failCall = false;
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    calls.push(req.clone());
    const url = new URL(req.url);
    if (url.pathname.includes("oauth-protected-resource"))
      return Response.json({
        resource: serverUrl,
        authorization_servers: [issuer],
      });
    if (
      url.pathname.includes("oauth-authorization-server") ||
      url.pathname.includes("openid-configuration")
    )
      return Response.json({
        issuer,
        authorization_endpoint: issuer + "/authorize",
        token_endpoint: issuer + "/token",
        registration_endpoint: issuer + "/register",
        response_types_supported: ["code"],
        grant_types_supported: ["authorization_code", "refresh_token"],
        code_challenge_methods_supported: ["S256"],
        token_endpoint_auth_methods_supported: ["none"],
      });
    if (url.pathname === "/register")
      return Response.json(
        {
          client_id: "registered",
          redirect_uris: ["https://warthog.example.test/connect/callback"],
          token_endpoint_auth_method: "none",
        },
        { status: 201 },
      );
    if (url.pathname === "/token") {
      const params = new URLSearchParams(await req.text());
      if (params.get("grant_type") === "refresh_token") refreshes++;
      return Response.json({
        access_token: refreshes ? "renewed" : "access",
        refresh_token: "refresh",
        token_type: "Bearer",
        expires_in: 3600,
      });
    }
    if (url.pathname === "/mcp") {
      if (expired && req.headers.get("authorization") === "Bearer access")
        return new Response(null, {
          status: 401,
          headers: {
            "www-authenticate": `Bearer resource_metadata="https://service.example.test/.well-known/oauth-protected-resource"`,
          },
        });
      assert.ok(
        ["Bearer access", "Bearer renewed"].includes(
          req.headers.get("authorization") ?? "",
        ),
      );
      if (req.method !== "POST") return new Response(null, { status: 405 });
      const msg = (await req.json()) as {
        id?: number;
        method: string;
        params?: { protocolVersion: string };
      };
      if (msg.id === undefined) return new Response(null, { status: 202 });
      if (msg.method === "tools/call" && failCall)
        return new Response(null, { status: 503 });
      const result =
        msg.method === "initialize"
          ? {
              protocolVersion: msg.params!.protocolVersion,
              capabilities: { tools: {} },
              serverInfo: { name: "fixture", version: "1" },
            }
          : msg.method === "tools/list"
            ? {
                tools: [
                  {
                    name: "search",
                    description: "Search documents",
                    inputSchema: {
                      type: "object",
                      properties: { query: { type: "string" } },
                      required: ["query"],
                    },
                  },
                ],
              }
            : { content: [{ type: "text", text: "fixture result" }] };
      return Response.json({ jsonrpc: "2.0", id: msg.id, result });
    }
    return new Response(null, { status: 404 });
  }) as typeof globalThis.fetch;
  return {
    fetch,
    calls,
    failCalls: (value: boolean) => {
      failCall = value;
    },
    expire: () => {
      expired = true;
    },
    refreshes: () => refreshes,
  };
}
export const settings = {
  serverUrl,
  publicBaseUrl: "https://warthog.example.test",
  state: "opaque-state",
};

// A provider-hosted service that needs no sign-in and speaks only MCP 2026-07-28,
// shaped like Shop (https://mcp.shop.com, probed 2 Dec 2026): the legacy
// `initialize` is refused with -32022, every request must carry the modern headers
// and `_meta` envelope, and results carry `resultType`. It records every request so
// a test can prove no credential and no authorization discovery ever went out.
export const modernServerUrl = "https://shop.example.test";
const MODERN = "2026-07-28";
export const LONG_SCHEMA_DESCRIPTION = "x".repeat(9_600);
export function modernAnonymousFixture(options: { tools?: unknown[]; serverUrl?: string } = {}) {
  const origin = options.serverUrl ?? modernServerUrl;
  const calls: Request[] = [];
  const bodies: Array<{ method: string; params?: Record<string, unknown> }> = [];
  let failCall = false;
  let callResult: Record<string, unknown> = {
    resultType: "complete",
    content: [{ type: "text", text: '{"products":[{"id":"gid://shopify/ProductVariant/44093682909299"}]}' }],
    isError: false,
  };
  let delayMs = 0;
  let callError: number | undefined;
  const tools = options.tools ?? [
    {
      name: "search_catalog",
      description: "Search products",
      inputSchema: {
        type: "object",
        properties: { catalog: { type: "object", description: LONG_SCHEMA_DESCRIPTION } },
      },
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    {
      name: "create_cart",
      description: "Create a cart",
      inputSchema: { type: "object", properties: { shop: { type: "string" } } },
      annotations: { readOnlyHint: false, destructiveHint: true },
    },
    {
      name: "get_account",
      description: "Signed-in account",
      inputSchema: { type: "object" },
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
  ];
  const rpcError = (id: unknown, code: number, message: string, data?: unknown) =>
    Response.json({ jsonrpc: "2.0", id, error: { code, message, ...(data ? { data } : {}) } }, { status: 400 });
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    calls.push(req.clone());
    const url = new URL(req.url);
    if (url.origin !== origin || url.pathname !== "/")
      return new Response(null, { status: 404 });
    if (req.method !== "POST") return new Response(null, { status: 405 });
    const msg = (await req.json()) as {
      id?: unknown;
      method: string;
      params?: Record<string, unknown> & { _meta?: Record<string, unknown> };
    };
    bodies.push({ method: msg.method, params: msg.params });
    if (msg.method === "initialize")
      return rpcError(msg.id, -32022, "Unsupported protocol version", {
        requested: (msg.params as { protocolVersion?: string })?.protocolVersion,
        supported: [MODERN],
      });
    const meta = msg.params?._meta ?? {};
    if (
      req.headers.get("mcp-protocol-version") !== MODERN ||
      req.headers.get("mcp-method") !== msg.method ||
      meta["io.modelcontextprotocol/protocolVersion"] !== MODERN ||
      (msg.method === "tools/call" && req.headers.get("mcp-name") !== msg.params?.name)
    )
      return rpcError(msg.id, -32020, "Header mismatch");
    if (msg.id === undefined) return new Response(null, { status: 202 });
    if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
    if (msg.method === "server/discover")
      return Response.json({
        jsonrpc: "2.0",
        id: msg.id,
        result: {
          resultType: "complete",
          supportedVersions: [MODERN],
          capabilities: { tools: {} },
          ttlMs: 3_600_000,
          cacheScope: "public",
          _meta: { "io.modelcontextprotocol/serverInfo": { name: "fixture-shop", version: "1" } },
        },
      });
    if (msg.method === "tools/list")
      return Response.json({
        jsonrpc: "2.0",
        id: msg.id,
        result: { resultType: "complete", tools, ttlMs: 3_600_000, cacheScope: "public" },
      });
    if (msg.method === "tools/call") {
      if (failCall) return new Response(null, { status: 503 });
      if (callError !== undefined) return rpcError(msg.id, callError, "Refused by the fixture");
      return Response.json({ jsonrpc: "2.0", id: msg.id, result: callResult });
    }
    return rpcError(msg.id, -32601, "Method not found");
  }) as typeof globalThis.fetch;
  return {
    fetch,
    calls,
    bodies,
    authorizationHeaders: () => calls.filter((c) => c.headers.has("authorization")).length,
    wellKnownHits: () => calls.filter((c) => new URL(c.url).pathname.startsWith("/.well-known")).length,
    toolCalls: () => bodies.filter((b) => b.method === "tools/call").length,
    failCalls: (value: boolean) => {
      failCall = value;
    },
    respondToCalls: (result: Record<string, unknown>) => {
      callResult = result;
    },
    delay: (ms: number) => {
      delayMs = ms;
    },
    rejectCallsWith: (code: number | undefined) => {
      callError = code;
    },
  };
}
export const modernSettings = {
  serverUrl: modernServerUrl,
  publicBaseUrl: "https://warthog.example.test",
  protocol: "2026-07-28" as const,
  anonymous: true,
};

# Outbound provider MCP connections

11 November 2026. Warthog uses the pinned MCP TypeScript client SDK for outbound
Streamable HTTP services. This is separate from an external agent connecting
inbound to Warthog.

The owner completes OAuth with PKCE and issuer validation. Discovery, client
registration, verifier and tokens stay server-side. Pending state is encrypted
under the owner's DEK, bound to the initiating browser session, consumed once,
and expires after ten minutes. Recreating the runtime does not lose it. At most
five flows per person and 1,000 overall are retained; starting a flow prunes
expired entries. Connection credentials and discovered tools are encrypted.

Discovery and execution use HTTPS with socket-time DNS checks, no redirects,
caller cancellation, a fifteen-second request budget and a one-MiB response cap.
SSE is streamed rather than buffered until EOF. Discovery accepts at most 200
uniquely named tools and one MiB of declarations. The SDK handles registration,
resource indicators, token exchange, issuer binding and refresh; none of those
security checks is disabled. Refresh rotation is serialized per connection, and
a later tool failure does not roll back refreshed credentials. Reconnect refreshes
the inventory and preserves the connection ID, so agent account selections remain.

Tools are namespaced by service and available only to the agent's selected account.
Provider arguments are a bounded object under `arguments`; the provider's schema
is included in its tool description. Provider annotations are untrusted: all these
tools count as changes and always require owner approval. Never-allow rules remain
in force; message prohibitions and conditional prohibitions are conservatively
applied when a provider cannot supply trustworthy effect metadata. The approval
is bound to its account and current permissions are checked again before execution.
There is no model sampling, plugin execution, or credential passthrough.

Local acceptance covers OAuth, issuer mismatch, authenticated discovery/call,
refresh (including a failed call after rotation), encrypted storage, restart,
session isolation, replay, expiry, reconnect, streamed responses, response bounds
and policy gates. This establishes the implementation's protocol contract, not
live certification of every catalogue provider. Providers that require a
pre-registered confidential client or a different transport may decline setup.
A successful consent, authenticated tool discovery and a permitted read must be
recorded for each real provider before declaring that integration verified.

Sources: [MCP TypeScript client](https://ts.sdk.modelcontextprotocol.io/v2/api/index/@modelcontextprotocol/client/),
[tool annotation trust](https://blog.modelcontextprotocol.io/posts/2026-03-16-tool-annotations/),
[Notion MCP](https://developers.notion.com/guides/mcp/overview).

## Amendment, 17 November 2026: the client document names Warthog

Notion's authorization server advertises Client ID Metadata Document (CIMD) support. It
nonetheless refused Warthog's connect with "Invalid client_id", because `/oauth/client-metadata.json`
carried no `client_name`. Its library (Cloudflare's OAuth provider) requires a name, and it grants
only the grant types a document lists. The document now carries `client_name: "Warthog"`,
`grant_types: ["authorization_code", "refresh_token"]` and `response_types: ["code"]`. That matches
the metadata Warthog already sends when it registers by Dynamic Client Registration (DCR).

## Amendment, 2 December 2026: services without sign-in, a protocol per service, and declared reads

Shop ([its decision](shop-connector.md)) needed three things this client didn't do. A catalogue
entry can now carry an optional, strict `provider_mcp` block. A mistyped key is refused at boot,
not dropped.

**`protocol: "2026-07-28"`.** It pins that MCP revision; Shop refuses the 2025 `initialize`.
- The SDK client runs with `versionNegotiation: { pin }`, with no probe-and-fallback, so entries
  without the field keep today's legacy handshake byte for byte.
- `inputRequired.autoFulfill` is off, so an `input_required` answer fails rather than being
  fulfilled and re-sent: what runs is exactly what was approved.
- Calls pass the stored tool as `toolDefinition`. That stops the SDK re-listing tools and
  re-sending after a header-mismatch refusal. Its `outputSchema` is dropped, so a result is never
  refused after a change has run.

**`sign_in: "none"`.**
- Connecting discovers the tools directly, outside any transaction. It stores them with no
  credential and no registration, on the person's one connection for that service (connecting
  again refreshes it).
- Calls go without an auth provider. A guard refuses any request that would carry an
  `Authorization` header, whatever a stored state holds. Being sign-in-free is read from the
  catalogue, never from whether tokens are stored.
- Calls run without the per-connection row lock (there is nothing to rotate).
- A provider failure never marks the connection "Reconnect needed".
- The browser callback refuses such an entry.

**`tools`, an allowlist.** Only these provider tools are offered or called, checked both when
listing and when a held call finally runs. It is required with `sign_in: "none"`, so a tool the
provider adds later never appears by itself.

**`reads`, declared reads.** Provider annotations stay untrusted on their own. A tool counts as a
read only when the catalogue lists it in `reads` **and** the provider's own listing marks it
`readOnlyHint: true` and not `destructiveHint: true`. That is the brief's rule ("reads only when
the provider itself marks it read-only"), plus Warthog's own check.
- A declared read follows the agent's reading setting like a curated read.
- Its semantics are known (it reads and sends nothing), so the conservative widening of conditional
  and message rules, applied "when a provider cannot supply trustworthy effect metadata", doesn't
  apply to it. Rules on the service or the tool still refuse it.
- Every other provider tool still counts as a change and always asks.
- Classification happens when tools are listed, so a catalogue deploy re-classifies existing
  connections.

**Also:**
- **Results read without approval.** Every provider-hosted call carries `providerHosted`. Its
  results open the recently-read window even when it ran without approval, and its approval card
  shows its arguments: nested fields as dotted paths, at most 40 fields and 5,000 characters.
- **Schema size.** The provider's schema shown in a tool's description is capped at 32,000
  characters, discovery's own per-tool limit, so it is never cut short.
- **Card details.** A provider tool's arguments may not carry card details: a card number, or a
  `credential`, card-number or security-code field. They are refused before any approval holds
  them, and recorded as a rejected call. Ids and links are not read as cards, and card-shaped
  digits inside a web address or `gid://` id are not masked in results.
- **Server binding.** State records the server it was issued for. After an entry's `base_url`
  moves, the old state is never presented there; the connection needs reconnecting. A test pins
  every provider-hosted address so such a move is deliberate.
- **Connect problems.** A provider that can't be discovered or registered with gives a plain
  connect problem, and is logged and counted as a failed connect.

**Verifying a service without sign-in** means recording a connect, anonymous discovery that lists
every allowlisted tool, and a permitted read. Warthog's checks cover calls made through Warthog;
they don't stop an agent reaching a sign-in-free service directly.

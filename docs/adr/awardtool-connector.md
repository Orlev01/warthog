# AwardTool connector

Decision date: 22 December 2026.

Muse asked the founder to connect AwardTool. The founder asked for it in Warthog instead: sign in
to AwardTool once, in Warthog, and every agent reaches it through Warthog's `/mcp`, under the same
grants, approvals and activity record as any other service. This records what AwardTool offers
and what Warthog built.

## What AwardTool offers (checked 22 December 2026)

AwardTool finds flights bookable with airline miles and credit card points. Its MCP server is
`https://connect.awardtool.com/mcp` (Streamable HTTP). Claude, ChatGPT, Gemini CLI, Grok and Muse
list it; the Claude directory listing dates from 14 November 2026.

- **Sign-in is required.** Without a token, `initialize` returns 401 with a `WWW-Authenticate`
  pointing at `/.well-known/oauth-protected-resource/mcp`. That resource names
  `https://connect.awardtool.com` as its authorization server, with one scope, `panorama:read`.
- **Registration is dynamic.** The authorization server has a `registration_endpoint` and no CIMD
  flag, so Warthog uses DCR. Its metadata lists only `client_secret_post` and
  `client_secret_basic` for the token endpoint. Even so, a registration with Warthog's own
  metadata (`token_endpoint_auth_method: "none"`) was accepted as a public client
  (`application_type: "native"`). PKCE is S256. Refresh and revocation are supported.
- **It only looks things up.** It has no booking, points-transfer or account-change tools. Each
  result links to the same search on AwardTool's website.
- **The AwardTool account sets the limits.** A free account works. Some searches (seat maps,
  first-class filters) need AwardTool Pro. A daily limit resets at midnight Pacific time.

## Decision

**An `awardtool` catalogue entry** (`catalogue/connectors/awardtool.json`): provider-hosted, signed
in with the person's own AwardTool account, on the legacy protocol negotiation. Category `travel`
(the Travel group). AwardTool lists eight tools (live, 22 December 2026). Warthog offers all eight,
through an allowlist, so a tool AwardTool adds later doesn't appear by itself:

| Tool | AwardTool marks it | Declared read | Warthog today |
|---|---|---|---|
| `search_award_flights` | read-only | yes | read |
| `get_refresh_results` | read-only | yes | read |
| `get_seat_map` | read-only | yes | read |
| `get_my_account` | read-only | yes | read |
| `get_awardtool_help` | read-only | yes | read |
| `search_award_routes` | not read-only | yes | asks each time |
| `get_route_flights` | not read-only | yes | asks each time |
| `search_realtime_flights` | not read-only | no | asks each time |

None is marked destructive. A tool counts as a read only when AwardTool also marks it read-only
([provider MCP decision](provider-mcp-client.md), amendment of 2 December 2026).

**Asking for the route search.** `search_award_routes` is AwardTool's main search (one result per
day, route and program), and `get_route_flights` opens one of its results. Neither changes
anything that is the person's, but AwardTool marks both as more than reading, probably because they
spend the account's daily allowance. The founder chose (22 December 2026) to keep the brief's rule
and ask each time, rather than let the catalogue override AwardTool. Both are declared reads, so
they become reads as soon as AwardTool marks them read-only and the person reconnects.
`search_award_flights`, which runs freely, returns the same points, taxes, transfer partners and
airline booking link for each flight.

**Live checks always ask.** `search_realtime_flights` checks one itinerary live. AwardTool tells
agents never to run it without the person asking or agreeing, so it is not a declared read and asks
even if AwardTool later marks it read-only.

**Privacy page.** A new section, "Award flights through AwardTool", covers what goes to AwardTool,
that nothing is booked through it, and what Warthog keeps.

**No engine change.** Signed-in provider services already worked this way. The entry is data plus
the reviewed-address pin in `catalogue.seed-provider-mcp.test.ts`.

## Verification

Recorded in `docs/audit/awardtool-connector-acceptance-2026-12-22.md`.

## Not done

- **Revoking AwardTool's tokens on disconnect.** Disconnect deletes the stored credentials, but
  revokes provider tokens only for `oauth2` services. A signed-in `provider_mcp` service's tokens
  stay valid at the provider until they expire. Nobody holds them once Warthog forgets them. This
  applies to every signed-in provider service. AwardTool's revoke endpoint also needs a client
  secret, so a public client couldn't revoke there anyway (`client_secret: Field required`).
- **Asking AwardTool** to mark `search_award_routes` and `get_route_flights` read-only, if they only
  read.
- **Booking.** AwardTool doesn't book. An agent gives the person the airline's own page.
- **An AwardTool brand mark.**

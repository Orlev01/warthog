# AwardTool connector: live acceptance before merge — 22 December 2026

Branch `claude/awardtool-connector` (from `main` `5b0cebb`), before review. This isn't a release
record. Raw captures are in `release-evidence/2026-12-22-awardtool-dev-5b0cebb/`, outside the
repository.

## How it was run

- **Real code, live AwardTool.** A script ran Warthog's own code against the live
  `https://connect.awardtool.com/mcp`. The founder signed in with their AwardTool account in their
  own browser. The code in play:
  - the provider runtime's `begin`, `take` and `complete` (DCR, PKCE, token exchange, discovery);
  - the MCP dispatch with its policy pipeline, result guard and activity record;
  - the SSRF-guarded fetch.
- **What was left out.** It used a PGlite database and an agent seeded with "reads: allowed,
  changes: ask me first". It didn't go through the Next.js server, the portal or an agent's OAuth
  bearer; those layers are unchanged and covered by the suite.
- **Loopback callback.** The SDK refuses a non-https client metadata address, so the script ran
  with `PUBLIC_BASE_URL=https://127.0.0.1:8977` and served the callback with a short-lived
  self-signed certificate.

## Observed (AwardTool)

**Sign-in and registration.**
- The sign-in went to `connect.awardtool.com/authorize` with scope `panorama:read`, resource
  `https://connect.awardtool.com/mcp` and PKCE S256.
- DCR registered Warthog's metadata as a public client (`token_endpoint_auth_method: none`), even
  though the server's metadata lists only secret-based methods.
- The token exchange returned a one-hour access token and a refresh token. The connection was
  stored as connected.

**Discovery.** It ran on the legacy negotiation and listed eight tools. All eight are offered:
- Read: `search_award_flights`, `get_refresh_results`, `get_seat_map`, `get_my_account`.
- Ask each time: `search_award_routes`, `get_route_flights` and `search_realtime_flights`, which
  AwardTool marks `readOnlyHint: false` (not destructive).
- `get_awardtool_help` (read-only) wasn't yet allowlisted during the run, which led to adding it.
- The agent's `tools/list` showed each tool's read-only hint as classified.

**A permitted read.** `search_award_flights` from SYD to HND or NRT, 1–7 March 2027, ran without
approval. It returned Air Canada Aeroplan itineraries, such as 50,000 points in economy on 7 March
via Bangkok (TG472, TG676), with taxes, transfer partners and Aeroplan's booking link.

**Held and refused.**
- `search_award_routes` with the same places and dates was held for approval. Nothing went to
  AwardTool.
- `get_awardtool_help` was refused as not found, because it wasn't on the allowlist at the time.

**Activity.** In order: `connection_change` connected, `client_observed`, `tool_call`
`search_award_flights` executed, `tool_call` `search_award_routes` pending approval, and
`tool_rejected` refused.

**Revocation.** The script's revoke of its own tokens returned 400. AwardTool's revoke needs
`client_secret`, which a public client doesn't have. The tokens lived only in the script's
in-memory database. The access token lapses after an hour; the refresh token's lifetime isn't
known.

## Not verified

- Refresh after the hour, reconnect, a provider error, and the account identity.
- The portal's connect button and callback with AwardTool (the same runtime calls, unchanged).
- An outside agent (Muse) calling through Warthog's `/mcp`.

# Shop connector: live acceptance before merge — 2 December 2026

Branch `claude/shop-connector` (from `main` `bb93041`), before review. This isn't a release record.
Raw captures are in `release-evidence/2026-12-02-shop-connector-dev-bb93041/`, outside the
repository.

## How it was run

- **Real code, live Shop.** A script ran Warthog's own code against the live
  `https://mcp.shop.com`, with no sign-in. The code in play:
  - the provider runtime's connect;
  - the MCP dispatch with its policy pipeline, result guard and activity record;
  - the SSRF-guarded fetch.
- **What was left out.** It used a PGlite database and an agent seeded with "reads: allowed,
  changes: ask me first". It didn't go through the Next.js server, the portal or an agent's OAuth
  bearer; those layers are unchanged and covered by the suite.

## Observed (Shop)

**Connect.** One step and no redirect; it returned `notice=connected`.
- Discovery ran on MCP `2026-07-28` and listed Shop's 23 tools.
- Warthog offers the 12 allowlisted ones. Reads: `search_catalog`, `lookup_catalog`, `get_product`,
  `search_locations`, `lookup_locations`, `get_cart` and `get_checkout`.
- `ask_business`, `create_cart`, `update_cart`, `create_checkout` and `update_checkout` count as
  changes.
- The agent's `tools/list` shows the 12, each read with `readOnlyHint: true`.

**A permitted read.**
- **Search:** "Sony WH-1000XM5" with `address_country: AU, currency: AUD` ran without approval. It
  returned JB Hi-Fi Australia (`prod-jbhifi.myshopify.com`) at AUD 799.00, and JB Hi-Fi New
  Zealand at NZD 399.00.
- **Ids:** variant ids such as `gid://shopify/ProductVariant/40365373751370` reached the agent
  unmasked.
- **Lookup:** `lookup_catalog` resolved a JB Hi-Fi product page URL.

**Held and refused.**
- `create_checkout` and `ask_business` were held for approval; nothing was sent to Shop.
- `complete_checkout` was refused, because it isn't offered.

**Activity.**
- `connected`;
- two executed reads;
- two `pending_approval` calls;
- one `tool_rejected` for the tool that isn't offered.

## Shopify store-admin server

- `https://setup.shopify.com/mcp` answers. The old `https://mcp.shopify.com/mcp` returns 404.
- Its protected-resource metadata names `https://setup.shopify.com/auth`, which supports CIMD and
  has no registration endpoint.
- Warthog's sign-in start produced a valid authorization URL at `setup.shopify.com/oauth/authorize`:
  - Warthog's client-metadata document as `client_id`;
  - PKCE S256;
  - the server as `resource`;
  - Shopify's 37 advertised scopes.
- **Not verified:** Shopify accepting the client, a store owner's consent, authenticated discovery
  and a read. This needs a Shopify store owner.

## Not verified

- **Buying end to end:** an approved checkout, then `continue_url`, then a released card at the
  shop.
- **Reconnect and errors:** "Refresh tools" against the live server, and Shop's error and
  rate-limit behaviour.
- **Agent clients:** how Claude, ChatGPT and others show the longer provider schemas, now up to
  32,000 characters.

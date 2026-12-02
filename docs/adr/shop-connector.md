# Shop connector

Decision date: 2 December 2026.

The founder asked whether Warthog could connect Amazon "and any other marketplace MCPs while you're
at it" (Temu, eBay, Walmart, AliExpress, Facebook Marketplace, Kogan, ASOS, THE ICONIC and so on),
then to plan and build what is possible. This records what the marketplaces allow, what Warthog
built, and what it left out. The engine changes it needed are in the
[provider MCP decision](provider-mcp-client.md), amendment of 2 December 2026.

## What the marketplaces allow (checked 30 November – 2 December 2026)

Shopify's **Shop MCP** (`https://mcp.shop.com`, launched 13 October 2026) is the only shopping
server an outside agent host can use today. It searches the Shopify Catalog: every Shopify store,
JB Hi-Fi included. Asked for Australia it returned products in Australian dollars. Its search,
store, cart and checkout tools work **without sign-in**. Signing in (scope `personal_agent`, at
accounts.shop.app) adds the person's Shop account, orders, Shop Pay and spend requests. A Shopify
staff reply on 25 November 2026 said Shopify isn't granting that scope to other apps and has no way
to ask for it, so Warthog connects without sign-in.

The others are not usable now:

- **Amazon:**
  - The Australian Conditions of Use (§24) restrict AI agents, and its robots.txt blocks Claude and
    ChatGPT agents.
  - Its affiliate Creators API only searches, and needs ongoing referral sales.
  - The Amazon Ads MCP needs a Login with Amazon app that Amazon has approved for the Ads API.
  - The Selling Partner MCP is a US beta open only to the clients Amazon chooses.
- **eBay:**
  - No hosted MCP.
  - Seller tools need eBay's own sign-in, with an app the founder registers.
  - Checkout is a partner-only API.
  - The US User Agreement bans buy-for-me agents.
- **Walmart:** the agent gateway is an invite-only US beta, and its terms bar agents from receiving
  card numbers.
- **Seller-only APIs behind an approval:** Temu, Shein, Kogan and THE ICONIC (their Google
  checkout endpoints take only Google Pay), Etsy (commercial access is reviewed) and Depop.
- **No API at all:** Facebook Marketplace, ASOS, Gumtree, Myer, Bunnings, Woolworths and Coles.
- **Not in Australia:** Vinted and Zalando.
- **Closed:** Catch.
- **AliExpress:** a read-only affiliate API needing signed requests, which Warthog doesn't make.

Unofficial scraper servers exist for most of these. They break the sites' terms, put the person's
account at risk, and are usually paid, so Warthog doesn't use them.

## Decision

**A `shop` catalogue entry** (`catalogue/connectors/shop.json`): provider-hosted, no sign-in, MCP
2026-07-28 (Shop accepts no other version). Of Shop's 23 tools, Warthog offers 12:

| Tool | Class | Why |
|---|---|---|
| `search_catalog`, `lookup_catalog`, `get_product` | read | Search the public catalogue; change nothing. |
| `search_locations`, `lookup_locations` | read | A shop's public store list; send a place or postcode, as a search would. |
| `get_cart`, `get_checkout` | read | Read back what the agent made. Shop tells agents to read before every update, so asking each time would double every approval. |
| `create_cart`, `update_cart`, `create_checkout`, `update_checkout` | always asks | They create or change something at a shop, and may carry the person's email and delivery address. |
| `ask_business` | always asks | It sends the person's own question to a named shop: a message, though Shop marks it read-only. |

Each read is also marked read-only and non-destructive by Shop itself (live, 2 December 2026).
Warthog counts a tool as a read only when both say so.

Not offered:
- `complete_checkout`. Paying through Warthog is out of scope, and its payment field could carry a
  card through Warthog.
- `submit_feedback`. It reports to Shopify's team, and Shop tells agents to send it unasked.
- The nine signed-in tools: `get_account`, `search_orders`, `get_order` and the six spend
  permission and spend request tools.

**How buying works.**
1. The agent searches.
2. With the person's approval, it creates a checkout at the shop.
3. It opens the shop's own `continue_url`.
4. It pays there with a card it asks Warthog to release (`request_card`), under the person's
   existing card rules and approval.

Card details never go through Shop's tools: Warthog refuses a provider call whose arguments carry
them.

**Shopify.** `shopify.json` pointed at `https://mcp.shopify.com/mcp`, which returns 404, and listed
tool names Shopify never had. It now points at Shopify's store-admin server,
`https://setup.shopify.com/mcp`. That server is live and supports CIMD; Shopify's docs call it
"coming soon". Its aliases now name running a store ("shopify admin", "shopify store"), and "shopify
stores" (shopping) belongs to Shop.

**eBay.** Its instructions now say that the token it asks for lasts two hours. Rebuilding it on
eBay's own sign-in is left for later (below).

**Privacy page.** A new section, "Shopping through Shop", covers:
- what goes to Shopify and the shop;
- that nothing is sent without approval except look-ups;
- that Warthog keeps no Shop credentials;
- that payment happens on the shop's own page.

## Verification

Recorded in `docs/audit/shop-connector-acceptance-2026-12-02.md` and
`src/domain/catalogue/verification.ts`:
- Live: anonymous discovery on 2026-07-28 and a permitted read.
- Not yet: buying end to end.
- Shopify's store-admin server: only shown to answer 401 with resource metadata (not 404). Sign-in,
  discovery and a read need a store owner, so it stays unverified.

## Not done

- **Signed-in Shop** (orders, Shop Pay, saved addresses, spend requests): waits until Shopify grants
  the scope.
- **Binding carts and checkouts to the connection.** Shop's cart and checkout ids work for anyone
  who holds them. Merchant text could steer an agent to `update_checkout` someone else's checkout
  with the person's details. That call always asks first, and the approval card shows every field,
  but the person can't tell whose checkout an id is.
- **Tying a released card to the agent's own checkout.** The card request names a merchant and an
  amount, not the `continue_url`.
- **Detecting a declared read's schema changing under the same name.** Warthog re-checks Shop's
  read-only marking on every listing, but can't see what the server does.
- **A shared rate limit for Shop.** Every Warthog user reaches Shop from the same address without
  sign-in.
- **Amazon Ads:** needs a pre-registered client and Amazon's account headers.
- **eBay on its own sign-in:** needs a registered app, its RuName, account-deletion notifications
  and a terms review.
- **A Shop brand mark.**

// The Shop entry (docs/adr/shop-connector.md): exactly which of Shop's tools Warthog offers,
// which count as reads, and what is never offered — checked against the 23 tools Shop's
// server listed without sign-in on 2 December 2026.
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { loadCatalogue } from "./catalogue";
import { matchesRequest } from "../../domain/catalogue/match";

const SHOP_LIVE_TOOLS = [
  "create_checkout", "get_checkout", "update_checkout", "complete_checkout", "create_cart", "get_cart", "update_cart",
  "get_order", "search_catalog", "lookup_catalog", "get_product", "search_locations", "lookup_locations", "ask_business",
  "search_orders", "get_account", "create_spend_permission", "create_spend_request", "get_spend_request",
  "update_spend_request", "cancel_spend_request", "complete_spend_request", "submit_feedback",
];

const catalogue = loadCatalogue({ dir: join(process.cwd(), "catalogue", "connectors"), isOAuthClientConfigured: () => false });
const shop = catalogue.get("shop")!;

test("Shop offers its search, store, cart and checkout tools, each a real Shop tool", () => {
  const tools = shop.provider_mcp!.tools!;
  for (const tool of tools) assert.ok(SHOP_LIVE_TOOLS.includes(tool), tool);
  assert.deepEqual([...tools].sort(), [
    "ask_business", "create_cart", "create_checkout", "get_cart", "get_checkout", "get_product", "lookup_catalog",
    "lookup_locations", "search_catalog", "search_locations", "update_cart", "update_checkout",
  ]);
});

test("only look-ups are reads; questions to a shop and cart or checkout changes always ask first", () => {
  assert.deepEqual([...shop.provider_mcp!.reads!].sort(), [
    "get_cart", "get_checkout", "get_product", "lookup_catalog", "lookup_locations", "search_catalog", "search_locations",
  ]);
  for (const asks of ["ask_business", "create_cart", "update_cart", "create_checkout", "update_checkout"])
    assert.ok(!shop.provider_mcp!.reads!.includes(asks), asks);
});

test("paying, feedback and signed-in Shop tools are never offered", () => {
  for (const never of ["complete_checkout", "submit_feedback", "get_account", "search_orders", "get_order",
    "create_spend_permission", "create_spend_request", "get_spend_request", "update_spend_request",
    "cancel_spend_request", "complete_spend_request"])
    assert.ok(!shop.provider_mcp!.tools!.includes(never), never);
});

test("a request for Shop Pay, which Warthog can't offer, is not answered with Shop", () => {
  for (const entry of catalogue.all()) assert.equal(matchesRequest("Shop Pay", entry), false, entry.id);
  assert.equal(matchesRequest("Shop", shop), true);
  assert.equal(matchesRequest("shopify stores", shop), true);
  assert.equal(matchesRequest("shopify store", catalogue.get("shopify")!), true);
});

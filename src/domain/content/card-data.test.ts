// What a provider tool's arguments may not carry: card details. Warthog releases a card for
// the person to pay on a merchant's own page; it never passes one to a provider-hosted tool
// (brief: no payment processing; never store card numbers), so the arguments are refused
// before any approval holds them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { carriesCardData } from "./card-data";

test("a card number anywhere in the arguments is card data", () => {
  assert.equal(carriesCardData({ note: "use 4111 1111 1111 1111" }), true);
  assert.equal(carriesCardData({ payment: { instruments: [{ number: "4111111111111111" }] } }), true);
  assert.equal(carriesCardData({ deep: [{ value: 4111111111111111 }] }), true);
});

test("a card or security-code field holding anything is card data", () => {
  assert.equal(carriesCardData({ payment: { instruments: [{ credential: { type: "card", token: "x" } }] } }), true);
  for (const key of ["card_number", "cardNumber", "pan", "cvc", "cvv", "CVV2", "security_code"]) {
    assert.equal(carriesCardData({ checkout: { [key]: "123" } }), true, key);
  }
  assert.equal(carriesCardData({ payment: { credential: null } }), false, "an empty field carries nothing");
});

test("Shopify ids, web addresses and ordinary shopping input are not card data", () => {
  assert.equal(
    carriesCardData({
      shop: "buymobile.com.au",
      cart: { line_items: [{ item: { id: "gid://shopify/ProductVariant/44093682909299" }, quantity: 1 }] },
      variant_id: "44093682909299",
      link: "https://buymobile.com.au/products/jbl?variant=44093682909299",
      catalog: { query: "noise cancelling headphones", context: { address_country: "AU", currency: "AUD", postal_code: "2000" } },
      buyer: { email: "person@example.com", phone_number: "+61 400 000 000" },
    }),
    false,
  );
});

test("arguments nested beyond any real request are refused rather than walked", () => {
  let deep: Record<string, unknown> = { leaf: "x" };
  for (let i = 0; i < 60; i++) deep = { next: deep };
  assert.equal(carriesCardData(deep), true);
});

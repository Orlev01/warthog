import { test } from "node:test";
import assert from "node:assert/strict";
import { connectorVerification } from "./verification";

test("Shop's live record says what was observed on 2 December 2026 and that buying isn't verified", () => {
  const shop = connectorVerification("shop");
  assert.equal(shop.local, "protocol_tested");
  assert.equal(shop.live?.testedAt, "2026-12-02");
  assert.equal(shop.live?.read, "observed");
  assert.equal(shop.label, "Live search verified 2 Dec 2026 · buying not verified");
  // Shopify's store-admin server has no live record: it needs a store owner to sign in.
  assert.equal(connectorVerification("shopify").live, null);
});

test("AwardTool's live record says what was observed on 22 December 2026 and that refresh isn't verified", () => {
  const awardtool = connectorVerification("awardtool");
  assert.equal(awardtool.live?.testedAt, "2026-12-22");
  assert.equal(awardtool.live?.connect, "observed");
  assert.equal(awardtool.live?.read, "observed");
  assert.equal(awardtool.live?.writeApproval, "observed");
  assert.equal(awardtool.live?.revoke, "unverified");
  assert.equal(awardtool.label, "Live search verified 22 Dec 2026 · refresh not verified");
});

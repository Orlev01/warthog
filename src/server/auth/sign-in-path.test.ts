import { test } from "node:test";
import assert from "node:assert/strict";

import { withPageRequest } from "../../test/page-request";
import { RETURN_PATH_HEADER } from "./return-path";
import { signInPath } from "./sign-in-path";

test("member pages return to their requested view after sign-in", async () => {
  for (const path of [
    "/agents/own-agent?section=controls", "/connectors?view=catalogue", "/vault/cards",
    "/skills?view=import", "/memory?query=holiday", "/life-admin/items/own-item",
    "/activity?outcome=denied", "/spending?period=month", "/rules", "/household",
    "/settings/security", "/settings/data", "/settings/agents", "/contact",
  ]) {
    const location = await withPageRequest(path, undefined, () => signInPath(), { [RETURN_PATH_HEADER]: path });
    const url = new URL(location, "https://warthog.example");
    assert.equal(url.pathname, "/signin");
    assert.equal(url.searchParams.get("next"), path);
    assert.deepEqual([...url.searchParams.keys()], ["next"], "only navigation state is retained, never form submissions");
  }
});

test("missing or unsafe return metadata cannot leave the site or loop through sign-in", async () => {
  for (const value of [undefined, "https://evil.test", "//evil.test", "/%2e//evil.test", "/signin?next=%2Fvault"]) {
    const header = value === undefined ? {} : { [RETURN_PATH_HEADER]: value };
    assert.equal(await withPageRequest("/vault", undefined, () => signInPath(), header), "/signin");
  }
});

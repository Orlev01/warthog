import { test } from "node:test";
import assert from "node:assert/strict";

import { isSessionExpiredResponse, SessionExpiredError } from "./session-expired";

test("session expiry is distinct from invalid credentials and network failures", async () => {
  for (const error of ["invalid_assertion", "invalid_code"]) {
    assert.equal(await isSessionExpiredResponse(Response.json({ error }, { status: 401 })), false);
  }
  for (const response of [Response.json({ error: "unauthenticated" }, { status: 401 }), new Response("", { status: 401 })]) {
    assert.equal(await isSessionExpiredResponse(response), true);
  }
  assert.equal(await isSessionExpiredResponse(Response.json({ error: "forbidden" }, { status: 403 })), false);
  assert.equal(await isSessionExpiredResponse(null), false);
  assert.match(new SessionExpiredError().message, /sign in/i);
});

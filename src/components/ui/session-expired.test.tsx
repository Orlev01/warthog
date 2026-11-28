import * as React from "react";
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";

import { SessionExpiredNotice } from "./session-expired";

test("session expiry gives a safe navigation link and never an action replay", () => {
  const markup = renderToStaticMarkup(<SessionExpiredNotice returnTo="/inbox?approval=own-request" />);
  assert.match(markup, /role="alert"/);
  assert.match(markup, /href="\/signin\?next=%2Finbox%3Fapproval%3Down-request"/);
  assert.match(markup, /Sign in again/);
  assert.doesNotMatch(markup, /<form|<input|<button/);
  assert.doesNotMatch(renderToStaticMarkup(<SessionExpiredNotice returnTo="//evil.test" />), /evil\.test/);
});

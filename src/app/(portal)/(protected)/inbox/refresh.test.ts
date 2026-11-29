import { test } from "node:test";
import assert from "node:assert/strict";
import { readInboxRefresh } from "./refresh";
import type { Session } from "@/server/auth/session";

test("an expired session returns a typed result without reading data or redirecting", async () => {
  let reads = 0;
  const result = await readInboxRefresh({ session: async () => null, load: async () => { reads++; return { pending: [], history: [] }; } }, "?approval=own");
  assert.deepEqual(result, { ok: false, reason: "unauthenticated" });
  assert.equal(reads, 0);
});

test("refresh derives identity from the verified session and retains only inbox query options", async () => {
  const session = { userId: "verified-member" } as Session;
  const data = { pending: [], history: [], hasAgents: true };
  const result = await readInboxRefresh({ session: async () => session, load: async (who, query) => {
    assert.equal(who, session);
    assert.deepEqual(query, { initialView: "history", outcome: "denied", agent: "own-agent", focusApproval: "own-request", markOpened: false });
    return data;
  } }, "?view=history&outcome=denied&agent=own-agent&approval=own-request&userId=other&question=never-submit&secret=never-read");
  assert.deepEqual(result, { ok: true, data });
});

test("loader failure stays a plain retryable result with no internal error details", async () => {
  const result = await readInboxRefresh({ session: async () => ({ userId: "member" } as Session), load: async () => { throw new Error("private detail"); } }, "");
  assert.deepEqual(result, { ok: false, reason: "unavailable" });
});

test("refresh rejects a malformed query without invoking the loader", async () => {
  for (const search of [null, {}, "?" + "x".repeat(4096)]) {
    const result = await readInboxRefresh({ session: async () => ({ userId: "member" } as Session), load: async () => { assert.fail("no malformed read"); } }, search);
    assert.deepEqual(result, { ok: false, reason: "unavailable" });
  }
});

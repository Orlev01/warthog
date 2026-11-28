import { test } from "node:test";
import assert from "node:assert/strict";
import { withInboxSnapshot } from "./inbox-live-view";

test("a fresh snapshot clears omitted old optional data while preserving original server actions", () => {
  const approveAction = async () => undefined;
  const old = { pending: [], history: [], approveAction, savedCards: [], hasAgents: true,
    openedEntry: { id: "old", agent: "Agent", sentence: "Old request", status: "approved" as const, outcome: "Approved", decidedAt: "now" },
  };
  const result = withInboxSnapshot(old, { pending: [], history: [] });
  assert.equal(result.openedEntry, undefined);
  assert.equal(result.savedCards, undefined);
  assert.equal(result.hasAgents, undefined);
  assert.equal(result.approveAction, approveAction, "no client wrapper replaces the server action");
});

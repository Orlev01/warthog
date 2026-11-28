import { test } from "node:test";
import assert from "node:assert/strict";
import { createResumeRefresh } from "./resume-refresh";

const tick = () => new Promise<void>((resolve) => queueMicrotask(resolve));
function harness() {
  let visible = true, online = true, editing = false;
  const reads: ReturnType<typeof Promise.withResolvers<string>>[] = [];
  const applied: string[] = [];
  const controller = createResumeRefresh({
    canRefresh: () => visible && online && !editing,
    read: () => { const response = Promise.withResolvers<string>(); reads.push(response); return response.promise; },
    apply: (value: string) => { applied.push(value); },
  });
  return { controller, reads, applied,
    visible(value: boolean) { visible = value; },
    online(value: boolean) { online = value; },
    editing(value: boolean) { editing = value; },
  };
}

test("an idle return reads once; events in flight coalesce into one follow-up read", async () => {
  const h = harness();
  assert.equal(h.reads.length, 0);
  h.controller.request();
  h.controller.request();
  h.controller.request();
  assert.equal(h.reads.length, 1);
  h.reads[0]!.resolve("first");
  await tick();
  assert.deepEqual(h.applied, ["first"]);
  assert.equal(h.reads.length, 2);
  h.reads[1]!.resolve("latest");
  await tick();
  assert.deepEqual(h.applied, ["first", "latest"]);
  assert.deepEqual(h.controller.getState(), { waiting: false, refreshing: false, failed: false });
});

test("a resume during a draft or ceremony waits before reading", async () => {
  const h = harness();
  h.editing(true);
  h.controller.request();
  h.controller.request();
  assert.equal(h.reads.length, 0);
  h.editing(false);
  h.controller.check();
  assert.equal(h.reads.length, 1);
  h.reads[0]!.resolve("updated requests");
  await tick();
  assert.deepEqual(h.applied, ["updated requests"]);
});

test("work begun during a slow read survives changed requests and expired sessions", async () => {
  for (const response of ["request removed or regrouped", "session expired"]) {
    const h = harness();
    h.controller.request();
    h.editing(true);
    h.reads[0]!.resolve(response);
    await tick();
    assert.deepEqual(h.applied, [], "a late response cannot replace active inputs or start a redirect");
    assert.equal(h.controller.getState().waiting, true);
    h.editing(false);
    h.controller.check();
    assert.deepEqual(h.applied, [response], "only finishing the work allows the result to be shown");
    assert.equal(h.reads.length, 1, "no decision or other write is replayed");
  }
});

test("hidden/offline pages neither read nor apply a pending response", async () => {
  const h = harness();
  h.online(false);
  h.controller.request();
  h.online(true);
  h.visible(false);
  h.controller.check();
  assert.equal(h.reads.length, 0);
  h.visible(true);
  h.controller.check();
  h.online(false);
  h.reads[0]!.resolve("updated");
  await tick();
  assert.deepEqual(h.applied, []);
  h.online(true);
  h.controller.check();
  assert.deepEqual(h.applied, ["updated"]);
});

test("a reconnect received during a failed read is retained for one retry", async () => {
  const h = harness();
  h.controller.request();
  h.controller.request();
  h.reads[0]!.reject(new Error("network lost"));
  await tick();
  assert.equal(h.reads.length, 2);
  h.reads[1]!.resolve("reconnected");
  await tick();
  assert.deepEqual(h.applied, ["reconnected"]);
});

test("failures give feedback and explicit retry; disposal ignores late responses", async () => {
  const h = harness();
  h.controller.request();
  h.reads[0]!.reject(new Error("offline"));
  await tick();
  assert.equal(h.controller.getState().failed, true);
  assert.equal(h.reads.length, 1, "no retry loop");
  h.controller.request();
  h.controller.dispose();
  h.reads[1]!.resolve("late");
  await tick();
  h.controller.check();
  h.controller.request();
  assert.deepEqual(h.applied, []);
  assert.equal(h.reads.length, 2);
});

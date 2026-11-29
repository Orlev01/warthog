import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";

import { createHomeActions } from "./actions";
import { createUser } from "@/server/db/users";
import { registerSubscription, removeSubscription } from "@/server/db/push-subscriptions";
import { createSession } from "@/server/auth/session";
import { localAesKeyWrapper } from "@/server/crypto/key-wrapper";
import { fixedClock } from "@/server/seams/clock";
import { systemRandom } from "@/server/seams/random";
import { freshDb } from "@/test/db";

test("Home exposes only fingerprints of the session member's active push registrations", async () => {
  const db = await freshDb();
  const clock = fixedClock(new Date("2026-11-28T00:00:00Z"));
  const wrapper = localAesKeyWrapper(randomBytes(32));
  try {
    const ownerKey = randomBytes(32);
    const otherKey = randomBytes(32);
    const owner = await createUser(db, { email: "push-owner@example.com", wrappedDek: await wrapper.wrap(ownerKey) });
    const other = await createUser(db, { email: "push-other@example.com", wrappedDek: await wrapper.wrap(otherKey) });
    const { session } = await createSession(db, owner.id, { clock, random: systemRandom });
    const endpoints = ["https://push.example/active", "https://push.example/expired", "https://push.example/removed", "https://push.example/another-member"];
    const keys = { p256dh: "private-subscription-key", auth: "private-subscription-auth" };
    await registerSubscription(db, { userId: owner.id, endpoint: endpoints[0], keys }, ownerKey, clock);
    await registerSubscription(db, { userId: owner.id, endpoint: endpoints[1], keys, expiresAt: "2026-11-27T00:00:00Z" }, ownerKey, clock);
    const removed = await registerSubscription(db, { userId: owner.id, endpoint: endpoints[2], keys }, ownerKey, clock);
    await removeSubscription(db, { userId: owner.id, id: removed.id });
    await registerSubscription(db, { userId: other.id, endpoint: endpoints[3], keys }, otherKey, clock);

    const view = await createHomeActions({ db, clock, keyWrapper: wrapper }).load(session);
    assert.deepEqual(view.registeredPushFingerprints, [createHash("sha256").update(endpoints[0]).digest("hex")]);
    const serialized = JSON.stringify(view);
    for (const value of [...endpoints, ...Object.values(keys)]) assert.ok(!serialized.includes(value), "push endpoints and keys must not reach Home's client props");
  } finally {
    await db.close();
  }
});

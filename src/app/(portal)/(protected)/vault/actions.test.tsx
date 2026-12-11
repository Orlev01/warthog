// E11-S15 — Vault identity page loader + actions
// (`src/app/(portal)/(protected)/vault/actions.ts`, mounted by the thin
// `vault/page.tsx`).
//
// RED-first: the vault identity actions seam does NOT exist yet, so importing
// `./actions` throws (ERR_MODULE_NOT_FOUND) and `tsc --noEmit` reddens on the
// missing module — every test here fails until the builder writes it. That
// absence IS the point of test-first; do NOT implement anything to make these
// pass. The builder writes `actions.ts` afterwards to satisfy exactly this
// contract and wires the thin `page.tsx` over it.
//
// These tests pin BEHAVIOUR (what the loader RETURNS and the view it mounts; what
// each save CHANGES in the database; what each one REFUSES) against an isolated
// in-memory PGlite with the REAL migrations (src/test/db) and the REAL already-built
// seams the actions compose — the low-tier store (`identity-fields`, DEK-encrypted),
// the high-tier store (`high-tier-fields`, opaque device ciphertext only), the
// unlock-methods store (`vault-unlock-methods`) and the already-render-tested
// IdentityView (E11-S13). No test asserts on the source text of any module, so a
// later behaviour-preserving refactor (a rename, a moved import) stays green.
//
// Where the task names an entry/page file, the testable seam lives in the plain
// SIBLING module `actions.ts` (the convention's `createXActions(deps)` factory, as
// `connectors/actions.ts`, `agents/[id]/actions.ts` and `settings/security/actions.ts`
// do) — NEVER on the thin `page.tsx`, which may export only its framework fields
// (`next build` rejects any other export, OBS-025). These tests drive that factory
// directly with real seams; the page mounts a thin loader + `"use server"` wrappers
// over it. A server PAGE that reads the session cookie + database cannot be rendered
// without a live request scope, so — exactly like the sibling permissions/activity
// loader tests — the loader's data assembly is pinned on the factory's `load`, and
// the SCREEN it mounts is pinned by feeding `load`'s output straight into
// <IdentityView/>.
//
// WHY this exists (task E11-S15; brief §"Identity vault" + "Device-held protection";
// design §4.1 low-tier + §4.2 device-held vault; CLAUDE.md — high-tier values and
// card data are encrypted in the BROWSER, the server only ever stores their
// ciphertext; every member-scoped read/write takes userId from the session, never a
// client value). The identity triad reads the person's identity server-side and
// mounts the view; the actions persist values, with high-tier values arriving ONLY
// as device ciphertext, gated by an unlock method existing.
//
// ─── The contract this task defines (the builder implements exactly this) ───────────
//
//   createIdentityActions(deps: { db: Db; keyWrapper: KeyWrapper }): {
//     // the owner's identity, read member-scoped by session.userId and shaped into
//     // the props <IdentityView/> is mounted over: low-tier fields DECRYPTED,
//     // high-tier fields as METADATA ONLY (label/type, never the value/ciphertext).
//     load(session): Promise<{ lowTierFields; highTierFields }>
//
//     // store a NEW low-tier field (value DEK-encrypted server-side) for the
//     // session user. Owner = session.userId, never a value smuggled in the input.
//     saveLowTierField(session, { kind; value }): Promise<Result>
//
//     // store a NEW high-tier field. The value NEVER reaches the server — only the
//     // device-produced `ciphertext` and the plaintext metadata (type/label). This
//     // is REFUSED (via the unlock gate) when the account has no unlock method set.
//     saveHighTierField(session, { type; label; ciphertext }): Promise<Result>
//
//     // raise an existing low-tier field to high tier: save its high-tier ciphertext
//     // FIRST, then REMOVE the low-tier value. Gated like saveHighTierField, and
//     // member-scoped (another person's / a nonexistent field id is refused and
//     // nothing is created or removed). fieldId is validated at the boundary.
//     raiseFieldToHighTier(session, { fieldId; type; label; ciphertext }): Promise<Result>
//
//     // (docs/adr/vault-details.md) remove an everyday detail; re-save, remove or open a
//     // protected one; keep or remove a sealed file with it. All member-scoped, ids
//     // validated at the boundary.
//   }
//
//   Result = { ok: true } | { ok: false; reason: string }   // never a silent success
//
//   • every read/write is member-scoped by session.userId (the project rule + INV-102):
//     another person's data is never read, changed or removed by id.
//   • high-tier values arrive ONLY as device ciphertext (the server holds no vault key),
//     and a high-tier write is refused when the account has no unlock method set.
//   • input is validated at the boundary (zod → a 4xx HttpError) BEFORE anything is
//     written, so malformed / oversized input writes nothing (INV-102). A malformed
//     field id is rejected as a 4xx BEFORE it can reach `WHERE id = $1` as a cast
//     (OBS-049). Every value reaches storage bound as a query parameter, so a value
//     shaped like SQL is stored as data and cannot alter a query.
//   • the module reads no process.env and holds no secret (INV-103): config flows from
//     src/server/config.ts alone, so no ambient env value lands in any output.
//
// ─── NOTE on the acceptance-criterion wording vs. this codebase ──────────────────────
// AC2 says "a field id that is not a positive INTEGER is rejected with a 4xx". That
// phrasing is generic obligation boilerplate (serial catalogue ids); in Warthog
// `identity_fields.id` is a `uuid` (db/migrations/0022_identity_fields.sql —
// gen_random_uuid()), and the just-built sibling actions validate ids with `z.uuid()`.
// The obligation here is OBS-049 / validate-and-parameterize-input: a MALFORMED id is
// rejected at the boundary with a 4xx before it can reach `WHERE id = $1` as a cast.
// We honour the obligation using the ACTUAL id shape — and the malformed probes below
// include a bare integer, a negative, a decimal and the empty string, so "not a
// positive integer is rejected" holds true as a special case of "not a well-formed
// uuid is rejected".
//
// ─── Acceptance criteria → tests ────────────────────────────────────────────────────
//   AC1  the loader reads ONLY the session user's identity and mounts IdentityView over
//        it; saveHighTierField stores only device ciphertext and is refused (via the
//        unlock gate) when the account has no unlock method set.
//   AC2  raiseFieldToHighTier removes the low-tier value once its high-tier ciphertext
//        is saved; a refused raise removes nothing and creates nothing; a field id that
//        is not a well-formed uuid is rejected with a 4xx (not a raw cast).
//   AC3  a signed-in user cannot READ or CHANGE another user's identity by id (filtered
//        by session user id).
//   AC4  a handler rejects malformed / oversized input with a 4xx, and a SQL-injection
//        probe in an input field cannot alter a query (parameter binding).  [validate-and-parameterize-input]
//   AC5  no secret value lands in a loaded/saved result; config is read from env.      [secrets-from-env]
//
// Every db handle is closed in a `finally` so node:test leaves no open handle; each
// test uses its own freshDb(). The signed-in person is a REAL user row (every vault
// table's user_id is a foreign key to users(id)) whose stored wrapped DEK really
// unwraps under the test KeyWrapper, so a low-tier value round-trips decrypted. We
// render IdentityView with `react-dom/server` (no DOM/jsdom — React component / E2E
// testing is a per-job ADR), exactly as the sibling view + loader tests do.

import * as React from "react";
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";

import { createIdentityActions } from "./actions";

import { IdentityView } from "@/components/vault/identity-view";
import { createUser } from "@/server/db/users";
import {
  saveIdentityField,
  listIdentityFields,
} from "@/server/db/identity-fields";
import {
  listHighTierFields,
  getHighTierCiphertext,
  saveHighTierField as saveHighTierFieldRow,
} from "@/server/db/high-tier-fields";
import { saveWrappedKey, listMethods } from "@/server/db/vault-unlock-methods";
import { HttpError } from "@/server/http/validate";
import { localAesKeyWrapper, type KeyWrapper } from "@/server/crypto/key-wrapper";
import { freshDb } from "@/test/db";
import { addCard as storeAddCard } from "@/server/db/cards";
import type { Db } from "@/server/db/index";
import { createInMemoryBlobStore, type BlobStore } from "@/server/storage/blob";
import { fixedClock } from "@/server/seams/clock";
import type { Session } from "@/server/auth/session";

// --- fixtures -----------------------------------------------------------------------

const DEK_BYTES = 32; // a 256-bit per-person data key
const KEK_BYTES = 32; // a 256-bit key-encryption key for the local AES wrapper
const NOW = new Date("2026-06-01T00:00:00.000Z");

// A real local KeyWrapper (dev/test), exactly the one a non-production composition
// root selects — so wrap/unwrap is genuine, not a stub.
function makeKeyWrapper(): KeyWrapper {
  return localAesKeyWrapper(randomBytes(KEK_BYTES));
}

// Create a person whose stored wrapped-DEK really unwraps (under `keyWrapper`) to the
// returned `dek`, so a low-tier value saved by the actions round-trips decrypted
// through the read, and the loader can decrypt what it reads back. Emails are
// uniquified so parallel test files never collide on users.email UNIQUE.
async function makeUserWithDek(
  db: Db,
  keyWrapper: KeyWrapper,
  who: string,
): Promise<{ userId: string; dek: Uint8Array }> {
  const dek = randomBytes(DEK_BYTES);
  const wrappedDek = await keyWrapper.wrap(dek);
  const user = await createUser(db, {
    email: `${who}-${randomUUID()}@warthog.com.au`,
    wrappedDek,
  });
  return { userId: user.id, dek };
}

// A plain signed-in session for `userId` — the page resolves this from the
// `__Host-wh_session` cookie; the seam only needs its user id. Editing the vault is
// gated elsewhere (step-up on release), so stepped-up state is left null here.
function sessionFor(userId: string): Session {
  return {
    id: `sess-${userId}`,
    userId,
    createdAt: new Date(NOW.getTime() - 60_000),
    lastSeenAt: new Date(NOW.getTime() - 60_000),
    steppedUpAt: null,
  };
}

// Build the identity actions under test with the real db + keyWrapper seams, an in-memory
// blob store for protected files and a clock fixed at NOW.
function makeActions(db: Db, keyWrapper: KeyWrapper, blob: BlobStore = createInMemoryBlobStore()) {
  return createIdentityActions({ db, keyWrapper, blob, clock: fixedClock(NOW) });
}

// Open the high-tier unlock gate for `userId` by giving the account a passphrase
// unlock method (an unambiguously valid unlock method — not "recovery", which the
// gate treats as insufficient). With a method set, a high-tier write is allowed.
async function seedUnlockMethod(db: Db, userId: string): Promise<void> {
  await saveWrappedKey(db, {
    userId,
    method: "passphrase",
    wrappedKey: `WRAPPED_VK_${userId}`,
  });
}

// Whether a relation of this exact name exists on this handle. `to_regclass` yields
// the relation name when it exists and NULL when it does not — a non-throwing probe
// scoped to the one table under test (behaviour, not source text).
async function tableExists(db: Db, name: string): Promise<boolean> {
  const result = await db.query("SELECT to_regclass($1) AS t", [name]);
  return result.rows[0]?.t != null;
}

// Visible text with tags stripped: the words a sighted reader sees (no attributes).
function strip(markup: string): string {
  return markup
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&#x27;|&#39;/gi, "'")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// --- types/casts derived from the factory (so tests don't hard-code a type NAME) ----
type Actions = ReturnType<typeof createIdentityActions>;
type SaveResult = Awaited<ReturnType<Actions["saveLowTierField"]>>;

// Cast a loose object (what an untrusted form body could carry) to a method's input
// type, so a test can pass a partial edit, a malformed value, or a smuggled rogue key
// without a type error — exactly what an untrusted body could carry.
const lowInput = (o: Record<string, unknown>): Parameters<Actions["saveLowTierField"]>[1] =>
  o as unknown as Parameters<Actions["saveLowTierField"]>[1];
const highInput = (o: Record<string, unknown>): Parameters<Actions["saveHighTierField"]>[1] =>
  o as unknown as Parameters<Actions["saveHighTierField"]>[1];
const raiseInput = (o: Record<string, unknown>): Parameters<Actions["raiseFieldToHighTier"]>[1] =>
  o as unknown as Parameters<Actions["raiseFieldToHighTier"]>[1];
const fieldInput = (o: Record<string, unknown>): Parameters<Actions["removeLowTierField"]>[1] =>
  o as unknown as Parameters<Actions["removeLowTierField"]>[1];

// Assert that awaiting `fn()` rejects with a 4xx HttpError (the validation boundary).
async function assertRejects4xx(label: string, fn: () => Promise<unknown>): Promise<void> {
  let threw = false;
  try {
    await fn();
  } catch (err) {
    threw = true;
    assert.ok(
      err instanceof HttpError,
      `${label}: must be rejected at the validation boundary (HttpError), got ${String(err)}`,
    );
    assert.ok(
      (err as HttpError).status >= 400 && (err as HttpError).status < 500,
      `${label}: the rejection must carry a 4xx status, got ${(err as HttpError).status}`,
    );
  }
  assert.ok(threw, `${label}: must be rejected (nothing was thrown)`);
}

// Assert a save is REJECTED — either a thrown 4xx HttpError or a reported
// { ok: false } refusal, never a silent success. (A refusal that depends on stored
// state — the unlock gate being closed, or a field that is not this person's — may
// legitimately be reported rather than thrown; this accepts both.)
async function assertSaveRejected(label: string, fn: () => Promise<SaveResult>): Promise<void> {
  let result: SaveResult | undefined;
  try {
    result = await fn();
  } catch (err) {
    assert.ok(
      err instanceof HttpError && err.status >= 400 && err.status < 500,
      `${label}: a thrown rejection must be a 4xx HttpError, got ${String(err)}`,
    );
    return;
  }
  assert.equal(
    (result as { ok: boolean }).ok,
    false,
    `${label}: the save must be refused (ok:false), not a silent success`,
  );
}

// =====================================================================================
// AC1 — the loader reads ONLY the session user's identity and mounts IdentityView over
// it; saveHighTierField stores only device ciphertext and is refused (via the unlock
// gate) when the account has no unlock method set.
// =====================================================================================

test("the loader returns the session user's identity and mounts IdentityView over it (low-tier values + high-tier labels)", async () => {
  const db = await freshDb();
  const keyWrapper = makeKeyWrapper();
  try {
    const { userId, dek } = await makeUserWithDek(db, keyWrapper, "loader-ok");
    // A low-tier field (DEK-encrypted by the store) and a high-tier field (stored as
    // opaque device ciphertext + metadata). The sentinel ciphertext must never surface
    // in the loaded screen (the high-tier read is metadata only).
    const LOW_VALUE = "Oren Quokka Levy";
    const HIGH_LABEL = "AU passport";
    const HIGH_CT = "v1:LOADER_HIGHTIER_CT_SENTINEL_passport";
    await saveIdentityField(db, { userId, kind: "name", value: LOW_VALUE }, dek);
    const actions = makeActions(db, keyWrapper);
    await seedUnlockMethod(db, userId);
    await actions.saveHighTierField(
      sessionFor(userId),
      highInput({ type: "passport", label: HIGH_LABEL, ciphertext: HIGH_CT }),
    );

    const props = await actions.load(sessionFor(userId));

    // The loader hands back the owner's decrypted low-tier value and the high-tier
    // metadata (label/type), never the high-tier ciphertext.
    assert.ok(
      props.lowTierFields.some((f: { value?: string }) => f.value === LOW_VALUE),
      `the loader returns the owner's decrypted low-tier value; got ${JSON.stringify(props.lowTierFields)}`,
    );
    assert.ok(
      props.highTierFields.some((f: { label?: string }) => f.label === HIGH_LABEL),
      `the loader returns the owner's high-tier field metadata; got ${JSON.stringify(props.highTierFields)}`,
    );
    assert.ok(
      !JSON.stringify(props.highTierFields).includes(HIGH_CT),
      "the high-tier ciphertext never appears in the loaded screen (metadata only)",
    );

    // "mounts IdentityView": the loader's output IS the screen's data — feeding it
    // straight into the already-render-tested view renders the owner's identity.
    const markup = renderToStaticMarkup(
      <IdentityView lowTierFields={props.lowTierFields} highTierFields={props.highTierFields} />,
    );
    assert.ok(strip(markup).includes("About you"), "mounting IdentityView renders the identity screen");
    assert.ok(markup.includes(LOW_VALUE), "the owner's low-tier value renders as an editable control");
    assert.ok(strip(markup).includes(HIGH_LABEL), "the owner's high-tier label renders, locked");
    assert.ok(!markup.includes(HIGH_CT), "the high-tier ciphertext is never rendered");
  } finally {
    await db.close();
  }
});

test("saveHighTierField is refused (via the unlock gate) when the account has no unlock method set — and nothing is stored", async () => {
  const db = await freshDb();
  const keyWrapper = makeKeyWrapper();
  try {
    const { userId } = await makeUserWithDek(db, keyWrapper, "no-unlock");
    const actions = makeActions(db, keyWrapper);

    // Precondition: the account has no unlock method.
    assert.deepEqual(await listMethods(db, userId), [], "the account starts with no unlock method");

    await assertSaveRejected("saveHighTierField(no unlock method)", () =>
      actions.saveHighTierField(
        sessionFor(userId),
        highInput({ type: "passport", label: "AU passport", ciphertext: "v1:should-not-store" }),
      ),
    );

    // Nothing was stored — the refusal is safe, not a silent partial write.
    assert.deepEqual(
      await listHighTierFields(db, userId),
      [],
      "a refused high-tier save stores no high-tier field",
    );
  } finally {
    await db.close();
  }
});

test("with an unlock method set, saveHighTierField stores ONLY the device ciphertext (metadata read never exposes it; the ciphertext round-trips verbatim)", async () => {
  const db = await freshDb();
  const keyWrapper = makeKeyWrapper();
  try {
    const { userId } = await makeUserWithDek(db, keyWrapper, "high-ok");
    await seedUnlockMethod(db, userId);
    const actions = makeActions(db, keyWrapper);

    // The browser produces the ciphertext; the server stores it verbatim. A unique
    // sentinel so any occurrence in a metadata read is an unambiguous leak.
    const CT = "v1:HIGHTIER_CT_SENTINEL_9q7X_driver_licence";
    const result = await actions.saveHighTierField(
      sessionFor(userId),
      highInput({ type: "driver_licence", label: "NSW licence", ciphertext: CT }),
    );
    assert.equal((result as { ok: boolean }).ok, true, "the high-tier save succeeds with an unlock method set");

    // The metadata read exposes label + type only — never the ciphertext.
    const metadata = await listHighTierFields(db, userId);
    assert.equal(metadata.length, 1, "exactly one high-tier field was stored");
    assert.equal(metadata[0]!.label, "NSW licence", "the label is stored as plaintext metadata");
    assert.equal(metadata[0]!.type, "driver_licence", "the type is stored as plaintext metadata");
    assert.ok(
      !JSON.stringify(metadata).includes(CT),
      "the ciphertext never appears in the metadata read (stored as device ciphertext only)",
    );

    // …and the stored ciphertext round-trips verbatim to its owner (proving the device
    // ciphertext — and only it — was stored; the server never saw a plaintext value).
    const stored = await getHighTierCiphertext(db, userId, metadata[0]!.id);
    assert.equal(stored, CT, "the device ciphertext is stored verbatim and returned to its owner");
  } finally {
    await db.close();
  }
});

// =====================================================================================
// AC2 — raiseFieldToHighTier removes the low-tier value once its high-tier ciphertext
// is saved; a refused raise removes nothing and creates nothing; a malformed field id
// is rejected with a 4xx (OBS-049).
// =====================================================================================

test("raiseFieldToHighTier removes the low-tier value once its high-tier ciphertext is saved", async () => {
  const db = await freshDb();
  const keyWrapper = makeKeyWrapper();
  try {
    const { userId, dek } = await makeUserWithDek(db, keyWrapper, "raise-ok");
    await seedUnlockMethod(db, userId);
    const actions = makeActions(db, keyWrapper);

    // A low-tier field the person decides to protect.
    const LOW_VALUE = "Frequent flyer QF 1234567";
    const seeded = await saveIdentityField(db, { userId, kind: "preference", value: LOW_VALUE }, dek);
    assert.ok(
      (await listIdentityFields(db, userId, dek)).some((f) => f.id === seeded.id),
      "precondition: the low-tier field exists before the raise",
    );

    const CT = "v1:RAISED_CT_SENTINEL_frequent_flyer";
    const result = await actions.raiseFieldToHighTier(
      sessionFor(userId),
      raiseInput({ fieldId: seeded.id, type: "custom", label: "Frequent flyer", ciphertext: CT }),
    );
    assert.equal((result as { ok: boolean }).ok, true, "the raise succeeds with an unlock method set");

    // The low-tier value is REMOVED — the field no longer appears in the low-tier read,
    // and its old value is gone.
    const low = await listIdentityFields(db, userId, dek);
    assert.ok(!low.some((f) => f.id === seeded.id), "the raised low-tier field is removed by id");
    assert.ok(!low.some((f) => f.value === LOW_VALUE), "the raised low-tier value is gone");

    // …and the high-tier field now exists, with its device ciphertext stored verbatim.
    const high = await listHighTierFields(db, userId);
    const raised = high.find((f) => f.label === "Frequent flyer");
    assert.ok(raised != null, "the raised field now exists as a high-tier field");
    assert.equal(raised!.type, "custom", "the raised field's type is stored");
    assert.equal(
      await getHighTierCiphertext(db, userId, raised!.id),
      CT,
      "the raised field's device ciphertext is stored verbatim",
    );
  } finally {
    await db.close();
  }
});

test("a raise refused by the unlock gate removes the low-tier value from NOTHING and creates no high-tier field", async () => {
  const db = await freshDb();
  const keyWrapper = makeKeyWrapper();
  try {
    const { userId, dek } = await makeUserWithDek(db, keyWrapper, "raise-gated");
    const actions = makeActions(db, keyWrapper);
    // No unlock method ⇒ the gate is closed.
    const seeded = await saveIdentityField(db, { userId, kind: "preference", value: "Protect me" }, dek);

    await assertSaveRejected("raiseFieldToHighTier(no unlock method)", () =>
      actions.raiseFieldToHighTier(
        sessionFor(userId),
        raiseInput({ fieldId: seeded.id, type: "custom", label: "Protect me", ciphertext: "v1:nope" }),
      ),
    );

    // The low-tier value SURVIVES (no data loss on a refused raise) and no stray
    // high-tier field was created.
    const low = await listIdentityFields(db, userId, dek);
    assert.ok(low.some((f) => f.id === seeded.id && f.value === "Protect me"), "the low-tier field survives a refused raise");
    assert.deepEqual(await listHighTierFields(db, userId), [], "a refused raise creates no high-tier field");
  } finally {
    await db.close();
  }
});

test("raiseFieldToHighTier refuses a well-formed but NONEXISTENT field id and creates no high-tier field", async () => {
  const db = await freshDb();
  const keyWrapper = makeKeyWrapper();
  try {
    const { userId } = await makeUserWithDek(db, keyWrapper, "raise-missing");
    await seedUnlockMethod(db, userId);
    const actions = makeActions(db, keyWrapper);

    // A syntactically valid uuid that is nobody's field — there is nothing to raise.
    await assertSaveRejected("raiseFieldToHighTier(nonexistent field)", () =>
      actions.raiseFieldToHighTier(
        sessionFor(userId),
        raiseInput({ fieldId: randomUUID(), type: "custom", label: "Ghost", ciphertext: "v1:ghost" }),
      ),
    );

    // The high-tier ciphertext is NOT saved against a field that does not exist — no
    // stray high-tier row is left behind.
    assert.deepEqual(
      await listHighTierFields(db, userId),
      [],
      "raising a nonexistent field creates no high-tier field",
    );
  } finally {
    await db.close();
  }
});

test("a malformed field id is rejected with a 4xx before any query (OBS-049) — for every action that takes one", async () => {
  const db = await freshDb();
  const keyWrapper = makeKeyWrapper();
  try {
    const { userId } = await makeUserWithDek(db, keyWrapper, "bad-id");
    await seedUnlockMethod(db, userId);
    const actions = makeActions(db, keyWrapper);
    const session = sessionFor(userId);

    // Not a well-formed uuid — including a bare integer, a negative, a decimal, the
    // empty string, whitespace and a SQL-shaped id. Each is rejected at the boundary
    // BEFORE it can reach `WHERE id = $1` as a cast (so it never surfaces as a 500, and
    // a SQL-shaped id never reaches a query). "A bare integer is rejected" subsumes the
    // criterion's "not a positive integer".
    const badIds = ["5", "-1", "1.5", "", "   ", "not-a-uuid", "x'; DROP TABLE identity_fields; --"];
    for (const badId of badIds) {
      await assertRejects4xx(`raiseFieldToHighTier(id=${JSON.stringify(badId)})`, () =>
        actions.raiseFieldToHighTier(
          session,
          raiseInput({ fieldId: badId, type: "custom", label: "x", ciphertext: "v1:x" }),
        ),
      );
      await assertRejects4xx(`removeLowTierField(id=${JSON.stringify(badId)})`, () =>
        actions.removeLowTierField(session, fieldInput({ fieldId: badId })),
      );
      await assertRejects4xx(`removeHighTierField(id=${JSON.stringify(badId)})`, () =>
        actions.removeHighTierField(session, fieldInput({ fieldId: badId })),
      );
      await assertRejects4xx(`openHighTierField(id=${JSON.stringify(badId)})`, () =>
        actions.openHighTierField(session, fieldInput({ fieldId: badId })),
      );
      await assertRejects4xx(`updateHighTierField(id=${JSON.stringify(badId)})`, () =>
        actions.updateHighTierField(session, fieldInput({ fieldId: badId, label: "x", ciphertext: "v1:x" }) as never),
      );
    }

    // The tables are intact — no SQL-shaped id was ever executed.
    assert.equal(await tableExists(db, "identity_fields"), true, "the identity_fields table survives");
    assert.equal(await tableExists(db, "high_tier_fields"), true, "the high_tier_fields table survives");
  } finally {
    await db.close();
  }
});

test("removeLowTierField removes the session user's own everyday detail", async () => {
  const db = await freshDb();
  const keyWrapper = makeKeyWrapper();
  try {
    const { userId, dek } = await makeUserWithDek(db, keyWrapper, "remove-own");
    const actions = makeActions(db, keyWrapper);
    const shoe = await saveIdentityField(db, { userId, kind: "shoe_size", value: "AU 9" }, dek);
    const name = await saveIdentityField(db, { userId, kind: "name", value: "Ada Banks" }, dek);

    assert.deepEqual(await actions.removeLowTierField(sessionFor(userId), fieldInput({ fieldId: shoe.id })), { ok: true });
    assert.deepEqual((await listIdentityFields(db, userId, dek)).map((f) => f.id), [name.id], "only the shoe size went");
    assert.deepEqual(
      await actions.removeLowTierField(sessionFor(userId), fieldInput({ fieldId: shoe.id })),
      { ok: false, reason: "not_found" },
      "removing it again finds nothing",
    );
  } finally {
    await db.close();
  }
});

// =====================================================================================
// AC3 — a signed-in user cannot READ or CHANGE another user's identity by id (filtered
// by session user id).
// =====================================================================================

test("the loader reads ONLY the session user's identity — another person's fields never appear", async () => {
  const db = await freshDb();
  const keyWrapper = makeKeyWrapper();
  try {
    const alice = await makeUserWithDek(db, keyWrapper, "read-victim");
    const bob = await makeUserWithDek(db, keyWrapper, "read-other");
    await seedUnlockMethod(db, alice.userId);
    await seedUnlockMethod(db, bob.userId);
    const actions = makeActions(db, keyWrapper);

    await saveIdentityField(db, { userId: alice.userId, kind: "name", value: "Alice Alpha" }, alice.dek);
    await actions.saveHighTierField(
      sessionFor(alice.userId),
      highInput({ type: "passport", label: "Alice passport", ciphertext: "v1:alice-ct" }),
    );
    await saveIdentityField(db, { userId: bob.userId, kind: "name", value: "Bob Beta" }, bob.dek);

    const bobsScreen = await actions.load(sessionFor(bob.userId));

    // Bob sees only Bob.
    assert.ok(bobsScreen.lowTierFields.some((f: { value?: string }) => f.value === "Bob Beta"), "Bob sees his own low-tier field");
    const whole = JSON.stringify(bobsScreen);
    assert.ok(!whole.includes("Alice Alpha"), "Alice's low-tier value never appears on Bob's screen");
    assert.ok(!whole.includes("Alice passport"), "Alice's high-tier label never appears on Bob's screen");
  } finally {
    await db.close();
  }
});

test("a signed-in user cannot CHANGE another person's identity by id — the other person's fields are untouched and nothing is created", async () => {
  const db = await freshDb();
  const keyWrapper = makeKeyWrapper();
  try {
    const alice = await makeUserWithDek(db, keyWrapper, "change-victim");
    const bob = await makeUserWithDek(db, keyWrapper, "change-attacker");
    await seedUnlockMethod(db, bob.userId); // Bob's gate is open — only ownership stops him
    const actions = makeActions(db, keyWrapper);

    // Alice's postal address.
    const alicesField = await saveIdentityField(
      db,
      { userId: alice.userId, kind: "postal_address", value: "1 Alice Ave" },
      alice.dek,
    );

    // Bob, holding Alice's real field id, tries to remove it and to raise it to high tier.
    // Both are refused (member-scoped by Bob's session id).
    await assertSaveRejected("removeLowTierField(bob → alice's field)", () =>
      actions.removeLowTierField(sessionFor(bob.userId), fieldInput({ fieldId: alicesField.id })),
    );
    await assertSaveRejected("raiseFieldToHighTier(bob → alice's field)", () =>
      actions.raiseFieldToHighTier(
        sessionFor(bob.userId),
        raiseInput({ fieldId: alicesField.id, type: "custom", label: "stolen", ciphertext: "v1:stolen" }),
      ),
    );

    // Alice's field is byte-for-byte unchanged: still low tier, still present, value intact.
    const alicesLow = await listIdentityFields(db, alice.userId, alice.dek);
    const stillThere = alicesLow.find((f) => f.id === alicesField.id);
    assert.ok(stillThere != null, "Alice's field still exists");
    assert.equal(stillThere!.value, "1 Alice Ave", "Alice's value is unchanged");

    // Nothing was created for Bob (the borrowed id made him no high-tier field) and
    // Alice gained no high-tier field either.
    assert.deepEqual(await listHighTierFields(db, bob.userId), [], "Bob's refused attempts created no high-tier field");
    assert.deepEqual(await listHighTierFields(db, alice.userId), [], "Alice gained no high-tier field from Bob's attempt");
  } finally {
    await db.close();
  }
});

test("saveLowTierField takes the owner from the session — a userId smuggled in the input is ignored", async () => {
  const db = await freshDb();
  const keyWrapper = makeKeyWrapper();
  try {
    const session = await makeUserWithDek(db, keyWrapper, "scope-session");
    const victim = await makeUserWithDek(db, keyWrapper, "scope-victim");
    const actions = makeActions(db, keyWrapper);

    // The input tries to write the field under the victim's id.
    const result = await actions.saveLowTierField(
      sessionFor(session.userId),
      lowInput({ kind: "name", value: "Smuggled Name", userId: victim.userId }),
    );
    assert.equal((result as { ok: boolean }).ok, true, "the save succeeds under the session user");

    // The field landed under the SESSION user, never the smuggled victim id.
    const mine = await listIdentityFields(db, session.userId, session.dek);
    assert.ok(mine.some((f) => f.value === "Smuggled Name"), "the field is stored under the session user");
    const victimsFields = await listIdentityFields(db, victim.userId, victim.dek);
    assert.ok(
      !victimsFields.some((f) => f.value === "Smuggled Name"),
      "the smuggled userId never redirected the write to another person",
    );
  } finally {
    await db.close();
  }
});

// =====================================================================================
// AC4 — a handler rejects malformed / oversized input with a 4xx, and a SQL-injection
// probe in an input field is bound as data (parameter binding).
// [obligation:validate-and-parameterize-input]
// =====================================================================================

test("malformed input is rejected with a 4xx and nothing is persisted", async () => {
  const db = await freshDb();
  const keyWrapper = makeKeyWrapper();
  try {
    const { userId, dek } = await makeUserWithDek(db, keyWrapper, "malformed");
    await seedUnlockMethod(db, userId); // open the high-tier gate so the ONLY rejection reason is the bad shape
    const actions = makeActions(db, keyWrapper);
    const session = sessionFor(userId);

    // Low tier: an unknown kind, and a value that is not a string.
    await assertRejects4xx("saveLowTierField(unknown kind)", () =>
      actions.saveLowTierField(session, lowInput({ kind: "biometric", value: "x" })),
    );
    await assertRejects4xx("saveLowTierField(value not a string)", () =>
      actions.saveLowTierField(session, lowInput({ kind: "name", value: 42 })),
    );

    // Only spaces count as empty (interaction-02): an everyday value or a protected
    // detail's name of just spaces is refused.
    await assertRejects4xx("saveLowTierField(spaces only)", () =>
      actions.saveLowTierField(session, lowInput({ kind: "name", value: "   " })),
    );
    await assertRejects4xx("saveHighTierField(label of spaces)", () =>
      actions.saveHighTierField(session, highInput({ type: "custom", label: "  ", ciphertext: "v1:x" })),
    );

    // High tier: an unknown type, and a missing ciphertext.
    await assertRejects4xx("saveHighTierField(unknown type)", () =>
      actions.saveHighTierField(session, highInput({ type: "biometric", label: "x", ciphertext: "v1:x" })),
    );
    await assertRejects4xx("saveHighTierField(missing ciphertext)", () =>
      actions.saveHighTierField(session, highInput({ type: "passport", label: "x" })),
    );

    // An everyday kind that isn't one, and a protected detail from nowhere.
    await assertRejects4xx("saveLowTierField(unknown kind)", () =>
      actions.saveLowTierField(session, lowInput({ kind: "blood_type", value: "O+" })),
    );
    await assertRejects4xx("saveHighTierField(unknown issuer)", () =>
      actions.saveHighTierField(session, highInput({ type: "passport", label: "x", issuer: "AU-XYZ", ciphertext: "v1:x" })),
    );

    // Nothing was persisted by any rejected call.
    const low = await listIdentityFields(db, userId, dek);
    assert.ok(!low.some((f) => f.value === "x" || f.value === "42"), "no malformed low-tier value was stored");
    assert.deepEqual(await listHighTierFields(db, userId), [], "no malformed high-tier field was stored");
    assert.ok(!low.some((f) => f.value === "O+"), "no unknown kind was stored");
  } finally {
    await db.close();
  }
});

test("oversized input is rejected with a 4xx and nothing is persisted", async () => {
  const db = await freshDb();
  const keyWrapper = makeKeyWrapper();
  try {
    const { userId, dek } = await makeUserWithDek(db, keyWrapper, "oversized");
    await seedUnlockMethod(db, userId);
    const actions = makeActions(db, keyWrapper);
    const session = sessionFor(userId);
    const HUGE = "x".repeat(100_000);

    await assertRejects4xx("saveLowTierField(oversized value)", () =>
      actions.saveLowTierField(session, lowInput({ kind: "preference", value: HUGE })),
    );
    await assertRejects4xx("saveHighTierField(oversized label)", () =>
      actions.saveHighTierField(session, highInput({ type: "custom", label: HUGE, ciphertext: "v1:x" })),
    );

    assert.deepEqual(await listIdentityFields(db, userId, dek), [], "no oversized low-tier field was stored");
    assert.deepEqual(await listHighTierFields(db, userId), [], "no oversized high-tier field was stored");
  } finally {
    await db.close();
  }
});

test("a SQL-injection probe in a low-tier value is bound as data: the table survives and the value round-trips", async () => {
  const db = await freshDb();
  const keyWrapper = makeKeyWrapper();
  try {
    const { userId, dek } = await makeUserWithDek(db, keyWrapper, "sqli-low");
    const actions = makeActions(db, keyWrapper);

    // If the value were concatenated into the statement text it would corrupt the query
    // (or run the trailing statement); bound as a parameter it is inert — stored as data
    // (and here additionally DEK-encrypted before it is bound).
    const probe = "Robert'); DROP TABLE identity_fields; --";
    const result = await actions.saveLowTierField(sessionFor(userId), lowInput({ kind: "name", value: probe }));
    assert.equal((result as { ok: boolean }).ok, true, "a value shaped like SQL is accepted and stored as data");

    assert.equal(await tableExists(db, "identity_fields"), true, "the identity_fields table survives the probe");
    const low = await listIdentityFields(db, userId, dek);
    assert.ok(low.some((f) => f.value === probe), "the SQL-shaped value round-trips verbatim as data (decrypted)");
  } finally {
    await db.close();
  }
});

test("a SQL-injection probe in a high-tier label and ciphertext is bound as data: the table survives and the values round-trip", async () => {
  const db = await freshDb();
  const keyWrapper = makeKeyWrapper();
  try {
    const { userId } = await makeUserWithDek(db, keyWrapper, "sqli-high");
    await seedUnlockMethod(db, userId);
    const actions = makeActions(db, keyWrapper);

    const probeLabel = "AU'); DROP TABLE high_tier_fields; --";
    const probeCt = "v1:robert'); DROP TABLE high_tier_fields; --";
    const result = await actions.saveHighTierField(
      sessionFor(userId),
      highInput({ type: "passport", label: probeLabel, ciphertext: probeCt }),
    );
    assert.equal((result as { ok: boolean }).ok, true, "SQL-shaped label/ciphertext are accepted and stored as data");

    assert.equal(await tableExists(db, "high_tier_fields"), true, "the high_tier_fields table survives the probe");
    const high = await listHighTierFields(db, userId);
    assert.equal(high.length, 1, "exactly one high-tier field was stored");
    assert.equal(high[0]!.label, probeLabel, "the SQL-shaped label round-trips verbatim as data");
    assert.equal(
      await getHighTierCiphertext(db, userId, high[0]!.id),
      probeCt,
      "the SQL-shaped ciphertext round-trips verbatim as data",
    );
  } finally {
    await db.close();
  }
});

// =====================================================================================
// AC5 — no secret value lands in a loaded/saved result; config is read from env.
// [obligation:secrets-from-env] — the module reads no process.env and holds no secret,
// so no ambient env value can leak into what it stores or the screen it loads.
// =====================================================================================

test("no ambient env secret leaks into any stored row or the loaded screen; the actions run from their injected seams alone", async () => {
  const DECOY = "sk_live_DECOY_must_never_appear_in_warthog";
  const prevDecoy = process.env.WARTHOG_DECOY_SECRET;
  const prevDbUrl = process.env.DATABASE_URL;
  process.env.WARTHOG_DECOY_SECRET = DECOY;
  // Prove the actions do not reach for an ambient database URL: point it at a decoy and
  // rely solely on the injected db seam.
  process.env.DATABASE_URL = `postgres://decoy:${DECOY}@127.0.0.1:1/decoy`;

  const db = await freshDb();
  const keyWrapper = makeKeyWrapper();
  try {
    const { userId, dek } = await makeUserWithDek(db, keyWrapper, "env-user");
    await seedUnlockMethod(db, userId);
    const actions = makeActions(db, keyWrapper);

    const low = await actions.saveLowTierField(sessionFor(userId), lowInput({ kind: "name", value: "Env User" }));
    assert.equal((low as { ok: boolean }).ok, true, "the low-tier save works from the injected seams with a decoy env present");
    const high = await actions.saveHighTierField(
      sessionFor(userId),
      highInput({ type: "passport", label: "Env passport", ciphertext: "v1:env-ct" }),
    );
    assert.equal((high as { ok: boolean }).ok, true, "the high-tier save works from the injected seams");

    // The decoy appears in neither the loaded screen…
    const props = await actions.load(sessionFor(userId));
    assert.equal(props.lowTierFields[0]!.value, "Env User", "the loader works from its injected inputs alone");
    assert.ok(!JSON.stringify(props).includes(DECOY), "no ambient env value is folded into the loaded screen");

    // …nor the stored rows.
    assert.ok(
      !JSON.stringify(await listIdentityFields(db, userId, dek)).includes(DECOY),
      "no ambient env value is folded into the stored low-tier field",
    );
    assert.ok(
      !JSON.stringify(await listHighTierFields(db, userId)).includes(DECOY),
      "no ambient env value is folded into the stored high-tier field",
    );
  } finally {
    await db.close();
    if (prevDecoy === undefined) delete process.env.WARTHOG_DECOY_SECRET;
    else process.env.WARTHOG_DECOY_SECRET = prevDecoy;
    if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDbUrl;
  }
});

// =====================================================================================
// Review fix G1 — an existing low-tier detail can be EDITED (its value re-encrypted under
// the owner's DEK). Before this, the "About you" fields looked editable but every change was thrown
// away: there was no update action at all.
// =====================================================================================

const updateInput = (o: Record<string, unknown>): Parameters<Actions["updateLowTierField"]>[1] =>
  o as unknown as Parameters<Actions["updateLowTierField"]>[1];

test("updateLowTierField re-saves the owner's value (decrypting to the new text)", async () => {
  const db = await freshDb();
  const keyWrapper = makeKeyWrapper();
  try {
    const { userId, dek } = await makeUserWithDek(db, keyWrapper, "update-own");
    const actions = makeActions(db, keyWrapper);
    const seeded = await saveIdentityField(
      db,
      { userId, kind: "postal_address", value: "1 Old Rd, Hobart" },
      dek,
    );

    const changed = await actions.updateLowTierField(
      sessionFor(userId),
      updateInput({ fieldId: seeded.id, value: "9 New St, Darwin" }),
    );
    assert.deepEqual(changed, { ok: true }, "the owner's edit succeeds");
    const field = (await listIdentityFields(db, userId, dek)).find((f) => f.id === seeded.id);
    assert.equal(field?.value, "9 New St, Darwin", "the stored value decrypts to the edited text");
  } finally {
    await db.close();
  }
});

test("updateLowTierField cannot change another person's detail: not_found, and their value is untouched", async () => {
  const db = await freshDb();
  const keyWrapper = makeKeyWrapper();
  try {
    const alice = await makeUserWithDek(db, keyWrapper, "update-victim");
    const bob = await makeUserWithDek(db, keyWrapper, "update-attacker");
    const actions = makeActions(db, keyWrapper);
    const alicesName = await saveIdentityField(
      db,
      { userId: alice.userId, kind: "name", value: "Alice Alpha" },
      alice.dek,
    );

    const result = await actions.updateLowTierField(
      sessionFor(bob.userId),
      updateInput({ fieldId: alicesName.id, value: "Hijacked" }),
    );
    assert.deepEqual(result, { ok: false, reason: "not_found" });
    const field = (await listIdentityFields(db, alice.userId, alice.dek)).find((f) => f.id === alicesName.id);
    assert.equal(field?.value, "Alice Alpha", "Alice's value still decrypts under her own key, unchanged");
  } finally {
    await db.close();
  }
});

test("updateLowTierField rejects a malformed id or an empty or oversized value with a 4xx before any query", async () => {
  const db = await freshDb();
  const keyWrapper = makeKeyWrapper();
  try {
    const { userId, dek } = await makeUserWithDek(db, keyWrapper, "update-bad");
    const actions = makeActions(db, keyWrapper);
    const seeded = await saveIdentityField(db, { userId, kind: "name", value: "Ada Banks" }, dek);
    const session = sessionFor(userId);

    await assertRejects4xx("non-uuid id", () =>
      actions.updateLowTierField(session, updateInput({ fieldId: "42", value: "x" })),
    );
    await assertRejects4xx("empty value", () =>
      actions.updateLowTierField(session, updateInput({ fieldId: seeded.id, value: "" })),
    );
    await assertRejects4xx("a value of only spaces", () =>
      actions.updateLowTierField(session, updateInput({ fieldId: seeded.id, value: "   " })),
    );
    await assertRejects4xx("oversized value", () =>
      actions.updateLowTierField(session, updateInput({ fieldId: seeded.id, value: "x".repeat(5000) })),
    );
    const field = (await listIdentityFields(db, userId, dek)).find((f) => f.id === seeded.id);
    assert.equal(field?.value, "Ada Banks", "nothing was changed by a rejected edit");
  } finally {
    await db.close();
  }
});


// Card billing addresses (docs/adr/card-billing-addresses.md): making a postal address protected
// removes it from About you, so while a card uses it as its billing address the raise is refused
// (nothing created or removed) and the person is told to change the card's address first.
test("a postal address a card uses as its billing address can't be made protected until the card moves", async () => {
  const db = await freshDb();
  const keyWrapper = makeKeyWrapper();
  try {
    const { userId, dek } = await makeUserWithDek(db, keyWrapper, "raise-billing");
    await seedUnlockMethod(db, userId);
    const actions = makeActions(db, keyWrapper);
    const home = await saveIdentityField(db, { userId, kind: "postal_address", value: "1 Home St" }, dek);
    const card = await storeAddCard(db, { userId, brand: "Visa", lastFour: "4242", expiryMonth: 1, expiryYear: 2031, nickname: "Everyday", billingAddressId: home.id, numberCiphertext: "v1:card" });
    const raise = () => actions.raiseFieldToHighTier(sessionFor(userId), raiseInput({ fieldId: home.id, type: "custom", label: "Home", ciphertext: "v1:RAISE_HOME" }));

    assert.deepEqual(await raise(), { ok: false, reason: "billing_address_in_use" });
    assert.ok((await listIdentityFields(db, userId, dek)).some((f) => f.id === home.id), "the address is still in About you");
    assert.ok(!(await listHighTierFields(db, userId)).some((f) => f.label === "Home"), "nothing protected was created");

    await db.query("UPDATE cards SET billing_address_id = NULL WHERE id = $1", [card.id]);
    assert.equal((await raise() as { ok: boolean }).ok, true, "once no card uses it, it can be made protected");
  } finally {
    await db.close();
  }
});


// =====================================================================================
// Vault details (docs/adr/vault-details.md): fuller everyday details with their own rules,
// removing details, and protected documents that are opened, re-saved and removed on the
// owner's device, with sealed files.
// =====================================================================================

test("a date of birth must be a real date, not in the future, and a sex one of its options", async () => {
  const db = await freshDb();
  const keyWrapper = makeKeyWrapper();
  try {
    const { userId, dek } = await makeUserWithDek(db, keyWrapper, "dob");
    const actions = makeActions(db, keyWrapper);
    const session = sessionFor(userId);

    assert.deepEqual(await actions.saveLowTierField(session, lowInput({ kind: "date_of_birth", value: "1990-05-14" })), { ok: true });
    assert.deepEqual(await actions.saveLowTierField(session, lowInput({ kind: "date_of_birth", value: "2030-01-01" })), { ok: false, reason: "invalid_value" });
    assert.deepEqual(await actions.saveLowTierField(session, lowInput({ kind: "date_of_birth", value: "14/05/1990" })), { ok: false, reason: "invalid_value" });
    assert.deepEqual(await actions.saveLowTierField(session, lowInput({ kind: "sex", value: "X" })), { ok: true });
    assert.deepEqual(await actions.saveLowTierField(session, lowInput({ kind: "sex", value: "Unknown" })), { ok: false, reason: "invalid_value" });
    assert.deepEqual(await actions.saveLowTierField(session, lowInput({ kind: "height", value: "180 cm" })), { ok: true });

    const dob = (await listIdentityFields(db, userId, dek)).find((f) => f.kind === "date_of_birth")!;
    assert.deepEqual(await actions.updateLowTierField(session, updateInput({ fieldId: dob.id, value: "2099-01-01" })), { ok: false, reason: "invalid_value" });
    assert.deepEqual(
      (await listIdentityFields(db, userId, dek)).map((f) => [f.kind, f.value]).sort(),
      [["date_of_birth", "1990-05-14"], ["height", "180 cm"], ["sex", "X"]],
    );
  } finally {
    await db.close();
  }
});

test("a postal address a card bills to can't be removed until the card has another address", async () => {
  const db = await freshDb();
  const keyWrapper = makeKeyWrapper();
  try {
    const { userId, dek } = await makeUserWithDek(db, keyWrapper, "remove-billing");
    const actions = makeActions(db, keyWrapper);
    const home = await saveIdentityField(db, { userId, kind: "postal_address", value: "1 Home St" }, dek);
    const card = await storeAddCard(db, { userId, brand: "Visa", lastFour: "4242", expiryMonth: 1, expiryYear: 2031, nickname: "Everyday", billingAddressId: home.id, numberCiphertext: "v1:card" });
    const remove = () => actions.removeLowTierField(sessionFor(userId), fieldInput({ fieldId: home.id }));

    assert.deepEqual(await remove(), { ok: false, reason: "billing_address_in_use" });
    await db.query("UPDATE cards SET billing_address_id = NULL WHERE id = $1", [card.id]);
    assert.deepEqual(await remove(), { ok: true });
  } finally {
    await db.close();
  }
});

test("a protected document is saved with its issuer, opened only by its owner, re-sealed and removed with its files", async () => {
  const db = await freshDb();
  const keyWrapper = makeKeyWrapper();
  const blob = createInMemoryBlobStore();
  try {
    const owner = await makeUserWithDek(db, keyWrapper, "doc-owner");
    const other = await makeUserWithDek(db, keyWrapper, "doc-other");
    await seedUnlockMethod(db, owner.userId);
    await seedUnlockMethod(db, other.userId);
    const actions = makeActions(db, keyWrapper, blob);
    const mine = sessionFor(owner.userId);
    const theirs = sessionFor(other.userId);

    const saved = await actions.saveHighTierField(mine, highInput({ type: "driver_licence", label: "Driver licence (NSW)", issuer: "AU-NSW", ciphertext: "v1:LICENCE_V1" }));
    assert.equal(saved.ok, true);
    if (!saved.ok) return;
    const medicare = await actions.saveHighTierField(mine, highInput({ type: "medicare_card", label: "Medicare card", issuer: "NZ", ciphertext: "v1:MEDICARE" }));
    assert.equal(medicare.ok, true);

    // A sealed file kept with it.
    const form = { fieldId: saved.id, meta: "v1:SEALED_NAME", file: new Blob([randomBytes(64)]) };
    assert.deepEqual(await actions.attachProtectedFile(mine, form), { ok: true });
    assert.deepEqual(await actions.attachProtectedFile(theirs, form), { ok: false, reason: "not_found" }, "not onto someone else's detail");
    assert.deepEqual(await actions.attachProtectedFile(mine, { ...form, file: "not a file" }), { ok: false, reason: "invalid_file" });

    const screen = await actions.load(mine);
    const licence = screen.highTierFields.find((f) => f.id === saved.id)!;
    assert.equal(licence.issuer, "AU-NSW");
    assert.equal(licence.fileCount, 1);
    assert.equal(screen.highTierFields.find((f) => f.type === "medicare_card")!.issuer, "AU", "a Medicare card is always Australian");
    assert.ok(!JSON.stringify(screen).includes("LICENCE_V1"), "the list never carries the ciphertext");

    // Opening hands the owner's device the ciphertext and the files' sealed names.
    const opened = await actions.openHighTierField(mine, fieldInput({ fieldId: saved.id }));
    assert.equal(opened.ok, true);
    if (!opened.ok) return;
    assert.equal(opened.ciphertext, "v1:LICENCE_V1");
    assert.deepEqual(opened.files.map((f) => f.meta), ["v1:SEALED_NAME"]);
    assert.deepEqual(await actions.openHighTierField(theirs, fieldInput({ fieldId: saved.id })), { ok: false, reason: "not_found" });

    // Re-sealed with a new label and issuer; the type stays.
    const update = (session: Session) =>
      actions.updateHighTierField(session, { fieldId: saved.id, label: "Licence", issuer: "AU-VIC", ciphertext: "v1:LICENCE_V2" });
    assert.deepEqual(await update(theirs), { ok: false, reason: "not_found" });
    assert.deepEqual(await update(mine), { ok: true });
    const after = (await listHighTierFields(db, owner.userId)).find((f) => f.id === saved.id)!;
    assert.deepEqual([after.type, after.label, after.issuer], ["driver_licence", "Licence", "AU-VIC"]);
    assert.equal(await getHighTierCiphertext(db, owner.userId, saved.id), "v1:LICENCE_V2");

    // Removing a file, then the detail; someone else's removes nothing.
    assert.deepEqual(await actions.removeProtectedFile(theirs, { fileId: opened.files[0]!.id }), { ok: false, reason: "not_found" });
    assert.deepEqual(await actions.removeProtectedFile(mine, { fileId: opened.files[0]!.id }), { ok: true });
    assert.deepEqual(await actions.removeHighTierField(theirs, fieldInput({ fieldId: saved.id })), { ok: false, reason: "not_found" });
    assert.deepEqual(await actions.removeHighTierField(mine, fieldInput({ fieldId: saved.id })), { ok: true });
    assert.deepEqual((await listHighTierFields(db, owner.userId)).map((f) => f.type), ["medicare_card"]);
  } finally {
    await db.close();
  }
});

test("re-saving a protected detail is gated like saving one: with no unlock method nothing changes", async () => {
  const db = await freshDb();
  const keyWrapper = makeKeyWrapper();
  try {
    const { userId } = await makeUserWithDek(db, keyWrapper, "doc-gate");
    const actions = makeActions(db, keyWrapper);
    const field = await saveHighTierFieldRow(db, { userId, type: "passport", label: "Passport", ciphertext: "v1:OLD" });
    const result = await actions.updateHighTierField(sessionFor(userId), { fieldId: field.id, label: "Passport", ciphertext: "v1:NEW" });
    assert.equal(result.ok, false);
    assert.equal(await getHighTierCiphertext(db, userId, field.id), "v1:OLD");
  } finally {
    await db.close();
  }
});

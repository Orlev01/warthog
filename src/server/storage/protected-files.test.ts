// Files kept with a protected detail (src/server/storage/protected-files.ts; migration 0129;
// docs/adr/vault-details.md): sealed on the device, stored as opaque bytes, always the owner's.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

import { freshDb } from "../../test/db";
import { createUser } from "../db/users";
import { saveHighTierField } from "../db/high-tier-fields";
import type { Db } from "../db/index";
import { createInMemoryBlobStore, type BlobStore } from "./blob";
import {
  countProtectedFiles,
  deleteAllProtectedFileBlobs,
  deleteProtectedDetail,
  deleteProtectedFile,
  getProtectedFileBytes,
  listProtectedFiles,
  saveProtectedFile,
} from "./protected-files";
import { PROTECTED_FILE_MAX_BYTES, PROTECTED_FILES_PER_DETAIL } from "../../lib/protected-upload";

const META = "v1:c2VhbGVkLW5hbWUtYW5kLXR5cGUtZnJvbS10aGUtZGV2aWNl";

// Each test gets its own database, closed afterwards so the run can finish.
function withDb(body: (db: Db) => Promise<void>): () => Promise<void> {
  return async () => {
    const db = await freshDb();
    try {
      await body(db);
    } finally {
      await db.close();
    }
  };
}

async function person(db: Db, who: string): Promise<string> {
  const user = await createUser(db, { email: `${who}@example.com`, name: who, wrappedDek: randomBytes(48).toString("base64") });
  return user.id;
}

async function detail(db: Db, userId: string): Promise<string> {
  const saved = await saveHighTierField(db, { userId, type: "birth_certificate", label: "Birth certificate (NSW)", issuer: "AU-NSW", ciphertext: "v1:AAAA" });
  return saved.id;
}

function sealedBytes(size = 64): Uint8Array {
  return Uint8Array.from(randomBytes(size));
}

async function blobCount(blob: BlobStore, keys: readonly string[]): Promise<number> {
  let n = 0;
  for (const key of keys) if ((await blob.get(key)) !== null) n += 1;
  return n;
}

async function blobKeys(db: Db, userId: string): Promise<string[]> {
  const rows = await db.query("SELECT blob_key FROM protected_files WHERE user_id = $1", [userId]);
  return rows.rows.map((row) => String(row.blob_key));
}

test("a sealed file is stored as given and comes back only to its owner", withDb(async (db) => {
  const blob = createInMemoryBlobStore();
  const owner = await person(db, "owner");
  const other = await person(db, "other");
  const fieldId = await detail(db, owner);
  const bytes = sealedBytes();

  const saved = await saveProtectedFile(db, blob, { userId: owner, fieldId, meta: META, bytes });
  assert.equal(saved.ok, true);
  if (!saved.ok) return;
  assert.deepEqual(await listProtectedFiles(db, owner, fieldId), [{ id: saved.file.id, meta: META, size: bytes.byteLength }]);
  assert.deepEqual(await getProtectedFileBytes(db, blob, owner, saved.file.id), bytes);
  assert.equal(await getProtectedFileBytes(db, blob, other, saved.file.id), null, "another person reads nothing");
  assert.deepEqual(await listProtectedFiles(db, other, fieldId), []);
  assert.deepEqual([...(await countProtectedFiles(db, owner))], [[fieldId, 1]]);
}));

test("a file can't be kept with another person's detail, and nothing reaches the blob store", withDb(async (db) => {
  const blob = createInMemoryBlobStore();
  const owner = await person(db, "owner");
  const other = await person(db, "other");
  const fieldId = await detail(db, owner);

  const refused = await saveProtectedFile(db, blob, { userId: other, fieldId, meta: META, bytes: sealedBytes() });
  assert.deepEqual(refused, { ok: false, reason: "not_found" });
  assert.equal((await db.query("SELECT count(*)::int AS n FROM protected_files")).rows[0]!.n, 0);
  // The database refuses it too: the file's owner must own the detail.
  await assert.rejects(
    db.query("INSERT INTO protected_files (id, user_id, field_id, blob_key, meta, size) VALUES (gen_random_uuid(), $1, $2, 'vault/x', $3, 40)", [other, fieldId, META]),
  );
}));

test("an upload that isn't a sealed file of an allowed size, or one too many, is refused", withDb(async (db) => {
  const blob = createInMemoryBlobStore();
  const owner = await person(db, "owner");
  const fieldId = await detail(db, owner);

  assert.deepEqual(await saveProtectedFile(db, blob, { userId: owner, fieldId, meta: "plain name.pdf", bytes: sealedBytes() }), { ok: false, reason: "invalid_file" });
  assert.deepEqual(await saveProtectedFile(db, blob, { userId: owner, fieldId, meta: META, bytes: sealedBytes(28) }), { ok: false, reason: "invalid_file" });
  assert.deepEqual(
    await saveProtectedFile(db, blob, { userId: owner, fieldId, meta: META, bytes: new Uint8Array(PROTECTED_FILE_MAX_BYTES + 29) }),
    { ok: false, reason: "invalid_file" },
  );
  for (let i = 0; i < PROTECTED_FILES_PER_DETAIL; i += 1) {
    assert.equal((await saveProtectedFile(db, blob, { userId: owner, fieldId, meta: META, bytes: sealedBytes() })).ok, true);
  }
  assert.deepEqual(await saveProtectedFile(db, blob, { userId: owner, fieldId, meta: META, bytes: sealedBytes() }), { ok: false, reason: "too_many_files" });
}));

test("removing a file or the whole detail deletes the sealed bytes too; another person's removes nothing", withDb(async (db) => {
  const blob = createInMemoryBlobStore();
  const owner = await person(db, "owner");
  const other = await person(db, "other");
  const fieldId = await detail(db, owner);
  const first = await saveProtectedFile(db, blob, { userId: owner, fieldId, meta: META, bytes: sealedBytes() });
  await saveProtectedFile(db, blob, { userId: owner, fieldId, meta: META, bytes: sealedBytes() });
  assert.ok(first.ok);
  const keys = await blobKeys(db, owner);

  assert.equal(await deleteProtectedFile(db, blob, other, first.file.id), false);
  assert.equal(await blobCount(blob, keys), 2);
  assert.equal(await deleteProtectedFile(db, blob, owner, first.file.id), true);
  assert.equal(await blobCount(blob, keys), 1);

  assert.equal(await deleteProtectedDetail(db, blob, other, fieldId), false);
  assert.equal(await deleteProtectedDetail(db, blob, owner, fieldId), true);
  assert.equal(await blobCount(blob, keys), 0);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM protected_files")).rows[0]!.n, 0, "the rows go with the detail");
  assert.equal((await db.query("SELECT count(*)::int AS n FROM high_tier_fields")).rows[0]!.n, 0);
}));

test("the purge and the vault reset can delete every sealed file of one person, and only theirs", withDb(async (db) => {
  const blob = createInMemoryBlobStore();
  const owner = await person(db, "owner");
  const other = await person(db, "other");
  await saveProtectedFile(db, blob, { userId: owner, fieldId: await detail(db, owner), meta: META, bytes: sealedBytes() });
  await saveProtectedFile(db, blob, { userId: other, fieldId: await detail(db, other), meta: META, bytes: sealedBytes() });
  const ownerKeys = await blobKeys(db, owner);
  const otherKeys = await blobKeys(db, other);

  await deleteAllProtectedFileBlobs(db, blob, owner);
  assert.equal(await blobCount(blob, ownerKeys), 0);
  assert.equal(await blobCount(blob, otherKeys), 1);
}));

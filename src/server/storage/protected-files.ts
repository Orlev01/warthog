// Files kept with a protected detail: a scan of a birth certificate, a photo of a passport page
// (docs/adr/vault-details.md; migration 0129; brief "Device-held protection").
//
// A file is encrypted ON THE DEVICE with the vault key before it is uploaded, exactly like the
// detail it belongs to, so this store never sees a readable byte: the blob holds the device's
// nonce || ciphertext || tag, and the row holds the blob key, the device-sealed file name and
// type (`meta`, a `v1:` envelope) and the stored size. Unlike receipts (`./receipt-files`) there
// is no server key involved, and nothing here decrypts.
//
// A file belongs to one of the owner's protected details through a composite foreign key, so the
// database refuses a file on someone else's detail. Every statement is parameterized (INV-102) and
// member-scoped by the `userId` the caller passes (the session's id, never a client value).
// Removing a detail or a file deletes its blobs before its rows, inside the transaction that
// holds the detail's row lock, as receipts do; an upload that can't be confirmed is reconciled the
// same way. This module reads no `process.env` and holds no key (INV-103).

import { randomUUID } from "node:crypto";

import { PROTECTED_FILE_MAX_BYTES, PROTECTED_FILES_PER_DETAIL } from "../../lib/protected-upload";
import { withTransaction, type Db } from "../db/index";
import type { BlobStore } from "./blob";

// The device envelope around a file: a 12-byte nonce before the ciphertext and a 16-byte tag
// after it, so a stored file is at least this long and at most this much over the file itself.
export const ENVELOPE_OVERHEAD = 28;
const META_MAX = 4096;

export interface ProtectedFileMeta {
  readonly id: string;
  // The device-sealed name and type, opened on the device.
  readonly meta: string;
  // The stored (sealed) size in bytes.
  readonly size: number;
}

export type SaveProtectedFileResult =
  | { readonly ok: true; readonly file: ProtectedFileMeta }
  | { readonly ok: false; readonly reason: "not_found" | "too_many_files" | "invalid_file" };

// Store one sealed file with the owner's protected detail. Nothing is stored when the detail
// isn't theirs, it already has as many files as it may, or the upload isn't a sealed file of an
// allowed size.
export async function saveProtectedFile(
  db: Db,
  blob: BlobStore,
  input: { readonly userId: string; readonly fieldId: string; readonly meta: string; readonly bytes: Uint8Array },
): Promise<SaveProtectedFileResult> {
  const size = input.bytes.byteLength;
  if (
    !input.meta.startsWith("v1:") ||
    input.meta.length > META_MAX ||
    size <= ENVELOPE_OVERHEAD ||
    size > PROTECTED_FILE_MAX_BYTES + ENVELOPE_OVERHEAD
  ) {
    return { ok: false, reason: "invalid_file" };
  }
  const id = randomUUID();
  const blobKey = `vault/${randomUUID()}`;
  const file: ProtectedFileMeta = { id, meta: input.meta, size };
  let storageAttempted = false;
  try {
    return await withTransaction(db, async (tx): Promise<SaveProtectedFileResult> => {
      // Serialised with removing the detail; the lock is held until COMMIT.
      const owner = await tx.query(
        "SELECT id FROM high_tier_fields WHERE id = $1 AND user_id = $2 FOR UPDATE",
        [input.fieldId, input.userId],
      );
      if (owner.rows.length === 0) return { ok: false, reason: "not_found" };
      const count = await tx.query(
        "SELECT count(*)::int AS n FROM protected_files WHERE user_id = $1 AND field_id = $2",
        [input.userId, input.fieldId],
      );
      if (Number(count.rows[0]?.n ?? 0) >= PROTECTED_FILES_PER_DETAIL) return { ok: false, reason: "too_many_files" };
      // A failed PUT response may still have stored the ciphertext.
      storageAttempted = true;
      await blob.put(blobKey, input.bytes);
      await tx.query(
        `INSERT INTO protected_files (id, user_id, field_id, blob_key, meta, size) VALUES ($1, $2, $3, $4, $5, $6)`,
        [id, input.userId, input.fieldId, blobKey, input.meta, size],
      );
      return { ok: true, file };
    });
  } catch (error) {
    if (storageAttempted) {
      try {
        const committed = await withTransaction(db, async (tx) => {
          // Wait for an ambiguous original transaction to finish before deciding whether its
          // row exists. Never delete a file that was saved.
          await tx.query("SELECT id FROM high_tier_fields WHERE id = $1 AND user_id = $2 FOR UPDATE", [
            input.fieldId,
            input.userId,
          ]);
          const saved = await tx.query("SELECT id FROM protected_files WHERE id = $1 AND user_id = $2", [id, input.userId]);
          if (saved.rows.length > 0) return true;
          await blob.delete(blobKey);
          return false;
        });
        if (committed) return { ok: true, file };
      } catch {
        // Opaque references only, for the operator to reconcile; never content or names.
        console.error("[warthog vault]", JSON.stringify({ event: "protected_upload_reconcile_required", fileId: id, blobKey }));
      }
    }
    throw error;
  }
}

// The owner's files on one protected detail, oldest first (metadata only, no bytes).
export async function listProtectedFiles(db: Db, userId: string, fieldId: string): Promise<ProtectedFileMeta[]> {
  const result = await db.query(
    "SELECT id, meta, size FROM protected_files WHERE user_id = $1 AND field_id = $2 ORDER BY created_at, id",
    [userId, fieldId],
  );
  return result.rows.map((row) => ({ id: String(row.id), meta: String(row.meta), size: Number(row.size) }));
}

// How many files each of the owner's protected details has (details with none are absent).
export async function countProtectedFiles(db: Db, userId: string): Promise<Map<string, number>> {
  const result = await db.query(
    "SELECT field_id, count(*)::int AS n FROM protected_files WHERE user_id = $1 GROUP BY field_id",
    [userId],
  );
  return new Map(result.rows.map((row) => [String(row.field_id), Number(row.n)]));
}

// The sealed bytes of one of the owner's files, for their device to open; null when it isn't
// theirs or its blob is gone.
export async function getProtectedFileBytes(
  db: Db,
  blob: BlobStore,
  userId: string,
  fileId: string,
): Promise<Uint8Array | null> {
  const result = await db.query("SELECT blob_key FROM protected_files WHERE id = $1 AND user_id = $2", [fileId, userId]);
  const row = result.rows[0];
  if (!row) return null;
  return blob.get(String(row.blob_key));
}

// Remove one of the owner's files: its blob, then its row. False when it isn't theirs.
export async function deleteProtectedFile(db: Db, blob: BlobStore, userId: string, fileId: string): Promise<boolean> {
  return withTransaction(db, async (tx) => {
    const found = await tx.query(
      "SELECT blob_key FROM protected_files WHERE id = $1 AND user_id = $2 FOR UPDATE",
      [fileId, userId],
    );
    const row = found.rows[0];
    if (!row) return false;
    await blob.delete(String(row.blob_key));
    await tx.query("DELETE FROM protected_files WHERE id = $1 AND user_id = $2", [fileId, userId]);
    return true;
  });
}

// Remove one of the owner's protected details with its files: the blobs, then the detail (its
// file rows cascade). False when it isn't theirs.
export async function deleteProtectedDetail(db: Db, blob: BlobStore, userId: string, fieldId: string): Promise<boolean> {
  return withTransaction(db, async (tx) => {
    const owner = await tx.query("SELECT id FROM high_tier_fields WHERE id = $1 AND user_id = $2 FOR UPDATE", [
      fieldId,
      userId,
    ]);
    if (owner.rows.length === 0) return false;
    const files = await tx.query("SELECT blob_key FROM protected_files WHERE user_id = $1 AND field_id = $2", [
      userId,
      fieldId,
    ]);
    for (const file of files.rows) await blob.delete(String(file.blob_key));
    await tx.query("DELETE FROM high_tier_fields WHERE id = $1 AND user_id = $2", [fieldId, userId]);
    return true;
  });
}

// Delete the blobs of every file the owner keeps with their protected details. The account
// purge and the vault reset call it before the rows go, so no sealed file outlives them.
export async function deleteAllProtectedFileBlobs(db: Db, blob: BlobStore, userId: string): Promise<void> {
  const files = await db.query("SELECT blob_key FROM protected_files WHERE user_id = $1", [userId]);
  for (const file of files.rows) await blob.delete(String(file.blob_key));
}

// The low-tier identity aggregate's data access (brief "Identity vault"; design
// §4.1). Low-tier identity — the everyday details About you keeps (names, date of
// birth, contact details, sizes, preferences and the rest of
// `src/domain/vault/everyday-details.ts`) — is PERSONAL CONTENT shared freely with
// permitted agents via get_context, so each field's value is stored only DEK-ENCRYPTED
// (`../crypto/envelope`, design §4.1): the id is generated up front so the
// envelope's associated data binds the ciphertext to its exact (table, column,
// row) — the plaintext never lands in a column. High-tier details live in the
// device-held vault (design §4.2), NOT here.
//
// A person may hold several fields of the SAME kind (the brief's "email
// addresses" / "phone numbers" / "postal addresses" are plural), so each save is
// its own row with a distinct id — not an upsert keyed on kind.
//
// Every statement is parameterized through the `Db` seam (INV-102): the ids and
// every value travel as BOUND values, never concatenated into the SQL text, so a
// value shaped like SQL is stored as data and cannot alter the query. Every
// read/write is member-scoped by the `userId` the caller passes — the session's
// id, never a client value — so one person can never read or write another's
// identity fields. The DEK is injected (this module reads no `process.env` and
// holds no key, INV-103).

import { randomUUID } from "node:crypto";

import type { EverydayDetailKind } from "../../domain/vault/everyday-details";
import { decrypt, encrypt } from "../crypto/envelope";
import type { Db, Row } from "./index";

// The envelope's associated data binds each `value` ciphertext to its exact
// location, so a row lifted into another row/column/table fails to decrypt.
const TABLE = "identity_fields";
const VALUE_COLUMN = "value";

// The low-tier structured field kinds (the store's enum, migration 0129). High-tier
// details (passport, card, …) are NOT here — they live in the device-held vault.
export type IdentityFieldKind = EverydayDetailKind;

// What saveIdentityField records: the owner (the session's id, never a client
// value), which low-tier field this is, and its value (stored DEK-encrypted).
export interface NewIdentityField {
  readonly userId: string;
  readonly kind: IdentityFieldKind;
  readonly value: string;
}

// A field as handed back to its owner: the generated id, the owner, the kind and the
// DECRYPTED value.
export interface IdentityField {
  readonly id: string;
  readonly userId: string;
  readonly kind: IdentityFieldKind;
  readonly value: string;
}

// The columns a read returns; `value` comes back as ciphertext and is decrypted
// separately.
const SELECT_COLUMNS = "id, user_id, kind, value";

// Map a raw row (plus its already-decrypted value) to an IdentityField,
// translating the snake_case columns to the module's camelCase fields.
function toField(row: Row, value: string): IdentityField {
  return {
    id: row.id as string,
    userId: row.user_id as string,
    kind: row.kind as IdentityFieldKind,
    value,
  };
}

// Save a low-tier identity field for `input.userId`, storing its value
// DEK-encrypted. The id is generated up front so
// the value's envelope binds to the row; the returned IdentityField is assembled
// from the inputs (no dependency on a RETURNING read).
export async function saveIdentityField(
  db: Db,
  input: NewIdentityField,
  dek: Uint8Array,
): Promise<IdentityField> {
  const id = randomUUID();
  const envelope = await encrypt(dek, TABLE, VALUE_COLUMN, id, input.value);

  await db.query(
    `INSERT INTO identity_fields (id, user_id, kind, value)
     VALUES ($1, $2, $3, $4)`,
    [id, input.userId, input.kind, envelope],
  );

  return {
    id,
    userId: input.userId,
    kind: input.kind,
    value: input.value,
  };
}

// List ALL of `userId`'s identity fields (member-scoped: user_id is bound), each
// value DECRYPTED under the owner's `dek`. Never another person's fields; an empty
// array when the person has none. A wrong DEK fails the GCM tag and rejects.
export async function listIdentityFields(
  db: Db,
  userId: string,
  dek: Uint8Array,
): Promise<IdentityField[]> {
  const result = await db.query(
    `SELECT ${SELECT_COLUMNS} FROM identity_fields WHERE user_id = $1`,
    [userId],
  );

  const fields: IdentityField[] = [];
  for (const row of result.rows) {
    const value = await decrypt(dek, TABLE, VALUE_COLUMN, row.id as string, row.value as string);
    fields.push(toField(row, value));
  }
  return fields;
}

// What updateIdentityField changes on one existing field: the row id, the owner (the
// session's id — the UPDATE is scoped to it, so another person's id matches nothing) and
// the new value (re-encrypted under the owner's DEK).
export interface IdentityFieldUpdate {
  readonly id: string;
  readonly userId: string;
  readonly value: string;
}

// Re-save one of `input.userId`'s own fields: the new value is encrypted under the
// owner's `dek` with the envelope bound to the SAME row id, and written in one
// member-scoped UPDATE. Returns false when no row of this person has that id (nothing is
// changed).
export async function updateIdentityField(
  db: Db,
  input: IdentityFieldUpdate,
  dek: Uint8Array,
): Promise<boolean> {
  const envelope = await encrypt(dek, TABLE, VALUE_COLUMN, input.id, input.value);
  const result = await db.query(
    `UPDATE identity_fields SET value = $3 WHERE id = $1 AND user_id = $2 RETURNING id`,
    [input.id, input.userId, envelope],
  );
  return result.rows.length > 0;
}

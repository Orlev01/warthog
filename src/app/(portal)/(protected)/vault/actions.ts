// E11-S15 — Vault identity page loader + actions (the injectable, unit-testable
// seam the thin `page.tsx` composes — the convention's `createXActions(deps)`
// factory, as `connectors/actions.ts`, `agents/[id]/actions.ts` and
// `settings/security/actions.ts` do). A Next entry file may export only its
// framework fields, so the identity-triad logic lives here and the entry stays thin
// (OBS-025).
//
// The identity triad is the primary-journey "About you" surface (brief "Identity
// vault" + "Device-held protection"; design §4.1 low tier + §4.2 device-held vault;
// docs/adr/vault-details.md). `load` reads the SESSION person's identity server-side —
// the everyday fields DECRYPTED, the protected details as METADATA ONLY (type, label,
// issuer and how many files, never the value or its ciphertext) — and shapes it into
// <IdentityView/>'s props. The actions persist values, with protected values and files
// arriving ONLY as device ciphertext, gated by an unlock method existing. `openHighTierField`
// hands the owner's own ciphertext back so their device can open a detail to view or edit
// it; nothing here ever decrypts it.
//
// Security (each a reviewer veto; CLAUDE.md + the safety invariants):
//   • Every read/write is member-scoped by `session.userId` — the session's verified
//     id, NEVER a value smuggled in the input. `load` reads only the session person;
//     every mutation is scoped `WHERE … AND user_id = $N`, so another person's field
//     id matches nothing and changes nothing (a safe refusal, never a silent write).
//   • High-tier values arrive ONLY as device ciphertext (design §4.2: the server
//     holds no vault key and never decrypts). A high-tier write is REFUSED when the
//     account has no unlock method set — the reused vault unlock gate
//     (`assertVaultUnlockable`), which treats a recovery code alone as insufficient.
//   • Input is validated at the boundary (INV-102): a malformed / oversized / unknown
//     shape is refused with a 4xx `HttpError` BEFORE any query, so nothing is written.
//     A malformed field id is rejected at the boundary (OBS-049) before it can reach
//     `WHERE id = $1` as a cast. Every value reaches storage bound as a query
//     parameter, so a value shaped like SQL is stored as data and cannot alter a query.
//   • This module reads no `process.env` and holds no secret (INV-103): the db and the
//     KeyWrapper are INJECTED seams, so no ambient env value can surface in the loaded
//     screen or a stored row.
//
// About you suggestions (docs/adr/profile-build.md): `load` also hands the view the
// details an agent has SUGGESTED and the person hasn't answered yet — decrypted, each
// named by its suggesting agent (or "An agent"), one About you already holds left out,
// one that differs from the saved detail of its kind marked. `acceptSuggestion` saves one
// as an everyday detail (and removes it) in one transaction; `declineSuggestion` keeps
// only its match key so it is never suggested again. Both are scoped to the session
// person, and a malformed id is a 4xx before any query. Like the other About you writes,
// neither records an activity entry.

import { z } from "zod";

import { parseParams } from "@/server/http/validate";
import { withTransaction, type Db } from "@/server/db/index";
import { lockCardBilling } from "@/server/vault/card-billing";
import { getUserById } from "@/server/db/users";
import { listAgentsForUser } from "@/server/db/agents";
import { cleanShortText } from "@/domain/content/untrusted";
import { EVERYDAY_DETAIL_KINDS, everydayValueProblem } from "@/domain/vault/everyday-details";
import {
  PROTECTED_DETAIL_TYPES,
  effectiveIssuer,
  isIssuer,
  type ProtectedDetailType,
} from "@/domain/vault/protected-details";
import {
  saveIdentityField,
  updateIdentityField,
  listIdentityFields,
  type IdentityField,
} from "@/server/db/identity-fields";
import {
  saveHighTierField as saveHighTierFieldRow,
  updateHighTierField as updateHighTierFieldRow,
  getHighTierCiphertext,
  listHighTierFields,
  type HighTierFieldMetadata,
} from "@/server/db/high-tier-fields";
import {
  acceptIdentitySuggestion,
  declineIdentitySuggestion,
  listIdentitySuggestions,
  normaliseDetail,
  type IdentitySuggestionKind,
  pruneSavedSuggestions,
} from "@/server/db/identity-suggestions";
import {
  countProtectedFiles,
  deleteProtectedDetail,
  deleteProtectedFile,
  listProtectedFiles,
  saveProtectedFile,
  type ProtectedFileMeta,
} from "@/server/storage/protected-files";
import type { BlobStore } from "@/server/storage/blob";
import { createVaultUnlockActions } from "@/server/vault/unlock";
import { systemRandom } from "@/server/seams/random";
import { systemClock, type Clock } from "@/server/seams/clock";
import type { KeyWrapper } from "@/server/crypto/key-wrapper";
import type { Session } from "@/server/auth/session";

// The injected seams — no process.env, no secret (INV-103). `db` is the
// parameterizing database seam; `keyWrapper` unwraps the session person's own DEK
// (from users.wrapped_dek) so the low-tier values can be decrypted and encrypted;
// `blob` is the private store a protected detail's sealed files live in (only the file
// and detail-removal actions use it); `clock` dates the "not in the future" check on a
// date of birth.
export interface IdentityActionsDeps {
  readonly db: Db;
  readonly keyWrapper: KeyWrapper;
  readonly blob?: BlobStore;
  readonly clock?: Clock;
}

// A detail an agent suggested, as About you shows it: the value DECRYPTED, where the
// agent says it found it (the service, the date on it and its sender; never the
// message id, which the page doesn't need), the suggesting agent's name, and whether
// the person already has a different detail of this kind.
export interface IdentitySuggestionItem {
  readonly id: string;
  readonly kind: IdentitySuggestionKind;
  readonly value: string;
  readonly source: { readonly service: string; readonly date?: string; readonly sender?: string };
  readonly agentName: string;
  readonly differsFrom?: boolean;
}

// A protected detail as the page lists it: its metadata and how many files it keeps.
export type ProtectedDetailItem = HighTierFieldMetadata & { readonly fileCount: number };

// What `load` returns — the owner's identity shaped into the props <IdentityView/> is
// mounted over: low-tier fields DECRYPTED, high-tier fields as METADATA ONLY (never a
// value or its ciphertext), and the details agents have suggested.
export interface IdentityViewData {
  readonly lowTierFields: IdentityField[];
  readonly highTierFields: ProtectedDetailItem[];
  readonly suggestions: IdentitySuggestionItem[];
}

// Every mutation reports its outcome — success, or a refusal naming its reason (the
// unlock gate is closed, or the field is not this person's). Never a silent success
// (conventions: a server action reports success, the refusal reason, or a 4xx).
export type ActionResult = { readonly ok: true } | { readonly ok: false; readonly reason: string };
// A new protected detail's outcome carries its id, so its files can be added to it.
export type SavedResult = { readonly ok: true; readonly id: string } | { readonly ok: false; readonly reason: string };

// A NEW low-tier field: which kind and its plaintext value (DEK-encrypted server-side).
// The owner is taken from the session, never from this input.
export interface SaveLowTierFieldInput {
  readonly kind: string;
  readonly value: string;
}

// An EXISTING low-tier field re-saved by its owner: the field id and its new plaintext
// value (re-encrypted server-side). The owner is taken from the session.
export interface UpdateLowTierFieldInput {
  readonly fieldId: string;
  readonly value: string;
}

// A NEW high-tier field: its type, label and issuer (plaintext metadata) and the
// device-produced ciphertext. The plaintext value NEVER reaches the server.
export interface SaveHighTierFieldInput {
  readonly type: string;
  readonly label: string;
  readonly issuer?: string | null;
  readonly ciphertext: string;
}

// An EXISTING high-tier field re-sealed on its owner's device: its new label, issuer and
// ciphertext. Its type never changes.
export interface UpdateHighTierFieldInput {
  readonly fieldId: string;
  readonly label: string;
  readonly issuer?: string | null;
  readonly ciphertext: string;
}

// Raise an existing low-tier field to high tier: the low-tier field's id plus the
// high-tier type/label and the device ciphertext its value was re-sealed into.
export interface RaiseFieldToHighTierInput {
  readonly fieldId: string;
  readonly type: string;
  readonly label: string;
  readonly ciphertext: string;
}

// One of the session person's fields (either tier) or files, by id.
export interface FieldInput {
  readonly fieldId: string;
}
export interface FileInput {
  readonly fileId: string;
}

// A sealed file for one of the session person's protected details: the device-sealed name
// and type, and the sealed bytes (an uploaded Blob, duck-typed).
export interface AttachProtectedFileInput {
  readonly fieldId: string;
  readonly meta: string;
  readonly file: unknown;
}

// One of the session person's waiting suggestions, by id (the owner is the session's).
export interface SuggestionInput {
  readonly id: string;
}

// What the owner's device needs to open one protected detail: its ciphertext and its
// files' sealed names (the bytes are fetched one at a time).
export type OpenedHighTierField =
  | { readonly ok: true; readonly ciphertext: string; readonly files: readonly ProtectedFileMeta[] }
  | { readonly ok: false; readonly reason: string };

export interface IdentityActions {
  load(session: Session): Promise<IdentityViewData>;
  acceptSuggestion(session: Session, input: SuggestionInput): Promise<ActionResult>;
  declineSuggestion(session: Session, input: SuggestionInput): Promise<ActionResult>;
  saveLowTierField(session: Session, input: SaveLowTierFieldInput): Promise<ActionResult>;
  updateLowTierField(session: Session, input: UpdateLowTierFieldInput): Promise<ActionResult>;
  removeLowTierField(session: Session, input: FieldInput): Promise<ActionResult>;
  saveHighTierField(session: Session, input: SaveHighTierFieldInput): Promise<SavedResult>;
  updateHighTierField(session: Session, input: UpdateHighTierFieldInput): Promise<ActionResult>;
  removeHighTierField(session: Session, input: FieldInput): Promise<ActionResult>;
  openHighTierField(session: Session, input: FieldInput): Promise<OpenedHighTierField>;
  attachProtectedFile(session: Session, input: AttachProtectedFileInput): Promise<ActionResult>;
  removeProtectedFile(session: Session, input: FileInput): Promise<ActionResult>;
  raiseFieldToHighTier(session: Session, input: RaiseFieldToHighTierInput): Promise<ActionResult>;
}

// ---- boundary validation shapes (INV-102) -----------------------------------------
//
// The everyday kinds and the protected types (the store enums). A value outside either
// is refused at the boundary with a 4xx before any write. A low-tier value / high-tier
// label is bounded free text (a grossly oversized one is rejected); the device
// ciphertext is a short opaque `v1:` envelope, capped well above any genuine one (a
// document's fields sealed together). A field id is a uuid, shape-guarded so a non-uuid
// never reaches `WHERE id = $1` as a cast (OBS-049). An issuer is a known country or
// Australian state.
const VALUE_MAX = 4096;
const LABEL_MAX = 256;
const CIPHERTEXT_MAX = 64 * 1024;
const META_MAX = 4096;

const lowTierKindSchema = z.enum(EVERYDAY_DETAIL_KINDS);
const highTierTypeSchema = z.enum(PROTECTED_DETAIL_TYPES);
const fieldIdSchema = z.uuid();
const issuerSchema = z.string().refine(isIssuer).nullable().optional();
const ciphertextSchema = z.string().min(1).max(CIPHERTEXT_MAX);

const saveLowTierFieldSchema = z.object({
  kind: lowTierKindSchema,
  value: z.string().trim().min(1).max(VALUE_MAX),
});
const updateLowTierFieldSchema = z.object({
  fieldId: fieldIdSchema,
  value: z.string().trim().min(1).max(VALUE_MAX),
});
const saveHighTierFieldSchema = z.object({
  type: highTierTypeSchema,
  label: z.string().trim().min(1).max(LABEL_MAX),
  issuer: issuerSchema,
  ciphertext: ciphertextSchema,
});
const updateHighTierFieldSchema = z.object({
  fieldId: fieldIdSchema,
  label: z.string().trim().min(1).max(LABEL_MAX),
  issuer: issuerSchema,
  ciphertext: ciphertextSchema,
});
const raiseFieldToHighTierSchema = z.object({
  fieldId: fieldIdSchema,
  type: highTierTypeSchema,
  label: z.string().trim().min(1).max(LABEL_MAX),
  ciphertext: ciphertextSchema,
});
const fieldSchema = z.object({ fieldId: fieldIdSchema });
const fileSchema = z.object({ fileId: z.uuid() });
const attachSchema = z.object({ fieldId: fieldIdSchema, meta: z.string().startsWith("v1:").max(META_MAX) });
// A suggestion id is a uuid (identity_suggestions.id), shape-guarded like a field id.
const suggestionSchema = z.object({ id: z.uuid() });

// The day after today in UTC, as "YYYY-MM-DD": a date of birth may be no later, so a
// person anywhere in the world can save today's date.
function latestBirthDate(clock: Clock): string {
  return new Date(clock.now().getTime() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

// The uploaded part of a file action, read as bytes when it looks like a Blob (a File from
// a form, or a Blob in a test); anything else is refused at the boundary.
async function uploadedBytes(file: unknown): Promise<Uint8Array | null> {
  if (!file || typeof file !== "object") return null;
  const candidate = file as { size?: unknown; arrayBuffer?: unknown };
  if (typeof candidate.size !== "number" || typeof candidate.arrayBuffer !== "function") return null;
  return new Uint8Array(await (candidate.arrayBuffer as () => Promise<ArrayBuffer>).call(file));
}

// How a suggesting agent is named on About you. The name is the agent's own text, so it is
// cleaned and bounded, and one that would read as the person or as Warthog is quoted (as
// Life admin's provenance lines do). An agent that isn't the person's (or has gone) is "An
// agent".
const UNKNOWN_AGENT = "An agent";
const AGENT_NAME_MAX = 80;
function suggestingAgentName(names: ReadonlyMap<string, string>, agentId: string | null): string {
  const name = agentId ? names.get(agentId) : undefined;
  if (!name) return UNKNOWN_AGENT;
  return /^(you|yourself|me|the person|warthog)$/i.test(name.replace(/[^\p{L}\p{N} ]/gu, "").trim())
    ? `an agent called “${name}”`
    : name;
}

// Where the agent says it found a detail, as the page shows it: the agent's text cleaned
// and bounded (the store's own bounds), and the message id left out.
const SERVICE_MAX = 60;
const SENDER_MAX = 200;
function sourceView(source: { service: string; date?: string; sender?: string }): IdentitySuggestionItem["source"] {
  return {
    service: cleanShortText(source.service, SERVICE_MAX),
    ...(source.date !== undefined ? { date: source.date } : {}),
    ...(source.sender !== undefined ? { sender: cleanShortText(source.sender, SENDER_MAX) } : {}),
  };
}

export function createIdentityActions(deps: IdentityActionsDeps): IdentityActions {
  const { db, keyWrapper } = deps;
  const clock = deps.clock ?? systemClock;

  // Reuse the vault unlock gate (one source of truth for the policy): a high-tier
  // write is allowed only when the person has a PRF-passkey or a passphrase — a
  // recovery code alone is insufficient. The gate's "save_protected" question never
  // draws entropy, so the real `systemRandom` is passed and never invoked.
  const vaultGate = createVaultUnlockActions({ db, random: systemRandom });

  // The blob store, for the actions that touch a protected detail's files. A composition
  // that omits it can still do everything else.
  function blobStore(): BlobStore {
    if (!deps.blob) throw new Error("createIdentityActions: no blob store for protected files");
    return deps.blob;
  }

  // Resolve the session person's unwrapped 256-bit DEK: read their wrapped DEK (bound
  // by userId) and unwrap it through the injected KeyWrapper. Throws when the person
  // has no row (never fails silently) — the page-data / agent-context idiom.
  async function dataKeyFor(userId: string): Promise<Uint8Array> {
    const user = await getUserById(db, userId);
    if (!user) {
      throw new Error("createIdentityActions: no data key for this user");
    }
    return keyWrapper.unwrap(user.wrappedDek);
  }

  // Read ONLY the session person's identity (member-scoped by `session.userId`): the
  // low-tier values decrypted under their DEK, the high-tier fields as metadata only
  // with their file counts.
  async function load(session: Session): Promise<IdentityViewData> {
    const dek = await dataKeyFor(session.userId);
    const lowTierFields = await listIdentityFields(db, session.userId, dek);
    const files = await countProtectedFiles(db, session.userId);
    const highTierFields = (await listHighTierFields(db, session.userId)).map((field) => ({
      ...field,
      fileCount: files.get(field.id) ?? 0,
    }));
    const suggestions = await loadSuggestions(session.userId, dek, lowTierFields);
    return { lowTierFields, highTierFields, suggestions };
  }

  // The session person's waiting suggestions, shaped for the page. One whose detail About
  // you already holds (the same once normalised) is stale and left out; one whose kind
  // About you holds with a different detail is marked `differsFrom`. The agents' names
  // come from one member-scoped read of the person's own agents.
  async function loadSuggestions(
    userId: string,
    dek: Uint8Array,
    fields: readonly IdentityField[],
  ): Promise<IdentitySuggestionItem[]> {
    const waiting = await listIdentitySuggestions(db, userId, dek);
    if (waiting.length === 0) return [];
    const names = new Map<string, string>();
    for (const agent of await listAgentsForUser(db, userId)) {
      names.set(agent.id, cleanShortText(agent.displayName, AGENT_NAME_MAX));
    }
    const items: IdentitySuggestionItem[] = [];
    for (const suggestion of waiting) {
      const normalised = normaliseDetail(suggestion.kind, suggestion.value);
      const saved = fields.filter((field) => field.kind === suggestion.kind);
      if (saved.some((field) => normaliseDetail(suggestion.kind, field.value) === normalised)) continue;
      items.push({
        id: suggestion.id,
        kind: suggestion.kind,
        value: suggestion.value,
        source: sourceView(suggestion.source),
        agentName: suggestingAgentName(names, suggestion.agentId),
        ...(saved.length > 0 ? { differsFrom: true } : {}),
      });
    }
    return items;
  }

  // Add one of the session person's waiting suggestions to About you: validate the id at
  // the boundary (a 4xx before any query), then — in one transaction — save it as an
  // everyday detail and remove the suggestion. A suggestion that isn't theirs (or is no
  // longer waiting) matches nothing and saves nothing ({ ok: false, reason: "not_found" }).
  async function acceptSuggestion(session: Session, input: SuggestionInput): Promise<ActionResult> {
    const valid = parseParams(suggestionSchema, input);
    const dek = await dataKeyFor(session.userId);
    const saved = await withTransaction(db, (tx) => acceptIdentitySuggestion(tx, session.userId, valid.id, dek));
    return saved ? { ok: true } : { ok: false, reason: "not_found" };
  }

  // Decline one of the session person's waiting suggestions ("Not mine"): validate the id
  // at the boundary, then keep only its match key so it is never suggested again. One that
  // isn't theirs (or is no longer waiting) changes nothing.
  async function declineSuggestion(session: Session, input: SuggestionInput): Promise<ActionResult> {
    const valid = parseParams(suggestionSchema, input);
    const declined = await declineIdentitySuggestion(db, session.userId, valid.id);
    return declined ? { ok: true } : { ok: false, reason: "not_found" };
  }

  // Store a NEW low-tier field for the session person (value DEK-encrypted by the
  // store). Validate at the boundary first (a 4xx before any write), then the kind's own
  // shape (a date of birth is a real date, a choice one of its options); the owner is the
  // session's id, so a userId smuggled in the input is ignored.
  async function saveLowTierField(
    session: Session,
    input: SaveLowTierFieldInput,
  ): Promise<ActionResult> {
    const valid = parseParams(saveLowTierFieldSchema, input);
    if (everydayValueProblem(valid.kind, valid.value, latestBirthDate(clock))) return { ok: false, reason: "invalid_value" };
    const dek = await dataKeyFor(session.userId);
    await saveIdentityField(db, { userId: session.userId, kind: valid.kind, value: valid.value }, dek);
    // An agent's waiting suggestion of the same detail is answered (docs/adr/profile-build.md).
    await pruneSavedSuggestions(db, session.userId, dek);
    return { ok: true };
  }

  // Re-save one of the session person's OWN low-tier fields: validate at the boundary (a
  // malformed id or an empty/oversized value is a 4xx before any query) and against its
  // kind, then re-encrypt the value under their DEK and UPDATE scoped to this person — a
  // field that is not theirs matches nothing and changes nothing ({ ok: false, reason:
  // "not_found" }).
  async function updateLowTierField(
    session: Session,
    input: UpdateLowTierFieldInput,
  ): Promise<ActionResult> {
    const valid = parseParams(updateLowTierFieldSchema, input);
    const owned = await db.query(`SELECT kind FROM identity_fields WHERE id = $1 AND user_id = $2`, [
      valid.fieldId,
      session.userId,
    ]);
    const kind = owned.rows[0]?.kind as (typeof EVERYDAY_DETAIL_KINDS)[number] | undefined;
    if (!kind) return { ok: false, reason: "not_found" };
    if (everydayValueProblem(kind, valid.value, latestBirthDate(clock))) return { ok: false, reason: "invalid_value" };
    const dek = await dataKeyFor(session.userId);
    const updated = await updateIdentityField(db, { id: valid.fieldId, userId: session.userId, value: valid.value }, dek);
    if (updated) await pruneSavedSuggestions(db, session.userId, dek);
    return updated ? { ok: true } : { ok: false, reason: "not_found" };
  }

  // Remove one of the session person's OWN everyday details. A postal address a card uses
  // as its billing address stays until the card has another one (the same rule as making
  // it protected). One that isn't theirs matches nothing and removes nothing.
  async function removeLowTierField(session: Session, input: FieldInput): Promise<ActionResult> {
    const valid = parseParams(fieldSchema, input);
    return withTransaction(db, async (tx) => {
      await lockCardBilling(tx, session.userId);
      const inUse = await tx.query(`SELECT 1 FROM cards WHERE user_id = $1 AND billing_address_id = $2 LIMIT 1`, [
        session.userId,
        valid.fieldId,
      ]);
      if (inUse.rows.length > 0) return { ok: false, reason: "billing_address_in_use" } as const;
      const removed = await tx.query(`DELETE FROM identity_fields WHERE id = $1 AND user_id = $2 RETURNING id`, [
        valid.fieldId,
        session.userId,
      ]);
      return removed.rows.length > 0 ? ({ ok: true } as const) : ({ ok: false, reason: "not_found" } as const);
    });
  }

  // Store a NEW high-tier field for the session person — ONLY the device ciphertext
  // plus the plaintext metadata (the server holds no key). Validate at the boundary
  // first (a 4xx before any write), then refuse via the unlock gate when the account
  // has no unlock method set (nothing is stored). The issuer is the one the type allows
  // (a Medicare card is always Australian; a date of birth has none).
  async function saveHighTierField(
    session: Session,
    input: SaveHighTierFieldInput,
  ): Promise<SavedResult> {
    const valid = parseParams(saveHighTierFieldSchema, input);
    const gate = await vaultGate.assertVaultUnlockable(session.userId, { action: "save_protected" });
    if (!gate.ok) return gate;
    const saved = await saveHighTierFieldRow(db, {
      userId: session.userId,
      type: valid.type,
      label: valid.label,
      issuer: effectiveIssuer(valid.type, valid.issuer),
      ciphertext: valid.ciphertext,
    });
    return { ok: true, id: saved.id };
  }

  // Re-save one of the session person's OWN high-tier fields with the device's new
  // ciphertext, label and issuer, gated like a new one. One that isn't theirs changes
  // nothing.
  async function updateHighTierField(session: Session, input: UpdateHighTierFieldInput): Promise<ActionResult> {
    const valid = parseParams(updateHighTierFieldSchema, input);
    const gate = await vaultGate.assertVaultUnlockable(session.userId, { action: "save_protected" });
    if (!gate.ok) return gate;
    const owned = await db.query(`SELECT type FROM high_tier_fields WHERE id = $1 AND user_id = $2`, [
      valid.fieldId,
      session.userId,
    ]);
    const type = owned.rows[0]?.type as ProtectedDetailType | undefined;
    if (!type) return { ok: false, reason: "not_found" };
    const updated = await updateHighTierFieldRow(db, {
      id: valid.fieldId,
      userId: session.userId,
      label: valid.label,
      issuer: effectiveIssuer(type, valid.issuer),
      ciphertext: valid.ciphertext,
    });
    return updated ? { ok: true } : { ok: false, reason: "not_found" };
  }

  // Remove one of the session person's OWN protected details and its files.
  async function removeHighTierField(session: Session, input: FieldInput): Promise<ActionResult> {
    const valid = parseParams(fieldSchema, input);
    const removed = await deleteProtectedDetail(db, blobStore(), session.userId, valid.fieldId);
    return removed ? { ok: true } : { ok: false, reason: "not_found" };
  }

  // Hand the session person's OWN protected detail back to their device to open: its
  // ciphertext and its files' sealed names. Nothing is decrypted here.
  async function openHighTierField(session: Session, input: FieldInput): Promise<OpenedHighTierField> {
    const valid = parseParams(fieldSchema, input);
    const ciphertext = await getHighTierCiphertext(db, session.userId, valid.fieldId);
    if (ciphertext === null) return { ok: false, reason: "not_found" };
    return { ok: true, ciphertext, files: await listProtectedFiles(db, session.userId, valid.fieldId) };
  }

  // Keep a device-sealed file with one of the session person's OWN protected details.
  // The upload must be a Blob of sealed bytes within the size limit; a detail that isn't
  // theirs, or one already holding as many files as it may, stores nothing.
  async function attachProtectedFile(session: Session, input: AttachProtectedFileInput): Promise<ActionResult> {
    const valid = parseParams(attachSchema, { fieldId: input.fieldId, meta: input.meta });
    const bytes = await uploadedBytes(input.file);
    if (!bytes) return { ok: false, reason: "invalid_file" };
    const result = await saveProtectedFile(db, blobStore(), {
      userId: session.userId,
      fieldId: valid.fieldId,
      meta: valid.meta,
      bytes,
    });
    return result.ok ? { ok: true } : { ok: false, reason: result.reason };
  }

  // Remove one of the session person's OWN protected files.
  async function removeProtectedFile(session: Session, input: FileInput): Promise<ActionResult> {
    const valid = parseParams(fileSchema, input);
    const removed = await deleteProtectedFile(db, blobStore(), session.userId, valid.fileId);
    return removed ? { ok: true } : { ok: false, reason: "not_found" };
  }

  // Raise an existing low-tier field to high tier: validate at the boundary (a
  // malformed field id is a 4xx before any query), refuse via the unlock gate when
  // closed (nothing created or removed), then — member-scoped and in ONE transaction
  // so both commit or roll back together — save the high-tier ciphertext FIRST and
  // then REMOVE the low-tier value. A field id that is not this person's (or does not
  // exist) matches nothing, so nothing is created or removed ({ ok: false }).
  async function raiseFieldToHighTier(
    session: Session,
    input: RaiseFieldToHighTierInput,
  ): Promise<ActionResult> {
    const valid = parseParams(raiseFieldToHighTierSchema, input);
    const gate = await vaultGate.assertVaultUnlockable(session.userId, { action: "save_protected" });
    if (!gate.ok) return gate;

    return withTransaction(db, async (tx) => {
      // Serialised with card billing changes, so a card can't be pointed at this address
      // while it is being removed (docs/adr/card-billing-addresses.md).
      await lockCardBilling(tx, session.userId);
      const owned = await tx.query(
        `SELECT id FROM identity_fields WHERE id = $1 AND user_id = $2`,
        [valid.fieldId, session.userId],
      );
      if (owned.rows.length === 0) {
        return { ok: false, reason: "not_found" };
      }
      // Making it protected removes it from About you; a card that uses it as its billing
      // address would be left with none, so the person changes the card's address first.
      const inUse = await tx.query(
        `SELECT 1 FROM cards WHERE user_id = $1 AND billing_address_id = $2 LIMIT 1`,
        [session.userId, valid.fieldId],
      );
      if (inUse.rows.length > 0) {
        return { ok: false, reason: "billing_address_in_use" };
      }
      await saveHighTierFieldRow(tx, {
        userId: session.userId,
        type: valid.type,
        label: valid.label,
        ciphertext: valid.ciphertext,
      });
      await tx.query(
        `DELETE FROM identity_fields WHERE id = $1 AND user_id = $2`,
        [valid.fieldId, session.userId],
      );
      return { ok: true };
    });
  }

  return {
    load,
    acceptSuggestion,
    declineSuggestion,
    saveLowTierField,
    updateLowTierField,
    removeLowTierField,
    saveHighTierField,
    updateHighTierField,
    removeHighTierField,
    openHighTierField,
    attachProtectedFile,
    removeProtectedFile,
    raiseFieldToHighTier,
  };
}

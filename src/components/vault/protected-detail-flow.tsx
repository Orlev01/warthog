"use client";

import * as React from "react";
import { Download, FileText, Lock, LockOpen, Paperclip, Plus, Save, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, SelectField, TextareaField } from "@/components/ui/field";
import { CONTROL_TEXT } from "@/components/ui/input";
import { SensitiveNotice } from "@/components/ui/sensitive-notice";
import { createVaultKey } from "@/client/vault/key";
import { createDeviceVault } from "@/client/vault/device-vault";
import { startVaultAuthentication } from "@/client/vault/prf-ceremony";
import { decryptBytes, decryptValue, encryptBytes, encryptValue } from "@/client/vault/values";
import {
  AU_STATES,
  COUNTRY_CODES,
  PROTECTED_DETAILS,
  PROTECTED_DETAIL_TYPES,
  countryName,
  decodeProtectedContent,
  defaultProtectedLabel,
  effectiveIssuer,
  encodeProtectedContent,
  issuerCountry,
  protectedFieldsFor,
  type ProtectedDetailType,
  type ProtectedFieldSpec,
} from "@/domain/vault/protected-details";
import { PROTECTED_FILE_ACCEPT, PROTECTED_FILE_MAX_BYTES, PROTECTED_FILES_PER_DETAIL } from "@/lib/protected-upload";
import {
  createVaultKeyStep,
  PHRASE_NOT_SAVED_COPY,
  RecoveryPhraseReveal,
  VaultUnlockChoice,
  type UnlockChoice,
  type VaultKeyStep,
  type VaultKeyStepState,
} from "./vault-key-step";
import type { PasskeyAssertion } from "./high-tier-flow";

// A protected detail as a document (docs/adr/vault-details.md; brief "Identity vault" and
// "Device-held protection"; design §4.2 device-held vault). The person picks what it is (a
// passport, a driver licence, a Medicare card …), who issued it (a country, and for
// Australia a state or territory), fills in any of the fields printed on it, adds notes for
// themselves and, if they like, keeps scans or photos with it. Everything is sealed ON THIS
// DEVICE with the vault key before it leaves: the fields together as one value, each file
// as its own sealed bytes, each file's name and type as a sealed note. Warthog stores only
// the locked copies, plus the plaintext type, name and issuer.
//
// A saved detail opens the same way: unlocking the vault on this device fetches its locked
// copy, opens it here and shows the fields to read or change; Save seals them again. Files
// open one at a time, on this device, to download. Closing forgets the opened values and
// the vault key.
//
// The repo's render-testable-AND-interactive split (HighTierFlow + createHighTierFlow):
//   1. ProtectedDetailFlow — the Client Component <IdentityView/> mounts. ADD mode: closed
//      it is "Add a protected detail"; open it is the document form, the unlock choice and
//      the sensitive-moment explainer. OPEN mode: one saved detail's "Open" control; opened
//      it is the same form filled in, with its files.
//   2. createProtectedDetailFlow(deps) — the framework-free controller: unlock (or set up)
//      the vault key, seal and save, open and re-seal, seal and upload files, open a file to
//      download. Reports every outcome in plain words and never leaks a value.
//
// Colour comes from the design tokens (globals.css) — never a raw hex.

export type ProtectedDetailMode = "add" | "open";

// idle: closed (OPEN mode) or being filled in (ADD mode). unlocking: OPEN mode, waiting
// for the person to unlock. opened: OPEN mode, the values are on screen. working: the
// device flow runs. phrase: a new vault recovery phrase waits to be saved. saved: done.
export type ProtectedDetailStatus = "idle" | "unlocking" | "opened" | "working" | "phrase" | "saved" | "error";

// A saved file once its sealed name is opened on this device.
export interface ProtectedFileView {
  readonly id: string;
  readonly name: string;
  readonly type: string;
  readonly size: number;
}

// A file the person chose, not yet sealed and uploaded.
export interface PendingFile {
  readonly name: string;
  readonly type: string;
  readonly size: number;
  readonly read: () => Promise<ArrayBuffer>;
}

export interface ProtectedDetailState {
  readonly type: ProtectedDetailType;
  readonly country: string;
  readonly region: string;
  readonly label: string;
  readonly fields: Readonly<Record<string, string>>;
  readonly notes: string;
  readonly files: readonly ProtectedFileView[];
  readonly pending: readonly PendingFile[];
  readonly status: ProtectedDetailStatus;
  // Whether the saved values are open on screen (OPEN mode).
  readonly opened: boolean;
  readonly error?: string;
  readonly notice?: string;
}

// A saved protected detail as the page lists it (metadata only).
export interface SavedProtectedDetail {
  readonly id: string;
  readonly type: ProtectedDetailType;
  readonly label: string;
  readonly issuer?: string | null;
  readonly fileCount?: number;
}

// The page's server actions.
export type SaveProtectedDetailAction = (input: {
  type: string;
  label: string;
  issuer: string | null;
  ciphertext: string;
}) => Promise<{ ok: boolean; id?: string; reason?: string }>;
export type UpdateProtectedDetailAction = (input: {
  fieldId: string;
  label: string;
  issuer: string | null;
  ciphertext: string;
}) => Promise<{ ok: boolean; reason?: string }>;
export type OpenProtectedDetailAction = (input: {
  fieldId: string;
}) => Promise<
  | { ok: true; ciphertext: string; files: readonly { id: string; meta: string; size: number }[] }
  | { ok: false; reason: string }
>;
export type AttachProtectedFileAction = (form: FormData) => Promise<{ ok: boolean; reason?: string }>;
export type RemoveProtectedFileAction = (input: { fileId: string }) => Promise<{ ok: boolean; reason?: string }>;

export interface ProtectedDetailFlowDeps {
  readonly mode: ProtectedDetailMode;
  readonly detail?: SavedProtectedDetail;
  // The type a new detail starts as.
  readonly initialType?: ProtectedDetailType;
  readonly fetch: typeof fetch;
  readonly startAuthentication: (opts: { optionsJSON: unknown }) => Promise<PasskeyAssertion>;
  readonly createVaultKey: () => Uint8Array;
  readonly saveProtectedDetail?: SaveProtectedDetailAction;
  readonly updateProtectedDetail?: UpdateProtectedDetailAction;
  readonly openProtectedDetail?: OpenProtectedDetailAction;
  readonly attachProtectedFile?: AttachProtectedFileAction;
  readonly removeProtectedFile?: RemoveProtectedFileAction;
  // The sealed bytes of one saved file (default: GET /api/vault/files/<id>).
  readonly readProtectedFile?: (fileId: string) => Promise<Uint8Array<ArrayBuffer>>;
  // The "get the vault key on this device" step (default: the shared step over the device
  // vault and the seams above). A test drives the flow with a stand-in.
  readonly vaultKeyStep?: VaultKeyStep;
  readonly onChange?: () => void;
  readonly onSaved?: () => void;
}

export interface ProtectedDetailController {
  getState(): ProtectedDetailState;
  setType(type: ProtectedDetailType): void;
  setCountry(code: string): void;
  setRegion(code: string): void;
  setLabel(value: string): void;
  setField(key: string, value: string): void;
  setNotes(value: string): void;
  addFiles(files: readonly PendingFile[]): void;
  removePending(index: number): void;
  // OPEN mode: show the unlock step, then unlock and open.
  beginOpen(): void;
  open(): Promise<void>;
  close(): void;
  submit(): Promise<void>;
  removeFile(fileId: string): Promise<void>;
  // Open one saved file on this device, for the component to download.
  readFile(fileId: string): Promise<{ name: string; type: string; bytes: Uint8Array<ArrayBuffer> } | null>;
  getUnlockState(): VaultKeyStepState;
  setUnlockMethod(method: UnlockChoice): void;
  setUnlockPassphrase(value: string): void;
  setRecoveryPhrase(value: string): void;
  setPhraseSaved(value: boolean): void;
  confirmRecoveryPhrase(): Promise<void>;
}

// ─── copy (plain Australian English; no protocol jargon) ───────────────────────────────

const SETUP_FAILED_COPY =
  "We couldn't unlock your vault on this device, so nothing was saved. Check how you unlocked it and try again.";
const OPEN_FAILED_COPY = "We couldn't open this detail on this device. Check how you unlocked it and try again.";
const SAVE_FAILED_COPY = "We couldn't save your detail just now. Please try again.";
const LABEL_MISSING_COPY = "Say what this detail is, for example Tax file number.";
const VALUE_MISSING_COPY = "Type the detail you want to protect.";
const FIELDS_MISSING_COPY = "Fill in at least one of its details before saving.";
const PHRASE_FAILED_COPY = "We couldn't save your recovery phrase, so nothing was saved. Please try again.";
const FILE_TOO_BIG_COPY = `A file can be up to ${PROTECTED_FILE_MAX_BYTES / (1024 * 1024)} MB. Choose a smaller scan or photo.`;
const TOO_MANY_FILES_COPY = `A detail can keep up to ${PROTECTED_FILES_PER_DETAIL} files.`;
const FILE_FAILED_COPY = "We couldn't open that file on this device. Please try again.";
const REMOVE_FILE_FAILED_COPY = "We couldn't remove that file just now. Please try again.";

// The sensitive-moment explainer: HOW the detail is protected and WHO can read it, as the
// add flow has always said it, plus the files and notes, which never leave the vault.
const PROTECTION_EXPLAINER =
  "This detail is encrypted on this device before it's saved, so Warthog stores only a locked copy it can't read. It's released only when you approve a request: then it's unlocked on your device and passed through Warthog once, to that one agent, and not kept. Files and notes you keep with it are never sent to agents.";

// The order the type picker offers the documents in.
const ADDABLE_TYPES: readonly ProtectedDetailType[] = PROTECTED_DETAIL_TYPES;

function bytesLabel(size: number): string {
  if (size >= 1024 * 1024) return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(size / 1024))} KB`;
}

// The country and state inputs for an issuer ("AU-NSW" → AU + AU-NSW).
function issuerParts(issuer: string | null | undefined): { country: string; region: string } {
  if (!issuer) return { country: "", region: "" };
  return { country: issuer.slice(0, 2), region: issuer.includes("-") ? issuer : "" };
}

function emptyState(type: ProtectedDetailType, issuer: string | null | undefined, label = ""): ProtectedDetailState {
  const spec = PROTECTED_DETAILS[type];
  const { country, region } = issuerParts(issuer ?? spec.defaultIssuer ?? null);
  return {
    type,
    country,
    region,
    label,
    fields: {},
    notes: "",
    files: [],
    pending: [],
    status: "idle",
    opened: false,
  };
}

export function createProtectedDetailFlow(deps: ProtectedDetailFlowDeps): ProtectedDetailController {
  const saved = deps.detail;
  let state: ProtectedDetailState = saved
    ? emptyState(saved.type, saved.issuer ?? null, saved.label)
    : emptyState(deps.initialType ?? "passport", null);
  // The vault key while a saved detail is open on screen (forgotten on close).
  let heldKey: Uint8Array<ArrayBuffer> | null = null;
  // What a paused recovery-phrase step was for.
  let afterPhrase: "save" | "open" = "save";

  function set(patch: Partial<ProtectedDetailState>): void {
    state = { ...state, ...patch };
    deps.onChange?.();
  }

  const step =
    deps.vaultKeyStep ??
    createVaultKeyStep({
      vault: createDeviceVault({
        fetch: deps.fetch,
        startAuthentication: deps.startAuthentication,
        createVaultKey: deps.createVaultKey,
      }),
      createIfMissing: deps.mode === "add",
      onChange: () => deps.onChange?.(),
    });

  function issuer(): string | null {
    return effectiveIssuer(state.type, state.region || state.country || null);
  }

  // Seal one chosen file under the vault key and upload it with the detail.
  async function upload(vaultKey: Uint8Array<ArrayBuffer>, fieldId: string, file: PendingFile): Promise<boolean> {
    if (!deps.attachProtectedFile) return false;
    try {
      const sealed = await encryptBytes(vaultKey, new Uint8Array(await file.read()));
      const meta = await encryptValue(vaultKey, JSON.stringify({ name: file.name, type: file.type }));
      const form = new FormData();
      form.set("fieldId", fieldId);
      form.set("meta", meta);
      form.set("file", new Blob([sealed], { type: "application/octet-stream" }));
      const result = await deps.attachProtectedFile(form);
      return result.ok;
    } catch {
      return false;
    }
  }

  // Upload every chosen file; the ones that fail stay chosen, to try again.
  async function uploadPending(vaultKey: Uint8Array<ArrayBuffer>, fieldId: string): Promise<number> {
    const failed: PendingFile[] = [];
    for (const file of state.pending) if (!(await upload(vaultKey, fieldId, file))) failed.push(file);
    set({ pending: failed });
    return failed.length;
  }

  async function sealAndSave(vaultKey: Uint8Array<ArrayBuffer>): Promise<void> {
    const where = issuer();
    let ciphertext: string;
    try {
      ciphertext = await encryptValue(
        vaultKey,
        encodeProtectedContent(state.type, where, { fields: state.fields, notes: state.notes }),
      );
    } catch {
      set({ status: "error", error: SETUP_FAILED_COPY });
      return;
    }
    const label = state.label.trim() || defaultProtectedLabel(state.type, where);
    let fieldId: string | undefined;
    try {
      if (deps.mode === "open" && saved) {
        if (!deps.updateProtectedDetail) throw new Error("no update action is wired");
        const result = await deps.updateProtectedDetail({ fieldId: saved.id, label, issuer: where, ciphertext });
        if (!result.ok) throw new Error("refused");
        fieldId = saved.id;
      } else {
        if (!deps.saveProtectedDetail) throw new Error("no save action is wired");
        const result = await deps.saveProtectedDetail({ type: state.type, label, issuer: where, ciphertext });
        if (!result.ok) throw new Error("refused");
        fieldId = result.id;
      }
    } catch {
      set({ status: "error", error: SAVE_FAILED_COPY });
      return;
    }

    const failed = fieldId && state.pending.length > 0 ? await uploadPending(vaultKey, fieldId) : state.pending.length;
    if (failed > 0) {
      set({
        status: deps.mode === "open" ? "opened" : "saved",
        error: `Your detail is saved, but ${failed === 1 ? "a file" : `${failed} files`} couldn't be added. ${deps.mode === "open" ? "Save again to retry." : "Open it to try again."}`,
      });
    } else {
      set({ status: deps.mode === "open" ? "opened" : "saved", error: undefined, notice: "Your detail is saved." });
    }
    if (deps.mode === "open" && fieldId) await refreshFiles(vaultKey, fieldId);
    deps.onSaved?.();
  }

  // Open the saved detail under the vault key: its fields and its files' names.
  async function openWithKey(vaultKey: Uint8Array<ArrayBuffer>): Promise<void> {
    if (!saved || !deps.openProtectedDetail) {
      set({ status: "error", error: OPEN_FAILED_COPY });
      return;
    }
    try {
      const result = await deps.openProtectedDetail({ fieldId: saved.id });
      if (!result.ok) throw new Error("refused");
      const content = decodeProtectedContent(saved.type, await decryptValue(vaultKey, result.ciphertext));
      const files = await openFiles(vaultKey, result.files);
      heldKey = vaultKey;
      set({ fields: content.fields, notes: content.notes, files, status: "opened", opened: true, error: undefined });
    } catch {
      set({ status: "error", error: OPEN_FAILED_COPY });
    }
  }

  async function openFiles(
    vaultKey: Uint8Array<ArrayBuffer>,
    files: readonly { id: string; meta: string; size: number }[],
  ): Promise<ProtectedFileView[]> {
    const views: ProtectedFileView[] = [];
    for (const file of files) {
      const meta = JSON.parse(await decryptValue(vaultKey, file.meta)) as { name?: unknown; type?: unknown };
      views.push({
        id: file.id,
        name: typeof meta.name === "string" && meta.name ? meta.name : "File",
        type: typeof meta.type === "string" ? meta.type : "",
        size: file.size,
      });
    }
    return views;
  }

  async function refreshFiles(vaultKey: Uint8Array<ArrayBuffer>, fieldId: string): Promise<void> {
    if (!deps.openProtectedDetail) return;
    try {
      const result = await deps.openProtectedDetail({ fieldId });
      if (result.ok) set({ files: await openFiles(vaultKey, result.files) });
    } catch {
      // The list stays as it was; the save itself succeeded.
    }
  }

  // Whether the form holds what this type needs before anything is unlocked or sealed.
  function missing(): string | null {
    if (state.type === "custom") {
      if (state.label.trim() === "") return LABEL_MISSING_COPY;
      if ((state.fields.value ?? "").trim() === "") return VALUE_MISSING_COPY;
      return null;
    }
    const shown = protectedFieldsFor(state.type, issuer());
    return shown.some((field) => (state.fields[field.key] ?? "").trim() !== "") ? null : FIELDS_MISSING_COPY;
  }

  async function submit(): Promise<void> {
    if (state.status === "working" || state.status === "phrase") return; // no double save
    const problem = missing();
    if (problem) {
      set({ status: "error", error: problem, notice: undefined });
      return;
    }
    if (heldKey) {
      set({ status: "working", error: undefined, notice: undefined });
      await sealAndSave(heldKey);
      return;
    }
    set({ status: "working", error: undefined, notice: undefined });
    try {
      const got = await step.obtain();
      if (got.kind === "reveal") {
        afterPhrase = "save";
        set({ status: "phrase" });
        return;
      }
      await sealAndSave(got.vaultKey);
    } catch {
      set({ status: "error", error: SETUP_FAILED_COPY });
    }
  }

  async function open(): Promise<void> {
    if (state.status === "working" || state.status === "phrase") return;
    set({ status: "working", error: undefined });
    try {
      const got = await step.obtain();
      if (got.kind === "reveal") {
        afterPhrase = "open";
        set({ status: "phrase" });
        return;
      }
      await openWithKey(got.vaultKey);
    } catch {
      set({ status: "error", error: OPEN_FAILED_COPY });
    }
  }

  async function confirmRecoveryPhrase(): Promise<void> {
    if (state.status !== "phrase") return;
    if (!step.getState().phraseSaved) {
      set({ error: PHRASE_NOT_SAVED_COPY });
      return;
    }
    set({ status: "working", error: undefined });
    let vaultKey: Uint8Array<ArrayBuffer>;
    try {
      vaultKey = await step.confirmPhrase();
    } catch {
      set({ status: "phrase", error: PHRASE_FAILED_COPY });
      return;
    }
    if (afterPhrase === "open") await openWithKey(vaultKey);
    else await sealAndSave(vaultKey);
  }

  function addFiles(files: readonly PendingFile[]): void {
    const tooBig = files.some((file) => file.size > PROTECTED_FILE_MAX_BYTES);
    const fitting = files.filter((file) => file.size > 0 && file.size <= PROTECTED_FILE_MAX_BYTES);
    const room = PROTECTED_FILES_PER_DETAIL - state.files.length - state.pending.length;
    const kept = fitting.slice(0, Math.max(0, room));
    set({
      pending: [...state.pending, ...kept],
      error: tooBig ? FILE_TOO_BIG_COPY : kept.length < fitting.length ? TOO_MANY_FILES_COPY : undefined,
    });
  }

  async function removeFile(fileId: string): Promise<void> {
    if (!deps.removeProtectedFile) return;
    try {
      const result = await deps.removeProtectedFile({ fileId });
      if (!result.ok) throw new Error("refused");
      set({ files: state.files.filter((file) => file.id !== fileId), error: undefined });
      deps.onSaved?.();
    } catch {
      set({ error: REMOVE_FILE_FAILED_COPY });
    }
  }

  async function readFile(fileId: string): Promise<{ name: string; type: string; bytes: Uint8Array<ArrayBuffer> } | null> {
    const file = state.files.find((candidate) => candidate.id === fileId);
    if (!file || !heldKey) return null;
    try {
      const read = deps.readProtectedFile ?? defaultReadProtectedFile(deps.fetch);
      const bytes = await decryptBytes(heldKey, await read(fileId));
      return { name: file.name, type: file.type, bytes };
    } catch {
      set({ error: FILE_FAILED_COPY });
      return null;
    }
  }

  function close(): void {
    heldKey?.fill(0);
    heldKey = null;
    const label = state.label;
    state = { ...emptyState(state.type, saved?.issuer ?? null, label) };
    deps.onChange?.();
  }

  return {
    getState: () => state,
    setType: (type) => set({ ...emptyState(type, null), status: "idle", error: undefined }),
    setCountry: (code) => set({ country: code, region: code === issuerCountry(state.region) ? state.region : "" }),
    setRegion: (code) => set({ region: code }),
    setLabel: (value) => set({ label: value }),
    setField: (key, value) => set({ fields: { ...state.fields, [key]: value } }),
    setNotes: (value) => set({ notes: value }),
    addFiles,
    removePending: (index) => set({ pending: state.pending.filter((_, at) => at !== index) }),
    beginOpen: () => set({ status: "unlocking", error: undefined }),
    open,
    close,
    submit,
    removeFile,
    readFile,
    getUnlockState: () => step.getState(),
    setUnlockMethod: (method) => step.setMethod(method),
    setUnlockPassphrase: (value) => step.setPassphrase(value),
    setRecoveryPhrase: (value) => step.setRecoveryPhrase(value),
    setPhraseSaved: (value) => step.setPhraseSaved(value),
    confirmRecoveryPhrase,
  };
}

// ─── the real device seams (the thin browser wiring the component defaults to) ─────────

const defaultFetch: typeof fetch = (...args) => globalThis.fetch(...args);

const defaultStartAuthentication = async (opts: { optionsJSON: unknown }): Promise<PasskeyAssertion> =>
  startVaultAuthentication(opts.optionsJSON);

function defaultReadProtectedFile(fetcher: typeof fetch) {
  return async (fileId: string): Promise<Uint8Array<ArrayBuffer>> => {
    const response = await fetcher(`/api/vault/files/${encodeURIComponent(fileId)}`, { credentials: "same-origin" });
    if (!response.ok) throw new Error("file unavailable");
    return new Uint8Array(await response.arrayBuffer());
  };
}

// Hand opened bytes to the browser as a download, then let them go.
function downloadBytes(file: { name: string; type: string; bytes: Uint8Array<ArrayBuffer> }): void {
  const url = URL.createObjectURL(new Blob([file.bytes], { type: file.type || "application/octet-stream" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  link.rel = "noopener";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

// ─── the form ─────────────────────────────────────────────────────────────────────────

const FILE_INPUT_CLASS = `min-h-11 min-w-0 w-full max-w-full text-fg file:me-3 file:min-h-9 file:cursor-pointer file:rounded-full file:border file:border-line file:bg-surface file:px-3 file:text-sm file:font-medium file:text-fg ${CONTROL_TEXT}`;

// Countries for the picker: Australia first, then the rest by name.
let countryOptions: { code: string; name: string }[] | null = null;
function countries(): { code: string; name: string }[] {
  countryOptions ??= [
    { code: "AU", name: countryName("AU") },
    ...COUNTRY_CODES.filter((code) => code !== "AU")
      .map((code) => ({ code, name: countryName(code) }))
      .sort((a, b) => a.name.localeCompare(b.name, "en-AU")),
  ];
  return countryOptions;
}

function DocumentField({
  spec,
  value,
  onChange,
}: {
  spec: ProtectedFieldSpec;
  value: string;
  onChange: (value: string) => void;
}): React.ReactElement {
  if (spec.input === "choice") {
    const options = value !== "" && !spec.options?.includes(value) ? [value, ...(spec.options ?? [])] : (spec.options ?? []);
    return (
      <SelectField label={spec.label} hint={spec.hint} width="short" value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">Choose…</option>
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </SelectField>
    );
  }
  if (spec.input === "multiline") {
    return (
      <TextareaField
        label={spec.label}
        hint={spec.hint}
        rows={3}
        autoComplete="off"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  }
  const dated = spec.input === "date" || spec.input === "month";
  return (
    <Field
      label={spec.label}
      hint={spec.hint}
      placeholder={spec.placeholder}
      inputMode={spec.inputMode}
      autoComplete="off"
      type={dated && (value === "" || (spec.input === "date" ? /^\d{4}-\d{2}-\d{2}$/ : /^\d{4}-\d{2}$/).test(value)) ? spec.input : "text"}
      width={dated ? "short" : "text"}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

function DocumentForm({
  flow,
  state,
  isAdd,
}: {
  flow: ProtectedDetailController;
  state: ProtectedDetailState;
  isAdd: boolean;
}): React.ReactElement {
  const spec = PROTECTED_DETAILS[state.type];
  const where = effectiveIssuer(state.type, state.region || state.country || null);
  const fields = protectedFieldsFor(state.type, where);
  const fileId = React.useId();
  return (
    <div className="flex flex-col gap-4">
      {isAdd ? (
        <SelectField
          label="What is it?"
          width="text"
          hint={spec.hint}
          value={state.type}
          onChange={(event) => flow.setType(event.target.value as ProtectedDetailType)}
        >
          {ADDABLE_TYPES.map((type) => (
            <option key={type} value={type}>
              {PROTECTED_DETAILS[type].label}
            </option>
          ))}
        </SelectField>
      ) : null}

      {spec.issuer !== "none" ? (
        <div className="flex flex-wrap items-start gap-3">
          <SelectField
            label={state.type === "visa" ? "Granted by" : "Issued by"}
            width="text"
            value={state.country}
            onChange={(event) => flow.setCountry(event.target.value)}
          >
            <option value="">Choose a country…</option>
            {countries().map((country) => (
              <option key={country.code} value={country.code}>
                {country.name}
              </option>
            ))}
          </SelectField>
          {spec.issuer === "country_state" && state.country === "AU" ? (
            <SelectField
              label="State or territory"
              width="text"
              value={state.region}
              onChange={(event) => flow.setRegion(event.target.value)}
            >
              <option value="">Choose…</option>
              {AU_STATES.map((region) => (
                <option key={region.code} value={region.code}>
                  {region.name}
                </option>
              ))}
            </SelectField>
          ) : null}
        </div>
      ) : null}

      <Field
        label={state.type === "custom" ? "What is it?" : "Name (optional)"}
        placeholder={state.type === "custom" ? "For example, Tax file number" : defaultProtectedLabel(state.type, where)}
        width="text"
        value={state.label}
        onChange={(event) => flow.setLabel(event.target.value)}
      />

      <fieldset className="flex min-w-0 flex-col gap-3">
        <legend className="mb-2 text-sm font-medium text-fg">
          {state.type === "custom" ? "The detail" : "What's on it (fill in what you like)"}
        </legend>
        <div className="grid min-w-0 gap-3 sm:grid-cols-2">
          {fields.map((field) => (
            <div key={field.key} className={field.input === "multiline" ? "sm:col-span-2" : undefined}>
              <DocumentField
                spec={field.input === "multiline" ? { ...field, label: state.type === "custom" ? "Detail" : field.label } : field}
                value={state.fields[field.key] ?? ""}
                onChange={(value) => flow.setField(field.key, value)}
              />
            </div>
          ))}
        </div>
      </fieldset>

      <TextareaField
        label="Notes (just for you)"
        hint="Kept with the detail and never sent to agents."
        rows={2}
        autoComplete="off"
        value={state.notes}
        onChange={(event) => flow.setNotes(event.target.value)}
      />

      <div className="flex min-w-0 flex-col gap-2">
        <label htmlFor={fileId} className="text-sm font-medium text-fg">
          Files (optional)
        </label>
        <p id={`${fileId}-hint`} className="text-sm text-fg-muted">
          A scan or photo, like a birth certificate or your passport&apos;s photo page. Images or PDFs, up to{" "}
          {PROTECTED_FILE_MAX_BYTES / (1024 * 1024)} MB each. They&apos;re encrypted on this device first and never
          sent to agents.
        </p>
        <input
          id={fileId}
          type="file"
          multiple
          accept={PROTECTED_FILE_ACCEPT}
          aria-describedby={`${fileId}-hint`}
          className={FILE_INPUT_CLASS}
          onChange={(event) => {
            const chosen = Array.from(event.target.files ?? []).map((file) => ({
              name: file.name,
              type: file.type,
              size: file.size,
              read: () => file.arrayBuffer(),
            }));
            flow.addFiles(chosen);
            event.target.value = "";
          }}
        />
        {state.pending.length > 0 ? (
          <ul className="flex flex-col gap-1">
            {state.pending.map((file, index) => (
              <li key={`${file.name}-${index}`} className="flex min-w-0 items-center gap-2 text-sm text-fg">
                <Paperclip aria-hidden={true} className="h-4 w-4 shrink-0 text-fg-muted" />
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {file.name} · {bytesLabel(file.size)} · added when you save
                </span>
                <Button variant="ghost" size="sm" type="button" aria-label={`Don't add ${file.name}`} onClick={() => flow.removePending(index)}>
                  <X aria-hidden={true} className="h-4 w-4 shrink-0" />
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}

function SavedFiles({ flow, state }: { flow: ProtectedDetailController; state: ProtectedDetailState }): React.ReactElement | null {
  if (state.files.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <h4 className="text-sm font-medium text-fg">Saved files</h4>
      <ul className="flex flex-col gap-2">
        {state.files.map((file) => (
          <li key={file.id} className="flex min-w-0 flex-wrap items-center gap-2 text-sm text-fg">
            <FileText aria-hidden={true} className="h-4 w-4 shrink-0 text-fg-muted" />
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              {file.name} · {bytesLabel(file.size)}
            </span>
            <Button
              variant="secondary"
              size="sm"
              type="button"
              aria-label={`Download ${file.name}`}
              onClick={() => {
                void flow.readFile(file.id).then((opened) => {
                  if (opened) downloadBytes(opened);
                });
              }}
            >
              <Download aria-hidden={true} className="h-4 w-4 shrink-0" />
              Download
            </Button>
            <Button variant="ghost" size="sm" type="button" aria-label={`Remove ${file.name}`} onClick={() => void flow.removeFile(file.id)}>
              <X aria-hidden={true} className="h-4 w-4 shrink-0" />
              Remove
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ─── the client component (a thin binding over the controller) ─────────────────────────

export interface ProtectedDetailFlowProps {
  mode: ProtectedDetailMode;
  detail?: SavedProtectedDetail;
  saveProtectedDetail?: SaveProtectedDetailAction;
  updateProtectedDetail?: UpdateProtectedDetailAction;
  openProtectedDetail?: OpenProtectedDetailAction;
  attachProtectedFile?: AttachProtectedFileAction;
  removeProtectedFile?: RemoveProtectedFileAction;
  // ADD mode: whether the form starts open (defaults to closed), and the type it starts as.
  initialOpen?: boolean;
  initialType?: ProtectedDetailType;
  // OPEN mode: further controls beside Open (the detail's Remove).
  actions?: React.ReactNode;
  // The device seams, with real defaults so the control is live by construction.
  fetch?: typeof fetch;
  startAuthentication?: ProtectedDetailFlowDeps["startAuthentication"];
  createVaultKey?: () => Uint8Array;
  readProtectedFile?: ProtectedDetailFlowDeps["readProtectedFile"];
  onSaved?: () => void;
}

export function ProtectedDetailFlow(props: ProtectedDetailFlowProps): React.ReactElement {
  const [formOpen, setFormOpen] = React.useState<boolean>(props.initialOpen ?? false);
  const [, forceUpdate] = React.useReducer((n: number) => n + 1, 0);
  const flowRef = React.useRef<ProtectedDetailController | null>(null);
  function newFlow(): ProtectedDetailController {
    return createProtectedDetailFlow({
      mode: props.mode,
      detail: props.detail,
      initialType: props.initialType,
      fetch: props.fetch ?? defaultFetch,
      startAuthentication: props.startAuthentication ?? defaultStartAuthentication,
      createVaultKey: props.createVaultKey ?? createVaultKey,
      saveProtectedDetail: props.saveProtectedDetail,
      updateProtectedDetail: props.updateProtectedDetail,
      openProtectedDetail: props.openProtectedDetail,
      attachProtectedFile: props.attachProtectedFile,
      removeProtectedFile: props.removeProtectedFile,
      readProtectedFile: props.readProtectedFile,
      onChange: () => forceUpdate(),
      onSaved: props.onSaved,
    });
  }
  if (flowRef.current === null) flowRef.current = newFlow();
  const flow = flowRef.current;
  const state = flow.getState();
  const unlock = flow.getUnlockState();
  const isAdd = props.mode === "add";
  // Forget an opened detail (and the vault key) when the row goes away.
  React.useEffect(() => () => flowRef.current?.close(), []);

  const phraseOnScreen = unlock.newPhrase !== null;
  const messages = (
    <>
      {unlock.notice ? (
        <p role="status" className="text-sm text-fg">
          {unlock.notice}
        </p>
      ) : null}
      {state.error && state.status !== "phrase" ? (
        <p role="alert" className="text-sm text-danger">
          {state.error}
        </p>
      ) : null}
      {state.notice && !state.error ? (
        <p role="status" className="text-sm text-success">
          {state.notice}
        </p>
      ) : null}
      {phraseOnScreen ? (
        <RecoveryPhraseReveal
          phrase={unlock.newPhrase!}
          saved={unlock.phraseSaved}
          onSavedChange={(value) => flow.setPhraseSaved(value)}
          onContinue={() => void flow.confirmRecoveryPhrase()}
          working={state.status === "working"}
          error={state.status === "phrase" ? state.error : undefined}
          continueLabel={isAdd ? "Save the phrase and my detail" : "Save the phrase and open"}
        />
      ) : null}
    </>
  );

  // ─── ADD ───
  if (isAdd) {
    if (!formOpen) {
      return (
        <div className="flex">
          <Button variant="secondary" type="button" onClick={() => setFormOpen(true)}>
            <Plus aria-hidden={true} className="h-4 w-4 shrink-0" />
            Add a protected detail
          </Button>
        </div>
      );
    }
    const done = state.status === "saved";
    return (
      <Card className="flex w-full basis-full flex-col gap-4">
        <h3 className="wh-group-title">Add a protected detail</h3>
        {done ? null : (
          <>
            <DocumentForm flow={flow} state={state} isAdd={true} />
            <VaultUnlockChoice
              state={unlock}
              onMethod={(method) => flow.setUnlockMethod(method)}
              onPassphrase={(value) => flow.setUnlockPassphrase(value)}
              onRecoveryPhrase={(value) => flow.setRecoveryPhrase(value)}
            />
          </>
        )}
        {messages}
        {done || phraseOnScreen ? null : (
          <SensitiveNotice
            explanation={PROTECTION_EXPLAINER}
            confirmLabel="Save protected detail"
            pending={state.status === "working"}
            pendingLabel="Saving…"
            onConfirm={() => void flow.submit()}
          />
        )}
        {state.status !== "working" && state.status !== "phrase" && !phraseOnScreen ? (
          <div className="flex">
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                // A fresh form next time: nothing typed lingers.
                flowRef.current?.close();
                flowRef.current = null;
                setFormOpen(false);
              }}
            >
              {done ? "Close" : "Cancel"}
            </Button>
          </div>
        ) : null}
      </Card>
    );
  }

  // ─── OPEN ───
  const detail = props.detail!;
  const files = detail.fileCount ?? 0;
  const summary = (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-fg [overflow-wrap:anywhere]">{detail.label}</span>
        <Badge icon={Lock}>Protected</Badge>
      </div>
      <p className="text-sm text-fg-muted">
        {PROTECTED_DETAILS[detail.type].label}
        {files > 0 ? ` · ${files === 1 ? "1 file" : `${files} files`}` : ""} · an agent has to ask, and you approve each
        release.
      </p>
    </div>
  );

  if (!state.opened && state.status !== "unlocking" && !(state.status === "working" || state.status === "phrase" || state.status === "error")) {
    return (
      <div className="flex min-w-0 flex-col gap-3">
        {summary}
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" type="button" onClick={() => flow.beginOpen()}>
            <LockOpen aria-hidden={true} className="h-4 w-4 shrink-0" />
            Open
            <span className="sr-only"> {detail.label}</span>
          </Button>
          {props.actions}
        </div>
      </div>
    );
  }

  if (!state.opened) {
    // Unlocking: how, and the step that opens it.
    return (
      <div className="flex min-w-0 flex-col gap-3">
        {summary}
        <Card className="flex flex-col gap-4">
          <p className="text-sm text-fg">Unlock your vault on this device to see and change this detail.</p>
          {phraseOnScreen ? null : (
            <VaultUnlockChoice
              state={unlock}
              onMethod={(method) => flow.setUnlockMethod(method)}
              onPassphrase={(value) => flow.setUnlockPassphrase(value)}
              onRecoveryPhrase={(value) => flow.setRecoveryPhrase(value)}
            />
          )}
          {messages}
          {phraseOnScreen ? null : (
            <div className="flex flex-wrap gap-2">
              <Button
                variant="primary"
                type="button"
                aria-disabled={state.status === "working" || undefined}
                aria-busy={state.status === "working" || undefined}
                onClick={() => void flow.open()}
              >
                <LockOpen aria-hidden={true} className="h-4 w-4 shrink-0" />
                {state.status === "working" ? "Opening…" : "Unlock and open"}
              </Button>
              <Button variant="ghost" type="button" onClick={() => flow.close()}>
                Cancel
              </Button>
            </div>
          )}
        </Card>
      </div>
    );
  }

  // Opened: the values to read or change, the files, Save and Close.
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {summary}
      <Card className="flex flex-col gap-4">
        <form
          aria-label={`Edit ${detail.label}`}
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void flow.submit();
          }}
        >
          <DocumentForm flow={flow} state={state} isAdd={false} />
          <SavedFiles flow={flow} state={state} />
          {messages}
          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              type="submit"
              aria-disabled={state.status === "working" || undefined}
              aria-busy={state.status === "working" || undefined}
            >
              <Save aria-hidden={true} className="h-4 w-4 shrink-0" />
              {state.status === "working" ? "Saving…" : "Save changes"}
            </Button>
            <Button variant="ghost" type="button" onClick={() => flow.close()}>
              Close
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}

export default ProtectedDetailFlow;

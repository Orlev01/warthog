"use client";

import * as React from "react";
import { ShieldCheck, UserRound } from "lucide-react";

import { WorkspaceHeading, WorkspacePanel } from "@/components/shell/workspace-surfaces";
import { EmptyState } from "@/components/ui/empty";
import { ListGroup, LIST_ROW } from "@/components/ui/list-group";
import { PageNotice, type NoticeTone } from "@/components/ui/notice";
import { encryptValue } from "@/client/vault/values";
import { EVERYDAY_DETAILS, EVERYDAY_GROUPS, type EverydayDetailKind } from "@/domain/vault/everyday-details";
import { PROTECTED_GROUPS, type ProtectedDetailType } from "@/domain/vault/protected-details";
import { HighTierFlow, type RaiseFieldToHighTierAction } from "./high-tier-flow";
import {
  LowTierDetailFlow,
  type SaveLowTierFieldAction,
  type UpdateLowTierFieldAction,
} from "./low-tier-detail-flow";
import {
  ProtectedDetailFlow,
  type AttachProtectedFileAction,
  type OpenProtectedDetailAction,
  type RemoveProtectedFileAction,
  type SaveProtectedDetailAction,
  type UpdateProtectedDetailAction,
} from "./protected-detail-flow";
import { RemoveDetail, createRemoveDetailFlow, type RemoveDetailController } from "./remove-detail";
import {
  IdentitySuggestions,
  type IdentitySuggestionView,
  type SuggestionAction,
} from "./identity-suggestions";

// E11-S13 — Vault identity view component (brief "Identity vault"; design §4.1
// low tier + §4.2 device-held vault; primary journey "About you"; docs/adr/vault-details.md).
//
// The identity page is the primary-journey "About you" surface. It renders every
// tier FROM PROPS and never contradicts the device-held-vault rule:
//   - EVERYDAY details (names, date of birth, sex, contact details, work, height, weight,
//     sizes, dietary and access needs, preferences — `src/domain/vault/everyday-details.ts`)
//     are handed back DECRYPTED and rendered EDITABLE in place, each with the input its kind
//     takes, a Save, "Make protected" and Remove; "Add a detail" adds one;
//   - PROTECTED details are documents (a passport, a licence, a Medicare card …,
//     `src/domain/vault/protected-details.ts`) handed back as METADATA ONLY (type, label,
//     issuer, how many files — never a value or its ciphertext) and rendered LOCKED. Each
//     opens on this device (unlock → its fields to read or change, its files to download)
//     and can be removed;
//   - "Add a protected detail" opens the document form with, at that sensitive moment, the
//     plain explainer of HOW it is protected (sealed on the device) and WHO can ever read it.
//
// Organisation: the page heading band (with the outcome of the last plain-form action, if any),
// then, only while agents have suggested details the person hasn't answered, the "Suggested by
// your agents" panel (<IdentitySuggestions/>), then one panel per tier — "Everyday details" and
// "Protected details". Within each, the details are grouped by purpose under titled groups with
// their counts, each detail a divider row rather than its own card — so an opened panel is never
// a card inside a card. A purpose with no details is not shown. The shell's section tabs (About
// you / Cards) are the Vault's one tab row; the view adds no second one.
//
// The one off-device obligation of "Make protected" — "the value is sealed with the vault key on
// the device before it is sent (only ciphertext leaves)" — is the exported pure
// `sealHighTierDetail` below.
//
// Colour comes from the design tokens (globals.css) — never a raw hex.

// --- prop shapes (declared locally so this client VIEW never couples to the server
// db modules; these mirror IdentityViewData.lowTierFields / .highTierFields) ----------

export type LowTierFieldKind = EverydayDetailKind;

// A low-tier field as its owner is handed it back: value DECRYPTED.
export type LowTierField = {
  id: string;
  userId: string;
  kind: LowTierFieldKind;
  value: string;
};

export type HighTierFieldType = ProtectedDetailType;

// A high-tier field as its owner is handed it back: METADATA ONLY — no value, no
// ciphertext. `issuer` and `fileCount` are optional so a prop-driven render that predates
// them still type-checks.
export type HighTierField = {
  id: string;
  userId: string;
  type: HighTierFieldType;
  label: string;
  tier: "high";
  issuer?: string | null;
  fileCount?: number;
};

export type RemoveFieldAction = (input: { fieldId: string }) => Promise<{ ok: boolean; reason?: string }>;

export type IdentityViewProps = {
  lowTierFields: ReadonlyArray<LowTierField>;
  highTierFields: ReadonlyArray<HighTierField>;
  // Selects the initial state of the "add a protected detail" form. When true the form is
  // OPEN; defaults to CLOSED.
  addingHighTier?: boolean;
  // The page's server actions. The page always supplies the real ones; a prop-driven render
  // (a preview, a render test) may omit them, in which case nothing is stored.
  saveHighTierField?: SaveProtectedDetailAction;
  updateHighTierField?: UpdateProtectedDetailAction;
  removeHighTierField?: RemoveFieldAction;
  openHighTierField?: OpenProtectedDetailAction;
  attachProtectedFile?: AttachProtectedFileAction;
  removeProtectedFile?: RemoveProtectedFileAction;
  raiseFieldToHighTier?: RaiseFieldToHighTierAction;
  saveLowTierField?: SaveLowTierFieldAction;
  updateLowTierField?: UpdateLowTierFieldAction;
  removeLowTierField?: RemoveFieldAction;
  // The details agents have suggested and the person hasn't answered yet, and the page's
  // plain-form server actions that add or decline one. The panel shows only when there are
  // suggestions and both actions are supplied (a preview without them shows none).
  suggestions?: ReadonlyArray<IdentitySuggestionView>;
  acceptSuggestion?: SuggestionAction;
  declineSuggestion?: SuggestionAction;
  // The outcome of the last plain-form action, in plain words (the page maps `?notice=`).
  notice?: { readonly tone: NoticeTone; readonly text: string } | null;
};

// The high-tier detail a person enters, before it is sealed on the device.
export type HighTierDetail = {
  type: HighTierFieldType;
  label: string;
  value: string;
};

// What leaves the device for the server to store: the plaintext metadata plus ONLY
// the sealed `v1:` ciphertext — never the plaintext value (the server holds no key).
export type HighTierSubmission = {
  type: HighTierFieldType;
  label: string;
  ciphertext: string;
};

// --- the device-seal step (the one off-device obligation) --------------------------
//
// Seal `detail.value` under the in-memory vault key and return the submission the
// server stores. The value is encrypted IN THE BROWSER with the vault key (the
// `v1:` envelope that round-trips under the SAME key via decryptValue); only that
// ciphertext and the plaintext metadata (type, label) leave the device.
export async function sealHighTierDetail(
  vaultKey: Uint8Array<ArrayBuffer>,
  detail: HighTierDetail,
): Promise<HighTierSubmission> {
  const ciphertext = await encryptValue(vaultKey, detail.value);
  return { type: detail.type, label: detail.label, ciphertext };
}

// --- purpose groups ----------------------------------------------------------------

// `fields` in the everyday groups, in group order, keeping each group's kind order and then
// the order the fields arrived in; groups with nothing in them are left out.
function groupLowTier(fields: ReadonlyArray<LowTierField>) {
  return EVERYDAY_GROUPS.map((group) => ({
    ...group,
    fields: group.kinds.flatMap((kind) => fields.filter((field) => field.kind === kind)),
  })).filter((group) => group.fields.length > 0);
}

// `fields` in the protected groups; a type in no group lands in "Other", so nothing is
// dropped.
function groupHighTier(fields: ReadonlyArray<HighTierField>) {
  const known = new Set(PROTECTED_GROUPS.flatMap((group) => group.types));
  return PROTECTED_GROUPS.map((group) => ({
    id: group.id,
    title: group.title,
    fields: [
      ...group.types.flatMap((type) => fields.filter((field) => field.type === type)),
      ...(group.id === "other" ? fields.filter((field) => !known.has(field.type)) : []),
    ],
  })).filter((group) => group.fields.length > 0);
}

// --- field rows --------------------------------------------------------------------

// An everyday field: editable in place with a Save through updateLowTierField, a live
// "Make protected" flow that re-seals its current value on the device (the device behaviour
// is pinned by high-tier-flow.test.tsx), and Remove.
function LowTierRow({
  field,
  raiseFieldToHighTier,
  updateLowTierField,
  removeLowTierField,
}: {
  field: LowTierField;
  raiseFieldToHighTier?: RaiseFieldToHighTierAction;
  updateLowTierField?: UpdateLowTierFieldAction;
  removeLowTierField?: RemoveFieldAction;
}) {
  const label = EVERYDAY_DETAILS[field.kind]?.label ?? field.kind;
  const [, forceUpdate] = React.useReducer((n: number) => n + 1, 0);
  const removeRef = React.useRef<RemoveDetailController | null>(null);
  if (removeRef.current === null && removeLowTierField) {
    removeRef.current = createRemoveDetailFlow({
      remove: () => removeLowTierField({ fieldId: field.id }),
      onChange: () => forceUpdate(),
    });
  }
  if (removeRef.current?.getState().stage === "removed") {
    return (
      <li className={LIST_ROW}>
        <p role="status" className="text-sm text-fg-muted">
          {label} was removed.
        </p>
      </li>
    );
  }
  return (
    <li className={`${LIST_ROW} py-4`}>
      <LowTierDetailFlow
        mode="edit"
        field={field}
        label={label}
        updateLowTierField={updateLowTierField}
        actions={
          <>
            <HighTierFlow
              mode="raise"
              field={{ id: field.id, value: field.value, label, kind: field.kind }}
              raiseFieldToHighTier={raiseFieldToHighTier}
            />
            {removeRef.current ? (
              <RemoveDetail
                name={label}
                consequence={`Remove your ${label.toLowerCase()}? Agents can no longer use it.`}
                flow={removeRef.current}
              />
            ) : null}
          </>
        }
      />
    </li>
  );
}

// A protected field: LOCKED — its label, what it is and how many files it keeps, never its
// value (the view is only ever handed metadata). Open unlocks it on this device.
function HighTierRow({
  field,
  actions,
}: {
  field: HighTierField;
  actions: Pick<
    IdentityViewProps,
    "updateHighTierField" | "removeHighTierField" | "openHighTierField" | "attachProtectedFile" | "removeProtectedFile"
  >;
}) {
  const [, forceUpdate] = React.useReducer((n: number) => n + 1, 0);
  const removeRef = React.useRef<RemoveDetailController | null>(null);
  const remove = actions.removeHighTierField;
  if (removeRef.current === null && remove) {
    removeRef.current = createRemoveDetailFlow({
      remove: () => remove({ fieldId: field.id }),
      onChange: () => forceUpdate(),
    });
  }
  if (removeRef.current?.getState().stage === "removed") {
    return (
      <li className={LIST_ROW}>
        <p role="status" className="text-sm text-fg-muted [overflow-wrap:anywhere]">
          {field.label} was removed from your vault.
        </p>
      </li>
    );
  }
  return (
    <li className={`${LIST_ROW} py-4`}>
      <ProtectedDetailFlow
        mode="open"
        detail={{
          id: field.id,
          type: field.type,
          label: field.label,
          issuer: field.issuer ?? null,
          fileCount: field.fileCount ?? 0,
        }}
        updateProtectedDetail={actions.updateHighTierField}
        openProtectedDetail={actions.openHighTierField}
        attachProtectedFile={actions.attachProtectedFile}
        removeProtectedFile={actions.removeProtectedFile}
        actions={
          removeRef.current ? (
            <RemoveDetail
              name={field.label}
              consequence={`Remove ${field.label}${field.fileCount ? " and its files" : ""}? It is deleted from your vault, and agents can no longer ask for it.`}
              flow={removeRef.current}
            />
          ) : null
        }
      />
    </li>
  );
}

export function IdentityView({
  lowTierFields,
  highTierFields,
  addingHighTier = false,
  saveHighTierField,
  updateHighTierField,
  removeHighTierField,
  openHighTierField,
  attachProtectedFile,
  removeProtectedFile,
  raiseFieldToHighTier,
  saveLowTierField,
  updateLowTierField,
  removeLowTierField,
  suggestions = [],
  acceptSuggestion,
  declineSuggestion,
  notice,
}: IdentityViewProps) {
  const lowGroups = groupLowTier(lowTierFields);
  const highGroups = groupHighTier(highTierFields);
  const protectedActions = { updateHighTierField, removeHighTierField, openHighTierField, attachProtectedFile, removeProtectedFile };
  return (
    <>
      <WorkspaceHeading
        title="About you"
        description="Everyday details your agents can use, and protected details they have to ask you for each time."
      />
      {notice ? <PageNotice tone={notice.tone}>{notice.text}</PageNotice> : null}

      {/* ----- Suggested by your agents: each added or declined on its own ----- */}
      {suggestions.length > 0 && acceptSuggestion && declineSuggestion ? (
        <IdentitySuggestions
          suggestions={suggestions}
          acceptSuggestion={acceptSuggestion}
          declineSuggestion={declineSuggestion}
        />
      ) : null}

      {/* ----- Everyday details: editable in place, by purpose ----- */}
      <WorkspacePanel
        title="Everyday details"
        description="Your names, date of birth, contact details, sizes, needs and preferences. Agents you allow can read these without asking."
      >
        <div className="flex flex-col gap-4">
          {lowGroups.length === 0 ? (
            <EmptyState
              variant="inline"
              icon={UserRound}
              heading="No everyday details yet."
              description="Add your name, date of birth, email, phone or postal address so your agents can use them."
            />
          ) : (
            lowGroups.map((group) => (
              <ListGroup key={group.id} id={`vault-${group.id}`} title={group.title} count={group.fields.length} level={3}>
                {group.fields.map((field) => (
                  <LowTierRow
                    key={field.id}
                    field={field}
                    raiseFieldToHighTier={raiseFieldToHighTier}
                    updateLowTierField={updateLowTierField}
                    removeLowTierField={removeLowTierField}
                  />
                ))}
              </ListGroup>
            ))
          )}
          <div className="border-t border-line pt-4">
            <LowTierDetailFlow
              mode="add"
              saveLowTierField={saveLowTierField}
              savedKinds={lowTierFields.map((field) => field.kind)}
            />
          </div>
        </div>
      </WorkspacePanel>

      {/* ----- Protected details: documents encrypted on the device, by kind ----- */}
      <WorkspacePanel
        title="Protected details"
        description="Your passport, licence, Medicare card and other documents, with any scans you keep. They're encrypted on this device before they're saved, and an agent has to ask you each time."
      >
        <div className="flex flex-col gap-4">
          {highGroups.length === 0 ? (
            <EmptyState
              variant="inline"
              icon={ShieldCheck}
              heading="No protected details yet."
              description="Add one when an agent will need it for you, like your passport for a booking."
            />
          ) : (
            highGroups.map((group) => (
              <ListGroup key={group.id} id={`vault-protected-${group.id}`} title={group.title} count={group.fields.length} level={3}>
                {group.fields.map((field) => (
                  <HighTierRow key={field.id} field={field} actions={protectedActions} />
                ))}
              </ListGroup>
            ))
          )}
          {/* The live on-device add flow: closed it is the "Add a protected detail" control,
              open it seals the document under the vault key and submits only ciphertext +
              metadata. */}
          <div className="border-t border-line pt-4">
            <ProtectedDetailFlow
              mode="add"
              saveProtectedDetail={saveHighTierField}
              attachProtectedFile={attachProtectedFile}
              initialOpen={addingHighTier}
            />
          </div>
        </div>
      </WorkspacePanel>
    </>
  );
}

export default IdentityView;

import * as React from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { signInPath } from "@/server/auth/sign-in-path";
import { revalidatePath } from "next/cache";

import { loadConfig } from "@/server/config";
import { getServerDb } from "@/server/db/server";
import { verifySession } from "@/server/auth/session";
import { selectKeyWrapper } from "@/server/crypto/key-wrapper";
import { systemClock } from "@/server/seams/clock";
import { HttpError } from "@/server/http/validate";
import type { Session } from "@/server/auth/session";
import {
  createIdentityActions,
  type IdentityActions,
  type SaveLowTierFieldInput,
  type UpdateLowTierFieldInput,
  type SaveHighTierFieldInput,
  type UpdateHighTierFieldInput,
  type RaiseFieldToHighTierInput,
  type FieldInput,
  type FileInput,
  type OpenedHighTierField,
} from "./actions";
import { aboutYouNotice, aboutYouReturnUrl, type AboutYouNotice } from "./notices";
import { IdentityView } from "@/components/vault/identity-view";
import { RecoveryPhraseSettings } from "@/components/vault/recovery-phrase-settings";
import { listMethods } from "@/server/db/vault-unlock-methods";
import { selectBlobStore } from "@/server/storage/blob";
import { PageContainer } from "@/components/shell/page-container";
import type { Metadata } from "next";

// The page title (review fix G8, WCAG 2.4.2): "%s · Warthog" via the root template.
export const metadata: Metadata = { title: "About you" };

// E11-S15 — Vault identity page (the thin protected-page loader over the tested
// `createIdentityActions` seam, `./actions`). It reads the signed-in session from the
// host-locked `__Host-wh_session` cookie, turns it (via the seam's `load`) into the
// person's own identity — everyday values decrypted, protected details as metadata only
// — and mounts <IdentityView/> over it, with the server actions below.
//
// Thin by design (the server-composition-roots addendum): the per-request cookie is
// read BEFORE `getServerDb()` so `next build` marks the page dynamic and never
// prerenders it or opens the database at build time; config is read INSIDE the handler
// (`loadConfig()`), never at module load; the database comes from the process-wide
// `getServerDb()`, never `createDb`, and the shared handle is never closed. The
// `(protected)` layout already guards every page in the app shell. Config and secrets
// flow only through `loadConfig()` (INV-103) — this entry reads no `process.env` of
// its own.

const SESSION_COOKIE = "__Host-wh_session";

// Per-request resolution for the server actions: re-read the cookie, verify the session
// and build the actions over fresh handles (never the loader's — the
// server-composition-roots addendum). Null when the session no longer verifies. Each
// action takes the owner from the verified session (never the body) and reports every
// outcome in plain words rather than failing silently.
async function requestIdentityActions(): Promise<{
  session: Session;
  actions: IdentityActions;
} | null> {
  const requestToken = (await cookies()).get(SESSION_COOKIE)?.value ?? null;
  const requestConfig = loadConfig();
  const requestDb = await getServerDb();
  const requestSession = requestToken
    ? await verifySession(requestDb, requestToken, { clock: systemClock })
    : null;
  if (!requestSession) return null;
  const requestKeyWrapper = selectKeyWrapper({
    nodeEnv: requestConfig.nodeEnv,
    localKek: requestConfig.devKek,
  });
  const blob = selectBlobStore({
    nodeEnv: requestConfig.nodeEnv,
    account: requestConfig.blob.account,
    container: requestConfig.blob.container,
  });
  return {
    session: requestSession,
    actions: createIdentityActions({ db: requestDb, keyWrapper: requestKeyWrapper, blob, clock: systemClock }),
  };
}

// A boundary rejection (a 4xx HttpError — a malformed id, an empty or oversized value, an
// unknown kind) comes back to the form as a plain refusal it can explain, never a crash.
async function reportRefusals<T extends { ok: boolean; reason?: string }>(
  run: () => Promise<T>,
): Promise<T | { ok: false; reason: string }> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof HttpError) return { ok: false, reason: "invalid_request" };
    throw error;
  }
}

// Run one of the session person's About you changes, and refresh the page when it worked.
async function change<T extends { ok: boolean; reason?: string }>(
  run: (request: { session: Session; actions: IdentityActions }) => Promise<T>,
): Promise<T | { ok: false; reason: string }> {
  const request = await requestIdentityActions();
  if (!request) return { ok: false, reason: "unauthenticated" };
  const result = await reportRefusals(() => run(request));
  if (result.ok) revalidatePath("/vault");
  return result;
}

// Everyday details: add, re-save and remove (review fix G1; docs/adr/vault-details.md).
async function saveLowTierField(input: SaveLowTierFieldInput) {
  "use server";
  return change(({ session, actions }) => actions.saveLowTierField(session, input));
}

async function updateLowTierField(input: UpdateLowTierFieldInput) {
  "use server";
  return change(({ session, actions }) => actions.updateLowTierField(session, input));
}

async function removeLowTierField(input: FieldInput) {
  "use server";
  return change(({ session, actions }) => actions.removeLowTierField(session, input));
}

// Protected details: each stores ONLY what the device sealed (ciphertext + metadata).
async function saveHighTierField(input: SaveHighTierFieldInput) {
  "use server";
  return change(({ session, actions }) => actions.saveHighTierField(session, input));
}

async function updateHighTierField(input: UpdateHighTierFieldInput) {
  "use server";
  return change(({ session, actions }) => actions.updateHighTierField(session, input));
}

async function removeHighTierField(input: FieldInput) {
  "use server";
  return change(({ session, actions }) => actions.removeHighTierField(session, input));
}

async function raiseFieldToHighTier(input: RaiseFieldToHighTierInput) {
  "use server";
  return change(({ session, actions }) => actions.raiseFieldToHighTier(session, input));
}

// Hand a protected detail's locked copy back to the owner's device to open. Nothing
// changes, so nothing is refreshed.
async function openHighTierField(input: FieldInput): Promise<OpenedHighTierField> {
  "use server";
  const request = await requestIdentityActions();
  if (!request) return { ok: false, reason: "unauthenticated" };
  return reportRefusals(() => request.actions.openHighTierField(request.session, input));
}

// Keep a device-sealed file with a protected detail: the form carries the detail's id, the
// sealed name and type, and the sealed bytes.
async function attachProtectedFile(formData: FormData) {
  "use server";
  const text = (name: string) => {
    const value = formData.get(name);
    return typeof value === "string" ? value : "";
  };
  return change(({ session, actions }) =>
    actions.attachProtectedFile(session, { fieldId: text("fieldId"), meta: text("meta"), file: formData.get("file") }),
  );
}

async function removeProtectedFile(input: FileInput) {
  "use server";
  return change(({ session, actions }) => actions.removeProtectedFile(session, input));
}

// Add or decline one of the session person's suggestions (docs/adr/profile-build.md): the
// panel's plain forms post the suggestion's id, so they work before the page's JavaScript
// loads. The session is re-verified per request (no session goes to sign-in), the owner is
// the session's, and the outcome comes back as a `?notice=` in plain words: a suggestion
// that isn't waiting (another person's id, or one already answered) or a malformed id is a
// plain refusal, never a crash and never a silent success.
async function answerSuggestion(
  formData: FormData,
  success: AboutYouNotice,
  answer: (actions: IdentityActions, session: Session, input: { id: string }) => Promise<{ ok: boolean; reason?: string }>,
): Promise<never> {
  const request = await requestIdentityActions();
  if (!request) redirect(await signInPath());
  const raw = formData.get("id");
  const input = { id: typeof raw === "string" ? raw : "" };
  const result = await reportRefusals(() => answer(request.actions, request.session, input));
  const notice: AboutYouNotice = result.ok ? success : result.reason === "not_found" ? "suggestion_gone" : "problem";
  revalidatePath("/vault");
  redirect(aboutYouReturnUrl(notice));
}

async function acceptSuggestion(formData: FormData): Promise<void> {
  "use server";
  await answerSuggestion(formData, "suggestion_added", (actions, session, input) => actions.acceptSuggestion(session, input));
}

async function declineSuggestion(formData: FormData): Promise<void> {
  "use server";
  await answerSuggestion(formData, "suggestion_declined", (actions, session, input) => actions.declineSuggestion(session, input));
}

export default async function VaultPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Read the request first: touching the cookie marks the page dynamic, so
  // `next build` never prerenders it (and never opens the database at build time).
  const notice = aboutYouNotice((await searchParams).notice);
  const token = (await cookies()).get(SESSION_COOKIE)?.value ?? null;
  const config = loadConfig();
  const db = await getServerDb();
  const session = token ? await verifySession(db, token, { clock: systemClock }) : null;
  if (!session) {
    redirect(await signInPath());
  }

  // The KeyWrapper (local AES outside production, Key Vault in production) lets the
  // seam unwrap the session person's own DEK to decrypt their low-tier values.
  const keyWrapper = selectKeyWrapper({ nodeEnv: config.nodeEnv, localKek: config.devKek });
  const data = await createIdentityActions({ db, keyWrapper }).load(session);
  // Which unlock methods the session person has (never a wrapped key), so the recovery
  // phrase panel can say whether a vault recovery phrase exists (review fix W1).
  const unlockMethods = await listMethods(db, session.userId);

  return (
    <PageContainer>
      <IdentityView
        lowTierFields={data.lowTierFields}
        highTierFields={data.highTierFields}
        saveHighTierField={saveHighTierField}
        updateHighTierField={updateHighTierField}
        removeHighTierField={removeHighTierField}
        openHighTierField={openHighTierField}
        attachProtectedFile={attachProtectedFile}
        removeProtectedFile={removeProtectedFile}
        raiseFieldToHighTier={raiseFieldToHighTier}
        saveLowTierField={saveLowTierField}
        updateLowTierField={updateLowTierField}
        removeLowTierField={removeLowTierField}
        suggestions={data.suggestions}
        acceptSuggestion={acceptSuggestion}
        declineSuggestion={declineSuggestion}
        notice={notice}
      />
      <RecoveryPhraseSettings
        hasRecoveryPhrase={unlockMethods.includes("recovery")}
        hasVault={unlockMethods.length > 0}
      />
    </PageContainer>
  );
}

// A protected detail as a document (src/components/vault/protected-detail-flow.tsx;
// docs/adr/vault-details.md): the controller seals the fields together and each file on its
// own under the vault key, opens a saved one on the device, and never sends a readable value.
//
// The controller is DRIVEN with a stand-in for the shared "get the vault key" step (its own
// behaviour is pinned by vault-key-step.test.tsx and high-tier-flow.test.tsx) and fake page
// actions; what the actions receive is checked by opening it with the same key.

import * as React from "react";
import { test } from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";

import { createProtectedDetailFlow, ProtectedDetailFlow, type PendingFile } from "./protected-detail-flow";
import type { VaultKeyStep } from "./vault-key-step";
import { decryptBytes, decryptValue, encryptBytes, encryptValue } from "@/client/vault/values";

const VK = new Uint8Array(webcrypto.getRandomValues(new Uint8Array(32))) as Uint8Array<ArrayBuffer>;
const FIELD_ID = "3f1c2a52-6f0e-4c8e-9a51-0d7f0e0b5a11";

// The shared step, standing in: it always hands back the vault key.
function keyStep(): VaultKeyStep & { readonly obtained: number } {
  let obtained = 0;
  return {
    get obtained() {
      return obtained;
    },
    getState: () => ({ method: "passkey", passphrase: "", recoveryPhrase: "", newPhrase: null, phraseSaved: false, notice: null }),
    setMethod: () => {},
    setPassphrase: () => {},
    setRecoveryPhrase: () => {},
    setPhraseSaved: () => {},
    obtain: async () => {
      obtained += 1;
      return { kind: "key", vaultKey: VK };
    },
    confirmPhrase: async () => VK,
    cancelPhrase: () => {},
  };
}

const unused = (async () => {
  throw new Error("not called");
}) as never;

function file(name: string, text: string, type = "application/pdf"): PendingFile {
  const bytes = new TextEncoder().encode(text);
  return { name, type, size: bytes.byteLength, read: async () => bytes.buffer as ArrayBuffer };
}

test("adding a passport seals its fields together, names it, and seals each chosen file and its name", async () => {
  const saved: Record<string, unknown>[] = [];
  const uploads: FormData[] = [];
  const flow = createProtectedDetailFlow({
    mode: "add",
    fetch: unused,
    startAuthentication: unused,
    createVaultKey: unused,
    vaultKeyStep: keyStep(),
    saveProtectedDetail: async (input) => {
      saved.push(input);
      return { ok: true, id: FIELD_ID };
    },
    attachProtectedFile: async (form) => {
      uploads.push(form);
      return { ok: true };
    },
  });
  assert.equal(flow.getState().type, "passport");
  assert.equal(flow.getState().country, "AU", "a passport starts as Australian");
  flow.setField("passportNumber", "PA1234567");
  flow.setField("surname", "CITIZEN");
  flow.setNotes("In the safe");
  flow.addFiles([file("photo-page.pdf", "SCAN-OF-THE-PHOTO-PAGE")]);
  await flow.submit();

  assert.equal(flow.getState().status, "saved", flow.getState().error);
  assert.equal(saved.length, 1);
  const [input] = saved as [{ type: string; label: string; issuer: string | null; ciphertext: string }];
  assert.deepEqual([input.type, input.label, input.issuer], ["passport", "Passport (Australia)", "AU"]);
  assert.doesNotMatch(JSON.stringify(input), /PA1234567|CITIZEN|safe/, "nothing readable leaves");
  assert.deepEqual(JSON.parse(await decryptValue(VK, input.ciphertext)), {
    v: 1,
    fields: { passportNumber: "PA1234567", surname: "CITIZEN" },
    notes: "In the safe",
  });

  assert.equal(uploads.length, 1);
  const form = uploads[0]!;
  assert.equal(form.get("fieldId"), FIELD_ID, "the file goes with the detail just saved");
  assert.deepEqual(JSON.parse(await decryptValue(VK, String(form.get("meta")))), { name: "photo-page.pdf", type: "application/pdf" });
  const sealed = new Uint8Array(await (form.get("file") as Blob).arrayBuffer()) as Uint8Array<ArrayBuffer>;
  assert.equal(new TextDecoder().decode(await decryptBytes(VK, sealed)), "SCAN-OF-THE-PHOTO-PAGE");
  assert.doesNotMatch(new TextDecoder().decode(sealed), /SCAN-OF/, "the uploaded bytes are sealed");
  assert.deepEqual(flow.getState().pending, [], "nothing is left waiting");
});

test("a licence from NSW is issued by the state, and its card number is kept; nothing empty is saved", async () => {
  const saved: { label: string; issuer: string | null; ciphertext: string }[] = [];
  const flow = createProtectedDetailFlow({
    mode: "add",
    initialType: "driver_licence",
    fetch: unused,
    startAuthentication: unused,
    createVaultKey: unused,
    vaultKeyStep: keyStep(),
    saveProtectedDetail: async (input) => {
      saved.push(input);
      return { ok: true, id: FIELD_ID };
    },
  });
  await flow.submit();
  assert.match(flow.getState().error ?? "", /at least one/, "an empty document is explained, not saved");
  assert.equal(saved.length, 0);

  flow.setRegion("AU-NSW");
  flow.setField("licenceNumber", "12345678");
  flow.setField("cardNumber", "2012345678");
  await flow.submit();
  assert.equal(saved[0]!.label, "Driver licence (NSW)");
  assert.equal(saved[0]!.issuer, "AU-NSW");
  assert.deepEqual(JSON.parse(await decryptValue(VK, saved[0]!.ciphertext)).fields, { licenceNumber: "12345678", cardNumber: "2012345678" });
});

test("something else needs a name and a value", async () => {
  const flow = createProtectedDetailFlow({
    mode: "add",
    initialType: "custom",
    fetch: unused,
    startAuthentication: unused,
    createVaultKey: unused,
    vaultKeyStep: keyStep(),
    saveProtectedDetail: async () => ({ ok: true, id: FIELD_ID }),
  });
  await flow.submit();
  assert.match(flow.getState().error ?? "", /Say what this detail is/);
  flow.setLabel("Tax file number");
  await flow.submit();
  assert.match(flow.getState().error ?? "", /Type the detail/);
});

test("a file over the limit isn't added, and the person is told why", () => {
  const flow = createProtectedDetailFlow({ mode: "add", fetch: unused, startAuthentication: unused, createVaultKey: unused, vaultKeyStep: keyStep() });
  flow.addFiles([{ name: "huge.pdf", type: "application/pdf", size: 11 * 1024 * 1024, read: unused }]);
  assert.deepEqual(flow.getState().pending, []);
  assert.match(flow.getState().error ?? "", /up to 10 MB/);
});

test("opening a saved detail unlocks it on the device, shows its fields and files, and Save re-seals it", async () => {
  const sealed = await encryptValue(VK, JSON.stringify({ v: 1, fields: { cardNumber: "2123456701", referenceNumber: "1" }, notes: "Green one" }));
  const meta = await encryptValue(VK, JSON.stringify({ name: "medicare.jpg", type: "image/jpeg" }));
  const fileBytes = await encryptBytes(VK, new TextEncoder().encode("JPEG-BYTES") as Uint8Array<ArrayBuffer>);
  const updates: { fieldId: string; label: string; issuer: string | null; ciphertext: string }[] = [];
  const step = keyStep();
  const flow = createProtectedDetailFlow({
    mode: "open",
    detail: { id: FIELD_ID, type: "medicare_card", label: "Medicare card", issuer: "AU", fileCount: 1 },
    fetch: unused,
    startAuthentication: unused,
    createVaultKey: unused,
    vaultKeyStep: step,
    openProtectedDetail: async ({ fieldId }) =>
      fieldId === FIELD_ID ? { ok: true, ciphertext: sealed, files: [{ id: "file-1", meta, size: fileBytes.byteLength }] } : { ok: false, reason: "not_found" },
    updateProtectedDetail: async (input) => {
      updates.push(input);
      return { ok: true };
    },
    readProtectedFile: async () => fileBytes,
  });
  assert.equal(flow.getState().opened, false, "nothing is open until the person unlocks it");
  flow.beginOpen();
  await flow.open();
  const state = flow.getState();
  assert.equal(state.opened, true, state.error);
  assert.deepEqual(state.fields, { cardNumber: "2123456701", referenceNumber: "1" });
  assert.equal(state.notes, "Green one");
  assert.deepEqual(state.files, [{ id: "file-1", name: "medicare.jpg", type: "image/jpeg", size: fileBytes.byteLength }]);

  const opened = await flow.readFile("file-1");
  assert.equal(new TextDecoder().decode(opened!.bytes), "JPEG-BYTES");
  assert.equal(opened!.name, "medicare.jpg");

  flow.setField("cardColour", "Green");
  await flow.submit();
  assert.equal(step.obtained, 1, "the open detail is re-sealed with the key already unlocked");
  assert.equal(updates[0]!.issuer, "AU");
  assert.deepEqual(JSON.parse(await decryptValue(VK, updates[0]!.ciphertext)).fields, {
    cardNumber: "2123456701",
    referenceNumber: "1",
    cardColour: "Green",
  });

  flow.close();
  assert.equal(flow.getState().opened, false);
  assert.deepEqual(flow.getState().fields, {}, "closing forgets the opened values");
  assert.equal(await flow.readFile("file-1"), null, "and the key");
});

test("a value saved before documents existed opens in the document's first field", async () => {
  const flow = createProtectedDetailFlow({
    mode: "open",
    detail: { id: FIELD_ID, type: "passport", label: "Passport" },
    fetch: unused,
    startAuthentication: unused,
    createVaultKey: unused,
    vaultKeyStep: keyStep(),
    openProtectedDetail: async () => ({ ok: true, ciphertext: await encryptValue(VK, "PA7654321"), files: [] }),
  });
  await flow.open();
  assert.deepEqual(flow.getState().fields, { passportNumber: "PA7654321" });
});

test("rendered closed, a saved detail shows its name and Open, never a value; adding shows the document form", () => {
  const closed = renderToStaticMarkup(
    <ProtectedDetailFlow mode="open" detail={{ id: FIELD_ID, type: "passport", label: "Passport (Australia)", issuer: "AU", fileCount: 1 }} />,
  );
  assert.match(closed, /Passport \(Australia\)/);
  assert.match(closed, />Open</);
  assert.match(closed, /1 file/);
  assert.doesNotMatch(closed, /<input/);

  const adding = renderToStaticMarkup(<ProtectedDetailFlow mode="add" initialOpen={true} initialType="medicare_card" />);
  for (const label of ["Card number", "Your number on the card", "Valid to", "Card colour"]) assert.ok(adding.includes(label), label);
  assert.doesNotMatch(adding, /Issued by/, "a Medicare card is always Australian, so no issuer is asked");
  assert.match(adding, /type="month"/);
});

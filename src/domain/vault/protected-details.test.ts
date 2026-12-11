// Protected details as documents (src/domain/vault/protected-details.ts;
// docs/adr/vault-details.md): the catalogue, the sealed format, legacy values and what an agent
// is handed on release.
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  PROTECTED_DETAILS,
  PROTECTED_DETAIL_TYPES,
  PROTECTED_GROUPS,
  decodeProtectedContent,
  defaultProtectedLabel,
  effectiveIssuer,
  encodeProtectedContent,
  isIssuer,
  issuerName,
  protectedFieldsFor,
  protectedReleaseValue,
  protectedTypeWords,
  releasedValueParts,
} from "./protected-details";

test("every type is in one group, and the migration's type list matches the catalogue", async () => {
  const grouped = PROTECTED_GROUPS.flatMap((group) => group.types);
  assert.deepEqual([...grouped].sort(), [...PROTECTED_DETAIL_TYPES].sort());
  const { readFile } = await import("node:fs/promises");
  const sql = await readFile(new URL("../../../db/migrations/0129_vault_details.sql", import.meta.url), "utf8");
  const check = /high_tier_fields_type_check CHECK \(type IN \(([\s\S]*?)\)\);/.exec(sql);
  assert.ok(check);
  const listed = [...check[1]!.matchAll(/'([a-z_]+)'/g)].map((match) => match[1]);
  assert.deepEqual([...listed].sort(), [...PROTECTED_DETAIL_TYPES].sort());
});

test("an Australian passport has the fields on its data page, all in one detail", () => {
  const keys = protectedFieldsFor("passport", "AU").map((field) => field.key);
  for (const key of ["passportNumber", "surname", "givenNames", "nationality", "dateOfBirth", "sex", "placeOfBirth", "dateOfIssue", "dateOfExpiry", "authority"]) {
    assert.ok(keys.includes(key), key);
  }
});

test("a licence's card number is asked for only in Australia; a Medicare card is always Australian", () => {
  assert.ok(protectedFieldsFor("driver_licence", "AU-NSW").some((field) => field.key === "cardNumber"));
  assert.ok(!protectedFieldsFor("driver_licence", "NZ").some((field) => field.key === "cardNumber"));
  assert.equal(effectiveIssuer("medicare_card", "NZ"), "AU");
  assert.equal(effectiveIssuer("date_of_birth", "AU"), null, "a date of birth has no issuer");
  assert.equal(effectiveIssuer("passport", ""), null);
  assert.equal(effectiveIssuer("passport", "GB"), "GB");
  for (const key of ["cardNumber", "referenceNumber", "validTo", "cardColour"]) {
    assert.ok(PROTECTED_DETAILS.medicare_card.fields.some((field) => field.key === key), key);
  }
});

test("issuers are known countries or Australian states, named in plain words", () => {
  assert.equal(isIssuer("AU"), true);
  assert.equal(isIssuer("AU-NSW"), true);
  assert.equal(isIssuer("AU-XYZ"), false);
  assert.equal(isIssuer("ZZ"), false);
  assert.equal(isIssuer("au"), false);
  assert.equal(issuerName("AU-VIC", "short"), "VIC");
  assert.equal(issuerName("AU-VIC"), "Victoria, Australia");
  assert.equal(issuerName("AU"), "Australia");
  assert.equal(defaultProtectedLabel("passport", "AU"), "Passport (Australia)");
  assert.equal(defaultProtectedLabel("driver_licence", "AU-NSW"), "Driver licence (NSW)");
  assert.equal(defaultProtectedLabel("medicare_card", "AU"), "Medicare card");
  assert.equal(protectedTypeWords("medicare_card"), "medicare card");
  assert.equal(protectedTypeWords("Tax file number"), "Tax file number", "a custom detail's name is shown as it is");
});

test("the fields and notes are sealed together; empty and unknown fields are dropped", () => {
  const sealed = encodeProtectedContent("driver_licence", "NZ", {
    fields: { licenceNumber: " DL123456 ", cardNumber: "C1", surname: "not a licence field", conditions: "  " },
    notes: "In the blue wallet",
  });
  assert.deepEqual(JSON.parse(sealed), { v: 1, fields: { licenceNumber: "DL123456" }, notes: "In the blue wallet" });
  const opened = decodeProtectedContent("driver_licence", sealed);
  assert.deepEqual(opened, { fields: { licenceNumber: "DL123456" }, notes: "In the blue wallet" });
});

test("a value saved before documents existed opens in the first field and is released as saved", () => {
  const legacy = decodeProtectedContent("passport", "PA1234567");
  assert.deepEqual(legacy.fields, { passportNumber: "PA1234567" });
  assert.equal(legacy.legacy, "PA1234567");
  assert.equal(protectedReleaseValue({ type: "passport", issuer: null, label: "Passport" }, "PA1234567"), "PA1234567");
  assert.equal(decodeProtectedContent("custom", '{"note":"json but not ours"}').legacy, '{"note":"json but not ours"}');
});

test("a document is released as its fields, never its notes; a date of birth or custom detail as its value", () => {
  const sealed = encodeProtectedContent("passport", "AU", {
    fields: { passportNumber: "PA1234567", surname: "CITIZEN", dateOfExpiry: "2031-04-01" },
    notes: "Renew before the Japan trip",
  });
  const released = JSON.parse(protectedReleaseValue({ type: "passport", issuer: "AU", label: "Passport (Australia)" }, sealed));
  assert.deepEqual(released, {
    document: "Passport",
    name: "Passport (Australia)",
    issuedBy: "Australia",
    passportNumber: "PA1234567",
    surname: "CITIZEN",
    dateOfExpiry: "2031-04-01",
  });
  assert.doesNotMatch(JSON.stringify(released), /Japan/, "notes are never released");

  const dob = encodeProtectedContent("date_of_birth", null, { fields: { dateOfBirth: "1990-05-14" } });
  assert.equal(protectedReleaseValue({ type: "date_of_birth", label: "Date of birth" }, dob), "1990-05-14");
  const custom = encodeProtectedContent("custom", null, { fields: { value: "123 456 789" } });
  assert.equal(protectedReleaseValue({ type: "custom", label: "Tax file number" }, custom), "123 456 789");
});

test("each released field is fingerprinted, but not what the document is or who issued it", () => {
  const value = JSON.stringify({ document: "Passport", name: "Passport (Australia)", issuedBy: "Australia", passportNumber: "PA1234567" });
  assert.deepEqual(releasedValueParts(value).sort(), [value, "PA1234567"].sort());
  assert.deepEqual(releasedValueParts("PA1234567"), ["PA1234567"]);
});

// Protected details as documents (docs/adr/vault-details.md; brief "Identity vault" and
// "Device-held protection"). A protected detail is one document — an Australian passport,
// a NSW driver licence, a Medicare card — with the fields printed on it, all optional, kept
// together. This module is the one catalogue of those documents: their fields, who issues
// them, how their values are sealed together, and what an agent is handed on release.
//
// The fields are sealed TOGETHER on the device as one value (the vault-key envelope the
// server stores and never opens, design §4.2), as `{"v":1,"fields":{…},"notes":"…"}`. A
// value saved before documents existed is one plain string; it still opens, is shown in
// the document's first field and is released exactly as it was saved.
//
// Pure domain module: no React, no DB, no process.env. Names come from the runtime's
// Intl.DisplayNames (the browser's and Node's).

export const PROTECTED_DETAIL_TYPES = [
  "passport",
  "driver_licence",
  "medicare_card",
  "proof_of_age_card",
  "birth_certificate",
  "citizenship_certificate",
  "visa",
  "national_id",
  "car_registration",
  "date_of_birth",
  "custom",
] as const;

export type ProtectedDetailType = (typeof PROTECTED_DETAIL_TYPES)[number];

// Who issued the document: nobody in particular, a country, or a country and (for
// Australia) a state or territory. Stored as the plaintext `issuer` ("AU", "AU-NSW").
export type IssuerKind = "none" | "country" | "country_state";

export interface ProtectedFieldSpec {
  readonly key: string;
  readonly label: string;
  readonly input: "text" | "date" | "month" | "choice" | "multiline";
  readonly options?: readonly string[];
  readonly placeholder?: string;
  readonly hint?: string;
  readonly inputMode?: "numeric" | "text";
  // Shown only for a document issued in this country (e.g. a licence's card number in
  // Australia).
  readonly onlyIn?: string;
}

export interface ProtectedTypeSpec {
  readonly type: ProtectedDetailType;
  readonly label: string;
  readonly issuer: IssuerKind;
  // The issuer a document is always from (a Medicare card is Australian), or the one a new
  // document starts with.
  readonly fixedIssuer?: string;
  readonly defaultIssuer?: string;
  readonly hint?: string;
  readonly fields: readonly ProtectedFieldSpec[];
}

const text = (key: string, label: string, extra: Partial<ProtectedFieldSpec> = {}): ProtectedFieldSpec => ({
  key,
  label,
  input: "text",
  ...extra,
});
const date = (key: string, label: string): ProtectedFieldSpec => ({ key, label, input: "date" });

const FULL_NAME = text("fullName", "Name as shown");
const DATE_OF_BIRTH = date("dateOfBirth", "Date of birth");
const EXPIRY = date("dateOfExpiry", "Expiry date");

const SPECS: readonly ProtectedTypeSpec[] = [
  {
    type: "passport",
    label: "Passport",
    issuer: "country",
    defaultIssuer: "AU",
    fields: [
      text("passportNumber", "Passport number", { placeholder: "For example, PA1234567" }),
      text("surname", "Surname"),
      text("givenNames", "Given names"),
      text("nationality", "Nationality"),
      DATE_OF_BIRTH,
      { key: "sex", label: "Sex", input: "choice", options: ["F", "M", "X"] },
      text("placeOfBirth", "Place of birth"),
      date("dateOfIssue", "Date of issue"),
      EXPIRY,
      text("authority", "Authority", { placeholder: "As printed, for example AUSTRALIA" }),
    ],
  },
  {
    type: "driver_licence",
    label: "Driver licence",
    issuer: "country_state",
    defaultIssuer: "AU",
    fields: [
      text("licenceNumber", "Licence number"),
      text("cardNumber", "Card number", {
        onlyIn: "AU",
        hint: "Not the licence number. It's on the front or back of the card, depending on your state.",
      }),
      FULL_NAME,
      DATE_OF_BIRTH,
      text("address", "Address as shown"),
      text("licenceClass", "Class", { placeholder: "For example, C" }),
      text("licenceType", "Type", { placeholder: "For example, Full, P2 or Learner" }),
      text("conditions", "Conditions", { placeholder: "For example, S (glasses)" }),
      date("dateOfIssue", "Date of issue"),
      EXPIRY,
    ],
  },
  {
    type: "medicare_card",
    label: "Medicare card",
    issuer: "none",
    fixedIssuer: "AU",
    fields: [
      text("cardNumber", "Card number", { inputMode: "numeric", placeholder: "10 digits" }),
      text("referenceNumber", "Your number on the card", {
        inputMode: "numeric",
        hint: "The number next to your name, from 1 to 9.",
      }),
      text("nameOnCard", "Name as shown"),
      { key: "validTo", label: "Valid to", input: "month" },
      { key: "cardColour", label: "Card colour", input: "choice", options: ["Green", "Blue", "Yellow"] },
    ],
  },
  {
    type: "proof_of_age_card",
    label: "Proof of age card",
    issuer: "country_state",
    defaultIssuer: "AU",
    hint: "Also called a photo card, Keypass or 18+ card.",
    fields: [text("cardNumber", "Card number"), FULL_NAME, DATE_OF_BIRTH, text("address", "Address as shown"), EXPIRY],
  },
  {
    type: "birth_certificate",
    label: "Birth certificate",
    issuer: "country_state",
    defaultIssuer: "AU",
    fields: [
      text("registrationNumber", "Registration number"),
      text("registrationDate", "Registration date or year"),
      text("certificateNumber", "Certificate number"),
      text("fullName", "Name at birth"),
      DATE_OF_BIRTH,
      text("placeOfBirth", "Place of birth"),
      text("parents", "Parents' names"),
    ],
  },
  {
    type: "citizenship_certificate",
    label: "Citizenship certificate",
    issuer: "country",
    defaultIssuer: "AU",
    fields: [
      text("certificateNumber", "Certificate number"),
      text("stockNumber", "Stock number", { onlyIn: "AU", hint: "Printed at the top right of the certificate." }),
      FULL_NAME,
      DATE_OF_BIRTH,
      date("dateOfAcquisition", "Date you became a citizen"),
    ],
  },
  {
    type: "visa",
    label: "Visa",
    issuer: "country",
    hint: "Choose the country that granted it.",
    fields: [
      text("visaType", "Visa type or subclass", { placeholder: "For example, 500 Student" }),
      text("grantNumber", "Grant number"),
      text("passportNumber", "Passport it's linked to"),
      date("dateGranted", "Date granted"),
      date("dateOfExpiry", "Valid until"),
      text("conditions", "Conditions"),
    ],
  },
  {
    type: "national_id",
    label: "National ID card",
    issuer: "country",
    fields: [text("idNumber", "ID number"), FULL_NAME, DATE_OF_BIRTH, date("dateOfIssue", "Date of issue"), EXPIRY],
  },
  {
    type: "car_registration",
    label: "Car registration",
    issuer: "country_state",
    defaultIssuer: "AU",
    fields: [
      text("plate", "Number plate"),
      text("vehicle", "Make and model"),
      text("vin", "VIN", { hint: "The 17-character vehicle identification number." }),
      date("dateOfExpiry", "Registration expiry"),
    ],
  },
  { type: "date_of_birth", label: "Date of birth", issuer: "none", fields: [DATE_OF_BIRTH] },
  {
    type: "custom",
    label: "Something else",
    issuer: "none",
    fields: [{ key: "value", label: "The detail", input: "multiline" }],
  },
];

export const PROTECTED_DETAILS: Readonly<Record<ProtectedDetailType, ProtectedTypeSpec>> = Object.fromEntries(
  SPECS.map((spec) => [spec.type, spec]),
) as Record<ProtectedDetailType, ProtectedTypeSpec>;

// The groups the protected list shows, in reading order. A type in no group (none today)
// would land in "Other", so nothing is dropped.
export const PROTECTED_GROUPS: ReadonlyArray<{
  readonly id: string;
  readonly title: string;
  readonly types: readonly ProtectedDetailType[];
}> = [
  {
    id: "identity",
    title: "Identity documents",
    types: [
      "passport",
      "driver_licence",
      "proof_of_age_card",
      "national_id",
      "birth_certificate",
      "citizenship_certificate",
      "visa",
      "date_of_birth",
    ],
  },
  { id: "health", title: "Health", types: ["medicare_card"] },
  { id: "vehicle", title: "Vehicle", types: ["car_registration"] },
  { id: "other", title: "Other", types: ["custom"] },
];

export function isProtectedDetailType(value: unknown): value is ProtectedDetailType {
  return typeof value === "string" && Object.hasOwn(PROTECTED_DETAILS, value);
}

// ─── issuers ───────────────────────────────────────────────────────────────────────────

// ISO 3166-1 alpha-2 codes of places that issue documents (uninhabited territories left
// out), plus XK (Kosovo, which issues passports under that code).
export const COUNTRY_CODES: readonly string[] = (
  "AD AE AF AG AI AL AM AO AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS " +
  "BT BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG " +
  "EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GT GU GW GY HK HN HR HT " +
  "HU ID IE IL IM IN IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS " +
  "LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG " +
  "NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD " +
  "SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TG TH TJ TK TL TM TN TO TR TT TV TW TZ " +
  "UA UG US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW"
).split(" ");

// Australia's states and territories (ISO 3166-2:AU), with the short names people use.
export const AU_STATES: ReadonlyArray<{ readonly code: string; readonly name: string; readonly short: string }> = [
  { code: "AU-NSW", name: "New South Wales", short: "NSW" },
  { code: "AU-VIC", name: "Victoria", short: "VIC" },
  { code: "AU-QLD", name: "Queensland", short: "QLD" },
  { code: "AU-WA", name: "Western Australia", short: "WA" },
  { code: "AU-SA", name: "South Australia", short: "SA" },
  { code: "AU-TAS", name: "Tasmania", short: "TAS" },
  { code: "AU-ACT", name: "Australian Capital Territory", short: "ACT" },
  { code: "AU-NT", name: "Northern Territory", short: "NT" },
];

const ISSUER = /^[A-Z]{2}(-[A-Z0-9]{1,3})?$/;

// Whether `value` is an issuer the store accepts: a known country, or one of Australia's
// states and territories.
export function isIssuer(value: string): boolean {
  if (!ISSUER.test(value)) return false;
  return value.includes("-") ? AU_STATES.some((state) => state.code === value) : COUNTRY_CODES.includes(value);
}

let regionNames: Intl.DisplayNames | null = null;

// A country's name in Australian English ("AU" → "Australia"), or the code when the runtime
// has no name for it.
export function countryName(code: string): string {
  try {
    regionNames ??= new Intl.DisplayNames(["en-AU"], { type: "region" });
    return regionNames.of(code) ?? code;
  } catch {
    return code;
  }
}

// The country part of an issuer ("AU-NSW" → "AU"), or null for none.
export function issuerCountry(issuer: string | null | undefined): string | null {
  return issuer ? issuer.slice(0, 2) : null;
}

// An issuer in words: long ("New South Wales, Australia") or short ("NSW", "Australia").
export function issuerName(issuer: string | null | undefined, style: "long" | "short" = "long"): string | null {
  if (!issuer) return null;
  const state = AU_STATES.find((candidate) => candidate.code === issuer);
  if (state) return style === "short" ? state.short : `${state.name}, Australia`;
  return countryName(issuer.slice(0, 2));
}

// The issuer a document of this type is stored with, given what the person chose.
export function effectiveIssuer(type: ProtectedDetailType, chosen: string | null | undefined): string | null {
  const spec = PROTECTED_DETAILS[type];
  if (spec.fixedIssuer) return spec.fixedIssuer;
  if (spec.issuer === "none" || !chosen) return null;
  return chosen;
}

// The fields a document of this type shows, for its issuer (country-only fields left out
// elsewhere).
export function protectedFieldsFor(type: ProtectedDetailType, issuer: string | null | undefined): ProtectedFieldSpec[] {
  const country = issuerCountry(issuer);
  return PROTECTED_DETAILS[type].fields.filter((field) => !field.onlyIn || field.onlyIn === country);
}

// A new document's name when the person gives none: "Passport (Australia)", "Driver licence
// (NSW)", "Medicare card".
export function defaultProtectedLabel(type: ProtectedDetailType, issuer: string | null | undefined): string {
  const spec = PROTECTED_DETAILS[type];
  if (type === "custom") return "";
  const where = spec.issuer === "none" ? null : issuerName(issuer, "short");
  return where ? `${spec.label} (${where})` : spec.label;
}

// A type code in plain words for an agent's request ("driver_licence" → "driver licence");
// anything else (a custom detail's own label) is shown as it is.
export function protectedTypeWords(field: string): string {
  if (!isProtectedDetailType(field) || field === "custom") return field;
  return PROTECTED_DETAILS[field].label.toLowerCase();
}

// ─── the sealed value ──────────────────────────────────────────────────────────────────

const FORMAT_VERSION = 1;
const FIELD_MAX = 2000;
const NOTES_MAX = 4000;

// What a protected detail holds once opened on the device. `legacy` is a value saved before
// documents existed: one plain string, kept exactly.
export interface ProtectedContent {
  readonly fields: Readonly<Record<string, string>>;
  readonly notes: string;
  readonly legacy?: string;
}

// The plaintext sealed on the device: the non-empty fields this type has (trimmed and
// bounded), and the person's notes. A key the type doesn't have is dropped.
export function encodeProtectedContent(
  type: ProtectedDetailType,
  issuer: string | null | undefined,
  content: { fields: Readonly<Record<string, string>>; notes?: string },
): string {
  const fields: Record<string, string> = {};
  for (const spec of protectedFieldsFor(type, issuer)) {
    const value = (content.fields[spec.key] ?? "").trim().slice(0, FIELD_MAX);
    if (value !== "") fields[spec.key] = value;
  }
  const notes = (content.notes ?? "").trim().slice(0, NOTES_MAX);
  return JSON.stringify({ v: FORMAT_VERSION, fields, ...(notes ? { notes } : {}) });
}

// Whether a protected detail has anything in it once trimmed.
export function hasProtectedContent(content: { fields: Readonly<Record<string, string>>; notes?: string }): boolean {
  return Object.values(content.fields).some((value) => value.trim() !== "") || (content.notes ?? "").trim() !== "";
}

// The opened plaintext as fields and notes. A value that isn't this format is a legacy
// single value: shown in the type's first field, and kept as `legacy` so it is released as
// it was saved.
export function decodeProtectedContent(type: ProtectedDetailType, plaintext: string): ProtectedContent {
  try {
    const parsed: unknown = JSON.parse(plaintext);
    if (parsed && typeof parsed === "object" && (parsed as { v?: unknown }).v === FORMAT_VERSION) {
      const raw = (parsed as { fields?: unknown }).fields;
      const fields: Record<string, string> = {};
      if (raw && typeof raw === "object") {
        for (const [key, value] of Object.entries(raw)) if (typeof value === "string") fields[key] = value;
      }
      const notes = (parsed as { notes?: unknown }).notes;
      return { fields, notes: typeof notes === "string" ? notes : "" };
    }
  } catch {
    // Not JSON: a value saved before documents existed.
  }
  const first = PROTECTED_DETAILS[type].fields[0]!.key;
  return { fields: { [first]: plaintext }, notes: "", legacy: plaintext };
}

// What the agent collects for an approved release, built on the device from the opened
// value. A date of birth or a custom detail is its value; a legacy value is exactly what was
// saved. A document is JSON: what it is, who issued it, and each saved field by key (never
// the notes, which are the person's own).
export function protectedReleaseValue(
  detail: { readonly type: ProtectedDetailType; readonly issuer?: string | null; readonly label: string },
  plaintext: string,
): string {
  const content = decodeProtectedContent(detail.type, plaintext);
  if (content.legacy !== undefined) return content.legacy;
  if (detail.type === "date_of_birth") return content.fields.dateOfBirth ?? "";
  if (detail.type === "custom") return content.fields.value ?? "";
  const document: Record<string, string> = { document: PROTECTED_DETAILS[detail.type].label, name: detail.label };
  const issuedBy = issuerName(detail.issuer, "long");
  if (issuedBy) document.issuedBy = issuedBy;
  for (const spec of protectedFieldsFor(detail.type, detail.issuer)) {
    const value = content.fields[spec.key];
    if (value) document[spec.key] = value;
  }
  return JSON.stringify(document);
}

// The values a release's fingerprints are kept for (design §4.3 rule 3): the whole released
// value, and for a document each of its fields, so a passport number later written on its own
// is still recognised. What it is, its name and its issuer aren't secrets and are left out.
const NOT_SECRET = new Set(["document", "name", "issuedBy"]);
export function releasedValueParts(value: string): string[] {
  const parts = new Set([value]);
  try {
    const parsed: unknown = JSON.parse(value);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      for (const [key, field] of Object.entries(parsed)) {
        if (!NOT_SECRET.has(key) && typeof field === "string" && field.trim() !== "") parts.add(field);
      }
    }
  } catch {
    // A single value: fingerprinted whole.
  }
  return [...parts];
}

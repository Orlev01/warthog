// About you's everyday ("low-tier") details: every kind the store keeps, what it is called,
// which group it sits in and how its value is typed in (docs/adr/vault-details.md; brief
// "Identity vault"). One list, read by the page, the server's validation, get_context's
// readers and the store's type, so a kind can't be offered in one place and refused in
// another.
//
// Every value is stored as the plain words an agent reads (one DEK envelope, design §4.1):
// a date of birth as "1990-05-14", a height as "180 cm" or "5 ft 11 in". The input shapes
// below only make typing them easier; a value that doesn't fit its shape (one saved before,
// or imported) is still shown and edited as text, never lost.
//
// Pure domain module: no React, no DB, no process.env.

export const EVERYDAY_DETAIL_KINDS = [
  "name",
  "preferred_name",
  "title",
  "pronouns",
  "date_of_birth",
  "sex",
  "place_of_birth",
  "nationality",
  "relationship_status",
  "email",
  "phone",
  "postal_address",
  "emergency_contact",
  "website",
  "occupation",
  "employer",
  "height",
  "weight",
  "shoe_size",
  "top_size",
  "pants_size",
  "dress_size",
  "ring_size",
  "dietary_requirements",
  "accessibility_needs",
  "language",
  "time_zone",
  "preference",
] as const;

export type EverydayDetailKind = (typeof EVERYDAY_DETAIL_KINDS)[number];

export type MeasureUnit = "cm" | "ft_in" | "kg" | "lb";

// How a kind's value is typed in. `text` may offer suggestions (a datalist) without
// limiting what is typed; `choice` is one of its options; `measure` is a number in one of
// its units; `date` is a calendar date.
export type EverydayInput =
  | { readonly type: "text"; readonly suggestions?: readonly string[]; readonly multiline?: boolean }
  | { readonly type: "date" }
  | { readonly type: "choice"; readonly options: readonly string[] }
  | { readonly type: "measure"; readonly units: readonly MeasureUnit[] };

export interface EverydayDetailSpec {
  readonly kind: EverydayDetailKind;
  // The detail's name, as the list and the kind picker show it.
  readonly label: string;
  readonly input: EverydayInput;
  // WCAG 1.3.5 (Identify Input Purpose): the autofill token for the person's own detail.
  readonly autoComplete?: string;
  readonly inputMode?: "email" | "tel" | "url" | "text";
  readonly placeholder?: string;
  readonly hint?: string;
  // A person has one of these (a date of birth, a height), so the picker stops offering it
  // once it's saved; the saved one is edited instead.
  readonly single?: boolean;
}

const SPECS: readonly EverydayDetailSpec[] = [
  { kind: "name", label: "Name", input: { type: "text" }, autoComplete: "name" },
  { kind: "preferred_name", label: "Preferred name", input: { type: "text" }, autoComplete: "nickname" },
  {
    kind: "title",
    label: "Title",
    input: { type: "text", suggestions: ["Mr", "Mrs", "Ms", "Miss", "Mx", "Dr", "Prof"] },
    autoComplete: "honorific-prefix",
    placeholder: "For example, Ms or Dr",
    single: true,
  },
  { kind: "pronouns", label: "Pronouns", input: { type: "text" }, placeholder: "For example, she/her", single: true },
  { kind: "date_of_birth", label: "Date of birth", input: { type: "date" }, autoComplete: "bday", single: true },
  {
    kind: "sex",
    label: "Sex",
    input: { type: "choice", options: ["Female", "Male", "X"] },
    autoComplete: "sex",
    hint: "As shown on your official documents. X is for non-binary.",
    single: true,
  },
  {
    kind: "place_of_birth",
    label: "Place of birth",
    input: { type: "text" },
    placeholder: "Town or city, and country",
    single: true,
  },
  { kind: "nationality", label: "Nationality", input: { type: "text" }, placeholder: "For example, Australian" },
  {
    kind: "relationship_status",
    label: "Relationship status",
    input: {
      type: "choice",
      options: ["Single", "In a relationship", "Engaged", "Married", "De facto", "Separated", "Divorced", "Widowed"],
    },
    single: true,
  },
  { kind: "email", label: "Email", input: { type: "text" }, autoComplete: "email", inputMode: "email" },
  { kind: "phone", label: "Phone", input: { type: "text" }, autoComplete: "tel", inputMode: "tel" },
  { kind: "postal_address", label: "Postal address", input: { type: "text" }, autoComplete: "street-address" },
  {
    kind: "emergency_contact",
    label: "Emergency contact",
    input: { type: "text" },
    placeholder: "Name, relationship and phone",
    hint: "For example, Sam Lee (partner), 0400 000 000.",
  },
  {
    kind: "website",
    label: "Website or profile",
    input: { type: "text" },
    autoComplete: "url",
    inputMode: "url",
    placeholder: "For example, linkedin.com/in/your-name",
  },
  { kind: "occupation", label: "Occupation", input: { type: "text" }, autoComplete: "organization-title" },
  { kind: "employer", label: "Employer", input: { type: "text" }, autoComplete: "organization" },
  { kind: "height", label: "Height", input: { type: "measure", units: ["cm", "ft_in"] }, single: true },
  { kind: "weight", label: "Weight", input: { type: "measure", units: ["kg", "lb"] }, single: true },
  { kind: "shoe_size", label: "Shoe size", input: { type: "text" }, placeholder: "For example, AU 9 or EU 43" },
  { kind: "top_size", label: "Top size", input: { type: "text" }, placeholder: "For example, M or AU 12" },
  { kind: "pants_size", label: "Pants size", input: { type: "text" }, placeholder: "For example, 32 waist, 32 leg" },
  { kind: "dress_size", label: "Dress size", input: { type: "text" }, placeholder: "For example, AU 10" },
  { kind: "ring_size", label: "Ring size", input: { type: "text" }, placeholder: "For example, N or US 7" },
  {
    kind: "dietary_requirements",
    label: "Dietary requirements",
    input: { type: "text", multiline: true },
    placeholder: "For example, vegetarian, no peanuts",
    hint: "Agents use this for bookings like restaurants and flights.",
  },
  {
    kind: "accessibility_needs",
    label: "Accessibility needs",
    input: { type: "text", multiline: true },
    placeholder: "For example, step-free access",
    hint: "Agents use this for bookings like venues, travel and appointments.",
  },
  { kind: "language", label: "Language", input: { type: "text" }, autoComplete: "language" },
  { kind: "time_zone", label: "Time zone", input: { type: "text" }, placeholder: "For example, Australia/Sydney" },
  { kind: "preference", label: "Preference", input: { type: "text", multiline: true } },
];

export const EVERYDAY_DETAILS: Readonly<Record<EverydayDetailKind, EverydayDetailSpec>> = Object.fromEntries(
  SPECS.map((spec) => [spec.kind, spec]),
) as Record<EverydayDetailKind, EverydayDetailSpec>;

// The groups About you lists the details in, in reading order. Every kind is in exactly
// one group, so no detail can be dropped.
export const EVERYDAY_GROUPS: ReadonlyArray<{
  readonly id: string;
  readonly title: string;
  readonly kinds: readonly EverydayDetailKind[];
}> = [
  { id: "names", title: "Names", kinds: ["name", "preferred_name", "title", "pronouns"] },
  {
    id: "personal",
    title: "Personal",
    kinds: ["date_of_birth", "sex", "place_of_birth", "nationality", "relationship_status"],
  },
  { id: "contact", title: "Contact", kinds: ["email", "phone", "postal_address", "emergency_contact", "website"] },
  { id: "work", title: "Work", kinds: ["occupation", "employer"] },
  {
    id: "body",
    title: "Body and sizes",
    kinds: ["height", "weight", "shoe_size", "top_size", "pants_size", "dress_size", "ring_size"],
  },
  { id: "access", title: "Food and access", kinds: ["dietary_requirements", "accessibility_needs"] },
  { id: "preferences", title: "Preferences", kinds: ["language", "time_zone", "preference"] },
];

export function isEverydayDetailKind(value: unknown): value is EverydayDetailKind {
  return typeof value === "string" && Object.hasOwn(EVERYDAY_DETAILS, value);
}

export function everydayLabel(kind: EverydayDetailKind): string {
  return EVERYDAY_DETAILS[kind].label;
}

// ─── measures ──────────────────────────────────────────────────────────────────────────

export const MEASURE_UNIT_LABELS: Readonly<Record<MeasureUnit, string>> = {
  cm: "cm",
  ft_in: "ft and in",
  kg: "kg",
  lb: "lb",
};

// A measure as its inputs hold it: the number(s) typed and the unit chosen.
export interface MeasureParts {
  readonly unit: MeasureUnit;
  readonly amount: string;
  // Only for ft_in: the inches after the feet in `amount`.
  readonly inches: string;
}

const NUMBER = "(\\d{1,4}(?:\\.\\d{1,2})?)";
const SIMPLE = new RegExp(`^${NUMBER}\\s*(cm|kg|lb)$`, "i");
const FEET = new RegExp(`^${NUMBER}\\s*ft(?:\\s*${NUMBER}\\s*in)?$`, "i");

// A stored measure ("180 cm", "5 ft 11 in", "72.5 kg") as its parts, or null when it isn't
// one of `units` (it is then edited as text).
export function parseMeasure(value: string, units: readonly MeasureUnit[]): MeasureParts | null {
  const trimmed = value.trim();
  const simple = SIMPLE.exec(trimmed);
  if (simple) {
    const unit = simple[2]!.toLowerCase() as MeasureUnit;
    return units.includes(unit) ? { unit, amount: simple[1]!, inches: "" } : null;
  }
  const feet = FEET.exec(trimmed);
  if (feet && units.includes("ft_in")) return { unit: "ft_in", amount: feet[1]!, inches: feet[2] ?? "" };
  return null;
}

// The words a measure is stored as, or "" when nothing usable is typed.
export function formatMeasure(parts: MeasureParts): string {
  const amount = parts.amount.trim();
  const inches = parts.inches.trim();
  if (parts.unit === "ft_in") {
    if (amount === "" && inches === "") return "";
    return inches === "" ? `${amount || "0"} ft` : `${amount || "0"} ft ${inches} in`;
  }
  return amount === "" ? "" : `${amount} ${parts.unit}`;
}

// ─── validation ────────────────────────────────────────────────────────────────────────

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

// Whether "YYYY-MM-DD" names a real calendar day.
export function isCalendarDate(value: string): boolean {
  const match = ISO_DATE.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

// Why a value can't be saved as this kind, in plain words, or null when it can. Only the
// kinds with a fixed shape are checked: a date of birth is a real date, not in the future
// (`today` is "YYYY-MM-DD"), and a choice is one of its options. Everything else is the
// person's own words.
export function everydayValueProblem(kind: EverydayDetailKind, value: string, today: string): string | null {
  if (kind === "date_of_birth") {
    if (!isCalendarDate(value)) return "Enter your date of birth as a full date.";
    if (value > today) return "Your date of birth can't be in the future.";
  }
  const input = EVERYDAY_DETAILS[kind].input;
  if (input.type === "choice" && !input.options.includes(value)) return "Choose one of the options.";
  return null;
}

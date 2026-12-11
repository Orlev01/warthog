// About you's everyday detail kinds (src/domain/vault/everyday-details.ts;
// docs/adr/vault-details.md): one catalogue the page, the server's checks and the store share.
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  EVERYDAY_DETAILS,
  EVERYDAY_DETAIL_KINDS,
  EVERYDAY_GROUPS,
  everydayValueProblem,
  formatMeasure,
  isCalendarDate,
  isEverydayDetailKind,
  parseMeasure,
} from "./everyday-details";

test("every kind has a spec and sits in exactly one group", () => {
  const grouped = EVERYDAY_GROUPS.flatMap((group) => group.kinds);
  assert.deepEqual([...grouped].sort(), [...EVERYDAY_DETAIL_KINDS].sort());
  assert.equal(new Set(grouped).size, grouped.length, "no kind is in two groups");
  for (const kind of EVERYDAY_DETAIL_KINDS) assert.equal(EVERYDAY_DETAILS[kind].kind, kind);
});

test("the founder's examples are everyday details: date of birth, sex, shoe size, height and weight", () => {
  for (const kind of ["date_of_birth", "sex", "shoe_size", "height", "weight"]) {
    assert.ok(isEverydayDetailKind(kind), kind);
  }
  assert.equal(EVERYDAY_DETAILS.date_of_birth.input.type, "date");
  assert.equal(EVERYDAY_DETAILS.sex.input.type, "choice");
  assert.equal(EVERYDAY_DETAILS.height.input.type, "measure");
  assert.equal(isEverydayDetailKind("passport"), false, "a document is never an everyday kind");
  assert.equal(isEverydayDetailKind("toString"), false, "an inherited name is not a kind");
});

test("the migration's kind list matches the catalogue", async () => {
  const { readFile } = await import("node:fs/promises");
  const sql = await readFile(new URL("../../../db/migrations/0129_vault_details.sql", import.meta.url), "utf8");
  const check = /identity_fields_kind_check CHECK \(kind IN \(([\s\S]*?)\)\);/.exec(sql);
  assert.ok(check, "the migration replaces the kind check");
  const listed = [...check[1]!.matchAll(/'([a-z_]+)'/g)].map((match) => match[1]);
  assert.deepEqual([...listed].sort(), [...EVERYDAY_DETAIL_KINDS].sort());
});

test("a height or weight round-trips between its words and its inputs", () => {
  assert.deepEqual(parseMeasure("180 cm", ["cm", "ft_in"]), { unit: "cm", amount: "180", inches: "" });
  assert.deepEqual(parseMeasure("5 ft 11 in", ["cm", "ft_in"]), { unit: "ft_in", amount: "5", inches: "11" });
  assert.deepEqual(parseMeasure("6ft", ["cm", "ft_in"]), { unit: "ft_in", amount: "6", inches: "" });
  assert.deepEqual(parseMeasure("72.5 KG", ["kg", "lb"]), { unit: "kg", amount: "72.5", inches: "" });
  assert.equal(parseMeasure("tall", ["cm", "ft_in"]), null, "words that aren't a measure are edited as text");
  assert.equal(parseMeasure("70 kg", ["cm", "ft_in"]), null, "a weight is not a height");

  assert.equal(formatMeasure({ unit: "cm", amount: " 180 ", inches: "" }), "180 cm");
  assert.equal(formatMeasure({ unit: "ft_in", amount: "5", inches: "11" }), "5 ft 11 in");
  assert.equal(formatMeasure({ unit: "ft_in", amount: "6", inches: "" }), "6 ft");
  assert.equal(formatMeasure({ unit: "kg", amount: "", inches: "" }), "", "nothing typed is nothing saved");
});

test("a date of birth must be a real day, not in the future; a choice must be one of its options", () => {
  assert.equal(isCalendarDate("1990-02-28"), true);
  assert.equal(isCalendarDate("1990-02-30"), false);
  assert.equal(isCalendarDate("30/02/1990"), false);
  assert.equal(everydayValueProblem("date_of_birth", "1990-05-14", "2026-12-11"), null);
  assert.match(everydayValueProblem("date_of_birth", "1990-02-30", "2026-12-11") ?? "", /full date/);
  assert.match(everydayValueProblem("date_of_birth", "2027-01-01", "2026-12-11") ?? "", /future/);
  assert.equal(everydayValueProblem("sex", "X", "2026-12-11"), null);
  assert.match(everydayValueProblem("sex", "Unknown", "2026-12-11") ?? "", /options/);
  assert.equal(everydayValueProblem("relationship_status", "De facto", "2026-12-11"), null);
  assert.equal(everydayValueProblem("shoe_size", "AU 9", "2026-12-11"), null, "free text is the person's own words");
});

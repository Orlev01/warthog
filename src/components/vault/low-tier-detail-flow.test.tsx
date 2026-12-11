// Review fix G1 — add and edit an everyday ("low-tier") detail on the Vault "About you"
// screen (src/components/vault/low-tier-detail-flow.tsx).
//
// Before this fix the "About you" fields had no name, no form and no Save button: a new
// person could not enter their name, email, phone or postal address (brief flow 2), and
// edits to an existing value were thrown away. Since the vault details change
// (docs/adr/vault-details.md) each everyday kind also has its own input: a date of birth is
// a date, a sex one of its options, a height a number in a unit.
//
// The module follows the repo's render-testable-AND-interactive split (HighTierFlow +
// createHighTierFlow, AddCardFlow + createAddCardFlow):
//   1. LowTierDetailFlow — the Client Component. ADD mode: closed it is a live "Add a
//      detail" control; open it is a kind picker, the kind's input and a Save control. EDIT
//      mode: the field's value as a named, editable control with a Save control.
//   2. createLowTierDetailFlow(deps) — the framework-free controller behind Save: it
//      validates, calls the page's saveLowTierField / updateLowTierField action with
//      exactly the person's input, and reports every outcome in plain words.
//
// Behaviour only: the controller is DRIVEN with fake actions and its calls/state are
// asserted; the component is rendered with react-dom/server and its markup read.

import * as React from "react";
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";

import { createLowTierDetailFlow, LowTierDetailFlow } from "./low-tier-detail-flow";

type Call = Record<string, unknown>;

function recorder(result: { ok: boolean; reason?: string } = { ok: true }) {
  const calls: Call[] = [];
  const action = async (input: Call) => {
    calls.push(input);
    return result;
  };
  return { calls, action };
}

const ADDRESS = {
  id: "6f1c2a52-6f0e-4c8e-9a51-0d7f0e0b5a11",
  kind: "postal_address" as const,
  value: "1 Old Rd, Hobart",
};
const EMAIL = {
  id: "0b3a6b0e-2f45-4d0a-8f43-5a8d1f2b9c77",
  kind: "email" as const,
  value: "ada@banksia.example",
};

// --- the controller -------------------------------------------------------------------

test("ADD: saving a postal address calls saveLowTierField with exactly that input", async () => {
  const save = recorder();
  const flow = createLowTierDetailFlow({ mode: "add", saveLowTierField: save.action });
  flow.setKind("postal_address");
  flow.setValue("  9 New St, Darwin  ");
  await flow.submit();

  assert.deepEqual(save.calls, [{ kind: "postal_address", value: "9 New St, Darwin" }]);
  assert.equal(flow.getState().status, "saved");
  // The add form is cleared for the next detail.
  assert.equal(flow.getState().value, "");
});

test("ADD: a height is saved as the words its number and unit make", async () => {
  const save = recorder();
  const flow = createLowTierDetailFlow({ mode: "add", saveLowTierField: save.action });
  flow.setKind("height");
  flow.setMeasure({ unit: "ft_in", amount: "5", inches: "11" });
  await flow.submit();
  flow.setMeasure({ unit: "cm", amount: "180", inches: "" });
  await flow.submit();
  assert.deepEqual(save.calls, [
    { kind: "height", value: "5 ft 11 in" },
    { kind: "height", value: "180 cm" },
  ]);
});

test("ADD: a date of birth in the future, or a sex that isn't an option, is explained and not sent", async () => {
  const save = recorder();
  const flow = createLowTierDetailFlow({ mode: "add", saveLowTierField: save.action, today: () => "2026-12-11" });
  flow.setKind("date_of_birth");
  flow.setValue("2027-01-01");
  await flow.submit();
  assert.match(flow.getState().error ?? "", /future/);
  flow.setValue("1990-05-14");
  await flow.submit();
  flow.setKind("sex");
  flow.setValue("Unknown");
  await flow.submit();
  assert.match(flow.getState().error ?? "", /options/);
  assert.deepEqual(save.calls, [{ kind: "date_of_birth", value: "1990-05-14" }]);
});

test("EDIT: a saved measure that isn't one of its units is edited as text, so nothing is lost", () => {
  const flow = createLowTierDetailFlow({ mode: "edit", field: { id: EMAIL.id, kind: "height", value: "quite tall" } });
  assert.equal(flow.getState().measure, null);
  assert.equal(flow.getState().value, "quite tall");
  const parsed = createLowTierDetailFlow({ mode: "edit", field: { id: EMAIL.id, kind: "weight", value: "72.5 kg" } });
  assert.deepEqual(parsed.getState().measure, { unit: "kg", amount: "72.5", inches: "" });
});

test("an empty value is refused in plain words and nothing is sent", async () => {
  const save = recorder();
  const flow = createLowTierDetailFlow({ mode: "add", saveLowTierField: save.action });
  flow.setValue("   ");
  await flow.submit();
  assert.equal(save.calls.length, 0);
  assert.equal(flow.getState().status, "error");
  assert.match(flow.getState().error ?? "", /type|enter/i);
});

test("EDIT: Save calls updateLowTierField with the field id and the edited value", async () => {
  const update = recorder();
  const flow = createLowTierDetailFlow({ mode: "edit", field: EMAIL, updateLowTierField: update.action });
  flow.setValue("ada@new.example");
  await flow.submit();
  assert.deepEqual(update.calls, [{ fieldId: EMAIL.id, value: "ada@new.example" }]);
  assert.equal(flow.getState().status, "saved");
  assert.equal(flow.getState().value, "ada@new.example", "an edited value stays on screen after saving");
});

test("a refused or failed save shows a plain notice and never claims success", async () => {
  const refused = createLowTierDetailFlow({
    mode: "edit",
    field: EMAIL,
    updateLowTierField: async () => ({ ok: false, reason: "not_found" }),
  });
  await refused.submit();
  assert.equal(refused.getState().status, "error");
  assert.ok(refused.getState().error && !/not_found/.test(refused.getState().error!), "no raw machine reason");

  const thrown = createLowTierDetailFlow({
    mode: "add",
    saveLowTierField: async () => {
      throw new Error("network");
    },
  });
  thrown.setValue("Ada");
  await thrown.submit();
  assert.equal(thrown.getState().status, "error");
});

test("a second Save while the first is in flight is ignored (no duplicate detail)", async () => {
  let release: () => void = () => {};
  const calls: Call[] = [];
  const flow = createLowTierDetailFlow({
    mode: "add",
    saveLowTierField: (input) => {
      calls.push(input);
      return new Promise((resolve) => {
        release = () => resolve({ ok: true });
      });
    },
  });
  flow.setValue("Ada Banks");
  const first = flow.submit();
  const second = flow.submit();
  release();
  await Promise.all([first, second]);
  assert.equal(calls.length, 1);
});

// --- the component --------------------------------------------------------------------

function visibleText(markup: string): string {
  return markup.replace(/<[^>]*>/g, " ").replace(/&#x27;|&#39;/g, "'").replace(/\s+/g, " ").trim();
}

test("ADD closed: a live 'Add a detail' control and no value field", () => {
  const markup = renderToStaticMarkup(<LowTierDetailFlow mode="add" saveLowTierField={async () => ({ ok: true })} />);
  assert.match(visibleText(markup), /Add a detail/);
  assert.ok(!/<input/i.test(markup), "no value field until the person opens the add form");
});

test("ADD open: a labelled kind picker over the everyday kinds, a value field and a Save button", () => {
  const markup = renderToStaticMarkup(
    <LowTierDetailFlow mode="add" initialOpen saveLowTierField={async () => ({ ok: true })} />,
  );
  assert.match(markup, /<select[^>]*name="kind"/);
  for (const label of ["Name", "Email", "Phone", "Postal address"]) {
    assert.ok(visibleText(markup).includes(label), `the kind picker offers ${label}`);
  }
  assert.match(markup, /<input[^>]*name="value"/);
  assert.match(markup, /<button[^>]*type="submit"[^>]*>[\s\S]*?Save/);
});

test("EDIT: the value renders as a named control with a Save button, and no moving date", () => {
  const markup = renderToStaticMarkup(
    <LowTierDetailFlow mode="edit" field={ADDRESS} label="Postal address" updateLowTierField={async () => ({ ok: true })} />,
  );
  assert.match(markup, /<input[^>]*name="value"[^>]*value="1 Old Rd, Hobart"|<input[^>]*value="1 Old Rd, Hobart"[^>]*name="value"/);
  assert.doesNotMatch(markup, /movingOn|Moving date/);
  assert.match(markup, /<button[^>]*type="submit"[^>]*>[\s\S]*?Save/);
});

test("each kind gets its input: a date for a date of birth, options for sex, a number and unit for a weight", () => {
  const dob = renderToStaticMarkup(
    <LowTierDetailFlow mode="edit" field={{ id: EMAIL.id, kind: "date_of_birth", value: "1990-05-14" }} label="Date of birth" />,
  );
  assert.match(dob, /<input[^>]*type="date"[^>]*value="1990-05-14"|<input[^>]*value="1990-05-14"[^>]*type="date"/);
  assert.match(dob, /autoComplete="bday"|autocomplete="bday"/i);

  const sex = renderToStaticMarkup(<LowTierDetailFlow mode="edit" field={{ id: EMAIL.id, kind: "sex", value: "X" }} label="Sex" />);
  assert.match(sex, /<select[^>]*name="value"/);
  for (const option of ["Female", "Male", "X"]) assert.match(sex, new RegExp(`<option[^>]*value="${option}"`));
  assert.match(visibleText(sex), /non-binary/);

  const weight = renderToStaticMarkup(<LowTierDetailFlow mode="edit" field={{ id: EMAIL.id, kind: "weight", value: "72.5 kg" }} label="Weight" />);
  assert.match(weight, /<input[^>]*name="amount"[^>]*value="72.5"|<input[^>]*value="72.5"[^>]*name="amount"/);
  assert.match(weight, /<select[^>]*name="unit"/);
});

test("ADD open: the kind picker groups the kinds and leaves out a one-of kind already saved", () => {
  const markup = renderToStaticMarkup(
    <LowTierDetailFlow mode="add" initialOpen savedKinds={["date_of_birth"]} saveLowTierField={async () => ({ ok: true })} />,
  );
  for (const group of ["Names", "Personal", "Contact", "Body and sizes", "Food and access"]) {
    assert.match(markup, new RegExp(`<optgroup label="${group}"`), group);
  }
  for (const kind of ["sex", "height", "weight", "shoe_size", "dietary_requirements"]) {
    assert.match(markup, new RegExp(`<option value="${kind}"`), kind);
  }
  assert.doesNotMatch(markup, /<option value="date_of_birth"/, "a date of birth already saved is edited, not added again");
  assert.match(markup, /<option value="email"/, "a kind a person may have several of is always offered");
});

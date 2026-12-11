"use client";

import * as React from "react";
import { Plus, Save } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, SelectField, TextareaField } from "@/components/ui/field";
import {
  EVERYDAY_DETAILS,
  EVERYDAY_GROUPS,
  MEASURE_UNIT_LABELS,
  everydayValueProblem,
  formatMeasure,
  parseMeasure,
  type EverydayDetailKind,
  type MeasureParts,
  type MeasureUnit,
} from "@/domain/vault/everyday-details";
import type { LowTierFieldKind } from "./identity-view";

// Review fix G1 — add and edit an everyday ("low-tier") detail on the Vault "About you"
// screen (brief "Identity vault", primary journey flow 2 "About you"; design §4.1 low
// tier; docs/adr/vault-details.md). Low-tier details are DEK-encrypted on the server, so —
// unlike a high-tier detail — the plaintext value is what the page's server action receives.
//
// Every kind comes from `src/domain/vault/everyday-details.ts`, with the input its value
// takes: a date of birth is a date, a sex or relationship status one of its options, a
// height or weight a number in a unit (stored in words, "180 cm"), a title free text with
// suggestions. A saved value that doesn't fit its input (one saved before, or imported) is
// edited as text, so nothing is lost.
//
// The repo's render-testable-AND-interactive split (HighTierFlow + createHighTierFlow):
//   1. LowTierDetailFlow — the Client Component <IdentityView/> mounts. ADD mode: closed it
//      is a live "Add a detail" control; open it is a kind picker (grouped, leaving out a
//      one-of kind already saved), the kind's input and Save. EDIT mode: one existing field's
//      input with Save.
//   2. createLowTierDetailFlow(deps) — the framework-free controller behind Save: it turns
//      the input into the stored words, checks them (empty, too long, the kind's own rules),
//      calls the page's saveLowTierField / updateLowTierField action, guards against a
//      double submit, and reports every outcome in plain words (never a raw machine reason).
//
// Colour comes from the design tokens (globals.css) — never a raw hex.

export type LowTierDetailMode = "add" | "edit";
export type LowTierDetailStatus = "idle" | "working" | "saved" | "error";

export interface LowTierDetailState {
  kind: LowTierFieldKind;
  // The typed value (text, a "YYYY-MM-DD" date or a chosen option).
  value: string;
  // A height or weight as its inputs hold it; null for every other kind, or for a saved
  // measure that isn't in one of its units (edited as text).
  measure: MeasureParts | null;
  status: LowTierDetailStatus;
  error?: string;
}

// The existing field an EDIT flow re-saves.
export interface EditableLowTierField {
  id: string;
  kind: LowTierFieldKind;
  value: string;
}

// The page's server actions (vault/page.tsx wraps createIdentityActions).
export type SaveLowTierFieldAction = (input: {
  kind: LowTierFieldKind;
  value: string;
}) => Promise<{ ok: boolean; reason?: string }>;

export type UpdateLowTierFieldAction = (input: {
  fieldId: string;
  value: string;
}) => Promise<{ ok: boolean; reason?: string }>;

export interface LowTierDetailFlowDeps {
  readonly mode: LowTierDetailMode;
  readonly field?: EditableLowTierField;
  // ADD mode: the kind the picker starts on.
  readonly initialKind?: LowTierFieldKind;
  readonly saveLowTierField?: SaveLowTierFieldAction;
  readonly updateLowTierField?: UpdateLowTierFieldAction;
  // Today as "YYYY-MM-DD", for the date-of-birth check (defaults to the device's day).
  readonly today?: () => string;
  readonly onChange?: () => void;
  readonly onSaved?: () => void;
}

export interface LowTierDetailController {
  getState(): LowTierDetailState;
  // `keepStatus` keeps a "Saved." showing when the form moves on by itself.
  setKind(kind: LowTierFieldKind, keepStatus?: boolean): void;
  setValue(value: string): void;
  setMeasure(patch: Partial<MeasureParts>): void;
  submit(): Promise<void>;
}

// The everyday kinds in the order the picker offers them, with their plain labels
// (Australian English, no jargon), group by group.
export const LOW_TIER_KIND_LABELS: ReadonlyArray<readonly [LowTierFieldKind, string]> = EVERYDAY_GROUPS.flatMap(
  (group) => group.kinds.map((kind) => [kind, EVERYDAY_DETAILS[kind].label] as const),
);

// Mirrors the server's bound (vault/actions.ts VALUE_MAX), so an oversized value is
// explained here rather than refused as a bare invalid request.
const VALUE_MAX = 4096;

const EMPTY_COPY = "Type the detail before saving.";
const TOO_LONG_COPY = "That detail is too long. Please shorten it and try again.";
const SAVE_FAILED_COPY = "We couldn't save your detail just now. Please try again.";

// The device's day as "YYYY-MM-DD", plus one: a date of birth may be no later, so today's
// date saves anywhere in the world (the server allows the same).
function deviceLatestBirthDate(): string {
  return new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

// The input state a kind starts with for a value: a measure's parts when it is one.
function measureFor(kind: EverydayDetailKind, value: string): MeasureParts | null {
  const input = EVERYDAY_DETAILS[kind].input;
  if (input.type !== "measure") return null;
  if (value.trim() === "") return { unit: input.units[0]!, amount: "", inches: "" };
  return parseMeasure(value, input.units);
}

export function createLowTierDetailFlow(deps: LowTierDetailFlowDeps): LowTierDetailController {
  const kind = deps.field?.kind ?? deps.initialKind ?? "name";
  const value = deps.field?.value ?? "";
  let state: LowTierDetailState = { kind, value, measure: measureFor(kind, value), status: "idle" };

  function set(patch: Partial<LowTierDetailState>): void {
    state = { ...state, ...patch };
    deps.onChange?.();
  }

  // The words the detail is stored as.
  function typedValue(): string {
    return state.measure ? formatMeasure(state.measure) : state.value.trim();
  }

  async function send(value: string): Promise<{ ok: boolean; reason?: string }> {
    if (deps.mode === "edit") {
      if (!deps.updateLowTierField || !deps.field) throw new Error("no update action is wired");
      return deps.updateLowTierField({ fieldId: deps.field.id, value });
    }
    if (!deps.saveLowTierField) throw new Error("no save action is wired");
    return deps.saveLowTierField({ kind: state.kind, value });
  }

  async function submit(): Promise<void> {
    if (state.status === "working") return; // a double Save never stores a second copy
    const value = typedValue();
    if (value.length === 0) {
      set({ status: "error", error: EMPTY_COPY });
      return;
    }
    if (value.length > VALUE_MAX) {
      set({ status: "error", error: TOO_LONG_COPY });
      return;
    }
    const problem = everydayValueProblem(state.kind, value, (deps.today ?? deviceLatestBirthDate)());
    if (problem) {
      set({ status: "error", error: problem });
      return;
    }
    set({ status: "working", error: undefined });

    let result: { ok: boolean; reason?: string };
    try {
      result = await send(value);
    } catch {
      set({ status: "error", error: SAVE_FAILED_COPY });
      return;
    }
    if (!result.ok) {
      set({ status: "error", error: SAVE_FAILED_COPY });
      return;
    }
    // ADD clears the form for the next detail; EDIT keeps the saved value on screen.
    set(
      deps.mode === "add"
        ? { status: "saved", error: undefined, value: "", measure: measureFor(state.kind, "") }
        : { status: "saved", error: undefined, value, measure: measureFor(state.kind, value) },
    );
    deps.onSaved?.();
  }

  const typing = (): LowTierDetailStatus => (state.status === "working" ? "working" : "idle");
  return {
    getState: () => state,
    setKind: (next, keepStatus = false) =>
      set({
        kind: next,
        value: "",
        measure: measureFor(next, ""),
        ...(keepStatus ? {} : { status: "idle" as const, error: undefined }),
      }),
    setValue: (next) => set({ value: next, status: typing() }),
    setMeasure: (patch) => set({ measure: state.measure ? { ...state.measure, ...patch } : null, status: typing() }),
    submit,
  };
}

// ─── the kind's input ─────────────────────────────────────────────────────────────────

// The value input for one kind, as the person types it. `label` names the detail; the
// error (if any) is read with the main control.
function ValueInput({
  state,
  flow,
  label,
  error,
}: {
  state: LowTierDetailState;
  flow: LowTierDetailController;
  label: string;
  error?: string;
}): React.ReactElement {
  const spec = EVERYDAY_DETAILS[state.kind];
  const input = spec.input;
  const listId = React.useId();

  if (input.type === "measure" && state.measure) {
    // The number takes the detail's name ("Height", or "Height, feet" with "Inches" beside
    // it), and its unit sits next to it.
    const measure = state.measure;
    const feet = measure.unit === "ft_in";
    return (
      <div className="flex flex-wrap items-start gap-3">
        <Field
          label={feet ? `${label}, feet` : label}
          name="amount"
          inputMode="decimal"
          width="short"
          value={measure.amount}
          error={error}
          onChange={(event) => flow.setMeasure({ amount: event.target.value })}
        />
        {feet ? (
          <Field
            label="Inches"
            name="inches"
            inputMode="decimal"
            width="short"
            value={measure.inches}
            onChange={(event) => flow.setMeasure({ inches: event.target.value })}
          />
        ) : null}
        <SelectField
          label="Unit"
          name="unit"
          width="short"
          value={measure.unit}
          onChange={(event) => flow.setMeasure({ unit: event.target.value as MeasureUnit, inches: "" })}
        >
          {input.units.map((unit) => (
            <option key={unit} value={unit}>
              {MEASURE_UNIT_LABELS[unit]}
            </option>
          ))}
        </SelectField>
      </div>
    );
  }

  if (input.type === "choice") {
    // A saved value that isn't one of the options stays offered, so it is never lost.
    const options = state.value !== "" && !input.options.includes(state.value) ? [state.value, ...input.options] : input.options;
    return (
      <SelectField
        label={label}
        name="value"
        width="text"
        value={state.value}
        hint={spec.hint}
        error={error}
        autoComplete={spec.autoComplete}
        onChange={(event) => flow.setValue(event.target.value)}
      >
        <option value="">Choose…</option>
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </SelectField>
    );
  }

  if (input.type === "date" && (state.value === "" || /^\d{4}-\d{2}-\d{2}$/.test(state.value))) {
    return (
      <Field
        label={label}
        name="value"
        type="date"
        width="short"
        value={state.value}
        hint={spec.hint}
        error={error}
        autoComplete={spec.autoComplete}
        onChange={(event) => flow.setValue(event.target.value)}
      />
    );
  }

  if (input.type === "text" && input.multiline) {
    return (
      <TextareaField
        label={label}
        name="value"
        rows={2}
        value={state.value}
        maxLength={VALUE_MAX}
        placeholder={spec.placeholder}
        hint={spec.hint}
        error={error}
        onChange={(event) => flow.setValue(event.target.value)}
      />
    );
  }

  const suggestions = input.type === "text" ? input.suggestions : undefined;
  return (
    <>
      <Field
        label={label}
        name="value"
        value={state.value}
        maxLength={VALUE_MAX}
        width="text"
        autoComplete={spec.autoComplete}
        inputMode={spec.inputMode}
        placeholder={spec.placeholder}
        hint={spec.hint}
        error={error}
        list={suggestions ? listId : undefined}
        onChange={(event) => flow.setValue(event.target.value)}
      />
      {suggestions ? (
        <datalist id={listId}>
          {suggestions.map((suggestion) => (
            <option key={suggestion} value={suggestion} />
          ))}
        </datalist>
      ) : null}
    </>
  );
}

// ─── the client component (a thin binding over the controller) ─────────────────────────

export interface LowTierDetailFlowProps {
  mode: LowTierDetailMode;
  // EDIT mode: the existing field and its plain label ("Email", "Height", …).
  field?: EditableLowTierField;
  label?: string;
  saveLowTierField?: SaveLowTierFieldAction;
  updateLowTierField?: UpdateLowTierFieldAction;
  // ADD mode: whether the add form starts open (defaults to closed), and the kinds the
  // person already holds (a one-of kind among them isn't offered again).
  initialOpen?: boolean;
  savedKinds?: readonly LowTierFieldKind[];
  // EDIT mode: further controls for this detail, in the same action row as Save (the
  // detail's "Make protected" flow and Remove). They sit outside the form, so a field
  // inside them never submits this detail's Save.
  actions?: React.ReactNode;
}

export function LowTierDetailFlow(props: LowTierDetailFlowProps): React.ReactElement {
  const [open, setOpen] = React.useState<boolean>(props.mode === "edit" || (props.initialOpen ?? false));
  const [, forceUpdate] = React.useReducer((n: number) => n + 1, 0);
  const saved = new Set(props.savedKinds ?? []);
  const offered = EVERYDAY_GROUPS.map((group) => ({
    ...group,
    kinds: group.kinds.filter((kind) => !(EVERYDAY_DETAILS[kind].single && saved.has(kind))),
  })).filter((group) => group.kinds.length > 0);
  const flowRef = React.useRef<LowTierDetailController | null>(null);
  if (flowRef.current === null) {
    flowRef.current = createLowTierDetailFlow({
      mode: props.mode,
      field: props.field,
      initialKind: offered[0]?.kinds[0],
      saveLowTierField: props.saveLowTierField,
      updateLowTierField: props.updateLowTierField,
      onChange: () => forceUpdate(),
    });
  }
  const flow = flowRef.current;
  const state = flow.getState();
  const formId = React.useId();
  const isAdd = props.mode === "add";
  const working = state.status === "working";
  // Once a one-of kind is saved (a date of birth, a height) the picker stops offering it, so
  // the form moves on to the first kind still offered rather than adding a second one.
  const firstOffered = offered[0]?.kinds[0];
  const kindOffered = offered.some((group) => group.kinds.includes(state.kind));
  React.useEffect(() => {
    if (isAdd && !kindOffered && firstOffered && !working) flowRef.current?.setKind(firstOffered, true);
  }, [isAdd, kindOffered, firstOffered, working]);

  if (!open) {
    return (
      <div className="flex">
        <Button variant="primary" type="button" onClick={() => setOpen(true)}>
          <Plus aria-hidden={true} className="h-4 w-4 shrink-0" />
          Add a detail
        </Button>
      </div>
    );
  }

  const kindLabel = EVERYDAY_DETAILS[state.kind].label;
  const save = (
    <Button
      type="submit"
      form={formId}
      variant={isAdd ? "primary" : "secondary"}
      size={isAdd ? "md" : "sm"}
      aria-disabled={working || undefined}
      aria-busy={working || undefined}
    >
      <Save aria-hidden={true} className="h-4 w-4 shrink-0" />
      {working ? "Saving…" : "Save"}
      {isAdd ? null : <span className="sr-only"> {props.label ?? "detail"}</span>}
    </Button>
  );

  const form = (
    <form
      id={formId}
      className="flex flex-col gap-3"
      aria-label={isAdd ? "Add a detail" : `Edit ${props.label ?? "detail"}`}
      onSubmit={(event) => {
        event.preventDefault();
        void flow.submit();
      }}
    >
      {isAdd ? (
        <>
          <h3 className="wh-group-title">Add a detail</h3>
          <SelectField
            label="What kind of detail?"
            name="kind"
            width="text"
            value={state.kind}
            onChange={(event) => flow.setKind(event.target.value as LowTierFieldKind)}
          >
            {offered.map((group) => (
              <optgroup key={group.id} label={group.title}>
                {group.kinds.map((kind) => (
                  <option key={kind} value={kind}>
                    {EVERYDAY_DETAILS[kind].label}
                  </option>
                ))}
              </optgroup>
            ))}
          </SelectField>
        </>
      ) : null}
      <ValueInput
        state={state}
        flow={flow}
        label={isAdd ? kindLabel : (props.label ?? kindLabel)}
        error={state.status === "error" ? state.error : undefined}
      />
      {state.status === "saved" ? (
        <p role="status" className="text-sm text-success">
          Saved.
        </p>
      ) : null}
    </form>
  );

  // The form's Save sits in an action row after the fields: with Cancel when adding, or with
  // the detail's other controls (Make protected, Remove) when editing.
  return isAdd ? (
    <Card className="flex flex-col gap-4">
      {form}
      <div className="flex flex-wrap gap-2">
        {save}
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </Card>
  ) : (
    <div className="flex min-w-0 flex-col gap-3">
      {form}
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {save}
        {props.actions}
      </div>
    </div>
  );
}

export default LowTierDetailFlow;

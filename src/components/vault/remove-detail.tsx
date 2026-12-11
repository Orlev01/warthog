"use client";

import * as React from "react";
import { Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";

// Removing one detail from About you, everyday or protected (docs/adr/vault-details.md), the
// way a saved card is removed: Remove asks first (the step names what goes), then Remove
// again calls the page's action once — a double tap never sends twice — or Keep it backs out.
// Every outcome is reported in plain words.
//
//   • createRemoveDetailFlow(deps) — the framework-free controller.
//   • RemoveDetail — the Remove button and its inline confirm step.

export type RemoveDetailStage = "idle" | "confirming" | "working" | "removed" | "error";

export interface RemoveDetailState {
  readonly stage: RemoveDetailStage;
  readonly error?: string;
}

export interface RemoveDetailController {
  getState(): RemoveDetailState;
  ask(): void;
  cancel(): void;
  confirm(): Promise<void>;
}

export type RemoveDetailAction = () => Promise<{ ok: boolean; reason?: string }>;

const REMOVE_FAILED_COPY = "We couldn't remove that just now. Please try again.";
// A postal address a card uses as its billing address stays until the card has another one.
export const REMOVE_BILLING_IN_USE_COPY =
  "This address is a card's billing address. Change the card's billing address in Cards first, then try again.";

export function createRemoveDetailFlow(deps: {
  remove: RemoveDetailAction;
  onChange?: () => void;
  onRemoved?: () => void;
}): RemoveDetailController {
  let state: RemoveDetailState = { stage: "idle" };
  function set(next: RemoveDetailState): void {
    state = next;
    deps.onChange?.();
  }
  async function confirm(): Promise<void> {
    if (state.stage !== "confirming") return;
    set({ stage: "working" });
    try {
      const result = await deps.remove();
      if (result.ok) {
        set({ stage: "removed" });
        deps.onRemoved?.();
      } else {
        set({
          stage: "error",
          error: result.reason === "billing_address_in_use" ? REMOVE_BILLING_IN_USE_COPY : REMOVE_FAILED_COPY,
        });
      }
    } catch {
      set({ stage: "error", error: REMOVE_FAILED_COPY });
    }
  }
  return {
    getState: () => state,
    ask: () => set({ stage: "confirming" }),
    cancel: () => set({ stage: "idle" }),
    confirm,
  };
}

export interface RemoveDetailProps {
  // The detail's name, for the button's accessible name ("Remove Email").
  name: string;
  // What removing it does, in plain words, shown in the confirm step.
  consequence: string;
  remove?: RemoveDetailAction;
  // The controller, when the row needs its stage (to show what was removed).
  flow?: RemoveDetailController;
}

// The Remove control: a button, then the inline confirm step with its outcome. Without a
// remove action (a prop-driven render) nothing is offered.
export function RemoveDetail({ name, consequence, remove, flow: given }: RemoveDetailProps): React.ReactElement | null {
  const [, forceUpdate] = React.useReducer((n: number) => n + 1, 0);
  const own = React.useRef<RemoveDetailController | null>(null);
  if (!given && own.current === null && remove) {
    own.current = createRemoveDetailFlow({ remove, onChange: () => forceUpdate() });
  }
  const flow = given ?? own.current;
  if (!flow) return null;
  const { stage, error } = flow.getState();
  if (stage === "removed") return null;

  if (stage === "confirming" || stage === "working") {
    return (
      <div className="flex w-full basis-full flex-col gap-3 rounded-card bg-surface-muted p-4">
        <p className="text-sm text-fg">{consequence}</p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="danger"
            size="sm"
            type="button"
            aria-disabled={stage === "working" || undefined}
            aria-busy={stage === "working" || undefined}
            onClick={() => void flow.confirm()}
          >
            <Trash2 aria-hidden={true} className="h-4 w-4 shrink-0" />
            {stage === "working" ? "Removing…" : "Remove"}
            <span className="sr-only"> {name}</span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            type="button"
            aria-disabled={stage === "working" || undefined}
            onClick={() => {
              if (stage !== "working") flow.cancel();
            }}
          >
            Keep it
          </Button>
        </div>
      </div>
    );
  }

  return (
    <>
      <Button variant="ghost" size="sm" type="button" aria-label={`Remove ${name}`} onClick={() => flow.ask()}>
        <Trash2 aria-hidden={true} className="h-4 w-4 shrink-0" />
        Remove
      </Button>
      {stage === "error" && error ? (
        <p role="alert" className="w-full basis-full text-sm text-danger">
          {error}
        </p>
      ) : null}
    </>
  );
}

"use client";

import * as React from "react";
import { flushSync } from "react-dom";
import { RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { SessionExpiredNotice } from "@/components/ui/session-expired";
import { WorkspaceHeading } from "@/components/shell/workspace-surfaces";
import type { InboxRefreshResult } from "@/app/(portal)/(protected)/inbox/refresh";
import type { InboxLoadData } from "@/app/(portal)/(protected)/inbox/actions";
import { InboxView, type InboxViewProps } from "./inbox-view";
import { createResumeRefresh, type ResumeRefreshState } from "./resume-refresh";

type Props = InboxViewProps & { refreshInbox(search: string): Promise<InboxRefreshResult> };

export function withInboxSnapshot(props: InboxViewProps, data: InboxLoadData): InboxViewProps {
  // A read replaces the entire data slice, including optional values that went away.
  // Navigation props and the original progressively enhanced server actions survive.
  return { ...props, pending: data.pending, history: data.history, savedCards: data.savedCards,
    historyFilter: data.historyFilter, historySummary: data.historySummary,
    openedEntry: data.openedEntry, hasAgents: data.hasAgents };
}

// Keep the original server actions and vault controls intact. Background reads are
// staged until the DOM is idle, even when work begins after the read has started.
export function InboxLiveView(props: Props) {
  const root = React.useRef<HTMLDivElement>(null);
  const refresh = React.useRef<ReturnType<typeof createResumeRefresh<InboxRefreshResult>> | null>(null);
  const [state, setState] = React.useState<ResumeRefreshState>({ waiting: false, refreshing: false, failed: false });
  const [blocked, setBlocked] = React.useState(false);
  const [snapshot, setSnapshot] = React.useState<{ source: Props; result: InboxRefreshResult } | null>(null);
  // New page props (for example, a deliberate history-filter navigation) supersede
  // a background result belonging to the previous page, including its bound actions.
  const result = snapshot?.source === props ? snapshot.result : null;
  const signedOut = result?.ok === false && result.reason === "unauthenticated";

  React.useEffect(() => {
    const element = root.current;
    if (!element || signedOut) return;
    let disposed = false;
    function unfinished(): boolean {
      if (element!.querySelector('dialog[open], form[data-action-pending], [data-inbox-refresh-blocked="true"]')) return true;
      const active = document.activeElement;
      if (active && element!.contains(active) && active.matches('input, textarea, select, [contenteditable="true"]')) return true;
      // Questions are uncontrolled form inputs; vault controls declare their own
      // boolean blocker, including one-time recovery phrases and OS ceremonies.
      return Array.from(element!.querySelectorAll<HTMLTextAreaElement>('textarea[name="question"]'))
        .some((field) => field.value.length > 0);
    }
    const controller = createResumeRefresh({
      canRefresh: () => !document.hidden && navigator.onLine && !unfinished(),
      read: async () => {
        const result = await props.refreshInbox(window.location.search);
        if (!result.ok && result.reason === "unavailable") throw new Error("Inbox refresh unavailable");
        return result;
      },
      // Flush in the same turn as the idle check so typing cannot start between
      // that check and a deferred React commit that removes/regroups a request.
      apply: (result) => flushSync(() => setSnapshot({ source: props, result })),
      onChange: setState,
    });
    refresh.current = controller;
    setState(controller.getState());
    const check = () => { if (!disposed) { setBlocked(unfinished()); controller.check(); } };
    const onVisible = () => { if (!document.hidden) controller.request(); };
    const onOnline = () => controller.request();
    const onPageShow = (event: PageTransitionEvent) => { if (event.persisted) controller.request(); };
    // focusout runs before activeElement settles; inspect it after the focus change.
    const onFocusOut = () => queueMicrotask(check);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    window.addEventListener("pageshow", onPageShow);
    element.addEventListener("input", check);
    element.addEventListener("change", check);
    element.addEventListener("focusin", check);
    element.addEventListener("focusout", onFocusOut);
    const observer = new MutationObserver(check);
    observer.observe(element, { subtree: true, attributes: true, childList: true,
      attributeFilter: ["data-action-pending", "data-inbox-refresh-blocked", "open"] });
    check();
    return () => {
      disposed = true;
      controller.dispose();
      refresh.current = null;
      observer.disconnect();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("pageshow", onPageShow);
      element.removeEventListener("input", check);
      element.removeEventListener("change", check);
      element.removeEventListener("focusin", check);
      element.removeEventListener("focusout", onFocusOut);
    };
  }, [props, signedOut]);

  const control = <div className="flex min-w-0 flex-col items-start gap-1">
    <Button type="button" variant="secondary" size="sm"
      aria-disabled={blocked || state.refreshing || undefined}
      aria-busy={state.refreshing || undefined}
      onClick={() => { if (!blocked && !state.refreshing) refresh.current?.request(); }}>
      <RefreshCw aria-hidden="true" className="h-4 w-4 shrink-0" />
      {state.refreshing ? "Refreshing…" : "Refresh inbox"}
    </Button>
    {state.failed ? <p role="status" className="text-sm text-fg-muted">Couldn’t refresh the inbox. Check your connection and try again.</p> : state.waiting && !state.refreshing ? <p role="status" className="text-sm text-fg-muted">
      {blocked ? "Updates will wait until you finish or clear your current input." : "Updates will resume when you're online."}
    </p> : blocked && !state.refreshing ? <p className="text-sm text-fg-muted">Finish or clear your current input before refreshing.</p> : !state.refreshing && result?.ok ? <p role="status" className="text-sm text-fg-muted">Inbox updated.</p> : null}
  </div>;

  return <div ref={root} className="contents">
    {signedOut ? <div className="wh-page">
      <WorkspaceHeading title="Inbox" description="Review requests from your agents." />
      <SessionExpiredNotice />
    </div> : <InboxView {...(result?.ok ? withInboxSnapshot(props, result.data) : props)} refreshControl={control} />}
  </div>;
}

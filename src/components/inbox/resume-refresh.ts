// Resume/reconnect only reads the inbox. Check before BOTH reading and committing:
// someone may start a draft or a vault ceremony while a slow response is in flight.
// No approval, secret, or other user submission is queued here.
export type ResumeRefreshState = { waiting: boolean; refreshing: boolean; failed: boolean };

export function createResumeRefresh<T>(deps: {
  canRefresh(): boolean;
  read(): Promise<T>;
  // Commit synchronously with the idle check, without an intervening input event.
  apply(value: T): void;
  onChange?(state: ResumeRefreshState): void;
}) {
  let state: ResumeRefreshState = { waiting: false, refreshing: false, failed: false };
  let disposed = false, requested = false, refreshing = false, failed = false;
  let staged: { value: T } | null = null;
  function emit() {
    const next = { waiting: requested || staged !== null, refreshing, failed };
    if (state.waiting === next.waiting && state.refreshing === next.refreshing && state.failed === next.failed) return;
    state = next;
    deps.onChange?.(state);
  }
  async function read() {
    requested = false;
    refreshing = true;
    failed = false;
    emit();
    try {
      const value = await deps.read();
      if (!disposed) staged = { value };
    } catch {
      if (!disposed) failed = true;
    } finally {
      refreshing = false;
      check();
    }
  }
  function check() {
    if (disposed) return;
    if (deps.canRefresh()) {
      if (staged) {
        const value = staged.value;
        staged = null;
        deps.apply(value);
        if (disposed) return;
      }
      if (requested && !refreshing && deps.canRefresh()) { void read(); return; }
    }
    emit();
  }
  return {
    getState: () => state,
    request() { if (!disposed) { requested = true; check(); } },
    check,
    dispose() { disposed = true; staged = null; },
  };
}

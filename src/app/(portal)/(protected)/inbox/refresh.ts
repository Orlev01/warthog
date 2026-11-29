import type { Session } from "@/server/auth/session";
import { inboxQueryFrom, type InboxLoadData, type InboxLoadOptions } from "./actions";

export type InboxRefreshResult = { ok: true; data: InboxLoadData } |
  { ok: false; reason: "unauthenticated" | "unavailable" };

// Reuse the member-scoped page read. Unlike navigation, an expired background read
// returns a result: it must not redirect away from work begun while it was in flight.
export async function readInboxRefresh(deps: {
  session(): Promise<Session | null>;
  load(session: Session, query: InboxLoadOptions): Promise<InboxLoadData>;
}, search: unknown): Promise<InboxRefreshResult> {
  try {
    const session = await deps.session();
    if (!session) return { ok: false, reason: "unauthenticated" };
    if (typeof search !== "string" || search.length > 4096) return { ok: false, reason: "unavailable" };
    const params = new URLSearchParams(search);
    const query = inboxQueryFrom(Object.fromEntries(
      ["view", "outcome", "agent", "approval"].map((key) => [key, params.get(key) ?? undefined]),
    ));
    // The response can remain staged behind current input, so fetching it must
    // not claim the person has seen the requests and suppress their fallback.
    return { ok: true, data: await deps.load(session, { ...query, markOpened: false }) };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}

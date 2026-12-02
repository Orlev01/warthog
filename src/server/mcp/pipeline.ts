import { requestObservation } from "./client-observation";
import type { RunRef } from "../agents/runs";
import { randomUUID, createHash } from "node:crypto";
import { observeResult, recordIdsOf } from "./result-evidence";
import { highTierRequestAllowed } from "../agents/resource-access";
import { calendarReversalFromResult } from "../activity/calendar-reversal";
// E07-S16 — Agent call pipeline: gatekeeping and the allow/deny decision
// (design §6.1 pipeline, §8 policy engine; constitution principle 14 "Warthog
// writes the record", 15 "agents reach services only through Warthog").
//
// `handleAgentCall` is the one gate every agent tool call passes through. In
// order (design §6.1): it refuses a call on a disconnected/revoked connection;
// applies the per-connection rate limit, before anything unwraps the person's key
// (a burst over the limit is refused and recorded as ONE summarising entry, not
// one per refused call); loads the
// member-scoped policy context (E07-S09); evaluates the pure policy engine
// (E03-S13); and then — on ALLOW executes the tool and records the activity
// entry BEFORE the result returns; on DENY refuses and records; on ASK HOLDS the
// call (its args DEK-encrypted) behind a fresh PENDING approval, records the held
// call, and returns `pending_approval` without executing (E07-S17).
//
// This is a SERVER module built purely from its INJECTED seams (db, keyWrapper,
// clock, rateLimiter, recorder, executeTool, rate): it reads no `process.env` and
// holds no secret (INV-103). The caller's identity is ALWAYS the resolved
// connection's `userId` (the session's), never a value from the call body
// (INV-101/INV-102): every member-scoped read goes through `loadAgentContext`,
// which binds the ids as parameters.
//
// WHY a factory: "a burst over the rate limit is recorded as ONE summarising
// entry, not one per refused call" needs state that spans calls — the pipeline
// must know a refusal continues the current over-limit streak rather than
// starting a fresh one. The factory closes over that per-connection burst state;
// the production root memoizes one pipeline per process.
//
// The MCP dispatch applies the same limit earlier still, before it builds anything for
// a request (review 2026-11-23, High): `admitCall` counts a tools/call against it, and
// `refuseOverLimit` answers one that is over it, so neither the person's key nor their
// tools are touched. A call the dispatch counted is not counted again here.

import {
  evaluate,
  type IdentifiedRule,
  type Permission,
  type PolicyCall,
  type PolicyContext,
} from "../../domain/policy/evaluate";
import { convert, type ReferenceRate } from "../../domain/currency/convert";
import { ruleSentence } from "../../domain/rules/rules";
import { requestSentence } from "../../domain/approvals/request-sentence";
import {
  cardPolicyFor,
  cardRequestOf,
  loadAgentContext,
  type AgentConnection,
  type AgentContext,
} from "./context";
import { createApproval, getApproval } from "../db/approvals";
import { getApprovalExpiryMinutes } from "../db/approval-settings";
import { getReadLevel } from "../db/read-settings";
import type { ReadLevel } from "../../domain/content/read-levels";
import {
  createHeldRequest,
  getByApproval,
  markExecuted,
  recordOutcome,
  HeldRequestAlreadyExecutedError,
  type HeldOutcome,
  type StoredHeldRequest,
} from "../db/held-requests";
import { countAgentRequest, getAgentById } from "../db/agents";
import { getConnectionPermissions, type ConnectionPermissions } from "../db/agent-permissions";
import { accountHandle, accountPolicy } from "../../domain/permissions/account-access";
import { coverageOf, mergeMailSearch, pageFills, splitSearchSize, tagMailIds, withFill, type InboxSearch, type InboxStatus, type PageFill } from "../../domain/content/merge-mail";
import { MAIL_CONNECTOR_IDS } from "../../domain/content/mail-connectors";
import { DEFAULT_SEARCH_RESULTS, MAX_SEARCH_RESULTS } from "../connectors/curated/google";
import { DEFAULT_OUTLOOK_TOP, MAX_OUTLOOK_TOP } from "../connectors/curated/microsoft";
import { getUserById } from "../db/users";
import { isReleaseRequest } from "../../domain/approvals/release-kind";
import type { RateLimiter } from "./rate-limit";
import type { ActivityRecorder } from "../activity/recorder";
import type { KeyWrapper } from "../crypto/key-wrapper";
import type { Clock } from "../seams/clock";
import { withTransaction, type Db } from "../db/index";
import { cleanShortText } from "../../domain/content/untrusted";
import { outgoingDetail } from "../../domain/approvals/outgoing";
import type { ReadExposure, ReadSource } from "../db/read-exposures";

// What the agent is asking to do. The policy-relevant fields are exactly the
// engine's `PolicyCall`, plus the tool `params` (executed + recorded, redacted)
// and an optional agent `reason`.
export interface AgentCall {
  /** Server-owned request trace. Never populated from agent arguments. */
  readonly audit?: { requestId: string; attemptId?: string; policyFingerprint?: string; connectorAccountId?: string; connectorAccountLabel?: string; startedAt: number; attempted?: boolean; terminal?: boolean; decision?: unknown; approvalId?: string };
  /** Server-owned: the person's "what agents see" level, from their stored setting, that the result guard checks at. Never populated from agent arguments. */
  readonly readLevel?: ReadLevel;
  readonly unknownSemantics?: boolean;
  readonly requiresApproval?: boolean;
  // Run by a provider-hosted service (Notion, Shop, …): its results are written by others
  // even when the call runs without approval (a declared read). Server-owned.
  readonly providerHosted?: boolean;
  // The tool always asks the person first, whatever the agent may do alone (a LinkedIn post).
  // Unlike `requiresApproval`, its effect is known, so rules match it as written.
  readonly alwaysAsk?: boolean;
  readonly connector: string | null;
  // The account the call is bound to (docs/adr/several-accounts-per-agent.md). Server-owned:
  // set only by binding, an approved hold or an Undo, never from agent arguments.
  readonly connectorAccountId?: string;
  readonly connectorAccountLabel?: string;
  // The account the agent named, untrusted: binding can only pick it among the agent's own.
  readonly requestedAccount?: string;
  // The handle an account-tagged message id carried (`<handle>.<id>`, from a mail search or
  // read), untrusted like `requestedAccount`: binding can only pick it among the agent's own,
  // and the id in `params` is the service's own.
  readonly idHandle?: string;
  // A search across inboxes: each inbox it covered and how it went, counts only. Server-owned:
  // set by the pipeline for the call's one activity entry.
  readonly connectorAccountSet?: readonly AccountOutcome[];
  readonly tool: string;
  readonly makesChange: boolean;
  readonly request?: "card" | "high_tier";
  readonly amount?: number;
  readonly currency?: string;
  readonly merchant?: string;
  readonly recipients?: string | readonly string[] | null;
  readonly messageChannel?: "email" | "chat" | "post";
  // The call sends something to other people (an email, an invitation with guests, a message
  // through a messaging service) — what the "recently read" check looks at.
  readonly outbound?: boolean;
  // A high-tier request's field (e.g. "passport") and the agent's stated purpose,
  // shown to the person on the approval (brief "High-tier release").
  readonly field?: string;
  readonly purpose?: string;
  readonly params?: unknown;
  readonly reason?: string;
  // Server-owned: the call hands back an approved hold's own stored outcome (check_approval),
  // so a failed or unknown result keeps the held change's reason rather than a read's.
  readonly reportsHeldOutcome?: boolean;
  // Server-owned, never read from agent arguments (docs/adr/agent-runs.md): the run this
  // call was made under, as Warthog resolved it for this agent, and the product the request
  // came through as the client reported it. A held call keeps both, so the entry for its
  // approved execution joins the same run.
  readonly run?: RunRef;
  readonly via?: string;
}

// One inbox of a search across inboxes, as its activity entry keeps it: no content, a count.
export interface AccountOutcome {
  readonly id: string;
  readonly label: string;
  readonly outcome: InboxStatus;
  readonly count: number;
}

// A mail search across inboxes (docs/adr/several-accounts-per-agent.md, decision 5): one call
// per inbox, each bound to its account.
export interface AccountFanOut {
  readonly several: readonly AgentCall[];
  // The accounts among them that need reconnecting: named in the result, never searched.
  readonly needsReconnecting?: readonly string[];
  // The inboxes left out over the limit, in words.
  readonly note?: string;
}

// The side effect fired on approval creation (E12-S07): a push to every registered
// device plus a scheduled fallback job, keyed to the just-created approval. The
// pipeline takes it as an OPTIONAL injected seam — a function of the created approval
// ({ userId, approvalId, createdAt, dek }) — so a pipeline built WITHOUT it behaves
// exactly as before (every earlier ask pin stays intact), while the production root
// wires the real notifier over the configured push sender.
export type NotifyApprovalCreatedSeam = (input: {
  readonly userId: string;
  readonly approvalId: string;
  readonly createdAt: Date;
  readonly dek: Uint8Array;
}) => Promise<void>;

// The request-metrics recorder seam (task E17-S03) — an OPTIONAL injected function whose
// shape mirrors E17-S02's RecordMetricInput (a metric name + a finite numeric value + an
// OPTIONAL open map of non-personal dimensions). The production root wires it to the guarded
// recorder (`recordMetric: (input) => recordMetricEvent(db, clock, input)`); a pipeline built
// WITHOUT it records no metrics, so every behaviour that predates this seam is unchanged.
export type RecordMetricSeam = (input: {
  readonly name: string;
  readonly value: number;
  readonly dimensions?: Record<string, unknown>;
}) => Promise<void>;

// The read-side check every executed connector result passes before the agent reads it
// (docs/adr/read-side-protection.md). OPTIONAL: a pipeline built without it hands results
// back unchanged, so every behaviour that predates it is intact; the production root wires
// the real guard. It never throws, and its evidence is counts only.
export interface ResultGuardSeam {
  review(call: AgentCall, result: unknown): { result: unknown; evidence: { outcome: string; counts?: Record<string, number> } };
}

// Whether each recipient of a held email is someone the person has emailed before, from their
// own Sent mail (docs/adr/approval-card-truth.md). OPTIONAL: without it the card simply has
// no first-time line. It resolves to the addresses that are new and the ones it couldn't check
// (an address too unusual to search for safely), or throws when it couldn't check at all.
export type RecipientHistorySeam = (call: AgentCall, connection: AgentConnection) => Promise<{ readonly fresh: readonly string[]; readonly unchecked: readonly string[] }>;

// The "recently read" window per agent (docs/adr/read-side-protection.md): recorded when an
// agent is shown content someone else wrote, read when it then wants to change something.
// OPTIONAL: without it there is no window, as before.
export interface ReadExposureSeam {
  record(connection: AgentConnection, source: ReadSource): Promise<void>;
  active(connection: AgentConnection): Promise<ReadExposure | null>;
}

// Why an agent the person lets act alone is asked first after reading someone else's content.
const RECENT_READ_REASON = "This agent recently read something written by someone else, so Warthog checks with you first.";

// How long the approval waits for the Sent-mail check before it is created without it, so the
// person's notification is never held up.
const RECIPIENT_CHECK_BUDGET_MS = 3000;

// The injected seams — no process.env (INV-103).
export interface PipelineDeps {
  readonly db: Db;
  readonly keyWrapper: KeyWrapper;
  readonly clock: Clock;
  readonly rateLimiter: RateLimiter;
  readonly recorder: ActivityRecorder;
  // Binds a connector call to one of the agent's granted accounts before the policy runs, or
  // refuses it with words the agent can act on (docs/adr/several-accounts-per-agent.md). A mail
  // search with no account named is bound to every inbox the agent may read instead.
  readonly bindAccount?: (call: AgentCall, connection: AgentConnection, permissions: ConnectionPermissions) => Promise<AgentCall | { readonly refused: string } | AccountFanOut>;
  readonly executeTool: (call: AgentCall, connection: AgentConnection) => Promise<unknown>;
  readonly rate?: ReferenceRate | null;
  readonly notifyApprovalCreated?: NotifyApprovalCreatedSeam;
  readonly recordMetric?: RecordMetricSeam;
  readonly resultGuard?: ResultGuardSeam;
  readonly recipientHistory?: RecipientHistorySeam;
  readonly readExposures?: ReadExposureSeam;
}

// The metric each checked connector result records: one count, tagged with how it was
// handled (shown / masked / stubbed / withheld / fallback) and the connector id.
const READ_GUARD_METRIC = "agent.read_guard";

// A discriminated union on `status` (the repo idiom).
export type AgentCallResult =
  | { status: "executed"; result: unknown }
  | { status: "refused"; reason: string }
  | { status: "failed" | "unknown"; reason: string }
  | { status: "pending_approval"; approval_id: string; expires_at: Date };

// The two request metrics the pipeline records for EVERY handled agent call (task E17-S03):
// one count increment and one latency reading. Request volumes, latencies and error rates
// are core operational numbers, and the pipeline is the one place that sees every call, its
// outcome and its timing (brief "Operations readiness").
const REQUEST_COUNT_METRIC = "agent.request";
const REQUEST_LATENCY_METRIC = "agent.request.latency_ms";

// The outcome label a thrown tool executor records — there is no AgentCallResult to read a
// status from. It is a failure, so it also carries an error category.
const EXECUTOR_FAILURE_OUTCOME = "error";

// Short error-category labels — a safe identifier naming the failure CLASS, so distinct
// classes (a disconnected agent, a rate-limited burst, a policy denial, a thrown tool) are
// told apart in the metrics. Never free text, an identity value or message content.
const CATEGORY_DISCONNECTED = "disconnected";
const CATEGORY_RATE_LIMITED = "rate_limited";
const CATEGORY_DENIED = "denied";
const CATEGORY_TOOL_ERROR = "tool_error";
const CATEGORY_TOOL_REFUSED = "tool_refused";

// The pipeline's internal classification of a handled call: the public result plus — on a
// refusal — the short error-category label the request metrics carry. The outcome dimension
// is the result's own status.
interface DecidedCall {
  readonly result: AgentCallResult;
  readonly errorCategory?: string;
}

// The result of running an approved held call: the held tool ran exactly once and
// returned its result, or the call was refused (not approved / expired / a release /
// its agent disconnected — the tool left un-run — or the tool body itself refused).
// Once a hold has run, its stored outcome is handed back however often it is asked
// for. `in_progress` means another caller has claimed the hold and is running it
// right now (ask again shortly).
export type ApprovedHoldResult =
  | { status: "executed"; result: unknown }
  | { status: "refused"; reason: string }
  | { status: "failed" | "unknown"; reason: string }
  | { status: "in_progress" };

// The plain reasons executeApprovedHold refuses with.
const HOLD_NOT_CONNECTED = "This agent is no longer connected, so its request was not carried out.";
const HOLD_IS_RELEASE =
  "This request is a one-time release: the agent collects it with collect_release once you hand it over.";
const HOLD_FAILED = "The approved request could not be completed.";

// Whether a tool body's result is its own plain refusal (`{status:"refused", reason}`
// — e.g. "This agent does not have permission to use memories."). Such a call did not
// do anything, so it is recorded and returned as refused, never as executed.
// A reason can come from a provider, so it is cleaned of hidden characters and capped.
function asToolRefusal(result: unknown): { status: "refused"; reason: string } | null {
  if (typeof result !== "object" || result === null) return null;
  const { status, reason } = result as { status?: unknown; reason?: unknown };
  return ["refused", "not_available", "gone"].includes(String(status))
    ? { status: "refused", reason: typeof reason === "string" ? cleanShortText(reason, 300) : "The requested resource is unavailable." } : null;
}

export interface AgentCallPipeline {
  handleAgentCall(connection: AgentConnection, call: AgentCall): Promise<AgentCallResult>;
  executeApprovedHold(userId: string, approvalId: string): Promise<ApprovedHoldResult>;
}

// The agent's request limit as the MCP dispatch applies it, before any per-request work.
export interface AgentRateGate {
  // Count one tool call against the connection's limit (its grants are read; no key is
  // unwrapped). True when it is within the limit.
  admitCall(connection: AgentConnection): Promise<boolean>;
  // Answer a call `admitCall` turned away: counted on the agent card, part of the burst's ONE
  // summarising entry and measured, like any other refusal. It never reaches the policy
  // engine or a tool.
  refuseOverLimit(connection: AgentConnection, call: AgentCall): Promise<AgentCallResult>;
}

// The plain reason an over-limit call is refused with.
const RATE_LIMITED_REASON = "This agent is going too fast — its request rate limit was reached.";

const GMAIL_SEARCH = "google-gmail__search";

// The most severe thing the guard did to any inbox's result, with the counts added up, for a
// search across inboxes' one entry.
const GUARD_RANK = ["shown", "masked", "stubbed", "fallback", "withheld"];
function combinedGuard(evidence: readonly unknown[]): unknown {
  const list = evidence.filter((e): e is { outcome: string; counts?: Record<string, number>; level?: string } => e !== undefined && e !== null);
  if (list.length === 0) return undefined;
  const counts: Record<string, number> = {};
  for (const e of list) for (const [key, n] of Object.entries(e.counts ?? {})) counts[key] = (counts[key] ?? 0) + n;
  const outcome = list.map((e) => e.outcome).reduce((a, b) => (GUARD_RANK.indexOf(b) > GUARD_RANK.indexOf(a) ? b : a));
  // Every inbox is checked at the person's one level, so any of them says which.
  const level = list.find((e) => typeof e.level === "string")?.level;
  return { outcome, ...(Object.keys(counts).length > 0 ? { counts } : {}), ...(level ? { level } : {}) };
}

// One inbox's share of a search across `inboxes`, so the search returns about one page in all
// (Gmail's maxResults, Outlook's $top, each with its own default and limit).
function withPageShare(call: AgentCall, inboxes: number): AgentCall {
  const params = (call.params ?? {}) as { query?: Record<string, string> };
  const query = { ...(params.query ?? {}) };
  if (call.tool === GMAIL_SEARCH) {
    query.maxResults = String(splitSearchSize(query.maxResults, inboxes, { default: DEFAULT_SEARCH_RESULTS, max: MAX_SEARCH_RESULTS }));
  } else {
    // Outlook takes its options with or without the "$", in any case.
    const tops = Object.keys(query).filter((key) => key.replace(/^\$/, "").toLowerCase() === "top");
    const asked = tops.length > 0 ? query[tops[0]!] : undefined;
    for (const key of tops) delete query[key];
    query.$top = String(splitSearchSize(asked, inboxes, { default: DEFAULT_OUTLOOK_TOP, max: MAX_OUTLOOK_TOP }));
  }
  return { ...call, params: { ...params, query } };
}

// The page size the search asked for, and the limits of its service's own search tool.
function searchLimits(call: AgentCall): { asked: string | undefined; limits: { default: number; max: number } } {
  const query = ((call.params ?? {}) as { query?: Record<string, string> }).query ?? {};
  if (call.tool === GMAIL_SEARCH) return { asked: query.maxResults, limits: { default: DEFAULT_SEARCH_RESULTS, max: MAX_SEARCH_RESULTS } };
  const top = Object.keys(query).find((key) => key.replace(/^\$/, "").toLowerCase() === "top");
  return { asked: top ? query[top] : undefined, limits: { default: DEFAULT_OUTLOOK_TOP, max: MAX_OUTLOOK_TOP } };
}

// A read the service answered with an error: nothing came back and nothing changed, so the
// agent can fix the request and ask again (a change's failure may still have done something).
// The reason an approved hold's stored failure carries (Warthog's own words, set when it ran).
function heldReason(result: unknown): string | undefined {
  const reason = result && typeof result === "object" ? (result as { reason?: unknown }).reason : undefined;
  return typeof reason === "string" && reason.length > 0 ? reason : undefined;
}

function readFailed(status: unknown): string {
  const answer = typeof status === "number" ? `answered with an error (HTTP ${status})` : "didn't answer";
  return `The service ${answer}, so there is nothing to show. This was a read, so nothing changed: check the request and try again.`;
}

// One inbox's next page of a search, `size` results long (Gmail's pageToken; Outlook's
// $skiptoken for a search, $skip for a listing).
function withNextPage(call: AgentCall, fill: PageFill): AgentCall {
  const params = (call.params ?? {}) as { query?: Record<string, string> };
  const query = { ...(params.query ?? {}) };
  if (call.tool === GMAIL_SEARCH) {
    query.maxResults = String(fill.size);
    if (fill.pageToken) query.pageToken = fill.pageToken;
  } else {
    for (const key of Object.keys(query)) if (/^\$?(?:top|skip|skiptoken)$/i.test(key)) delete query[key];
    query.$top = String(fill.size);
    if (fill.skipToken) query.$skiptoken = fill.skipToken;
    else if (fill.skip) query.$skip = fill.skip;
  }
  return { ...call, params: { ...params, query } };
}

// Permission checks combine the service grant, read/change class and optional
// exact tool allowlist. An absent allowlist preserves all current and future tools;
// an explicit empty list grants none. Discovery uses the same stored policy.

// A connector call bound to an account is checked against THAT account's settings
// (docs/adr/several-accounts-per-agent.md); an account the agent no longer has is not granted.
function toPermission(call: AgentCall, context: AgentContext): Permission {
  const { permissions } = context;
  const bound = call.connectorAccountId === undefined ? undefined
    : permissions.accounts.find((account) => account.accountId === call.connectorAccountId && account.connectorId === call.connector);
  const policy = accountPolicy(bound, permissions);
  return {
    connectorGranted: call.connector !== null && permissions.grantedConnectors.includes(call.connector)
      && (call.connectorAccountId === undefined || bound !== undefined),
    grantedTools: [...(policy.allowedTools ?? [call.tool])],
    readsAllowed: policy.readTools,
    changes: policy.changeTools,
    highTierAllowed: permissions.highTierAccess,
  };
}

// Assemble the pure engine's context from the resolved connection and the loaded
// member-scoped context. The rule scope is matched on the connection id (the same
// id space the loader filters applicable rules by). For a card request the card
// policy carries the household limits and the rate is the loader's per-call daily
// reference rate (design §8 step 4); the injected static `rate` is only a fallback.
function toPolicyContext(
  connection: AgentConnection,
  context: AgentContext,
  call: AgentCall,
  now: Date,
  rate: ReferenceRate | null,
): PolicyContext {
  return {
    connectionActive: connection.active,
    agentId: connection.connectionId,
    permission: toPermission(call, context),
    // Unknown provider semantics cannot bypass a never-send or conditional
    // prohibition by omitting trustworthy channel/recipient/amount metadata.
    rules: context.rules.map(rule => (call.requiresApproval || (call.unknownSemantics && call.makesChange)) && (rule.kind === "never_allow" || rule.kind === "ask_first")
      ? {...rule, condition:undefined, ...(rule.action.type === "send_message" ? {action:{type:"any_change" as const}} : {})}
      : rule) as readonly IdentifiedRule[],
    accountCurrency: context.accountCurrency,
    ruleCurrency: context.cardChecks?.ruleCurrency,
    ruleRate: context.cardChecks?.ruleRate,
    card: cardPolicyFor(context, now),
    rate: effectiveRate(context, rate),
    now,
  };
}

// The loader's per-call daily rate when it found one, else the injected static fallback.
function effectiveRate(context: AgentContext, rate: ReferenceRate | null): ReferenceRate | null {
  return context.cardChecks?.rate ?? rate;
}

// The call's policy-relevant fields, in the engine's shape.
function toPolicyCall(call: AgentCall): PolicyCall {
  return {
    connector: call.connector,
    tool: call.tool,
    makesChange: call.makesChange,
    messageChannel: call.messageChannel,
    request: call.request,
    amount: call.amount,
    currency: call.currency,
    merchant: call.merchant,
    recipients: call.recipients,
    ...(call.alwaysAsk ? { alwaysAsk: true } : {}),
  };
}

// A foreign-currency card amount converted into the account currency with the SAME
// reference rate the policy engine used (to the cent), with the rate's date — the
// approval shows both amounts and the date (brief "Currency"), and the release counts
// the converted amount against the budget. Null when no conversion applies.
function convertedAmount(
  call: AgentCall,
  accountCurrency: string,
  rate: ReferenceRate | null,
): { amount: number; currency: string; rate: number; rateDate: string } | null {
  if (call.request !== "card" || call.amount === undefined || call.currency === undefined) return null;
  if (call.currency === accountCurrency) return null;
  const converted = convert(call.amount, rate);
  if (!converted.ok) return null;
  return {
    amount: Math.round(converted.converted.amount * 100) / 100,
    currency: converted.converted.currency,
    rate: converted.rate,
    rateDate: converted.rateDate,
  };
}

// The sentence of the rule that triggered the ask, or the engine's own plain reason
// when no rule fired (e.g. "A card request needs your approval.").
function triggeringRule(decision: { reason: string; ruleId?: string }, context: AgentContext): string {
  const rule = decision.ruleId === undefined ? undefined : context.rules.find((r) => r.id === decision.ruleId);
  return rule ? ruleSentence(rule) : decision.reason;
}

// The approval `detail` the person reviews in their inbox, display-ready: WHAT the
// held call will do in plain words, the exact details (recipients / amount + currency
// + any converted amount / merchant / field / purpose), the agent's reason and the
// rule that triggered it — stored DEK-encrypted by the approvals store. The raw tool
// arguments live on the linked held request; the raw numeric amount stays here too for
// the release and budget paths.
function toApprovalDetail(
  call: AgentCall,
  decision: { reason: string; ruleId?: string },
  context: AgentContext,
  rate: ReferenceRate | null,
  recipientCheck?: { readonly newRecipients?: readonly string[]; readonly uncheckedRecipients?: readonly string[]; readonly unchecked?: boolean },
  exposure?: ReadExposure | null,
  readCheck?: boolean,
): Record<string, unknown> {
  const converted = convertedAmount(call, context.accountCurrency, rate);
  // What would go out, built from the same input the tool runs with (approval-card truth).
  const outgoing = outgoingDetail(call);
  return {
    tool: call.tool,
    connector: call.connector,
    account: call.connectorAccountLabel,
    request: call.request,
    amount: call.amount,
    currency: call.currency,
    merchant: call.merchant,
    recipients: call.recipients,
    field: call.field,
    purpose: call.purpose,
    reason: call.reason,
    ...(call.run ? { run: call.run } : {}),
    ...(call.via ? { via: call.via } : {}),
    sentence: requestSentence({ ...call, ...(outgoing ? { outgoing } : {}) }),
    rule: triggeringRule(decision, context),
    // A rule the person wrote is shown up front; the default "ask me first" sits in the details.
    ruleSource: decision.ruleId === undefined ? "default" : "person",
    ...(outgoing ? { outgoing } : {}),
    ...(recipientCheck?.newRecipients?.length ? { newRecipients: recipientCheck.newRecipients } : {}),
    ...(recipientCheck?.uncheckedRecipients?.length ? { uncheckedRecipients: recipientCheck.uncheckedRecipients } : {}),
    ...(recipientCheck?.unchecked ? { recipientsUnchecked: true } : {}),
    // What this agent recently read from someone else (who, not what), and whether that is
    // why it is asking.
    ...(exposure ? { recentRead: { at: exposure.lastReadAt.toISOString(), sources: exposure.sources } } : {}),
    ...(readCheck ? { readCheck: true } : {}),
    ...(converted ? { converted } : {}),
  };
}

export function createAgentCallPipeline(deps: PipelineDeps): AgentCallPipeline & AgentRateGate {
  const { db, keyWrapper, clock, rateLimiter, recorder, executeTool } = deps;
  const rate = deps.rate ?? null;

  // Per-connection burst state: true once the CURRENT over-limit streak has been
  // summarised with one activity entry. A call allowed through the limiter ends
  // the streak, so a later burst records a fresh entry.
  const burstSummarised = new Map<string, boolean>();

  // Count one call against the connection's limit (the person's per-agent setting, or the
  // default when it has no grants row). Reading the grants needs no key.
  async function admitCall(connection: AgentConnection): Promise<boolean> {
    const grants = await getConnectionPermissions(db, connection.userId, connection.connectionId);
    const allowed = rateLimiter.allow(connection.connectionId, grants?.rateLimit);
    // Allowed through the limiter: the current over-limit streak (if any) is over.
    if (allowed) burstSummarised.set(connection.connectionId, false);
    return allowed;
  }

  // Whether this call is within the limit. A call on a request the MCP dispatch already
  // counted is not counted twice (the flag is spent, so a second call is).
  async function withinLimit(connection: AgentConnection): Promise<boolean> {
    const observed = requestObservation.getStore();
    if (observed?.rateCounted) {
      observed.rateCounted = false;
      return true;
    }
    return admitCall(connection);
  }

  // Record one activity entry FOR the call. Warthog writes it itself (`source:
  // "warthog"`); the recorder runs the payload through redaction before storing.
  async function record(
    connection: AgentConnection,
    call: AgentCall,
    outcome: string,
    result?: unknown,
    targetRecorder: ActivityRecorder = recorder,
    markTerminal = true,
    guardEvidence?: unknown,
  ): Promise<void> {
    // The call's own run (an approved hold), else the request's: get_context starts a run
    // while it runs, so its own entry joins it. When both name the same run, the request's is
    // read again: get_context may have changed its description while it ran.
    const current = requestObservation.getStore()?.run;
    const run = call.run && current?.id === call.run.id ? current : call.run ?? current;
    const recordIds = result === undefined ? [] : recordIdsOf(call.tool, result);
    await targetRecorder.record({
      userId: connection.userId,
      ...(run ? { runId: run.id } : {}),
      ...(recordIds.length > 0 ? { recordIds } : {}),
      kind: outcome === "attempted" ? "tool_attempt" : "tool_call",
      source: "warthog",
      agentId: connection.agentId,
      connectorId: call.connector ?? undefined,
      tool: call.tool,
      outcome,
      merchant: call.merchant,
      payload: { params: call.params, reason: call.reason, connectorAccountId: call.connectorAccountId ?? call.audit?.connectorAccountId,
        connectorAccountLabel: call.connectorAccountLabel ?? call.audit?.connectorAccountLabel,
        ...(call.connectorAccountSet ? { connectorAccountSet: call.connectorAccountSet } : {}),
        requestId: call.audit?.requestId, attemptId: call.audit?.attemptId, policyFingerprint: call.audit?.policyFingerprint, reportedRunId: requestObservation.getStore()?.reportedRunId, parentRequestId: requestObservation.getStore()?.requestId, client: requestObservation.getStore()?.client, decision: call.audit?.decision, approvalId: call.audit?.approvalId,
        durationMs: call.audit ? Math.max(0, clock.now().getTime() - call.audit.startedAt) : undefined,
        resultEvidence: result === undefined ? { outcome } : { ...observeResult(result).evidence, ...(guardEvidence ? { guard: guardEvidence } : {}) },
        ...(run ? { run } : {}),
        ...(call.via ? { via: call.via } : {}),
        ...(outcome === "executed" ? { reversal: calendarReversalFromResult(call.tool, result) } : {}),
      },
    });
    if (markTerminal && call.audit && outcome !== "attempted") call.audit.terminal = true;
  }

  // Resolve the person's unwrapped DEK (to encrypt the held call's args and the
  // approval detail). Read the wrapped DEK member-scoped by `userId` (the session's,
  // never a client value) and unwrap it through the KeyWrapper seam. Throws when the
  // person has no row — never fails silently.
  async function dataKeyFor(userId: string): Promise<Uint8Array> {
    const user = await getUserById(db, userId);
    if (!user) {
      throw new Error("handleAgentCall: no data key for this user");
    }
    return keyWrapper.unwrap(user.wrappedDek);
  }

  // For a held email: which recipients the person has never emailed, from their own Sent mail.
  // Runs before the approval's transaction, within a fixed budget; a failure or a slow check
  // never blocks the approval, the card just says it couldn't check.
  async function checkRecipients(call: AgentCall, connection: AgentConnection): Promise<{ newRecipients?: readonly string[]; uncheckedRecipients?: readonly string[]; unchecked?: boolean } | undefined> {
    const recipients = Array.isArray(call.recipients) ? call.recipients : typeof call.recipients === "string" ? [call.recipients] : [];
    if (!deps.recipientHistory || call.messageChannel !== "email" || recipients.length === 0) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const checked = await Promise.race([
        deps.recipientHistory(call, connection),
        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("recipient check timed out")), RECIPIENT_CHECK_BUDGET_MS); }),
      ]);
      return { newRecipients: checked.fresh, uncheckedRecipients: checked.unchecked };
    } catch {
      return { unchecked: true };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  // Check one executed connector result before the agent reads it (read-side protection),
  // recording the `agent.read_guard` metric. Core tools and a pipeline built without the
  // guard hand the result back unchanged.
  async function guardResult(call: AgentCall, result: unknown, connection: AgentConnection): Promise<{ result: unknown; evidence?: unknown }> {
    if (call.connector === null || !deps.resultGuard) return { result };
    // Checked at the person's level (docs/adr/read-side-protection.md, amendment 24 November
    // 2026): the one the call carries (set from their context in `decide`), else read now. An
    // approved hold carries none, so it is checked at the level they have when it runs.
    const checked = call.readLevel ? call : { ...call, readLevel: await getReadLevel(db, connection.userId) };
    const guarded = deps.resultGuard.review(checked, result) as ReturnType<ResultGuardSeam["review"]> & { exposure?: ReadSource; evidence: { level?: string } };
    // Opening the "recently read" window happens before the agent is handed the content.
    if (guarded.exposure && deps.readExposures) await deps.readExposures.record(connection, guarded.exposure);
    if (deps.recordMetric) {
      const dimensions: Record<string, unknown> = { outcome: guarded.evidence.outcome };
      if (/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(call.connector)) dimensions.connectorId = call.connector;
      // A metric is best-effort: it never changes what happened to the call.
      try {
        await deps.recordMetric({ name: READ_GUARD_METRIC, value: 1, dimensions });
      } catch { /* the call's own record and result stand */ }
    }
    // Mail ids carry the inbox they're in (`<handle>.<id>`), so a read or a reply by id goes back
    // to that inbox (docs/adr/several-accounts-per-agent.md). Done here, once, for every checked
    // mail view, whether or not the agent has more than one inbox.
    const shown = MAIL_CONNECTOR_IDS.has(call.connector) && call.connectorAccountId !== undefined
      ? tagMailIds(guarded.result, accountHandle(call.connectorAccountId), call.connectorAccountLabel) : guarded.result;
    // Activity shows the check only when it hid something, or ran at a level other than the default.
    return { result: shown, evidence: guarded.evidence.outcome === "shown" && guarded.evidence.level === undefined ? undefined : guarded.evidence };
  }

  // A mail search across inboxes (docs/adr/several-accounts-per-agent.md, decision 5). Each
  // inbox's call is checked by the policy with that inbox's own settings, and only the ones it
  // allows run: a search never waits for approval, so an inbox that asks first, isn't allowed or
  // needs reconnecting is left out and named. The rest run together; each result is checked by
  // the guard with its own account (its Gmail link, the Outlook own-mail check, the "recently
  // read" window), then merged. The call is ONE activity entry, with each inbox's outcome and
  // count, and counts once against the agent's request limit.
  async function searchAcross(connection: AgentConnection, context: AgentContext, call: AgentCall, fan: AccountFanOut): Promise<DecidedCall> {
    const now = clock.now();
    const reconnect = new Set(fan.needsReconnecting ?? []);
    const planned = fan.several.map((sub) => {
      const decision = evaluate(toPolicyCall(sub), toPolicyContext(connection, context, sub, now, rate));
      const skipped: InboxStatus | undefined = decision.decision === "deny" ? "not allowed"
        : decision.decision === "ask" || sub.requiresApproval ? "asks first"
        : reconnect.has(String(sub.connectorAccountId)) ? "needs reconnecting" : undefined;
      return { sub, decision, skipped };
    });
    const runnable = planned.filter((plan) => plan.skipped === undefined);
    if (call.audit) {
      call.audit.decision = (runnable[0] ?? planned[0])?.decision;
      call.audit.policyFingerprint = createHash("sha256").update(JSON.stringify({ grants: context.permissions, rules: context.rules })).digest("hex");
    }
    const outcomes = (inboxes: readonly InboxSearch[]): AccountOutcome[] => planned.map((plan, i) => ({
      id: String(plan.sub.connectorAccountId), label: String(plan.sub.connectorAccountLabel), outcome: inboxes[i]!.status,
      count: Array.isArray(inboxes[i]!.view?.messages) ? (inboxes[i]!.view!.messages as unknown[]).length : 0,
    }));
    const label = (plan: (typeof planned)[number]) => String(plan.sub.connectorAccountLabel);

    if (runnable.length === 0) {
      const inboxes = planned.map((plan) => ({ account: label(plan), status: plan.skipped! }));
      // Every inbox refused by the policy reads as the policy's own reason, as one inbox would.
      const denied = planned.every((plan) => plan.decision.decision === "deny");
      await record(connection, { ...call, connectorAccountSet: outcomes(inboxes) }, denied ? "denied" : "refused");
      return { result: { status: "refused", reason: denied ? planned[0]!.decision.reason : coverageOf(inboxes, fan.note) }, errorCategory: CATEGORY_DENIED };
    }

    if (call.audit) call.audit.attempted = true;
    // One inbox failing never fails the others.
    const ran = new Map(await Promise.all(runnable.map(async (plan) => {
      const shared = withPageShare(plan.sub, runnable.length);
      try {
        return [plan, { call: shared, result: await executeTool(shared, connection) }] as const;
      } catch {
        return [plan, { call: shared, result: undefined }] as const;
      }
    })));
    // Checked one inbox at a time, in account order, so the "recently read" window is written in
    // a fixed order.
    const inboxes: InboxSearch[] = [];
    const evidence: unknown[] = [];
    for (const plan of planned) {
      const done = ran.get(plan);
      if (!done) {
        inboxes.push({ account: label(plan), status: plan.skipped! });
        continue;
      }
      if (done.result === undefined || asToolRefusal(done.result) || observeResult(done.result).outcome !== "executed") {
        inboxes.push({ account: label(plan), status: "failed" });
        continue;
      }
      const guarded = await guardResult(done.call, done.result, connection);
      const view = guarded.result as Record<string, unknown> | null;
      if (!view || typeof view !== "object" || !Array.isArray(view.messages)) {
        inboxes.push({ account: label(plan), status: "failed" });
        continue;
      }
      evidence.push(guarded.evidence);
      inboxes.push({ account: label(plan), status: "searched", view });
    }
    // Room an inbox left on the page goes to the inboxes that filled their share and have more,
    // once, so one inbox with many results isn't cut short because another had none.
    const { asked, limits } = searchLimits(call);
    const fills = pageFills(inboxes, splitSearchSize(asked, runnable.length, limits), splitSearchSize(asked, 1, limits));
    const fetched = await Promise.all(fills.map(async (fill) => {
      const next = withNextPage(ran.get(planned[fill.index]!)!.call, fill);
      try {
        return { fill, call: next, result: await executeTool(next, connection) as unknown };
      } catch {
        return { fill, call: next, result: undefined as unknown };
      }
    }));
    for (const done of fetched) {
      if (done.result === undefined || asToolRefusal(done.result) || observeResult(done.result).outcome !== "executed") continue;
      const guarded = await guardResult(done.call, done.result, connection);
      const view = guarded.result as Record<string, unknown> | null;
      if (!view || typeof view !== "object" || !Array.isArray(view.messages)) continue;
      evidence.push(guarded.evidence);
      const inbox = inboxes[done.fill.index]!;
      inboxes[done.fill.index] = withFill(inbox, { account: inbox.account, status: "searched", view });
    }
    const recorded: AgentCall = { ...call, connectorAccountSet: outcomes(inboxes) };
    if (!inboxes.some((inbox) => inbox.status === "searched")) {
      await record(connection, recorded, "failed");
      return { result: { status: "failed", reason: coverageOf(inboxes, fan.note) }, errorCategory: CATEGORY_TOOL_ERROR };
    }
    const merged = mergeMailSearch(inboxes, { note: fan.note });
    await record(connection, recorded, "executed", merged, recorder, true, combinedGuard(evidence));
    return { result: { status: "executed", result: merged } };
  }

  // Record the two request metrics for one handled call (task E17-S03): a count increment
  // (value 1) and a latency reading (elapsed ms, finite and ≥ 0), BOTH tagged with the
  // outcome and, on a failure, the short error-category label. A pipeline built without the
  // seam records nothing. The dimensions are the allowlisted, non-personal set only
  // ({outcome, errorCategory}) — NEVER tool params, identity values, merchant, recipients,
  // reason or message content.
  async function emitRequestMetrics(
    startedAt: number,
    outcome: string,
    errorCategory: string | undefined,
    call?: AgentCall, connection?: AgentConnection,
  ): Promise<void> {
    if (!deps.recordMetric) return;
    // Elapsed wall-clock milliseconds read through the clock seam (never Date.now()). A
    // frozen clock yields 0; the guard keeps it non-negative against a clock that steps back.
    const elapsed = clock.now().getTime() - startedAt;
    const latency = elapsed >= 0 ? elapsed : 0;
    const dimensions: Record<string, unknown> = { outcome };
    if (call?.connector && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(call.connector)) dimensions.connectorId = call.connector;
    if (connection?.platform && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(connection.platform)) dimensions.platform = connection.platform;
    if (errorCategory !== undefined) dimensions.errorCategory = errorCategory;
    await deps.recordMetric({ name: REQUEST_COUNT_METRIC, value: 1, dimensions });
    await deps.recordMetric({ name: REQUEST_LATENCY_METRIC, value: latency, dimensions });
  }

  // Refuse an over-limit call: the first refusal of a streak is recorded, the rest of the
  // streak is not.
  async function refuseRateLimited(connection: AgentConnection, call: AgentCall): Promise<DecidedCall> {
    if (!burstSummarised.get(connection.connectionId)) {
      await record(connection, call, "rate_limited");
      burstSummarised.set(connection.connectionId, true);
    }
    return { result: { status: "refused", reason: RATE_LIMITED_REASON }, errorCategory: CATEGORY_RATE_LIMITED };
  }

  // The gatekeeping decision for one agent call (design §6.1), returning the public result
  // plus — on a refusal — the short error-category label the request metrics carry. Every
  // side effect (activity entries, held request, approval, the notifier) is exactly as
  // before; only the return shape is enriched so the caller can tag the metrics.
  async function decide(connection: AgentConnection, call: AgentCall): Promise<DecidedCall> {
    // Every call that reaches the pipeline counts on the agent card: one more request
    // and a fresh last-active time, in one atomic update (member-scoped by the
    // connection's own user id; nothing to count for an id that names no agent).
    await countAgentRequest(db, { userId: connection.userId, id: connection.agentId }, clock);

    // Gate 1 — a disconnected or revoked connection: refuse and record, never
    // execute. (The connection's identity is the session's; no body value.)
    if (!connection.active) {
      const reason = "This agent is not connected.";
      await record(connection, call, "refused");
      return { result: { status: "refused", reason }, errorCategory: CATEGORY_DISCONNECTED };
    }

    // Gate 2 — the per-connection rate limit, before anything unwraps the person's key
    // or loads their policy context. A burst over the limit is refused and recorded as
    // ONE summarising entry for the streak, not one per call.
    if (!(await withinLimit(connection))) return refuseRateLimited(connection, call);

    // The member-scoped policy context (binds the ids as parameters).
    // A card request also loads its household + currency context (design §8 step 4).
    const context = await loadAgentContext(connection, { db, keyWrapper, clock }, cardRequestOf(call));
    // The person's "what agents see" level, on the call before it is bound (a search across
    // inboxes copies it to each inbox's call), replacing anything the call came with.
    call = { ...call, readLevel: context.readLevel };
    if(call.request === "high_tier" && !(await highTierRequestAllowed(db,connection.userId,context.permissions,call.field))) {
      await record(connection,call,"denied");
      return {result:{status:"refused",reason:"This agent cannot request that vault field."},errorCategory:CATEGORY_DENIED};
    }

    // The account the call uses, bound before the policy so the policy checks that account's
    // own settings. A service the agent wasn't given is left to the policy, which denies it.
    if (deps.bindAccount && call.connector !== null && context.permissions.grantedConnectors.includes(call.connector)) {
      const bound = await deps.bindAccount(call, connection, context.permissions);
      if ("refused" in bound) {
        await record(connection, call, "refused");
        return { result: { status: "refused", reason: bound.refused }, errorCategory: CATEGORY_DENIED };
      }
      if ("several" in bound) return searchAcross(connection, context, call, bound);
      call = bound;
      if (call.audit) { call.audit.connectorAccountId = call.connectorAccountId; call.audit.connectorAccountLabel = call.connectorAccountLabel; }
    }

    // Gates 3 & 4 — the permission check and the policy engine, in design §8 order.
    const decision = evaluate(
      toPolicyCall(call),
      toPolicyContext(connection, context, call, clock.now(), rate),
    );

    if (call.audit) {
      call.audit.decision = decision;
      call.audit.policyFingerprint = createHash("sha256").update(JSON.stringify({ grants: context.permissions, rules: context.rules })).digest("hex");
    }

    // DENY — refuse and record, never execute.
    if (decision.decision === "deny") {
      await record(connection, call, "denied");
      return { result: { status: "refused", reason: decision.reason }, errorCategory: CATEGORY_DENIED };
    }

    // The "recently read" window (docs/adr/read-side-protection.md): only for a call that could
    // change or send something, so plain reads pay nothing.
    const exposure = deps.readExposures && (call.makesChange || call.requiresApproval || call.request)
      ? await deps.readExposures.active(connection) : null;
    // An agent the person lets act alone is asked first, after reading someone else's content,
    // before it sends an email to an address the person has never emailed, sends an invitation
    // with guests, or writes through a messaging service. Drafts never are; never-allow rules and
    // denials (above) still win; an ask is still an ask.
    let recipientCheck: Awaited<ReturnType<typeof checkRecipients>>;
    let readCheck = false;
    if (decision.decision === "allow" && !call.requiresApproval && exposure && call.outbound && !call.tool.endsWith("__draft")) {
      if (call.messageChannel === "email") {
        recipientCheck = await checkRecipients(call, connection);
        readCheck = !recipientCheck || recipientCheck.unchecked === true
          || (recipientCheck.newRecipients?.length ?? 0) > 0 || (recipientCheck.uncheckedRecipients?.length ?? 0) > 0;
      } else {
        readCheck = true;
      }
    }

    // ASK — the person is needed. Warthog HOLDS the call: it parks the exact
    // agent call (its args DEK-encrypted) behind a fresh PENDING approval, records
    // one activity entry for the held call, and tells the agent `pending_approval`
    // WITHOUT executing the tool. The person decides it from their inbox; on
    // approval Warthog runs the held call exactly once.
    if (decision.decision === "ask" || call.requiresApproval || readCheck) {
      const dek = await dataKeyFor(connection.userId);
      if (recipientCheck === undefined) recipientCheck = await checkRecipients(call, connection);
      if (readCheck && call.audit) call.audit.decision = { decision: "ask", reason: RECENT_READ_REASON };
      // The pending approval and the held call it guards are written together: a
      // failure part-way never leaves an approval in the inbox with nothing behind it.
      const approval = await withTransaction(db, async (tx) => {
        // The approval waits for the connection OWNER's configured expiry (default 15
        // minutes; 2 minutes to 24 hours). Read only here, when a call is actually held,
        // so allowed and denied calls pay no extra query.
        const expiryMinutes = await getApprovalExpiryMinutes(tx, connection.userId);
        const created = await createApproval(
          tx,
          {
            userId: connection.userId,
            agentId: connection.agentId,
            expiryMinutes,
            // The same rate the engine checked, so the approval's converted amount and
            // the release's ledger amount match it.
            detail: toApprovalDetail(call,
              call.requiresApproval && decision.decision === "allow" ? {reason:"Provider-hosted tools require approval because their effects are not verified by Warthog."}
                : readCheck ? { reason: RECENT_READ_REASON } : decision,
              context, effectiveRate(context, rate), recipientCheck, exposure, readCheck),
          },
          dek,
          clock,
        );
        if (call.audit) call.audit.approvalId = created.id;
        await createHeldRequest(
          tx,
          {
            userId: connection.userId,
            agentId: connection.agentId,
            approvalId: created.id,
            args: { ...call },
          },
          dek,
          clock,
        );
        await record(connection, call, "pending_approval", undefined, recorder.forTransaction?.(tx, async () => dek) ?? recorder, false);
        return created;
      });
      if (call.audit) call.audit.terminal = true;
      // Trigger the approval notifier on creation (E12-S07): a push to every
      // registered device within seconds, plus a scheduled fallback anchored to the
      // approval's own createdAt. A push failure does not derail this — the notifier
      // itself schedules the fallback and resolves — so creation still succeeds.
      if (deps.notifyApprovalCreated) {
        await deps.notifyApprovalCreated({
          userId: connection.userId,
          approvalId: approval.id,
          createdAt: approval.createdAt,
          dek,
        });
      }
      return { result: { status: "pending_approval", approval_id: approval.id, expires_at: approval.expiresAt } };
    }

    // ALLOW — execute the tool, then record the activity entry BEFORE the result
    // is returned to the agent. A tool body that refuses (e.g. the connection lacks
    // the permission it checks) did nothing: it is recorded and returned as refused,
    // with the body's own plain reason — never as executed.
    if (call.makesChange) await record(connection, call, "attempted");
    if (call.audit) call.audit.attempted = true;
    const result = await executeTool(call, connection);
    const refusal = asToolRefusal(result);
    if (refusal) {
      await record(connection, call, "refused");
      return { result: refusal, errorCategory: CATEGORY_TOOL_REFUSED };
    }
    const observed = observeResult(result);
    // The evidence describes the service's own reply; the agent reads the checked one.
    const guarded = observed.outcome === "executed" ? await guardResult(call, result, connection) : { result };
    await record(connection, call, observed.outcome, result, recorder, true, guarded.evidence);
    if (observed.outcome === "failed" || observed.outcome === "unknown") {
      const held = call.reportsHeldOutcome ? heldReason(result) : undefined;
      const reason = held ?? (call.makesChange ? "The service did not confirm success. Check the activity record before retrying a change." : readFailed(observed.evidence.status));
      return { result: { status: observed.outcome, reason }, errorCategory: CATEGORY_TOOL_ERROR };
    }
    return { result: { status: "executed", result: guarded.result } };
  }

  // Handle one agent call through `gate` (the full decision, or an over-limit refusal).
  async function handle(
    connection: AgentConnection,
    call: AgentCall,
    gate: (connection: AgentConnection, call: AgentCall) => Promise<DecidedCall>,
  ): Promise<AgentCallResult> {
    // The pipeline is the one place that sees every agent call, its outcome and its
    // timing, so it measures the request-count and request-latency metrics here (task
    // E17-S03). Start the timer before the gates run.
    const startedAt = clock.now().getTime();
    const observed = requestObservation.getStore();
    call = { ...call, run: call.run ?? observed?.run, via: call.via ?? observed?.via, audit: { requestId: observed?.requestId ?? randomUUID(), attemptId: randomUUID(), startedAt } };
    let decided: DecidedCall;
    try {
      decided = await gate(connection, call);
    } catch (err) {
      // The tool executor (or a downstream step) threw: measure the operational failure
      // first so error rates capture it, then let the error propagate — the pipeline
      // never swallows a tool failure.
      if (!call.audit?.terminal) {
        await record(connection, call, call.audit?.attempted && call.makesChange ? "unknown" : "failed");
      }
      await emitRequestMetrics(startedAt, EXECUTOR_FAILURE_OUTCOME, CATEGORY_TOOL_ERROR, call, connection);
      throw err;
    }
    await emitRequestMetrics(startedAt, decided.result.status, decided.errorCategory, call, connection);
    return decided.result;
  }

  return {
    handleAgentCall: (connection: AgentConnection, call: AgentCall): Promise<AgentCallResult> =>
      handle(connection, call, decide),

    admitCall,

    // An over-limit call counts on the agent card like every call that reaches the
    // pipeline, then joins the burst's summary.
    refuseOverLimit: (connection: AgentConnection, call: AgentCall): Promise<AgentCallResult> =>
      handle(connection, call, async (conn, refused) => {
        await countAgentRequest(db, { userId: conn.userId, id: conn.agentId }, clock);
        return refuseRateLimited(conn, refused);
      }),

    // Run the held call behind an APPROVED approval exactly once (design §6.2;
    // reached by the inbox approve action or `check_approval`). `userId` is the
    // OWNING person — taken by the trusted caller from its session / the resolved
    // agent connection, NEVER a client value — and every read/write below is
    // member-scoped by it. A hold that is still pending, denied or expired, a RELEASE
    // (collected with collect_release, never run), or one whose agent has been
    // disconnected is REFUSED and the held tool is not run (never a silent failure).
    // The call runs under its agent's REAL connection (re-resolved from the agents
    // row: its connection id is what tool permissions are keyed by), and its outcome
    // is stored so a later ask — the agent's check_approval after an inbox approval —
    // gets the result back, not "already run".
    async executeApprovedHold(userId: string, approvalId: string): Promise<ApprovedHoldResult> {
      const dek = await dataKeyFor(userId);

      // The approval must exist FOR THIS PERSON (member-scoped: another person's id
      // finds no approval). Only an `approved` one proceeds; pending / denied /
      // expired is refused with the tool left un-run.
      const approval = await getApproval(db, userId, approvalId, dek);
      if (!approval) {
        return { status: "refused", reason: "There's no approval to run for you." };
      }
      if (approval.status !== "approved") {
        return { status: "refused", reason: "This request hasn't been approved." };
      }

      // The exact agent call Warthog parked behind the approval (member-scoped).
      const held = await getByApproval(db, userId, approvalId, dek);
      if (!held) {
        return { status: "refused", reason: "This approval has no held request to run." };
      }

      // Already run: hand back what it came to (or "still running" mid-run).
      if (held.status === "executed") {
        if (held.outcome) return held.outcome;
        if (held.executedAt && clock.now().getTime() - held.executedAt.getTime() > 5 * 60_000) {
          return { status: "unknown", reason: "No completion was recorded for this attempt. Check Activity and the service before submitting a new request; this hold will not be replayed." };
        }
        return { status: "in_progress" };
      }

      // A release is handed over by the person's device and collected by the agent;
      // it is never run as a tool, and its hold is never burned.
      const call = held.args as unknown as AgentCall;
      if (isReleaseRequest(call.request)) {
        return { status: "refused", reason: HOLD_IS_RELEASE };
      }

      // Re-resolve the requesting agent (member-scoped): a disconnected or missing
      // agent's approved hold is refused and left unclaimed — never run on a made-up
      // connection.
      const agent = await getAgentById(db, userId, held.agentId);
      if (!agent || agent.status !== "connected") {
        return { status: "refused", reason: HOLD_NOT_CONNECTED };
      }

      // Claim the hold EXACTLY ONCE before running it: markExecuted is a single-shot
      // compare-and-swap, so of two concurrent runs only one claims it; the other
      // hands back the stored outcome (or "still running"). Any other failure
      // propagates — it is never mistaken for "already run".
      let ran: StoredHeldRequest;
      try {
        ran = await markExecuted(db, { userId, id: held.id }, dek, clock);
      } catch (error) {
        if (!(error instanceof HeldRequestAlreadyExecutedError)) throw error;
        const current = await getByApproval(db, userId, approvalId, dek);
        return current?.outcome ?? { status: "in_progress" };
      }

      // Run the held tool under the agent's REAL connection, then record ONE Warthog
      // outcome entry (execute BEFORE record — Warthog writes the record itself,
      // redacted) and keep the outcome for later asks. A tool body's own refusal is
      // recorded and returned as refused, never as executed.
      const connection: AgentConnection = {
        userId: agent.userId,
        connectionId: agent.connectionId,
        agentId: agent.id,
        active: true,
      };
      // The level the hold was made at is dropped: the result is checked at the person's level now.
      const approvedCall: AgentCall = { ...call, readLevel: undefined, audit: { requestId: call.audit?.requestId ?? randomUUID(), attemptId: randomUUID(), startedAt: clock.now().getTime(), approvalId } };
      async function finish(outcome: HeldOutcome, result?: unknown, guardEvidence?: unknown) {
        await withTransaction(db, async tx => {
          await record(connection, approvedCall, outcome.status, result, recorder.forTransaction?.(tx, async () => dek) ?? recorder, false, guardEvidence);
          await recordOutcome(tx, { userId, id: ran.id, outcome }, dek);
        });
        approvedCall.audit!.terminal = true;
      }
      let observedResult: unknown;
      let guardEvidence: unknown;
      let outcome: HeldOutcome;
      try {
        const current = await loadAgentContext(connection, { db, keyWrapper, clock }, cardRequestOf(call));
        const policy = evaluate(toPolicyCall(call), toPolicyContext(connection, current, call, clock.now(), rate));
        approvedCall.audit!.decision = policy;
        approvedCall.audit!.policyFingerprint = createHash("sha256").update(JSON.stringify({ grants: current.permissions, rules: current.rules })).digest("hex");
        if (policy.decision === "deny") {
          outcome = { status: "refused", reason: policy.reason };
        } else {
          // Approval satisfies an ask, never a current denial. The tool also checks
          // its current resource grant and the originally approved service account.
          approvedCall.audit!.decision = policy;
          await record(connection, approvedCall, "attempted");
          approvedCall.audit!.attempted = true;
          const result = await executeTool(approvedCall, connection);
          observedResult = result;
          const refusal = asToolRefusal(result);
          const observed = observeResult(result);
          if (refusal) {
            outcome = refusal;
          } else if (observed.outcome === "failed" || observed.outcome === "unknown") {
            outcome = { status: observed.outcome, reason: HOLD_FAILED };
          } else {
            // The stored outcome (what check_approval and the inbox hand back) is the
            // checked result; the evidence still describes the service's own reply.
            const guarded = await guardResult(approvedCall, result, connection);
            guardEvidence = guarded.evidence;
            outcome = { status: "executed", result: guarded.result };
          }
        }
      } catch (error) {
        // Keep the failure so a later ask is told the request could not be completed
        // (never "already run"), then let the error propagate — never swallowed.
        const status = approvedCall.audit?.attempted ? "unknown" : "failed";
        await finish({ status, reason: HOLD_FAILED });
        throw error;
      }
      await finish(outcome, observedResult, guardEvidence);
      return outcome;
    },
  };
}

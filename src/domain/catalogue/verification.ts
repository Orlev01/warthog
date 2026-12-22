/** Dated acceptance evidence, deliberately separate from setup availability.
 * Local transport tests do not establish a live provider's current behavior. */
const locallyTested = new Set([
  "google-gmail", "google-calendar", "google-drive",
  "microsoft-outlook-mail", "microsoft-outlook-calendar", "microsoft-onedrive",
  "shop",
]);
// Shop needs no sign-in, so its live record has no identity, refresh or revoke to observe
// (docs/audit/shop-connector-acceptance-2026-12-02.md).
const shopLive = {
  testedAt: "2026-12-02",
  client: "Warthog MCP dispatch",
  operations: ["connect", "tools/list", "search_catalog", "lookup_catalog"],
  connect: "observed", identity: "not_applicable", read: "observed",
  writeApproval: "observed", error: "unverified", refresh: "not_applicable",
  reconnect: "unverified", revoke: "not_applicable",
};
// AwardTool: a signed-in connect through Warthog's runtime, discovery, a read and a held change
// (docs/audit/awardtool-connector-acceptance-2026-12-22.md). Its revoke needs a client secret,
// which a public client hasn't got.
const awardtoolLive = {
  testedAt: "2026-12-22",
  client: "Warthog MCP dispatch",
  operations: ["connect", "tools/list", "search_award_flights", "search_award_routes"],
  connect: "observed", identity: "unverified", read: "observed",
  writeApproval: "observed", error: "unverified", refresh: "unverified",
  reconnect: "unverified", revoke: "unverified",
};
export function connectorVerification(id: string) {
  const gmail = id === "google-gmail";
  const shop = id === "shop";
  const awardtool = id === "awardtool";
  return {
    local: locallyTested.has(id) ? "protocol_tested" as const : "configured" as const,
    live: gmail ? {
      testedAt: "2026-11-12",
      client: "Claude",
      operations: ["context", "search", "read"],
      connect: "observed", identity: "unverified", read: "observed",
      writeApproval: "unverified", error: "unverified", refresh: "unverified",
      reconnect: "unverified", revoke: "unverified",
    } : shop ? shopLive : awardtool ? awardtoolLive : null,
    label: gmail ? "Live search/read verified 12 Nov 2026 · sending not verified"
      : shop ? "Live search verified 2 Dec 2026 · buying not verified"
      : awardtool ? "Live search verified 22 Dec 2026 · refresh not verified"
      : locallyTested.has(id) ? "Protocol tested locally · live verification not recorded"
      : "Configured integration · live verification not recorded",
  };
}

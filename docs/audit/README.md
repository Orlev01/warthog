# Warthog comprehensive engineering audit

**AwardTool connector, 22 December:** main `dd60244` runs as `warthog--r50946631940a1`. PR #86 adds
AwardTool (award flights with points) as a signed-in provider-hosted service any agent reaches through
Warthog. Flight search, seat maps, the person's plan and help follow the reading setting; the route
search, a route's flights and live checks ask each time, because AwardTool doesn't mark them read-only.
Source/main CI passed, and a live acceptance with the founder's sign-in passed before merge. Production
probes passed 104/104 before and 105/105 after. No migration or configuration change. The base is
unchanged; the scan has no non-OS findings, and its differences are advisory data against unchanged
packages. See the [release record](awardtool-release-2026-12-22.md).

**Vault details, 11 December:** main `fa5a6f9` runs as `warthog--r48714706947a1`. PR #85 makes
About you's everyday details far fuller (date of birth, sex, sizes and more), turns protected details
into one document per type with its issuer and printed fields, adds device-sealed document scans, and
removes the moving date everywhere. Source/main CI passed. Production probes passed 100/100 before and
104/104 after. Migration 0129 (100) drops the moving-date columns, so a rollback means fixing forward.
The base is unchanged; the scan has no non-OS findings, and newly reports a glibc setuid-only
advisory with no setuid programs in the image. See the [release record](vault-details-release-2026-12-11.md).

**fast-xml-parser security fix, 7 December:** main `5859366` runs as `warthog--r47719388485a1`.
PR #84 bumps `fast-xml-parser` to 5.12.1 (lockfile only) for CVE-2026-141469, the medium-severity
XML-validator denial of service reported since the Shop connector release. Source/main CI passed.
Production probes passed 100/100 before and after. No migrations (99); the scan has no non-OS
findings, and its OS differences are database re-ratings only. See the
[release record](fast-xml-parser-release-2026-12-07.md).

**Ask for more detail, 2 December:** main `030031c` runs as `warthog--r46826264693a1`. PR #82
gives agents a `next` after the person asks for more detail on a held request (make the request again
with their changes as a new hold, or answer their question), points the house rule to it, makes the
Inbox say the agent sees the question when it next checks with Warthog, and counts the person in an
invite's guest line. Source/main CI passed. Production probes passed 100/100 before and after. No
migrations (99); the scan was unchanged. See the [release record](approval-more-detail-release-2026-12-02.md).

**Shop connector, 2 December:** main `6c82395` runs as `warthog--r46822455039a1`. PR #83 adds
Shop (find and buy from Shopify stores, no sign-in), points Shopify at its store-admin server, and
applies the card-data guard to every provider-hosted tool. Source/main CI passed. Production probes
passed 99/99 before and 100/100 after. No migrations (99). The scan newly reports `fast-xml-parser`
CVE-2026-141469 (MEDIUM), which was already present before this release; a lockfile bump is the
follow-up. The production smoke test is pending until Shop is connected. See the
[release record](shop-connector-release-2026-12-02.md).

**Claude Code loopback redirect, 1 December:** main `78178a1` runs as `warthog--r46592867318a1`.
PR #80 lets a loopback redirect URI name any port (RFC 8252 §7.3), so Claude Code (CIMD, portless
`http://localhost/callback`) can connect instead of getting "We can't connect this agent".
Source/main CI passed and the full suite passed 7202/7202. Production probes passed 96/96 before and
99/99 after, including the new Claude Code checks. The scan was unchanged. No migrations (99). See
the [release record](loopback-redirect-release-2026-12-01.md).

**PWA browser acceptance, 1 December:** main `b02f029` runs as `warthog--r46571415957a1`.
473 browser checks found one WebKit drawer focus issue, fixed in PR #79. Source/main CI passed;
production probes passed 96/96 before and after, plus 14/14 PWA checks. Physical-phone acceptance
remains open. No migrations (99). See the [release record](pwa-focus-release-2026-12-01.md) and
[browser acceptance report](pwa-device-acceptance-2026-12-01.md).

**PWA polish, 30 November:** main `65663e5` runs as `warthog--r46326126823a1`. PR #78 improves
installation/push setup, sign-in return paths, session-expiry recovery, Inbox foreground/reconnect
refresh and mobile dialog/editor behaviour. Source/main CI passed, public probes passed 96/96 before
and after, and 14/14 additional production PWA checks passed. Physical phone acceptance remains open.
No migrations (99). See the [release record](pwa-polish-release-2026-11-30.md) and
[finding-by-finding audit](pwa-polish-2026-11-28.md).

**Approval continuation, 27 November:** main `f7d3780` runs as `warthog--r45961446024a1`.
- PR #76: an agent waits for an approval in the same reply, calling check_approval again while it says
  pending, and carries on with the result;
- PR #77: a client with MCP Tasks, such as Claude, gets a task it can follow after its reply has ended.

No migrations (99). See the [release record](approval-continuation-release-2026-11-27.md).

**Using Warthog v3, 27 November:** main `acc9504` runs as `warthog--r45953930855a1`. PR #75 adds
two lines to the house skill:
- an agent whose app has an old copy of Warthog's tools asks the person to refresh it;
- agents use the person's services through Warthog, not their app's own integrations.

No migrations (99). See the [release record](stale-tool-list-release-2026-11-27.md).

**Skills cards, 27 November:** main `6f5ddb7` runs as `warthog--r45914516521a1`. PR #74:
- Warthog's skills are cards that open the same editor as the person's own skills;
- the library's filter is now Show, with Yours and Warthog's added.

No migrations (99). See the [release record](skills-cards-release-2026-11-27.md).

**Agents save skills, 26 November:** main `ac31577` runs as `warthog--r45783723441a1`. PR #73 adds
`save_skill`:
- a skill an agent saves stays off until the person checks it;
- once checked, an agent's changes wait as suggestions;
- each agent has a "Let it save skills" switch.

Migration 0128 (99). See the [release record](agent-saved-skills-release-2026-11-26.md).

**Bills follow-up, 25 November:** main `50be4ca` runs as `warthog--r45548430007a1`. PR #72:
- every bill has Next payment;
- a bank account's debit card matches Paid with;
- a total names the bill that makes up most of it.

No migrations (98). See the [release record](bills-next-payment-release-2026-11-25.md).

**The Bills tab, 25 November:** main `27ff35f` runs as `warthog--r45537740803a1`. PR #71 adds a
Bills tab that shows every recurring payment. Each shows when it's next due (estimated on its
cycle) and the card or account it comes out of. Bills can be grouped by date or by account, and the
same monthly figure is used everywhere. No migrations (98). See the
[release record](bills-release-2026-11-25.md).

**Seeing which agent is doing what, 25 November:** main `18dac62` runs as `warthog--r45524200877a1`.
- **PR #68:** apps on the person's computer read "App on your computer"; the app an agent reported
  shows beside its platform (measured client names only); agents can be renamed.
- **PR #70:** Agents › Now lists every agent's conversations from the last day by provider, and an
  agent can update its conversation's description.
- **Migration:** 0127 (98 in total).

See the [release record](agent-visibility-release-2026-11-25.md).

**Editable Warthog skills, 25 November:** main `7bf4df6` runs as `warthog--r45519995876a1`. PR #69:
- **Ownership:** Warthog's own skills are editable by the person, with fixed rules and generated parts.
- **Defaults:** 14 default skills, among them 4 opt-in packs.
- **Migration:** 0126 (97 in total).

See the [release record](editable-skills-release-2026-11-25.md).

**Service emails, not marketing, 25 November:** main `e43fac0` runs as `warthog--r45513459399a1`.
PR #67:
- the Life admin skill reads service emails, not marketing, and leaves out Gmail's Promotions tab;
- banking searches subjects;
- bank records without a last 4 match on provider + name.

No migrations (96). See the [release record](service-emails-release-2026-11-25.md).

**Dogfood fixes, 25 November:** main `8771b03` runs as `warthog--r45509554516a1`. Two PRs:
- **#65:** `create_task` takes "me" or an agent's name; the tax search goes by sender; Outlook search
  guidance; category counts; a slimmer `log_activity` reply.
- **#66:** the Outlook calendar list reads a date window and returns a compact view.

No migrations (96). See the [release record](profile-dogfood-release-2026-11-25.md).

**Build your profile link fix, 24 November:** main `d5b5b2a` runs as `warthog--r45368148441a1`. PR
#64 makes Home's "Build your profile" row always land somewhere: Home's block while the step is to
do (in every state), and a permanent "Build your whole profile" panel first on Life admin's Add tab
once it's done; the block outlines itself where a link lands. No migrations (96). See the
[release record](profile-build-link-release-2026-11-24.md).

**Outlook search paging, 24 November:** main `4351664` runs as `warthog--r45344965311a1`. PR #63
makes Outlook search search: words that weren't wholly quoted used to return the newest emails as if
they all matched. A search now pages with Graph's `$skiptoken`, across several inboxes too, and the
combinations Graph refuses are refused up front with what works instead. A failed read no longer
talks about retrying a change. No migrations (96). See the
[release record](outlook-search-release-2026-11-24.md).

**Build your profile, 24 November:** main `01d045b` runs as `warthog--r45334002203a1`. PRs #61
and #62 replace "Add your details" with "Build your profile": the person copies one prompt into their
own agent, which goes through their email, calendar and files through Warthog, fills in Life admin
and suggests About you details, all for them to check (About you suggestions stay invisible to agents
until added). Memories and tasks refuse what Warthog never keeps. Migration 0125 (96). See the
[release record](profile-build-release-2026-11-24.md).

**Card-number false alarms, 24 November:** main `0a912ec` runs as `warthog--r45321866247a1`. PR #60
stops treating policy and account numbers as card numbers. A QBE policy number had been shown as a
card at Standard and cut to its last four in Life admin. Real card numbers are still hidden. No
migrations (95). See the [release record](card-number-false-alarms-release-2026-11-24.md).

**MCP spec hygiene, 24 November:** main `32a8e6e` runs as `warthog--r45318664835a1`. PR #59 moves
the `/mcp` tests onto the 2026-07-28 protocol production traffic uses (keeping deliberate 2025-era
cases). The token endpoint now refuses a mismatched RFC 8707 `resource` with `invalid_target`. The
RFC 9728 document is also served at `/.well-known/oauth-protected-resource/mcp`. No migrations
(95). See the [release record](mcp-spec-hygiene-release-2026-11-24.md).

**What agents see, 24 November:** main `460ae18` runs as `warthog--r45314256670a1`. PR #58 lets
each person choose what agents see in their email and files: Private, Standard (default) or
Everything. It fills a search's page across inboxes, covers up to 10 inboxes, always offers
`find_tools`/`call_tool` for apps with an older tool list, and stops masking a long account number
as a sign-in code. Migration 0124 (95). See the [release record](read-levels-release-2026-11-24.md).

**Card billing addresses and Life admin's Add tab, 24 November:** main `49a0af8` runs as
`warthog--r45311099130a1`. PR #56 lets a card have its own billing address, kept with the card and
never an everyday detail (an agent gets it only in an approved card release); saved cards show and
change it, the Inbox "Add a card" link comes back to the request, and approving a release with a
passkey works for a vault set up on a device. PR #57 moves Fill in the rest and Add something
yourself from Records to a new Add tab. Migration 0123 (94). See the
[release record](card-billing-release-2026-11-24.md).

**Several accounts per agent and Life admin's four tabs, 24 November:** main `873ab68` runs as
`warthog--r45300201976a1`. PR #55 lets one agent use several accounts of a service, each with its
own settings: a mail search covers every inbox the agent may read, ids carry their inbox, and
disconnecting one account leaves the others granted. PR #52 gives Life admin one row of tabs
(Records, Upcoming, History, Tasks), removes the moving checklist, adds account details and plain
reminders. Migrations 0121 and 0122 (93). See the
[release record](several-accounts-release-2026-11-24.md).

**UI/UX phase 0, 24 November:** main `8cacbd5` runs as `warthog--r45274398968a1`. PR #54 fixes
the member-app audit's three critical issues. Held requests for Warthog's own tools now say what
they would add or change. A released card or passport request ends and moves to History, and its
countdown stays live. Unsaved edits on an agent's page or on Household are no longer thrown away
silently: a new shared confirmation dialog asks first. It also restores the sidebar's active tint
bar, updates the manifest colour and makes reduced motion stop loops. No migrations (still 91). See
the [release record](uiux-phase0-release-2026-11-24.md).

**Member-app UI/UX audit and redesign proposal, 23 November (no code changed):** seven specialist
reviewers (usability, information architecture, visual, interaction, design system, responsive,
accessibility) plus a code-rules pass, over 381 captures of three seeded accounts with axe-core and
density metrics. 178 findings consolidate into 55 issues (3 critical, 17 high). The audit also has
a reorganised navigation with a phone bottom bar, page-by-page redesigns, a refined design system,
wireframes and a phased roadmap, plus an evaluation of external UI/UX skills. See the
[audit](uiux-audit-2026-11-23/README.md).

**Life admin display fixes, 23 November:** main `8ed9c61` runs as `warthog--r45143920020a1`. PR #51
shows a change of link in To check, gives agents a past trip as finished (one shared
`recordPhases`), and drops stray "Type/Source → removed" lines. See the
[release record](life-admin-display-release-2026-11-23.md).

**Life admin: receipts and subscriptions belong to what they were for, and what you pay a month,
23 November:** main `d57f625` runs as `warthog--r45136369712a1`. After agents filled Life admin from
real inboxes, the founder asked whether to file by document type instead. Records stay filed by what
they're about (the reasoning is in the [ADR](../adr/life-admin-profile.md)). PR #49 adds two
refinements from the data: receipts, subscriptions and memberships can belong to any thing, and the
Records tab says what the active recurring records cost a month. No migrations (still 91). See the
[release record](life-admin-links-costs-release-2026-11-23.md).

**The front door covers every feature shipped since launch, 23 November:** main `fd4f7b4` runs as
`warthog--r45133098951a1`. PR #50 gives warthog.com.au a section or card for each feature added
since launch: the services you can connect, what agents read and Undo, spending with cards and
budgets, tasks and export, life admin with an example of the Records list, and the phone app. No
migrations (still 91). See the [release record](front-door-features-release-2026-11-23.md).

**Rate limit before any key, addresses purged on deletion, and a readable Life admin, 23 November:**
main `fadcc53` runs as `warthog--r45127308436a1`. PR #47 fixes the review's last two Highs: the MCP
rate limit now comes before any key unwrap, DEKs are cached for 5 minutes, and the purge plus an
hourly sweep remove email addresses from the sign-in code and invite tables (migration 0120 makes
91). PR #48 gives Life admin a Records tab that shows what's active first, filtered by category and
status, files records from agents with an older copy of the tools as the kind they meant, and makes
an accepted change move a record's kind. See the
[release record](security-and-records-release-2026-11-23.md).

**Security and privacy answers on the front door, 23 November:** main `e8261f3` runs as
`warthog--r45124440998a1`. PR #46 adds twelve Security and privacy questions to the landing FAQ, and
a "We never sell your information" section to the privacy policy (the founder: "We never sell any
data"). No migrations; still 90. See the [release record](security-faq-release-2026-11-23.md).

**Services on for new agents, 23 November:** main `742d881` runs as `warthog--r45121816498a1`.
PR #43 adds "On for new agents" to each account under Connectors › Your services, so every agent
connected afterwards starts with that service ticked and set to that account. It also keeps reads on
and changes "ask me first" when an agent's first service is granted on its page. Migration 0119 makes
90. See the [release record](default-services-release-2026-11-23.md) and the
[decision](../adr/default-services.md).

**OAuth consent bound to the request on screen, 23 November:** main `e3a6015` runs as
`warthog--r45118618704a1`. PR #45 fixes the review's High consent swap: the consent form carries a
tag of the request it shows, Approve and Deny act only on that request, and Approve asks the person
to confirm it's them. No migrations (still 89). See the
[release record](consent-binding-release-2026-11-23.md).

**Life admin: typed profile, life areas, bookings and hand-over journal, 23 November:** main
`9edf3ec` runs as `warthog--r45106611024a1`. PR #44 makes life admin a typed profile the person's own
agent fills in from email, filed by what it's about in a per-person catalogue (built-ins hidden until
used; agent-suggested categories), with bookings and cases (live/finished), generic anchors, an
Upcoming and a Bookings view, and a journal on every item with agent hand-over. Migrations 0117 and
0118 make 89. See the [release record](life-admin-release-2026-11-23.md), the
[review](life-admin-profile-review-2026-11-23.md) (its consent-swap High is fixed by PR #45) and
the [profile](../adr/life-admin-profile.md) and [journal](../adr/life-admin-journal.md) decisions.

**Contact us, your requests, LinkedIn switched off, 20 November:** main `70c2a9f` runs as
`warthog--r44658921004a1`. PR #42 adds Contact us, "Your requests" on Connectors and an email when a
request arrives. PR #41 adds the LinkedIn connector, off until its app is set up. Migration 0116
makes 87. See the [release record](contact-linkedin-release-2026-11-20.md).

**Requests in the admin portal, 20 November:** main `3f7a8f5` runs as `warthog--r44641742159a1`.
PR #40 records in-app requests on the portal's Requests page with who asked, instead of emailing
them, and makes every admin page check sign-in itself (closing a crafted-request gap that was
live). Migration 0115 makes 86. See the [release record](admin-requests-release-2026-11-20.md).

**Notion connects, 17 November:** main `2c306f7` runs as `warthog--r44003796746a1`. PR #39 names
Warthog in its client document (with its grant types), which Notion's sign-in requires. See the
[release record](notion-client-name-release-2026-11-17.md).

**Google published; several accounts, 17 November:** main `407f290` runs as
`warthog--r43992933196a1`. PR #38 follows the founder publishing the Google app (unverified, up to
100 people): no 7-day Google lapse, the same account reconnects in place, a second account keeps
agents where they are, other accounts can be renamed, and cards name the account. See the
[release record](google-accounts-release-2026-11-17.md).

**Landing diagrams, round trips, 17 November:** main `75b433a` runs as
`warthog--r43972166974a1`. PR #37 makes every request in the website's "why one home" diagrams a
round trip, out to the service and its answer back to the agent, and lets the Without picture's
lines take turns instead of running 25 pulses at once. No migrations. See the
[release record](landing-round-trip-release-2026-11-17.md).

**Email safety, part 2, 17 November:** main `102d77f` runs as `warthog--r43967617925a1`. PRs
#33–#35 label memories and tasks with who saved them, note on approvals what an agent just read
from someone else (and ask first for agents that act alone), and give agents checked search
summaries and readable mail, invitations and Drive files. Migration 0114 makes 85. 6,247 tests
pass. See the [release record](email-safety-release-2026-11-17.md).

**Combined release, 17 November:** main `e8c9781` runs as `warthog--r43951592207a1`. PRs #29–#32
record each agent's app details once per app, cut CI to one full run per change and count health
checks on their own in Traffic, give agents a checked view of what connectors return, and make
approval cards show what goes out. No migrations. 6,222 tests pass. The repository is public again.
See the [release record](combined-release-2026-11-17.md).

**Agent conversations, 16 November:** main `aca2674` runs as `warthog--r43796560300a1`. PR #28
lets one agent's conversations be told apart with no setup: `get_context` hands out a run, agents
pass it back, and Activity, the Inbox and each agent's Overview group entries by conversation and
say which product the request came through. Migration 0113 is additive. 6,131 tests pass. See the
[release record](agent-runs-release-2026-11-16.md).

**Website review fixes, 15 November:** main `c00f1e9` runs as `warthog--r43644774383a1`. A
five-way review of PR #26 found nothing exploitable. PR #27 makes only the app host installable,
gives the public pages canonical website URLs, sends a signed-in member's Sign up to Home, points
the public 404 at the website, stops counting redirects, and corrects the docs. 6,106 tests pass.
See the [release record](website-review-fixes-release-2026-11-15.md).

**Website on the root domain, 14 November:** main `d45072c` runs as
`warthog--r43589445907a1`. `warthog.com.au` is the marketing website, signed in or not, and
`www.` forwards to it. Sign-in, sign-up and the workspace stay on `app.warthog.com.au`, where
`/` now sends signed-out visitors to sign-in (PR #26). 6,097 tests pass. See the
[release record](website-root-domain-release-2026-11-14.md).

**Landing diagrams released, 14 November:** main `7eb72f6` runs as
`warthog--r43555128449a1`. It adds three animated diagrams to the public front door (PR #25),
plus PR #24 (sign-in race fix, branded emails) and lucide-react 1.70.0. 6,077 tests pass.
See the [release record](landing-diagrams-release-2026-11-14.md).

**Admin portal hidden from the member app, 13 November:** main `2366ed6` runs as
`warthog--r43435987370a1`. There is no admin entry in the app, and the portal's routes moved
under an unguessable internal prefix. The only way in is typing `admin.warthog.com.au`. A
production probe found `/admin` and `/handoff` identical to any missing page. See the
[release record](admin-hidden-entry-release-2026-11-13.md).

**Recovery and reset hardening released, 13 November:** main `1faf694` runs as
`warthog--r43398915940a1` with PR #21 (sign-in audit items 4–6). 6,015 tests pass. See the
[release record](recovery-hardening-release-2026-11-13.md).

**Admin portal released, 13 November:** main `40f0db3` runs as
`warthog--r43390913050a1` with the operator's portal for `admin.warthog.com.au`: sign-ups,
usage, accounts, reliability, traffic and system pages, handoff-based access under the
app's own passkey or authenticator step-up, aggregate-only reads. 5,966 tests pass; the
browser runs covered 66 page states and the step-up handoff. See the
[release record](admin-portal-release-2026-11-13.md) and the
[build and verification record](admin-portal-2026-11-13/README.md). The hostname binding
is the separate runbook step ([runbook](../admin-portal-launch.md)).

**Whole-app UI/UX pass, deployed 13 November:** nine audit lenses found 270
issues; the fixes (PR #17, main `df88bbc`) contain every piece of text in a
component ([contained text](../adr/contained-text.md)) and take free text on the
canvas from 17,166 to 0, sub-44px touch targets from 741 to 0 and sub-16px fields
from 497 to 0 across 594 captures (66 screens, 320–1920px, landscape, dark).
5,685 tests pass. See the [UI/UX pass record](uiux-pass-2026-11-12/review.md) for
the method, results and open founder decisions, and the
[combined release record](combined-release-df88bbc-2026-11-13.md) for the deployment.

**Recovery storage applied, 12 November:** receipt versioning/soft deletion and
the locked 42-day journal are verified, with a zero-change follow-up plan. The
synthetic access test found an Azure add-only retry response requiring a narrow
adapter correction; remaining permission checks and app activation are still
gated. See the [storage record](recovery-storage-2026-11-12.md) and
[current state](../../state.md). The live application remains unchanged.

**Product review deployed, 12 November:** the thirteen findings below have
changes and acceptance evidence, deployed from integrated main `9f2ef12`. See the
[implementation record](product-review-2026-11-12/implementation.md) for granular
controls, audit evidence, metadata, large transfers and the per-service verification
matrix, and the [release record](product-review-release-2026-11-12.md) for exact
image, two additive migrations, 5,259 tests in each CI run and live acceptance.

**Functional product review, 12 November:** the live Claude/Gmail flow works, but
the [product review](product-review-2026-11-12/review.md) identifies gaps in audit
presentation/completeness, outcome classification, policy coverage, agent metadata
and product promises. All 596 targeted regression tests passed; 14 synthetic
diagnostic groups reproduce the reviewed behavior. This is a review with
prioritized acceptance criteria, not a claim that those follow-ups are fixed.

**Bug bash deployed, 11 November:** source `9a7de2e` is live with one healthy
replica and 100% traffic. Three independent perspectives and cross-reviews are
recorded in the [bug-bash report](bug-bash-2026-11-11/coordinator.md). Local Linux,
main CI and pinned-image CI each passed 5,225 tests. The 97 local layout/theme
cases and interaction checks passed, followed by all 16 public production checks
and five authenticated desktop/mobile cases. The [release record](bug-bash-release-2026-11-11.md)
contains the immutable image, OAuth reconnection impact, retained OS findings,
configuration verification and independently verified runner cleanup.
See [current state](../../state.md) for remaining verification boundaries.

## Historical checkpoints

**Integrated admin console deployed, 11 November:** source `fc131da` was live with
one healthy replica and 100% traffic, retaining the agent-first and skills-library
work. Both CI runs passed 5,154 tests. The 74 local layout cases and interaction
checks passed, as did all 16 live public checks and the authenticated desktop/mobile
browser smoke checks. The exact image, retained OS findings, unchanged configuration
and independently verified runner teardown are in the
[release record](admin-console-release-2026-11-11.md).
See [current state](../../state.md) for remaining acceptance boundaries.

**Design polish deployed, 10 November:** source `7e61d3d` was live with one healthy
replica and 100% traffic. The production workflow succeeded. Five contributor
design skills and responsive/accessibility improvements passed 5,105 CI tests,
72 local layout cases and 18 interaction/display checks. All 16 public acceptance
checks and three production sign-in layout checks pass. The immutable image,
retained OS findings and deployment evidence are in the
[release record](design-polish-release-2026-11-10.md).
See [current state](../../state.md) for remaining acceptance boundaries.

**Acceptance fixes deployed, 10 November:** source `09e1360` is live with one
healthy replica and explicit 100% traffic. Publication CI passes 5,092 application
tests; all 16 public post-release checks pass. Fresh Authenticator sign-in and
approved Gmail connection/labels-only read pass. Production receipt uploads and
downloads preserve exact bytes up to just below 25 MiB; oversized files are
rejected and synthetic records/files are removed. The temporary runner and all
associated resources are independently verified removed. The
[current release record](acceptance-fixes-release-2026-11-10.md) documents the
Azure serialization guard failure, tested correction and successful operator
continuation of the same reviewed image; the GitHub release run remains failed.
Desktop push receipt and isolated coordinated recovery remain unconfirmed.
See [current state](../../state.md) for the authoritative status and boundaries.

**Live acceptance follow-up, 10 November:** Memory and Skill CRUD/cleanup, eleven
public security-boundary checks, approved temporary-agent OAuth/MCP, permission
reduction, refresh rotation and token revocation pass. Testing found a loopback
callback URL-normalization defect and missing Memory browser validation; both are
corrected in source with 45 focused Node 22/Linux checks passing. Full CI on
`0ef3239` passes all six jobs and 5,079 application tests. The source fixes
are not yet deployed. See the [acceptance record](live-acceptance-2026-11-10.md)
for evidence, cleanup and the remaining sign-in/provider/upload/recovery work.

**First app release completed, 10 November:** the founder-approved
[release](../first-app-release-2026-11-10.md) succeeds on f406b2b, with one healthy
replica, explicit 100% traffic, 70 applied migrations and PostgreSQL TLS 1.3.
SMS is off and no Twilio configuration is injected. All four Resend DNS records
are provider-verified; the separately approved app DNS and managed certificate
are verified at [app.warthog.com.au](https://app.warthog.com.au). Live acceptance
remains pending. The temporary runner and all associated resources are verified deleted.
Pinned-base publication CI passes 5,078 application, 27 delivery and five cost
checks; the subsequent live-response delivery correction passes 28 regressions
and Actionlint. The [image review](runtime-image-review-2026-11-10.md) records
accepted residual OS findings. A subsequently approved single signup email was
delivered; the founder supplied its code and email verification passed. The founder
then completed Authenticator signup. Authenticated home/settings/security and the
SMS-disabled UI pass read-only checks. No SMS or Twilio purchase occurred.
See [state](../../state.md) for the current gates; earlier checkpoints below retain
their historical scope.

**Delivery setup follow-up, 10 November:** the explicitly authorized foundation,
scoped permissions, private database and production credentials are now applied
and live-verified. Internal database DNS was explicitly allowed; public DNS and
app release remain separate. See the [current setup record](../delivery-setup-2026-11-10.md)
for exact evidence, completed runner/cleanup verification and remaining provider/
release work. This supersedes
older statements below that no foundation or credentials exist. Full CI on
`cd344e5` passes all six jobs: 5,072 application, 24 delivery and five cost checks;
see [run 42756304600](https://github.com/Orlev01/warthog/actions/runs/42756304600).

**Publication and delivery follow-up, 10 November:** all source and existing history
are published to [Orlev01/warthog](https://github.com/Orlev01/warthog) using the
verified personal account and personal signing identity. The founder also requested
Azure CI/CD. The [delivery guide](../azure-delivery.md) records the new manual
Terraform plan/apply, ACR publication and singleton-release workflows. Four GitHub
environments require founder approval and main-only dispatch; Azure delivery is
disabled until existing funding/credential/deployment gates are met. All six jobs in
[remote CI](https://github.com/Orlev01/warthog/actions/runs/42715858437) passed on
source commit `bcc5b6907488eee004509b5760b7d5f761decb56`; evidence is recorded below.
That initial publication performed no cloud or DNS operation. Historical statements about uncommitted work
and pending publication describe their original checkpoints.

**Cost-focused infrastructure follow-up, 10 November:** the founder requested
an affordable production baseline and an alert at expected usage. The launch
profile, explicit PostgreSQL disk tier, repeatable cost model and existing-budget
import are implemented; [details and limits](../azure-costs.md). An A$440/month
subscription alert is created and independently verified. The subsequently
approved state/identity bootstrap is applied: storage protections, exact OIDC
subjects and four scoped grants were verified; anonymous container lists are
denied; Terraform reports no drift. A real apply caught the generated default
blob-service create/update distinction, which was corrected and verified live.
No production database, app, secrets, runner or DNS was deployed. The prior
custom-cash-cap decision is superseded by the explicit usage-alert direction.

The final cost/bootstrap source at `bda2dec3364a502f7b971332a948ed4e3586191b`
passes [CI run 42734554563](https://github.com/Orlev01/warthog/actions/runs/42734554563):
all six jobs, 5,072 application checks, 18 delivery and five cost-model checks,
provider schemas for both Terraform roots, real PG16 and runtime builds. The later
bootstrap-only generated-service correction is additionally verified by real Azure
plan/apply and a zero-change follow-up plan; application source is unchanged.

Started 9 November 2026. Scope: the complete current `codex/production-release`
working tree, including the existing uncommitted production work. Baseline commit
`dddd4103c35d03465d2f293049222b7221988171` is a reference, not the reviewed release.
This is a local review and remediation exercise, not launch certification.

**Initial local review/remediation completed 10 November (Australia/Sydney).** Three specialist agents and the
coordinator recorded 25 findings: 23 application/product defects fixed locally and
two delivery gaps addressed with CI/infrastructure source and explicit external
validation gates. Sensitive fixes received cross-review. No deployment, purchase,
credential creation, external message or DNS change occurred. Changes remain local
and uncommitted; there is no approved release image.

**Resumed local validation, 10 November:** Docker and Chrome access are working.
The clean Node 22/Linux ARM64 harness passes **5,072/5,072 tests**, TypeScript,
build/runtime staging and real PostgreSQL 16 checks. The follow-up corrected the
missing public Docker test fixture and six Terraform schema errors, and added
AUD-026 for the patched PostCSS dependency and AUD-027 for a subsequently reproduced
production startup-termination defect. There are now 27 registered findings. The
final integrated run includes both new startup regressions; its evidence is in
`/tmp/warthog-resume-linux-validated-20261110.log`.
Image advisories, full browser/provider acceptance and the external release gates
below remain open. No production release is approved.

## Review directive

Review Warthog as a product that will hold sensitive personal data and mediate
real actions by agents. Read requirements and trace the actual implementation
across UI, boundary, domain, persistence, asynchronous work and deployment. Look
for incorrect results, authorization failures, races, lost or duplicated actions,
data disclosure/loss, broken recovery paths, misleading product promises,
inaccessible interactions and unmaintainable boundaries. Assess CI/CD, repeatable
infrastructure, network isolation, supply chain, operational recovery and testing.

For every finding, record a stable ID, severity, affected files and call path,
concrete trigger, observed or reasoned impact, proposed smallest sound correction,
and verification. Separate demonstrated bugs from hypotheses, optional design
improvements and external acceptance gates. A large test count is not proof that
the application works. Do not report stylistic preferences as critical defects.

Reproduce confirmed defects with a meaningful failing regression before changing
behavior. Fix within the module that owns the responsibility; preserve existing
work, public compatibility where safe, security properties and the founder's
decisions. Record structural choices in an ADR. Have a second perspective review
sensitive changes. Run affected checks after each batch, then the full suite,
TypeScript, production build and runtime packaging after integration. Do not
disable tests to hide environmental failures. Report all remaining limits honestly.

## Perspectives and coverage

| Reviewer | Primary scope | Evidence report |
| --- | --- | --- |
| Security and API agent | Authentication, recovery, vault, OAuth/MCP, connectors, SSRF, authorization, replay and data disclosure | [Security/API report](security-api-review.md) |
| Delivery and infrastructure agent | CI/CD, IaC/Terraform, container/runtime, dependencies, networking, singleton lifecycle, migrations, monitoring/recovery | [Delivery report](delivery-infrastructure-review.md) |
| Product and UI agent | User journeys, UI wiring, failure states, accessibility, mobile/global behavior, copy and component design | [Product/UI report](product-ui-review.md) |
| Coordinating engineer | Data consistency, policy/budgets, jobs/messaging, cross-cutting design, reproduction, triage and integration | [Coordinator report](coordinator-review.md) and this register |

Follow-up reviews will cover gaps and independently check sensitive fixes. Agents
initially own only their report files; implementation ownership is assigned after
triage to prevent conflicting edits. Full-suite and build work is serialized.

## Authority and constraints

Current founder decisions in `../production-release.md` and
`../../deploy/production.env.example` supersede historical ACS/Australia-only,
parent-domain RP and unapproved budget proposals in the original brief/design.
Local review, implementation, tests and documentation are authorized. Purchases,
credentials, cloud deployment, external communications and exact DNS changes
retain their existing approval boundaries. No automatic deployment is authorized.
Preserve every existing GoDaddy record. Never put secrets or customer data in
reports, tests, source or logs.

The initial session could not access Docker/Desktop, OrbStack or browser control.
On resuming 10 November, Docker Desktop and Chrome control were available without
permission changes. Local checks below supersede that access blocker; production
and provider acceptance remain explicit gates. Provider purchases and live messaging tests are
outside this audit. Twilio redaction/complete A$20 pricing remains unresolved.

## Findings register

Statuses: **investigating**, **confirmed**, **fixing**, **fixed locally**,
**external gate**, **not a defect**. Fixed locally means regression evidence exists;
it does not imply cloud or real-browser acceptance.

| ID | Severity | Finding | Status | Fix and verification |
| --- | --- | --- | --- | --- |
| AUD-001 | High | HTTP transports mishandle successful bodyless responses, reporting successful connector changes as failures | Fixed locally | Two transport layers corrected; eight failing regressions observed, 130 focused checks pass |
| AUD-002 | High | Authenticator-only accounts cannot complete in-session security confirmation | Fixed locally | Session-bound, rate-limited TOTP step-up and shared UI; eight failing regressions observed, 51 focused checks pass |
| AUD-003 | High | No automated CI/clean Linux and real PostgreSQL gate | Fixed; local and remote CI verified | Workflow and Linux harness added; clean local ARM64 and remote AMD64 suites, real PG16 migration/role/contention checks, runtime builds and packaging pass. Remote CI runs the entire suite in four required shards; evidence below. |
| AUD-004 | High | Infrastructure described as implemented but no IaC exists | External validation gate | Foundation Terraform, separate ACA workload template, offline guard and singleton runbook added. Provider initialization, lockfile and schema validation now pass after six schema errors were corrected; ARM validation and an approved plan remain outstanding. |
| AUD-005 | High | Unauthenticated TOTP sign-in bypasses the required email ownership check | Fixed locally | Purpose-bound mailbox code before one-use TOTP challenge; 122 focused auth/UI checks pass |
| AUD-006 | High | Curated connector JSON writes omit JSON content type | Fixed locally | Curated JSON transport corrected; included in 97 passing connector checks |
| AUD-007 | High | Connector response is fully buffered before the nominal size limit | Fixed locally | Bounded streaming read, cancellation and body deadline; included in 97 passing connector checks |
| AUD-008 | High | Earlier releases in another currency are summed at face value after agent budget currency changes | Fixed locally | Shared converted-spending read, incomplete totals fail closed in policy and locked release; five failing regressions observed, 89 affected checks pass |
| AUD-009 | Medium | Home labels every agent budget as AUD and incomplete spend appears complete | Fixed locally | Currency propagation and explicit unavailable totals; three failing render regressions, 39 focused checks pass |
| AUD-010 | High | Public OAuth metadata cache retains unbounded distinct client URLs and DNS can outlive its timeout | Fixed locally | LRU/TTL, URL/body/in-flight bounds, DNS-through-body deadline; 49 focused checks pass |
| AUD-011 | High | Signup cannot use the advertised authenticator fallback on devices without passkeys | Fixed locally | Email-verified TOTP enrollment, confirmation and recovery path; 135 focused checks pass |
| AUD-012 | High | Household monthly spending uses different writers/readers' time zones | Fixed locally | Canonical UTC month, migration 0098 backfills only evidenced instants, unresolved history fails closed; 92 focused checks pass |
| AUD-013 | High | Protected-data portability is unwired and raw imports could cross the server boundary | Fixed locally | Device-local export/reseal, strict ciphertext-only import endpoint and atomic owned-record restore; security cross-review and 121 focused checks pass |
| AUD-014 | Medium | Signin/signup submissions can overlap and race client state | Fixed locally | In-flight guards included in corrected auth flow regressions |
| AUD-015 | Medium | Account-deletion copy overstates erasure from external processors | Fixed locally | Confirmation explains processor/back-up retention rather than promising immediate universal erasure |
| AUD-016 | High | Account deletion can commit partial irreversible changes and retain orphaned job payloads | Fixed locally | Pinned atomic transaction, post-commit release invalidation, purge cleanup and narrow migration 0099 role grants; 94 focused checks plus 14 atomicity checks pass |
| AUD-017 | High | Session verification can return a concurrently revoked session | Fixed locally | Atomic guarded UPDATE RETURNING and monotonic last-seen; 37 focused checks pass |
| AUD-018 | High | OAuth mint/refresh/revoke operations can lose or recreate credentials across races | Fixed locally | Transactional issuance and shared revocation locks; native PGlite transactions and transaction-aware key reads; 58 OAuth/DCR checks pass |
| AUD-019 | High | Deleted accounts can mint sessions before delayed purge | Fixed locally | Active-account guard and compatible row locks at session/recovery/reset boundaries; 134 focused checks pass |
| AUD-020 | Medium | User-facing timestamps use inconsistent unlabelled time zones | Fixed locally | Shared validated account-zone formatter, explicit UTC filters/reset notices and cross-page encrypted-preference checks; 110 related checks and 53 final combined checks pass |
| AUD-021 | High | Fresh non-PRF/TOTP-only users cannot create their protected vault | Fixed locally | Explicit fresh passphrase enrollment, recovery display and nonempty-vault safeguards; security cross-review and 121 portability/vault checks pass |
| AUD-022 | Medium | Dynamic-client registration count cap races under PostgreSQL snapshots | Fixed locally | Shared transactional advisory lock; deterministic interleaving regression; real PostgreSQL contention pending |
| AUD-023 | High | Amount rules compare foreign-currency numbers without conversion | Fixed locally | Owner-account rule currency separated from agent budget currency, conversion before rule matching and missing-rate refusal; three failing regressions, 95 focused checks pass |
| AUD-024 | High | Rule builder controls do not update dependent fields or preview | Fixed locally | Controlled draft state, dependent fields, live preview, currency label and submission guard; 26 focused checks pass |
| AUD-025 | High | Activity writer process queue can deadlock against an open database transaction | Fixed locally | Transaction-scoped activity locking joins marked transaction handles; original deadlock and new rollback regression pass, 69 affected checks plus 3 marker/nesting checks pass |
| AUD-026 | High dependency advisory | Next's pinned PostCSS 8.4.31 has published CSS/source-map advisories; Warthog route exploitability is not established | Fixed locally | Scoped PostCSS 8.5.32 override, regenerated lockfile and clean dependency audit (zero reported vulnerabilities); production build and integrated Linux rerun verify compatibility. See delivery report for sources and image-scan limits. |
| AUD-027 | Medium | Next catches rejected production instrumentation and leaves the container alive after configuration/startup validation fails | Fixed locally | Final-image reproduction and failing process regression; production startup now explicitly exits 1 with a fixed nonsecret error message, while development errors remain inspectable. Sixteen focused checks and TypeScript pass; integrated/image recheck recorded below. |
| AUD-028 | Medium | Azure returns `dapr: null`, causing the live configuration validator to abort inspection and later updates | Fixed; live response verified | Accept absent/null Dapr, retain the enabled-Dapr rejection; failing real-response regression reproduced, all 28 delivery checks pass, and the actual deployed app contract validates. See the [first release record](../first-app-release-2026-11-10.md). |

The specialist reports retain detailed reproductions, review coverage and
non-blocking design concerns. Every confirmed local finding from this review has
a disposition above; external acceptance is separate.

## Initial integrated verification (superseded by the resumed local checks)

Node 22.23.2 on the available macOS environment. Dependencies were inherited from
the existing checkout; this is not evidence of a clean Linux install.

| Check | Result |
| --- | --- |
| Final full suite | **5,068 tests: 5,050 passed, 11 failed, 7 cancelled, 0 skipped.** All 11 failures are known socket restrictions: 9 transport listener checks, 1 PostgreSQL timeout listener and 1 expected ECONNREFUSED assertion receiving EPERM. Boot setup also receives EPERM and cancels 7 checks. No tests were disabled. |
| TypeScript | Passed after integration; production build also type-checks the final source. |
| Production build | Passed after the final deletion-copy clarification. |
| Runtime packaging | Passed; manifest contains 70 migrations and 106 connector catalogue files, including 0098/0099. This is not an image digest or production boot test. |
| Final narrow copy follow-up | 48/48 related checks passed after distinguishing live key-reference removal from retained backups. |
| CI/IaC/workload source | YAML/Compose/script checks, Terraform formatting, offline workload structure/parameter checks and whitespace checks passed. Provider-schema and live ARM validation remain unrun. |

The first integrated run exposed three obsolete transaction-interception fixtures
and the real AUD-025 activity deadlock. Both were corrected; the final full run
contains no remaining application failure beyond the specified environment errors.
Focused counts elsewhere overlap and must not be added together.

Temporary local evidence: `/tmp/warthog-audit-full-final.log`,
`/tmp/warthog-audit-typecheck-integrated.log`, `/tmp/warthog-audit-build-final.log`,
`/tmp/warthog-audit-runtime-final.log`, `/tmp/warthog-audit-deletion-copy.log`.
These logs are not a published release attestation.

## Resumed local verification — 10 November 2026

These final results include AUD-027 and supersede the earlier socket-restricted
run and the intermediate 5,070-test pass. The checkout is
still the uncommitted `codex/production-release` tree; the baseline Git commit is
not a release attestation. Docker Desktop 29.9.3 was used without changing its
permissions. No production credentials, paid resources, DNS or external messaging
were used. The Compose network had no published host ports, and its disposable
containers/network were removed after each run.

| Check | Result |
| --- | --- |
| Clean Linux install/full suite | Node **22.23.4**, Linux **ARM64**: **5,072 passed, 0 failed, 0 cancelled, 0 skipped**. First run reproduced three missing-`.env.example` failures; the allowlist fix is covered by the existing config and client-bundle tests. Final run includes both AUD-027 startup regressions. |
| TypeScript/build/runtime staging | Passed in the clean Linux harness; 70 migrations and 106 connector files. The build/boot suite retains its documented development/PGlite runtime seam. |
| PostgreSQL 16.15 | Actual bootstrap, 70 migrations, idempotence, runtime/purge permissions, cascade purge, exclusive ownership and independent-backend household/OAuth/DCR/session/activity contention passed. |
| Ownership process failure/replacement | A duplicate process was refused; terminating the owning PG backend exited its process with code 1; replacement worked after connection loss and SIGKILL. Component-level evidence, not full application/ACA lifecycle certification. |
| Terraform | `init -backend=false`, formatting and provider-schema validation pass; provider lockfile verified for Darwin ARM64 and Linux AMD64/ARM64. No plan/backend/Azure login. |
| Workload guard | Offline structure passes; the unapproved parameter example is correctly rejected at `deploymentApproved`. Live ARM validation remains outstanding. |
| Application dependency advisories | Scoped Next→PostCSS 8.5.32 override; regenerated lockfile audit reports **0 known vulnerabilities**. Next remains 15.5.29. Image/base advisories are separate. |
| Browser access/local smoke | Real Chrome, loopback-only dev server, synthetic email/outbox, keyboard navigation/submission, invalid-code feedback, email verification, authenticator fallback and 390×844 layout checks passed. No complete enrollment/passkey, protected transfer/rules or screen-reader acceptance claim. Preview stopped and tabs/viewport cleaned up. |
| Final Linux AMD64 runtime | Clean platform-specific build passed. Node 22.23.4, non-root UID 1000, 70 migrations, 106 connectors, expected lockfile hash; no `.env*`, credential directories, test source or DB bootstrap in `/app`, and no global npm/npx. |
| Final-image startup rejection | With network disabled, read-only filesystem and no production configuration, the rebuilt AMD64 image exits **1** with fixed nonsecret logging. This closes AUD-027; positive full production startup still requires approved configuration and external acceptance. |
| Final image advisories | Trivy 0.76.2 offline scan: **0 findings across 117 Node packages** after removing global npm; **215 Debian package/advisory pairs** remain across 88 OS packages. Applicability/remediation review remains a release gate. |

The independent Linux AMD64 runtime build and final image inventory are recorded
with the image evidence below. Linux ARM64 test execution is not claimed as an
AMD64 full-suite run. The later remote CI checkpoint below supplies that evidence.

Current logs: `/tmp/warthog-resume-linux-validated-20261110.log`,
`/tmp/warthog-resume-ownership-lifecycle-20261110.log`,
`/tmp/warthog-resume-terraform-fixed-20261110.log`,
`/tmp/warthog-resume-provider-lock-20261110.log`,
`/tmp/warthog-resume-npm-audit-fixed-20261110.json` and
`/tmp/warthog-resume-workload-approval-guard-20261110.log`.
The [delivery follow-up](delivery-infrastructure-review.md#local-execution-follow-up--10-november-2026)
records reproductions, dependency sources and the raw base-image scan; the
[UI report](product-ui-review.md#remaining-acceptance-work) records exact browser
coverage. Screenshot: `/tmp/warthog-local-mobile-signin-20261110.jpg`.

## Published source and remote CI — 10 November 2026

The personal account published the existing 718-commit ancestry and all current
source to `main` in `Orlev01/warthog`. New commits use the personal author/signing
identity; no Eucalyptus credential or global Git change was used. The local bare
`origin` remains unchanged. Gitleaks examined the history and complete source tree;
all reported findings were reviewed synthetic fixtures/public development values,
with no detected live credential. Private environment/configuration files and
local generated artifacts were excluded.

[CI run 42715858437](https://github.com/Orlev01/warthog/actions/runs/42715858437)
passed all six jobs on `bcc5b6907488eee004509b5760b7d5f761decb56`.
This is the published source checkpoint; the subsequent documentation-only commit
records its evidence without rerunning unchanged code. Earlier monolithic runs
were cancelled/superseded after observing slow hosted database tests; their
cancellation is not reported as a pass. Node's four test-file shards cover the
same complete suite, and every shard is required. Standard public-repository
Ubuntu runners were used, without larger paid runners.

| Linux AMD64 shard | Passed | Failed / cancelled / skipped |
| --- | --- | --- |
| 1/4 | 1,309 | 0 / 0 / 0 |
| 2/4 | 1,363 | 0 / 0 / 0 |
| 3/4 | 1,312 | 0 / 0 / 0 |
| 4/4 | 1,088 | 0 / 0 / 0 |
| **Total** | **5,072** | **0 / 0 / 0** |

Each shard also passed TypeScript, real PostgreSQL 16 migration/idempotence,
role/purge/ownership and security/household contention checks, and runtime staging
with 70 migrations and 106 connectors. All four separate Linux AMD64 runtime builds
completed as user `node` and recorded this source revision in their labels. Clean
production builds completed during verification-image construction; the boot
tests retain the documented development/PGlite seam. These images were neither
pushed nor started with production credentials. Downloaded evidence is retained at
`/tmp/warthog-ci-final-20261110.log` and `/tmp/warthog-ci-final-20261110.zip`.

The delivery guard job passes 18 offline regressions. They cover repository/main/
manual/approval/scope checks, saved-plan integrity/age/input binding, separate plan
and apply identities, configuration preservation/drift, zero-replica and ownership
ordering, explicit private libpq connection settings, and failed-start cleanup
without automatic rollback. Terraform formatting, offline workload checks,
provider initialization without a backend and schema validation pass. Local
Actionlint also passes. A separate local AMD64 build using the immutable Node base
completed successfully; it is not an approved registry release digest.

Four configured GitHub environments require founder review, allow only main and
disable administrator bypass. All external fork workflow runs require maintainer
approval. `AZURE_DELIVERY_ENABLED=false`; no Azure workflow has run. OIDC identities,
private backend/plan storage, the ephemeral private runner and approved secrets
remain setup requirements. Cloud CLI behavior and actual deployment remain
unexecuted. See the [delivery guide](../azure-delivery.md) for exact settings and
the preserved spending, credentials, deployment and DNS approval boundaries.

## Final local image evidence

Local tag: `warthog-local-release`, platform `linux/amd64`, user `node` (UID 1000).
Image ID:
`sha256:3551adab37b3552b95adc1d1794bfedeefc316e0bf5b84bac959e8f8b8227cb8`.
This is a local image ID, not an approved published registry digest. No image was
pushed or deployed. The Dockerfile's base tag remains unpinned pending advisory
review and explicit release approval; its observed multi-platform base index was
`sha256:5ec23b7c622b00547753bc6ffd78085dd868a68aeb41c8e0a1418f033e13d96d`.

Build-input contents (1,044 allowlisted files) have SHA-256
`1e8eb88ff1dd47cb6f343f38165418e75399b0866537083fc6c1828696a8b93a`.
The input manifest is `/tmp/warthog-resume-source-manifest-final-20261110.json`;
this identifies uncommitted inputs without pretending the baseline Git commit
contains them. Package lock SHA-256 is
`10362adeea165e0d7b0317b3fc75cb89ac97f464c248a1a6eabec9a2b1f895d8`.
Provider lock SHA-256 is
`d72f4944f5052cfba908c38a1ddde6c089e1aaff0efb6649a8f813af73d180fc`.

The final offline scan matches this exact image ID and reports 215 Debian
package/advisory pairs: 1 critical, 34 high, 95 medium and 85 low, representing
100 distinct CVEs. It lists no available Debian fixed version. These are scanner
matches, not demonstrated Warthog exploits; the critical zlib/MiniZip match has
the Debian applicability explanation in the delivery report. The 23 findings in
the base's global npm CLI are absent from the final runtime. The scan used the
downloaded database updated 9 November at 19:03 UTC; the application archive was
scanned locally with API dependency lookups, telemetry and DB updates disabled.

Final evidence:
`/tmp/warthog-resume-runtime-build-final-20261110.log`,
`/tmp/warthog-resume-runtime-image-final-20261110.json`,
`/tmp/warthog-resume-runtime-manifest-final-20261110.json`,
`/tmp/warthog-resume-runtime-check-final-20261110.log`,
`/tmp/warthog-resume-runtime-startup-final-20261110.log` and
`/tmp/warthog-resume-runtime-trivy-final-20261110.json`.
All inspection/startup containers were removed. The local image and evidence
remain available; no production process is running.

## Remaining acceptance and operational work

1. The [isolated Linux/PostgreSQL 16 checks](../local-release-validation.md)
   have passed locally and in remote CI on the published source commit. Resolve the
   remaining image-advisory applicability/remediation review, refresh scan evidence, and pin
   and approve an immutable release/base image. A local image tag is not approval.
2. Provider/schema/lockfile checks for [foundation Terraform](../../infra/README.md)
   now pass. Validate an approved account-specific plan and
   the [ACA workload template](../../infra/workload/README.md) in the approved scope.
   Verify quota, singleton lifecycle, managed identity/private networking, health
   probes and the full 26 MiB envelope through real ingress. No documented ingress
   size knob was invented. Credit-only funding protection and exact expenditure
   approval remain unresolved; notification budgets do not stop charges.
3. Complete real-browser/mobile/keyboard/passkey acceptance and actual email,
   SMS/STOP/redaction, push and all six Google/Microsoft connectors. Provider
   credentials, country registration, entitlement/pricing, approved DNS additions
   and the complete A$20 SMS quote retain their existing approval gates.
4. Prove coordinated database/blob/key recovery and deletion reconciliation.
   Old backups can retain wrapped keys still decryptable by the shared wrapping
   key. An independent post-restore-point deletion reconciliation process is not
   implemented or verified; the purge queue is not a permanent deletion journal.
   Do not reopen restored accounts without that process. The
   [release/restore runbook](../singleton-release-runbook.md) records this gate.

The specialist reports separately label future design concerns such as refresh
client binding, immutable migration checksums and generic request media types.
They are not presented as demonstrated cross-account exploits or silently counted
as completed features. This audit does not establish absence of all possible bugs.

## Completion criteria

Every review report is incorporated; each confirmed actionable local defect has a
tested fix or a specific reason it cannot safely be resolved here. Delivery gaps
have usable local artifacts where appropriate, without automatic spending or
publishing. Final verification covers the integrated tree. Remaining external
gates and product limitations are listed separately, with no claim of exhaustive
security assurance or production readiness.

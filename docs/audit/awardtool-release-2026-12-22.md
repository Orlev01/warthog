# AwardTool connector release — 22 December 2026

PR [#86](https://github.com/Orlev01/warthog/pull/86) is live at
[app.warthog.com.au](https://app.warthog.com.au). Application source
`dd60244a4768f410c9be82553aac24ed039c6e5a` runs as `warthog--r50946631940a1`.

## What shipped

Muse asked the founder to connect AwardTool, which finds flights bookable with airline miles and
credit card points. The founder asked for it in Warthog instead: one sign-in, and any agent
connected to Warthog uses it under the usual grants, approvals and activity record. The decision is
recorded in [the AwardTool connector](../adr/awardtool-connector.md).

- **Catalogue (109 entries).** `awardtool` is a signed-in provider-hosted entry for
  `https://connect.awardtool.com/mcp`, under Travel.
  - It allowlists AwardTool's eight tools.
  - **Reads:** flight search, refreshed results, seat maps, the person's plan and AwardTool's help
    follow the reading setting.
  - **Asks each time:**
    - The route search and a route's flights, because AwardTool marks them as not read-only. The
      founder kept the brief's rule rather than override AwardTool.
    - Live checks, which always ask.
- **Website.** The privacy policy has a new section, "Award flights through AwardTool".
- **No engine change, migration, configuration or dependency.**

## Validation and release

- **CI:**
  - [Source checks](https://github.com/Orlev01/warthog/pull/86/checks) passed for tree
    `2e0f222d` on `node:22-bookworm-slim@sha256:c88745c2…`, the tag's current digest. Locally,
    7295/7295 tests and the typecheck passed.
  - Main's tree after the merge is the same tree.
- **Live acceptance before merge:**
  - **How:** Warthog's own provider runtime and MCP dispatch, with the founder's AwardTool sign-in.
  - **Observed:** DCR as a public client, PKCE, token exchange and discovery of eight tools. A
    flight search ran without approval; a route search was held, with nothing sent.
  - **Record:** [the acceptance record](awardtool-connector-acceptance-2026-12-22.md).
- **Image:** [publication](https://github.com/Orlev01/warthog/actions/runs/50944392972) produced
  `crwarthogprodauee854.azurecr.io/warthog@sha256:733cab425b7be1140b057a554e9b56e0bbf04c67bcac0861f57e7b7f8bcead40`.
  - **Base:** the previously verified
    `node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb`,
    so this release changes only the application. The image run re-ran the full checks on that
    base, and they passed.
  - **Runtime:** linux/amd64, UID 1000, no setuid/setgid executables.
  - **Contents:** the lockfile, 100 migrations, 109 catalogue entries and 81 brands match source.
- **Scan:** Trivy 0.76.2 (release archive checksum verified). The baseline is the
  [vault details release](vault-details-release-2026-12-11.md) scan.
  - **Non-OS findings:** none.
  - **Base:** the five base layers are identical (Debian 12.15), and no package version changed.
  - **Re-rated, packages unchanged:**
    - dpkg CVE-2026-91094: MEDIUM → HIGH (quilt-package symlink traversal; dpkg doesn't run).
    - Three glibc advisories and one perl-base advisory: UNKNOWN → MEDIUM.
  - **Newly published, against packages the live image already carried:**
    - glibc CVE-2026-148716 (DNS-response denial of service, no fix yet).
    - Six perl-base advisories.
    - shadow-utils CVE-2026-150246 (HIGH). It needs AccountsService and setuid programs, so it
      isn't reachable: the image has neither and runs as UID 1000. Debian fixed it in
      `1:4.13.1+dfsg1-0+deb12u1`.
- **Deployment:** [release 50946631940](https://github.com/Orlev01/warthog/actions/runs/50946631940)
  completed the established stop/wait/start, database ownership, singleton and HTTPS checks.
  - **Outage:** about five minutes, between 01:45 and 01:51 UTC. Pending in-memory releases were
    discarded.
  - **Configuration fingerprint before:**
    `a32d3b04c8c137310d89031c373a8fd45c37cbcd7b73c7d55a5ce0bfdf70979c`. It is identical to the
    state #85 left.
  - **Independent verification:** one healthy replica, explicit 100% traffic, zero old replicas,
    and the configuration unchanged apart from image and revision.
- **Live probes:** 104/104 before and 105/105 after. The new check confirms the privacy policy's
  AwardTool section.
- **Runner:** a fresh private runner used the existing profile (Ubuntu 24.04.202610250, runner
  2.338.2).
  - **Plan:** 11 creates, no deletes and no replacements.
  - **Before registration:** the VM and network restrictions, tooling, Key Vault TLS, and private
    PostgreSQL DNS and certificate checks passed.
  - **Teardown:** removed every resource. Independent checks found no runner group, resources,
    role assignments, shared-subnet NAT attachment or GitHub runner left.
  - **Azure CLI:** it had no default subscription, which stopped Terraform's CLI authorizer.
    The default was set to the Warthog subscription.

## Open

- **Smoke test.** The founder connects AwardTool in production, turns it on for Muse, and Muse
  runs a search through `/mcp`.
- **AwardTool's marks.** Ask AwardTool to mark the route search and a route's flights read-only,
  if they only read.
- **Token revocation.** Disconnect doesn't revoke tokens for signed-in provider services, and
  AwardTool's revoke needs a client secret anyway.
- **Base refresh.** Move to a Node base with glibc `deb12u15` and shadow `deb12u1`.
- Still open from earlier releases:
  - the vault browser check (#85);
  - the real-app more-detail check (#82);
  - the Shop smoke test (#83);
  - Dependabot PR #81.

Private release evidence is retained in
`release-evidence/2026-12-22-awardtool-dd60244`. Raw configuration, runner state and
Terraform data are excluded from Git.

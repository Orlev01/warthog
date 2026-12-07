# fast-xml-parser security release — 7 December 2026

PR [#84](https://github.com/Orlev01/warthog/pull/84) is live at
[app.warthog.com.au](https://app.warthog.com.au). Application source
`58593667a6dcba9f0d8bf02d79a3fd548e8a41e3` runs as `warthog--r47719388485a1`.

The release fixes **CVE-2026-141469** (MEDIUM), first reported by the
[Shop connector release](shop-connector-release-2026-12-02.md) scan. It is a quadratic-time denial
of service in `fast-xml-parser`'s XML validator, which Azure Storage's `@azure/core-xml` runs on
every Blob response.

- **Lockfile only.** `package.json` and the application code are unchanged.
  - `fast-xml-parser` goes from 5.12.0 to 5.12.1.
  - `fast-xml-builder` goes from 1.3.1 to 1.3.2, which 5.12.1 requires.
  - Both were published on 13 November with npm provenance, by the same maintainer as before.
  - `npm update` also moved `xml-naming` (0.3.0 to 0.3.1, unneeded and without provenance); that
    was left out.
- **Not changed: `cross-spawn`.** `npm audit` reports it as critical (7.0.6, via
  `@modelcontextprotocol/client`).
  - All three advisories are Windows-only, and Warthog runs on Linux.
  - Only the SDK's stdio transport imports it, and Warthog never loads that transport.
  - The production image scan doesn't report it.
  - The fixed 7.1.x releases (28–29 November) have no provenance.

## Validation and release

- **CI:**
  - [Source checks](https://github.com/Orlev01/warthog/actions/runs/47717956713) passed for tree
    `3ababa9d` on the verified Node base. Locally, 7256/7256 tests and the typecheck passed.
  - [Main checks](https://github.com/Orlev01/warthog/actions/runs/47718971172) reused the
    identical passing tree.
- **Image:** [publication](https://github.com/Orlev01/warthog/actions/runs/47719020322) produced
  `crwarthogprodauee854.azurecr.io/warthog@sha256:e94bc6a9bf70985bcb1facb9b1aefd7bdfa2a8fbb768fa2113f91eb88a47aa71`.
  - It was built from the verified
    `node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb`.
  - It is linux/amd64, runs as UID 1000, and has no setuid/setgid executables.
  - The lockfile, 99 migrations, 108 catalogue entries and 81 brands match source.
  - No migrations, configuration, infrastructure or dependencies were added.
- **Scan:** Trivy 0.76.2 (release archive checksum verified), with the previous release's scan as
  the baseline.
  - **Removed:** `fast-xml-parser` CVE-2026-141469. The image now has **no non-OS findings** (247
    identities).
  - **OS findings:** the base image and every OS package version are unchanged. The differences come
    from the updated vulnerability database:
    - three re-ratings: CVE-2026-53615 from HIGH to LOW, CVE-2026-40558 and CVE-2026-91094 from
      UNKNOWN to MEDIUM;
    - three unassigned Debian `TEMP-` entries for `liblzma5`;
    - two withdrawn entries: CVE-2026-78410 (util-linux) and CVE-2026-135901 (shadow).
- **Deployment:** [release 47719388485](https://github.com/Orlev01/warthog/actions/runs/47719388485)
  completed the established stop/wait/start, database ownership, singleton and HTTPS checks.
  - The reviewed pre-release configuration fingerprint was
    `7095ec2f93875100a6919601210d1b891739cc929dbbaec94446703090be536d`. It is identical to the
    fingerprint of the state #82 left (`live-after.json` of the previous release), so nothing changed
    in between.
  - Independent verification confirmed one healthy replica, explicit 100% traffic, zero old
    replicas and an unchanged configuration.
- **Live probes:** 100/100 before and 100/100 after.
- **Runner:** a fresh private runner used the existing profile (Ubuntu 24.04.202610250, runner
  2.338.2, checksum checked against GitHub's published digest).
  - Its plan contained 11 creates, no deletes and no replacements.
  - VM/network restrictions, tooling, Key Vault TLS and private PostgreSQL DNS/certificate
    validation passed before registration.
  - Teardown destroyed 10 resources. Independent checks confirmed no runner group, resources, role
    assignments, shared-subnet NAT attachment or GitHub runner remained.

Private release evidence is retained in
`release-evidence/2026-12-07-fast-xml-parser-5859366`. Raw configuration, runner state and
Terraform data are excluded from Git.

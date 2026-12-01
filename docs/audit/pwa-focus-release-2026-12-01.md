# PWA focus correction release — 1 December 2026

PR [#79](https://github.com/Orlev01/warthog/pull/79) is live at
[app.warthog.com.au](https://app.warthog.com.au). Application source
`b02f029b20c25615a86437a7f80914848043b5ad` runs as `warthog--r46571415957a1`.

The [browser acceptance](pwa-device-acceptance-2026-12-01.md) found that WebKit did not focus a
tapped menu button, so dismissing the mobile drawer could leave focus on the document. The opener
now receives focus before the native dialog opens, allowing the dialog to restore it consistently.
The twelve targeted Chromium/WebKit navigation checks passed after the correction.

## Validation and release

- **Browser acceptance:** 473 checks passed: 245 against public production pages, 216 local
  signed-in checks using synthetic data, and 12 navigation regression checks. Physical phone
  acceptance remains open; the browser report describes the exact coverage and limitations.
- **Local source checks:** all nine AppShell tests and TypeScript checking passed.
- **CI:** [source checks](https://github.com/Orlev01/warthog/actions/runs/46569597931) passed all four
  Linux Node 22/PostgreSQL 16 shards, delivery guards and Terraform validation.
  [Main checks](https://github.com/Orlev01/warthog/actions/runs/46570924998) reused the identical
  passing source tree and pinned base.
- **Image:** [publication](https://github.com/Orlev01/warthog/actions/runs/46570953321) produced
  `crwarthogprodauee854.azurecr.io/warthog@sha256:a2b24b2d83df1d67f27124bde5b4ee298e1077601e5a316c5c50d9c042859e68`
  from the verified `node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb`.
  The final image is linux/amd64, runs as UID 1000, and has no setuid/setgid executables under
  `/usr/bin` or `/usr/sbin`. The lockfile, 99 migrations, 107 catalogue entries and 81 brands match
  source. No migrations or dependencies were added.
- **Scan:** the 254 OS package/advisory identities and installed versions match the previous image;
  no application-package advisories were reported. Three existing GnuTLS advisories
  (`CVE-2026-127039`, `CVE-2026-127040`, `CVE-2026-127231`) were re-rated from UNKNOWN to MEDIUM.
  No new advisory identity or package change was introduced.
- **Deployment:** [release 46571415957](https://github.com/Orlev01/warthog/actions/runs/46571415957)
  completed the established stop/wait/start, database ownership, singleton and HTTPS checks.
  The reviewed pre-release configuration fingerprint was
  `a10e1c1df971dbf810d7457ad292fef59786bb7163a6b12e2c1e1e5a43d29832`.
  Independent verification confirmed one healthy replica, explicit 100% traffic and zero old
  replicas. The configuration matches the reviewed state apart from image, revision suffix and
  traffic target. A transient Azure connection reset during the first inventory read was retried;
  the complete inventory then passed.
- **Live probes:** 96/96 before and after, plus 14/14 targeted PWA checks after deployment.
- **Runner:** a fresh private runner used the existing profile. Its plan contained 11 creates,
  no deletes and no replacements. VM/network restrictions, tools, Key Vault TLS and private
  PostgreSQL DNS/certificate validation passed before registration. Teardown and independent checks
  confirmed no runner group, resources, role assignments, shared-subnet NAT attachment or GitHub
  runner remained.

Private release evidence is retained at
`worktrees/warthog-pwa-release/.delivery/pwa-focus-release-2026-12-01`. Browser evidence is in the
adjacent `pwa-acceptance-2026-12-01` directory. Raw configuration, billing records, runner state and
synthetic credentials are excluded from Git.

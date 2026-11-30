# PWA polish release — 30 November 2026

PR [#78](https://github.com/Orlev01/warthog/pull/78) is live at
[app.warthog.com.au](https://app.warthog.com.au). Application source
`65663e58fb3f0280012d90d9799bd5bd5982292a` runs as `warthog--r46326126823a1`, with one
healthy replica, explicit 100% traffic and zero old replicas. The founder explicitly requested
deployment of all completed PWA fixes.

## What shipped

- Installation and notification setup recover from dismissal, timeouts and failed registration.
  Already registered devices stop repeating setup prompts; new phones still get guidance.
- Notification and protected-page destinations survive sign-in, including the exact reminder record.
  Expired sessions offer safe sign-in recovery without replaying an action.
- Inbox refreshes on return and reconnect, stages new data while the person is working, and preserves
  drafts, passkey checks, recovery phrases, selected tabs and visible outcome feedback.
- Mobile dialogs follow their keyboard/reading order. The package editor adapts its pinned controls
  to short viewports and the software keyboard.

The [audit](pwa-polish-2026-11-28.md) records every addressed finding and phone acceptance steps.
There are no new migrations (99 total), dependencies, production settings or persistent infrastructure changes.
Signed-in data and approval submissions remain uncached offline, as specified in `brief.yaml`.

## Verification

- [Source CI](https://github.com/Orlev01/warthog/actions/runs/46322554756) passed all four Linux
  Node 22/PostgreSQL 16 shards, delivery guards, Terraform validation and final attestation.
  [Main CI](https://github.com/Orlev01/warthog/actions/runs/46325669625) reused the identical passing
  source tree and pinned base. The 35 formerly socket-blocked local checks also passed.
- [Image publication](https://github.com/Orlev01/warthog/actions/runs/46325742643) produced
  `crwarthogprodauee854.azurecr.io/warthog@sha256:f1a145491cc185019e72beaf90bdca54dc7aaff597725c470835c0a4b591386b`.
  It uses the tested `node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb`.
  The final linux/amd64 image runs as UID 1000, has no setuid/setgid executables in `/usr/bin` or
  `/usr/sbin`, and matches the source lockfile, 99 migrations, 107 catalogue entries and 81 brands.
- The image scan has no application-package advisories. It retains the previous OS findings and
  adds four package pairs for LOW `CVE-2026-137898`, with no package-version changes.
  [Debian's advisory](https://security-tracker.debian.org/tracker/CVE-2026-137898) states Debian does
  not build PAM with the required libeconf runtime support. Inspection confirms no libeconf package
  or `pam_env.so` dependency in this candidate; the vulnerable configuration is absent.
- [Production release](https://github.com/Orlev01/warthog/actions/runs/46326126823) succeeded using
  the existing stop/wait/start and database ownership checks. Independent verification confirmed
  the exact image, one healthy replica, 100% traffic and no old replicas. The configuration matches
  the pre-release fingerprint `68459b5a8fcbc1f7beb955eb490aa6e0008f4190cde8dba42cceda1ae9b6398b`
  apart from image, revision suffix and traffic target.
- Public/synthetic probes passed **96/96 before and after**. Additional production PWA probes passed
  **14/14**: exact protected-page/query destinations survive the sign-in redirect, caller-supplied
  return metadata is overwritten, the deployed service worker matches source, and the standalone
  manifest and three install icons are served correctly.
- The private runner used the existing reviewed profile, with 11 creates and no replacements or
  deletions in its plan. VM/network restrictions, tools, Key Vault TLS and private PostgreSQL
  DNS/certificate validation passed before registration. Teardown completed; independent checks found
  no runner resource group, resources, role assignments, shared-subnet NAT attachment or GitHub runner.

## Remaining device acceptance

Physical iOS/Android installation, passkeys, real push delivery and keyboard/foreground behaviour
have not been exercised on phones. The production probes and automated regression suite do not
establish those outcomes. Use the audit's test-account checklist for that acceptance.

Private evidence is retained at
`worktrees/warthog-pwa-release/.delivery/pwa-2026-11-30` in the local repository. It includes the
image manifest/scan, reviewed runner plan, before/after configuration and replicas, workflow logs,
and probe results; raw configuration, billing and runner state are not published.

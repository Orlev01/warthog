# Vault details release — 11 December 2026

PR [#85](https://github.com/Orlev01/warthog/pull/85) is live at
[app.warthog.com.au](https://app.warthog.com.au). Application source
`fa5a6f95cef50a679a535842df9766d9d9e5f866` runs as `warthog--r48714706947a1`.

## What shipped

The founder asked for three changes:

- About you's everyday details should cover far more.
- Protected details should be one document per type, like cards.
- Document scans should be kept.

The moving date should go everywhere. The decision is recorded in
[vault details](../adr/vault-details.md).

- **Everyday details.**
  - **New kinds:** title, pronouns, date of birth, sex, place of birth, nationality,
    relationship status, emergency contact, website, occupation, employer, height, weight,
    shoe/top/pants/dress/ring size, dietary requirements and accessibility needs.
  - **Inputs:** each kind gets its own input.
  - **Checks:** the server checks that a date of birth is real and not in the future, and that a
    choice is one of its options.
  - **Remove:** every everyday detail can be removed.
- **Protected documents.**
  - **Types:** passport, driver licence, Medicare card, proof of age card, birth/citizenship
    certificate, visa, national ID, car registration, date of birth or something else.
  - **Issuer:** a plaintext country or Australian state.
  - **Fields:** every printed field, all optional, sealed together on the device.
  - **Open:** saved details open on the device to read, edit and re-save. Legacy single values
    open in the first field.
- **Files.**
  - Images and PDFs, up to 10 MiB and ten per detail.
  - Sealed with the vault key before upload, and downloaded owner-only from
    `/api/vault/files/<id>`.
  - Never released to agents and not exported.
  - Their blobs are deleted on detail removal, vault reset, purge and restore.
- **Release.** An approved release sends a document's fields as JSON. Notes and files stay in
  the vault, and each released field is fingerprinted for activity redaction.
- **Moving date removed** from:
  - addresses and the household shared address;
  - agent suggestions and get_context;
  - billing order and export/import;
  - the built-in skills ("Filling in my details" and "Building a profile", both version 2);
  - the brief.
- **Website.** The privacy policy says document scans are encrypted on the device too.

**Migration 0129 (100 in total).**

- **Drops** `identity_fields.moving_on`, and `household_shared_address.upcoming` and
  `moving_on`.
- **Widens** the identity kind and protected type checks. Every earlier value is still allowed.
- **Adds** `high_tier_fields.issuer` and `UNIQUE (user_id, id)`.
- **Creates** `protected_files`, with a composite FK to the owner's detail, `ON DELETE CASCADE`,
  app grants and a purge column grant.

**Not readable by the previous runtime.** The previous image selects the dropped columns, so a
rollback to it means fixing forward. Migration 0121 (several-accounts release) set the precedent
for a destructive drop. No page ever set a household upcoming address. Moving dates on postal
addresses are dropped, as the founder asked.

## Validation and release

- **CI:**
  - [Source checks](https://github.com/Orlev01/warthog/actions/runs/48711883314) passed for tree
    `90e81b24` on `node:22-bookworm-slim@sha256:bb1bfa8e…`, the tag's new digest. Locally,
    7292/7292 tests and the typecheck passed.
  - [Main checks](https://github.com/Orlev01/warthog/actions/runs/48713247087) reused the
    identical tree.
- **Image:** [publication](https://github.com/Orlev01/warthog/actions/runs/48713263559) produced
  `crwarthogprodauee854.azurecr.io/warthog@sha256:b3151b6e47884fd902e747b86e28f8745dde2f61a37632c440fb228c3bc10f08`.
  - It was built on the previously verified base
    `node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb`,
    not the tag's new digest, so this release changes only the application. The image run
    re-ran the full checks on that base, and they passed.
  - It is linux/amd64, runs as UID 1000, and has no setuid/setgid executables.
  - The lockfile, 100 migrations, 108 catalogue entries and 81 brands match source.
  - No configuration, infrastructure or dependencies were added.
- **Scan:** Trivy 0.76.2 (release archive checksum verified), with the
  [fast-xml-parser release](fast-xml-parser-release-2026-12-07.md) scan as the baseline.
  - **No non-OS findings** (256 identities).
  - **Package versions:** the base layers are identical, and no package version changed.
  - **Added:** nine pairs, all newly published advisories against unchanged packages:
    - **CVE-2026-136270** (HIGH): a glibc privilege escalation in AT_SECURE (setuid/setgid)
      programs through `OUTPUT_CHARSET`. Debian fixed it in `2.36-9+deb12u15`.
      - It is not reachable here: the image has no setuid/setgid executables and runs as UID 1000.
      - The previous live image carries the same glibc.
    - **Unfixed glibc and perl-base entries:** CVE-2026-145112, CVE-2026-146837, CVE-2026-146838
      and CVE-2026-148636, all rated UNKNOWN, with no fix yet.
  - **Removed:** none.
- **Deployment:** [release 48714706947](https://github.com/Orlev01/warthog/actions/runs/48714706947)
  completed the established stop/wait/start, database ownership, singleton and HTTPS checks.
  - The outage lasted from 04:44 to 04:49 UTC. Pending in-memory releases were discarded.
  - Readiness follows the startup migrations; health reports config and database ok.
  - The reviewed pre-release configuration fingerprint was
    `1b06e1ebb599f1f4dfab0c72b07e189fdcdf159613eb6b27a4d656552e985049`. It is identical to the
    state #84 left (`live-after.json` of the previous release).
  - Independent verification confirmed one healthy replica, explicit 100% traffic, zero old
    replicas and a configuration unchanged apart from image and revision.
- **Live probes:** 100/100 before and 104/104 after. The four new checks:
  - About you sends a signed-out visitor to sign in.
  - A protected-file download without a session is 401 with no file, both for a well-formed id and
    a malformed one.
  - The privacy policy names document scans.
- **Runner:** a fresh private runner used the existing profile (Ubuntu 24.04.202610250, runner
  2.338.2).
  - Its plan contained 11 creates, no deletes and no replacements.
  - VM/network restrictions, tooling, Key Vault TLS and private PostgreSQL DNS/certificate
    validation passed before registration.
  - Teardown removed every resource. Independent checks confirmed no runner group, resources, role
    assignments, shared-subnet NAT attachment or GitHub runner remained.

## Open

- **Browser check.** A signed-in production check with a synthetic account: add a passport with
  a file, open it on the device, download the file, and approve a release of it. Locally the
  controller, action and storage tests cover this, but no real browser has clicked through
  save-then-open.
- **Base refresh.** Moving to a Node base with glibc `2.36-9+deb12u15`. The tag's current digest
  `bb1bfa8e…` is the candidate; it needs its own OS review.
- **Files for agents.** Releasing files to agents would need a release channel for megabytes.

Private release evidence is retained in
`release-evidence/2026-12-11-vault-details-fa5a6f9`. Raw configuration, runner state and
Terraform data are excluded from Git.

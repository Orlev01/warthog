# Shop connector release — 2 December 2026

PR [#83](https://github.com/Orlev01/warthog/pull/83) is live at
[app.warthog.com.au](https://app.warthog.com.au). Application source
`6c823950e6ec74bffdb9d396e310821c07a51b15` runs as `warthog--r46822455039a1`.

The release adds Shop, which finds and buys from Shopify stores without a sign-in. It also points
Shopify at its store-admin server. The card-data guard now applies to every provider-hosted tool,
not only Shop. The privacy policy gains a "Shopping through Shop" section. The pre-merge acceptance
is in the [Shop connector acceptance report](shop-connector-acceptance-2026-12-02.md).

## Validation and release

- **CI:**
  - [Source checks](https://github.com/Orlev01/warthog/actions/runs/46792655130) passed for tree
    `b8108986`. The branch was 0 commits behind main `bb93041`, so the merged main has the same tree.
  - [Main checks](https://github.com/Orlev01/warthog/actions/runs/46821742699) reused the identical
    passing tree.
- **Image:** [publication](https://github.com/Orlev01/warthog/actions/runs/46821915617) produced
  `crwarthogprodauee854.azurecr.io/warthog@sha256:f57c548e12880538542c59de1f33deb0df1a38d4a38d25f458fc59794be64312`.
  - It was built from the verified
    `node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb`.
  - It is linux/amd64, runs as UID 1000, and has no setuid/setgid executables.
  - The lockfile, 99 migrations, 108 catalogue entries (Shop added) and 81 brands match source.
  - No migrations, configuration, infrastructure or dependencies were added.
- **Scan:** 255 identities. The OS packages and installed versions match the previous image.
  - Six OS entries were re-rated from UNKNOWN to MEDIUM, with no package change:
    - libc-bin/libc6 `CVE-2026-121758`
    - libc-bin/libc6 `CVE-2026-124024`
    - login/passwd `CVE-2026-135901`
  - One application advisory is newly reported: `fast-xml-parser` 5.12.0, `CVE-2026-141469`
    (MEDIUM, availability only, fixed in 5.12.1).
    - It was published on 1 December at 21:17 UTC, after the previous scan.
    - `package-lock.json` hasn't changed since 12 November, so the previous image had the same
      version. This release doesn't introduce it.
    - It arrives only through `@azure/storage-blob` → `@azure/core-xml`, which parse Azure Blob
      responses, not user input.
    - A lockfile bump to 5.12.1 is the follow-up.
- **Deployment:** [release 46822455039](https://github.com/Orlev01/warthog/actions/runs/46822455039)
  completed the established stop/wait/start, database ownership, singleton and HTTPS checks.
  - The reviewed pre-release configuration fingerprint was
    `a9eed25efe71efe5a43e5c55feb26d80e8f5ed103210873493508d00f4fd1ddd`. It was taken again just
    before dispatch and was unchanged.
  - Independent verification confirmed one healthy replica, explicit 100% traffic, zero old
    replicas and an unchanged configuration.
- **Live probes:** 99/99 before and 100/100 after. The new check confirms the privacy policy's
  Shopping through Shop section.
- **Runner:** a fresh private runner used the existing profile.
  - Its plan contained 11 creates, no deletes and no replacements.
  - VM/network restrictions, tooling, Key Vault TLS and private PostgreSQL DNS/certificate
    validation passed before registration.
  - Teardown destroyed 10 resources. Independent checks confirmed no runner group, resources, role
    assignments, shared-subnet NAT attachment or GitHub runner remained.
- **Not checked before release:** the admin Requests page. The arrival sweep emails anyone whose
  open request matches Shop's name or aliases.
- **Production smoke test:** pending. The founder needs to connect Shop in the app first; then one
  `shop__search_catalog` read runs through an agent.

Private release evidence is retained in
`release-evidence/2026-12-02-shop-connector-6c82395`. Raw configuration, runner state and Terraform
data are excluded from Git.

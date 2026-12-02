# Ask-for-more-detail release — 2 December 2026

PR [#82](https://github.com/Orlev01/warthog/pull/82) is live at
[app.warthog.com.au](https://app.warthog.com.au). Application source
`030031c52d8aaa7a0fd7de67132271e5b26f8c57` runs as `warthog--r46826264693a1`.

The release fixes what happens after the person asks for more detail on a held request. On 30
November ChatGPT held a calendar invite and ended its reply while it was pending, so the founder's
question (a new title, and the guest count) never reached it.

- **Agents:** check_approval and MCP Tasks now return a `next` with a `more_detail` result. It says
  the request won't go ahead as it is, that a changed request is a new one waiting for approval
  again, and that a question gets answered in the agent's reply. The house rule points to it.
- **Inbox:** the notice, form hint and History line say the agent sees the question the next time it
  checks with Warthog, and to ask it in its chat to check Warthog if it doesn't come back.
- **Invites:** the guest line reads "N guests plus you", or "including you" when the person's own
  calendar address is a guest.
- **Docs:** the [approval continuation ADR](../adr/approval-continuation.md) gains "Ask for more
  detail". The technical design no longer describes the unexposed `in_reply_to` reply as an agent
  feature.

## Validation and release

- **CI:**
  - [Source checks](https://github.com/Orlev01/warthog/actions/runs/46824391192) passed for tree
    `80a97c6e`, after main `60bb5b5` (with #83 and its record) was merged into the branch. Locally,
    7256/7256 tests and the typecheck passed on the merged branch.
  - [Main checks](https://github.com/Orlev01/warthog/actions/runs/46825750634) reused the identical
    passing tree.
- **Image:** [publication](https://github.com/Orlev01/warthog/actions/runs/46825851247) produced
  `crwarthogprodauee854.azurecr.io/warthog@sha256:bc51d986a51eff905a23e7b83ffa4098bed5dfa035e5cd6329cbb60622397d63`.
  - It was built from the verified
    `node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb`.
  - It is linux/amd64, runs as UID 1000, and has no setuid/setgid executables.
  - The lockfile, 99 migrations, 108 catalogue entries and 81 brands match source.
  - No migrations, configuration, infrastructure or dependencies were added.
- **Scan:** 255 identities, the same as the previous release's scan: nothing added or removed.
  `fast-xml-parser` CVE-2026-141469 remains as recorded in the
  [Shop connector release](shop-connector-release-2026-12-02.md).
- **Deployment:** [release 46826264693](https://github.com/Orlev01/warthog/actions/runs/46826264693)
  completed the established stop/wait/start, database ownership, singleton and HTTPS checks.
  - The reviewed pre-release configuration fingerprint was
    `841afbaf2348b96b0b6ffafc1c64448d95c7ace695f53174d8cd737a2be677a1`. It was taken again just
    before dispatch and was unchanged.
  - Independent verification confirmed one healthy replica, explicit 100% traffic, zero old
    replicas and an unchanged configuration.
- **Live probes:** 100/100 before and 100/100 after.
- **Runner:** a fresh private runner used the existing profile.
  - Its plan contained 11 creates, no deletes and no replacements.
  - VM/network restrictions, tooling, Key Vault TLS and private PostgreSQL DNS/certificate
    validation passed before registration.
  - Teardown destroyed 10 resources. Independent checks confirmed no runner group, resources, role
    assignments, shared-subnet NAT attachment or GitHub runner remained.
- **Production check:** get_context through the claude.ai Warthog connector returns the new
  pending-approval rule ("If they ask for more detail, follow check_approval's next").
- **Not yet checked in a real app:** an agent receiving a `more_detail` result and sending a changed
  request. The founder can try it in ChatGPT with a held invite.

Private release evidence is retained in
`release-evidence/2026-12-02-approval-more-detail-030031c`. Raw configuration, runner state and
Terraform data are excluded from Git.

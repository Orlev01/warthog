# Claude Code loopback redirect release — 1 December 2026

PR [#80](https://github.com/Orlev01/warthog/pull/80) is live at
[app.warthog.com.au](https://app.warthog.com.au). Application source
`78178a144e458017948efa545eb048950b8df5c7` runs as `warthog--r46592867318a1`.

Claude Code (the CLI, `/mcp` → Authenticate) could not connect: every attempt ended on Warthog's
"We can't connect this agent" page. Claude Code registers by CIMD
(`https://claude.ai/oauth/claude-code-client-metadata`) with portless loopback callbacks,
`http://localhost/callback` and `http://127.0.0.1/callback`, and then asks for
`http://localhost:<ephemeral port>/callback`. The authorize check compared the redirect URI as an
exact string, while RFC 8252 §7.3 requires any port on a loopback redirect.

`redirectUriMatches` now drops only the port of an http `localhost` / `127.0.0.1` authority.
- The path, query, host and scheme are still compared exactly, with no normalisation.
- Userinfo and longer-host tricks never match, and https URIs are never port-relaxed.
- The token endpoint still compares against the exact URI bound to the code.
- Agents connected through claude.ai were never affected, because they use an https callback.

## Validation and release

- **Reproduction:** before the release, a signed-out production GET with Claude Code's `client_id`
  went to sign-in for `http://localhost/callback` but got the 400 page for
  `http://localhost:54321/callback`.
- **Local source checks:** the new authorize tests fail on the previous `authorize.ts` and pass with
  the fix. The full `npm test` passed 7202/7202, before and after merging main into the branch.
  TypeScript checking passed.
- **CI:**
  - [Source checks](https://github.com/Orlev01/warthog/actions/runs/46591319872) passed all four
    Linux Node 22/PostgreSQL 16 shards, the delivery guards and Terraform validation, for tree
    `4c7de0a`.
  - [Main checks](https://github.com/Orlev01/warthog/actions/runs/46592363009) reused the identical
    passing tree.
- **Image:** [publication](https://github.com/Orlev01/warthog/actions/runs/46592421648) produced
  `crwarthogprodauee854.azurecr.io/warthog@sha256:30ee2b7b7d98ff2e5e4c930fb3ff863f8fabff6f5e4d3525cfd110deb8718339`.
  - It was built from the verified
    `node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb`.
  - It is linux/amd64, runs as UID 1000, and has no setuid/setgid executables.
  - The lockfile, 99 migrations, 107 catalogue entries and 81 brands match source.
  - No migrations or dependencies were added.
- **Scan:** the 254 OS package/advisory identities, installed versions and severities match the
  previous image exactly. No application-package advisories were reported.
- **Deployment:** [release 46592867318](https://github.com/Orlev01/warthog/actions/runs/46592867318)
  completed the established stop/wait/start, database ownership, singleton and HTTPS checks.
  - The reviewed pre-release configuration fingerprint was
    `a95a3fd1972554e6049bda12847f93c0d5cd97622ad97131eee245dd64420126`. It was taken again just before
    dispatch and was unchanged.
  - Independent verification confirmed one healthy replica, explicit 100% traffic, zero old replicas
    and an unchanged configuration.
- **Live probes:** 96/96 before and 99/99 after. The three new checks:
  - Claude Code's `http://localhost:54321/callback` and `http://127.0.0.1:8976/callback` now reach
    sign-in.
  - A changed path still gets Warthog's own 400 page.
- **Runner:** a fresh private runner used the existing profile.
  - Its plan contained 11 creates, no deletes and no replacements.
  - VM/network restrictions, tooling, Key Vault TLS and private PostgreSQL DNS/certificate
    validation passed before registration.
  - Teardown destroyed 10 resources. Independent checks confirmed no runner group, resources, role
    assignments, shared-subnet NAT attachment or GitHub runner remained.

Private release evidence is retained in
`release-evidence/2026-12-01-loopback-redirect-78178a1`. Raw configuration, runner state and
Terraform data are excluded from Git.

# PWA audit and polish

Warthog's existing installable web app, responsive navigation, Web Push and device-held vault
remain the foundation. All code findings from the three focused audits and the follow-up integration
review have been addressed on `codex/warthog-pwa-polish`, based on `f9cfe79` on 28 November 2026.
The initial pass is commit `0cbf844`; the follow-up completes the remaining findings below.

## Findings addressed

| Finding | Implemented behaviour |
| --- | --- |
| Installation event reused after dismissal | Consume each event once, prevent duplicate taps, report dismissal/failure and track installation/display-mode changes. |
| Installation guidance absent on some phones/tablets | Android receives manual browser-menu instructions without a captured install event; touch capability identifies desktop-style iPads. |
| Permission mistaken for completed notification setup | Permission plus a failed server save remains retryable. Concurrent setup attempts are prevented. |
| Notification setup waits indefinitely for worker activation | Stop after 15 seconds with retry feedback; late activation cannot continue the failed attempt. |
| Repeated setup prompts on registered devices | Match the current browser subscription against the member's active endpoint fingerprints. Permission alone is insufficient. Reading registration never silently registers a removed device. |
| No setup prompt on a new phone after account setup is complete | Home still mounts device setup guidance for completed accounts; confirmed devices suppress the redundant prompt. |
| Notification or protected-page destination lost after session expiry | Preserve validated internal path/query through sign-in across protected pages. The proxy overwrites caller-supplied return metadata. Intentional sign-out/account-deletion redirects and provider OAuth callbacks remain unchanged. |
| Exact reminder record lost through sign-in | The worker adds a validated opaque record ID to the query. The page restores that record after auth and tab normalization, while accepting legacy hash links. |
| Inbox stale after returning or reconnecting | Read fresh data on foreground/reconnect/back-forward restoration, with an explicit refresh control. Queue at most one follow-up read when an event arrives during a request. |
| Refresh could interrupt active work, including work begun during a slow response | Stage results until inputs, decisions, passkey checks and recovery-phrase disclosure are idle. Commit synchronously after that check. Expired background sessions return a sign-in notice instead of redirecting away from active work. |
| Background reads could suppress fallback alerts before requests appeared | Background reads leave requests unopened; ordinary page visits retain existing viewed tracking. A staged update cannot mark an unseen request as viewed. |
| Refreshed notification outcome could move into a hidden tab | Keep the outcome notice above the panels, preserve the chosen tab, provide View in History, and avoid focusing hidden rows or stealing focus on a background update. |
| Expired vault/step-up session reported as a wrong factor | Use typed expiry outcomes, clear sensitive inputs and offer Sign in again. Invalid passkey assertions/TOTP codes remain retryable factor failures. |
| Mobile dialogs reverse their controls | Align visual and DOM order in six legacy dialogs, preserving confirmation and focus behaviour. |
| Package editor chrome crowds short or keyboard-constrained viewports | Follow visual viewport changes; pin header/footer only when measured space leaves sufficient editing room. Otherwise the complete editor scrolls. Native dismissal, drafts and pinch zoom remain supported. |

Background refresh uses the existing authenticated, member-scoped loader. It cannot approve, deny,
release or replay a submission. Original server actions remain directly attached to forms, including
before hydration. Fresh snapshots also clear optional data removed since the initial page load.

Offline caching is not a missing requirement: `brief.yaml` explicitly sets `offline: false`.
This work adds no persistent cache of signed-in pages, vault values or approval submissions.

## Verification and limits

Regression checks cover installation/push lifecycle, active/expired/removed/cross-member device
registrations, auth expiry and safe return paths, slow-refresh/input races, reconnects, real database
viewed tracking, notification outcome visibility, reminder-to-sign-in round trips, form submission
activity and editor viewport calculations. TypeScript and diff whitespace checks pass. Independent
integration review found no remaining blocking code issue after the follow-up fixes.

The initial full-suite run completed 7,200 tests: **7,180 passed, 11 failed and 9 were cancelled**.
The failures were the existing socket-dependent PostgreSQL probes and guarded-fetch fixtures denied
by the sandbox (`EPERM`); the whole-app boot hook also could not allocate loopback, cancelling its
nine child checks. On 30 November, with full local access, all **35 checks** in the affected files
passed, including production boot. The [remote release checks](https://github.com/Orlev01/warthog/actions/runs/46322554756)
also passed on the final source `ec19a803`: four Linux Node 22/PostgreSQL 16 shards, delivery guards,
Terraform validation and the final attestation. [Main's checks](https://github.com/Orlev01/warthog/actions/runs/46325669625)
passed after the merge, reusing that identical source tree and pinned base image.

The production build succeeded before boot port allocation failed. Both `.next/BUILD_ID` and the
standalone server were emitted, and the build is newer than every application source. The final
TypeScript check also passed. Full-run log: `/tmp/warthog-pwa-all-fixes.log`.

Automated checks do not establish real iOS/Android installation, passkey, notification delivery or
keyboard behaviour. The initial local socket restriction was resolved; the computer-use browser
host and physical phones were unavailable. Source and render tests are not a substitute for the
phone acceptance below.

PR [#78](https://github.com/Orlev01/warthog/pull/78) was merged and deployed on 30 November at the
founder's explicit request. See the [release record](pwa-polish-release-2026-11-30.md) for the exact
image, production checks and remaining device acceptance.

## Phone acceptance still outstanding

Use a test account on one physical iPhone and one Android phone; include iPad if supported. Record
OS/browser version and whether the app opened in the browser or from its installed icon.

1. Install from a fresh visit; dismiss, return and retry. Confirm the installed app stops repeating
   installation instructions.
2. Enable notifications, deny permission, recover after changing permission and retry a failed save.
   Check a confirmed device, a removed device and a new phone on a fully set-up account. Send a test
   notification and verify the device appears in notification settings.
3. Tap approval and record reminders while signed in and after session expiry. Confirm the exact
   request/record opens after login. Repeat for decided, expired or missing items.
4. Change requests from a second client and resume/reconnect. With a deliberately slow response,
   start typing or begin a passkey check before it returns. Confirm the result waits without losing
   input, moving focus or replaying a decision. Verify an opened request moving into History remains
   clearly explained on the selected tab.
5. Complete and cancel passkey sign-in, sensitive-action checks and vault unlock; exercise supported
   fallback methods. Expire the session during these steps and check the safe sign-in recovery path.
   Confirm a new recovery phrase stays visible until saved.
6. Check narrow widths, short landscape, long values, dialogs, drawer focus/dismissal, tabs and final
   form controls. Include light/dark appearance, text zoom, pinch zoom and an open software keyboard.
7. Return from external connector sign-in into the installed app. Check session boundaries and recovery
   when the operating system opens a separate browser window.
8. Lose connectivity during a request; verify clear failure feedback and no false success or duplicate
   decision on retry. Reopen after deployment and confirm the current interface loads.

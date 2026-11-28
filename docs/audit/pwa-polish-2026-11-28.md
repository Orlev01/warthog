# PWA audit and first polish pass

Warthog already has an installable web app, responsive navigation, Web Push and device-held vault
encryption. The immediate work is to make installation and returning to a request dependable.
This first pass covers installation and notification setup, mobile dialog controls, and sign-in
return destinations. Three focused reviews were consolidated into one patch on
`codex/warthog-pwa-polish`, starting from `f9cfe79` on 28 November 2026.

## Findings addressed

| Finding | User impact | Change |
| --- | --- | --- |
| Notification destination lost after session expiry | Signing in after tapping an approval opened Home instead of the request. | Preserve the validated path and query through sign-in for Inbox, Life admin and sign-in requests. The proxy overwrites the internal destination header; authentication and account scope remain enforced. |
| Installation event reused | Repeated taps after dismissing the browser's prompt silently did nothing. | Consume each event once, prevent duplicate taps, show dismissal/failure feedback, and respond to installation/display-mode changes. |
| Installation guidance absent on some phones/tablets | Android had no instructions without a captured install event; desktop-style iPads were treated as Macs. | Show manual Android browser-menu instructions and use touch capability alongside the user agent for iPad guidance. |
| Permission mistaken for completed notification setup | Granting permission followed by a failed server save left no recovery prompt after reload. | Offer explicit setup when permission is granted but registration has not been confirmed; retain retry feedback and prevent concurrent attempts. |
| Notification setup waits indefinitely for worker activation | A worker that never activated left setup spinning. | Stop waiting after 15 seconds with retry feedback, clear the timer and prevent late activation from resuming the failed attempt. Permission still starts within the user's original tap. |
| Mobile dialogs reverse their controls | Visual order disagreed with keyboard order and the initially focused safe choice. | Keep the existing DOM order in six legacy dialog components; preserve desktop layout, confirmation handlers and focus behaviour. |

The return destination is navigation only: signing in never replays an approval or releases a vault
value. Life admin's tab/query is retained, but a `#record` fragment is not available to the server and
still needs a separate handoff to restore the exact record after login.

## Next priorities

| Priority | Finding and evidence | Recommended next change |
| --- | --- | --- |
| Medium | [Inbox](../../src/components/inbox/inbox-view.tsx) loads requests once; countdowns update but returning to the app does not refresh lists or counts. | Add foreground/reconnect freshness with an explicit guard for active decisions, passkey ceremonies and drafts. Verify two-device changes and session expiry. |
| Medium | [Vault approval](../../src/components/inbox/release-approve.tsx) treats an expired session during unlock as an unlock-method failure; [step-up](../../src/components/ui/confirm-its-you.tsx) also gives generic retry feedback. | Distinguish unauthenticated responses and offer sign-in with a safe return destination. Do not alter encryption, retain plaintext or replay an approval after login. |
| Medium | Other protected page loaders still contain bare sign-in redirects. | Extend the shared return-path helper to those navigation paths after the notification entry points are verified. Do not carry provider OAuth callback codes through a fresh login. |
| Low | Home cannot distinguish an already registered device from a granted permission alone. | Reuse the notification settings' endpoint fingerprint matching to suppress repetitive setup prompts without silently re-registering removed devices. |
| Needs browser evidence | The [package editor](../../src/components/skills/package-editor.tsx) has a sticky header and footer that may compete for space on short screens with long descriptions. | Check landscape and an open keyboard before changing the layout. |

Offline caching is not a missing requirement: `brief.yaml` explicitly sets `offline: false`.
Do not cache signed-in pages, vault values or approval submissions as part of mobile polish.

## Verification and limits

Focused automated checks passed: 36 installation/push-subscription tests, 25 auth/proxy/return-path
tests, 73 dialog-related tests and 23 existing manifest/service-worker tests. TypeScript and diff
whitespace checks passed. An independent review of the patch found no blocking issue.

The full-suite attempt ran 7,160 tests: 7,140 passed, 11 failed and 9 were cancelled. Failures were
limited to socket-dependent tests: PostgreSQL connection probes and guarded-fetch integration fixtures
received `EPERM` from the sandbox, and the whole-app boot suite's loopback allocation failed, cancelling
its nine child checks. The production build completed before that allocation failed and emitted
`.next/BUILD_ID` and the standalone server. The built artifact is newer than every changed application
source file. The final 36 lifecycle checks were also rerun after the last lifecycle changes and passed.
This is not a fully green release check; rerun the network/boot checks in an environment that permits
local sockets. Full-run log: `/tmp/warthog-pwa-tests.log`; final lifecycle log:
`/tmp/warthog-pwa-lifecycle-final.log`.

Source review and automated checks establish the behaviour of the implemented helpers and controls.
They do not establish real iOS/Android installation, passkey, notification delivery or keyboard behaviour.
Browser validation could not run in this environment: the local preview was denied permission to bind
`127.0.0.1:3277`, and the computer-use browser host was unavailable.

The patch is local and has not been deployed. Keep phone acceptance separate from automated checks.

## Phone acceptance before release

Use a test account on one physical iPhone and one Android phone. Include iPad if it is in the supported
device set. Record OS/browser version and whether the app was opened in the browser or from its icon.

1. Install from a fresh browser visit; dismiss the prompt, return and retry. Confirm the installed app
   opens Home without repeating installation instructions.
2. Enable notifications, deny permission, recover after changing permission, and retry a failed setup.
   Send the existing test notification and confirm the device appears in notification settings.
3. Tap an approval notification while signed in and after session expiry. Sign in and confirm the exact
   request opens. Repeat with a request that was already decided or has expired.
4. Lock the phone, create/decide a request from another client, then reopen the app. Check freshness and
   that an in-progress decision or draft is not discarded.
5. Complete and cancel passkey sign-in, a sensitive-action check and vault unlock. Exercise the supported
   fallback without changing or losing existing vault data.
6. Check drawer focus and dismissal, dialogs, long values, tabs and final form controls at narrow widths
   and in short landscape. Include light/dark appearance, text zoom and an open software keyboard.
7. Return from an external connector sign-in into the installed app. Confirm session boundaries and a
   clear recovery path if the operating system opens a separate browser window.
8. Lose connectivity during a request. Confirm clear failure feedback and no false success or duplicate
   decision after retry. Reopen after an app deployment and confirm the current interface loads.

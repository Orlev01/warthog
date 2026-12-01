# PWA browser acceptance — 1 December 2026

The follow-up to the [PWA release](pwa-polish-release-2026-11-30.md) completed **473 browser
checks** and found one WebKit navigation focus issue. This change fixes that issue. Physical-phone
acceptance remains outstanding; browser emulation is not evidence of actual installation or push
delivery on iOS or Android.

## Finding and correction

In WebKit, tapping the mobile menu button does not focus it. After opening the drawer this way,
dismissing it could return focus to the document instead of the menu. Keyboard opening already
restored focus correctly. This was reproduced with the drawer closed and after its close event.

The menu now explicitly focuses its opener before calling the native dialog's `showModal()`. Native
focus restoration then handles Escape, the close button and backdrop dismissal consistently.
Desktop resize still transfers focus to the current sidebar link, and navigation closes the drawer.
The correction changes no layout, dependencies, permissions, authentication or production settings.

## Browser evidence

Playwright 1.61.1 used Chromium 149.0.7827.55 and WebKit 26.5, with Android/iPhone device profiles.
Viewports were 320×568, 360×740, 390×844, 768×1024 and short landscape at 844×390, in light and dark
appearance. These are emulated viewports, not measurements from physical devices.

- **Production public pages: 245/245.** Sign-in, signup and recovery loaded without document overflow
  or undersized text inputs. Zoom remained permitted; no undersized visible buttons were observed.
  Reminder destinations survived the sign-in redirect and the link to signup. No uncaught browser
  errors were observed. These checks ran against source `65663e5`, the 30 November deployment.
- **Local signed-in flows: 216/216.** Home, Inbox and Skills fit the same viewport/theme matrix.
  Device-specific installation guidance appeared. Navigation kept page focus within the open
  drawer; focus moving to browser controls was distinguished from focusing the underlying page.
  A synthetic account signed up and authenticated using a virtual passkey, preserving its requested
  destination. A synthetic agent connected through OAuth and created pending requests through MCP.
- **Inbox lifecycle.** Refresh preserved the selected History view. Offline/reconnect left an
  unfinished question intact and deferred refresh. A response deliberately held in flight remained
  staged when typing began before it returned, then applied after the input was cleared and blurred.
  Removing the browser's session cookie did not interrupt an active draft; once idle, the UI offered
  Sign in again with the current destination, without redirecting or replaying an action.
- **Package editor.** Long descriptions and unsaved instructions survived a simulated visual-viewport
  height of 280px. Header/footer became scrollable, the final action remained reachable, and restoring
  the viewport retained the draft. Escape offered Keep editing or Discard changes. This simulation
  checks the viewport handler, not a real software keyboard or pinch gesture.
- **Navigation regression: 12/12.** Both engines passed pointer-open followed by Escape, close-button
  and backdrop dismissal; keyboard opening/dismissal; desktop resize with sidebar focus; and route
  navigation with no focus left inside the closed drawer. The WebKit pointer case failed before the
  opener-focus correction and passed after it.
- **Local source checks:** all nine AppShell tests and TypeScript checking passed.

Signed-in checks used isolated synthetic data and local development outbox delivery. No production
account was created or modified. WebKit used a loopback-only HTTPS bridge for Secure cookies, with
a disposable self-signed certificate and origin mapping to the configured local dev origin.
Production browser checks used normal certificate validation and did not use that bridge.

## Physical-device limits

The paired iPhone 16 was unavailable, no Android device was connected, and no Android emulator was
configured. A fresh iOS 26.5 simulator booted, but Safari WebDriver and opening Safari timed out; it
was shut down and deleted. No simulator acceptance is claimed.

Still required on physical phones: Home Screen installation/removal/reinstallation, real Web Push
permission and delivery, notification taps across session expiry, OS passkey prompts, actual keyboard
and safe-area behaviour, app background/resume, and return from external connector sign-in. Use the
[phone checklist](pwa-polish-2026-11-28.md#phone-acceptance-still-outstanding) with a test account.

Private reports, screenshots and reproducible harnesses are retained under
`worktrees/warthog-pwa-release/.delivery/pwa-acceptance-2026-12-01`. Synthetic credentials and local
database state are excluded from Git. The [focus correction release](pwa-focus-release-2026-12-01.md)
records the production image and deployment evidence.

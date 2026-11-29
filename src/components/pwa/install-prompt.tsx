"use client";

import * as React from "react";
import { Bell, Download, Share } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { readCurrentPushFingerprint, subscribeThisBrowser, type PushSubscriptionJson } from "@/components/settings/push-subscribe";

// E05-S05 — Install and notification-permission prompts.
//
// People are asked to install Warthog and to allow notifications at the right moment,
// each with a plain-language reason — and permission is requested ONLY when the person
// acts, never just because the prompt loaded.
//
// As the sibling auth flows do (createSigninFlow / createFactorControls), the interactive
// BEHAVIOUR lives in a framework-free, injectable CONTROLLER (`createInstallPrompt`) so it
// is testable without a DOM (React component / E2E testing is a per-job ADR). The
// `InstallPrompt` component is a thin binding over the controller.
//
// The platform (iOS vs Android vs other) and the browser APIs are SEAMS: in the browser
// the component reads `navigator.userAgent`, the global `Notification`, whether the app
// is already installed and the captured `beforeinstallprompt` event; a test injects them,
// so detection and behaviour are deterministic with no globals. The browser defaults are
// read AFTER mount (review fix W4.1): the server render and the first client render both
// see no platform and no notification support, so hydration always matches.
//
// Home mounts it next to the set-up checklist (brief: "install the app and turn on
// notifications"). There "Turn on notifications" sets THIS device up for push — the same
// ceremony as Settings → Notifications' "Register this device" — rather than only asking
// for permission, which on its own would leave nothing to push to. Settings → Notifications
// can hide the notification part (`showNotifications={false}`).

// The browser's Notification API shape (its static side), as a seam.
export type NotificationLike = {
  readonly permission: NotificationPermission; // "default" | "granted" | "denied"
  readonly requestPermission: () => Promise<NotificationPermission>;
};

// A captured `beforeinstallprompt` event (Android/Chromium), as a seam.
export type InstallEventLike = {
  readonly prompt: () => Promise<void | { outcome: "accepted" | "dismissed" }>;
  readonly userChoice?: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export type InstallPlatform = "ios" | "android" | "other";

// Setting THIS device up for push (permission first, then the service worker, the
// subscription and the server) as one user action: the outcome codes match
// push-subscribe's, plus a refusal from the server.
export type RegisterDeviceOutcome =
  | { ok: true }
  | { ok: false; reason: "push_unavailable" | "push_denied" | "register_failed" | string };

// Where setting up this device for notifications stands (absent until the person taps).
export type DeviceSetup = "done" | "denied" | "unavailable" | "failed";

export interface InstallPromptDeps {
  readonly userAgent: string; // navigator.userAgent — picks the platform
  readonly maxTouchPoints?: number; // iPadOS may use a desktop-style Mac user agent
  readonly notification?: NotificationLike; // absent ⇒ notifications unsupported
  readonly installEvent?: InstallEventLike | null; // the captured Android install event
  // Optional: sets this device up for push on the person's tap (it asks for permission
  // itself, first). Absent ⇒ the tap only asks for notification permission.
  readonly registerDevice?: () => Promise<RegisterDeviceOutcome>;
  // Optional: the component wires this to re-render after each state change. The
  // controller works standalone (the unit tests) when it is omitted.
  readonly onChange?: () => void;
}

export interface InstallPromptState {
  readonly platform: InstallPlatform;
  readonly notificationPermission: NotificationPermission;
  readonly deviceSetup?: DeviceSetup;
  readonly registering: boolean;
  readonly installState: "idle" | "prompting" | "accepted" | "dismissed" | "failed";
}

// A device set-up outcome → where it stands, in the words the prompt shows.
function deviceSetupOf(outcome: RegisterDeviceOutcome): DeviceSetup {
  if (outcome.ok) return "done";
  if (outcome.reason === "push_denied") return "denied";
  if (outcome.reason === "push_unavailable") return "unavailable";
  return "failed";
}

export interface InstallPromptController {
  getState(): InstallPromptState;
  enableNotifications(): Promise<void>; // the USER ACTION: requests permission ONCE
  promptInstall(): Promise<void>; // the USER ACTION: fires the captured install event ONCE
  setInstallEvent(event: InstallEventLike | null): void;
}

// iPadOS can identify as a Mac when requesting desktop sites. Multi-touch distinguishes
// that installed-web-app platform from a desktop Mac for the manual installation help.
function detectPlatform(userAgent: string, maxTouchPoints = 0): InstallPlatform {
  if (/iphone|ipad|ipod/i.test(userAgent) || (/macintosh/i.test(userAgent) && maxTouchPoints > 1)) return "ios";
  if (/android/i.test(userAgent)) return "android";
  return "other";
}

export function createInstallPrompt(deps: InstallPromptDeps): InstallPromptController {
  const platform = detectPlatform(deps.userAgent, deps.maxTouchPoints);
  // Reflect the browser's CURRENT decision without asking for it (reading permission is
  // not a request). Absent ⇒ there is nothing to ask, so treat it as undecided.
  let notificationPermission: NotificationPermission = deps.notification?.permission ?? "default";
  let deviceSetup: DeviceSetup | undefined;
  let registering = false;
  let installState: InstallPromptState["installState"] = "idle";
  let installEvent = deps.installEvent;
  const usedInstallEvents = new WeakSet<InstallEventLike>();

  function getState(): InstallPromptState {
    return { platform, notificationPermission, deviceSetup, registering, installState };
  }

  // The user action. With a device registrar it sets this device up for push (which
  // asks for permission first) and records the outcome, never throwing. Otherwise, with
  // no Notification API there is nothing to ask — fail gracefully (resolve), never throw;
  // a rejected request (e.g. outside a user gesture) leaves the decision undecided so the
  // prompt stays, rather than crashing the control.
  async function enableNotifications(): Promise<void> {
    if (registering || deviceSetup === "done") return;
    if (!deps.registerDevice && !deps.notification) return;
    registering = true;
    deps.onChange?.();
    try {
      if (deps.registerDevice) {
        deviceSetup = deviceSetupOf(await deps.registerDevice());
        notificationPermission = deps.notification?.permission ?? notificationPermission;
      } else if (deps.notification) {
        notificationPermission = await deps.notification.requestPermission();
      }
    } catch {
      if (deps.registerDevice) deviceSetup = "failed";
      // Permission failures leave its last known decision unchanged.
    } finally {
      registering = false;
      deps.onChange?.();
    }
  }

  // Each browser event is single-use, including a dismissed or failed prompt. Claim it
  // before awaiting anything so a second tap cannot launch the same ceremony twice.
  async function promptInstall(): Promise<void> {
    const event = installEvent;
    if (!event || usedInstallEvents.has(event)) return;
    usedInstallEvents.add(event);
    installState = "prompting";
    deps.onChange?.();
    try {
      const result = await event.prompt();
      const choice = result ?? await event.userChoice;
      if (event === installEvent) installState = choice?.outcome ?? "dismissed";
    } catch {
      if (event === installEvent) installState = "failed";
    }
    deps.onChange?.();
  }

  function setInstallEvent(event: InstallEventLike | null): void {
    if (event === installEvent) return;
    installEvent = event;
    installState = event && usedInstallEvents.has(event) ? "dismissed" : "idle";
    deps.onChange?.();
  }

  return { getState, enableNotifications, promptInstall, setInstallEvent };
}

// --- the client component (a thin binding over the controller) --------------

// The global Notification API, adapted to the seam shape — a STABLE object (memoised by
// the component) so the controller is not rebuilt every render. Absent ⇒ unsupported.
function browserNotification(): NotificationLike | undefined {
  if (typeof globalThis.Notification === "undefined") return undefined;
  const N = globalThis.Notification;
  return {
    get permission() {
      return N.permission;
    },
    requestPermission: () => N.requestPermission(),
  };
}

// Whether the app is already running installed (from the home screen): the standard
// display-mode media query, or iOS Safari's own `navigator.standalone`.
function runningInstalled(): boolean {
  if (typeof window === "undefined") return false;
  const standaloneMedia =
    typeof window.matchMedia === "function" && window.matchMedia("(display-mode: standalone)").matches;
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return standaloneMedia || iosStandalone;
}

// The register-this-device server action Home hands down (the same contract as Settings →
// Notifications' `registerPushDevice`).
export type RegisterPushDeviceAction = (
  subscription: PushSubscriptionJson,
) => Promise<{ ok: true } | { ok: false; reason: string }>;

// What the browser reports after mount; null until then (server render, first client
// render), so nothing platform-specific renders before hydration.
type BrowserFacts = {
  readonly userAgent: string;
  readonly maxTouchPoints: number;
  readonly notification: NotificationLike | undefined;
  readonly standalone: boolean;
};

export interface InstallPromptProps {
  readonly userAgent?: string; // defaults to navigator.userAgent in the browser
  readonly maxTouchPoints?: number; // defaults to navigator.maxTouchPoints after mount
  readonly notification?: NotificationLike; // defaults to the global Notification
  readonly installEvent?: InstallEventLike | null; // defaults to the captured event
  readonly standalone?: boolean; // defaults to "is the app already installed?"
  // Hide the notification part where the page already offers it (Settings →
  // Notifications' "Register this device"). Shown by default.
  readonly showNotifications?: boolean;
  // When given, "Turn on notifications" sets this device up for push through this server
  // action (with the public VAPID key), instead of only asking for permission.
  readonly registerPushDevice?: RegisterPushDeviceAction;
  readonly vapidPublicKey?: string;
  // The server supplies only hashes of this member's active registrations, never
  // push endpoints or keys. Match them against this browser before hiding setup.
  readonly registeredPushFingerprints?: readonly string[];
  // Browser-fact seam for render tests; otherwise read after mount. Null means no
  // readable subscription, while undefined means the browser check has not finished.
  readonly currentPushFingerprint?: string | null;
}

// Plain words for each device set-up outcome (the Settings → Notifications copy).
const DEVICE_SETUP_COPY: Record<DeviceSetup, string> = {
  done: "This device is set up for notifications.",
  denied: "Notifications are turned off for Warthog in this browser. Allow them in your browser settings, then try again.",
  unavailable: "Notifications aren't available on this device or browser.",
  failed: "We couldn't set this device up for notifications. Please try again.",
};

export function InstallPrompt(props: InstallPromptProps): React.ReactElement {
  const [, forceUpdate] = React.useReducer((n: number) => n + 1, 0);

  // The browser is read only after mount (review fix W4.1): reading navigator.userAgent or
  // Notification during render made the server and client markup differ.
  const [browser, setBrowser] = React.useState<BrowserFacts | null>(null);
  const [installed, setInstalled] = React.useState(false);
  React.useEffect(() => {
    const notification = browserNotification();
    const updateBrowser = () => setBrowser({
      userAgent: navigator.userAgent,
      maxTouchPoints: navigator.maxTouchPoints,
      notification,
      standalone: runningInstalled(),
    });
    const onInstalled = () => { setInstalled(true); updateBrowser(); };
    const displayMode = window.matchMedia("(display-mode: standalone)");
    updateBrowser();
    window.addEventListener("appinstalled", onInstalled);
    displayMode.addEventListener("change", updateBrowser);
    return () => {
      window.removeEventListener("appinstalled", onInstalled);
      displayMode.removeEventListener("change", updateBrowser);
    };
  }, []);

  const userAgent = props.userAgent ?? browser?.userAgent ?? "";
  const maxTouchPoints = props.maxTouchPoints ?? browser?.maxTouchPoints ?? 0;
  const notification = props.notification ?? browser?.notification;
  const standalone = installed || (props.standalone ?? browser?.standalone ?? false);
  const showNotifications = props.showNotifications ?? true;
  const { registerPushDevice, vapidPublicKey } = props;

  const [pushFingerprint, setPushFingerprint] = React.useState<string | null>();
  React.useEffect(() => {
    if (!showNotifications || !notification || props.currentPushFingerprint !== undefined) return;
    let revision = 0;
    let disposed = false;
    async function refresh(): Promise<void> {
      const attempt = ++revision;
      if (notification?.permission !== "granted") {
        setPushFingerprint(null);
        return;
      }
      const fingerprint = await readCurrentPushFingerprint("serviceWorker" in navigator ? navigator.serviceWorker : undefined);
      if (!disposed && attempt === revision) setPushFingerprint(fingerprint);
    }
    const onVisible = () => {
      if (!document.hidden) {
        forceUpdate(); // Read the browser's current permission after settings changes.
        void refresh();
      }
    };
    void refresh();
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      disposed = true;
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [showNotifications, props.currentPushFingerprint, notification]);
  const currentPushFingerprint = props.currentPushFingerprint !== undefined ? props.currentPushFingerprint : pushFingerprint;

  // The captured Android install event: an injected prop wins (including an explicit
  // null); otherwise we capture `beforeinstallprompt` ourselves. Capturing never fires
  // the prompt — it only keeps the event so the person's click can fire it later.
  const [captured, setCaptured] = React.useState<InstallEventLike | null>(null);
  React.useEffect(() => {
    if (props.installEvent !== undefined) return;
    function onBeforeInstall(event: Event): void {
      event.preventDefault();
      setCaptured(event as unknown as InstallEventLike);
    }
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    return () => window.removeEventListener("beforeinstallprompt", onBeforeInstall);
  }, [props.installEvent]);
  const installEvent = props.installEvent !== undefined ? props.installEvent : captured;

  // Setting this device up for push: the Settings → Notifications ceremony (permission
  // first, then the worker and the subscription), handed to the server action.
  const registerDevice = React.useMemo(() => {
    if (!registerPushDevice) return undefined;
    return async (): Promise<RegisterDeviceOutcome> => {
      const outcome = await subscribeThisBrowser({
        container: "serviceWorker" in navigator ? navigator.serviceWorker : undefined,
        notification: typeof Notification !== "undefined" ? Notification : undefined,
        vapidPublicKey,
      });
      if (!outcome.ok) return outcome;
      return registerPushDevice(outcome.subscription);
    };
  }, [registerPushDevice, vapidPublicKey]);

  const controller = React.useMemo(
    () => createInstallPrompt({ userAgent, maxTouchPoints, notification, installEvent, registerDevice, onChange: forceUpdate }),
    // Install events change independently: retaining the controller preserves an in-flight
    // notification ceremony and its confirmed result when an install event arrives.
    [userAgent, maxTouchPoints, notification, registerDevice],
  );
  React.useEffect(() => { controller.setInstallEvent(installEvent ?? null); }, [controller, installEvent]);

  const state = controller.getState();
  const { platform, deviceSetup, registering, installState } = state;
  const notificationPermission = notification?.permission ?? state.notificationPermission;
  const deviceRegistered = notificationPermission === "granted" && currentPushFingerprint != null &&
    props.registeredPushFingerprints?.includes(currentPushFingerprint) === true;
  const checkingRegistration = notificationPermission === "granted" && currentPushFingerprint === undefined &&
    (props.registeredPushFingerprints?.length ?? 0) > 0;

  // The notification prompt is platform-independent: it appears whenever notifications
  // are supported and the decision is still undecided (unless the page hides it), and
  // again after a failed device set-up so "try again" always has its control.
  const showNotificationPrompt =
    showNotifications &&
    notification !== undefined &&
    !deviceRegistered && !checkingRegistration &&
    deviceSetup !== "done" &&
    (notificationPermission === "default" || deviceSetup === "failed" ||
      (notificationPermission === "granted" && registerPushDevice !== undefined));

  return (
    <div data-install-prompt="" className="flex flex-col gap-4 empty:hidden">
      {platform === "ios" && !standalone ? (
        <section className="flex flex-col gap-2 rounded-card border border-line bg-surface p-4">
          <div className="flex items-center gap-2 text-fg">
            <Share aria-hidden={true} className="h-5 w-5 shrink-0" />
            <h2 className="text-base font-medium">Add Warthog to your Home Screen</h2>
          </div>
          <p className="text-sm text-fg-muted">
            Open your browser’s Share menu, then choose “Add to Home Screen”. Warthog
            opens like an app, straight from your Home Screen.
          </p>
        </section>
      ) : null}

      {platform === "android" && !standalone && installState !== "accepted" ? (
        <section className="flex flex-col gap-2 rounded-card border border-line bg-surface p-4">
          <p className="text-sm text-fg-muted">
            Add Warthog to your phone so it opens like an app, straight from your Home
            Screen.
          </p>
          {installEvent && (installState === "idle" || installState === "prompting") ? <Button
            type="button"
            variant="primary"
            aria-disabled={installState === "prompting" || undefined}
            aria-busy={installState === "prompting" || undefined}
            onClick={() => {
              void controller.promptInstall();
            }}
          >
            <Download aria-hidden={true} className="h-5 w-5 shrink-0" />
            {installState === "prompting" ? "Opening install prompt…" : "Install Warthog"}
          </Button> : installState === "dismissed" || installState === "failed" ? <Notice tone={installState === "failed" ? "warning" : "info"}>
            {installState === "failed" ? "The install prompt couldn't open. " : "Installation was dismissed. "}
            You can install Warthog from your browser’s menu when you’re ready.
          </Notice> : <p className="text-sm text-fg-muted">
            Open your browser’s menu and choose “Install app” or “Add to Home Screen”.
          </p>}
        </section>
      ) : null}

      {showNotificationPrompt ? (
        <section className="flex flex-col gap-2 rounded-card border border-line bg-surface p-4">
          <div className="flex items-center gap-2 text-fg">
            <Bell aria-hidden={true} className="h-5 w-5 shrink-0" />
            <h2 className="text-base font-medium">Stay in the loop</h2>
          </div>
          <p className="text-sm text-fg-muted">
            We’ll let you know when an agent needs your okay — like approving a payment or
            sharing your details. You decide what gets through, and you can turn this off
            any time.
          </p>
          <Button
            type="button"
            variant="primary"
            aria-disabled={registering || undefined}
            aria-busy={registering || undefined}
            onClick={() => {
              void controller.enableNotifications();
            }}
          >
            {registering ? "Setting up notifications…" : notificationPermission === "granted" ? "Set up notifications" : "Turn on notifications"}
          </Button>
        </section>
      ) : null}

      {showNotifications && deviceSetup !== undefined ? (
        <Notice tone={deviceSetup === "done" ? "success" : "error"}>
          {DEVICE_SETUP_COPY[deviceSetup]}
        </Notice>
      ) : null}
    </div>
  );
}

export default InstallPrompt;

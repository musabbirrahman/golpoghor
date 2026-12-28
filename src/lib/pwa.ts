import { isDemoMode } from "./provider";

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms?: string[];
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

export interface PwaInstallState {
  canPrompt: boolean;
  engaged: boolean;
  dismissed: boolean;
  installed: boolean;
}

const DISMISS_DURATION_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_COUNT_KEY = "gn:pwa:sessions";
const SESSION_MARK_KEY = "gn:pwa:session-counted";
const CHAPTERS_READ_KEY = "gn:pwa:chapters-read";
const DISMISSED_UNTIL_KEY = "gn:pwa:dismissed-until";
const INSTALLED_KEY = "gn:pwa:installed";

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let listenersInitialized = false;
let swRegistrationScheduled = false;
const subscribers = new Set<() => void>();

function storageGet(key: string): string | null {
  if (typeof localStorage === "undefined") return null;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(key: string, value: string): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota or privacy-mode errors gracefully.
  }
}

function sessionGet(key: string): string | null {
  if (typeof sessionStorage === "undefined") return null;
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function sessionSet(key: string, value: string): void {
  if (typeof sessionStorage === "undefined") return;
  try {
    sessionStorage.setItem(key, value);
  } catch {
    // Ignore storage quota or privacy-mode errors gracefully.
  }
}

function notify(): void {
  for (const listener of subscribers) listener();
}

export function isStandaloneDisplayMode(): boolean {
  if (typeof window === "undefined") return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  if (nav.standalone === true) return true;
  try {
    return window.matchMedia?.("(display-mode: standalone)").matches === true;
  } catch {
    return false;
  }
}

export function isPwaInstalled(): boolean {
  return isStandaloneDisplayMode() || storageGet(INSTALLED_KEY) === "1";
}

export function isPwaDismissed(now = Date.now()): boolean {
  const raw = storageGet(DISMISSED_UNTIL_KEY);
  if (!raw) return false;
  const until = Number(raw);
  return Number.isFinite(until) && until > now;
}

export function getSessionCount(): number {
  const parsed = Number.parseInt(storageGet(SESSION_COUNT_KEY) ?? "0", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export function hasReadChapterInStorage(): boolean {
  const count = Number.parseInt(storageGet(CHAPTERS_READ_KEY) ?? "0", 10);
  if (Number.isFinite(count) && count >= 1) return true;
  if (typeof localStorage === "undefined") return false;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key) continue;
      if (!key.startsWith("gn:reading-log:") && !key.startsWith("gn:reading-days:")) continue;
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return true;
      if (parsed && typeof parsed === "object" && Object.keys(parsed).length > 0) return true;
    }
  } catch {
    // Ignore storage access or malformed JSON errors.
  }
  return false;
}

export function isPwaEngaged(): boolean {
  return getSessionCount() >= 2 || hasReadChapterInStorage();
}

export function recordPwaSessionOnce(): void {
  if (sessionGet(SESSION_MARK_KEY) === "1") return;
  sessionSet(SESSION_MARK_KEY, "1");
  storageSet(SESSION_COUNT_KEY, String(getSessionCount() + 1));
}

export function recordPwaChapterRead(): void {
  const parsed = Number.parseInt(storageGet(CHAPTERS_READ_KEY) ?? "0", 10);
  const current = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  storageSet(CHAPTERS_READ_KEY, String(current + 1));
  notify();
}

let cachedState: PwaInstallState = {
  canPrompt: false,
  engaged: false,
  dismissed: false,
  installed: false,
};

export function getPwaState(): PwaInstallState {
  const canPrompt = deferredPrompt !== null;
  const engaged = isPwaEngaged();
  const dismissed = isPwaDismissed();
  const installed = isPwaInstalled();
  if (
    cachedState.canPrompt !== canPrompt ||
    cachedState.engaged !== engaged ||
    cachedState.dismissed !== dismissed ||
    cachedState.installed !== installed
  ) {
    cachedState = { canPrompt, engaged, dismissed, installed };
  }
  return cachedState;
}

export function subscribePwaState(listener: () => void): () => void {
  subscribers.add(listener);
  return () => {
    subscribers.delete(listener);
  };
}

export function initPwaInstallListener(): void {
  if (typeof window === "undefined" || listenersInitialized) return;
  listenersInitialized = true;

  recordPwaSessionOnce();

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    notify();
  });

  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    storageSet(INSTALLED_KEY, "1");
    notify();
  });

  try {
    const mq = window.matchMedia?.("(display-mode: standalone)");
    if (mq) {
      if (typeof mq.addEventListener === "function") {
        mq.addEventListener("change", notify);
      } else if (typeof mq.addListener === "function") {
        mq.addListener(notify);
      }
    }
  } catch {
    // Ignore unsupported matchMedia listeners.
  }
}

export function dismissPwaInstall(): void {
  storageSet(DISMISSED_UNTIL_KEY, String(Date.now() + DISMISS_DURATION_MS));
  notify();
}

export async function triggerPwaInstall(): Promise<"accepted" | "dismissed" | "unavailable"> {
  const prompt = deferredPrompt;
  if (!prompt) return "unavailable";
  deferredPrompt = null;
  notify();
  try {
    await prompt.prompt();
    const choice = await prompt.userChoice;
    if (choice.outcome === "accepted") {
      storageSet(INSTALLED_KEY, "1");
    } else {
      dismissPwaInstall();
    }
    notify();
    return choice.outcome;
  } catch {
    dismissPwaInstall();
    return "dismissed";
  }
}

export function registerServiceWorker(): void {
  if (swRegistrationScheduled) return;
  if (!import.meta.env.PROD || isDemoMode) return;
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  swRegistrationScheduled = true;

  const register = () => {
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
  };

  if (document.readyState === "complete") {
    register();
  } else {
    window.addEventListener("load", register, { once: true });
  }
}

export function isInstallPromptAllowedRoute(pathname: string): boolean {
  return pathname === "/" || pathname === "/discover";
}

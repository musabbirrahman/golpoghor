import { useEffect, useRef, useState, type RefObject } from "react";
import { useNavigate } from "react-router-dom";
import { useApp } from "../lib/app-context";
import {
  clampGisButtonWidth,
  generateGoogleNonce,
} from "../lib/auth-helpers";
import { AppError } from "../lib/utils";
import { Button, FieldError } from "./ui";
import { isCaptchaConfigured, type TurnstileHandle } from "./turnstile";

type GisCredentialResponse = {
  credential?: string;
  select_by?: string;
};

type GisInitializeConfig = {
  client_id: string;
  callback: (response: GisCredentialResponse) => void;
  nonce?: string;
  ux_mode?: "popup" | "redirect";
  context?: "signin" | "signup" | "use";
  itp_support?: boolean;
  auto_select?: boolean;
};

type GisButtonConfig = {
  type?: "standard" | "icon";
  theme?: "outline" | "filled_blue" | "filled_black";
  size?: "large" | "medium" | "small";
  text?: "signin_with" | "signup_with" | "continue_with" | "signin";
  shape?: "rectangular" | "pill" | "circle" | "square";
  logo_alignment?: "left" | "center";
  width?: number;
  locale?: string;
};

type GisIdApi = {
  initialize: (config: GisInitializeConfig) => void;
  renderButton: (parent: HTMLElement, options: GisButtonConfig) => void;
  cancel?: () => void;
};

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: GisIdApi;
      };
    };
  }
}

function getGoogleClientId(): string | undefined {
  const raw = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim();
  return raw ? raw : undefined;
}

const GIS_SCRIPT_ID = "google-gsi-client";
const GIS_SCRIPT_SRC = "https://accounts.google.com/gsi/client";
let gisLoadPromise: Promise<void> | null = null;

function loadGisScript(timeoutMs = 8000): Promise<void> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Browser required"));
  }
  if (window.google?.accounts?.id) {
    return Promise.resolve();
  }
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (ok: boolean, err?: Error) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (ok && window.google?.accounts?.id) {
        resolve();
      } else {
        document.getElementById(GIS_SCRIPT_ID)?.remove();
        gisLoadPromise = null;
        reject(err ?? new Error("Google Identity Services unavailable"));
      }
    };

    const timer = window.setTimeout(() => {
      finish(false, new Error("Google Identity Services timed out"));
    }, timeoutMs);

    const existing = document.getElementById(GIS_SCRIPT_ID) as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener("load", () => finish(true), { once: true });
      existing.addEventListener(
        "error",
        () => finish(false, new Error("Google Identity Services failed to load")),
        { once: true }
      );
      return;
    }

    const script = document.createElement("script");
    script.id = GIS_SCRIPT_ID;
    script.src = GIS_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => finish(true);
    script.onerror = () => finish(false, new Error("Google Identity Services blocked"));
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

function errorText(t: (s: any, k: string) => string, code: string | null): string | null {
  if (!code) return null;
  const text = t("errors", code);
  return text === code ? t("errors", "generic") : text;
}

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true" className="shrink-0">
      <path fill="#FFC107" d="M43.611 20.083H42V20H24v8h11.303c-1.649 4.657-6.08 8-11.303 8-6.627 0-12-5.373-12-12s5.373-12 12-12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 12.955 4 4 12.955 4 24s8.955 20 20 20 20-8.955 20-20c0-1.341-.138-2.65-.389-3.917z" />
      <path fill="#FF3D00" d="M6.306 14.691l6.571 4.819C14.655 15.108 18.961 12 24 12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 16.318 4 9.656 8.337 6.306 14.691z" />
      <path fill="#4CAF50" d="M24 44c5.166 0 9.86-1.977 13.409-5.192l-6.19-5.238A11.91 11.91 0 0 1 24 36c-5.202 0-9.619-3.317-11.283-7.946l-6.522 5.025C9.505 39.556 16.227 44 24 44z" />
      <path fill="#1976D2" d="M43.611 20.083H42V20H24v8h11.303a12.04 12.04 0 0 1-4.087 5.571l.003-.002 6.19 5.238C36.971 39.205 44 34 44 24c0-1.341-.138-2.65-.389-3.917z" />
    </svg>
  );
}

/**
 * Google sign-in using Google Identity Services (GIS) + Supabase signInWithIdToken
 * so the Google consent screen shows GolpoNeer instead of supabase.co.
 * Lazily loads accounts.google.com/gsi/client on auth pages only.
 * Gracefully falls back to the OAuth redirect button if VITE_GOOGLE_CLIENT_ID is
 * missing, demo mode is active, or the GIS script is blocked.
 */
export function GoogleSignInBlock({
  mode,
  next,
  disabled,
  turnstileRef,
  initialErrorCode,
}: {
  mode: "signin" | "signup";
  next: string;
  disabled?: boolean;
  turnstileRef?: RefObject<TurnstileHandle | null>;
  initialErrorCode?: string | null;
}) {
  const { t, dp, isDemoMode, locale, refreshSession } = useApp();
  const navigate = useNavigate();

  const clientId = isDemoMode ? undefined : getGoogleClientId();
  const canTryGis = Boolean(clientId);

  const [gisState, setGisState] = useState<"fallback" | "loading" | "ready">(() =>
    canTryGis ? "loading" : "fallback"
  );
  const [noncePair, setNoncePair] = useState<{ rawNonce: string; hashedNonce: string } | null>(
    null
  );
  const [nonceAttempt, setNonceAttempt] = useState(0);
  const [buttonWidth, setButtonWidth] = useState(0);
  const [busy, setBusy] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(() => initialErrorCode ?? null);

  const wrapperRef = useRef<HTMLDivElement>(null);
  const buttonHostRef = useRef<HTMLDivElement>(null);
  const rawNonceRef = useRef<string | null>(null);
  const credentialHandlerRef = useRef<(resp: GisCredentialResponse) => Promise<void>>(
    async () => {}
  );

  useEffect(() => {
    credentialHandlerRef.current = async (response: GisCredentialResponse) => {
      const token = response?.credential;
      const rawNonce = rawNonceRef.current;
      if (!token || !rawNonce) {
        setErrorCode("googleAuthFailed");
        setNonceAttempt((n) => n + 1);
        return;
      }
      setBusy(true);
      setErrorCode(null);
      try {
        let captchaToken: string | undefined;
        if (isCaptchaConfigured() && turnstileRef?.current) {
          captchaToken = (await turnstileRef.current.executeAsync()) ?? undefined;
          if (!captchaToken) throw new AppError("captchaFailed", "Captcha verification failed");
        }
        await dp.signInWithGoogleIdToken(token, rawNonce, captchaToken);
        refreshSession();
        navigate(next, { replace: true });
      } catch (err) {
        const code = err instanceof AppError && err.code ? err.code : "googleAuthFailed";
        setErrorCode(code);
        // Nonce values are single-attempt; mint a fresh pair for retry.
        setNonceAttempt((n) => n + 1);
      } finally {
        setBusy(false);
      }
    };
  });

  // Lazily load GIS script and generate nonce pair on auth pages only.
  useEffect(() => {
    if (!canTryGis) return;
    let cancelled = false;
    Promise.all([loadGisScript(), generateGoogleNonce()])
      .then(([, nonce]) => {
        if (cancelled) return;
        if (!nonce) {
          setGisState("fallback");
          return;
        }
        rawNonceRef.current = nonce.rawNonce;
        setNoncePair(nonce);
        setGisState("ready");
      })
      .catch(() => {
        if (cancelled) return;
        setGisState("fallback");
      });
    return () => {
      cancelled = true;
    };
  }, [canTryGis, nonceAttempt]);

  // Measure container width responsively within Google GIS bounds [200, 400].
  useEffect(() => {
    if (!canTryGis) return;
    const el = wrapperRef.current;
    if (!el) return;

    const updateWidth = () => {
      const nextW = clampGisButtonWidth(el.clientWidth);
      setButtonWidth((prev) => (Math.abs(prev - nextW) >= 2 ? nextW : prev));
    };

    const rafId = window.requestAnimationFrame(updateWidth);
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", updateWidth);
      return () => {
        window.cancelAnimationFrame(rafId);
        window.removeEventListener("resize", updateWidth);
      };
    }

    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => {
      window.cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [canTryGis]);

  // Initialize GIS and render the official Google button matching site locale.
  useEffect(() => {
    if (gisState !== "ready" || !clientId || !noncePair || buttonWidth <= 0) return;
    const api = window.google?.accounts?.id;
    const host = buttonHostRef.current;
    if (!api || !host) {
      queueMicrotask(() => setGisState("fallback"));
      return;
    }

    try {
      api.initialize({
        client_id: clientId,
        callback: (resp) => {
          void credentialHandlerRef.current(resp);
        },
        nonce: noncePair.hashedNonce,
        ux_mode: "popup",
        context: mode === "signup" ? "signup" : "signin",
        itp_support: true,
        auto_select: false,
      });

      host.innerHTML = "";
      api.renderButton(host, {
        type: "standard",
        theme: "outline",
        size: "large",
        text: "continue_with",
        shape: "rectangular",
        logo_alignment: "left",
        width: buttonWidth,
        locale: locale === "bn" ? "bn" : "en",
      });

      if (host.childElementCount === 0) {
        queueMicrotask(() => setGisState("fallback"));
      }
    } catch {
      queueMicrotask(() => setGisState("fallback"));
    }
  }, [gisState, clientId, noncePair, buttonWidth, locale, mode]);

  async function onRedirectFallbackClick() {
    setBusy(true);
    setErrorCode(null);
    try {
      await dp.signInWithGoogle(next);
    } catch (err) {
      setErrorCode(err instanceof AppError && err.code ? err.code : "googleAuthFailed");
    } finally {
      setBusy(false);
    }
  }

  const errorMessage = errorText(t, errorCode);

  return (
    <div ref={wrapperRef} className="mb-5 w-full">
      {gisState === "fallback" ? (
        <Button
          type="button"
          variant="outline"
          size="lg"
          className="w-full"
          disabled={disabled || busy}
          onClick={onRedirectFallbackClick}
        >
          <GoogleIcon />
          <span>{busy ? t("common", "loading") : t("auth", "continueWithGoogle")}</span>
        </Button>
      ) : (
        <div
          className={`relative flex min-h-[44px] w-full flex-col items-center justify-center overflow-hidden ${
            disabled || busy ? "pointer-events-none opacity-60" : ""
          }`}
        >
          <div
            ref={buttonHostRef}
            data-testid="google-gis-button"
            className="flex w-full justify-center"
          />
          {(gisState === "loading" || buttonWidth === 0) && (
            <div
              aria-busy="true"
              className="flex h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-ink/15 bg-white text-sm text-ink-soft"
            >
              <GoogleIcon />
              <span>{t("common", "loading")}</span>
            </div>
          )}
          {busy && gisState === "ready" && (
            <p className="mt-2 text-center text-xs text-ink-soft" role="status">
              {t("common", "loading")}
            </p>
          )}
        </div>
      )}
      <FieldError message={errorMessage} />
      <div className="mt-4 flex items-center gap-3" aria-hidden="true">
        <div className="h-px flex-1 bg-ink/10" />
        <span className="text-xs text-ink-faint">{t("auth", "orEmail")}</span>
        <div className="h-px flex-1 bg-ink/10" />
      </div>
    </div>
  );
}

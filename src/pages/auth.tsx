import { useEffect, useRef, useState, type RefObject } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useApp } from "../lib/app-context";
import {
  RESEND_COOLDOWN_SECONDS,
  parseOAuthCallbackError,
  sanitizeNextPath,
} from "../lib/auth-helpers";
import { usePageMeta } from "../lib/page-meta";
import { AppError } from "../lib/utils";
import { NarrowLayout } from "../components/layout";
import { Button, Card, FieldError, Input, Label } from "../components/ui";
import { TurnstileWidget, isCaptchaConfigured, type TurnstileHandle } from "../components/turnstile";

function AuthCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card className="p-6 sm:p-8">
      <h1 className="mb-2 text-center font-serif text-2xl font-bold">{title}</h1>
      <div className="mx-auto mb-6 h-0.5 w-10 bg-gold" aria-hidden />
      {children}
    </Card>
  );
}

function errorText(t: (s: any, k: string) => string, err: unknown): string | null {
  if (!err) return null;
  if (err instanceof AppError) {
    const text = t("errors", err.code);
    // Unknown codes (e.g. raw Supabase messages) fall back to the generic
    // message instead of showing a cryptic code to the user.
    return text === err.code ? t("errors", "generic") : text;
  }
  return t("errors", "generic");
}

function errorCodeFrom(err: unknown, fallback = "generic"): string {
  if (err instanceof AppError && err.code) return err.code;
  return fallback;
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

function GoogleSignInBlock({
  next,
  disabled,
  initialErrorCode,
}: {
  next: string;
  disabled?: boolean;
  initialErrorCode?: string | null;
}) {
  const { t, dp } = useApp();
  const [busy, setBusy] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(() => initialErrorCode ?? null);

  const errorMessage = errorCode ? errorText(t, new AppError(errorCode, errorCode)) : null;

  async function onGoogleClick() {
    setBusy(true);
    setErrorCode(null);
    try {
      await dp.signInWithGoogle(next);
    } catch (err) {
      setErrorCode(errorCodeFrom(err, "googleAuthFailed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mb-5">
      <Button
        type="button"
        variant="outline"
        size="lg"
        className="w-full"
        disabled={disabled || busy}
        onClick={onGoogleClick}
      >
        <GoogleIcon />
        <span>{busy ? t("common", "loading") : t("auth", "continueWithGoogle")}</span>
      </Button>
      <FieldError message={errorMessage} />
      <div className="mt-4 flex items-center gap-3" aria-hidden="true">
        <div className="h-px flex-1 bg-ink/10" />
        <span className="text-xs text-ink-faint">{t("auth", "orEmail")}</span>
        <div className="h-px flex-1 bg-ink/10" />
      </div>
    </div>
  );
}

function ResendVerificationPanel({
  email,
  turnstileRef,
  hint,
  className = "",
}: {
  email: string;
  turnstileRef: RefObject<TurnstileHandle | null>;
  hint?: string;
  className?: string;
}) {
  const { t, dp } = useApp();
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  const remaining = cooldownUntil > now ? Math.max(0, Math.ceil((cooldownUntil - now) / 1000)) : 0;

  useEffect(() => {
    if (cooldownUntil <= now) return;
    const id = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [cooldownUntil, now]);

  const errorMessage = errorCode ? errorText(t, new AppError(errorCode, errorCode)) : null;

  async function onResend() {
    const cleanEmail = email.trim();
    if (!cleanEmail || busy || remaining > 0) return;
    setBusy(true);
    setSent(false);
    setErrorCode(null);
    try {
      let captchaToken: string | undefined;
      if (isCaptchaConfigured()) {
        captchaToken = (await turnstileRef.current?.executeAsync()) ?? undefined;
        if (!captchaToken) throw new AppError("captchaFailed", "Captcha verification failed");
      }
      await dp.resendSignupConfirmation(cleanEmail, captchaToken);
      const tNow = Date.now();
      setNow(tNow);
      setCooldownUntil(tNow + RESEND_COOLDOWN_SECONDS * 1000);
      setSent(true);
    } catch (err) {
      const code = errorCodeFrom(err);
      setErrorCode(code);
      if (code === "emailRateLimit") {
        const tNow = Date.now();
        setNow(tNow);
        setCooldownUntil(tNow + RESEND_COOLDOWN_SECONDS * 1000);
      }
    } finally {
      setBusy(false);
    }
  }

  const label = busy
    ? t("common", "loading")
    : remaining > 0
      ? t("auth", "resendCooldown").replace("{seconds}", String(remaining))
      : t("auth", "resendCta");

  return (
    <div className={`rounded-lg border border-ink/10 bg-paper/70 p-3.5 text-sm ${className}`}>
      {hint && <p className="mb-2.5 text-xs leading-relaxed text-ink-soft">{hint}</p>}
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="w-full sm:w-auto"
        disabled={busy || remaining > 0 || !email.trim()}
        onClick={onResend}
      >
        {label}
      </Button>
      {sent && (
        <p className="mt-2 text-xs leading-relaxed text-river" role="status">
          {t("auth", "resendSent")}
        </p>
      )}
      <FieldError message={errorMessage} />
    </div>
  );
}

export function LoginPage() {
  usePageMeta({ title: "Sign in to GolpoNeer", description: "Sign in to GolpoNeer to write, publish, and read stories in Bangla and English.", path: "/login" });
  const { t, dp, refreshSession } = useApp();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [showResend, setShowResend] = useState(false);
  const [busy, setBusy] = useState(false);
  const [initialOAuthError] = useState<string | null>(() =>
    typeof window !== "undefined"
      ? parseOAuthCallbackError(window.location.search, window.location.hash)
      : null
  );
  const turnstileRef = useRef<TurnstileHandle>(null);

  const next = sanitizeNextPath(params.get("next"));
  const error = errorCode ? errorText(t, new AppError(errorCode, errorCode)) : null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrorCode(null);
    setShowResend(false);
    try {
      let captchaToken: string | undefined;
      if (isCaptchaConfigured()) {
        captchaToken = (await turnstileRef.current?.executeAsync()) ?? undefined;
        if (!captchaToken) throw new AppError("captchaFailed", "Captcha verification failed");
      }
      await dp.signIn(email, password, captchaToken);
      refreshSession();
      navigate(next, { replace: true });
    } catch (err) {
      const code = errorCodeFrom(err);
      setErrorCode(code);
      if (code === "emailNotConfirmed") {
        setShowResend(true);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <NarrowLayout>
      <AuthCard title={t("auth", "signInTitle")}>
        {params.get("confirm") === "1" && (
          <p className="mb-4 rounded-lg bg-sage px-3 py-2 text-sm">{t("auth", "confirmEmail")}</p>
        )}
        <GoogleSignInBlock next={next} disabled={busy} initialErrorCode={initialOAuthError} />
        <form onSubmit={submit} className="flex flex-col gap-4">
          <div>
            <Label htmlFor="email">{t("auth", "email")}</Label>
            <Input id="email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="password">{t("auth", "password")}</Label>
            <Input id="password" type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          <TurnstileWidget turnstileRef={turnstileRef} />
          <FieldError message={error} />
          {showResend && (
            <ResendVerificationPanel
              email={email}
              turnstileRef={turnstileRef}
              hint={t("auth", "resendHintLogin")}
            />
          )}
          <Button type="submit" size="lg" disabled={busy}>
            {busy ? t("common", "loading") : t("auth", "signInCta")}
          </Button>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm">
            <Link to="/reset-password" className="text-river hover:underline">{t("auth", "forgot")}</Link>
            <span className="text-ink-faint">
              {t("auth", "noAccount")}{" "}
              <Link to={`/signup?next=${encodeURIComponent(next)}`} className="font-medium text-river hover:underline">
                {t("auth", "signUpCta")}
              </Link>
            </span>
          </div>
        </form>
      </AuthCard>
    </NarrowLayout>
  );
}

export function SignupPage() {
  usePageMeta({ title: "Sign up for GolpoNeer", description: "Create a free GolpoNeer account and start writing — publish your stories chapter by chapter, and read stories in Bangla and English.", path: "/signup" });
  const { t, dp, isDemoMode } = useApp();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [followOfficial, setFollowOfficial] = useState(true);
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [initialOAuthError] = useState<string | null>(() =>
    typeof window !== "undefined"
      ? parseOAuthCallbackError(window.location.search, window.location.hash)
      : null
  );
  const turnstileRef = useRef<TurnstileHandle>(null);

  const next = sanitizeNextPath(params.get("next"));
  const error = errorCode ? errorText(t, new AppError(errorCode, errorCode)) : null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrorCode(null);
    try {
      let captchaToken: string | undefined;
      if (isCaptchaConfigured()) {
        captchaToken = (await turnstileRef.current?.executeAsync()) ?? undefined;
        if (!captchaToken) throw new AppError("captchaFailed", "Captcha verification failed");
      }
      const cleanEmail = email.trim();
      const { needsEmailConfirmation } = await dp.signUp({
        email: cleanEmail,
        password,
        username,
        displayName: displayName || username,
        captchaToken,
        followOfficial,
      });
      if (needsEmailConfirmation) {
        setPendingEmail(cleanEmail);
      } else {
        navigate(next, { replace: true });
      }
    } catch (err) {
      setErrorCode(errorCodeFrom(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <NarrowLayout>
      <AuthCard title={pendingEmail ? t("auth", "signupPendingTitle") : t("auth", "signUpTitle")}>
        {pendingEmail ? (
          <div className="flex flex-col gap-4">
            <div className="rounded-lg bg-sage px-4 py-3 text-sm leading-relaxed text-ink">
              <p>{t("auth", "signupPendingBody")}</p>
              <p className="mt-2 break-all font-medium text-ink">{pendingEmail}</p>
            </div>
            <ResendVerificationPanel email={pendingEmail} turnstileRef={turnstileRef} />
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-sm">
              <Link to={`/login?next=${encodeURIComponent(next)}`} className="font-medium text-river hover:underline">
                {t("auth", "backToSignIn")}
              </Link>
              <button
                type="button"
                className="text-ink-faint hover:text-ink hover:underline"
                onClick={() => {
                  setPendingEmail(null);
                  setErrorCode(null);
                }}
              >
                {t("auth", "useDifferentEmail")}
              </button>
            </div>
          </div>
        ) : (
          <>
            {params.get("confirm") === null && isDemoMode && (
              <p className="mb-4 rounded-lg bg-sage px-3 py-2 text-xs text-ink-soft">
                Demo accounts — nusrat@golpoghor.demo / tanvir@golpoghor.demo / moderator@golpoghor.demo
                (password: golpoghor-demo-2026)
              </p>
            )}
            <GoogleSignInBlock next={next} disabled={busy} initialErrorCode={initialOAuthError} />
            <form onSubmit={submit} className="flex flex-col gap-4">
              <div>
                <Label htmlFor="su-email">{t("auth", "email")}</Label>
                <Input id="su-email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="su-username">{t("auth", "username")}</Label>
                <Input
                  id="su-username"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ""))}
                  placeholder="nusrat_rahman"
                  maxLength={30}
                  autoComplete="username"
                />
                <p className="mt-1 text-xs text-ink-faint">{t("auth", "usernameHint")}</p>
              </div>
              <div>
                <Label htmlFor="su-display">{t("auth", "displayName")}</Label>
                <Input id="su-display" value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={80} />
              </div>
              <div>
                <Label htmlFor="su-password">{t("auth", "password")}</Label>
                <Input id="su-password" type="password" required autoComplete="new-password" minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} />
              </div>
              <label
                htmlFor="su-follow-official"
                className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-ink/10 bg-paper/70 px-3 py-2.5 text-sm leading-snug text-ink-soft"
              >
                <input
                  id="su-follow-official"
                  type="checkbox"
                  checked={followOfficial}
                  onChange={(e) => setFollowOfficial(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 rounded border-ink/30 accent-river"
                />
                <span>{t("auth", "followOfficialOptIn")}</span>
              </label>
              <FieldError message={error} />
              <Button type="submit" size="lg" disabled={busy}>
                {busy ? t("common", "loading") : t("auth", "signUpCta")}
              </Button>
              <p className="text-center text-sm text-ink-faint">
                {t("auth", "haveAccount")}{" "}
                <Link to={`/login?next=${encodeURIComponent(next)}`} className="font-medium text-river hover:underline">{t("auth", "signInCta")}</Link>
              </p>
            </form>
          </>
        )}
        <TurnstileWidget turnstileRef={turnstileRef} />
      </AuthCard>
    </NarrowLayout>
  );
}

export function ResetPasswordPage() {
  usePageMeta({ robots: "noindex" });
  const { t, dp } = useApp();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const turnstileRef = useRef<TurnstileHandle>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      let captchaToken: string | undefined;
      if (isCaptchaConfigured()) {
        captchaToken = (await turnstileRef.current?.executeAsync()) ?? undefined;
        if (!captchaToken) throw new AppError("captchaFailed", "Captcha verification failed");
      }
      await dp.resetPassword(email, captchaToken);
      setSent(true);
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <NarrowLayout>
      <AuthCard title={t("auth", "resetTitle")}>
        {sent ? (
          <p className="rounded-lg bg-sage px-4 py-3 text-sm">{t("auth", "resetSent")}</p>
        ) : (
          <form onSubmit={submit} className="flex flex-col gap-4">
            <div>
              <Label htmlFor="rp-email">{t("auth", "email")}</Label>
              <Input id="rp-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <TurnstileWidget turnstileRef={turnstileRef} />
            <FieldError message={error} />
            <Button type="submit" size="lg" disabled={busy}>
              {busy ? t("common", "loading") : t("auth", "resetCta")}
            </Button>
          </form>
        )}
      </AuthCard>
    </NarrowLayout>
  );
}

export function SetPasswordPage() {
  usePageMeta({ robots: "noindex" });
  const { t, dp } = useApp();
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await dp.updatePassword(password);
      navigate("/login", { replace: true });
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <NarrowLayout>
      <AuthCard title={t("auth", "newPassword")}>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <div>
            <Label htmlFor="np-password">{t("auth", "newPassword")}</Label>
            <Input id="np-password" type="password" required minLength={6} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          <FieldError message={error} />
          <Button type="submit" size="lg" disabled={busy}>
            {busy ? t("common", "loading") : t("auth", "setPasswordCta")}
          </Button>
        </form>
      </AuthCard>
    </NarrowLayout>
  );
}

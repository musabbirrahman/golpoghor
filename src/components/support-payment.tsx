/**
 * Shared reader payment components for GolpoNeer Author Tips and
 * Support GolpoNeer.
 *
 * Visibility rule:
 * - Nothing renders for readers until the admin sets a valid bKash number
 *   AND enables payments (payments_enabled === true && bkash_number !== null).
 * - Before migration (42P01/42883/PGRST202/PGRST205), the provider fails
 *   closed as configured: false, payments_enabled: false, bkash_number: null.
 * - Demo mode shows `DEMO ONLY` beside the demo-only number 01000000000.
 */
import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useApp } from "../lib/app-context";
import {
  MAX_TIP_TAKA,
  MIN_TIP_TAKA,
  PAYMENT_DISPLAY_NAME_MAX,
  PAYMENT_MESSAGE_MAX,
  PLATFORM_ACCOUNT_USERNAME,
  SUPPORT_CONTACT_EMAIL,
  TIP_PRESETS,
  formatTaka,
  isValidSenderLast4,
  isValidTrxId,
  normalizeTrxId,
  parseTakaInteger,
  shortSubmissionRef,
} from "../lib/payments";
import type { PaymentKind, PaymentSubmissionReceipt } from "../lib/types";
import { AppError } from "../lib/utils";
import { Badge, Button, FieldError, Input, Label, Textarea } from "./ui";

export const PUBLIC_PAYMENT_SETTINGS_KEY = ["public-payment-settings"] as const;

export function usePublicPaymentSettings() {
  const { dp } = useApp();
  return useQuery({
    queryKey: PUBLIC_PAYMENT_SETTINGS_KEY,
    queryFn: () => dp.getPublicPaymentSettings(),
    staleTime: 60_000,
    retry: false,
  });
}

export function useAuthorTipEligibility(authorId: string | null | undefined, enabled = true) {
  const { dp } = useApp();
  return useQuery({
    queryKey: ["author-tip-eligibility", authorId ?? ""],
    queryFn: () => dp.checkAuthorTipEligibility(authorId!),
    enabled: Boolean(authorId) && enabled,
    staleTime: 60_000,
    retry: false,
  });
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

function errorMessage(t: (s: any, k: string) => string, err: unknown): string {
  if (err instanceof AppError) {
    const text = t("errors", err.code);
    return text === err.code ? t("errors", "generic") : text;
  }
  return t("errors", "generic");
}

function HeartHandIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0"
      aria-hidden
    >
      <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
    </svg>
  );
}

function CopyIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0"
      aria-hidden
    >
      <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  );
}

export interface PaymentSubmitModalProps {
  open: boolean;
  onClose: () => void;
  kind: PaymentKind;
  authorId?: string | null;
  authorDisplayName?: string;
  storyId?: string | null;
  storyTitle?: string | null;
}

export function PaymentSubmitModal({
  open,
  onClose,
  kind,
  authorId = null,
  authorDisplayName = "",
  storyId = null,
  storyTitle = null,
}: PaymentSubmitModalProps) {
  const { t, locale, dp, session, profile, isDemoMode } = useApp();
  const location = useLocation();
  const queryClient = useQueryClient();
  const settingsQuery = usePublicPaymentSettings();
  const settings = settingsQuery.data;

  const [selectedPreset, setSelectedPreset] = useState<number | null>(100);
  const [customAmountStr, setCustomAmountStr] = useState("");
  const [trxId, setTrxId] = useState("");
  const [senderLast4, setSenderLast4] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [message, setMessage] = useState("");
  const [confirmedSent, setConfirmedSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<"number" | "ref" | null>(null);
  const [receipt, setReceipt] = useState<PaymentSubmissionReceipt | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setReceipt(null);
    setConfirmedSent(false);
    setTrxId("");
    setSenderLast4("");
    setMessage("");
    setSelectedPreset(100);
    setCustomAmountStr("");
    setIsAnonymous(false);
    setDisplayName(profile?.display_name ?? "");
  }, [open, profile?.display_name]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!copiedKey) return;
    const id = window.setTimeout(() => setCopiedKey(null), 2000);
    return () => window.clearTimeout(id);
  }, [copiedKey]);

  if (!open) return null;

  const isGuest = !session;
  const guestsAllowed = Boolean(settings?.guest_submissions_enabled);
  const receivingNumber = settings?.payments_enabled ? settings.bkash_number : null;

  const effectiveAmount =
    selectedPreset !== null ? selectedPreset : parseTakaInteger(customAmountStr);
  const amountValid =
    effectiveAmount !== null &&
    Number.isInteger(effectiveAmount) &&
    effectiveAmount >= MIN_TIP_TAKA &&
    effectiveAmount <= MAX_TIP_TAKA;

  const heading =
    kind === "tip"
      ? t("payments", "modalTitleAuthor").replace("{name}", authorDisplayName)
      : t("payments", "modalTitlePlatform");

  const confirmText = amountValid
    ? t("payments", "confirmSentLabel").replace("{amount}", formatTaka(effectiveAmount!, locale).slice(1))
    : t("payments", "confirmSentLabel").replace("{amount}", "—");

  async function handleCopy(val: string, key: "number" | "ref") {
    const ok = await copyText(val);
    if (ok) setCopiedKey(key);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!amountValid || effectiveAmount === null) {
      setError(t("errors", "invalidPaymentAmount"));
      return;
    }
    const cleanTrx = normalizeTrxId(trxId);
    if (!isValidTrxId(cleanTrx)) {
      setError(t("errors", "invalidTrxId"));
      return;
    }
    const cleanLast4 = senderLast4.trim();
    if (!isValidSenderLast4(cleanLast4)) {
      setError(t("errors", "invalidSenderLast4"));
      return;
    }
    if (!confirmedSent) {
      setError(t("errors", "invalidInput"));
      return;
    }
    setBusy(true);
    try {
      const created = await dp.submitPaymentSubmission({
        kind,
        amount_taka: effectiveAmount,
        trx_id: cleanTrx,
        sender_last4: cleanLast4,
        author_id: kind === "tip" ? authorId : null,
        story_id: kind === "tip" ? storyId : null,
        display_name: isAnonymous ? "" : displayName.trim(),
        is_anonymous: isAnonymous,
        message: message.trim(),
      });
      setReceipt(created);
      queryClient.invalidateQueries({ queryKey: ["my-contributions"] });
      queryClient.invalidateQueries({ queryKey: ["my-author-earnings"] });
      queryClient.invalidateQueries({ queryKey: ["my-author-tip-history"] });
    } catch (err) {
      setError(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/45 p-2 sm:items-center sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={heading}
    >
      <div
        className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-paper p-5 shadow-lift sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="break-words font-serif text-xl font-bold text-ink">{heading}</h2>
            {kind === "tip" && storyTitle && (
              <p className="mt-0.5 truncate text-xs text-ink-faint">{storyTitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-lg p-1.5 text-ink-faint hover:bg-sage hover:text-ink"
            aria-label={t("common", "close")}
          >
            ✕
          </button>
        </div>

        {!receivingNumber ? (
          <div className="mt-4 rounded-xl border border-ink/10 bg-white p-4 text-sm text-ink-soft">
            <p className="font-semibold text-ink">{t("payments", "notSetUpTitle")}</p>
            <p className="mt-1">{t("payments", "notSetUpBody")}</p>
          </div>
        ) : receipt ? (
          <div className="mt-4 space-y-4">
            <div className="rounded-xl border border-gold/40 bg-gold-soft/40 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="gold">{t("payments", "pendingTitle")}</Badge>
                <span className="text-sm font-semibold text-ink">
                  {formatTaka(receipt.amount_taka, locale)}
                </span>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-ink-soft">
                {t("payments", "pendingBody")}
              </p>
            </div>

            <div className="space-y-2.5 rounded-xl border border-ink/10 bg-white p-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-ink-faint">{t("payments", "submissionIdLabel")}</span>
                <div className="flex items-center gap-2">
                  <code className="rounded bg-sage px-2 py-0.5 font-mono text-xs font-semibold text-ink">
                    {shortSubmissionRef(receipt.submission_id)}
                  </code>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => handleCopy(shortSubmissionRef(receipt.submission_id), "ref")}
                  >
                    <CopyIcon />
                    {copiedKey === "ref" ? t("payments", "copied") : t("payments", "copyRef")}
                  </Button>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink/10 pt-2.5">
                <span className="text-ink-faint">{t("payments", "submittedTrxLabel")}</span>
                <code className="break-all font-mono text-xs font-semibold text-ink">
                  {receipt.trx_id}
                </code>
              </div>
            </div>

            <p className="text-xs leading-relaxed text-ink-faint">
              {t("payments", "paymentIssueHelp")}{" "}
              <a
                href={`mailto:${SUPPORT_CONTACT_EMAIL}`}
                className="font-medium text-river hover:underline"
              >
                {SUPPORT_CONTACT_EMAIL}
              </a>
            </p>

            <div className="flex justify-end">
              <Button type="button" onClick={onClose}>
                {t("payments", "doneButton")}
              </Button>
            </div>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            <div className="rounded-xl border border-ink/10 bg-white p-4">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-faint">
                  {t("payments", "bkashNumberLabel")}
                </p>
                {isDemoMode && (
                  <Badge tone="gold">{t("payments", "demoOnlyBadge")}</Badge>
                )}
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <code className="break-all font-mono text-lg font-bold tracking-wider text-river">
                  {receivingNumber}
                </code>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => handleCopy(receivingNumber, "number")}
                >
                  <CopyIcon />
                  {copiedKey === "number" ? t("payments", "copied") : t("payments", "copyNumber")}
                </Button>
              </div>
              <p className="mt-2.5 text-xs leading-relaxed text-ink-soft">
                {t("payments", "instructionsBody")}
              </p>
            </div>

            {isGuest && !guestsAllowed ? (
              <div className="rounded-xl border border-ink/10 bg-sage/60 p-4 text-sm text-ink-soft">
                <p>{t("payments", "signInToSubmitNote")}</p>
                <div className="mt-3">
                  <Link
                    to={`/login?next=${encodeURIComponent(location.pathname)}`}
                    className="inline-flex items-center justify-center rounded-lg bg-river px-4 py-2 text-sm font-medium text-white hover:bg-river-dark"
                  >
                    {t("nav", "signIn")}
                  </Link>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <Label htmlFor="pay-custom-amount">{t("payments", "selectAmountLabel")}</Label>
                  <div className="mt-1 grid grid-cols-4 gap-2">
                    {TIP_PRESETS.map((amt) => {
                      const active = selectedPreset === amt;
                      return (
                        <button
                          key={amt}
                          type="button"
                          onClick={() => {
                            setSelectedPreset(amt);
                            setCustomAmountStr("");
                            setConfirmedSent(false);
                          }}
                          aria-pressed={active}
                          className={`rounded-lg border px-2 py-2 text-sm font-semibold transition-colors ${
                            active
                              ? "border-river bg-river text-white"
                              : "border-ink/15 bg-white text-ink hover:bg-sage"
                          }`}
                        >
                          {formatTaka(amt, locale)}
                        </button>
                      );
                    })}
                  </div>
                  <div className="mt-2.5">
                    <label
                      htmlFor="pay-custom-amount"
                      className="mb-1 block text-xs font-medium text-ink-soft"
                    >
                      {t("payments", "customAmountLabel")}
                    </label>
                    <Input
                      id="pay-custom-amount"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      value={customAmountStr}
                      onChange={(e) => {
                        const digits = e.target.value.replace(/[^0-9]/g, "");
                        setCustomAmountStr(digits);
                        setSelectedPreset(digits === "" ? 100 : null);
                        setConfirmedSent(false);
                      }}
                      placeholder={t("payments", "customAmountPlaceholder")}
                    />
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <Label htmlFor="pay-trx-id">{t("payments", "trxIdLabel")}</Label>
                    <Input
                      id="pay-trx-id"
                      required
                      maxLength={20}
                      autoComplete="off"
                      value={trxId}
                      onChange={(e) => setTrxId(e.target.value.toUpperCase())}
                      placeholder={t("payments", "trxIdPlaceholder")}
                      className="font-mono uppercase"
                    />
                  </div>
                  <div>
                    <Label htmlFor="pay-last4">{t("payments", "senderLast4Label")}</Label>
                    <Input
                      id="pay-last4"
                      required
                      inputMode="numeric"
                      maxLength={4}
                      autoComplete="off"
                      value={senderLast4}
                      onChange={(e) => setSenderLast4(e.target.value.replace(/[^0-9]/g, "").slice(0, 4))}
                      placeholder={t("payments", "senderLast4Placeholder")}
                      className="font-mono"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-2 flex cursor-pointer items-center gap-2 text-sm text-ink-soft">
                    <input
                      type="checkbox"
                      checked={isAnonymous}
                      onChange={(e) => setIsAnonymous(e.target.checked)}
                      className="h-4 w-4 rounded border-ink/30 accent-river"
                    />
                    <span>{t("payments", "anonymousToggle")}</span>
                  </label>
                  {!isAnonymous && (
                    <div>
                      <Label htmlFor="pay-display-name">{t("payments", "displayNameLabel")}</Label>
                      <Input
                        id="pay-display-name"
                        maxLength={PAYMENT_DISPLAY_NAME_MAX}
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder={t("payments", "displayNamePlaceholder")}
                      />
                    </div>
                  )}
                </div>

                <div>
                  <Label htmlFor="pay-message">{t("payments", "messageLabel")}</Label>
                  <Textarea
                    id="pay-message"
                    rows={2}
                    maxLength={PAYMENT_MESSAGE_MAX}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder={t("payments", "messagePlaceholder")}
                  />
                  <p className="mt-1 text-right text-xs text-ink-faint">
                    {message.length}/{PAYMENT_MESSAGE_MAX}
                  </p>
                </div>

                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-gold/35 bg-white px-3 py-2.5 text-sm leading-snug text-ink">
                  <input
                    type="checkbox"
                    required
                    checked={confirmedSent}
                    disabled={!amountValid}
                    onChange={(e) => setConfirmedSent(e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 rounded border-ink/30 accent-river"
                  />
                  <span>{confirmText}</span>
                </label>

                <FieldError message={error} />

                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  <Button type="button" variant="ghost" onClick={onClose}>
                    {t("common", "cancel")}
                  </Button>
                  <Button
                    type="submit"
                    disabled={busy || !amountValid || !confirmedSent}
                  >
                    {busy ? t("payments", "submitting") : t("payments", "submitButton")}
                  </Button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function AuthorTipBlock({
  authorId,
  authorUsername,
  authorDisplayName,
  storyId = null,
  storyTitle = null,
  className = "",
}: {
  authorId: string;
  authorUsername?: string | null;
  authorDisplayName: string;
  storyId?: string | null;
  storyTitle?: string | null;
  className?: string;
}) {
  const { t, session } = useApp();
  const [modalOpen, setModalOpen] = useState(false);

  const isPlatform = (authorUsername ?? "").toLowerCase() === PLATFORM_ACCOUNT_USERNAME;
  const isSelf = !!session && session.user.id === authorId;

  const settingsQuery = usePublicPaymentSettings();
  const paymentsEnabled = Boolean(
    settingsQuery.data?.payments_enabled && settingsQuery.data?.bkash_number,
  );

  const eligibilityQuery = useAuthorTipEligibility(
    authorId,
    paymentsEnabled && !isPlatform && !isSelf,
  );

  if (isPlatform || isSelf || !paymentsEnabled || !eligibilityQuery.data?.eligible) {
    return null;
  }

  return (
    <div
      data-payment-block="author-tip"
      className={`rounded-2xl border border-gold/30 bg-white p-5 shadow-card ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="font-serif text-lg font-bold text-ink">{authorDisplayName}</p>
          <p className="mt-0.5 text-sm text-ink-soft">{t("payments", "tipNote")}</p>
        </div>
        <Button
          type="button"
          variant="gold"
          onClick={() => setModalOpen(true)}
          className="shrink-0"
        >
          <HeartHandIcon />
          <span>{t("payments", "tipButton")}</span>
        </Button>
      </div>
      <PaymentSubmitModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        kind="tip"
        authorId={authorId}
        authorDisplayName={authorDisplayName}
        storyId={storyId}
        storyTitle={storyTitle}
      />
    </div>
  );
}

export function SupportGolpoNeerBlock({
  variant = "card",
  showLearnMore = false,
  className = "",
}: {
  variant?: "card" | "classic-end" | "footer";
  showLearnMore?: boolean;
  className?: string;
}) {
  const { t } = useApp();
  const [modalOpen, setModalOpen] = useState(false);
  const settingsQuery = usePublicPaymentSettings();
  const paymentsEnabled = Boolean(
    settingsQuery.data?.payments_enabled && settingsQuery.data?.bkash_number,
  );

  if (!paymentsEnabled) return null;

  if (variant === "footer") {
    return (
      <div data-payment-block="support-footer" className={className}>
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-gold/45 bg-white px-3 py-1.5 text-xs font-semibold text-ink transition-colors hover:border-river hover:text-river"
        >
          <HeartHandIcon />
          <span>{t("payments", "supportButton")}</span>
        </button>
        <PaymentSubmitModal
          open={modalOpen}
          onClose={() => setModalOpen(false)}
          kind="support"
        />
      </div>
    );
  }

  if (variant === "classic-end") {
    return (
      <div
        data-payment-block="support-classic-end"
        className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border border-ink/10 bg-paper-dark/50 px-4 py-3 ${className}`}
      >
        <p className="min-w-0 text-sm text-ink-soft">{t("payments", "classicEndLine")}</p>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setModalOpen(true)}
          className="shrink-0"
        >
          <HeartHandIcon />
          <span>{t("payments", "supportButton")}</span>
        </Button>
        <PaymentSubmitModal
          open={modalOpen}
          onClose={() => setModalOpen(false)}
          kind="support"
        />
      </div>
    );
  }

  return (
    <div
      data-payment-block="support-card"
      className={`rounded-2xl border border-gold/30 bg-white p-5 shadow-card ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="font-serif text-lg font-bold text-ink">{t("payments", "supportButton")}</p>
          <p className="mt-1 text-sm leading-relaxed text-ink-soft">
            {t("payments", "supportNote")}
          </p>
          {showLearnMore && (
            <Link
              to="/support"
              className="mt-2 inline-block text-xs font-semibold text-river hover:underline"
            >
              {t("payments", "supportPageLearnMore")} →
            </Link>
          )}
        </div>
        <Button
          type="button"
          variant="primary"
          onClick={() => setModalOpen(true)}
          className="shrink-0"
        >
          <HeartHandIcon />
          <span>{t("payments", "supportButton")}</span>
        </Button>
      </div>
      <PaymentSubmitModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        kind="support"
      />
    </div>
  );
}

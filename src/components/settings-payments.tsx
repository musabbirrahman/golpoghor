/**
 * Settings payments section:
 * - Reader "My contributions" status list (date, destination, amount, status)
 * - Author "Receive tips" opt-in + private payout bKash number + payout terms
 * - Author "My earnings" (pending "Not counted yet", held, available, paid out,
 *   per-tip history excluding TrxID/last4/rejected rows, payout history)
 *
 * The @golponeer platform account never sees author tip opt-in or earnings.
 */
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useApp } from "../lib/app-context";
import {
  DEMO_BKASH_NUMBER,
  PLATFORM_ACCOUNT_USERNAME,
  formatTaka,
  isValidBkashNumber,
} from "../lib/payments";
import { AppError, formatDate } from "../lib/utils";
import { Badge, Button, Card, FieldError, Input, Label } from "./ui";
import { usePublicPaymentSettings } from "./support-payment";

function statusTone(status: string): "gold" | "river" | "clay" | "sage" {
  if (status === "approved") return "river";
  if (status === "pending") return "gold";
  if (status === "rejected" || status === "reversed") return "clay";
  return "sage";
}

function statusText(t: (s: any, k: string) => string, status: string): string {
  if (status === "pending") return t("payments", "statusPending");
  if (status === "approved") return t("payments", "statusApproved");
  if (status === "rejected") return t("payments", "statusRejected");
  if (status === "reversed") return t("payments", "statusReversed");
  return status;
}

export function SettingsPaymentsSection() {
  const { t, locale, dp, profile, isDemoMode } = useApp();
  const queryClient = useQueryClient();
  const isPlatform = profile?.username?.toLowerCase() === PLATFORM_ACCOUNT_USERNAME;

  const publicSettingsQuery = usePublicPaymentSettings();
  const publicSettings = publicSettingsQuery.data;

  const contributionsQuery = useQuery({
    queryKey: ["my-contributions", profile?.id],
    queryFn: () => dp.getMyContributions(),
    enabled: !!profile,
    retry: false,
  });

  const payoutSettingsQuery = useQuery({
    queryKey: ["my-payout-settings", profile?.id],
    queryFn: () => dp.getMyPayoutSettings(),
    enabled: !!profile && !isPlatform,
    retry: false,
  });

  const earningsQuery = useQuery({
    queryKey: ["my-author-earnings", profile?.id],
    queryFn: () => dp.getMyAuthorEarningsSummary(),
    enabled: !!profile && !isPlatform,
    retry: false,
  });

  const tipHistoryQuery = useQuery({
    queryKey: ["my-author-tip-history", profile?.id],
    queryFn: () => dp.getMyAuthorTipHistory(),
    enabled: !!profile && !isPlatform,
    retry: false,
  });

  const payoutsQuery = useQuery({
    queryKey: ["my-author-payouts", profile?.id],
    queryFn: () => dp.getMyAuthorPayouts(),
    enabled: !!profile && !isPlatform,
    retry: false,
  });

  const [bkashInput, setBkashInput] = useState("");
  const [tipsEnabled, setTipsEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const ps = payoutSettingsQuery.data;
    if (!ps) return;
    setBkashInput(ps.bkash_number ?? "");
    setTipsEnabled(ps.tips_enabled);
  }, [payoutSettingsQuery.data?.bkash_number, payoutSettingsQuery.data?.tips_enabled]);

  if (!profile) return null;

  const paymentsEnabled = Boolean(
    publicSettings?.configured &&
      publicSettings?.payments_enabled &&
      publicSettings?.bkash_number,
  );
  const contributions = contributionsQuery.data ?? [];
  const payoutSettings = payoutSettingsQuery.data;
  const summary = earningsQuery.data;
  const tipHistory = tipHistoryQuery.data ?? [];
  const payouts = payoutsQuery.data ?? [];

  const trimmedBkash = bkashInput.trim();
  const isKeepingDemoNumber =
    isDemoMode &&
    trimmedBkash === DEMO_BKASH_NUMBER &&
    payoutSettings?.bkash_number === DEMO_BKASH_NUMBER;
  const bkashValid = isKeepingDemoNumber || isValidBkashNumber(trimmedBkash);

  async function saveAuthorSettings(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setSaved(false);
    if (trimmedBkash !== "" && !bkashValid) {
      setErr(t("errors", "invalidBkashNumber"));
      return;
    }
    if (tipsEnabled && !bkashValid) {
      setErr(t("errors", "bkashNumberRequired"));
      return;
    }
    setBusy(true);
    try {
      await dp.updateMyPayoutSettings({
        tips_enabled: tipsEnabled,
        bkash_number: trimmedBkash === "" ? null : trimmedBkash,
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
      queryClient.invalidateQueries({ queryKey: ["my-payout-settings", profile?.id] });
      queryClient.invalidateQueries({ queryKey: ["author-tip-eligibility", profile?.id] });
    } catch (error) {
      const code = error instanceof AppError ? error.code : "generic";
      const msg = t("errors", code);
      setErr(msg === code ? t("errors", "generic") : msg);
    } finally {
      setBusy(false);
    }
  }

  const showAuthorEarnings =
    !isPlatform &&
    (Boolean(payoutSettings?.tips_enabled) ||
      (summary?.pending_gross_taka ?? 0) > 0 ||
      (summary?.total_earned_taka ?? 0) > 0 ||
      (summary?.total_paid_out_taka ?? 0) > 0 ||
      tipHistory.length > 0 ||
      payouts.length > 0);

  if (publicSettingsQuery.isLoading) return null;

  if (!paymentsEnabled && contributions.length === 0 && !showAuthorEarnings) {
    return null;
  }

  return (
    <div className="mt-6 space-y-6">
      {/* Reader: My contributions */}
      {(paymentsEnabled || contributions.length > 0) && (
      <Card className="p-6">
        <h2 className="font-serif text-xl font-bold text-ink">
          {t("payments", "myContributionsTitle")}
        </h2>
        <div className="mt-2 h-0.5 w-10 bg-gold" aria-hidden />
        {contributions.length === 0 ? (
          <p className="mt-4 text-sm text-ink-faint">{t("payments", "myContributionsEmpty")}</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[420px] text-left text-sm">
              <thead className="border-b border-ink/10 text-xs text-ink-faint">
                <tr>
                  <th className="py-2 pr-3 font-medium">{t("payments", "colDate")}</th>
                  <th className="py-2 pr-3 font-medium">{t("payments", "colDestination")}</th>
                  <th className="py-2 pr-3 font-medium">{t("payments", "colAmount")}</th>
                  <th className="py-2 font-medium">{t("payments", "colStatus")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink/10">
                {contributions.map((c) => (
                  <tr key={c.id}>
                    <td className="whitespace-nowrap py-2.5 pr-3 text-xs text-ink-soft">
                      {formatDate(c.created_at, locale)}
                    </td>
                    <td className="py-2.5 pr-3">
                      <span className="font-medium text-ink">
                        {c.kind === "support"
                          ? t("payments", "colPlatform")
                          : c.author_name ?? c.author_username ?? "—"}
                      </span>
                      {c.story_title_snapshot && (
                        <span className="block text-xs text-ink-faint">
                          {c.story_title_snapshot}
                        </span>
                      )}
                      {c.status === "rejected" && c.reject_reason && (
                        <span className="block text-xs text-clay">{c.reject_reason}</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap py-2.5 pr-3 font-medium">
                      {formatTaka(c.amount_taka, locale)}
                    </td>
                    <td className="whitespace-nowrap py-2.5">
                      <Badge tone={statusTone(c.status)}>{statusText(t, c.status)}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      )}

      {/* Author: Receive tips & private payout settings */}
      {paymentsEnabled && !isPlatform && (
        <Card className="p-6">
          <h2 className="font-serif text-xl font-bold text-ink">
            {t("payments", "authorSettingsTitle")}
          </h2>
          <div className="mt-2 h-0.5 w-10 bg-gold" aria-hidden />

          <div className="mt-4 rounded-xl border border-gold/30 bg-paper/70 p-4 text-xs leading-relaxed text-ink-soft">
            <p className="font-semibold text-ink">{t("payments", "authorTermsHeading")}</p>
            <ul className="mt-1.5 list-disc space-y-1 pl-4">
              <li>{t("payments", "authorTermSplit")}</li>
              <li>{t("payments", "authorTermHold")}</li>
              <li>{t("payments", "authorTermMin")}</li>
              <li>{t("payments", "authorTermFee")}</li>
              <li>{t("payments", "authorTermTax")}</li>
              <li>{t("payments", "authorTermNonExclusive")}</li>
            </ul>
          </div>

          <form onSubmit={saveAuthorSettings} className="mt-4 space-y-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <Label htmlFor="author-payout-bkash">{t("payments", "authorBkashLabel")}</Label>
                {isDemoMode && isKeepingDemoNumber && (
                  <Badge tone="gold">{t("payments", "demoOnlyBadge")}</Badge>
                )}
              </div>
              <Input
                id="author-payout-bkash"
                inputMode="tel"
                maxLength={11}
                value={bkashInput}
                onChange={(e) => {
                  setBkashInput(e.target.value.replace(/[^0-9]/g, "").slice(0, 11));
                  setErr(null);
                  setSaved(false);
                }}
                placeholder="01XXXXXXXXX"
                className="font-mono"
              />
              <p className="mt-1 text-xs text-ink-faint">{t("payments", "authorBkashHint")}</p>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={tipsEnabled}
              onClick={() => {
                setErr(null);
                setSaved(false);
                if (!tipsEnabled && !bkashValid) {
                  setErr(t("errors", "bkashNumberRequired"));
                  return;
                }
                setTipsEnabled((v) => !v);
              }}
              className="flex w-full items-center justify-between gap-3 text-left"
            >
              <span className="text-sm font-medium text-ink">
                {t("payments", "authorOptInLabel")}
              </span>
              <span
                aria-hidden
                className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
                  tipsEnabled ? "bg-river" : "bg-ink/20"
                }`}
              >
                <span
                  className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${
                    tipsEnabled ? "left-[22px]" : "left-0.5"
                  }`}
                />
              </span>
            </button>

            <p className="text-xs text-ink-faint">{t("payments", "authorDisableNote")}</p>

            <FieldError message={err} />
            {saved && (
              <p className="text-sm text-river" role="status">
                {t("settings", "saved")}
              </p>
            )}

            <Button type="submit" disabled={busy}>
              {t("payments", "authorSettingsSave")}
            </Button>
          </form>
        </Card>
      )}

      {/* Author: Derived earnings & history */}
      {showAuthorEarnings && (
        <Card className="p-6">
          <h2 className="font-serif text-xl font-bold text-ink">
            {t("payments", "authorEarningsTitle")}
          </h2>
          <div className="mt-2 h-0.5 w-10 bg-gold" aria-hidden />

          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl bg-sage/60 p-3.5">
              <p className="text-xs text-ink-soft">{t("payments", "authorAvailableBalance")}</p>
              <p className="mt-1 font-serif text-xl font-bold text-river">
                {formatTaka(summary?.available_taka ?? 0, locale)}
              </p>
            </div>
            <div className="rounded-xl bg-paper p-3.5">
              <p className="text-xs text-ink-soft">{t("payments", "authorInHold")}</p>
              <p className="mt-1 font-serif text-xl font-bold text-ink">
                {formatTaka(summary?.held_taka ?? 0, locale)}
              </p>
            </div>
            <div className="rounded-xl bg-gold-soft/45 p-3.5">
              <p className="text-xs text-ink-soft">{t("payments", "authorPendingTips")}</p>
              <p className="mt-1 font-serif text-xl font-bold text-ink">
                {formatTaka(summary?.pending_net_taka ?? 0, locale)}
              </p>
              <p className="text-[11px] text-ink-faint">
                {t("payments", "authorEarningsNotCounted")}
              </p>
            </div>
            <div className="rounded-xl bg-paper p-3.5">
              <p className="text-xs text-ink-soft">{t("payments", "authorTotalPaidOut")}</p>
              <p className="mt-1 font-serif text-xl font-bold text-ink">
                {formatTaka(summary?.total_paid_out_taka ?? 0, locale)}
              </p>
            </div>
          </div>

          <h3 className="mt-6 text-sm font-bold text-ink">{t("payments", "authorTipHistory")}</h3>
          {tipHistory.length === 0 ? (
            <p className="mt-2 text-sm text-ink-faint">{t("payments", "authorTipHistoryEmpty")}</p>
          ) : (
            <div className="mt-2 overflow-x-auto">
              <table className="w-full min-w-[460px] text-left text-sm">
                <thead className="border-b border-ink/10 text-xs text-ink-faint">
                  <tr>
                    <th className="py-2 pr-3 font-medium">{t("payments", "colDate")}</th>
                    <th className="py-2 pr-3 font-medium">{t("payments", "colDestination")}</th>
                    <th className="py-2 pr-3 font-medium">{t("payments", "colGross")}</th>
                    <th className="py-2 pr-3 font-medium">{t("payments", "colNet")}</th>
                    <th className="py-2 font-medium">{t("payments", "colStatus")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink/10">
                  {tipHistory.map((item) => (
                    <tr key={item.id}>
                      <td className="whitespace-nowrap py-2.5 pr-3 text-xs text-ink-soft">
                        {formatDate(item.created_at, locale)}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span className="font-medium text-ink">
                          {item.story_title_snapshot ?? t("payments", "colAuthorPage")}
                        </span>
                        <span className="block text-xs text-ink-faint">
                          {t("payments", "authorSharedBy")}:{" "}
                          {item.is_anonymous || !item.display_name
                            ? t("payments", "authorAnonymousReader")
                            : item.display_name}
                        </span>
                        {item.message && (
                          <span className="mt-0.5 block text-xs text-ink-soft">
                            “{item.message}”
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap py-2.5 pr-3">
                        {formatTaka(item.gross_taka, locale)}
                      </td>
                      <td className="whitespace-nowrap py-2.5 pr-3 font-semibold text-river">
                        {formatTaka(item.author_net_taka, locale)}
                      </td>
                      <td className="whitespace-nowrap py-2.5">
                        <Badge tone={statusTone(item.status)}>{statusText(t, item.status)}</Badge>
                        {item.status === "pending" && (
                          <span className="block text-[11px] text-ink-faint">
                            {t("payments", "authorEarningsNotCounted")}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h3 className="mt-6 text-sm font-bold text-ink">{t("payments", "authorPayoutHistory")}</h3>
          {payouts.length === 0 ? (
            <p className="mt-2 text-sm text-ink-faint">{t("payments", "authorPayoutHistoryEmpty")}</p>
          ) : (
            <div className="mt-2 overflow-x-auto">
              <table className="w-full min-w-[400px] text-left text-sm">
                <thead className="border-b border-ink/10 text-xs text-ink-faint">
                  <tr>
                    <th className="py-2 pr-3 font-medium">{t("payments", "colDate")}</th>
                    <th className="py-2 pr-3 font-medium">{t("payments", "colAmount")}</th>
                    <th className="py-2 font-medium">TrxID</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink/10">
                  {payouts.map((p) => (
                    <tr key={p.id}>
                      <td className="whitespace-nowrap py-2 pr-3 text-xs text-ink-soft">
                        {formatDate(p.paid_at, locale)}
                      </td>
                      <td className="whitespace-nowrap py-2 pr-3 font-semibold text-river">
                        {formatTaka(p.amount_taka, locale)}
                      </td>
                      <td className="py-2 font-mono text-xs text-ink">{p.payout_trx_id}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

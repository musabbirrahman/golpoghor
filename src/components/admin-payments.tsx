/**
 * Admin Payments panel inside /admin/reports (strictly role === 'admin').
 *
 * Includes:
 * - Site payment settings (receiving bKash number, payments enabled toggle,
 *   guest submissions toggle with Turnstile warning)
 * - Submissions queue (pending / all, approve requiring exact received amount,
 *   reject requiring reason, reverse approved tip)
 * - Author balances (admin-only payout bKash numbers + Record payout modal)
 * - RFC-4180 CSV exports (submissions, earnings ledger, payouts)
 */
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useApp } from "../lib/app-context";
import {
  DEMO_BKASH_NUMBER,
  MIN_PAYOUT_TAKA,
  buildCsv,
  formatTaka,
  isValidBkashNumber,
  isValidTrxId,
  normalizeTrxId,
  parseTakaInteger,
} from "../lib/payments";
import type { AdminAuthorBalance, AdminPaymentSubmission } from "../lib/types";
import { AppError, formatDate } from "../lib/utils";
import { Badge, Button, Card, EmptyState, FieldError, Input, Label, Modal, Spinner, Textarea } from "./ui";
import { PUBLIC_PAYMENT_SETTINGS_KEY } from "./support-payment";

function errText(t: (s: any, k: string) => string, err: unknown): string {
  if (err instanceof AppError) {
    const msg = t("errors", err.code);
    return msg === err.code ? t("errors", "generic") : msg;
  }
  return t("errors", "generic");
}

function downloadCsv(filename: string, csv: string) {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function statusTone(status: string): "gold" | "river" | "clay" | "sage" {
  if (status === "approved") return "river";
  if (status === "pending") return "gold";
  return "clay";
}

function toLocalDatetimeInputValue(d: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function statusLabel(t: (s: any, k: string) => string, status: string): string {
  if (status === "pending") return t("payments", "statusPending");
  if (status === "approved") return t("payments", "statusApproved");
  if (status === "rejected") return t("payments", "statusRejected");
  if (status === "reversed") return t("payments", "statusReversed");
  return status;
}

export function AdminPaymentsTab() {
  const { t, locale, dp, isAdmin, isDemoMode } = useApp();
  const qc = useQueryClient();

  const [filter, setFilter] = useState<"pending" | "all">("pending");
  const [siteNum, setSiteNum] = useState("");
  const [siteEnabled, setSiteEnabled] = useState(false);
  const [siteBusy, setSiteBusy] = useState(false);
  const [siteSaved, setSiteSaved] = useState(false);
  const [siteErr, setSiteErr] = useState<string | null>(null);

  const [approveTarget, setApproveTarget] = useState<AdminPaymentSubmission | null>(null);
  const [approveAmountStr, setApproveAmountStr] = useState("");
  const [rejectTarget, setRejectTarget] = useState<AdminPaymentSubmission | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [reverseTarget, setReverseTarget] = useState<AdminPaymentSubmission | null>(null);
  const [reverseReason, setReverseReason] = useState("");
  const [actionBusy, setActionBusy] = useState(false);
  const [actionErr, setActionErr] = useState<string | null>(null);

  const [payoutTarget, setPayoutTarget] = useState<AdminAuthorBalance | null>(null);
  const [payoutAmountStr, setPayoutAmountStr] = useState("");
  const [payoutTrx, setPayoutTrx] = useState("");
  const [payoutDate, setPayoutDate] = useState("");
  const [payoutNote, setPayoutNote] = useState("");
  const [payoutBusy, setPayoutBusy] = useState(false);
  const [payoutErr, setPayoutErr] = useState<string | null>(null);

  const [exportErr, setExportErr] = useState<string | null>(null);

  const siteSettingsQuery = useQuery({
    queryKey: ["admin-site-payment-settings"],
    queryFn: () => dp.adminGetSitePaymentSettings(),
    enabled: isAdmin,
    retry: false,
  });

  const subsQuery = useQuery({
    queryKey: ["admin-payment-submissions", filter],
    queryFn: () => dp.adminListPaymentSubmissions(filter === "pending" ? "pending" : null),
    enabled: isAdmin,
    retry: false,
  });

  const balancesQuery = useQuery({
    queryKey: ["admin-author-balances"],
    queryFn: () => dp.adminListAuthorBalances(),
    enabled: isAdmin,
    retry: false,
  });

  useEffect(() => {
    const s = siteSettingsQuery.data;
    if (!s) return;
    setSiteNum(s.bkash_number ?? "");
    setSiteEnabled(s.payments_enabled);
  }, [siteSettingsQuery.data?.bkash_number, siteSettingsQuery.data?.payments_enabled]);

  if (!isAdmin) {
    return <EmptyState title={t("payments", "adminOnlyNote")} />;
  }

  if (siteSettingsQuery.isLoading) {
    return <Spinner />;
  }

  if (siteSettingsQuery.data && !siteSettingsQuery.data.configured) {
    return (
      <Card className="p-6">
        <h2 className="font-serif text-xl font-bold text-ink">
          {t("payments", "notSetUpTitle")}
        </h2>
        <div className="mt-2 h-0.5 w-10 bg-gold" aria-hidden />
        <p className="mt-3 text-sm text-ink-soft">{t("payments", "notSetUpBody")}</p>
      </Card>
    );
  }

  const refreshAll = () => {
    qc.invalidateQueries({ queryKey: ["admin-payment-submissions"] });
    qc.invalidateQueries({ queryKey: ["admin-author-balances"] });
    qc.invalidateQueries({ queryKey: ["admin-site-payment-settings"] });
    qc.invalidateQueries({ queryKey: PUBLIC_PAYMENT_SETTINGS_KEY });
    qc.invalidateQueries({ queryKey: ["author-tip-eligibility"] });
    qc.invalidateQueries({ queryKey: ["my-contributions"] });
    qc.invalidateQueries({ queryKey: ["my-author-earnings"] });
    qc.invalidateQueries({ queryKey: ["my-author-tip-history"] });
    qc.invalidateQueries({ queryKey: ["my-author-payouts"] });
  };

  async function saveSiteSettings(e: React.FormEvent) {
    e.preventDefault();
    setSiteErr(null);
    setSiteSaved(false);
    const trimmed = siteNum.trim();
    const keepingDemoSeed =
      isDemoMode &&
      trimmed === DEMO_BKASH_NUMBER &&
      siteSettingsQuery.data?.bkash_number === DEMO_BKASH_NUMBER;
    if (trimmed !== "" && !keepingDemoSeed && !isValidBkashNumber(trimmed)) {
      setSiteErr(t("errors", "invalidBkashNumber"));
      return;
    }
    if (siteEnabled && trimmed === "") {
      setSiteErr(t("errors", "bkashNumberRequired"));
      return;
    }
    setSiteBusy(true);
    try {
      await dp.adminUpdateSitePaymentSettings({
        bkash_number: trimmed === "" ? null : trimmed,
        payments_enabled: siteEnabled,
        guest_submissions_enabled: false,
      });
      setSiteSaved(true);
      setTimeout(() => setSiteSaved(false), 3000);
      refreshAll();
    } catch (err) {
      setSiteErr(errText(t, err));
    } finally {
      setSiteBusy(false);
    }
  }

  async function handleApprove() {
    if (!approveTarget) return;
    setActionErr(null);
    const amt = parseTakaInteger(approveAmountStr);
    if (amt !== approveTarget.amount_taka) {
      setActionErr(t("errors", "paymentAmountMismatch"));
      return;
    }
    setActionBusy(true);
    try {
      await dp.adminApprovePaymentSubmission(approveTarget.id, amt);
      setApproveTarget(null);
      setApproveAmountStr("");
      refreshAll();
    } catch (err) {
      setActionErr(errText(t, err));
    } finally {
      setActionBusy(false);
    }
  }

  async function handleReject() {
    if (!rejectTarget) return;
    setActionErr(null);
    if (!rejectReason.trim()) {
      setActionErr(t("errors", "rejectReasonRequired"));
      return;
    }
    setActionBusy(true);
    try {
      await dp.adminRejectPaymentSubmission(rejectTarget.id, rejectReason.trim());
      setRejectTarget(null);
      setRejectReason("");
      refreshAll();
    } catch (err) {
      setActionErr(errText(t, err));
    } finally {
      setActionBusy(false);
    }
  }

  async function handleReverse() {
    if (!reverseTarget) return;
    setActionErr(null);
    setActionBusy(true);
    try {
      await dp.adminReversePaymentSubmission(reverseTarget.id, reverseReason.trim());
      setReverseTarget(null);
      setReverseReason("");
      refreshAll();
    } catch (err) {
      setActionErr(errText(t, err));
    } finally {
      setActionBusy(false);
    }
  }

  async function handleRecordPayout() {
    if (!payoutTarget) return;
    setPayoutErr(null);
    const amt = parseTakaInteger(payoutAmountStr);
    if (amt === null || amt < MIN_PAYOUT_TAKA) {
      setPayoutErr(t("errors", "payoutBelowMinimum"));
      return;
    }
    if (amt > payoutTarget.available_taka) {
      setPayoutErr(t("errors", "payoutExceedsAvailable"));
      return;
    }
    const cleanTrx = normalizeTrxId(payoutTrx);
    if (!isValidTrxId(cleanTrx)) {
      setPayoutErr(t("errors", "invalidTrxId"));
      return;
    }
    setPayoutBusy(true);
    try {
      await dp.adminRecordAuthorPayout({
        author_id: payoutTarget.author_id,
        amount_taka: amt,
        payout_trx_id: cleanTrx,
        paid_at: payoutDate ? new Date(payoutDate).toISOString() : new Date().toISOString(),
        note: payoutNote.trim(),
      });
      setPayoutTarget(null);
      setPayoutAmountStr("");
      setPayoutTrx("");
      setPayoutDate("");
      setPayoutNote("");
      refreshAll();
    } catch (err) {
      setPayoutErr(errText(t, err));
    } finally {
      setPayoutBusy(false);
    }
  }

  async function exportSubmissions() {
    setExportErr(null);
    try {
      const rows = await dp.adminListPaymentSubmissions(null);
      const csv = buildCsv(
        ["id", "kind", "author_username", "story_title_snapshot", "reader_username", "display_name", "is_anonymous", "message", "amount_taka", "trx_id", "sender_last4", "status", "reject_reason", "created_at", "reviewed_at"],
        rows.map((r) => [
          r.id, r.kind, r.author_username ?? "", r.story_title_snapshot ?? "", r.reader_username ?? "",
          r.display_name, r.is_anonymous, r.message, r.amount_taka, r.trx_id, r.sender_last4,
          r.status, r.reject_reason, r.created_at, r.reviewed_at ?? "",
        ]),
      );
      downloadCsv("golponeer-payment-submissions.csv", csv);
    } catch (err) {
      setExportErr(errText(t, err));
    }
  }

  async function exportEarnings() {
    setExportErr(null);
    try {
      const rows = await dp.adminListAuthorEarnings();
      const csv = buildCsv(
        ["id", "submission_id", "entry_type", "reverses_earning_id", "author_id", "author_username", "gross_taka", "fee_taka", "net_taka", "available_at", "created_at"],
        rows.map((r) => [
          r.id, r.submission_id, r.entry_type, r.reverses_earning_id ?? "", r.author_id,
          r.author_username ?? "", r.gross_taka, r.fee_taka, r.net_taka, r.available_at, r.created_at,
        ]),
      );
      downloadCsv("golponeer-author-earnings.csv", csv);
    } catch (err) {
      setExportErr(errText(t, err));
    }
  }

  async function exportPayouts() {
    setExportErr(null);
    try {
      const rows = await dp.adminListAuthorPayouts();
      const csv = buildCsv(
        ["id", "author_id", "author_username", "amount_taka", "payout_trx_id", "paid_by", "paid_at", "note", "created_at"],
        rows.map((r) => [
          r.id, r.author_id, r.author_username ?? "", r.amount_taka, r.payout_trx_id,
          r.paid_by, r.paid_at, r.note, r.created_at,
        ]),
      );
      downloadCsv("golponeer-author-payouts.csv", csv);
    } catch (err) {
      setExportErr(errText(t, err));
    }
  }

  const subs = subsQuery.data ?? [];
  const balances = balancesQuery.data ?? [];

  return (
    <div className="space-y-6">
      {/* Site payment settings */}
      <Card className="p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-serif text-xl font-bold text-ink">
            {t("payments", "adminSettingsTitle")}
          </h2>
          {isDemoMode && <Badge tone="gold">{t("payments", "demoOnlyBadge")}</Badge>}
        </div>
        <div className="mt-2 h-0.5 w-10 bg-gold" aria-hidden />
        <form onSubmit={saveSiteSettings} className="mt-4 space-y-4">
          <div className="max-w-sm">
            <Label htmlFor="admin-site-bkash">{t("payments", "adminReceivingBkash")}</Label>
            <Input
              id="admin-site-bkash"
              maxLength={11}
              inputMode="tel"
              value={siteNum}
              onChange={(e) => {
                setSiteNum(e.target.value.replace(/[^0-9]/g, "").slice(0, 11));
                setSiteErr(null);
              }}
              placeholder="01XXXXXXXXX"
              className="font-mono"
            />
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 text-sm text-ink">
            <input
              type="checkbox"
              checked={siteEnabled}
              onChange={(e) => setSiteEnabled(e.target.checked)}
              className="h-4 w-4 rounded border-ink/30 accent-river"
            />
            <span>{t("payments", "adminEnablePayments")}</span>
          </label>

          <div>
            <label className="flex cursor-not-allowed items-center gap-2.5 text-sm text-ink-soft">
              <input
                type="checkbox"
                checked={false}
                disabled
                readOnly
                className="h-4 w-4 rounded border-ink/30 accent-river disabled:opacity-60"
              />
              <span>{t("payments", "adminEnableGuests")}</span>
            </label>
            <p className="mt-1 text-xs text-ink-faint">
              {t("payments", "adminGuestTurnstileNote")}
            </p>
          </div>

          <FieldError message={siteErr} />
          {siteSaved && (
            <p className="text-sm text-river" role="status">
              {t("settings", "saved")}
            </p>
          )}
          <Button type="submit" disabled={siteBusy}>
            {t("payments", "adminSaveSettings")}
          </Button>
        </form>
      </Card>

      {/* CSV exports */}
      <Card className="p-5">
        <h2 className="font-serif text-lg font-bold text-ink">
          {t("payments", "adminExportTitle")}
        </h2>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={exportSubmissions}>
            {t("payments", "adminExportSubmissions")}
          </Button>
          <Button size="sm" variant="outline" onClick={exportEarnings}>
            {t("payments", "adminExportEarnings")}
          </Button>
          <Button size="sm" variant="outline" onClick={exportPayouts}>
            {t("payments", "adminExportPayouts")}
          </Button>
        </div>
        <FieldError message={exportErr} />
      </Card>

      {/* Submissions queue */}
      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-serif text-xl font-bold text-ink">
            {t("payments", "adminQueueTitle")}
          </h2>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant={filter === "pending" ? "primary" : "secondary"}
              onClick={() => setFilter("pending")}
            >
              {t("payments", "adminFilterPending")}
            </Button>
            <Button
              size="sm"
              variant={filter === "all" ? "primary" : "secondary"}
              onClick={() => setFilter("all")}
            >
              {t("payments", "adminFilterAll")}
            </Button>
          </div>
        </div>
        <div className="mt-2 h-0.5 w-10 bg-gold" aria-hidden />

        {subsQuery.isLoading ? (
          <Spinner />
        ) : subs.length === 0 ? (
          <p className="mt-4 text-sm text-ink-faint">{t("payments", "adminNoSubmissions")}</p>
        ) : (
          <div className="mt-4 divide-y divide-ink/10">
            {subs.map((s) => (
              <div key={s.id} className="py-4 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={statusTone(s.status)}>{statusLabel(t, s.status)}</Badge>
                  <Badge>{s.kind === "tip" ? "Tip" : "Support GolpoNeer"}</Badge>
                  <span className="font-serif text-base font-bold text-ink">
                    {formatTaka(s.amount_taka, locale)}
                  </span>
                  <span className="ml-auto text-xs text-ink-faint">
                    {formatDate(s.created_at, locale)}
                  </span>
                </div>
                <div className="mt-2 grid gap-1 text-xs text-ink-soft sm:grid-cols-2">
                  <p>
                    <strong>{t("payments", "colDestination")}:</strong>{" "}
                    {s.kind === "support"
                      ? t("payments", "colPlatform")
                      : `${s.author_name ?? s.author_username ?? s.author_id}${s.story_title_snapshot ? ` · ${s.story_title_snapshot}` : ""}`}
                  </p>
                  <p>
                    <strong>TrxID:</strong>{" "}
                    <code className="font-mono font-semibold text-ink">{s.trx_id}</code> ·{" "}
                    <strong>Last 4:</strong>{" "}
                    <code className="font-mono font-semibold text-ink">{s.sender_last4}</code>
                  </p>
                  <p>
                    <strong>{t("payments", "authorSharedBy")}:</strong>{" "}
                    {s.is_anonymous
                      ? t("payments", "authorAnonymousReader")
                      : s.display_name || s.reader_username || "Guest"}
                    {s.reader_username ? ` (@${s.reader_username})` : ""}
                  </p>
                  {s.reject_reason && (
                    <p className="text-clay">
                      <strong>{t("payments", "adminRejectReasonLabel")}:</strong> {s.reject_reason}
                    </p>
                  )}
                </div>
                {s.message && (
                  <p className="mt-2 rounded-lg bg-paper/70 px-3 py-1.5 text-xs text-ink-soft">
                    “{s.message}”
                  </p>
                )}
                <div className="mt-3 flex flex-wrap gap-2">
                  {s.status === "pending" && (
                    <>
                      <Button
                        size="sm"
                        onClick={() => {
                          setActionErr(null);
                          setApproveAmountStr("");
                          setApproveTarget(s);
                        }}
                      >
                        {t("payments", "adminApprove")}
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => {
                          setActionErr(null);
                          setRejectReason("");
                          setRejectTarget(s);
                        }}
                      >
                        {t("payments", "adminReject")}
                      </Button>
                    </>
                  )}
                  {s.status === "approved" && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setActionErr(null);
                        setReverseReason("");
                        setReverseTarget(s);
                      }}
                    >
                      {t("payments", "adminReverse")}
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Author balances */}
      <Card className="p-5">
        <h2 className="font-serif text-xl font-bold text-ink">
          {t("payments", "adminBalancesTitle")}
        </h2>
        <div className="mt-2 h-0.5 w-10 bg-gold" aria-hidden />
        {balancesQuery.isLoading ? (
          <Spinner />
        ) : balances.length === 0 ? (
          <p className="mt-4 text-sm text-ink-faint">{t("payments", "adminBalancesEmpty")}</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b border-ink/10 text-xs text-ink-faint">
                <tr>
                  <th className="py-2 pr-3 font-medium">Author</th>
                  <th className="py-2 pr-3 font-medium">bKash (Admin only)</th>
                  <th className="py-2 pr-3 font-medium">{t("payments", "authorAvailableBalance")}</th>
                  <th className="py-2 pr-3 font-medium">{t("payments", "authorInHold")}</th>
                  <th className="py-2 pr-3 font-medium">{t("payments", "authorTotalPaidOut")}</th>
                  <th className="py-2 font-medium" />
                </tr>
              </thead>
              <tbody className="divide-y divide-ink/10">
                {balances.map((b) => (
                  <tr key={b.author_id}>
                    <td className="py-2.5 pr-3">
                      <span className="font-medium text-ink">{b.display_name}</span>
                      <span className="block text-xs text-ink-faint">@{b.username}</span>
                    </td>
                    <td className="whitespace-nowrap py-2.5 pr-3 font-mono text-xs text-ink">
                      {b.bkash_number ?? "—"}
                    </td>
                    <td className="whitespace-nowrap py-2.5 pr-3 font-semibold text-river">
                      {formatTaka(b.available_taka, locale)}
                    </td>
                    <td className="whitespace-nowrap py-2.5 pr-3">
                      {formatTaka(b.held_taka, locale)}
                    </td>
                    <td className="whitespace-nowrap py-2.5 pr-3">
                      {formatTaka(b.total_paid_out_taka, locale)}
                    </td>
                    <td className="whitespace-nowrap py-2.5 text-right">
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={b.available_taka < MIN_PAYOUT_TAKA}
                        onClick={() => {
                          setPayoutErr(null);
                          setPayoutAmountStr(String(b.available_taka));
                          setPayoutTrx("");
                          setPayoutDate(toLocalDatetimeInputValue());
                          setPayoutNote("");
                          setPayoutTarget(b);
                        }}
                      >
                        {t("payments", "adminRecordPayout")}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Approve Modal */}
      <Modal
        open={!!approveTarget}
        onClose={() => setApproveTarget(null)}
        title={t("payments", "adminApproveTitle")}
      >
        {approveTarget && (
          <div className="space-y-3 text-sm">
            <p className="rounded-lg bg-gold-soft/40 p-3 text-xs leading-relaxed text-ink-soft">
              {t("payments", "adminApproveChecklist")}
            </p>
            <p>
              <strong>TrxID:</strong> <code className="font-mono">{approveTarget.trx_id}</code> ·{" "}
              <strong>Last 4:</strong> <code className="font-mono">{approveTarget.sender_last4}</code>
            </p>
            <div>
              <Label htmlFor="admin-approve-amt">
                {t("payments", "adminConfirmAmountLabel").replace(
                  "{amount}",
                  String(approveTarget.amount_taka),
                )}
              </Label>
              <Input
                id="admin-approve-amt"
                inputMode="numeric"
                value={approveAmountStr}
                onChange={(e) => setApproveAmountStr(e.target.value.replace(/[^0-9]/g, ""))}
                placeholder={String(approveTarget.amount_taka)}
              />
            </div>
            <FieldError message={actionErr} />
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={() => setApproveTarget(null)}>
                {t("common", "cancel")}
              </Button>
              <Button disabled={actionBusy} onClick={handleApprove}>
                {t("payments", "adminApprove")}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Reject Modal */}
      <Modal
        open={!!rejectTarget}
        onClose={() => setRejectTarget(null)}
        title={t("payments", "adminRejectTitle")}
      >
        {rejectTarget && (
          <div className="space-y-3 text-sm">
            <div>
              <Label htmlFor="admin-reject-reason">{t("payments", "adminRejectReasonLabel")}</Label>
              <Textarea
                id="admin-reject-reason"
                rows={3}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder={t("payments", "adminRejectReasonPlaceholder")}
              />
            </div>
            <FieldError message={actionErr} />
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={() => setRejectTarget(null)}>
                {t("common", "cancel")}
              </Button>
              <Button variant="danger" disabled={actionBusy} onClick={handleReject}>
                {t("payments", "adminReject")}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Reverse Modal */}
      <Modal
        open={!!reverseTarget}
        onClose={() => setReverseTarget(null)}
        title={t("payments", "adminReverseTitle")}
      >
        {reverseTarget && (
          <div className="space-y-3 text-sm">
            <p className="rounded-lg bg-clay-soft p-3 text-xs leading-relaxed text-clay-dark">
              {t("payments", "adminReverseWarning")}
            </p>
            <div>
              <Label htmlFor="admin-reverse-reason">{t("payments", "adminReverseReasonLabel")}</Label>
              <Textarea
                id="admin-reverse-reason"
                rows={2}
                value={reverseReason}
                onChange={(e) => setReverseReason(e.target.value)}
              />
            </div>
            <FieldError message={actionErr} />
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={() => setReverseTarget(null)}>
                {t("common", "cancel")}
              </Button>
              <Button variant="danger" disabled={actionBusy} onClick={handleReverse}>
                {t("payments", "adminReverse")}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Payout Modal */}
      <Modal
        open={!!payoutTarget}
        onClose={() => setPayoutTarget(null)}
        title={t("payments", "adminRecordPayout")}
      >
        {payoutTarget && (
          <div className="space-y-3 text-sm">
            <p className="text-xs text-ink-soft">
              <strong>{payoutTarget.display_name}</strong> (@{payoutTarget.username}) · bKash:{" "}
              <code className="font-mono">{payoutTarget.bkash_number ?? "—"}</code> · Available:{" "}
              <strong>{formatTaka(payoutTarget.available_taka, locale)}</strong>
            </p>
            <div>
              <Label htmlFor="admin-payout-amt">{t("payments", "adminPayoutAmountLabel")}</Label>
              <Input
                id="admin-payout-amt"
                inputMode="numeric"
                value={payoutAmountStr}
                onChange={(e) => setPayoutAmountStr(e.target.value.replace(/[^0-9]/g, ""))}
              />
            </div>
            <div>
              <Label htmlFor="admin-payout-trx">{t("payments", "adminPayoutTrxLabel")}</Label>
              <Input
                id="admin-payout-trx"
                maxLength={20}
                value={payoutTrx}
                onChange={(e) => setPayoutTrx(e.target.value.toUpperCase())}
                className="font-mono uppercase"
              />
            </div>
            <div>
              <Label htmlFor="admin-payout-date">{t("payments", "adminPayoutDateLabel")}</Label>
              <Input
                id="admin-payout-date"
                type="datetime-local"
                value={payoutDate}
                onChange={(e) => setPayoutDate(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="admin-payout-note">{t("payments", "adminPayoutNoteLabel")}</Label>
              <Input
                id="admin-payout-note"
                value={payoutNote}
                onChange={(e) => setPayoutNote(e.target.value)}
              />
            </div>
            <FieldError message={payoutErr} />
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={() => setPayoutTarget(null)}>
                {t("common", "cancel")}
              </Button>
              <Button disabled={payoutBusy} onClick={handleRecordPayout}>
                {t("payments", "adminRecordPayout")}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

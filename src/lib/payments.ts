/**
 * Pure payment domain constants and helpers for GolpoNeer Author Tips
 * and Support GolpoNeer.
 *
 * Owner-locked rules:
 * - Tip split: 90% author / 10% GolpoNeer.
 *   authorNet = floor(amount * 0.9) taka; platformFee = amount - authorNet.
 *   Implemented using exact integer arithmetic: Math.floor((amount * 9) / 10).
 * - Amount range: integer ৳20–৳5,000. Presets: ৳20 / ৳50 / ৳100 / ৳250.
 * - Minimum payout: ৳500. Hold period: 7 days after approval.
 * - Platform account username: `golponeer` (never receives tips).
 * - Demo-only bKash number: `01000000000` (non-existent BD operator prefix).
 *   Real UI & DB validation stay strictly at /^01[3-9][0-9]{8}$/.
 */
import type { AuthorEarningEntry, AuthorPayout, Locale } from "./types";
import { toBnDigits } from "./utils";

export const MIN_TIP_TAKA = 20;
export const MAX_TIP_TAKA = 5000;
export const TIP_PRESETS = [20, 50, 100, 250] as const;
export const MIN_PAYOUT_TAKA = 500;
export const HOLD_DAYS = 7;

export const PLATFORM_ACCOUNT_USERNAME = "golponeer";
export const SUPPORT_CONTACT_EMAIL = "golponeer.app@gmail.com";

/** Non-existent BD operator prefix — used exclusively in DemoProvider seed data. */
export const DEMO_BKASH_NUMBER = "01000000000";

export const BKASH_NUMBER_RE = /^01[3-9][0-9]{8}$/;
export const TRX_ID_RE = /^[A-Z0-9]{8,20}$/;
export const SENDER_LAST4_RE = /^[0-9]{4}$/;

export const PAYMENT_MESSAGE_MAX = 300;
export const PAYMENT_DISPLAY_NAME_MAX = 80;
export const REJECT_REASON_MAX = 500;
export const PAYOUT_NOTE_MAX = 500;

export const RATE_LIMIT_READER_PENDING_PER_HOUR = 5;
export const RATE_LIMIT_LAST4_PENDING_PER_HOUR = 3;
export const RATE_LIMIT_GUEST_PENDING_QUEUE_CAP = 100;

export interface TipSplit {
  grossTaka: number;
  authorNetTaka: number;
  platformFeeTaka: number;
}

/**
 * Compute exact integer 90/10 split matching floor(amount * 0.9) without
 * floating-point rounding drift. Throws RangeError for invalid amounts.
 */
export function computeTipSplit(amountTaka: number): TipSplit {
  if (
    typeof amountTaka !== "number" ||
    !Number.isInteger(amountTaka) ||
    amountTaka < MIN_TIP_TAKA ||
    amountTaka > MAX_TIP_TAKA
  ) {
    throw new RangeError(
      `Amount must be an integer between ${MIN_TIP_TAKA} and ${MAX_TIP_TAKA}.`,
    );
  }
  const authorNetTaka = Math.floor((amountTaka * 9) / 10);
  const platformFeeTaka = amountTaka - authorNetTaka;
  return { grossTaka: amountTaka, authorNetTaka, platformFeeTaka };
}

export function normalizeTrxId(raw: string): string {
  return raw.trim().toUpperCase();
}

export function isValidTrxId(raw: string): boolean {
  return TRX_ID_RE.test(normalizeTrxId(raw));
}

export function isValidBkashNumber(raw: string): boolean {
  return BKASH_NUMBER_RE.test(raw.trim());
}

export function isValidSenderLast4(raw: string): boolean {
  return SENDER_LAST4_RE.test(raw.trim());
}

export function parseTakaInteger(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^[0-9]+$/.test(trimmed)) return null;
  const n = Number(trimmed);
  if (!Number.isSafeInteger(n)) return null;
  return n;
}

export interface DerivedAuthorBalances {
  availableTaka: number;
  heldTaka: number;
  totalPaidOutTaka: number;
  totalNetEarnedTaka: number;
}

/**
 * Derive an author's balances solely from immutable ledger entries minus payouts.
 * Reversals carry the original credit's `available_at`, so reversing a held tip
 * offsets `heldTaka` only, and reversing an available tip offsets `availableTaka`.
 */
export function deriveAuthorBalances(
  earnings: Pick<AuthorEarningEntry, "net_taka" | "available_at">[],
  payouts: Pick<AuthorPayout, "amount_taka">[],
  nowMs: number = Date.now(),
): DerivedAuthorBalances {
  let availableEarnings = 0;
  let heldEarnings = 0;
  for (const entry of earnings) {
    const availMs = new Date(entry.available_at).getTime();
    if (availMs <= nowMs) {
      availableEarnings += entry.net_taka;
    } else {
      heldEarnings += entry.net_taka;
    }
  }
  const totalPaidOutTaka = payouts.reduce((sum, p) => sum + p.amount_taka, 0);
  const availableTaka = availableEarnings - totalPaidOutTaka;
  const totalNetEarnedTaka = availableEarnings + heldEarnings;
  return {
    availableTaka,
    heldTaka: heldEarnings,
    totalPaidOutTaka,
    totalNetEarnedTaka,
  };
}

export function formatTaka(amount: number, locale: Locale): string {
  const formatted = amount.toLocaleString("en-US");
  return `৳${locale === "bn" ? toBnDigits(formatted) : formatted}`;
}

export function shortSubmissionRef(id: string): string {
  const compact = id.replace(/[^a-zA-Z0-9]/g, "").slice(0, 8).toUpperCase();
  return `GN-${compact}`;
}

/**
 * Detect missing-table / missing-RPC errors before the owner runs the
 * payments migration so every surface fails closed calmly.
 */
export function isMissingPaymentsSchemaError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const obj = err as { code?: unknown; message?: unknown; details?: unknown; hint?: unknown };
  const code = typeof obj.code === "string" ? obj.code.toUpperCase() : "";
  if (code === "42P01" || code === "42883" || code === "PGRST202" || code === "PGRST205") {
    return true;
  }
  const msg = `${typeof obj.message === "string" ? obj.message : ""} ${
    typeof obj.details === "string" ? obj.details : ""
  }`;
  return (
    /\b(42P01|42883|PGRST202|PGRST205)\b/i.test(msg) ||
    /could not find the (function|table)/i.test(msg) ||
    /does not exist/i.test(msg) && /(payment_submissions|author_earnings|author_payouts|author_payout_settings|site_payment_settings|get_public_payment_settings|check_author_tip_eligibility|get_my_author_tip_history|get_my_author_earnings_summary|get_my_contributions|admin_list_payment_submissions|admin_list_author_balances|admin_list_author_earnings|admin_list_author_payouts)/i.test(msg)
  );
}

/**
 * Build RFC-4180 CSV with UTF-8 BOM and spreadsheet formula-injection
 * neutralization on string cells starting with =, +, -, @, \t, or \r.
 */
export function buildCsv(headers: string[], rows: unknown[][]): string {
  const escapeCell = (val: unknown): string => {
    if (val === null || val === undefined) return "";
    if (typeof val === "number" || typeof val === "boolean") return String(val);
    let str = String(val);
    if (/^[=+\-@\t\r]/.test(str)) {
      str = `'${str}`;
    }
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const lines = [
    headers.map(escapeCell).join(","),
    ...rows.map((row) => row.map(escapeCell).join(",")),
  ];
  return `\uFEFF${lines.join("\r\n")}`;
}

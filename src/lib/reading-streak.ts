/**
 * Gentle weekly reading days store (zero pressure, no penalty, no streak break anxiety).
 * Merges browser-local reading days with server-side RPC days when signed in.
 */

const STORAGE_PREFIX = "gn:reading-days:";

export interface WeekReadingDay {
  date: string;
  labelBn: string;
  labelEn: string;
  active: boolean;
}

const BN_DAYS = ["রবি", "সোম", "মঙ্গল", "বুধ", "বৃহঃ", "শুক্র", "শনি"];
const EN_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function utcDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function storageKey(userId?: string | null): string {
  return `${STORAGE_PREFIX}${userId || "guest"}`;
}

function readLocalSet(userId?: string | null): Set<string> {
  if (typeof localStorage === "undefined") return new Set();
  try {
    const raw = localStorage.getItem(storageKey(userId));
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((d): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d)));
  } catch {
    return new Set();
  }
}

export function recordReadingDay(userId?: string | null, when = new Date()): void {
  if (typeof localStorage === "undefined") return;
  try {
    const key = storageKey(userId);
    const days = readLocalSet(userId);
    const today = utcDateKey(when);
    days.add(today);
    const cutoff = new Date(when.getTime() - 14 * 86400000);
    const cutoffKey = utcDateKey(cutoff);
    const trimmed = [...days].filter((d) => d >= cutoffKey).sort();
    localStorage.setItem(key, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota or privacy-mode errors gracefully.
  }
}

export function getLocalReadingDaysThisWeek(userId?: string | null, now = new Date()): string[] {
  const cutoffKey = utcDateKey(new Date(now.getTime() - 6 * 86400000));
  const todayKey = utcDateKey(now);
  return [...readLocalSet(userId)]
    .filter((d) => d >= cutoffKey && d <= todayKey)
    .sort();
}

export function mergeWeekReadingDays(
  localDays: readonly string[],
  serverDays: readonly string[],
  now = new Date()
): { days: WeekReadingDay[]; count: number } {
  const activeSet = new Set<string>();
  for (const d of localDays) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) activeSet.add(d);
  }
  for (const d of serverDays) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) activeSet.add(d);
  }
  const days: WeekReadingDay[] = [];
  let count = 0;
  for (let i = 6; i >= 0; i--) {
    const dt = new Date(now.getTime() - i * 86400000);
    const key = utcDateKey(dt);
    const dow = dt.getUTCDay();
    const active = activeSet.has(key);
    if (active) count++;
    days.push({
      date: key,
      labelBn: BN_DAYS[dow],
      labelEn: EN_DAYS[dow],
      active,
    });
  }
  return { days, count };
}

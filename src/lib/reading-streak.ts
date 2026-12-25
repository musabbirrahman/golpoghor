/**
 * Gentle weekly reading days & reading activity log store.
 * Zero pressure, no guilt, no streak-break anxiety.
 * Merges browser-local reading log with server-side RPC activity when signed in.
 */
import type { ReadingDayActivity, ReadingDayEntry } from "./types";

const STORAGE_PREFIX = "gn:reading-days:";
const LOG_STORAGE_PREFIX = "gn:reading-log:";
const MAX_RETENTION_DAYS = 60;

export interface WeekReadingDay {
  date: string;
  labelBn: string;
  labelEn: string;
  active: boolean;
}

export interface RichWeekReadingDay extends WeekReadingDay {
  isToday: boolean;
  minutes: number;
  entries: ReadingDayEntry[];
}

export interface ReadingStreakSummary {
  days: RichWeekReadingDay[];
  daysThisWeek: number;
  minutesThisWeek: number;
  currentStreakDays: number;
  readToday: boolean;
}

export interface ReadingSessionInput {
  storyId: string;
  storyTitle: string;
  storySlug: string;
  authorUsername: string;
  chapterId?: string | null;
  chapterTitle?: string | null;
  chapterSlug?: string | null;
  secondsDelta?: number;
}

const BN_DAYS = ["রবি", "সোম", "মঙ্গল", "বুধ", "বৃহঃ", "শুক্র", "শনি"];
const EN_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function utcDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function isDateKey(v: unknown): v is string {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
}

function storageKey(userId?: string | null): string {
  return `${STORAGE_PREFIX}${userId || "guest"}`;
}

function logStorageKey(userId?: string | null): string {
  return `${LOG_STORAGE_PREFIX}${userId || "guest"}`;
}

function entryKey(storyId: string, chapterId: string | null): string {
  return `${storyId}::${chapterId ?? ""}`;
}

function readLocalSet(userId?: string | null): Set<string> {
  if (typeof localStorage === "undefined") return new Set();
  try {
    const raw = localStorage.getItem(storageKey(userId));
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter(isDateKey));
  } catch {
    return new Set();
  }
}

export function recordReadingDay(userId?: string | null, when = new Date()): void {
  if (typeof localStorage === "undefined") return;
  try {
    const key = storageKey(userId);
    const days = readLocalSet(userId);
    days.add(utcDateKey(when));
    const cutoffKey = utcDateKey(new Date(when.getTime() - MAX_RETENTION_DAYS * 86400000));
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
  for (const d of localDays) if (isDateKey(d)) activeSet.add(d);
  for (const d of serverDays) if (isDateKey(d)) activeSet.add(d);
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

function readLocalActivityMap(userId?: string | null): Map<string, ReadingDayEntry[]> {
  const map = new Map<string, ReadingDayEntry[]>();
  if (typeof localStorage === "undefined") return map;
  try {
    const raw = localStorage.getItem(logStorageKey(userId));
    if (!raw) return map;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return map;
    for (const [date, list] of Object.entries(parsed as Record<string, unknown>)) {
      if (!isDateKey(date) || !Array.isArray(list)) continue;
      const valid: ReadingDayEntry[] = [];
      for (const item of list) {
        if (!item || typeof item !== "object") continue;
        const r = item as Partial<ReadingDayEntry>;
        if (typeof r.storyId !== "string" || typeof r.storyTitle !== "string") continue;
        const seconds =
          typeof r.seconds === "number" && Number.isFinite(r.seconds) && r.seconds >= 0
            ? Math.floor(r.seconds)
            : 0;
        const minutes =
          typeof r.minutes === "number" && Number.isFinite(r.minutes) && r.minutes >= 1
            ? Math.floor(r.minutes)
            : Math.max(1, Math.round(seconds / 60));
        valid.push({
          storyId: r.storyId,
          storyTitle: r.storyTitle,
          storySlug: typeof r.storySlug === "string" ? r.storySlug : "",
          authorUsername: typeof r.authorUsername === "string" ? r.authorUsername : "",
          chapterId: typeof r.chapterId === "string" ? r.chapterId : null,
          chapterTitle: typeof r.chapterTitle === "string" ? r.chapterTitle : null,
          chapterSlug: typeof r.chapterSlug === "string" ? r.chapterSlug : null,
          seconds,
          minutes,
        });
      }
      if (valid.length > 0) map.set(date, valid);
    }
  } catch {
    return new Map();
  }
  return map;
}

export function recordReadingSession(
  userId: string | null | undefined,
  input: ReadingSessionInput,
  when = new Date()
): void {
  if (!input.storyId || !input.storyTitle) return;
  recordReadingDay(userId, when);
  if (typeof localStorage === "undefined") return;
  try {
    const today = utcDateKey(when);
    const cutoffKey = utcDateKey(new Date(when.getTime() - MAX_RETENTION_DAYS * 86400000));
    const map = readLocalActivityMap(userId);
    const list = map.get(today) ? [...map.get(today)!] : [];
    const chId = input.chapterId ?? null;
    const targetKey = entryKey(input.storyId, chId);
    const delta =
      typeof input.secondsDelta === "number" && Number.isFinite(input.secondsDelta) && input.secondsDelta > 0
        ? Math.floor(input.secondsDelta)
        : 0;
    const idx = list.findIndex((e) => entryKey(e.storyId, e.chapterId) === targetKey);
    if (idx >= 0) {
      const prev = list[idx];
      const nextSeconds = prev.seconds + delta;
      list[idx] = {
        ...prev,
        storyTitle: input.storyTitle || prev.storyTitle,
        storySlug: input.storySlug || prev.storySlug,
        authorUsername: input.authorUsername || prev.authorUsername,
        chapterTitle: input.chapterTitle ?? prev.chapterTitle,
        chapterSlug: input.chapterSlug ?? prev.chapterSlug,
        seconds: nextSeconds,
        minutes: Math.max(1, Math.round(nextSeconds / 60)),
      };
    } else {
      list.push({
        storyId: input.storyId,
        storyTitle: input.storyTitle,
        storySlug: input.storySlug,
        authorUsername: input.authorUsername,
        chapterId: chId,
        chapterTitle: input.chapterTitle ?? null,
        chapterSlug: input.chapterSlug ?? null,
        seconds: delta,
        minutes: Math.max(1, Math.round(delta / 60)),
      });
    }
    map.set(today, list);

    const out: Record<string, ReadingDayEntry[]> = {};
    for (const [date, entries] of [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      if (date >= cutoffKey) out[date] = entries;
    }
    localStorage.setItem(logStorageKey(userId), JSON.stringify(out));
  } catch {
    // Ignore storage quota or privacy-mode errors gracefully.
  }
}

export function getLocalReadingActivity(
  userId?: string | null,
  days = MAX_RETENTION_DAYS,
  now = new Date()
): ReadingDayActivity[] {
  const safeDays = Math.max(1, Math.min(MAX_RETENTION_DAYS, Math.floor(days)));
  const cutoffKey = utcDateKey(new Date(now.getTime() - (safeDays - 1) * 86400000));
  const todayKey = utcDateKey(now);
  const map = readLocalActivityMap(userId);
  const out: ReadingDayActivity[] = [];
  for (const [date, entries] of map.entries()) {
    if (date < cutoffKey || date > todayKey) continue;
    const totalSeconds = entries.reduce((sum, e) => sum + e.seconds, 0);
    const entryMinSum = entries.reduce((sum, e) => sum + Math.max(1, e.minutes), 0);
    const minutes = totalSeconds > 0 ? Math.max(1, Math.round(totalSeconds / 60)) : entryMinSum;
    out.push({ date, minutes, entries });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

function mergeActivitySources(
  localActivity: readonly ReadingDayActivity[],
  serverActivity: readonly ReadingDayActivity[],
  fallbackDates: readonly string[]
): { byDate: Map<string, ReadingDayEntry[]>; activeDates: Set<string> } {
  const byDate = new Map<string, ReadingDayEntry[]>();
  const activeDates = new Set<string>();

  const upsert = (date: string, entry: ReadingDayEntry) => {
    if (!isDateKey(date)) return;
    activeDates.add(date);
    const list = byDate.get(date) ?? [];
    const k = entryKey(entry.storyId, entry.chapterId);
    const idx = list.findIndex((e) => entryKey(e.storyId, e.chapterId) === k);
    if (idx >= 0) {
      const prev = list[idx];
      const seconds = Math.max(prev.seconds, entry.seconds);
      list[idx] = {
        storyId: prev.storyId,
        storyTitle: entry.storyTitle || prev.storyTitle,
        storySlug: entry.storySlug || prev.storySlug,
        authorUsername: entry.authorUsername || prev.authorUsername,
        chapterId: prev.chapterId,
        chapterTitle: entry.chapterTitle ?? prev.chapterTitle,
        chapterSlug: entry.chapterSlug ?? prev.chapterSlug,
        seconds,
        minutes: Math.max(1, Math.round(seconds / 60), Math.max(prev.minutes, entry.minutes)),
      };
    } else {
      const seconds = Math.max(0, entry.seconds);
      list.push({
        ...entry,
        seconds,
        minutes: Math.max(1, entry.minutes || Math.round(seconds / 60)),
      });
    }
    byDate.set(date, list);
  };

  for (const day of localActivity) {
    if (!isDateKey(day.date)) continue;
    activeDates.add(day.date);
    for (const e of day.entries) upsert(day.date, e);
  }
  for (const day of serverActivity) {
    if (!isDateKey(day.date)) continue;
    activeDates.add(day.date);
    for (const e of day.entries) upsert(day.date, e);
  }
  for (const d of fallbackDates) {
    if (isDateKey(d)) activeDates.add(d);
  }

  return { byDate, activeDates };
}

function dayMinutesFor(entries: readonly ReadingDayEntry[], active: boolean): number {
  if (!active) return 0;
  if (entries.length === 0) return 0;
  const totalSeconds = entries.reduce((sum, e) => sum + e.seconds, 0);
  if (totalSeconds >= 60) return Math.round(totalSeconds / 60);
  return Math.max(1, entries.reduce((sum, e) => sum + Math.max(1, e.minutes), 0));
}

export function buildReadingStreakSummary(
  localActivity: readonly ReadingDayActivity[],
  serverActivity: readonly ReadingDayActivity[],
  fallbackDates: readonly string[] = [],
  now = new Date()
): ReadingStreakSummary {
  const { byDate, activeDates } = mergeActivitySources(localActivity, serverActivity, fallbackDates);
  const todayKey = utcDateKey(now);
  const days: RichWeekReadingDay[] = [];
  let daysThisWeek = 0;
  let minutesThisWeek = 0;

  for (let i = 6; i >= 0; i--) {
    const dt = new Date(now.getTime() - i * 86400000);
    const key = utcDateKey(dt);
    const dow = dt.getUTCDay();
    const active = activeDates.has(key);
    const entries = [...(byDate.get(key) ?? [])].sort(
      (a, b) => b.seconds - a.seconds || a.storyTitle.localeCompare(b.storyTitle)
    );
    const minutes = dayMinutesFor(entries, active);
    if (active) daysThisWeek++;
    minutesThisWeek += minutes;
    days.push({
      date: key,
      labelBn: BN_DAYS[dow],
      labelEn: EN_DAYS[dow],
      isToday: key === todayKey,
      active,
      minutes,
      entries,
    });
  }

  // Gentle consecutive streak: counts backward from today, OR from yesterday if
  // today hasn't had a reading moment yet (zero penalty before the day ends).
  const readToday = activeDates.has(todayKey);
  let currentStreakDays = 0;
  const startOffset = readToday ? 0 : 1;
  for (let i = startOffset; i < MAX_RETENTION_DAYS; i++) {
    const key = utcDateKey(new Date(now.getTime() - i * 86400000));
    if (activeDates.has(key)) currentStreakDays++;
    else break;
  }

  return {
    days,
    daysThisWeek,
    minutesThisWeek,
    currentStreakDays,
    readToday,
  };
}

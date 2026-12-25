import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useApp } from "../lib/app-context";
import {
  buildReadingStreakSummary,
  getLocalReadingActivity,
  type RichWeekReadingDay,
} from "../lib/reading-streak";
import { toBnDigits } from "../lib/utils";
import type { ReadingDayEntry } from "../lib/types";

function formatCount(n: number, locale: "bn" | "en"): string {
  return locale === "bn" ? toBnDigits(n) : String(n);
}

function entryHref(e: ReadingDayEntry): string | null {
  if (!e.authorUsername || !e.storySlug) return null;
  const base = `/stories/${encodeURIComponent(e.authorUsername)}/${encodeURIComponent(e.storySlug)}`;
  return e.chapterSlug ? `${base}/${encodeURIComponent(e.chapterSlug)}` : base;
}

/**
 * Calm, interactive weekly reading tracker:
 * - Shows 7 day dots with story/chapter count and minutes read each day
 * - Shows total minutes this week and current consecutive streak days
 * - Clicking any day reveals what was read (with direct story/chapter links)
 * - Zero guilt, zero break warnings, works gently on both Homepage and Library.
 */
export function GentleReadingStreak({ compact = false }: { compact?: boolean }) {
  const { t, locale, dp, session } = useApp();
  const userId = session?.user.id ?? null;

  const activityQuery = useQuery({
    queryKey: ["reading-activity", userId],
    queryFn: () => dp.getMyReadingActivity(30),
    enabled: !!userId,
    staleTime: 60_000,
  });

  const serverDaysQuery = useQuery({
    queryKey: ["reading-days-week", userId],
    queryFn: () => dp.getMyReadingDaysThisWeek(),
    enabled: !!userId,
    staleTime: 60_000,
  });

  const localActivity = useMemo(() => getLocalReadingActivity(userId, 60), [userId]);

  const summary = useMemo(
    () =>
      buildReadingStreakSummary(
        localActivity,
        activityQuery.data ?? [],
        serverDaysQuery.data ?? []
      ),
    [localActivity, activityQuery.data, serverDaysQuery.data]
  );

  const [selectedDate, setSelectedDate] = useState<string | null>(() => {
    if (compact) return null;
    const latestActive = [...summary.days].reverse().find((d) => d.active);
    return latestActive?.date ?? null;
  });

  // All hooks live strictly above this early return.
  if (compact && !session && summary.daysThisWeek === 0 && summary.currentStreakDays === 0) {
    return null;
  }

  const selectedDay: RichWeekReadingDay | null =
    summary.days.find((d) => d.date === selectedDate) ?? null;

  const countText = formatCount(summary.daysThisWeek, locale);
  const streakText = formatCount(summary.currentStreakDays, locale);
  const minutesWeekText = formatCount(summary.minutesThisWeek, locale);

  const headline =
    summary.daysThisWeek === 0
      ? t("streak", "emptyTitle")
      : summary.daysThisWeek === 1
        ? t("streak", "oneDayTitle")
        : t("streak", "daysTitle").replace("{count}", countText);

  const note =
    summary.daysThisWeek === 0 && summary.currentStreakDays === 0
      ? t("streak", "emptyHint")
      : summary.daysThisWeek >= 7
        ? t("streak", "fullWeekNote")
        : summary.currentStreakDays > 0 && !summary.readToday
          ? t("streak", "continueGentleNote")
          : t("streak", "gentleNote");

  const streakLabel =
    summary.currentStreakDays === 1
      ? t("streak", "streakOneDayBadge")
      : t("streak", "streakDaysBadge").replace("{count}", streakText);

  const toggleDay = (date: string) => {
    setSelectedDate((prev) => (prev === date ? null : date));
  };

  const dayDisplayName = (d: RichWeekReadingDay) => {
    const label = locale === "bn" ? d.labelBn : d.labelEn;
    return d.isToday ? `${label} (${t("streak", "todayLabel")})` : label;
  };

  return (
    <section
      className={
        compact
          ? "mt-6 rounded-2xl border border-gold/25 bg-white p-4 shadow-card"
          : "mt-6 rounded-2xl border border-gold/25 bg-white p-4 shadow-card sm:p-5"
      }
      aria-labelledby={compact ? "gentle-streak-home-heading" : "gentle-streak-library-heading"}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-river">
            {t("streak", "heading")}
          </p>
          <h2
            id={compact ? "gentle-streak-home-heading" : "gentle-streak-library-heading"}
            className={
              compact
                ? "mt-0.5 font-serif text-base font-bold text-ink sm:text-lg"
                : "mt-0.5 font-serif text-xl font-bold text-ink"
            }
          >
            {headline}
          </h2>
          <p className="mt-0.5 text-xs text-ink-soft sm:text-sm">{note}</p>
        </div>

        {(summary.currentStreakDays > 0 || summary.minutesThisWeek > 0) && (
          <div className="flex flex-wrap items-center gap-2">
            {summary.currentStreakDays > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-gold-soft px-2.5 py-1 text-xs font-semibold text-ink">
                <span aria-hidden>✦</span>
                <span>{streakLabel}</span>
              </span>
            )}
            {summary.minutesThisWeek > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-river-soft px-2.5 py-1 text-xs font-semibold text-river-dark">
                <span aria-hidden>◷</span>
                <span>{t("streak", "minutesThisWeek").replace("{min}", minutesWeekText)}</span>
              </span>
            )}
          </div>
        )}
      </div>

      <div
        className="mt-4 grid grid-cols-7 gap-1.5 sm:gap-2"
        role="group"
        aria-label={t("streak", "ariaLabel")}
      >
        {summary.days.map((d) => {
          const isSelected = selectedDate === d.date;
          const label = locale === "bn" ? d.labelBn : d.labelEn;
          const minBadge = d.active && d.minutes > 0
            ? t("streak", "minShort").replace("{min}", formatCount(d.minutes, locale))
            : null;
          return (
            <button
              key={d.date}
              type="button"
              onClick={() => toggleDay(d.date)}
              aria-pressed={isSelected}
              aria-label={`${dayDisplayName(d)}${minBadge ? ` · ${minBadge}` : ""}`}
              className={`flex min-w-0 flex-col items-center justify-center rounded-xl border px-1 py-2 text-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold ${
                d.active
                  ? isSelected
                    ? "border-gold bg-river text-white ring-2 ring-gold/60"
                    : "border-river bg-river text-white hover:bg-river-dark"
                  : isSelected
                    ? "border-gold bg-sage text-ink ring-2 ring-gold/50"
                    : "border-transparent bg-sage/60 text-ink-faint hover:bg-sage"
              }`}
            >
              <span aria-hidden className="text-sm leading-none font-semibold">
                {d.active ? "✓" : "·"}
              </span>
              <span className="mt-1 truncate text-[10px] font-medium sm:text-xs">
                {label}
              </span>
              {!compact && (
                <span
                  className={`mt-0.5 truncate text-[9px] sm:text-[10px] ${
                    d.active ? "text-paper/90" : "text-ink-faint/80"
                  }`}
                >
                  {minBadge ?? (d.isToday ? t("streak", "todayLabel") : "—")}
                </span>
              )}
              {compact && minBadge && (
                <span className="mt-0.5 truncate text-[9px] text-paper/90 sm:text-[10px]">
                  {minBadge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {!selectedDay && summary.daysThisWeek > 0 && (
        <p className="mt-2.5 text-[11px] text-ink-faint">{t("streak", "clickDayHint")}</p>
      )}

      {selectedDay && (
        <div
          className="mt-3 rounded-xl border border-ink/10 bg-paper/70 p-3 text-sm"
          role="region"
          aria-live="polite"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-serif text-sm font-bold text-ink">
              {t("streak", "dayReadHeading").replace("{day}", dayDisplayName(selectedDay))}
            </p>
            {selectedDay.active && selectedDay.minutes > 0 && (
              <span className="text-xs font-medium text-river">
                {t("streak", "minutesFull").replace(
                  "{min}",
                  formatCount(selectedDay.minutes, locale)
                )}
              </span>
            )}
          </div>

          {!selectedDay.active ? (
            <p className="mt-1.5 text-xs text-ink-soft">
              {t("streak", "restDayNote").replace("{day}", dayDisplayName(selectedDay))}
            </p>
          ) : selectedDay.entries.length === 0 ? (
            <p className="mt-1.5 text-xs text-ink-soft">{t("streak", "generalReadNote")}</p>
          ) : (
            <ul className="mt-2 divide-y divide-ink/10">
              {selectedDay.entries.map((entry) => {
                const href = entryHref(entry);
                const minText = t("streak", "minutesFull").replace(
                  "{min}",
                  formatCount(Math.max(1, entry.minutes), locale)
                );
                const content = (
                  <div className="flex min-w-0 items-start justify-between gap-3 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-serif text-sm font-bold text-ink">
                        {entry.storyTitle}
                      </p>
                      {entry.chapterTitle && (
                        <p className="truncate text-xs text-ink-soft">
                          {t("streak", "chapterPrefix")} {entry.chapterTitle}
                        </p>
                      )}
                    </div>
                    <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[11px] font-medium text-river ring-1 ring-ink/10">
                      {minText}
                    </span>
                  </div>
                );
                return (
                  <li key={`${entry.storyId}::${entry.chapterId ?? ""}`}>
                    {href ? (
                      <Link
                        to={href}
                        className="block rounded-lg px-1.5 transition hover:bg-white"
                      >
                        {content}
                      </Link>
                    ) : (
                      <div className="px-1.5">{content}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

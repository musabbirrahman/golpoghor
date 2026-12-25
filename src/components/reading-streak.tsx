import { useQuery } from "@tanstack/react-query";
import { useApp } from "../lib/app-context";
import { getLocalReadingDaysThisWeek, mergeWeekReadingDays } from "../lib/reading-streak";
import { toBnDigits } from "../lib/utils";

/**
 * Calm weekly reading tracker: celebrates days read with zero guilt or break warnings.
 */
export function GentleReadingStreak({ compact = false }: { compact?: boolean }) {
  const { t, locale, dp, session } = useApp();
  const userId = session?.user.id ?? null;

  const serverDaysQuery = useQuery({
    queryKey: ["reading-days-week", userId],
    queryFn: () => dp.getMyReadingDaysThisWeek(),
    enabled: !!userId,
    staleTime: 60_000,
  });

  const localDays = getLocalReadingDaysThisWeek(userId);
  const { days, count } = mergeWeekReadingDays(localDays, serverDaysQuery.data ?? []);

  if (compact && count === 0) return null;

  const countText = locale === "bn" ? toBnDigits(count) : String(count);
  const headline =
    count === 0
      ? t("streak", "emptyTitle")
      : count === 1
        ? t("streak", "oneDayTitle")
        : t("streak", "daysTitle").replace("{count}", countText);
  const note =
    count === 0
      ? t("streak", "emptyHint")
      : count >= 7
        ? t("streak", "fullWeekNote")
        : t("streak", "gentleNote");

  if (compact) {
    return (
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gold/25 bg-white px-4 py-3 shadow-card">
        <div className="min-w-0">
          <p className="font-serif text-sm font-bold text-ink">{headline}</p>
          <p className="text-xs text-ink-soft">{note}</p>
        </div>
        <div className="flex items-center gap-1.5" aria-label={t("streak", "ariaLabel")}>
          {days.map((d) => (
            <span
              key={d.date}
              title={locale === "bn" ? d.labelBn : d.labelEn}
              className={`h-3 w-3 rounded-full ${
                d.active ? "bg-river" : "bg-ink/10"
              }`}
              aria-hidden
            />
          ))}
        </div>
      </div>
    );
  }

  return (
    <section
      className="mt-6 rounded-2xl border border-gold/25 bg-white p-4 shadow-card sm:p-5"
      aria-labelledby="gentle-reading-streak-heading"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-river">
            {t("streak", "heading")}
          </p>
          <h2
            id="gentle-reading-streak-heading"
            className="mt-0.5 font-serif text-xl font-bold text-ink"
          >
            {headline}
          </h2>
          <p className="mt-1 text-sm text-ink-soft">{note}</p>
        </div>
      </div>
      <div
        className="mt-4 grid grid-cols-7 gap-2"
        role="list"
        aria-label={t("streak", "ariaLabel")}
      >
        {days.map((d) => (
          <div
            key={d.date}
            role="listitem"
            className={`flex flex-col items-center justify-center rounded-xl py-2.5 text-xs font-medium ${
              d.active
                ? "bg-river text-white"
                : "bg-sage/60 text-ink-faint"
            }`}
          >
            <span aria-hidden className="text-sm leading-none">
              {d.active ? "✓" : "·"}
            </span>
            <span className="mt-1 text-[10px] sm:text-xs">
              {locale === "bn" ? d.labelBn : d.labelEn}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

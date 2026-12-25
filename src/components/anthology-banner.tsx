import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useApp } from "../lib/app-context";
import { formatDate, toBnDigits } from "../lib/utils";
import { canonicalUrl } from "../lib/share";
import { Avatar, Badge, ButtonLink, Card } from "./ui";
import { Cover, storyPath } from "./story-card";
import { UserBadgeList } from "./badge";
import { ShareBar } from "./share-bar";
import { ShelfHead } from "./shelf-blocks";
import type { Anthology, Locale } from "../lib/types";

function localizedField(a: Anthology, field: "title" | "theme" | "prize_text", locale: Locale): string {
  const key = `${field}_${locale}` as keyof Anthology;
  const fallbackKey = `${field}_${locale === "bn" ? "en" : "bn"}` as keyof Anthology;
  return String(a[key] || a[fallbackKey] || "");
}

function rankMedalStyle(rank: number | null): { bg: string; text: string; border: string } {
  if (rank === 1) {
    return {
      bg: "linear-gradient(135deg, #FFF5D1 0%, #ECC258 100%)",
      text: "#3E2604",
      border: "#B8841E",
    };
  }
  if (rank === 2) {
    return {
      bg: "linear-gradient(135deg, #F6F8FA 0%, #CDD6DE 100%)",
      text: "#222B34",
      border: "#7E8C99",
    };
  }
  if (rank === 3) {
    return {
      bg: "linear-gradient(135deg, #FCEFE5 0%, #DFA982 100%)",
      text: "#42200B",
      border: "#9B5F36",
    };
  }
  return {
    bg: "linear-gradient(135deg, #EAF3F0 0%, #C4DDD4 100%)",
    text: "#15362B",
    border: "#2E6A56",
  };
}

/** Live countdown pill for open anthology contests (ticks every 60s, 15s in final hour). */
export function AnthologyCountdown({
  deadline,
  tone = "banner",
}: {
  deadline: string;
  tone?: "banner" | "light";
}) {
  const { t, locale } = useApp();
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const target = Date.parse(deadline);
    if (Number.isNaN(target)) return;
    const msLeft = target - Date.now();
    if (msLeft <= 0) return;
    const intervalMs = msLeft <= 3600_000 ? 15_000 : 60_000;
    const id = window.setInterval(() => setNowMs(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [deadline, nowMs <= Date.parse(deadline) - 3600_000]);

  const targetMs = Date.parse(deadline);
  if (Number.isNaN(targetMs)) return null;
  const diff = targetMs - nowMs;
  const fmt = (n: number) => (locale === "bn" ? toBnDigits(n) : String(n));

  let label: string;
  if (diff <= 0) {
    label = t("anthology", "countdownClosed");
  } else {
    const totalMins = Math.max(1, Math.floor(diff / 60_000));
    const days = Math.floor(totalMins / 1440);
    const hours = Math.floor((totalMins % 1440) / 60);
    const mins = totalMins % 60;
    if (days >= 1) {
      label = t("anthology", "countdownDaysHours")
        .replace("{d}", fmt(days))
        .replace("{h}", fmt(hours));
    } else if (hours >= 1) {
      label = t("anthology", "countdownHoursMins")
        .replace("{h}", fmt(hours))
        .replace("{m}", fmt(mins));
    } else {
      label = t("anthology", "countdownMins").replace("{m}", fmt(mins));
    }
  }

  return (
    <span
      data-anthology-countdown
      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
        tone === "banner"
          ? "border-[#FFE9A6]/55 bg-[#0E2920]/70 text-[#FFE9A6]"
          : "border-gold/50 bg-gold-soft/70 text-[#4B3107]"
      }`}
    >
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <circle cx="12" cy="12" r="9" />
        <polyline points="12 7 12 12 15.5 14" />
      </svg>
      <span>{label}</span>
    </span>
  );
}

/**
 * Prominent Homepage Anthology Banner (open contest) + Public Winners Podium (announced).
 * Renders nothing when no anthology is open or announced.
 */
export function HomeAnthologySection() {
  const { t, locale, dp } = useApp();

  const anthologiesQuery = useQuery({
    queryKey: ["anthologies"],
    queryFn: () => dp.listAnthologies(),
    staleTime: 60_000,
  });

  const all = anthologiesQuery.data ?? [];
  const nowMs = Date.now();
  const openAnthology =
    all.find((a) => a.status === "open" && Date.parse(a.deadline) > nowMs) ?? null;
  const announcedAnthology = all.find((a) => a.status === "announced") ?? null;

  const subsQuery = useQuery({
    queryKey: ["anthology-submissions", announcedAnthology?.id ?? ""],
    queryFn: () => dp.listAnthologySubmissions(announcedAnthology!.id),
    enabled: !!announcedAnthology?.id,
    staleTime: 60_000,
  });

  const winners = [...(subsQuery.data ?? [])]
    .filter((s) => s.is_winner)
    .sort((a, b) => (a.winner_rank ?? 999) - (b.winner_rank ?? 999) || a.created_at.localeCompare(b.created_at))
    .slice(0, 3);

  const winnerIds = [...new Set(winners.map((w) => w.author_id).filter(Boolean))].sort();
  const badgesQuery = useQuery({
    queryKey: ["user-badges", winnerIds],
    queryFn: () => dp.getUserBadges(winnerIds),
    enabled: winnerIds.length > 0,
    staleTime: 60_000,
  });
  const winsQuery = useQuery({
    queryKey: ["anthology-win-counts", winnerIds],
    queryFn: () => dp.getAnthologyWinCounts(winnerIds),
    enabled: winnerIds.length > 0,
    staleTime: 60_000,
  });

  if (!openAnthology && (!announcedAnthology || winners.length === 0)) {
    return null;
  }

  return (
    <div className="mt-8 space-y-6">
      {openAnthology && (
        <section
          aria-labelledby="home-open-anthology-heading"
          className="relative overflow-hidden rounded-2xl border border-gold/45 bg-gradient-to-br from-[#17382D] via-[#214D3E] to-[#132C24] p-5 text-paper shadow-card sm:p-7"
        >
          <div
            className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full opacity-25"
            style={{ background: "radial-gradient(circle, #F2C96B 0%, transparent 70%)" }}
            aria-hidden
          />
          <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full border border-gold/60 bg-gold/20 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-[#FFE9A6]">
                  <span aria-hidden>✦</span>
                  {t("anthology", "homeOpenEyebrow")}
                </span>
                <AnthologyCountdown deadline={openAnthology.deadline} tone="banner" />
                <span className="text-xs text-paper/80">
                  {t("anthology", "deadline")}: {formatDate(openAnthology.deadline, locale)}
                </span>
              </div>
              <h2
                id="home-open-anthology-heading"
                className="mt-2.5 break-words font-serif text-2xl font-bold leading-snug text-paper sm:text-3xl"
              >
                {localizedField(openAnthology, "title", locale)}
              </h2>
              {localizedField(openAnthology, "theme", locale) && (
                <p className="mt-1.5 max-w-2xl break-words text-sm leading-relaxed text-paper/85">
                  {localizedField(openAnthology, "theme", locale)}
                </p>
              )}
              {localizedField(openAnthology, "prize_text", locale) && (
                <p className="mt-2 text-xs font-medium text-[#FFE9A6]">
                  {t("anthology", "prize")}: {localizedField(openAnthology, "prize_text", locale)}
                </p>
              )}
            </div>
            <div className="flex shrink-0 flex-col gap-3 lg:items-end">
              <div className="flex flex-wrap items-center gap-2.5">
                <ButtonLink
                  to={`/anthologies/${encodeURIComponent(openAnthology.slug)}`}
                  variant="gold"
                  size="sm"
                >
                  {t("anthology", "homeSubmitCta")}
                </ButtonLink>
                <ButtonLink
                  to="/anthologies"
                  variant="secondary"
                  size="sm"
                  className="!bg-paper/15 !text-paper hover:!bg-paper/25"
                >
                  {t("anthology", "allAnthologies")}
                </ButtonLink>
              </div>
              <ShareBar
                url={canonicalUrl(`/anthologies/${openAnthology.slug}`)}
                title={`${localizedField(openAnthology, "title", locale)} · GolpoNeer`}
                text={localizedField(openAnthology, "theme", locale)}
              />
            </div>
          </div>
        </section>
      )}

      {announcedAnthology && winners.length > 0 && (
        <section aria-labelledby="home-anthology-winners-heading">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wide text-gold">
                {t("anthology", "homeWinnersEyebrow")}
              </p>
              <h2
                id="home-anthology-winners-heading"
                className="mt-0.5 break-words font-serif text-2xl font-bold text-ink"
              >
                {localizedField(announcedAnthology, "title", locale)}
              </h2>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-3">
              <Link
                to={`/anthologies/${encodeURIComponent(announcedAnthology.slug)}`}
                className="text-sm font-medium text-river hover:underline"
              >
                {t("anthology", "homeSeeRanking")}
              </Link>
              <Link
                to="/leaderboard"
                className="text-sm font-medium text-ink-soft hover:text-river hover:underline"
              >
                {t("leaderboard", "ctaFromAnthology")}
              </Link>
            </div>
          </div>
          <div className="mt-2 h-0.5 w-10 bg-gold" aria-hidden />

          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
            {winners.map((w, idx) => {
              const rank = w.winner_rank ?? idx + 1;
              const style = rankMedalStyle(rank);
              const story = w.story;
              const author = w.author ?? story?.author;
              const badges =
                badgesQuery.data && Object.hasOwn(badgesQuery.data, w.author_id)
                  ? badgesQuery.data[w.author_id]
                  : undefined;
              const winCount =
                winsQuery.data && Object.hasOwn(winsQuery.data, w.author_id)
                  ? winsQuery.data[w.author_id]
                  : undefined;
              const rankText =
                rank === 1
                  ? `#${locale === "bn" ? toBnDigits(1) : "1"} · ${t("anthology", "podiumFirst")}`
                  : rank === 2
                    ? `#${locale === "bn" ? toBnDigits(2) : "2"} · ${t("anthology", "podiumSecond")}`
                    : rank === 3
                      ? `#${locale === "bn" ? toBnDigits(3) : "3"} · ${t("anthology", "podiumThird")}`
                      : t("anthology", "winnerRank").replace(
                          "{rank}",
                          locale === "bn" ? toBnDigits(rank) : String(rank)
                        );
              return (
                <Card
                  key={w.id}
                  className="flex min-w-0 flex-col border border-gold/25 p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-bold"
                      style={{ background: style.bg, color: style.text, borderColor: style.border }}
                    >
                      {rankText}
                    </span>
                    <Badge tone="gold">{t("anthology", "winnerBadgeLabel")}</Badge>
                  </div>
                  <div className="mt-3 flex min-w-0 gap-3">
                    {story && (
                      <Link to={storyPath(story)} className="shrink-0">
                        <Cover story={story} className="aspect-[3/4] w-16 rounded-lg" thumb small />
                      </Link>
                    )}
                    <div className="min-w-0 flex-1">
                      {story && (
                        <Link
                          to={storyPath(story)}
                          className="line-clamp-2 break-words font-serif text-base font-bold text-ink hover:text-river hover:underline"
                        >
                          {story.title}
                        </Link>
                      )}
                      {author && (
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          <Link
                            to={`/authors/${author.username}`}
                            className="inline-flex min-w-0 items-center gap-1.5 text-xs font-medium text-ink-soft hover:text-river hover:underline"
                          >
                            <Avatar name={author.display_name || author.username} src={dp.avatarUrl(author.avatar_path)} size="sm" />
                            <span className="truncate">{author.display_name}</span>
                          </Link>
                          <UserBadgeList
                            badges={badges}
                            max={2}
                            variant="icon"
                            anthologyWins={winCount}
                          />
                        </div>
                      )}
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

function AnthologyTrophyIcon() {
  return (
    <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M7 4h10v5a5 5 0 0 1-10 0V4z" />
      <path d="M7 6H4.5a2 2 0 0 0 2 3.5H7M17 6h2.5a2 2 0 0 1-2 3.5H17" />
      <path d="M12 14v4M8.5 20h7" />
    </svg>
  );
}

/**
 * Discover-page Anthology section:
 * - Shows active open anthology card with countdown + submit CTA when one exists.
 * - Otherwise shows the latest announced anthology's top-3 winners podium.
 * - Hides completely when neither exists.
 */
export function DiscoverAnthologySection() {
  const { t, locale, dp } = useApp();

  const anthologiesQuery = useQuery({
    queryKey: ["anthologies"],
    queryFn: () => dp.listAnthologies(),
    staleTime: 60_000,
  });

  const all = anthologiesQuery.data ?? [];
  const nowMs = Date.now();
  const openAnthology =
    all.find((a) => a.status === "open" && Date.parse(a.deadline) > nowMs) ?? null;
  const announcedAnthology = !openAnthology
    ? (all.find((a) => a.status === "announced") ?? null)
    : null;

  const subsQuery = useQuery({
    queryKey: ["anthology-submissions", announcedAnthology?.id ?? ""],
    queryFn: () => dp.listAnthologySubmissions(announcedAnthology!.id),
    enabled: !!announcedAnthology?.id,
    staleTime: 60_000,
  });

  const winners = announcedAnthology
    ? [...(subsQuery.data ?? [])]
        .filter((s) => s.is_winner)
        .sort((a, b) => (a.winner_rank ?? 999) - (b.winner_rank ?? 999) || a.created_at.localeCompare(b.created_at))
        .slice(0, 3)
    : [];

  const winnerIds = [...new Set(winners.map((w) => w.author_id).filter(Boolean))].sort();
  const badgesQuery = useQuery({
    queryKey: ["user-badges", winnerIds],
    queryFn: () => dp.getUserBadges(winnerIds),
    enabled: winnerIds.length > 0,
    staleTime: 60_000,
  });
  const winsQuery = useQuery({
    queryKey: ["anthology-win-counts", winnerIds],
    queryFn: () => dp.getAnthologyWinCounts(winnerIds),
    enabled: winnerIds.length > 0,
    staleTime: 60_000,
  });

  if (!openAnthology && (!announcedAnthology || winners.length === 0)) {
    return null;
  }

  return (
    <section
      className="mt-12 border-t border-ink/10 pt-10"
      aria-label={t("discover", "shelfAnthology")}
      data-discover-section="anthology"
    >
      <ShelfHead
        icon={<AnthologyTrophyIcon />}
        name={t("discover", "shelfAnthology")}
        tagline={t("discover", "tagAnthology")}
        accent="#C28A42"
        action={
          <Link
            to="/anthologies"
            className="shrink-0 whitespace-nowrap text-sm font-medium text-gold hover:underline"
          >
            {t("home", "viewAll")} →
          </Link>
        }
      />

      {openAnthology ? (
        <div className="relative overflow-hidden rounded-2xl border border-gold/45 bg-gradient-to-br from-[#17382D] via-[#214D3E] to-[#132C24] p-5 text-paper shadow-card sm:p-7">
          <div
            className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full opacity-25"
            style={{ background: "radial-gradient(circle, #F2C96B 0%, transparent 70%)" }}
            aria-hidden
          />
          <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full border border-gold/60 bg-gold/20 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-[#FFE9A6]">
                  <span aria-hidden>✦</span>
                  {t("anthology", "homeOpenEyebrow")}
                </span>
                <AnthologyCountdown deadline={openAnthology.deadline} tone="banner" />
                <span className="text-xs text-paper/80">
                  {t("anthology", "deadline")}: {formatDate(openAnthology.deadline, locale)}
                </span>
              </div>
              <h3 className="mt-2.5 break-words font-serif text-2xl font-bold leading-snug text-paper sm:text-3xl">
                {localizedField(openAnthology, "title", locale)}
              </h3>
              {localizedField(openAnthology, "theme", locale) && (
                <p className="mt-1.5 max-w-2xl break-words text-sm leading-relaxed text-paper/85">
                  {localizedField(openAnthology, "theme", locale)}
                </p>
              )}
              {localizedField(openAnthology, "prize_text", locale) && (
                <p className="mt-2 text-xs font-medium text-[#FFE9A6]">
                  {t("anthology", "prize")}: {localizedField(openAnthology, "prize_text", locale)}
                </p>
              )}
            </div>
            <div className="flex shrink-0 flex-col gap-3 lg:items-end">
              <div className="flex flex-wrap items-center gap-2.5">
                <ButtonLink
                  to={`/anthologies/${encodeURIComponent(openAnthology.slug)}`}
                  variant="gold"
                  size="sm"
                >
                  {t("anthology", "homeSubmitCta")}
                </ButtonLink>
              </div>
              <ShareBar
                url={canonicalUrl(`/anthologies/${openAnthology.slug}`)}
                title={`${localizedField(openAnthology, "title", locale)} · GolpoNeer`}
                text={localizedField(openAnthology, "theme", locale)}
              />
            </div>
          </div>
        </div>
      ) : (
        announcedAnthology && (
          <div>
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="break-words font-serif text-lg font-bold text-ink">
                {localizedField(announcedAnthology, "title", locale)}
              </h3>
              <Link
                to={`/anthologies/${encodeURIComponent(announcedAnthology.slug)}`}
                className="shrink-0 text-sm font-medium text-river hover:underline"
              >
                {t("anthology", "homeSeeRanking")}
              </Link>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {winners.map((w, idx) => {
                const rank = w.winner_rank ?? idx + 1;
                const style = rankMedalStyle(rank);
                const story = w.story;
                const author = w.author ?? story?.author;
                const badges =
                  badgesQuery.data && Object.hasOwn(badgesQuery.data, w.author_id)
                    ? badgesQuery.data[w.author_id]
                    : undefined;
                const winCount =
                  winsQuery.data && Object.hasOwn(winsQuery.data, w.author_id)
                    ? winsQuery.data[w.author_id]
                    : undefined;
                const rankText =
                  rank === 1
                    ? `#${locale === "bn" ? toBnDigits(1) : "1"} · ${t("anthology", "podiumFirst")}`
                    : rank === 2
                      ? `#${locale === "bn" ? toBnDigits(2) : "2"} · ${t("anthology", "podiumSecond")}`
                      : rank === 3
                        ? `#${locale === "bn" ? toBnDigits(3) : "3"} · ${t("anthology", "podiumThird")}`
                        : t("anthology", "winnerRank").replace(
                            "{rank}",
                            locale === "bn" ? toBnDigits(rank) : String(rank)
                          );
                return (
                  <Card key={w.id} className="flex min-w-0 flex-col border border-gold/25 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-bold"
                        style={{ background: style.bg, color: style.text, borderColor: style.border }}
                      >
                        {rankText}
                      </span>
                      <Badge tone="gold">{t("anthology", "winnerBadgeLabel")}</Badge>
                    </div>
                    <div className="mt-3 flex min-w-0 gap-3">
                      {story && (
                        <Link to={storyPath(story)} className="shrink-0">
                          <Cover story={story} className="aspect-[3/4] w-16 rounded-lg" thumb small />
                        </Link>
                      )}
                      <div className="min-w-0 flex-1">
                        {story && (
                          <Link
                            to={storyPath(story)}
                            className="line-clamp-2 break-words font-serif text-base font-bold text-ink hover:text-river hover:underline"
                          >
                            {story.title}
                          </Link>
                        )}
                        {author && (
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            <Link
                              to={`/authors/${author.username}`}
                              className="inline-flex min-w-0 items-center gap-1.5 text-xs font-medium text-ink-soft hover:text-river hover:underline"
                            >
                              <Avatar name={author.display_name || author.username} src={dp.avatarUrl(author.avatar_path)} size="sm" />
                              <span className="truncate">{author.display_name || author.username}</span>
                            </Link>
                            <UserBadgeList
                              badges={badges}
                              max={2}
                              variant="icon"
                              anthologyWins={winCount}
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          </div>
        )
      )}
    </section>
  );
}

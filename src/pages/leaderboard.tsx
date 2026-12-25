import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useApp } from "../lib/app-context";
import { usePageMeta } from "../lib/page-meta";
import { canonicalUrl } from "../lib/share";
import { toBnDigits } from "../lib/utils";
import { Layout } from "../components/layout";
import { Avatar, ButtonLink, Card, EmptyState, Spinner } from "../components/ui";
import { UserBadgeList } from "../components/badge";
import { ShareBar } from "../components/share-bar";
import type { WriterLeaderboardEntry } from "../lib/types";

type SortTab = "overall" | "anthology" | "reads" | "followers";

function podiumPalette(rank: number): { bg: string; text: string; border: string; ring: string } {
  if (rank === 1) {
    return {
      bg: "linear-gradient(135deg, #FFF5D1 0%, #ECC258 100%)",
      text: "#3E2604",
      border: "#B8841E",
      ring: "border-gold/70 bg-gradient-to-br from-[#FFFDF3] to-white",
    };
  }
  if (rank === 2) {
    return {
      bg: "linear-gradient(135deg, #F6F8FA 0%, #CDD6DE 100%)",
      text: "#222B34",
      border: "#7E8C99",
      ring: "border-ink/20 bg-white",
    };
  }
  if (rank === 3) {
    return {
      bg: "linear-gradient(135deg, #FCEFE5 0%, #DFA982 100%)",
      text: "#42200B",
      border: "#9B5F36",
      ring: "border-[#C58C63]/50 bg-white",
    };
  }
  return {
    bg: "linear-gradient(135deg, #EAF3F0 0%, #C4DDD4 100%)",
    text: "#15362B",
    border: "#2E6A56",
    ring: "border-ink/10 bg-white",
  };
}

function sortEntries(entries: WriterLeaderboardEntry[], tab: SortTab): WriterLeaderboardEntry[] {
  const copy = [...entries];
  if (tab === "anthology") {
    return copy.sort(
      (a, b) =>
        b.anthology_wins - a.anthology_wins ||
        b.score - a.score ||
        b.story_count - a.story_count ||
        a.profile.id.localeCompare(b.profile.id)
    );
  }
  if (tab === "reads") {
    return copy.sort(
      (a, b) =>
        b.total_views - a.total_views ||
        b.total_likes - a.total_likes ||
        b.score - a.score ||
        a.profile.id.localeCompare(b.profile.id)
    );
  }
  if (tab === "followers") {
    return copy.sort(
      (a, b) =>
        b.follower_count - a.follower_count ||
        b.score - a.score ||
        b.story_count - a.story_count ||
        a.profile.id.localeCompare(b.profile.id)
    );
  }
  return copy.sort(
    (a, b) =>
      b.score - a.score ||
      b.anthology_wins - a.anthology_wins ||
      b.follower_count - a.follower_count ||
      b.story_count - a.story_count ||
      a.profile.id.localeCompare(b.profile.id)
  );
}

export function LeaderboardPage() {
  const { t, locale, dp } = useApp();
  const [tab, setTab] = useState<SortTab>("overall");

  usePageMeta({
    title: `${t("leaderboard", "title")} | GolpoNeer`,
    description: t("leaderboard", "subtitle"),
    path: "/leaderboard",
  });

  const boardQuery = useQuery({
    queryKey: ["writer-leaderboard"],
    queryFn: () => dp.listWriterLeaderboard(50),
    staleTime: 60_000,
  });

  const rawEntries = boardQuery.data ?? [];
  const entries = sortEntries(rawEntries, tab);
  const userIds = [...new Set(rawEntries.map((e) => e.profile.id).filter(Boolean))].sort();

  const badgesQuery = useQuery({
    queryKey: ["user-badges", userIds],
    queryFn: () => dp.getUserBadges(userIds),
    enabled: userIds.length > 0,
    staleTime: 60_000,
  });
  const winCountsQuery = useQuery({
    queryKey: ["anthology-win-counts", userIds],
    queryFn: () => dp.getAnthologyWinCounts(userIds),
    enabled: userIds.length > 0,
    staleTime: 60_000,
  });

  const fmt = (n: number) => (locale === "bn" ? toBnDigits(n) : n.toLocaleString("en-US"));
  const top3 = entries.slice(0, 3);
  const rest = entries.slice(3);

  const tabs: { id: SortTab; label: string }[] = [
    { id: "overall", label: t("leaderboard", "tabOverall") },
    { id: "anthology", label: t("leaderboard", "tabAnthology") },
    { id: "reads", label: t("leaderboard", "tabReads") },
    { id: "followers", label: t("leaderboard", "tabFollowers") },
  ];

  return (
    <Layout>
      <div className="mt-6">
        <h1 className="font-serif text-3xl font-bold sm:text-4xl">{t("leaderboard", "title")}</h1>
        <div className="mt-2 h-0.5 w-10 bg-gold" aria-hidden />
        <p className="mt-3 max-w-2xl text-ink-soft">{t("leaderboard", "subtitle")}</p>
        <div className="mt-4 flex flex-wrap items-center gap-4">
          <ShareBar
            url={canonicalUrl("/leaderboard")}
            title={`${t("leaderboard", "title")} · GolpoNeer`}
            text={t("leaderboard", "subtitle")}
            label={t("leaderboard", "shareLabel")}
          />
          <Link to="/anthologies" className="text-sm font-medium text-river hover:underline">
            {t("nav", "anthologies")} →
          </Link>
        </div>
      </div>

      <div className="mt-6 flex flex-wrap gap-2" role="tablist" aria-label={t("leaderboard", "title")}>
        {tabs.map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(item.id)}
              className={`rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors ${
                active
                  ? "bg-river text-white shadow-sm"
                  : "border border-ink/15 bg-white text-ink-soft hover:bg-sage hover:text-ink"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {boardQuery.isLoading ? (
        <div className="mt-8"><Spinner /></div>
      ) : entries.length === 0 ? (
        <div className="mt-8">
          <EmptyState
            title={t("leaderboard", "empty")}
            action={<ButtonLink to="/write">{t("home", "startWriting")}</ButtonLink>}
          />
        </div>
      ) : (
        <>
          <section className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-3" aria-label={t("leaderboard", "title")}>
            {top3.map((entry, idx) => {
              const rank = idx + 1;
              const style = podiumPalette(rank);
              const uid = entry.profile.id;
              const badges =
                badgesQuery.data && Object.hasOwn(badgesQuery.data, uid)
                  ? badgesQuery.data[uid]
                  : undefined;
              const winCount =
                winCountsQuery.data && Object.hasOwn(winCountsQuery.data, uid)
                  ? winCountsQuery.data[uid]
                  : entry.anthology_wins > 0
                    ? entry.anthology_wins
                    : undefined;
              return (
                <Card
                  key={uid}
                  className={`flex min-w-0 flex-col border p-4 sm:p-5 ${style.ring}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-bold"
                      style={{ background: style.bg, color: style.text, borderColor: style.border }}
                    >
                      #{fmt(rank)}
                    </span>
                    <span className="text-xs font-semibold text-ink-faint">
                      {fmt(entry.score)} {t("leaderboard", "points")}
                    </span>
                  </div>

                  <div className="mt-3 flex min-w-0 items-center gap-3">
                    <Link to={`/authors/${encodeURIComponent(entry.profile.username)}`} className="shrink-0">
                      <Avatar
                        name={entry.profile.display_name || entry.profile.username}
                        src={dp.avatarUrl(entry.profile.avatar_path)}
                        size="lg"
                      />
                    </Link>
                    <div className="min-w-0 flex-1">
                      <Link
                        to={`/authors/${encodeURIComponent(entry.profile.username)}`}
                        className="block truncate font-serif text-lg font-bold text-ink hover:text-river hover:underline"
                      >
                        {entry.profile.display_name}
                      </Link>
                      <p className="truncate text-xs text-ink-faint">@{entry.profile.username}</p>
                    </div>
                  </div>

                  <div className="mt-2.5 min-h-[24px]">
                    <UserBadgeList
                      badges={badges}
                      max={3}
                      variant="icon"
                      anthologyWins={winCount}
                    />
                  </div>

                  <div className="mt-auto grid grid-cols-3 gap-2 border-t border-ink/10 pt-3 text-center">
                    <div className="min-w-0">
                      <p className="font-serif text-base font-bold text-ink">{fmt(entry.anthology_wins)}</p>
                      <p className="truncate text-[11px] text-ink-faint">{t("leaderboard", "wins")}</p>
                    </div>
                    <div className="min-w-0">
                      <p className="font-serif text-base font-bold text-ink">{fmt(entry.total_views)}</p>
                      <p className="truncate text-[11px] text-ink-faint">{t("leaderboard", "reads")}</p>
                    </div>
                    <div className="min-w-0">
                      <p className="font-serif text-base font-bold text-ink">{fmt(entry.follower_count)}</p>
                      <p className="truncate text-[11px] text-ink-faint">{t("leaderboard", "followers")}</p>
                    </div>
                  </div>
                </Card>
              );
            })}
          </section>

          {rest.length > 0 && (
            <section className="mt-6">
              <Card className="divide-y divide-ink/10 overflow-hidden">
                {rest.map((entry, idx) => {
                  const rank = idx + 4;
                  const uid = entry.profile.id;
                  const badges =
                    badgesQuery.data && Object.hasOwn(badgesQuery.data, uid)
                      ? badgesQuery.data[uid]
                      : undefined;
                  const winCount =
                    winCountsQuery.data && Object.hasOwn(winCountsQuery.data, uid)
                      ? winCountsQuery.data[uid]
                      : entry.anthology_wins > 0
                        ? entry.anthology_wins
                        : undefined;
                  return (
                    <div
                      key={uid}
                      className="flex flex-col gap-2 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-5"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="w-7 shrink-0 text-center font-serif text-sm font-bold text-ink-faint">
                          #{fmt(rank)}
                        </span>
                        <Link to={`/authors/${encodeURIComponent(entry.profile.username)}`} className="shrink-0">
                          <Avatar
                            name={entry.profile.display_name || entry.profile.username}
                            src={dp.avatarUrl(entry.profile.avatar_path)}
                            size="header"
                          />
                        </Link>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Link
                              to={`/authors/${encodeURIComponent(entry.profile.username)}`}
                              className="truncate font-serif text-base font-bold text-ink hover:text-river hover:underline"
                            >
                              {entry.profile.display_name}
                            </Link>
                            <UserBadgeList
                              badges={badges}
                              max={2}
                              variant="icon"
                              anthologyWins={winCount}
                            />
                          </div>
                          <p className="truncate text-xs text-ink-faint">@{entry.profile.username}</p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pl-10 text-xs text-ink-soft sm:shrink-0 sm:justify-end sm:pl-0">
                        <span className="whitespace-nowrap">
                          <strong className="text-ink">{fmt(entry.story_count)}</strong> {t("leaderboard", "stories")}
                        </span>
                        {entry.anthology_wins > 0 && (
                          <span className="whitespace-nowrap font-semibold text-river-dark">
                            <strong className="text-ink">{fmt(entry.anthology_wins)}</strong> {t("leaderboard", "wins")}
                          </span>
                        )}
                        <span className="whitespace-nowrap">
                          <strong className="text-ink">{fmt(entry.total_views)}</strong> {t("leaderboard", "reads")}
                        </span>
                        <span className="whitespace-nowrap">
                          <strong className="text-ink">{fmt(entry.follower_count)}</strong> {t("leaderboard", "followers")}
                        </span>
                        <span className="whitespace-nowrap font-semibold text-ink">
                          {fmt(entry.score)} {t("leaderboard", "points")}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </Card>
            </section>
          )}
        </>
      )}

      <Card className="mt-8 border border-gold/30 bg-gold-soft/35 p-4 text-xs leading-relaxed text-ink-soft sm:p-5">
        {t("leaderboard", "note")}
      </Card>
    </Layout>
  );
}

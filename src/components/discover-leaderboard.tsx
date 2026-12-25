import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useApp } from "../lib/app-context";
import { toBnDigits } from "../lib/utils";
import { Avatar, Card } from "./ui";
import { UserBadgeList } from "./badge";
import { ShelfHead } from "./shelf-blocks";

function LeaderboardIcon() {
  return (
    <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M8 21h8" />
      <path d="M12 17v4" />
      <path d="M7 4h10v5a5 5 0 0 1-10 0V4z" />
      <path d="M7 6H4.5a2 2 0 0 0 2 3.5H7M17 6h2.5a2 2 0 0 1-2 3.5H17" />
    </svg>
  );
}

function rankBadgeStyle(rank: number): { bg: string; text: string; border: string } | null {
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
  return null;
}

/**
 * Compact Top-10 Writers section for /discover linking to /leaderboard.
 * Always displays fallback initials via <Avatar /> when images are missing or broken.
 */
export function DiscoverLeaderboardSection() {
  const { t, locale, dp } = useApp();

  const boardQuery = useQuery({
    queryKey: ["writer-leaderboard", 10],
    queryFn: () => dp.listWriterLeaderboard(10),
    staleTime: 60_000,
  });

  const entries = boardQuery.data ?? [];
  const userIds = [...new Set(entries.map((e) => e.profile.id).filter(Boolean))].sort();

  const badgesQuery = useQuery({
    queryKey: ["user-badges", userIds],
    queryFn: () => dp.getUserBadges(userIds),
    enabled: userIds.length > 0,
    staleTime: 60_000,
  });
  const winsQuery = useQuery({
    queryKey: ["anthology-win-counts", userIds],
    queryFn: () => dp.getAnthologyWinCounts(userIds),
    enabled: userIds.length > 0,
    staleTime: 60_000,
  });

  if (boardQuery.isLoading || entries.length === 0) return null;

  const fmt = (n: number) => (locale === "bn" ? toBnDigits(n) : n.toLocaleString("en-US"));

  return (
    <section
      className="mt-12 border-t border-ink/10 pt-10"
      aria-label={t("discover", "shelfLeaderboard")}
      data-discover-section="leaderboard"
    >
      <ShelfHead
        icon={<LeaderboardIcon />}
        name={t("discover", "shelfLeaderboard")}
        tagline={t("discover", "tagLeaderboard")}
        accent="#285C4B"
        action={
          <Link
            to="/leaderboard"
            className="shrink-0 whitespace-nowrap text-sm font-medium text-river hover:underline"
          >
            {t("home", "viewAll")} →
          </Link>
        }
      />

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {entries.map((entry, idx) => {
          const rank = idx + 1;
          const uid = entry.profile.id;
          const style = rankBadgeStyle(rank);
          const badges =
            badgesQuery.data && Object.hasOwn(badgesQuery.data, uid)
              ? badgesQuery.data[uid]
              : undefined;
          const winCount =
            winsQuery.data && Object.hasOwn(winsQuery.data, uid)
              ? winsQuery.data[uid]
              : entry.anthology_wins > 0
                ? entry.anthology_wins
                : undefined;
          const displayName = entry.profile.display_name || entry.profile.username;
          return (
            <Link
              key={uid}
              to={`/authors/${encodeURIComponent(entry.profile.username)}`}
              className="group block min-w-0"
            >
              <Card className="flex min-w-0 items-center gap-3 border border-ink/5 px-3.5 py-3 transition hover:border-gold/50 hover:shadow-lift">
                {style ? (
                  <span
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-bold"
                    style={{ background: style.bg, color: style.text, borderColor: style.border }}
                  >
                    {fmt(rank)}
                  </span>
                ) : (
                  <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-sage text-xs font-semibold text-ink-soft">
                    {fmt(rank)}
                  </span>
                )}

                <Avatar
                  name={displayName}
                  src={dp.avatarUrl(entry.profile.avatar_path)}
                  size="header"
                />

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate font-serif text-sm font-bold text-ink group-hover:text-river sm:text-base">
                      {displayName}
                    </span>
                    <UserBadgeList
                      badges={badges}
                      max={2}
                      variant="icon"
                      anthologyWins={winCount}
                    />
                  </div>
                  <p className="truncate text-xs text-ink-faint">
                    @{entry.profile.username}
                    {" · "}
                    {fmt(entry.story_count)} {t("leaderboard", "stories")}
                    {entry.anthology_wins > 0 ? ` · ${fmt(entry.anthology_wins)} ${t("leaderboard", "wins")}` : ""}
                  </p>
                </div>

                <div className="hidden shrink-0 text-right sm:block">
                  <p className="text-xs font-bold text-ink">
                    {fmt(entry.score)} {t("leaderboard", "points")}
                  </p>
                  <p className="text-[11px] text-ink-faint">
                    {fmt(entry.follower_count)} {t("leaderboard", "followers")}
                  </p>
                </div>
              </Card>
            </Link>
          );
        })}
      </div>
    </section>
  );
}

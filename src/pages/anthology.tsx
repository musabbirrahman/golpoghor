import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useApp } from "../lib/app-context";
import { usePageMeta } from "../lib/page-meta";
import { canonicalUrl } from "../lib/share";
import { Layout } from "../components/layout";
import { Avatar, Badge, Button, ButtonLink, Card, EmptyState, Label, Spinner, Textarea } from "../components/ui";
import { UserBadgeList } from "../components/badge";
import { Cover, storyPath } from "../components/story-card";
import { AnthologyCountdown } from "../components/anthology-banner";
import { ShareBar } from "../components/share-bar";
import { AppError, formatDate, toBnDigits } from "../lib/utils";
import type { Anthology, AnthologyStatus, Locale } from "../lib/types";

function statusTone(status: AnthologyStatus): "river" | "gold" | "sage" {
  return status === "open" ? "river" : status === "announced" ? "gold" : "sage";
}

function statusLabel(status: AnthologyStatus, t: (s: "anthology", k: string) => string): string {
  return status === "open"
    ? t("anthology", "statusOpen")
    : status === "announced"
      ? t("anthology", "statusAnnounced")
      : t("anthology", "statusClosed");
}

function localizedField(a: Anthology, field: "title" | "theme" | "prize_text", locale: Locale): string {
  const key = `${field}_${locale}` as keyof Anthology;
  const fallbackKey = `${field}_${locale === "bn" ? "en" : "bn"}` as keyof Anthology;
  return String(a[key] || a[fallbackKey] || "");
}

function podiumStyle(rank: number | null): { bg: string; text: string; border: string; cardRing: string } {
  if (rank === 1) {
    return {
      bg: "linear-gradient(135deg, #FFF5D1 0%, #ECC258 100%)",
      text: "#3E2604",
      border: "#B8841E",
      cardRing: "border-gold/60 bg-gradient-to-br from-[#FFFDF4] to-white",
    };
  }
  if (rank === 2) {
    return {
      bg: "linear-gradient(135deg, #F6F8FA 0%, #CDD6DE 100%)",
      text: "#222B34",
      border: "#7E8C99",
      cardRing: "border-ink/20 bg-white",
    };
  }
  if (rank === 3) {
    return {
      bg: "linear-gradient(135deg, #FCEFE5 0%, #DFA982 100%)",
      text: "#42200B",
      border: "#9B5F36",
      cardRing: "border-[#C58C63]/45 bg-white",
    };
  }
  return {
    bg: "linear-gradient(135deg, #EAF3F0 0%, #C4DDD4 100%)",
    text: "#15362B",
    border: "#2E6A56",
    cardRing: "border-ink/10 bg-white",
  };
}

function rankLabel(rank: number, locale: Locale, t: (s: "anthology", k: string) => string): string {
  const n = locale === "bn" ? toBnDigits(rank) : String(rank);
  if (rank === 1) return `#${n} · ${t("anthology", "podiumFirst")}`;
  if (rank === 2) return `#${n} · ${t("anthology", "podiumSecond")}`;
  if (rank === 3) return `#${n} · ${t("anthology", "podiumThird")}`;
  return t("anthology", "winnerRank").replace("{rank}", n);
}

function SplitNoteCard() {
  const { t } = useApp();
  return (
    <Card className="mt-6 border border-gold/35 bg-gold-soft/40 p-4 sm:p-5">
      <p className="font-serif text-base font-bold text-ink">{t("anthology", "splitNoteTitle")}</p>
      <p className="mt-1 text-sm leading-relaxed text-ink-soft">{t("anthology", "splitNoteBody")}</p>
    </Card>
  );
}

function AnnouncedCardPreview({ anthology }: { anthology: Anthology }) {
  const { t, locale, dp } = useApp();
  const subsQuery = useQuery({
    queryKey: ["anthology-submissions", anthology.id],
    queryFn: () => dp.listAnthologySubmissions(anthology.id),
    enabled: anthology.status === "announced",
    staleTime: 60_000,
  });
  const top3 = [...(subsQuery.data ?? [])]
    .filter((s) => s.is_winner)
    .sort((a, b) => (a.winner_rank ?? 999) - (b.winner_rank ?? 999))
    .slice(0, 3);
  if (top3.length === 0) return null;

  return (
    <div className="mt-3 rounded-xl border border-gold/30 bg-paper/70 p-3">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-gold">
        {t("anthology", "rankingHeading")}
      </p>
      <ol className="mt-2 space-y-1.5">
        {top3.map((w, i) => {
          const r = w.winner_rank ?? i + 1;
          const st = podiumStyle(r);
          return (
            <li key={w.id} className="flex min-w-0 items-center gap-2 text-xs">
              <span
                className="shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-bold"
                style={{ background: st.bg, color: st.text, borderColor: st.border }}
              >
                #{locale === "bn" ? toBnDigits(r) : String(r)}
              </span>
              <span className="truncate font-serif font-semibold text-ink">
                {w.story?.title ?? ""}
              </span>
              {w.author?.display_name && (
                <span className="truncate text-ink-faint">· {w.author.display_name}</span>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function AnthologiesPage() {
  const { t, locale, dp } = useApp();
  usePageMeta({
    title: `${t("anthology", "title")} | GolpoNeer`,
    description: t("anthology", "subtitle"),
    path: "/anthologies",
  });

  const listQuery = useQuery({
    queryKey: ["anthologies"],
    queryFn: () => dp.listAnthologies(),
  });
  const items = listQuery.data ?? [];

  return (
    <Layout>
      <div className="mt-6">
        <h1 className="font-serif text-3xl font-bold sm:text-4xl">{t("anthology", "title")}</h1>
        <div className="mt-2 h-0.5 w-10 bg-gold" aria-hidden />
        <p className="mt-3 max-w-2xl text-ink-soft">{t("anthology", "subtitle")}</p>
        <div className="mt-4 flex flex-wrap items-center gap-4">
          <ShareBar
            url={canonicalUrl("/anthologies")}
            title={`${t("anthology", "title")} · GolpoNeer`}
            text={t("anthology", "subtitle")}
            label={t("anthology", "shareAnthologyLabel")}
          />
          <Link to="/leaderboard" className="text-sm font-medium text-river hover:underline">
            {t("leaderboard", "ctaFromAnthology")}
          </Link>
        </div>
      </div>

      <SplitNoteCard />

      <div className="mt-8">
        {listQuery.isLoading ? (
          <Spinner />
        ) : items.length ? (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            {items.map((a) => (
              <Card key={a.id} className="flex min-w-0 flex-col p-5 sm:p-6">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={statusTone(a.status)}>{statusLabel(a.status, t)}</Badge>
                  <span className="text-xs text-ink-faint">
                    {t("anthology", "deadline")}: {formatDate(a.deadline, locale)}
                  </span>
                </div>
                <h2 className="mt-3 break-words font-serif text-2xl font-bold leading-snug text-ink">
                  {localizedField(a, "title", locale)}
                </h2>
                {localizedField(a, "theme", locale) && (
                  <p className="mt-2 break-words text-sm leading-relaxed text-ink-soft">
                    <strong className="text-ink">{t("anthology", "theme")}:</strong>{" "}
                    {localizedField(a, "theme", locale)}
                  </p>
                )}
                {localizedField(a, "prize_text", locale) && (
                  <p className="mt-2 break-words text-sm leading-relaxed text-ink-soft">
                    <strong className="text-ink">{t("anthology", "prize")}:</strong>{" "}
                    {localizedField(a, "prize_text", locale)}
                  </p>
                )}
                {a.status === "announced" && <AnnouncedCardPreview anthology={a} />}
                <div className="mt-auto pt-4">
                  <ButtonLink to={`/anthologies/${encodeURIComponent(a.slug)}`} size="sm" variant="primary">
                    {t("anthology", "viewAnthology")}
                  </ButtonLink>
                </div>
              </Card>
            ))}
          </div>
        ) : (
          <EmptyState title={t("anthology", "empty")} action={<ButtonLink to="/discover">{t("nav", "discover")}</ButtonLink>} />
        )}
      </div>
    </Layout>
  );
}

export function AnthologyDetailPage() {
  const { slug = "" } = useParams();
  const { t, locale, dp, session } = useApp();
  const queryClient = useQueryClient();
  const [selectedStoryId, setSelectedStoryId] = useState("");
  const [note, setNote] = useState("");
  const [submitDone, setSubmitDone] = useState(false);
  const [submitErr, setSubmitErr] = useState<string | null>(null);

  const anthQuery = useQuery({
    queryKey: ["anthology", slug],
    queryFn: () => dp.getAnthologyBySlug(slug),
    enabled: !!slug,
  });
  const anthology = anthQuery.data ?? null;

  const subsQuery = useQuery({
    queryKey: ["anthology-submissions", anthology?.id],
    queryFn: () => dp.listAnthologySubmissions(anthology!.id),
    enabled: !!anthology?.id,
  });

  const myStoriesQuery = useQuery({
    queryKey: ["stories", { authorId: session?.user.id, limit: 100 }],
    queryFn: () => dp.listStories({ authorId: session!.user.id, limit: 100 }),
    enabled: !!session?.user.id,
  });

  const submissions = subsQuery.data ?? [];
  const winners =
    anthology?.status === "announced"
      ? [...submissions]
          .filter((s) => s.is_winner)
          .sort((a, b) => (a.winner_rank ?? 999) - (b.winner_rank ?? 999) || a.created_at.localeCompare(b.created_at))
      : [];
  const mySubmissions = session
    ? submissions.filter((s) => s.author_id === session.user.id)
    : [];
  const submittedStoryIds = new Set(mySubmissions.map((s) => s.story_id));
  const myPublicStories = myStoriesQuery.data?.stories ?? [];
  const eligibleStories = myPublicStories.filter(
    (st) =>
      !submittedStoryIds.has(st.id) &&
      (st.origin_type ?? "original") === "original" &&
      !st.pd_verified
  );
  const onlyNonOriginal =
    myPublicStories.length > 0 &&
    myPublicStories.every(
      (st) => (st.origin_type ?? "original") !== "original" || Boolean(st.pd_verified)
    );
  const winnerAuthorIds = [...new Set(winners.map((w) => w.author_id).filter(Boolean))].sort();
  const winnerBadgesQuery = useQuery({
    queryKey: ["user-badges", winnerAuthorIds],
    queryFn: () => dp.getUserBadges(winnerAuthorIds),
    enabled: winnerAuthorIds.length > 0,
    staleTime: 60_000,
  });
  const winnerWinsQuery = useQuery({
    queryKey: ["anthology-win-counts", winnerAuthorIds],
    queryFn: () => dp.getAnthologyWinCounts(winnerAuthorIds),
    enabled: winnerAuthorIds.length > 0,
    staleTime: 60_000,
  });

  const submitMutation = useMutation({
    mutationFn: () => dp.submitToAnthology(anthology!.id, selectedStoryId, note),
    onSuccess: () => {
      setSelectedStoryId("");
      setNote("");
      setSubmitErr(null);
      setSubmitDone(true);
      queryClient.invalidateQueries({ queryKey: ["anthology-submissions", anthology?.id] });
    },
    onError: (e) => {
      setSubmitDone(false);
      setSubmitErr(e instanceof AppError ? t("errors", e.code) : t("errors", "generic"));
    },
  });

  const withdrawMutation = useMutation({
    mutationFn: (submissionId: string) => dp.withdrawAnthologySubmission(submissionId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["anthology-submissions", anthology?.id] });
    },
  });

  usePageMeta({
    title: anthology
      ? `${localizedField(anthology, "title", locale)} | GolpoNeer`
      : `${t("anthology", "title")} | GolpoNeer`,
    description: anthology ? localizedField(anthology, "theme", locale) : undefined,
    path: `/anthologies/${slug}`,
  });

  if (anthQuery.isLoading) return <Layout><Spinner /></Layout>;
  if (!anthology) {
    return (
      <Layout>
        <EmptyState
          title={t("anthology", "notFound")}
          action={<ButtonLink to="/anthologies">{t("anthology", "allAnthologies")}</ButtonLink>}
        />
      </Layout>
    );
  }

  const isOpen =
    anthology.status === "open" && new Date(anthology.deadline).getTime() > Date.now();
  const titleText = localizedField(anthology, "title", locale);
  const themeText = localizedField(anthology, "theme", locale);

  return (
    <Layout>
      <Link to="/anthologies" className="mt-6 inline-block text-sm font-medium text-river hover:underline">
        ← {t("anthology", "allAnthologies")}
      </Link>

      <header className="mt-4 rounded-2xl bg-white p-5 shadow-card sm:p-8">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={statusTone(anthology.status)}>{statusLabel(anthology.status, t)}</Badge>
          {isOpen && <AnthologyCountdown deadline={anthology.deadline} tone="light" />}
          <span className="text-xs font-medium text-ink-faint">
            {t("anthology", "deadline")}: {formatDate(anthology.deadline, locale)}
          </span>
        </div>
        <h1 className="mt-3 break-words font-serif text-3xl font-bold leading-tight text-ink sm:text-4xl">
          {titleText}
        </h1>
        <div className="mt-2 h-0.5 w-10 bg-gold" aria-hidden />
        {themeText && (
          <p className="mt-4 break-words text-base leading-relaxed text-ink-soft">
            <strong className="text-ink">{t("anthology", "theme")}:</strong> {themeText}
          </p>
        )}
        {localizedField(anthology, "prize_text", locale) && (
          <p className="mt-2 break-words text-base leading-relaxed text-ink-soft">
            <strong className="text-ink">{t("anthology", "prize")}:</strong>{" "}
            {localizedField(anthology, "prize_text", locale)}
          </p>
        )}
        <div className="mt-5 border-t border-ink/10 pt-4">
          <ShareBar
            url={canonicalUrl(`/anthologies/${anthology.slug}`)}
            title={`${titleText} · GolpoNeer`}
            text={themeText}
            label={t("anthology", "shareAnthologyLabel")}
          />
        </div>
      </header>

      <SplitNoteCard />

      <section className="mt-8" aria-labelledby="anthology-winners-heading">
        <h2 id="anthology-winners-heading" className="font-serif text-2xl font-bold text-ink">
          {t("anthology", "rankingHeading")}
        </h2>
        <div className="mt-2 h-0.5 w-10 bg-gold" aria-hidden />
        {winners.length ? (
          <ol className="mt-5 space-y-4">
            {winners.map((w, idx) => {
              const rank = w.winner_rank ?? idx + 1;
              const style = podiumStyle(rank);
              const story = w.story;
              const author = w.author ?? story?.author;
              const badges =
                winnerBadgesQuery.data && Object.hasOwn(winnerBadgesQuery.data, w.author_id)
                  ? winnerBadgesQuery.data[w.author_id]
                  : undefined;
              const winCount =
                winnerWinsQuery.data && Object.hasOwn(winnerWinsQuery.data, w.author_id)
                  ? winnerWinsQuery.data[w.author_id]
                  : undefined;
              return (
                <li key={w.id}>
                  <Card className={`flex min-w-0 flex-col gap-4 border p-4 sm:flex-row sm:items-center sm:p-5 ${style.cardRing}`}>
                    <div className="flex min-w-0 flex-1 gap-3.5">
                      {story && (
                        <Link to={storyPath(story)} className="shrink-0">
                          <Cover story={story} className="aspect-[3/4] w-20 rounded-lg sm:w-24" thumb small />
                        </Link>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-bold"
                            style={{ background: style.bg, color: style.text, borderColor: style.border }}
                          >
                            {rankLabel(rank, locale, t)}
                          </span>
                          <Badge tone="gold">{t("anthology", "winnerBadgeLabel")}</Badge>
                        </div>
                        {story && (
                          <Link
                            to={storyPath(story)}
                            className="mt-2 block break-words font-serif text-xl font-bold text-ink hover:text-river hover:underline"
                          >
                            {story.title}
                          </Link>
                        )}
                        {author && (
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            <Link
                              to={`/authors/${author.username}`}
                              className="inline-flex min-w-0 items-center gap-2 text-sm text-ink-soft hover:text-river hover:underline"
                            >
                              <Avatar name={author.display_name} src={dp.avatarUrl(author.avatar_path)} size="sm" />
                              <span className="truncate font-medium text-ink">{author.display_name}</span>
                            </Link>
                            <UserBadgeList
                              badges={badges}
                              max={4}
                              variant="inline"
                              anthologyWins={winCount}
                            />
                          </div>
                        )}
                      </div>
                    </div>
                    {story && (
                      <div className="shrink-0">
                        <ButtonLink to={storyPath(story)} size="sm" variant={rank === 1 ? "gold" : "secondary"}>
                          {t("anthology", "readStory")}
                        </ButtonLink>
                      </div>
                    )}
                  </Card>
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="mt-4 text-sm text-ink-soft">{t("anthology", "winnersEmpty")}</p>
        )}
      </section>

      <section className="mt-10" aria-labelledby="anthology-submit-heading">
        <h2 id="anthology-submit-heading" className="font-serif text-2xl font-bold text-ink">
          {t("anthology", "submitHeading")}
        </h2>
        <div className="mt-2 h-0.5 w-10 bg-gold" aria-hidden />
        <Card className="mt-4 p-5 sm:p-6">
          {!isOpen ? (
            <p className="text-sm text-ink-soft">{t("anthology", "closedNotice")}</p>
          ) : !session ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-ink-soft">{t("anthology", "signInToSubmit")}</p>
              <ButtonLink to={`/login?next=${encodeURIComponent(`/anthologies/${anthology.slug}`)}`} size="sm">
                {t("nav", "signIn")}
              </ButtonLink>
            </div>
          ) : eligibleStories.length === 0 && mySubmissions.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-ink-soft">
                {onlyNonOriginal
                  ? t("anthology", "onlyNonOriginalNote")
                  : t("anthology", "noEligibleStories")}
              </p>
              <ButtonLink to="/write" size="sm" variant="secondary">
                {t("nav", "write")}
              </ButtonLink>
            </div>
          ) : eligibleStories.length > 0 ? (
            <form
              className="flex flex-col gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (!selectedStoryId) return;
                submitMutation.mutate();
              }}
            >
              <div>
                <Label htmlFor="anthology-story">{t("anthology", "selectStory")}</Label>
                <select
                  id="anthology-story"
                  value={selectedStoryId}
                  onChange={(e) => setSelectedStoryId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-ink/15 bg-white px-3 py-2 text-sm text-ink focus:border-river focus:outline-none focus:ring-2 focus:ring-river/30"
                  required
                >
                  <option value="">{t("anthology", "selectStory")}</option>
                  {eligibleStories.map((st) => (
                    <option key={st.id} value={st.id}>{st.title}</option>
                  ))}
                </select>
              </div>
              <div>
                <Label htmlFor="anthology-note">{t("anthology", "noteLabel")}</Label>
                <Textarea
                  id="anthology-note"
                  rows={3}
                  maxLength={500}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={t("anthology", "notePlaceholder")}
                />
              </div>
              {submitErr && <p className="text-sm text-clay" role="alert">{submitErr}</p>}
              {submitDone && <p className="text-sm font-medium text-river" role="status">{t("anthology", "submitted")}</p>}
              <p className="text-xs text-ink-faint">{t("anthology", "originalOnlyHint")}</p>
              <div>
                <Button type="submit" disabled={!selectedStoryId || submitMutation.isPending}>
                  {t("anthology", "submitBtn")}
                </Button>
              </div>
            </form>
          ) : (
            <p className="text-sm font-medium text-river">{t("anthology", "submitted")}</p>
          )}
        </Card>

        {mySubmissions.length > 0 && (
          <div className="mt-6">
            <h3 className="font-serif text-lg font-bold text-ink">{t("anthology", "mySubmissions")}</h3>
            <div className="mt-3 space-y-3">
              {mySubmissions.map((sub) => (
                <Card key={sub.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <p className="break-words font-serif font-bold text-ink">
                      {sub.story?.title ?? sub.story_id}
                    </p>
                    {sub.note && <p className="mt-1 break-words text-xs text-ink-soft">{sub.note}</p>}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {sub.is_winner ? (
                      <Badge tone="gold">{t("anthology", "winnerBadgeLabel")}</Badge>
                    ) : (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={withdrawMutation.isPending}
                        onClick={() => withdrawMutation.mutate(sub.id)}
                      >
                        {t("anthology", "withdraw")}
                      </Button>
                    )}
                  </div>
                </Card>
              ))}
            </div>
          </div>
        )}
      </section>
    </Layout>
  );
}

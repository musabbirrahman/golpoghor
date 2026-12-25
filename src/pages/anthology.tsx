import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useApp } from "../lib/app-context";
import { usePageMeta } from "../lib/page-meta";
import { Layout } from "../components/layout";
import { Avatar, Badge, Button, ButtonLink, Card, EmptyState, Label, Spinner, Textarea } from "../components/ui";
import { UserBadgeList } from "../components/badge";
import { Cover, storyPath } from "../components/story-card";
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

function SplitNoteCard() {
  const { t } = useApp();
  return (
    <Card className="mt-6 border border-gold/35 bg-gold-soft/40 p-4 sm:p-5">
      <p className="font-serif text-base font-bold text-ink">{t("anthology", "splitNoteTitle")}</p>
      <p className="mt-1 text-sm leading-relaxed text-ink-soft">{t("anthology", "splitNoteBody")}</p>
    </Card>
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
                <div className="mt-auto pt-4">
                  <ButtonLink to={`/anthologies/${a.slug}`} size="sm" variant="primary">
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
  const winners = submissions.filter((s) => s.is_winner);
  const mySubmissions = session
    ? submissions.filter((s) => s.author_id === session.user.id)
    : [];
  const submittedStoryIds = new Set(mySubmissions.map((s) => s.story_id));
  const eligibleStories = (myStoriesQuery.data?.stories ?? []).filter(
    (st) => !submittedStoryIds.has(st.id)
  );
  const winnerAuthorIds = [...new Set(winners.map((w) => w.author_id).filter(Boolean))].sort();
  const winnerBadgesQuery = useQuery({
    queryKey: ["user-badges", winnerAuthorIds],
    queryFn: () => dp.getUserBadges(winnerAuthorIds),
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

  return (
    <Layout>
      <Link to="/anthologies" className="mt-6 inline-block text-sm font-medium text-river hover:underline">
        ← {t("anthology", "allAnthologies")}
      </Link>

      <header className="mt-4 rounded-2xl bg-white p-5 shadow-card sm:p-8">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={statusTone(anthology.status)}>{statusLabel(anthology.status, t)}</Badge>
          <span className="text-xs font-medium text-ink-faint">
            {t("anthology", "deadline")}: {formatDate(anthology.deadline, locale)}
          </span>
        </div>
        <h1 className="mt-3 break-words font-serif text-3xl font-bold leading-tight text-ink sm:text-4xl">
          {localizedField(anthology, "title", locale)}
        </h1>
        <div className="mt-2 h-0.5 w-10 bg-gold" aria-hidden />
        {localizedField(anthology, "theme", locale) && (
          <p className="mt-4 break-words text-base leading-relaxed text-ink-soft">
            <strong className="text-ink">{t("anthology", "theme")}:</strong>{" "}
            {localizedField(anthology, "theme", locale)}
          </p>
        )}
        {localizedField(anthology, "prize_text", locale) && (
          <p className="mt-2 break-words text-base leading-relaxed text-ink-soft">
            <strong className="text-ink">{t("anthology", "prize")}:</strong>{" "}
            {localizedField(anthology, "prize_text", locale)}
          </p>
        )}
      </header>

      <SplitNoteCard />

      <section className="mt-8" aria-labelledby="anthology-winners-heading">
        <h2 id="anthology-winners-heading" className="font-serif text-2xl font-bold text-ink">
          {t("anthology", "winnersHeading")}
        </h2>
        <div className="mt-2 h-0.5 w-10 bg-gold" aria-hidden />
        {winners.length ? (
          <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
            {winners.map((w) => {
              const story = w.story;
              const author = w.author ?? story?.author;
              const badges =
                winnerBadgesQuery.data && Object.hasOwn(winnerBadgesQuery.data, w.author_id)
                  ? winnerBadgesQuery.data[w.author_id]
                  : undefined;
              const rankText = w.winner_rank
                ? t("anthology", "winnerRank").replace(
                    "{rank}",
                    locale === "bn" ? toBnDigits(w.winner_rank) : String(w.winner_rank)
                  )
                : null;
              return (
                <Card key={w.id} className="flex min-w-0 gap-3.5 p-4 sm:p-5">
                  {story && (
                    <Link to={storyPath(story)} className="shrink-0">
                      <Cover story={story} className="aspect-[3/4] w-20 rounded-lg sm:w-24" thumb small />
                    </Link>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone="gold">{t("badges", "achievements")}</Badge>
                      {rankText && <Badge tone="river">{rankText}</Badge>}
                    </div>
                    {story && (
                      <Link
                        to={storyPath(story)}
                        className="mt-1.5 block break-words font-serif text-lg font-bold text-ink hover:text-river hover:underline"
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
                        <UserBadgeList badges={badges} max={3} variant="inline" />
                      </div>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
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
              <p className="text-sm text-ink-soft">{t("anthology", "noEligibleStories")}</p>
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
                <Label htmlFor="anth-story">{t("anthology", "selectStory")}</Label>
                <select
                  id="anth-story"
                  value={selectedStoryId}
                  onChange={(e) => setSelectedStoryId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-ink/15 bg-white px-3.5 py-2.5 text-sm text-ink focus:border-river focus:outline-none focus:ring-1 focus:ring-river"
                  required
                >
                  <option value="">{t("anthology", "selectStory")}</option>
                  {eligibleStories.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.title}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label htmlFor="anth-note">{t("anthology", "noteLabel")}</Label>
                <Textarea
                  id="anth-note"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={t("anthology", "notePlaceholder")}
                  maxLength={500}
                  rows={2}
                />
              </div>
              {submitErr && <p className="text-sm text-clay" role="alert">{submitErr}</p>}
              {submitDone && <p className="text-sm text-river" role="status">{t("anthology", "submitted")}</p>}
              <div>
                <Button type="submit" disabled={!selectedStoryId || submitMutation.isPending}>
                  {t("anthology", "submitBtn")}
                </Button>
              </div>
            </form>
          ) : (
            <p className="text-sm text-ink-soft">{t("anthology", "submitted")}</p>
          )}

          {mySubmissions.length > 0 && (
            <div className="mt-6 border-t border-ink/10 pt-5">
              <h3 className="font-serif text-lg font-bold text-ink">{t("anthology", "mySubmissions")}</h3>
              <ul className="mt-3 space-y-2.5">
                {mySubmissions.map((sub) => (
                  <li key={sub.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-sage/50 px-4 py-3 text-sm">
                    <div className="min-w-0">
                      <span className="font-medium text-ink">
                        {sub.story?.title ?? sub.story_id}
                      </span>
                      {sub.is_winner && (
                        <span className="ml-2">
                          <Badge tone="gold">{t("anthology", "winnersHeading")}</Badge>
                        </span>
                      )}
                    </div>
                    {!sub.is_winner && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={withdrawMutation.isPending}
                        onClick={() => withdrawMutation.mutate(sub.id)}
                      >
                        {t("anthology", "withdraw")}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      </section>
    </Layout>
  );
}

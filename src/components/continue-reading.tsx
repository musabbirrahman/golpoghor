import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useApp } from "../lib/app-context";
import { toBnDigits } from "../lib/utils";
import { Cover, StoryCardTranslatedBadge, StoryFeaturedBadge, StoryWinnerBadge, storyPath } from "./story-card";
import type { ReadingProgress, Story } from "../lib/types";

/**
 * Shared Continue Reading card used on both Homepage and Library.
 * Reuses existing ReadingProgress + published chapter list (no second progress
 * system). Links directly to the last chapter read so ReaderPage restores
 * the reader's saved chapter + scroll/block position.
 *
 * Includes a subtle ✕ button to remove a single story's progress row
 * immediately (no confirm dialog, no undo — owner-only RLS delete).
 */
export function ContinueReadingCard({
  story,
  progress,
}: {
  story: Story;
  progress: ReadingProgress;
}) {
  const { t, locale, dp } = useApp();
  const queryClient = useQueryClient();
  const chaptersQuery = useQuery({
    queryKey: ["chapters", story.id],
    queryFn: () => dp.listChapters(story.id, { publishedOnly: true }),
  });
  const removeMut = useMutation({
    mutationFn: () => dp.removeProgress(story.id),
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: ["inProgress"] });
      const prev = queryClient.getQueryData<{ story: Story; progress: ReadingProgress }[]>(["inProgress"]);
      queryClient.setQueryData<{ story: Story; progress: ReadingProgress }[]>(
        ["inProgress"],
        (old) => (old ? old.filter((item) => item.story.id !== story.id) : old)
      );
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev !== undefined) {
        queryClient.setQueryData(["inProgress"], ctx.prev);
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["inProgress"] });
      queryClient.invalidateQueries({ queryKey: ["progress", story.id] });
    },
  });

  const pct = Math.min(100, Math.max(0, Math.round(progress.scroll_ratio * 100)));
  const fmt = (n: number) => (locale === "bn" ? toBnDigits(n) : String(n));

  let chapterLine = `${fmt(pct)}%`;
  let storyPct: number | null = null;
  let resumeHref = storyPath(story);

  if (progress.chapter_id) {
    const chapters = chaptersQuery.data;
    if (!chapters) {
      chapterLine = "\u00A0";
    } else {
      const idx = chapters.findIndex((c) => c.id === progress.chapter_id);
      if (idx >= 0) {
        const ch = chapters[idx];
        chapterLine = `${t("story", "chapter")} ${fmt(idx + 1)}/${fmt(chapters.length)} · ${ch.title}`;
        storyPct = Math.min(
          100,
          Math.max(0, Math.round(((idx + progress.scroll_ratio) / chapters.length) * 100))
        );
        if (story.author?.username && story.slug && ch.slug) {
          resumeHref = `/stories/${story.author.username}/${story.slug}/${ch.slug}`;
        }
      }
    }
  }

  return (
    <div className="relative h-full min-w-0">
      <button
        type="button"
        aria-label={t("library", "removeContinueReading")}
        title={t("library", "removeContinueReading")}
        disabled={removeMut.isPending}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          removeMut.mutate();
        }}
        className="absolute right-2 top-2 z-10 flex h-7 w-7 items-center justify-center rounded-full text-ink-faint transition-colors hover:bg-sage hover:text-ink focus-visible:rounded-full disabled:opacity-50"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5" aria-hidden="true">
          <line x1="18" y1="6" x2="6" y2="18" />
          <line x1="6" y1="6" x2="18" y2="18" />
        </svg>
      </button>
      <Link
        to={resumeHref}
        className="flex h-full min-w-0 gap-3.5 rounded-xl bg-white p-3.5 shadow-card transition-shadow hover:shadow-lift focus-visible:rounded-xl sm:gap-4 sm:p-4"
      >
        {/* Pin cover to top so flex stretch never squashes the 3:4 aspect box. */}
        <Cover
          story={story}
          className="aspect-[3/4] w-20 shrink-0 self-start rounded-lg"
          thumb
          small
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <p className="clamp-2 pr-7 font-serif text-base font-semibold leading-snug sm:text-lg">
            {story.title}
          </p>
          <p className="mt-0.5 truncate text-xs text-ink-faint sm:text-sm">
            {story.original_author ?? story.author?.display_name}
          </p>
          {(story.is_anthology_winner || story.featured_position != null || story.origin_type === "translation") && (
            <div className="mt-1 flex flex-wrap gap-1">
              <StoryWinnerBadge story={story} mode="icon" />
              <StoryFeaturedBadge story={story} mode="icon" />
              <StoryCardTranslatedBadge story={story} mode="icon" />
            </div>
          )}
          <p className="mt-2 truncate text-xs font-medium text-ink sm:text-sm" title={chapterLine}>
            {chapterLine}
          </p>
          <div
            className="mt-2 h-1.5 overflow-hidden rounded-full bg-sage"
            role="progressbar"
            aria-valuenow={pct}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div className="h-full rounded-full bg-river" style={{ width: `${pct}%` }} />
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-ink-faint">
            <span>
              {storyPct != null
                ? `${t("library", "storyProgress")} ${fmt(storyPct)}%`
                : `${fmt(pct)}%`}
            </span>
            <span className="shrink-0 font-medium text-river">
              {t("library", "resume")} →
            </span>
          </div>
        </div>
      </Link>
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useApp } from "../lib/app-context";
import { usePageMeta } from "../lib/page-meta";
import { GENRES, genreLabel } from "../lib/genres";
import { SUBCATEGORIES, subLabel } from "../lib/subcategories";
import { readingMinutes, timeAgo } from "../lib/utils";
import { Layout } from "../components/layout";
import { Avatar, Button, ButtonLink, EmptyState, Input } from "../components/ui";
import { KeepsakeStripSkeleton, PanelSkeleton, ShelfHeadSkeleton, StoryCardSkeleton, StoryRowSkeleton } from "../components/skeleton";
import { Cover, StoryCard, StoryRow, storyPath } from "../components/story-card";
import { ContinueReadingCard } from "../components/continue-reading";
import { GentleReadingStreak } from "../components/reading-streak";
import { DiscoverAnthologySection, HomeAnthologySection } from "../components/anthology-banner";
import { DiscoverLeaderboardSection } from "../components/discover-leaderboard";
import { ShelfHead, ShelfIcon, ShelfRow, VerticalShelfList, shelfAccentHex } from "../components/shelf-blocks";
import { PopularGuideCard } from "../components/guide-cards";
import { resolveGuideCard, type HubCardData } from "../lib/guide-cards";
import { searchGuides, type GuidesHubRef } from "../lib/guides";
import { searchClassicAuthors } from "../lib/classic-authors";
import { keepsakeAttribution } from "../lib/keepsake-card";
import { KeepsakeCard, useKeepsakeLike } from "../components/keepsake-card";
import type { Story, StoryLanguage } from "../lib/types";

const PAGE_SIZE = 24;

/** Start Here spotlight ("One story. Ten minutes."): auto-rotating
 *  since 2026-12-14 (owner decision — no eligible story left forever).
 *  The pool is every complete story with a cover that reads in about
 *  ten minutes (3–13 min by the shared readingMinutes(): 220 wpm
 *  English, 180 wpm Bangla), interleaved Bangla/English, shown as a
 *  daily window of six that moves one step per day — the same pattern
 *  as the More stories rotation below. New short publishes join the
 *  pool on their own; no code change needed.
 *
 *  These are curated opening lines for stories we have them for,
 *  stored here (not fetched from chapter text at render time). A
 *  featured story without a curated hook shows its summary instead.
 *  Add an entry here when a new classic deserves its real first line. */
const START_HERE_HOOKS: { id: string; hook: string }[] = [
  {
    id: "ef49b1ef-324f-4eb3-8f27-4b94f8561c7b",
    hook: "True! — nervous — very, very dreadfully nervous I had been and am; but why will you say that I am mad?",
  },
  {
    id: "54f38a8a-239d-44ad-b9b6-3b44804cbfd2",
    hook: "আমার পাঁচ বছর বয়সের ছোটো মেয়ে মিনি এক দণ্ড কথা না কহিয়া থাকিতে পারে না।",
  },
  {
    id: "fdd099f5-ae37-4b62-88b6-6791dd99a2fc",
    hook: "One dollar and eighty-seven cents. That was all.",
  },
  {
    id: "563d7805-869c-43fe-af57-2593c09cbadd",
    hook: "বালকদিগের সর্দার ফটিক চক্রবর্তীর মাথায় চট করিয়া একটা নূতন ভাবোদয় হইল।",
  },
  {
    id: "9e617bdf-c7b2-478d-9733-949657e9a699",
    hook: "My aunt will be down presently, Mr. Nuttel, said a very self-possessed young lady of fifteen.",
  },
  {
    id: "c92dde30-067b-4f82-ae03-f93f9eb3e3ee",
    hook: "প্রথম কাজ আরম্ভ করিয়াই উলাপুর গ্রামে পোস্ট্‌মাস্টারকে আসিতে হয়।",
  },
];

/** Start Here spotlight: one story featured large — big cover, its
 *  opening line (or summary) as the hook, reading time, one "Start
 *  reading" button — with the other five as small cards below. The
 *  caller passes today's window of six from the eligible pool; the
 *  head of the window is featured, so the featured story changes
 *  daily and every eligible story gets its turn. A plain shelf would
 *  not pull a cold visitor in; this is the section that has to do
 *  that job. */
function StartHere({ stories }: { stories: Story[] }) {
  const { t } = useApp();
  const featured = stories[0];
  const rest = stories.slice(1);
  if (!featured) return null;
  const curatedHook = START_HERE_HOOKS.find((c) => c.id === featured.id)?.hook;
  const summary = (featured.summary ?? "").trim();
  // Trim at a word boundary: a raw slice can split a Bangla conjunct
  // (যুক্তবর্ণ) or a surrogate pair and leave broken glyphs.
  const summaryHook =
    summary.length > 160
      ? summary.slice(0, summary.lastIndexOf(" ", 157) > 0 ? summary.lastIndexOf(" ", 157) : 157).trimEnd() + "…"
      : summary;
  const hookText = curatedHook ?? summaryHook;
  const minutes = readingMinutes(featured.word_count ?? 0, featured.language);
  return (
    <section className="mt-10">
      <div className="mb-4">
        <h2 className="font-serif text-2xl font-bold">{t("home", "startHereTitle")}</h2>
        <p className="mt-2 text-ink-soft">{t("home", "startHereSub")}</p>
        <div className="mt-2 h-0.5 w-10 bg-gold" aria-hidden />
      </div>
      {/* Spotlight panel: a soft tint sets it apart from the plain page
          without shouting. Two columns on desktop (image left, text
          right); stacked on mobile with a full-width button. */}
      <div className="overflow-hidden rounded-2xl bg-river-soft/60 p-5 shadow-card sm:p-6">
        <div className="flex flex-col gap-5 sm:flex-row sm:gap-8">
          <div className="relative mx-auto aspect-[3/4] w-full max-w-[280px] shrink-0 overflow-hidden rounded-xl bg-river-soft sm:mx-0 sm:w-[240px] sm:self-start lg:w-[280px]">
            {/* Large spotlight cover loads the 640px thumb first (no `small`):
                at 280px CSS wide on mobile it needs 560px at 2x, so the
                440px tier is still 27% short there. Heroes use the same path. */}
            <Cover story={featured} className="h-full w-full" thumb eager />
            {minutes > 0 && (
              <span className="absolute bottom-2 left-2 rounded-full bg-black/60 px-2 py-0.5 text-xs font-medium text-white">
                ~{minutes} {t("story", "minRead")}
              </span>
            )}
          </div>
          <div className="flex min-w-0 flex-1 flex-col justify-center gap-3">
            {hookText && (
              <p className="font-serif text-xl italic leading-relaxed sm:text-2xl">
                {curatedHook ? `“${hookText}”` : hookText}
              </p>
            )}
            <h3 className="font-serif text-2xl font-bold leading-snug">
              {featured.title}
            </h3>
            <p className="text-sm text-ink-soft">
              {t("story", "by")} {featured.original_author ?? featured.author?.display_name}
            </p>
            <div>
              <ButtonLink to={storyPath(featured)} variant="gold" className="w-full sm:w-auto">
                {t("story", "startReading")} →
              </ButtonLink>
            </div>
          </div>
        </div>
      </div>
      {rest.length > 0 && (
        <>
          <p className="mt-6 text-sm font-medium text-ink-soft">{t("home", "startHereMore")}</p>
          <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-3 sm:gap-6 lg:grid-cols-5">
            {rest.map((s) => (
              <div key={s.id} className="min-w-0">
                <StoryCard story={s} compact minutesBadge badgeStyle="responsive" />
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

/** Paged story list (V4-09): "Load more" over the provider's offset support,
 *  so results never silently stop at the first page. */
function useStoryPages(filters: import("../lib/data-provider").StoryFilters, enabled = true) {
  const { dp } = useApp();
  return useInfiniteQuery({
    queryKey: ["stories", "paged", filters],
    queryFn: ({ pageParam }) => dp.listStories({ ...filters, limit: PAGE_SIZE, offset: pageParam }),
    initialPageParam: 0,
    getNextPageParam: (lastPage, allPages) => {
      const loaded = allPages.reduce((a, p) => a + p.stories.length, 0);
      return loaded < lastPage.total ? loaded : undefined;
    },
    enabled,
  });
}

function LoadMore({ hasNextPage, isFetching, onClick, label }: { hasNextPage?: boolean; isFetching: boolean; onClick: () => void; label: string }) {
  if (!hasNextPage) return null;
  return (
    <div className="mt-8 text-center">
      <Button variant="secondary" onClick={onClick} disabled={isFetching}>
        {label}
      </Button>
    </div>
  );
}

const HOME_GUIDE_REFS: readonly GuidesHubRef[] = [
  { kind: "book", slug: "opekkha" },
  { kind: "character", slug: "himu" },
  { kind: "book", slug: "shesher-kobita" },
  { kind: "book", slug: "pather-panchali" },
];

const HOME_GUIDE_CARDS: HubCardData[] = HOME_GUIDE_REFS
  .map(resolveGuideCard)
  .filter((c): c is HubCardData => c !== null);

function HomeGuidesStrip() {
  const { t, locale } = useApp();
  if (!HOME_GUIDE_CARDS.length) return null;
  return (
    <section className="mt-10" aria-labelledby="home-book-guides">
      <div className="mb-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h2 id="home-book-guides" className="font-serif text-2xl font-bold text-ink">
            {t("home", "bookGuides")}
          </h2>
          <Link
            to="/guides"
            className="shrink-0 text-sm font-medium text-river hover:underline"
          >
            {t("home", "allGuides")}
          </Link>
        </div>
        <div className="mt-2 h-0.5 w-10 bg-gold" aria-hidden />
      </div>
      <div className="shelf-scroll flex gap-4 overflow-x-auto pb-2 sm:grid sm:grid-cols-2 sm:overflow-visible lg:grid-cols-4 lg:gap-5">
        {HOME_GUIDE_CARDS.map((card) => (
          <div key={card.to} className="flex w-56 shrink-0 sm:w-auto">
            <PopularGuideCard card={card} locale={locale} />
          </div>
        ))}
      </div>
    </section>
  );
}

function Shelf({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="mt-10">
      <div className="mb-4">
        <div className="flex items-center justify-between">
          <h2 className="font-serif text-2xl font-bold">{title}</h2>
          {action}
        </div>
        <div className="mt-2 h-0.5 w-10 bg-gold" aria-hidden />
      </div>
      {children}
    </section>
  );
}

function StoryCarousel({
  stories,
  prevLabel,
  nextLabel,
}: {
  stories: Story[];
  prevLabel?: string;
  nextLabel?: string;
}) {
  const { t } = useApp();
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(false);
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{ active: boolean; moved: boolean; startX: number; scrollLeft: number }>({
    active: false,
    moved: false,
    startX: 0,
    scrollLeft: 0,
  });

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const update = () => {
      setCanPrev(el.scrollLeft > 4);
      setCanNext(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    ro?.observe(el);
    return () => {
      el.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      ro?.disconnect();
    };
  }, [stories.length]);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const state = dragRef.current;
      const el = trackRef.current;
      if (!state.active || !el) return;
      const dx = e.clientX - state.startX;
      if (Math.abs(dx) > 5) {
        state.moved = true;
        setDragging(true);
      }
      if (state.moved) {
        e.preventDefault();
        el.scrollLeft = state.scrollLeft - dx;
      }
    };
    const onUp = () => {
      if (!dragRef.current.active) return;
      dragRef.current.active = false;
      setDragging(false);
      // Defer clearing moved so click-capture can suppress accidental link nav.
      window.setTimeout(() => {
        dragRef.current.moved = false;
      }, 0);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, []);

  const scrollByDir = (dir: -1 | 1) => {
    const el = trackRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(260, Math.round(el.clientWidth * 0.85)), behavior: "smooth" });
  };

  return (
    <div className="relative">
      {canPrev && (
        <button
          type="button"
          onClick={() => scrollByDir(-1)}
          aria-label={prevLabel ?? t("home", "carouselPrev")}
          className="absolute left-2 top-1/2 z-10 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-ink/15 bg-paper/95 text-ink shadow-lift backdrop-blur transition-colors hover:border-river hover:text-river sm:flex"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden="true">
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>
      )}
      {canNext && (
        <button
          type="button"
          onClick={() => scrollByDir(1)}
          aria-label={nextLabel ?? t("home", "carouselNext")}
          className="absolute right-2 top-1/2 z-10 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-ink/15 bg-paper/95 text-ink shadow-lift backdrop-blur transition-colors hover:border-river hover:text-river sm:flex"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden="true">
            <polyline points="9 18 15 12 9 6" />
          </svg>
        </button>
      )}
      <div
        ref={trackRef}
        onMouseDown={(e) => {
          if (e.button !== 0 || !trackRef.current) return;
          dragRef.current = {
            active: true,
            moved: false,
            startX: e.clientX,
            scrollLeft: trackRef.current.scrollLeft,
          };
        }}
        onClickCapture={(e) => {
          if (dragRef.current.moved) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
        className={`shelf-scroll flex gap-4 overflow-x-auto pb-2 sm:gap-6 ${
          dragging ? "cursor-grabbing select-none" : "cursor-grab scroll-smooth"
        }`}
      >
        {stories.map((s, i) => (
          <div
            key={s.id}
            className="flex w-[calc((100%-16px)/2.15)] shrink-0 sm:w-[calc((100%-48px)/3.25)] lg:w-[calc((100%-72px)/4.25)]"
            onDragStart={(e) => e.preventDefault()}
          >
            <StoryCard story={s} compact eager={i < 4} badgeStyle="responsive" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function HomePage() {
  const { t, locale, dp, session } = useApp();
  const [keepsakeSignInPrompt, setKeepsakeSignInPrompt] = useState(false);
  const { toggle: toggleKeepsakeLike } = useKeepsakeLike(() =>
    setKeepsakeSignInPrompt(true)
  );
  const inProgress = useQuery({
    queryKey: ["inProgress"],
    queryFn: () => dp.getInProgressStories(),
    enabled: !!session,
  });
  // Featured shelf: live data only, NO baked initialData. Fetches up to 10
  // featured stories in exact admin order (no rotation), rendered in a
  // horizontal carousel (4 visible + peek of the 5th on desktop, swipe on
  // mobile).
  const featured = useQuery({ queryKey: ["stories", { featured: true, limit: 10 }], queryFn: () => dp.listFeaturedStories(10), staleTime: 0 });
  const newWriters = useQuery({ queryKey: ["stories", { shelf: "new-writers", limit: 10 }], queryFn: () => dp.listNewWriterStories(10) });
  const rising = useQuery({ queryKey: ["stories", { shelf: "rising", limit: 10, excludeFeatured: true }], queryFn: () => dp.listRisingStories({ limit: 10, excludeFeatured: true }) });
  const bn = useQuery({ queryKey: ["stories", { language: "bn", limit: 8 }], queryFn: () => dp.listStories({ language: "bn", limit: 8 }) });
  const en = useQuery({ queryKey: ["stories", { language: "en", limit: 8 }], queryFn: () => dp.listStories({ language: "en", limit: 8 }) });
  // Mixed-language wall below the language-split shelves: newest first
  // across both languages, capped so the homepage never grows forever.
  // The 12 shown rotate by day — the window starts at (day number %
  // catalogue size) and wraps — so older stories surface over time
  // instead of the same newest 12 sitting there until a new story
  // arrives. Stable within a day: no reshuffling on reload.
  // View all opens Discover with no filters, i.e. every story on the site.
  const more = useQuery({ queryKey: ["stories", { more: true, limit: 100 }], queryFn: () => dp.listStories({ limit: 100 }) });
  const moreList = more.data?.stories ?? [];
  const moreStart = moreList.length > 12 ? Math.floor(Date.now() / 86400000) % moreList.length : 0;
  const moreRotated = moreList.length > 12
    ? Array.from({ length: 12 }, (_, i) => moreList[(moreStart + i) % moreList.length])
    : moreList;
  // Start Here spotlight: dedicated full-catalogue fetch (no newest-100 cap).
  // Eligible = complete, has a cover, reads in about ten minutes (3–13 min).
  // Bangla and English interleave (Bangla first) so the mix holds; oldest
  // first within each language. Today's six are a daily window into the
  // pool, stable within a day; the window head is featured.
  const startHereQuery = useQuery({
    queryKey: ["stories", { shelf: "start-here" }],
    queryFn: () => dp.listStartHereStories(),
  });
  const startHerePool = (() => {
    const eligible = (startHereQuery.data ?? []).filter((s) => {
      if (s.status !== "complete" || !s.cover_path) return false;
      const m = readingMinutes(s.word_count ?? 0, s.language);
      return m >= 3 && m <= 13;
    });
    const byAge = (a: Story, b: Story) =>
      a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id);
    const bnPool = eligible.filter((s) => s.language === "bn").sort(byAge);
    const enPool = eligible.filter((s) => s.language !== "bn").sort(byAge);
    const mixed: Story[] = [];
    for (let i = 0; i < Math.max(bnPool.length, enPool.length); i++) {
      if (bnPool[i]) mixed.push(bnPool[i]);
      if (enPool[i]) mixed.push(enPool[i]);
    }
    return mixed;
  })();
  const startHereStart = startHerePool.length
    ? Math.floor(Date.now() / 86400000) % startHerePool.length
    : 0;
  const startHereStories = Array.from(
    { length: Math.min(6, startHerePool.length) },
    (_, i) => startHerePool[(startHereStart + i) % startHerePool.length],
  );
  const keepsakes = useQuery({ queryKey: ["public-keepsakes"], queryFn: () => dp.listPublicKeepsakes(8) });

  return (
    <Layout>
      {/* Hero */}
      <section className="relative overflow-hidden rounded-2xl bg-ink px-6 py-10 text-center text-paper sm:px-12 sm:py-12">
        <div className="pointer-events-none absolute inset-0 opacity-20" aria-hidden
          style={{ background: "radial-gradient(ellipse at 30% 20%, #C28A42 0%, transparent 55%), radial-gradient(ellipse at 75% 80%, #285C4B 0%, transparent 50%)" }} />
        <div className="relative">
          <img src="/logo-mark.png" alt="" aria-hidden className="mx-auto mb-3 block h-12 w-auto" />
          <h1 className="mx-auto max-w-2xl font-serif text-3xl font-bold leading-tight sm:text-4xl">
            {t("home", "heroTitle")}
          </h1>
          <p className="mx-auto mt-4 max-w-xl text-paper/80">{t("home", "heroSub")}</p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <ButtonLink to="/discover" size="lg" variant="gold" className="w-full sm:w-auto">{t("home", "startReading")}</ButtonLink>
            <ButtonLink to="/write" size="lg" variant="secondary" className="w-full sm:w-auto !bg-paper/10 !text-paper hover:!bg-paper/20">
              {t("home", "startWriting")}
            </ButtonLink>
          </div>
        </div>
      </section>

      <GentleReadingStreak compact />

      <HomeAnthologySection />

      {!!session && (inProgress.data?.length ?? 0) > 0 && (
        <Shelf
          title={t("home", "continueReading")}
          action={
            <Link to="/library" className="text-sm font-medium text-river hover:underline">
              {t("home", "viewAll")}
            </Link>
          }
        >
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {(inProgress.data ?? []).slice(0, 6).map(({ story, progress }) => (
              <ContinueReadingCard key={story.id} story={story} progress={progress} />
            ))}
          </div>
        </Shelf>
      )}

      {(featured.isLoading || (featured.data?.length ?? 0) > 0) && (
        <Shelf title={t("home", "featured")} action={<Link to="/discover?sort=featured" className="text-sm font-medium text-river hover:underline">{t("home", "viewAll")}</Link>}>
          {featured.isLoading ? (
            <div className="shelf-scroll flex gap-4 overflow-x-auto pb-2 sm:gap-6">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="flex w-[calc((100%-16px)/2.15)] shrink-0 sm:w-[calc((100%-48px)/3.25)] lg:w-[calc((100%-72px)/4.25)]">
                  <StoryCardSkeleton />
                </div>
              ))}
            </div>
          ) : (
            <StoryCarousel
              stories={featured.data ?? []}
              prevLabel={t("badges", "featuredPrev")}
              nextLabel={t("badges", "featuredNext")}
            />
          )}
        </Shelf>
      )}

      {!newWriters.isLoading && (newWriters.data?.length ?? 0) > 0 && (
        <Shelf title={t("home", "newWriters")}>
          <StoryCarousel stories={newWriters.data ?? []} />
        </Shelf>
      )}

      {!rising.isLoading && (rising.data?.length ?? 0) > 0 && (
        <Shelf title={t("home", "risingStories")}>
          <StoryCarousel stories={rising.data ?? []} />
        </Shelf>
      )}

      {/* Start Here spotlight — one short story featured large, daily
          rotation, the rest as small cards. It shows once the dedicated
          full-catalogue fetch lands; while loading it renders nothing. */}
      {!startHereQuery.isLoading && startHereStories.length > 0 && (
        <StartHere stories={startHereStories} />
      )}

      <HomeGuidesStrip />

      {/* Public keepsakes strip — horizontal scroll of even fixed 4:5 portrait cards. */}
      {keepsakes.isLoading ? (
        <Shelf title={t("keepsakes", "shelfTitle")} action={<Link to="/keepsakes" className="text-sm font-medium text-river hover:underline">{t("home", "viewAll")}</Link>}>
          <div className="shelf-scroll flex gap-4 overflow-x-auto pb-2 sm:gap-5">
            {[0, 1, 2, 3].map((i) => <KeepsakeStripSkeleton key={i} />)}
          </div>
        </Shelf>
      ) : !!keepsakes.data?.length && (
        <Shelf title={t("keepsakes", "shelfTitle")} action={<Link to="/keepsakes" className="text-sm font-medium text-river hover:underline">{t("home", "viewAll")}</Link>}>
          {!session && keepsakeSignInPrompt && (
            <p className="mb-3 rounded-lg bg-sage px-3 py-2 text-xs text-ink-soft">
              {t("keepsakes", "signInToLike")}{" "}
              <Link to="/login?next=/" className="font-semibold text-river underline">
                {t("nav", "signIn")}
              </Link>
            </p>
          )}
          <div className="shelf-scroll flex gap-4 overflow-x-auto pb-2 sm:gap-5">
            {keepsakes.data.slice(0, 8).map((k) => {
              const attr = keepsakeAttribution(
                {
                  title: k.source_title,
                  author: { display_name: k.source_author_name },
                  original_author: k.source_original_author,
                  translator_name: k.source_translator_name,
                  adapter_name: k.source_adapter_name,
                },
                locale
              );
              return (
                <Link
                  key={k.id}
                  to={`/k/${k.slug}`}
                  className="block w-[220px] shrink-0 focus-visible:rounded-2xl sm:w-[240px] lg:w-[256px]"
                >
                  <KeepsakeCard
                    excerpt={k.excerpt}
                    template={k.template}
                    bgStyle={k.bg_style ?? "cover"}
                    title={attr.title}
                    author={attr.author}
                    echo={k.echo}
                    coverPath={k.source_cover_path}
                    keeperName={k.keeper_name}
                    keeperLabel={t("keepsakes", "keptBy")}
                    likeCount={k.like_count}
                    likedByMe={k.liked_by_me}
                    likeLabel={k.liked_by_me ? t("keepsakes", "unlike") : t("keepsakes", "like")}
                    onToggleLike={() => toggleKeepsakeLike(k.id)}
                    locale={locale}
                  />
                </Link>
              );
            })}
          </div>
        </Shelf>
      )}

      <Shelf title={t("home", "recentBn")} action={<Link to="/discover?language=bn" className="text-sm font-medium text-river hover:underline">{t("home", "viewAll")}</Link>}>
        {bn.isLoading ? (
          <div className="shelf-scroll flex gap-4 overflow-x-auto pb-2 sm:grid sm:grid-cols-4 sm:overflow-visible lg:gap-6">
            {[0, 1, 2, 3].map((i) => <div key={i} className="flex w-36 shrink-0 sm:w-auto"><StoryCardSkeleton /></div>)}
          </div>
        ) : bn.data?.stories.length ? (
          <div className="shelf-scroll flex gap-4 overflow-x-auto pb-2 sm:grid sm:grid-cols-4 sm:overflow-visible lg:gap-6">
            {bn.data.stories.map((s) => (
              <div key={s.id} className="flex w-36 shrink-0 sm:w-auto"><StoryCard story={s} compact badgeStyle="responsive" /></div>
            ))}
          </div>
        ) : <EmptyState title={t("discover", "noResults")} />}
      </Shelf>

      <Shelf title={t("home", "recentEn")} action={<Link to="/discover?language=en" className="text-sm font-medium text-river hover:underline">{t("home", "viewAll")}</Link>}>
        {en.isLoading ? (
          <div className="shelf-scroll flex gap-4 overflow-x-auto pb-2 sm:grid sm:grid-cols-4 sm:overflow-visible lg:gap-6">
            {[0, 1, 2, 3].map((i) => <div key={i} className="flex w-36 shrink-0 sm:w-auto"><StoryCardSkeleton /></div>)}
          </div>
        ) : en.data?.stories.length ? (
          <div className="shelf-scroll flex gap-4 overflow-x-auto pb-2 sm:grid sm:grid-cols-4 sm:overflow-visible lg:gap-6">
            {en.data.stories.map((s) => (
              <div key={s.id} className="flex w-36 shrink-0 sm:w-auto"><StoryCard story={s} compact badgeStyle="responsive" /></div>
            ))}
          </div>
        ) : <EmptyState title={t("discover", "noResults")} />}
      </Shelf>

      <Shelf title={t("home", "moreStories")} action={<Link to="/discover" className="text-sm font-medium text-river hover:underline">{t("home", "viewAll")}</Link>}>
        {more.isLoading ? (
          <div className="shelf-scroll flex gap-4 overflow-x-auto pb-2 sm:grid sm:grid-cols-4 sm:overflow-visible lg:gap-6">
            {[0, 1, 2, 3].map((i) => <div key={i} className="flex w-36 shrink-0 sm:w-auto"><StoryCardSkeleton /></div>)}
          </div>
        ) : moreRotated.length ? (
          <div className="shelf-scroll flex gap-4 overflow-x-auto pb-2 sm:grid sm:grid-cols-4 sm:overflow-visible lg:gap-6">
            {moreRotated.map((s) => (
              <div key={s.id} className="flex w-36 shrink-0 sm:w-auto"><StoryCard story={s} compact badgeStyle="responsive" /></div>
            ))}
          </div>
        ) : <EmptyState title={t("discover", "noResults")} />}
      </Shelf>
    </Layout>
  );
}

const GENRE_FALLBACK = ["general"];

/* Discover shelves v1: motifs are small inline SVGs (no new assets).
   Each shelf's identity is its accent color + motif + tagline; the
   books themselves are never recolored. */
function StarIcon() {
  return (
    <svg className="h-6 w-6" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26" />
    </svg>
  );
}
function SparkIcon() {
  return (
    <svg className="h-6 w-6" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M12 2l2.4 7.2L22 12l-7.6 2.8L12 22l-2.4-7.2L2 12l7.6-2.8z" />
    </svg>
  );
}
function CheckSealIcon() {
  return (
    <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="12" cy="12" r="10" />
      <polyline points="8.5 12.5 11 15 15.5 9.5" />
    </svg>
  );
}
function PenIcon() {
  return (
    <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
      <path d="M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4Z" />
    </svg>
  );
}
function BoltIcon() {
  return (
    <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <polygon points="13 2 3 14 12 14 11 22 21 10 12 10" />
    </svg>
  );
}
function BookIcon() {
  return (
    <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
      <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
    </svg>
  );
}
function NewWriterIcon() {
  return (
    <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <line x1="19" y1="8" x2="19" y2="14" />
      <line x1="22" y1="11" x2="16" y2="11" />
    </svg>
  );
}
function ShelfViewAll({ to, label, accent }: { to: string; label: string; accent: string }) {
  return (
    <Link
      to={to}
      onClick={() => document.getElementById("all-stories")?.scrollIntoView({ behavior: "smooth" })}
      className="shrink-0 text-sm font-medium hover:underline"
      style={{ color: accent }}
    >
      {label}
    </Link>
  );
}

/* Full-environment panel template (Horror first, Mystery second): a dark
   panel whose background art changes with the active tag, rows with no
   card background so the art shows through, bright text + shadow for
   readability. Rows sit in a 2-column grid on desktop so no card
   stretches the full panel width; phones get a swipe strip of pages. */
function PanelRow({ story, onHover, active }: { story: Story; onHover?: () => void; active?: boolean }) {
  const { t } = useApp();
  return (
    <Link
      to={storyPath(story)}
      onMouseEnter={onHover}
      onFocus={onHover}
      className={`group flex h-full min-w-0 gap-3 p-2.5 sm:p-3${active ? " lg:rounded-xl lg:ring-1 lg:ring-inset lg:ring-gold/70" : ""}`}
    >
      <Cover story={story} className="h-24 w-16 shrink-0 rounded-lg sm:h-28 sm:w-20" thumb small />
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-1">
        {story.status === "ongoing" && (
          <p className="text-xs font-bold uppercase tracking-wide" style={{ color: "#F0A35A", textShadow: "0 1px 6px rgba(0,0,0,0.8)" }}>
            {t("discover", "newChapters")}
          </p>
        )}
        <h3 className="font-serif font-semibold clamp-2 text-base sm:text-lg text-white" style={{ textShadow: "0 1px 6px rgba(0,0,0,0.8)" }}>
          {story.title}
        </h3>
        <p className="truncate text-sm" style={{ color: "#EDE6DA", textShadow: "0 1px 6px rgba(0,0,0,0.8)" }}>
          {t("story", "by")} {story.original_author ?? story.author?.display_name}
        </p>
        <p className="hidden sm:block lg:hidden"><span className="text-sm clamp-2" style={{ color: "#EDE6DA", textShadow: "0 1px 6px rgba(0,0,0,0.8)" }}>{story.summary}</span></p>
      </div>
    </Link>
  );
}

// Panel art registry: major tag + sub-category worlds. The tag ROW is data-driven:
// the major tag always shows; a sub tag shows only when some story carries it.
const HORROR_ARTS: Record<string, string> = {
  all: "/horror-panel-bg.jpg",
  psychological: "/horror-panel-bg-psychological.jpg",
  gothic: "/horror-panel-bg-gothic.jpg",
};
const HORROR_SUB_ORDER = ["psychological", "gothic"];

// Panel art registry: major tag + sub-category worlds. The tag ROW is data-driven:
// the major tag always shows; a sub tag shows only when some story carries it.
const MYSTERY_ARTS: Record<string, string> = {
  all: "/mystery-panel-bg.jpg",
  detective: "/mystery-panel-bg-detective.jpg",
  supernatural: "/mystery-panel-bg-supernatural.jpg",
};
const MYSTERY_SUB_ORDER = ["detective", "supernatural"];

// Panel art registry: major tag + sub-category worlds. The tag ROW is data-driven:
// the major tag always shows; a sub tag shows only when some story carries it.
// Sub tags stay inside the major genre's own group (Fantasy: epic, urban, dark).
const FANTASY_ARTS: Record<string, string> = {
  all: "/fantasy-panel-bg.jpg",
  epic: "/fantasy-panel-bg-epic.jpg",
  urban: "/fantasy-panel-bg-urban.jpg",
  dark: "/fantasy-panel-bg-dark.jpg",
};
const FANTASY_SUB_ORDER = ["epic", "urban", "dark"];

function GenrePanel({ stories, genre, arts, subOrder, baseRgb }: { stories: Story[]; genre: string; arts: Record<string, string>; subOrder: string[]; baseRgb: string }) {
  const { t, locale } = useApp();
  const [activeTag, setActiveTag] = useState("all");
  const [hoverId, setHoverId] = useState<string | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  // Tag paging: a swipe past the strip's edge carries into the next /
  // previous tag and selects it (same in both directions). When paging
  // back, the strip lands on the previous tag's LAST page.
  const navBackRef = useRef(false);
  const swipeRef = useRef<{ x: number; y: number; scroll: number; tag: string } | null>(null);
  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    if (navBackRef.current) {
      navBackRef.current = false;
      el.scrollTo({ left: el.scrollWidth });
    } else {
      el.scrollTo({ left: 0 });
    }
  }, [activeTag]);
  const subIds = [...new Set(stories.flatMap((st) => (st.subcategories ?? []).map((s) => s.toLowerCase())))];
  const tagIds = ["all", ...subOrder.filter((id) => subIds.includes(id))];
  const tagLabel = (id: string) => id === "all" ? `#${genreLabel(genre, locale)}` : `#${subLabel(id, locale)}`;
  const tagArt = (id: string) => arts[id] ?? arts.all;
  // NOTE: no onScroll auto-advance — a fling that merely passes through
  // the end must not skip a page and jump tags. Tag paging happens only
  // on a deliberate edge swipe (see below).
  // Edge swipes: only when the gesture STARTED at an edge (already on
  // the first page swiping back, or on the last page swiping forward),
  // so an ordinary page-to-page swipe never changes tag. A single-page
  // strip has no scroll, so every swipe there counts as an edge swipe.
  // If the scroll handler already advanced mid-gesture, the tag no
  // longer matches the gesture's start tag and this does nothing.
  const handleStripTouchStart = (e: React.TouchEvent) => {
    const touch = e.touches[0];
    const el = trackRef.current;
    swipeRef.current = { x: touch.clientX, y: touch.clientY, scroll: el ? el.scrollLeft : 0, tag: activeTag };
  };
  const handleStripTouchEnd = (e: React.TouchEvent) => {
    const start = swipeRef.current;
    swipeRef.current = null;
    if (!start) return;
    if (start.tag !== activeTag) return;
    const touch = e.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dx) < 50 || Math.abs(dx) <= Math.abs(dy)) return;
    const el = trackRef.current;
    if (!el) return;
    const scrollable = el.scrollWidth > el.clientWidth + 8;
    const idx = tagIds.indexOf(activeTag);
    if (dx < 0 && (!scrollable || start.scroll + el.clientWidth >= el.scrollWidth - 8)) {
      setActiveTag(tagIds[(idx + 1) % tagIds.length]);
    } else if (dx > 0 && (!scrollable || start.scroll <= 8)) {
      navBackRef.current = true;
      setActiveTag(tagIds[(idx - 1 + tagIds.length) % tagIds.length]);
    }
  };
  const visible = activeTag === "all" ? stories : stories.filter((st) => (st.subcategories ?? []).map((s) => s.toLowerCase()).includes(activeTag));
  const pages: Story[][] = [];
  for (let i = 0; i < visible.length; i += 3) pages.push(visible.slice(i, i + 3));
  // Desktop paging (mobile keeps its swipe strip untouched): the desktop grid
  // used to show every story at once, so there was no way to reach a second
  // page. Desktop pages hold 4 (a full 2x2 grid); controls render only when
  // there is more than one page, and only on lg screens.
  const [deskPage, setDeskPage] = useState(0);
  useEffect(() => { setDeskPage(0); }, [activeTag]);
  const DESK_PER_PAGE = 4;
  const deskPageCount = Math.max(1, Math.ceil(visible.length / DESK_PER_PAGE));
  const safeDeskPage = Math.min(deskPage, deskPageCount - 1);
  const deskStories = visible.slice(safeDeskPage * DESK_PER_PAGE, safeDeskPage * DESK_PER_PAGE + DESK_PER_PAGE);
  const detail = deskStories.find((st) => st.id === hoverId) ?? deskStories[0];
  const detailMinutes = detail ? readingMinutes(detail.word_count ?? 0, detail.language) : 0;
  const newCount = visible.filter((st) => {
    const d = st.published_at ? new Date(st.published_at).getTime() : NaN;
    return !Number.isNaN(d) && Date.now() - d < 30 * 24 * 3600 * 1000;
  }).length;
  return (
    <section className="mt-12 border-t border-ink/10 pt-10">
      <div className="relative mx-auto w-full max-w-2xl overflow-hidden rounded-[2rem] border border-white/20 shadow-lift lg:max-w-6xl" style={{ backgroundColor: `rgb(${baseRgb})` }}>
        {tagIds.map((id) => (
          <div key={id} className="pointer-events-none absolute inset-0 transition-opacity duration-500" aria-hidden style={{ backgroundImage: "url(" + tagArt(id) + ")", backgroundSize: "cover", backgroundPosition: "center 20%", opacity: activeTag === id ? 1 : 0 }} />
        ))}
        <div className="pointer-events-none absolute inset-0" aria-hidden style={{ background: `linear-gradient(to bottom, rgba(${baseRgb},0.60) 0%, rgba(${baseRgb},0.78) 50%, rgba(${baseRgb},0.92) 100%)` }} />
        <div className="relative mx-auto w-full px-4 py-4 sm:px-6 sm:py-6 lg:max-w-6xl">
          <h2 className="sr-only">{genreLabel(genre, locale)}</h2>
          <div className="lg:flex lg:items-start lg:gap-8">
            {detail && (
              <div className="hidden lg:sticky lg:top-24 lg:block lg:w-[300px] lg:shrink-0 lg:self-start xl:w-[340px]">
                <div className="rounded-2xl border border-white/10 bg-black/35 p-5 backdrop-blur-sm">
                  <div className="flex gap-4">
                    <Cover story={detail} className="h-44 w-32 shrink-0 rounded-lg" thumb small />
                    {/* line-clamp-6 keeps the summary shorter than the 176px cover, so
                        the cover row — and therefore the whole detail card — is the
                        same height no matter which story is hovered. */}
                    <p className="min-w-0 flex-1 text-sm leading-relaxed line-clamp-6" style={{ color: "#EDE6DA", textShadow: "0 1px 6px rgba(0,0,0,0.8)" }}>{detail.summary}</p>
                  </div>
                  {/* Title always occupies two lines' height and meta always two, so
                      hovering a short-titled story never shrinks the card. */}
                  <h3 className="mt-4 font-serif text-xl font-bold leading-snug text-white clamp-2 min-h-[55px]" style={{ textShadow: "0 1px 6px rgba(0,0,0,0.8)" }}>{detail.title}</h3>
                  <p className="mt-1 truncate text-sm" style={{ color: "#EDE6DA", textShadow: "0 1px 6px rgba(0,0,0,0.8)" }}>
                    {t("story", "by")} {detail.original_author ?? detail.author?.display_name}
                  </p>
                  <p className="mt-3 text-xs line-clamp-2 min-h-[32px]" style={{ color: "#D8CFC4", textShadow: "0 1px 6px rgba(0,0,0,0.8)" }}>
                    {detail.chapter_count ?? 0}{" "}
                    {(detail.chapter_count ?? 0) === 1 ? t("story", "chapterSingular") : t("story", "chapters")}
                    {detailMinutes > 0 ? ` · ~${detailMinutes} ${t("story", "minRead")}` : ""}
                    {` · ${detail.status === "ongoing" ? t("story", "ongoing") : t("story", "complete")}`}
                    {` · ${detail.language === "bn" ? t("discover", "bangla") : t("discover", "english")}`}
                    {detail.published_at ? ` · ${timeAgo(detail.published_at, locale)}` : ""}
                  </p>
                  <ButtonLink to={storyPath(detail)} variant="gold" className="mt-4 w-full">
                    {t("story", "startReading")}
                  </ButtonLink>
                </div>
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="no-scrollbar flex flex-nowrap gap-x-3 overflow-x-auto text-lg font-bold sm:text-xl">
                {tagIds.map((id) => (
                  <button key={id} type="button" className="shrink-0" onClick={() => setActiveTag(id)} aria-pressed={activeTag === id} style={{ color: activeTag === id ? "#F2EDE4" : "#9A8F86" }}>{tagLabel(id)}</button>
                ))}
              </p>
              {newCount > 0 && (
                <p className="mt-2 text-sm font-bold" style={{ color: "#F0A35A" }}>
                  +{newCount} {t("discover", "newLabel")}
                </p>
              )}
              {visible.length === 0 ? (
                <p className="mt-4 text-sm" style={{ color: "#D8CFC4" }}>{t("discover", "noResults")}</p>
              ) : (
                <>
                  {/* items-start: without it the flex track stretches every page to the
                      tallest page's height, and the grid then stretches a short last
                      page's rows so their vertically-centred text floats mid-row. */}
                  <div ref={trackRef} onTouchStart={handleStripTouchStart} onTouchEnd={handleStripTouchEnd} className="no-scrollbar mt-4 flex snap-x snap-mandatory items-start gap-4 overflow-x-auto pb-2 lg:hidden">
                    {pages.map((page, pi) => (
                      <div key={pi} className="grid w-full shrink-0 snap-start grid-cols-1 gap-3 sm:gap-4 md:grid-cols-2">
                        {page.map((st) => <PanelRow key={st.id} story={st} onHover={() => setHoverId(st.id)} active={detail?.id === st.id} />)}
                      </div>
                    ))}
                  </div>
                  {deskPageCount > 1 && (
                    <div className="mt-4 hidden items-center justify-end gap-2 lg:flex">
                      <span className="text-sm font-medium" style={{ color: "#EDE6DA" }}>
                        {safeDeskPage + 1} / {deskPageCount}
                      </span>
                      <button type="button" aria-label={t("discover", "prevPage")} disabled={safeDeskPage === 0} onClick={() => setDeskPage(safeDeskPage - 1)} className="flex h-8 w-8 items-center justify-center rounded-full border border-white/25 text-lg leading-none text-white disabled:opacity-40">‹</button>
                      <button type="button" aria-label={t("discover", "nextPage")} disabled={safeDeskPage === deskPageCount - 1} onClick={() => setDeskPage(safeDeskPage + 1)} className="flex h-8 w-8 items-center justify-center rounded-full border border-white/25 text-lg leading-none text-white disabled:opacity-40">›</button>
                    </div>
                  )}
                  <div className="mt-4 hidden gap-x-6 gap-y-4 lg:grid lg:grid-cols-2">
                    {deskStories.map((st) => <PanelRow key={st.id} story={st} onHover={() => setHoverId(st.id)} active={detail?.id === st.id} />)}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/* Phase 2 filter portal: one button, many options, floating above the
   page (never an in-flow section pushing content down). Each dimension
   is a single pick (All clears it); genre picks either a major or one
   sub — a sub pick clears the major and vice versa, so a pick never
   dead-ends. Empty majors/subs stay hidden (reader panel only); a picked
   value always stays visible so it can be cleared. Sort lives here too,
   not as a separate dropdown. Rendered through a body portal so no
   ancestor transform or clipping can trap it. */
function Pick({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`rounded-full border px-3 py-1.5 text-sm font-medium transition-colors ${active ? "border-river bg-river text-paper" : "border-ink/20 bg-white hover:border-river"}`}
    >
      {children}
    </button>
  );
}

/* Phase 2 v3: sub-categories are multi-select — each #tag toggles on
   and off, and the list shows stories carrying ANY selected tag. A tag
   pick clears the major; a major pick clears all tags. Every other pill
   also toggles: tapping an active pick unselects it. */
function FilterDialog({ language, genre, selectedSubs, status, time, sort, genresInUse, subsInUse, set, toggleSub, onClose }: {
  language: string;
  genre: string;
  selectedSubs: string[];
  status: string;
  time: string;
  sort: string;
  genresInUse: string[];
  subsInUse: string[];
  set: (patch: Record<string, string>) => void;
  toggleSub: (id: string) => void;
  onClose: () => void;
}) {
  const { t, locale } = useApp();
  const [expanded, setExpanded] = useState<string | null>(() => {
    const found = SUBCATEGORIES.find((s) => selectedSubs.includes(s.id));
    return found ? found.group : null;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);
  const clearAll = () => set({ language: "", genre: "", sub: "", status: "", time: "", new: "", sort: "" });
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center p-4 sm:items-center">
      <button type="button" aria-label={t("discover", "close")} onClick={onClose} className="absolute inset-0 bg-black/50" />
      <div role="dialog" aria-modal="true" aria-label={t("discover", "filter")} className="relative max-h-[85vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-paper p-5 shadow-lift sm:p-6">
        <div className="flex items-center justify-between gap-3 border-b border-ink/10 pb-4">
          <h3 className="font-serif text-xl font-bold">{t("discover", "filter")}</h3>
          <button type="button" onClick={onClose} aria-label={t("discover", "close")} className="text-2xl leading-none text-ink-soft hover:text-ink">×</button>
        </div>
        <div className="mt-5 grid gap-x-6 gap-y-6 sm:grid-cols-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">{t("discover", "language")}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Pick active={!language} onClick={() => set({ language: "" })}>{t("discover", "allLanguages")}</Pick>
              <Pick active={language === "bn"} onClick={() => set({ language: language === "bn" ? "" : "bn" })}>{t("discover", "bangla")}</Pick>
              <Pick active={language === "en"} onClick={() => set({ language: language === "en" ? "" : "en" })}>{t("discover", "english")}</Pick>
            </div>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">{t("discover", "statusLabel")}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Pick active={!status} onClick={() => set({ status: "" })}>{t("discover", "allOption")}</Pick>
              <Pick active={status === "ongoing"} onClick={() => set({ status: status === "ongoing" ? "" : "ongoing" })}>{t("story", "ongoing")}</Pick>
              <Pick active={status === "complete"} onClick={() => set({ status: status === "complete" ? "" : "complete" })}>{t("story", "complete")}</Pick>
            </div>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">{t("discover", "readingTime")}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Pick active={!time} onClick={() => set({ time: "" })}>{t("discover", "allOption")}</Pick>
              <Pick active={time === "under15"} onClick={() => set({ time: time === "under15" ? "" : "under15" })}>{t("discover", "timeUnder15")}</Pick>
              <Pick active={time === "15to45"} onClick={() => set({ time: time === "15to45" ? "" : "15to45" })}>{t("discover", "time15to45")}</Pick>
              <Pick active={time === "over45"} onClick={() => set({ time: time === "over45" ? "" : "over45" })}>{t("discover", "timeOver45")}</Pick>
            </div>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">{t("discover", "sort")}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Pick active={sort === "newest"} onClick={() => set({ sort: sort === "newest" ? "" : "newest" })}>{t("discover", "newest")}</Pick>
              <Pick active={sort === "featured"} onClick={() => set({ sort: sort === "featured" ? "" : "featured" })}>{t("discover", "featured")}</Pick>
            </div>
          </div>
          <div className="rounded-2xl border border-ink/10 bg-white/60 p-4 sm:col-span-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">{t("discover", "genre")}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Pick active={!genre && selectedSubs.length === 0} onClick={() => set({ genre: "", sub: "" })}>{t("discover", "allGenres")}</Pick>
            </div>
            <div className="mt-3 flex flex-col gap-3">
              {GENRES.map((g) => {
                const subs = SUBCATEGORIES.filter((s) => s.group === g.value);
                const groupSubsInUse = subs.filter((s) => subsInUse.includes(s.id));
                const groupVisible = genresInUse.includes(g.value) || groupSubsInUse.length > 0 || genre === g.value || subs.some((s) => selectedSubs.includes(s.id));
                if (!groupVisible) return null;
                const visibleSubs = subs.filter((s) => subsInUse.includes(s.id) || selectedSubs.includes(s.id));
                const isOpen = expanded === g.value;
                return (
                  <div key={g.value}>
                    <div className="flex flex-wrap items-center gap-2">
                      {genresInUse.includes(g.value) || genre === g.value ? (
                        <Pick active={genre === g.value} onClick={() => set({ genre: genre === g.value ? "" : g.value, sub: "" })}>{genreLabel(g.value, locale)}</Pick>
                      ) : (
                        <span className="text-sm font-medium">{genreLabel(g.value, locale)}</span>
                      )}
                      {visibleSubs.length > 0 && (
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          onClick={() => setExpanded(isOpen ? null : g.value)}
                          className="flex h-7 w-7 items-center justify-center rounded-full border border-ink/20 text-xs text-ink-soft hover:border-river hover:text-river"
                        >
                          {isOpen ? "▴" : "▾"}
                        </button>
                      )}
                    </div>
                    {isOpen && (
                      <div className="mt-2 flex flex-wrap gap-2 pl-4">
                        {visibleSubs.map((s) => (
                          <Pick key={s.id} active={selectedSubs.includes(s.id)} onClick={() => toggleSub(s.id)}>#{subLabel(s.id, locale)}</Pick>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-ink/10 pt-5">
          <Button variant="secondary" onClick={clearAll}>{t("discover", "clearFilters")}</Button>
          <Button onClick={onClose}>{t("discover", "filterDone")}</Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function DiscoverPage() {
  // Canonical only: title/description stay on the shell fallbacks, so the
  // only change is /discover as its own canonical (it inherited home's).
  // Filtered views canonicalize to the clean base URL, by design.
  usePageMeta({ title: "Discover stories | GolpoNeer", description: "Browse Bangla and English stories — new arrivals, featured picks, horror, mystery, fantasy, complete novels and quick reads.", path: "/discover" });
  const { t, dp } = useApp();
  const [params, setParams] = useSearchParams();
  const language = (params.get("language") || "") as StoryLanguage | "";
  const genre = params.get("genre") || "";
  const subs = params.getAll("sub");
  const status = params.get("status") || "";
  const time = params.get("time") || "";
  const newOnly = params.get("new") === "1";
  const sort = (params.get("sort") || "newest") as "newest" | "popular" | "most_viewed" | "featured";
  const q = params.get("q") || "";
  const tag = params.get("tag") || "";
  const [filterOpen, setFilterOpen] = useState(false);

  const genresQuery = useQuery({ queryKey: ["genres"], queryFn: () => dp.listGenres() });
  const genresInUse = genresQuery.data?.length ? genresQuery.data : GENRE_FALLBACK;
  const subsQuery = useQuery({ queryKey: ["subcategories-in-use"], queryFn: () => dp.listSubcategoriesInUse() });
  const subsInUse = subsQuery.data ?? [];

  const filters = {
    language: (language || undefined) as StoryLanguage | undefined,
    genre: genre || undefined,
    subcategories: subs.length ? subs : undefined,
    status: (status || undefined) as "ongoing" | "complete" | undefined,
    time: (time || undefined) as "under15" | "15to45" | "over45" | undefined,
    newOnly: newOnly || undefined,
    q: q || undefined,
    tag: tag || undefined,
    sort,
  };
  const activeFilterCount = [language, genre || subs.length, status, time, newOnly].filter(Boolean).length;
  // Phase 2 rework: any active filter hides the shelves, so the page
  // shows only the filtered results. Featured sort hides them too: its
  // list is a subset (the picks only), not the whole library — while
  // Newest sort shows everything, so the shelves stay for it.
  const hasActiveFilter = Boolean(language || genre || subs.length || status || time || tag || newOnly);
  const { data, isLoading, hasNextPage, isFetchingNextPage, fetchNextPage } = useStoryPages(filters);
  const stories = data?.pages.flatMap((p) => p.stories) ?? [];
  const total = data?.pages[0]?.total ?? 0;

  const set = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next);
  };

  // Multi-tag toggle: tapping a selected tag removes just that one;
  // tapping an unselected tag adds it (and clears the major).
  const toggleSub = (id: string) => {
    const next = new URLSearchParams(params);
    const current = next.getAll("sub");
    next.delete("sub");
    const kept = current.filter((v) => v !== id);
    if (kept.length === current.length) kept.push(id);
    kept.forEach((v) => next.append("sub", v));
    next.delete("genre");
    setParams(next);
  };

  // Discover shelves: each shelf queries its own matching pool directly
  // from the provider/DB so older matching stories never fall off a
  // newest-50 all-stories fetch. Every shelf preserves its display cap of 8
  // and hides when empty.
  const shelvesEnabled = !hasActiveFilter && sort !== "featured";
  const featuredQuery = useQuery({ queryKey: ["stories", { featured: true, limit: 8 }], queryFn: () => dp.listFeaturedStories(8), enabled: shelvesEnabled });
  const newWritersQuery = useQuery({ queryKey: ["stories", { shelf: "new-writers", limit: 10 }], queryFn: () => dp.listNewWriterStories(10), enabled: shelvesEnabled });
  const newestQuery = useQuery({ queryKey: ["stories", { shelf: "newest", limit: 8 }], queryFn: () => dp.listStories({ limit: 8 }), enabled: shelvesEnabled });
  const completeQuery = useQuery({ queryKey: ["stories", { shelf: "complete", status: "complete", limit: 8 }], queryFn: () => dp.listStories({ status: "complete", limit: 8 }), enabled: shelvesEnabled });
  const ongoingQuery = useQuery({ queryKey: ["stories", { shelf: "ongoing", status: "ongoing", limit: 8 }], queryFn: () => dp.listStories({ status: "ongoing", limit: 8 }), enabled: shelvesEnabled });
  const quickQuery = useQuery({ queryKey: ["stories", { shelf: "quick", time: "under15", limit: 8 }], queryFn: () => dp.listStories({ time: "under15", limit: 8 }), enabled: shelvesEnabled });
  const classicsQuery = useQuery({ queryKey: ["stories", { shelf: "classics", language: "bn", pdVerified: true, limit: 8 }], queryFn: () => dp.listStories({ language: "bn", pdVerified: true, limit: 8 }), enabled: shelvesEnabled });
  const horrorQuery = useQuery({ queryKey: ["stories", { shelf: "horror", genre: "হরর", limit: 8 }], queryFn: () => dp.listStories({ genre: "হরর", limit: 8 }), enabled: shelvesEnabled });
  const mysteryQuery = useQuery({ queryKey: ["stories", { shelf: "mystery", genre: "রহস্য", limit: 8 }], queryFn: () => dp.listStories({ genre: "রহস্য", limit: 8 }), enabled: shelvesEnabled });
  const fantasyQuery = useQuery({ queryKey: ["stories", { shelf: "fantasy", genre: "ফ্যান্টাসি", limit: 8 }], queryFn: () => dp.listStories({ genre: "ফ্যান্টাসি", limit: 8 }), enabled: shelvesEnabled });
  const curatedQuery = useQuery({ queryKey: ["curated-shelves"], queryFn: () => dp.listCuratedShelves(), enabled: shelvesEnabled });

  const featured = featuredQuery.data ?? [];
  const newWriters = newWritersQuery.data ?? [];
  const curated = curatedQuery.data ?? [];
  const newest = newestQuery.data?.stories ?? [];
  const complete = completeQuery.data?.stories ?? [];
  const ongoing = ongoingQuery.data?.stories ?? [];
  const quick = quickQuery.data?.stories ?? [];
  const classics = classicsQuery.data?.stories ?? [];
  const horror = horrorQuery.data?.stories ?? [];
  const mystery = mysteryQuery.data?.stories ?? [];
  const fantasy = fantasyQuery.data?.stories ?? [];
  const shelvesLoading =
    featuredQuery.isLoading ||
    newWritersQuery.isLoading ||
    newestQuery.isLoading ||
    completeQuery.isLoading ||
    ongoingQuery.isLoading ||
    quickQuery.isLoading ||
    classicsQuery.isLoading ||
    horrorQuery.isLoading ||
    mysteryQuery.isLoading ||
    fantasyQuery.isLoading ||
    curatedQuery.isLoading;

  return (
    <Layout>
      {/* Vault entrance — hidden on phones (it ate ~170px before any
          shelf); the title stays as a screen-reader-only heading so the
          page keeps its outline. */}
      <h1 className="sr-only sm:hidden">{t("discover", "title")}</h1>
      <section className="relative mt-6 hidden overflow-hidden rounded-2xl bg-ink px-6 py-6 text-center text-paper sm:block sm:py-10">
        <div
          className="pointer-events-none absolute inset-0 opacity-20"
          aria-hidden
          style={{ background: "radial-gradient(ellipse at 30% 20%, #C28A42 0%, transparent 55%), radial-gradient(ellipse at 75% 80%, #285C4B 0%, transparent 50%)" }}
        />
        <div className="relative">
          <h1 className="font-serif text-3xl font-bold sm:text-4xl">{t("discover", "title")}</h1>
          <p className="mx-auto mt-3 max-w-xl text-paper/80">{t("discover", "vaultTagline")}</p>
        </div>
      </section>

      {/* Filter row stays at the top, above the shelves, so nobody has
          to scroll down to find it. */}
      <div className="mt-6 flex flex-wrap items-center gap-2 sm:gap-3">
        <button
          type="button"
          aria-expanded={filterOpen}
          onClick={() => setFilterOpen((v) => !v)}
          className="rounded-lg border border-ink/15 bg-white px-3 py-2 text-sm font-medium hover:border-river"
        >
          {t("discover", "filter")}{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
        </button>
        {(activeFilterCount > 0 || sort !== "newest") && (
          <button
            type="button"
            onClick={() => set({ language: "", genre: "", sub: "", status: "", time: "", new: "", sort: "" })}
            className="text-sm font-medium text-river hover:underline"
          >
            {t("discover", "clearFilters")}
          </button>
        )}
      </div>
      {filterOpen && (
        <FilterDialog
          language={language}
          genre={genre}
          selectedSubs={subs}
          status={status}
          time={time}
          sort={sort}
          genresInUse={genresInUse}
          subsInUse={subsInUse}
          set={set}
          toggleSub={toggleSub}
          onClose={() => setFilterOpen(false)}
        />
      )}

      {/* Shelves — View all exists only where the list has a matching
          filter. Phase 2 added status + reading-time filters, so
          Complete, Ongoing, and Quick gained View all; Classics still
          has none (no classics filter exists). Shelves hide entirely
          while any filter is active (Phase 2 rework). */}
      {!hasActiveFilter && sort !== "featured" && (shelvesLoading ? (
        <>
          {/* Skeleton stack in the real shelf order — New, Featured,
              then one panel. Deeper shelves land below the fold as
              their data arrives, so the stack stops here rather than
              rendering sections that may vanish on load. */}
          <section className="mt-8 border-t border-ink/10 pt-6 sm:mt-12 sm:pt-10">
            <ShelfHeadSkeleton />
            <div className="shelf-scroll flex gap-4 overflow-x-auto pb-2 sm:grid sm:grid-cols-4 sm:overflow-visible lg:gap-6">
              {[0, 1, 2, 3].map((i) => <div key={i} className="flex w-36 shrink-0 sm:w-auto"><StoryCardSkeleton /></div>)}
            </div>
          </section>
          <section className="mt-12 border-t border-ink/10 pt-10">
            <ShelfHeadSkeleton />
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 sm:gap-6">
              {[0, 1, 2, 3].map((i) => <StoryCardSkeleton key={i} />)}
            </div>
          </section>
          <PanelSkeleton />
        </>
      ) : (
        <>
          {newest.length > 0 && (
            <section className="mt-8 border-t border-ink/10 pt-6 sm:mt-12 sm:pt-10">
              <ShelfHead icon={<SparkIcon />} name={t("discover", "shelfNew")} tagline={t("discover", "tagNew")} accent="#285C4B" action={<ShelfViewAll to="/discover?new=1" label={t("home", "viewAll")} accent="#285C4B" />} />
              <ShelfRow stories={newest} />
            </section>
          )}
          {featured.length > 0 && (
            <section className="mt-12 border-t border-ink/10 pt-10">
              <ShelfHead icon={<StarIcon />} name={t("discover", "featured")} tagline={t("discover", "tagFeatured")} accent="#C28A42" action={<ShelfViewAll to="/discover?sort=featured" label={t("home", "viewAll")} accent="#C28A42" />} />
              <ShelfRow stories={featured} />
            </section>
          )}
          <DiscoverAnthologySection />
          {newWriters.length > 0 && (
            <section className="mt-12 border-t border-ink/10 pt-10">
              <ShelfHead icon={<NewWriterIcon />} name={t("home", "newWriters")} tagline={t("discover", "tagNewWriters")} accent="#285C4B" />
              <ShelfRow stories={newWriters} />
            </section>
          )}
          <DiscoverLeaderboardSection />
          {horror.length > 0 && <GenrePanel stories={horror} genre="হরর" arts={HORROR_ARTS} subOrder={HORROR_SUB_ORDER} baseRgb="16,13,11" />}
          {complete.length > 0 && (
            <section className="mt-12 border-t border-ink/10 pt-10">
              <ShelfHead icon={<CheckSealIcon />} name={t("discover", "shelfComplete")} tagline={t("discover", "tagComplete")} accent="#A85745" action={<ShelfViewAll to="/discover?status=complete" label={t("home", "viewAll")} accent="#A85745" />} />
              <ShelfRow stories={complete} />
            </section>
          )}
          {mystery.length > 0 && <GenrePanel stories={mystery} genre="রহস্য" arts={MYSTERY_ARTS} subOrder={MYSTERY_SUB_ORDER} baseRgb="10,16,28" />}
          {ongoing.length > 0 && (
            <section className="mt-12 border-t border-ink/10 pt-10">
              <ShelfHead icon={<PenIcon />} name={t("story", "ongoing")} tagline={t("discover", "tagOngoing")} accent="#3A6EA5" action={<ShelfViewAll to="/discover?status=ongoing" label={t("home", "viewAll")} accent="#3A6EA5" />} />
              <ShelfRow stories={ongoing} />
            </section>
          )}
          {/* Fantasy panel sits after Ongoing so a normal shelf always stands
              between two full-environment panels (Horror / Mystery / Fantasy). */}
          {fantasy.length > 0 && <GenrePanel stories={fantasy} genre="ফ্যান্টাসি" arts={FANTASY_ARTS} subOrder={FANTASY_SUB_ORDER} baseRgb="12,30,26" />}
          {quick.length > 0 && (
            <section className="mt-12 border-t border-ink/10 pt-10">
              <ShelfHead icon={<BoltIcon />} name={t("discover", "shelfQuick")} tagline={t("discover", "tagQuick")} accent="#6D5BD0" action={<ShelfViewAll to="/discover?time=under15" label={t("home", "viewAll")} accent="#6D5BD0" />} />
              <ShelfRow stories={quick} />
            </section>
          )}
          {classics.length > 0 && (
            <section className="mt-12 border-t border-ink/10 pt-10">
              <ShelfHead icon={<BookIcon />} name={t("footer", "classicsBn")} tagline={t("discover", "tagClassics")} accent="#8C6A3C" />
              <VerticalShelfList stories={classics} />
            </section>
          )}
          {/* Phase 3b curated shelves: moderator-picked, in shelf order, after
              the rule shelves. Empty shelves never render. */}
          {curated.filter((s) => s.stories.length > 0).map((shelf) => (
            <section key={shelf.id} className="mt-12 border-t border-ink/10 pt-10">
              <ShelfHead icon={<ShelfIcon />} name={shelf.name} tagline={shelf.tagline ?? undefined} accent={shelfAccentHex(shelf.accent)} action={<Link to={`/shelves/${shelf.slug}`} className="shrink-0 text-sm font-medium text-gold hover:underline">{t("home", "viewAll")}</Link>} />
              {shelf.layout === "vertical" ? (
                <VerticalShelfList stories={shelf.stories} />
              ) : (
                <ShelfRow stories={shelf.stories} />
              )}
            </section>
          ))}
        </>
      ))}

      {/* All stories list — controls live in the top filter row now;
          the portal holds every option including sort. When the shelves
          are hidden it is the first block after the filter row, so it
          takes the same tighter phone spacing as the first shelf. */}
      <section id="all-stories" className={hasActiveFilter || sort === "featured" ? "mt-8 border-t border-ink/10 pt-6 sm:mt-12 sm:pt-10 scroll-mt-24" : "mt-12 border-t border-ink/10 pt-10 scroll-mt-24"}>
        <h2 className="font-serif text-2xl font-bold">{t("story", "allStories")}</h2>

      {tag && (
        <div className="mt-3">
          <span className="inline-flex items-center gap-2 rounded-full bg-gold-soft px-3 py-1 text-sm font-medium text-ink">
            {t("discover", "tagLabel")}: #{tag}
            <button
              type="button"
              onClick={() => set({ tag: "" })}
              aria-label={t("discover", "clearTag")}
              title={t("discover", "clearTag")}
              className="text-base font-bold leading-none text-ink-soft hover:text-ink"
            >
              ×
            </button>
          </span>
        </div>
      )}

      <div className="mt-6">
        {isLoading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2, 3, 4, 5].map((i) => <StoryRowSkeleton key={i} />)}
          </div>
        ) : stories.length ? (
          <>
            <p className="mb-4 text-sm text-ink-faint">
              {total} {t("discover", "resultsFor")}{q ? ` “${q}”` : ""}
            </p>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {stories.map((s) => <StoryRow key={s.id} story={s} />)}
            </div>
            <LoadMore hasNextPage={hasNextPage} isFetching={isFetchingNextPage} onClick={() => fetchNextPage()} label={t("discover", "loadMore")} />
          </>
        ) : (
          <EmptyState title={t("discover", "noResults")} />
        )}
      </div>
      </section>
    </Layout>
  );
}

export function SearchPage() {
  // Canonical only, like DiscoverPage: /search, never the query URL.
  usePageMeta({ title: "Search stories, authors & guides | GolpoNeer", description: "Search GolpoNeer stories, authors, classic writers, and reading guides in Bangla and English.", path: "/search" });
  const { t, locale, dp } = useApp();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const q = params.get("q") || "";
  const qTrim = q.trim();
  const [draft, setDraft] = useState(q);

  useEffect(() => {
    setDraft(q);
  }, [q]);

  const { data, isLoading, hasNextPage, isFetchingNextPage, fetchNextPage } = useStoryPages({ q }, qTrim.length > 0);
  const authorsQuery = useQuery({
    queryKey: ["search-authors", qTrim],
    queryFn: () => dp.searchAuthors(qTrim),
    enabled: qTrim.length > 0,
  });

  const stories = data?.pages.flatMap((p) => p.stories) ?? [];
  const liveAuthors = authorsQuery.data ?? [];
  const liveAuthorKeys = new Set(
    liveAuthors.flatMap((a) => [a.username.toLowerCase(), a.display_name.toLowerCase()])
  );
  const classicAuthors = qTrim
    ? searchClassicAuthors(qTrim).filter(
        (a) =>
          !liveAuthorKeys.has(a.slug.toLowerCase()) &&
          !liveAuthorKeys.has(a.bn.toLowerCase()) &&
          !liveAuthorKeys.has(a.en.toLowerCase())
      )
    : [];
  const guides = qTrim ? searchGuides(qTrim, 8) : [];

  const totalAuthorHits = liveAuthors.length + classicAuthors.length;
  const anyLoading = isLoading || authorsQuery.isLoading;
  const nothingFound = !anyLoading && stories.length === 0 && totalAuthorHits === 0 && guides.length === 0;

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const next = draft.trim();
    navigate(next ? `/search?q=${encodeURIComponent(next)}` : "/search");
  }

  return (
    <Layout>
      <h1 className="mt-6 font-serif text-3xl font-bold">
        {t("nav", "search")}{qTrim ? `: “${qTrim}”` : ""}
      </h1>
      <form onSubmit={onSubmit} className="mt-4 flex max-w-xl gap-2" role="search">
        <Input
          type="search"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={t("discover", "searchPlaceholder")}
          aria-label={t("nav", "search")}
          className="min-w-0 flex-1"
        />
        <Button type="submit" variant="primary" className="shrink-0">
          {t("nav", "search")}
        </Button>
      </form>

      <div className="mt-6">
        {!qTrim ? (
          <EmptyState title={t("discover", "searchPlaceholder")} />
        ) : nothingFound ? (
          <EmptyState title={t("discover", "noResults")} />
        ) : (
          <div className="space-y-10">
            {totalAuthorHits > 0 && (
              <section aria-labelledby="search-authors-heading">
                <h2 id="search-authors-heading" className="font-serif text-xl font-bold text-ink">
                  {t("discover", "searchAuthorsHeading")}
                </h2>
                <div className="mt-1 mb-4 h-0.5 w-10 bg-gold" aria-hidden />
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {liveAuthors.map((a) => (
                    <Link
                      key={a.id}
                      to={`/authors/${encodeURIComponent(a.username)}`}
                      className="flex min-w-0 items-center gap-3 rounded-xl border border-ink/10 bg-white p-3.5 transition hover:border-gold/50 hover:shadow-card"
                    >
                      <Avatar name={a.display_name} src={dp.avatarUrl(a.avatar_path)} size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-serif text-base font-bold text-ink">{a.display_name}</p>
                        <p className="truncate text-xs text-ink-faint">@{a.username}</p>
                      </div>
                    </Link>
                  ))}
                  {classicAuthors.map((a) => (
                    <Link
                      key={a.slug}
                      to={`/authors/${encodeURIComponent(a.slug)}`}
                      className="flex min-w-0 items-center gap-3 rounded-xl border border-ink/10 bg-white p-3.5 transition hover:border-gold/50 hover:shadow-card"
                    >
                      <Avatar name={locale === "bn" ? a.bn : a.en} size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-serif text-base font-bold text-ink">
                          {locale === "bn" ? a.bn : a.en}
                        </p>
                        <p className="truncate text-xs text-river">
                          {t("discover", "classicAuthorLabel")} · {locale === "bn" ? a.en : a.bn}
                        </p>
                      </div>
                    </Link>
                  ))}
                </div>
              </section>
            )}

            {guides.length > 0 && (
              <section aria-labelledby="search-guides-heading">
                <h2 id="search-guides-heading" className="font-serif text-xl font-bold text-ink">
                  {t("discover", "searchGuidesHeading")}
                </h2>
                <div className="mt-1 mb-4 h-0.5 w-10 bg-gold" aria-hidden />
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {guides.map((g) => (
                    <Link
                      key={g.key}
                      to={g.to}
                      className="flex min-w-0 flex-col rounded-xl border border-ink/10 bg-white p-4 transition hover:border-gold/50 hover:shadow-card"
                    >
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-river">
                        {locale === "bn" ? g.sub.bn : g.sub.en}
                      </span>
                      <span className="mt-1 font-serif text-base font-bold text-ink">
                        {locale === "bn" ? g.title.bn : g.title.en}
                      </span>
                      <span className="mt-1 line-clamp-2 text-xs text-ink-soft">
                        {locale === "bn" ? g.hook.bn : g.hook.en}
                      </span>
                    </Link>
                  ))}
                </div>
              </section>
            )}

            {(isLoading || stories.length > 0) && (
              <section aria-labelledby="search-stories-heading">
                <h2 id="search-stories-heading" className="font-serif text-xl font-bold text-ink">
                  {t("discover", "searchStoriesHeading")}
                </h2>
                <div className="mt-1 mb-4 h-0.5 w-10 bg-gold" aria-hidden />
                {isLoading ? (
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {[0, 1, 2, 3, 4, 5].map((i) => <StoryRowSkeleton key={i} />)}
                  </div>
                ) : (
                  <>
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      {stories.map((s) => <StoryRow key={s.id} story={s} />)}
                    </div>
                    <LoadMore hasNextPage={hasNextPage} isFetching={isFetchingNextPage} onClick={() => fetchNextPage()} label={t("discover", "loadMore")} />
                  </>
                )}
              </section>
            )}
          </div>
        )}
      </div>
    </Layout>
  );
}

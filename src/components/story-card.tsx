import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import type { Story } from "../lib/types";
import { useApp } from "../lib/app-context";
import { genreLabel } from "../lib/genres";
import { formatDate, readingMinutes, timeAgo } from "../lib/utils";
import { Badge, LanguageBadge, StatusBadge } from "./ui";
import { subLabel } from "../lib/subcategories";

export type CardBadgeMode = "icon" | "responsive" | "pill";

function cardBadgeClass(mode: CardBadgeMode, baseColorCls: string): string {
  if (mode === "icon") {
    return `inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border shadow-sm ${baseColorCls}`;
  }
  if (mode === "responsive") {
    return `inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border shadow-sm lg:h-auto lg:w-auto lg:gap-1 lg:px-2 lg:py-0.5 lg:text-[11px] lg:font-bold lg:leading-none ${baseColorCls}`;
  }
  return `inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-bold leading-none shadow-sm ${baseColorCls}`;
}

/** Capped #tag row: full cards show a few, compact cards show none (the
    caller decides by rendering or omitting this). Overflow counts as +N. */
function SubTags({ subs, max }: { subs: string[]; max: number }) {
  const { locale } = useApp();
  const shown = subs.slice(0, max);
  const rest = subs.length - shown.length;
  if (shown.length === 0) return null;
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {shown.map((sub) => (
        <Badge key={sub} tone="gold">#{subLabel(sub, locale)}</Badge>
      ))}
      {rest > 0 && <span className="text-xs text-ink-faint">+{rest}</span>}
    </span>
  );
}

export function storyPath(s: Story): string {
  return `/stories/${s.author?.username ?? "unknown"}/${s.slug}`;
}

export function Cover({ story, className = "", thumb = false, small = false, eager = false }: { story: Story; className?: string; thumb?: boolean; small?: boolean; eager?: boolean }) {
  const { dp, isModerator } = useApp();
  const [url, setUrl] = useState<string | null>(null);
  // True once resolution has definitively ended with no cover: the
  // mount chain found nothing, or every onError fallback failed.
  // While false and url is null, the cover is still resolving — the
  // render below shows a transparent box, never the letter.
  const [exhausted, setExhausted] = useState(false);
  const [showingOriginal, setShowingOriginal] = useState(false);
  const [phase, setPhase] = useState<"xs-public" | "xs-signed" | "small-public" | "small-signed" | "public" | "signed" | "original">("original");
  const backfillFired = useRef(false);
  const backfillSmallFired = useRef(false);
  const backfillXsFired = useRef(false);
  const retriedThumb = useRef(false);
  const retriedOriginal = useRef(false);
  const retriedPublic = useRef(false);
  const retriedSmall = useRef(false);
  const retriedXs = useRef(false);
  // The 440px chain (public → signed), shared by the mount effect
  // and by the xs-mode error fallback below.
  const resolveSmall = async () => {
    let su: string | null = null;
    let smallPublic = false;
    if (story.status === "ongoing" || story.status === "complete") {
      su = dp.coverThumbSmallPublicUrl(story.cover_path);
      smallPublic = !!su;
    }
    if (!su) su = await dp.coverThumbSmallUrl(story.cover_path).catch(() => null);
    return {
      su,
      phase: (smallPublic ? "small-public" : "small-signed") as "small-public" | "small-signed",
    };
  };
  // The 640px chain (public → signed → original), shared by the
  // mount effect and by the small-mode error fallback below.
  // Preserves the original semantics exactly: non-thumb mode skips
  // the thumbnail steps and loads the original directly.
  const resolveMain = async () => {
    let u: string | null = null;
    let usePublic = false;
    if (thumb && (story.status === "ongoing" || story.status === "complete")) {
      u = dp.coverThumbPublicUrl(story.cover_path);
      usePublic = !!u;
    }
    if (!u && thumb) u = await dp.coverThumbUrl(story.cover_path).catch(() => null);
    const usedSignedThumb = !!u && !usePublic;
    if (!u) u = await dp.coverUrl(story.cover_path).catch(() => null);
    return {
      u,
      phase: (usePublic ? "public" : usedSignedThumb ? "signed" : "original") as "public" | "signed" | "original",
      showingOriginal: !!u && thumb && !usePublic && !usedSignedThumb,
      thumbResolved: usePublic || usedSignedThumb,
    };
  };
  useEffect(() => {
    let cancelled = false;
    backfillFired.current = false;
    backfillSmallFired.current = false;
    backfillXsFired.current = false;
    retriedThumb.current = false;
    retriedOriginal.current = false;
    retriedPublic.current = false;
    retriedSmall.current = false;
    retriedXs.current = false;
    setShowingOriginal(false);
    setExhausted(false);
    if (!story.cover_path) {
      setUrl(null);
      return;
    }
    (async () => {
      // Card covers use the 440px thumbnail first: the 320px tier
      // proved too soft on high-DPI phone screens (a card shown at
      // ~170px needs ~340px at 2x, and 320px falls just short), so
      // covers looked blurry. The 320px tier is kept only as a
      // fallback when the 440px one is missing. Heroes (small unset)
      // use the 640px chain directly.
      if (thumb && small) {
        let su: string | null = null;
        let smallPublic = false;
        if (story.status === "ongoing" || story.status === "complete") {
          su = dp.coverThumbSmallPublicUrl(story.cover_path);
          smallPublic = !!su;
        }
        if (!su) su = await dp.coverThumbSmallUrl(story.cover_path).catch(() => null);
        if (su) {
          if (cancelled) return;
          setShowingOriginal(false);
          setPhase(smallPublic ? "small-public" : "small-signed");
          setUrl(su);
          return;
        }
        // 440px missing: best-effort small backfill (the provider
        // refuses non-owners and signed-out viewers before any
        // network use), then fall through to the 320px step below.
        if (!backfillSmallFired.current) {
          backfillSmallFired.current = true;
          dp.ensureCoverThumbnailSmall(story).catch(() => {});
        }
        let xu: string | null = null;
        let xsPublic = false;
        if (story.status === "ongoing" || story.status === "complete") {
          xu = dp.coverThumbXsPublicUrl(story.cover_path);
          xsPublic = !!xu;
        }
        if (!xu) xu = await dp.coverThumbXsUrl(story.cover_path).catch(() => null);
        if (xu) {
          if (cancelled) return;
          setShowingOriginal(false);
          setPhase(xsPublic ? "xs-public" : "xs-signed");
          setUrl(xu);
          return;
        }
        // 320px missing: best-effort xs backfill, then fall through
        // to the 640px chain below.
        if (!backfillXsFired.current) {
          backfillXsFired.current = true;
          dp.ensureCoverThumbnailXs(story).catch(() => {});
        }
      }
      // Scale Phase 2: public stories use the public CDN thumbnail
      // first; drafts/hidden stories keep the signed private thumbnail.
      // Thumbnail first in card mode; any miss falls back to the
      // original, which is also the pre-1A behavior.
      const r = await resolveMain();
      if (cancelled) return;
      // Phase 1B fix (Argon finding 2): when the thumbnail was missing
      // at mount, the rendered URL is the original — record that, so
      // a later load error retries the original instead of being
      // misidentified as a thumbnail failure.
      setShowingOriginal(r.showingOriginal);
      setPhase(r.phase);
      setUrl(r.u);
      if (!r.u) setExhausted(true);
      // Best-effort backfill, fire-and-forget: the provider refuses
      // non-owners and signed-out viewers before any network use, and
      // records attempts so a cover is not retried on every render.
      // Trigger only when the thumbnail itself was missing. A public
      // thumbnail's missing-ness is NOT checked at mount — the image
      // load is the check, and its onError self-heals (below).
      if (thumb && !r.thumbResolved && !backfillFired.current) {
        backfillFired.current = true;
        dp.ensureCoverThumbnail(story).catch(() => {});
      }
    })();
    return () => { cancelled = true; };
  }, [dp, story.cover_path, story.author_id, story.id, story.status, thumb, small]);
  if (!url) {
    // While a cover is still resolving, render a transparent box of the
    // same size — never the letter. The letter is the default cover and
    // shows only when the story has no cover at all, or every source
    // for it has definitively failed.
    if (!story.cover_path || exhausted) {
      return (
        <div className={`flex items-center justify-center bg-river-soft font-serif text-5xl text-river ${className}`} aria-hidden>
          {story.language === "bn" ? "গ" : "G"}
        </div>
      );
    }
    return <div className={className} aria-hidden />;
  }
  return (
    <img
      src={url}
      alt={story.title}
      loading={eager ? "eager" : "lazy"}
      fetchPriority={eager ? "high" : undefined}
      className={`object-cover ${className}`}
      onError={async () => {
        // Perf: a 320px thumbnail that fails to load self-heals
        // like the 440px one — regenerate (owner/moderator sessions
        // only; guests are refused silently), then fall to the 440px
        // chain first, and only then to the 640px chain. At most once
        // per mount.
        if ((phase === "xs-public" || phase === "xs-signed") && !retriedXs.current) {
          retriedXs.current = true;
          if (phase === "xs-signed") {
            // A signed xs URL may just have expired: retry it fresh
            // once before falling back.
            await dp.invalidateCoverUrl(story.cover_path).catch(() => {});
            const fresh = await dp.coverThumbXsUrl(story.cover_path).catch(() => null);
            if (fresh) {
              setUrl(fresh);
              return;
            }
          }
          dp.ensureCoverThumbnailXs(story, { force: true, moderator: isModerator }).catch(() => {});
          // Argon Finding 2 (2026-11-12, verified): fall back to the
          // 440px tier FIRST, not straight to the 640px chain. For
          // public stories the xs public URL is always constructed
          // (never null), so the mount effect always returns on xs
          // and the 440px step is unreachable at mount — if xs fails
          // here and we jump to resolveMain(), the 440px thumb
          // becomes dead code for public stories: cards would serve
          // 640px thumbs during rollout (bigger than today's 440px),
          // and a hide → restore would never regenerate the 440px
          // thumb.
          const sr = await resolveSmall();
          if (sr.su) {
            setPhase(sr.phase);
            setShowingOriginal(false);
            setUrl(sr.su);
            return;
          }
          // No 440px URL resolves: fire its backfill and fall to the
          // 640px chain.
          if (!backfillSmallFired.current) {
            backfillSmallFired.current = true;
            dp.ensureCoverThumbnailSmall(story).catch(() => {});
          }
          const r = await resolveMain();
          setPhase(r.phase);
          setShowingOriginal(r.showingOriginal);
          setUrl(r.u);
          if (!r.u) setExhausted(true);
          return;
        }
        // Perf: a card-size thumbnail that fails to load self-heals
        // like the 640px one — regenerate (owner/moderator sessions
        // only; guests are refused silently), then fall to the 640px
        // chain. At most once per mount per kind.
        if ((phase === "small-public" || phase === "small-signed") && !retriedSmall.current) {
          retriedSmall.current = true;
          if (phase === "small-signed") {
            // A signed small URL may just have expired: retry it
            // fresh once before falling back.
            await dp.invalidateCoverUrl(story.cover_path).catch(() => {});
            const fresh = await dp.coverThumbSmallUrl(story.cover_path).catch(() => null);
            if (fresh) {
              setUrl(fresh);
              return;
            }
          }
          dp.ensureCoverThumbnailSmall(story, { force: true, moderator: isModerator }).catch(() => {});
          const r = await resolveMain();
          setPhase(r.phase);
          setShowingOriginal(r.showingOriginal);
          setUrl(r.u);
          if (!r.u) setExhausted(true);
          return;
        }
        // Scale Phase 2: a public thumbnail that fails to load
        // (missing, e.g. after hide→restore) self-heals — clear the
        // public done-set and regenerate (owner/moderator sessions
        // only; guests are refused silently), then fall to the signed
        // thumbnail. At most once per mount.
        if (phase === "public" && !retriedPublic.current) {
          retriedPublic.current = true;
          dp.ensureCoverThumbnail(story, { force: true, moderator: isModerator }).catch(() => {});
          const signed = await dp.coverThumbUrl(story.cover_path).catch(() => null);
          if (signed) {
            setPhase("signed");
            setShowingOriginal(false);
            setUrl(signed);
            return;
          }
          const orig = await dp.coverUrl(story.cover_path).catch(() => null);
          setPhase("original");
          setShowingOriginal(true);
          setUrl(orig);
          if (!orig) setExhausted(true);
          return;
        }
        // Phase 1B: a persisted signed URL can expire or lose its
        // object. Each kind retries at most once (evict + fresh sign)
        // before the existing fallback/placeholder — never a loop.
        const isThumb = thumb && !showingOriginal;
        if (isThumb && !retriedThumb.current) {
          retriedThumb.current = true;
          await dp.invalidateCoverUrl(story.cover_path).catch(() => {});
          const fresh = await dp.coverThumbUrl(story.cover_path).catch(() => null);
          if (fresh) {
            setPhase("signed");
            setUrl(fresh);
            return;
          }
          // Fresh thumbnail also missing: fall through to the original.
        }
        if (isThumb) {
          // A signed thumbnail URL can exist while its object does not
          // (or fail to load for any other reason); a failed thumbnail
          // image falls back to the original exactly once — never a loop.
          // (Argon finding 2: setUrl(null) when orig is null, so a
          // failed fallback renders the placeholder, not a broken img.)
          setPhase("original");
          setShowingOriginal(true);
          const orig = await dp.coverUrl(story.cover_path).catch(() => null);
          setUrl(orig);
          if (!orig) setExhausted(true);
          if (!backfillFired.current) {
            backfillFired.current = true;
            dp.ensureCoverThumbnail(story).catch(() => {});
          }
          return;
        }
        // Original failed.
        if (!retriedOriginal.current) {
          retriedOriginal.current = true;
          await dp.invalidateCoverUrl(story.cover_path).catch(() => {});
          const fresh = await dp.coverUrl(story.cover_path).catch(() => null);
          if (fresh) {
            setUrl(fresh);
            return;
          }
        }
        setUrl(null);
        setExhausted(true);
      }}
    />
  );
}

export function StoryWinnerBadge({
  story,
  mode = "icon",
}: {
  story: Story;
  mode?: CardBadgeMode;
}) {
  const { t, locale } = useApp();
  if (!story.is_anthology_winner) return null;
  const rank = story.anthology_winner_rank;
  const hasRank = typeof rank === "number" && rank >= 1 && rank <= 3;
  const rankNum = hasRank ? (locale === "bn" ? ["১", "২", "৩"][rank - 1] : String(rank)) : "";
  const rankPrefix = hasRank ? `#${rankNum} ` : "";
  const label = `${rankPrefix}${t("story", "winnerBadge")}`;
  const fullLabel = `${rankPrefix}${t("story", "winnerBadge")} · ${t("story", "winnerBadgeTitle")}`;
  return (
    <span
      data-story-badge="winner"
      role="img"
      title={fullLabel}
      aria-label={fullLabel}
      className={cardBadgeClass(mode, "border-[#F0C860]/90 text-[#FFF3CC]")}
      style={{
        background: "linear-gradient(135deg, #173D30 0%, #245B48 60%, #102B22 100%)",
      }}
    >
      <svg
        width="12"
        height="12"
        viewBox="0 0 24 24"
        fill="none"
        stroke="#F6D16C"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
        className="shrink-0"
      >
        <path d="M7 4h10v5a5 5 0 0 1-10 0V4z" />
        <path d="M7 6H4.5a2 2 0 0 0 2 3.5H7M17 6h2.5a2 2 0 0 1-2 3.5H17" />
        <path d="M12 14v4M8.5 20h7" />
      </svg>
      {mode === "pill" && <span>{label}</span>}
      {mode === "responsive" && <span className="hidden lg:inline">{label}</span>}
    </span>
  );
}

export function StoryFeaturedBadge({
  story,
  mode = "icon",
}: {
  story: Story;
  mode?: CardBadgeMode;
}) {
  const { t } = useApp();
  if (story.featured_position == null) return null;
  const label = t("story", "featuredBadge");
  const fullLabel = `${label} · ${t("story", "featuredBadgeTitle")}`;
  return (
    <span
      data-story-badge="featured"
      role="img"
      title={fullLabel}
      aria-label={fullLabel}
      className={cardBadgeClass(mode, "border-[#B07B1E]/70 text-[#3D2504]")}
      style={{
        background: "linear-gradient(135deg, #FFF7DC 0%, #F4D27A 58%, #E1AE3E 100%)",
      }}
    >
      <svg
        width="11"
        height="11"
        viewBox="0 0 24 24"
        fill="#A66D0D"
        stroke="#6B4405"
        strokeWidth="1.2"
        aria-hidden
        className="shrink-0"
      >
        <polygon points="12 2 15.1 8.3 22 9.3 17 14.1 18.2 21 12 17.7 5.8 21 7 14.1 2 9.3 8.9 8.3 12 2" />
      </svg>
      {mode === "pill" && <span>{label}</span>}
      {mode === "responsive" && <span className="hidden lg:inline">{label}</span>}
    </span>
  );
}

export function StoryCardTranslatedBadge({
  story,
  mode = "icon",
}: {
  story: Pick<Story, "origin_type">;
  mode?: CardBadgeMode;
}) {
  const { t } = useApp();
  if (story.origin_type !== "translation") return null;
  const label = t("story", "translatedBadge");
  const fullLabel = `${label} · ${t("story", "translatedBadgeTitle")}`;
  return (
    <span
      data-story-badge="translated"
      role="img"
      title={fullLabel}
      aria-label={fullLabel}
      className={cardBadgeClass(mode, "border-[#9BB2EE]/85 text-[#EEF3FF]")}
      style={{
        background: "linear-gradient(135deg, #27386A 0%, #3F5799 58%, #1C274C 100%)",
      }}
    >
      <svg
        width="12"
        height="12"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
        className="shrink-0"
      >
        <circle cx="12" cy="12" r="9" />
        <path d="M3.5 9h17M3.5 15h17" />
        <path d="M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
      </svg>
      {mode === "pill" && <span>{label}</span>}
      {mode === "responsive" && <span className="hidden lg:inline">{label}</span>}
    </span>
  );
}

export function StoryCard({
  story,
  compact = false,
  eager = false,
  minutesBadge = false,
  badgeStyle = "icon",
}: {
  story: Story;
  compact?: boolean;
  eager?: boolean;
  minutesBadge?: boolean;
  badgeStyle?: "icon" | "responsive";
}) {
  const { t, locale } = useApp();
  // Shared estimate from the story's real published word count (see utils).
  const minutes = readingMinutes(story.word_count ?? 0, story.language);
  const hasCoverRightBadge = Boolean(
    story.is_anthology_winner ||
      story.featured_position != null ||
      story.origin_type === "translation"
  );
  return (
    <Link
      to={storyPath(story)}
      className="group flex h-full w-full min-w-0 flex-col overflow-hidden rounded-xl bg-white shadow-card transition-shadow hover:shadow-lift"
    >
      <div className="relative aspect-[3/4] overflow-hidden bg-river-soft">
        <Cover story={story} className="h-full w-full transition-transform duration-300 group-hover:scale-[1.03]" thumb small eager={eager} />
        <div className="absolute left-2 top-2">
          <LanguageBadge language={story.language} />
        </div>
        {hasCoverRightBadge && (
          <div className="absolute right-2 top-2 flex flex-col items-end gap-1">
            <StoryWinnerBadge story={story} mode={badgeStyle} />
            <StoryFeaturedBadge story={story} mode={badgeStyle} />
            <StoryCardTranslatedBadge story={story} mode={badgeStyle} />
          </div>
        )}
        {minutesBadge && minutes > 0 && (
          <span className="absolute bottom-2 left-2 rounded-full bg-black/60 px-2 py-0.5 text-xs font-medium text-white">
            ~{minutes} {t("story", "minRead")}
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-4">
        <h3 className={`font-serif font-semibold leading-snug clamp-2 group-hover:text-river-dark ${compact ? "text-base sm:text-lg" : "text-lg"}`}>
          {story.title}
        </h3>
        <p className={`text-sm ${compact ? "truncate text-ink-soft" : "text-ink-faint"}`}>
          {t("story", "by")} {story.original_author ?? story.author?.display_name}
        </p>
        {!compact && <p className="text-sm text-ink-soft clamp-3">{story.summary}</p>}
        {!compact && (
        <div className="mt-auto flex flex-col gap-1 pt-2 text-xs text-ink-faint">
          <SubTags subs={story.subcategories ?? []} max={3} />
          <div className="flex flex-wrap items-center gap-2">
            <span className="whitespace-nowrap">
              {story.chapter_count ?? 0}{" "}
              {(story.chapter_count ?? 0) === 1 ? t("story", "chapterSingular") : t("story", "chapters")}
            </span>
            {minutes > 0 && (
              <span className="whitespace-nowrap">· ~{minutes} {t("story", "minRead")}</span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={story.status} />
            <span className="whitespace-nowrap">
              · {story.published_at ? timeAgo(story.published_at, locale) : formatDate(story.created_at, locale)}
            </span>
          </div>
        </div>
        )}
      </div>
    </Link>
  );
}

export function StoryRow({ story }: { story: Story }) {
  const { t, locale } = useApp();
  const minutes = readingMinutes(story.word_count ?? 0, story.language);
  return (
    <Link
      to={storyPath(story)}
      className="group flex h-full min-w-0 gap-4 overflow-hidden rounded-xl bg-white p-3 shadow-card transition-shadow hover:shadow-lift"
    >
      <Cover story={story} className="h-28 w-20 shrink-0 rounded-lg" thumb small />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <LanguageBadge language={story.language} />
          <StatusBadge status={story.status} />
          <StoryWinnerBadge story={story} mode="icon" />
          <StoryFeaturedBadge story={story} mode="icon" />
          <StoryCardTranslatedBadge story={story} mode="icon" />
        </div>
        <h3 className="truncate font-serif text-lg font-semibold group-hover:text-river-dark">
          {story.title}
        </h3>
        <p className="text-sm text-ink-faint">
          {t("story", "by")} {story.original_author ?? story.author?.display_name} · {genreLabel(story.genre, locale)}
        </p>
        <SubTags subs={story.subcategories ?? []} max={2} />
        <p className="text-sm text-ink-soft clamp-2">{story.summary}</p>
        <p className="mt-auto text-xs text-ink-faint">
          {story.chapter_count ?? 0}{" "}
          {(story.chapter_count ?? 0) === 1 ? t("story", "chapterSingular") : t("story", "chapters")}
          {minutes > 0 ? ` · ~${minutes} ${t("story", "minRead")}` : ""}
          {story.published_at ? ` · ${timeAgo(story.published_at, locale)}` : ""}
        </p>
      </div>
    </Link>
  );
}

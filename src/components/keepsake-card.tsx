import { useEffect, useState, type KeyboardEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useApp } from "../lib/app-context";
import {
  getKeepsakePalette,
  keepsakeFontTier,
  STARLIT_SPARKLES,
  STARLIT_STARS,
} from "../lib/keepsake-card";
import { toBnDigits } from "../lib/utils";
import type { Keepsake, KeepsakeBgStyle, KeepsakeTemplate, Locale, PublicKeepsake } from "../lib/types";

/**
 * Resolves a cover image URL for keepsake backgrounds and canvas export.
 * Prefers synchronous public thumbnail URL (zero CORS / fast), falling back
 * to dp.coverUrl() for demo SVG data URIs or private signed covers.
 * Hooks strictly above any early return.
 */
export function useKeepsakeCoverUrl(coverPath?: string | null): string | null {
  const { dp } = useApp();
  const syncUrl = coverPath ? dp.coverThumbSmallPublicUrl(coverPath) : null;
  const [asyncUrl, setAsyncUrl] = useState<{ path: string; url: string | null } | null>(null);

  useEffect(() => {
    if (!coverPath || syncUrl) return;
    let cancelled = false;
    dp.coverUrl(coverPath)
      .then((url) => {
        if (!cancelled) setAsyncUrl({ path: coverPath, url });
      })
      .catch(() => {
        if (!cancelled) setAsyncUrl({ path: coverPath, url: null });
      });
    return () => {
      cancelled = true;
    };
  }, [dp, coverPath, syncUrl]);

  if (!coverPath) return null;
  if (syncUrl) return syncUrl;
  return asyncUrl && asyncUrl.path === coverPath ? asyncUrl.url : null;
}

/** Crisp heart SVG shared by keepsake cards, viewer, and /k/:slug page (no emoji). */
export function KeepsakeHeartIcon({
  filled,
  className = "h-3.5 w-3.5",
}: {
  filled: boolean;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={`shrink-0 ${className}`}
    >
      <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
    </svg>
  );
}

/**
 * Optimistic keepsake like hook synchronizing across every keepsake query cache.
 * Signed-out taps invoke `onSignInRequired` cleanly without hitting the API.
 */
export function useKeepsakeLike(onSignInRequired?: () => void) {
  const { dp, session } = useApp();
  const queryClient = useQueryClient();

  const patchRow = <T extends { id: string; like_count?: number; liked_by_me?: boolean }>(
    row: T,
    keepsakeId: string,
    liked: boolean,
    count: number
  ): T => (row.id === keepsakeId ? { ...row, liked_by_me: liked, like_count: count } : row);

  const mutation = useMutation({
    mutationFn: (keepsakeId: string) => dp.toggleKeepsakeLike(keepsakeId),
    onMutate: async (keepsakeId) => {
      const queries = queryClient.getQueriesData<unknown>({
        predicate: (q) => {
          const k = q.queryKey[0];
          return (
            k === "public-keepsakes" ||
            k === "public-keepsake" ||
            k === "story-keepsakes" ||
            k === "author-keepsakes" ||
            k === "keepsakes"
          );
        },
      });
      const snapshot = queries.map(([key, data]) => [key, data] as const);

      const updateEntry = (entry: unknown): unknown => {
        if (!entry) return entry;
        if (Array.isArray(entry)) {
          return entry.map((item) => {
            if (item && typeof item === "object" && "id" in item && (item as { id: string }).id === keepsakeId) {
              const cur = item as PublicKeepsake | Keepsake;
              const nextLiked = !cur.liked_by_me;
              return {
                ...cur,
                liked_by_me: nextLiked,
                like_count: Math.max(0, (cur.like_count ?? 0) + (nextLiked ? 1 : -1)),
              };
            }
            return item;
          });
        }
        if (typeof entry === "object" && "id" in entry && (entry as { id: string }).id === keepsakeId) {
          const cur = entry as PublicKeepsake | Keepsake;
          const nextLiked = !cur.liked_by_me;
          return {
            ...cur,
            liked_by_me: nextLiked,
            like_count: Math.max(0, (cur.like_count ?? 0) + (nextLiked ? 1 : -1)),
          };
        }
        return entry;
      };

      for (const [key, data] of queries) {
        if (data !== undefined) queryClient.setQueryData(key, updateEntry(data));
      }
      return { snapshot };
    },
    onSuccess: (res, keepsakeId) => {
      const applyServer = (entry: unknown): unknown => {
        if (!entry) return entry;
        if (Array.isArray(entry)) {
          return entry.map((item) =>
            item && typeof item === "object" && "id" in item
              ? patchRow(item as { id: string; like_count?: number; liked_by_me?: boolean }, keepsakeId, res.liked, res.count)
              : item
          );
        }
        if (typeof entry === "object" && "id" in entry) {
          return patchRow(entry as { id: string; like_count?: number; liked_by_me?: boolean }, keepsakeId, res.liked, res.count);
        }
        return entry;
      };
      const queries = queryClient.getQueriesData<unknown>({
        predicate: (q) => {
          const k = q.queryKey[0];
          return (
            k === "public-keepsakes" ||
            k === "public-keepsake" ||
            k === "story-keepsakes" ||
            k === "author-keepsakes" ||
            k === "keepsakes"
          );
        },
      });
      for (const [key, data] of queries) {
        if (data !== undefined) queryClient.setQueryData(key, applyServer(data));
      }
    },
    onError: (_err, _keepsakeId, ctx) => {
      if (!ctx?.snapshot) return;
      for (const [key, data] of ctx.snapshot) {
        queryClient.setQueryData(key, data);
      }
    },
  });

  const toggle = (keepsakeId: string) => {
    if (!session) {
      onSignInRequired?.();
      return;
    }
    mutation.mutate(keepsakeId);
  };

  return { toggle, isPending: mutation.isPending };
}

/** Inline procedural SVG art mirroring drawTemplateArt() in 1080×1350 space. */
function KeepsakeArtOverlay({ template }: { template: KeepsakeTemplate }) {
  if (template === "ink-wash") {
    return (
      <svg
        viewBox="0 0 1080 1350"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden
        className="pointer-events-none absolute inset-0 h-full w-full select-none"
      >
        <defs>
          <radialGradient id="kw-ink-1" cx="860" cy="210" r="420" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="rgba(56,76,90,0.16)" />
            <stop offset="0.55" stopColor="rgba(76,94,106,0.08)" />
            <stop offset="1" stopColor="rgba(76,94,106,0)" />
          </radialGradient>
          <radialGradient id="kw-ink-2" cx="180" cy="920" r="440" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="rgba(44,58,68,0.15)" />
            <stop offset="0.6" stopColor="rgba(68,82,92,0.07)" />
            <stop offset="1" stopColor="rgba(68,82,92,0)" />
          </radialGradient>
        </defs>
        <rect width="1080" height="1350" fill="url(#kw-ink-1)" />
        <rect width="1080" height="1350" fill="url(#kw-ink-2)" />
        <path
          d="M 816 385 A 230 230 0 0 1 716 76"
          fill="none"
          stroke="rgba(49,64,74,0.13)"
          strokeWidth="3"
        />
        <path
          d="M 258 789 A 260 260 0 0 1 392 1085"
          fill="none"
          stroke="rgba(49,64,74,0.13)"
          strokeWidth="3"
        />
      </svg>
    );
  }

  if (template === "botanical-deep") {
    return (
      <svg
        viewBox="0 0 1080 1350"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden
        className="pointer-events-none absolute inset-0 h-full w-full select-none"
      >
        <defs>
          <radialGradient id="kw-bot-glow" cx="540" cy="520" r="620" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="rgba(74,122,96,0.22)" />
            <stop offset="1" stopColor="rgba(19,38,31,0)" />
          </radialGradient>
        </defs>
        <rect width="1080" height="1350" fill="url(#kw-bot-glow)" />
        <g stroke="rgba(201,170,110,0.26)" fill="rgba(201,170,110,0.10)" strokeWidth="2.2">
          <path d="M 1040 40 Q 910 160 815 295" fill="none" />
          <ellipse cx="948" cy="128" rx="38" ry="13" transform="rotate(-31.5 948 128)" />
          <ellipse cx="882" cy="162" rx="34" ry="12" transform="rotate(-65.9 882 162)" />
          <ellipse cx="874" cy="232" rx="36" ry="12" transform="rotate(-20.1 874 232)" />
          <ellipse cx="822" cy="260" rx="28" ry="10" transform="rotate(-74.5 822 260)" />
          <path d="M 40 1040 Q 150 945 240 845" fill="none" />
          <ellipse cx="110" cy="980" rx="34" ry="12" transform="rotate(-25.8 110 980)" />
          <ellipse cx="170" cy="942" rx="30" ry="11" transform="rotate(-68.8 170 942)" />
          <ellipse cx="198" cy="882" rx="28" ry="10" transform="rotate(-17.2 198 882)" />
        </g>
      </svg>
    );
  }

  if (template === "maroon-atelier") {
    return (
      <svg
        viewBox="0 0 1080 1350"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden
        className="pointer-events-none absolute inset-0 h-full w-full select-none"
      >
        <defs>
          <radialGradient id="kw-mar-glow" cx="540" cy="460" r="620" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="rgba(148,72,78,0.22)" />
            <stop offset="1" stopColor="rgba(44,19,23,0)" />
          </radialGradient>
        </defs>
        <rect width="1080" height="1350" fill="url(#kw-mar-glow)" />
        <g fill="none" stroke="rgba(218,176,104,0.28)" strokeWidth="1.8">
          <polygon points="974,76 1004,106 974,136 944,106" />
          <polygon points="974,92 988,106 974,120 960,106" />
          <polygon points="106,954 132,980 106,1006 80,980" />
          <polygon points="106,968 118,980 106,992 94,980" />
        </g>
        <g fill="none" stroke="rgba(218,176,104,0.18)" strokeWidth="1.8">
          <line x1="390" y1="96" x2="516" y2="96" />
          <line x1="564" y1="96" x2="690" y2="96" />
          <polygon points="540,87 549,96 540,105 531,96" />
        </g>
      </svg>
    );
  }

  if (template === "starlit-night") {
    return (
      <svg
        viewBox="0 0 1080 1350"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden
        className="pointer-events-none absolute inset-0 h-full w-full select-none"
      >
        <defs>
          <radialGradient id="kw-st-1" cx="840" cy="200" r="460" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="rgba(74,98,148,0.30)" />
            <stop offset="1" stopColor="rgba(15,21,35,0)" />
          </radialGradient>
          <radialGradient id="kw-st-2" cx="200" cy="860" r="420" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="rgba(226,195,126,0.10)" />
            <stop offset="1" stopColor="rgba(15,21,35,0)" />
          </radialGradient>
        </defs>
        <rect width="1080" height="1350" fill="url(#kw-st-1)" />
        <rect width="1080" height="1350" fill="url(#kw-st-2)" />
        {STARLIT_STARS.map((st, idx) => (
          <circle
            key={idx}
            cx={st.x}
            cy={st.y}
            r={st.r}
            fill={`rgba(244,234,202,${st.a})`}
          />
        ))}
        {STARLIT_SPARKLES.map((sp, idx) => {
          const d = `M ${sp.x} ${sp.y - sp.s} L ${sp.x + sp.s * 0.24} ${sp.y - sp.s * 0.24} L ${sp.x + sp.s} ${sp.y} L ${sp.x + sp.s * 0.24} ${sp.y + sp.s * 0.24} L ${sp.x} ${sp.y + sp.s} L ${sp.x - sp.s * 0.24} ${sp.y + sp.s * 0.24} L ${sp.x - sp.s} ${sp.y} L ${sp.x - sp.s * 0.24} ${sp.y - sp.s * 0.24} Z`;
          return <path key={idx} d={d} fill={`rgba(226,195,126,${sp.a})`} />;
        })}
      </svg>
    );
  }

  return null;
}

/**
 * Shared fixed 4:5 portrait keepsake card matching the 1080×1350 PNG export.
 *
 * - Exact aspect-[4/5] ratio everywhere: card NEVER grows or shrinks with text length.
 * - Optional heart + like count button lives inside the pinned credits footer corner,
 *   so cards with or without likes remain pixel-identical 4:5.
 */
export function KeepsakeCard({
  excerpt,
  template,
  bgStyle = "cover",
  title,
  author,
  echo,
  coverPath,
  keeperName,
  keeperLabel,
  metaLine,
  likeCount,
  likedByMe,
  onToggleLike,
  likeLabel,
  locale,
  className = "",
  onClick,
  onKeyDown,
  dataTestId,
}: {
  excerpt: string;
  template: KeepsakeTemplate;
  bgStyle?: KeepsakeBgStyle;
  title: string;
  author: string;
  echo?: string | null;
  coverPath?: string | null;
  keeperName?: string | null;
  keeperLabel?: string;
  metaLine?: string | null;
  likeCount?: number;
  likedByMe?: boolean;
  onToggleLike?: () => void;
  likeLabel?: string;
  locale: Locale;
  className?: string;
  onClick?: () => void;
  onKeyDown?: (e: KeyboardEvent) => void;
  dataTestId?: string;
}) {
  const effectiveCoverPath = bgStyle === "cover" ? coverPath : null;
  const coverUrl = useKeepsakeCoverUrl(effectiveCoverPath);
  const tpl = getKeepsakePalette(template);
  const cleanEcho = echo?.trim() ? echo.trim() : null;
  const tier = keepsakeFontTier(excerpt, !!cleanEcho);
  const brand = locale === "bn" ? "গল্পনীড়" : "GolpoNeer";
  const interactive = typeof onClick === "function";
  const showLike = typeof onToggleLike === "function";
  const countVal = likeCount ?? 0;
  const countText = locale === "bn" ? toBnDigits(countVal) : String(countVal);

  return (
    <div
      data-testid={dataTestId}
      data-keepsake-card="true"
      data-keepsake-tier={tier.tier}
      data-keepsake-template={template}
      data-keepsake-bg={coverUrl ? "cover" : "template"}
      role={interactive ? "button" : undefined}
      tabIndex={interactive ? 0 : undefined}
      onClick={onClick}
      onKeyDown={onKeyDown}
      className={`relative flex aspect-[4/5] w-full flex-col overflow-hidden rounded-2xl shadow-card [container-type:inline-size] ${
        interactive
          ? "cursor-pointer transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lift focus-visible:rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-river focus-visible:ring-offset-2"
          : ""
      } ${className}`}
      style={{
        background: `linear-gradient(155deg, ${tpl.bg} 0%, ${tpl.bgEnd} 100%)`,
        color: tpl.ink,
      }}
    >
      {/* Background: softly blurred cover OR procedural template art */}
      {coverUrl ? (
        <>
          <img
            src={coverUrl}
            alt=""
            aria-hidden
            loading="lazy"
            decoding="async"
            className="pointer-events-none absolute inset-0 h-full w-full scale-110 select-none object-cover blur-[12px]"
          />
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0"
            style={{
              background: `linear-gradient(180deg, ${tpl.overlayTop} 0%, ${tpl.overlayBottom} 100%)`,
            }}
          />
        </>
      ) : (
        <KeepsakeArtOverlay template={template} />
      )}

      {/* Subtle inner hairline frame */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-[2.6%] rounded-xl border"
        style={{ borderColor: tpl.frame }}
      />

      {/* Calm decorative opening quote mark pinned top-left inside frame */}
      <span
        aria-hidden
        className="pointer-events-none absolute left-[8cqw] top-[5.2cqw] font-serif leading-none select-none"
        style={{ color: tpl.accent, fontSize: "9.5cqw" }}
      >
        “
      </span>

      {/* Fixed quote zone — never pushes or pulls the pinned footer */}
      <div className="relative z-10 flex min-h-0 flex-1 flex-col justify-center overflow-hidden px-[8.5cqw] pb-[3.5cqw] pt-[14cqw]">
        <p
          className="whitespace-pre-line break-words font-serif"
          style={{
            fontSize: tier.cqw,
            lineHeight: tier.lineHeight,
            display: "-webkit-box",
            WebkitBoxOrient: "vertical",
            WebkitLineClamp: cleanEcho ? Math.max(3, tier.maxLines - 3) : tier.maxLines,
            overflow: "hidden",
          }}
        >
          {excerpt}
        </p>

        {cleanEcho && (
          <div
            className="mt-[2.8cqw] shrink-0 overflow-hidden border-l-[2px] pl-[2.2cqw]"
            style={{ borderColor: tpl.accent }}
          >
            <p
              className="whitespace-pre-line break-words font-serif italic"
              style={{
                fontSize: "2.35cqw",
                lineHeight: 1.45,
                color: tpl.faint,
                display: "-webkit-box",
                WebkitBoxOrient: "vertical",
                WebkitLineClamp: 2,
                overflow: "hidden",
              }}
            >
              {cleanEcho}
            </p>
          </div>
        )}
      </div>

      {/* Pinned bottom credits zone — identical height & position on every card */}
      <div
        data-keepsake-footer="true"
        className="relative z-10 flex h-[22%] shrink-0 flex-col justify-center border-t px-[8.5cqw] pb-[2.8cqw] pt-[2cqw]"
        style={{ borderColor: tpl.rule }}
      >
        {title && (
          <p
            className="truncate font-serif font-semibold leading-snug"
            style={{ fontSize: "2.95cqw", color: tpl.ink }}
          >
            {title}
          </p>
        )}
        <div className={`flex items-baseline justify-between gap-[2cqw] ${title ? "mt-[1cqw]" : ""}`}>
          <p
            className="min-w-0 flex-1 truncate font-serif leading-snug"
            style={{ fontSize: "2.4cqw", color: tpl.faint }}
          >
            {author}
          </p>
          <span
            className="shrink-0 font-sans font-medium tracking-[0.02em]"
            style={{ fontSize: "2.0cqw", color: tpl.accent }}
          >
            {brand}
          </span>
        </div>
        {(keeperName || metaLine || showLike) && (
          <div className="mt-[1.1cqw] flex items-center justify-between gap-[2cqw]">
            <p
              className="min-w-0 flex-1 truncate font-sans leading-tight"
              style={{ fontSize: "2.0cqw", color: tpl.faint }}
            >
              {keeperName
                ? `${keeperLabel ?? "Kept by"} ${keeperName}`
                : metaLine ?? ""}
            </p>
            {showLike && (
              <button
                type="button"
                data-keepsake-like="true"
                aria-pressed={!!likedByMe}
                aria-label={likeLabel ?? "Like"}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onToggleLike();
                }}
                className="inline-flex shrink-0 items-center gap-[1cqw] rounded-full px-[1.8cqw] py-[0.7cqw] font-sans leading-none transition-transform hover:scale-105 focus-visible:rounded-full focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-current"
                style={{
                  color: likedByMe ? tpl.accent : tpl.faint,
                  fontSize: "2.2cqw",
                }}
              >
                <KeepsakeHeartIcon
                  filled={!!likedByMe}
                  className="h-[3.1cqw] w-[3.1cqw]"
                />
                {countVal > 0 && <span>{countText}</span>}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

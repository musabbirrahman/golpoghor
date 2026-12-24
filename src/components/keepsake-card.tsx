import { useEffect, useState, type KeyboardEvent } from "react";
import { useApp } from "../lib/app-context";
import { getKeepsakePalette, keepsakeFontTier } from "../lib/keepsake-card";
import type { KeepsakeTemplate, Locale } from "../lib/types";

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

/**
 * Shared fixed 4:5 portrait keepsake card matching the 1080×1350 PNG export.
 *
 * - Exact aspect-[4/5] ratio everywhere: card NEVER grows or shrinks with text length.
 * - Typography and padding use CSS container-query units (cqw) so a 220px shelf
 *   card and a 540px grid card share identical proportions to the PNG export.
 * - Credits live in a pinned bottom zone (h-[22%]) behind a thin full-width rule,
 *   with a quiet corner brand mark; they never shift with quote length.
 */
export function KeepsakeCard({
  excerpt,
  template,
  title,
  author,
  echo,
  coverPath,
  keeperName,
  keeperLabel,
  metaLine,
  locale,
  className = "",
  onClick,
  onKeyDown,
  dataTestId,
}: {
  excerpt: string;
  template: KeepsakeTemplate;
  title: string;
  author: string;
  echo?: string | null;
  coverPath?: string | null;
  keeperName?: string | null;
  keeperLabel?: string;
  metaLine?: string | null;
  locale: Locale;
  className?: string;
  onClick?: () => void;
  onKeyDown?: (e: KeyboardEvent) => void;
  dataTestId?: string;
}) {
  const coverUrl = useKeepsakeCoverUrl(coverPath);
  const tpl = getKeepsakePalette(template);
  const cleanEcho = echo?.trim() ? echo.trim() : null;
  const tier = keepsakeFontTier(excerpt, !!cleanEcho);
  const brand = locale === "bn" ? "গল্পনীড়" : "GolpoNeer";
  const interactive = typeof onClick === "function";

  return (
    <div
      data-testid={dataTestId}
      data-keepsake-card="true"
      data-keepsake-tier={tier.tier}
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
      {/* Optional softly blurred story cover + template tonal overlay */}
      {coverUrl && (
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
      )}

      {/* Subtle inner hairline frame */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-[2.6%] rounded-xl border"
        style={{ borderColor: tpl.frame }}
      />

      {/* Calm decorative opening quote mark pinned top-left */}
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
        {(keeperName || metaLine) && (
          <p
            className="mt-[1.1cqw] truncate font-sans leading-tight"
            style={{ fontSize: "2.0cqw", color: tpl.faint }}
          >
            {keeperName ? `${keeperLabel ?? "Kept by"} ${keeperName}` : metaLine}
          </p>
        )}
      </div>
    </div>
  );
}

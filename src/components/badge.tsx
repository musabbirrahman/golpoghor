import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useApp } from "../lib/app-context";
import { getBadgeDef, sortUserBadges } from "../lib/badges";
import type { BadgeId, Story, UserBadgeId } from "../lib/types";

/** Distinct crisp vector emblem per badge id — no emoji icons. */
function BadgeIcon({ id, className = "h-3 w-3" }: { id: BadgeId; className?: string }) {
  const props = {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    className,
    "aria-hidden": true,
  };
  switch (id) {
    case "founder":
      // Crown emblem
      return (
        <svg {...props} fill="currentColor" stroke="none">
          <path d="M3 18h18l-1.5-9.5-4.5 3.5L12 5l-3 7-4.5-3.5L3 18z" />
          <rect x="4" y="19.5" width="16" height="1.8" rx="0.9" />
        </svg>
      );
    case "admin":
      // Shield with check
      return (
        <svg {...props}>
          <path d="M12 3l7 3v6c0 4.5-3 8-7 9-4-1-7-4.5-7-9V6l7-3z" />
          <path d="M9 12l2 2 4-4" />
        </svg>
      );
    case "featured_writer":
      // 4-point star sparkle
      return (
        <svg {...props} fill="currentColor" stroke="none">
          <path d="M12 2.5l2.3 6.2L20.5 11l-6.2 2.3L12 19.5l-2.3-6.2L3.5 11l6.2-2.3L12 2.5z" />
        </svg>
      );
    case "anthology_winner":
      // Cup trophy emblem
      return (
        <svg {...props}>
          <path d="M7 4h10v5a5 5 0 0 1-10 0V4z" />
          <path d="M7 6H4.5a2 2 0 0 0 2 3.5H7M17 6h2.5a2 2 0 0 1-2 3.5H17" />
          <path d="M12 14v4M8.5 20h7" />
        </svg>
      );
    case "completed_novel":
      // Closed hardcover book with bookmark ribbon
      return (
        <svg {...props}>
          <path d="M5 4.5A2.5 2.5 0 0 1 7.5 2H19v19H7.5A2.5 2.5 0 0 1 5 18.5v-14z" />
          <path d="M5 17.5A2 2 0 0 1 7 15.5h12" />
          <path d="M10 2v6l2-1.5L14 8V2" />
        </svg>
      );
    case "consistent_writer":
      // Flame / steady rhythm mark
      return (
        <svg {...props}>
          <path d="M12 3c2 3 5 5.5 5 9.5a5 5 0 0 1-10 0c0-2.1 1-3.8 2-5 .3 1.4 1.1 2.2 2 2.5-.3-2.5.2-4.8 1-7z" />
        </svg>
      );
    case "first_100_writers":
      // Laurel medallion / seal
      return (
        <svg {...props}>
          <circle cx="12" cy="10" r="5.5" />
          <path d="M9 15l-1.5 6 4.5-2.5L16.5 21 15 15" />
        </svg>
      );
    case "translator":
    case "translated":
      // Twin-page translation glyph
      return (
        <svg {...props}>
          <path d="M4 6h8M8 4v2M5.5 6c.4 3 2.3 5.4 5 6.8" />
          <path d="M10 6c-.5 2.8-2.4 5.2-5 6.8" />
          <path d="M13 19l3.5-8 3.5 8M14.3 16.2h4.4" />
        </svg>
      );
    case "keepsake_maker":
      // Bookmark card with star
      return (
        <svg {...props}>
          <path d="M6 3.5h12v17l-6-4-6 4v-17z" />
          <circle cx="12" cy="9.5" r="1.5" fill="currentColor" stroke="none" />
        </svg>
      );
    case "encourager":
      // Speech bubble with heart dot
      return (
        <svg {...props}>
          <path d="M20 12c0 4-3.6 7-8 7-1.1 0-2.1-.2-3-.5L4 20l1.3-3.6A6.5 6.5 0 0 1 4 12c0-4 3.6-7 8-7s8 3 8 7z" />
          <path d="M9.5 11.5h5" />
        </svg>
      );
    case "first_story":
      // Feather nib / pen leaf
      return (
        <svg {...props}>
          <path d="M20 4c-6 0-11 4-13 10l-2 6 6-2c6-2 10-7 9-14z" />
          <path d="M5 19l7-7" />
        </svg>
      );
    case "readers_choice":
      return (
        <svg {...props} fill="currentColor" stroke="none">
          <path d="M12 2.8l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17l-5.6 3 1.1-6.2L3 9.4l6.2-.9L12 2.8z" />
        </svg>
      );
    case "most_loved":
      return (
        <svg {...props} fill="currentColor" stroke="none">
          <path d="M12 20.5s-7.5-4.7-9.2-9.2C1.6 8 3.6 4.5 7.1 4.5c2 0 3.6 1 4.9 2.6 1.3-1.6 2.9-2.6 4.9-2.6 3.5 0 5.5 3.5 4.3 6.8-1.7 4.5-9.2 9.2-9.2 9.2z" />
        </svg>
      );
    case "rising_writer":
      return (
        <svg {...props}>
          <polyline points="4 16 10 10 14 14 20 6" />
          <polyline points="15 6 20 6 20 11" />
        </svg>
      );
    case "top_writer":
      return (
        <svg {...props}>
          <path d="M8 4h8v5a4 4 0 0 1-8 0V4z" />
          <path d="M8 6H5a2 2 0 0 0 2 4h1M16 6h3a2 2 0 0 1-2 4h-1" />
          <path d="M12 13v4M9 20h6M10 17h4" />
        </svg>
      );
    case "popular_writer":
      return (
        <svg {...props}>
          <path d="M12 4.5c4.5 0 8 3.5 9 7.5-1 4-4.5 7.5-9 7.5S4 16 3 12c1-4 4.5-7.5 9-7.5z" />
          <circle cx="12" cy="12" r="2.8" />
        </svg>
      );
    default:
      return null;
  }
}

function computePopoverPos(
  el: HTMLElement,
  popHeight = 104
): { top: number; left: number; width: number } {
  const rect = el.getBoundingClientRect();
  const width = Math.min(260, window.innerWidth - 24);
  const left = Math.min(
    Math.max(12, rect.left + rect.width / 2 - width / 2),
    window.innerWidth - width - 12
  );
  const below = rect.bottom + 8;
  const top =
    below + popHeight <= window.innerHeight - 12
      ? below
      : Math.max(12, rect.top - popHeight - 8);
  return { top, left, width };
}

export function PremiumBadge({
  id,
  variant = "inline",
  interactive = true,
}: {
  id: BadgeId;
  variant?: "inline" | "showcase" | "icon";
  interactive?: boolean;
}) {
  const { t, locale } = useApp();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);

  // Refine anchor before browser paint using the popover's real height so
  // tall descriptions never clip off the bottom edge on first click.
  useLayoutEffect(() => {
    if (!open || !interactive) return;
    const el = btnRef.current;
    if (!el) return;
    const measuredH = popRef.current?.offsetHeight || 104;
    const next = computePopoverPos(el, measuredH);
    setPos((prev) =>
      prev && prev.top === next.top && prev.left === next.left && prev.width === next.width
        ? prev
        : next
    );
  }, [open, interactive, locale]);

  useEffect(() => {
    if (!open || !interactive) return;
    const updatePos = () => {
      const el = btnRef.current;
      if (!el) return;
      const measuredH = popRef.current?.offsetHeight || 104;
      setPos(computePopoverPos(el, measuredH));
    };
    const onDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (btnRef.current?.contains(target) || popRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onScroll = () => setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", updatePos);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", updatePos);
    };
  }, [open, interactive]);

  const def = getBadgeDef(id);
  if (!def) return null;

  const label = def.label[locale];
  const description = def.description[locale];
  const isShowcase = variant === "showcase";
  const isIconOnly = variant === "icon";

  const pillStyle: React.CSSProperties = isIconOnly
    ? {
        background: def.medallionBg,
        borderColor: def.border,
        color: def.medallionInk,
        boxShadow: `inset 0 1px 0 rgba(255, 255, 255, 0.45), 0 1px 2px rgba(28, 28, 28, 0.16)`,
      }
    : {
        background: def.bg,
        borderColor: def.border,
        color: def.text,
        boxShadow: `inset 0 1px 0 ${def.shine}, 0 1px 2px rgba(28, 28, 28, 0.08)`,
      };
  const medallionStyle: React.CSSProperties = {
    background: def.medallionBg,
    color: def.medallionInk,
    boxShadow: "inset 0 1px 0 rgba(255,255,255,0.35), 0 1px 1px rgba(0,0,0,0.14)",
  };

  const cls = isIconOnly
    ? "inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-transform duration-150 hover:scale-105"
    : isShowcase
      ? "inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full border py-1.5 pl-1.5 pr-3 text-xs font-semibold leading-none tracking-[0.01em] transition-transform duration-150 hover:-translate-y-0.5 sm:text-[13px]"
      : "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border py-[2px] pl-[2px] pr-2 text-[10px] font-semibold leading-none tracking-[0.01em] sm:text-[11px]";

  const content = isIconOnly ? (
    <BadgeIcon id={def.id} className="h-3 w-3" />
  ) : (
    <>
      <span
        className={`flex shrink-0 items-center justify-center rounded-full ${
          isShowcase ? "h-6 w-6" : "h-[16px] w-[16px] sm:h-[18px] sm:w-[18px]"
        }`}
        style={medallionStyle}
        aria-hidden
      >
        <BadgeIcon
          id={def.id}
          className={isShowcase ? "h-3.5 w-3.5" : "h-2.5 w-2.5 sm:h-[11px] sm:w-[11px]"}
        />
      </span>
      <span className="leading-none">{label}</span>
    </>
  );

  if (!interactive) {
    return (
      <span className={cls} style={pillStyle} title={description} data-badge={def.id}>
        {content}
      </span>
    );
  }

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (open) {
            setOpen(false);
            return;
          }
          const el = btnRef.current;
          if (!el) return;
          setPos(computePopoverPos(el));
          setOpen(true);
        }}
        title={description}
        aria-label={`${label}: ${description}`}
        aria-expanded={open}
        className={`${cls} cursor-pointer focus-visible:rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-river focus-visible:ring-offset-1`}
        style={pillStyle}
        data-badge={def.id}
      >
        {content}
      </button>
      {open &&
        pos !== null &&
        createPortal(
          <div
            ref={popRef}
            role="dialog"
            aria-label={t("badges", "badgeInfo")}
            className="fixed z-[70] rounded-xl border border-ink/15 bg-paper p-3.5 text-left shadow-lift"
            style={{ top: pos.top, left: pos.left, width: pos.width }}
          >
            <div className="flex items-center gap-2.5">
              <span
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full"
                style={medallionStyle}
                aria-hidden
              >
                <BadgeIcon id={def.id} className="h-4 w-4" />
              </span>
              <p className="font-serif text-sm font-bold text-ink">{label}</p>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-ink-soft">{description}</p>
          </div>,
          document.body
        )}
    </>
  );
}

/**
 * Renders priority-sorted user badges beside a display name. Returns null when
 * there are no badges so there is zero layout shift.
 */
export function UserBadgeList({
  badges,
  max,
  variant = "inline",
  className = "",
}: {
  badges?: readonly UserBadgeId[] | null;
  max?: number;
  variant?: "inline" | "showcase" | "icon";
  className?: string;
}) {
  if (!badges || badges.length === 0) return null;
  const sorted = sortUserBadges(badges);
  const shown = typeof max === "number" ? sorted.slice(0, max) : sorted;
  if (shown.length === 0) return null;
  return (
    <span className={`inline-flex flex-wrap items-center gap-1.5 ${className}`}>
      {shown.map((id) => (
        <PremiumBadge key={id} id={id} variant={variant} />
      ))}
    </span>
  );
}

/**
 * Story badge for translated stories. Driven strictly by story.origin_type === "translation".
 * Returns null otherwise (zero layout shift).
 */
export function StoryTranslatedBadge({
  story,
  interactive = true,
}: {
  story: Pick<Story, "origin_type">;
  interactive?: boolean;
}) {
  if (story.origin_type !== "translation") return null;
  return <PremiumBadge id="translated" variant="inline" interactive={interactive} />;
}

/**
 * Dedicated author-profile section (BN অর্জন / EN Achievements) displaying
 * every earned badge with its medallion and label. Returns null when empty.
 */
export function ProfileAchievements({
  badges,
}: {
  badges?: readonly UserBadgeId[] | null;
}) {
  const { t } = useApp();
  if (!badges || badges.length === 0) return null;
  const sorted = sortUserBadges(badges);
  if (sorted.length === 0) return null;
  return (
    <section
      className="mt-6 rounded-2xl border border-gold/25 bg-white/80 p-4 shadow-card sm:p-5"
      aria-labelledby="profile-achievements-heading"
    >
      <div className="flex items-center justify-between gap-2">
        <h2
          id="profile-achievements-heading"
          className="font-serif text-lg font-bold text-ink"
        >
          {t("badges", "achievements")}
        </h2>
      </div>
      <div className="mt-1.5 h-0.5 w-8 bg-gold" aria-hidden />
      <div className="mt-3.5 flex flex-wrap gap-2">
        {sorted.map((id) => (
          <PremiumBadge key={id} id={id} variant="showcase" />
        ))}
      </div>
    </section>
  );
}

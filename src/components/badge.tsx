import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useApp } from "../lib/app-context";
import { getBadgeDef, sortUserBadges, type BadgeDef, type BadgeShape } from "../lib/badges";
import { toBnDigits } from "../lib/utils";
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
      return (
        <svg {...props} fill="currentColor" stroke="none">
          <path d="M3 18h18l-1.5-9.5-4.5 3.5L12 5l-3 7-4.5-3.5L3 18z" />
          <rect x="4" y="19.5" width="16" height="1.8" rx="0.9" />
        </svg>
      );
    case "admin":
      return (
        <svg {...props}>
          <path d="M12 3l7 3v6c0 4.5-3 8-7 9-4-1-7-4.5-7-9V6l7-3z" />
          <path d="M9 12l2 2 4-4" />
        </svg>
      );
    case "streak_100":
      // Radiant crowned open-book sunburst
      return (
        <svg {...props} strokeWidth={1.9}>
          <path d="M12 3l1.4 3.1L16.5 5l-1 3.3" />
          <path d="M12 3l-1.4 3.1L7.5 5l1 3.3" />
          <path d="M2.5 11.5h2M19.5 11.5h2M12 1.8v1" />
          <path d="M12 12.2c-1.8-1.4-4.5-1.8-7.5-1.2v7.8c3-.6 5.7-.2 7.5 1.2 1.8-1.4 4.5-1.8 7.5-1.2V11c-3-.6-5.7-.2-7.5 1.2z" />
          <path d="M12 12.2v7.8" />
        </svg>
      );
    case "streak_30":
      // Open book under celestial halo
      return (
        <svg {...props}>
          <path d="M8.5 7.5a3.8 3.8 0 0 1 7 0" />
          <circle cx="12" cy="5.5" r="1.2" fill="currentColor" stroke="none" />
          <path d="M12 11.5c-1.8-1.3-4.3-1.6-7-1v7.5c2.7-.6 5.2-.3 7 1 1.8-1.3 4.3-1.6 7-1v-7.5c-2.7-.6-5.2-.3-7 1z" />
          <path d="M12 11.5V19" />
        </svg>
      );
    case "streak_7":
      // 7-ray rising sun over horizon
      return (
        <svg {...props}>
          <path d="M4 17.5h16" />
          <path d="M7.5 17.5a4.5 4.5 0 0 1 9 0" />
          <path d="M12 5v2.5M6.3 7.6l1.8 1.8M17.7 7.6l-1.8 1.8M4 13h2M18 13h2" />
        </svg>
      );
    case "streak_3":
      // 3-leaf gentle sprout
      return (
        <svg {...props}>
          <path d="M12 20V9" />
          <path d="M12 13c-3.5 0-6-2.2-6-5 3.5 0 6 2 6 5z" />
          <path d="M12 11c3.5 0 6-2.2 6-5-3.5 0-6 2-6 5z" />
          <path d="M12 9c-1.2-2.2-1.2-4 0-5.5 1.2 1.5 1.2 3.3 0 5.5z" fill="currentColor" stroke="none" />
        </svg>
      );
    case "bookworm":
      // 3-tier stacked hardcover books
      return (
        <svg {...props}>
          <rect x="4" y="4" width="16" height="4.2" rx="1" />
          <rect x="5.5" y="9.8" width="13" height="4.2" rx="1" />
          <rect x="3.5" y="15.6" width="17" height="4.4" rx="1" />
          <path d="M8 4v4.2M14.5 9.8V14M9.5 15.6V20" />
        </svg>
      );
    case "classic_lover":
      // Fluted classical scroll / heritage pillar
      return (
        <svg {...props}>
          <path d="M6.5 4h11a2 2 0 0 1 0 4h-11a2 2 0 0 1 0-4z" />
          <path d="M7.5 8v8M12 8v8M16.5 8v8" />
          <path d="M6.5 16h11a2 2 0 0 1 0 4h-11a2 2 0 0 1 0-4z" />
        </svg>
      );
    case "night_reader":
      // Crescent moon + star over book
      return (
        <svg {...props}>
          <path d="M15.8 4.5a5.5 5.5 0 1 0 3.7 9 4.5 4.5 0 0 1-3.7-9z" fill="currentColor" stroke="none" />
          <circle cx="17.8" cy="5.6" r="1.1" fill="currentColor" stroke="none" />
          <path d="M4 17.5c2.2-.8 4.8-.8 8 .8 3.2-1.6 5.8-1.6 8-.8" />
        </svg>
      );
    case "early_supporter":
      // Warm heritage lantern
      return (
        <svg {...props}>
          <path d="M9 5h6M10 5l-1 3h6l-1-3" />
          <rect x="7.5" y="8" width="9" height="9.5" rx="2" />
          <path d="M12 10.5v4.5M8.5 17.5h7M10 20h4" />
          <circle cx="12" cy="12.5" r="1.4" fill="currentColor" stroke="none" />
        </svg>
      );
    case "helpful_commenter":
      // Twin dialogue bubbles with gentle spark
      return (
        <svg {...props}>
          <path d="M18 9.5c0 3-2.9 5.5-6.5 5.5-.9 0-1.8-.2-2.6-.5L5.5 16l1-2.8A5.2 5.2 0 0 1 5 9.5C5 6.5 7.9 4 11.5 4S18 6.5 18 9.5z" />
          <path d="M19.5 14.5c0 2-1.7 3.7-4 4.2l.8 2.1-2.5-1.4c-.5.1-1 .1-1.5.1" />
          <circle cx="11.5" cy="9.5" r="1.2" fill="currentColor" stroke="none" />
        </svg>
      );
    case "keepsake_curator":
      // Ornate diamond-framed quote jewel
      return (
        <svg {...props}>
          <path d="M12 3l8 9-8 9-8-9 8-9z" />
          <path d="M9.5 11.2h2v2.4h-2zM12.5 11.2h2v2.4h-2z" fill="currentColor" stroke="none" />
        </svg>
      );
    case "featured_writer":
      return (
        <svg {...props} fill="currentColor" stroke="none">
          <path d="M12 2.5l2.3 6.2L20.5 11l-6.2 2.3L12 19.5l-2.3-6.2L3.5 11l6.2-2.3L12 2.5z" />
        </svg>
      );
    case "anthology_champion":
      // Crowned trophy with triple star accent
      return (
        <svg {...props} strokeWidth={1.85}>
          <path d="M7.5 7.5h9v4a4.5 4.5 0 0 1-9 0v-4z" />
          <path d="M7.5 8.5H5a2 2 0 0 0 2 3h.5M16.5 8.5H19a2 2 0 0 1-2 3h-.5" />
          <path d="M12 16v3.5M8.8 20.5h6.4" />
          <path d="M12 2.2l.8 1.7 1.8.2-1.3 1.2.3 1.8L12 6.2l-1.6.9.3-1.8-1.3-1.2 1.8-.2L12 2.2z" fill="currentColor" stroke="none" />
        </svg>
      );
    case "anthology_winner":
      return (
        <svg {...props}>
          <path d="M7 4h10v5a5 5 0 0 1-10 0V4z" />
          <path d="M7 6H4.5a2 2 0 0 0 2 3.5H7M17 6h2.5a2 2 0 0 1-2 3.5H17" />
          <path d="M12 14v4M8.5 20h7" />
        </svg>
      );
    case "completed_novel":
      return (
        <svg {...props}>
          <path d="M5 4.5A2.5 2.5 0 0 1 7.5 2H19v19H7.5A2.5 2.5 0 0 1 5 18.5v-14z" />
          <path d="M5 17.5A2 2 0 0 1 7 15.5h12" />
          <path d="M10 2v6l2-1.5L14 8V2" />
        </svg>
      );
    case "consistent_writer":
      return (
        <svg {...props}>
          <path d="M12 3c2 3 5 5.5 5 9.5a5 5 0 0 1-10 0c0-2.1 1-3.8 2-5 .3 1.4 1.1 2.2 2 2.5-.3-2.5.2-4.8 1-7z" />
        </svg>
      );
    case "first_100_writers":
      return (
        <svg {...props}>
          <circle cx="12" cy="10" r="5.5" />
          <path d="M9 15l-1.5 6 4.5-2.5L16.5 21 15 15" />
        </svg>
      );
    case "translator":
    case "translated":
      return (
        <svg {...props}>
          <path d="M4 6h8M8 4v2M5.5 6c.4 3 2.3 5.4 5 6.8" />
          <path d="M10 6c-.5 2.8-2.4 5.2-5 6.8" />
          <path d="M13 19l3.5-8 3.5 8M14.3 16.2h4.4" />
        </svg>
      );
    case "keepsake_maker":
      return (
        <svg {...props}>
          <path d="M6 3.5h12v17l-6-4-6 4v-17z" />
          <circle cx="12" cy="9.5" r="1.5" fill="currentColor" stroke="none" />
        </svg>
      );
    case "encourager":
      return (
        <svg {...props}>
          <path d="M20 12c0 4-3.6 7-8 7-1.1 0-2.1-.2-3-.5L4 20l1.3-3.6A6.5 6.5 0 0 1 4 12c0-4 3.6-7 8-7s8 3 8 7z" />
          <path d="M9.5 11.5h5" />
        </svg>
      );
    case "first_story":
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

/** Generate the exact SVG silhouette path for each badge shape (viewBox 0 0 40 40). */
function shapePath(shape: BadgeShape): string {
  switch (shape) {
    case "sunburst": {
      // 16-point imperial sunburst medallion
      const pts: string[] = [];
      for (let i = 0; i < 32; i++) {
        const r = i % 2 === 0 ? 19.2 : 15.6;
        const a = (i * Math.PI) / 16 - Math.PI / 2;
        pts.push(`${(20 + r * Math.cos(a)).toFixed(2)},${(20 + r * Math.sin(a)).toFixed(2)}`);
      }
      return `M${pts.join("L")}Z`;
    }
    case "imperial_star": {
      // 8-point royal compass star for supreme anthology champion
      const pts: string[] = [];
      for (let i = 0; i < 16; i++) {
        const r = i % 2 === 0 ? 19.0 : 12.6;
        const a = (i * Math.PI) / 8 - Math.PI / 2;
        pts.push(`${(20 + r * Math.cos(a)).toFixed(2)},${(20 + r * Math.sin(a)).toFixed(2)}`);
      }
      return `M${pts.join("L")}Z`;
    }
    case "crown_crest":
      return "M20 2.2L26.5 7.5L35 6L36.8 15L35.5 28L20 38L4.5 28L3.2 15L5 6L13.5 7.5Z";
    case "shield":
      return "M20 2.5L35.5 7.8V19.5C35.5 28.8 29.2 34.4 20 38C10.8 34.4 4.5 28.8 4.5 19.5V7.8L20 2.5Z";
    case "diamond":
      return "M20 1.8L38.2 20L20 38.2L1.8 20Z";
    case "octagon":
      return "M13.2 2.8H26.8L37.2 13.2V26.8L26.8 37.2H13.2L2.8 26.8V13.2Z";
    case "hexagon":
      return "M20 2L35.8 11V29L20 38L4.2 29V11Z";
    case "rosette": {
      const pts: string[] = [];
      for (let i = 0; i < 24; i++) {
        const r = i % 2 === 0 ? 18.8 : 16.0;
        const a = (i * Math.PI) / 12 - Math.PI / 2;
        pts.push(`${(20 + r * Math.cos(a)).toFixed(2)},${(20 + r * Math.sin(a)).toFixed(2)}`);
      }
      return `M${pts.join("L")}Z`;
    }
    case "crescent_seal":
      return "M20 2.5A17.5 17.5 0 1 1 2.5 20A17.5 17.5 0 0 1 20 2.5Z";
    case "ribbon_tag":
      return "M7 3H33C35.2 3 37 4.8 37 7V26.5L20 37.5L3 26.5V7C3 4.8 4.8 3 7 3Z";
    case "teardrop_flame":
      return "M20 2C27 10 35.5 16.5 35.5 24.5C35.5 32.5 28.6 38 20 38C11.4 38 4.5 32.5 4.5 24.5C4.5 16.5 13 10 20 2Z";
    case "rounded_squircle":
      return "M11.5 3H28.5C33.5 3 37 6.5 37 11.5V28.5C37 33.5 33.5 37 28.5 37H11.5C6.5 37 3 33.5 3 28.5V11.5C3 6.5 6.5 3 11.5 3Z";
    case "chat_crest":
      return "M8.5 4H31.5C35.1 4 38 6.9 38 10.5V24.5C38 28.1 35.1 31 31.5 31H17.5L9 37.5V31H8.5C4.9 31 2 28.1 2 24.5V10.5C2 6.9 4.9 4 8.5 4Z";
  }
}

/** Crafted shaped SVG medallion with bevel rim, 3-stop gradient, specular sheen, and filigree. */
function BadgeMedallionIconSized({
  def,
  size,
  withGlow = true,
}: {
  def: BadgeDef;
  size: number;
  withGlow?: boolean;
}) {
  const uid = useId().replace(/:/g, "");
  const gradId = `bm-g-${uid}`;
  const sheenId = `bm-s-${uid}`;
  const clipId = `bm-c-${uid}`;
  const d = shapePath(def.shape);
  const iconPx = Math.round(size * (def.shape === "sunburst" || def.shape === "diamond" ? 0.48 : 0.52));
  const iconStyle: React.CSSProperties = {
    width: iconPx,
    height: iconPx,
    color: def.medallionInk,
    transform:
      def.shape === "teardrop_flame"
        ? "translateY(10%)"
        : def.shape === "chat_crest"
          ? "translateY(-9%)"
          : def.shape === "ribbon_tag"
            ? "translateY(-6%)"
            : undefined,
  };

  return (
    <span
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{
        width: size,
        height: size,
        filter: withGlow ? `drop-shadow(${def.glow.split(",")[0].trim()})` : undefined,
      }}
      aria-hidden
    >
      <svg width={size} height={size} viewBox="0 0 40 40" className="block" aria-hidden>
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={def.medallionGrad[0]} />
            <stop offset="52%" stopColor={def.medallionGrad[1]} />
            <stop offset="100%" stopColor={def.medallionGrad[2]} />
          </linearGradient>
          <linearGradient id={sheenId} x1="15%" y1="0%" x2="85%" y2="65%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.48" />
            <stop offset="55%" stopColor="#FFFFFF" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </linearGradient>
          <clipPath id={clipId}>
            <path d={d} />
          </clipPath>
        </defs>

        <path d={d} fill={`url(#${gradId})`} stroke={def.rimColor} strokeWidth="2.1" strokeLinejoin="round" />

        {def.filigree === "double" && (
          <path
            d={d}
            fill="none"
            stroke={def.rimColor}
            strokeOpacity="0.58"
            strokeWidth="0.95"
            transform="translate(20 20) scale(0.79) translate(-20 -20)"
          />
        )}
        {def.filigree === "inner" && (
          <circle
            cx="20"
            cy={def.shape === "teardrop_flame" ? 23.5 : 20}
            r="12.2"
            fill="none"
            stroke={def.rimColor}
            strokeOpacity="0.44"
            strokeWidth="0.85"
          />
        )}
        {def.filigree === "rays" && (
          <g stroke={def.rimColor} strokeOpacity="0.52" strokeWidth="1.05">
            <circle cx="20" cy="20" r="13" fill="none" />
            <line x1="20" y1="4.2" x2="20" y2="7.2" />
            <line x1="20" y1="32.8" x2="20" y2="35.8" />
            <line x1="4.2" y1="20" x2="7.2" y2="20" />
            <line x1="32.8" y1="20" x2="35.8" y2="20" />
          </g>
        )}
        {def.filigree === "dots" && (
          <circle
            cx="20"
            cy={def.shape === "chat_crest" ? 17.5 : 20}
            r="12.8"
            fill="none"
            stroke={def.rimColor}
            strokeOpacity="0.58"
            strokeWidth="1.1"
            strokeDasharray="1.4 3.2"
            strokeLinecap="round"
          />
        )}

        <g clipPath={`url(#${clipId})`}>
          <ellipse cx="14" cy="8.5" rx="18" ry="11" fill={`url(#${sheenId})`} />
        </g>
      </svg>
      <span
        className="pointer-events-none absolute flex items-center justify-center"
        style={iconStyle}
      >
        <BadgeIcon id={def.id} className="h-full w-full" />
      </span>
    </span>
  );
}

function computePopoverPos(
  el: HTMLElement,
  popHeight = 112
): { top: number; left: number; width: number } {
  const rect = el.getBoundingClientRect();
  const width = Math.min(276, window.innerWidth - 24);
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
  anthologyWins,
}: {
  id: BadgeId;
  variant?: "inline" | "showcase" | "icon";
  interactive?: boolean;
  anthologyWins?: number;
}) {
  const { t, locale } = useApp();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (!open || !interactive) return;
    const el = btnRef.current;
    if (!el) return;
    const measuredH = popRef.current?.offsetHeight || 112;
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
      const measuredH = popRef.current?.offsetHeight || 112;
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
  const isSupreme = def.tier === "supreme";
  const showWinCount =
    (def.id === "anthology_winner" || def.id === "anthology_champion") &&
    typeof anthologyWins === "number" &&
    anthologyWins >= 2;
  const winMult = showWinCount
    ? `×${locale === "bn" ? toBnDigits(anthologyWins) : String(anthologyWins)}`
    : null;
  const winSummary =
    (def.id === "anthology_winner" || def.id === "anthology_champion") &&
    typeof anthologyWins === "number" &&
    anthologyWins >= 1
      ? t("anthology", "badgeWinCount").replace(
          "{count}",
          locale === "bn" ? toBnDigits(anthologyWins) : String(anthologyWins)
        )
      : null;

  const pillStyle: React.CSSProperties = isIconOnly
    ? {}
    : {
        background: def.bg,
        borderColor: def.border,
        color: def.text,
        boxShadow: isSupreme
          ? def.glow
          : `inset 0 1px 0 ${def.shine}, 0 1px 3px rgba(28, 28, 28, 0.10)`,
      };

  const cls = isIconOnly
    ? `relative inline-flex shrink-0 items-center justify-center rounded-full transition-transform duration-150 hover:scale-110 ${
        isSupreme
          ? def.id === "anthology_champion"
            ? "badge-champion-glow"
            : "badge-supreme-glow"
          : ""
      }`
    : isShowcase
      ? `inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full border py-1.5 pl-1.5 pr-3.5 text-xs font-semibold leading-none transition-transform duration-150 hover:-translate-y-0.5 sm:text-[13px] ${def.pillClass}`
      : `inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border py-[2px] pl-[2px] pr-2 text-[10px] font-semibold leading-none sm:text-[11px] ${def.pillClass}`;

  const content = isIconOnly ? (
    <>
      <BadgeMedallionIconSized def={def} size={22} withGlow />
      {winMult && (
        <span
          className="absolute -bottom-1 -right-1.5 rounded-full border border-[#F0C860] bg-[#16362B] px-1 text-[8px] font-bold leading-tight text-[#FFF3CC]"
          aria-hidden
        >
          {winMult}
        </span>
      )}
    </>
  ) : (
    <>
      <BadgeMedallionIconSized
        def={def}
        size={isShowcase ? (isSupreme ? 30 : 28) : 18}
        withGlow={isShowcase}
      />
      <span className="leading-none">{label}</span>
      {winMult && (
        <span
          className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none ${
            isSupreme
              ? "bg-[#FFF3CC]/20 text-[#FFF3CC] ring-1 ring-[#F0C860]/50"
              : "bg-ink/10 text-ink"
          }`}
        >
          {winMult}
        </span>
      )}
    </>
  );

  if (!interactive) {
    return (
      <span
        className={cls}
        style={pillStyle}
        title={description}
        data-badge={def.id}
        data-badge-shape={def.shape}
      >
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
        data-badge-shape={def.shape}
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
            className={`fixed z-[70] rounded-2xl border bg-paper p-4 text-left shadow-lift ${
              isSupreme ? "badge-supreme-glow" : ""
            }`}
            style={{
              top: pos.top,
              left: pos.left,
              width: pos.width,
              borderColor: def.border,
            }}
          >
            <div className="flex items-center gap-3">
              <BadgeMedallionIconSized def={def} size={38} withGlow />
              <div className="min-w-0">
                <p className="font-serif text-sm font-bold text-ink">
                  {label}
                  {winMult ? ` ${winMult}` : ""}
                </p>
                {def.tier === "supreme" && (
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-gold">
                    {locale === "bn" ? "সর্বোচ্চ সম্মাননা" : "Supreme Honor"}
                  </p>
                )}
              </div>
            </div>
            <p className="mt-2.5 text-xs leading-relaxed text-ink-soft">{description}</p>
            {winSummary && (
              <p className="mt-2 rounded-lg bg-gold-soft/60 px-2.5 py-1.5 text-[11px] font-semibold text-ink">
                {winSummary}
              </p>
            )}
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
  anthologyWins,
}: {
  badges?: readonly UserBadgeId[] | null;
  max?: number;
  variant?: "inline" | "showcase" | "icon";
  className?: string;
  anthologyWins?: number;
}) {
  if (!badges || badges.length === 0) return null;
  const sorted = sortUserBadges(badges);
  const shown = typeof max === "number" ? sorted.slice(0, max) : sorted;
  if (shown.length === 0) return null;
  return (
    <span className={`inline-flex flex-wrap items-center gap-1.5 ${className}`}>
      {shown.map((id) => (
        <PremiumBadge key={id} id={id} variant={variant} anthologyWins={anthologyWins} />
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
 * every earned badge with its unique shaped medallion and label. Returns null when empty.
 */
export function ProfileAchievements({
  badges,
  anthologyWins,
}: {
  badges?: readonly UserBadgeId[] | null;
  anthologyWins?: number;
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
      <div className="mt-3.5 flex flex-wrap gap-2.5">
        {sorted.map((id) => (
          <PremiumBadge key={id} id={id} variant="showcase" anthologyWins={anthologyWins} />
        ))}
      </div>
    </section>
  );
}

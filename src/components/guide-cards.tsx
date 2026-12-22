import { Link } from "react-router-dom";
import { Badge } from "./ui";
import type { CoverVariant, HubCardData } from "../lib/guide-cards";

export function GuideCoverPanel({
  title,
  author,
  kindLabel,
  variant,
  size = "hero",
  className = "",
}: {
  title: string;
  author: string;
  kindLabel: string;
  variant: CoverVariant;
  size?: "hero" | "card" | "thumb";
  className?: string;
}) {
  const styles: Record<
    CoverVariant,
    { surface: string; frame: string; ornament: string; eyebrow: string; author: string }
  > = {
    river: {
      surface: "bg-gradient-to-br from-river via-river to-river-dark text-paper",
      frame: "border-gold/40",
      ornament: "text-gold-soft",
      eyebrow: "text-gold-soft/90",
      author: "text-paper/85",
    },
    paper: {
      surface: "bg-gradient-to-br from-paper via-paper-dark to-paper-deep text-ink",
      frame: "border-gold/55",
      ornament: "text-river",
      eyebrow: "text-river-dark",
      author: "text-ink-soft",
    },
    ink: {
      surface: "bg-gradient-to-br from-ink via-[#2D3E39] to-river-dark text-paper",
      frame: "border-gold/45",
      ornament: "text-gold-soft",
      eyebrow: "text-gold-soft/90",
      author: "text-paper/85",
    },
  };
  const sizes: Record<
    "hero" | "card" | "thumb",
    {
      frame: string;
      body: string;
      top: string;
      ornament: string;
      eyebrow: string;
      titleWrap: string;
      title: string;
      rule: string;
      author: string;
    }
  > = {
    hero: {
      frame: "inset-2.5 rounded-lg",
      body: "p-5",
      top: "space-y-1.5",
      ornament: "text-lg",
      eyebrow: "text-[11px]",
      titleWrap: "my-auto py-2",
      title: "text-lg sm:text-xl",
      rule: "mt-3 w-8",
      author: "text-xs",
    },
    card: {
      frame: "inset-2 rounded-lg",
      body: "p-3.5",
      top: "space-y-1",
      ornament: "text-sm",
      eyebrow: "text-[10px] leading-tight",
      titleWrap: "my-auto py-1",
      title: "text-sm sm:text-base",
      rule: "mt-2 w-6",
      author: "text-[10px]",
    },
    thumb: {
      frame: "inset-1.5 rounded-md",
      body: "p-2 sm:p-2.5",
      top: "space-y-0.5",
      ornament: "text-xs",
      eyebrow: "text-[9px] leading-tight",
      titleWrap: "my-auto py-0.5",
      title: "text-[11px] sm:text-[13px]",
      rule: "mt-1.5 w-5",
      author: "text-[9px] leading-tight",
    },
  };
  const s = styles[variant];
  const sz = sizes[size];
  return (
    <div
      className={`relative aspect-[3/4] overflow-hidden rounded-xl ${s.surface} ${className}`}
      aria-hidden="true"
    >
      <div className="pointer-events-none absolute inset-y-0 left-0 w-3 bg-gradient-to-r from-black/20 via-white/10 to-transparent" />
      <div className={`pointer-events-none absolute border ${sz.frame} ${s.frame}`} />
      <div className={`relative flex h-full flex-col justify-between text-center ${sz.body}`}>
        <div className={sz.top}>
          <div className={`font-serif leading-none ${sz.ornament} ${s.ornament}`}>❦</div>
          <p className={`break-words font-medium ${sz.eyebrow} ${s.eyebrow}`}>{kindLabel}</p>
        </div>
        <div className={sz.titleWrap}>
          <p className={`break-words font-serif font-bold leading-snug ${sz.title}`}>
            {title}
          </p>
          <div className={`mx-auto h-px bg-gold ${sz.rule}`} />
        </div>
        <p className={`break-words font-medium leading-snug ${sz.author} ${s.author}`}>
          {author}
        </p>
      </div>
    </div>
  );
}

export function PopularGuideCard({
  card,
  locale,
}: {
  card: HubCardData;
  locale: "bn" | "en";
}) {
  return (
    <Link
      to={card.to}
      className="group flex h-full w-full min-w-0 flex-col overflow-hidden rounded-2xl border border-ink/5 bg-white shadow-card transition-all hover:border-river/25 hover:shadow-lift"
    >
      <div className="bg-gradient-to-b from-sage/75 via-paper/50 to-white px-5 pb-4 pt-5">
        <GuideCoverPanel
          title={card.title[locale]}
          author={card.author[locale]}
          kindLabel={card.kindLabel[locale]}
          variant={card.variant}
          size="card"
          className="mx-auto w-32 shadow-lift transition-transform duration-300 group-hover:-translate-y-0.5 sm:w-36"
        />
      </div>
      <div className="flex flex-1 flex-col px-5 pb-5 pt-1">
        <div>
          <Badge tone={card.kind === "book" ? "river" : "gold"}>
            {card.badge[locale]}
          </Badge>
        </div>
        <h3 className="mt-2.5 break-words font-serif text-xl font-bold leading-snug text-ink group-hover:text-river-dark">
          {card.title[locale]}
        </h3>
        <p className="mt-1 break-words text-sm font-medium text-ink-faint">
          {card.author[locale]}
        </p>
        <p className="mt-2 break-words text-sm leading-relaxed text-ink-soft">
          {card.hook[locale]}
        </p>
      </div>
    </Link>
  );
}

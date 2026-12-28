import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";
import { Link, useParams } from "react-router-dom";
import { useApp } from "../lib/app-context";
import { Layout } from "../components/layout";
import { Badge, ButtonLink, EmptyState } from "../components/ui";
import { usePageMeta, useJsonLd } from "../lib/page-meta";
import {
  APP_PAGE,
  BOOKS_INDEX,
  BOOK_GUIDES,
  BOOK_ORDER,
  CHARACTERS_INDEX,
  CHARACTER_GUIDES,
  CHARACTER_ORDER,
  GUIDES_HUB,
  TOPIC_GUIDES,
  TOPIC_GUIDE_ORDER,
  READING_PATHS,
  READING_PATH_ORDER,
  resolveReadingPathStep,
  type BookGuide,
  type CharacterGuide,
  type GuideFact,
  type GuideFaq,
  type GuideLink,
  type GuidePage,
  type GuideQuote,
  type GuideSection,
  type Localized,
} from "../lib/guides";
import { coverVariantFor, resolveGuideCard, type HubCardData } from "../lib/guide-cards";
import { GuideCoverPanel, PopularGuideCard } from "../components/guide-cards";

/**
 * Book & character guide pages (/books/*, /characters/*, /app).
 *
 * These URLs are inherited from golponeer.com's previous owner and
 * still rank in Google (অপেক্ষা ~3.7, শেষের কবিতা ~4.5, হিমু চরিত্র
 * ~4.2 as of 2026-12-14). Serving real guide content here captures
 * that equity; api/prerender.js mirrors this render (Bangla) for
 * search indexers from the generated api/guides-data.js copy.
 */

const SITE = "https://golponeer.com";
const BN_DIGITS = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"];

function guideBrand(locale: "bn" | "en"): string {
  return locale === "bn" ? "গল্পনীড়" : "GolpoNeer";
}

function localizeDigits(value: string, locale: "bn" | "en"): string {
  if (locale !== "bn") return value;
  return value.replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)]);
}

function authorPageFor(kind: "book" | "character", slug: string): string | undefined {
  const match = GUIDES_HUB.authors.find((a) =>
    a.guides.some((g) => g.kind === kind && g.slug === slug),
  );
  return match?.authorPage;
}

function monogramFor(name: string): string {
  const cleaned = name.trim().replace(/^(?:আর\s+|And\s+)/, "").trim();
  const first = Array.from(cleaned)[0];
  return first ? first.toUpperCase() : "গ";
}

function CalendarIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="3" y="4" width="18" height="18" rx="2" />
      <line x1="16" y1="2" x2="16" y2="6" />
      <line x1="8" y1="2" x2="8" y2="6" />
      <line x1="3" y1="10" x2="21" y2="10" />
    </svg>
  );
}

function BookIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
      <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
    </svg>
  );
}

function PagesIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="16" y1="13" x2="8" y2="13" />
      <line x1="16" y1="17" x2="8" y2="17" />
    </svg>
  );
}

function TagIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
      <line x1="7" y1="7" x2="7.01" y2="7" />
    </svg>
  );
}

function GlobeIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="12" cy="12" r="10" />
      <line x1="2" y1="12" x2="22" y2="12" />
      <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
    </svg>
  );
}

function AuthorIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
      <circle cx="12" cy="7" r="4" />
    </svg>
  );
}

function ChevronDownIcon({ className = "" }: { className?: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <polyline points="6 9 12 15 18 9" />
    </svg>
  );
}

function ArrowRightIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <line x1="5" y1="12" x2="19" y2="12" />
      <polyline points="12 5 19 12 12 19" />
    </svg>
  );
}

interface HeroMetaItem {
  key: string;
  icon: ReactNode;
  text: string;
}

function factByEnLabel(facts: GuideFact[], labelEn: string): GuideFact | undefined {
  return facts.find((f) => f.label.en === labelEn);
}

function extractHeroMeta(
  kind: "book" | "character",
  facts: GuideFact[],
  locale: "bn" | "en",
  year?: string,
): HeroMetaItem[] {
  const items: HeroMetaItem[] = [];
  if (kind === "book") {
    if (year) {
      items.push({
        key: "year",
        icon: <CalendarIcon />,
        text: localizeDigits(year, locale),
      });
    }
    const pages = factByEnLabel(facts, "Pages");
    const bookCount = factByEnLabel(facts, "Number of books");
    if (pages) {
      const val = pages.value[locale];
      items.push({
        key: "pages",
        icon: <PagesIcon />,
        text: locale === "bn" ? `${val} পৃষ্ঠা` : `${val} pages`,
      });
    } else if (bookCount) {
      items.push({
        key: "bookCount",
        icon: <PagesIcon />,
        text: bookCount.value[locale],
      });
    }
    const type = factByEnLabel(facts, "Type");
    if (type) {
      items.push({
        key: "type",
        icon: <TagIcon />,
        text: type.value[locale],
      });
    }
    const onSite = factByEnLabel(facts, "On GolpoNeer");
    if (onSite) {
      items.push({
        key: "onSite",
        icon: <BookIcon />,
        text: onSite.value[locale],
      });
    }
    items.push({
      key: "lang",
      icon: <GlobeIcon />,
      text: locale === "bn" ? "বাংলা" : "Bangla",
    });
  } else {
    const firstApp = factByEnLabel(facts, "First appearance");
    if (firstApp) {
      items.push({
        key: "firstApp",
        icon: <CalendarIcon />,
        text: firstApp.value[locale],
      });
    }
    const count = factByEnLabel(facts, "Novels") ?? factByEnLabel(facts, "Books");
    if (count) {
      items.push({
        key: "count",
        icon: <BookIcon />,
        text: count.value[locale],
      });
    }
  }
  return items;
}

interface RelatedMeta {
  badge: Localized;
  tone: "river" | "gold";
  hook: Localized;
}

function resolveRelatedMeta(to: string): RelatedMeta | null {
  if (to.startsWith("/books/")) {
    const slug = to.slice("/books/".length);
    if (slug && !slug.includes("/") && Object.hasOwn(BOOK_GUIDES, slug)) {
      return {
        badge: { bn: "বই", en: "Book" },
        tone: "river",
        hook: BOOK_GUIDES[slug].hook,
      };
    }
  }
  if (to.startsWith("/characters/")) {
    const slug = to.slice("/characters/".length);
    if (slug && !slug.includes("/") && Object.hasOwn(CHARACTER_GUIDES, slug)) {
      return {
        badge: { bn: "চরিত্র", en: "Character" },
        tone: "gold",
        hook: CHARACTER_GUIDES[slug].hook,
      };
    }
  }
  if (to.startsWith("/guides/")) {
    const slug = to.slice("/guides/".length);
    if (slug && !slug.includes("/") && Object.hasOwn(TOPIC_GUIDES, slug)) {
      return {
        badge: TOPIC_GUIDES[slug].badge,
        tone: "gold",
        hook: TOPIC_GUIDES[slug].hook,
      };
    }
  }
  return null;
}

interface CharacterEntry {
  name: string;
  desc: string;
}

function parseCharacterEntries(
  section: GuideSection,
  locale: "bn" | "en",
): CharacterEntry[] | null {
  if (
    section.h.en !== "Main characters" &&
    section.h.en !== "People in Himu's world" &&
    section.h.en !== "People in Misir Ali's world"
  ) {
    return null;
  }
  const nonEmptyParas = section.paras.map((p) => p[locale].trim()).filter(Boolean);
  if (nonEmptyParas.length >= 2) {
    const paraEntries: CharacterEntry[] = [];
    let allMatched = true;
    for (const text of nonEmptyParas) {
      const dashIdx = text.indexOf(" — ");
      if (dashIdx > 0 && dashIdx <= 44 && !/[।.]/.test(text.slice(0, dashIdx))) {
        paraEntries.push({
          name: text.slice(0, dashIdx).trim(),
          desc: text.slice(dashIdx + 3).trim(),
        });
      } else {
        allMatched = false;
        break;
      }
    }
    if (allMatched && paraEntries.length >= 2) return paraEntries;
  }
  const entries: CharacterEntry[] = [];
  for (const text of nonEmptyParas) {
    const sentences = text.split(/(?<=[।.])\s+/);
    for (const raw of sentences) {
      const sentence = raw.trim();
      if (!sentence) continue;
      const dashIdx = sentence.indexOf(" — ");
      if (dashIdx > 0 && dashIdx <= 36 && !/[।.]/.test(sentence.slice(0, dashIdx))) {
        entries.push({
          name: sentence.slice(0, dashIdx).trim(),
          desc: sentence.slice(dashIdx + 3).trim(),
        });
        continue;
      }
      if (locale === "en") {
        const andMatch = sentence.match(/^(And [^,]{1,28}),\s+(.+)$/);
        if (andMatch) {
          entries.push({
            name: andMatch[1].trim(),
            desc: andMatch[2].trim(),
          });
          continue;
        }
      }
      if (entries.length > 0) {
        entries[entries.length - 1].desc += ` ${sentence}`;
      } else {
        return null;
      }
    }
  }
  return entries.length >= 2 ? entries : null;
}

function faqNode(faq: GuideFaq[], locale: "bn" | "en") {
  if (!faq.length) return null;
  return {
    "@type": "FAQPage",
    mainEntity: faq.map((f) => ({
      "@type": "Question",
      name: f.q[locale],
      acceptedAnswer: { "@type": "Answer", text: f.a[locale] },
    })),
  };
}

function breadcrumbNode(items: { name: string; path: string }[]) {
  return {
    "@type": "BreadcrumbList",
    itemListElement: items.map((it, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: it.name,
      item: SITE + it.path,
    })),
  };
}

function GuideBreadcrumb({
  title,
  homeLabel,
  guidesLabel,
}: {
  title: string;
  homeLabel: string;
  guidesLabel: string;
}) {
  return (
    <nav
      aria-label="Breadcrumb"
      className="mt-4 flex min-w-0 items-center gap-1.5 text-sm text-ink-faint sm:mt-6"
    >
      <Link to="/" className="shrink-0 hover:text-river hover:underline">
        {homeLabel}
      </Link>
      <span aria-hidden className="shrink-0 text-ink-faint/70">
        ›
      </span>
      <Link to="/guides" className="shrink-0 hover:text-river hover:underline">
        {guidesLabel}
      </Link>
      <span aria-hidden className="shrink-0 text-ink-faint/70">
        ›
      </span>
      <span className="min-w-0 truncate font-semibold text-ink" aria-current="page">
        {title}
      </span>
    </nav>
  );
}

function MobileStickyReadBar({
  cta,
  locale,
  heroCtaRef,
  endCtaRef,
}: {
  cta?: GuideLink;
  locale: "bn" | "en";
  heroCtaRef: RefObject<HTMLDivElement | null>;
  endCtaRef: RefObject<HTMLDivElement | null>;
}) {
  const [heroVisible, setHeroVisible] = useState(true);
  const [endVisible, setEndVisible] = useState(false);
  const [nearBottom, setNearBottom] = useState(false);

  useEffect(() => {
    if (!cta) return;
    const isInViewport = (el: HTMLElement | null) => {
      if (!el) return false;
      const rect = el.getBoundingClientRect();
      return rect.bottom > 0 && rect.top < window.innerHeight;
    };
    const update = () => {
      setHeroVisible(isInViewport(heroCtaRef.current));
      setEndVisible(isInViewport(endCtaRef.current));
      const doc = document.documentElement;
      setNearBottom(doc.scrollHeight - (window.scrollY + window.innerHeight) < 260);
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    const ro = new ResizeObserver(update);
    ro.observe(document.body);

    let io: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined") {
      io = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.target === heroCtaRef.current) setHeroVisible(entry.isIntersecting);
            if (entry.target === endCtaRef.current) setEndVisible(entry.isIntersecting);
          }
        },
        { threshold: 0 },
      );
      if (heroCtaRef.current) io.observe(heroCtaRef.current);
      if (endCtaRef.current) io.observe(endCtaRef.current);
    }

    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      ro.disconnect();
      io?.disconnect();
    };
  }, [cta, heroCtaRef, endCtaRef]);

  if (!cta || heroVisible || endVisible || nearBottom) return null;

  return (
    <div className="fixed inset-x-3 bottom-[66px] z-30 rounded-2xl border border-ink/10 bg-sage/95 p-2 shadow-lift backdrop-blur md:hidden">
      <Link
        to={cta.to}
        className="flex w-full items-center justify-center rounded-xl bg-river px-3 py-2.5 text-center text-[13px] font-medium leading-snug text-white transition-colors hover:bg-river-dark"
      >
        {cta.label[locale]}
      </Link>
    </div>
  );
}

function Sections({
  sections,
  locale,
  divided = false,
}: {
  sections: GuideSection[];
  locale: "bn" | "en";
  divided?: boolean;
}) {
  return (
    <>
      {sections.map((s) => {
        const entries = divided ? parseCharacterEntries(s, locale) : null;
        return (
          <section
            key={s.h.en}
            className={divided ? "mt-7 border-t border-ink/10 pt-7" : "mt-7"}
          >
            <h2 className="font-serif text-xl font-bold text-ink sm:text-2xl">
              {s.h[locale]}
            </h2>
            {divided && <div className="mt-2 h-0.5 w-10 bg-gold" aria-hidden />}
            {entries ? (
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {entries.map((entry) => (
                  <article
                    key={entry.name}
                    className="flex min-w-0 flex-col rounded-xl border border-ink/10 bg-paper/55 p-4"
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-river-soft font-serif text-sm font-bold text-river-dark"
                        aria-hidden
                      >
                        {monogramFor(entry.name)}
                      </span>
                      <h3 className="min-w-0 break-words font-serif text-base font-bold text-ink">
                        {entry.name}
                      </h3>
                    </div>
                    <p className="mt-2 break-words text-sm leading-relaxed text-ink-soft">
                      {entry.desc}
                    </p>
                  </article>
                ))}
              </div>
            ) : (
              s.paras.map((para, i) => (
                <p
                  key={i}
                  className={
                    divided
                      ? "mt-3.5 text-[15px] leading-[1.85] text-ink-soft sm:text-base"
                      : "mt-2 leading-relaxed text-ink-soft"
                  }
                >
                  {para[locale]}
                </p>
              ))
            )}
          </section>
        );
      })}
    </>
  );
}

function Quotes({
  quotes,
  locale,
  divided = false,
}: {
  quotes: GuideQuote[];
  locale: "bn" | "en";
  divided?: boolean;
}) {
  if (!quotes.length) return null;
  return (
    <section className={divided ? "mt-7 border-t border-ink/10 pt-7" : "mt-7"}>
      <h2 className="font-serif text-xl font-bold text-ink sm:text-2xl">
        {locale === "bn" ? "বিখ্যাত উক্তি" : "Famous lines"}
      </h2>
      {divided && <div className="mt-2 h-0.5 w-10 bg-gold" aria-hidden />}
      {quotes.map((q, i) => (
        <blockquote
          key={i}
          className={
            divided
              ? "mt-4 rounded-xl border-l-4 border-gold bg-paper/75 px-5 py-4 font-serif text-base leading-relaxed text-ink sm:text-lg"
              : "mt-3 border-l-2 border-gold pl-4 font-serif text-base leading-relaxed text-ink"
          }
        >
          {q.text[locale]}
          {q.note && (
            <footer className="mt-2 font-sans text-xs font-medium text-ink-faint">
              {q.note[locale]}
            </footer>
          )}
        </blockquote>
      ))}
    </section>
  );
}

function Faq({
  faq,
  locale,
  className = "mt-7",
  showRule = true,
}: {
  faq: GuideFaq[];
  locale: "bn" | "en";
  className?: string;
  showRule?: boolean;
}) {
  const baseId = useId();
  const [openMap, setOpenMap] = useState<Record<number, boolean>>({ 0: true });
  if (!faq.length) return null;
  const toggle = (index: number) => {
    setOpenMap((prev) => ({ ...prev, [index]: !prev[index] }));
  };
  return (
    <section className={className}>
      <h2 className="font-serif text-xl font-bold text-ink sm:text-2xl">
        {locale === "bn" ? "সাধারণ প্রশ্ন" : "Common questions"}
      </h2>
      {showRule && <div className="mt-2 h-0.5 w-10 bg-gold" aria-hidden />}
      <div className="mt-4 divide-y divide-ink/10 overflow-hidden rounded-xl border border-ink/10 bg-white">
        {faq.map((f, i) => {
          const isOpen = !!openMap[i];
          const panelId = `${baseId}-faq-${i}`;
          return (
            <div key={f.q.en}>
              <h3>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  onClick={() => toggle(i)}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left text-sm font-bold text-ink transition-colors hover:bg-paper/60 sm:px-5 sm:text-base"
                >
                  <span className="min-w-0 flex-1 break-words">{f.q[locale]}</span>
                  <ChevronDownIcon
                    className={`shrink-0 text-ink-faint transition-transform duration-200 ${
                      isOpen ? "rotate-180 text-river" : ""
                    }`}
                  />
                </button>
              </h3>
              <div
                id={panelId}
                className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
                  isOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
                }`}
              >
                <div className="overflow-hidden">
                  <p className="break-words px-4 pb-4 pt-0.5 text-sm leading-relaxed text-ink-soft sm:px-5 sm:text-[15px]">
                    {f.a[locale]}
                  </p>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function Related({
  related,
  locale,
  layout = "grid",
  className = "mt-8",
}: {
  related: GuideLink[];
  locale: "bn" | "en";
  layout?: "aside" | "grid";
  className?: string;
}) {
  if (!related.length) return null;
  const gridCls =
    layout === "aside"
      ? "mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1"
      : "mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2";
  return (
    <nav className={className} aria-label={locale === "bn" ? "আরও পড়ুন" : "Read more"}>
      <h2 className="font-serif text-xl font-bold text-ink sm:text-2xl">
        {locale === "bn" ? "আরও পড়ুন" : "Read more"}
      </h2>
      <div className="mt-2 h-0.5 w-10 bg-gold" aria-hidden />
      <ul className={gridCls}>
        {related.map((l) => {
          const meta = resolveRelatedMeta(l.to);
          return (
            <li key={l.to} className="min-w-0">
              <Link
                to={l.to}
                className="group flex h-full min-w-0 flex-col rounded-xl border border-ink/10 bg-white p-4 shadow-card transition-all hover:border-river/30 hover:shadow-lift"
              >
                {meta ? (
                  <>
                    <div className="mb-2">
                      <Badge tone={meta.tone}>{meta.badge[locale]}</Badge>
                    </div>
                    <span className="break-words font-serif text-base font-bold leading-snug text-ink group-hover:text-river-dark">
                      {l.label[locale]}
                    </span>
                    <span className="mt-1.5 break-words text-xs leading-relaxed text-ink-soft">
                      {meta.hook[locale]}
                    </span>
                  </>
                ) : (
                  <span className="flex items-center justify-between gap-2 text-sm font-semibold text-river group-hover:text-river-dark">
                    <span className="min-w-0 break-words">{l.label[locale]}</span>
                    <span className="shrink-0 transition-transform group-hover:translate-x-0.5">
                      <ArrowRightIcon />
                    </span>
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function Facts({
  facts,
  locale,
}: {
  facts: { label: Localized; value: Localized }[];
  locale: "bn" | "en";
}) {
  return (
    <dl className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
      {facts.map((f) => (
        <div
          key={f.label.en}
          className="min-w-0 rounded-xl border border-ink/10 bg-paper/70 px-4 py-3"
        >
          <dt
            className={`text-xs font-semibold text-ink-faint ${
              locale === "en" ? "uppercase tracking-wide" : ""
            }`}
          >
            {f.label[locale]}
          </dt>
          <dd className="mt-1 break-words text-sm font-medium text-ink">
            {f.value[locale]}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function GuideDetailView({
  kind,
  slug,
  title,
  authorName,
  authorLabel,
  kindPill,
  subKindLabel,
  year,
  hook,
  intro,
  facts,
  sections,
  quotes,
  faq,
  readCta,
  related,
}: {
  kind: "book" | "character";
  slug: string;
  title: Localized;
  authorName: Localized;
  authorLabel: string;
  kindPill: Localized;
  subKindLabel?: string;
  year?: string;
  hook: Localized;
  intro: Localized[];
  facts: GuideFact[];
  sections: GuideSection[];
  quotes: GuideQuote[];
  faq: GuideFaq[];
  readCta?: GuideLink;
  related: GuideLink[];
}) {
  const { locale, t } = useApp();
  const heroCtaRef = useRef<HTMLDivElement | null>(null);
  const endCtaRef = useRef<HTMLDivElement | null>(null);

  const authorPage = authorPageFor(kind, slug);
  const variant = coverVariantFor(kind, slug);
  const heroMeta = extractHeroMeta(kind, facts, locale, year);
  const coverKindLabel = subKindLabel ?? kindPill[locale];

  return (
    <Layout>
      <GuideBreadcrumb
        title={title[locale]}
        homeLabel={t("nav", "home")}
        guidesLabel={t("nav", "guides")}
      />

      <section className="mt-3 overflow-hidden rounded-2xl bg-white shadow-card sm:mt-4 md:p-6 lg:p-8">
        <div className="grid gap-0 md:grid-cols-[190px_1fr] md:gap-7 lg:grid-cols-[220px_1fr] lg:gap-8">
          <div className="bg-gradient-to-b from-sage/75 via-paper/50 to-white px-4 pb-4 pt-5 md:bg-none md:p-0">
            <GuideCoverPanel
              title={title[locale]}
              author={authorName[locale]}
              kindLabel={coverKindLabel}
              variant={variant}
              className="mx-auto w-36 shadow-lift sm:w-44 md:mx-0 md:w-full"
            />
          </div>

          <div className="min-w-0 px-4 pb-5 sm:px-6 sm:pb-6 md:p-0">
            <div className="flex flex-wrap items-center gap-2">
              <Link
                to={kind === "book" ? "/books" : "/characters"}
                className="inline-flex rounded-full focus-visible:outline-2"
              >
                <Badge tone="river">{kindPill[locale]}</Badge>
              </Link>
              {subKindLabel && <Badge tone="sage">{subKindLabel}</Badge>}
            </div>

            <h1 className="mt-2.5 text-pretty break-words font-serif text-[26px] font-bold leading-tight text-ink sm:text-4xl lg:text-[44px]">
              {title[locale]}
            </h1>
            <div className="mt-2.5 h-0.5 w-10 bg-gold" aria-hidden />

            <div className="mt-3">
              {authorPage ? (
                <Link
                  to={authorPage}
                  className="inline-flex max-w-full items-center gap-2.5 rounded-full border border-ink/10 bg-paper/75 py-1 pl-1.5 pr-3.5 text-sm font-semibold text-ink transition-colors hover:border-river/30 hover:bg-river-soft/70 hover:text-river-dark"
                >
                  <span
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-river-soft font-serif text-sm font-bold text-river-dark"
                    aria-hidden
                  >
                    {monogramFor(authorName[locale])}
                  </span>
                  <span className="min-w-0 break-words">{authorLabel}</span>
                  <span aria-hidden className="shrink-0 text-river">
                    →
                  </span>
                </Link>
              ) : (
                <div className="inline-flex max-w-full items-center gap-2.5 text-sm font-semibold text-ink sm:text-base">
                  <span
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-river-soft font-serif text-sm font-bold text-river-dark"
                    aria-hidden
                  >
                    {monogramFor(authorName[locale])}
                  </span>
                  <span className="min-w-0 break-words">{authorLabel}</span>
                </div>
              )}
            </div>

            {heroMeta.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-sm font-medium text-ink">
                {heroMeta.map((item) => (
                  <span key={item.key} className="flex min-w-0 items-start gap-1.5">
                    <span className="mt-0.5 shrink-0 text-river">{item.icon}</span>
                    <span className="min-w-0 break-words">{item.text}</span>
                  </span>
                ))}
              </div>
            )}

            {readCta && (
              <div ref={heroCtaRef} className="mt-5">
                <ButtonLink
                  to={readCta.to}
                  size="lg"
                  className="w-full px-4 py-2.5 text-center text-sm leading-snug sm:w-auto sm:px-6 sm:py-3 sm:text-base"
                >
                  {readCta.label[locale]}
                </ButtonLink>
              </div>
            )}
          </div>
        </div>
      </section>

      <div className="mt-8 grid items-start gap-8 lg:grid-cols-[1fr_300px]">
        <div className="min-w-0 space-y-6">
          <div className="rounded-2xl bg-white p-5 shadow-card sm:p-8">
            {intro.map((para, i) => (
              <p
                key={i}
                className="mt-3 text-[15px] leading-[1.85] text-ink-soft first:mt-0 sm:text-base"
              >
                {para[locale]}
              </p>
            ))}
            <Facts facts={facts} locale={locale} />
            <Sections sections={sections} locale={locale} divided />
            <Quotes quotes={quotes} locale={locale} divided />
            <Faq
              key={`${kind}:${slug}`}
              faq={faq}
              locale={locale}
              className="mt-7 border-t border-ink/10 pt-7"
            />
          </div>

          {readCta && (
            <section
              ref={endCtaRef}
              className="rounded-2xl border border-gold/30 bg-paper-dark/60 p-5 sm:flex sm:items-center sm:justify-between sm:gap-6 sm:p-6"
            >
              <div className="min-w-0">
                <h2 className="break-words font-serif text-xl font-bold text-ink">
                  {title[locale]}
                </h2>
                <p className="mt-1.5 break-words text-sm leading-relaxed text-ink-soft">
                  {hook[locale]}
                </p>
              </div>
              <div className="mt-4 shrink-0 sm:mt-0">
                <ButtonLink
                  to={readCta.to}
                  size="lg"
                  className="w-full px-4 py-2.5 text-center text-sm leading-snug sm:w-auto sm:px-6 sm:py-3 sm:text-base"
                >
                  {readCta.label[locale]}
                </ButtonLink>
              </div>
            </section>
          )}
        </div>

        {related.length > 0 && (
          <aside className="min-w-0 lg:sticky lg:top-24">
            <Related related={related} locale={locale} layout="aside" className="" />
          </aside>
        )}
      </div>

      <MobileStickyReadBar
        cta={readCta}
        locale={locale}
        heroCtaRef={heroCtaRef}
        endCtaRef={endCtaRef}
      />
    </Layout>
  );
}

export function BookGuidePage() {
  const { locale, t } = useApp();
  const { slug } = useParams();
  const guide: BookGuide | undefined =
    slug && Object.hasOwn(BOOK_GUIDES, slug) ? BOOK_GUIDES[slug] : undefined;
  usePageMeta({
    title: guide ? `${guide.metaTitle[locale]} | ${guideBrand(locale)}` : null,
    description: guide ? guide.metaDescription[locale] : null,
    path: guide ? `/books/${guide.slug}` : undefined,
  });
  useJsonLd(
    guide
      ? JSON.stringify({
          "@context": "https://schema.org",
          "@graph": [
            {
              "@type": "Book",
              name: guide.title[locale],
              author: { "@type": "Person", name: guide.author[locale] },
              inLanguage: "bn",
              datePublished: guide.year,
              url: `${SITE}/books/${guide.slug}`,
              description: guide.metaDescription[locale],
            },
            breadcrumbNode([
              { name: locale === "bn" ? "বই পরিচিতি" : "Book guides", path: "/books" },
              { name: guide.title[locale], path: `/books/${guide.slug}` },
            ]),
            faqNode(guide.faq, locale),
          ].filter(Boolean),
        })
      : null,
  );
  if (!guide) {
    return (
      <Layout>
        <EmptyState
          title={t("errors", "notFound")}
          action={<ButtonLink to="/books">{locale === "bn" ? "বই পরিচিতি" : "Book guides"}</ButtonLink>}
        />
      </Layout>
    );
  }
  return (
    <GuideDetailView
      kind="book"
      slug={guide.slug}
      title={guide.title}
      authorName={guide.author}
      authorLabel={guide.author[locale]}
      kindPill={{ bn: "বই", en: "Book" }}
      subKindLabel={guide.kind[locale]}
      year={guide.year}
      hook={guide.hook}
      intro={guide.intro}
      facts={guide.facts}
      sections={guide.sections}
      quotes={guide.quotes}
      faq={guide.faq}
      readCta={guide.readCta}
      related={guide.related}
    />
  );
}

export function CharacterGuidePage() {
  const { locale, t } = useApp();
  const { slug } = useParams();
  const guide: CharacterGuide | undefined =
    slug && Object.hasOwn(CHARACTER_GUIDES, slug) ? CHARACTER_GUIDES[slug] : undefined;
  usePageMeta({
    title: guide ? `${guide.metaTitle[locale]} | ${guideBrand(locale)}` : null,
    description: guide ? guide.metaDescription[locale] : null,
    path: guide ? `/characters/${guide.slug}` : undefined,
  });
  useJsonLd(
    guide
      ? JSON.stringify({
          "@context": "https://schema.org",
          "@graph": [
            {
              "@type": "Article",
              headline: guide.metaTitle[locale],
              about: { "@type": "Person", name: guide.name[locale] },
              author: { "@type": "Organization", name: "GolpoNeer", url: SITE },
              inLanguage: locale,
              url: `${SITE}/characters/${guide.slug}`,
              description: guide.metaDescription[locale],
            },
            breadcrumbNode([
              { name: locale === "bn" ? "প্রিয় চরিত্র" : "Beloved characters", path: "/characters" },
              { name: guide.name[locale], path: `/characters/${guide.slug}` },
            ]),
            faqNode(guide.faq, locale),
          ].filter(Boolean),
        })
      : null,
  );
  if (!guide) {
    return (
      <Layout>
        <EmptyState
          title={t("errors", "notFound")}
          action={
            <ButtonLink to="/characters">{locale === "bn" ? "প্রিয় চরিত্র" : "Beloved characters"}</ButtonLink>
          }
        />
      </Layout>
    );
  }
  return (
    <GuideDetailView
      kind="character"
      slug={guide.slug}
      title={guide.name}
      authorName={guide.creator}
      authorLabel={`${locale === "bn" ? "সৃষ্টি: " : "Created by "}${guide.creator[locale]}`}
      kindPill={{ bn: "চরিত্র", en: "Character" }}
      hook={guide.hook}
      intro={guide.intro}
      facts={guide.facts}
      sections={guide.sections}
      quotes={guide.quotes}
      faq={guide.faq}
      readCta={guide.readCta}
      related={guide.related}
    />
  );
}

function GuideIndexPage({
  page,
  cards,
}: {
  page: GuidePage;
  cards: { to: string; title: Localized; sub: Localized; blurb: Localized }[];
}) {
  const { locale } = useApp();
  usePageMeta({
    title: `${page.metaTitle[locale]} | ${guideBrand(locale)}`,
    description: page.metaDescription[locale],
    path: page.path,
  });
  useJsonLd(
    JSON.stringify({
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "ItemList",
          name: page.title[locale],
          itemListElement: cards.map((c, i) => ({
            "@type": "ListItem",
            position: i + 1,
            name: c.title[locale],
            url: SITE + c.to,
          })),
        },
        breadcrumbNode([
          { name: locale === "bn" ? "গাইড" : "Guides", path: "/guides" },
          { name: page.title[locale], path: page.path },
        ]),
        faqNode(page.faq, locale),
      ].filter(Boolean),
    }),
  );
  return (
    <Layout>
      <div className="mx-auto mt-6 max-w-3xl">
        <h1 className="font-serif text-3xl font-bold">{page.title[locale]}</h1>
        <div className="mt-2 h-0.5 w-10 bg-gold" aria-hidden />
        {page.intro.map((para, i) => (
          <p key={i} className="mt-4 leading-relaxed text-ink-soft">
            {para[locale]}
          </p>
        ))}
        <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
          {cards.map((c) => (
            <Link
              key={c.to}
              to={c.to}
              className="block min-w-0 rounded-xl bg-white p-5 shadow-card transition hover:shadow-md"
            >
              <h2 className="truncate font-serif text-xl font-bold text-ink">{c.title[locale]}</h2>
              <p className="mt-1 text-sm text-ink-faint">{c.sub[locale]}</p>
              <p className="mt-2 text-sm leading-relaxed text-ink-soft">{c.blurb[locale]}</p>
            </Link>
          ))}
        </div>
        {page.faq.length > 0 && (
          <Faq faq={page.faq} locale={locale} className="mt-8 rounded-2xl bg-white p-5 shadow-card sm:p-6" />
        )}
        <Related related={page.related} locale={locale} />
      </div>
    </Layout>
  );
}

export function BooksIndexPage() {
  return (
    <GuideIndexPage
      page={BOOKS_INDEX}
      cards={BOOK_ORDER.map((slug) => {
        const g = BOOK_GUIDES[slug];
        return { to: `/books/${slug}`, title: g.title, sub: g.author, blurb: g.blurb };
      })}
    />
  );
}

export function CharactersIndexPage() {
  return (
    <GuideIndexPage
      page={CHARACTERS_INDEX}
      cards={CHARACTER_ORDER.map((slug) => {
        const g = CHARACTER_GUIDES[slug];
        return { to: `/characters/${slug}`, title: g.name, sub: g.creator, blurb: g.blurb };
      })}
    />
  );
}

function GuideRowCard({
  card,
  locale,
}: {
  card: HubCardData;
  locale: "bn" | "en";
}) {
  return (
    <Link
      to={card.to}
      className="group flex h-full min-w-0 items-start gap-3.5 rounded-2xl border border-ink/5 bg-white p-3.5 shadow-card transition-all hover:border-river/25 hover:shadow-lift sm:gap-4 sm:p-5"
    >
      <GuideCoverPanel
        title={card.title[locale]}
        author={card.author[locale]}
        kindLabel={card.kindLabel[locale]}
        variant={card.variant}
        size="thumb"
        className="w-[76px] shrink-0 shadow-card transition-transform duration-300 group-hover:-translate-y-0.5 sm:w-[96px]"
      />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          {card.kind === "book" ? (
            <>
              <Badge tone="river">{card.badge[locale]}</Badge>
              <Badge tone="sage">{card.kindLabel[locale]}</Badge>
            </>
          ) : (
            <Badge tone="gold">{card.badge[locale]}</Badge>
          )}
        </div>
        <h3 className="mt-2 break-words font-serif text-lg font-bold leading-snug text-ink group-hover:text-river-dark sm:text-xl">
          {card.title[locale]}
        </h3>
        <p className="mt-0.5 break-words text-xs font-medium text-ink-faint sm:text-sm">
          {card.author[locale]}
        </p>
        <p className="mt-2 break-words text-xs leading-relaxed text-ink-soft sm:text-sm">
          {card.hook[locale]}
        </p>
      </div>
    </Link>
  );
}

export function GuidesHubPage() {
  const { locale, t } = useApp();
  const hub = GUIDES_HUB;
  const popularCards = hub.popular
    .map(resolveGuideCard)
    .filter((c): c is HubCardData => c !== null);
  const bookCards = BOOK_ORDER.map((slug) => resolveGuideCard({ kind: "book", slug })).filter(
    (c): c is HubCardData => c !== null,
  );
  const characterCards = CHARACTER_ORDER.map((slug) =>
    resolveGuideCard({ kind: "character", slug }),
  ).filter((c): c is HubCardData => c !== null);
  const topicCards = TOPIC_GUIDE_ORDER
    .filter((slug) => Object.hasOwn(TOPIC_GUIDES, slug))
    .map((slug) => TOPIC_GUIDES[slug]);
  const readingTopicCards = topicCards.filter((tc) => tc.category === "reading");
  const writerTopicCards = topicCards.filter((tc) => tc.category === "writer");
  const readingPaths = READING_PATH_ORDER
    .filter((id) => Object.hasOwn(READING_PATHS, id))
    .map((id) => READING_PATHS[id]);
  const allCards = [...bookCards, ...characterCards];
  const totalGuideCount = allCards.length + topicCards.length;

  usePageMeta({
    title: `${hub.metaTitle[locale]} | ${guideBrand(locale)}`,
    description: hub.metaDescription[locale],
    path: hub.path,
  });
  useJsonLd(
    JSON.stringify({
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "CollectionPage",
          name: hub.title[locale],
          url: SITE + hub.path,
          description: hub.metaDescription[locale],
          inLanguage: locale,
        },
        {
          "@type": "ItemList",
          name: hub.title[locale],
          itemListElement: [
            ...allCards.map((c) => ({ name: c.title[locale], url: SITE + c.to })),
            ...topicCards.map((tc) => ({ name: tc.title[locale], url: SITE + tc.path })),
          ].map((item, i) => ({
            "@type": "ListItem",
            position: i + 1,
            name: item.name,
            url: item.url,
          })),
        },
        breadcrumbNode([
          { name: locale === "bn" ? "গল্পনীড়" : "GolpoNeer", path: "/" },
          { name: locale === "bn" ? "গাইড" : "Guides", path: "/guides" },
        ]),
        faqNode(hub.faq, locale),
      ].filter(Boolean),
    }),
  );

  return (
    <Layout>
      <nav
        aria-label="Breadcrumb"
        className="mt-4 flex min-w-0 items-center gap-1.5 text-sm text-ink-faint sm:mt-6"
      >
        <Link to="/" className="shrink-0 hover:text-river hover:underline">
          {t("nav", "home")}
        </Link>
        <span aria-hidden className="shrink-0 text-ink-faint/70">
          ›
        </span>
        <span className="min-w-0 truncate font-semibold text-ink" aria-current="page">
          {t("nav", "guides")}
        </span>
      </nav>

      <header className="mt-3 rounded-2xl bg-white p-5 shadow-card sm:mt-4 sm:p-8">
        <h1 className="text-pretty break-words font-serif text-[26px] font-bold leading-tight text-ink sm:text-4xl lg:text-[42px]">
          {hub.title[locale]}
        </h1>
        <div className="mt-3 h-0.5 w-12 bg-gold" aria-hidden />
        <p className="mt-3.5 max-w-3xl break-words text-[15px] leading-relaxed text-ink-soft sm:text-base">
          {hub.intro[locale]}
        </p>
        <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 border-t border-ink/10 pt-4 text-sm font-medium text-ink">
          <span className="flex min-w-0 items-start gap-1.5">
            <span className="mt-0.5 shrink-0 text-river">
              <BookIcon />
            </span>
            <span className="min-w-0 break-words">
              {localizeDigits(String(totalGuideCount), locale)}{" "}
              {locale === "bn" ? "টি গাইড" : totalGuideCount === 1 ? "guide" : "guides"}
            </span>
          </span>
          <span className="flex min-w-0 items-start gap-1.5">
            <span className="mt-0.5 shrink-0 text-river">
              <PagesIcon />
            </span>
            <span className="min-w-0 break-words">
              {localizeDigits(String(bookCards.length), locale)}{" "}
              {locale === "bn" ? "টি বই" : bookCards.length === 1 ? "book" : "books"} ·{" "}
              {localizeDigits(String(characterCards.length), locale)}{" "}
              {locale === "bn"
                ? "টি চরিত্র"
                : characterCards.length === 1
                  ? "character"
                  : "characters"} ·{" "}
              {localizeDigits(String(readingPaths.length), locale)}{" "}
              {locale === "bn"
                ? "টি পড়ার পথ"
                : readingPaths.length === 1
                  ? "reading path"
                  : "reading paths"}
            </span>
          </span>
          <span className="flex min-w-0 items-start gap-1.5">
            <span className="mt-0.5 shrink-0 text-river">
              <AuthorIcon />
            </span>
            <span className="min-w-0 break-words">
              {localizeDigits(String(hub.authors.length), locale)}{" "}
              {locale === "bn" ? "জন লেখক" : hub.authors.length === 1 ? "author" : "authors"}
            </span>
          </span>
        </div>
      </header>

      <section className="mt-10" aria-labelledby="guides-popular">
        <h2 id="guides-popular" className="font-serif text-2xl font-bold text-ink">
          {locale === "bn" ? "জনপ্রিয় গাইড" : "Popular guides"}
        </h2>
        <div className="mt-2 h-0.5 w-10 bg-gold" aria-hidden />
        <div className="mt-5 grid grid-cols-1 gap-5 md:grid-cols-3">
          {popularCards.map((c) => (
            <PopularGuideCard key={c.to} card={c} locale={locale} />
          ))}
        </div>
      </section>

      {readingPaths.length > 0 && (
        <section className="mt-10" aria-labelledby="guides-reading-paths">
          <h2 id="guides-reading-paths" className="font-serif text-2xl font-bold text-ink">
            {locale === "bn" ? "পড়ার পথ — কোথা থেকে শুরু করবেন" : "Curated reading paths"}
          </h2>
          <div className="mt-2 h-0.5 w-10 bg-gold" aria-hidden />
          <div className="mt-5 grid grid-cols-1 gap-5 md:grid-cols-2">
            {readingPaths.map((path) => {
              const steps = path.steps
                .map(resolveReadingPathStep)
                .filter((s): s is NonNullable<typeof s> => s !== null);
              return (
                <article
                  key={path.id}
                  className="flex min-w-0 flex-col rounded-2xl border border-ink/10 bg-white p-5 shadow-card sm:p-6"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="river">{path.badge[locale]}</Badge>
                  </div>
                  <h3 className="mt-2.5 break-words font-serif text-xl font-bold leading-snug text-ink">
                    {path.title[locale]}
                  </h3>
                  <p className="mt-1.5 break-words text-sm leading-relaxed text-ink-soft">
                    {path.description[locale]}
                  </p>
                  <ol className="mt-4 space-y-3">
                    {steps.map((step, idx) => (
                      <li key={`${path.id}-${step.to}-${idx}`} className="flex min-w-0 items-start gap-3">
                        <span
                          className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sage text-xs font-bold text-ink"
                          aria-hidden
                        >
                          {localizeDigits(String(idx + 1), locale)}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <Link
                              to={step.to}
                              className="min-w-0 break-words font-serif text-sm font-bold text-river hover:underline sm:text-[15px]"
                            >
                              {step.title[locale]}
                            </Link>
                            <Badge tone={step.isStory ? "sage" : "gold"}>
                              {step.badge[locale]}
                            </Badge>
                          </div>
                          <p className="mt-0.5 break-words text-xs leading-relaxed text-ink-soft">
                            {step.note[locale]}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ol>
                  {path.moreLink && (
                    <div className="mt-auto pt-4">
                      <div className="border-t border-ink/10 pt-3">
                        <Link
                          to={path.moreLink.to}
                          className="inline-flex max-w-full break-words text-xs font-semibold text-river hover:text-river-dark hover:underline sm:text-sm"
                        >
                          {path.moreLink.label[locale]}
                        </Link>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}

      {readingTopicCards.length > 0 && (
        <section className="mt-10" aria-labelledby="guides-reading-orders">
          <h2 id="guides-reading-orders" className="font-serif text-2xl font-bold text-ink">
            {locale === "bn" ? "পড়ার গাইড ও পড়ার ক্রম" : "Reading guides & reading orders"}
          </h2>
          <div className="mt-2 h-0.5 w-10 bg-gold" aria-hidden />
          <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
            {readingTopicCards.map((tc) => (
              <Link
                key={tc.slug}
                to={tc.path}
                className="group flex min-w-0 flex-col rounded-2xl border border-ink/10 bg-white p-5 shadow-card transition-all hover:border-river/30 hover:shadow-lift"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="gold">{tc.badge[locale]}</Badge>
                </div>
                <h3 className="mt-2.5 break-words font-serif text-lg font-bold leading-snug text-ink group-hover:text-river-dark">
                  {tc.title[locale]}
                </h3>
                <p className="mt-1.5 break-words text-sm leading-relaxed text-ink-soft">
                  {tc.hook[locale]}
                </p>
                <span className="mt-auto pt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-river group-hover:underline">
                  {locale === "bn" ? "গাইড পড়ুন →" : "Read guide →"}
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      <section className="mt-10" aria-labelledby="guides-books">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 id="guides-books" className="font-serif text-2xl font-bold text-ink">
              {locale === "bn" ? "বই পরিচিতি" : "Book guides"}
            </h2>
            <div className="mt-2 h-0.5 w-10 bg-gold" aria-hidden />
          </div>
          <Link to="/books" className="text-sm font-medium text-river hover:underline">
            {locale === "bn" ? "সব বই পরিচিতি →" : "All book guides →"}
          </Link>
        </div>
        <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
          {bookCards.map((c) => (
            <GuideRowCard key={c.to} card={c} locale={locale} />
          ))}
        </div>
      </section>

      <section className="mt-10" aria-labelledby="guides-characters">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 id="guides-characters" className="font-serif text-2xl font-bold text-ink">
              {locale === "bn" ? "চরিত্র পরিচিতি" : "Character guides"}
            </h2>
            <div className="mt-2 h-0.5 w-10 bg-gold" aria-hidden />
          </div>
          <Link to="/characters" className="text-sm font-medium text-river hover:underline">
            {locale === "bn" ? "সব চরিত্র →" : "All characters →"}
          </Link>
        </div>
        <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
          {characterCards.map((c) => (
            <GuideRowCard key={c.to} card={c} locale={locale} />
          ))}
        </div>
      </section>

      <section className="mt-10" aria-labelledby="guides-authors">
        <h2 id="guides-authors" className="font-serif text-2xl font-bold text-ink">
          {locale === "bn" ? "লেখক অনুযায়ী" : "By author"}
        </h2>
        <div className="mt-2 h-0.5 w-10 bg-gold" aria-hidden />
        <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
          {hub.authors.map((author) => {
            const authorGuides = author.guides
              .map(resolveGuideCard)
              .filter((c): c is HubCardData => c !== null);
            return (
              <div
                key={author.id}
                className="flex min-w-0 flex-col rounded-2xl border border-ink/5 bg-white p-5 shadow-card"
              >
                <div className="flex items-center gap-3">
                  <span
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-river-soft font-serif text-base font-bold text-river-dark"
                    aria-hidden
                  >
                    {monogramFor(author.name[locale])}
                  </span>
                  <div className="min-w-0">
                    <h3 className="break-words font-serif text-lg font-bold leading-snug text-ink">
                      {author.name[locale]}
                    </h3>
                    <p className="text-xs font-medium text-ink-faint">
                      {localizeDigits(String(authorGuides.length), locale)}{" "}
                      {locale === "bn"
                        ? "টি গাইড"
                        : authorGuides.length === 1
                          ? "guide"
                          : "guides"}
                    </p>
                  </div>
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  {authorGuides.map((g) => (
                    <Link
                      key={g.to}
                      to={g.to}
                      className="break-words rounded-full bg-sage px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-sage-dark"
                    >
                      {g.title[locale]}
                    </Link>
                  ))}
                </div>
                {author.authorPage && (
                  <div className="mt-auto pt-4">
                    <div className="border-t border-ink/10 pt-3">
                      <Link
                        to={author.authorPage}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-river transition-colors hover:text-river-dark hover:underline"
                      >
                        {locale === "bn" ? "লেখকের সব গল্প →" : "All stories →"}
                      </Link>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <div className="mt-10 rounded-2xl bg-white p-5 shadow-card sm:p-8">
        <Faq faq={hub.faq} locale={locale} className="" />
      </div>

      <section className="mt-8 rounded-2xl border border-gold/30 bg-paper-dark/60 p-5 sm:flex sm:items-center sm:justify-between sm:gap-6 sm:p-6">
        <div className="min-w-0">
          <h2 className="break-words font-serif text-xl font-bold text-ink">
            {hub.writeCta.heading[locale]}
          </h2>
          <p className="mt-1.5 break-words text-sm leading-relaxed text-ink-soft">
            {hub.writeCta.body[locale]}
          </p>
        </div>
        <div className="mt-4 shrink-0 sm:mt-0">
          <ButtonLink
            to={hub.writeCta.cta.to}
            size="lg"
            className="w-full px-4 py-2.5 text-center text-sm leading-snug sm:w-auto sm:px-6 sm:py-3 sm:text-base"
          >
            {hub.writeCta.cta.label[locale]}
          </ButtonLink>
        </div>
      </section>

      {writerTopicCards.length > 0 && (
        <section className="mt-10" aria-labelledby="guides-writers">
          <h2 id="guides-writers" className="font-serif text-2xl font-bold text-ink">
            {locale === "bn" ? "লেখকদের জন্য গাইড" : "Guides for writers"}
          </h2>
          <div className="mt-2 h-0.5 w-10 bg-gold" aria-hidden />
          <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
            {writerTopicCards.map((tc) => (
              <Link
                key={tc.slug}
                to={tc.path}
                className="group flex min-w-0 flex-col rounded-2xl border border-ink/10 bg-white p-5 shadow-card transition-all hover:border-river/30 hover:shadow-lift sm:p-6"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="gold">{tc.badge[locale]}</Badge>
                </div>
                <h3 className="mt-2.5 break-words font-serif text-xl font-bold leading-snug text-ink group-hover:text-river-dark">
                  {tc.title[locale]}
                </h3>
                <p className="mt-1.5 break-words text-sm leading-relaxed text-ink-soft">
                  {tc.hook[locale]}
                </p>
                <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-river group-hover:underline">
                  {locale === "bn" ? "গাইড পড়ুন →" : "Read guide →"}
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}
    </Layout>
  );
}

export function TopicGuidePage() {
  const { locale, t } = useApp();
  const { slug = "" } = useParams();
  const page = Object.hasOwn(TOPIC_GUIDES, slug) ? TOPIC_GUIDES[slug] : null;

  usePageMeta(
    page
      ? {
          title: `${page.metaTitle[locale]} | ${guideBrand(locale)}`,
          description: page.metaDescription[locale],
          path: page.path,
        }
      : { robots: "noindex" },
  );
  useJsonLd(
    page
      ? JSON.stringify({
          "@context": "https://schema.org",
          "@graph": [
            {
              "@type": "Article",
              headline: page.metaTitle[locale],
              author: { "@type": "Organization", name: "GolpoNeer", url: SITE },
              inLanguage: locale,
              url: SITE + page.path,
              description: page.metaDescription[locale],
            },
            breadcrumbNode([
              { name: locale === "bn" ? "গাইড" : "Guides", path: "/guides" },
              { name: page.title[locale], path: page.path },
            ]),
            faqNode(page.faq, locale),
          ].filter(Boolean),
        })
      : "",
  );

  if (!page) {
    return (
      <Layout>
        <EmptyState
          title={t("errors", "notFound")}
          action={<ButtonLink to="/guides">{t("nav", "guides")}</ButtonLink>}
        />
      </Layout>
    );
  }

  return (
    <Layout>
      <div className="mx-auto max-w-3xl">
        <GuideBreadcrumb
          title={page.title[locale]}
          homeLabel={t("nav", "home")}
          guidesLabel={t("nav", "guides")}
        />
        <header className="mt-3 rounded-2xl bg-white p-5 shadow-card sm:mt-4 sm:p-8">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="gold">{page.badge[locale]}</Badge>
          </div>
          <h1 className="mt-3 text-pretty break-words font-serif text-[26px] font-bold leading-tight text-ink sm:text-4xl">
            {page.title[locale]}
          </h1>
          <div className="mt-3 h-0.5 w-12 bg-gold" aria-hidden />
          {page.intro.map((para, i) => (
            <p
              key={i}
              className="mt-3.5 break-words text-[15px] leading-relaxed text-ink-soft sm:text-base"
            >
              {para[locale]}
            </p>
          ))}
          {page.cta && (
            <div className="mt-5">
              <ButtonLink to={page.cta.to} size="lg" className="w-full sm:w-auto">
                {page.cta.label[locale]} →
              </ButtonLink>
            </div>
          )}
        </header>

        <article className="mt-6 rounded-2xl bg-white p-5 shadow-card sm:p-8">
          <Sections sections={page.sections} locale={locale} divided />
          {page.quotes && page.quotes.length > 0 && (
            <Quotes quotes={page.quotes} locale={locale} divided />
          )}
          <Faq faq={page.faq} locale={locale} className="mt-8 border-t border-ink/10 pt-7" />
          {page.cta && (
            <div className="mt-8 flex flex-col gap-3 rounded-2xl border border-gold/30 bg-paper-dark/60 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="font-serif text-lg font-bold text-ink">
                  {page.ctaHeading
                    ? page.ctaHeading[locale]
                    : locale === "bn"
                      ? "পরের ধাপ"
                      : "Next step"}
                </p>
                <p className="mt-0.5 text-sm text-ink-soft">
                  {page.ctaBody
                    ? page.ctaBody[locale]
                    : page.hook[locale]}
                </p>
              </div>
              <ButtonLink to={page.cta.to} size="lg" className="w-full shrink-0 sm:w-auto">
                {page.cta.label[locale]} →
              </ButtonLink>
            </div>
          )}
          <Related related={page.related} locale={locale} />
        </article>
      </div>
    </Layout>
  );
}

export function AppGuidePage() {
  const { locale } = useApp();
  const page = APP_PAGE;
  usePageMeta({
    title: `${page.metaTitle[locale]} | GolpoNeer`,
    description: page.metaDescription[locale],
    path: page.path,
  });
  useJsonLd(
    JSON.stringify({
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "WebPage",
          name: page.metaTitle[locale],
          url: SITE + page.path,
          description: page.metaDescription[locale],
          inLanguage: locale,
        },
        faqNode(page.faq, locale),
      ].filter(Boolean),
    }),
  );
  return (
    <Layout>
      <div className="mx-auto mt-6 max-w-3xl">
        <h1 className="font-serif text-3xl font-bold">{page.title[locale]}</h1>
        <div className="mt-2 h-0.5 w-10 bg-gold" aria-hidden />
        <div className="mt-6 rounded-xl bg-white p-6 shadow-card sm:p-8">
          {page.intro.map((para, i) => (
            <p key={i} className="mt-2 leading-relaxed text-ink-soft first:mt-0">
              {para[locale]}
            </p>
          ))}
          <Sections sections={page.sections} locale={locale} />
          <Faq faq={page.faq} locale={locale} />
          <Related related={page.related} locale={locale} />
        </div>
      </div>
    </Layout>
  );
}

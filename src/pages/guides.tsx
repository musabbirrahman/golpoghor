import { Link, useParams } from "react-router-dom";
import { useApp } from "../lib/app-context";
import { Layout } from "../components/layout";
import { ButtonLink, EmptyState } from "../components/ui";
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
  type BookGuide,
  type CharacterGuide,
  type GuideFaq,
  type GuideLink,
  type GuidePage,
  type GuideQuote,
  type GuideSection,
  type GuidesHubRef,
  type Localized,
} from "../lib/guides";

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

function Sections({ sections, locale }: { sections: GuideSection[]; locale: "bn" | "en" }) {
  return (
    <>
      {sections.map((s) => (
        <section key={s.h.en} className="mt-7">
          <h2 className="font-serif text-lg font-bold">{s.h[locale]}</h2>
          {s.paras.map((para, i) => (
            <p key={i} className="mt-2 leading-relaxed text-ink-soft">
              {para[locale]}
            </p>
          ))}
        </section>
      ))}
    </>
  );
}

function Quotes({ quotes, locale }: { quotes: GuideQuote[]; locale: "bn" | "en" }) {
  if (!quotes.length) return null;
  return (
    <section className="mt-7">
      <h2 className="font-serif text-lg font-bold">
        {locale === "bn" ? "বিখ্যাত উক্তি" : "Famous lines"}
      </h2>
      {quotes.map((q, i) => (
        <blockquote
          key={i}
          className="mt-3 border-l-2 border-gold pl-4 font-serif text-base leading-relaxed text-ink"
        >
          {q.text[locale]}
          {q.note && (
            <footer className="mt-1 font-sans text-xs text-ink-faint">{q.note[locale]}</footer>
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
}: {
  faq: GuideFaq[];
  locale: "bn" | "en";
  className?: string;
}) {
  if (!faq.length) return null;
  return (
    <section className={className}>
      <h2 className="font-serif text-lg font-bold">
        {locale === "bn" ? "সাধারণ প্রশ্ন" : "Common questions"}
      </h2>
      {faq.map((f) => (
        <div key={f.q.en} className="mt-4">
          <h3 className="font-bold">{f.q[locale]}</h3>
          <p className="mt-1 leading-relaxed text-ink-soft">{f.a[locale]}</p>
        </div>
      ))}
    </section>
  );
}

function Related({ related, locale }: { related: GuideLink[]; locale: "bn" | "en" }) {
  if (!related.length) return null;
  return (
    <nav className="mt-8" aria-label={locale === "bn" ? "আরও পড়ুন" : "Read more"}>
      <h2 className="font-serif text-lg font-bold">
        {locale === "bn" ? "আরও পড়ুন" : "Read more"}
      </h2>
      <ul className="mt-3 flex flex-col gap-2">
        {related.map((l) => (
          <li key={l.to}>
            <Link to={l.to} className="text-sm font-medium text-river hover:underline">
              {l.label[locale]}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function ReadCta({ cta, locale }: { cta?: GuideLink; locale: "bn" | "en" }) {
  if (!cta) return null;
  return (
    <div className="mt-4">
      <ButtonLink to={cta.to} size="lg">
        {cta.label[locale]}
      </ButtonLink>
    </div>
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
    <dl className="mt-5 grid grid-cols-1 gap-x-6 gap-y-2 rounded-xl bg-paper-dark/40 p-4 text-sm sm:grid-cols-2">
      {facts.map((f) => (
        <div key={f.label.en} className="flex gap-2">
          <dt className="shrink-0 font-bold text-ink">{f.label[locale]}:</dt>
          <dd className="min-w-0 text-ink-soft">{f.value[locale]}</dd>
        </div>
      ))}
    </dl>
  );
}

export function BookGuidePage() {
  const { locale, t } = useApp();
  const { slug } = useParams();
  const guide: BookGuide | undefined =
    slug && Object.hasOwn(BOOK_GUIDES, slug) ? BOOK_GUIDES[slug] : undefined;
  usePageMeta({
    title: guide ? `${guide.metaTitle[locale]} | GolpoNeer` : null,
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
    <Layout>
      <div className="mx-auto mt-6 max-w-3xl">
        <p className="text-sm font-medium text-river">
          <Link to="/books" className="hover:underline">
            {locale === "bn" ? "বই পরিচিতি" : "Book guides"}
          </Link>
          {" · "}
          {guide.kind[locale]}
        </p>
        <h1 className="mt-2 font-serif text-3xl font-bold">{guide.title[locale]}</h1>
        <div className="mt-2 h-0.5 w-10 bg-gold" aria-hidden />
        <p className="mt-2 text-sm text-ink-faint">{guide.author[locale]}</p>
        <ReadCta cta={guide.readCta} locale={locale} />
        <div className="mt-6 rounded-xl bg-white p-6 shadow-card sm:p-8">
          {guide.intro.map((para, i) => (
            <p key={i} className="mt-2 leading-relaxed text-ink-soft first:mt-0">
              {para[locale]}
            </p>
          ))}
          <Facts facts={guide.facts} locale={locale} />
          <Sections sections={guide.sections} locale={locale} />
          <Quotes quotes={guide.quotes} locale={locale} />
          <Faq faq={guide.faq} locale={locale} />
          <Related related={guide.related} locale={locale} />
        </div>
      </div>
    </Layout>
  );
}

export function CharacterGuidePage() {
  const { locale, t } = useApp();
  const { slug } = useParams();
  const guide: CharacterGuide | undefined =
    slug && Object.hasOwn(CHARACTER_GUIDES, slug) ? CHARACTER_GUIDES[slug] : undefined;
  usePageMeta({
    title: guide ? `${guide.metaTitle[locale]} | GolpoNeer` : null,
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
    <Layout>
      <div className="mx-auto mt-6 max-w-3xl">
        <p className="text-sm font-medium text-river">
          <Link to="/characters" className="hover:underline">
            {locale === "bn" ? "প্রিয় চরিত্র" : "Beloved characters"}
          </Link>
        </p>
        <h1 className="mt-2 font-serif text-3xl font-bold">{guide.name[locale]}</h1>
        <div className="mt-2 h-0.5 w-10 bg-gold" aria-hidden />
        <p className="mt-2 text-sm text-ink-faint">
          {locale === "bn" ? "সৃষ্টি: " : "Created by "}
          {guide.creator[locale]}
        </p>
        <ReadCta cta={guide.readCta} locale={locale} />
        <div className="mt-6 rounded-xl bg-white p-6 shadow-card sm:p-8">
          {guide.intro.map((para, i) => (
            <p key={i} className="mt-2 leading-relaxed text-ink-soft first:mt-0">
              {para[locale]}
            </p>
          ))}
          <Facts facts={guide.facts} locale={locale} />
          <Sections sections={guide.sections} locale={locale} />
          <Quotes quotes={guide.quotes} locale={locale} />
          <Faq faq={guide.faq} locale={locale} />
          <Related related={guide.related} locale={locale} />
        </div>
      </div>
    </Layout>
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
    title: `${page.metaTitle[locale]} | GolpoNeer`,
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
      ],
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

interface HubCardData {
  to: string;
  title: Localized;
  author: Localized;
  hook: Localized;
  badge: Localized;
}

function resolveGuideCard(ref: GuidesHubRef): HubCardData | null {
  if (ref.kind === "book" && Object.hasOwn(BOOK_GUIDES, ref.slug)) {
    const g = BOOK_GUIDES[ref.slug];
    return {
      to: `/books/${g.slug}`,
      title: g.title,
      author: g.author,
      hook: g.hook,
      badge: { bn: "বই", en: "Book" },
    };
  }
  if (ref.kind === "character" && Object.hasOwn(CHARACTER_GUIDES, ref.slug)) {
    const g = CHARACTER_GUIDES[ref.slug];
    return {
      to: `/characters/${g.slug}`,
      title: g.name,
      author: g.creator,
      hook: g.hook,
      badge: { bn: "চরিত্র", en: "Character" },
    };
  }
  return null;
}

function GuideCard({
  card,
  locale,
  showBadge = false,
}: {
  card: HubCardData;
  locale: "bn" | "en";
  showBadge?: boolean;
}) {
  return (
    <Link
      to={card.to}
      className="block min-w-0 rounded-xl bg-white p-5 shadow-card transition hover:shadow-md"
    >
      {showBadge && (
        <p className="mb-1 text-xs font-medium text-river">{card.badge[locale]}</p>
      )}
      <h3 className="break-words font-serif text-xl font-bold text-ink">{card.title[locale]}</h3>
      <p className="mt-1 text-sm text-ink-faint">{card.author[locale]}</p>
      <p className="mt-2 text-sm leading-relaxed text-ink-soft">{card.hook[locale]}</p>
    </Link>
  );
}

export function GuidesHubPage() {
  const { locale } = useApp();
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
  const allCards = [...bookCards, ...characterCards];

  usePageMeta({
    title: `${hub.metaTitle[locale]} | GolpoNeer`,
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
          itemListElement: allCards.map((c, i) => ({
            "@type": "ListItem",
            position: i + 1,
            name: c.title[locale],
            url: SITE + c.to,
          })),
        },
        faqNode(hub.faq, locale),
      ].filter(Boolean),
    }),
  );

  return (
    <Layout>
      <div className="mx-auto mt-6 max-w-4xl">
        <header>
          <h1 className="font-serif text-3xl font-bold text-ink">{hub.title[locale]}</h1>
          <div className="mt-2 h-0.5 w-10 bg-gold" aria-hidden />
          <p className="mt-3 max-w-2xl leading-relaxed text-ink-soft">{hub.intro[locale]}</p>
        </header>

        <section className="mt-8" aria-labelledby="guides-popular">
          <h2 id="guides-popular" className="font-serif text-2xl font-bold text-ink">
            {locale === "bn" ? "জনপ্রিয় গাইড" : "Popular guides"}
          </h2>
          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
            {popularCards.map((c) => (
              <GuideCard key={c.to} card={c} locale={locale} showBadge />
            ))}
          </div>
        </section>

        <section className="mt-10" aria-labelledby="guides-books">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="guides-books" className="font-serif text-2xl font-bold text-ink">
              {locale === "bn" ? "বই পরিচিতি" : "Book guides"}
            </h2>
            <Link to="/books" className="text-sm font-medium text-river hover:underline">
              {locale === "bn" ? "সব বই পরিচিতি →" : "All book guides →"}
            </Link>
          </div>
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            {bookCards.map((c) => (
              <GuideCard key={c.to} card={c} locale={locale} />
            ))}
          </div>
        </section>

        <section className="mt-10" aria-labelledby="guides-characters">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="guides-characters" className="font-serif text-2xl font-bold text-ink">
              {locale === "bn" ? "চরিত্র পরিচিতি" : "Character guides"}
            </h2>
            <Link to="/characters" className="text-sm font-medium text-river hover:underline">
              {locale === "bn" ? "সব চরিত্র →" : "All characters →"}
            </Link>
          </div>
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            {characterCards.map((c) => (
              <GuideCard key={c.to} card={c} locale={locale} />
            ))}
          </div>
        </section>

        <section className="mt-10" aria-labelledby="guides-authors">
          <h2 id="guides-authors" className="font-serif text-2xl font-bold text-ink">
            {locale === "bn" ? "লেখক অনুযায়ী" : "By author"}
          </h2>
          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
            {hub.authors.map((author) => {
              const authorGuides = author.guides
                .map(resolveGuideCard)
                .filter((c): c is HubCardData => c !== null);
              return (
                <div key={author.id} className="min-w-0 rounded-xl bg-white p-5 shadow-card">
                  <h3 className="font-serif text-lg font-bold text-ink">{author.name[locale]}</h3>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {authorGuides.map((g) => (
                      <Link
                        key={g.to}
                        to={g.to}
                        className="rounded-full bg-sage px-3 py-1 text-xs font-medium text-ink transition-colors hover:bg-sage-dark"
                      >
                        {g.title[locale]}
                      </Link>
                    ))}
                    {author.authorPage && (
                      <Link
                        to={author.authorPage}
                        className="rounded-full bg-river-soft px-3 py-1 text-xs font-medium text-river-dark transition-colors hover:bg-river hover:text-white"
                      >
                        {locale === "bn" ? "লেখকের সব গল্প →" : "All stories →"}
                      </Link>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <div className="mt-10 rounded-xl bg-white p-6 shadow-card sm:p-8">
          <Faq faq={hub.faq} locale={locale} className="" />
        </div>

        <section className="mt-8 rounded-xl bg-paper-dark/60 p-6 sm:flex sm:items-center sm:justify-between sm:gap-6 sm:p-7">
          <div className="min-w-0">
            <h2 className="font-serif text-xl font-bold text-ink">{hub.writeCta.heading[locale]}</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">{hub.writeCta.body[locale]}</p>
          </div>
          <div className="mt-4 shrink-0 sm:mt-0">
            <ButtonLink to={hub.writeCta.cta.to} size="lg">
              {hub.writeCta.cta.label[locale]}
            </ButtonLink>
          </div>
        </section>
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

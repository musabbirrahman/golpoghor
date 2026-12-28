/**
 * Phase 1 prerender — stable (legal) pages for search indexers.
 *
 * Serves the full HTML of GolpoNeer's legal pages (/about, /terms,
 * /privacy, /guidelines, /contact, /licence, /keepsakes-policy) to
 * search indexers (googlebot, bingbot, google-inspectiontool) only.
 * Social bots keep the SPA shell (no og handler covers these pages,
 * so nothing changes for them); real users never reach this function
 * (the vercel.json rewrite gates the user-agent).
 *
 * The page content is rendered from the same data the SPA renders
 * (`api/legal-docs.js`, a generated copy of `src/lib/legal-docs.ts`),
 * in Bangla — the SPA's default locale, i.e. what a locale-less
 * visitor (and a crawler running the JS) sees. The shell template is
 * `dist/index.html` (bundled via vercel.json `includeFiles`); the
 * homepage bake tags (the featured-cover preload and the
 * `__BAKED_FEATURED__` script) are stripped, because they belong to
 * the homepage only and must never leak onto another page.
 *
 * What is rendered here mirrors the SPA exactly (see `LegalPage` in
 * `src/pages/legal.tsx`): the page `<title>`, the shell meta
 * description, the canonical, the FAQPage JSON-LD on /about, the
 * founder link on /about, the contact links on /contact, and the
 * body content (headings, paragraphs, FAQ, nav to the other pages).
 * The og:title / og:description and the Organization JSON-LD are
 * left as the shell has them — the SPA does not change them either.
 *
 * Cache: 1 hour + 24-hour SWR (stable pages, per the prerender plan).
 *
 * Kill switch: Vercel deployment rollback. Reverting production to
 * the previous deployment removes this function (and its rewrites)
 * instantly; crawlers then get the SPA shell again, as before.
 * There is no in-function env flag — an env var needs a redeploy to
 * take effect, which is the same operation as a rollback.
 *
 * Fallback: if the shell template cannot be read, a standalone HTML
 * page (content + title + FAQPage JSON-LD, no SPA shell) is served
 * with `no-store`. The fallback is never cached and never an error,
 * so a crawler always gets readable content.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DOCS } from "./legal-docs.js";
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
} from "./guides-data.js";

const SITE = "https://golponeer.com";

/** The meta description the SPA renders for these pages (usePageMeta
 *  falls back to the shell description when a page passes none). */
const SHELL_DESCRIPTION =
  "GolpoNeer (গল্পনীড়) — read and publish stories in Bangla and English. বাংলা ও ইংরেজিতে গল্প পড়ুন ও প্রকাশ করুন।";

/** Search indexers only. Social bots are deliberately excluded — they
 *  keep the SPA shell, as they do today. */
const INDEXER_UA = /googlebot|bingbot|google-inspectiontool|oai-searchbot|perplexitybot|claude-searchbot|chatgpt-user/i;

/** Rewrite slug -> the page's URL path and its key in DOCS. */
const PAGES = {
  about: { path: "/about", doc: "about" },
  terms: { path: "/terms", doc: "terms" },
  privacy: { path: "/privacy", doc: "privacy" },
  guidelines: { path: "/guidelines", doc: "guidelines" },
  contact: { path: "/contact", doc: "contact" },
  licence: { path: "/licence", doc: "licence" },
  keepsakes: { path: "/keepsakes-policy", doc: "keepsakes" },
};

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** About page only: the founder's name links to his GitHub profile,
 *  exactly as the SPA's linkifyFounder does. */
function linkifyFounder(text) {
  return esc(text).replace(
    /(মুসাব্বির রহমান|Musabbir Rahman)/g,
    '<a href="https://musabbirrahman.dev" target="_blank" rel="noreferrer">$1</a>',
  );
}

/** Contact page only: the email and Facebook address render as links,
 *  exactly as the SPA's linkifyContact does. */
function linkifyContact(text) {
  return esc(text)
    .replace(
      /(golponeer\.app@gmail\.com)/g,
      '<a href="mailto:$1">$1</a>',
    )
    .replace(
      /(facebook\.com\/golponeerofficial)/g,
      '<a href="https://$1" target="_blank" rel="noreferrer">$1</a>',
    );
}

/** The body content of a legal page, in Bangla (the SPA default),
 *  mirroring LegalPage's render: h1, updated line, sections, FAQ,
 *  and the nav to the other legal pages. */
function renderContent(slug) {
  const doc = DOCS[slug];
  const linkify = slug === "about" ? linkifyFounder : slug === "contact" ? linkifyContact : esc;
  const parts = [];
  parts.push(`<h1>${esc(doc.title.bn)}</h1>`);
  parts.push(`<p>হালনাগাদ: অক্টোবর ২০২৬</p>`);
  for (const section of doc.sections) {
    parts.push(`<section><h2>${esc(section.h.bn)}</h2>`);
    for (const para of section.paras) {
      parts.push(`<p>${linkify(para.bn)}</p>`);
    }
    parts.push(`</section>`);
  }
  if (doc.faq) {
    parts.push(`<section><h2>সাধারণ প্রশ্ন</h2>`);
    for (const f of doc.faq) {
      parts.push(`<div><h3>${esc(f.q.bn)}</h3><p>${esc(f.a.bn)}</p></div>`);
    }
    parts.push(`</section>`);
  }
  const others = Object.keys(DOCS).filter((k) => k !== slug);
  parts.push(
    `<nav>${others
      .map((k) => `<a href="${esc(`${SITE}${PAGES[k].path}`)}">${esc(DOCS[k].title.bn)}</a>`)
      .join(" · ")}</nav>`,
  );
  return parts.join("\n");
}

/** FAQPage JSON-LD for /about, in Bangla — the same payload the SPA
 *  emits via useJsonLd when the locale is Bangla. */
function faqJsonLd(doc) {
  if (!doc.faq) return null;
  const payload = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: doc.faq.map((f) => ({
      "@type": "Question",
      name: f.q.bn,
      acceptedAnswer: { "@type": "Answer", text: f.a.bn },
    })),
  };
  return `<script type="application/ld+json" data-page-jsonld>${JSON.stringify(payload).replace(/</g, "\\u003c")}</script>`;
}

/** The SPA shell template (dist/index.html), read once and cached.
 *  Returns null when it cannot be found (the standalone fallback
 *  then serves the content without the shell). */
let shellCache = null;
let shellTried = false;
function readShell() {
  if (shellTried) return shellCache;
  shellTried = true;
  const candidates = [
    path.join(process.cwd(), "dist", "index.html"),
    path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "dist", "index.html"),
  ];
  for (const candidate of candidates) {
    try {
      shellCache = readFileSync(candidate, "utf8");
      return shellCache;
    } catch {
      // Try the next candidate.
    }
  }
  return null;
}

/** Strip the homepage-only bake tags from the shell template, so the
 *  featured-cover preload and the baked featured data never leak onto
 *  another page. */
function stripBakeTags(shell) {
  return shell
    .replace(/<link rel="preload"[^>]*>/g, "")
    .replace(/<script>window\.__BAKED_FEATURED__=[\s\S]*?<\/script>/g, "");
}

/** Inject a prerendered page into the SPA shell: title, meta
 *  description, canonical, optional JSON-LD script, and the body
 *  content inside #root. Function replacers throughout so content
 *  containing $-patterns can never expand as a replacement string. */
function injectShell(shell, { title, description, canonical, jsonLd, content, og }) {
  let html = stripBakeTags(shell);
  html = html.replace(/<title>[^<]*<\/title>/, () => `<title>${esc(title)}</title>`);
  html = html.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/,
    () => `<meta name="description" content="${esc(description)}" />`,
  );
  html = html.replace(
    /<link rel="canonical" href="[^"]*"[^>]*>/,
    () => `<link rel="canonical" href="${esc(canonical)}" />`,
  );
  if (og) {
    // Per-page og/twitter tags (guides): the shell's generic values
    // would otherwise describe the homepage. Note this render only
    // reaches search indexers (INDEXER_UA gate); social scrapers
    // still receive the untouched SPA shell.
    const ogTitle = `<meta property="og:title" content="${esc(og.title)}" />`;
    const ogDesc = `<meta property="og:description" content="${esc(og.description)}" />`;
    const ogUrl = `<meta property="og:url" content="${esc(og.url)}" />`;
    const twTitle = `<meta name="twitter:title" content="${esc(og.title)}" />`;
    const twDesc = `<meta name="twitter:description" content="${esc(og.description)}" />`;
    html = html
      .replace(/<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/, () => ogTitle)
      .replace(/<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/, () => ogDesc)
      .replace(/<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/, () => ogUrl)
      .replace(/<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/, () => twTitle)
      .replace(/<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/, () => twDesc);
  }
  if (jsonLd) html = html.replace("</head>", () => `${jsonLd}\n</head>`);
  if (html.includes('<div id="root"></div>')) {
    html = html.replace('<div id="root"></div>', () => `<div id="root">${content}</div>`);
  } else {
    html = html.replace(/<div id="root">\s*<\/div>/, () => `<div id="root">${content}</div>`);
  }
  return html;
}

/** A standalone HTML page (no SPA shell) for the no-shell fallback. */
function standaloneHtml(slug, canonical) {
  const doc = DOCS[slug];
  const title = `${doc.title.bn} | GolpoNeer`;
  const faq = faqJsonLd(doc);
  return (
    `<!doctype html><html lang="bn"><head><meta charset="utf-8">` +
    `<title>${esc(title)}</title>` +
    `<meta name="description" content="${esc(SHELL_DESCRIPTION)}">` +
    `<link rel="canonical" href="${esc(canonical)}">` +
    (faq ? faq : "") +
    `</head><body>${renderContent(slug)}</body></html>`
  );
}


/**
 * Book & character guides (/books/*, /characters/*, /app).
 *
 * These URLs are inherited from golponeer.com's previous owner and
 * still rank in Google; the SPA renders them from src/lib/guides.ts
 * and this function mirrors that render (Bangla, the default locale)
 * for search indexers from the generated api/guides-data.js copy.
 * Unlike the legal pages, guides carry their own meta description —
 * that is what searchers see under the result.
 */

/** Truncate a meta description to ~160 chars, preferring a word
 *  boundary — mirrors metaDescription in src/lib/page-meta.ts. */
function metaDescription(text) {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!clean) return SHELL_DESCRIPTION;
  if (clean.length <= 160) return clean;
  const cut = clean.slice(0, 157);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > 100 ? cut.slice(0, lastSpace) : cut).trimEnd() + "…";
}

/** Percent-encode each path segment (Bangla slugs stay valid) while
 *  preserving any ?query or #hash suffix intact. */
function encodePath(pathname) {
  const hashIdx = pathname.indexOf("#");
  const hash = hashIdx >= 0 ? pathname.slice(hashIdx) : "";
  const noHash = hashIdx >= 0 ? pathname.slice(0, hashIdx) : pathname;
  const qIdx = noHash.indexOf("?");
  const query = qIdx >= 0 ? noHash.slice(qIdx) : "";
  const base = qIdx >= 0 ? noHash.slice(0, qIdx) : noHash;
  const encodedBase = base
    .split("/")
    .map((seg) => (seg ? encodeURIComponent(seg) : seg))
    .join("/");
  return encodedBase + query + hash;
}

function guideSections(sections) {
  const parts = [];
  for (const section of sections) {
    parts.push(`<section><h2>${esc(section.h.bn)}</h2>`);
    for (const para of section.paras) parts.push(`<p>${esc(para.bn)}</p>`);
    parts.push(`</section>`);
  }
  return parts;
}

function guideQuotes(quotes) {
  if (!quotes.length) return [];
  const parts = [`<section><h2>বিখ্যাত উক্তি</h2>`];
  for (const q of quotes) {
    parts.push(
      `<blockquote>${esc(q.text.bn)}` +
        (q.note ? `<footer>${esc(q.note.bn)}</footer>` : "") +
        `</blockquote>`,
    );
  }
  parts.push(`</section>`);
  return parts;
}

function guideFaq(faq) {
  if (!faq.length) return [];
  const parts = [`<section><h2>সাধারণ প্রশ্ন</h2>`];
  for (const f of faq) {
    parts.push(`<div><h3>${esc(f.q.bn)}</h3><p>${esc(f.a.bn)}</p></div>`);
  }
  parts.push(`</section>`);
  return parts;
}

function guideCta(cta) {
  if (!cta) return [];
  return [`<p><a href="${esc(`${SITE}${encodePath(cta.to)}`)}">${esc(cta.label.bn)}</a></p>`];
}

function guideRelated(related) {
  if (!related.length) return [];
  const items = related
    .map((l) => `<li><a href="${esc(`${SITE}${encodePath(l.to)}`)}">${esc(l.label.bn)}</a></li>`)
    .join("");
  return [`<nav><h2>আরও পড়ুন</h2><ul>${items}</ul></nav>`];
}

function guideFacts(facts) {
  const items = facts
    .map((f) => `<div><dt>${esc(f.label.bn)}:</dt><dd>${esc(f.value.bn)}</dd></div>`)
    .join("");
  return [`<dl>${items}</dl>`];
}

function faqNode(faq) {
  if (!faq.length) return null;
  return {
    "@type": "FAQPage",
    mainEntity: faq.map((f) => ({
      "@type": "Question",
      name: f.q.bn,
      acceptedAnswer: { "@type": "Answer", text: f.a.bn },
    })),
  };
}

function breadcrumbNode(items) {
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

function jsonLdScript(graph) {
  const payload = { "@context": "https://schema.org", "@graph": graph.filter(Boolean) };
  return `<script type="application/ld+json" data-page-jsonld>${JSON.stringify(payload).replace(/</g, "\\u003c")}</script>`;
}

/** Resolve a guide request to everything the serve step needs, or
 *  null when the kind/slug does not name a real guide (404). */
function resolveGuide(kind, slug) {
  if (kind === "book" && Object.hasOwn(BOOK_GUIDES, slug)) {
    const g = BOOK_GUIDES[slug];
    const parts = [
      `<p><a href="${SITE}/books">বই পরিচিতি</a> · ${esc(g.kind.bn)}</p>`,
      `<h1>${esc(g.title.bn)}</h1>`,
      `<p>${esc(g.author.bn)}</p>`,
      ...guideCta(g.readCta),
      ...g.intro.map((para) => `<p>${esc(para.bn)}</p>`),
      ...guideFacts(g.facts),
      ...guideSections(g.sections),
      ...guideQuotes(g.quotes),
      ...guideFaq(g.faq),
      ...guideRelated(g.related),
    ];
    return {
      path: `/books/${g.slug}`,
      title: `${g.metaTitle.bn} | গল্পনীড়`,
      description: metaDescription(g.metaDescription.bn),
      content: parts.join("\n"),
      jsonLd: jsonLdScript([
        {
          "@type": "Book",
          name: g.title.bn,
          author: { "@type": "Person", name: g.author.bn },
          inLanguage: "bn",
          datePublished: g.year,
          url: `${SITE}/books/${g.slug}`,
          description: g.metaDescription.bn,
        },
        breadcrumbNode([
          { name: "বই পরিচিতি", path: "/books" },
          { name: g.title.bn, path: `/books/${g.slug}` },
        ]),
        faqNode(g.faq),
      ]),
    };
  }
  if (kind === "character" && Object.hasOwn(CHARACTER_GUIDES, slug)) {
    const g = CHARACTER_GUIDES[slug];
    const parts = [
      `<p><a href="${SITE}/characters">প্রিয় চরিত্র</a></p>`,
      `<h1>${esc(g.name.bn)}</h1>`,
      `<p>সৃষ্টি: ${esc(g.creator.bn)}</p>`,
      ...guideCta(g.readCta),
      ...g.intro.map((para) => `<p>${esc(para.bn)}</p>`),
      ...guideFacts(g.facts),
      ...guideSections(g.sections),
      ...guideQuotes(g.quotes),
      ...guideFaq(g.faq),
      ...guideRelated(g.related),
    ];
    return {
      path: `/characters/${g.slug}`,
      title: `${g.metaTitle.bn} | গল্পনীড়`,
      description: metaDescription(g.metaDescription.bn),
      content: parts.join("\n"),
      jsonLd: jsonLdScript([
        {
          "@type": "Article",
          headline: g.metaTitle.bn,
          about: { "@type": "Person", name: g.name.bn },
          author: { "@type": "Organization", name: "GolpoNeer", url: SITE },
          inLanguage: "bn",
          url: `${SITE}/characters/${g.slug}`,
          description: g.metaDescription.bn,
        },
        breadcrumbNode([
          { name: "প্রিয় চরিত্র", path: "/characters" },
          { name: g.name.bn, path: `/characters/${g.slug}` },
        ]),
        faqNode(g.faq),
      ]),
    };
  }
  if (kind === "guides") {
    const hub = GUIDES_HUB;
    const resolveRef = (ref) => {
      if (ref.kind === "book" && Object.hasOwn(BOOK_GUIDES, ref.slug)) {
        const g = BOOK_GUIDES[ref.slug];
        return { to: `/books/${g.slug}`, title: g.title.bn, author: g.author.bn, hook: g.hook.bn, badge: "বই" };
      }
      if (ref.kind === "character" && Object.hasOwn(CHARACTER_GUIDES, ref.slug)) {
        const g = CHARACTER_GUIDES[ref.slug];
        return { to: `/characters/${g.slug}`, title: g.name.bn, author: g.creator.bn, hook: g.hook.bn, badge: "চরিত্র" };
      }
      return null;
    };
    const popularCards = hub.popular.map(resolveRef).filter(Boolean);
    const bookCards = BOOK_ORDER.map((slug) => resolveRef({ kind: "book", slug })).filter(Boolean);
    const characterCards = CHARACTER_ORDER.map((slug) => resolveRef({ kind: "character", slug })).filter(Boolean);
    const allCards = [...bookCards, ...characterCards];

    const renderCard = (c, showBadge) =>
      `<li>` +
      (showBadge ? `<span>${esc(c.badge)}</span> ` : "") +
      `<a href="${esc(`${SITE}${encodePath(c.to)}`)}">${esc(c.title)}</a>` +
      ` — ${esc(c.author)}<p>${esc(c.hook)}</p></li>`;

    const authorItems = hub.authors.map((author) => {
      const links = author.guides
        .map(resolveRef)
        .filter(Boolean)
        .map((g) => `<a href="${esc(`${SITE}${encodePath(g.to)}`)}">${esc(g.title)}</a>`);
      if (author.authorPage) {
        links.push(`<a href="${esc(`${SITE}${encodePath(author.authorPage)}`)}">লেখকের সব গল্প</a>`);
      }
      return `<div><h3>${esc(author.name.bn)}</h3><p>${links.join(" · ")}</p></div>`;
    });

    const topicCards = TOPIC_GUIDE_ORDER
      .filter((s) => Object.hasOwn(TOPIC_GUIDES, s))
      .map((s) => TOPIC_GUIDES[s]);
    const readingTopicCards = topicCards.filter((tc) => tc.category === "reading");
    const writerTopicCards = topicCards.filter((tc) => tc.category === "writer");
    const readingTopicItems = readingTopicCards
      .map((tc) => `<li><a href="${esc(`${SITE}${encodePath(tc.path)}`)}">${esc(tc.title.bn)}</a><p>${esc(tc.hook.bn)}</p></li>`)
      .join("");
    const writerTopicItems = writerTopicCards
      .map((tc) => `<li><a href="${esc(`${SITE}${encodePath(tc.path)}`)}">${esc(tc.title.bn)}</a><p>${esc(tc.hook.bn)}</p></li>`)
      .join("");

    const resolvePathStep = (step) => {
      if (step.type === "story") {
        return { to: step.to, title: step.title.bn, note: step.note.bn };
      }
      if (step.kind === "book" && Object.hasOwn(BOOK_GUIDES, step.slug)) {
        const g = BOOK_GUIDES[step.slug];
        return { to: `/books/${g.slug}`, title: g.title.bn, note: step.note.bn };
      }
      if (step.kind === "character" && Object.hasOwn(CHARACTER_GUIDES, step.slug)) {
        const g = CHARACTER_GUIDES[step.slug];
        return { to: `/characters/${g.slug}`, title: g.name.bn, note: step.note.bn };
      }
      if (step.kind === "topic" && Object.hasOwn(TOPIC_GUIDES, step.slug)) {
        const g = TOPIC_GUIDES[step.slug];
        return { to: g.path, title: g.title.bn, note: step.note.bn };
      }
      return null;
    };
    const pathBlocks = READING_PATH_ORDER
      .filter((id) => Object.hasOwn(READING_PATHS, id))
      .map((id) => READING_PATHS[id])
      .map((p) => {
        const stepsHtml = p.steps
          .map(resolvePathStep)
          .filter(Boolean)
          .map((st) => `<li><a href="${esc(`${SITE}${encodePath(st.to)}`)}">${esc(st.title)}</a> — ${esc(st.note)}</li>`)
          .join("");
        const moreHtml = p.moreLink
          ? `<p><a href="${esc(`${SITE}${encodePath(p.moreLink.to)}`)}">${esc(p.moreLink.label.bn)}</a></p>`
          : "";
        return `<div><h3>${esc(p.title.bn)}</h3><p>${esc(p.description.bn)}</p><ol>${stepsHtml}</ol>${moreHtml}</div>`;
      })
      .join("");

    const parts = [
      `<h1>${esc(hub.title.bn)}</h1>`,
      `<p>${esc(hub.intro.bn)}</p>`,
      `<section><h2>জনপ্রিয় গাইড</h2><ul>${popularCards.map((c) => renderCard(c, true)).join("")}</ul></section>`,
      ...(pathBlocks ? [`<section><h2>পড়ার পথ — কোথা থেকে শুরু করবেন</h2>${pathBlocks}</section>`] : []),
      ...(readingTopicItems ? [`<section><h2>পড়ার গাইড ও পড়ার ক্রম</h2><ul>${readingTopicItems}</ul></section>`] : []),
      `<section><h2>বই পরিচিতি</h2><p><a href="${SITE}/books">সব বই পরিচিতি</a></p><ul>${bookCards.map((c) => renderCard(c, false)).join("")}</ul></section>`,
      `<section><h2>চরিত্র পরিচিতি</h2><p><a href="${SITE}/characters">সব চরিত্র</a></p><ul>${characterCards.map((c) => renderCard(c, false)).join("")}</ul></section>`,
      `<section><h2>লেখক অনুযায়ী</h2>${authorItems.join("")}</section>`,
      ...guideFaq(hub.faq),
      `<section><h2>${esc(hub.writeCta.heading.bn)}</h2><p>${esc(hub.writeCta.body.bn)}</p><p><a href="${esc(`${SITE}${encodePath(hub.writeCta.cta.to)}`)}">${esc(hub.writeCta.cta.label.bn)}</a></p></section>`,
      ...(writerTopicItems ? [`<section><h2>লেখকদের জন্য গাইড</h2><ul>${writerTopicItems}</ul></section>`] : []),
    ];
    return {
      path: hub.path,
      title: `${hub.metaTitle.bn} | গল্পনীড়`,
      description: metaDescription(hub.metaDescription.bn),
      content: parts.join("\n"),
      jsonLd: jsonLdScript([
        {
          "@type": "CollectionPage",
          name: hub.title.bn,
          url: SITE + hub.path,
          description: hub.metaDescription.bn,
          inLanguage: "bn",
        },
        {
          "@type": "ItemList",
          name: hub.title.bn,
          itemListElement: [
            ...allCards.map((c) => ({ name: c.title, url: SITE + c.to })),
            ...topicCards.map((tc) => ({ name: tc.title.bn, url: SITE + tc.path })),
          ].map((item, i) => ({
            "@type": "ListItem",
            position: i + 1,
            name: item.name,
            url: item.url,
          })),
        },
        breadcrumbNode([
          { name: "গল্পনীড়", path: "/" },
          { name: "গাইড", path: "/guides" },
        ]),
        faqNode(hub.faq),
      ]),
    };
  }
  if (kind === "guide" && Object.hasOwn(TOPIC_GUIDES, slug)) {
    const page = TOPIC_GUIDES[slug];
    const parts = [
      `<p><a href="${SITE}/guides">গাইড</a> · ${esc(page.badge.bn)}</p>`,
      `<h1>${esc(page.title.bn)}</h1>`,
      ...guideCta(page.cta),
      ...page.intro.map((para) => `<p>${esc(para.bn)}</p>`),
      ...guideSections(page.sections),
      ...guideQuotes(page.quotes ?? []),
      ...guideFaq(page.faq),
      ...guideRelated(page.related),
    ];
    return {
      path: page.path,
      title: `${page.metaTitle.bn} | গল্পনীড়`,
      description: metaDescription(page.metaDescription.bn),
      content: parts.join("\n"),
      jsonLd: jsonLdScript([
        {
          "@type": "Article",
          headline: page.metaTitle.bn,
          author: { "@type": "Organization", name: "GolpoNeer", url: SITE },
          inLanguage: "bn",
          url: SITE + page.path,
          description: page.metaDescription.bn,
        },
        breadcrumbNode([
          { name: "গাইড", path: "/guides" },
          { name: page.title.bn, path: page.path },
        ]),
        faqNode(page.faq),
      ]),
    };
  }
  if (kind === "books" || kind === "characters") {
    const page = kind === "books" ? BOOKS_INDEX : CHARACTERS_INDEX;
    const cards =
      kind === "books"
        ? BOOK_ORDER.map((s) => ({
            to: `/books/${s}`,
            title: BOOK_GUIDES[s].title.bn,
            sub: BOOK_GUIDES[s].author.bn,
            blurb: BOOK_GUIDES[s].blurb.bn,
          }))
        : CHARACTER_ORDER.map((s) => ({
            to: `/characters/${s}`,
            title: CHARACTER_GUIDES[s].name.bn,
            sub: CHARACTER_GUIDES[s].creator.bn,
            blurb: CHARACTER_GUIDES[s].blurb.bn,
          }));
    const parts = [
      `<h1>${esc(page.title.bn)}</h1>`,
      ...page.intro.map((para) => `<p>${esc(para.bn)}</p>`),
      ...cards.map(
        (c) =>
          `<div><h2><a href="${esc(`${SITE}${encodePath(c.to)}`)}">${esc(c.title)}</a></h2>` +
          `<p>${esc(c.sub)}</p><p>${esc(c.blurb)}</p></div>`,
      ),
      ...guideFaq(page.faq),
      ...guideRelated(page.related),
    ];
    return {
      path: page.path,
      title: `${page.metaTitle.bn} | গল্পনীড়`,
      description: metaDescription(page.metaDescription.bn),
      content: parts.join("\n"),
      jsonLd: jsonLdScript([
        {
          "@type": "ItemList",
          name: page.title.bn,
          itemListElement: cards.map((c, i) => ({
            "@type": "ListItem",
            position: i + 1,
            name: c.title,
            url: SITE + c.to,
          })),
        },
        breadcrumbNode([
          { name: "গাইড", path: "/guides" },
          { name: page.title.bn, path: page.path },
        ]),
        faqNode(page.faq),
      ]),
    };
  }
  if (kind === "app") {
    const page = APP_PAGE;
    const parts = [
      `<h1>${esc(page.title.bn)}</h1>`,
      ...page.intro.map((para) => `<p>${esc(para.bn)}</p>`),
      ...guideSections(page.sections),
      ...guideQuotes(page.quotes ?? []),
      ...guideFaq(page.faq),
      ...guideRelated(page.related),
    ];
    return {
      path: page.path,
      title: `${page.metaTitle.bn} | GolpoNeer`,
      description: metaDescription(page.metaDescription.bn),
      content: parts.join("\n"),
      jsonLd: jsonLdScript([
        {
          "@type": "WebPage",
          name: page.metaTitle.bn,
          url: SITE + page.path,
          description: page.metaDescription.bn,
          inLanguage: "bn",
        },
        faqNode(page.faq),
      ]),
    };
  }
  return null;
}

async function serveGuide(req, res, kind) {
  const slug = String(req.query.slug ?? "");
  const guide = resolveGuide(kind, slug);
  if (!guide) {
    res.status(404).send("Page not found");
    return;
  }
  const canonical = `${SITE}${guide.path}`;
  const ua = String(req.headers["user-agent"] ?? "");
  const shell = readShell();

  // Not a search indexer: serve the SPA shell untouched (the app),
  // or redirect to the page when the shell is unavailable.
  if (!INDEXER_UA.test(ua)) {
    if (shell) {
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.status(200).send(shell);
    } else {
      res.redirect(302, canonical);
    }
    return;
  }

  // Search indexer, no shell available: standalone content, never cached.
  if (!shell) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.status(200).send(
      `<!doctype html><html lang="bn"><head><meta charset="utf-8">` +
        `<title>${esc(guide.title)}</title>` +
        `<meta name="description" content="${esc(guide.description)}">` +
        `<link rel="canonical" href="${esc(canonical)}">` +
        guide.jsonLd +
        `</head><body>${guide.content}</body></html>`,
    );
    return;
  }

  const html = injectShell(shell, {
    title: guide.title,
    description: guide.description,
    canonical,
    jsonLd: guide.jsonLd,
    content: guide.content,
    og: { title: guide.title, description: guide.description, url: canonical },
  });
  res.setHeader(
    "Cache-Control",
    "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400",
  );
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.status(200).send(html);
}

/**
 * Discover (/discover) — the story index. Indexers get the page
 * title/meta plus a linked list of published stories (title,
 * author, summary), so new publishes are discoverable from the
 * site's own index page, not only from the sitemap. No chapter
 * text is ever included. Cache is short (60s + SWR) because the
 * list changes with every publish.
 */
const SUPABASE_URL =
  process.env.VITE_SUPABASE_URL ||
  process.env.SUPABASE_URL ||
  "https://gwqngoywcupkytyxukfu.supabase.co";
const SUPABASE_KEY =
  process.env.VITE_SUPABASE_ANON_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  "sb_publishable_zynfKNRZXjfZSFX6dVrdhg_mimIkF1h";

async function serveDiscover(req, res) {
  const canonical = `${SITE}/discover`;
  const title = "ঘুরে দেখুন — বাংলা ও ইংরেজি গল্প | GolpoNeer";
  const description =
    "গল্পনীড়ে প্রকাশিত সব গল্প এক জায়গায় — রবীন্দ্রনাথ, শরৎচন্দ্রসহ ক্লাসিক বাংলা গল্প ও নতুন লেখকদের গল্প, সম্পূর্ণ ফ্রি পড়ুন। Read Bangla and English stories free on GolpoNeer.";
  const ua = String(req.headers["user-agent"] ?? "");
  const shell = readShell();

  if (!INDEXER_UA.test(ua)) {
    if (shell) {
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.status(200).send(shell);
    } else {
      res.redirect(302, canonical);
    }
    return;
  }

  let stories = [];
  let ok = false;
  try {
    const r = await fetch(
      `${SUPABASE_URL}/rest/v1/stories?select=title,slug,summary,original_author,author:profiles!stories_author_id_fkey(username),chapters!inner(id)&chapters.status=eq.published&chapters.limit=1&status=in.(ongoing,complete)&order=updated_at.desc,id.asc&limit=100`,
      {
        signal: AbortSignal.timeout(3500),
        headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` },
      },
    );
    if (r.ok) {
      const data = await r.json();
      if (Array.isArray(data)) {
        stories = data;
        ok = true;
      }
    }
  } catch {
    stories = [];
  }

  const items = stories
    .filter((st) => st.slug && st.author && st.author.username)
    .map((st) => {
      const url = `${SITE}/stories/${encodeURIComponent(st.author.username)}/${encodeURIComponent(st.slug)}`;
      const by = st.original_author ? ` — ${esc(st.original_author)}` : "";
      const sum = st.summary?.trim() ? `<p>${esc(metaDescription(st.summary))}</p>` : "";
      return `<li><a href="${esc(url)}">${esc(st.title)}</a>${by}${sum}</li>`;
    });
  const content = [
    `<h1>ঘুরে দেখুন</h1>`,
    `<p>গল্পনীড়ে প্রকাশিত গল্পসমূহ — বাংলা ও ইংরেজি, ক্লাসিক ও নতুন লেখকদের লেখা, সম্পূর্ণ ফ্রি।</p>`,
    `<ul>`,
    ...items,
    `</ul>`,
    `<p><a href="${SITE}/books">বই পরিচিতি</a> · <a href="${SITE}/characters">চরিত্র পরিচিতি</a> · <a href="${SITE}/write">নিজে গল্প লিখুন</a></p>`,
  ].join("\n");
  const jsonLd = jsonLdScript([
    {
      "@type": "CollectionPage",
      name: "ঘুরে দেখুন",
      url: canonical,
      description,
      inLanguage: "bn",
    },
  ]);

  res.setHeader(
    "Cache-Control",
    ok
      ? "public, max-age=60, s-maxage=60, stale-while-revalidate=3600"
      : "no-store",
  );
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  if (!shell) {
    res.setHeader("Cache-Control", "no-store");
    res.status(200).send(
      `<!doctype html><html lang="bn"><head><meta charset="utf-8">` +
        `<title>${esc(title)}</title>` +
        `<meta name="description" content="${esc(description)}">` +
        `<link rel="canonical" href="${esc(canonical)}">` +
        jsonLd +
        `</head><body>${content}</body></html>`,
    );
    return;
  }
  res.status(200).send(
    injectShell(shell, {
      title,
      description,
      canonical,
      jsonLd,
      content,
      og: { title, description, url: canonical },
    }),
  );
}

export default async function handler(req, res) {
  const kind = String(req.query.kind ?? "");
  if (kind === "discover") return serveDiscover(req, res);
  if (kind) return serveGuide(req, res, kind);
  const slug = String(req.query.slug ?? "");
  const page = PAGES[slug];
  if (!page || !DOCS[page.doc]) {
    res.status(404).send("Page not found");
    return;
  }
  const doc = DOCS[page.doc];
  const canonical = `${SITE}${page.path}`;
  const title = `${doc.title.bn} | GolpoNeer`;
  const ua = String(req.headers["user-agent"] ?? "");

  const shell = readShell();

  // Not a search indexer: serve the SPA shell untouched (the app),
  // or redirect to the page when the shell is unavailable.
  if (!INDEXER_UA.test(ua)) {
    if (shell) {
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.status(200).send(shell);
    } else {
      res.redirect(302, canonical);
    }
    return;
  }

  // Search indexer, no shell available: standalone content, never cached.
  if (!shell) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.status(200).send(standaloneHtml(page.doc, canonical));
    return;
  }

  // Search indexer, shell available: inject the page into the shell.
  const html = injectShell(shell, {
    title,
    description: SHELL_DESCRIPTION,
    canonical,
    jsonLd: faqJsonLd(doc),
    content: renderContent(page.doc),
  });

  res.setHeader(
    "Cache-Control",
    "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400",
  );
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.status(200).send(html);
}

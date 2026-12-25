import { matchesTransliterated } from "./transliterate.ts";

/**
 * Classic-author registry: public author pages for classic writers who
 * have no GolpoNeer account. Their stories live under the uploader's
 * account with `original_author` set, so /authors/<slug> would otherwise
 * 404 — including three slugs inherited from the domain's previous
 * owner that still rank in Google (rabindranath-tagore,
 * kazi-nazrul-islam, sharat-chandra-chattopadhyay).
 *
 * A slug here only takes effect when NO profile owns the username:
 * a real account registering the name wins, and this page steps aside.
 *
 * Hand-synced mirror: api/og-page.js (CLASSIC_AUTHORS) and the slug
 * list in api/sitemap.js (CLASSIC_AUTHOR_SLUGS). Kept in sync by
 * scripts/check-classic-authors-parity.mjs (CI).
 */

export interface ClassicAuthor {
  /** URL slug: /authors/<slug> */
  slug: string;
  /** Bangla display name. */
  bn: string;
  /** English display name. */
  en: string;
  /** Explicit Bangla possessive title ("X-এর গল্প") — stored, never
   *  derived, so Bangla grammar is never guessed in code. */
  titleBn: string;
  /** Exact `original_author` values on stories that belong to this page. */
  match: string[];
}

export const CLASSIC_AUTHORS: Record<string, ClassicAuthor> = {
  "rabindranath-tagore": {
    slug: "rabindranath-tagore",
    bn: "রবীন্দ্রনাথ ঠাকুর",
    en: "Rabindranath Tagore",
    titleBn: "রবীন্দ্রনাথ ঠাকুরের গল্প",
    match: ["রবীন্দ্রনাথ ঠাকুর"],
  },
  "kazi-nazrul-islam": {
    slug: "kazi-nazrul-islam",
    bn: "কাজী নজরুল ইসলাম",
    en: "Kazi Nazrul Islam",
    titleBn: "কাজী নজরুল ইসলামের গল্প",
    // No Nazrul story is published yet (checked 2026-12-17: no
    // original_author or tag match in the catalogue). The page exists
    // because the inherited URL ranks; stories join automatically
    // when published with this original_author.
    match: ["কাজী নজরুল ইসলাম"],
  },
  "sharat-chandra-chattopadhyay": {
    slug: "sharat-chandra-chattopadhyay",
    bn: "শরৎচন্দ্র চট্টোপাধ্যায়",
    en: "Sarat Chandra Chattopadhyay",
    titleBn: "শরৎচন্দ্র চট্টোপাধ্যায়ের গল্প",
    match: ["শরৎচন্দ্র চট্টোপাধ্যায়"],
  },
  "o-henry": {
    slug: "o-henry",
    bn: "ও. হেনরি",
    en: "O. Henry",
    titleBn: "ও. হেনরির গল্প",
    match: ["O. Henry"],
  },
  "bankimchandra-chattopadhyay": {
    slug: "bankimchandra-chattopadhyay",
    bn: "বঙ্কিমচন্দ্র চট্টোপাধ্যায়",
    en: "Bankim Chandra Chattopadhyay",
    titleBn: "বঙ্কিমচন্দ্র চট্টোপাধ্যায়ের গল্প",
    match: ["বঙ্কিমচন্দ্র চট্টোপাধ্যায়"],
  },
};

export const CLASSIC_AUTHOR_SLUGS = Object.keys(CLASSIC_AUTHORS);

/** Registry lookup, prototype-safe ("constructor" etc. never match). */
export function classicAuthorFor(username: string): ClassicAuthor | null {
  const key = username.trim().toLowerCase();
  return Object.hasOwn(CLASSIC_AUTHORS, key) ? CLASSIC_AUTHORS[key] : null;
}

/** Search registered classic authors in BN, EN, or Roman transliteration. */
export function searchClassicAuthors(term: string): ClassicAuthor[] {
  const q = term.trim();
  if (!q) return [];
  return CLASSIC_AUTHOR_SLUGS
    .map((slug) => CLASSIC_AUTHORS[slug])
    .filter(
      (a) =>
        matchesTransliterated(a.bn, q) ||
        matchesTransliterated(a.en, q) ||
        matchesTransliterated(a.slug, q) ||
        matchesTransliterated(a.titleBn, q)
    );
}

/** Page <title>, shared by the SPA and the bot prerender (mirror). */
export function classicAuthorTitle(a: ClassicAuthor): string {
  return `${a.titleBn} · ${a.en} stories | GolpoNeer`;
}

/**
 * Meta description, shared by the SPA and the bot prerender (mirror in
 * api/og-page.js — keep the wording identical). Names the story count
 * and up to three titles when stories exist.
 */
export function classicAuthorDescription(
  a: ClassicAuthor,
  count: number,
  titles: string[]
): string {
  if (count > 0) {
    const named = titles.slice(0, 3).join(", ");
    return `${a.titleBn} — ${a.en} stories on GolpoNeer: ${count}টি গল্প${named ? ` (${named})` : ""}। সব গল্প ফ্রি, অ্যাকাউন্ট ছাড়াই পড়ুন।`;
  }
  return `${a.titleBn} ও ${a.en} stories — GolpoNeer-এ ফ্রি পড়ুন, অ্যাকাউন্ট ছাড়াই।`;
}

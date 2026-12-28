import {
  BOOK_GUIDES,
  CHARACTER_GUIDES,
  type GuidesHubRef,
  type Localized,
} from "./guides";

export type CoverVariant = "river" | "paper" | "ink";

const COVER_VARIANTS: Record<string, CoverVariant> = {
  "book:opekkha": "river",
  "character:misir-ali": "river",
  "book:shesher-kobita": "paper",
  "book:himu": "paper",
  "book:devdas": "ink",
  "character:himu": "ink",
  "book:pather-panchali": "river",
  "book:kapalkundala": "ink",
  "book:kabuliwala": "paper",
  "book:srikanta": "river",
  "book:chokher-bali": "paper",
  "character:feluda": "ink",
  "character:byomkesh": "river",
  "character:shuvro": "paper",
};

export function coverVariantFor(kind: "book" | "character", slug: string): CoverVariant {
  const key = `${kind}:${slug}`;
  return Object.hasOwn(COVER_VARIANTS, key) ? COVER_VARIANTS[key] : "river";
}

export interface HubCardData {
  kind: "book" | "character";
  slug: string;
  to: string;
  title: Localized;
  author: Localized;
  hook: Localized;
  badge: Localized;
  kindLabel: Localized;
  variant: CoverVariant;
}

export function resolveGuideCard(ref: GuidesHubRef): HubCardData | null {
  if (ref.kind === "book" && Object.hasOwn(BOOK_GUIDES, ref.slug)) {
    const g = BOOK_GUIDES[ref.slug];
    return {
      kind: "book",
      slug: g.slug,
      to: `/books/${g.slug}`,
      title: g.title,
      author: g.author,
      hook: g.hook,
      badge: { bn: "বই", en: "Book" },
      kindLabel: g.kind,
      variant: coverVariantFor("book", g.slug),
    };
  }
  if (ref.kind === "character" && Object.hasOwn(CHARACTER_GUIDES, ref.slug)) {
    const g = CHARACTER_GUIDES[ref.slug];
    return {
      kind: "character",
      slug: g.slug,
      to: `/characters/${g.slug}`,
      title: g.name,
      author: g.creator,
      hook: g.hook,
      badge: { bn: "চরিত্র", en: "Character" },
      kindLabel: { bn: "চরিত্র", en: "Character" },
      variant: coverVariantFor("character", g.slug),
    };
  }
  return null;
}

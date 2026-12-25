import type { BadgeId, Locale, UserBadgeId } from "./types";

export interface BadgeDef {
  id: BadgeId;
  kind: "user" | "story";
  priority: number;
  awardedNow: boolean;
  label: Record<Locale, string>;
  description: Record<Locale, string>;
  /** Visual design tokens for refined metallic/gradient medallions (no emojis). */
  bg: string;
  border: string;
  text: string;
  medallionBg: string;
  medallionInk: string;
  shine: string;
}

export const BADGE_DEFS: Record<BadgeId, BadgeDef> = {
  founder: {
    id: "founder",
    kind: "user",
    priority: 1,
    awardedNow: true,
    label: { bn: "প্রতিষ্ঠাতা", en: "Founder" },
    description: {
      bn: "গল্পনীড়ের প্রতিষ্ঠাতা অ্যাকাউন্ট (@golponeer)।",
      en: "The founder account of GolpoNeer (@golponeer).",
    },
    bg: "linear-gradient(135deg, #FFF7E0 0%, #F4DF9E 48%, #E4C16B 100%)",
    border: "#B78727",
    text: "#4A3106",
    medallionBg: "linear-gradient(145deg, #D8A234 0%, #9E6E16 100%)",
    medallionInk: "#FFF9E8",
    shine: "rgba(255, 255, 255, 0.72)",
  },
  admin: {
    id: "admin",
    kind: "user",
    priority: 2,
    awardedNow: true,
    label: { bn: "অ্যাডমিন", en: "Admin" },
    description: {
      bn: "গল্পনীড়ের অ্যাডমিনিস্ট্রেটর — প্ল্যাটফর্ম পরিচালনা ও নিরাপত্তা রক্ষার দায়িত্বে।",
      en: "GolpoNeer administrator responsible for running and protecting the platform.",
    },
    bg: "linear-gradient(135deg, #E8F0ED 0%, #C6D8D1 52%, #9FBAB0 100%)",
    border: "#2B5647",
    text: "#142E25",
    medallionBg: "linear-gradient(145deg, #2F6854 0%, #193C30 100%)",
    medallionInk: "#F4FAF7",
    shine: "rgba(255, 255, 255, 0.58)",
  },
  featured_writer: {
    id: "featured_writer",
    kind: "user",
    priority: 3,
    awardedNow: true,
    label: { bn: "ফিচার্ড লেখক", en: "Featured Writer" },
    description: {
      bn: "এই লেখকের অন্তত একটি প্রকাশিত গল্প বর্তমানে হোমপেজে ফিচার করা আছে।",
      en: "This writer has at least one published story currently featured on the homepage.",
    },
    bg: "linear-gradient(135deg, #FFF5E8 0%, #F3D9B5 52%, #E3BA84 100%)",
    border: "#B97A34",
    text: "#4E2E0D",
    medallionBg: "linear-gradient(145deg, #CD8D42 0%, #8E5619 100%)",
    medallionInk: "#FFF8F0",
    shine: "rgba(255, 255, 255, 0.65)",
  },
  anthology_winner: {
    id: "anthology_winner",
    kind: "user",
    priority: 4,
    awardedNow: true,
    label: { bn: "সংকলন বিজয়ী", en: "Anthology Winner" },
    description: {
      bn: "গল্পনীড়ের একটি সংকলন প্রতিযোগিতায় নির্বাচিত বিজয়ী লেখক।",
      en: "Selected winner of a GolpoNeer anthology contest.",
    },
    bg: "linear-gradient(135deg, #FBF6E3 0%, #E7D29A 50%, #CBB069 100%)",
    border: "#8E6E24",
    text: "#322406",
    medallionBg: "linear-gradient(145deg, #285C4B 0%, #17372D 100%)",
    medallionInk: "#F6DF9C",
    shine: "rgba(255, 252, 236, 0.68)",
  },
  completed_novel: {
    id: "completed_novel",
    kind: "user",
    priority: 5,
    awardedNow: true,
    label: { bn: "সম্পূর্ণ উপন্যাস", en: "Completed Novel" },
    description: {
      bn: "কমপক্ষে ১৫,০০০ শব্দের একটি সমাপ্ত ও প্রকাশিত গল্প সম্পন্ন করেছেন।",
      en: "Earned by completing a published story of at least 15,000 words.",
    },
    bg: "linear-gradient(135deg, #1E4D3E 0%, #285C4B 52%, #193C31 100%)",
    border: "#C29B54",
    text: "#F8F3E8",
    medallionBg: "linear-gradient(145deg, #E2BE74 0%, #9E7328 100%)",
    medallionInk: "#1B332A",
    shine: "rgba(255, 245, 214, 0.34)",
  },
  consistent_writer: {
    id: "consistent_writer",
    kind: "user",
    priority: 6,
    awardedNow: true,
    label: { bn: "ধারাবাহিক লেখক", en: "Consistent Writer" },
    description: {
      bn: "গত টানা ৪ সপ্তাহের প্রতি সপ্তাহে অন্তত একটি করে অধ্যায় প্রকাশ করেছেন।",
      en: "Earned by publishing at least one chapter in each of the last 4 consecutive weeks.",
    },
    bg: "linear-gradient(135deg, #FBF2EA 0%, #E7CEB8 52%, #CFA98A 100%)",
    border: "#8E5E3B",
    text: "#3F2614",
    medallionBg: "linear-gradient(145deg, #B57E53 0%, #784B2A 100%)",
    medallionInk: "#FDF6F0",
    shine: "rgba(255, 255, 255, 0.56)",
  },
  first_100_writers: {
    id: "first_100_writers",
    kind: "user",
    priority: 7,
    awardedNow: true,
    label: { bn: "প্রথম ১০০ লেখক", en: "First 100 Writers" },
    description: {
      bn: "গল্পনীড়ে গল্প প্রকাশ করা প্রথম ১০০ জন লেখকের একজন।",
      en: "One of the first 100 accounts to publish a story on GolpoNeer.",
    },
    bg: "linear-gradient(135deg, #FFFFFF 0%, #EEF1F3 48%, #D7DEE4 100%)",
    border: "#8E9AA6",
    text: "#2C353D",
    medallionBg: "linear-gradient(145deg, #B8C4CF 0%, #6D7A86 100%)",
    medallionInk: "#FFFFFF",
    shine: "rgba(255, 255, 255, 0.85)",
  },
  translator: {
    id: "translator",
    kind: "user",
    priority: 8,
    awardedNow: true,
    label: { bn: "অনুবাদক", en: "Translator" },
    description: {
      bn: "অন্তত একটি প্রকাশিত অনুবাদ গল্প গল্পনীড়ে প্রকাশ করেছেন।",
      en: "Earned by publishing at least one translated story on GolpoNeer.",
    },
    bg: "linear-gradient(135deg, #EAF4F5 0%, #C6E0E3 52%, #9EC4C9 100%)",
    border: "#3B7078",
    text: "#18373C",
    medallionBg: "linear-gradient(145deg, #498791 0%, #27535A 100%)",
    medallionInk: "#F2FAFB",
    shine: "rgba(255, 255, 255, 0.62)",
  },
  keepsake_maker: {
    id: "keepsake_maker",
    kind: "user",
    priority: 9,
    awardedNow: true,
    label: { bn: "কিপসেক নির্মাতা", en: "Keepsake Maker" },
    description: {
      bn: "কমপক্ষে ৫টি প্রকাশ্য কিপসেক তৈরি করেছেন।",
      en: "Earned by creating at least 5 public keepsakes.",
    },
    bg: "linear-gradient(135deg, #F6EFF7 0%, #E1CEE3 52%, #C7ACC9 100%)",
    border: "#76517A",
    text: "#351E38",
    medallionBg: "linear-gradient(145deg, #916695 0%, #58355C 100%)",
    medallionInk: "#FBF6FC",
    shine: "rgba(255, 255, 255, 0.6)",
  },
  encourager: {
    id: "encourager",
    kind: "user",
    priority: 10,
    awardedNow: true,
    label: { bn: "উৎসাহদাতা", en: "Encourager" },
    description: {
      bn: "অন্য লেখকদের কমপক্ষে ১০টি ভিন্ন গল্পে মন্তব্য করে উৎসাহ দিয়েছেন।",
      en: "Earned by commenting on at least 10 different stories written by other authors.",
    },
    bg: "linear-gradient(135deg, #FDF1EE 0%, #F0CFC8 52%, #DDABA1 100%)",
    border: "#9E5C50",
    text: "#452019",
    medallionBg: "linear-gradient(145deg, #BA6F62 0%, #804136 100%)",
    medallionInk: "#FFF5F3",
    shine: "rgba(255, 255, 255, 0.62)",
  },
  first_story: {
    id: "first_story",
    kind: "user",
    priority: 11,
    awardedNow: true,
    label: { bn: "প্রথম গল্প", en: "First Story" },
    description: {
      bn: "গল্পনীড়ে অন্তত একটি গল্প প্রকাশ করেছেন।",
      en: "Earned by publishing at least one story on GolpoNeer.",
    },
    bg: "linear-gradient(135deg, #F3F8F1 0%, #D9E8D3 52%, #BBD3B2 100%)",
    border: "#5E8054",
    text: "#243A1E",
    medallionBg: "linear-gradient(145deg, #749A68 0%, #44643B 100%)",
    medallionInk: "#F7FBF5",
    shine: "rgba(255, 255, 255, 0.68)",
  },
  // Defined below for future packs — NOT awarded yet (no thresholds invented).
  readers_choice: {
    id: "readers_choice",
    kind: "user",
    priority: 20,
    awardedNow: false,
    label: { bn: "পাঠকের পছন্দ", en: "Readers' Choice" },
    description: {
      bn: "পাঠকদের নির্বাচিত বিশেষ সম্মাননা (ভবিষ্যতে যুক্ত হবে)।",
      en: "Special recognition selected by readers (awarding criteria coming later).",
    },
    bg: "linear-gradient(135deg, #FFF7EC 0%, #F2DEC0 52%, #DFBE90 100%)",
    border: "#A67C47",
    text: "#473014",
    medallionBg: "linear-gradient(145deg, #C4975E 0%, #845D2F 100%)",
    medallionInk: "#FFF9F0",
    shine: "rgba(255, 255, 255, 0.62)",
  },
  most_loved: {
    id: "most_loved",
    kind: "user",
    priority: 21,
    awardedNow: false,
    label: { bn: "সবচেয়ে প্রিয়", en: "Most Loved" },
    description: {
      bn: "পাঠকদের ভালোবাসায় শীর্ষে থাকা লেখকের সম্মাননা (ভবিষ্যতে যুক্ত হবে)।",
      en: "Recognition for the most-loved writers by readers (awarding criteria coming later).",
    },
    bg: "linear-gradient(135deg, #FDF0F2 0%, #F0CCD3 52%, #DDA4B0 100%)",
    border: "#9B5263",
    text: "#431B24",
    medallionBg: "linear-gradient(145deg, #BA6A7C 0%, #7C3B4A 100%)",
    medallionInk: "#FFF5F7",
    shine: "rgba(255, 255, 255, 0.62)",
  },
  rising_writer: {
    id: "rising_writer",
    kind: "user",
    priority: 22,
    awardedNow: false,
    label: { bn: "উদীয়মান লেখক", en: "Rising Writer" },
    description: {
      bn: "দ্রুত পাঠকপ্রিয়তা অর্জনকারী লেখকের সম্মাননা (ভবিষ্যতে যুক্ত হবে)।",
      en: "Recognition for fast-growing writers (awarding criteria coming later).",
    },
    bg: "linear-gradient(135deg, #EEF5FA 0%, #CADEEB 52%, #A2C4DA 100%)",
    border: "#4A7591",
    text: "#1B3547",
    medallionBg: "linear-gradient(145deg, #5F91B2 0%, #315B76 100%)",
    medallionInk: "#F3F9FC",
    shine: "rgba(255, 255, 255, 0.64)",
  },
  top_writer: {
    id: "top_writer",
    kind: "user",
    priority: 23,
    awardedNow: false,
    label: { bn: "সেরা লেখক", en: "Top Writer" },
    description: {
      bn: "গল্পনীড়ের শীর্ষ লেখকদের সম্মাননা (ভবিষ্যতে যুক্ত হবে)।",
      en: "Recognition for GolpoNeer's top writers (awarding criteria coming later).",
    },
    bg: "linear-gradient(135deg, #FDF8EA 0%, #EFE0AF 52%, #DBBF73 100%)",
    border: "#A8842E",
    text: "#443209",
    medallionBg: "linear-gradient(145deg, #C7A03F 0%, #86651A 100%)",
    medallionInk: "#FFFDF5",
    shine: "rgba(255, 255, 255, 0.68)",
  },
  popular_writer: {
    id: "popular_writer",
    kind: "user",
    priority: 24,
    awardedNow: false,
    label: { bn: "জনপ্রিয় লেখক", en: "Popular Writer" },
    description: {
      bn: "ব্যাপক পাঠকের কাছে পৌঁছানো লেখকের সম্মাননা (ভবিষ্যতে যুক্ত হবে)।",
      en: "Recognition for widely read writers (awarding criteria coming later).",
    },
    bg: "linear-gradient(135deg, #F1F2FA 0%, #D2D6EB 52%, #B0B7D8 100%)",
    border: "#525D8E",
    text: "#1F2647",
    medallionBg: "linear-gradient(145deg, #6875AC 0%, #394473 100%)",
    medallionInk: "#F5F6FC",
    shine: "rgba(255, 255, 255, 0.62)",
  },
  // Story badge (not a writer badge)
  translated: {
    id: "translated",
    kind: "story",
    priority: 1,
    awardedNow: true,
    label: { bn: "অনুবাদ", en: "Translated" },
    description: {
      bn: "এটি একটি অনুবাদ গল্প। মূল লেখক ও অনুবাদকের নাম গল্পের পেজে উল্লেখ আছে।",
      en: "This is a translated story. The original author and translator are credited on the story page.",
    },
    bg: "linear-gradient(135deg, #F0F6F7 0%, #D2E5E8 52%, #B2CFD4 100%)",
    border: "#3B6E76",
    text: "#16353A",
    medallionBg: "linear-gradient(145deg, #4A8790 0%, #27535A 100%)",
    medallionInk: "#F2FAFB",
    shine: "rgba(255, 255, 255, 0.72)",
  },
};

export function getBadgeDef(id: string): BadgeDef | null {
  if (!Object.hasOwn(BADGE_DEFS, id)) return null;
  return BADGE_DEFS[id as BadgeId];
}

export function sortUserBadges(ids: readonly string[]): UserBadgeId[] {
  const seen = new Set<UserBadgeId>();
  for (const id of ids) {
    const def = getBadgeDef(id);
    if (def && def.kind === "user") seen.add(def.id as UserBadgeId);
  }
  return [...seen].sort((a, b) => BADGE_DEFS[a].priority - BADGE_DEFS[b].priority);
}

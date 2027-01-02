/**
 * Demo DataProvider backed by localStorage.
 *
 * Lets the whole app run (and be verified) with zero credentials.
 * Security model mirrors the Supabase RLS policies in code: ownership
 * checks, role checks, draft invisibility.
 *
 * DEMO ONLY — passwords use a non-cryptographic hash and everything lives
 * in the browser. Never use this provider with real user data.
 */
import type {
  AdminAuthorBalance,
  AdminMetrics,
  AdminPaymentSubmission,
  Anthology,
  AnthologyInput,
  AnthologyStatus,
  AnthologySubmission,
  Appeal,
  AppealStatus,
  AppealTarget,
  AppNotification,
  AuthorEarningEntry,
  AuthorEarningsSummary,
  AuthorPayout,
  AuthorPayoutSettings,
  AuthorTipHistoryItem,
  Chapter,
  ChapterListItem,
  Comment,
  CuratedShelf,
  Keepsake,
  KeepsakeLicence,
  KeepsakeTemplate,
  ModerationEvent,
  NotificationPrefs,
  NotificationType,
  PaymentSubmissionInput,
  PaymentSubmissionReceipt,
  PaymentSubmissionStatus,
  Profile,
  PublicChapterMetadata,
  PublicKeepsake,
  PublicPaymentSettings,
  ReaderContribution,
  ReadingDayActivity,
  ReadingDayEntry,
  ReadingPosition,
  ReadingProgress,
  Report,
  ReportStatus,
  ReportTarget,
  SentMessage,
  Session,
  ShelfLayout,
  SitePaymentSettings,
  Story,
  StorySlugRedirect,
  StoryStatus,
  UserBadgeId,
  UsernameRedirect,
  WriterLeaderboardEntry,
} from "../types";
import type {
  ChapterInput,
  DataProvider,
  StoryFilters,
  StoryInput,
} from "../data-provider";
import { resolveNotificationPrefs, WRITE_THROTTLE } from "../data-provider";
import {
  KEEPSAKE_EXCERPT_MAX,
  KEEPSAKE_TEMPLATES,
} from "../data-provider";
import { genreSlugFor, normalizeGenre, sortGenres } from "../genres";
import { normalizeSubcategories } from "../subcategories";
import { sortUserBadges } from "../badges";
import { expandSearchTerms, matchesTransliterated } from "../transliterate";
import { SEED_AUTHORS, SEED_STORIES, DEMO_PASSWORD } from "../demo-content";
import {
  AppError,
  countWords,
  docToText,
  isUuid,
  paragraphsToDoc,
  readingMinutes,
  slugify,
} from "../utils";
import {
  DEMO_BKASH_NUMBER,
  HOLD_DAYS,
  MAX_TIP_TAKA,
  MIN_PAYOUT_TAKA,
  MIN_TIP_TAKA,
  PAYMENT_DISPLAY_NAME_MAX,
  PAYMENT_MESSAGE_MAX,
  PAYOUT_NOTE_MAX,
  PLATFORM_ACCOUNT_USERNAME,
  RATE_LIMIT_GUEST_PENDING_QUEUE_CAP,
  RATE_LIMIT_LAST4_PENDING_PER_HOUR,
  RATE_LIMIT_READER_PENDING_PER_HOUR,
  REJECT_REASON_MAX,
  computeTipSplit,
  deriveAuthorBalances,
  isValidBkashNumber,
  isValidSenderLast4,
  isValidTrxId,
  normalizeTrxId,
} from "../payments";

const LS_KEY = "golpoghor-demo-v1";

interface DemoUser {
  id: string;
  email: string;
  passwordHash: string;
}
interface DemoDB {
  users: DemoUser[];
  profiles: Profile[];
  stories: Story[];
  chapters: Chapter[];
  follows: { follower_id: string; author_id: string; created_at: string }[];
  readingList: { user_id: string; story_id: string; created_at: string }[];
  finished: { user_id: string; story_id: string; finished_at: string; is_auto?: boolean }[];
  finishedChapters: { user_id: string; story_id: string; chapter_id: string; finished_at: string }[];
  progress: ReadingProgress[];
  likes: { user_id: string; story_id: string; created_at: string }[];
  comments: Comment[];
  commentLikes: { comment_id: string; user_id: string; created_at: string }[];
  keepsakeLikes: { keepsake_id: string; user_id: string; created_at: string }[];
  reports: Report[];
  events: ModerationEvent[];
  appeals: Appeal[];
  notifications: AppNotification[];
  storyViews: { story_id: string; viewer_id: string | null; anon_id: string | null; viewer_key: string; viewed_on: string; created_at: string }[];
  /** Phase 1 chapter views: same shape as storyViews, keyed by chapter. Phase 2 adds active_seconds (dwell). */
  chapterViews: { chapter_id: string; viewer_id: string | null; anon_id: string | null; viewer_key: string; viewed_on: string; created_at: string; active_seconds: number }[];
  usernameRedirects: UsernameRedirect[];
  storySlugRedirects: StorySlugRedirect[];
  keepsakes: Keepsake[];
  /** Per-story Sharing Licence acceptances (27c): { story_id, author_id, licence_version, accepted_at, withdrawn_at }. */
  licences: { story_id: string; author_id: string; licence_version: string; accepted_at: string; withdrawn_at: string | null }[];
  /** Phase 3b curated shelves (empty until a moderator creates one). */
  shelves: { id: string; name: string; slug: string; tagline: string | null; layout: ShelfLayout; position: number; created_at: string }[];
  shelf_items: { shelf_id: string; story_id: string; position: number }[];
  /** Pack D2 anthology contests. */
  anthologies: Anthology[];
  anthologySubmissions: AnthologySubmission[];
  /** Author Tips + Support GolpoNeer (demo parity). */
  sitePaymentSettings: {
    bkash_number: string | null;
    payments_enabled: boolean;
    guest_submissions_enabled: boolean;
    updated_at: string | null;
  };
  authorPayoutSettings: {
    author_id: string;
    bkash_number: string | null;
    tips_enabled: boolean;
    terms_accepted_at: string | null;
    updated_at: string;
  }[];
  paymentSubmissions: {
    id: string;
    kind: "tip" | "support";
    author_id: string | null;
    story_id: string | null;
    story_title_snapshot: string | null;
    reader_id: string | null;
    display_name: string;
    is_anonymous: boolean;
    message: string;
    amount_taka: number;
    trx_id: string;
    sender_last4: string;
    status: PaymentSubmissionStatus;
    reviewed_by: string | null;
    reviewed_at: string | null;
    reject_reason: string;
    created_at: string;
  }[];
  authorEarnings: AuthorEarningEntry[];
  authorPayouts: AuthorPayout[];
  sessionUserId: string | null;
}

/** Non-cryptographic demo hash. Do not use for real passwords. */
function hashPassword(pw: string, salt: string): string {
  let h1 = 0x811c9dc5 ^ salt.length;
  const s = salt + ":" + pw;
  for (let i = 0; i < s.length; i++) {
    h1 ^= s.charCodeAt(i);
    h1 = Math.imul(h1, 0x01000193);
  }
  return `demo$${(h1 >>> 0).toString(16)}`;
}

const uuid = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `00000000-0000-4000-8000-${Math.random().toString(16).slice(2).padEnd(12, "0")}`;

const daysAgo = (d: number) => new Date(Date.now() - d * 86400000).toISOString();

function seed(): DemoDB {
  const users: DemoUser[] = SEED_AUTHORS.map((a) => ({
    id: a.id,
    email: a.email,
    passwordHash: hashPassword(DEMO_PASSWORD, a.id),
  }));
  const profiles: Profile[] = SEED_AUTHORS.map((a) => ({
    id: a.id,
    username: a.username,
    display_name: a.display_name,
    bio: a.bio,
    avatar_path: null,
    locale: a.locale,
    role: a.role,
    notification_prefs: {},
    created_at: daysAgo(30),
    updated_at: daysAgo(30),
  }));
  const stories: Story[] = [];
  const chapters: Chapter[] = [];
  let day = 12;
  for (const s of SEED_STORIES) {
    const author = profiles.find((p) => p.username === s.author_username)!;
    const storyId = uuid();
    const published = s.status !== "draft";
    stories.push({
      id: storyId,
      author_id: author.id,
      title: s.title,
      slug: s.slug,
      summary: s.summary,
      language: s.language,
      genre: s.genre,
      tags: s.tags,
      status: s.status,
      content_notice: s.content_notice,
      cover_path: `demo:${encodeURIComponent(s.title)}:${s.language}`,
      view_count: 40 + Math.floor(Math.random() * 400),
      popularity_score: 0,
      origin_type: s.origin_type ?? "original",
      original_author: s.original_author ?? null,
      pd_verified: s.pd_verified ?? false,
      created_at: daysAgo(day + 6),
      updated_at: daysAgo(Math.max(day - 2, 1)),
      published_at: published ? daysAgo(day) : null,
    });
    s.chapters.forEach((c, i) => {
      const bodyText = c.paragraphs.join("\n\n");
      chapters.push({
        id: uuid(),
        story_id: storyId,
        title: c.title,
        slug: c.slug,
        body_json: paragraphsToDoc(c.paragraphs),
        body_text: bodyText,
        position: i,
        status: c.status,
        word_count: countWords(bodyText),
        published_at: c.status === "published" ? daysAgo(Math.max(day - i, 1)) : null,
        created_at: daysAgo(day + 5 - i),
        updated_at: daysAgo(Math.max(day - i, 1)),
      });
    });
    day -= 2;
  }
  // Demo shelf: first two published stories start featured, so the demo
  // homepage exercises picks-first ordering plus newest fill.
  const publishedSeed = stories.filter((s) => s.status === "ongoing" || s.status === "complete");
  if (publishedSeed[0]) publishedSeed[0].featured_position = 1;
  if (publishedSeed[1]) publishedSeed[1].featured_position = 2;
  return {
    users,
    profiles,
    stories,
    chapters,
    follows: [],
    readingList: [],
    finished: [],
    finishedChapters: [],
    progress: [],
    likes: [],
    comments: [],
    commentLikes: [],
    keepsakeLikes: [],
    reports: [],
    events: [],
    appeals: [],
    notifications: [],
    storyViews: [],
    chapterViews: [],
    usernameRedirects: [],
    storySlugRedirects: [],
    keepsakes: [],
    licences: [],
    shelves: [],
    shelf_items: [],
    anthologies: [
      {
        id: "demo-anthology-shorot-2026",
        slug: "shorot-golpo-2026",
        title_bn: "শরৎকালীন ছোটগল্প সংকলন ২০২৬",
        title_en: "Autumn Short Story Anthology 2026",
        theme_bn: "নদী, বৃষ্টি ও নীরব স্মৃতি — ৫০০ থেকে ৩,০০০ শব্দের মৌলিক ছোটগল্প।",
        theme_en: "Rivers, rain, and quiet memories — original short stories of 500–3,000 words.",
        prize_text_bn: "নির্বাচিত লেখকদের প্রোফাইলে «সংকলন বিজয়ী» ব্যাজ এবং প্রথম সংকলনে বিশেষ প্রকাশনা।",
        prize_text_en: "Selected authors receive the Anthology Winner badge and featured inclusion in the inaugural anthology.",
        deadline: new Date(Date.now() + 30 * 86400000).toISOString(),
        status: "open",
        created_by: SEED_AUTHORS[0]?.id ?? null,
        created_at: daysAgo(2),
        updated_at: daysAgo(2),
      },
    ],
    anthologySubmissions: [],
    sitePaymentSettings: {
      bkash_number: DEMO_BKASH_NUMBER,
      payments_enabled: true,
      guest_submissions_enabled: false,
      updated_at: daysAgo(1),
    },
    authorPayoutSettings: [
      {
        author_id: "11111111-1111-4111-8111-111111111111", // nusrat_rahman
        bkash_number: DEMO_BKASH_NUMBER,
        tips_enabled: true,
        terms_accepted_at: daysAgo(20),
        updated_at: daysAgo(20),
      },
    ],
    paymentSubmissions: (() => {
      const nusratId = "11111111-1111-4111-8111-111111111111";
      const tanvirId = "22222222-2222-4222-8222-222222222222";
      const adminId = "44444444-4444-4444-8444-444444444444";
      const borsha = stories.find((s) => s.slug === "borshar-chithi");
      return [
        {
          id: "demo-pay-sub-1",
          kind: "tip" as const,
          author_id: nusratId,
          story_id: borsha?.id ?? null,
          story_title_snapshot: borsha?.title ?? "বর্ষার চিঠি",
          reader_id: tanvirId,
          display_name: "Tanvir Ahmed",
          is_anonymous: false,
          message: "দারুণ গল্প! পরের অধ্যায়ের অপেক্ষায়।",
          amount_taka: 1000,
          trx_id: "DEMO1000AA",
          sender_last4: "4321",
          status: "approved" as const,
          reviewed_by: adminId,
          reviewed_at: daysAgo(12),
          reject_reason: "",
          created_at: daysAgo(12),
        },
        {
          id: "demo-pay-sub-2",
          kind: "tip" as const,
          author_id: nusratId,
          story_id: null,
          story_title_snapshot: null,
          reader_id: null,
          display_name: "Anonymous",
          is_anonymous: true,
          message: "",
          amount_taka: 100,
          trx_id: "DEMO0100BB",
          sender_last4: "7788",
          status: "approved" as const,
          reviewed_by: adminId,
          reviewed_at: daysAgo(2),
          reject_reason: "",
          created_at: daysAgo(2),
        },
        {
          id: "demo-pay-sub-3",
          kind: "tip" as const,
          author_id: nusratId,
          story_id: borsha?.id ?? null,
          story_title_snapshot: borsha?.title ?? "বর্ষার চিঠি",
          reader_id: tanvirId,
          display_name: "Tanvir Ahmed",
          is_anonymous: false,
          message: "বর্ষার আবহটা অসাধারণ।",
          amount_taka: 50,
          trx_id: "DEMO0050CC",
          sender_last4: "1122",
          status: "pending" as const,
          reviewed_by: null,
          reviewed_at: null,
          reject_reason: "",
          created_at: daysAgo(0),
        },
        {
          id: "demo-pay-sub-4",
          kind: "support" as const,
          author_id: null,
          story_id: null,
          story_title_snapshot: null,
          reader_id: tanvirId,
          display_name: "Tanvir Ahmed",
          is_anonymous: false,
          message: "Keep GolpoNeer open for everyone.",
          amount_taka: 250,
          trx_id: "DEMO0250DD",
          sender_last4: "5566",
          status: "pending" as const,
          reviewed_by: null,
          reviewed_at: null,
          reject_reason: "",
          created_at: daysAgo(0),
        },
      ];
    })(),
    authorEarnings: [
      {
        id: "demo-earn-1",
        submission_id: "demo-pay-sub-1",
        entry_type: "credit",
        reverses_earning_id: null,
        author_id: "11111111-1111-4111-8111-111111111111",
        gross_taka: 1000,
        fee_taka: 100,
        net_taka: 900,
        available_at: daysAgo(5), // past 7-day hold (approved 12d ago)
        created_at: daysAgo(12),
      },
      {
        id: "demo-earn-2",
        submission_id: "demo-pay-sub-2",
        entry_type: "credit",
        reverses_earning_id: null,
        author_id: "11111111-1111-4111-8111-111111111111",
        gross_taka: 100,
        fee_taka: 10,
        net_taka: 90,
        available_at: new Date(Date.now() + 5 * 86400000).toISOString(), // still in 7-day hold
        created_at: daysAgo(2),
      },
    ],
    authorPayouts: [
      {
        id: "demo-payout-1",
        author_id: "11111111-1111-4111-8111-111111111111",
        amount_taka: 500,
        payout_trx_id: "DEMOPAY500",
        paid_by: "44444444-4444-4444-8444-444444444444",
        paid_at: daysAgo(3),
        note: "Demo payout",
        created_at: daysAgo(3),
      },
    ],
    sessionUserId: null,
  };
}

/** Elegant generated cover (SVG data URI) for demo stories. */
export function demoCover(title: string, language: "bn" | "en"): string {
  const short = title.length > 26 ? title.slice(0, 26) + "…" : title;
  const bg = language === "bn" ? "#285C4B" : "#26332F";
  const accent = "#C28A42";
  const svg =
    `<svg xmlns='http://www.w3.org/2000/svg' width='600' height='800' viewBox='0 0 600 800'>` +
    `<rect width='600' height='800' fill='${bg}'/>` +
    `<rect x='40' y='40' width='520' height='720' fill='none' stroke='${accent}' stroke-width='3'/>` +
    `<rect x='56' y='56' width='488' height='688' fill='none' stroke='${accent}' stroke-width='1' opacity='0.6'/>` +
    `<text x='300' y='380' text-anchor='middle' font-family='Georgia, "Noto Serif Bengali", serif' font-size='44' fill='#F7F3E9'>` +
    `${short.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</text>` +
    `<line x1='220' y1='440' x2='380' y2='440' stroke='${accent}' stroke-width='2'/>` +
    `<text x='300' y='490' text-anchor='middle' font-family='Georgia, serif' font-size='24' letter-spacing='6' fill='${accent}'>গল্পনীড়</text>` +
    `</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export class DemoProvider implements DataProvider {
  readonly kind = "demo" as const;
  private db: DemoDB;
  private listeners = new Set<(s: Session | null) => void>();

  constructor() {
    this.db = this.load();
    // Phase 1: scores derive from view rows, so recompute once on boot
    // (covers state migrated from before popularity_score existed).
    for (const s of this.db.stories) this.refreshStoryPopularity(s.id, false);
    this.persist();
  }

  private load(): DemoDB {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) {
        const db = JSON.parse(raw) as DemoDB;
        if (db && Array.isArray(db.stories)) {
          // forward-fill fields added after the first seed
          db.appeals ??= [];
          db.notifications ??= [];
          db.storyViews ??= [];
          db.chapterViews ??= [];
          // Phase 1 state migration: rows stored before viewer_key existed
          // were signed-in only — backfill the key, then recompute scores.
          for (const v of db.storyViews) {
            v.anon_id ??= null;
            v.viewer_key ??= v.viewer_id ? `u:${v.viewer_id}` : "";
          }
          db.storyViews = db.storyViews.filter((v) => !!v.viewer_key);
          // Phase 2 state migration: dwell seconds on pre-Phase-2 rows.
          for (const v of db.chapterViews) {
            v.anon_id ??= null;
            v.viewer_key ??= v.viewer_id ? `u:${v.viewer_id}` : "";
            v.active_seconds ??= 0;
          }
          db.chapterViews = db.chapterViews.filter((v) => !!v.viewer_key);
          for (const s of db.stories) s.popularity_score ??= 0;
          db.usernameRedirects ??= [];
          db.storySlugRedirects ??= [];
          db.keepsakes ??= [];
          db.keepsakeLikes ??= [];
          for (const k of db.keepsakes) k.bg_style ??= "cover";
          db.licences ??= [];
          db.shelves ??= [];
          db.shelf_items ??= [];
          db.anthologies ??= [];
          db.anthologySubmissions ??= [];
          db.sitePaymentSettings ??= {
            bkash_number: DEMO_BKASH_NUMBER,
            payments_enabled: true,
            guest_submissions_enabled: false,
            updated_at: null,
          };
          db.authorPayoutSettings ??= [];
          db.paymentSubmissions ??= [];
          db.authorEarnings ??= [];
          db.authorPayouts ??= [];
          db.finished ??= [];
          db.finishedChapters ??= [];
          db.commentLikes ??= [];
          for (const cm of db.comments) {
            if (!cm.story_id && cm.chapter_id) {
              const ch = db.chapters.find((x) => x.id === cm.chapter_id);
              if (ch) cm.story_id = ch.story_id;
            }
            cm.chapter_id = cm.chapter_id ?? null;
            cm.parent_id = cm.parent_id ?? null;
            cm.author_loved = !!cm.author_loved;
            cm.author_loved_at = cm.author_loved_at ?? null;
          }
          for (const p of db.profiles) (p as any).notification_prefs ??= {};
          return db;
        }
      }
    } catch {
      /* corrupted — reseed */
    }
    const db = seed();
    this.persist(db);
    return db;
  }

  private persist(db: DemoDB = this.db): void {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(db));
    } catch {
      /* storage full — app keeps working in memory */
    }
  }

  /** Reset demo data (used by tests / settings). */
  resetDemo(): void {
    localStorage.removeItem(LS_KEY);
    this.db = seed();
    this.emit();
  }

  private emit(): void {
    const s = this.sessionSync();
    for (const cb of this.listeners) cb(s);
  }

  private sessionSync(): Session | null {
    const id = this.db.sessionUserId;
    if (!id) return null;
    const u = this.db.users.find((x) => x.id === id);
    return u
      ? {
          user: {
            id: u.id,
            email: u.email,
            provider: "email",
            providers: ["email"],
            hasSignupFollowChoice: true,
          },
        }
      : null;
  }

  // ------------------------------------------------------------- auth
  async getSession(): Promise<Session | null> {
    return this.sessionSync();
  }

  onAuthChange(cb: (s: Session | null) => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  async signUp(input: { email: string; password: string; username: string; displayName: string; followOfficial?: boolean }) {
    const username = input.username.trim().toLowerCase();
    if (!/^[a-z0-9_]{3,30}$/.test(username)) throw new AppError("invalidUsername", "Invalid username");
    if (input.password.length < 6) throw new AppError("weakPassword", "Password too short");
    const email = input.email.trim().toLowerCase();
    if (this.db.users.some((u) => u.email === email)) throw new AppError("emailTaken", "Email taken");
    if (this.db.profiles.some((p) => p.username === username)) throw new AppError("usernameTaken", "Username taken");
    if (
      this.db.usernameRedirects.some(
        (r) => r.old_username === username && new Date(r.expires_at).getTime() > Date.now()
      )
    )
      throw new AppError("usernameReserved", "That username was recently in use and is still reserved.");
    const id = uuid();
    this.db.users.push({ id, email, passwordHash: hashPassword(input.password, id) });
    const profile = {
      id,
      username,
      display_name: input.displayName.trim() || username,
      bio: "",
      avatar_path: null,
      locale: "bn",
      role: "reader",
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    (profile as any).notification_prefs = {};
    this.db.profiles.push(profile as any);
    if (input.followOfficial === true) {
      const official = this.db.profiles.find((p) => p.username.toLowerCase() === "golponeer");
      if (
        official &&
        official.id !== id &&
        !this.db.follows.some((f) => f.follower_id === id && f.author_id === official.id)
      ) {
        this.db.follows.push({
          follower_id: id,
          author_id: official.id,
          created_at: new Date().toISOString(),
        });
      }
    }
    this.db.sessionUserId = id;
    this.persist();
    this.emit();
    return { needsEmailConfirmation: false };
  }

  async signIn(email: string, password: string): Promise<void> {
    const em = email.trim().toLowerCase();
    const u = this.db.users.find((x) => x.email === em);
    if (!u || u.passwordHash !== hashPassword(password, u.id))
      throw new AppError("signInFailed", "Invalid email or password");
    this.db.sessionUserId = u.id;
    this.persist();
    this.emit();
  }

  async resendSignupConfirmation(email: string): Promise<void> {
    if (!email.trim()) throw new AppError("invalidInput", "Email is required");
    // Demo mode does not reveal whether an email exists.
  }

  async signInWithGoogle(_nextPath?: string): Promise<void> {
    throw new AppError("googleAuthDemoUnavailable", "Google sign-in is unavailable in demo mode.");
  }

  async signInWithGoogleIdToken(
    _token: string,
    _nonce: string,
    _captchaToken?: string
  ): Promise<void> {
    throw new AppError("googleAuthDemoUnavailable", "Google sign-in is unavailable in demo mode.");
  }

  async signOut(): Promise<void> {
    this.db.sessionUserId = null;
    this.persist();
    this.emit();
  }

  async ensureOwnProfile(): Promise<void> {
    // Demo mode creates the profile at signup; nothing to heal.
  }

  async resetPassword(email: string): Promise<void> {
    // Demo: pretend the email was sent. The demo account password is documented.
    const em = email.trim().toLowerCase();
    if (!this.db.users.some((x) => x.email === em)) throw new AppError("generic", "No account with that email");
  }

  async updatePassword(newPassword: string): Promise<void> {
    if (newPassword.length < 6) throw new AppError("weakPassword", "Password too short");
    const s = this.sessionSync();
    if (!s) throw new AppError("signInRequired", "Sign in required");
    const u = this.db.users.find((x) => x.id === s.user.id)!;
    u.passwordHash = hashPassword(newPassword, u.id);
    this.persist();
  }

  async changeUsername(newUsername: string): Promise<void> {
    const s = this.sessionSync();
    if (!s) throw new AppError("signInRequired", "Sign in required");
    const profile = this.db.profiles.find((p) => p.id === s.user.id);
    if (!profile) throw new AppError("generic", "Unknown account");
    const next = newUsername.trim().toLowerCase();
    // Same rules, same order as the change_username() Postgres function.
    if (!/^[a-z0-9_]{3,30}$/.test(next))
      throw new AppError("usernameInvalid", "Usernames are 3-30 characters of lowercase letters, numbers and underscores.");
    if (next === profile.username)
      throw new AppError("usernameSame", "That is already your username.");
    if (
      profile.username_changed_at &&
      new Date(profile.username_changed_at).getTime() > Date.now() - 30 * 86400000
    )
      throw new AppError("usernameCooldown", "You changed your username recently; wait 30 days between changes.");
    if (this.db.profiles.some((p) => p.username === next && p.id !== profile.id))
      throw new AppError("usernameTaken", "That username is already taken.");
    if (
      this.db.usernameRedirects.some(
        (r) =>
          r.old_username === next &&
          r.user_id !== profile.id &&
          new Date(r.expires_at).getTime() > Date.now()
      )
    )
      throw new AppError("usernameReserved", "That username was recently in use and is still reserved.");

    const now = new Date();
    const redirect: UsernameRedirect = {
      old_username: profile.username,
      user_id: profile.id,
      new_username: next,
      expires_at: new Date(now.getTime() + 30 * 86400000).toISOString(),
    };
    this.db.usernameRedirects = this.db.usernameRedirects.filter(
      (r) => r.old_username !== redirect.old_username
    );
    this.db.usernameRedirects.push(redirect);
    // The caller's own earlier reservation of the new name is now moot.
    this.db.usernameRedirects = this.db.usernameRedirects.filter(
      (r) => !(r.old_username === next && r.user_id === profile.id)
    );
    profile.username = next;
    profile.username_changed_at = now.toISOString();
    this.persist();
    this.emit();
  }

  async deleteAccount(): Promise<void> {
    const s = this.sessionSync();
    if (!s) throw new AppError("signInRequired", "Sign in required");
    const uid = s.user.id;
    const myStoryIds = new Set(
      this.db.stories.filter((st) => st.author_id === uid).map((st) => st.id)
    );
    const myCovers = new Set(
      this.db.stories
        .filter((st) => st.author_id === uid)
        .map((st) => st.cover_path)
        .filter((c): c is string => !!c)
    );
    const myChapterIds = new Set(
      this.db.chapters.filter((c) => myStoryIds.has(c.story_id)).map((c) => c.id)
    );
    const myCommentIds = new Set(
      this.db.comments
        .filter((c) => c.author_id === uid || myStoryIds.has(c.story_id) || (c.chapter_id !== null && myChapterIds.has(c.chapter_id)))
        .map((c) => c.id)
    );
    const myTargetIds = new Set([...myStoryIds, ...myChapterIds, ...myCommentIds]);
    // Mirror the Postgres cascades: everything keyed to the user or to
    // their stories/chapters goes with the account.
    this.db.stories = this.db.stories.filter((st) => st.author_id !== uid);
    this.db.chapters = this.db.chapters.filter((c) => !myStoryIds.has(c.story_id));
    this.db.comments = this.db.comments.filter((c) => !myCommentIds.has(c.id));
    this.db.commentLikes = this.db.commentLikes.filter(
      (l) => l.user_id !== uid && !myCommentIds.has(l.comment_id)
    );
    this.db.likes = this.db.likes.filter((l) => l.user_id !== uid && !myStoryIds.has(l.story_id));
    this.db.readingList = this.db.readingList.filter(
      (r) => r.user_id !== uid && !myStoryIds.has(r.story_id)
    );
    this.db.progress = this.db.progress.filter(
      (r) => r.user_id !== uid && !myStoryIds.has(r.story_id)
    );
    this.db.storyViews = this.db.storyViews.filter(
      (v) => v.viewer_id !== uid && !myStoryIds.has(v.story_id)
    );
    this.db.follows = this.db.follows.filter((f) => f.follower_id !== uid && f.author_id !== uid);
    this.db.reports = this.db.reports.filter(
      (r) => r.reporter_id !== uid && !myTargetIds.has(r.target_id)
    );
    this.db.appeals = this.db.appeals.filter((a) => a.author_id !== uid);
    this.db.notifications = this.db.notifications
      .filter((n) => n.user_id !== uid)
      .map((n) => (n.sender_id === uid ? { ...n, sender_id: null } : n));
    this.db.usernameRedirects = this.db.usernameRedirects.filter((r) => r.user_id !== uid);
    this.db.storySlugRedirects = this.db.storySlugRedirects.filter((r) => r.author_id !== uid);
    this.db.profiles = this.db.profiles.filter((p) => p.id !== uid);
    // Mirror the Postgres cascades: the deleted user's keepsakes (own
    // cards + cards from their stories) and licences go with the account.
    const deletedKeepsakeIds = new Set(
      this.db.keepsakes
        .filter((k) => k.owner_id === uid || (k.story_id !== null && myStoryIds.has(k.story_id)))
        .map((k) => k.id)
    );
    this.db.keepsakes = this.db.keepsakes.filter((k) => !deletedKeepsakeIds.has(k.id));
    this.db.keepsakeLikes = this.db.keepsakeLikes.filter(
      (l) => l.user_id !== uid && !deletedKeepsakeIds.has(l.keepsake_id)
    );
    this.db.licences = this.db.licences.filter((l) => l.author_id !== uid && !myStoryIds.has(l.story_id));
    this.db.users = this.db.users.filter((u) => u.id !== uid);
    // Phase 1A: demo thumbnails are keyed by original cover path, so
    // they go with the account like the real prefix-listed objects.
    // Perf: the xs stores are cleared here too (the 640px behaviour).
    // Note: the 440px stores are NOT cleared on this path — a
    // pre-existing gap from the 440px rollout, left untouched here
    // as out of scope for the 320px change (Argon Finding 3).
    for (const c of myCovers) {
      this.thumbStore.delete(c);
      this.thumbDone.delete(c);
      this.thumbFailed.delete(c);
      this.thumbXsStore.delete(c);
      this.thumbXsDone.delete(c);
      this.thumbXsFailed.delete(c);
    }
    this.db.sessionUserId = null;
    this.persist();
    this.emit();
  }

  async resolveUsername(username: string): Promise<string | null> {
    let current = username.toLowerCase();
    const seen = new Set<string>([current]);
    for (let hop = 0; hop < 3; hop++) {
      const r = this.db.usernameRedirects.find((x) => x.old_username === current);
      if (!r || new Date(r.expires_at).getTime() <= Date.now()) break;
      if (seen.has(r.new_username)) break;
      seen.add(r.new_username);
      current = r.new_username;
    }
    return current !== username.toLowerCase() ? current : null;
  }

  async resolveStorySlug(authorId: string, oldSlug: string): Promise<string | null> {
    const r = this.db.storySlugRedirects.find(
      (x) => x.author_id === authorId && x.old_slug === oldSlug
    );
    if (!r) return null;
    const story = this.db.stories.find((s) => s.id === r.story_id);
    return story?.slug ?? null;
  }

  // ---------------------------------------------------------- profiles
  async getProfile(id: string): Promise<Profile | null> {
    return this.db.profiles.find((p) => p.id === id) ?? null;
  }

  async getProfileByUsername(username: string): Promise<Profile | null> {
    return this.db.profiles.find((p) => p.username === username.toLowerCase()) ?? null;
  }

  async searchAuthors(term: string): Promise<Profile[]> {
    const clean = term.trim();
    if (!clean) return [];
    return this.db.profiles
      .filter((p) => matchesTransliterated(p.username, clean) || matchesTransliterated(p.display_name, clean))
      .slice(0, 5);
  }

  async updateProfile(
    id: string,
    patch: Partial<Pick<Profile, "display_name" | "bio" | "locale" | "avatar_path">>
  ): Promise<Profile> {
    const me = await this.requireUid();
    if (me !== id) throw new AppError("notAuthor", "You can only edit your own profile");
    const p = this.db.profiles.find((x) => x.id === id);
    if (!p) throw new AppError("notFound", "Profile not found");
    if (patch.display_name !== undefined) p.display_name = patch.display_name.trim().slice(0, 80);
    if (patch.bio !== undefined) p.bio = patch.bio.trim().slice(0, 500);
    if (patch.locale !== undefined) p.locale = patch.locale;
    if (patch.avatar_path !== undefined) p.avatar_path = patch.avatar_path;
    p.updated_at = new Date().toISOString();
    this.persist();
    return { ...p };
  }

  async getNotificationPrefs(): Promise<Required<NotificationPrefs>> {
    const me = await this.requireUid();
    const p = this.db.profiles.find((x) => x.id === me);
    return resolveNotificationPrefs((p as any)?.notification_prefs);
  }

  async updateNotificationPrefs(patch: Partial<NotificationPrefs>): Promise<void> {
    const me = await this.requireUid();
    const p = this.db.profiles.find((x) => x.id === me);
    if (!p) throw new AppError("notFound", "Profile not found");
    const cur = resolveNotificationPrefs((p as any).notification_prefs);
    (p as any).notification_prefs = { ...cur, ...patch };
    this.persist();
  }

  // ----------------------------------------------------------- stories
  private withAuthor(s: Story): Story {
    const author = this.db.profiles.find((p) => p.id === s.author_id);
    return { ...s, author };
  }

  /** A story is public only when published AND having a published chapter. */
  private isPublicStory(s: Story): boolean {
    return (
      (s.status === "ongoing" || s.status === "complete") &&
      this.db.chapters.some((c) => c.story_id === s.id && c.status === "published")
    );
  }

  private publishedChapterCount(storyId: string): number {
    return this.db.chapters.filter((c) => c.story_id === storyId && c.status === "published").length;
  }

  /** Publishing gate: a story needs at least one published chapter. */
  private requirePublishable(storyId: string): void {
    if (this.publishedChapterCount(storyId) === 0)
      throw new AppError("noPublishedChapters", "Publish at least one chapter first");
  }

  private attachCounts(stories: Story[], opts?: { publishedOnly?: boolean }): void {
    const publishedOnly = opts?.publishedOnly !== false;
    const announcedIds = new Set(
      this.db.anthologies.filter((a) => a.status === "announced").map((a) => a.id)
    );
    for (const s of stories) {
      const chapters = this.db.chapters.filter(
        (c) => c.story_id === s.id && (!publishedOnly || c.status === "published")
      );
      s.chapter_count = chapters.length;
      s.word_count = chapters.reduce((a, c) => a + (c.word_count ?? 0), 0);
      s.like_count = this.db.likes.filter((l) => l.story_id === s.id).length;
      const wins = this.db.anthologySubmissions.filter(
        (sub) => sub.story_id === s.id && sub.is_winner && announcedIds.has(sub.anthology_id)
      );
      s.is_anthology_winner = wins.length > 0;
      const ranks = wins
        .map((w) => w.winner_rank)
        .filter((r): r is number => typeof r === "number" && Number.isFinite(r));
      s.anthology_winner_rank = ranks.length > 0 ? Math.min(...ranks) : null;
    }
  }

  async listStories(f: StoryFilters): Promise<{ stories: Story[]; total: number }> {
    const me = this.sessionSync()?.user.id ?? null;
    let rows = this.db.stories.slice();
    if (f.includeDrafts) {
      if (!me) rows = [];
      else rows = rows.filter((s) => s.author_id === me);
    } else {
      rows = rows.filter((s) => this.isPublicStory(s));
    }
    if (f.authorId) rows = rows.filter((s) => s.author_id === f.authorId);
    if (f.originalAuthors?.length)
      rows = rows.filter((s) => s.original_author != null && f.originalAuthors!.includes(s.original_author));
    if (f.language) rows = rows.filter((s) => s.language === f.language);
    if (f.genre) {
      const wanted = normalizeGenre(f.genre);
      rows = rows.filter((s) => normalizeGenre(s.genre) === wanted);
    }
    if (f.subcategories?.length) {
      const ids = f.subcategories.map((s) => s.trim().toLowerCase()).filter(Boolean);
      rows = rows.filter((s) => ids.some((id) => (s.subcategories ?? []).includes(id)));
    }
    if (f.status) rows = rows.filter((s) => s.status === f.status);
    if (f.pdVerified) rows = rows.filter((s) => !!s.pd_verified);
    if (f.newOnly) {
      const since = Date.now() - 30 * 24 * 60 * 60 * 1000;
      rows = rows.filter((s) => {
        const p = Date.parse((s as any).published_at ?? (s as any).created_at ?? "");
        return !Number.isNaN(p) && p >= since;
      });
    }
    if (f.time) {
      // Word counts attach from chapters below; run that first so the
      // band filter sees real counts (same values the page would get).
      this.attachCounts(rows, { publishedOnly: !f.includeDrafts });
      rows = rows.filter((s) => {
        const m = readingMinutes(s.word_count ?? 0, s.language);
        return f.time === "under15" ? m > 0 && m < 15 : f.time === "15to45" ? m >= 15 && m <= 45 : m > 45;
      });
    }
    {
      const tag = f.tag;
      if (tag) rows = rows.filter((s) => s.tags.includes(tag));
    }
    if (f.q) {
      const rawTerm = f.q.trim();
      const term = rawTerm.toLowerCase();
      if (term) {
        const expanded = expandSearchTerms(rawTerm);
        const mappedGenres = new Set<string>();
        for (const t of expanded) {
          const mg = normalizeGenre(t);
          if (genreSlugFor(mg) !== null) mappedGenres.add(mg);
        }
        const hyphenTerm = term.replace(/ /g, "-");
        rows = rows.filter((s) => {
          const author = this.db.profiles.find((p) => p.id === s.author_id);
          return (
            matchesTransliterated(s.title, rawTerm) ||
            matchesTransliterated(s.summary, rawTerm) ||
            matchesTransliterated(s.original_title, rawTerm) ||
            matchesTransliterated(s.original_author, rawTerm) ||
            s.tags.some((t) => matchesTransliterated(t, rawTerm)) ||
            (s.subcategories ?? []).some((id) => id.includes(term) || id.includes(hyphenTerm)) ||
            mappedGenres.has(normalizeGenre(s.genre)) ||
            (author &&
              (matchesTransliterated(author.username, rawTerm) ||
                matchesTransliterated(author.display_name, rawTerm)))
          );
        });
      }
    }
    if (f.sort === "featured") rows = rows.filter((s) => s.featured_position != null);
    rows.sort((a, b) => {
      if (f.sort === "featured")
        return (
          (a.featured_position ?? Infinity) - (b.featured_position ?? Infinity) ||
          (b.published_at ?? b.created_at).localeCompare(a.published_at ?? a.created_at)
        );
      if (f.sort === "popular")
        return (
          (b.popularity_score ?? 0) - (a.popularity_score ?? 0) ||
          (b.published_at ?? b.created_at).localeCompare(a.published_at ?? a.created_at)
        );
      if (f.sort === "most_viewed")
        return b.view_count - a.view_count || (b.published_at ?? b.created_at).localeCompare(a.published_at ?? a.created_at);
      return (b.published_at ?? b.created_at).localeCompare(a.published_at ?? a.created_at);
    });
    const total = rows.length;
    const limit = f.limit ?? 24;
    const offset = f.offset ?? 0;
    const page = rows.slice(offset, offset + limit).map((s) => this.withAuthor(s));
    this.attachCounts(page, { publishedOnly: !f.includeDrafts });
    return { stories: page, total };
  }

  async listFeaturedStories(limit: number): Promise<Story[]> {
    const byPosition = (a: Story, b: Story) =>
      (a.featured_position ?? Infinity) - (b.featured_position ?? Infinity) ||
      (b.published_at ?? b.created_at).localeCompare(a.published_at ?? a.created_at);
    const picked = this.db.stories
      .filter((s) => s.featured_position != null && this.isPublicStory(s))
      .sort(byPosition)
      .slice(0, limit);
    const stories = picked.map((s) => this.withAuthor(s));
    this.attachCounts(stories);
    return stories;
  }

  async listNewWriterStories(limit = 10): Promise<Story[]> {
    const capped = Math.max(1, Math.min(limit, 20));
    const firstByAuthor = new Map<string, { story: Story; firstPub: string; authorCreated: string }>();
    for (const s of this.db.stories) {
      if (!this.isPublicStory(s)) continue;
      if ((s.origin_type ?? "original") === "classic" || s.pd_verified) continue;
      const author = this.db.profiles.find((p) => p.id === s.author_id);
      if (!author || author.username.toLowerCase() === "golponeer") continue;
      const pub = s.published_at ?? s.created_at;
      const prev = firstByAuthor.get(s.author_id);
      if (!prev || pub.localeCompare(prev.firstPub) < 0 || (pub === prev.firstPub && s.id.localeCompare(prev.story.id) < 0)) {
        firstByAuthor.set(s.author_id, { story: s, firstPub: pub, authorCreated: author.created_at });
      }
    }
    const picked = [...firstByAuthor.values()]
      .sort(
        (a, b) =>
          b.firstPub.localeCompare(a.firstPub) ||
          b.authorCreated.localeCompare(a.authorCreated) ||
          a.story.id.localeCompare(b.story.id)
      )
      .slice(0, capped)
      .map((entry) => this.withAuthor(entry.story));
    this.attachCounts(picked);
    return picked;
  }

  async listRisingStories(opts?: { limit?: number; excludeFeatured?: boolean }): Promise<Story[]> {
    const capped = Math.max(1, Math.min(opts?.limit ?? 10, 20));
    const excludeFeatured = opts?.excludeFeatured !== false;
    const cutoffMs = Date.now() - 14 * 86400000;
    const cutoffDate = new Date(cutoffMs).toISOString().slice(0, 10);

    const scores = new Map<string, number>();
    const bump = (storyId: string, weight: number) => {
      scores.set(storyId, (scores.get(storyId) ?? 0) + weight);
    };

    for (const v of this.db.storyViews) {
      if (v.viewed_on >= cutoffDate) bump(v.story_id, 1);
    }
    for (const l of this.db.likes) {
      if (new Date(l.created_at).getTime() >= cutoffMs) bump(l.story_id, 3);
    }
    for (const cm of this.db.comments) {
      if (cm.status === "visible" && new Date(cm.created_at).getTime() >= cutoffMs) bump(cm.story_id, 4);
    }
    const publicKeepsakeStory = new Map<string, string>();
    for (const k of this.db.keepsakes) {
      if (k.visibility === "public" && k.status === "active" && k.story_id && this.toPublicKeepsake(k)) {
        publicKeepsakeStory.set(k.id, k.story_id);
      }
    }
    for (const kl of this.db.keepsakeLikes) {
      const storyId = publicKeepsakeStory.get(kl.keepsake_id);
      if (storyId && new Date(kl.created_at).getTime() >= cutoffMs) bump(storyId, 3);
    }

    const picked = this.db.stories
      .filter((s) => {
        if (!this.isPublicStory(s)) return false;
        if (excludeFeatured && s.featured_position != null) return false;
        return (scores.get(s.id) ?? 0) > 0;
      })
      .sort((a, b) => {
        const diff = (scores.get(b.id) ?? 0) - (scores.get(a.id) ?? 0);
        if (diff !== 0) return diff;
        const tDiff = (b.published_at ?? b.created_at).localeCompare(a.published_at ?? a.created_at);
        return tDiff !== 0 ? tDiff : a.id.localeCompare(b.id);
      })
      .slice(0, capped)
      .map((s) => this.withAuthor(s));
    this.attachCounts(picked);
    return picked;
  }

  async listStartHereStories(): Promise<Story[]> {
    const eligible = this.db.stories
      .filter((s) => this.isPublicStory(s) && s.status === "complete" && !!s.cover_path)
      .map((s) => this.withAuthor(s));
    this.attachCounts(eligible);
    return eligible
      .filter((s) => {
        const m = readingMinutes(s.word_count ?? 0, s.language);
        return m >= 3 && m <= 13;
      })
      .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
  }

  async listAllFeatured(): Promise<Story[]> {
    return this.db.stories
      .filter((s) => s.featured_position != null)
      .sort(
        (a, b) =>
          (a.featured_position ?? Infinity) - (b.featured_position ?? Infinity) ||
          (b.published_at ?? b.created_at).localeCompare(a.published_at ?? a.created_at),
      )
      .map((s) => this.withAuthor(s));
  }

  async setFeaturedPosition(id: string, position: number | null): Promise<void> {
    const me = await this.requireUid();
    const actor = this.db.profiles.find((p) => p.id === me);
    const isMod = actor?.role === "moderator" || actor?.role === "admin";
    if (!isMod) throw new AppError("notAllowed", "Only moderators can change featured stories");
    const s = this.db.stories.find((x) => x.id === id);
    if (!s) throw new AppError("notFound", "Story not found");
    if (position !== null && (!Number.isInteger(position) || position < 1))
      throw new AppError("generic", "Invalid featured position");
    const wasFeatured = s.featured_position != null;
    s.featured_position = position;
    s.updated_at = new Date().toISOString();
    // Notify the author once on the NULL -> NOT NULL transition only.
    if (!wasFeatured && position !== null && (s.status === "ongoing" || s.status === "complete")) {
      const author = this.db.profiles.find((p) => p.id === s.author_id);
      const link = author?.username ? `/stories/${author.username}/${s.slug}` : null;
      this.pushNotification(
        s.author_id,
        "story_featured",
        { storyId: s.id, storyTitle: s.title, storySlug: s.slug },
        link
      );
    }
    this.persist();
  }

  private async requireShelfModerator(): Promise<void> {
    const me = await this.requireUid();
    const actor = this.db.profiles.find((p) => p.id === me);
    if (actor?.role !== "moderator" && actor?.role !== "admin")
      throw new AppError("notAllowed", "Only moderators can manage shelves");
  }

  async listCuratedShelves(): Promise<CuratedShelf[]> {
    const shelves = (this.db.shelves ?? []).slice().sort((a, b) => a.position - b.position);
    return shelves.map((sh) => {
      const stories = (this.db.shelf_items ?? [])
        .filter((it) => it.shelf_id === sh.id)
        .sort((a, b) => a.position - b.position)
        .map((it) => this.db.stories.find((s) => s.id === it.story_id))
        .filter((s): s is Story => !!s && this.isPublicStory(s))
        .map((s) => this.withAuthor(s));
      this.attachCounts(stories);
      return { id: sh.id, name: sh.name, slug: sh.slug ?? slugify(sh.name), tagline: sh.tagline ?? null, layout: sh.layout, position: sh.position, accent: (sh as any).accent ?? "gold", stories };
    });
  }

  async getShelfBySlug(slug: string): Promise<CuratedShelf | null> {
    const sh = (this.db.shelves ?? []).find((s) => s.slug === slug);
    if (!sh) return null;
    const stories = (this.db.shelf_items ?? [])
      .filter((it) => it.shelf_id === sh.id)
      .sort((a, b) => a.position - b.position)
      .map((it) => this.db.stories.find((s) => s.id === it.story_id))
      .filter((s): s is Story => !!s && this.isPublicStory(s))
      .map((s) => this.withAuthor(s));
    this.attachCounts(stories);
    return { id: sh.id, name: sh.name, slug: sh.slug ?? slugify(sh.name), tagline: sh.tagline ?? null, layout: sh.layout, position: sh.position, accent: (sh as any).accent ?? "gold", stories };
  }

  async createShelf(name: string, layout: ShelfLayout, tagline?: string | null, accent?: string): Promise<CuratedShelf> {
    await this.requireShelfModerator();
    const clean = name.trim();
    if (!clean || clean.length > 80) throw new AppError("generic", "Invalid shelf name");
    const position = Math.max(0, ...(this.db.shelves ?? []).map((s) => s.position)) + 1;
    const taken = new Set((this.db.shelves ?? []).map((s) => s.slug));
    let slug = slugify(clean);
    for (let n = 2; taken.has(slug); n++) slug = `${slugify(clean)}-${n}`;
    const shelf = { id: uuid(), name: clean, slug, tagline: tagline?.trim() || null, layout, position, accent: accent ?? "gold", created_at: new Date().toISOString() };
    (this.db.shelves ??= []).push(shelf);
    this.persist();
    return { ...shelf, stories: [] };
  }

  async updateShelf(id: string, patch: { name?: string; tagline?: string | null; layout?: ShelfLayout; position?: number; accent?: string }): Promise<void> {
    await this.requireShelfModerator();
    const sh = (this.db.shelves ?? []).find((s) => s.id === id);
    if (!sh) throw new AppError("notFound", "Shelf not found");
    if (patch.name !== undefined) {
      const clean = patch.name.trim();
      if (!clean || clean.length > 80) throw new AppError("generic", "Invalid shelf name");
      sh.name = clean;
    }
    if (patch.tagline !== undefined) sh.tagline = patch.tagline?.trim() || null;
    if (patch.layout !== undefined) sh.layout = patch.layout;
    if (patch.accent !== undefined) (sh as any).accent = patch.accent;
    if (patch.position !== undefined) {
      if (!Number.isInteger(patch.position) || patch.position < 1) throw new AppError("generic", "Invalid shelf position");
      sh.position = patch.position;
    }
    this.persist();
  }

  async deleteShelf(id: string): Promise<void> {
    await this.requireShelfModerator();
    this.db.shelves = (this.db.shelves ?? []).filter((s) => s.id !== id);
    this.db.shelf_items = (this.db.shelf_items ?? []).filter((it) => it.shelf_id !== id);
    this.persist();
  }

  async addShelfItem(shelfId: string, storyId: string): Promise<void> {
    await this.requireShelfModerator();
    if (!(this.db.shelves ?? []).some((s) => s.id === shelfId)) throw new AppError("notFound", "Shelf not found");
    if (!(this.db.shelf_items ?? []).some((it) => it.shelf_id === shelfId && it.story_id === storyId)) {
      const position = Math.max(0, ...(this.db.shelf_items ?? []).filter((it) => it.shelf_id === shelfId).map((it) => it.position)) + 1;
      (this.db.shelf_items ??= []).push({ shelf_id: shelfId, story_id: storyId, position });
      this.persist();
    }
  }

  async removeShelfItem(shelfId: string, storyId: string): Promise<void> {
    await this.requireShelfModerator();
    this.db.shelf_items = (this.db.shelf_items ?? []).filter((it) => !(it.shelf_id === shelfId && it.story_id === storyId));
    this.persist();
  }

  async setShelfItemPosition(shelfId: string, storyId: string, position: number): Promise<void> {
    await this.requireShelfModerator();
    const it = (this.db.shelf_items ?? []).find((x) => x.shelf_id === shelfId && x.story_id === storyId);
    if (!it) throw new AppError("notFound", "Shelf item not found");
    if (!Number.isInteger(position) || position < 1) throw new AppError("generic", "Invalid item position");
    it.position = position;
    this.persist();
  }

  async getStory(id: string): Promise<Story | null> {
    const s = this.db.stories.find((x) => x.id === id);
    if (!s) return null;
    const out = this.withAuthor(s);
    this.attachCounts([out]);
    return out;
  }

  async getStoryBySlug(authorUsername: string, slug: string): Promise<Story | null> {
    const profile = await this.getProfileByUsername(authorUsername);
    if (!profile) return null;
    const s = this.db.stories.find((x) => x.author_id === profile.id && x.slug === slug);
    if (!s) return null;
    const me = this.sessionSync()?.user.id ?? null;
    const isOwner = me === s.author_id;
    const actor = me ? this.db.profiles.find((p) => p.id === me) : undefined;
    const isMod = actor?.role === "moderator" || actor?.role === "admin";
    if (!isOwner && !isMod && !this.isPublicStory(s)) return null;
    const out = this.withAuthor(s);
    this.attachCounts([out]);
    return out;
  }

  private async requireUid(): Promise<string> {
    const s = this.sessionSync();
    if (!s) throw new AppError("signInRequired", "Sign in required");
    return s.user.id;
  }

  private requireOwner(story: Story, me: string): void {
    if (story.author_id !== me) throw new AppError("notAuthor", "Only the author can do that");
  }

  async createStory(input: StoryInput): Promise<Story> {
    const me = await this.requireUid();
    if (!input.title.trim()) throw new AppError("emptyTitle", "Title required");
    const slug = slugify(input.slug || input.title);
    if (this.db.stories.some((s) => s.author_id === me && s.slug === slug))
      throw new AppError("conflict", "You already have a story with this slug");
    // Mirror the SQL trigger: claiming a slug clears its stale redirects,
    // so a re-taken slug never misdirects after its previous owner is gone.
    this.db.storySlugRedirects = this.db.storySlugRedirects.filter(
      (r) => !(r.author_id === me && r.old_slug === slug)
    );
    const now = new Date().toISOString();
    const story: Story = {
      id: uuid(),
      author_id: me,
      title: input.title.trim().slice(0, 200),
      slug,
      summary: input.summary.trim().slice(0, 2000),
      language: input.language,
      genre: input.genre.trim().slice(0, 60) || "general",
      tags: input.tags.map((t) => t.trim()).filter(Boolean).slice(0, 10),
      subcategories: normalizeSubcategories(input.subcategories),
      status: "draft",
      content_notice: (input.content_notice ?? "").trim().slice(0, 500),
      cover_path: null,
      view_count: 0,
      popularity_score: 0,
      created_at: now,
      updated_at: now,
      published_at: null,
      origin_type: input.origin_type ?? "original",
      original_author: input.original_author?.trim() || null,
      original_title: input.original_title?.trim() || null,
      translator_name: input.translator_name?.trim() || null,
      adapter_name: input.adapter_name?.trim() || null,
      edition_source: input.edition_source?.trim() || null,
      publication_details: input.publication_details?.trim() || null,
    };
    this.db.stories.push(story);
    this.persist();
    return this.withAuthor(story);
  }

  async updateStory(id: string, patch: Partial<StoryInput & { status: Story["status"]; cover_path: string | null }>): Promise<Story> {
    const me = await this.requireUid();
    const s = this.db.stories.find((x) => x.id === id);
    if (!s) throw new AppError("notFound", "Story not found");
    const actor = this.db.profiles.find((p) => p.id === me);
    const isMod = actor?.role === "moderator" || actor?.role === "admin";
    if (!isMod) this.requireOwner(s, me);
    else if (patch.status === undefined) this.requireOwner(s, me); // mods may only flip status
    if (patch.title !== undefined) {
      if (!patch.title.trim()) throw new AppError("emptyTitle", "Title required");
      s.title = patch.title.trim().slice(0, 200);
    }
    if (patch.slug !== undefined) {
      const nextSlug = slugify(patch.slug || s.title);
      if (nextSlug !== s.slug) {
        // Mirror the SQL trigger: claiming the new slug clears its stale
        // redirects, then record the old slug, latest owner wins.
        this.db.storySlugRedirects = this.db.storySlugRedirects.filter(
          (r) =>
            !(r.author_id === s.author_id && (r.old_slug === nextSlug || r.old_slug === s.slug))
        );
        this.db.storySlugRedirects.push({
          author_id: s.author_id,
          old_slug: s.slug,
          story_id: s.id,
          created_at: new Date().toISOString(),
        });
      }
      s.slug = nextSlug;
    }
    if (patch.summary !== undefined) s.summary = patch.summary.trim().slice(0, 2000);
    if (patch.language !== undefined) s.language = patch.language;
    if (patch.genre !== undefined) s.genre = patch.genre.trim().slice(0, 60) || "general";
    if (patch.tags !== undefined) s.tags = patch.tags.map((t) => t.trim()).filter(Boolean).slice(0, 10);
    if (patch.subcategories !== undefined) s.subcategories = normalizeSubcategories(patch.subcategories);
    if (patch.content_notice !== undefined) s.content_notice = patch.content_notice.trim().slice(0, 500);
    if (patch.origin_type !== undefined) {
      // Mirror the SQL trigger: flipping away from 'original' withdraws
      // active licences (flipping back does not silently reactivate).
      const wasOrig = (s.origin_type ?? "original") === "original";
      const nowOrig = patch.origin_type === "original";
      s.origin_type = patch.origin_type;
      if (wasOrig && !nowOrig) {
        for (const l of this.db.licences.filter((x) => x.story_id === id && !x.withdrawn_at)) {
          l.withdrawn_at = new Date().toISOString();
        }
      }
    }
    if (patch.original_author !== undefined) s.original_author = patch.original_author?.trim() || null;
    if (patch.original_title !== undefined) s.original_title = patch.original_title?.trim() || null;
    if (patch.translator_name !== undefined) s.translator_name = patch.translator_name?.trim() || null;
    if (patch.adapter_name !== undefined) s.adapter_name = patch.adapter_name?.trim() || null;
    if (patch.edition_source !== undefined) s.edition_source = patch.edition_source?.trim() || null;
    if (patch.publication_details !== undefined) s.publication_details = patch.publication_details?.trim() || null;
    if (patch.cover_path !== undefined) s.cover_path = patch.cover_path;
    if (patch.status !== undefined) {
      const allowed: Story["status"][] = ["draft", "ongoing", "complete", "hidden"];
      if (!allowed.includes(patch.status)) throw new AppError("generic", "Invalid status");
      // state machine: draft -> ongoing/complete; ongoing <-> complete; any -> hidden (mods); hidden -> ongoing/complete
      // Publishing (entering ongoing/complete from anything else) needs a published chapter.
      const enteringPublic =
        (patch.status === "ongoing" || patch.status === "complete") &&
        s.status !== "ongoing" && s.status !== "complete";
      if (enteringPublic) this.requirePublishable(id);
      const hadPublishedBefore = !!s.published_at;
      s.status = patch.status;
      if ((patch.status === "ongoing" || patch.status === "complete") && !s.published_at) {
        s.published_at = new Date().toISOString();
      }
      if (enteringPublic && !hadPublishedBefore) {
        this.notifyNewStory(s.author_id, s);
      }
    }
    s.updated_at = new Date().toISOString();
    this.persist();
    return this.withAuthor({ ...s });
  }

  async deleteStory(id: string): Promise<boolean> {
    const me = await this.requireUid();
    const i = this.db.stories.findIndex((x) => x.id === id);
    if (i < 0) throw new AppError("notFound", "Story not found");
    this.requireOwner(this.db.stories[i], me);
    this.db.stories.splice(i, 1);
    this.db.chapters = this.db.chapters.filter((c) => c.story_id !== id);
    this.db.storySlugRedirects = this.db.storySlugRedirects.filter((r) => r.story_id !== id);
    this.db.readingList = this.db.readingList.filter((r) => r.story_id !== id);
    this.db.likes = this.db.likes.filter((l) => l.story_id !== id);
    this.db.progress = this.db.progress.filter((p) => p.story_id !== id);
    this.persist();
    return true;
  }

  async listGenres(): Promise<string[]> {
    const set = new Set<string>();
    for (const s of this.db.stories) {
      if (this.isPublicStory(s)) set.add(normalizeGenre(s.genre));
    }
    return sortGenres(set);
  }

  async listSubcategoriesInUse(): Promise<string[]> {
    const set = new Set<string>();
    for (const s of this.db.stories) {
      if (this.isPublicStory(s)) {
        for (const sub of normalizeSubcategories(s.subcategories)) set.add(sub);
      }
    }
    return [...set].sort();
  }

  // ---------------------------------------------------------- chapters
  private storyOfChapter(chapterId: string): Story {
    const c = this.db.chapters.find((x) => x.id === chapterId);
    if (!c) throw new AppError("notFound", "Chapter not found");
    const s = this.db.stories.find((x) => x.id === c.story_id);
    if (!s) throw new AppError("notFound", "Story not found");
    return s;
  }

  async listChapters(storyId: string, opts?: { publishedOnly?: boolean }): Promise<ChapterListItem[]> {
    const publishedOnly = opts?.publishedOnly !== false;
    const me = this.sessionSync()?.user.id ?? null;
    const story = this.db.stories.find((s) => s.id === storyId);
    if (!story) return [];
    const actor = me ? this.db.profiles.find((p) => p.id === me) : undefined;
    const isMod = actor?.role === "moderator" || actor?.role === "admin";
    if (!publishedOnly && story.author_id !== me && !isMod) throw new AppError("notAuthor", "Only the author can view drafts");
    return this.db.chapters
      .filter((c) => c.story_id === storyId && (!publishedOnly || c.status === "published"))
      .sort((a, b) => a.position - b.position)
      // Light list (V4-04): project metadata only, mirroring the Supabase
      // provider's column select — bodies never travel with a list.
      .map((c) => ({
        id: c.id,
        story_id: c.story_id,
        title: c.title,
        slug: c.slug,
        position: c.position,
        status: c.status,
        word_count: c.word_count,
        published_at: c.published_at,
        created_at: c.created_at,
        updated_at: c.updated_at,
      }));
  }

  async getPublicChaptersMetadata(ids: string[]): Promise<PublicChapterMetadata[]> {
    const unique = new Set(ids.filter((id) => typeof id === "string" && id.trim().length > 0));
    if (unique.size === 0) return [];
    const storiesById = new Map(this.db.stories.map((s) => [s.id, s]));
    const out: PublicChapterMetadata[] = [];
    for (const c of this.db.chapters) {
      if (!unique.has(c.id) || c.status !== "published") continue;
      const st = storiesById.get(c.story_id);
      if (!st || (st.status !== "ongoing" && st.status !== "complete")) continue;
      out.push({
        id: c.id,
        updated_at: c.updated_at,
        title: c.title,
        slug: c.slug,
        story_id: c.story_id,
      });
    }
    return out;
  }

  async getChapterBySlug(storyId: string, slug: string, opts?: { publishedOnly?: boolean }): Promise<Chapter | null> {
    const publishedOnly = opts?.publishedOnly !== false;
    const c = this.db.chapters.find((x) => x.story_id === storyId && x.slug === slug);
    if (!c) return null;
    if (publishedOnly && c.status !== "published") {
      const me = this.sessionSync()?.user.id ?? null;
      const story = this.db.stories.find((s) => s.id === storyId);
      if (!story || story.author_id !== me) return null;
    }
    return { ...c, story: this.withAuthor(this.db.stories.find((s) => s.id === storyId)!) };
  }

  async getChapter(id: string): Promise<Chapter | null> {
    const c = this.db.chapters.find((x) => x.id === id);
    if (!c) return null;
    const story = this.db.stories.find((s) => s.id === c.story_id)!;
    return { ...c, story: this.withAuthor(story) };
  }

  async createChapter(storyId: string, input: ChapterInput): Promise<Chapter> {
    const me = await this.requireUid();
    const story = this.db.stories.find((s) => s.id === storyId);
    if (!story) throw new AppError("notFound", "Story not found");
    this.requireOwner(story, me);
    if (!input.title.trim()) throw new AppError("emptyTitle", "Chapter title required");
    const title = input.title.trim();
    // Same rules as the Supabase provider (parity): untitled chapters get
    // a unique placeholder slug, and position is max+1, not count.
    const slug = input.slug
      ? slugify(input.slug)
      : title === "Untitled chapter" || title === "শিরোনামহীন অধ্যায়" || !title
        ? `untitled-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
        : slugify(title);
    if (this.db.chapters.some((c) => c.story_id === storyId && c.slug === slug))
      throw new AppError("conflict", "Chapter slug already used in this story");
    const text = docToText(input.body);
    const now = new Date().toISOString();
    const position = this.db.chapters
      .filter((c) => c.story_id === storyId)
      .reduce((max, c) => Math.max(max, c.position), -1) + 1;
    const ch: Chapter = {
      id: uuid(),
      story_id: storyId,
      title: input.title.trim().slice(0, 200),
      slug,
      body_json: input.body,
      body_text: text,
      position,
      status: "draft",
      word_count: countWords(text),
      published_at: null,
      created_at: now,
      updated_at: now,
    };
    this.db.chapters.push(ch);
    story.updated_at = now;
    this.persist();
    return { ...ch };
  }

  async updateChapter(id: string, patch: Partial<ChapterInput & { status: Chapter["status"] }>): Promise<Chapter> {
    const me = await this.requireUid();
    const c = this.db.chapters.find((x) => x.id === id);
    if (!c) throw new AppError("notFound", "Chapter not found");
    const story = this.storyOfChapter(id);
    const prevStatus = c.status;
    const actor = this.db.profiles.find((p) => p.id === me);
    const isMod = actor?.role === "moderator" || actor?.role === "admin";
    if (!isMod) this.requireOwner(story, me);
    else if (patch.status === undefined) this.requireOwner(story, me);
    if (patch.title !== undefined) {
      if (!patch.title.trim()) throw new AppError("emptyTitle", "Chapter title required");
      c.title = patch.title.trim().slice(0, 200);
    }
    if (patch.slug !== undefined) c.slug = slugify(patch.slug || c.title);
    if (patch.body !== undefined) {
      c.body_json = patch.body;
      c.body_text = docToText(patch.body);
      c.word_count = countWords(c.body_text);
    }
    const hadPublishedBefore = !!c.published_at;
    if (patch.status !== undefined) {
      const allowed: Chapter["status"][] = ["draft", "published", "unpublished", "hidden"];
      if (!allowed.includes(patch.status)) throw new AppError("generic", "Invalid status");
      if (patch.status === "published") {
        if (!c.title.trim() || !c.body_text.trim()) throw new AppError("emptyChapter", "Write something before publishing");
        c.published_at = c.published_at ?? new Date().toISOString();
      }
      c.status = patch.status;
    }
    const becamePublished = patch.status === "published" && prevStatus !== "published";
    const storyIsPublic = story.status === "ongoing" || story.status === "complete";
    c.updated_at = new Date().toISOString();
    story.updated_at = c.updated_at;
    if (becamePublished && !hadPublishedBefore && storyIsPublic) {
      this.notifyNewChapter(story.author_id, story, c);
    }
    this.persist();
    return { ...c };
  }

  async deleteChapter(id: string): Promise<void> {
    const me = await this.requireUid();
    const i = this.db.chapters.findIndex((x) => x.id === id);
    if (i < 0) throw new AppError("notFound", "Chapter not found");
    this.requireOwner(this.storyOfChapter(id), me);
    const [removed] = this.db.chapters.splice(i, 1);
    // resequence positions
    this.db.chapters
      .filter((c) => c.story_id === removed.story_id)
      .sort((a, b) => a.position - b.position)
      .forEach((c, idx) => (c.position = idx));
    this.persist();
  }

  /** V4-20: swap positions with the neighbouring chapter (author only). */
  async moveChapter(id: string, direction: "up" | "down"): Promise<Chapter> {
    const me = await this.requireUid();
    const c = this.db.chapters.find((x) => x.id === id);
    if (!c) throw new AppError("notFound", "Chapter not found");
    this.requireOwner(this.storyOfChapter(id), me);
    const siblings = this.db.chapters
      .filter((x) => x.story_id === c.story_id)
      .sort((a, b) => a.position - b.position);
    const idx = siblings.findIndex((x) => x.id === id);
    const swapIdx = direction === "up" ? idx - 1 : idx + 1;
    if (idx < 0 || swapIdx < 0 || swapIdx >= siblings.length) return { ...c };
    const other = siblings[swapIdx];
    const tmp = c.position;
    c.position = other.position;
    other.position = tmp;
    const now = new Date().toISOString();
    c.updated_at = now;
    other.updated_at = now;
    this.persist();
    return { ...c };
  }

  // ------------------------------------------------------------ social
  async isFollowing(authorId: string): Promise<boolean> {
    const me = this.sessionSync()?.user.id;
    if (!me) return false;
    return this.db.follows.some((f) => f.follower_id === me && f.author_id === authorId);
  }

  async toggleFollow(authorId: string): Promise<boolean> {
    const me = await this.requireUid();
    if (me === authorId) throw new AppError("generic", "You cannot follow yourself");
    const i = this.db.follows.findIndex((f) => f.follower_id === me && f.author_id === authorId);
    if (i >= 0) {
      this.db.follows.splice(i, 1);
      this.persist();
      return false;
    }
    this.db.follows.push({ follower_id: me, author_id: authorId, created_at: new Date().toISOString() });
    // Notify followed author once per (author, follower) pair (unfollow/refollow never spams).
    const alreadyNotified = this.db.notifications.some(
      (n) => n.user_id === authorId && n.type === "new_follower" && n.data?.followerId === me
    );
    if (!alreadyNotified) {
      const follower = this.db.profiles.find((p) => p.id === me);
      this.pushNotification(
        authorId,
        "new_follower",
        {
          followerId: me,
          followerName: follower?.display_name || follower?.username || "",
          followerUsername: follower?.username ?? "",
        },
        follower?.username ? `/authors/${follower.username}` : null
      );
    }
    // First-follower milestone (deduped permanently)
    const hasFollowerMilestone = this.db.notifications.some(
      (n) => n.user_id === authorId && n.type === "writer_milestone" && n.data?.milestone === "first_follower"
    );
    if (!hasFollowerMilestone) {
      const authorProf = this.db.profiles.find((p) => p.id === authorId);
      this.pushNotification(
        authorId,
        "writer_milestone",
        { milestone: "first_follower" },
        authorProf?.username ? `/authors/${authorProf.username}` : "/write"
      );
    }
    this.persist();
    return true;
  }

  async getFollowerCount(authorId: string): Promise<number> {
    return this.db.follows.filter((f) => f.author_id === authorId).length;
  }

  async getFollowingCount(userId: string): Promise<number> {
    return this.db.follows.filter((f) => f.follower_id === userId).length;
  }

  async getFollowing(userId: string): Promise<Profile[]> {
    const ids = this.db.follows.filter((f) => f.follower_id === userId).map((f) => f.author_id);
    return this.db.profiles.filter((p) => ids.includes(p.id)).map((p) => ({ ...p }));
  }

  async hasLiked(storyId: string): Promise<boolean> {
    const me = this.sessionSync()?.user.id;
    if (!me) return false;
    return this.db.likes.some((l) => l.user_id === me && l.story_id === storyId);
  }

  async toggleLike(storyId: string): Promise<boolean> {
    const me = await this.requireUid();
    const i = this.db.likes.findIndex((l) => l.user_id === me && l.story_id === storyId);
    if (i >= 0) {
      this.db.likes.splice(i, 1);
      this.persist();
      return false;
    }
    this.db.likes.push({ user_id: me, story_id: storyId, created_at: new Date().toISOString() });
    // First-like milestone (no self, deduped permanently)
    const story = this.db.stories.find((s) => s.id === storyId);
    if (story && this.isPublicStory(story) && story.author_id !== me) {
      const already = this.db.notifications.some(
        (n) =>
          n.user_id === story.author_id &&
          n.type === "writer_milestone" &&
          n.data?.milestone === "first_like" &&
          n.data?.storyId === story.id
      );
      if (!already) {
        const author = this.db.profiles.find((p) => p.id === story.author_id);
        this.pushNotification(
          story.author_id,
          "writer_milestone",
          { milestone: "first_like", storyId: story.id, storyTitle: story.title },
          author?.username ? `/stories/${author.username}/${story.slug}` : "/write"
        );
      }
    }
    this.persist();
    return true;
  }

  async getLikeCount(storyId: string): Promise<number> {
    return this.db.likes.filter((l) => l.story_id === storyId).length;
  }

  async isInReadingList(storyId: string): Promise<boolean> {
    const me = this.sessionSync()?.user.id;
    if (!me) return false;
    return this.db.readingList.some((r) => r.user_id === me && r.story_id === storyId);
  }

  async toggleReadingList(storyId: string): Promise<boolean> {
    const me = await this.requireUid();
    const i = this.db.readingList.findIndex((r) => r.user_id === me && r.story_id === storyId);
    if (i >= 0) {
      this.db.readingList.splice(i, 1);
      this.persist();
      return false;
    }
    this.db.readingList.push({ user_id: me, story_id: storyId, created_at: new Date().toISOString() });
    this.persist();
    return true;
  }

  async getReadingList(): Promise<Story[]> {
    const me = await this.requireUid();
    const ids = this.db.readingList
      .filter((r) => r.user_id === me)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((r) => r.story_id);
    const stories = ids
      .map((id) => this.db.stories.find((s) => s.id === id))
      .filter((s): s is Story => !!s && this.isPublicStory(s))
      .map((s) => this.withAuthor(s));
    this.attachCounts(stories);
    return stories;
  }

  async isFinished(storyId: string): Promise<boolean> {
    const me = this.sessionSync()?.user.id;
    if (!me) return false;
    return this.db.finished.some((r) => r.user_id === me && r.story_id === storyId);
  }

  async toggleFinished(storyId: string): Promise<boolean> {
    const me = await this.requireUid();
    const i = this.db.finished.findIndex((r) => r.user_id === me && r.story_id === storyId);
    if (i >= 0) {
      this.db.finished.splice(i, 1);
      this.persist();
      return false;
    }
    this.db.finished.push({ user_id: me, story_id: storyId, finished_at: new Date().toISOString(), is_auto: false });
    this.persist();
    return true;
  }

  async getFinishedChapterIds(storyId: string): Promise<string[]> {
    const me = this.sessionSync()?.user.id;
    if (!me) return [];
    return this.db.finishedChapters.filter((r) => r.user_id === me && r.story_id === storyId).map((r) => r.chapter_id);
  }

  async setChapterFinished(storyId: string, chapterId: string, finished: boolean): Promise<boolean> {
    const me = await this.requireUid();
    const i = this.db.finishedChapters.findIndex((r) => r.user_id === me && r.chapter_id === chapterId);
    if (finished && i < 0) {
      this.db.finishedChapters.push({ user_id: me, story_id: storyId, chapter_id: chapterId, finished_at: new Date().toISOString() });
    } else if (!finished && i >= 0) {
      this.db.finishedChapters.splice(i, 1);
    }
    this.syncFinishedStory(me, storyId);
    this.persist();
    return finished;
  }

  async healAutoFinished(storyId: string): Promise<void> {
    const me = this.sessionSync()?.user.id;
    if (!me) return;
    this.healAutoRows(me, [storyId]);
    this.persist();
  }

  /** Demo mirror of the Supabase sync: all published chapters finished →
   *  ensure a row (auto, unless one already exists); otherwise remove an
   *  auto row only — a manual story mark survives chapter unmarks. */
  private syncFinishedStory(me: string, storyId: string): void {
    const published = this.db.chapters.filter((c) => c.story_id === storyId && c.status === "published");
    const finished = new Set(this.db.finishedChapters.filter((r) => r.user_id === me && r.story_id === storyId).map((r) => r.chapter_id));
    const allFinished = published.length > 0 && published.every((c) => finished.has(c.id));
    const row = this.db.finished.find((r) => r.user_id === me && r.story_id === storyId);
    if (allFinished) {
      if (!row) this.db.finished.push({ user_id: me, story_id: storyId, finished_at: new Date().toISOString(), is_auto: true });
      return;
    }
    if (row?.is_auto) this.db.finished.splice(this.db.finished.indexOf(row), 1);
  }

  /** Demo mirror of the Supabase heal: delete stale auto rows, never insert. */
  private healAutoRows(me: string, storyIds?: string[]): void {
    for (const row of [...this.db.finished].filter((r) => r.user_id === me && r.is_auto && (!storyIds || storyIds.includes(r.story_id)))) {
      const published = this.db.chapters.filter((c) => c.story_id === row.story_id && c.status === "published");
      const finished = new Set(this.db.finishedChapters.filter((r) => r.user_id === me && r.story_id === row.story_id).map((r) => r.chapter_id));
      if (!(published.length > 0 && published.every((c) => finished.has(c.id)))) {
        this.db.finished.splice(this.db.finished.indexOf(row), 1);
      }
    }
  }

  async getFinishedStories(): Promise<Story[]> {
    const me = await this.requireUid();
    this.healAutoRows(me);
    this.persist();
    const ids = this.db.finished
      .filter((r) => r.user_id === me)
      .sort((a, b) => b.finished_at.localeCompare(a.finished_at))
      .map((r) => r.story_id);
    const stories = ids
      .map((id) => this.db.stories.find((s) => s.id === id))
      .filter((s): s is Story => !!s && this.isPublicStory(s))
      .map((s) => this.withAuthor(s));
    this.attachCounts(stories);
    return stories;
  }

  async getProgress(storyId: string): Promise<ReadingProgress | null> {
    const me = this.sessionSync()?.user.id;
    if (!me) return null;
    return this.db.progress.find((p) => p.user_id === me && p.story_id === storyId) ?? null;
  }

  async saveProgress(storyId: string, chapterId: string | null, position: ReadingPosition): Promise<void> {
    const me = this.sessionSync()?.user.id;
    if (!me) return;
    const now = new Date().toISOString();
    const ratio = Math.min(1, Math.max(0, position.scrollRatio));
    const blockIndex = position.blockIndex ?? null;
    const blockOffset = position.blockOffset == null ? null : Math.min(1, Math.max(0, position.blockOffset));
    const existing = this.db.progress.find((p) => p.user_id === me && p.story_id === storyId);
    if (existing) {
      existing.chapter_id = chapterId;
      existing.scroll_ratio = ratio;
      existing.block_index = blockIndex;
      existing.block_offset = blockOffset;
      existing.updated_at = now;
    } else {
      this.db.progress.push({ user_id: me, story_id: storyId, chapter_id: chapterId, scroll_ratio: ratio, block_index: blockIndex, block_offset: blockOffset, updated_at: now });
    }
    this.persist();
  }

  async removeProgress(storyId: string): Promise<void> {
    const me = await this.requireUid();
    this.db.progress = this.db.progress.filter((p) => !(p.user_id === me && p.story_id === storyId));
    this.persist();
  }

  async getInProgressStories(): Promise<{ story: Story; progress: ReadingProgress }[]> {    const me = await this.requireUid();
    this.healAutoRows(me, this.db.progress.filter((p) => p.user_id === me).map((p) => p.story_id));
    this.persist();
    const finished = new Set(this.db.finished.filter((r) => r.user_id === me).map((r) => r.story_id));
    return this.db.progress
      .filter((p) => p.user_id === me && !finished.has(p.story_id))
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      .slice(0, 20)
      .map((p) => {
        const s = this.db.stories.find((x) => x.id === p.story_id);
        if (!s || !this.isPublicStory(s)) return null;
        const story = this.withAuthor(s);
        this.attachCounts([story]);
        return { story, progress: { ...p } };
      })
      .filter((x): x is { story: Story; progress: ReadingProgress } => !!x);
  }

  // ------------------------------------------------------- story views
  /**
   * Demo mirror of record_story_view / record_chapter_view (Phase 1):
   * same gates, same dedup, same caps, same score formula as the SQL.
   * Single-threaded JS needs no advisory lock — cap check + insert are
   * already atomic here. Signed-in callers always use their account id;
   * a supplied anonId is ignored when signed in, exactly like the SQL.
   */
  private viewerKey(anonId?: string): { key: string; viewerId: string | null; anonId: string | null } | null {
    const me = this.sessionSync()?.user.id ?? null;
    if (me) return { key: `u:${me}`, viewerId: me, anonId: null };
    if (anonId && isUuid(anonId)) {
      const normalized = anonId.toLowerCase();
      return { key: `a:${normalized}`, viewerId: null, anonId: normalized };
    }
    return null;
  }

  private utcToday(): string {
    return new Date().toISOString().slice(0, 10);
  }

  /** Demo mirror of refresh_story_popularity: trailing 30 days (today + 30 prior UTC dates). Phase 2 blend: 0.4 completion + 0.3 bonus + 0.3 read-through. */
  private refreshStoryPopularity(storyId: string, persist = true): void {
    const s = this.db.stories.find((x) => x.id === storyId);
    if (!s) return;
    const cutoff = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    const inWindow = (viewedOn: string) => viewedOn >= cutoff;
    const publishedChapters = this.db.chapters.filter((c) => c.story_id === storyId && c.status === "published");
    const total = publishedChapters.length;
    if (total === 0) {
      s.popularity_score = 0;
      if (persist) this.persist();
      return;
    }
    const wpm = s.language === "bn" ? 180 : 220;
    const expectedOf = (wordCount: number) => (wordCount > 0 ? (wordCount / wpm) * 60 : 0);
    const readers = [
      ...new Set(
        this.db.storyViews
          .filter((v) => v.story_id === storyId && inWindow(v.viewed_on))
          .map((v) => v.viewer_key)
      ),
    ];
    const chapterById = new Map(publishedChapters.map((c) => [c.id, c]));
    let depthSum = 0;
    for (const key of readers) {
      const views = this.db.chapterViews.filter(
        (v) => v.viewer_key === key && inWindow(v.viewed_on) && chapterById.has(v.chapter_id)
      );
      const chaptersRead = new Set(views.map((v) => v.chapter_id)).size;
      // Per-chapter best-day read-through, averaged over viewed chapters.
      const bestByChapter = new Map<string, number>();
      for (const v of views) {
        const ch = chapterById.get(v.chapter_id)!;
        const expected = expectedOf(ch.word_count);
        const rt = expected > 0 ? Math.min(v.active_seconds ?? 0, expected) / expected : 0;
        bestByChapter.set(v.chapter_id, Math.max(bestByChapter.get(v.chapter_id) ?? 0, rt));
      }
      const avgRt =
        bestByChapter.size === 0 ? 0 : [...bestByChapter.values()].reduce((a, b) => a + b, 0) / bestByChapter.size;
      depthSum +=
        0.4 * (chaptersRead / total) + 0.3 * (chaptersRead / (chaptersRead + 3)) + 0.3 * avgRt;
    }
    const avgDepth = readers.length === 0 ? 0 : depthSum / readers.length;
    s.popularity_score = readers.length * (0.5 + 0.5 * avgDepth);
    if (persist) this.persist();
  }

  async recordStoryView(storyId: string, anonId?: string): Promise<boolean> {
    const s = this.db.stories.find((x) => x.id === storyId);
    if (!s) return false;
    const viewer = this.viewerKey(anonId);
    if (!viewer) return false; // no viewer at all
    if (viewer.viewerId && viewer.viewerId === s.author_id) return false; // no self views
    if (!this.isPublicStory(s)) return false; // drafts/hidden/unpublished never count
    const today = this.utcToday();
    if (this.db.storyViews.filter((v) => v.viewer_key === viewer.key && v.viewed_on === today).length >= 100)
      return false; // daily cap
    if (
      this.db.storyViews.some(
        (v) => v.story_id === storyId && v.viewer_key === viewer.key && v.viewed_on === today
      )
    )
      return false; // already counted today
    this.db.storyViews.push({
      story_id: storyId,
      viewer_id: viewer.viewerId,
      anon_id: viewer.anonId,
      viewer_key: viewer.key,
      viewed_on: today,
      created_at: new Date().toISOString(),
    });
    const prevViews = s.view_count;
    s.view_count += 1;
    // View milestones (100 / 500 / 1000, deduped permanently)
    for (const threshold of [100, 500, 1000] as const) {
      if (prevViews < threshold && s.view_count >= threshold) {
        const key = `views_${threshold}`;
        const already = this.db.notifications.some(
          (n) =>
            n.user_id === s.author_id &&
            n.type === "writer_milestone" &&
            n.data?.milestone === key &&
            n.data?.storyId === s.id
        );
        if (!already) {
          const author = this.db.profiles.find((p) => p.id === s.author_id);
          this.pushNotification(
            s.author_id,
            "writer_milestone",
            {
              milestone: key,
              storyId: s.id,
              storyTitle: s.title,
              count: String(threshold),
            },
            author?.username ? `/stories/${author.username}/${s.slug}` : "/write"
          );
        }
      }
    }
    this.refreshStoryPopularity(storyId);
    return true;
  }

  async recordChapterView(chapterId: string, anonId?: string): Promise<boolean> {
    const c = this.db.chapters.find((x) => x.id === chapterId);
    if (!c) return false;
    if (c.status !== "published") return false; // draft / hidden chapters never count
    const s = this.db.stories.find((x) => x.id === c.story_id);
    if (!s) return false;
    const viewer = this.viewerKey(anonId);
    if (!viewer) return false;
    if (viewer.viewerId && viewer.viewerId === s.author_id) return false;
    if (!this.isPublicStory(s)) return false;
    const today = this.utcToday();
    if (this.db.chapterViews.filter((v) => v.viewer_key === viewer.key && v.viewed_on === today).length >= 50)
      return false; // daily cap
    if (
      this.db.chapterViews.some(
        (v) => v.chapter_id === chapterId && v.viewer_key === viewer.key && v.viewed_on === today
      )
    )
      return false; // already counted today
    this.db.chapterViews.push({
      chapter_id: chapterId,
      viewer_id: viewer.viewerId,
      anon_id: viewer.anonId,
      viewer_key: viewer.key,
      viewed_on: today,
      created_at: new Date().toISOString(),
      active_seconds: 0,
    });
    this.refreshStoryPopularity(s.id);
    return true;
  }

  async recordChapterDwell(chapterId: string, seconds: number, anonId?: string): Promise<boolean> {
    const c = this.db.chapters.find((x) => x.id === chapterId);
    if (!c) return false;
    if (c.status !== "published") return false; // draft / hidden chapters never count
    const s = this.db.stories.find((x) => x.id === c.story_id);
    if (!s) return false;
    const viewer = this.viewerKey(anonId);
    if (!viewer) return false;
    if (viewer.viewerId && viewer.viewerId === s.author_id) return false;
    if (!this.isPublicStory(s)) return false;
    if (!Number.isFinite(seconds)) return false;
    // Per-call clamp, mirroring the SQL least(greatest(p, 0), 60).
    const clamped = Math.min(Math.max(Math.floor(seconds), 0), 60);
    if (clamped === 0) return false;
    if (!c.word_count || c.word_count <= 0) return false;
    const expected = (c.word_count / (s.language === "bn" ? 180 : 220)) * 60;
    const cap = Math.ceil(1.5 * expected);
    if (cap <= 0) return false;
    const today = this.utcToday();
    let row = this.db.chapterViews.find(
      (v) => v.chapter_id === chapterId && v.viewer_key === viewer.key && v.viewed_on === today
    );
    if (!row) {
      // Dwell implies a view, but respects the Phase 1 50-chapter daily cap.
      if (this.db.chapterViews.filter((v) => v.viewer_key === viewer.key && v.viewed_on === today).length >= 50)
        return false;
      row = {
        chapter_id: chapterId,
        viewer_id: viewer.viewerId,
        anon_id: viewer.anonId,
        viewer_key: viewer.key,
        viewed_on: today,
        created_at: new Date().toISOString(),
        active_seconds: 0,
      };
      this.db.chapterViews.push(row);
    }
    const next = Math.min((row.active_seconds ?? 0) + clamped, cap);
    if (next <= (row.active_seconds ?? 0)) return false; // already at the cap
    row.active_seconds = next;
    this.refreshStoryPopularity(s.id);
    return true;
  }

  // ---------------------------------------------------------- comments
  private hydrateComment(c: Comment): Comment {
    const me = this.sessionSync()?.user.id ?? null;
    const likes = this.db.commentLikes.filter((l) => l.comment_id === c.id);
    return {
      ...c,
      chapter_id: c.chapter_id ?? null,
      parent_id: c.parent_id ?? null,
      author_loved: !!c.author_loved,
      author_loved_at: c.author_loved_at ?? null,
      like_count: likes.length,
      liked_by_me: !!me && likes.some((l) => l.user_id === me),
      author: this.db.profiles.find((p) => p.id === c.author_id),
    };
  }

  private commentLink(story: Story, chapter: Chapter | null, commentId: string): string | null {
    const author = this.db.profiles.find((p) => p.id === story.author_id);
    if (!author?.username || !story.slug) return null;
    if (chapter?.slug) return `/stories/${author.username}/${story.slug}/${chapter.slug}#comment-${commentId}`;
    return `/stories/${author.username}/${story.slug}#comment-${commentId}`;
  }

  async listComments(chapterId: string): Promise<Comment[]> {
    return this.db.comments
      .filter((c) => c.chapter_id === chapterId && c.status === "visible")
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map((c) => this.hydrateComment(c));
  }

  async listStoryComments(storyId: string): Promise<Comment[]> {
    return this.db.comments
      .filter((c) => c.story_id === storyId && c.chapter_id === null && c.status === "visible")
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map((c) => this.hydrateComment(c));
  }

  private async insertComment(
    storyId: string,
    chapterId: string | null,
    body: string,
    parentId?: string | null
  ): Promise<Comment> {
    const me = await this.requireUid();
    // V4-17 throttle, mirroring the Postgres trigger.
    const hourAgo = Date.now() - 3600000;
    if (
      this.db.comments.filter((c) => c.author_id === me && new Date(c.created_at).getTime() > hourAgo).length >=
      WRITE_THROTTLE.commentsPerHour
    )
      throw new AppError("rateLimited", "Too many comments in the last hour.");
    const text = body.trim();
    if (!text) throw new AppError("generic", "Comment is empty");
    if (text.length > 2000) throw new AppError("generic", "Comment too long");

    const story = this.db.stories.find((s) => s.id === storyId);
    if (!story || !this.isPublicStory(story)) throw new AppError("notFound", "Story not found");

    let chapter: Chapter | null = null;
    if (chapterId !== null) {
      chapter = this.db.chapters.find((c) => c.id === chapterId && c.story_id === storyId) ?? null;
      if (!chapter || chapter.status !== "published") throw new AppError("notFound", "Chapter not found");
    }

    const normalizedParentId = parentId ?? null;
    let parent: Comment | null = null;
    if (normalizedParentId !== null) {
      parent = this.db.comments.find((c) => c.id === normalizedParentId) ?? null;
      if (!parent || parent.status !== "visible") throw new AppError("notFound", "Parent comment not found");
      if (parent.parent_id !== null) throw new AppError("generic", "Replies cannot be nested");
      if (parent.story_id !== storyId || (parent.chapter_id ?? null) !== chapterId)
        throw new AppError("generic", "Reply target mismatch");
    }

    const now = new Date().toISOString();
    const comment: Comment = {
      id: uuid(),
      story_id: storyId,
      chapter_id: chapterId,
      parent_id: normalizedParentId,
      author_id: me,
      body: text,
      status: "visible",
      author_loved: false,
      author_loved_at: null,
      like_count: 0,
      liked_by_me: false,
      created_at: now,
      updated_at: now,
      edited_at: null,
    };
    this.db.comments.push(comment);

    const actor = this.db.profiles.find((p) => p.id === me);
    const actorName = actor?.display_name || actor?.username || "";
    const link = this.commentLink(story, chapter, comment.id);
    const payload = {
      storyTitle: story.title,
      chapterTitle: chapter?.title ?? "",
      actorName,
      snippet: text.slice(0, 140),
      commentId: comment.id,
    };
    if (!parent) {
      if (me !== story.author_id) {
        this.pushNotification(story.author_id, "comment_new", payload, link);
      }
    } else if (me !== parent.author_id) {
      this.pushNotification(parent.author_id, "comment_reply", payload, link);
    }
    // First-comment milestone on a story (no self, deduped permanently)
    if (me !== story.author_id) {
      const already = this.db.notifications.some(
        (n) =>
          n.user_id === story.author_id &&
          n.type === "writer_milestone" &&
          n.data?.milestone === "first_comment" &&
          n.data?.storyId === story.id
      );
      if (!already) {
        this.pushNotification(
          story.author_id,
          "writer_milestone",
          { milestone: "first_comment", storyId: story.id, storyTitle: story.title },
          link
        );
      }
    }

    this.persist();
    return this.hydrateComment(comment);
  }

  async createComment(chapterId: string, body: string, parentId?: string | null): Promise<Comment> {
    const ch = this.db.chapters.find((c) => c.id === chapterId);
    if (!ch || ch.status !== "published") throw new AppError("notFound", "Chapter not found");
    return this.insertComment(ch.story_id, chapterId, body, parentId);
  }

  async createStoryComment(storyId: string, body: string, parentId?: string | null): Promise<Comment> {
    return this.insertComment(storyId, null, body, parentId);
  }

  /** V4-15: author-only edit, mirroring comments_owner_update RLS
   * (owner + visible-only; a hidden comment cannot be edited back). */
  async updateComment(id: string, body: string): Promise<Comment> {
    const me = await this.requireUid();
    const text = body.trim();
    if (!text) throw new AppError("generic", "Comment is empty");
    if (text.length > 2000) throw new AppError("generic", "Comment too long");
    const c = this.db.comments.find((x) => x.id === id);
    if (!c) throw new AppError("notFound", "Comment not found");
    if (c.author_id !== me) throw new AppError("notAuthor", "You can only edit your own comment");
    if (c.status !== "visible") throw new AppError("generic", "Comment cannot be edited");
    const now = new Date().toISOString();
    c.body = text;
    c.updated_at = now;
    c.edited_at = now;
    this.persist();
    return this.hydrateComment(c);
  }

  async deleteComment(id: string): Promise<void> {
    const me = await this.requireUid();
    const c = this.db.comments.find((x) => x.id === id);
    if (!c) throw new AppError("notFound", "Comment not found");
    const actor = this.db.profiles.find((p) => p.id === me);
    const isMod = actor?.role === "moderator" || actor?.role === "admin";
    if (c.author_id !== me && !isMod) throw new AppError("notAuthor", "You can only delete your own comment");
    const removedIds = new Set(
      this.db.comments.filter((x) => x.id === id || x.parent_id === id).map((x) => x.id)
    );
    this.db.comments = this.db.comments.filter((x) => !removedIds.has(x.id));
    this.db.commentLikes = this.db.commentLikes.filter((l) => !removedIds.has(l.comment_id));
    this.persist();
  }

  async toggleCommentLike(commentId: string): Promise<{ liked: boolean; count: number }> {
    const me = await this.requireUid();
    const c = this.db.comments.find((x) => x.id === commentId);
    if (!c || c.status !== "visible") throw new AppError("notFound", "Comment not found");
    const idx = this.db.commentLikes.findIndex((l) => l.comment_id === commentId && l.user_id === me);
    let liked: boolean;
    if (idx >= 0) {
      this.db.commentLikes.splice(idx, 1);
      liked = false;
    } else {
      this.db.commentLikes.push({ comment_id: commentId, user_id: me, created_at: new Date().toISOString() });
      liked = true;
    }
    this.persist();
    const count = this.db.commentLikes.filter((l) => l.comment_id === commentId).length;
    return { liked, count };
  }

  async toggleCommentAuthorLove(commentId: string): Promise<boolean> {
    const me = await this.requireUid();
    const c = this.db.comments.find((x) => x.id === commentId);
    if (!c) throw new AppError("notFound", "Comment not found");
    if (c.status !== "visible") throw new AppError("generic", "Comment is not visible");
    const story = this.db.stories.find((s) => s.id === c.story_id);
    if (!story) throw new AppError("notFound", "Story not found");
    if (story.author_id !== me) throw new AppError("notAuthor", "Only the story author can love comments");
    const next = !c.author_loved;
    const now = new Date().toISOString();
    c.author_loved = next;
    c.author_loved_at = next ? now : null;
    c.updated_at = now;

    if (next && c.author_id !== story.author_id) {
      const alreadyNotified = this.db.notifications.some(
        (n) => n.user_id === c.author_id && n.type === "comment_loved" && n.data?.commentId === c.id
      );
      if (!alreadyNotified) {
        const chapter = c.chapter_id ? this.db.chapters.find((ch) => ch.id === c.chapter_id) ?? null : null;
        const author = this.db.profiles.find((p) => p.id === story.author_id);
        this.pushNotification(
          c.author_id,
          "comment_loved",
          {
            storyTitle: story.title,
            chapterTitle: chapter?.title ?? "",
            actorName: author?.display_name || author?.username || "",
            snippet: c.body.slice(0, 140),
            commentId: c.id,
          },
          this.commentLink(story, chapter, c.id)
        );
      }
    }

    this.persist();
    return next;
  }

  async authorHideComment(commentId: string): Promise<void> {
    const me = await this.requireUid();
    const c = this.db.comments.find((x) => x.id === commentId);
    if (!c) throw new AppError("notFound", "Comment not found");
    const story = this.db.stories.find((s) => s.id === c.story_id);
    if (!story) throw new AppError("notFound", "Story not found");
    if (story.author_id !== me) {
      throw new AppError("notAuthor", "Only the story author can hide comments on their story");
    }
    if (c.status !== "visible") return;
    c.status = "hidden";
    c.updated_at = new Date().toISOString();
    this.persist();
  }

  // --------------------------------------------------------- keepsakes (V4-27a)
  private keepsakeSourceReadable(s: Story, me: string): boolean {
    return this.isPublicStory(s) || s.author_id === me;
  }

  async createKeepsake(input: {
    storyId: string | null;
    chapterId?: string | null;
    excerpt: string;
    template?: KeepsakeTemplate;
    bgStyle?: Keepsake["bg_style"];
    echo?: string | null;
    makerTitle?: string | null;
  }): Promise<Keepsake> {
    const me = await this.requireUid();
    const story = input.storyId === null ? null : this.db.stories.find((s) => s.id === input.storyId);
    if (input.storyId !== null && !story) throw new AppError("notFound", "Story not found");
    if (story && !this.keepsakeSourceReadable(story, me))
      throw new AppError("keepsakeSourceNotReadable", "The source story is not readable by you");
    if (input.chapterId) {
      const ch = this.db.chapters.find((c) => c.id === input.chapterId);
      if (!ch || ch.story_id !== input.storyId)
        throw new AppError("invalidInput", "Chapter does not belong to this story");
    }
    const excerpt = input.excerpt.trim();
    if (!excerpt || excerpt.length > KEEPSAKE_EXCERPT_MAX)
      throw new AppError("invalidInput", "Excerpt must be 1–1000 characters");
    const template = input.template ?? "classic-paper";
    if (!KEEPSAKE_TEMPLATES.includes(template))
      throw new AppError("invalidInput", "Unknown keepsake template");
    const now = new Date().toISOString();
    const author = story
      ? this.db.profiles.find((p) => p.id === story.author_id)
      : this.db.profiles.find((p) => p.id === me);
    const k: Keepsake = {
      id: uuid(),
      owner_id: me,
      story_id: story?.id ?? null,
      chapter_id: input.chapterId ?? null,
      excerpt,
      template,
      bg_style: input.bgStyle === "template" || !story ? "template" : "cover",
      echo: input.echo?.trim() ? input.echo.trim().slice(0, 2000) : null,
      echo_public: false,
      visibility: "private",
      status: "active",
      slug: null,
      source_title: story
        ? story.title
        : input.makerTitle?.trim()
          ? input.makerTitle.trim().slice(0, 200)
          : "",
      source_author_name: author?.display_name ?? "",
      source_original_author: story?.original_author ?? null,
      source_original_title: story?.original_title ?? null,
      source_translator_name: story?.translator_name ?? null,
      source_adapter_name: story?.adapter_name ?? null,
      source_edition: story?.edition_source ?? null,
      published_at: null,
      eligibility_basis: null,
      created_at: now,
      updated_at: now,
    };
    this.db.keepsakes.push(k);
    this.persist();
    return { ...k };
  }

  private withKeepsakeCover(k: Keepsake): Keepsake {
    const story = k.story_id ? this.db.stories.find((s) => s.id === k.story_id) : null;
    const isPub = k.visibility === "public" && k.status === "active";
    const likes = isPub ? this.db.keepsakeLikes.filter((l) => l.keepsake_id === k.id) : [];
    const me = this.sessionSync()?.user.id ?? null;
    return {
      ...k,
      bg_style: k.bg_style === "template" ? "template" : "cover",
      source_cover_path: story?.cover_path ?? null,
      like_count: likes.length,
      liked_by_me: isPub && !!me && likes.some((l) => l.user_id === me),
    };
  }

  async listMyKeepsakes(): Promise<Keepsake[]> {
    const me = await this.requireUid();
    return this.db.keepsakes
      .filter((k) => k.owner_id === me)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((k) => this.withKeepsakeCover(k));
  }

  async getKeepsake(id: string): Promise<Keepsake | null> {
    const me = await this.requireUid();
    const k = this.db.keepsakes.find((x) => x.id === id);
    if (!k || k.owner_id !== me) return null;
    return this.withKeepsakeCover(k);
  }

  async updateKeepsake(
    id: string,
    patch: Partial<Pick<Keepsake, "excerpt" | "template" | "bg_style" | "echo" | "echo_public">>
  ): Promise<Keepsake> {
    const me = await this.requireUid();
    const k = this.db.keepsakes.find((x) => x.id === id);
    if (!k) throw new AppError("notFound", "Keepsake not found");
    if (k.owner_id !== me) throw new AppError("notAuthor", "You can only edit your own keepsake");
    if (patch.excerpt !== undefined) {
      const excerpt = patch.excerpt.trim();
      if (!excerpt || excerpt.length > KEEPSAKE_EXCERPT_MAX)
        throw new AppError("invalidInput", "Excerpt must be 1–1000 characters");
      k.excerpt = excerpt;
    }
    if (patch.template !== undefined) {
      if (!KEEPSAKE_TEMPLATES.includes(patch.template))
        throw new AppError("invalidInput", "Unknown keepsake template");
      k.template = patch.template;
    }
    if (patch.bg_style !== undefined) {
      if (patch.bg_style !== "cover" && patch.bg_style !== "template")
        throw new AppError("invalidInput", "Unknown background style");
      k.bg_style = patch.bg_style;
    }
    if (patch.echo !== undefined)
      k.echo = patch.echo?.trim() ? patch.echo.trim().slice(0, 2000) : null;
    if (patch.echo_public !== undefined) k.echo_public = patch.echo_public;
    k.updated_at = new Date().toISOString();
    this.persist();
    return this.withKeepsakeCover(k);
  }

  async deleteKeepsake(id: string): Promise<void> {
    const me = await this.requireUid();
    const i = this.db.keepsakes.findIndex((x) => x.id === id);
    if (i < 0) throw new AppError("notFound", "Keepsake not found");
    if (this.db.keepsakes[i].owner_id !== me)
      throw new AppError("notAuthor", "You can only delete your own keepsake");
    this.db.keepsakes.splice(i, 1);
    this.db.keepsakeLikes = this.db.keepsakeLikes.filter((l) => l.keepsake_id !== id);
    this.persist();
  }

  async publishKeepsake(id: string): Promise<Keepsake> {
    const me = await this.requireUid();
    const k = this.db.keepsakes.find((x) => x.id === id);
    if (!k) throw new AppError("notFound", "Keepsake not found");
    if (k.owner_id !== me) throw new AppError("notAuthor", "Only the owner can publish a keepsake");
    if (k.story_id === null)
      throw new AppError("keepsakeNotEligible", "A standalone keepsake has no source story and cannot be published.");
    const story = this.db.stories.find((s) => s.id === k.story_id);
    if (!story || !this.isPublicStory(story))
      throw new AppError("invalidInput", "The source story is not public");
    // Full K2 matrix (mirrors publish_keepsake()).
    if (k.owner_id === story.author_id && (story.origin_type ?? "original") === "original") k.eligibility_basis = "own-story";
    else if (story.pd_verified) k.eligibility_basis = "public-domain";
    else if (story.origin_type === "original" && this.storyCovered(story.id)) k.eligibility_basis = "licence";
    else if (story.origin_type === "original")
      throw new AppError("keepsakeNotEligibleLicence", "This story is not covered by a Keepsake Sharing Licence.");
    else
      throw new AppError("keepsakeNotEligibleNotVerified", "This text has no verified public-domain determination.");
    if (!k.slug) k.slug = `k-${k.id.slice(0, 8)}`;
    k.visibility = "public";
    k.published_at = new Date().toISOString();
    k.updated_at = new Date().toISOString();
    this.persist();
    return { ...k };
  }

  async unpublishKeepsake(id: string): Promise<Keepsake> {
    const me = await this.requireUid();
    const k = this.db.keepsakes.find((x) => x.id === id);
    if (!k) throw new AppError("notFound", "Keepsake not found");
    if (k.owner_id !== me) throw new AppError("notAuthor", "Only the owner can unpublish a keepsake");
    k.visibility = "private";
    k.updated_at = new Date().toISOString();
    this.persist();
    return { ...k };
  }

  private storyCovered(storyId: string): boolean {
    return this.db.licences.some((l) => l.story_id === storyId && !l.withdrawn_at);
  }

  async getKeepsakeLicence(storyId: string): Promise<KeepsakeLicence> {
    const me = await this.requireUid();
    const row = this.db.licences
      .filter((l) => l.story_id === storyId && l.author_id === me)
      .sort((a, b) => b.accepted_at.localeCompare(a.accepted_at))[0];
    const covered = !!row && !row.withdrawn_at;
    return { covered, accepted_at: covered ? row!.accepted_at : null };
  }

  async acceptKeepsakeLicence(storyId: string): Promise<KeepsakeLicence> {
    const me = await this.requireUid();
    const story = this.db.stories.find((s) => s.id === storyId);
    if (!story) throw new AppError("notFound", "Story not found");
    if (story.author_id !== me) throw new AppError("notAuthor", "Only the story's author can accept the licence");
    const accepted_at = new Date().toISOString();
    this.db.licences.push({ story_id: storyId, author_id: me, licence_version: "v1", accepted_at, withdrawn_at: null });
    this.persist();
    return { covered: true, accepted_at };
  }

  async withdrawKeepsakeLicence(storyId: string): Promise<KeepsakeLicence> {
    const me = await this.requireUid();
    for (const l of this.db.licences) {
      if (l.story_id === storyId && l.author_id === me && !l.withdrawn_at) {
        l.withdrawn_at = new Date().toISOString();
      }
    }
    this.persist();
    return { covered: false, accepted_at: null };
  }

  async restrictKeepsake(id: string): Promise<Keepsake> {
    const me = await this.requireUid();
    this.requireModerator(me);
    const k = this.db.keepsakes.find((x) => x.id === id);
    if (!k) throw new AppError("notFound", "Keepsake not found");
    k.status = "restricted";
    k.updated_at = new Date().toISOString();
    await this.logModerationEvent("restrict_keepsake", "keepsake", id, {});
    this.persist();
    return { ...k };
  }

  async restoreKeepsake(id: string): Promise<Keepsake> {
    const me = await this.requireUid();
    this.requireModerator(me);
    const k = this.db.keepsakes.find((x) => x.id === id);
    if (!k) throw new AppError("notFound", "Keepsake not found");
    k.status = "active";
    k.updated_at = new Date().toISOString();
    await this.logModerationEvent("restore_keepsake", "keepsake", id, {});
    this.persist();
    return { ...k };
  }

  private toPublicKeepsake(k: Keepsake): PublicKeepsake | null {
    const story = this.db.stories.find((s) => s.id === k.story_id);
    if (!story || !this.isPublicStory(story)) return null;
    // Mirror keepsakes_public() (N1): owner and licence branches require
    // an original; the pd_verified branch is unchanged. Licence-basis
    // rows are grandfathered only while the story stays an original.
    const isOrig = (story.origin_type ?? "original") === "original";
    const ok =
      (k.owner_id === story.author_id && isOrig) ||
      !!story.pd_verified ||
      (isOrig && k.eligibility_basis === "licence");
    if (!ok) return null;
    const author = this.db.profiles.find((p) => p.id === story.author_id);
    const keeper = this.db.profiles.find((p) => p.id === k.owner_id);
    const me = this.sessionSync()?.user.id ?? null;
    const likes = this.db.keepsakeLikes.filter((l) => l.keepsake_id === k.id);
    return {
      id: k.id,
      slug: k.slug ?? `k-${k.id.slice(0, 8)}`,
      excerpt: k.excerpt,
      template: k.template,
      echo: k.echo_public ? k.echo : null,
      source_title: k.source_title,
      source_author_name: k.source_author_name,
      source_original_author: k.source_original_author,
      source_original_title: k.source_original_title,
      source_translator_name: k.source_translator_name,
      source_adapter_name: k.source_adapter_name,
      source_edition: k.source_edition,
      source_slug: story.slug,
      source_author_username: author?.username ?? "",
      source_cover_path: story.cover_path ?? null,
      bg_style: k.bg_style === "template" ? "template" : "cover",
      like_count: likes.length,
      liked_by_me: !!me && likes.some((l) => l.user_id === me),
      keeper_name: keeper?.display_name ?? "",
      keeper_id: k.owner_id,
      published_at: k.published_at,
      created_at: k.created_at,
    };
  }

  async getPublicKeepsake(slug: string): Promise<PublicKeepsake | null> {
    const k = this.db.keepsakes.find(
      (x) => x.visibility === "public" && x.status === "active" && (x.slug === slug || `k-${x.id.slice(0, 8)}` === slug)
    );
    return k ? this.toPublicKeepsake(k) : null;
  }

  async listPublicKeepsakes(limit?: number): Promise<PublicKeepsake[]> {
    const rows = this.db.keepsakes
      .filter((k) => k.visibility === "public" && k.status === "active")
      .sort((a, b) => (b.published_at ?? "").localeCompare(a.published_at ?? ""))
      .map((k) => this.toPublicKeepsake(k))
      .filter((k): k is PublicKeepsake => k !== null);
    return limit !== undefined ? rows.slice(0, limit) : rows;
  }

  /** Author Keepsakes tab (demo mirror). Argon guard 2026-10-31:
   * toPublicKeepsake does NOT check visibility/status (that lives in
   * the caller), so this method must keep all three predicates in its
   * pre-filter — keeper + public + active — before mapping. */
  async listPublicKeepsakesByKeeper(keeperId: string, limit?: number): Promise<PublicKeepsake[]> {
    const rows = this.db.keepsakes
      .filter((k) => k.owner_id === keeperId && k.visibility === "public" && k.status === "active")
      .sort((a, b) => (b.published_at ?? "").localeCompare(a.published_at ?? ""))
      .map((k) => this.toPublicKeepsake(k))
      .filter((k): k is PublicKeepsake => k !== null);
    return limit !== undefined ? rows.slice(0, limit) : rows;
  }

  async listPublicKeepsakesByStory(
    authorUsername: string,
    storySlug: string,
    limit?: number
  ): Promise<PublicKeepsake[]> {
    const rows = this.db.keepsakes
      .filter((k) => k.visibility === "public" && k.status === "active")
      .sort((a, b) => (b.published_at ?? "").localeCompare(a.published_at ?? ""))
      .map((k) => this.toPublicKeepsake(k))
      .filter(
        (k): k is PublicKeepsake =>
          k !== null &&
          k.source_author_username === authorUsername &&
          k.source_slug === storySlug
      );
    return limit !== undefined ? rows.slice(0, limit) : rows;
  }

  async toggleKeepsakeLike(keepsakeId: string): Promise<{ liked: boolean; count: number }> {
    const me = await this.requireUid();
    const k = this.db.keepsakes.find(
      (x) => x.id === keepsakeId && x.visibility === "public" && x.status === "active"
    );
    if (!k || !this.toPublicKeepsake(k)) {
      throw new AppError("notFound", "Keepsake not found");
    }
    const idx = this.db.keepsakeLikes.findIndex(
      (l) => l.keepsake_id === keepsakeId && l.user_id === me
    );
    let liked: boolean;
    if (idx >= 0) {
      this.db.keepsakeLikes.splice(idx, 1);
      liked = false;
    } else {
      this.db.keepsakeLikes.push({
        keepsake_id: keepsakeId,
        user_id: me,
        created_at: new Date().toISOString(),
      });
      liked = true;
      // Notify keeper once per (keepsake, liker) pair; never self-notify.
      if (k.owner_id !== me) {
        const alreadyNotified = this.db.notifications.some(
          (n) =>
            n.user_id === k.owner_id &&
            n.type === "keepsake_liked" &&
            n.data?.keepsakeId === k.id &&
            n.data?.actorId === me
        );
        if (!alreadyNotified) {
          const actor = this.db.profiles.find((p) => p.id === me);
          this.pushNotification(
            k.owner_id,
            "keepsake_liked",
            {
              keepsakeId: k.id,
              actorId: me,
              actorName: actor?.display_name || actor?.username || "",
              storyTitle: k.source_title,
              snippet: k.excerpt.slice(0, 100),
            },
            k.slug ? `/k/${k.slug}` : null
          );
        }
      }
    }
    this.persist();
    const count = this.db.keepsakeLikes.filter((l) => l.keepsake_id === keepsakeId).length;
    return { liked, count };
  }

  // ----------------------------------------------------------- reports
  private requireModerator(me: string): Profile {
    const p = this.db.profiles.find((x) => x.id === me);
    if (!p || (p.role !== "moderator" && p.role !== "admin"))
      throw new AppError("notModerator", "Moderator only");
    return p;
  }

  // ----------------------------------------------------- notifications
  private prefsOf(userId: string): Required<NotificationPrefs> {
    const p = this.db.profiles.find((x) => x.id === userId);
    return resolveNotificationPrefs((p as any)?.notification_prefs);
  }

  private pushNotification(
    userId: string,
    type: NotificationType,
    data: Record<string, string | number | boolean | null | undefined>,
    link: string | null,
    senderId: string | null = null
  ): void {
    if (!this.db.profiles.some((p) => p.id === userId)) return;
    this.db.notifications.push({
      id: uuid(),
      user_id: userId,
      sender_id: senderId,
      type,
      data,
      link,
      is_read: false,
      created_at: new Date().toISOString(),
    });
  }

  private notifyModerators(type: NotificationType, data: Record<string, string>, link: string | null): void {
    for (const p of this.db.profiles) {
      if ((p.role === "moderator" || p.role === "admin") && this.prefsOf(p.id).moderator_alerts) {
        this.pushNotification(p.id, type, data, link);
      }
    }
  }

  private storyPathOf(s: Story): string {
    const a = this.db.profiles.find((p) => p.id === s.author_id);
    return `/stories/${a?.username ?? "?"}/${s.slug}`;
  }

  private chapterPathOf(s: Story, c: Chapter): string {
    return `${this.storyPathOf(s)}/${c.slug}`;
  }

  /** Notify followers of an author about a newly published chapter (first publish only). */
  private notifyNewChapter(authorId: string, story: Story, chapter: Chapter): void {
    const author = this.db.profiles.find((p) => p.id === authorId);
    const link = this.chapterPathOf(story, chapter);
    for (const f of this.db.follows) {
      if (f.author_id !== authorId || f.follower_id === authorId) continue;
      if (!this.prefsOf(f.follower_id).new_chapter) continue;
      const alreadyNotified = this.db.notifications.some(
        (n) => n.user_id === f.follower_id && n.type === "new_chapter" && n.data?.chapterId === chapter.id
      );
      if (alreadyNotified) continue;
      this.pushNotification(f.follower_id, "new_chapter", {
        authorName: author?.display_name ?? "",
        authorUsername: author?.username ?? "",
        storyId: story.id,
        storyTitle: story.title,
        storySlug: story.slug,
        chapterId: chapter.id,
        chapterTitle: chapter.title,
        chapterSlug: chapter.slug,
      }, link);
    }
  }

  /** Notify followers of an author about a newly published story (first publish only). */
  private notifyNewStory(authorId: string, story: Story): void {
    const author = this.db.profiles.find((p) => p.id === authorId);
    const link = this.storyPathOf(story);
    for (const f of this.db.follows) {
      if (f.author_id !== authorId || f.follower_id === authorId) continue;
      if (!this.prefsOf(f.follower_id).new_chapter) continue;
      const alreadyNotified = this.db.notifications.some(
        (n) => n.user_id === f.follower_id && n.type === "new_story" && n.data?.storyId === story.id
      );
      if (alreadyNotified) continue;
      this.pushNotification(f.follower_id, "new_story", {
        authorName: author?.display_name ?? "",
        authorUsername: author?.username ?? "",
        storyId: story.id,
        storyTitle: story.title,
        storySlug: story.slug,
      }, link);
    }
  }

  async createReport(targetType: ReportTarget, targetId: string, reason: string, details: string): Promise<Report> {
    const me = await this.requireUid();
    // V4-17 throttle, mirroring the Postgres trigger.
    const hourAgo = Date.now() - 3600000;
    if (
      this.db.reports.filter((r) => r.reporter_id === me && new Date(r.created_at).getTime() > hourAgo).length >=
      WRITE_THROTTLE.reportsPerHour
    )
      throw new AppError("rateLimited", "Too many reports in the last hour.");
    // verify target exists
    const exists =
      (targetType === "story" && this.db.stories.some((s) => s.id === targetId)) ||
      (targetType === "chapter" && this.db.chapters.some((c) => c.id === targetId)) ||
      (targetType === "comment" && this.db.comments.some((c) => c.id === targetId)) ||
      (targetType === "profile" && this.db.profiles.some((p) => p.id === targetId)) ||
      (targetType === "keepsake" && this.db.keepsakes.some((k) => k.id === targetId));
    if (!exists) throw new AppError("notFound", "Reported item not found");
    const now = new Date().toISOString();
    const r: Report = {
      id: uuid(),
      reporter_id: me,
      target_type: targetType,
      target_id: targetId,
      reason: reason.trim().slice(0, 120),
      details: details.trim().slice(0, 2000),
      status: "open",
      created_at: now,
      resolved_at: null,
      resolved_by: null,
    };
    this.db.reports.push(r);
    const target = await this.resolveReportTarget(targetType, targetId);
    this.notifyModerators("report_received", {
      targetType,
      reason: r.reason,
      targetLabel: target?.label ?? "",
    }, "/admin/reports");
    this.persist();
    return { ...r };
  }

  async listReports(status?: ReportStatus): Promise<Report[]> {
    const me = await this.requireUid();
    this.requireModerator(me);
    return this.db.reports
      .filter((r) => !status || r.status === status)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, 100)
      .map((r) => ({ ...r }));
  }

  async updateReport(id: string, status: ReportStatus): Promise<Report> {
    const me = await this.requireUid();
    this.requireModerator(me);
    const r = this.db.reports.find((x) => x.id === id);
    if (!r) throw new AppError("notFound", "Report not found");
    r.status = status;
    if (status === "resolved" || status === "dismissed") {
      r.resolved_at = new Date().toISOString();
      r.resolved_by = me;
    } else {
      r.resolved_at = null;
      r.resolved_by = null;
    }
    if ((status === "in_review" || status === "resolved" || status === "dismissed") &&
        this.prefsOf(r.reporter_id).report_updates) {
      const target = await this.resolveReportTarget(r.target_type, r.target_id);
      this.pushNotification(r.reporter_id, "report_update", {
        targetLabel: target?.label ?? r.target_type,
        status,
      }, target?.url ?? null);
    }
    this.persist();
    return { ...r };
  }

  // -------------------------------------------------------- moderation
  /** Moderator-only health numbers (V4-12) from the demo collections. */
  async getAdminMetrics(): Promise<AdminMetrics> {
    const me = await this.requireUid();
    this.requireModerator(me);
    const dateDaysAgo = (d: number) => new Date(Date.now() - d * 86400000).toISOString().slice(0, 10);
    const inWindow = (viewedOn: string, days: number) => viewedOn >= dateDaysAgo(days - 1);
    return {
      signups: this.db.profiles.length,
      storiesPublished: this.db.stories.filter((s) => s.status === "ongoing" || s.status === "complete").length,
      chaptersPublished: this.db.chapters.filter((c) => c.status === "published").length,
      views7d: this.db.storyViews.filter((v) => inWindow(v.viewed_on, 7)).length,
      views30d: this.db.storyViews.filter((v) => inWindow(v.viewed_on, 30)).length,
      openReports: this.db.reports.filter((r) => r.status === "open" || r.status === "in_review").length,
      appealsPending: this.db.appeals.filter((a) => a.status === "pending").length,
    };
  }

  async listModerationEvents(targetType?: ReportTarget, targetId?: string): Promise<ModerationEvent[]> {
    const me = await this.requireUid();
    this.requireModerator(me);
    return this.db.events
      .filter((e) => (!targetType || e.target_type === targetType) && (!targetId || e.target_id === targetId))
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, 100)
      .map((e) => ({ ...e, moderator: this.db.profiles.find((p) => p.id === e.moderator_id) }));
  }

  async logModerationEvent(action: string, targetType: ReportTarget, targetId: string, details: Record<string, unknown>): Promise<ModerationEvent> {
    const me = await this.requireUid();
    this.requireModerator(me);
    const e: ModerationEvent = {
      id: uuid(),
      moderator_id: me,
      action,
      target_type: targetType,
      target_id: targetId,
      details,
      created_at: new Date().toISOString(),
    };
    this.db.events.push(e);
    this.persist();
    return { ...e };
  }

  private async notifyContentAuthor(
    kind: "content_hidden" | "content_restored",
    targetType: ReportTarget,
    targetId: string,
    authorId: string,
    extra: Record<string, string> = {}
  ): Promise<void> {
    if (!this.prefsOf(authorId).moderation_updates) return;
    const t = await this.resolveReportTarget(targetType, targetId);
    this.pushNotification(authorId, kind, { targetType, targetLabel: t?.label ?? targetType, ...extra }, t?.url ?? null);
  }

  async moderateStory(id: string, status: "hidden" | "ongoing" | "complete"): Promise<boolean> {
    const me = await this.requireUid();
    this.requireModerator(me);
    const s = this.db.stories.find((x) => x.id === id);
    if (!s) throw new AppError("notFound", "Story not found");
    const from = s.status;
    const enteringPublic =
      (status === "ongoing" || status === "complete") &&
      s.status !== "ongoing" && s.status !== "complete";
    if (enteringPublic) this.requirePublishable(id);
    s.status = status;
    s.updated_at = new Date().toISOString();
    await this.logModerationEvent(status === "hidden" ? "hide_story" : "restore_story", "story", id, { from, to: status, by: me });
    if (status === "hidden") await this.notifyContentAuthor("content_hidden", "story", id, s.author_id);
    this.persist();
    return true;
  }

  /** Demo parity for retryPublicThumbCleanup: drop the story's recorded
   * thumbs (all three sizes) and report success — demo storage never fails. */
  async retryPublicThumbCleanup(id: string): Promise<boolean> {
    const me = await this.requireUid();
    this.requireModerator(me);
    const s = this.db.stories.find((x) => x.id === id);
    if (s?.cover_path) {
      this.thumbStore.delete(s.cover_path);
      this.thumbSmStore.delete(s.cover_path);
      this.thumbXsStore.delete(s.cover_path);
      this.persist();
    }
    return true;
  }

  async moderateChapter(id: string, status: "hidden" | "published"): Promise<void> {
    const me = await this.requireUid();
    this.requireModerator(me);
    const c = this.db.chapters.find((x) => x.id === id);
    if (!c) throw new AppError("notFound", "Chapter not found");
    const from = c.status;
    c.status = status;
    c.updated_at = new Date().toISOString();
    await this.logModerationEvent(status === "hidden" ? "hide_chapter" : "restore_chapter", "chapter", id, { from, to: status, by: me });
    if (status === "hidden") {
      const s = this.db.stories.find((x) => x.id === c.story_id);
      if (s) {
        const storyGonePublic =
          (s.status === "ongoing" || s.status === "complete") && this.publishedChapterCount(s.id) === 0;
        await this.notifyContentAuthor(
          "content_hidden", "chapter", id, s.author_id,
          storyGonePublic ? { storyHidden: "true" } : {}
        );
      }
    }
    this.persist();
  }

  async moderateComment(id: string, status: "hidden" | "removed" | "visible"): Promise<void> {
    const me = await this.requireUid();
    this.requireModerator(me);
    const c = this.db.comments.find((x) => x.id === id);
    if (!c) throw new AppError("notFound", "Comment not found");
    const from = c.status;
    c.status = status;
    c.updated_at = new Date().toISOString();
    await this.logModerationEvent("moderate_comment", "comment", id, { from, to: status, by: me });
    if (status === "hidden") await this.notifyContentAuthor("content_hidden", "comment", id, c.author_id);
    this.persist();
  }

  /** Restore hidden content to its pre-hide visibility. Audited, notifies author. */
  async restoreStory(id: string): Promise<void> {
    const me = await this.requireUid();
    this.requireModerator(me);
    const s = this.db.stories.find((x) => x.id === id);
    if (!s) throw new AppError("notFound", "Story not found");
    if (s.status !== "hidden") throw new AppError("generic", "Story is not hidden");
    const to = this.preHideStatus("hide_story", id, "ongoing");
    this.requirePublishable(id);
    s.status = to;
    s.updated_at = new Date().toISOString();
    await this.logModerationEvent("restore_story", "story", id, { from: "hidden", to, by: me });
    await this.notifyContentAuthor("content_restored", "story", id, s.author_id);
    this.persist();
  }

  async restoreChapter(id: string): Promise<void> {
    const me = await this.requireUid();
    this.requireModerator(me);
    const c = this.db.chapters.find((x) => x.id === id);
    if (!c) throw new AppError("notFound", "Chapter not found");
    if (c.status !== "hidden") throw new AppError("generic", "Chapter is not hidden");
    c.status = "published";
    c.updated_at = new Date().toISOString();
    await this.logModerationEvent("restore_chapter", "chapter", id, { from: "hidden", to: "published", by: me });
    const s = this.db.stories.find((x) => x.id === c.story_id);
    if (s) await this.notifyContentAuthor("content_restored", "chapter", id, s.author_id);
    this.persist();
  }

  async restoreComment(id: string): Promise<void> {
    const me = await this.requireUid();
    this.requireModerator(me);
    const c = this.db.comments.find((x) => x.id === id);
    if (!c) throw new AppError("notFound", "Comment not found");
    if (c.status !== "hidden") throw new AppError("generic", "Comment is not hidden");
    c.status = "visible";
    c.updated_at = new Date().toISOString();
    await this.logModerationEvent("moderate_comment", "comment", id, { from: "hidden", to: "visible", by: me });
    await this.notifyContentAuthor("content_restored", "comment", id, c.author_id);
    this.persist();
  }

  // ------------------------------------------------------------ appeals
  private appealTargetOwner(targetType: AppealTarget, targetId: string): { ownerId: string; hidden: boolean } {
    if (targetType === "story") {
      const s = this.db.stories.find((x) => x.id === targetId);
      return { ownerId: s?.author_id ?? "", hidden: s?.status === "hidden" };
    }
    const c = this.db.chapters.find((x) => x.id === targetId);
    const s = c && this.db.stories.find((x) => x.id === c.story_id);
    return { ownerId: s?.author_id ?? "", hidden: c?.status === "hidden" };
  }

  async createAppeal(targetType: AppealTarget, targetId: string, reason: string): Promise<Appeal> {
    const me = await this.requireUid();
    const text = reason.trim();
    if (!text) throw new AppError("generic", "Please give a reason");
    if (text.length > 1000) throw new AppError("generic", "Reason too long");
    const t = this.appealTargetOwner(targetType, targetId);
    if (!t.ownerId) throw new AppError("notFound", "Content not found");
    if (t.ownerId !== me) throw new AppError("notAuthor", "Only the author can appeal");
    if (!t.hidden) throw new AppError("generic", "Only hidden content can be appealed");
    if (this.db.appeals.some((a) => a.target_type === targetType && a.target_id === targetId && a.status === "pending"))
      throw new AppError("generic", "An appeal is already pending for this content");
    const now = new Date().toISOString();
    const appeal: Appeal = {
      id: uuid(),
      author_id: me,
      target_type: targetType,
      target_id: targetId,
      reason: text,
      status: "pending",
      decision_note: "",
      decided_by: null,
      decided_at: null,
      created_at: now,
    };
    this.db.appeals.push(appeal);
    const target = await this.resolveReportTarget(targetType, targetId);
    const writer = this.db.profiles.find((p) => p.id === me);
    this.notifyModerators("appeal_submitted", {
      authorName: writer?.display_name ?? "",
      targetLabel: target?.label ?? targetType,
    }, "/admin/reports");
    this.persist();
    return { ...appeal };
  }

  private withAppealContext(a: Appeal): Appeal {
    const author = this.db.profiles.find((p) => p.id === a.author_id);
    // resolveReportTarget is async; for sync context build the label directly
    let target_label: string = a.target_type;
    let target_url: string | null = null;
    if (a.target_type === "story") {
      const s = this.db.stories.find((x) => x.id === a.target_id);
      if (s) {
        const au = this.db.profiles.find((p) => p.id === s.author_id);
        target_label = s.title;
        target_url = `/stories/${au?.username}/${s.slug}`;
      }
    } else {
      const c = this.db.chapters.find((x) => x.id === a.target_id);
      const s = c && this.db.stories.find((x) => x.id === c.story_id);
      if (c && s) {
        const au = this.db.profiles.find((p) => p.id === s.author_id);
        target_label = `${s.title} — ${c.title}`;
        target_url = `/stories/${au?.username}/${s.slug}/${c.slug}`;
      }
    }
    return { ...a, author, target_label, target_url };
  }

  async listMyAppeals(): Promise<Appeal[]> {
    const me = await this.requireUid();
    return this.db.appeals
      .filter((a) => a.author_id === me)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((a) => this.withAppealContext(a));
  }

  async listAppeals(status?: AppealStatus): Promise<Appeal[]> {
    const me = await this.requireUid();
    this.requireModerator(me);
    return this.db.appeals
      .filter((a) => !status || a.status === status)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, 100)
      .map((a) => this.withAppealContext(a));
  }

  async decideAppeal(id: string, decision: "approved" | "declined", note: string): Promise<Appeal> {
    const me = await this.requireUid();
    this.requireModerator(me);
    const a = this.db.appeals.find((x) => x.id === id);
    if (!a) throw new AppError("notFound", "Appeal not found");
    if (a.status !== "pending") throw new AppError("generic", "Appeal already decided");
    const now = new Date().toISOString();
    a.status = decision;
    a.decision_note = note.trim().slice(0, 1000);
    a.decided_by = me;
    a.decided_at = now;
    await this.logModerationEvent(
      decision === "approved" ? "appeal_approved" : "appeal_declined",
      a.target_type,
      a.target_id,
      { appeal_id: a.id, note: a.decision_note, by: me }
    );
    if (this.prefsOf(a.author_id).moderation_updates) {
      const ctx = this.withAppealContext(a);
      this.pushNotification(a.author_id, "appeal_decision", {
        targetLabel: ctx.target_label ?? a.target_type,
        decision,
        note: a.decision_note,
      }, "/write");
    }
    // Approving an appeal means the takedown was wrong: put the content
    // back (best-effort, as in the Supabase provider — the decision
    // stands even if restore fails, and the queue/appeal buttons retry).
    if (decision === "approved") {
      try {
        if (a.target_type === "story") await this.restoreStory(a.target_id);
        else if (a.target_type === "chapter") await this.restoreChapter(a.target_id);
        else if (a.target_type === "comment") await this.restoreComment(a.target_id);
        else if (a.target_type === "keepsake") await this.restoreKeepsake(a.target_id);
      } catch {
        /* best-effort; see above */
      }
    }
    this.persist();
    return this.withAppealContext(a);
  }

  // ------------------------------------------------------ notifications
  async listNotifications(opts?: { unreadOnly?: boolean; limit?: number }): Promise<AppNotification[]> {
    const me = await this.requireUid();
    return this.db.notifications
      .filter((n) => n.user_id === me && (!opts?.unreadOnly || !n.is_read))
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, opts?.limit ?? 50)
      .map((n) => ({ ...n }));
  }

  async getUnreadNotificationCount(): Promise<number> {
    const me = await this.requireUid();
    return this.db.notifications.filter((n) => n.user_id === me && !n.is_read).length;
  }

  async markNotificationRead(id: string, read = true): Promise<void> {
    const me = await this.requireUid();
    const n = this.db.notifications.find((x) => x.id === id);
    if (!n) throw new AppError("notFound", "Notification not found");
    if (n.user_id !== me) throw new AppError("notAuthor", "Not your notification");
    n.is_read = read;
    this.persist();
  }

  async markAllNotificationsRead(): Promise<void> {
    const me = await this.requireUid();
    for (const n of this.db.notifications) if (n.user_id === me) n.is_read = true;
    this.persist();
  }

  async sendAdminMessage(username: string, title: string, body: string, link?: string | null): Promise<void> {
    const me = await this.requireUid();
    const actor = this.db.profiles.find((p) => p.id === me);
    if (actor?.role !== "moderator" && actor?.role !== "admin") throw new AppError("notModerator", "Moderator only");
    const cleanUsername = username.trim().replace(/^@+/, "").toLowerCase();
    const target = this.db.profiles.find((p) => p.username === cleanUsername);
    if (!target) throw new AppError("notFound", "User not found");
    const t = title.trim();
    const b = body.trim();
    if (!t || t.length > 200 || !b || b.length > 2000) throw new AppError("generic", "Invalid message");
    const cleanLink = link?.trim() ? link.trim() : null;
    if (cleanLink && (!cleanLink.startsWith("/") || cleanLink.startsWith("//"))) {
      throw new AppError("invalidInput", "Notification links must be internal.");
    }
    this.pushNotification(target.id, "admin_message", { title: t, body: b }, cleanLink, me);
    this.persist();
  }

  async listSentMessages(opts?: { limit?: number }): Promise<SentMessage[]> {
    const me = await this.requireUid();
    return this.db.notifications
      .filter((n) => n.type === "admin_message" && n.sender_id === me)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, opts?.limit ?? 50)
      .map((n) => {
        const rec = this.db.profiles.find((p) => p.id === n.user_id);
        return {
          id: n.id,
          recipient_id: n.user_id,
          sender_id: me,
          title: String(n.data.title ?? ""),
          body: String(n.data.body ?? ""),
          link: n.link ?? null,
          created_at: n.created_at,
          recipient: rec
            ? {
                id: rec.id,
                username: rec.username,
                display_name: rec.display_name,
                avatar_path: rec.avatar_path,
              }
            : undefined,
        };
      });
  }

  private isoWeekKey(date = new Date()): string {
    const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
    const dayNum = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil((((d.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
    return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
  }

  async ensureWriterWeeklyDigest(): Promise<boolean> {
    const me = this.sessionSync()?.user.id;
    if (!me) return false;
    const myStories = this.db.stories.filter((s) => s.author_id === me && this.isPublicStory(s));
    if (!myStories.length) return false;
    const week = this.isoWeekKey();
    if (
      this.db.notifications.some(
        (n) => n.user_id === me && n.type === "writer_weekly_digest" && n.data?.week === week
      )
    ) {
      return false;
    }
    const myStoryIds = new Set(myStories.map((s) => s.id));
    const cutoffMs = Date.now() - 7 * 86400000;
    const cutoffDate = new Date(cutoffMs).toISOString().slice(0, 10);
    const views = this.db.storyViews.filter((v) => myStoryIds.has(v.story_id) && v.viewed_on >= cutoffDate).length;
    const likes = this.db.likes.filter((l) => myStoryIds.has(l.story_id) && l.user_id !== me && new Date(l.created_at).getTime() >= cutoffMs).length;
    const comments = this.db.comments.filter((c) => myStoryIds.has(c.story_id) && c.author_id !== me && c.status === "visible" && new Date(c.created_at).getTime() >= cutoffMs).length;
    const followers = this.db.follows.filter((f) => f.author_id === me && f.follower_id !== me && new Date(f.created_at).getTime() >= cutoffMs).length;
    if (views + likes + comments + followers === 0) return false;
    this.pushNotification(
      me,
      "writer_weekly_digest",
      {
        week,
        views: String(views),
        likes: String(likes),
        comments: String(comments),
        followers: String(followers),
      },
      "/write"
    );
    this.persist();
    return true;
  }

  async getMyReadingDaysThisWeek(): Promise<string[]> {
    const me = this.sessionSync()?.user.id;
    if (!me) return [];
    const today = this.utcToday();
    const cutoff = new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10);
    const days = new Set<string>();
    for (const v of this.db.storyViews) {
      if (v.viewer_id === me && v.viewed_on >= cutoff && v.viewed_on <= today) days.add(v.viewed_on);
    }
    for (const v of this.db.chapterViews) {
      if (v.viewer_id === me && v.viewed_on >= cutoff && v.viewed_on <= today) days.add(v.viewed_on);
    }
    for (const p of this.db.progress) {
      const d = p.updated_at.slice(0, 10);
      if (p.user_id === me && d >= cutoff && d <= today) days.add(d);
    }
    return [...days].sort();
  }

  async getMyReadingActivity(days = 30): Promise<ReadingDayActivity[]> {
    const me = this.sessionSync()?.user.id;
    if (!me) return [];
    const safeDays = Math.max(1, Math.min(60, Math.floor(days)));
    const today = this.utcToday();
    const cutoff = new Date(Date.now() - (safeDays - 1) * 86400000).toISOString().slice(0, 10);
    const byDate = new Map<string, ReadingDayEntry[]>();
    const cvStoryDates = new Set<string>();

    const pushEntry = (date: string, entry: ReadingDayEntry) => {
      const list = byDate.get(date) ?? [];
      list.push(entry);
      byDate.set(date, list);
    };

    for (const v of this.db.chapterViews) {
      if (v.viewer_id !== me || v.viewed_on < cutoff || v.viewed_on > today) continue;
      const ch = this.db.chapters.find((c) => c.id === v.chapter_id);
      if (!ch) continue;
      const st = this.db.stories.find((s) => s.id === ch.story_id);
      if (!st || (!this.isPublicStory(st) && st.author_id !== me)) continue;
      const author = this.db.profiles.find((p) => p.id === st.author_id);
      const seconds = Math.max(0, Math.floor(v.active_seconds ?? 0));
      cvStoryDates.add(`${v.viewed_on}::${st.id}`);
      pushEntry(v.viewed_on, {
        storyId: st.id,
        storyTitle: st.title,
        storySlug: st.slug,
        authorUsername: author?.username ?? "",
        chapterId: ch.id,
        chapterTitle: ch.title,
        chapterSlug: ch.slug,
        seconds,
        minutes: seconds > 0 ? Math.max(1, Math.round(seconds / 60)) : 1,
      });
    }

    for (const p of this.db.progress) {
      if (p.user_id !== me) continue;
      const date = p.updated_at.slice(0, 10);
      if (date < cutoff || date > today) continue;
      if (cvStoryDates.has(`${date}::${p.story_id}`)) continue;
      const st = this.db.stories.find((s) => s.id === p.story_id);
      if (!st || (!this.isPublicStory(st) && st.author_id !== me)) continue;
      const ch = p.chapter_id ? this.db.chapters.find((c) => c.id === p.chapter_id) : undefined;
      const author = this.db.profiles.find((prof) => prof.id === st.author_id);
      pushEntry(date, {
        storyId: st.id,
        storyTitle: st.title,
        storySlug: st.slug,
        authorUsername: author?.username ?? "",
        chapterId: ch?.id ?? null,
        chapterTitle: ch?.title ?? null,
        chapterSlug: ch?.slug ?? null,
        seconds: 0,
        minutes: 1,
      });
    }

    return [...byDate.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([date, entries]) => {
        entries.sort((a, b) => b.seconds - a.seconds || a.storyTitle.localeCompare(b.storyTitle));
        const totalSeconds = entries.reduce((sum, e) => sum + e.seconds, 0);
        const minutes =
          totalSeconds >= 60
            ? Math.round(totalSeconds / 60)
            : Math.max(1, entries.reduce((sum, e) => sum + e.minutes, 0));
        return { date, minutes, entries };
      });
  }

  // ----------------------------------------------------------- anthologies
  async listAnthologies(): Promise<Anthology[]> {
    return [...this.db.anthologies]
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((a) => ({ ...a }));
  }

  async getAnthologyBySlug(slug: string): Promise<Anthology | null> {
    const a = this.db.anthologies.find((x) => x.slug === slug.trim().toLowerCase());
    return a ? { ...a } : null;
  }

  async createAnthology(input: AnthologyInput): Promise<Anthology> {
    const me = await this.requireUid();
    this.requireModerator(me);
    const slug = input.slug.trim().toLowerCase();
    if (!/^[a-z0-9-]+$/.test(slug) || slug.length < 3 || slug.length > 80) {
      throw new AppError("invalidInput", "Invalid anthology slug");
    }
    if (this.db.anthologies.some((a) => a.slug === slug)) {
      throw new AppError("conflict", "Anthology slug already exists");
    }
    const now = new Date().toISOString();
    const row: Anthology = {
      id: uuid(),
      slug,
      title_bn: input.title_bn.trim(),
      title_en: input.title_en.trim(),
      theme_bn: input.theme_bn.trim(),
      theme_en: input.theme_en.trim(),
      prize_text_bn: input.prize_text_bn.trim(),
      prize_text_en: input.prize_text_en.trim(),
      deadline: input.deadline,
      status: "open",
      created_by: me,
      created_at: now,
      updated_at: now,
    };
    this.db.anthologies.push(row);
    // Notify all distinct writers on new open anthology (deduped by anthologyId)
    const writerIds = new Set(this.db.stories.map((s) => s.author_id).filter(Boolean));
    for (const wid of writerIds) {
      const exists = this.db.notifications.some(
        (n) =>
          n.user_id === wid &&
          n.type === "anthology_open" &&
          n.data?.anthologyId === row.id
      );
      if (exists) continue;
      this.pushNotification(
        wid,
        "anthology_open",
        {
          anthologyId: row.id,
          slug: row.slug,
          titleBn: row.title_bn,
          titleEn: row.title_en,
          themeBn: row.theme_bn,
          themeEn: row.theme_en,
          deadline: row.deadline,
        },
        `/anthologies/${row.slug}`
      );
    }
    this.persist();
    return { ...row };
  }

  async updateAnthology(
    id: string,
    patch: Partial<AnthologyInput & { status: AnthologyStatus }>
  ): Promise<Anthology> {
    const me = await this.requireUid();
    this.requireModerator(me);
    const a = this.db.anthologies.find((x) => x.id === id);
    if (!a) throw new AppError("notFound", "Anthology not found");
    const prevStatus = a.status;
    if (patch.slug !== undefined) a.slug = patch.slug.trim().toLowerCase();
    if (patch.title_bn !== undefined) a.title_bn = patch.title_bn.trim();
    if (patch.title_en !== undefined) a.title_en = patch.title_en.trim();
    if (patch.theme_bn !== undefined) a.theme_bn = patch.theme_bn.trim();
    if (patch.theme_en !== undefined) a.theme_en = patch.theme_en.trim();
    if (patch.prize_text_bn !== undefined) a.prize_text_bn = patch.prize_text_bn.trim();
    if (patch.prize_text_en !== undefined) a.prize_text_en = patch.prize_text_en.trim();
    if (patch.deadline !== undefined) a.deadline = patch.deadline;
    if (patch.status !== undefined) a.status = patch.status;
    a.updated_at = new Date().toISOString();

    if (prevStatus !== "announced" && a.status === "announced") {
      const recipients = new Set<string>();
      for (const s of this.db.stories) if (s.author_id) recipients.add(s.author_id);
      for (const sub of this.db.anthologySubmissions) {
        if (sub.anthology_id === a.id && sub.author_id) recipients.add(sub.author_id);
      }
      for (const rid of recipients) {
        const exists = this.db.notifications.some(
          (n) =>
            n.user_id === rid &&
            n.type === "anthology_winners" &&
            n.data?.anthologyId === a.id
        );
        if (exists) continue;
        const winSub = this.db.anthologySubmissions
          .filter((s) => s.anthology_id === a.id && s.author_id === rid && s.is_winner)
          .sort((x, y) => (x.winner_rank ?? 999) - (y.winner_rank ?? 999))[0];
        const winStory = winSub ? this.db.stories.find((st) => st.id === winSub.story_id) : undefined;
        this.pushNotification(
          rid,
          "anthology_winners",
          {
            anthologyId: a.id,
            slug: a.slug,
            titleBn: a.title_bn,
            titleEn: a.title_en,
            isWinner: winSub ? "true" : "false",
            rank: winSub?.winner_rank ? String(winSub.winner_rank) : "",
            storyTitle: winStory?.title ?? "",
          },
          `/anthologies/${a.slug}`
        );
      }
    }

    this.persist();
    return { ...a };
  }

  async deleteAnthology(id: string): Promise<void> {
    const me = await this.requireUid();
    this.requireModerator(me);
    const idx = this.db.anthologies.findIndex((a) => a.id === id);
    if (idx < 0) throw new AppError("notFound", "Anthology not found");
    this.db.anthologies.splice(idx, 1);
    this.db.anthologySubmissions = this.db.anthologySubmissions.filter(
      (s) => s.anthology_id !== id
    );
    this.db.notifications = this.db.notifications.filter(
      (n) =>
        !(
          (n.type === "anthology_open" || n.type === "anthology_winners") &&
          n.data?.anthologyId === id
        )
    );
    this.persist();
  }

  async getAnthologyWinCounts(userIds: string[]): Promise<Record<string, number>> {
    const unique = new Set(userIds.filter(Boolean));
    const winsByUser = new Map<string, Set<string>>();
    for (const sub of this.db.anthologySubmissions) {
      if (!sub.is_winner || !unique.has(sub.author_id)) continue;
      const anth = this.db.anthologies.find((a) => a.id === sub.anthology_id);
      if (!anth || anth.status !== "announced") continue;
      const st = this.db.stories.find((s) => s.id === sub.story_id);
      if (!st || !this.isPublicStory(st)) continue;
      const set = winsByUser.get(sub.author_id) ?? new Set<string>();
      set.add(sub.anthology_id);
      winsByUser.set(sub.author_id, set);
    }
    const out: Record<string, number> = {};
    for (const [uid, set] of winsByUser.entries()) {
      if (set.size > 0) out[uid] = set.size;
    }
    return out;
  }

  async listAnthologySubmissions(anthologyId: string): Promise<AnthologySubmission[]> {
    const me = this.sessionSync()?.user.id ?? null;
    const isMod = !!me && (() => {
      const role = this.db.profiles.find((p) => p.id === me)?.role;
      return role === "moderator" || role === "admin";
    })();
    const anth = this.db.anthologies.find((a) => a.id === anthologyId);
    const isAnnounced = anth?.status === "announced";
    const rows = this.db.anthologySubmissions
      .filter((s) => s.anthology_id === anthologyId && ((s.is_winner && isAnnounced) || s.author_id === me || isMod))
      .sort((a, b) => {
        if (a.is_winner !== b.is_winner) return a.is_winner ? -1 : 1;
        const ra = a.winner_rank ?? 999;
        const rb = b.winner_rank ?? 999;
        if (ra !== rb) return ra - rb;
        return a.created_at.localeCompare(b.created_at);
      })
      .map((sub) => {
        const st = this.db.stories.find((x) => x.id === sub.story_id);
        const author = this.db.profiles.find((p) => p.id === sub.author_id);
        const story = st ? this.withAuthor(st) : undefined;
        if (story) this.attachCounts([story]);
        return { ...sub, story, author: author ? { ...author } : undefined };
      });
    return rows;
  }

  async listWriterLeaderboard(limit = 50): Promise<WriterLeaderboardEntry[]> {
    const capped = Math.max(1, Math.min(Math.floor(limit), 100));
    const announcedIds = new Set(
      this.db.anthologies.filter((a) => a.status === "announced").map((a) => a.id)
    );
    const eligibleStories = this.db.stories.filter((s) => {
      if (!this.isPublicStory(s)) return false;
      if ((s.origin_type ?? "original") === "classic" || s.pd_verified) return false;
      const author = this.db.profiles.find((p) => p.id === s.author_id);
      return !!author && author.username.toLowerCase() !== "golponeer";
    });
    const eligibleIds = new Set(eligibleStories.map((s) => s.id));
    const byAuthor = new Map<
      string,
      { profile: Profile; story_count: number; total_views: number; featured_count: number }
    >();
    for (const s of eligibleStories) {
      const profile = this.db.profiles.find((p) => p.id === s.author_id);
      if (!profile) continue;
      const cur = byAuthor.get(s.author_id) ?? {
        profile: { ...profile },
        story_count: 0,
        total_views: 0,
        featured_count: 0,
      };
      cur.story_count += 1;
      cur.total_views += Number(s.view_count ?? 0);
      if (s.featured_position != null) cur.featured_count += 1;
      byAuthor.set(s.author_id, cur);
    }

    const likesByAuthor = new Map<string, number>();
    for (const l of this.db.likes) {
      if (!eligibleIds.has(l.story_id)) continue;
      const st = eligibleStories.find((s) => s.id === l.story_id);
      if (st) likesByAuthor.set(st.author_id, (likesByAuthor.get(st.author_id) ?? 0) + 1);
    }
    const winsByAuthor = new Map<string, Set<string>>();
    for (const sub of this.db.anthologySubmissions) {
      if (!sub.is_winner || !announcedIds.has(sub.anthology_id) || !eligibleIds.has(sub.story_id)) continue;
      const set = winsByAuthor.get(sub.author_id) ?? new Set<string>();
      set.add(sub.anthology_id);
      winsByAuthor.set(sub.author_id, set);
    }

    return [...byAuthor.values()]
      .map((row) => {
        const uid = row.profile.id;
        const total_likes = likesByAuthor.get(uid) ?? 0;
        const follower_count = this.db.follows.filter((f) => f.author_id === uid).length;
        const anthology_wins = winsByAuthor.get(uid)?.size ?? 0;
        const score =
          anthology_wins * 500 +
          row.featured_count * 120 +
          follower_count * 15 +
          total_likes * 5 +
          row.total_views +
          row.story_count * 25;
        return {
          ...row,
          total_likes,
          follower_count,
          anthology_wins,
          score,
        };
      })
      .sort(
        (a, b) =>
          b.score - a.score ||
          b.anthology_wins - a.anthology_wins ||
          b.follower_count - a.follower_count ||
          b.story_count - a.story_count ||
          a.profile.id.localeCompare(b.profile.id)
      )
      .slice(0, capped);
  }

  async submitToAnthology(anthologyId: string, storyId: string, note = ""): Promise<AnthologySubmission> {
    const me = await this.requireUid();
    const anth = this.db.anthologies.find((a) => a.id === anthologyId);
    if (!anth || anth.status !== "open" || new Date(anth.deadline).getTime() <= Date.now()) {
      throw new AppError("notAllowed", "Anthology is not open for submissions");
    }
    const story = this.db.stories.find((s) => s.id === storyId);
    if (!story || story.author_id !== me || !this.isPublicStory(story)) {
      throw new AppError("notAllowed", "Only your own public stories can be submitted");
    }
    if ((story.origin_type ?? "original") !== "original" || story.pd_verified) {
      throw new AppError("anthologyOriginalOnly", "Only original stories can be submitted to anthologies.");
    }
    if (this.db.anthologySubmissions.some((x) => x.anthology_id === anthologyId && x.story_id === storyId)) {
      throw new AppError("conflict", "Story already submitted");
    }
    const row: AnthologySubmission = {
      id: uuid(),
      anthology_id: anthologyId,
      story_id: storyId,
      author_id: me,
      note: note.trim().slice(0, 500),
      is_winner: false,
      winner_rank: null,
      picked_at: null,
      created_at: new Date().toISOString(),
    };
    this.db.anthologySubmissions.push(row);
    this.persist();
    return { ...row };
  }

  async withdrawAnthologySubmission(submissionId: string): Promise<void> {
    const me = await this.requireUid();
    const idx = this.db.anthologySubmissions.findIndex((s) => s.id === submissionId);
    if (idx < 0) return;
    const sub = this.db.anthologySubmissions[idx];
    if (sub.author_id !== me || sub.is_winner) {
      throw new AppError("notAllowed", "Cannot withdraw this submission");
    }
    this.db.anthologySubmissions.splice(idx, 1);
    this.persist();
  }

  async setAnthologyWinner(submissionId: string, isWinner: boolean, rank?: number | null): Promise<void> {
    const me = await this.requireUid();
    this.requireModerator(me);
    const sub = this.db.anthologySubmissions.find((s) => s.id === submissionId);
    if (!sub) throw new AppError("notFound", "Submission not found");
    sub.is_winner = isWinner;
    sub.winner_rank = isWinner ? (rank ?? null) : null;
    sub.picked_at = isWinner ? new Date().toISOString() : null;
    this.persist();
  }

  async getUserBadges(userIds: string[]): Promise<Record<string, UserBadgeId[]>> {
    const unique = [...new Set(userIds.filter(Boolean))];
    if (!unique.length) return {};

    // Precompute the first 100 accounts to publish a public story.
    const firstPubByAuthor = new Map<string, string>();
    for (const s of this.db.stories) {
      if (!this.isPublicStory(s)) continue;
      const ts = s.published_at ?? s.created_at;
      const prev = firstPubByAuthor.get(s.author_id);
      if (!prev || ts.localeCompare(prev) < 0) firstPubByAuthor.set(s.author_id, ts);
    }
    const first100 = new Set(
      [...firstPubByAuthor.entries()]
        .sort((a, b) => a[1].localeCompare(b[1]) || a[0].localeCompare(b[0]))
        .slice(0, 100)
        .map(([authorId]) => authorId)
    );
    const first500Profiles = new Set(
      [...this.db.profiles]
        .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
        .slice(0, 500)
        .map((p) => p.id)
    );

    const dhakaDateAndHour = (iso: string): { day: string; hour: number } | null => {
      const ms = Date.parse(iso);
      if (Number.isNaN(ms)) return null;
      const dhaka = new Date(ms + 6 * 3600000); // Asia/Dhaka is UTC+6 (no DST)
      return { day: dhaka.toISOString().slice(0, 10), hour: dhaka.getUTCHours() };
    };

    const longestStreakDays = (days: Set<string>): number => {
      if (days.size === 0) return 0;
      const sorted = [...days]
        .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
        .map((d) => Math.floor(Date.parse(`${d}T00:00:00Z`) / 86400000))
        .sort((a, b) => a - b);
      let best = 0;
      let run = 0;
      let prev = -999999;
      for (const num of sorted) {
        if (num === prev + 1) run += 1;
        else run = 1;
        if (run > best) best = run;
        prev = num;
      }
      return best;
    };

    const nowMs = Date.now();
    const weekMs = 7 * 86400000;
    const out: Record<string, UserBadgeId[]> = {};

    for (const uid of unique) {
      const profile = this.db.profiles.find((p) => p.id === uid);
      if (!profile) {
        out[uid] = [];
        continue;
      }
      const earned: UserBadgeId[] = [];
      const myPublicStories = this.db.stories.filter(
        (s) => s.author_id === uid && this.isPublicStory(s)
      );

      // Reading days, classic stories read, and Asia/Dhaka night reading dates
      const readingDays = new Set<string>();
      const nightDays = new Set<string>();
      const classicStoryIds = new Set<string>();
      const noteClassic = (storyId: string) => {
        const s = this.db.stories.find((x) => x.id === storyId);
        if (!s || !this.isPublicStory(s)) return;
        if (s.origin_type === "classic" || s.pd_verified) classicStoryIds.add(s.id);
      };
      const noteNight = (iso: string | null | undefined) => {
        if (!iso) return;
        const dh = dhakaDateAndHour(iso);
        if (dh && (dh.hour >= 22 || dh.hour < 4)) nightDays.add(dh.day);
      };

      for (const sv of this.db.storyViews) {
        if (sv.viewer_id !== uid) continue;
        readingDays.add(sv.viewed_on);
        noteNight(sv.created_at);
        noteClassic(sv.story_id);
      }
      for (const cv of this.db.chapterViews) {
        if (cv.viewer_id !== uid) continue;
        readingDays.add(cv.viewed_on);
        noteNight(cv.created_at);
        const ch = this.db.chapters.find((c) => c.id === cv.chapter_id);
        if (ch) noteClassic(ch.story_id);
      }
      for (const rp of this.db.progress) {
        if (rp.user_id !== uid) continue;
        readingDays.add(rp.updated_at.slice(0, 10));
        noteNight(rp.updated_at);
        noteClassic(rp.story_id);
      }
      const finishedPublicStoryIds = new Set<string>();
      for (const fs of this.db.finished) {
        if (fs.user_id !== uid) continue;
        readingDays.add(fs.finished_at.slice(0, 10));
        const s = this.db.stories.find((x) => x.id === fs.story_id);
        if (s && this.isPublicStory(s)) {
          finishedPublicStoryIds.add(s.id);
          noteClassic(s.id);
        }
      }
      const bestStreak = longestStreakDays(readingDays);

      if (profile.username === "golponeer") earned.push("founder");
      if (profile.role === "admin") earned.push("admin");
      if (bestStreak >= 100) earned.push("streak_100");
      if (myPublicStories.some((s) => s.featured_position != null)) {
        earned.push("featured_writer");
      }
      const winAnthologyIds = new Set<string>();
      for (const sub of this.db.anthologySubmissions) {
        if (sub.author_id !== uid || !sub.is_winner) continue;
        const anth = this.db.anthologies.find((a) => a.id === sub.anthology_id);
        if (!anth || anth.status !== "announced") continue;
        const st = this.db.stories.find((s) => s.id === sub.story_id);
        if (st && this.isPublicStory(st)) winAnthologyIds.add(sub.anthology_id);
      }
      if (winAnthologyIds.size >= 1) {
        earned.push("anthology_winner");
      }
      if (winAnthologyIds.size >= 3) {
        earned.push("anthology_champion");
      }
      if (myPublicStories.length > 0) {
        earned.push("first_story");
      }
      if (first100.has(uid)) {
        earned.push("first_100_writers");
      }
      if (myPublicStories.some((s) => s.origin_type === "translation")) {
        earned.push("translator");
      }
      if (
        myPublicStories.some((s) => {
          if (s.status !== "complete") return false;
          const totalWords = this.db.chapters
            .filter((c) => c.story_id === s.id && c.status === "published")
            .reduce((sum, c) => sum + (c.word_count ?? 0), 0);
          return totalWords >= 15000;
        })
      ) {
        earned.push("completed_novel");
      }
      if (bestStreak >= 30) earned.push("streak_30");
      if (bestStreak >= 7) earned.push("streak_7");
      if (bestStreak >= 3) earned.push("streak_3");
      if (finishedPublicStoryIds.size >= 10) earned.push("bookworm");
      if (classicStoryIds.size >= 5) earned.push("classic_lover");
      if (nightDays.size >= 3) earned.push("night_reader");

      const pubWeeks = new Set<number>();
      for (const s of myPublicStories) {
        for (const c of this.db.chapters) {
          if (c.story_id !== s.id || c.status !== "published") continue;
          const ts = Date.parse(c.published_at ?? c.created_at);
          if (Number.isNaN(ts) || ts > nowMs) continue;
          const bucket = Math.floor((nowMs - ts) / weekMs);
          if (bucket >= 0 && bucket < 4) pubWeeks.add(bucket);
        }
      }
      if (pubWeeks.size === 4) {
        earned.push("consistent_writer");
      }
      // Keepsakes matching the public projection (keepsakes_public())
      const publicKeepsakeCount = this.db.keepsakes.filter((k) => {
        if (k.owner_id !== uid || k.visibility !== "public" || k.status !== "active" || !k.story_id) {
          return false;
        }
        const src = this.db.stories.find((s) => s.id === k.story_id);
        if (!src || !this.isPublicStory(src)) return false;
        const origin = src.origin_type ?? "original";
        return (
          (k.owner_id === src.author_id && origin === "original") ||
          !!src.pd_verified ||
          (origin === "original" && k.eligibility_basis === "licence")
        );
      }).length;
      if (publicKeepsakeCount >= 5) {
        earned.push("keepsake_maker");
      }
      if (publicKeepsakeCount >= 25) {
        earned.push("keepsake_curator");
      }
      // Visible comments on OTHER writers' public stories (chapter + story page)
      const commentedStoryIds = new Set<string>();
      let totalOtherComments = 0;
      for (const cm of this.db.comments) {
        if (cm.author_id !== uid || cm.status !== "visible") continue;
        let storyId = cm.story_id;
        if (cm.chapter_id !== null) {
          const ch = this.db.chapters.find((c) => c.id === cm.chapter_id && c.status === "published");
          if (!ch) continue;
          storyId = ch.story_id;
        }
        const s = this.db.stories.find((st) => st.id === storyId);
        if (!s || !this.isPublicStory(s) || s.author_id === uid) continue;
        commentedStoryIds.add(s.id);
        totalOtherComments += 1;
      }
      if (commentedStoryIds.size >= 10) {
        earned.push("encourager");
      }
      if (totalOtherComments >= 25) {
        earned.push("helpful_commenter");
      }
      const hasEngagement =
        readingDays.size > 0 ||
        this.db.likes.some((l) => l.user_id === uid) ||
        this.db.follows.some((f) => f.follower_id === uid) ||
        totalOtherComments > 0 ||
        publicKeepsakeCount > 0 ||
        myPublicStories.length > 0;
      if (first500Profiles.has(uid) && hasEngagement) {
        earned.push("early_supporter");
      }

      out[uid] = sortUserBadges(earned);
    }
    return out;
  }

  /** The status content had before it was hidden (from the audit trail). */
  private preHideStatus(hideAction: string, targetId: string, fallback: Story["status"]): Story["status"] {
    const ev = this.db.events
      .filter((e) => e.action === hideAction && e.target_id === targetId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
    const from = (ev?.details as Record<string, unknown> | undefined)?.from;
    return (typeof from === "string" && (["draft", "ongoing", "complete"] as string[]).includes(from))
      ? (from as Story["status"])
      : fallback;
  }

  async resolveReportTarget(
    targetType: ReportTarget,
    targetId: string
  ): Promise<{ label: string; url: string | null; status: string | null } | null> {
    if (targetType === "story") {
      const s = this.db.stories.find((x) => x.id === targetId);
      if (!s) return null;
      const a = this.db.profiles.find((p) => p.id === s.author_id);
      return { label: s.title, url: `/stories/${a?.username}/${s.slug}`, status: s.status };
    }
    if (targetType === "chapter") {
      const c = this.db.chapters.find((x) => x.id === targetId);
      const s = c && this.db.stories.find((x) => x.id === c.story_id);
      if (!c || !s) return null;
      const a = this.db.profiles.find((p) => p.id === s.author_id);
      return {
        label: `${s.title} — ${c.title}`,
        url: `/stories/${a?.username}/${s.slug}/${c.slug}`,
        status: c.status,
      };
    }
    if (targetType === "comment") {
      const cm = this.db.comments.find((x) => x.id === targetId);
      if (!cm) return null;
      const c = cm.chapter_id ? this.db.chapters.find((x) => x.id === cm.chapter_id) ?? null : null;
      const s = this.db.stories.find((x) => x.id === (c?.story_id ?? cm.story_id));
      const a = s && this.db.profiles.find((p) => p.id === s.author_id);
      const context = s ? (c ? ` (${s.title} — ${c.title})` : ` (${s.title})`) : "";
      const url = s && a?.username && s.slug
        ? c?.slug
          ? `/stories/${a.username}/${s.slug}/${c.slug}#comment-${cm.id}`
          : `/stories/${a.username}/${s.slug}#comment-${cm.id}`
        : null;
      return {
        label: `Comment${context}: ${cm.body.slice(0, 80)}`,
        url,
        status: cm.status,
      };
    }
    if (targetType === "keepsake") {
      const k = this.db.keepsakes.find((x) => x.id === targetId);
      if (!k) return null;
      return {
        label: `Keepsake: ${k.excerpt.slice(0, 80)}`,
        url: k.visibility === "public" && k.slug ? `/k/${k.slug}` : null,
        status: k.status,
      };
    }
    const p = this.db.profiles.find((x) => x.id === targetId);
    if (!p) return null;
    return { label: p.display_name, url: `/authors/${p.username}`, status: null };
  }

  // ----------------------------------------------------------- storage
  async uploadCover(file: File): Promise<string> {
    await this.requireUid();
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new AppError("generic", "Only JPG, PNG or WebP images");
    if (file.size > 2 * 1024 * 1024) throw new AppError("generic", "Image must be under 2 MB");
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result as string);
      r.onerror = () => reject(new Error("read failed"));
      r.readAsDataURL(file);
    });
    return dataUrl; // demo: coverUrl passes data: URLs through
  }

  async uploadAvatar(file: File): Promise<string> {
    await this.requireUid();
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new AppError("generic", "Only JPG, PNG or WebP images");
    if (file.size > 1 * 1024 * 1024) throw new AppError("generic", "Image must be under 1 MB");
    return new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result as string);
      r.onerror = () => reject(new Error("read failed"));
      r.readAsDataURL(file);
    });
  }

  avatarUrl(path: string | null): string | null {
    if (!path) return null;
    return path.startsWith("data:") ? path : null;
  }

  async coverUrl(path: string | null): Promise<string | null> {
    if (!path) return null;
    if (path.startsWith("data:")) return path;
    if (path.startsWith("demo:")) {
      const [, title, lang] = path.split(":");
      return demoCover(decodeURIComponent(title ?? ""), lang === "bn" ? "bn" : "en");
    }
    return path;
  }

  async coverSignedUrl(path: string | null): Promise<string | null> {
    // demo has no private storage; same as public URL
    return this.coverUrl(path);
  }

  // Phase 1A (demo parity): thumbnails are recorded per original cover
  // path; demo covers are data: URLs, so the "thumbnail" is the original
  // bytes recorded under the thumb key (no canvas in the demo store).
  // The guard state machine mirrors the Supabase provider so tests can
  // verify owner-only, once-per-cover, no-retry behavior.
  private thumbStore = new Map<string, string>();
  private thumbDone = new Set<string>();
  private thumbFailed = new Map<string, number>();

  async coverThumbUrl(path: string | null): Promise<string | null> {
    if (!path) return null;
    return this.thumbStore.get(path) ?? null;
  }

  /** Scale Phase 2 (demo parity): the public thumbnail is the same
   * recorded thumb bytes — demo URLs are never signed. */
  coverThumbPublicUrl(path: string | null): string | null {
    if (!path) return null;
    return this.thumbStore.get(path) ?? null;
  }

  // Perf (demo parity): card-size thumbnails are recorded separately
  // from the 640px ones, so a 640px done never suppresses the small.
  private thumbSmStore = new Map<string, string>();
  private thumbSmDone = new Set<string>();
  private thumbSmFailed = new Map<string, number>();

  async coverThumbSmallUrl(path: string | null): Promise<string | null> {
    if (!path) return null;
    return this.thumbSmStore.get(path) ?? null;
  }

  coverThumbSmallPublicUrl(path: string | null): string | null {
    if (!path) return null;
    return this.thumbSmStore.get(path) ?? null;
  }

  // Perf (demo parity): extra-small card-size thumbnails are recorded
  // separately from the 440px ones, so a 440px done never suppresses
  // the xs generation.
  private thumbXsStore = new Map<string, string>();
  private thumbXsDone = new Set<string>();
  private thumbXsFailed = new Map<string, number>();

  async coverThumbXsUrl(path: string | null): Promise<string | null> {
    if (!path) return null;
    return this.thumbXsStore.get(path) ?? null;
  }

  coverThumbXsPublicUrl(path: string | null): string | null {
    if (!path) return null;
    return this.thumbXsStore.get(path) ?? null;
  }

  async invalidateCoverUrl(_path: string | null): Promise<void> {
    // Phase 1B (demo parity): demo URLs are never signed and never
    // expire, so there is nothing to evict.
  }

  async ensureCoverThumbnail(story: {
    id: string;
    author_id: string;
    cover_path: string | null;
    status?: StoryStatus;
  }, opts?: { force?: boolean; moderator?: boolean }): Promise<"created" | "already" | "refused" | "failed"> {
    const s = this.sessionSync();
    if (!s || !story.cover_path) return "refused";
    const isPublic = story.status === "ongoing" || story.status === "complete";
    let isMod = false;
    try {
      this.requireModerator(s.user.id);
      isMod = true;
    } catch {
      /* not a moderator */
    }
    if (story.author_id !== s.user.id && !(opts?.moderator === true && isMod && isPublic)) return "refused";
    // Demo: generated demo: placeholders have no bytes to thumbnail.
    if (story.cover_path.startsWith("demo:")) return "refused";
    if (!opts?.force && this.thumbDone.has(story.cover_path)) return "already";
    const last = this.thumbFailed.get(story.cover_path);
    if (!opts?.force && last && Date.now() - last < 7 * 24 * 3600 * 1000) return "failed";
    // Demo: only data: covers can be "thumbnailed" (generated demo:
    // placeholders have no bytes to resize in the demo store).
    if (!story.cover_path.startsWith("data:")) {
      this.thumbFailed.set(story.cover_path, Date.now());
      return "failed";
    }
    this.thumbStore.set(story.cover_path, story.cover_path);
    this.thumbDone.add(story.cover_path);
    return "created";
  }

  async ensureCoverThumbnailSmall(story: {
    id: string;
    author_id: string;
    cover_path: string | null;
    status?: StoryStatus;
  }, opts?: { force?: boolean; moderator?: boolean }): Promise<"created" | "already" | "refused" | "failed"> {
    const s = this.sessionSync();
    if (!s || !story.cover_path) return "refused";
    const isPublic = story.status === "ongoing" || story.status === "complete";
    let isMod = false;
    try {
      this.requireModerator(s.user.id);
      isMod = true;
    } catch {
      /* not a moderator */
    }
    if (story.author_id !== s.user.id && !(opts?.moderator === true && isMod && isPublic)) return "refused";
    if (story.cover_path.startsWith("demo:")) return "refused";
    if (!opts?.force && this.thumbSmDone.has(story.cover_path)) return "already";
    const last = this.thumbSmFailed.get(story.cover_path);
    if (!opts?.force && last && Date.now() - last < 7 * 24 * 3600 * 1000) return "failed";
    if (!story.cover_path.startsWith("data:")) {
      this.thumbSmFailed.set(story.cover_path, Date.now());
      return "failed";
    }
    this.thumbSmStore.set(story.cover_path, story.cover_path);
    this.thumbSmDone.add(story.cover_path);
    return "created";
  }

  async ensureCoverThumbnailXs(story: {
    id: string;
    author_id: string;
    cover_path: string | null;
    status?: StoryStatus;
  }, opts?: { force?: boolean; moderator?: boolean }): Promise<"created" | "already" | "refused" | "failed"> {
    const s = this.sessionSync();
    if (!s || !story.cover_path) return "refused";
    const isPublic = story.status === "ongoing" || story.status === "complete";
    let isMod = false;
    try {
      this.requireModerator(s.user.id);
      isMod = true;
    } catch {
      /* not a moderator */
    }
    if (story.author_id !== s.user.id && !(opts?.moderator === true && isMod && isPublic)) return "refused";
    if (story.cover_path.startsWith("demo:")) return "refused";
    if (!opts?.force && this.thumbXsDone.has(story.cover_path)) return "already";
    const last = this.thumbXsFailed.get(story.cover_path);
    if (!opts?.force && last && Date.now() - last < 7 * 24 * 3600 * 1000) return "failed";
    if (!story.cover_path.startsWith("data:")) {
      this.thumbXsFailed.set(story.cover_path, Date.now());
      return "failed";
    }
    this.thumbXsStore.set(story.cover_path, story.cover_path);
    this.thumbXsDone.add(story.cover_path);
    return "created";
  }

  // ------------------------------------------------ payments (tips + support)
  private requireAdmin(userId: string): Profile {
    const p = this.db.profiles.find((x) => x.id === userId);
    if (!p || p.role !== "admin") {
      throw new AppError("adminOnly", "Only admins may perform this action.");
    }
    return p;
  }

  private authorHasPublishedOriginal(authorId: string): boolean {
    return this.db.stories.some(
      (s) =>
        s.author_id === authorId &&
        (s.status === "ongoing" || s.status === "complete") &&
        (s.origin_type ?? "original") === "original" &&
        !s.pd_verified &&
        this.db.chapters.some((c) => c.story_id === s.id && c.status === "published"),
    );
  }

  async getPublicPaymentSettings(): Promise<PublicPaymentSettings> {
    const s = this.db.sitePaymentSettings;
    const enabled = Boolean(s.payments_enabled && s.bkash_number);
    return {
      configured: true,
      payments_enabled: enabled,
      bkash_number: enabled ? s.bkash_number : null,
      guest_submissions_enabled: Boolean(s.guest_submissions_enabled),
    };
  }

  async checkAuthorTipEligibility(authorId: string): Promise<{ author_id: string; eligible: boolean }> {
    const s = this.db.sitePaymentSettings;
    if (!s.payments_enabled || !s.bkash_number) {
      return { author_id: authorId, eligible: false };
    }
    const profile = this.db.profiles.find((p) => p.id === authorId);
    if (!profile || profile.username.toLowerCase() === PLATFORM_ACCOUNT_USERNAME) {
      return { author_id: authorId, eligible: false };
    }
    const aps = this.db.authorPayoutSettings.find((x) => x.author_id === authorId);
    const hasValidDemoOrReal =
      aps?.bkash_number === DEMO_BKASH_NUMBER ||
      (aps?.bkash_number != null && isValidBkashNumber(aps.bkash_number));
    if (!aps || !aps.tips_enabled || !hasValidDemoOrReal) {
      return { author_id: authorId, eligible: false };
    }
    return { author_id: authorId, eligible: this.authorHasPublishedOriginal(authorId) };
  }

  async submitPaymentSubmission(input: PaymentSubmissionInput): Promise<PaymentSubmissionReceipt> {
    const site = this.db.sitePaymentSettings;
    if (!site.payments_enabled || !site.bkash_number) {
      throw new AppError("paymentsDisabled", "Payments are not enabled yet.");
    }
    const callerId = this.sessionSync()?.user.id ?? null;
    if (!callerId && !site.guest_submissions_enabled) {
      throw new AppError("guestSubmissionsDisabled", "Please sign in to submit a payment.");
    }
    if (input.kind !== "tip" && input.kind !== "support") {
      throw new AppError("invalidInput", "Invalid payment kind.");
    }
    if (
      typeof input.amount_taka !== "number" ||
      !Number.isInteger(input.amount_taka) ||
      input.amount_taka < MIN_TIP_TAKA ||
      input.amount_taka > MAX_TIP_TAKA
    ) {
      throw new AppError("invalidPaymentAmount", "Amount must be an integer between 20 and 5000.");
    }
    const trx = normalizeTrxId(input.trx_id ?? "");
    if (!isValidTrxId(trx)) {
      throw new AppError("invalidTrxId", "Invalid TrxID.");
    }
    const last4 = (input.sender_last4 ?? "").trim();
    if (!isValidSenderLast4(last4)) {
      throw new AppError("invalidSenderLast4", "Last 4 digits must be exactly 4 digits.");
    }
    const name = (input.display_name ?? "").trim();
    const message = (input.message ?? "").trim();
    if (name.length > PAYMENT_DISPLAY_NAME_MAX || message.length > PAYMENT_MESSAGE_MAX) {
      throw new AppError("invalidInput", "Display name or message is too long.");
    }

    const hourAgo = Date.now() - 3600_000;
    if (callerId) {
      const readerCount = this.db.paymentSubmissions.filter(
        (ps) =>
          ps.reader_id === callerId &&
          ps.status === "pending" &&
          new Date(ps.created_at).getTime() > hourAgo,
      ).length;
      if (readerCount >= RATE_LIMIT_READER_PENDING_PER_HOUR) {
        throw new AppError("rateLimitedReaderPayment", "Too many pending submissions in the last hour.");
      }
    } else {
      const totalPending = this.db.paymentSubmissions.filter((ps) => ps.status === "pending").length;
      if (totalPending >= RATE_LIMIT_GUEST_PENDING_QUEUE_CAP) {
        throw new AppError("pendingQueueFull", "Guest queue is temporarily full.");
      }
    }
    const last4Count = this.db.paymentSubmissions.filter(
      (ps) =>
        ps.sender_last4 === last4 &&
        ps.status === "pending" &&
        new Date(ps.created_at).getTime() > hourAgo,
    ).length;
    if (last4Count >= RATE_LIMIT_LAST4_PENDING_PER_HOUR) {
      throw new AppError("rateLimitedLast4Payment", "Too many pending submissions from this number suffix.");
    }

    let storyTitleSnapshot: string | null = null;
    if (input.kind === "support") {
      if (input.author_id || input.story_id) {
        throw new AppError("invalidInput", "Support GolpoNeer cannot specify an author or story.");
      }
    } else {
      if (!input.author_id) {
        throw new AppError("authorNotEligibleForTip", "Author is required.");
      }
      if (callerId && callerId === input.author_id) {
        throw new AppError("selfTipNotAllowed", "Authors cannot tip themselves.");
      }
      const author = this.db.profiles.find((p) => p.id === input.author_id);
      if (!author) {
        throw new AppError("authorNotEligibleForTip", "Author not found.");
      }
      if (author.username.toLowerCase() === PLATFORM_ACCOUNT_USERNAME) {
        throw new AppError("platformTipNotAllowed", "The golponeer account cannot receive tips.");
      }
      const aps = this.db.authorPayoutSettings.find((x) => x.author_id === author.id);
      const validNum =
        aps?.bkash_number === DEMO_BKASH_NUMBER ||
        (aps?.bkash_number != null && isValidBkashNumber(aps.bkash_number));
      if (!aps || !aps.tips_enabled || !validNum) {
        throw new AppError("authorTipsDisabled", "This author is not currently accepting tips.");
      }
      if (input.story_id) {
        const st = this.db.stories.find((s) => s.id === input.story_id);
        const isPublic =
          !!st &&
          (st.status === "ongoing" || st.status === "complete") &&
          this.db.chapters.some((c) => c.story_id === st.id && c.status === "published");
        if (
          !st ||
          st.author_id !== author.id ||
          !isPublic ||
          (st.origin_type ?? "original") !== "original" ||
          Boolean(st.pd_verified)
        ) {
          throw new AppError("storyNotEligibleForTip", "Tips are only allowed on published original stories.");
        }
        storyTitleSnapshot = st.title;
      } else if (!this.authorHasPublishedOriginal(author.id)) {
        throw new AppError("authorNotEligibleForTip", "Author has no published original stories.");
      }
    }

    const activeDup = this.db.paymentSubmissions.some(
      (ps) => ps.trx_id === trx && (ps.status === "pending" || ps.status === "approved"),
    );
    if (activeDup) {
      throw new AppError("duplicateTrxId", "This TrxID is already pending or approved.");
    }

    const row = {
      id: uuid(),
      kind: input.kind,
      author_id: input.kind === "tip" ? (input.author_id ?? null) : null,
      story_id: input.kind === "tip" ? (input.story_id ?? null) : null,
      story_title_snapshot: input.kind === "tip" ? storyTitleSnapshot : null,
      reader_id: callerId,
      display_name: input.is_anonymous ? "" : name,
      is_anonymous: Boolean(input.is_anonymous),
      message,
      amount_taka: input.amount_taka,
      trx_id: trx,
      sender_last4: last4,
      status: "pending" as const,
      reviewed_by: null,
      reviewed_at: null,
      reject_reason: "",
      created_at: new Date().toISOString(),
    };
    this.db.paymentSubmissions.unshift(row);
    this.persist();
    return {
      submission_id: row.id,
      trx_id: row.trx_id,
      status: row.status,
      amount_taka: row.amount_taka,
      kind: row.kind,
      created_at: row.created_at,
    };
  }

  async getMyContributions(): Promise<ReaderContribution[]> {
    const me = await this.requireUid();
    return this.db.paymentSubmissions
      .filter((ps) => ps.reader_id === me)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((ps) => {
        const author = ps.author_id ? this.db.profiles.find((p) => p.id === ps.author_id) : undefined;
        return {
          id: ps.id,
          kind: ps.kind,
          author_id: ps.author_id,
          author_name: author?.display_name ?? null,
          author_username: author?.username ?? null,
          story_title_snapshot: ps.story_title_snapshot,
          amount_taka: ps.amount_taka,
          trx_id: ps.trx_id,
          status: ps.status,
          reject_reason: ps.reject_reason,
          created_at: ps.created_at,
          reviewed_at: ps.reviewed_at,
        };
      });
  }

  async getMyPayoutSettings(): Promise<AuthorPayoutSettings | null> {
    const me = await this.requireUid();
    const row = this.db.authorPayoutSettings.find((x) => x.author_id === me);
    if (!row) {
      return {
        configured: true,
        author_id: me,
        bkash_number: null,
        tips_enabled: false,
        terms_accepted_at: null,
        updated_at: null,
      };
    }
    return { configured: true, ...row };
  }

  async updateMyPayoutSettings(input: {
    tips_enabled: boolean;
    bkash_number: string | null;
  }): Promise<AuthorPayoutSettings> {
    const me = await this.requireUid();
    const profile = this.db.profiles.find((p) => p.id === me);
    if (profile?.username.toLowerCase() === PLATFORM_ACCOUNT_USERNAME) {
      throw new AppError("platformTipNotAllowed", "The golponeer account cannot enable author tips.");
    }
    const existing = this.db.authorPayoutSettings.find((x) => x.author_id === me);
    const num = input.bkash_number?.trim() || null;
    if (num !== null && num !== DEMO_BKASH_NUMBER && !isValidBkashNumber(num)) {
      throw new AppError("invalidBkashNumber", "Invalid bKash number.");
    }
    if (num === DEMO_BKASH_NUMBER && existing?.bkash_number !== DEMO_BKASH_NUMBER) {
      throw new AppError("invalidBkashNumber", "Invalid bKash number.");
    }
    if (input.tips_enabled && !num) {
      throw new AppError("bkashNumberRequired", "A payout bKash number is required.");
    }
    const now = new Date().toISOString();
    if (existing) {
      existing.bkash_number = num;
      existing.tips_enabled = input.tips_enabled;
      if (input.tips_enabled && !existing.terms_accepted_at) existing.terms_accepted_at = now;
      existing.updated_at = now;
      this.persist();
      return { configured: true, ...existing };
    }
    const created = {
      author_id: me,
      bkash_number: num,
      tips_enabled: input.tips_enabled,
      terms_accepted_at: input.tips_enabled ? now : null,
      updated_at: now,
    };
    this.db.authorPayoutSettings.push(created);
    this.persist();
    return { configured: true, ...created };
  }

  async getMyAuthorEarningsSummary(): Promise<AuthorEarningsSummary> {
    const me = await this.requireUid();
    const pending = this.db.paymentSubmissions.filter(
      (ps) => ps.kind === "tip" && ps.author_id === me && ps.status === "pending",
    );
    const pendingGross = pending.reduce((sum, ps) => sum + ps.amount_taka, 0);
    const pendingNet = pending.reduce((sum, ps) => sum + computeTipSplit(ps.amount_taka).authorNetTaka, 0);
    const earnings = this.db.authorEarnings.filter((e) => e.author_id === me);
    const payouts = this.db.authorPayouts.filter((p) => p.author_id === me);
    const derived = deriveAuthorBalances(earnings, payouts);
    return {
      configured: true,
      pending_gross_taka: pendingGross,
      pending_net_taka: pendingNet,
      held_taka: derived.heldTaka,
      available_taka: derived.availableTaka,
      total_paid_out_taka: derived.totalPaidOutTaka,
      total_earned_taka: derived.totalNetEarnedTaka,
    };
  }

  async getMyAuthorTipHistory(): Promise<AuthorTipHistoryItem[]> {
    const me = await this.requireUid();
    return this.db.paymentSubmissions
      .filter(
        (ps) =>
          ps.kind === "tip" &&
          ps.author_id === me &&
          (ps.status === "pending" || ps.status === "approved" || ps.status === "reversed"),
      )
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((ps) => {
        const credit = this.db.authorEarnings.find(
          (e) => e.submission_id === ps.id && e.entry_type === "credit",
        );
        return {
          id: ps.id,
          story_id: ps.story_id,
          story_title_snapshot: ps.story_title_snapshot,
          gross_taka: ps.amount_taka,
          author_net_taka: computeTipSplit(ps.amount_taka).authorNetTaka,
          status: ps.status as "pending" | "approved" | "reversed",
          display_name: ps.is_anonymous ? "" : ps.display_name,
          is_anonymous: ps.is_anonymous,
          message: ps.message,
          created_at: ps.created_at,
          reviewed_at: ps.reviewed_at,
          available_at: credit?.available_at ?? null,
        };
      });
  }

  async getMyAuthorPayouts(): Promise<AuthorPayout[]> {
    const me = await this.requireUid();
    return this.db.authorPayouts
      .filter((p) => p.author_id === me)
      .sort((a, b) => b.paid_at.localeCompare(a.paid_at))
      .map((p) => ({ ...p }));
  }

  async adminGetSitePaymentSettings(): Promise<SitePaymentSettings> {
    const me = await this.requireUid();
    this.requireAdmin(me);
    return { configured: true, ...this.db.sitePaymentSettings };
  }

  async adminUpdateSitePaymentSettings(input: {
    bkash_number: string | null;
    payments_enabled: boolean;
    guest_submissions_enabled?: boolean;
  }): Promise<SitePaymentSettings> {
    const me = await this.requireUid();
    this.requireAdmin(me);
    const num = input.bkash_number?.trim() || null;
    const keepingDemoSeed =
      num === DEMO_BKASH_NUMBER && this.db.sitePaymentSettings.bkash_number === DEMO_BKASH_NUMBER;
    if (num !== null && !keepingDemoSeed && !isValidBkashNumber(num)) {
      throw new AppError("invalidBkashNumber", "Invalid bKash number.");
    }
    if (input.payments_enabled && !num) {
      throw new AppError("bkashNumberRequired", "A receiving bKash number is required.");
    }
    if (input.guest_submissions_enabled) {
      throw new AppError(
        "guestSubmissionsDisabled",
        "Guest submissions require server-side Turnstile verification first.",
      );
    }
    this.db.sitePaymentSettings = {
      bkash_number: num,
      payments_enabled: input.payments_enabled,
      guest_submissions_enabled: false,
      updated_at: new Date().toISOString(),
    };
    this.persist();
    return { configured: true, ...this.db.sitePaymentSettings };
  }

  async adminListPaymentSubmissions(
    status?: PaymentSubmissionStatus | null,
  ): Promise<AdminPaymentSubmission[]> {
    const me = await this.requireUid();
    this.requireAdmin(me);
    return this.db.paymentSubmissions
      .filter((ps) => !status || ps.status === status)
      .sort((a, b) => {
        if (a.status === "pending" && b.status !== "pending") return -1;
        if (a.status !== "pending" && b.status === "pending") return 1;
        return b.created_at.localeCompare(a.created_at);
      })
      .map((ps) => {
        const author = ps.author_id ? this.db.profiles.find((p) => p.id === ps.author_id) : undefined;
        const reader = ps.reader_id ? this.db.profiles.find((p) => p.id === ps.reader_id) : undefined;
        return {
          ...ps,
          author_name: author?.display_name ?? null,
          author_username: author?.username ?? null,
          reader_username: reader?.username ?? null,
        };
      });
  }

  async adminApprovePaymentSubmission(
    submissionId: string,
    confirmedAmountTaka: number,
  ): Promise<void> {
    const me = await this.requireUid();
    this.requireAdmin(me);
    const sub = this.db.paymentSubmissions.find((ps) => ps.id === submissionId);
    if (!sub) throw new AppError("notFound", "Submission not found.");
    if (sub.status !== "pending") {
      throw new AppError("invalidPaymentTransition", "Only pending submissions can be approved.");
    }
    if (confirmedAmountTaka !== sub.amount_taka) {
      throw new AppError("paymentAmountMismatch", "Confirmed amount does not match submitted amount.");
    }
    const now = new Date().toISOString();
    sub.status = "approved";
    sub.reviewed_by = me;
    sub.reviewed_at = now;
    let tipNetTaka = 0;
    if (sub.kind === "tip" && sub.author_id) {
      const existsCredit = this.db.authorEarnings.some(
        (e) => e.submission_id === sub.id && e.entry_type === "credit",
      );
      if (existsCredit) {
        throw new AppError("invalidPaymentTransition", "Submission already credited.");
      }
      const split = computeTipSplit(sub.amount_taka);
      tipNetTaka = split.authorNetTaka;
      this.db.authorEarnings.unshift({
        id: uuid(),
        submission_id: sub.id,
        entry_type: "credit",
        reverses_earning_id: null,
        author_id: sub.author_id,
        gross_taka: split.grossTaka,
        fee_taka: split.platformFeeTaka,
        net_taka: split.authorNetTaka,
        available_at: new Date(Date.now() + HOLD_DAYS * 86400_000).toISOString(),
        created_at: now,
      });
    }
    if (sub.reader_id) {
      const approvedData: Record<string, string | number | boolean | null | undefined> = {
        kind: sub.kind,
        amount_taka: sub.amount_taka,
      };
      if (sub.kind === "tip" && sub.author_id) {
        const authorName = this.db.profiles.find((p) => p.id === sub.author_id)?.display_name?.trim();
        if (authorName) approvedData.author_name = authorName;
      }
      this.pushNotification(sub.reader_id, "payment_approved", approvedData, "/settings/profile", null);
    }
    if (sub.kind === "tip" && sub.author_id) {
      const isAnon = Boolean(sub.is_anonymous);
      const readerProfileName = sub.reader_id
        ? this.db.profiles.find((p) => p.id === sub.reader_id)?.display_name?.trim() ?? ""
        : "";
      const readerName = isAnon ? null : sub.display_name.trim() || readerProfileName || null;
      const msg = sub.message.trim();
      const storyTitle = (sub.story_title_snapshot ?? "").trim();
      const tipData: Record<string, string | number | boolean | null | undefined> = {
        amount_taka: sub.amount_taka,
        net_amount_taka: tipNetTaka,
        is_anonymous: isAnon,
      };
      if (readerName) tipData.reader_name = readerName;
      if (msg) tipData.message = msg;
      if (storyTitle) tipData.story_title = storyTitle;
      this.pushNotification(sub.author_id, "tip_received", tipData, "/settings/profile", null);
    }
    this.persist();
  }

  async adminRejectPaymentSubmission(submissionId: string, reason: string): Promise<void> {
    const me = await this.requireUid();
    this.requireAdmin(me);
    const trimmed = reason.trim();
    if (!trimmed) throw new AppError("rejectReasonRequired", "Rejection reason is required.");
    if (trimmed.length > REJECT_REASON_MAX) throw new AppError("invalidInput", "Reason too long.");
    const sub = this.db.paymentSubmissions.find((ps) => ps.id === submissionId);
    if (!sub) throw new AppError("notFound", "Submission not found.");
    if (sub.status !== "pending") {
      throw new AppError("invalidPaymentTransition", "Only pending submissions can be rejected.");
    }
    sub.status = "rejected";
    sub.reviewed_by = me;
    sub.reviewed_at = new Date().toISOString();
    sub.reject_reason = trimmed;
    if (sub.reader_id) {
      const rejectData: Record<string, string | number | boolean | null | undefined> = {
        kind: sub.kind,
        amount_taka: sub.amount_taka,
      };
      if (trimmed) rejectData.reason = trimmed;
      this.pushNotification(sub.reader_id, "payment_rejected", rejectData, "/settings/profile", null);
    }
    this.persist();
  }

  async adminReversePaymentSubmission(submissionId: string, reason = ""): Promise<void> {
    const me = await this.requireUid();
    this.requireAdmin(me);
    const sub = this.db.paymentSubmissions.find((ps) => ps.id === submissionId);
    if (!sub) throw new AppError("notFound", "Submission not found.");
    if (sub.status !== "approved") {
      throw new AppError("invalidPaymentTransition", "Only approved submissions can be reversed.");
    }
    const trimmed = reason.trim();
    if (trimmed.length > REJECT_REASON_MAX) throw new AppError("invalidInput", "Reason too long.");
    let reversedNetTaka = 0;
    if (sub.kind === "tip" && sub.author_id) {
      const credit = this.db.authorEarnings.find(
        (e) => e.submission_id === sub.id && e.entry_type === "credit",
      );
      if (!credit) throw new AppError("notFound", "Original credit entry not found.");
      const alreadyReversed = this.db.authorEarnings.some(
        (e) => e.reverses_earning_id === credit.id,
      );
      if (alreadyReversed) {
        throw new AppError("invalidPaymentTransition", "Tip already reversed.");
      }
      const nowMs = Date.now();
      if (new Date(credit.available_at).getTime() <= nowMs) {
        const balances = deriveAuthorBalances(
          this.db.authorEarnings.filter((e) => e.author_id === sub.author_id),
          this.db.authorPayouts.filter((p) => p.author_id === sub.author_id),
          nowMs,
        );
        if (balances.availableTaka - credit.net_taka < 0) {
          throw new AppError(
            "reversalWouldOverdraw",
            "Reversing this available tip would make the author's available balance negative.",
          );
        }
      }
      reversedNetTaka = credit.net_taka;
      this.db.authorEarnings.unshift({
        id: uuid(),
        submission_id: sub.id,
        entry_type: "reversal",
        reverses_earning_id: credit.id,
        author_id: sub.author_id,
        gross_taka: -credit.gross_taka,
        fee_taka: -credit.fee_taka,
        net_taka: -credit.net_taka,
        available_at: credit.available_at,
        created_at: new Date(nowMs).toISOString(),
      });
    }
    sub.status = "reversed";
    sub.reviewed_by = me;
    sub.reviewed_at = new Date().toISOString();
    if (trimmed) sub.reject_reason = trimmed;
    if (sub.reader_id) {
      const reverseData: Record<string, string | number | boolean | null | undefined> = {
        kind: sub.kind,
        amount_taka: sub.amount_taka,
      };
      if (trimmed) reverseData.reason = trimmed;
      this.pushNotification(sub.reader_id, "payment_reversed", reverseData, "/settings/profile", null);
    }
    if (sub.kind === "tip" && sub.author_id) {
      const tipRevData: Record<string, string | number | boolean | null | undefined> = {
        amount_taka: sub.amount_taka,
        net_amount_taka: reversedNetTaka,
      };
      if (trimmed) tipRevData.reason = trimmed;
      this.pushNotification(sub.author_id, "tip_reversed", tipRevData, "/settings/profile", null);
    }
    this.persist();
  }

  async adminRecordAuthorPayout(input: {
    author_id: string;
    amount_taka: number;
    payout_trx_id: string;
    paid_at?: string;
    note?: string;
  }): Promise<AuthorPayout> {
    const me = await this.requireUid();
    this.requireAdmin(me);
    if (
      typeof input.amount_taka !== "number" ||
      !Number.isInteger(input.amount_taka) ||
      input.amount_taka < MIN_PAYOUT_TAKA
    ) {
      throw new AppError("payoutBelowMinimum", "Minimum payout is 500 taka.");
    }
    const trx = normalizeTrxId(input.payout_trx_id ?? "");
    if (!isValidTrxId(trx)) {
      throw new AppError("invalidTrxId", "Invalid payout TrxID.");
    }
    const note = (input.note ?? "").trim();
    if (note.length > PAYOUT_NOTE_MAX) throw new AppError("invalidInput", "Note too long.");
    const balances = deriveAuthorBalances(
      this.db.authorEarnings.filter((e) => e.author_id === input.author_id),
      this.db.authorPayouts.filter((p) => p.author_id === input.author_id),
    );
    if (input.amount_taka > balances.availableTaka) {
      throw new AppError("payoutExceedsAvailable", "Payout exceeds available balance.");
    }
    if (this.db.authorPayouts.some((p) => p.payout_trx_id === trx)) {
      throw new AppError("duplicatePayoutTrxId", "This payout TrxID has already been recorded.");
    }
    const now = new Date().toISOString();
    const row: AuthorPayout = {
      id: uuid(),
      author_id: input.author_id,
      amount_taka: input.amount_taka,
      payout_trx_id: trx,
      paid_by: me,
      paid_at: input.paid_at ?? now,
      note,
      created_at: now,
    };
    this.db.authorPayouts.unshift(row);
    if (row.author_id) {
      this.pushNotification(
        row.author_id,
        "payout_recorded",
        { amount_taka: row.amount_taka },
        "/settings/profile",
        null,
      );
    }
    this.persist();
    return { ...row };
  }

  async adminListAuthorBalances(): Promise<AdminAuthorBalance[]> {
    const me = await this.requireUid();
    this.requireAdmin(me);
    const ids = new Set<string>();
    for (const s of this.db.authorPayoutSettings) ids.add(s.author_id);
    for (const e of this.db.authorEarnings) ids.add(e.author_id);
    for (const p of this.db.authorPayouts) ids.add(p.author_id);
    for (const ps of this.db.paymentSubmissions) {
      if (ps.author_id) ids.add(ps.author_id);
    }
    const out: AdminAuthorBalance[] = [];
    for (const id of ids) {
      const profile = this.db.profiles.find((p) => p.id === id);
      if (!profile) continue;
      const aps = this.db.authorPayoutSettings.find((x) => x.author_id === id);
      const balances = deriveAuthorBalances(
        this.db.authorEarnings.filter((e) => e.author_id === id),
        this.db.authorPayouts.filter((p) => p.author_id === id),
      );
      const pendingNet = this.db.paymentSubmissions
        .filter((ps) => ps.kind === "tip" && ps.author_id === id && ps.status === "pending")
        .reduce((sum, ps) => sum + computeTipSplit(ps.amount_taka).authorNetTaka, 0);
      out.push({
        author_id: id,
        username: profile.username,
        display_name: profile.display_name,
        tips_enabled: Boolean(aps?.tips_enabled),
        bkash_number: aps?.bkash_number ?? null,
        available_taka: balances.availableTaka,
        held_taka: balances.heldTaka,
        total_paid_out_taka: balances.totalPaidOutTaka,
        pending_net_taka: pendingNet,
      });
    }
    return out.sort(
      (a, b) => b.available_taka - a.available_taka || a.username.localeCompare(b.username),
    );
  }

  async adminListAuthorEarnings(): Promise<AuthorEarningEntry[]> {
    const me = await this.requireUid();
    this.requireAdmin(me);
    return this.db.authorEarnings
      .slice()
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((e) => ({
        ...e,
        author_username: this.db.profiles.find((p) => p.id === e.author_id)?.username,
      }));
  }

  async adminListAuthorPayouts(): Promise<AuthorPayout[]> {
    const me = await this.requireUid();
    this.requireAdmin(me);
    return this.db.authorPayouts
      .slice()
      .sort((a, b) => b.paid_at.localeCompare(a.paid_at))
      .map((p) => ({
        ...p,
        author_username: this.db.profiles.find((pr) => pr.id === p.author_id)?.username,
      }));
  }
}

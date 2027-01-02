/**
 * DataProvider: the single seam between UI and backend.
 * Two implementations: Supabase (real) and Demo (localStorage, for
 * trying the app without credentials). The UI never touches either directly.
 */
import type {
  AdminMetrics,
  AdminAuthorBalance,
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
  AuthUser,
  Chapter,
  ChapterListItem,
  Comment,
  CuratedShelf,
  Keepsake,
  KeepsakeBgStyle,
  KeepsakeLicence,
  KeepsakeTemplate,
  ModerationEvent,
  NotificationPrefs,
  OriginType,
  PaymentSubmissionInput,
  PaymentSubmissionReceipt,
  PaymentSubmissionStatus,
  Profile,
  PublicChapterMetadata,
  PublicKeepsake,
  PublicPaymentSettings,
  ReaderContribution,
  ReadingDayActivity,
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
  StoryLanguage,
  StoryStatus,
  TiptapDoc,
  UserBadgeId,
  WriterLeaderboardEntry,
} from "./types";

export interface StoryFilters {
  language?: StoryLanguage;
  genre?: string;
  /** Phase 2 v3: stories carrying ANY of these sub-category ids, whatever
   *  their major (multi-tag filtering; tap again to unselect). */
  subcategories?: string[];
  /** Phase 2: narrow the default ongoing+complete set to one status. */
  status?: "ongoing" | "complete";
  /** Phase 2: reading-time band from word count (see utils). */
  time?: "under15" | "15to45" | "over45";
  /** Filter to verified public-domain stories (Discover Classics shelf). */
  pdVerified?: boolean;
  /** Phase 2 v4: published within 30 days — the same window as the
   *  panel's "+N new" count. Powers the New arrivals View-all link. */
  newOnly?: boolean;
  tag?: string;
  q?: string;
  authorId?: string;
  /** Classic-author pages: stories whose original_author is any of
   *  these exact values (see lib/classic-authors.ts). */
  originalAuthors?: string[];
  /** default: published only (ongoing+complete) */
  includeDrafts?: boolean;
  sort?: "newest" | "popular" | "most_viewed" | "featured";
  limit?: number;
  offset?: number;
}

export interface StoryInput {
  title: string;
  slug?: string;
  summary: string;
  language: StoryLanguage;
  genre: string;
  tags: string[];
  /** Phase 1 taxonomy: fixed-vocabulary ids, any group, several per story. */
  subcategories?: string[];
  content_notice?: string;
  /** V4-28: defaults to "original" on create when omitted. */
  origin_type?: OriginType;
  original_author?: string | null;
  original_title?: string | null;
  translator_name?: string | null;
  adapter_name?: string | null;
  edition_source?: string | null;
  publication_details?: string | null;
}

export interface ChapterInput {
  title: string;
  slug?: string;
  body: TiptapDoc;
}

/** V4-17 write throttles (per user, trailing hour). Enforced server-side
 * by triggers (migration 20261021100000) and mirrored by the demo provider. */
export const WRITE_THROTTLE = { commentsPerHour: 30, reportsPerHour: 10 } as const;

/** V4-27a keepsakes: K1 excerpt cap + template set (spike: 1,000 chars). */
export const KEEPSAKE_EXCERPT_MAX = 1000;
export const KEEPSAKE_TEMPLATES: KeepsakeTemplate[] = [
  "classic-paper",
  "midnight",
  "quiet-garden",
  "old-letters",
  "modern-ink",
  "neer",
  "ink-wash",
  "botanical-deep",
  "maroon-atelier",
  "starlit-night",
];

export interface DataProvider {
  readonly kind: "supabase" | "demo";

  // ------------------------------------------------------------- auth
  getSession(): Promise<Session | null>;
  onAuthChange(cb: (session: Session | null) => void): () => void;
  signUp(input: {
    email: string;
    password: string;
    username: string;
    displayName: string;
    captchaToken?: string;
    followOfficial?: boolean;
  }): Promise<{ needsEmailConfirmation: boolean }>;
  signIn(email: string, password: string, captchaToken?: string): Promise<void>;
  /** Resend signup verification email (Supabase auth.resend({ type: 'signup', email })). */
  resendSignupConfirmation(email: string, captchaToken?: string): Promise<void>;
  /** Start Google OAuth sign-in redirecting back to origin + sanitized nextPath. */
  signInWithGoogle(nextPath?: string): Promise<void>;
  /** Exchange a Google Identity Services ID token + raw nonce for a Supabase session. */
  signInWithGoogleIdToken(token: string, nonce: string, captchaToken?: string): Promise<void>;
  signOut(): Promise<void>;
  /** Create the caller's profile row if it is missing (self-heal after signup). */
  ensureOwnProfile(): Promise<void>;
  resetPassword(email: string, captchaToken?: string): Promise<void>;
  updatePassword(newPassword: string): Promise<void>;
  /**
   * Rename the signed-in user (V4-07). Enforces the signup format rules, a
   * 30-day cooldown, uniqueness, and the old handle's reservation window;
   * failures surface as AppError codes usernameInvalid / usernameSame /
   * usernameCooldown / usernameTaken / usernameReserved.
   */
  changeUsername(newUsername: string): Promise<void>;
  /** Permanently delete the signed-in user's account and all their data. */
  deleteAccount(): Promise<void>;
  /**
   * If `username` is a recently-released handle inside its reservation
   * window, return the owner's current username (following rename chains);
   * otherwise null.
   */
  resolveUsername(username: string): Promise<string | null>;
  /**
   * If the author previously had a story at `oldSlug`, return that story's
   * current slug; otherwise null. Callers check the live story first and
   * only consult redirects on a miss, so a re-used slug resolves to the
   * live story, never to a stale redirect.
   */
  resolveStorySlug(authorId: string, oldSlug: string): Promise<string | null>;

  // ---------------------------------------------------------- profiles
  getProfile(id: string): Promise<Profile | null>;
  getProfileByUsername(username: string): Promise<Profile | null>;
  /** Public: authors whose username or display name contains the term (suggestions). */
  searchAuthors(term: string): Promise<Profile[]>;
  updateProfile(
    id: string,
    patch: Partial<Pick<Profile, "display_name" | "bio" | "locale" | "avatar_path">>
  ): Promise<Profile>;
  /** Owner-only notification preferences (separate RLS-protected table). */
  getNotificationPrefs(): Promise<Required<NotificationPrefs>>;
  updateNotificationPrefs(patch: Partial<NotificationPrefs>): Promise<void>;

  // ----------------------------------------------------------- stories
  listStories(filters: StoryFilters): Promise<{ stories: Story[]; total: number }>;
  /** Public featured stories only (`featured_position IS NOT NULL`) in position order, capped at limit (no non-featured backfill). */
  listFeaturedStories(limit: number): Promise<Story[]>;
  /** Public: first published story of each newest eligible author (excludes seed 'golponeer' and classics), newest debut first. */
  listNewWriterStories(limit?: number): Promise<Story[]>;
  /** Public: trailing 14-day momentum stories from existing signals only; excludes featured stories by default. */
  listRisingStories(opts?: { limit?: number; excludeFeatured?: boolean }): Promise<Story[]>;
  /** Public: full-catalogue Start Here eligible pool (complete, cover, 3-13 min) with no newest-100 cap. */
  listStartHereStories(): Promise<Story[]>;
  /** Admin only: every featured story in position order, any status. */
  listAllFeatured(): Promise<Story[]>;
  /** Moderator only (DB trigger blocks anyone else): set position or null to unfeature. */
  setFeaturedPosition(id: string, position: number | null): Promise<void>;
  /** Public: curated shelves in position order, each with its public stories in item order. */
  listCuratedShelves(): Promise<CuratedShelf[]>;
  /** Public: one shelf by its URL slug, or null. */
  getShelfBySlug(slug: string): Promise<CuratedShelf | null>;
  /** Moderator only (RLS gates writes): create a shelf; position is appended, slug derived from the name. */
  createShelf(name: string, layout: ShelfLayout, tagline?: string | null, accent?: string): Promise<CuratedShelf>;
  /** Moderator only: rename, retagline, relayout, or reposition a shelf (slug never changes). */
  updateShelf(id: string, patch: { name?: string; tagline?: string | null; layout?: ShelfLayout; position?: number; accent?: string }): Promise<void>;
  /** Moderator only: delete a shelf (items cascade) and renumber the rest. */
  deleteShelf(id: string): Promise<void>;
  /** Moderator only: append a story to a shelf (ignored when already present). */
  addShelfItem(shelfId: string, storyId: string): Promise<void>;
  /** Moderator only: remove a story from a shelf. */
  removeShelfItem(shelfId: string, storyId: string): Promise<void>;
  /** Moderator only: set an item's position (swap/renumber handled by the caller). */
  setShelfItemPosition(shelfId: string, storyId: string, position: number): Promise<void>;
  getStory(id: string): Promise<Story | null>;
  /** Public lookup by author username + slug. Returns null for drafts unless owner. */
  getStoryBySlug(authorUsername: string, slug: string): Promise<Story | null>;
  createStory(input: StoryInput): Promise<Story>;
  updateStory(id: string, patch: Partial<StoryInput & { status: StoryStatus; cover_path: string | null }>): Promise<Story>;
  deleteStory(id: string): Promise<boolean>;
  listGenres(): Promise<string[]>;
  /** Phase 2: sub-category ids carried by at least one public story. */
  listSubcategoriesInUse(): Promise<string[]>;

  // ---------------------------------------------------------- chapters
  /** publishedOnly=false is owner-only (dashboard, editor). Lists are light
   *  (V4-04): metadata only, never chapter bodies. */
  listChapters(storyId: string, opts?: { publishedOnly?: boolean }): Promise<ChapterListItem[]>;
  /** Batched public-only chapter metadata check for offline library freshness (chunked by 50). */
  getPublicChaptersMetadata(ids: string[]): Promise<PublicChapterMetadata[]>;
  getChapterBySlug(storyId: string, slug: string, opts?: { publishedOnly?: boolean }): Promise<Chapter | null>;
  getChapter(id: string): Promise<Chapter | null>;
  createChapter(storyId: string, input: ChapterInput): Promise<Chapter>;
  updateChapter(id: string, patch: Partial<ChapterInput & { status: Chapter["status"] }>): Promise<Chapter>;
  /** V4-20: swap a chapter's position with its neighbour (author only);
   * moving past either end is a no-op. */
  moveChapter(id: string, direction: "up" | "down"): Promise<Chapter>;
  deleteChapter(id: string): Promise<void>;

  // ------------------------------------------------------------ social
  isFollowing(authorId: string): Promise<boolean>;
  toggleFollow(authorId: string): Promise<boolean>;
  getFollowerCount(authorId: string): Promise<number>;
  getFollowingCount(userId: string): Promise<number>;
  getFollowing(userId: string): Promise<Profile[]>;

  hasLiked(storyId: string): Promise<boolean>;
  toggleLike(storyId: string): Promise<boolean>;
  getLikeCount(storyId: string): Promise<number>;

  isInReadingList(storyId: string): Promise<boolean>;
  toggleReadingList(storyId: string): Promise<boolean>;
  getReadingList(): Promise<Story[]>;

  /** Per-reader story finished mark (Library "Finished" shelf): manual
   *  via the story button, or automatic when every published chapter is
   *  finished (is_auto rows, maintained by setChapterFinished). */
  isFinished(storyId: string): Promise<boolean>;
  toggleFinished(storyId: string): Promise<boolean>;
  getFinishedStories(): Promise<Story[]>;

  /** Per-chapter finished marks: automatic when the reader scrolls to a
   *  chapter's end, toggleable by hand in the story Contents list.
   *  setChapterFinished re-syncs the story mark after every change. */
  getFinishedChapterIds(storyId: string): Promise<string[]>;
  setChapterFinished(storyId: string, chapterId: string, finished: boolean): Promise<boolean>;
  /** Delete a stale auto story mark (auto row exists but not every
   *  published chapter is finished). Never inserts, so a manual story
   *  unmark is never undone by healing. */
  healAutoFinished(storyId: string): Promise<void>;

  getProgress(storyId: string): Promise<ReadingProgress | null>;
  saveProgress(storyId: string, chapterId: string | null, position: ReadingPosition): Promise<void>;
  removeProgress(storyId: string): Promise<void>;
  getInProgressStories(): Promise<{ story: Story; progress: ReadingProgress }[]>;

  /**
   * Record a story view: at most once per viewer per story per day.
   * Signed-in viewers use their account id; signed-out viewers pass the
   * anonymous id from getAnonViewerId() (never sent when signed in — the
   * server ignores it for signed-in callers). Authors never count their
   * own stories, and drafts/hidden/unpublished stories never count.
   * Returns true when the view was counted.
   */
  recordStoryView(storyId: string, anonId?: string): Promise<boolean>;

  /**
   * Record a chapter view: at most once per viewer per chapter per day.
   * Same viewer rules as recordStoryView; the chapter must be published
   * and its story public. Returns true when the view was counted.
   */
  recordChapterView(chapterId: string, anonId?: string): Promise<boolean>;

  /**
   * Record active reading seconds for a chapter (Phase 2 dwell).
   * Same viewer rules and gates as recordChapterView; seconds are
   * clamped per call (60) and capped per chapter per viewer per day
   * (ceil of 1.5x expected reading time). Dwell implies a view row
   * but never bumps view_count. Returns true when seconds increased
   * the stored total.
   */
  recordChapterDwell(chapterId: string, seconds: number, anonId?: string): Promise<boolean>;

  // ---------------------------------------------------------- comments
  listComments(chapterId: string): Promise<Comment[]>;
  listStoryComments(storyId: string): Promise<Comment[]>;
  createComment(chapterId: string, body: string, parentId?: string | null): Promise<Comment>;
  createStoryComment(storyId: string, body: string, parentId?: string | null): Promise<Comment>;
  /** V4-15: author-only edit; server-side RLS enforces owner + visible. */
  updateComment(id: string, body: string): Promise<Comment>;
  deleteComment(id: string): Promise<void>;
  /** Pack B1: toggle current user's like on a visible comment (own comments allowed). */
  toggleCommentLike(commentId: string): Promise<{ liked: boolean; count: number }>;
  /** Pack B1: story author only — toggle author love on a visible comment. */
  toggleCommentAuthorLove(commentId: string): Promise<boolean>;
  /** Pack D2: story author only — hide a visible comment on their own story. */
  authorHideComment(commentId: string): Promise<void>;

  // --------------------------------------------------------- keepsakes (V4-27a)
  createKeepsake(input: {
    /** NULL for standalone maker keepsakes (no source story). */
    storyId: string | null;
    chapterId?: string | null;
    excerpt: string;
    template?: KeepsakeTemplate;
    bgStyle?: KeepsakeBgStyle;
    echo?: string | null;
    /** Maker title for a story-less save; blank stores empty (no title shown). */
    makerTitle?: string | null;
  }): Promise<Keepsake>;
  listMyKeepsakes(): Promise<Keepsake[]>;
  getKeepsake(id: string): Promise<Keepsake | null>;
  updateKeepsake(
    id: string,
    patch: Partial<Pick<Keepsake, "excerpt" | "template" | "bg_style" | "echo" | "echo_public">>
  ): Promise<Keepsake>;
  deleteKeepsake(id: string): Promise<void>;
  /** Server-side publish (K2 matrix); throws keepsakeNotEligible etc. */
  publishKeepsake(id: string): Promise<Keepsake>;
  unpublishKeepsake(id: string): Promise<Keepsake>;
  /** Public page read (projection only — never the base table). */
  getPublicKeepsake(slug: string): Promise<PublicKeepsake | null>;
  /** Restricted public projection only — never the base table. */
  listPublicKeepsakes(limit?: number): Promise<PublicKeepsake[]>;
  listPublicKeepsakesByKeeper(keeperId: string, limit?: number): Promise<PublicKeepsake[]>;
  listPublicKeepsakesByStory(authorUsername: string, storySlug: string, limit?: number): Promise<PublicKeepsake[]>;
  /** Pack C2: toggle current user's like on a public keepsake (own allowed; private refused). */
  toggleKeepsakeLike(keepsakeId: string): Promise<{ liked: boolean; count: number }>;
  /** Per-story Sharing Licence (originals only, author-only actions). */
  getKeepsakeLicence(storyId: string): Promise<KeepsakeLicence>;
  acceptKeepsakeLicence(storyId: string): Promise<KeepsakeLicence>;
  withdrawKeepsakeLicence(storyId: string): Promise<KeepsakeLicence>;
  /** Moderator takedown path for reported public Keepsakes. */
  restrictKeepsake(id: string): Promise<Keepsake>;
  restoreKeepsake(id: string): Promise<Keepsake>;
  // ----------------------------------------------------------- reports
  createReport(targetType: ReportTarget, targetId: string, reason: string, details: string): Promise<Report>;
  listReports(status?: ReportStatus): Promise<Report[]>;
  updateReport(id: string, status: ReportStatus): Promise<Report>;

  // -------------------------------------------------------- moderation
  /** Moderator-only: platform health numbers from existing tables (V4-12). */
  getAdminMetrics(): Promise<AdminMetrics>;
  listModerationEvents(targetType?: ReportTarget, targetId?: string): Promise<ModerationEvent[]>;
  logModerationEvent(action: string, targetType: ReportTarget, targetId: string, details: Record<string, unknown>): Promise<ModerationEvent>;
  moderateStory(id: string, status: "hidden" | "ongoing" | "complete"): Promise<boolean>;
  retryPublicThumbCleanup(id: string): Promise<boolean>;
  moderateChapter(id: string, status: "hidden" | "published"): Promise<void>;
  moderateComment(id: string, status: "hidden" | "removed" | "visible"): Promise<void>;
  /** Restore hidden content to its pre-hide visibility; audited + notifies author. */
  restoreStory(id: string): Promise<void>;
  restoreChapter(id: string): Promise<void>;
  restoreComment(id: string): Promise<void>;

  // ------------------------------------------------------------ appeals
  /** Writer contests hidden own content. One pending appeal per target. */
  createAppeal(targetType: AppealTarget, targetId: string, reason: string): Promise<Appeal>;
  /** Writer's own appeals. */
  listMyAppeals(): Promise<Appeal[]>;
  /** Moderator-only: every appeal, optionally filtered by status. */
  listAppeals(status?: AppealStatus): Promise<Appeal[]>;
  /**
   * Moderator-only decision. Approving does NOT restore content by itself —
   * restoring stays a separate audited action. Records appeal_decision event
   * and notifies the writer.
   */
  decideAppeal(id: string, decision: "approved" | "declined", note: string): Promise<Appeal>;

  // ------------------------------------------------------ notifications
  listNotifications(opts?: { unreadOnly?: boolean; limit?: number }): Promise<AppNotification[]>;
  getUnreadNotificationCount(): Promise<number>;
  markNotificationRead(id: string, read?: boolean): Promise<void>;
  markAllNotificationsRead(): Promise<void>;
  /** Moderator/admin only: send a free-text in-app message to one user by username. */
  sendAdminMessage(username: string, title: string, body: string, link?: string | null): Promise<void>;
  /** Sender's own sent admin messages (newest first). */
  listSentMessages(opts?: { limit?: number }): Promise<SentMessage[]>;
  /** Pack D2: generate this ISO week's writer encouragement digest if activity > 0 and not yet sent. */
  ensureWriterWeeklyDigest(): Promise<boolean>;
  /** Pack D2: caller's own reading days (YYYY-MM-DD, UTC) in the trailing 7 days. */
  getMyReadingDaysThisWeek(): Promise<string[]>;
  /** Caller's own per-day story/chapter reading log and dwell minutes (trailing `days`, max 60). */
  getMyReadingActivity(days?: number): Promise<ReadingDayActivity[]>;

  // ----------------------------------------------------------- anthologies
  listAnthologies(): Promise<Anthology[]>;
  getAnthologyBySlug(slug: string): Promise<Anthology | null>;
  createAnthology(input: AnthologyInput): Promise<Anthology>;
  updateAnthology(
    id: string,
    patch: Partial<AnthologyInput & { status: AnthologyStatus }>
  ): Promise<Anthology>;
  deleteAnthology(id: string): Promise<void>;
  listAnthologySubmissions(anthologyId: string): Promise<AnthologySubmission[]>;
  submitToAnthology(anthologyId: string, storyId: string, note?: string): Promise<AnthologySubmission>;
  withdrawAnthologySubmission(submissionId: string): Promise<void>;
  setAnthologyWinner(submissionId: string, isWinner: boolean, rank?: number | null): Promise<void>;
  /** Public batched lookup of distinct winning anthology counts per author. */
  getAnthologyWinCounts(userIds: string[]): Promise<Record<string, number>>;
  /** Public ranked leaderboard of active original writers. */
  listWriterLeaderboard(limit?: number): Promise<WriterLeaderboardEntry[]>;

  // ----------------------------------------------------------- badges
  /** Public batched lookup of earned user badges (priority-sorted). */
  getUserBadges(userIds: string[]): Promise<Record<string, UserBadgeId[]>>;

  // ------------------------------------------------ payments (tips + support)
  /** Public safe read: returns bkash_number = null whenever payments_enabled = false. */
  getPublicPaymentSettings(): Promise<PublicPaymentSettings>;
  /** Public safe check: never returns the author's payout bKash number. */
  checkAuthorTipEligibility(authorId: string): Promise<{ author_id: string; eligible: boolean }>;
  /** Submit a tip or Support GolpoNeer payment reference for manual verification. */
  submitPaymentSubmission(input: PaymentSubmissionInput): Promise<PaymentSubmissionReceipt>;
  /** Signed-in reader's own contributions. */
  getMyContributions(): Promise<ReaderContribution[]>;
  /** Author's own private payout settings (owner/admin only). */
  getMyPayoutSettings(): Promise<AuthorPayoutSettings | null>;
  /** Update signed-in author's payout bKash number and opt-in toggle. */
  updateMyPayoutSettings(input: { tips_enabled: boolean; bkash_number: string | null }): Promise<AuthorPayoutSettings>;
  /** Author's own derived earnings summary (pending not counted yet). */
  getMyAuthorEarningsSummary(): Promise<AuthorEarningsSummary>;
  /** Author's own tip history (pending/approved/reversed only; never trx_id, last4, or rejected rows). */
  getMyAuthorTipHistory(): Promise<AuthorTipHistoryItem[]>;
  /** Author's own payout history. */
  getMyAuthorPayouts(): Promise<AuthorPayout[]>;
  /** Admin only: read full site payment settings (including disabled receiving number). */
  adminGetSitePaymentSettings(): Promise<SitePaymentSettings>;
  /** Admin only: update site receiving bKash number, enabled toggle, and guest submission toggle. */
  adminUpdateSitePaymentSettings(input: {
    bkash_number: string | null;
    payments_enabled: boolean;
    guest_submissions_enabled?: boolean;
  }): Promise<SitePaymentSettings>;
  /** Admin only: list payment submissions for review. */
  adminListPaymentSubmissions(status?: PaymentSubmissionStatus | null): Promise<AdminPaymentSubmission[]>;
  /** Admin only: approve pending submission after verifying exact amount received. */
  adminApprovePaymentSubmission(submissionId: string, confirmedAmountTaka: number): Promise<void>;
  /** Admin only: reject pending submission with reason. */
  adminRejectPaymentSubmission(submissionId: string, reason: string): Promise<void>;
  /** Admin only: reverse an approved submission (writes negative ledger entry). */
  adminReversePaymentSubmission(submissionId: string, reason?: string): Promise<void>;
  /** Admin only: record an author payout (>= 500 and <= available balance). */
  adminRecordAuthorPayout(input: {
    author_id: string;
    amount_taka: number;
    payout_trx_id: string;
    paid_at?: string;
    note?: string;
  }): Promise<AuthorPayout>;
  /** Admin only: list author balances with admin-only payout bKash numbers. */
  adminListAuthorBalances(): Promise<AdminAuthorBalance[]>;
  /** Admin only: list immutable earnings ledger entries (for CSV export). */
  adminListAuthorEarnings(): Promise<AuthorEarningEntry[]>;
  /** Admin only: list author payout records (for CSV export). */
  adminListAuthorPayouts(): Promise<AuthorPayout[]>;

  // ----------------------------------------------------------- storage
  uploadCover(file: File): Promise<string>;
  /** V4-22: upload a profile picture (<= 1 MB JPG/PNG/WebP); returns its storage path. */
  uploadAvatar(file: File): Promise<string>;
  /** Public URL for an avatar path (sync: the avatars bucket is public). */
  avatarUrl(path: string | null): string | null;
  /** Public-facing cover URL (signed, long-lived; respects RLS at generation). */
  coverUrl(path: string | null): Promise<string | null>;
  /** Signed URL for the owner's own cover (works for drafts too). */
  coverSignedUrl(path: string | null): Promise<string | null>;
  /** Card-size thumbnail URL for a cover path (`thumb-` derivation); null when no thumbnail exists. */
  coverThumbUrl(path: string | null): Promise<string | null>;
  /** Scale Phase 2: public CDN URL for a cover's thumbnail in the
   * `cover-thumbs` bucket (sync: public buckets need no signing).
   * Only meaningful for public stories — drafts/hidden stories must
   * keep using the signed `coverThumbUrl`. Null when no thumb path. */
  coverThumbPublicUrl(path: string | null): string | null;
  /** Perf: card-size (440px) signed thumbnail URL for a cover path
   * (`thumb-sm-` derivation); null when no small thumbnail exists. */
  coverThumbSmallUrl(path: string | null): Promise<string | null>;
  /** Perf: card-size (440px) public CDN URL for a cover's small
   * thumbnail (sync). Only meaningful for public stories. */
  coverThumbSmallPublicUrl(path: string | null): string | null;
  /**
   * Phase 1B: drop cached (memory + persisted) cover URLs for a path
   * and its thumbnail, forcing a fresh sign on next use. Used when a
   * persisted URL fails to load (expired or invalid signature).
   */
  invalidateCoverUrl(path: string | null): Promise<void>;
  /**
   * Phase 1A backfill: create the story's thumbnail from its original
   * cover. Owner-session only; refuses anyone else before any network
   * use. "already" = done before, "failed" = failed (retryable after 7 days).
   * Scale Phase 2: `status` selects the destination — public stories
   * (ongoing/complete) write to the public `cover-thumbs` bucket, drafts
   * keep the private bucket. `moderator` lets a moderator backfill a
   * public story (Day-1 migration); the DB policy enforces both rules
   * regardless of what the caller claims. `force` bypasses the done /
   * failed sets (used when a public URL 404s, e.g. after hide→restore).
   */
  ensureCoverThumbnail(story: {
    id: string;
    author_id: string;
    cover_path: string | null;
    status?: StoryStatus;
  }, opts?: { force?: boolean; moderator?: boolean }): Promise<"created" | "already" | "refused" | "failed">;
  /**
   * Perf: card-size (440px) backfill — mirrors ensureCoverThumbnail
   * with its own done/failed sets, so a cover already done for 640px
   * still generates its small thumbnail (Argon checklist). Same
   * guards: owner, or moderator for public stories; same bucket
   * selection by status; same force semantics.
   */
  ensureCoverThumbnailSmall(story: {
    id: string;
    author_id: string;
    cover_path: string | null;
    status?: StoryStatus;
  }, opts?: { force?: boolean; moderator?: boolean }): Promise<"created" | "already" | "refused" | "failed">;
  /** Perf: extra-small card-size (320px) signed thumbnail URL for a
   * cover path (`thumb-xs-` derivation); null when no xs thumbnail
   * exists. */
  coverThumbXsUrl(path: string | null): Promise<string | null>;
  /** Perf: extra-small card-size (320px) public CDN URL for a cover's
   * xs thumbnail (sync). Only meaningful for public stories. */
  coverThumbXsPublicUrl(path: string | null): string | null;
  /**
   * Perf: extra-small card-size (320px) backfill — mirrors
   * ensureCoverThumbnailSmall with its own done/failed sets, so a
   * cover already done for 440px still generates its xs thumbnail
   * (Argon checklist). Same guards: owner, or moderator for public
   * stories; same bucket selection by status; same force semantics.
   * Public uploads use cacheControl "31536000" (1 year).
   */
  ensureCoverThumbnailXs(story: {
    id: string;
    author_id: string;
    cover_path: string | null;
    status?: StoryStatus;
  }, opts?: { force?: boolean; moderator?: boolean }): Promise<"created" | "already" | "refused" | "failed">;

  // -------------------------------------------------------- moderation ux
  /** Human label + deep link + current status for a report/appeal target (moderators only). */
  resolveReportTarget(
    targetType: ReportTarget,
    targetId: string
  ): Promise<{ label: string; url: string | null; status: string | null } | null>;
}

/** Fill absent preference keys with their defaults (enabled). */
export function resolveNotificationPrefs(prefs: NotificationPrefs | null | undefined): Required<NotificationPrefs> {
  const p = prefs ?? {};
  return {
    new_chapter: p.new_chapter !== false,
    report_updates: p.report_updates !== false,
    moderation_updates: p.moderation_updates !== false,
    moderator_alerts: p.moderator_alerts !== false,
  };
}

export interface AuthUserWithProfile {
  user: AuthUser;
  profile: Profile | null;
}

/** Resolve the current user to an AuthUser (id + email). */
export async function currentUserId(dp: DataProvider): Promise<string | null> {
  const s = await dp.getSession();
  return s?.user.id ?? null;
}

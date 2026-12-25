/** Domain types shared by both data providers (Supabase + local demo). */

export type Locale = "bn" | "en";
export type StoryLanguage = "bn" | "en";
export type StoryStatus = "draft" | "ongoing" | "complete" | "hidden";
export type ChapterStatus = "draft" | "published" | "unpublished" | "hidden";
export type Role = "reader" | "moderator" | "admin";
export type CommentStatus = "visible" | "hidden" | "removed";
export type ReportTarget = "story" | "chapter" | "comment" | "profile" | "keepsake";
export type ReportStatus = "open" | "in_review" | "resolved" | "dismissed";
export type AppealStatus = "pending" | "approved" | "declined";
export type AppealTarget = "story" | "chapter";
export type NotificationType =
  | "new_chapter"
  | "report_received"
  | "report_update"
  | "content_hidden"
  | "content_restored"
  | "appeal_submitted"
  | "appeal_decision"
  | "admin_message"
  | "story_featured"
  | "comment_new"
  | "comment_reply"
  | "comment_loved"
  | "new_follower"
  | "new_story"
  | "keepsake_liked"
  | "writer_milestone"
  | "writer_weekly_digest"
  | "anthology_open"
  | "anthology_winners";

export type UserBadgeId =
  | "founder"
  | "admin"
  | "streak_100"
  | "anthology_champion"
  | "featured_writer"
  | "anthology_winner"
  | "completed_novel"
  | "streak_30"
  | "consistent_writer"
  | "first_100_writers"
  | "bookworm"
  | "keepsake_curator"
  | "helpful_commenter"
  | "classic_lover"
  | "translator"
  | "streak_7"
  | "night_reader"
  | "keepsake_maker"
  | "encourager"
  | "early_supporter"
  | "streak_3"
  | "first_story"
  | "readers_choice"
  | "most_loved"
  | "rising_writer"
  | "top_writer"
  | "popular_writer";

export type StoryBadgeId = "translated";

export type BadgeId = UserBadgeId | StoryBadgeId;

/** Per-user notification toggles. Absent keys mean "enabled". */
export interface NotificationPrefs {
  /** a followed author publishes a chapter */
  new_chapter?: boolean;
  /** my report changes status */
  report_updates?: boolean;
  /** my content hidden/restored, my appeal decided */
  moderation_updates?: boolean;
  /** (moderators) new reports / appeals need review */
  moderator_alerts?: boolean;
}

export interface Profile {
  id: string;
  username: string;
  display_name: string;
  bio: string;
  avatar_path: string | null;
  locale: Locale;
  role: Role;
  created_at: string;
  updated_at: string;
  /** Set when the username was last changed (V4-07); drives the cooldown. */
  username_changed_at?: string | null;
}

/** An old handle that still resolves to its owner after a rename (V4-07). */
export interface UsernameRedirect {
  old_username: string;
  user_id: string;
  new_username: string;
  expires_at: string;
}

/**
 * An old story slug that still resolves to its story after a rename.
 * Permanent (no expiry): a story URL is a bookmark/share target. Slug
 * reuse stays safe because pages check the live story first and only
 * consult this table on a miss.
 */
export interface StorySlugRedirect {
  author_id: string;
  old_slug: string;
  story_id: string;
  created_at: string;
}

export type OriginType = "original" | "classic" | "translation" | "adaptation";

export interface Story {
  id: string;
  author_id: string;
  title: string;
  slug: string;
  summary: string;
  language: StoryLanguage;
  genre: string;
  tags: string[];
  /** Discover Phase 1 vocabulary (multi-pick, any group). Empty/absent until taxonomy lands. */
  subcategories?: string[];
  status: StoryStatus;
  content_notice: string;
  cover_path: string | null;
  view_count: number;
  /** Hidden popularity aggregate (readers x depth, trailing 30 days).
   *  NEVER displayed anywhere — it only orders the hidden `popular` sort.
   *  Undefined on rows fetched before this column existed. */
  popularity_score?: number;
  /** Admin-picked homepage order: null when not featured, otherwise 1-based position. */
  featured_position?: number | null;
  created_at: string;
  updated_at: string;
  published_at: string | null;
  /** V4-28 attribution metadata (nullable; absent renders as absent). */
  origin_type?: OriginType | null;
  pd_verified?: boolean;
  original_author?: string | null;
  original_title?: string | null;
  translator_name?: string | null;
  adapter_name?: string | null;
  edition_source?: string | null;
  publication_details?: string | null;
  /** Audit linkage only — never rendered, never a legal claim. */
  rights_evidence_ref?: string | null;
  /** True when this story won an announced anthology contest. */
  is_anthology_winner?: boolean;
  /** Best rank (1, 2, 3...) across announced anthology wins for this story. */
  anthology_winner_rank?: number | null;
  /** joined */
  author?: Profile;
  chapter_count?: number;
  like_count?: number;
  /** Total words across published chapters, derived at read time (never stored stale). */
  word_count?: number;
}

/** Discover Phase 3b: a moderator-curated shelf. Stories arrive in item order. */
export type ShelfLayout = "horizontal" | "vertical";

export interface CuratedShelf {
  id: string;
  name: string;
  /** Public URL key (/shelves/<slug>), set at creation, never changed on rename. */
  slug: string;
  tagline: string | null;
  layout: ShelfLayout;
  position: number;
  /** Accent key from the shelf palette (gold default); icon + rule color. */
  accent: string;
  stories: Story[];
}

export interface Chapter {
  id: string;
  story_id: string;
  title: string;
  slug: string;
  body_json: TiptapDoc;
  body_text: string;
  position: number;
  status: ChapterStatus;
  word_count: number;
  published_at: string | null;
  created_at: string;
  updated_at: string;
  /** joined */
  story?: Story;
}

/** Chapter metadata for lists (V4-04) — never carries body_json/body_text;
 *  full bodies load one chapter at a time via getChapter/getChapterBySlug. */
export interface ChapterListItem {
  id: string;
  story_id: string;
  title: string;
  slug: string;
  position: number;
  status: ChapterStatus;
  word_count: number;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface TiptapDoc {
  type: "doc";
  content: TiptapNode[];
}

export interface TiptapNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: TiptapNode[];
  text?: string;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
}

export interface Follow {
  follower_id: string;
  author_id: string;
  created_at: string;
}

export interface ReadingProgress {
  user_id: string;
  story_id: string;
  chapter_id: string | null;
  scroll_ratio: number;
  /** Index of the topmost visible content block in the chapter (exact resume anchor). */
  block_index: number | null;
  /** Fraction (0..1) of the way through that block when it was saved. */
  block_offset: number | null;
  updated_at: string;
}

/** A position within a chapter: block anchor preferred, scroll ratio is the fallback. */
export interface ReadingPosition {
  scrollRatio: number;
  blockIndex?: number | null;
  blockOffset?: number | null;
}

export interface Comment {
  id: string;
  story_id: string;
  chapter_id: string | null;
  parent_id: string | null;
  author_id: string;
  body: string;
  status: CommentStatus;
  author_loved: boolean;
  author_loved_at?: string | null;
  like_count: number;
  liked_by_me: boolean;
  created_at: string;
  updated_at: string;
  /** V4-15: set on author edit; null/undefined means never edited. */
  edited_at?: string | null;
  /** joined */
  author?: Profile;
}

/** V4-12: platform health numbers, from existing tables only. */
export interface AdminMetrics {
  signups: number;
  storiesPublished: number;
  chaptersPublished: number;
  views7d: number;
  views30d: number;
  openReports: number;
  appealsPending: number;
}

/** V4-27a: a reader's private copy of a passage, with a creation-time
 * attribution snapshot (never rewritten by later story edits). */
export type KeepsakeBgStyle = "cover" | "template";

export type KeepsakeTemplate =
  | "classic-paper"
  | "midnight"
  | "quiet-garden"
  | "old-letters"
  | "modern-ink"
  | "neer"
  | "ink-wash"
  | "botanical-deep"
  | "maroon-atelier"
  | "starlit-night";

export interface Keepsake {
  id: string;
  owner_id: string;
  /** NULL for standalone maker keepsakes (no source story). */
  story_id: string | null;
  chapter_id: string | null;
  excerpt: string;
  template: KeepsakeTemplate;
  echo: string | null;
  echo_public: boolean;
  visibility: "private" | "public";
  status: "active" | "restricted";
  /** Public share slug ('k-…'), set at publish time. */
  slug: string | null;
  source_title: string;
  source_author_name: string;
  source_original_author: string | null;
  source_original_title: string | null;
  source_translator_name: string | null;
  source_adapter_name: string | null;
  source_edition: string | null;
  source_cover_path?: string | null;
  bg_style?: KeepsakeBgStyle;
  like_count?: number;
  liked_by_me?: boolean;
  published_at: string | null;
  eligibility_basis: "own-story" | "licence" | "public-domain" | null;
  created_at: string;
  updated_at: string;
}

/** V4-27a: approved fields only, as served by keepsakes_public(). */
export interface PublicKeepsake {
  id: string;
  slug: string;
  excerpt: string;
  template: KeepsakeTemplate;
  echo: string | null;
  source_title: string;
  source_author_name: string;
  source_original_author: string | null;
  source_original_title: string | null;
  source_translator_name: string | null;
  source_adapter_name: string | null;
  source_edition: string | null;
  /** Source story link fields — present only when the source is public. */
  source_slug: string;
  source_author_username: string;
  source_cover_path?: string | null;
  bg_style?: KeepsakeBgStyle;
  like_count?: number;
  liked_by_me?: boolean;
  /** Display name of the keeper (owner) — public cards only, by design. */
  keeper_name: string;
  /** Id of the keeper — public cards only; lets author pages filter by keeper. */
  keeper_id: string;
  published_at: string | null;
  created_at: string;
}

/** Per-story Keepsake Sharing Licence coverage (V4-27c). */
export interface KeepsakeLicence {
  covered: boolean;
  accepted_at: string | null;
}

export interface Report {
  id: string;
  reporter_id: string;
  target_type: ReportTarget;
  target_id: string;
  reason: string;
  details: string;
  status: ReportStatus;
  created_at: string;
  resolved_at: string | null;
  resolved_by: string | null;
}

export interface ModerationEvent {
  id: string;
  moderator_id: string;
  action: string;
  target_type: ReportTarget;
  target_id: string;
  details: Record<string, unknown>;
  created_at: string;
  /** joined */
  moderator?: Profile;
}

export interface Appeal {
  id: string;
  author_id: string;
  target_type: AppealTarget;
  target_id: string;
  reason: string;
  status: AppealStatus;
  decision_note: string;
  decided_by: string | null;
  decided_at: string | null;
  created_at: string;
  /** joined */
  author?: Profile;
  target_label?: string;
  target_url?: string | null;
}

/**
 * In-app notification. Title/body are rendered client-side from `type` +
 * `data` so they follow the reader's interface language.
 */
export interface AppNotification {
  id: string;
  user_id: string;
  sender_id?: string | null;
  type: NotificationType;
  data: Record<string, string>;
  link: string | null;
  is_read: boolean;
  created_at: string;
}

export interface SentMessage {
  id: string;
  recipient_id: string;
  sender_id: string;
  title: string;
  body: string;
  link: string | null;
  created_at: string;
  recipient?: Pick<Profile, "id" | "username" | "display_name" | "avatar_path">;
}

export type AnthologyStatus = "open" | "closed" | "announced";

export interface Anthology {
  id: string;
  slug: string;
  title_bn: string;
  title_en: string;
  theme_bn: string;
  theme_en: string;
  prize_text_bn: string;
  prize_text_en: string;
  deadline: string;
  status: AnthologyStatus;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface AnthologyInput {
  slug: string;
  title_bn: string;
  title_en: string;
  theme_bn: string;
  theme_en: string;
  prize_text_bn: string;
  prize_text_en: string;
  deadline: string;
}

export interface AnthologySubmission {
  id: string;
  anthology_id: string;
  story_id: string;
  author_id: string;
  note: string;
  is_winner: boolean;
  winner_rank: number | null;
  picked_at: string | null;
  created_at: string;
  story?: Story;
  author?: Profile;
}

export interface WriterLeaderboardEntry {
  profile: Profile;
  story_count: number;
  total_views: number;
  total_likes: number;
  follower_count: number;
  anthology_wins: number;
  featured_count: number;
  score: number;
}

export interface ReadingDayEntry {
  storyId: string;
  storyTitle: string;
  storySlug: string;
  authorUsername: string;
  chapterId: string | null;
  chapterTitle: string | null;
  chapterSlug: string | null;
  minutes: number;
  seconds: number;
}

export interface ReadingDayActivity {
  date: string;
  minutes: number;
  entries: ReadingDayEntry[];
}

export interface AuthUser {
  id: string;
  email: string;
}

export interface Session {
  user: AuthUser;
}

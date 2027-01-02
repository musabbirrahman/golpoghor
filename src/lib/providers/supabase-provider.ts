/**
 * Supabase-backed DataProvider. Requires VITE_SUPABASE_URL and
 * VITE_SUPABASE_ANON_KEY. Never uses the service-role key (browser code
 * only ever sees the anon key; RLS enforces authorization).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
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
  StoryStatus,
  UserBadgeId,
  WriterLeaderboardEntry,
} from "../types";
import type {
  ChapterInput,
  DataProvider,
  StoryFilters,
  StoryInput,
} from "../data-provider";
import {
  KEEPSAKE_EXCERPT_MAX,
  KEEPSAKE_TEMPLATES,
  resolveNotificationPrefs,
} from "../data-provider";
import { isMissingPaymentsSchemaError } from "../payments";
import { getSupabaseConfig } from "../supabase";
import {
  buildOAuthRedirectUrl,
  buildUsernameCandidates,
  deriveDisplayName,
} from "../auth-helpers";
import { genreAliases, genreSlugFor, normalizeGenre, sortGenres } from "../genres";
import { normalizeSubcategories } from "../subcategories";
import { sortUserBadges } from "../badges";
import { expandSearchTerms } from "../transliterate";
import { AppError, countWords, docToText, readingMinutes, slugify, thumbPath, thumbSmPath, thumbXsPath } from "../utils";
import {
  clearCachedUrls,
  dropCachedUrl,
  readCachedUrl,
  writeCachedUrl,
} from "../signed-url-cache";

function mapAppeal(row: any): Appeal {
  const { author, ...rest } = row ?? {};
  return { ...rest, author: author ?? undefined };
}

function mapKeepsake(row: any): Keepsake {
  return {
    ...row,
    bg_style: row?.bg_style === "template" ? "template" : "cover",
    like_count: 0,
    liked_by_me: false,
  } as Keepsake;
}

function mapPublicKeepsake(r: any): PublicKeepsake {
  return {
    id: r.id,
    slug: r.slug,
    excerpt: r.excerpt,
    template: r.template,
    echo: r.echo,
    source_title: r.source_title,
    source_author_name: r.source_author_name,
    source_original_author: r.source_original_author,
    source_original_title: r.source_original_title,
    source_translator_name: r.source_translator_name,
    source_adapter_name: r.source_adapter_name,
    source_edition: r.source_edition,
    source_slug: r.source_slug,
    source_author_username: r.source_author_username,
    keeper_name: r.keeper_name,
    keeper_id: r.keeper_id,
    bg_style: r.bg_style === "template" ? "template" : "cover",
    like_count: 0,
    liked_by_me: false,
    published_at: r.published_at,
    created_at: r.created_at,
  };
}

const AUTHOR_JOIN = "author:profiles!stories_author_id_fkey(*)";
const STORY_JOIN = `*, ${AUTHOR_JOIN}`;

function mapPaymentError(e: any): AppError {
  if (isMissingPaymentsSchemaError(e)) {
    return new AppError("paymentsNotConfigured", "Payments are not set up yet.");
  }
  const msg = String(e?.message ?? "Unknown error");
  const known = [
    ["DUPLICATE_TRX_ID", "duplicateTrxId"],
    ["SELF_TIP_NOT_ALLOWED", "selfTipNotAllowed"],
    ["PLATFORM_TIP_NOT_ALLOWED", "platformTipNotAllowed"],
    ["AUTHOR_TIPS_DISABLED", "authorTipsDisabled"],
    ["STORY_NOT_ELIGIBLE", "storyNotEligibleForTip"],
    ["AUTHOR_NOT_ELIGIBLE", "authorNotEligibleForTip"],
    ["INVALID_BKASH_NUMBER", "invalidBkashNumber"],
    ["BKASH_NUMBER_REQUIRED", "bkashNumberRequired"],
    ["INVALID_TRX_ID", "invalidTrxId"],
    ["INVALID_SENDER_LAST4", "invalidSenderLast4"],
    ["INVALID_AMOUNT", "invalidPaymentAmount"],
    ["RATE_LIMITED_READER", "rateLimitedReaderPayment"],
    ["RATE_LIMITED_LAST4", "rateLimitedLast4Payment"],
    ["PENDING_QUEUE_FULL", "pendingQueueFull"],
    ["GUEST_SUBMISSIONS_DISABLED", "guestSubmissionsDisabled"],
    ["PAYMENTS_DISABLED", "paymentsDisabled"],
    ["ADMIN_ONLY", "adminOnly"],
    ["AMOUNT_MISMATCH", "paymentAmountMismatch"],
    ["REJECT_REASON_REQUIRED", "rejectReasonRequired"],
    ["INVALID_STATUS_TRANSITION", "invalidPaymentTransition"],
    ["REVERSAL_WOULD_OVERDRAW", "reversalWouldOverdraw"],
    ["PAYOUT_BELOW_MINIMUM", "payoutBelowMinimum"],
    ["PAYOUT_EXCEEDS_AVAILABLE", "payoutExceedsAvailable"],
    ["DUPLICATE_PAYOUT_TRX_ID", "duplicatePayoutTrxId"],
    ["SIGN_IN_REQUIRED", "signInRequired"],
    ["INVALID_INPUT", "invalidInput"],
    ["INVALID_KIND", "invalidInput"],
    ["INVALID_TARGET", "invalidInput"],
    ["NOT_FOUND", "notFound"],
  ] as const;
  for (const [needle, code] of known) {
    if (msg.includes(needle)) return new AppError(code, msg);
  }
  return toAppError(e);
}

function mapStory(row: any): Story {
  const { author, ...rest } = row ?? {};
  return { ...rest, author: author ?? undefined };
}
function mapChapter(row: any): Chapter {
  const { story, ...rest } = row ?? {};
  return { ...rest, story: story ? mapStory(story) : undefined };
}
function mapComment(row: any): Comment {
  const { author, ...rest } = row ?? {};
  return {
    ...rest,
    story_id: rest.story_id,
    chapter_id: rest.chapter_id ?? null,
    parent_id: rest.parent_id ?? null,
    author_loved: !!rest.author_loved,
    author_loved_at: rest.author_loved_at ?? null,
    like_count: 0,
    liked_by_me: false,
    author: author ?? undefined,
  };
}
function mapEvent(row: any): ModerationEvent {
  const { moderator, ...rest } = row ?? {};
  return { ...rest, moderator: moderator ?? undefined };
}

export function toAppError(e: any, fallbackCode = "generic"): AppError {
  if (e instanceof AppError) return e;
  const msg = e?.message ?? "Unknown error";
  if (msg.includes("RATE_LIMITED")) return new AppError("rateLimited", msg);
  if (msg.includes("FEATURED_NOT_ALLOWED")) return new AppError("notAllowed", msg);
  if (e?.code === "23505") {
    if (/username/i.test(msg)) return new AppError("usernameTaken", msg);
    return new AppError("conflict", msg);
  }
  // 23514 = CHECK constraint violation (e.g. invalid slug characters).
  // Never leak the raw Postgres code to the user.
  if (e?.code === "23514") return new AppError("invalidInput", msg);
  // Never leak raw Postgres/PostgREST/Auth error codes (e.g. 55000, 42501, 42702, PGRST*) to the UI.
  return new AppError(fallbackCode, msg);
}

export class SupabaseProvider implements DataProvider {
  readonly kind = "supabase" as const;
  private sb: SupabaseClient;
  constructor(sb: SupabaseClient) {
    this.sb = sb;
  }

  // ------------------------------------------------------------- auth
  private mapAuthUser(u: any) {
    const appMeta = (u?.app_metadata ?? {}) as Record<string, unknown>;
    const userMeta = u?.user_metadata;
    return {
      id: u.id,
      email: u.email ?? "",
      provider: typeof appMeta.provider === "string" ? appMeta.provider : undefined,
      providers: Array.isArray(appMeta.providers)
        ? appMeta.providers.filter((p: unknown): p is string => typeof p === "string")
        : undefined,
      createdAt: typeof u.created_at === "string" ? u.created_at : undefined,
      hasSignupFollowChoice:
        !!userMeta &&
        typeof userMeta === "object" &&
        Object.prototype.hasOwnProperty.call(userMeta, "follow_official"),
    };
  }

  async getSession(): Promise<Session | null> {
    const { data } = await this.sb.auth.getSession();
    const u = data.session?.user;
    return u ? { user: this.mapAuthUser(u) } : null;
  }

  onAuthChange(cb: (s: Session | null) => void): () => void {
    const { data } = this.sb.auth.onAuthStateChange((_ev, session) => {
      const u = session?.user;
      cb(u ? { user: this.mapAuthUser(u) } : null);
    });
    return () => data.subscription.unsubscribe();
  }

  private async applySignupFollowOptIn(userId: string): Promise<void> {
    try {
      const { data: official } = await this.sb
        .from("profiles")
        .select("id")
        .eq("username", "golponeer")
        .maybeSingle();
      const officialId = (official as { id?: string } | null)?.id;
      if (!officialId || officialId === userId) return;
      await this.sb
        .from("follows")
        .upsert(
          { follower_id: userId, author_id: officialId },
          { onConflict: "follower_id,author_id", ignoreDuplicates: true }
        );
    } catch {
      /* non-fatal opt-in follow */
    }
  }

  /** Ensure a profile row exists for the signed-in user (first login after signup). */
  private async ensureProfile(userId: string, email: string): Promise<void> {
    const { data } = await this.sb.from("profiles").select("id").eq("id", userId).maybeSingle();
    if (data) return;
    const { data: u } = await this.sb.auth.getUser();
    const meta = (u?.user?.user_metadata ?? {}) as Record<string, unknown>;
    const actualEmail = (u?.user?.email || email || "").trim();
    const candidates = buildUsernameCandidates(actualEmail, userId, meta);
    let inserted = false;
    for (const candidate of candidates) {
      if (await this.resolveUsername(candidate)) continue;
      const displayName = deriveDisplayName(meta, candidate);
      const { error } = await this.sb.from("profiles").insert({
        id: userId,
        username: candidate,
        display_name: displayName,
        locale: "bn",
        role: "reader",
      });
      if (!error) {
        inserted = true;
        break;
      }
      if (error.code === "23505") {
        // Check if our own profile row won the race with the DB trigger.
        const { data: mine } = await this.sb
          .from("profiles")
          .select("id")
          .eq("id", userId)
          .maybeSingle();
        if (mine) return;
        // Username collided with another account — try next candidate.
        continue;
      }
      if (/USERNAME_RESERVED/i.test(error.message ?? "")) continue;
      throw toAppError(error);
    }
    if (!inserted) {
      const { data: mine } = await this.sb
        .from("profiles")
        .select("id")
        .eq("id", userId)
        .maybeSingle();
      if (!mine) throw new AppError("generic", "Could not create profile.");
      return;
    }
    if (meta.follow_official === true || meta.follow_official === "true") {
      await this.applySignupFollowOptIn(userId);
    }
  }

  async signUp(input: { email: string; password: string; username: string; displayName: string; captchaToken?: string; followOfficial?: boolean }) {
    const username = input.username.trim().toLowerCase();
    if (!/^[a-z0-9_]{3,30}$/.test(username)) throw new AppError("invalidUsername", "Invalid username");
    if (input.password.length < 6) throw new AppError("weakPassword", "Password too short");
    const { data: taken } = await this.sb.from("profiles").select("id").eq("username", username).maybeSingle();
    if (taken) throw new AppError("usernameTaken", "This username is taken.");
    // A live redirect means the handle was recently in use and is still
    // reserved for its former owner — fail here with a friendly error
    // instead of letting the signup trigger fall back to a reader_ name.
    if (await this.resolveUsername(username)) throw new AppError("usernameReserved", "This username is reserved.");

    const { data, error } = await this.sb.auth.signUp({
      email: input.email,
      password: input.password,
      options: {
        data: {
          username,
          display_name: input.displayName.trim() || username,
          follow_official: Boolean(input.followOfficial),
        },
        ...(input.captchaToken ? { captchaToken: input.captchaToken } : {}),
      },
    });
    if (error) {
      if (/already registered|already exists/i.test(error.message))
        throw new AppError("emailTaken", error.message);
      if (/over_email_send_rate_limit|rate limit|too many/i.test(error.message))
        throw new AppError("emailRateLimit", error.message);
      throw toAppError(error);
    }
    const user = data.user;
    const needsEmailConfirmation = !data.session;
    if (user && data.session) {
      try {
        await this.ensureProfile(user.id, input.email);
      } catch {
        /* profile will be created on first sign-in */
      }
      if (input.followOfficial) {
        await this.applySignupFollowOptIn(user.id);
      }
    }
    return { needsEmailConfirmation };
  }

  async signIn(email: string, password: string, captchaToken?: string): Promise<void> {
    const { data, error } = await this.sb.auth.signInWithPassword({
      email,
      password,
      ...(captchaToken ? { options: { captchaToken } } : {}),
    });
    if (error) {
      if (error.code === "email_not_confirmed" || /email not confirmed/i.test(error.message))
        throw new AppError("emailNotConfirmed", error.message);
      if (/captcha/i.test(error.message ?? "") || /captcha/i.test(String(error.code ?? "")))
        throw new AppError("captchaFailed", error.message);
      throw new AppError("signInFailed", error.message);
    }
    if (data.user) {
      try {
        await this.ensureProfile(data.user.id, email);
      } catch {
        /* non-fatal */
      }
    }
    // Phase 1B: a fresh sign-in drops the previous session's
    // in-memory URL promises (persisted entries stay namespaced by
    // authorization context, so they remain safe to reuse).
    this.clearCoverUrlMemory();
  }

  async resendSignupConfirmation(email: string, captchaToken?: string): Promise<void> {
    const cleanEmail = email.trim();
    if (!cleanEmail) throw new AppError("invalidInput", "Email is required");
    const { error } = await this.sb.auth.resend({
      type: "signup",
      email: cleanEmail,
      ...(captchaToken ? { options: { captchaToken } } : {}),
    });
    if (error) {
      const msg = error.message ?? "";
      if (/over_email_send_rate_limit|rate limit|too many|only request this after/i.test(msg)) {
        throw new AppError("emailRateLimit", msg);
      }
      if (/captcha/i.test(msg) || /captcha/i.test(String(error.code ?? ""))) {
        throw new AppError("captchaFailed", msg);
      }
      throw toAppError(error);
    }
  }

  async signInWithGoogle(nextPath?: string): Promise<void> {
    const redirectTo = buildOAuthRedirectUrl(window.location.origin, nextPath);
    // Graceful preflight: if the Supabase Google provider is disabled, show an
    // inline error instead of redirecting away to a raw JSON error page.
    const cfg = getSupabaseConfig();
    if (cfg) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 4000);
      try {
        const res = await fetch(`${cfg.url}/auth/v1/settings`, {
          headers: { apikey: cfg.anonKey },
          signal: ctrl.signal,
        });
        if (res.ok) {
          const settings = (await res.json()) as { external?: { google?: boolean } };
          if (settings?.external?.google === false) {
            throw new AppError("googleAuthUnavailable", "Google sign-in is not enabled yet.");
          }
        }
      } catch (err) {
        if (err instanceof AppError) throw err;
        // Ignore transient network/parse errors so a working OAuth flow is never blocked.
      } finally {
        clearTimeout(timer);
      }
    }
    const { data, error } = await this.sb.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo },
    });
    if (error) {
      const msg = error.message ?? "";
      if (/unsupported provider|not enabled|provider.*disabled/i.test(msg)) {
        throw new AppError("googleAuthUnavailable", msg);
      }
      throw new AppError("googleAuthFailed", msg);
    }
    if (!data?.url) {
      throw new AppError("googleAuthFailed", "Failed to start Google sign-in.");
    }
  }

  async signInWithGoogleIdToken(
    token: string,
    nonce: string,
    captchaToken?: string
  ): Promise<void> {
    const cleanToken = token.trim();
    if (!cleanToken) throw new AppError("googleAuthFailed", "Missing Google credential.");
    const { data, error } = await this.sb.auth.signInWithIdToken({
      provider: "google",
      token: cleanToken,
      nonce,
      ...(captchaToken ? { options: { captchaToken } } : {}),
    });
    if (error) {
      const msg = error.message ?? "";
      if (/unsupported provider|not enabled|provider.*disabled/i.test(msg)) {
        throw new AppError("googleAuthUnavailable", msg);
      }
      if (/captcha/i.test(msg) || /captcha/i.test(String(error.code ?? ""))) {
        throw new AppError("captchaFailed", msg);
      }
      throw new AppError("googleAuthFailed", msg);
    }
    if (data.user) {
      try {
        await this.ensureProfile(data.user.id, data.user.email ?? "");
      } catch {
        /* non-fatal */
      }
    }
    this.clearCoverUrlMemory();
  }

  async signOut(): Promise<void> {
    const { error } = await this.sb.auth.signOut();
    // Phase 1B: a switched account must never reuse another
    // account's cached URLs, so signing out clears both layers.
    this.clearCoverUrlCaches();
    if (error) throw toAppError(error);
  }

  async ensureOwnProfile(): Promise<void> {
    const session = await this.getSession();
    if (!session) return;
    await this.ensureProfile(session.user.id, session.user.email ?? "");
  }

  async resetPassword(email: string, captchaToken?: string): Promise<void> {
    const redirectTo = `${window.location.origin}/reset-password`;
    const { error } = await this.sb.auth.resetPasswordForEmail(email, {
      redirectTo,
      ...(captchaToken ? { captchaToken } : {}),
    });
    if (error) throw toAppError(error);
  }

  async updatePassword(newPassword: string): Promise<void> {
    if (newPassword.length < 6) throw new AppError("weakPassword", "Password too short");
    const { error } = await this.sb.auth.updateUser({ password: newPassword });
    if (error) throw toAppError(error);
  }

  async changeUsername(newUsername: string): Promise<void> {
    const { error } = await this.sb.rpc("change_username", {
      p_new_username: newUsername,
    });
    if (error) {
      // The function raises stable USERNAME_* prefixes; map them to the
      // i18n error codes the UI renders.
      const msg = error.message ?? "";
      if (msg.includes("USERNAME_INVALID")) throw new AppError("usernameInvalid", msg);
      if (msg.includes("USERNAME_SAME")) throw new AppError("usernameSame", msg);
      if (msg.includes("USERNAME_COOLDOWN")) throw new AppError("usernameCooldown", msg);
      if (msg.includes("USERNAME_TAKEN")) throw new AppError("usernameTaken", msg);
      if (msg.includes("USERNAME_RESERVED")) throw new AppError("usernameReserved", msg);
      throw toAppError(error);
    }
  }

  async deleteAccount(): Promise<void> {
    const me = await this.uid();
    // R2-11: delete_my_account cascades the DB rows but leaves Storage
    // objects behind — and the avatars bucket is public, so a deleted
    // user's avatar would stay reachable by URL. Remove everything
    // under the user's own folder FIRST: covers and avatars are both
    // namespaced `${uid}/...` at upload, and every story (hence every
    // cover) cascades with the profile, so nothing under this prefix
    // can belong to a surviving story. Cleanup must run before the
    // RPC because after it the session is dead and owner RLS would
    // refuse. If cleanup fails, abort before the RPC so the account
    // is never deleted with files silently left behind.
    for (const bucket of ["covers", "avatars"] as const) {
      const paths: string[] = [];
      const PAGE = 1000;
      let offset = 0;
      for (;;) {
        const { data, error } = await this.sb.storage
          .from(bucket)
          .list(`${me}`, { limit: PAGE, offset });
        if (error) throw toAppError(error);
        for (const o of data ?? []) if (o.name) paths.push(`${me}/${o.name}`);
        if ((data ?? []).length < PAGE) break;
        offset += PAGE;
      }
      if (paths.length) {
        const { error } = await this.sb.storage.from(bucket).remove(paths);
        if (error) throw toAppError(error);
      }
    }
    const { error } = await this.sb.rpc("delete_my_account");
    if (error) throw toAppError(error);
    // The auth user is gone; clear the now-dead local session.
    await this.sb.auth.signOut().catch(() => {});
    // Phase 1B: drop this account's cached URLs with it.
    this.clearCoverUrlCaches();
  }

  async resolveUsername(username: string): Promise<string | null> {
    let current = username.toLowerCase();
    const seen = new Set<string>([current]);
    for (let hop = 0; hop < 3; hop++) {
      const { data, error } = await this.sb
        .from("username_redirects")
        .select("new_username, expires_at")
        .eq("old_username", current)
        .maybeSingle();
      if (error) throw toAppError(error);
      if (!data || new Date(data.expires_at as string).getTime() <= Date.now()) break;
      const next = (data.new_username as string).toLowerCase();
      if (seen.has(next)) break;
      seen.add(next);
      current = next;
    }
    return current !== username.toLowerCase() ? current : null;
  }

  async resolveStorySlug(authorId: string, oldSlug: string): Promise<string | null> {
    const { data, error } = await this.sb
      .from("story_slug_redirects")
      .select("story_id")
      .eq("author_id", authorId)
      .eq("old_slug", oldSlug)
      .maybeSingle();
    if (error) throw toAppError(error);
    if (!data) return null;
    const { data: story, error: storyError } = await this.sb
      .from("stories")
      .select("slug")
      .eq("id", data.story_id as string)
      .maybeSingle();
    if (storyError) throw toAppError(storyError);
    return (story?.slug as string) ?? null;
  }

  // ---------------------------------------------------------- profiles
  async getProfile(id: string): Promise<Profile | null> {
    const { data, error } = await this.sb.from("profiles").select("*").eq("id", id).maybeSingle();
    if (error) throw toAppError(error);
    return (data as Profile) ?? null;
  }

  async getProfileByUsername(username: string): Promise<Profile | null> {
    const { data, error } = await this.sb
      .from("profiles")
      .select("*")
      .eq("username", username.toLowerCase())
      .maybeSingle();
    if (error) throw toAppError(error);
    return (data as Profile) ?? null;
  }

  async searchAuthors(term: string): Promise<Profile[]> {
    const terms = expandSearchTerms(term)
      .map((t) => t.replace(/[%_,()."]/g, "").trim())
      .filter(Boolean);
    if (!terms.length) return [];
    const clauses = terms.flatMap((t) => [`username.ilike.%${t}%`, `display_name.ilike.%${t}%`]);
    const { data, error } = await this.sb
      .from("profiles")
      .select("id, username, display_name, bio, avatar_path, locale, role, created_at, updated_at")
      .or(clauses.join(","))
      .limit(5);
    if (error) throw toAppError(error);
    return (data as Profile[]) ?? [];
  }

  async updateProfile(
    id: string,
    patch: Partial<Pick<Profile, "display_name" | "bio" | "locale" | "avatar_path">>
  ): Promise<Profile> {
    const { data, error } = await this.sb.from("profiles").update(patch).eq("id", id).select().single();
    if (error) throw toAppError(error);
    return data as Profile;
  }

  async getNotificationPrefs(): Promise<Required<NotificationPrefs>> {
    const session = await this.getSession();
    if (!session) return resolveNotificationPrefs(undefined);
    return this.prefsOf(session.user.id);
  }

  async updateNotificationPrefs(patch: Partial<NotificationPrefs>): Promise<void> {
    const session = await this.getSession();
    if (!session) throw new AppError("signInRequired", "Please sign in to do that.");
    const current = await this.prefsOf(session.user.id);
    const merged = { ...current, ...patch };
    const { error } = await this.sb.from("notification_prefs").upsert(
      { user_id: session.user.id, prefs: merged, updated_at: new Date().toISOString() },
      { onConflict: "user_id" }
    );
    if (error) throw toAppError(error);
  }

  // ----------------------------------------------------------- stories
  async listStories(f: StoryFilters): Promise<{ stories: Story[]; total: number }> {
    const limit = f.limit ?? 24;
    const offset = f.offset ?? 0;
    let q = this.sb.from("stories").select(STORY_JOIN, { count: "exact" });

    if (f.includeDrafts) {
      // owner dashboard: RLS restricts to own rows anyway
      const session = await this.getSession();
      if (session) q = q.eq("author_id", session.user.id);
    } else {
      q = q.in("status", ["ongoing", "complete"]);
    }
    if (f.authorId) q = q.eq("author_id", f.authorId);
    if (f.originalAuthors?.length) q = q.in("original_author", f.originalAuthors);
    if (f.language) q = q.eq("language", f.language);
    if (f.genre) q = q.in("genre", genreAliases(normalizeGenre(f.genre)));
    if (f.subcategories?.length) {
      // Multi-tag: a story matches if it carries ANY selected sub.
      const ids = f.subcategories.map((s) => s.trim().toLowerCase()).filter(Boolean);
      if (ids.length) q = q.overlaps("subcategories", ids);
    }
    if (f.status) q = q.eq("status", f.status);
    if (f.pdVerified) q = q.eq("pd_verified", true);
    if (f.newOnly) {
      const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
      q = q.gte("published_at", since);
    }
    // NOTE: no DB-side time filter here — stories has no word_count
    // column (live-proven 42703); counts arrive via story_counts below,
    // so the band filter runs after attachCounts.
    if (f.tag) q = q.contains("tags", [f.tag]);
    if (f.q) {
      // Strip PostgREST .or() delimiters and expand Roman/English queries to Bangla transliterations.
      const terms = expandSearchTerms(f.q)
        .map((t) => t.replace(/[%_,()."]/g, "").trim())
        .filter(Boolean);
      const primaryTerm = terms[0] ?? "";
      if (terms.length) {
        const authorClauses = terms.flatMap((t) => [`username.ilike.%${t}%`, `display_name.ilike.%${t}%`]);
        const { data: authors } = await this.sb
          .from("profiles")
          .select("id")
          .or(authorClauses.join(","))
          .limit(20);
        const authorIds = (authors ?? []).map((a: any) => a.id);
        const ors = terms.flatMap((t) => [
          `title.ilike.%${t}%`,
          `summary.ilike.%${t}%`,
          `original_title.ilike.%${t}%`,
          `original_author.ilike.%${t}%`,
        ]);
        if (authorIds.length) ors.push(`author_id.in.(${authorIds.join(",")})`);
        // Genre match across all expanded terms (e.g. "horror" -> হরর).
        const genreSet = new Set<string>();
        for (const t of terms) {
          const mappedGenre = normalizeGenre(t);
          if (genreSlugFor(mappedGenre) !== null) {
            for (const sp of genreAliases(mappedGenre)) genreSet.add(sp);
          }
        }
        for (const sp of genreSet) ors.push(`genre.eq.${sp}`);
        // tag match: PostgREST can't ILIKE text[] columns, so a DB function
        // finds public stories with a partially-matching tag or sub-category.
        if (!f.includeDrafts && primaryTerm) {
          const { data: tagIds } = await this.sb.rpc("story_ids_with_tag", {
            p_term: primaryTerm,
          });
          const ids = (tagIds ?? []) as string[];
          if (ids.length) ors.push(`id.in.(${ids.join(",")})`);
        }
        q = q.or(ors.join(","));
      }
    }
    if (f.sort === "featured") {
      // admin picks in position order (no fill here: Discover shows the picks themselves)
      q = q
        .not("featured_position", "is", null)
        .order("featured_position", { ascending: true })
        .order("published_at", { ascending: false, nullsFirst: false });
    } else if (f.sort === "most_viewed") {
      // tracked view counts first, newest first as tie-breaker
      q = q.order("view_count", { ascending: false }).order("published_at", { ascending: false, nullsFirst: false });
    } else if (f.sort === "popular") {
      // Phase 1 popularity score (readers x depth, trailing 30 days),
      // newest first as tie-breaker. Counts stay hidden; this only orders.
      q = q.order("popularity_score", { ascending: false }).order("published_at", { ascending: false, nullsFirst: false });
    } else {
      q = q.order("published_at", { ascending: false, nullsFirst: false });
    }
    // Time-filtered reads fetch every match and page client-side: the
    // band needs attachCounts values, which only exist after the query.
    // (PostgREST's 1000-row default caps this; the library is far below
    // it today, same as the shelf base fetch.)
    if (!f.time) q = q.range(offset, offset + limit - 1);

    const { data, error, count } = await q;
    if (error) throw toAppError(error);
    const stories = (data ?? []).map(mapStory);
    await this.attachCounts(stories, { publishedOnly: !f.includeDrafts });
    if (f.time) {
      const kept = stories.filter((s) => {
        const m = readingMinutes(s.word_count ?? 0, s.language);
        return f.time === "under15" ? m > 0 && m < 15 : f.time === "15to45" ? m >= 15 && m <= 45 : m > 45;
      });
      return { stories: kept.slice(offset, offset + limit), total: kept.length };
    }
    return { stories, total: count ?? stories.length };
  }

  async listFeaturedStories(limit: number): Promise<Story[]> {
    const { data: picked, error } = await this.sb
      .from("stories")
      .select(STORY_JOIN)
      .not("featured_position", "is", null)
      .in("status", ["ongoing", "complete"])
      .order("featured_position", { ascending: true })
      .order("published_at", { ascending: false, nullsFirst: false })
      .limit(limit);
    if (error) throw toAppError(error);
    const stories = (picked ?? []).map(mapStory);
    await this.attachCounts(stories);
    return stories;
  }

  private async hydrateStoriesInOrder(ids: string[]): Promise<Story[]> {
    if (!ids.length) return [];
    const { data, error } = await this.sb
      .from("stories")
      .select(STORY_JOIN)
      .in("id", ids)
      .in("status", ["ongoing", "complete"]);
    if (error) throw toAppError(error);
    const byId = new Map<string, Story>();
    for (const row of data ?? []) {
      const s = mapStory(row);
      byId.set(s.id, s);
    }
    const ordered = ids.map((id) => byId.get(id)).filter((s): s is Story => !!s);
    await this.attachCounts(ordered);
    return ordered;
  }

  async listNewWriterStories(limit = 10): Promise<Story[]> {
    const capped = Math.max(1, Math.min(limit, 20));
    const { data, error } = await this.sb.rpc("get_new_writer_story_ids", { p_limit: capped });
    if (error) throw toAppError(error);
    const ids = (data ?? []).map((r: { story_id?: string }) => r.story_id).filter((id: string | undefined): id is string => !!id);
    return this.hydrateStoriesInOrder(ids);
  }

  async listRisingStories(opts?: { limit?: number; excludeFeatured?: boolean }): Promise<Story[]> {
    const capped = Math.max(1, Math.min(opts?.limit ?? 10, 20));
    const { data, error } = await this.sb.rpc("get_rising_story_ids", {
      p_limit: capped,
      p_exclude_featured: opts?.excludeFeatured !== false,
    });
    if (error) throw toAppError(error);
    const ids = (data ?? []).map((r: { story_id?: string }) => r.story_id).filter((id: string | undefined): id is string => !!id);
    return this.hydrateStoriesInOrder(ids);
  }

  async listStartHereStories(): Promise<Story[]> {
    const { data, error } = await this.sb.rpc("get_start_here_story_ids");
    if (!error && Array.isArray(data)) {
      const ids = data
        .map((r: { story_id?: string }) => r.story_id)
        .filter((id: string | undefined): id is string => !!id);
      return this.hydrateStoriesInOrder(ids);
    }
    // Safe fallback before Pack D2 migration is applied: page beyond newest-100.
    const all: Story[] = [];
    const PAGE = 200;
    for (let offset = 0; offset < 2000; offset += PAGE) {
      const { stories, total } = await this.listStories({ status: "complete", limit: PAGE, offset });
      all.push(...stories);
      if (stories.length < PAGE || all.length >= total) break;
    }
    return all.filter((s) => {
      if (s.status !== "complete" || !s.cover_path) return false;
      const m = readingMinutes(s.word_count ?? 0, s.language);
      return m >= 3 && m <= 13;
    });
  }

  async listAllFeatured(): Promise<Story[]> {
    const { data, error } = await this.sb
      .from("stories")
      .select(STORY_JOIN)
      .not("featured_position", "is", null)
      .order("featured_position", { ascending: true })
      .order("published_at", { ascending: false, nullsFirst: false });
    if (error) throw toAppError(error);
    return (data ?? []).map(mapStory);
  }

  async setFeaturedPosition(id: string, position: number | null): Promise<void> {
    const { error } = await this.sb.from("stories").update({ featured_position: position }).eq("id", id);
    if (error) throw toAppError(error);
  }

  private async shelfWithStories(sh: { id: string; name: string; slug: string; tagline: string | null; layout: ShelfLayout; position: number; accent: string }): Promise<CuratedShelf> {
    const { data: items, error: itemsError } = await this.sb
      .from("shelf_items")
      .select(`position, story:stories(${STORY_JOIN})`)
      .eq("shelf_id", sh.id)
      .order("position", { ascending: true });
    if (itemsError) throw toAppError(itemsError);
    const stories = (items ?? [])
      .map((it: any) => mapStory(it.story))
      .filter((s) => s && (s.status === "ongoing" || s.status === "complete"));
    await this.attachCounts(stories);
    return { ...sh, stories };
  }

  async listCuratedShelves(): Promise<CuratedShelf[]> {
    const { data: shelves, error } = await this.sb
      .from("shelves")
      .select("id, name, slug, tagline, layout, position, accent")
      .order("position", { ascending: true });
    if (error) throw toAppError(error);
    const out: CuratedShelf[] = [];
    // One items query per shelf: shelf counts are moderator-curated (single
    // digits), and the nested-select alternative cannot order items cleanly.
    for (const sh of shelves ?? []) out.push(await this.shelfWithStories(sh));
    return out;
  }

  async getShelfBySlug(slug: string): Promise<CuratedShelf | null> {
    const { data, error } = await this.sb
      .from("shelves")
      .select("id, name, slug, tagline, layout, position, accent")
      .eq("slug", slug)
      .maybeSingle();
    if (error) throw toAppError(error);
    if (!data) return null;
    return this.shelfWithStories(data);
  }

  async createShelf(name: string, layout: ShelfLayout, tagline?: string | null, accent?: string): Promise<CuratedShelf> {
    const { data: shelves, error: posError } = await this.sb
      .from("shelves")
      .select("position, slug")
      .order("position", { ascending: false });
    if (posError) throw toAppError(posError);
    const position = (shelves?.[0]?.position ?? 0) + 1;
    const taken = new Set((shelves ?? []).map((s) => s.slug));
    let slug = slugify(name);
    for (let n = 2; taken.has(slug); n++) slug = `${slugify(name)}-${n}`;
    const { data, error } = await this.sb
      .from("shelves")
      .insert({ name: name.trim(), slug, tagline: tagline?.trim() || null, layout, position, accent: accent ?? "gold" })
      .select("id, name, slug, tagline, layout, position, accent")
      .single();
    if (error) throw toAppError(error);
    return { ...data, stories: [] };
  }

  async updateShelf(id: string, patch: { name?: string; tagline?: string | null; layout?: ShelfLayout; position?: number; accent?: string }): Promise<void> {
    const clean: Record<string, unknown> = {};
    if (patch.name !== undefined) clean.name = patch.name.trim();
    if (patch.tagline !== undefined) clean.tagline = patch.tagline?.trim() || null;
    if (patch.layout !== undefined) clean.layout = patch.layout;
    if (patch.position !== undefined) clean.position = patch.position;
    if (patch.accent !== undefined) clean.accent = patch.accent;
    if (!Object.keys(clean).length) return;
    const { error } = await this.sb.from("shelves").update(clean).eq("id", id);
    if (error) throw toAppError(error);
  }

  async deleteShelf(id: string): Promise<void> {
    const { error } = await this.sb.from("shelves").delete().eq("id", id);
    if (error) throw toAppError(error);
  }

  async addShelfItem(shelfId: string, storyId: string): Promise<void> {
    const { data: items, error: posError } = await this.sb
      .from("shelf_items")
      .select("position")
      .eq("shelf_id", shelfId)
      .order("position", { ascending: false })
      .limit(1);
    if (posError) throw toAppError(posError);
    const { error } = await this.sb
      .from("shelf_items")
      .insert({ shelf_id: shelfId, story_id: storyId, position: (items?.[0]?.position ?? 0) + 1 });
    // Already on the shelf: the unique (shelf_id, story_id) raises 23505.
    // Treat that as a no-op, not a failure.
    if (error && (error as any).code !== "23505") throw toAppError(error);
  }

  async removeShelfItem(shelfId: string, storyId: string): Promise<void> {
    const { error } = await this.sb.from("shelf_items").delete().eq("shelf_id", shelfId).eq("story_id", storyId);
    if (error) throw toAppError(error);
  }

  async setShelfItemPosition(shelfId: string, storyId: string, position: number): Promise<void> {
    const { error } = await this.sb
      .from("shelf_items")
      .update({ position })
      .eq("shelf_id", shelfId)
      .eq("story_id", storyId);
    if (error) throw toAppError(error);
  }

  private async attachCounts(stories: Story[], opts?: { publishedOnly?: boolean }): Promise<void> {
    if (!stories.length) return;
    const ids = stories.map((s) => s.id);
    // Server-side aggregation (story_counts): no row shipping, no
    // PostgREST 1,000-row cap. publishedOnly=false is for the owner's
    // own lists (drafts count); public lists always pass true.
    const { data, error } = await this.sb.rpc("story_counts", {
      p_story_ids: ids,
      p_published_only: opts?.publishedOnly !== false,
    });
    if (error) throw toAppError(error);
    const byId = new Map<string, { chapter_count: number; word_count: number; like_count: number }>();
    for (const r of (data ?? []) as any[]) {
      byId.set(r.story_id, {
        chapter_count: Number(r.chapter_count ?? 0),
        word_count: Number(r.word_count ?? 0),
        like_count: Number(r.like_count ?? 0),
      });
    }
    for (const s of stories) {
      const c = byId.get(s.id);
      s.chapter_count = c?.chapter_count ?? 0;
      s.word_count = c?.word_count ?? 0;
      s.like_count = c?.like_count ?? 0;
    }
    // Hydrate announced anthology winner badges for story cards everywhere.
    try {
      const winnerMap = new Map<string, number | null>();
      const rpc = await this.sb.rpc("get_story_anthology_winners", { p_story_ids: ids });
      if (!rpc.error && Array.isArray(rpc.data)) {
        for (const r of rpc.data as Array<{ story_id?: string; best_rank?: number | null }>) {
          if (r.story_id) winnerMap.set(r.story_id, r.best_rank ?? null);
        }
      } else {
        const msg = typeof rpc.error?.message === "string" ? rpc.error.message : "";
        const missing =
          rpc.error?.code === "PGRST202" ||
          rpc.error?.code === "42883" ||
          /could not find the function|does not exist/i.test(msg);
        if (missing) {
          const { data: wRows } = await this.sb
            .from("anthology_submissions")
            .select("story_id, winner_rank, anthology:anthologies!inner(status)")
            .in("story_id", ids)
            .eq("is_winner", true)
            .eq("anthology.status", "announced");
          for (const r of (wRows ?? []) as Array<{ story_id?: string; winner_rank?: number | null }>) {
            if (!r.story_id) continue;
            const prev = winnerMap.get(r.story_id);
            const cur = typeof r.winner_rank === "number" ? r.winner_rank : null;
            if (!winnerMap.has(r.story_id) || (cur != null && (prev == null || cur < prev))) {
              winnerMap.set(r.story_id, cur);
            }
          }
        }
      }
      for (const s of stories) {
        s.is_anthology_winner = winnerMap.has(s.id);
        s.anthology_winner_rank = winnerMap.get(s.id) ?? null;
      }
    } catch {
      /* non-fatal winner hydration */
    }
  }

  async getStory(id: string): Promise<Story | null> {
    const { data, error } = await this.sb.from("stories").select(STORY_JOIN).eq("id", id).maybeSingle();
    if (error) throw toAppError(error);
    if (!data) return null;
    const story = mapStory(data);
    await this.attachCounts([story]);
    return story;
  }

  async getStoryBySlug(authorUsername: string, slug: string): Promise<Story | null> {
    const profile = await this.getProfileByUsername(authorUsername);
    if (!profile) return null;
    const { data, error } = await this.sb
      .from("stories")
      .select(STORY_JOIN)
      .eq("author_id", profile.id)
      .eq("slug", slug)
      .maybeSingle();
    if (error) throw toAppError(error);
    if (!data) return null;
    const story = mapStory(data);
    const session = await this.getSession();
    const isOwner = session?.user.id === story.author_id;
    // Moderators/admins may open hidden content from queue links (the
    // reader gates chapters separately); everyone else gets Not found.
    let isMod = false;
    if (!isOwner && session) {
      const { data: prof } = await this.sb.from("profiles").select("role").eq("id", session.user.id).maybeSingle();
      const role = (prof as { role?: string } | null)?.role;
      isMod = role === "moderator" || role === "admin";
    }
    // RLS already hides drafts from non-owners; double-guard here too.
    if (!isOwner && !isMod && (story.status === "draft" || story.status === "hidden")) return null;
    // Counts stay published-only here: StoryPage lists published chapters
    // but reads its read-time from story.word_count, so counting drafts
    // for the owner would show a published count beside a draft-inflated
    // read time. (The dashboard's draft counts come from listStories.)
    await this.attachCounts([story]);
    return story;
  }

  async createStory(input: StoryInput): Promise<Story> {
    const session = await this.getSession();
    if (!session) throw new AppError("signInRequired", "Sign in required");
    const slug = slugify(input.slug || input.title);
    const { data, error } = await this.sb
      .from("stories")
      .insert({
        author_id: session.user.id,
        title: input.title.trim(),
        slug,
        summary: input.summary.trim(),
        language: input.language,
        genre: input.genre.trim() || "general",
        tags: input.tags,
        subcategories: normalizeSubcategories(input.subcategories),
        content_notice: (input.content_notice ?? "").trim(),
        status: "draft",
        origin_type: input.origin_type ?? "original",
        original_author: input.original_author?.trim() || null,
        original_title: input.original_title?.trim() || null,
        translator_name: input.translator_name?.trim() || null,
        adapter_name: input.adapter_name?.trim() || null,
        edition_source: input.edition_source?.trim() || null,
        publication_details: input.publication_details?.trim() || null,
      })
      .select(STORY_JOIN)
      .single();
    if (error) throw toAppError(error);
    return mapStory(data);
  }

  /** Publishing gate: entering ongoing/complete needs a published chapter. */
  private async publishedChapterCount(storyId: string): Promise<number> {
    const { count, error } = await this.sb
      .from("chapters")
      .select("id", { count: "exact", head: true })
      .eq("story_id", storyId)
      .eq("status", "published");
    if (error) throw toAppError(error);
    return count ?? 0;
  }

  private async requirePublishable(storyId: string): Promise<void> {
    if ((await this.publishedChapterCount(storyId)) === 0)
      throw new AppError("noPublishedChapters", "Publish at least one chapter first");
  }

  private async currentStoryStatus(id: string): Promise<Story["status"] | null> {
    const { data } = await this.sb.from("stories").select("status").eq("id", id).maybeSingle();
    return (data as { status: Story["status"] } | null)?.status ?? null;
  }

  async updateStory(id: string, patch: Partial<StoryInput & { status: Story["status"]; cover_path: string | null }>): Promise<Story> {
    const before = await this.getStory(id);
    const body: Record<string, unknown> = {};
    if (patch.title !== undefined) body.title = patch.title.trim();
    if (patch.slug !== undefined) body.slug = slugify(patch.slug || patch.title || "");
    if (patch.summary !== undefined) body.summary = patch.summary.trim();
    if (patch.language !== undefined) body.language = patch.language;
    if (patch.genre !== undefined) body.genre = patch.genre.trim() || "general";
    if (patch.tags !== undefined) body.tags = patch.tags;
    if (patch.subcategories !== undefined) body.subcategories = normalizeSubcategories(patch.subcategories);
    if (patch.content_notice !== undefined) body.content_notice = patch.content_notice.trim();
    if (patch.origin_type !== undefined) body.origin_type = patch.origin_type;
    if (patch.original_author !== undefined) body.original_author = patch.original_author?.trim() || null;
    if (patch.original_title !== undefined) body.original_title = patch.original_title?.trim() || null;
    if (patch.translator_name !== undefined) body.translator_name = patch.translator_name?.trim() || null;
    if (patch.adapter_name !== undefined) body.adapter_name = patch.adapter_name?.trim() || null;
    if (patch.edition_source !== undefined) body.edition_source = patch.edition_source?.trim() || null;
    if (patch.publication_details !== undefined) body.publication_details = patch.publication_details?.trim() || null;
    if (patch.status !== undefined) {
      const enteringPublic =
        (patch.status === "ongoing" || patch.status === "complete") &&
        !["ongoing", "complete"].includes((await this.currentStoryStatus(id)) ?? "");
      if (enteringPublic) await this.requirePublishable(id);
      body.status = patch.status;
      if ((patch.status === "ongoing" || patch.status === "complete") && !before?.published_at) {
        body.published_at = new Date().toISOString();
      }
    }
    if (patch.cover_path !== undefined) body.cover_path = patch.cover_path;
    const { data, error } = await this.sb.from("stories").update(body).eq("id", id).select(STORY_JOIN).single();
    if (error) throw toAppError(error);
    const updated = mapStory(data);
    // Argon follow-up: a story leaving public status, or getting a new
    // cover, must not leave its old public thumbnails behind (moderator
    // hide and delete already clean up; author edits did not). Only
    // clean up when leaving public or when the cover actually changed —
    // never when status stays public and the cover is unchanged.
    const wasPublic = before?.status === "ongoing" || before?.status === "complete";
    const isPublic = updated.status === "ongoing" || updated.status === "complete";
    const coverChanged = patch.cover_path !== undefined && patch.cover_path !== (before?.cover_path ?? null);
    if (before?.cover_path && ((wasPublic && !isPublic) || coverChanged)) {
      this.removePublicThumb(before.cover_path).catch((e) => console.warn("cover-thumbs cleanup failed:", e));
    }
    return updated;
  }

  /**
   * Scale Phase 2: remove a story's public thumbnail, with one retry.
   * Perf: removes the 640px, the 440px, and the 320px public
   * thumbnails (Argon checklist) — hiding/deleting must leave none
   * behind. Returns true when there is nothing to clean or removal
   * succeeded, false when it still failed. Callers must never let
   * this block the DB change it follows (Argon Q2).
   */
  private async removePublicThumb(coverPath: string | null): Promise<boolean> {
    const tp = coverPath ? thumbPath(coverPath) : null;
    const tsp = coverPath ? thumbSmPath(coverPath) : null;
    const txp = coverPath ? thumbXsPath(coverPath) : null;
    const targets = [tp, tsp, txp].filter((x): x is string => !!x);
    if (targets.length === 0) return true;
    for (let attempt = 0; attempt < 2; attempt++) {
      const { error } = await this.sb.storage.from("cover-thumbs").remove(targets);
      if (!error) return true;
    }
    console.warn("cover-thumbs cleanup failed:", targets);
    return false;
  }

  async deleteStory(id: string): Promise<boolean> {
    const { data: row } = await this.sb.from("stories").select("cover_path").eq("id", id).maybeSingle();
    const { error } = await this.sb.from("stories").delete().eq("id", id);
    if (error) throw toAppError(error);
    // DB delete first (Argon Q2): a storage failure must never block it.
    return this.removePublicThumb((row as { cover_path?: string | null } | null)?.cover_path ?? null);
  }

  async listGenres(): Promise<string[]> {
    const { data, error } = await this.sb
      .from("stories")
      .select("genre")
      .in("status", ["ongoing", "complete"])
      .limit(500);
    if (error) throw toAppError(error);
    return sortGenres((data ?? []).map((r: any) => r.genre as string));
  }

  async listSubcategoriesInUse(): Promise<string[]> {
    const { data, error } = await this.sb
      .from("stories")
      .select("subcategories")
      .in("status", ["ongoing", "complete"])
      .limit(1000);
    if (error) throw toAppError(error);
    const set = new Set<string>();
    for (const r of data ?? []) {
      for (const sub of normalizeSubcategories((r as any).subcategories)) set.add(sub);
    }
    return [...set].sort();
  }

  // ---------------------------------------------------------- chapters
  async listChapters(storyId: string, opts?: { publishedOnly?: boolean }): Promise<ChapterListItem[]> {
    // Light list (V4-04): metadata columns only — selecting * here used to
    // ship every chapter's full body (~1.1 MB for a 46-chapter novel) just
    // to render a title list. Bodies load per chapter (getChapter*).
    let q = this.sb
      .from("chapters")
      .select("id, story_id, title, slug, position, status, word_count, published_at, created_at, updated_at")
      .eq("story_id", storyId)
      .order("position");
    if (opts?.publishedOnly !== false) q = q.eq("status", "published");
    const { data, error } = await q;
    if (error) throw toAppError(error);
    return (data ?? []) as ChapterListItem[];
  }

  async getPublicChaptersMetadata(ids: string[]): Promise<PublicChapterMetadata[]> {
    const unique = [...new Set(ids.filter((id) => typeof id === "string" && id.trim().length > 0))];
    if (unique.length === 0) return [];
    const out: PublicChapterMetadata[] = [];
    for (let i = 0; i < unique.length; i += 50) {
      const chunk = unique.slice(i, i + 50);
      const { data, error } = await this.sb
        .from("chapters")
        .select("id, updated_at, title, slug, story_id, status, story:stories!chapters_story_id_fkey(status)")
        .in("id", chunk)
        .eq("status", "published");
      if (error) throw toAppError(error);
      for (const row of (data ?? []) as Array<{
        id: string;
        updated_at: string;
        title: string;
        slug: string;
        story_id: string;
        status: string;
        story?: { status?: string } | Array<{ status?: string }> | null;
      }>) {
        if (row.status !== "published") continue;
        const st = Array.isArray(row.story) ? row.story[0] : row.story;
        const storyStatus = st?.status;
        if (storyStatus !== "ongoing" && storyStatus !== "complete") continue;
        out.push({
          id: row.id,
          updated_at: row.updated_at,
          title: row.title,
          slug: row.slug,
          story_id: row.story_id,
        });
      }
    }
    return out;
  }

  async getChapterBySlug(storyId: string, slug: string, opts?: { publishedOnly?: boolean }): Promise<Chapter | null> {
    let q = this.sb.from("chapters").select("*").eq("story_id", storyId).eq("slug", slug);
    if (opts?.publishedOnly !== false) q = q.eq("status", "published");
    const { data, error } = await q.maybeSingle();
    if (error) throw toAppError(error);
    return (data as Chapter) ?? null;
  }

  async getChapter(id: string): Promise<Chapter | null> {
    const { data, error } = await this.sb
      .from("chapters")
      .select(`*, story:stories!chapters_story_id_fkey(${STORY_JOIN})`)
      .eq("id", id)
      .maybeSingle();
    if (error) throw toAppError(error);
    return data ? mapChapter(data) : null;
  }

  async createChapter(storyId: string, input: ChapterInput): Promise<Chapter> {
    const existing = await this.listChapters(storyId, { publishedOnly: false });
    const text = docToText(input.body);
    const title = input.title.trim();
    // Untitled chapters get a UNIQUE placeholder slug: slugify("Untitled
    // chapter") is the same "untitled-chapter" every time, so a second
    // untitled draft used to collide on chapters_story_slug_unique.
    // The placeholder is replaced with the title slug once, at publish.
    const slug = input.slug
      ? slugify(input.slug)
      : title === "Untitled chapter" || title === "শিরোনামহীন অধ্যায়" || !title
        ? `untitled-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
        : slugify(title);
    const { data, error } = await this.sb
      .from("chapters")
      .insert({
        story_id: storyId,
        title,
        slug,
        body_json: input.body,
        body_text: text,
        // max+1, not count: deleting a non-final chapter used to leave a
        // gap, and the next create collided on chapters_story_position_unique.
        position: existing.reduce((max, c) => Math.max(max, c.position), -1) + 1,
        word_count: countWords(text),
        status: "draft",
      })
      .select()
      .single();
    if (error) throw toAppError(error);
    return data as Chapter;
  }

  async updateChapter(id: string, patch: Partial<ChapterInput & { status: Chapter["status"] }>): Promise<Chapter> {
    const body: Record<string, unknown> = {};
    if (patch.title !== undefined) body.title = patch.title.trim();
    if (patch.slug !== undefined) body.slug = slugify(patch.slug || patch.title || "");
    if (patch.body !== undefined) {
      body.body_json = patch.body;
      const text = docToText(patch.body);
      body.body_text = text;
      body.word_count = countWords(text);
    }
    if (patch.status !== undefined) {
      const { data: prev } = await this.sb
        .from("chapters")
        .select("status, published_at")
        .eq("id", id)
        .maybeSingle();
      const prevPublishedAt = (prev as { published_at?: string | null } | null)?.published_at ?? null;
      body.status = patch.status;
      // Preserve original published_at so republishing does not re-trigger notifications.
      if (patch.status === "published" && !prevPublishedAt) {
        body.published_at = new Date().toISOString();
      }
    }
    const { data, error } = await this.sb.from("chapters").update(body).eq("id", id).select().single();
    if (error) throw toAppError(error);
    return data as Chapter;
  }

  async deleteChapter(id: string): Promise<void> {
    const { error } = await this.sb.from("chapters").delete().eq("id", id);
    if (error) throw toAppError(error);
  }

  /** V4-20: swap positions with the neighbouring chapter. Enforced by the
   * existing chapters_owner_all RLS policy (story author only); no
   * unique constraint on (story_id, position) exists, so the two updates
   * can never collide. Ends are no-ops. */
  async moveChapter(id: string, direction: "up" | "down"): Promise<Chapter> {
    const { data: current, error: curErr } = await this.sb
      .from("chapters")
      .select("*")
      .eq("id", id)
      .single();
    if (curErr) throw toAppError(curErr);
    const { data: siblings, error: sibErr } = await this.sb
      .from("chapters")
      .select("id, position")
      .eq("story_id", (current as Chapter).story_id)
      .order("position", { ascending: true });
    if (sibErr) throw toAppError(sibErr);
    const list = siblings ?? [];
    const idx = list.findIndex((c) => c.id === id);
    const swapIdx = direction === "up" ? idx - 1 : idx + 1;
    if (idx < 0 || swapIdx < 0 || swapIdx >= list.length) return current as Chapter;
    const other = list[swapIdx];
    const curPos = (current as Chapter).position;
    // The (story_id, position) unique constraint rejects a two-step swap:
    // moving the other chapter onto curPos first collides with the position
    // the current chapter still holds. Park the other chapter on a temporary
    // position above every sibling, then complete the swap. Each step keeps
    // positions unique and non-negative. If a later step fails, the error
    // surfaces to the caller and the list refetches server truth; the parked
    // chapter simply sits at the end until the move is retried.
    const tempPos = Math.max(...list.map((c) => c.position)) + 1;
    const { error: e1 } = await this.sb.from("chapters").update({ position: tempPos }).eq("id", other.id);
    if (e1) throw toAppError(e1);
    const { data: moved, error: e2 } = await this.sb
      .from("chapters")
      .update({ position: other.position })
      .eq("id", id)
      .select()
      .single();
    if (e2) throw toAppError(e2);
    const { error: e3 } = await this.sb.from("chapters").update({ position: curPos }).eq("id", other.id);
    if (e3) throw toAppError(e3);
    return moved as Chapter;
  }

  // ------------------------------------------------------------ social
  private async uid(): Promise<string> {
    const s = await this.getSession();
    if (!s) throw new AppError("signInRequired", "Sign in required");
    return s.user.id;
  }

  async isFollowing(authorId: string): Promise<boolean> {
    const me = await this.getSession();
    if (!me) return false;
    const { data } = await this.sb
      .from("follows")
      .select("author_id")
      .eq("follower_id", me.user.id)
      .eq("author_id", authorId)
      .maybeSingle();
    return !!data;
  }

  async toggleFollow(authorId: string): Promise<boolean> {
    const me = await this.uid();
    if (me === authorId) throw new AppError("generic", "You cannot follow yourself");
    const { data } = await this.sb
      .from("follows")
      .select("author_id")
      .eq("follower_id", me)
      .eq("author_id", authorId)
      .maybeSingle();
    if (data) {
      const { error } = await this.sb.from("follows").delete().eq("follower_id", me).eq("author_id", authorId);
      if (error) throw toAppError(error);
      return false;
    }
    const { error } = await this.sb.from("follows").insert({ follower_id: me, author_id: authorId });
    if (error) throw toAppError(error);
    return true;
  }

  async getFollowerCount(authorId: string): Promise<number> {
    const { count, error } = await this.sb.from("follows").select("follower_id", { count: "exact", head: true }).eq("author_id", authorId);
    if (error) throw toAppError(error);
    return count ?? 0;
  }

  async getFollowingCount(userId: string): Promise<number> {
    const { count, error } = await this.sb.from("follows").select("author_id", { count: "exact", head: true }).eq("follower_id", userId);
    if (error) throw toAppError(error);
    return count ?? 0;
  }

  async getFollowing(userId: string): Promise<Profile[]> {
    const { data, error } = await this.sb
      .from("follows")
      .select("author:profiles!follows_author_id_fkey(*)")
      .eq("follower_id", userId);
    if (error) throw toAppError(error);
    return (data ?? []).map((r: any) => r.author as Profile);
  }

  async hasLiked(storyId: string): Promise<boolean> {
    const me = await this.getSession();
    if (!me) return false;
    const { data } = await this.sb.from("likes").select("story_id").eq("user_id", me.user.id).eq("story_id", storyId).maybeSingle();
    return !!data;
  }

  async toggleLike(storyId: string): Promise<boolean> {
    const me = await this.uid();
    const { data } = await this.sb.from("likes").select("story_id").eq("user_id", me).eq("story_id", storyId).maybeSingle();
    if (data) {
      const { error } = await this.sb.from("likes").delete().eq("user_id", me).eq("story_id", storyId);
      if (error) throw toAppError(error);
      return false;
    }
    const { error } = await this.sb.from("likes").insert({ user_id: me, story_id: storyId });
    if (error) throw toAppError(error);
    return true;
  }

  async getLikeCount(storyId: string): Promise<number> {
    const { count, error } = await this.sb.from("likes").select("story_id", { count: "exact", head: true }).eq("story_id", storyId);
    if (error) throw toAppError(error);
    return count ?? 0;
  }

  async isInReadingList(storyId: string): Promise<boolean> {
    const me = await this.getSession();
    if (!me) return false;
    const { data } = await this.sb.from("reading_list").select("story_id").eq("user_id", me.user.id).eq("story_id", storyId).maybeSingle();
    return !!data;
  }

  async toggleReadingList(storyId: string): Promise<boolean> {
    const me = await this.uid();
    const { data } = await this.sb.from("reading_list").select("story_id").eq("user_id", me).eq("story_id", storyId).maybeSingle();
    if (data) {
      const { error } = await this.sb.from("reading_list").delete().eq("user_id", me).eq("story_id", storyId);
      if (error) throw toAppError(error);
      return false;
    }
    const { error } = await this.sb.from("reading_list").insert({ user_id: me, story_id: storyId });
    if (error) throw toAppError(error);
    return true;
  }

  async getReadingList(): Promise<Story[]> {
    const me = await this.uid();
    const { data, error } = await this.sb
      .from("reading_list")
      .select(`story:stories!reading_list_story_id_fkey(${STORY_JOIN})`)
      .eq("user_id", me)
      .order("created_at", { ascending: false });
    if (error) throw toAppError(error);
    const stories = (data ?? []).map((r: any) => mapStory(r.story)).filter(Boolean);
    await this.attachCounts(stories);
    return stories;
  }

  async isFinished(storyId: string): Promise<boolean> {
    const session = await this.getSession();
    if (!session) return false;
    const { data, error } = await this.sb
      .from("finished_stories")
      .select("story_id")
      .eq("user_id", session.user.id)
      .eq("story_id", storyId)
      .maybeSingle();
    if (error) throw toAppError(error);
    return !!data;
  }

  async toggleFinished(storyId: string): Promise<boolean> {
    const me = await this.uid();
    const { data } = await this.sb
      .from("finished_stories")
      .select("story_id")
      .eq("user_id", me)
      .eq("story_id", storyId)
      .maybeSingle();
    if (data) {
      const { error } = await this.sb.from("finished_stories").delete().eq("user_id", me).eq("story_id", storyId);
      if (error) throw toAppError(error);
      return false;
    }
    const { error } = await this.sb.from("finished_stories").insert({ user_id: me, story_id: storyId, is_auto: false });
    if (error) throw toAppError(error);
    return true;
  }

  async getFinishedStories(): Promise<Story[]> {
    const me = await this.uid();
    // Self-heal first: an auto row goes stale when a new chapter is
    // published (or one unmarked) — drop it so the shelf never shows a
    // story whose chapters are not all finished.
    await this.healAutoRows(me);
    const { data, error } = await this.sb
      .from("finished_stories")
      .select(`story:stories!finished_stories_story_id_fkey(${STORY_JOIN})`)
      .eq("user_id", me)
      .order("finished_at", { ascending: false });
    if (error) throw toAppError(error);
    const stories = (data ?? []).map((r: any) => mapStory(r.story)).filter(Boolean);
    await this.attachCounts(stories);
    return stories;
  }

  async getFinishedChapterIds(storyId: string): Promise<string[]> {
    const session = await this.getSession();
    if (!session) return [];
    const { data, error } = await this.sb
      .from("finished_chapters")
      .select("chapter_id")
      .eq("user_id", session.user.id)
      .eq("story_id", storyId);
    if (error) throw toAppError(error);
    return (data ?? []).map((r: any) => r.chapter_id);
  }

  async setChapterFinished(storyId: string, chapterId: string, finished: boolean): Promise<boolean> {
    const me = await this.uid();
    if (finished) {
      const { error } = await this.sb.from("finished_chapters").upsert(
        { user_id: me, story_id: storyId, chapter_id: chapterId },
        { onConflict: "user_id,chapter_id" },
      );
      if (error) throw toAppError(error);
    } else {
      const { error } = await this.sb.from("finished_chapters").delete().eq("user_id", me).eq("chapter_id", chapterId);
      if (error) throw toAppError(error);
    }
    await this.syncStoryFinished(me, storyId);
    return finished;
  }

  async healAutoFinished(storyId: string): Promise<void> {
    const session = await this.getSession();
    if (!session) return;
    await this.healAutoRows(session.user.id, [storyId]);
  }

  /** Re-sync the story mark after a chapter change: all published
   *  chapters finished → ensure a row (auto, unless one already exists);
   *  otherwise remove an auto row only — a manual story mark survives
   *  chapter unmarks. */
  private async syncStoryFinished(me: string, storyId: string): Promise<void> {
    const published = await this.listChapters(storyId, { publishedOnly: true });
    const finished = new Set(await this.finishedChapterIdsFor(me, storyId));
    const allFinished = published.length > 0 && published.every((c) => finished.has(c.id));
    if (allFinished) {
      // Insert-if-absent, never overwrite: a manual mark (is_auto=false)
      // must survive, and two tabs finishing the last chapter at once
      // must not trip a duplicate-key error.
      const { error } = await this.sb.from("finished_stories").upsert(
        { user_id: me, story_id: storyId, is_auto: true },
        { onConflict: "user_id,story_id", ignoreDuplicates: true },
      );
      if (error) throw toAppError(error);
      return;
    }
    const { error } = await this.sb
      .from("finished_stories")
      .delete()
      .eq("user_id", me)
      .eq("story_id", storyId)
      .eq("is_auto", true);
    if (error) throw toAppError(error);
  }

  /** Delete stale auto rows (auto row exists but not every published
   *  chapter is finished). Never inserts. When storyIds is omitted, all
   *  of the reader's auto rows are checked. */
  private async healAutoRows(me: string, storyIds?: string[]): Promise<void> {
    let q = this.sb.from("finished_stories").select("story_id").eq("user_id", me).eq("is_auto", true);
    if (storyIds) q = q.in("story_id", storyIds);
    const { data } = await q;
    for (const row of data ?? []) {
      const published = await this.listChapters(row.story_id, { publishedOnly: true });
      const finished = new Set(await this.finishedChapterIdsFor(me, row.story_id));
      if (!(published.length > 0 && published.every((c) => finished.has(c.id)))) {
        await this.sb.from("finished_stories").delete().eq("user_id", me).eq("story_id", row.story_id).eq("is_auto", true);
      }
    }
  }

  private async finishedChapterIdsFor(me: string, storyId: string): Promise<string[]> {
    const { data, error } = await this.sb
      .from("finished_chapters")
      .select("chapter_id")
      .eq("user_id", me)
      .eq("story_id", storyId);
    if (error) throw toAppError(error);
    return (data ?? []).map((r: any) => r.chapter_id);
  }

  async getProgress(storyId: string): Promise<ReadingProgress | null> {
    const me = await this.getSession();
    if (!me) return null;
    const { data, error } = await this.sb
      .from("reading_progress")
      .select("*")
      .eq("user_id", me.user.id)
      .eq("story_id", storyId)
      .maybeSingle();
    if (error) throw toAppError(error);
    return (data as ReadingProgress) ?? null;
  }

  async saveProgress(storyId: string, chapterId: string | null, position: ReadingPosition): Promise<void> {
    const me = await this.getSession();
    if (!me) return; // guests don't get progress
    const { error } = await this.sb.from("reading_progress").upsert(
      {
        user_id: me.user.id,
        story_id: storyId,
        chapter_id: chapterId,
        scroll_ratio: Math.min(1, Math.max(0, position.scrollRatio)),
        block_index: position.blockIndex ?? null,
        block_offset:
          position.blockOffset == null ? null : Math.min(1, Math.max(0, position.blockOffset)),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,story_id" }
    );
    if (error) throw toAppError(error);
  }

  async removeProgress(storyId: string): Promise<void> {
    const me = await this.uid();
    const { error } = await this.sb
      .from("reading_progress")
      .delete()
      .eq("user_id", me)
      .eq("story_id", storyId);
    if (error) throw toAppError(error);
  }

  async getInProgressStories(): Promise<{ story: Story; progress: ReadingProgress }[]> {
    const me = await this.uid();
    const { data, error } = await this.sb
      .from("reading_progress")
      .select(`*, story:stories!reading_progress_story_id_fkey(${STORY_JOIN})`)
      .eq("user_id", me)
      .order("updated_at", { ascending: false })
      .limit(20);
    if (error) throw toAppError(error);
    // Finished stories leave Continue reading for the Finished shelf. If
    // the lookup fails, show everything rather than breaking the section.
    // Heal auto rows for these stories first, so a story with a newly
    // published (unread) chapter returns to Continue reading.
    let finished = new Set<string>();
    try {
      const ids = (data ?? []).map((r: any) => r.story?.id).filter(Boolean);
      await this.healAutoRows(me, ids);
      const { data: fin } = await this.sb.from("finished_stories").select("story_id").eq("user_id", me);
      finished = new Set((fin ?? []).map((f: any) => f.story_id));
    } catch {
      finished = new Set();
    }
    const out: { story: Story; progress: ReadingProgress }[] = [];
    for (const r of data ?? []) {
      if (!r.story) continue;
      const { story, ...prog } = r;
      if (finished.has(story.id)) continue;
      out.push({ story: mapStory(story), progress: prog as ReadingProgress });
    }
    await this.attachCounts(out.map((o) => o.story));
    return out;
  }

  // ---------------------------------------------------------- comments
  private async hydrateCommentLikes(comments: Comment[]): Promise<Comment[]> {
    if (!comments.length) return comments;
    const ids = comments.map((c) => c.id);
    const session = await this.getSession();
    const me = session?.user.id ?? null;
    const { data, error } = await this.sb
      .from("comment_likes")
      .select("comment_id, user_id")
      .in("comment_id", ids);
    if (error) throw toAppError(error);
    const counts = new Map<string, number>();
    const mine = new Set<string>();
    for (const row of data ?? []) {
      const cid = row.comment_id as string;
      counts.set(cid, (counts.get(cid) ?? 0) + 1);
      if (me && row.user_id === me) mine.add(cid);
    }
    return comments.map((c) => ({
      ...c,
      like_count: counts.get(c.id) ?? 0,
      liked_by_me: mine.has(c.id),
    }));
  }

  async listComments(chapterId: string): Promise<Comment[]> {
    const { data, error } = await this.sb
      .from("comments")
      .select("*, author:profiles!comments_author_id_fkey(*)")
      .eq("chapter_id", chapterId)
      .order("created_at", { ascending: true });
    if (error) throw toAppError(error);
    return this.hydrateCommentLikes((data ?? []).map(mapComment));
  }

  async listStoryComments(storyId: string): Promise<Comment[]> {
    const { data, error } = await this.sb
      .from("comments")
      .select("*, author:profiles!comments_author_id_fkey(*)")
      .eq("story_id", storyId)
      .is("chapter_id", null)
      .order("created_at", { ascending: true });
    if (error) throw toAppError(error);
    return this.hydrateCommentLikes((data ?? []).map(mapComment));
  }

  async createComment(chapterId: string, body: string, parentId?: string | null): Promise<Comment> {
    const me = await this.uid();
    const text = body.trim();
    if (!text) throw new AppError("generic", "Comment is empty");
    if (text.length > 2000) throw new AppError("generic", "Comment too long");
    const { data: ch, error: chErr } = await this.sb
      .from("chapters")
      .select("story_id")
      .eq("id", chapterId)
      .maybeSingle();
    if (chErr) throw toAppError(chErr);
    if (!ch?.story_id) throw new AppError("notFound", "Chapter not found");
    const { data, error } = await this.sb
      .from("comments")
      .insert({
        story_id: ch.story_id,
        chapter_id: chapterId,
        parent_id: parentId ?? null,
        author_id: me,
        body: text,
        status: "visible",
      })
      .select("*, author:profiles!comments_author_id_fkey(*)")
      .single();
    if (error) throw toAppError(error);
    return mapComment(data);
  }

  async createStoryComment(storyId: string, body: string, parentId?: string | null): Promise<Comment> {
    const me = await this.uid();
    const text = body.trim();
    if (!text) throw new AppError("generic", "Comment is empty");
    if (text.length > 2000) throw new AppError("generic", "Comment too long");
    const { data, error } = await this.sb
      .from("comments")
      .insert({
        story_id: storyId,
        chapter_id: null,
        parent_id: parentId ?? null,
        author_id: me,
        body: text,
        status: "visible",
      })
      .select("*, author:profiles!comments_author_id_fkey(*)")
      .single();
    if (error) throw toAppError(error);
    return mapComment(data);
  }

  async deleteComment(id: string): Promise<void> {
    const { error } = await this.sb.from("comments").delete().eq("id", id);
    if (error) throw toAppError(error);
  }

  /** V4-15: owner edit. Enforced by the existing comments_owner_update
   * RLS policy (author-only, visible comments only); edited_at marks it. */
  async updateComment(id: string, body: string): Promise<Comment> {
    const text = body.trim();
    if (!text) throw new AppError("generic", "Comment is empty");
    if (text.length > 2000) throw new AppError("generic", "Comment too long");
    const { data, error } = await this.sb
      .from("comments")
      .update({ body: text, edited_at: new Date().toISOString() })
      .eq("id", id)
      .select("*, author:profiles!comments_author_id_fkey(*)")
      .single();
    if (error) throw toAppError(error);
    const [hydrated] = await this.hydrateCommentLikes([mapComment(data)]);
    return hydrated;
  }

  async toggleCommentLike(commentId: string): Promise<{ liked: boolean; count: number }> {
    const me = await this.uid();
    const { data: existing, error: selErr } = await this.sb
      .from("comment_likes")
      .select("comment_id")
      .eq("comment_id", commentId)
      .eq("user_id", me)
      .maybeSingle();
    if (selErr) throw toAppError(selErr);

    let liked: boolean;
    if (existing) {
      const { error } = await this.sb
        .from("comment_likes")
        .delete()
        .eq("comment_id", commentId)
        .eq("user_id", me);
      if (error) throw toAppError(error);
      liked = false;
    } else {
      const { error } = await this.sb
        .from("comment_likes")
        .insert({ comment_id: commentId, user_id: me });
      if (error) throw toAppError(error);
      liked = true;
    }

    const { count, error: cntErr } = await this.sb
      .from("comment_likes")
      .select("*", { count: "exact", head: true })
      .eq("comment_id", commentId);
    if (cntErr) throw toAppError(cntErr);
    return { liked, count: count ?? 0 };
  }

  async toggleCommentAuthorLove(commentId: string): Promise<boolean> {
    await this.uid();
    const { data, error } = await this.sb.rpc("toggle_comment_author_love", {
      p_comment_id: commentId,
    });
    if (error) {
      if (typeof error.message === "string" && error.message.includes("NOT_AUTHOR")) {
        throw new AppError("notAuthor", error.message);
      }
      throw toAppError(error);
    }
    return data === true;
  }

  async authorHideComment(commentId: string): Promise<void> {
    await this.uid();
    const { error } = await this.sb.rpc("author_hide_comment", {
      p_comment_id: commentId,
    });
    if (error) {
      if (typeof error.message === "string" && error.message.includes("NOT_AUTHOR")) {
        throw new AppError("notAuthor", error.message);
      }
      throw toAppError(error);
    }
  }

  // --------------------------------------------------------- keepsakes (V4-27a)
  /** Display name of the signed-in user, for maker-keepsake snapshots. */
  private async profileDisplayName(): Promise<string> {
    const me = await this.uid();
    const { data } = await this.sb
      .from("profiles")
      .select("display_name")
      .eq("id", me)
      .maybeSingle();
    return (data as { display_name?: string | null } | null)?.display_name ?? "";
  }

  private async snapshotFor(storyId: string): Promise<{
    source_title: string;
    source_author_name: string;
    source_original_author: string | null;
    source_original_title: string | null;
    source_translator_name: string | null;
    source_adapter_name: string | null;
    source_edition: string | null;
  }> {
    const { data: story, error } = await this.sb
      .from("stories")
      .select("title, original_author, original_title, translator_name, adapter_name, edition_source, author:profiles!stories_author_id_fkey(display_name)")
      .eq("id", storyId)
      .single();
    if (error || !story) throw new AppError("notFound", "Story not found");
    return {
      source_title: story.title,
      source_author_name: (story.author as any)?.display_name ?? "",
      source_original_author: story.original_author ?? null,
      source_original_title: story.original_title ?? null,
      source_translator_name: story.translator_name ?? null,
      source_adapter_name: story.adapter_name ?? null,
      source_edition: story.edition_source ?? null,
    };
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
    const me = await this.uid();
    const excerpt = input.excerpt.trim();
    if (!excerpt || excerpt.length > KEEPSAKE_EXCERPT_MAX)
      throw new AppError("invalidInput", "Excerpt must be 1–1000 characters");
    const template = input.template ?? "classic-paper";
    if (!KEEPSAKE_TEMPLATES.includes(template))
      throw new AppError("invalidInput", "Unknown keepsake template");
    if (input.chapterId) {
      const { data: ch } = await this.sb
        .from("chapters")
        .select("story_id")
        .eq("id", input.chapterId)
        .maybeSingle();
      if (!ch || ch.story_id !== input.storyId)
        throw new AppError("invalidInput", "Chapter does not belong to this story");
    }
    const snap =
      input.storyId === null
        ? {
            source_title:
              input.makerTitle?.trim() && input.makerTitle.trim().length > 0
                ? input.makerTitle.trim().slice(0, 200)
                : "",
            source_author_name: await this.profileDisplayName(),
            source_original_author: null,
            source_original_title: null,
            source_translator_name: null,
            source_adapter_name: null,
            source_edition: null,
          }
        : await this.snapshotFor(input.storyId);
    const bgStyle = input.bgStyle === "template" || input.storyId === null ? "template" : "cover";
    const { data, error } = await this.sb
      .from("keepsakes")
      .insert({
        owner_id: me,
        story_id: input.storyId,
        chapter_id: input.chapterId ?? null,
        excerpt,
        template,
        bg_style: bgStyle,
        echo: input.echo?.trim() ? input.echo.trim().slice(0, 2000) : null,
        ...snap,
      })
      .select("*")
      .single();
    if (error) {
      // The source-readability trigger raises a stable prefix.
      if ((error.message ?? "").includes("KEEPSAKE_SOURCE_NOT_READABLE"))
        throw new AppError("keepsakeSourceNotReadable", error.message);
      throw toAppError(error);
    }
    return mapKeepsake(data);
  }

  private async attachKeepsakeCovers(rows: Keepsake[]): Promise<Keepsake[]> {
    const storyIds = [...new Set(rows.map((r) => r.story_id).filter((id): id is string => !!id))];
    if (!storyIds.length) return rows;
    try {
      const { data } = await this.sb.from("stories").select("id, cover_path").in("id", storyIds);
      const map = new Map<string, string | null>();
      for (const s of data ?? []) map.set(s.id as string, (s.cover_path as string | null) ?? null);
      return rows.map((r) => ({
        ...r,
        source_cover_path: r.story_id ? (map.get(r.story_id) ?? null) : null,
      }));
    } catch {
      return rows;
    }
  }

  private async attachPublicKeepsakeCovers(rows: PublicKeepsake[]): Promise<PublicKeepsake[]> {
    const slugs = [...new Set(rows.map((r) => r.source_slug).filter(Boolean))];
    if (!slugs.length) return rows;
    try {
      const { data } = await this.sb
        .from("stories")
        .select("slug, cover_path, author:profiles!stories_author_id_fkey(username)")
        .in("slug", slugs);
      const map = new Map<string, string | null>();
      for (const s of data ?? []) {
        const u = (s as any).author?.username as string | undefined;
        if (u && s.slug) map.set(`${u}:${s.slug}`, (s.cover_path as string | null) ?? null);
      }
      return rows.map((r) => ({
        ...r,
        source_cover_path: map.get(`${r.source_author_username}:${r.source_slug}`) ?? null,
      }));
    } catch {
      return rows;
    }
  }

  private async hydrateKeepsakeLikes<T extends { id: string; like_count?: number; liked_by_me?: boolean }>(
    rows: T[]
  ): Promise<T[]> {
    if (!rows.length) return rows;
    try {
      const ids = rows.map((r) => r.id);
      const session = await this.getSession();
      const me = session?.user.id ?? null;
      const { data, error } = await this.sb
        .from("keepsake_likes")
        .select("keepsake_id, user_id")
        .in("keepsake_id", ids);
      if (error) return rows;
      const counts = new Map<string, number>();
      const mine = new Set<string>();
      for (const row of data ?? []) {
        const kid = row.keepsake_id as string;
        counts.set(kid, (counts.get(kid) ?? 0) + 1);
        if (me && row.user_id === me) mine.add(kid);
      }
      return rows.map((r) => ({
        ...r,
        like_count: counts.get(r.id) ?? 0,
        liked_by_me: mine.has(r.id),
      }));
    } catch {
      return rows;
    }
  }

  async listMyKeepsakes(): Promise<Keepsake[]> {
    const me = await this.uid();
    const { data, error } = await this.sb
      .from("keepsakes")
      .select("*")
      .eq("owner_id", me)
      .order("created_at", { ascending: false });
    if (error) throw toAppError(error);
    const withCovers = await this.attachKeepsakeCovers((data ?? []).map(mapKeepsake));
    const pub = withCovers.filter((k) => k.visibility === "public" && k.status === "active");
    if (!pub.length) return withCovers;
    const likedPub = await this.hydrateKeepsakeLikes(pub);
    const byId = new Map(likedPub.map((k) => [k.id, k]));
    return withCovers.map((k) => byId.get(k.id) ?? k);
  }

  async getKeepsake(id: string): Promise<Keepsake | null> {
    const { data, error } = await this.sb
      .from("keepsakes")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (error) throw toAppError(error);
    if (!data) return null;
    const [hydrated] = await this.attachKeepsakeCovers([mapKeepsake(data)]);
    if (hydrated.visibility === "public" && hydrated.status === "active") {
      const [liked] = await this.hydrateKeepsakeLikes([hydrated]);
      return liked;
    }
    return hydrated;
  }

  async updateKeepsake(
    id: string,
    patch: Partial<Pick<Keepsake, "excerpt" | "template" | "bg_style" | "echo" | "echo_public">>
  ): Promise<Keepsake> {
    const body: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (patch.excerpt !== undefined) {
      const excerpt = patch.excerpt.trim();
      if (!excerpt || excerpt.length > KEEPSAKE_EXCERPT_MAX)
        throw new AppError("invalidInput", "Excerpt must be 1–1000 characters");
      body.excerpt = excerpt;
    }
    if (patch.template !== undefined) {
      if (!KEEPSAKE_TEMPLATES.includes(patch.template))
        throw new AppError("invalidInput", "Unknown keepsake template");
      body.template = patch.template;
    }
    if (patch.bg_style !== undefined) {
      if (patch.bg_style !== "cover" && patch.bg_style !== "template")
        throw new AppError("invalidInput", "Unknown background style");
      body.bg_style = patch.bg_style;
    }
    if (patch.echo !== undefined)
      body.echo = patch.echo?.trim() ? patch.echo.trim().slice(0, 2000) : null;
    if (patch.echo_public !== undefined) body.echo_public = patch.echo_public;
    const { data, error } = await this.sb
      .from("keepsakes")
      .update(body)
      .eq("id", id)
      .select("*")
      .single();
    if (error) throw toAppError(error);
    return mapKeepsake(data);
  }

  async deleteKeepsake(id: string): Promise<void> {
    const { error } = await this.sb.from("keepsakes").delete().eq("id", id);
    if (error) throw toAppError(error);
  }

  async publishKeepsake(id: string): Promise<Keepsake> {
    const { data, error } = await this.sb.rpc("publish_keepsake", {
      p_keepsake_id: id,
    });
    if (error) {
      const msg = error.message ?? "";
      if (msg.includes("KEEPSAKE_NOT_FOUND")) throw new AppError("notFound", msg);
      if (msg.includes("KEEPSAKE_NOT_OWNER")) throw new AppError("notAuthor", msg);
      if (msg.includes("KEEPSAKE_SOURCE_NOT_PUBLIC"))
        throw new AppError("invalidInput", msg);
      if (msg.includes("KEEPSAKE_NOT_ELIGIBLE_NO_LICENCE"))
        throw new AppError("keepsakeNotEligibleLicence", msg);
      if (msg.includes("KEEPSAKE_NOT_ELIGIBLE_NOT_VERIFIED"))
        throw new AppError("keepsakeNotEligibleNotVerified", msg);
      if (msg.includes("KEEPSAKE_NOT_ELIGIBLE"))
        throw new AppError("keepsakeNotEligible", msg);
      throw toAppError(error);
    }
    return mapKeepsake(data);
  }

  async unpublishKeepsake(id: string): Promise<Keepsake> {
    const { data, error } = await this.sb.rpc("unpublish_keepsake", {
      p_keepsake_id: id,
    });
    if (error) {
      const msg = error.message ?? "";
      if (msg.includes("KEEPSAKE_NOT_FOUND")) throw new AppError("notFound", msg);
      if (msg.includes("KEEPSAKE_NOT_OWNER")) throw new AppError("notAuthor", msg);
      throw toAppError(error);
    }
    return mapKeepsake(data);
  }

  async getPublicKeepsake(slug: string): Promise<PublicKeepsake | null> {
    // Filter server-side: the old code downloaded the whole projection
    // and found the slug in JS, on every /k/ page visit.
    const { data, error } = await this.sb.rpc("keepsakes_public").eq("slug", slug).maybeSingle();
    if (error) throw toAppError(error);
    if (!data) return null;
    const [hydrated] = await this.attachPublicKeepsakeCovers([mapPublicKeepsake(data)]);
    const [liked] = await this.hydrateKeepsakeLikes([hydrated]);
    return liked;
  }

  async getKeepsakeLicence(storyId: string): Promise<KeepsakeLicence> {
    const me = await this.uid();
    const { data, error } = await this.sb
      .from("story_keepsake_licence")
      .select("accepted_at, withdrawn_at")
      .eq("story_id", storyId)
      .eq("author_id", me)
      .order("accepted_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw toAppError(error);
    const covered = !!data && !data.withdrawn_at;
    return { covered, accepted_at: covered ? data.accepted_at : null };
  }

  async acceptKeepsakeLicence(storyId: string): Promise<KeepsakeLicence> {
    const me = await this.uid();
    const { data, error } = await this.sb
      .from("story_keepsake_licence")
      .insert({ story_id: storyId, author_id: me, licence_version: "v1" })
      .select("accepted_at")
      .single();
    if (error) throw toAppError(error);
    return { covered: true, accepted_at: data.accepted_at };
  }

  async withdrawKeepsakeLicence(storyId: string): Promise<KeepsakeLicence> {
    const me = await this.uid();
    const { error } = await this.sb
      .from("story_keepsake_licence")
      .update({ withdrawn_at: new Date().toISOString() })
      .eq("story_id", storyId)
      .eq("author_id", me)
      .is("withdrawn_at", null);
    if (error) throw toAppError(error);
    return { covered: false, accepted_at: null };
  }

  async restrictKeepsake(id: string): Promise<Keepsake> {
    return this.moderateKeepsakeRpc(id, "restricted");
  }

  async restoreKeepsake(id: string): Promise<Keepsake> {
    return this.moderateKeepsakeRpc(id, "active");
  }

  private async moderateKeepsakeRpc(id: string, status: string): Promise<Keepsake> {
    const { data, error } = await this.sb.rpc("moderate_keepsake", {
      p_keepsake_id: id,
      p_status: status,
    });
    if (error) {
      const msg = error.message ?? "";
      if (msg.includes("KEEPSAKE_NOT_FOUND")) throw new AppError("notFound", msg);
      if (msg.includes("KEEPSAKE_NOT_MODERATOR")) throw new AppError("notModerator", msg);
      throw toAppError(error);
    }
    return mapKeepsake(data);
  }

  async listPublicKeepsakes(limit?: number): Promise<PublicKeepsake[]> {
    // Newest first, so a limit means "latest N" (the homepage strip) —
    // not an arbitrary slice of an unordered whole-table download.
    let q = this.sb.rpc("keepsakes_public").order("published_at", { ascending: false });
    if (limit !== undefined) q = q.limit(limit);
    const { data, error } = await q;
    if (error) throw toAppError(error);
    const withCovers = await this.attachPublicKeepsakeCovers((data ?? []).map((r: any) => mapPublicKeepsake(r)));
    return this.hydrateKeepsakeLikes(withCovers);
  }

  /** Author Keepsakes tab: the keeper's own public cards, newest first.
   * The .eq filter only subsets the projection's rows — it cannot add
   * a row the unfiltered projection would not return (Argon 2026-10-31). */
  async listPublicKeepsakesByKeeper(keeperId: string, limit?: number): Promise<PublicKeepsake[]> {
    let q = this.sb.rpc("keepsakes_public").eq("keeper_id", keeperId).order("published_at", { ascending: false });
    if (limit !== undefined) q = q.limit(limit);
    const { data, error } = await q;
    if (error) throw toAppError(error);
    const withCovers = await this.attachPublicKeepsakeCovers((data ?? []).map((r: any) => mapPublicKeepsake(r)));
    return this.hydrateKeepsakeLikes(withCovers);
  }

  /** Story-page keepsakes: public cards sourced from one specific story, newest first. */
  async listPublicKeepsakesByStory(
    authorUsername: string,
    storySlug: string,
    limit?: number
  ): Promise<PublicKeepsake[]> {
    let q = this.sb
      .rpc("keepsakes_public")
      .eq("source_author_username", authorUsername)
      .eq("source_slug", storySlug)
      .order("published_at", { ascending: false });
    if (limit !== undefined) q = q.limit(limit);
    const { data, error } = await q;
    if (error) throw toAppError(error);
    const withCovers = await this.attachPublicKeepsakeCovers((data ?? []).map((r: any) => mapPublicKeepsake(r)));
    return this.hydrateKeepsakeLikes(withCovers);
  }

  async toggleKeepsakeLike(keepsakeId: string): Promise<{ liked: boolean; count: number }> {
    const me = await this.uid();
    const { data: existing, error: selErr } = await this.sb
      .from("keepsake_likes")
      .select("keepsake_id")
      .eq("keepsake_id", keepsakeId)
      .eq("user_id", me)
      .maybeSingle();
    if (selErr) throw toAppError(selErr);

    let liked: boolean;
    if (existing) {
      const { error } = await this.sb
        .from("keepsake_likes")
        .delete()
        .eq("keepsake_id", keepsakeId)
        .eq("user_id", me);
      if (error) throw toAppError(error);
      liked = false;
    } else {
      const { error } = await this.sb
        .from("keepsake_likes")
        .insert({ keepsake_id: keepsakeId, user_id: me });
      if (error) throw toAppError(error);
      liked = true;
    }

    const { count, error: cntErr } = await this.sb
      .from("keepsake_likes")
      .select("*", { count: "exact", head: true })
      .eq("keepsake_id", keepsakeId);
    if (cntErr) throw toAppError(cntErr);
    return { liked, count: count ?? 0 };
  }

  // ------------------------------------------- notification helpers
  private async prefsOf(userId: string): Promise<Required<NotificationPrefs>> {
    const { data } = await this.sb
      .from("notification_prefs")
      .select("prefs")
      .eq("user_id", userId)
      .maybeSingle();
    return resolveNotificationPrefs((data as { prefs?: NotificationPrefs } | null)?.prefs);
  }

  private async pushNotification(
    userId: string,
    type: NotificationType,
    data: Record<string, string>,
    link: string | null
  ): Promise<void> {
    // Creation goes through the hardened SECURITY DEFINER function
    // (migration 20261016140001); clients can no longer insert rows directly.
    const { error } = await this.sb.rpc("notify_user", {
      p_user_id: userId,
      p_type: type,
      p_data: data,
      p_link: link,
    });
    if (error) throw toAppError(error);
  }

  /** Best-effort: notification failures must never break the main action. */
  private async tryNotify(fn: () => Promise<unknown>): Promise<void> {
    try {
      await fn();
    } catch {
      /* notifications are auxiliary */
    }
  }

  private async moderatorIds(): Promise<string[]> {
    const { data } = await this.sb.from("profiles").select("id").in("role", ["moderator", "admin"]);
    return ((data ?? []) as { id: string }[]).map((r) => r.id);
  }

  private async notifyModerators(
    type: Extract<NotificationType, "report_received" | "appeal_submitted">,
    data: Record<string, string>,
    link: string | null
  ): Promise<void> {
    const ids = await this.moderatorIds();
    for (const id of ids) {
      if (!(await this.prefsOf(id)).moderator_alerts) continue;
      await this.pushNotification(id, type, data, link);
    }
  }

  private async notifyContentAuthor(
    kind: Extract<NotificationType, "content_hidden" | "content_restored">,
    targetType: ReportTarget,
    targetId: string,
    authorId: string,
    extra: Record<string, string> = {}
  ): Promise<void> {
    if (!(await this.prefsOf(authorId)).moderation_updates) return;
    const t = await this.resolveReportTarget(targetType, targetId).catch(() => null);
    await this.pushNotification(authorId, kind, { targetType, targetLabel: t?.label ?? targetType, ...extra }, t?.url ?? null);
  }

  async sendAdminMessage(username: string, title: string, body: string, link?: string | null): Promise<void> {
    const clean = username.trim().replace(/^@+/, "").toLowerCase();
    const profile = await this.getProfileByUsername(clean);
    if (!profile) throw new AppError("notFound", "User not found");
    await this.pushNotification(
      profile.id,
      "admin_message",
      { title: title.trim(), body: body.trim() },
      link?.trim() ? link.trim() : null
    );
  }

  async listSentMessages(opts?: { limit?: number }): Promise<SentMessage[]> {
    const me = await this.uid();
    const { data, error } = await this.sb
      .from("notifications")
      .select("id, user_id, sender_id, data, link, created_at, recipient:profiles!notifications_user_id_fkey(id, username, display_name, avatar_path)")
      .eq("sender_id", me)
      .eq("type", "admin_message")
      .order("created_at", { ascending: false })
      .limit(opts?.limit ?? 50);
    if (error) throw toAppError(error);
    return (data ?? []).map((row: any) => ({
      id: row.id,
      recipient_id: row.user_id,
      sender_id: row.sender_id,
      title: row.data?.title ?? "",
      body: row.data?.body ?? "",
      link: row.link ?? null,
      created_at: row.created_at,
      recipient: row.recipient ?? undefined,
    }));
  }

  async ensureWriterWeeklyDigest(): Promise<boolean> {
    const session = await this.getSession();
    if (!session) return false;
    const { data, error } = await this.sb.rpc("ensure_writer_weekly_digest");
    if (error) return false;
    return Boolean(data);
  }

  async getMyReadingDaysThisWeek(): Promise<string[]> {
    const session = await this.getSession();
    if (!session) return [];
    const { data, error } = await this.sb.rpc("get_my_reading_days_this_week");
    if (error || !Array.isArray(data)) return [];
    return data
      .map((r: { read_day?: string }) => String(r.read_day ?? "").slice(0, 10))
      .filter((d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d));
  }

  async getMyReadingActivity(days = 30): Promise<ReadingDayActivity[]> {
    const session = await this.getSession();
    if (!session) return [];
    const safeDays = Math.max(1, Math.min(60, Math.floor(days)));
    const { data, error } = await this.sb.rpc("get_my_reading_activity", { p_days: safeDays });
    if (error || !Array.isArray(data)) return [];
    const byDate = new Map<string, ReadingDayEntry[]>();
    for (const row of data as Array<{
      read_day?: string;
      story_id?: string;
      story_title?: string;
      story_slug?: string;
      author_username?: string;
      chapter_id?: string | null;
      chapter_title?: string | null;
      chapter_slug?: string | null;
      active_seconds?: number;
    }>) {
      const date = String(row.read_day ?? "").slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !row.story_id || !row.story_title) continue;
      const seconds =
        typeof row.active_seconds === "number" && Number.isFinite(row.active_seconds) && row.active_seconds > 0
          ? Math.floor(row.active_seconds)
          : 0;
      const entry: ReadingDayEntry = {
        storyId: row.story_id,
        storyTitle: row.story_title,
        storySlug: row.story_slug ?? "",
        authorUsername: row.author_username ?? "",
        chapterId: row.chapter_id ?? null,
        chapterTitle: row.chapter_title ?? null,
        chapterSlug: row.chapter_slug ?? null,
        seconds,
        minutes: seconds > 0 ? Math.max(1, Math.round(seconds / 60)) : 1,
      };
      const list = byDate.get(date) ?? [];
      list.push(entry);
      byDate.set(date, list);
    }
    return [...byDate.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([date, entries]) => {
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
    const { data, error } = await this.sb
      .from("anthologies")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) return [];
    return (data ?? []) as Anthology[];
  }

  async getAnthologyBySlug(slug: string): Promise<Anthology | null> {
    const { data, error } = await this.sb
      .from("anthologies")
      .select("*")
      .eq("slug", slug)
      .maybeSingle();
    if (error) return null;
    return (data as Anthology) ?? null;
  }

  async createAnthology(input: AnthologyInput): Promise<Anthology> {
    const me = await this.uid();
    const { data, error } = await this.sb
      .from("anthologies")
      .insert({
        slug: input.slug.trim().toLowerCase(),
        title_bn: input.title_bn.trim(),
        title_en: input.title_en.trim(),
        theme_bn: input.theme_bn.trim(),
        theme_en: input.theme_en.trim(),
        prize_text_bn: input.prize_text_bn.trim(),
        prize_text_en: input.prize_text_en.trim(),
        deadline: input.deadline,
        status: "open",
        created_by: me,
      })
      .select("*")
      .single();
    if (error) throw toAppError(error);
    return data as Anthology;
  }

  async updateAnthology(
    id: string,
    patch: Partial<AnthologyInput & { status: AnthologyStatus }>
  ): Promise<Anthology> {
    const clean: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (patch.slug !== undefined) clean.slug = patch.slug.trim().toLowerCase();
    if (patch.title_bn !== undefined) clean.title_bn = patch.title_bn.trim();
    if (patch.title_en !== undefined) clean.title_en = patch.title_en.trim();
    if (patch.theme_bn !== undefined) clean.theme_bn = patch.theme_bn.trim();
    if (patch.theme_en !== undefined) clean.theme_en = patch.theme_en.trim();
    if (patch.prize_text_bn !== undefined) clean.prize_text_bn = patch.prize_text_bn.trim();
    if (patch.prize_text_en !== undefined) clean.prize_text_en = patch.prize_text_en.trim();
    if (patch.deadline !== undefined) clean.deadline = patch.deadline;
    if (patch.status !== undefined) clean.status = patch.status;
    const { data, error } = await this.sb
      .from("anthologies")
      .update(clean)
      .eq("id", id)
      .select("*")
      .single();
    if (error) throw toAppError(error);
    return data as Anthology;
  }

  async deleteAnthology(id: string): Promise<void> {
    const rpc = await this.sb.rpc("delete_anthology", { p_anthology_id: id });
    if (!rpc.error) return;
    const msg = typeof rpc.error.message === "string" ? rpc.error.message : "";
    const isMissingRpc =
      rpc.error.code === "PGRST202" ||
      rpc.error.code === "42883" ||
      /could not find the function|does not exist/i.test(msg);
    if (isMissingRpc) {
      const { error } = await this.sb.from("anthologies").delete().eq("id", id);
      if (error) throw toAppError(error);
      return;
    }
    if (msg.includes("NOT_MODERATOR")) throw new AppError("notModerator", msg);
    if (msg.includes("NOT_FOUND")) throw new AppError("notFound", msg);
    throw toAppError(rpc.error);
  }

  async getAnthologyWinCounts(userIds: string[]): Promise<Record<string, number>> {
    const unique = [...new Set(userIds.filter(Boolean))];
    if (!unique.length) return {};
    const { data, error } = await this.sb.rpc("get_anthology_win_counts", {
      p_user_ids: unique,
    });
    if (error || !Array.isArray(data)) return {};
    const out: Record<string, number> = {};
    for (const row of data as Array<{ user_id?: string; win_count?: number }>) {
      if (row.user_id && typeof row.win_count === "number" && row.win_count > 0) {
        out[row.user_id] = row.win_count;
      }
    }
    return out;
  }

  async listAnthologySubmissions(anthologyId: string): Promise<AnthologySubmission[]> {
    const { data, error } = await this.sb
      .from("anthology_submissions")
      .select(`*, story:stories(${STORY_JOIN}), author:profiles!anthology_submissions_author_id_fkey(*)`)
      .eq("anthology_id", anthologyId)
      .order("is_winner", { ascending: false })
      .order("winner_rank", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: true });
    if (error) return [];
    const rows = (data ?? []).map((r: any) => ({
      id: r.id,
      anthology_id: r.anthology_id,
      story_id: r.story_id,
      author_id: r.author_id,
      note: r.note ?? "",
      is_winner: Boolean(r.is_winner),
      winner_rank: r.winner_rank ?? null,
      picked_at: r.picked_at ?? null,
      created_at: r.created_at,
      story: r.story ? mapStory(r.story) : undefined,
      author: r.author ?? undefined,
    })) as AnthologySubmission[];
    const stories = rows.map((r) => r.story).filter((s): s is Story => !!s);
    if (stories.length) await this.attachCounts(stories).catch(() => {});
    return rows;
  }

  async listWriterLeaderboard(limit = 50): Promise<WriterLeaderboardEntry[]> {
    const capped = Math.max(1, Math.min(Math.floor(limit), 100));
    const rpc = await this.sb.rpc("get_writer_leaderboard", { p_limit: capped });
    if (!rpc.error && Array.isArray(rpc.data)) {
      return (rpc.data as Array<{
        user_id: string;
        username: string;
        display_name: string;
        bio: string;
        avatar_path: string | null;
        locale: "bn" | "en";
        role: "reader" | "moderator" | "admin";
        created_at: string;
        updated_at: string;
        story_count: number;
        total_views: number;
        total_likes: number;
        follower_count: number;
        anthology_wins: number;
        featured_count: number;
        score: number;
      }>).map((r) => ({
        profile: {
          id: r.user_id,
          username: r.username,
          display_name: r.display_name,
          bio: r.bio ?? "",
          avatar_path: r.avatar_path ?? null,
          locale: r.locale ?? "bn",
          role: r.role ?? "reader",
          created_at: r.created_at,
          updated_at: r.updated_at,
        },
        story_count: Number(r.story_count ?? 0),
        total_views: Number(r.total_views ?? 0),
        total_likes: Number(r.total_likes ?? 0),
        follower_count: Number(r.follower_count ?? 0),
        anthology_wins: Number(r.anthology_wins ?? 0),
        featured_count: Number(r.featured_count ?? 0),
        score: Number(r.score ?? 0),
      }));
    }
    // Pre-migration fallback: aggregate active public non-classic stories.
    const { stories } = await this.listStories({ limit: 200 });
    const byAuthor = new Map<string, { profile: Profile; story_count: number; total_views: number; total_likes: number; featured_count: number }>();
    for (const s of stories) {
      if (!s.author || s.author.username.toLowerCase() === "golponeer") continue;
      if ((s.origin_type ?? "original") === "classic" || s.pd_verified) continue;
      const cur = byAuthor.get(s.author_id) ?? {
        profile: s.author,
        story_count: 0,
        total_views: 0,
        total_likes: 0,
        featured_count: 0,
      };
      cur.story_count += 1;
      cur.total_views += Number(s.view_count ?? 0);
      cur.total_likes += Number(s.like_count ?? 0);
      if (s.featured_position != null) cur.featured_count += 1;
      byAuthor.set(s.author_id, cur);
    }
    const winCounts = await this.getAnthologyWinCounts([...byAuthor.keys()]).catch(() => ({} as Record<string, number>));
    return [...byAuthor.values()]
      .map((row) => {
        const anthology_wins = Object.hasOwn(winCounts, row.profile.id) ? winCounts[row.profile.id] : 0;
        const score =
          anthology_wins * 500 +
          row.featured_count * 120 +
          row.total_likes * 5 +
          row.total_views +
          row.story_count * 25;
        return {
          ...row,
          follower_count: 0,
          anthology_wins,
          score,
        };
      })
      .sort((a, b) => b.score - a.score || b.anthology_wins - a.anthology_wins || b.story_count - a.story_count)
      .slice(0, capped);
  }

  async submitToAnthology(anthologyId: string, storyId: string, note = ""): Promise<AnthologySubmission> {
    const me = await this.uid();
    const { data: st } = await this.sb
      .from("stories")
      .select("origin_type, pd_verified")
      .eq("id", storyId)
      .maybeSingle();
    const meta = st as { origin_type?: string | null; pd_verified?: boolean | null } | null;
    if (meta && ((meta.origin_type ?? "original") !== "original" || meta.pd_verified === true)) {
      throw new AppError("anthologyOriginalOnly", "Only original stories can be submitted to anthologies.");
    }
    const { data, error } = await this.sb
      .from("anthology_submissions")
      .insert({
        anthology_id: anthologyId,
        story_id: storyId,
        author_id: me,
        note: note.trim().slice(0, 500),
      })
      .select("*")
      .single();
    if (error) throw toAppError(error);
    return data as AnthologySubmission;
  }

  async withdrawAnthologySubmission(submissionId: string): Promise<void> {
    await this.uid();
    const { error } = await this.sb
      .from("anthology_submissions")
      .delete()
      .eq("id", submissionId);
    if (error) throw toAppError(error);
  }

  async setAnthologyWinner(submissionId: string, isWinner: boolean, rank?: number | null): Promise<void> {
    await this.uid();
    const { error } = await this.sb
      .from("anthology_submissions")
      .update({
        is_winner: isWinner,
        winner_rank: isWinner ? (rank ?? null) : null,
        picked_at: isWinner ? new Date().toISOString() : null,
      })
      .eq("id", submissionId);
    if (error) throw toAppError(error);
  }

  async getUserBadges(userIds: string[]): Promise<Record<string, UserBadgeId[]>> {
    const unique = [...new Set(userIds.filter(Boolean))];
    if (!unique.length) return {};
    const { data, error } = await this.sb.rpc("get_user_badges", { p_user_ids: unique });
    if (error) return {};
    const out: Record<string, UserBadgeId[]> = {};
    for (const row of (data ?? []) as { user_id: string; badges: string[] | null }[]) {
      out[row.user_id] = sortUserBadges(row.badges ?? []);
    }
    return out;
  }

  // ----------------------------------------------------------- reports
  async createReport(targetType: ReportTarget, targetId: string, reason: string, details: string): Promise<Report> {
    const me = await this.uid();
    const { data, error } = await this.sb
      .from("reports")
      .insert({ reporter_id: me, target_type: targetType, target_id: targetId, reason: reason.trim().slice(0, 120), details: details.trim().slice(0, 2000), status: "open" })
      .select()
      .single();
    if (error) throw toAppError(error);
    const report = data as Report;
    await this.tryNotify(async () => {
      const target = await this.resolveReportTarget(targetType, targetId).catch(() => null);
      await this.notifyModerators("report_received", {
        targetType,
        reason: report.reason,
        targetLabel: target?.label ?? "",
      }, "/admin/reports");
    });
    return report;
  }

  async listReports(status?: ReportStatus): Promise<Report[]> {
    let q = this.sb.from("reports").select("*").order("created_at", { ascending: false }).limit(100);
    if (status) q = q.eq("status", status);
    const { data, error } = await q;
    if (error) throw toAppError(error);
    return (data ?? []) as Report[];
  }

  async updateReport(id: string, status: ReportStatus): Promise<Report> {
    const me = await this.uid();
    const patch: Record<string, unknown> = { status };
    if (status === "resolved" || status === "dismissed") {
      patch.resolved_at = new Date().toISOString();
      patch.resolved_by = me;
    }
    const { data, error } = await this.sb.from("reports").update(patch).eq("id", id).select().single();
    if (error) throw toAppError(error);
    const report = data as Report;
    if (status === "in_review" || status === "resolved" || status === "dismissed") {
      await this.tryNotify(async () => {
        if (!(await this.prefsOf(report.reporter_id)).report_updates) return;
        const target = await this.resolveReportTarget(report.target_type, report.target_id).catch(() => null);
        await this.pushNotification(report.reporter_id, "report_update", {
          targetLabel: target?.label ?? report.target_type,
          status,
        }, target?.url ?? null);
      });
    }
    return report;
  }

  // -------------------------------------------------------- moderation
  /** Moderator-only health numbers (V4-12), served by a SECURITY DEFINER
   * function: story_views has no direct read policy by design, so the
   * function counts it server-side and refuses non-moderators itself. */
  async getAdminMetrics(): Promise<AdminMetrics> {
    const { data, error } = await this.sb.rpc("get_admin_metrics");
    if (error) throw toAppError(error);
    return data as AdminMetrics;
  }

  async listModerationEvents(targetType?: ReportTarget, targetId?: string): Promise<ModerationEvent[]> {
    let q = this.sb
      .from("moderation_events")
      .select("*, moderator:profiles!moderation_events_moderator_id_fkey(*)")
      .order("created_at", { ascending: false })
      .limit(100);
    if (targetType) q = q.eq("target_type", targetType);
    if (targetId) q = q.eq("target_id", targetId);
    const { data, error } = await q;
    if (error) throw toAppError(error);
    return (data ?? []).map(mapEvent);
  }

  async logModerationEvent(action: string, targetType: ReportTarget, targetId: string, details: Record<string, unknown>): Promise<ModerationEvent> {
    const me = await this.uid();
    const { data, error } = await this.sb
      .from("moderation_events")
      .insert({ moderator_id: me, action, target_type: targetType, target_id: targetId, details })
      .select()
      .single();
    if (error) throw toAppError(error);
    return data as ModerationEvent;
  }

  async moderateStory(id: string, status: "hidden" | "ongoing" | "complete"): Promise<boolean> {
    const me = await this.uid();
    const before = await this.getStory(id);
    const enteringPublic =
      (status === "ongoing" || status === "complete") &&
      before?.status !== "ongoing" && before?.status !== "complete";
    if (enteringPublic) await this.requirePublishable(id);
    const { error } = await this.sb.from("stories").update({ status }).eq("id", id);
    if (error) throw toAppError(error);
    await this.logModerationEvent(status === "hidden" ? "hide_story" : "restore_story", "story", id, { from: before?.status ?? null, to: status, by: me });
    if (status === "hidden" && before?.author_id) {
      await this.tryNotify(() => this.notifyContentAuthor("content_hidden", "story", id, before.author_id));
    }
    if (status !== "hidden") {
      // Restore: recreate the public thumbnails now (moderator session),
      // so guests get the CDN copy immediately instead of the signed
      // fallback. Best-effort: the next owner/moderator view backfills
      // anyway if this fails.
      if (before?.cover_path) {
        this.ensureCoverThumbnail({ id, author_id: before.author_id, cover_path: before.cover_path, status }, { force: true, moderator: true }).catch(() => {});
        this.ensureCoverThumbnailSmall({ id, author_id: before.author_id, cover_path: before.cover_path, status }, { force: true, moderator: true }).catch(() => {});
        this.ensureCoverThumbnailXs({ id, author_id: before.author_id, cover_path: before.cover_path, status }, { force: true, moderator: true }).catch(() => {});
      }
      return true;
    }
    // DB update first, then best-effort public-thumb cleanup (Argon Q2).
    // A restore re-creates the thumb via backfill on next owner view.
    return this.removePublicThumb(before?.cover_path ?? null);
  }

  /** Admin retry for a failed hide cleanup (Argon Q8a gap): re-runs the
   * same one-retry removal for the story's current cover_path, without
   * touching the story row. Returns true when there is nothing to clean
   * or removal succeeded, false when it still failed. Moderators can
   * run it any time the story is hidden — the original Hide button is
   * gone by then, and the failure note alone gave them no second try. */
  async retryPublicThumbCleanup(id: string): Promise<boolean> {
    const story = await this.getStory(id);
    return this.removePublicThumb(story?.cover_path ?? null);
  }

  async moderateChapter(id: string, status: "hidden" | "published"): Promise<void> {
    const me = await this.uid();
    const before = await this.getChapter(id);
    const { error } = await this.sb.from("chapters").update({ status }).eq("id", id);
    if (error) throw toAppError(error);
    await this.logModerationEvent(status === "hidden" ? "hide_chapter" : "restore_chapter", "chapter", id, { to: status, by: me });
    if (status === "hidden" && before?.story?.author_id) {
      const storyGonePublic =
        (before.story.status === "ongoing" || before.story.status === "complete") &&
        (await this.publishedChapterCount(before.story.id)) === 0;
      await this.tryNotify(() => this.notifyContentAuthor(
        "content_hidden", "chapter", id, before.story!.author_id,
        storyGonePublic ? { storyHidden: "true" } : {}
      ));
    }
  }

  async moderateComment(id: string, status: "hidden" | "removed" | "visible"): Promise<void> {
    const me = await this.uid();
    const { data: before } = await this.sb.from("comments").select("author_id").eq("id", id).maybeSingle();
    const { error } = await this.sb.from("comments").update({ status }).eq("id", id);
    if (error) throw toAppError(error);
    await this.logModerationEvent("moderate_comment", "comment", id, { to: status, by: me });
    const authorId = (before as { author_id: string } | null)?.author_id;
    if (status === "hidden" && authorId) {
      await this.tryNotify(() => this.notifyContentAuthor("content_hidden", "comment", id, authorId));
    }
  }

  /** Pre-hide status from the audit trail (for restoring stories). */
  private async preHideStatus(targetId: string): Promise<"ongoing" | "complete"> {
    const { data } = await this.sb
      .from("moderation_events")
      .select("details")
      .eq("action", "hide_story")
      .eq("target_id", targetId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const from = (data as { details?: { from?: string } } | null)?.details?.from;
    return from === "complete" ? "complete" : "ongoing";
  }

  async restoreStory(id: string): Promise<void> {
    const me = await this.uid();
    const before = await this.getStory(id);
    if (!before) throw new AppError("notFound", "Story not found");
    if (before.status !== "hidden") throw new AppError("generic", "Story is not hidden");
    const to = await this.preHideStatus(id);
    await this.requirePublishable(id);
    const { error } = await this.sb.from("stories").update({ status: to }).eq("id", id);
    if (error) throw toAppError(error);
    await this.logModerationEvent("restore_story", "story", id, { from: "hidden", to, by: me });
    await this.tryNotify(() => this.notifyContentAuthor("content_restored", "story", id, before.author_id));
  }

  async restoreChapter(id: string): Promise<void> {
    const me = await this.uid();
    const before = await this.getChapter(id);
    if (!before) throw new AppError("notFound", "Chapter not found");
    if (before.status !== "hidden") throw new AppError("generic", "Chapter is not hidden");
    const { error } = await this.sb.from("chapters").update({ status: "published" }).eq("id", id);
    if (error) throw toAppError(error);
    await this.logModerationEvent("restore_chapter", "chapter", id, { from: "hidden", to: "published", by: me });
    if (before.story?.author_id) {
      await this.tryNotify(() => this.notifyContentAuthor("content_restored", "chapter", id, before.story!.author_id));
    }
  }

  async restoreComment(id: string): Promise<void> {
    const me = await this.uid();
    const { data: before } = await this.sb.from("comments").select("status, author_id").eq("id", id).maybeSingle();
    const row = before as { status: string; author_id: string } | null;
    if (!row) throw new AppError("notFound", "Comment not found");
    if (row.status !== "hidden") throw new AppError("generic", "Comment is not hidden");
    const { error } = await this.sb.from("comments").update({ status: "visible" }).eq("id", id);
    if (error) throw toAppError(error);
    await this.logModerationEvent("moderate_comment", "comment", id, { from: "hidden", to: "visible", by: me });
    await this.tryNotify(() => this.notifyContentAuthor("content_restored", "comment", id, row.author_id));
  }

  // ------------------------------------------------------------ appeals
  private async appealTargetOwner(
    targetType: AppealTarget,
    targetId: string
  ): Promise<{ ownerId: string; hidden: boolean }> {
    if (targetType === "story") {
      const { data } = await this.sb.from("stories").select("author_id, status").eq("id", targetId).maybeSingle();
      const s = data as { author_id: string; status: string } | null;
      return { ownerId: s?.author_id ?? "", hidden: s?.status === "hidden" };
    }
    const { data } = await this.sb
      .from("chapters")
      .select("status, story:stories!chapters_story_id_fkey(author_id)")
      .eq("id", targetId)
      .maybeSingle();
    const c = data as { status: string; story: { author_id: string } } | null;
    return { ownerId: c?.story?.author_id ?? "", hidden: c?.status === "hidden" };
  }

  async createAppeal(targetType: AppealTarget, targetId: string, reason: string): Promise<Appeal> {
    const me = await this.uid();
    const text = reason.trim();
    if (!text) throw new AppError("generic", "Please give a reason");
    if (text.length > 1000) throw new AppError("generic", "Reason too long");
    const t = await this.appealTargetOwner(targetType, targetId);
    if (!t.ownerId) throw new AppError("notFound", "Content not found");
    if (t.ownerId !== me) throw new AppError("notAuthor", "Only the author can appeal");
    if (!t.hidden) throw new AppError("generic", "Only hidden content can be appealed");
    const { data, error } = await this.sb
      .from("appeals")
      .insert({ author_id: me, target_type: targetType, target_id: targetId, reason: text })
      .select()
      .single();
    if (error) throw toAppError(error);
    const appeal = data as Appeal;
    await this.tryNotify(async () => {
      const target = await this.resolveReportTarget(targetType, targetId).catch(() => null);
      const { data: writer } = await this.sb.from("profiles").select("display_name").eq("id", me).maybeSingle();
      await this.notifyModerators("appeal_submitted", {
        authorName: (writer as { display_name: string } | null)?.display_name ?? "",
        targetLabel: target?.label ?? targetType,
      }, "/admin/reports");
    });
    return this.withAppealContext(appeal);
  }

  private withAppealContext(a: Appeal): Appeal {
    // target_label/url are resolved lazily by callers via resolveReportTarget
    return { ...a };
  }

  private async attachAppealContext(appeals: Appeal[]): Promise<Appeal[]> {
    return Promise.all(
      appeals.map(async (a) => {
        const target = await this.resolveReportTarget(a.target_type, a.target_id).catch(() => null);
        const { data: author } = await this.sb.from("profiles").select("*").eq("id", a.author_id).maybeSingle();
        return { ...a, author: (author as Profile | null) ?? undefined, target_label: target?.label, target_url: target?.url ?? null };
      })
    );
  }

  async listMyAppeals(): Promise<Appeal[]> {
    const me = await this.uid();
    const { data, error } = await this.sb
      .from("appeals")
      .select("*")
      .eq("author_id", me)
      .order("created_at", { ascending: false });
    if (error) throw toAppError(error);
    return this.attachAppealContext((data ?? []).map(mapAppeal));
  }

  async listAppeals(status?: AppealStatus): Promise<Appeal[]> {
    let q = this.sb.from("appeals").select("*, author:profiles!appeals_author_id_fkey(*)").order("created_at", { ascending: false }).limit(100);
    if (status) q = q.eq("status", status);
    const { data, error } = await q;
    if (error) throw toAppError(error);
    const appeals = (data ?? []).map(mapAppeal);
    return Promise.all(
      appeals.map(async (a) => {
        const target = await this.resolveReportTarget(a.target_type, a.target_id).catch(() => null);
        return { ...a, target_label: target?.label, target_url: target?.url ?? null };
      })
    );
  }

  async decideAppeal(id: string, decision: "approved" | "declined", note: string): Promise<Appeal> {
    const me = await this.uid();
    const { data: existing } = await this.sb.from("appeals").select("status").eq("id", id).maybeSingle();
    if (!existing) throw new AppError("notFound", "Appeal not found");
    if ((existing as { status: string }).status !== "pending") throw new AppError("generic", "Appeal already decided");
    const now = new Date().toISOString();
    const { data, error } = await this.sb
      .from("appeals")
      .update({ status: decision, decision_note: note.trim().slice(0, 1000), decided_by: me, decided_at: now })
      .eq("id", id)
      .select()
      .single();
    if (error) throw toAppError(error);
    const appeal = data as Appeal;
    await this.logModerationEvent(
      decision === "approved" ? "appeal_approved" : "appeal_declined",
      appeal.target_type,
      appeal.target_id,
      { appeal_id: appeal.id, note: appeal.decision_note, by: me }
    );
    await this.tryNotify(async () => {
      if (!(await this.prefsOf(appeal.author_id)).moderation_updates) return;
      const target = await this.resolveReportTarget(appeal.target_type, appeal.target_id).catch(() => null);
      await this.pushNotification(appeal.author_id, "appeal_decision", {
        targetLabel: target?.label ?? appeal.target_type,
        decision,
        note: appeal.decision_note,
      }, "/write");
    });
    // Approving an appeal means the takedown was wrong: put the content
    // back. Best-effort — if the target is already visible or restore
    // fails (e.g. the story lost its published chapters), the decision
    // still stands and a moderator can restore manually from the queue
    // (or the appeal card's own Restore button).
    if (decision === "approved") {
      try {
        if (appeal.target_type === "story") await this.restoreStory(appeal.target_id);
        else if (appeal.target_type === "chapter") await this.restoreChapter(appeal.target_id);
        else if (appeal.target_type === "comment") await this.restoreComment(appeal.target_id);
        else if (appeal.target_type === "keepsake") await this.restoreKeepsake(appeal.target_id);
      } catch {
        /* best-effort; see above */
      }
    }
    return this.withAppealContext(appeal);
  }

  // ------------------------------------------------------ notifications
  async recordStoryView(storyId: string, anonId?: string): Promise<boolean> {
    const { data, error } = await this.sb.rpc("record_story_view", {
      p_story_id: storyId,
      p_anon_id: anonId ?? null,
    });
    if (error) throw toAppError(error);
    return data === true;
  }

  async recordChapterView(chapterId: string, anonId?: string): Promise<boolean> {
    const { data, error } = await this.sb.rpc("record_chapter_view", {
      p_chapter_id: chapterId,
      p_anon_id: anonId ?? null,
    });
    if (error) throw toAppError(error);
    return data === true;
  }

  async recordChapterDwell(chapterId: string, seconds: number, anonId?: string): Promise<boolean> {
    const { data, error } = await this.sb.rpc("record_chapter_dwell", {
      p_chapter_id: chapterId,
      p_anon_id: anonId ?? null,
      p_seconds: seconds,
    });
    if (error) throw toAppError(error);
    return data === true;
  }

  async listNotifications(opts?: { unreadOnly?: boolean; limit?: number }): Promise<AppNotification[]> {
    const me = await this.uid();
    let q = this.sb.from("notifications").select("*").eq("user_id", me).order("created_at", { ascending: false }).limit(opts?.limit ?? 50);
    if (opts?.unreadOnly) q = q.eq("is_read", false);
    const { data, error } = await q;
    if (error) throw toAppError(error);
    return (data ?? []) as AppNotification[];
  }

  async getUnreadNotificationCount(): Promise<number> {
    const me = await this.uid();
    const { count, error } = await this.sb
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("user_id", me)
      .eq("is_read", false);
    if (error) throw toAppError(error);
    return count ?? 0;
  }

  async markNotificationRead(id: string, read = true): Promise<void> {
    const { error } = await this.sb.from("notifications").update({ is_read: read }).eq("id", id);
    if (error) throw toAppError(error);
  }

  async markAllNotificationsRead(): Promise<void> {
    const me = await this.uid();
    const { error } = await this.sb.from("notifications").update({ is_read: true }).eq("user_id", me).eq("is_read", false);
    if (error) throw toAppError(error);
  }

  async resolveReportTarget(
    targetType: ReportTarget,
    targetId: string
  ): Promise<{ label: string; url: string | null; status: string | null } | null> {
    if (targetType === "story") {
      const s = await this.getStory(targetId);
      if (!s) return null;
      return { label: s.title, url: `/stories/${s.author?.username}/${s.slug}`, status: s.status };
    }
    if (targetType === "chapter") {
      const c = await this.getChapter(targetId);
      if (!c?.story) return null;
      return {
        label: `${c.story.title} — ${c.title}`,
        url: `/stories/${c.story.author?.username}/${c.story.slug}/${c.slug}`,
        status: c.status,
      };
    }
    if (targetType === "comment") {
      const { data, error } = await this.sb
        .from("comments")
        .select(
          "id, body, status, story_id, chapter_id, story:stories!comments_story_id_fkey(title, slug, author:profiles!stories_author_id_fkey(username)), chapter:chapters!comments_chapter_id_fkey(id, slug, title)"
        )
        .eq("id", targetId)
        .maybeSingle();
      if (error || !data) return null;
      const ch = (data as any).chapter;
      const st = (data as any).story;
      const context = st ? (ch ? ` (${st.title} — ${ch.title})` : ` (${st.title})`) : "";
      const url = st?.author?.username && st?.slug
        ? ch?.slug
          ? `/stories/${st.author.username}/${st.slug}/${ch.slug}#comment-${(data as any).id}`
          : `/stories/${st.author.username}/${st.slug}#comment-${(data as any).id}`
        : null;
      return {
        label: `Comment${context}: ${((data as any).body as string).slice(0, 80)}`,
        url,
        status: (data as any).status ?? null,
      };
    }
    if (targetType === "keepsake") {
      const { data, error } = await this.sb
        .from("keepsakes")
        .select("id, excerpt, status, visibility, slug")
        .eq("id", targetId)
        .maybeSingle();
      if (error || !data) return null;
      return {
        label: `Keepsake: ${(data as any).excerpt.slice(0, 80)}`,
        url: (data as any).visibility === "public" && (data as any).slug ? `/k/${(data as any).slug}` : null,
        status: (data as any).status ?? null,
      };
    }
    const p = await this.getProfile(targetId);
    if (!p) return null;
    return { label: p.display_name, url: `/authors/${p.username}`, status: null };
  }

  // ----------------------------------------------------------- storage
  async uploadCover(file: File): Promise<string> {
    const me = await this.uid();
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new AppError("generic", "Only JPG, PNG or WebP images");
    if (file.size > 2 * 1024 * 1024) throw new AppError("generic", "Image must be under 2 MB");
    const ext = file.type.split("/")[1];
    const path = `${me}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
    const { error } = await this.sb.storage.from("covers").upload(path, file, { contentType: file.type, upsert: false });
    if (error) throw toAppError(error);
    // Phase 1A: best-effort thumbnail. The original upload already
    // succeeded, so a thumbnail failure must never fail the cover
    // upload: cards fall back to the original (see <Cover>).
    try {
      const thumb = await generateCoverThumbnail(file);
      const tp = thumb && thumbPath(path);
      if (tp) {
        const { error: terr } = await this.sb.storage
          .from("covers")
          .upload(tp, thumb, { contentType: "image/jpeg", upsert: false });
        if (terr) console.warn("cover thumbnail upload failed:", terr.message);
      }
    } catch {
      // Best-effort only; the original cover is already saved.
    }
    return path;
  }

  async uploadAvatar(file: File): Promise<string> {
    const me = await this.uid();
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new AppError("generic", "Only JPG, PNG or WebP images");
    if (file.size > 1 * 1024 * 1024) throw new AppError("generic", "Image must be under 1 MB");
    const ext = file.type.split("/")[1];
    const path = `${me}/avatar-${Date.now()}.${ext}`;
    // upsert: false, matching the proven cover-upload path — the filename
    // is unique per upload, and the storage upsert path applies RLS
    // differently (it can refuse brand-new objects outright).
    const { error } = await this.sb.storage.from("avatars").upload(path, file, { contentType: file.type, upsert: false });
    if (error) throw toAppError(error);
    return path;
  }

  avatarUrl(path: string | null): string | null {
    const clean = path?.trim();
    if (!clean) return null;
    return this.sb.storage.from("avatars").getPublicUrl(clean).data.publicUrl;
  }

  // Signed URLs are minted per call, so every <Cover> mount used to
  // re-sign (N+1 storage calls) AND bust the browser image cache with a
  // fresh token on each navigation. The URL lives a year, so one promise
  // per path per session is safe; failures are not cached (retry next mount).
  //
  // Phase 1B: the per-session promise cache is backed by a persisted
  // cache (localStorage, keyed by bucket + authorization context +
  // path), so return visits reuse the same URL until it nears expiry
  // and the browser can revalidate instead of re-downloading.
  // Authorization is resolved FRESH from the live session on every
  // use (never memoized): a memoized context goes stale when the
  // session changes in another tab or mid-request, which previously
  // let a private draft URL be persisted under "anon" or another
  // user's namespace (Argon checkup finding 1). "anon" covers
  // signed-out viewers; anonymous signing only ever succeeds for
  // public stories, so anon entries cannot expose private objects.
  private coverUrlCache = new Map<string, Promise<string | null>>();

  // Monotonic guard against in-flight signs across auth changes: an
  // entry is persisted only if the epoch is unchanged AND the live
  // session still resolves to the same authorization context after
  // the sign completes. Bumped by clearCoverUrlMemory().
  private authEpoch = 0;

  private async resolveAuthContext(): Promise<string> {
    try {
      const s = await this.getSession();
      return s?.user.id ?? "anon";
    } catch {
      // Per-call fallback only — a failed read is never cached, so a
      // transient failure cannot permanently memoize "anon".
      return "anon";
    }
  }

  private clearCoverUrlMemory(): void {
    this.coverUrlCache.clear();
    this.coverThumbUrlCache.clear();
    this.coverThumbSmallUrlCache.clear();
    this.coverThumbXsUrlCache.clear();
    this.authEpoch++;
  }

  private clearCoverUrlCaches(): void {
    this.clearCoverUrlMemory();
    clearCachedUrls();
  }

  async coverUrl(path: string | null): Promise<string | null> {
    if (!path) return null;
    const cached = this.coverUrlCache.get(path);
    if (cached) return cached;
    // Long-lived signed URL (1 year). RLS is checked at generation time:
    // only published stories' covers are signable by anonymous users.
    const p = (async () => {
      // Capture the authorization context AND the epoch before
      // signing: if either disagrees after the sign (logout, switch,
      // or a session change in another tab mid-request), the fresh URL
      // is still returned for this render but never persisted.
      const epoch = this.authEpoch;
      const auth = await this.resolveAuthContext();
      try {
        const persisted = readCachedUrl("covers", auth, path);
        if (persisted) return persisted;
      } catch {
        /* storage unavailable: fall through to signing */
      }
      const { data, error } = await this.sb.storage.from("covers").createSignedUrl(path, 31536000);
      if (error || !data) {
        this.coverUrlCache.delete(path);
        return null;
      }
      try {
        if (this.authEpoch === epoch && (await this.resolveAuthContext()) === auth) {
          writeCachedUrl("covers", auth, path, data.signedUrl);
        }
      } catch {
        /* persistence is best-effort */
      }
      return data.signedUrl;
    })();
    this.coverUrlCache.set(path, p);
    return p;
  }

  // Phase 1A: thumbnails share the original's bucket, owner folder, and
  // signed-URL cache pattern. A thumbnail object is signable only where
  // the caller could SELECT it — see the Phase 1A report for the
  // covers_published_read policy gap that gates anonymous card views.
  private coverThumbUrlCache = new Map<string, Promise<string | null>>();

  async coverThumbUrl(path: string | null): Promise<string | null> {
    const tp = path ? thumbPath(path) : null;
    if (!tp) return null;
    const cached = this.coverThumbUrlCache.get(tp);
    if (cached) return cached;
    const p = (async () => {
      const epoch = this.authEpoch;
      const auth = await this.resolveAuthContext();
      try {
        const persisted = readCachedUrl("covers", auth, tp);
        if (persisted) return persisted;
      } catch {
        /* storage unavailable: fall through to signing */
      }
      const { data, error } = await this.sb.storage.from("covers").createSignedUrl(tp, 31536000);
      if (error || !data) {
        this.coverThumbUrlCache.delete(tp);
        return null;
      }
      try {
        if (this.authEpoch === epoch && (await this.resolveAuthContext()) === auth) {
          writeCachedUrl("covers", auth, tp, data.signedUrl);
        }
      } catch {
        /* persistence is best-effort */
      }
      return data.signedUrl;
    })();
    this.coverThumbUrlCache.set(tp, p);
    return p;
  }

  /** Scale Phase 2: public CDN URL for a cover's thumbnail (sync —
   * public buckets need no signing). Only for public stories; drafts
   * and hidden stories must keep the signed `coverThumbUrl`. */
  coverThumbPublicUrl(path: string | null): string | null {
    const tp = path ? thumbPath(path) : null;
    if (!tp) return null;
    return this.sb.storage.from("cover-thumbs").getPublicUrl(tp).data.publicUrl;
  }

  // Perf: card-size thumbnails share the 640px thumbnail's bucket,
  // owner folder, and signed-URL cache pattern, with their own
  // derivation, cache, and done/failed sets.
  private coverThumbSmallUrlCache = new Map<string, Promise<string | null>>();

  async coverThumbSmallUrl(path: string | null): Promise<string | null> {
    const tp = path ? thumbSmPath(path) : null;
    if (!tp) return null;
    const cached = this.coverThumbSmallUrlCache.get(tp);
    if (cached) return cached;
    const p = (async () => {
      const epoch = this.authEpoch;
      const auth = await this.resolveAuthContext();
      try {
        const persisted = readCachedUrl("covers", auth, tp);
        if (persisted) return persisted;
      } catch {
        /* storage unavailable: fall through to signing */
      }
      const { data, error } = await this.sb.storage.from("covers").createSignedUrl(tp, 31536000);
      if (error || !data) {
        this.coverThumbSmallUrlCache.delete(tp);
        return null;
      }
      try {
        if (this.authEpoch === epoch && (await this.resolveAuthContext()) === auth) {
          writeCachedUrl("covers", auth, tp, data.signedUrl);
        }
      } catch {
        /* persistence is best-effort */
      }
      return data.signedUrl;
    })();
    this.coverThumbSmallUrlCache.set(tp, p);
    return p;
  }

  /** Perf: public CDN URL for a cover's card-size thumbnail (sync). */
  coverThumbSmallPublicUrl(path: string | null): string | null {
    const tp = path ? thumbSmPath(path) : null;
    if (!tp) return null;
    return this.sb.storage.from("cover-thumbs").getPublicUrl(tp).data.publicUrl;
  }

  // Perf: extra-small card-size thumbnails share the 440px thumbnail's
  // bucket, owner folder, and signed-URL cache pattern, with their own
  // derivation, cache, and done/failed sets.
  private coverThumbXsUrlCache = new Map<string, Promise<string | null>>();

  async coverThumbXsUrl(path: string | null): Promise<string | null> {
    const tp = path ? thumbXsPath(path) : null;
    if (!tp) return null;
    const cached = this.coverThumbXsUrlCache.get(tp);
    if (cached) return cached;
    const p = (async () => {
      const epoch = this.authEpoch;
      const auth = await this.resolveAuthContext();
      try {
        const persisted = readCachedUrl("covers", auth, tp);
        if (persisted) return persisted;
      } catch {
        /* storage unavailable: fall through to signing */
      }
      const { data, error } = await this.sb.storage.from("covers").createSignedUrl(tp, 31536000);
      if (error || !data) {
        this.coverThumbXsUrlCache.delete(tp);
        return null;
      }
      try {
        if (this.authEpoch === epoch && (await this.resolveAuthContext()) === auth) {
          writeCachedUrl("covers", auth, tp, data.signedUrl);
        }
      } catch {
        /* persistence is best-effort */
      }
      return data.signedUrl;
    })();
    this.coverThumbXsUrlCache.set(tp, p);
    return p;
  }

  /** Perf: public CDN URL for a cover's extra-small thumbnail (sync). */
  coverThumbXsPublicUrl(path: string | null): string | null {
    const tp = path ? thumbXsPath(path) : null;
    if (!tp) return null;
    return this.sb.storage.from("cover-thumbs").getPublicUrl(tp).data.publicUrl;
  }

  /**
   * Phase 1B: drop cached (memory + persisted) cover URLs for a path
   * and its thumbnail, forcing a fresh sign on next use. Used by
   * <Cover> when a persisted URL fails to load (expired or invalid
   * signature); the retry is bounded by the caller to one per kind.
   */
  async invalidateCoverUrl(path: string | null): Promise<void> {
    if (!path) return;
    const tp = thumbPath(path);
    const tsp = thumbSmPath(path);
    const txp = thumbXsPath(path);
    this.coverUrlCache.delete(path);
    if (tp) this.coverThumbUrlCache.delete(tp);
    if (tsp) this.coverThumbSmallUrlCache.delete(tsp);
    if (txp) this.coverThumbXsUrlCache.delete(txp);
    try {
      const auth = await this.resolveAuthContext();
      dropCachedUrl("covers", auth, path);
      if (tp) dropCachedUrl("covers", auth, tp);
      if (tsp) dropCachedUrl("covers", auth, tsp);
      if (txp) dropCachedUrl("covers", auth, txp);
    } catch {
      /* memory entries already cleared; a persisted entry re-signs on expiry */
    }
  }

  /**
   * Phase 1A backfill, owner-session only. Creates the story's thumbnail
   * from its original cover. Refuses (no network) when signed out, when
   * the caller is not the story's author, or when the path has no thumb
   * derivation. A cover already backfilled returns "already"; a failed
   * cover is not retried for 7 days, so a broken cover can never spin
   * an endless retry loop. The caller (<Cover>, thumb mode) fires this
   * best-effort and never waits on it for rendering.
   */
  async ensureCoverThumbnail(story: {
    id: string;
    author_id: string;
    cover_path: string | null;
    status?: StoryStatus;
  }, opts?: { force?: boolean; moderator?: boolean }): Promise<"created" | "already" | "refused" | "failed"> {
    let me: string;
    try {
      me = await this.uid();
    } catch {
      return "refused";
    }
    if (!story.cover_path) return "refused";
    // Security: a story's cover must live in its own author's folder.
    // The DB insert policy enforces the same rule; this refuses early.
    if (!story.cover_path.startsWith(`${story.author_id}/`)) return "refused";
    const isPublic = story.status === "ongoing" || story.status === "complete";
    // Owner, or a moderator backfilling a public story (Argon Q3/Q5).
    // The DB insert policy enforces both rules regardless of the flag.
    if (story.author_id !== me && !(opts?.moderator === true && isPublic)) return "refused";
    const tp = thumbPath(story.cover_path);
    if (!tp) return "refused";
    // Scale Phase 2: public stories track their public copy separately —
    // the old done-set must never suppress public migration (Argon Q5).
    const doneKey = isPublic ? THUMB_DONE_PUBLIC_KEY : THUMB_DONE_KEY;
    const failedKey = isPublic ? THUMB_FAILED_PUBLIC_KEY : THUMB_FAILED_KEY;
    const done = new Set<string>(readJson<string[]>(doneKey, []));
    if (!opts?.force && done.has(story.cover_path)) return "already";
    const failed = readJson<Record<string, number>>(failedKey, {});
    const last = failed[story.cover_path];
    if (!opts?.force && last && Date.now() - last < THUMB_RETRY_AFTER_MS) return "failed";
    try {
      const url = await this.coverSignedUrl(story.cover_path);
      if (!url) throw new Error("original not signable");
      const res = await fetch(url);
      if (!res.ok) throw new Error("original download failed");
      const blob = await res.blob();
      const thumb = await generateCoverThumbnail(
        new File([blob], "cover", { type: blob.type || "image/jpeg" })
      );
      if (!thumb) throw new Error("thumbnail generation failed");
      const bucket = isPublic ? "cover-thumbs" : "covers";
      const { error } = await this.sb.storage
        .from(bucket)
        .upload(tp, thumb, isPublic
          ? { contentType: "image/jpeg", upsert: false, cacheControl: "86400" }
          : { contentType: "image/jpeg", upsert: false });
      if (error) {
        // Another session may have created it first: that is success,
        // not a failure, and must not be retried.
        if (/already exists|duplicate/i.test(error.message ?? "")) {
          done.add(story.cover_path);
          writeJson(doneKey, [...done]);
          return "already";
        }
        throw error;
      }
      done.add(story.cover_path);
      writeJson(doneKey, [...done]);
      return "created";
    } catch {
      failed[story.cover_path] = Date.now();
      writeJson(failedKey, failed);
      return "failed";
    }
  }

  /**
   * Perf: card-size (440px) backfill — mirrors ensureCoverThumbnail
   * with its own derivation, width, and done/failed sets. Same guards
   * (owner, or moderator for public stories), same bucket selection
   * by status, same force semantics, same 409 = already handling.
   */
  async ensureCoverThumbnailSmall(story: {
    id: string;
    author_id: string;
    cover_path: string | null;
    status?: StoryStatus;
  }, opts?: { force?: boolean; moderator?: boolean }): Promise<"created" | "already" | "refused" | "failed"> {
    let me: string;
    try {
      me = await this.uid();
    } catch {
      return "refused";
    }
    if (!story.cover_path) return "refused";
    // Security: a story's cover must live in its own author's folder
    // (same rule as ensureCoverThumbnail; the DB policy enforces it).
    if (!story.cover_path.startsWith(`${story.author_id}/`)) return "refused";
    const isPublic = story.status === "ongoing" || story.status === "complete";
    if (story.author_id !== me && !(opts?.moderator === true && isPublic)) return "refused";
    const tp = thumbSmPath(story.cover_path);
    if (!tp) return "refused";
    const doneKey = isPublic ? THUMB_SM_DONE_PUBLIC_KEY : THUMB_SM_DONE_KEY;
    const failedKey = isPublic ? THUMB_SM_FAILED_PUBLIC_KEY : THUMB_SM_FAILED_KEY;
    const done = new Set<string>(readJson<string[]>(doneKey, []));
    if (!opts?.force && done.has(story.cover_path)) return "already";
    const failed = readJson<Record<string, number>>(failedKey, {});
    const last = failed[story.cover_path];
    if (!opts?.force && last && Date.now() - last < THUMB_RETRY_AFTER_MS) return "failed";
    try {
      const url = await this.coverSignedUrl(story.cover_path);
      if (!url) throw new Error("original not signable");
      const res = await fetch(url);
      if (!res.ok) throw new Error("original download failed");
      const blob = await res.blob();
      const thumb = await generateCoverThumbnail(
        new File([blob], "cover", { type: blob.type || "image/jpeg" }),
        THUMB_SMALL_MAX_WIDTH
      );
      if (!thumb) throw new Error("thumbnail generation failed");
      const bucket = isPublic ? "cover-thumbs" : "covers";
      const { error } = await this.sb.storage
        .from(bucket)
        .upload(tp, thumb, isPublic
          ? { contentType: "image/jpeg", upsert: false, cacheControl: "86400" }
          : { contentType: "image/jpeg", upsert: false });
      if (error) {
        if (/already exists|duplicate/i.test(error.message ?? "")) {
          done.add(story.cover_path);
          writeJson(doneKey, [...done]);
          return "already";
        }
        throw error;
      }
      done.add(story.cover_path);
      writeJson(doneKey, [...done]);
      return "created";
    } catch {
      failed[story.cover_path] = Date.now();
      writeJson(failedKey, failed);
      return "failed";
    }
  }

  /**
   * Perf: extra-small card-size (320px) backfill — mirrors
   * ensureCoverThumbnailSmall with its own derivation, width, quality,
   * and done/failed sets. Same guards (owner, or moderator for public
   * stories), same bucket selection by status, same force semantics,
   * same 409 = already handling. One difference: the public upload
   * uses cacheControl "31536000" (1 year — the thumb path is
   * content-derived, so a long cache cannot serve a stale cover).
   */
  async ensureCoverThumbnailXs(story: {
    id: string;
    author_id: string;
    cover_path: string | null;
    status?: StoryStatus;
  }, opts?: { force?: boolean; moderator?: boolean }): Promise<"created" | "already" | "refused" | "failed"> {
    let me: string;
    try {
      me = await this.uid();
    } catch {
      return "refused";
    }
    if (!story.cover_path) return "refused";
    // Security: a story's cover must live in its own author's folder
    // (same rule as ensureCoverThumbnail; the DB policy enforces it).
    if (!story.cover_path.startsWith(`${story.author_id}/`)) return "refused";
    const isPublic = story.status === "ongoing" || story.status === "complete";
    if (story.author_id !== me && !(opts?.moderator === true && isPublic)) return "refused";
    const tp = thumbXsPath(story.cover_path);
    if (!tp) return "refused";
    const doneKey = isPublic ? THUMB_XS_DONE_PUBLIC_KEY : THUMB_XS_DONE_KEY;
    const failedKey = isPublic ? THUMB_XS_FAILED_PUBLIC_KEY : THUMB_XS_FAILED_KEY;
    const done = new Set<string>(readJson<string[]>(doneKey, []));
    if (!opts?.force && done.has(story.cover_path)) return "already";
    const failed = readJson<Record<string, number>>(failedKey, {});
    const last = failed[story.cover_path];
    if (!opts?.force && last && Date.now() - last < THUMB_RETRY_AFTER_MS) return "failed";
    try {
      const url = await this.coverSignedUrl(story.cover_path);
      if (!url) throw new Error("original not signable");
      const res = await fetch(url);
      if (!res.ok) throw new Error("original download failed");
      const blob = await res.blob();
      const thumb = await generateCoverThumbnail(
        new File([blob], "cover", { type: blob.type || "image/jpeg" }),
        THUMB_XS_MAX_WIDTH,
        THUMB_XS_JPEG_QUALITY
      );
      if (!thumb) throw new Error("thumbnail generation failed");
      const bucket = isPublic ? "cover-thumbs" : "covers";
      const { error } = await this.sb.storage
        .from(bucket)
        .upload(tp, thumb, isPublic
          ? { contentType: "image/jpeg", upsert: false, cacheControl: "31536000" }
          : { contentType: "image/jpeg", upsert: false });
      if (error) {
        if (/already exists|duplicate/i.test(error.message ?? "")) {
          done.add(story.cover_path);
          writeJson(doneKey, [...done]);
          return "already";
        }
        throw error;
      }
      done.add(story.cover_path);
      writeJson(doneKey, [...done]);
      return "created";
    } catch {
      failed[story.cover_path] = Date.now();
      writeJson(failedKey, failed);
      return "failed";
    }
  }

  async coverSignedUrl(path: string | null): Promise<string | null> {
    if (!path) return null;
    const { data, error } = await this.sb.storage.from("covers").createSignedUrl(path, 3600);
    if (error) throw toAppError(error);
    return data.signedUrl;
  }

  // ------------------------------------------------ payments (tips + support)
  async getPublicPaymentSettings(): Promise<PublicPaymentSettings> {
    const { data, error } = await this.sb.rpc("get_public_payment_settings");
    if (error) {
      if (isMissingPaymentsSchemaError(error)) {
        return {
          configured: false,
          payments_enabled: false,
          bkash_number: null,
          guest_submissions_enabled: false,
        };
      }
      throw mapPaymentError(error);
    }
    const row = Array.isArray(data) ? data[0] : data;
    const enabled = Boolean(row?.payments_enabled && row?.bkash_number);
    return {
      configured: true,
      payments_enabled: enabled,
      bkash_number: enabled ? String(row.bkash_number) : null,
      guest_submissions_enabled: Boolean(row?.guest_submissions_enabled),
    };
  }

  async checkAuthorTipEligibility(authorId: string): Promise<{ author_id: string; eligible: boolean }> {
    const { data, error } = await this.sb.rpc("check_author_tip_eligibility", {
      p_author_id: authorId,
    });
    if (error) {
      if (isMissingPaymentsSchemaError(error)) {
        return { author_id: authorId, eligible: false };
      }
      throw mapPaymentError(error);
    }
    const row = Array.isArray(data) ? data[0] : data;
    return {
      author_id: String(row?.author_id ?? authorId),
      eligible: Boolean(row?.eligible),
    };
  }

  async submitPaymentSubmission(input: PaymentSubmissionInput): Promise<PaymentSubmissionReceipt> {
    const { data, error } = await this.sb.rpc("submit_payment_submission", {
      p_kind: input.kind,
      p_amount_taka: input.amount_taka,
      p_trx_id: input.trx_id,
      p_sender_last4: input.sender_last4,
      p_author_id: input.kind === "tip" ? (input.author_id ?? null) : null,
      p_story_id: input.kind === "tip" ? (input.story_id ?? null) : null,
      p_display_name: input.is_anonymous ? "" : (input.display_name ?? ""),
      p_is_anonymous: Boolean(input.is_anonymous),
      p_message: input.message ?? "",
    });
    if (error) throw mapPaymentError(error);
    const row = Array.isArray(data) ? data[0] : data;
    return {
      submission_id: String(row.submission_id),
      trx_id: String(row.trx_id),
      status: row.status,
      amount_taka: Number(row.amount_taka),
      kind: row.kind,
      created_at: String(row.created_at),
    };
  }

  async getMyContributions(): Promise<ReaderContribution[]> {
    const { data, error } = await this.sb.rpc("get_my_contributions");
    if (error) {
      if (isMissingPaymentsSchemaError(error)) return [];
      throw mapPaymentError(error);
    }
    return ((data ?? []) as any[]).map((r) => ({
      id: String(r.id),
      kind: r.kind,
      author_id: r.author_id ?? null,
      author_name: r.author_name ?? null,
      author_username: r.author_username ?? null,
      story_title_snapshot: r.story_title_snapshot ?? null,
      amount_taka: Number(r.amount_taka),
      trx_id: String(r.trx_id),
      status: r.status,
      reject_reason: String(r.reject_reason ?? ""),
      created_at: String(r.created_at),
      reviewed_at: r.reviewed_at ?? null,
    }));
  }

  async getMyPayoutSettings(): Promise<AuthorPayoutSettings | null> {
    const me = await this.uid();
    const { data, error } = await this.sb
      .from("author_payout_settings")
      .select("author_id, bkash_number, tips_enabled, terms_accepted_at, updated_at")
      .eq("author_id", me)
      .maybeSingle();
    if (error) {
      if (isMissingPaymentsSchemaError(error)) {
        return {
          configured: false,
          author_id: me,
          bkash_number: null,
          tips_enabled: false,
          terms_accepted_at: null,
          updated_at: null,
        };
      }
      throw mapPaymentError(error);
    }
    if (!data) {
      return {
        configured: true,
        author_id: me,
        bkash_number: null,
        tips_enabled: false,
        terms_accepted_at: null,
        updated_at: null,
      };
    }
    return {
      configured: true,
      author_id: String(data.author_id),
      bkash_number: data.bkash_number ?? null,
      tips_enabled: Boolean(data.tips_enabled),
      terms_accepted_at: data.terms_accepted_at ?? null,
      updated_at: data.updated_at ?? null,
    };
  }

  async updateMyPayoutSettings(input: {
    tips_enabled: boolean;
    bkash_number: string | null;
  }): Promise<AuthorPayoutSettings> {
    const { data, error } = await this.sb.rpc("update_my_payout_settings", {
      p_tips_enabled: input.tips_enabled,
      p_bkash_number: input.bkash_number,
    });
    if (error) throw mapPaymentError(error);
    const row = Array.isArray(data) ? data[0] : data;
    return {
      configured: true,
      author_id: String(row.author_id),
      bkash_number: row.bkash_number ?? null,
      tips_enabled: Boolean(row.tips_enabled),
      terms_accepted_at: row.terms_accepted_at ?? null,
      updated_at: row.updated_at ?? null,
    };
  }

  async getMyAuthorEarningsSummary(): Promise<AuthorEarningsSummary> {
    const { data, error } = await this.sb.rpc("get_my_author_earnings_summary");
    if (error) {
      if (isMissingPaymentsSchemaError(error)) {
        return {
          configured: false,
          pending_gross_taka: 0,
          pending_net_taka: 0,
          held_taka: 0,
          available_taka: 0,
          total_paid_out_taka: 0,
          total_earned_taka: 0,
        };
      }
      throw mapPaymentError(error);
    }
    const row = Array.isArray(data) ? data[0] : data;
    return {
      configured: true,
      pending_gross_taka: Number(row?.pending_gross_taka ?? 0),
      pending_net_taka: Number(row?.pending_net_taka ?? 0),
      held_taka: Number(row?.held_taka ?? 0),
      available_taka: Number(row?.available_taka ?? 0),
      total_paid_out_taka: Number(row?.total_paid_out_taka ?? 0),
      total_earned_taka: Number(row?.total_earned_taka ?? 0),
    };
  }

  async getMyAuthorTipHistory(): Promise<AuthorTipHistoryItem[]> {
    const { data, error } = await this.sb.rpc("get_my_author_tip_history");
    if (error) {
      if (isMissingPaymentsSchemaError(error)) return [];
      throw mapPaymentError(error);
    }
    return ((data ?? []) as any[]).map((r) => ({
      id: String(r.id),
      story_id: r.story_id ?? null,
      story_title_snapshot: r.story_title_snapshot ?? null,
      gross_taka: Number(r.gross_taka),
      author_net_taka: Number(r.author_net_taka),
      status: r.status,
      display_name: String(r.display_name ?? ""),
      is_anonymous: Boolean(r.is_anonymous),
      message: String(r.message ?? ""),
      created_at: String(r.created_at),
      reviewed_at: r.reviewed_at ?? null,
      available_at: r.available_at ?? null,
    }));
  }

  async getMyAuthorPayouts(): Promise<AuthorPayout[]> {
    const me = await this.uid();
    const { data, error } = await this.sb
      .from("author_payouts")
      .select("id, author_id, amount_taka, payout_trx_id, paid_by, paid_at, note, created_at")
      .eq("author_id", me)
      .order("paid_at", { ascending: false });
    if (error) {
      if (isMissingPaymentsSchemaError(error)) return [];
      throw mapPaymentError(error);
    }
    return ((data ?? []) as any[]).map((r) => ({
      id: String(r.id),
      author_id: String(r.author_id),
      amount_taka: Number(r.amount_taka),
      payout_trx_id: String(r.payout_trx_id),
      paid_by: String(r.paid_by),
      paid_at: String(r.paid_at),
      note: String(r.note ?? ""),
      created_at: String(r.created_at),
    }));
  }

  async adminGetSitePaymentSettings(): Promise<SitePaymentSettings> {
    const { data, error } = await this.sb
      .from("site_payment_settings")
      .select("bkash_number, payments_enabled, guest_submissions_enabled, updated_at")
      .eq("id", true)
      .maybeSingle();
    if (error) {
      if (isMissingPaymentsSchemaError(error)) {
        return {
          configured: false,
          bkash_number: null,
          payments_enabled: false,
          guest_submissions_enabled: false,
          updated_at: null,
        };
      }
      throw mapPaymentError(error);
    }
    return {
      configured: true,
      bkash_number: data?.bkash_number ?? null,
      payments_enabled: Boolean(data?.payments_enabled),
      guest_submissions_enabled: Boolean(data?.guest_submissions_enabled),
      updated_at: data?.updated_at ?? null,
    };
  }

  async adminUpdateSitePaymentSettings(input: {
    bkash_number: string | null;
    payments_enabled: boolean;
    guest_submissions_enabled?: boolean;
  }): Promise<SitePaymentSettings> {
    const { data, error } = await this.sb.rpc("admin_update_site_payment_settings", {
      p_bkash_number: input.bkash_number,
      p_payments_enabled: input.payments_enabled,
      p_guest_submissions_enabled: Boolean(input.guest_submissions_enabled),
    });
    if (error) throw mapPaymentError(error);
    const row = Array.isArray(data) ? data[0] : data;
    return {
      configured: true,
      bkash_number: row?.bkash_number ?? null,
      payments_enabled: Boolean(row?.payments_enabled),
      guest_submissions_enabled: Boolean(row?.guest_submissions_enabled),
      updated_at: row?.updated_at ?? null,
    };
  }

  async adminListPaymentSubmissions(
    status?: PaymentSubmissionStatus | null,
  ): Promise<AdminPaymentSubmission[]> {
    const { data, error } = await this.sb.rpc("admin_list_payment_submissions", {
      p_status: status ?? null,
    });
    if (error) {
      if (isMissingPaymentsSchemaError(error)) return [];
      throw mapPaymentError(error);
    }
    return ((data ?? []) as any[]).map((r) => ({
      id: String(r.id),
      kind: r.kind,
      author_id: r.author_id ?? null,
      author_name: r.author_name ?? null,
      author_username: r.author_username ?? null,
      story_id: r.story_id ?? null,
      story_title_snapshot: r.story_title_snapshot ?? null,
      reader_id: r.reader_id ?? null,
      reader_username: r.reader_username ?? null,
      display_name: String(r.display_name ?? ""),
      is_anonymous: Boolean(r.is_anonymous),
      message: String(r.message ?? ""),
      amount_taka: Number(r.amount_taka),
      trx_id: String(r.trx_id),
      sender_last4: String(r.sender_last4),
      status: r.status,
      reviewed_by: r.reviewed_by ?? null,
      reviewed_at: r.reviewed_at ?? null,
      reject_reason: String(r.reject_reason ?? ""),
      created_at: String(r.created_at),
    }));
  }

  async adminApprovePaymentSubmission(
    submissionId: string,
    confirmedAmountTaka: number,
  ): Promise<void> {
    const { error } = await this.sb.rpc("admin_approve_payment_submission", {
      p_submission_id: submissionId,
      p_confirmed_amount_taka: confirmedAmountTaka,
    });
    if (error) throw mapPaymentError(error);
  }

  async adminRejectPaymentSubmission(submissionId: string, reason: string): Promise<void> {
    const { error } = await this.sb.rpc("admin_reject_payment_submission", {
      p_submission_id: submissionId,
      p_reason: reason,
    });
    if (error) throw mapPaymentError(error);
  }

  async adminReversePaymentSubmission(submissionId: string, reason = ""): Promise<void> {
    const { error } = await this.sb.rpc("admin_reverse_payment_submission", {
      p_submission_id: submissionId,
      p_reason: reason,
    });
    if (error) throw mapPaymentError(error);
  }

  async adminRecordAuthorPayout(input: {
    author_id: string;
    amount_taka: number;
    payout_trx_id: string;
    paid_at?: string;
    note?: string;
  }): Promise<AuthorPayout> {
    const { data, error } = await this.sb.rpc("admin_record_author_payout", {
      p_author_id: input.author_id,
      p_amount_taka: input.amount_taka,
      p_payout_trx_id: input.payout_trx_id,
      p_paid_at: input.paid_at ?? new Date().toISOString(),
      p_note: input.note ?? "",
    });
    if (error) throw mapPaymentError(error);
    const row = Array.isArray(data) ? data[0] : data;
    return {
      id: String(row.id),
      author_id: String(row.author_id),
      amount_taka: Number(row.amount_taka),
      payout_trx_id: String(row.payout_trx_id),
      paid_by: String(row.paid_by),
      paid_at: String(row.paid_at),
      note: String(row.note ?? ""),
      created_at: String(row.created_at),
    };
  }

  async adminListAuthorBalances(): Promise<AdminAuthorBalance[]> {
    const { data, error } = await this.sb.rpc("admin_list_author_balances");
    if (error) {
      if (isMissingPaymentsSchemaError(error)) return [];
      throw mapPaymentError(error);
    }
    return ((data ?? []) as any[]).map((r) => ({
      author_id: String(r.author_id),
      username: String(r.username),
      display_name: String(r.display_name),
      tips_enabled: Boolean(r.tips_enabled),
      bkash_number: r.bkash_number ?? null,
      available_taka: Number(r.available_taka ?? 0),
      held_taka: Number(r.held_taka ?? 0),
      total_paid_out_taka: Number(r.total_paid_out_taka ?? 0),
      pending_net_taka: Number(r.pending_net_taka ?? 0),
    }));
  }

  async adminListAuthorEarnings(): Promise<AuthorEarningEntry[]> {
    const { data, error } = await this.sb.rpc("admin_list_author_earnings");
    if (error) {
      if (isMissingPaymentsSchemaError(error)) return [];
      throw mapPaymentError(error);
    }
    return ((data ?? []) as any[]).map((r) => ({
      id: String(r.id),
      submission_id: String(r.submission_id),
      entry_type: r.entry_type,
      reverses_earning_id: r.reverses_earning_id ?? null,
      author_id: String(r.author_id),
      author_username: r.author_username ?? undefined,
      gross_taka: Number(r.gross_taka),
      fee_taka: Number(r.fee_taka),
      net_taka: Number(r.net_taka),
      available_at: String(r.available_at),
      created_at: String(r.created_at),
    }));
  }

  async adminListAuthorPayouts(): Promise<AuthorPayout[]> {
    const { data, error } = await this.sb.rpc("admin_list_author_payouts");
    if (error) {
      if (isMissingPaymentsSchemaError(error)) return [];
      throw mapPaymentError(error);
    }
    return ((data ?? []) as any[]).map((r) => ({
      id: String(r.id),
      author_id: String(r.author_id),
      author_username: r.author_username ?? undefined,
      amount_taka: Number(r.amount_taka),
      payout_trx_id: String(r.payout_trx_id),
      paid_by: String(r.paid_by),
      paid_at: String(r.paid_at),
      note: String(r.note ?? ""),
      created_at: String(r.created_at),
    }));
  }
}

// ------------------------------------------------- Phase 1A thumbnails
/** Max thumbnail width (px). Smaller sources are never enlarged. */
const THUMB_MAX_WIDTH = 640;
/** Perf: max card-size thumbnail width (px). Cards display covers at
 * ~100-280px wide, so 440px stays crisp at 2x for the common cases
 * while cutting card image bytes roughly in half versus 640px. */
const THUMB_SMALL_MAX_WIDTH = 440;
/** Perf: max extra-small card-size thumbnail width (px). Cards display
 * covers at ~144-156px wide on mobile and up to ~280px on desktop, so
 * 320px stays crisp at 2x for the common cases while cutting card
 * image bytes by ~58% versus 440px (measured 2026-11-12). */
const THUMB_XS_MAX_WIDTH = 320;
/** JPEG quality for thumbnails (browser canvas output). */
const THUMB_JPEG_QUALITY = 0.8;
/** JPEG quality for the 320px derivation only (see §3.4 of the design:
 * the 440px/640px derivations stay at 0.8). */
const THUMB_XS_JPEG_QUALITY = 0.65;

/**
 * Resize an image file to a card-size JPEG using only browser APIs
 * (no new dependency). Returns null on any failure — callers treat a
 * null as "no thumbnail", never as an upload error.
 */
async function generateCoverThumbnail(file: File, maxWidth: number = THUMB_MAX_WIDTH, quality: number = THUMB_JPEG_QUALITY): Promise<Blob | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxWidth / bitmap.width);
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    return await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), "image/jpeg", quality)
    );
  } catch {
    return null;
  }
}

/** Backfill bookkeeping lives in localStorage (per browser, per user). */
const THUMB_DONE_KEY = "golponeer-thumb-done-v1";
const THUMB_FAILED_KEY = "golponeer-thumb-failed-v1";
/** Failed covers become retryable after this long (transient errors). */
const THUMB_RETRY_AFTER_MS = 7 * 24 * 3600 * 1000;
/** Scale Phase 2: done/failed sets for PUBLIC-bucket thumbnails. Kept
 * separate from the private-bucket sets on purpose (Argon Q5): the old
 * done-set must never suppress public migration, and a hide→restore
 * must be able to re-trigger backfill for the public copy. */
const THUMB_DONE_PUBLIC_KEY = "golponeer-thumb-done-public-v1";
const THUMB_FAILED_PUBLIC_KEY = "golponeer-thumb-failed-public-v1";
/** Perf: done/failed sets for the 440px card-size thumbnails. Separate
 * from the 640px sets on purpose (Argon checklist): a cover already
 * done for 640px must still generate its small thumbnail. */
const THUMB_SM_DONE_KEY = "golponeer-thumb-sm-done-v1";
const THUMB_SM_FAILED_KEY = "golponeer-thumb-sm-failed-v1";
/** Perf: done/failed sets for PUBLIC-bucket small thumbnails — split
 * from the private small sets for the same reason the 640px public
 * sets are split: a draft's private small done must never suppress
 * the public small generation after publication. */
const THUMB_SM_DONE_PUBLIC_KEY = "golponeer-thumb-sm-done-public-v1";
const THUMB_SM_FAILED_PUBLIC_KEY = "golponeer-thumb-sm-failed-public-v1";
/** Perf: done/failed sets for the 320px extra-small thumbnails. Separate
 * from the 440px sets on purpose: a cover already done for 440px must
 * still generate its xs thumbnail. New keys, empty by default. */
const THUMB_XS_DONE_KEY = "golponeer-thumb-xs-done-v1";
const THUMB_XS_FAILED_KEY = "golponeer-thumb-xs-failed-v1";
/** Perf: done/failed sets for PUBLIC-bucket xs thumbnails — split from
 * the private xs sets for the same reason the 640px/440px public sets
 * are split. */
const THUMB_XS_DONE_PUBLIC_KEY = "golponeer-thumb-xs-done-public-v1";
const THUMB_XS_FAILED_PUBLIC_KEY = "golponeer-thumb-xs-failed-public-v1";

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private mode / disabled storage: backfill just retries next mount.
  }
}

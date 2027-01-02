/**
 * Pure, side-effect-free authentication helpers shared by providers,
 * UI components, and headless unit tests.
 */
import type { AuthUser, Profile } from "./types";

export const RESEND_COOLDOWN_SECONDS = 60;

const USERNAME_RE = /^[a-z0-9_]{3,30}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Accept only safe same-origin relative paths; fall back to "/". */
export function sanitizeNextPath(raw: string | null | undefined): string {
  if (!raw) return "/";
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/")) return "/";
  if (trimmed.startsWith("//") || trimmed.startsWith("/\\")) return "/";
  if (/[\r\n\0]/.test(trimmed)) return "/";
  return trimmed;
}

/** Build a safe OAuth redirectTo URL using the current origin + sanitized next path. */
export function buildOAuthRedirectUrl(origin: string, nextPath?: string | null): string {
  return `${origin.replace(/\/+$/, "")}${sanitizeNextPath(nextPath)}`;
}

function sanitizeSource(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[.\-\s]+/g, "_")
    .replace(/[^a-z0-9_]/g, "")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function firstNonEmptyString(values: unknown[]): string | null {
  for (const v of values) {
    if (typeof v === "string") {
      const trimmed = v.trim();
      if (trimmed) return trimmed;
    }
  }
  return null;
}

/** Derive a safe ASCII username base (<= 24 chars, no trailing underscore) from email or metadata. */
export function deriveUsernameBase(email: string, metadata?: Record<string, unknown>): string {
  let candidate = "";
  const trimmedEmail = (email ?? "").trim();
  if (trimmedEmail.includes("@")) {
    const local = trimmedEmail.split("@")[0]?.split("+")[0] ?? "";
    candidate = sanitizeSource(local);
  }
  if (!candidate && metadata) {
    const fallbackName = firstNonEmptyString([metadata.full_name, metadata.name]);
    if (fallbackName) {
      candidate = sanitizeSource(fallbackName);
    }
  }
  return candidate.slice(0, 24).replace(/_+$/g, "");
}

/** Derive a display name (<= 80 chars) from auth metadata, falling back to username. */
export function deriveDisplayName(
  metadata: Record<string, unknown> | undefined,
  fallbackUsername: string
): string {
  const joinedName =
    metadata &&
    [metadata.given_name, metadata.family_name]
      .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
      .map((v) => v.trim())
      .join(" ");

  const picked = firstNonEmptyString([
    metadata?.display_name,
    metadata?.full_name,
    metadata?.name,
    joinedName || null,
    fallbackUsername,
  ]);
  return (picked ?? fallbackUsername).slice(0, 80);
}

/**
 * Produce an ordered list of unique, format-valid username candidates for profile creation.
 * Skips legacy explicit "reader_*" metadata and never generates synthetic "reader_*"
 * fallbacks, while preserving email-derived prefixes in parity with handle_new_user().
 */
export function buildUsernameCandidates(
  email: string,
  userId: string,
  metadata?: Record<string, unknown>
): string[] {
  const idHex = (userId ?? "").replace(/[^a-f0-9]/gi, "").toLowerCase() || "00000000";
  const seen = new Set<string>();
  const out: string[] = [];

  const push = (val: string) => {
    const normalized = val.trim().toLowerCase();
    if (!USERNAME_RE.test(normalized)) return;
    if (seen.has(normalized)) return;
    seen.add(normalized);
    out.push(normalized);
  };

  if (typeof metadata?.username === "string") {
    const explicit = metadata.username.trim().toLowerCase();
    if (USERNAME_RE.test(explicit) && !explicit.startsWith("reader_")) {
      push(explicit);
    }
  }

  const rawBase = deriveUsernameBase(email, metadata);
  const base =
    rawBase.length >= 3
      ? rawBase
      : rawBase.length > 0
        ? `${rawBase}_${idHex.slice(0, 4)}`
        : `user_${idHex.slice(0, 8)}`;

  push(base);

  const trimmed = base.slice(0, 24).replace(/_+$/g, "") || "user";
  for (let n = 2; n <= 21; n++) {
    push(`${trimmed.slice(0, 26)}_${n}`);
  }
  push(`${trimmed.slice(0, 21)}_${idHex.slice(0, 8)}`);
  push(`u_${idHex.slice(0, 12)}`);

  return out;
}

/** Determine whether a newly signed-up Google-only user should see the opt-in @golponeer follow prompt. */
export function shouldPromptGoogleFollowOfficial(opts: {
  user: AuthUser | null;
  profile: Profile | null;
  alreadyDismissed: boolean;
  nowMs?: number;
}): boolean {
  const { user, profile, alreadyDismissed, nowMs = Date.now() } = opts;
  if (!user || !profile || alreadyDismissed) return false;
  if (profile.username.toLowerCase() === "golponeer") return false;
  if (user.hasSignupFollowChoice === true) return false;
  if (user.provider !== "google") return false;
  if ((user.providers ?? []).includes("email")) return false;

  const createdIso = user.createdAt || profile.created_at;
  const createdMs = Date.parse(createdIso);
  if (Number.isNaN(createdMs)) return false;
  if (nowMs - createdMs > DAY_MS) return false;

  return true;
}

/** Map OAuth callback query/hash errors to known i18n error codes. */
export function parseOAuthCallbackError(
  search: string,
  hash: string
): "googleAuthCancelled" | "googleAuthUnavailable" | "googleAuthFailed" | null {
  const params = new URLSearchParams(search);
  const cleanHash = (hash ?? "").replace(/^#/, "");
  const hashParams = cleanHash.includes("access_token")
    ? new URLSearchParams()
    : new URLSearchParams(cleanHash);

  const err = params.get("error") || hashParams.get("error");
  if (!err) return null;
  const desc = params.get("error_description") || hashParams.get("error_description") || "";
  const combined = `${err} ${desc}`;

  if (/access_denied|cancel/i.test(combined)) return "googleAuthCancelled";
  if (/unsupported provider|not enabled|provider.*disabled/i.test(combined)) {
    return "googleAuthUnavailable";
  }
  return "googleAuthFailed";
}

/** Lowercase SHA-256 hex digest using Web Crypto (browser + Node 19+). */
export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Generate a cryptographic nonce pair for Google Identity Services + Supabase.
 * Send `hashedNonce` to Google GIS initialize(), and `rawNonce` to Supabase signInWithIdToken().
 */
export async function generateGoogleNonce(): Promise<{
  rawNonce: string;
  hashedNonce: string;
} | null> {
  if (!globalThis.crypto?.getRandomValues || !globalThis.crypto?.subtle) {
    return null;
  }
  const rawBytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(rawBytes);
  const rawNonce = Array.from(rawBytes, (b) => b.toString(16).padStart(2, "0")).join("");
  const hashedNonce = await sha256Hex(rawNonce);
  return { rawNonce, hashedNonce };
}

/** Clamp container width to Google GIS renderButton integer bounds [200, 400]. */
export function clampGisButtonWidth(containerWidth: number): number {
  if (!Number.isFinite(containerWidth) || containerWidth <= 0) return 240;
  return Math.max(200, Math.min(400, Math.floor(containerWidth)));
}

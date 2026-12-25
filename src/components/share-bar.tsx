import { useEffect, useState } from "react";
import { useApp } from "../lib/app-context";
import {
  canUseNativeShare,
  copyToClipboard,
  facebookShareUrl,
  nativeShare,
  whatsappShareUrl,
} from "../lib/share";
import { toBnDigits } from "../lib/utils";
import { Avatar } from "./ui";
import { UserBadgeList } from "./badge";
import type { Profile, UserBadgeId } from "../lib/types";

function ShareIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="18" cy="5" r="3" />
      <circle cx="6" cy="12" r="3" />
      <circle cx="18" cy="19" r="3" />
      <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
      <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
    </svg>
  );
}

function CopyIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

function FacebookIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M14 13.5h2.5l1-4H14v-2c0-1.03 0-2 2-2h1.5V2.14c-.326-.043-1.557-.14-2.857-.14C11.928 2 10 3.657 10 6.7v2.8H7v4h3V22h4v-8.5z" />
    </svg>
  );
}

function WhatsAppIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M12.04 2a9.9 9.9 0 0 0-8.49 15l-1.36 4.96 5.08-1.33A9.9 9.9 0 1 0 12.04 2zm0 18.08a8.18 8.18 0 0 1-4.17-1.14l-.3-.18-3.01.79.8-2.93-.2-.3a8.18 8.18 0 1 1 6.88 3.76zm4.49-6.13c-.25-.12-1.46-.72-1.69-.8-.22-.08-.39-.12-.55.12s-.63.8-.78.97c-.14.16-.29.18-.53.06a6.7 6.7 0 0 1-1.97-1.22 7.36 7.36 0 0 1-1.36-1.7c-.14-.24-.01-.37.11-.5.11-.11.25-.29.37-.43s.16-.25.25-.41.04-.31-.02-.43-.55-1.34-.76-1.83c-.2-.48-.4-.42-.55-.42h-.47a.9.9 0 0 0-.65.31 2.75 2.75 0 0 0-.86 2.04 4.78 4.78 0 0 0 1 2.53 10.95 10.95 0 0 0 4.2 3.71c.59.25 1.05.4 1.4.51.59.19 1.12.16 1.54.1.47-.07 1.46-.6 1.66-1.17.2-.58.2-1.07.14-1.17-.06-.1-.22-.16-.47-.29z" />
    </svg>
  );
}

/**
 * Compact, zero-overflow bilingual share strip (Web Share API, FB, WhatsApp, copy link).
 */
export function ShareBar({
  url,
  title,
  text,
  className = "",
  label,
}: {
  url: string;
  title: string;
  text?: string;
  className?: string;
  label?: string;
}) {
  const { t } = useApp();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(id);
  }, [copied]);

  const handleCopy = async () => {
    const ok = await copyToClipboard(url);
    if (ok) setCopied(true);
  };

  const handleNative = async () => {
    const res = await nativeShare({ title, text, url });
    if (res === "unavailable") {
      await handleCopy();
    }
  };

  const btnCls =
    "inline-flex shrink-0 items-center gap-1.5 rounded-full border border-ink/15 bg-white px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:border-river/40 hover:bg-river-soft/60 hover:text-river-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-river";

  return (
    <div className={`flex flex-wrap items-center gap-2 ${className}`}>
      {label && <span className="text-xs font-semibold text-ink-faint">{label}</span>}
      {canUseNativeShare() && (
        <button type="button" onClick={handleNative} className={btnCls}>
          <ShareIcon />
          <span>{t("share", "share")}</span>
        </button>
      )}
      <a
        href={facebookShareUrl(url)}
        target="_blank"
        rel="noopener noreferrer"
        className={btnCls}
        aria-label={t("share", "facebook")}
      >
        <FacebookIcon />
        <span>{t("share", "facebook")}</span>
      </a>
      <a
        href={whatsappShareUrl(text || title, url)}
        target="_blank"
        rel="noopener noreferrer"
        className={btnCls}
        aria-label={t("share", "whatsapp")}
      >
        <WhatsAppIcon />
        <span>{t("share", "whatsapp")}</span>
      </a>
      <button type="button" onClick={handleCopy} className={btnCls}>
        {copied ? <CheckIcon /> : <CopyIcon />}
        <span>{copied ? t("share", "copied") : t("share", "copyLink")}</span>
      </button>
    </div>
  );
}

/**
 * Refined bilingual writer profile share card for AuthorPage.
 */
export function AuthorShareCard({
  profile,
  avatarUrl,
  url,
  storyCount,
  badges,
  anthologyWins,
}: {
  profile: Pick<Profile, "display_name" | "username" | "bio">;
  avatarUrl: string | null;
  url: string;
  storyCount: number;
  badges?: readonly UserBadgeId[] | null;
  anthologyWins?: number;
}) {
  const { t, locale } = useApp();
  const displayStoryCount = locale === "bn" ? toBnDigits(storyCount) : String(storyCount);
  const badgeCount = badges?.length ?? 0;
  const displayBadgeCount = locale === "bn" ? toBnDigits(badgeCount) : String(badgeCount);

  return (
    <section
      className="mt-6 rounded-2xl border border-gold/30 bg-gradient-to-br from-paper via-white to-river-soft/35 p-4 shadow-card sm:p-5"
      aria-label={t("share", "profileShareCard")}
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3.5">
          <div className="shrink-0 rounded-full ring-2 ring-gold/60">
            <Avatar name={profile.display_name} src={avatarUrl} size="lg" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-river">
              {t("share", "profileShareCard")}
            </p>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
              <p className="truncate font-serif text-lg font-bold text-ink">
                {profile.display_name}
              </p>
              <UserBadgeList badges={badges} max={3} variant="icon" anthologyWins={anthologyWins} />
            </div>
            <p className="truncate text-xs text-ink-faint">
              @{profile.username} · {displayStoryCount} {t("story", "stories")}
              {badgeCount > 0 ? ` · ${displayBadgeCount} ${t("badges", "achievements")}` : ""}
            </p>
            {profile.bio && (
              <p className="mt-1 line-clamp-2 break-words text-xs text-ink-soft">
                {profile.bio}
              </p>
            )}
          </div>
        </div>
        <div className="shrink-0 sm:max-w-xs">
          <ShareBar
            url={url}
            title={`${profile.display_name} · GolpoNeer`}
            text={t("share", "authorShareText").replace("{name}", profile.display_name)}
          />
        </div>
      </div>
    </section>
  );
}

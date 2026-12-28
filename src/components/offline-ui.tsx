import { useApp } from "../lib/app-context";
import type { StoryLanguage } from "../lib/types";

export function OfflineFallbackCover({
  title,
  author,
  language,
  className = "",
}: {
  title: string;
  author: string;
  language?: StoryLanguage;
  className?: string;
}) {
  return (
    <div
      aria-hidden
      className={`flex aspect-[3/4] flex-col justify-between overflow-hidden rounded-xl border border-gold/30 bg-gradient-to-br from-river via-river-dark to-ink p-2.5 text-paper shadow-card sm:p-3 ${className}`}
    >
      <div className="flex items-center justify-between">
        <span className="h-0.5 w-5 rounded-full bg-gold sm:w-6" />
        {language && (
          <span className="rounded bg-paper/15 px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wide text-paper/90 sm:text-[10px]">
            {language === "bn" ? "বাংলা" : "EN"}
          </span>
        )}
      </div>
      <div className="min-w-0">
        <p className="line-clamp-3 break-words font-serif text-xs font-bold leading-snug text-paper sm:text-sm">
          {title}
        </p>
        <p className="mt-1 truncate text-[10px] text-paper/75 sm:text-[11px]">{author}</p>
      </div>
    </div>
  );
}

export function OfflineDeviceNotice({
  onDismiss,
  className = "",
}: {
  onDismiss?: () => void;
  className?: string;
}) {
  const { t } = useApp();
  return (
    <div
      role="note"
      data-testid="offline-device-notice"
      className={`rounded-xl border border-ink/10 bg-sage/60 px-4 py-3 text-xs leading-relaxed text-ink-soft ${className}`}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 flex-1">{t("offline", "deviceNotice")}</p>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            className="shrink-0 rounded-md px-2 py-1 text-xs font-medium text-river hover:bg-white/70"
          >
            {t("common", "close")}
          </button>
        )}
      </div>
    </div>
  );
}

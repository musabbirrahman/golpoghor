import { useState, useSyncExternalStore } from "react";
import { useLocation } from "react-router-dom";
import { useApp } from "../lib/app-context";
import {
  dismissPwaInstall,
  getPwaState,
  isInstallPromptAllowedRoute,
  subscribePwaState,
  triggerPwaInstall,
} from "../lib/pwa";

export function PwaInstallPrompt() {
  const { t } = useApp();
  const { pathname } = useLocation();
  const state = useSyncExternalStore(subscribePwaState, getPwaState, getPwaState);
  const [busy, setBusy] = useState(false);

  if (
    !isInstallPromptAllowedRoute(pathname) ||
    !state.canPrompt ||
    !state.engaged ||
    state.dismissed ||
    state.installed
  ) {
    return null;
  }

  const handleInstall = async () => {
    setBusy(true);
    try {
      await triggerPwaInstall();
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside
      data-testid="pwa-install-prompt"
      aria-label={t("pwa", "title")}
      className="mb-8 rounded-xl border border-ink/10 bg-paper px-4 py-3.5 shadow-sm"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3 sm:items-center">
          <img
            src="/logo.png"
            alt=""
            aria-hidden
            className="h-9 w-9 shrink-0 rounded-lg object-cover"
          />
          <div className="min-w-0">
            <p className="font-serif text-sm font-bold text-ink">{t("pwa", "title")}</p>
            <p className="mt-0.5 text-xs leading-relaxed text-ink-soft">{t("pwa", "body")}</p>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={handleInstall}
            className="rounded-lg bg-river px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-river-dark disabled:opacity-60"
          >
            {t("pwa", "install")}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={dismissPwaInstall}
            className="rounded-lg px-2.5 py-2 text-xs font-medium text-ink-soft transition-colors hover:bg-sage hover:text-ink disabled:opacity-60"
          >
            {t("pwa", "dismiss")}
          </button>
        </div>
      </div>
    </aside>
  );
}

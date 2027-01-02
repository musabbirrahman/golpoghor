import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useApp } from "../lib/app-context";
import { shouldPromptGoogleFollowOfficial } from "../lib/auth-helpers";
import { Button, FieldError, Modal } from "./ui";

const STORAGE_PREFIX = "golponeer-follow-official-prompt:";
const dismissedMemory = new Set<string>();

function isDismissed(userId: string): boolean {
  if (dismissedMemory.has(userId)) return true;
  try {
    return window.localStorage.getItem(`${STORAGE_PREFIX}${userId}`) === "1";
  } catch {
    return false;
  }
}

function markDismissed(userId: string): void {
  dismissedMemory.add(userId);
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${userId}`, "1");
  } catch {
    /* private browsing / storage unavailable */
  }
}

const SKIP_PATHS = new Set(["/login", "/signup", "/reset-password"]);

/**
 * Explicit opt-in prompt shown once to brand-new Google-only signups.
 * Never silently follows @golponeer.
 */
export function GoogleFollowPrompt() {
  const { t, dp, isDemoMode, session, profile } = useApp();
  const { pathname } = useLocation();
  const queryClient = useQueryClient();
  const [closedForUserId, setClosedForUserId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const userId = session?.user.id ?? null;
  const skipRoute = SKIP_PATHS.has(pathname);

  const eligible =
    !skipRoute &&
    !isDemoMode &&
    !!session &&
    !!profile &&
    shouldPromptGoogleFollowOfficial({
      user: session.user,
      profile,
      alreadyDismissed: closedForUserId === session.user.id || isDismissed(session.user.id),
    });

  const checkQuery = useQuery({
    queryKey: ["google-follow-official-check", userId],
    enabled: eligible && !!userId,
    staleTime: 60_000,
    queryFn: async () => {
      const official = await dp.getProfileByUsername("golponeer");
      if (!official || official.id === userId) {
        return { officialId: null as string | null, following: true };
      }
      const following = await dp.isFollowing(official.id);
      return { officialId: official.id, following };
    },
  });

  useEffect(() => {
    if (eligible && userId && checkQuery.data?.following) {
      markDismissed(userId);
    }
  }, [eligible, userId, checkQuery.data?.following]);

  if (!eligible || !userId || !profile || checkQuery.isLoading) return null;
  const officialId = checkQuery.data?.officialId;
  if (!officialId || checkQuery.data?.following) return null;

  const dismiss = () => {
    markDismissed(userId);
    setClosedForUserId(userId);
  };

  async function onFollow() {
    if (!officialId || !userId || busy) return;
    const currentUserId = userId;
    setBusy(true);
    setError(null);
    try {
      const already = await dp.isFollowing(officialId);
      if (!already) {
        await dp.toggleFollow(officialId);
      }
      queryClient.invalidateQueries({ queryKey: ["google-follow-official-check", currentUserId] });
      queryClient.invalidateQueries({ queryKey: ["follow"] });
      queryClient.invalidateQueries({ queryKey: ["following"] });
      markDismissed(currentUserId);
      setClosedForUserId(currentUserId);
    } catch {
      setError(t("errors", "generic"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={dismiss} title={t("auth", "googleWelcomeTitle")}>
      <div className="flex flex-col gap-4 text-sm leading-relaxed text-ink-soft">
        <div className="rounded-lg border border-ink/10 bg-white/80 px-3.5 py-3">
          <p className="text-ink">
            {t("auth", "googleWelcomeHandle")}{" "}
            <span className="font-mono font-semibold text-river">@{profile.username}</span>
          </p>
          <p className="mt-1 text-xs text-ink-faint">
            {t("auth", "googleWelcomeRenameHint")}{" "}
            <Link
              to="/settings/profile"
              onClick={dismiss}
              className="font-medium text-river hover:underline"
            >
              {t("nav", "settings")}
            </Link>
          </p>
        </div>

        <p>{t("auth", "googleFollowPromptBody")}</p>
        <FieldError message={error} />

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" disabled={busy} onClick={dismiss}>
            {t("auth", "googleFollowSkip")}
          </Button>
          <Button type="button" variant="primary" disabled={busy} onClick={onFollow}>
            {busy ? t("common", "loading") : t("auth", "googleFollowConfirm")}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

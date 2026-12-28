import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Link } from "react-router-dom";
import { useApp } from "../lib/app-context";
import { usePageMeta } from "../lib/page-meta";
import { Layout } from "../components/layout";
import { OfflineDeviceNotice, OfflineFallbackCover } from "../components/offline-ui";
import { Button, ButtonLink, EmptyState } from "../components/ui";
import {
  formatByteSize,
  getOnlineSnapshot,
  listAllOfflineChapters,
  OFFLINE_CHAPTER_CAP,
  OfflineStorageError,
  refreshOfflineLibraryMetadata,
  removeAllOfflineChapters,
  removeOfflineChapter,
  removeOfflineStory,
  subscribeOfflineChanges,
  subscribeOnlineStatus,
  type OfflineChapterRecord,
} from "../lib/offline-db";
import { toBnDigits } from "../lib/utils";

interface GroupedStory {
  storyId: string;
  authorUsername: string;
  authorDisplayName: string;
  storySlug: string;
  storyTitle: string;
  language: OfflineChapterRecord["language"];
  chapters: OfflineChapterRecord[];
  totalBytes: number;
}

function fmtCount(n: number, locale: "bn" | "en"): string {
  return locale === "bn" ? toBnDigits(n) : String(n);
}

export function OfflineLibraryPage() {
  usePageMeta({ robots: "noindex" });
  const { t, locale, dp } = useApp();
  const online = useSyncExternalStore(subscribeOnlineStatus, getOnlineSnapshot, () => true);

  const [records, setRecords] = useState<OfflineChapterRecord[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [confirmRemoveAll, setConfirmRemoveAll] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [cleanupCount, setCleanupCount] = useState(0);

  const loadRecords = useCallback(async () => {
    try {
      const list = await listAllOfflineChapters();
      setRecords(list);
      setStorageError(null);
    } catch (err) {
      if (err instanceof OfflineStorageError && err.code === "unavailable") {
        setStorageError(t("offline", "storageUnavailable"));
      } else {
        setStorageError(t("offline", "saveFailed"));
      }
    } finally {
      setLoaded(true);
    }
  }, [t]);

  useEffect(() => {
    loadRecords();
    return subscribeOfflineChanges(() => {
      loadRecords();
    });
  }, [loadRecords]);

  useEffect(() => {
    if (!online) return;
    let cancelled = false;
    refreshOfflineLibraryMetadata(dp)
      .then((res) => {
        if (cancelled) return;
        if (res.removedCount > 0) setCleanupCount(res.removedCount);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [dp, online]);

  const groups = useMemo<GroupedStory[]>(() => {
    const byStory = new Map<string, GroupedStory>();
    for (const r of records) {
      const existing = byStory.get(r.storyId);
      if (existing) {
        existing.chapters.push(r);
        existing.totalBytes += r.byteSize;
      } else {
        byStory.set(r.storyId, {
          storyId: r.storyId,
          authorUsername: r.authorUsername,
          authorDisplayName: r.authorDisplayName,
          storySlug: r.storySlug,
          storyTitle: r.storyTitle,
          language: r.language,
          chapters: [r],
          totalBytes: r.byteSize,
        });
      }
    }
    const out = [...byStory.values()];
    for (const g of out) {
      g.chapters.sort(
        (a, b) =>
          a.chapterNumber - b.chapterNumber ||
          a.savedAt.localeCompare(b.savedAt) ||
          a.chapterId.localeCompare(b.chapterId),
      );
    }
    out.sort((a, b) => {
      const aLatest = a.chapters[a.chapters.length - 1]?.savedAt ?? "";
      const bLatest = b.chapters[b.chapters.length - 1]?.savedAt ?? "";
      return bLatest.localeCompare(aLatest);
    });
    return out;
  }, [records]);

  const totalBytes = useMemo(
    () => records.reduce((sum, r) => sum + r.byteSize, 0),
    [records],
  );

  const handleRemoveChapter = async (chapterId: string) => {
    setBusyKey(`ch:${chapterId}`);
    try {
      await removeOfflineChapter(chapterId);
      await loadRecords();
    } catch {
      setStorageError(t("offline", "storageUnavailable"));
    } finally {
      setBusyKey(null);
    }
  };

  const handleRemoveStory = async (storyId: string) => {
    setBusyKey(`st:${storyId}`);
    try {
      await removeOfflineStory(storyId);
      await loadRecords();
    } catch {
      setStorageError(t("offline", "storageUnavailable"));
    } finally {
      setBusyKey(null);
    }
  };

  const handleRemoveAll = async () => {
    setBusyKey("all");
    try {
      await removeAllOfflineChapters();
      setConfirmRemoveAll(false);
      await loadRecords();
    } catch {
      setStorageError(t("offline", "storageUnavailable"));
    } finally {
      setBusyKey(null);
    }
  };

  const countLabel = t("offline", "chaptersCount").replace(
    "{count}",
    fmtCount(records.length, locale),
  );
  const storageLabel = t("offline", "storageUsed").replace(
    "{size}",
    formatByteSize(totalBytes, locale),
  );
  const capLabel = locale === "bn" ? toBnDigits(OFFLINE_CHAPTER_CAP) : String(OFFLINE_CHAPTER_CAP);

  return (
    <Layout>
      <div className="mx-auto mt-6 max-w-4xl">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="font-serif text-3xl font-bold text-ink">{t("offline", "libraryTitle")}</h1>
            <div className="mt-2 h-0.5 w-10 bg-gold" aria-hidden />
            <p className="mt-2 text-sm text-ink-soft">{t("offline", "librarySubtitle")}</p>
          </div>
          {records.length > 0 && !confirmRemoveAll && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={busyKey === "all"}
              onClick={() => setConfirmRemoveAll(true)}
              data-testid="offline-remove-all-btn"
              className="shrink-0"
            >
              {t("offline", "removeAll")}
            </Button>
          )}
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2 text-xs font-medium text-ink-soft">
          <span
            data-testid="offline-count-badge"
            className="rounded-full bg-river-soft px-3 py-1 text-river-dark"
            aria-label={`${records.length} / ${capLabel}`}
          >
            {countLabel}
          </span>
          <span
            data-testid="offline-storage-used"
            className="rounded-full bg-sage px-3 py-1 text-ink"
          >
            {storageLabel}
          </span>
        </div>

        {confirmRemoveAll && (
          <div
            role="alertdialog"
            aria-label={t("offline", "removeAllConfirm")}
            data-testid="offline-remove-all-confirm"
            className="mt-4 flex flex-col gap-3 rounded-xl border border-clay/30 bg-clay-soft/60 p-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <p className="text-sm font-medium text-ink">{t("offline", "removeAllConfirm")}</p>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="danger"
                disabled={busyKey === "all"}
                onClick={handleRemoveAll}
                data-testid="offline-confirm-remove-all-btn"
              >
                {t("offline", "confirmRemoveAll")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={busyKey === "all"}
                onClick={() => setConfirmRemoveAll(false)}
              >
                {t("common", "cancel")}
              </Button>
            </div>
          </div>
        )}

        {cleanupCount > 0 && (
          <div
            role="status"
            data-testid="offline-cleanup-notice"
            className="mt-4 flex items-start justify-between gap-3 rounded-xl border border-gold/40 bg-gold-soft/40 px-4 py-3 text-sm text-ink"
          >
            <p>
              {t("offline", "cleanupNotice").replace("{count}", fmtCount(cleanupCount, locale))}
            </p>
            <button
              type="button"
              onClick={() => setCleanupCount(0)}
              className="shrink-0 rounded px-2 py-0.5 text-xs font-medium text-ink-soft hover:bg-white/60"
            >
              {t("common", "close")}
            </button>
          </div>
        )}

        <OfflineDeviceNotice className="mt-4" />

        {storageError && (
          <div
            role="status"
            data-testid="offline-storage-error"
            className="mt-4 rounded-xl border border-clay/30 bg-clay-soft/50 px-4 py-3 text-sm text-ink"
          >
            {storageError}
          </div>
        )}

        <div className="mt-6">
          {!loaded ? (
            <div className="rounded-xl bg-white p-6 text-sm text-ink-soft shadow-card">
              {t("common", "loading")}
            </div>
          ) : groups.length === 0 ? (
            <EmptyState
              title={t("offline", "libraryEmptyTitle")}
              hint={t("offline", "libraryEmptyHint")}
              action={
                online ? (
                  <ButtonLink to="/discover" variant="secondary">
                    {t("discover", "title")}
                  </ButtonLink>
                ) : undefined
              }
            />
          ) : (
            <div className="flex flex-col gap-5" data-testid="offline-story-list">
              {groups.map((g) => {
                const storyHref = `/stories/${encodeURIComponent(g.authorUsername)}/${encodeURIComponent(g.storySlug)}`;
                const storyCountText = `${fmtCount(g.chapters.length, locale)} ${
                  g.chapters.length === 1
                    ? t("offline", "savedChapterSingular")
                    : t("offline", "savedChapterPlural")
                }`;
                return (
                  <section
                    key={g.storyId}
                    data-testid={`offline-story-group-${g.storySlug}`}
                    className="overflow-hidden rounded-2xl border border-ink/10 bg-white p-4 shadow-card sm:p-5"
                  >
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                      <Link to={storyHref} className="w-20 shrink-0 sm:w-24">
                        <OfflineFallbackCover
                          title={g.storyTitle}
                          author={g.authorDisplayName}
                          language={g.language}
                        />
                      </Link>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <Link
                              to={storyHref}
                              className="font-serif text-xl font-bold text-ink hover:text-river hover:underline"
                            >
                              {g.storyTitle}
                            </Link>
                            <p className="mt-0.5 text-sm text-ink-soft">
                              {g.authorDisplayName} · {storyCountText} ·{" "}
                              {formatByteSize(g.totalBytes, locale)}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={busyKey === `st:${g.storyId}`}
                            onClick={() => handleRemoveStory(g.storyId)}
                            className="shrink-0 rounded-lg border border-ink/15 px-3 py-1.5 text-xs font-medium text-ink-soft transition-colors hover:border-clay/40 hover:bg-clay-soft/50 hover:text-clay disabled:opacity-50"
                          >
                            {t("offline", "removeStory")}
                          </button>
                        </div>

                        <ul className="mt-4 divide-y divide-ink/10 rounded-xl border border-ink/10 bg-paper/40">
                          {g.chapters.map((ch) => {
                            const chapterHref = `${storyHref}/${encodeURIComponent(ch.chapterSlug)}`;
                            return (
                              <li
                                key={ch.chapterId}
                                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 sm:flex-nowrap sm:px-4"
                              >
                                <Link
                                  to={chapterHref}
                                  className="flex min-w-0 flex-1 items-baseline gap-2 text-sm hover:text-river"
                                >
                                  <span className="shrink-0 text-xs font-medium text-ink-faint">
                                    {fmtCount(ch.chapterNumber, locale)}.
                                  </span>
                                  <span className="min-w-0 truncate font-medium text-ink">
                                    {ch.chapterTitle}
                                  </span>
                                </Link>
                                <div className="flex shrink-0 items-center gap-2">
                                  <span className="text-xs text-ink-faint">
                                    {formatByteSize(ch.byteSize, locale)}
                                  </span>
                                  <button
                                    type="button"
                                    disabled={busyKey === `ch:${ch.chapterId}`}
                                    onClick={() => handleRemoveChapter(ch.chapterId)}
                                    className="rounded-lg px-2.5 py-1 text-xs font-medium text-ink-soft transition-colors hover:bg-clay-soft/70 hover:text-clay disabled:opacity-50"
                                  >
                                    {t("offline", "remove")}
                                  </button>
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    </div>
                  </section>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </Layout>
  );
}

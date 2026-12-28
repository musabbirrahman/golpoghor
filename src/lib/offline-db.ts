import type { DataProvider } from "./data-provider";
import { isDemoMode } from "./provider";
import { toBnDigits } from "./utils";
import type {
  Chapter,
  ChapterListItem,
  Locale,
  OriginType,
  Story,
  StoryLanguage,
  TiptapDoc,
} from "./types";

export const OFFLINE_CHAPTER_CAP = 30;
export const OFFLINE_DB_NAME = isDemoMode ? "golponeer-offline-demo" : "golponeer-offline";
export const OFFLINE_DB_VERSION = 1;
export const OFFLINE_STORE_NAME = "chapters";
export const REFRESH_THROTTLE_MS = 10 * 60 * 1000;

const FIRST_SAVE_NOTICE_KEY = isDemoMode
  ? "gn:offline:first-save-notice-seen:demo"
  : "gn:offline:first-save-notice-seen";
const LAST_REFRESH_KEY = isDemoMode
  ? "gn:offline:last-refresh-at:demo"
  : "gn:offline:last-refresh-at";
const SYNC_CHANNEL_NAME = isDemoMode ? "golponeer-offline-sync-demo" : "golponeer-offline-sync";
const ALLOWED_ORIGINS = new Set<OriginType>(["original", "classic", "translation", "adaptation"]);
const NETWORK_ERR_RE =
  /failed to fetch|networkerror|network request failed|load failed|err_internet_disconnected|err_network|fetch failed|network/i;

export type OfflineErrorCode =
  | "capReached"
  | "quotaExceeded"
  | "unavailable"
  | "ineligible"
  | "unknown";

export class OfflineStorageError extends Error {
  readonly code: OfflineErrorCode;
  constructor(code: OfflineErrorCode, message?: string) {
    super(message ?? code);
    this.name = "OfflineStorageError";
    this.code = code;
  }
}

export interface OfflineChapterRecord {
  chapterId: string;
  storyId: string;
  authorUsername: string;
  authorDisplayName: string;
  storySlug: string;
  storyTitle: string;
  chapterSlug: string;
  chapterNumber: number;
  chapterTitle: string;
  content: TiptapDoc;
  originType: OriginType;
  language: StoryLanguage;
  chapterUpdatedAt: string;
  savedAt: string;
  lastVerifiedAt: string;
  byteSize: number;
  saveSource: "manual";
}

export interface SaveOfflineInput {
  story: Story;
  chapter: Chapter;
  chapterNumber: number;
}

export interface OfflineRefreshResult {
  skipped: boolean;
  error: boolean;
  removedCount: number;
  updatedCount: number;
}

let inMemoryLastRefresh = 0;
let syncChannel: BroadcastChannel | null = null;
const changeListeners = new Set<() => void>();
let globalSyncAttached = false;

function classifyDomError(err: unknown): OfflineStorageError {
  if (err instanceof OfflineStorageError) return err;
  const name = err && typeof err === "object" && "name" in err ? String((err as { name: unknown }).name) : "";
  const msg = err && typeof err === "object" && "message" in err ? String((err as { message: unknown }).message) : "";
  if (name === "QuotaExceededError" || /quota/i.test(msg)) {
    return new OfflineStorageError("quotaExceeded", msg || name);
  }
  if (name === "SecurityError" || name === "InvalidStateError" || name === "NotFoundError" || /indexeddb/i.test(msg)) {
    return new OfflineStorageError("unavailable", msg || name);
  }
  return new OfflineStorageError("unknown", msg || name || "Offline storage error");
}

function getLocalStorageItem(key: string): string | null {
  if (typeof localStorage === "undefined") return null;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function setLocalStorageItem(key: string, value: string): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota/privacy-mode failures gracefully.
  }
}

function getLastRefreshTimestamp(): number {
  if (typeof sessionStorage === "undefined") return inMemoryLastRefresh;
  try {
    const raw = sessionStorage.getItem(LAST_REFRESH_KEY);
    if (!raw) return inMemoryLastRefresh;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? Math.max(inMemoryLastRefresh, parsed) : inMemoryLastRefresh;
  } catch {
    return inMemoryLastRefresh;
  }
}

function setLastRefreshTimestamp(ts: number): void {
  inMemoryLastRefresh = ts;
  if (typeof sessionStorage === "undefined") return;
  try {
    sessionStorage.setItem(LAST_REFRESH_KEY, String(ts));
  } catch {
    // Ignore sessionStorage errors.
  }
}

function ensureSyncChannel(): BroadcastChannel | null {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") return null;
  if (!syncChannel) {
    try {
      syncChannel = new BroadcastChannel(SYNC_CHANNEL_NAME);
      syncChannel.addEventListener("message", () => {
        notifyLocalListeners();
      });
    } catch {
      return null;
    }
  }
  return syncChannel;
}

function notifyLocalListeners(): void {
  for (const cb of changeListeners) cb();
}

function broadcastOfflineChange(): void {
  notifyLocalListeners();
  try {
    ensureSyncChannel()?.postMessage({ type: "changed", ts: Date.now() });
  } catch {
    // Ignore closed/unsupported BroadcastChannel.
  }
}

function attachGlobalSyncListeners(): void {
  if (globalSyncAttached || typeof window === "undefined") return;
  globalSyncAttached = true;
  ensureSyncChannel();
  window.addEventListener("focus", () => notifyLocalListeners());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") notifyLocalListeners();
  });
}

export function subscribeOfflineChanges(cb: () => void): () => void {
  attachGlobalSyncListeners();
  changeListeners.add(cb);
  return () => {
    changeListeners.delete(cb);
  };
}

export function getOnlineSnapshot(): boolean {
  if (typeof navigator === "undefined") return true;
  return navigator.onLine !== false;
}

export function subscribeOnlineStatus(cb: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}

export function isNetworkError(err: unknown): boolean {
  if (!err) return false;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  const msg =
    err instanceof Error
      ? err.message
      : typeof err === "object" && "message" in err
        ? String((err as { message: unknown }).message)
        : String(err);
  const name =
    err instanceof Error
      ? err.name
      : typeof err === "object" && "name" in err
        ? String((err as { name: unknown }).name)
        : "";
  return name === "TypeError" && NETWORK_ERR_RE.test(msg)
    ? true
    : NETWORK_ERR_RE.test(msg);
}

export function isEligibleForOfflineSave(
  story: Pick<Story, "status" | "origin_type"> | null | undefined,
  chapter: Pick<Chapter | ChapterListItem, "status"> | null | undefined,
): boolean {
  if (!story || !chapter) return false;
  if (story.status !== "ongoing" && story.status !== "complete") return false;
  if (chapter.status !== "published") return false;
  const origin = story.origin_type ?? "original";
  return ALLOWED_ORIGINS.has(origin);
}

export function computeRecordByteSize(record: Omit<OfflineChapterRecord, "byteSize"> & { byteSize?: number }): number {
  const encoder = new TextEncoder();
  const pass1 = encoder.encode(JSON.stringify({ ...record, byteSize: 0 })).byteLength;
  return encoder.encode(JSON.stringify({ ...record, byteSize: pass1 })).byteLength;
}

export function formatByteSize(bytes: number, locale: Locale): string {
  const safe = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  let value: string;
  if (safe < 1024) {
    value = `${Math.round(safe)} B`;
  } else if (safe < 1024 * 1024) {
    value = `${(safe / 1024).toFixed(1)} KB`;
  } else {
    value = `${(safe / (1024 * 1024)).toFixed(2)} MB`;
  }
  return locale === "bn" ? toBnDigits(value) : value;
}

export function hasSeenFirstSaveNotice(): boolean {
  return getLocalStorageItem(FIRST_SAVE_NOTICE_KEY) === "1";
}

export function markFirstSaveNoticeSeen(): void {
  setLocalStorageItem(FIRST_SAVE_NOTICE_KEY, "1");
}

function buildOfflineRecord(
  input: SaveOfflineInput,
  savedAt: string,
  nowIso: string,
): OfflineChapterRecord {
  const originType: OriginType = input.story.origin_type ?? "original";
  const authorUsername = (input.story.author?.username ?? "").toLowerCase();
  const authorDisplayName =
    input.story.original_author ||
    input.story.author?.display_name ||
    authorUsername;
  const base: Omit<OfflineChapterRecord, "byteSize"> = {
    chapterId: input.chapter.id,
    storyId: input.story.id,
    authorUsername,
    authorDisplayName,
    storySlug: input.story.slug,
    storyTitle: input.story.title,
    chapterSlug: input.chapter.slug,
    chapterNumber: Math.max(1, Math.floor(input.chapterNumber)),
    chapterTitle: input.chapter.title,
    content: input.chapter.body_json,
    originType,
    language: input.story.language,
    chapterUpdatedAt: input.chapter.updated_at,
    savedAt,
    lastVerifiedAt: nowIso,
    saveSource: "manual",
  };
  return {
    ...base,
    byteSize: computeRecordByteSize(base),
  };
}

export function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined" || indexedDB === null) {
      reject(new OfflineStorageError("unavailable", "IndexedDB is unavailable"));
      return;
    }
    let req: IDBOpenDBRequest;
    try {
      req = indexedDB.open(OFFLINE_DB_NAME, OFFLINE_DB_VERSION);
    } catch (err) {
      reject(classifyDomError(err));
      return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(OFFLINE_STORE_NAME)) {
        const store = db.createObjectStore(OFFLINE_STORE_NAME, { keyPath: "chapterId" });
        store.createIndex("by_storyId", "storyId", { unique: false });
        store.createIndex("by_route", ["authorUsername", "storySlug", "chapterSlug"], { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(classifyDomError(req.error));
    req.onblocked = () => reject(new OfflineStorageError("unavailable", "IndexedDB blocked"));
  });
}

function sortChaptersAsc(list: OfflineChapterRecord[]): OfflineChapterRecord[] {
  return [...list].sort(
    (a, b) =>
      a.chapterNumber - b.chapterNumber ||
      a.savedAt.localeCompare(b.savedAt) ||
      a.chapterId.localeCompare(b.chapterId),
  );
}

export async function saveChapterOffline(
  input: SaveOfflineInput,
): Promise<{ record: OfflineChapterRecord; isFirstSave: boolean }> {
  if (!isEligibleForOfflineSave(input.story, input.chapter)) {
    throw new OfflineStorageError("ineligible", "Only published chapters of public stories can be saved offline");
  }
  const db = await openOfflineDb();
  const nowIso = new Date().toISOString();

  const savedRecord = await new Promise<OfflineChapterRecord>((resolve, reject) => {
    let settled = false;
    const fail = (err: OfflineStorageError) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    let tx: IDBTransaction;
    try {
      tx = db.transaction(OFFLINE_STORE_NAME, "readwrite");
    } catch (err) {
      db.close();
      fail(classifyDomError(err));
      return;
    }

    const store = tx.objectStore(OFFLINE_STORE_NAME);
    let finalRecord: OfflineChapterRecord | null = null;

    tx.oncomplete = () => {
      db.close();
      if (!settled && finalRecord) {
        settled = true;
        resolve(finalRecord);
      }
    };
    tx.onerror = () => {
      db.close();
      fail(classifyDomError(tx.error));
    };
    tx.onabort = () => {
      db.close();
      fail(classifyDomError(tx.error));
    };

    const safePut = (record: OfflineChapterRecord) => {
      try {
        const putReq = store.put(record);
        putReq.onerror = () => fail(classifyDomError(putReq.error));
      } catch (err) {
        fail(classifyDomError(err));
        try {
          tx.abort();
        } catch {
          // Transaction may already be aborting.
        }
      }
    };

    try {
      const getReq = store.get(input.chapter.id);
      getReq.onerror = () => fail(classifyDomError(getReq.error));
      getReq.onsuccess = () => {
        const existing = getReq.result as OfflineChapterRecord | undefined;
        if (existing) {
          finalRecord = buildOfflineRecord(input, existing.savedAt, nowIso);
          safePut(finalRecord);
          return;
        }

        const countReq = store.count();
        countReq.onerror = () => fail(classifyDomError(countReq.error));
        countReq.onsuccess = () => {
          if (countReq.result >= OFFLINE_CHAPTER_CAP) {
            fail(new OfflineStorageError("capReached", "Offline chapter limit reached"));
            try {
              tx.abort();
            } catch {
              // Transaction may already be aborting.
            }
            return;
          }
          finalRecord = buildOfflineRecord(input, nowIso, nowIso);
          safePut(finalRecord);
        };
      };
    } catch (err) {
      fail(classifyDomError(err));
      try {
        tx.abort();
      } catch {
        // Transaction may already be aborting.
      }
    }
  });

  const isFirstSave = !hasSeenFirstSaveNotice();
  if (isFirstSave) markFirstSaveNoticeSeen();
  broadcastOfflineChange();
  return { record: savedRecord, isFirstSave };
}

export async function getOfflineChapter(chapterId: string): Promise<OfflineChapterRecord | null> {
  if (!chapterId) return null;
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    let tx: IDBTransaction;
    try {
      tx = db.transaction(OFFLINE_STORE_NAME, "readonly");
    } catch (err) {
      db.close();
      reject(classifyDomError(err));
      return;
    }
    const req = tx.objectStore(OFFLINE_STORE_NAME).get(chapterId);
    req.onsuccess = () => resolve((req.result as OfflineChapterRecord | undefined) ?? null);
    req.onerror = () => reject(classifyDomError(req.error));
    tx.oncomplete = () => db.close();
    tx.onabort = () => {
      db.close();
      reject(classifyDomError(tx.error));
    };
  });
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

export async function getOfflineChapterByRoute(
  authorUsername: string,
  storySlug: string,
  chapterSlug: string,
): Promise<OfflineChapterRecord | null> {
  const userKey = safeDecode(authorUsername).toLowerCase();
  const sSlug = safeDecode(storySlug);
  const cSlug = safeDecode(chapterSlug);
  if (!userKey || !sSlug || !cSlug) return null;

  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    let tx: IDBTransaction;
    try {
      tx = db.transaction(OFFLINE_STORE_NAME, "readonly");
    } catch (err) {
      db.close();
      reject(classifyDomError(err));
      return;
    }
    const idx = tx.objectStore(OFFLINE_STORE_NAME).index("by_route");
    const req = idx.get([userKey, sSlug, cSlug]);
    req.onsuccess = () => resolve((req.result as OfflineChapterRecord | undefined) ?? null);
    req.onerror = () => reject(classifyDomError(req.error));
    tx.oncomplete = () => db.close();
    tx.onabort = () => {
      db.close();
      reject(classifyDomError(tx.error));
    };
  });
}

export async function getSavedChaptersByStoryId(storyId: string): Promise<OfflineChapterRecord[]> {
  if (!storyId) return [];
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    let tx: IDBTransaction;
    try {
      tx = db.transaction(OFFLINE_STORE_NAME, "readonly");
    } catch (err) {
      db.close();
      reject(classifyDomError(err));
      return;
    }
    const idx = tx.objectStore(OFFLINE_STORE_NAME).index("by_storyId");
    const req = idx.getAll(storyId);
    req.onsuccess = () => resolve(sortChaptersAsc((req.result as OfflineChapterRecord[]) ?? []));
    req.onerror = () => reject(classifyDomError(req.error));
    tx.oncomplete = () => db.close();
    tx.onabort = () => {
      db.close();
      reject(classifyDomError(tx.error));
    };
  });
}

export async function getSavedChaptersByStoryRoute(
  authorUsername: string,
  storySlug: string,
): Promise<OfflineChapterRecord[]> {
  const userKey = safeDecode(authorUsername).toLowerCase();
  const sSlug = safeDecode(storySlug);
  if (!userKey || !sSlug) return [];
  const all = await listAllOfflineChapters();
  return sortChaptersAsc(
    all.filter((r) => r.authorUsername.toLowerCase() === userKey && r.storySlug === sSlug),
  );
}

export async function listAllOfflineChapters(): Promise<OfflineChapterRecord[]> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    let tx: IDBTransaction;
    try {
      tx = db.transaction(OFFLINE_STORE_NAME, "readonly");
    } catch (err) {
      db.close();
      reject(classifyDomError(err));
      return;
    }
    const req = tx.objectStore(OFFLINE_STORE_NAME).getAll();
    req.onsuccess = () => {
      const list = (req.result as OfflineChapterRecord[]) ?? [];
      list.sort((a, b) => b.savedAt.localeCompare(a.savedAt) || a.chapterNumber - b.chapterNumber);
      resolve(list);
    };
    req.onerror = () => reject(classifyDomError(req.error));
    tx.oncomplete = () => db.close();
    tx.onabort = () => {
      db.close();
      reject(classifyDomError(tx.error));
    };
  });
}

export async function getOfflineChapterCount(): Promise<number> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    let tx: IDBTransaction;
    try {
      tx = db.transaction(OFFLINE_STORE_NAME, "readonly");
    } catch (err) {
      db.close();
      reject(classifyDomError(err));
      return;
    }
    const req = tx.objectStore(OFFLINE_STORE_NAME).count();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(classifyDomError(req.error));
    tx.oncomplete = () => db.close();
    tx.onabort = () => {
      db.close();
      reject(classifyDomError(tx.error));
    };
  });
}

export async function removeOfflineChapter(chapterId: string): Promise<void> {
  if (!chapterId) return;
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    let tx: IDBTransaction;
    try {
      tx = db.transaction(OFFLINE_STORE_NAME, "readwrite");
    } catch (err) {
      db.close();
      reject(classifyDomError(err));
      return;
    }
    tx.objectStore(OFFLINE_STORE_NAME).delete(chapterId);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(classifyDomError(tx.error));
    };
    tx.onabort = () => {
      db.close();
      reject(classifyDomError(tx.error));
    };
  });
  broadcastOfflineChange();
}

export async function removeOfflineStory(storyId: string): Promise<void> {
  if (!storyId) return;
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    let tx: IDBTransaction;
    try {
      tx = db.transaction(OFFLINE_STORE_NAME, "readwrite");
    } catch (err) {
      db.close();
      reject(classifyDomError(err));
      return;
    }
    const store = tx.objectStore(OFFLINE_STORE_NAME);
    const req = store.index("by_storyId").getAllKeys(storyId);
    req.onsuccess = () => {
      for (const key of req.result ?? []) store.delete(key);
    };
    req.onerror = () => reject(classifyDomError(req.error));
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(classifyDomError(tx.error));
    };
    tx.onabort = () => {
      db.close();
      reject(classifyDomError(tx.error));
    };
  });
  broadcastOfflineChange();
}

export async function removeAllOfflineChapters(): Promise<void> {
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    let tx: IDBTransaction;
    try {
      tx = db.transaction(OFFLINE_STORE_NAME, "readwrite");
    } catch (err) {
      db.close();
      reject(classifyDomError(err));
      return;
    }
    tx.objectStore(OFFLINE_STORE_NAME).clear();
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(classifyDomError(tx.error));
    };
    tx.onabort = () => {
      db.close();
      reject(classifyDomError(tx.error));
    };
  });
  broadcastOfflineChange();
}

export function computePrevNextFromSaved(
  savedChapters: readonly OfflineChapterRecord[],
  currentChapterId: string,
): { prev: OfflineChapterRecord | null; next: OfflineChapterRecord | null } {
  const sorted = sortChaptersAsc([...savedChapters]);
  const idx = sorted.findIndex((c) => c.chapterId === currentChapterId);
  if (idx < 0) return { prev: null, next: null };
  return {
    prev: idx > 0 ? sorted[idx - 1] : null,
    next: idx < sorted.length - 1 ? sorted[idx + 1] : null,
  };
}

export async function syncSavedChapterIfPresent(
  story: Story,
  chapter: Chapter,
  chapterNumber: number,
): Promise<void> {
  if (!isEligibleForOfflineSave(story, chapter)) return;
  let existing: OfflineChapterRecord | null = null;
  try {
    existing = await getOfflineChapter(chapter.id);
  } catch {
    return;
  }
  if (!existing) return;

  const nextAuthor = (story.author?.username ?? "").toLowerCase();
  const nextAuthorDisplay =
    story.original_author || story.author?.display_name || nextAuthor;
  const changed =
    existing.chapterUpdatedAt !== chapter.updated_at ||
    existing.chapterTitle !== chapter.title ||
    existing.chapterSlug !== chapter.slug ||
    existing.storyTitle !== story.title ||
    existing.storySlug !== story.slug ||
    existing.authorUsername !== nextAuthor ||
    existing.authorDisplayName !== nextAuthorDisplay ||
    existing.chapterNumber !== Math.max(1, Math.floor(chapterNumber));

  if (!changed) return;

  const nowIso = new Date().toISOString();
  const updated = buildOfflineRecord({ story, chapter, chapterNumber }, existing.savedAt, nowIso);
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(OFFLINE_STORE_NAME, "readwrite");
      tx.objectStore(OFFLINE_STORE_NAME).put(updated);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(classifyDomError(tx.error));
      };
      tx.onabort = () => {
        db.close();
        reject(classifyDomError(tx.error));
      };
    });
    broadcastOfflineChange();
  } catch {
    // Silent best-effort freshness update.
  }
}

export async function refreshOfflineLibraryMetadata(
  dp: DataProvider,
  opts?: { force?: boolean },
): Promise<OfflineRefreshResult> {
  if (!getOnlineSnapshot()) {
    return { skipped: true, error: false, removedCount: 0, updatedCount: 0 };
  }
  const now = Date.now();
  if (!opts?.force && now - getLastRefreshTimestamp() < REFRESH_THROTTLE_MS) {
    return { skipped: true, error: false, removedCount: 0, updatedCount: 0 };
  }

  let saved: OfflineChapterRecord[];
  try {
    saved = await listAllOfflineChapters();
  } catch {
    return { skipped: true, error: true, removedCount: 0, updatedCount: 0 };
  }
  if (saved.length === 0) {
    return { skipped: true, error: false, removedCount: 0, updatedCount: 0 };
  }

  let publicRows;
  try {
    publicRows = await dp.getPublicChaptersMetadata(saved.map((r) => r.chapterId));
  } catch {
    // Never remove saved chapters on network error, timeout, 429, or 5xx.
    return { skipped: false, error: true, removedCount: 0, updatedCount: 0 };
  }

  setLastRefreshTimestamp(now);
  const publicMap = new Map(publicRows.map((row) => [row.id, row]));
  const toRemove: string[] = [];
  const toUpdate: OfflineChapterRecord[] = [];
  const nowIso = new Date(now).toISOString();

  for (const rec of saved) {
    const meta = publicMap.get(rec.chapterId);
    if (!meta) {
      toRemove.push(rec.chapterId);
      continue;
    }
    if (
      rec.chapterTitle !== meta.title ||
      rec.chapterSlug !== meta.slug
    ) {
      const nextBase: Omit<OfflineChapterRecord, "byteSize"> = {
        ...rec,
        chapterTitle: meta.title,
        chapterSlug: meta.slug,
        lastVerifiedAt: nowIso,
      };
      toUpdate.push({
        ...nextBase,
        byteSize: computeRecordByteSize(nextBase),
      });
    }
  }

  if (toRemove.length === 0 && toUpdate.length === 0) {
    return { skipped: false, error: false, removedCount: 0, updatedCount: 0 };
  }

  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(OFFLINE_STORE_NAME, "readwrite");
      const store = tx.objectStore(OFFLINE_STORE_NAME);
      for (const id of toRemove) store.delete(id);
      for (const rec of toUpdate) store.put(rec);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(classifyDomError(tx.error));
      };
      tx.onabort = () => {
        db.close();
        reject(classifyDomError(tx.error));
      };
    });
    broadcastOfflineChange();
  } catch {
    return { skipped: false, error: true, removedCount: 0, updatedCount: 0 };
  }

  return {
    skipped: false,
    error: false,
    removedCount: toRemove.length,
    updatedCount: toUpdate.length,
  };
}

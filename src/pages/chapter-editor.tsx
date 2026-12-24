import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEditor, EditorContent } from "@tiptap/react";
import { Fragment, Slice, type Node as ProseMirrorNode } from "@tiptap/pm/model";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import { useApp } from "../lib/app-context";
import { usePageMeta } from "../lib/page-meta";
import { Layout } from "../components/layout";
import { Button, ButtonLink, EmptyState, Modal, Spinner, StatusBadge } from "../components/ui";
import { ChapterBody } from "./reader";
import { normalizeBlockSequence, normalizeChapterDoc } from "../lib/editor-normalize";
import { AppError, countWords, docToText, emptyDoc, isPlaceholderChapterSlug, slugify, timeAgo } from "../lib/utils";
import type { Chapter, Story, TiptapDoc } from "../lib/types";

const INVISIBLE_OR_WS = /[\s\u00A0\u200B\uFEFF]+/g;

function isEmptyPmParagraph(node: ProseMirrorNode): boolean {
  if (node.type.name !== "paragraph") return false;
  if (node.content.childCount === 0) return true;
  for (let i = 0; i < node.content.childCount; i++) {
    const child = node.content.child(i);
    if (child.type.name === "hardBreak") continue;
    if (child.isText) {
      if ((child.text ?? "").replace(INVISIBLE_OR_WS, "") !== "") return false;
      continue;
    }
    return false;
  }
  return true;
}

type SaveState = "idle" | "saving" | "saved" | "error";

function ToolbarButtons({ editor }: { editor: ReturnType<typeof useEditor> }) {
  // Re-render on every editor transaction (keystroke, selection move, mark
  // toggle) so active states and undo/redo availability are never stale:
  // the parent only re-renders on word-count/save changes, which can lag
  // several keystrokes behind the cursor.
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!editor) return;
    const refresh = () => setTick((t) => t + 1);
    editor.on("transaction", refresh);
    return () => {
      editor.off("transaction", refresh);
    };
  }, [editor]);
  if (!editor) return null;
  // NOTE: deliberately no hover tint on these buttons. On touch screens
  // :hover sticks after a tap, so an unselected button kept a faded tint
  // that looked like a half-selection.
  const btn = (active: boolean, disabled: boolean) =>
    `flex h-11 min-w-11 items-center justify-center rounded-lg px-3 text-base font-semibold ${
      active ? "bg-river font-bold text-white shadow-sm" : "text-ink"
    } ${disabled ? "cursor-not-allowed opacity-40 hover:bg-transparent" : ""}`;
  const items: { label: string; action: () => void; active: boolean; disabled: boolean; momentary: boolean; title: string }[] = [
    { label: "B", action: () => editor.chain().focus().toggleBold().run(), active: editor.isActive("bold"), disabled: false, momentary: false, title: "Bold" },
    { label: "I", action: () => editor.chain().focus().toggleItalic().run(), active: editor.isActive("italic"), disabled: false, momentary: false, title: "Italic" },
    { label: "H2", action: () => editor.chain().focus().toggleHeading({ level: 2 }).run(), active: editor.isActive("heading", { level: 2 }), disabled: false, momentary: false, title: "Heading" },
    { label: "❝", action: () => editor.chain().focus().toggleBlockquote().run(), active: editor.isActive("blockquote"), disabled: false, momentary: false, title: "Quote" },
    { label: "•", action: () => editor.chain().focus().toggleBulletList().run(), active: editor.isActive("bulletList"), disabled: false, momentary: false, title: "Bullet list" },
    { label: "1.", action: () => editor.chain().focus().toggleOrderedList().run(), active: editor.isActive("orderedList"), disabled: false, momentary: false, title: "Numbered list" },
    { label: "↩", action: () => editor.chain().focus().undo().run(), active: false, disabled: !editor.can().undo(), momentary: true, title: "Undo" },
    { label: "↪", action: () => editor.chain().focus().redo().run(), active: false, disabled: !editor.can().redo(), momentary: true, title: "Redo" },
  ];
  return (
    <>
      {items.map((it) => (
        <button key={it.title} type="button" title={it.title} aria-label={it.title} aria-pressed={it.momentary ? undefined : it.active} disabled={it.disabled} onClick={it.action} className={btn(it.active, it.disabled)}>
          {it.label}
        </button>
      ))}
    </>
  );
}

function Toolbar({ editor }: { editor: ReturnType<typeof useEditor> }) {
  if (!editor) return null;
  return (
    <div className="flex flex-wrap gap-1.5 border-b border-ink/15 px-3 py-2" role="toolbar" aria-label="Formatting">
      <ToolbarButtons editor={editor} />
    </div>
  );
}

/** Warns when unpublishing would leave the story with no published chapter. */
function LastChapterWarning({ storyId, chapterId }: { storyId: string; chapterId: string }) {
  const { t, dp } = useApp();
  const q = useQuery({
    queryKey: ["chapters", storyId, "published"],
    queryFn: () => dp.listChapters(storyId, { publishedOnly: true }),
  });
  const others = (q.data ?? []).filter((c) => c.id !== chapterId).length;
  if (q.isLoading || others > 0) return null;
  return (
    <p className="mt-3 rounded-lg bg-gold-soft px-3 py-2 text-sm text-ink-soft">
      ⚠ {t("write", "lastChapterWarning")}
    </p>
  );
}

export function ChapterEditorPage() {
  usePageMeta({ robots: "noindex" });
  const { storyId, chapterId } = useParams();
  const isNew = !chapterId;
  const { t, locale, dp, session, sessionLoading } = useApp();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [title, setTitle] = useState("");
  const [preview, setPreview] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<null | "publish" | "unpublish" | "delete">(null);
  const [chapter, setChapter] = useState<Chapter | null>(null);
  const [initialized, setInitialized] = useState(false);
  const [liveWords, setLiveWords] = useState(0);
  // Floating format trigger: hidden at the top (the in-card toolbar is
  // visible there) and while scrolling down; a scroll-up deep in a long
  // chapter reveals only the small trigger, never the full bar, so
  // re-reading is never covered. Tapping the trigger opens the full bar.
  const [floatVisible, setFloatVisible] = useState(false);
  const [floatOpen, setFloatOpen] = useState(false);

  // Serialize saves: each save waits for the previous one, newest doc always wins.
  const saveChain = useRef<Promise<void>>(Promise.resolve());
  const dirtyRef = useRef(false);
  const chapterRef = useRef<Chapter | null>(null);
  const titleRef = useRef("");
  chapterRef.current = chapter;
  titleRef.current = title;
  // Always call the LATEST save implementation (avoids stale closures from
  // the editor's onUpdate, which is bound once at editor creation).
  const saveNowRef = useRef<() => Promise<void>>(() => Promise.resolve());

  const existingQuery = useQuery({
    queryKey: ["chapter", "edit", chapterId],
    queryFn: () => dp.getChapter(chapterId!),
    enabled: !isNew,
  });

  // On the canonical /write/chapters/:chapterId route there is no :storyId
  // param — resolve the story through the chapter instead.
  const storyIdResolved = storyId ?? existingQuery.data?.story_id;
  const storyQuery = useQuery({
    queryKey: ["story", "edit", storyIdResolved],
    queryFn: () => dp.getStory(storyIdResolved!),
    enabled: !!storyIdResolved,
  });
  const story: Story | null = storyQuery.data ?? null;

  // Owner gate: the editor is the author's surface only. `denied` is false
  // while anything is still loading (the loading return below covers that
  // window), so a non-owner never sees the editor, its hydration never
  // runs, and no autosave can fire for them. Signed-out users get the
  // sign-in state instead. Moderators are denied here too — their hide
  // powers live on the admin surface, not in this editor.
  const denied = !!story && !!session && session.user.id !== story.author_id;

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [2, 3] } }),
      Placeholder.configure({ placeholder: "এখানে লিখুন… / Start writing…" }),
    ],
    content: emptyDoc(),
    editorProps: {
      attributes: { class: "tiptap richtext min-h-[320px] px-5 py-4 text-[19px] leading-[1.85] focus:outline-none" },
      transformPasted(slice) {
        if (slice.content.childCount <= 1) return slice;
        const nodes: ProseMirrorNode[] = [];
        for (let i = 0; i < slice.content.childCount; i++) {
          nodes.push(slice.content.child(i));
        }
        const res = normalizeBlockSequence(nodes, isEmptyPmParagraph, { trimEdges: true });
        if (!res.changed) return slice;
        const openStart = res.firstRemoved ? 0 : slice.openStart;
        const openEnd = res.lastRemoved ? 0 : slice.openEnd;
        return new Slice(Fragment.fromArray(res.blocks), openStart, openEnd);
      },
    },
    onUpdate: ({ editor }) => {
      setLiveWords(countWords(docToText(editor.getJSON() as TiptapDoc)));
      dirtyRef.current = true;
      scheduleSave();
    },
  });

  // Hydrate editor once, and re-hydrate if fresher server data arrives
  // while the user has no unsaved edits (never clobber in-progress work).
  useEffect(() => {
    if (denied || isNew || !existingQuery.data || !editor) return;
    const c = existingQuery.data;
    if (initialized && (dirtyRef.current || chapterRef.current?.updated_at === c.updated_at)) return;
    setChapter(c);
    setTitle(c.title);
    editor.commands.setContent(c.body_json);
    setLiveWords(c.word_count);
    setSavedAt(c.updated_at);
    setSaveState("saved");
    setInitialized(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existingQuery.data, editor, isNew, initialized, denied]);

  const doSave = useCallback(async () => {
    if (!story || !editor || denied) return;
    dirtyRef.current = false;
    setSaveState("saving");
    setError(null);
    try {
      const doc = normalizeChapterDoc(editor.getJSON() as TiptapDoc);
      const chTitle = titleRef.current.trim() || (locale === "bn" ? "শিরোনামহীন অধ্যায়" : "Untitled chapter");
      if (!chapterRef.current) {
        const created = await dp.createChapter(story.id, { title: chTitle, body: doc });
        setChapter(created);
        setSavedAt(created.updated_at);
        queryClient.setQueryData(["chapter", "edit", created.id], created);
        queryClient.invalidateQueries({ queryKey: ["chapters", story.id] });
        // The /write dashboard count comes from ["myStories"] — without
        // this, a new chapter left the dashboard one behind until reload
        // (15s staleTime serves the cached list on nav-back).
        queryClient.invalidateQueries({ queryKey: ["myStories"] });
        // Move to the canonical URL WITHOUT a router navigation: navigate()
        // would flip isNew, re-run the hydrate effect and reset the editor
        // to the pre-save snapshot, dropping keystrokes typed during the
        // create round-trip. replaceState only changes the URL bar.
        window.history.replaceState(null, "", `/write/chapters/${created.id}`);
      } else {
        const cur = chapterRef.current!;
        // The slug is NOT renamed here: autosave must never rename, or a
        // half-typed title would lock the URL. A placeholder slug is
        // replaced with the title slug once, at publish (runAction).
        const updated = await dp.updateChapter(cur.id, {
          title: chTitle,
          body: doc,
        });
        setChapter(updated);
        setSavedAt(updated.updated_at);
        // Keep the single-chapter cache fresh so reopening the editor
        // never shows pre-save content.
        queryClient.setQueryData(["chapter", "edit", cur.id], updated);
        queryClient.invalidateQueries({ queryKey: ["chapters", story.id] });
        // Keep the /write dashboard count fresh (see create branch).
        queryClient.invalidateQueries({ queryKey: ["myStories"] });
      }
      setSaveState("saved");
    } catch (err) {
      setSaveState("error");
      setError(err instanceof AppError ? t("errors", err.code) : t("errors", "generic"));
      dirtyRef.current = true; // retry will pick it up
    }
  }, [story, editor, dp, locale, queryClient, t, denied]);

  const saveNow = useCallback(() => {
    saveChain.current = saveChain.current.then(doSave);
    return saveChain.current;
  }, [doSave]);
  saveNowRef.current = saveNow;

  const debounceRef = useRef<number | null>(null);
  const scheduleSave = useCallback(() => {
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => saveNowRef.current(), 1200);
  }, []);

  // Save on blur + warn about unsaved changes.
  useEffect(() => {
    const onBlur = () => {
      if (dirtyRef.current) saveNow();
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current) {
        e.preventDefault();
      }
    };
    window.addEventListener("blur", onBlur);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("beforeunload", onBeforeUnload);
      if (debounceRef.current) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
      // SPA navigation doesn't blur the window, so flush any pending
      // autosave here — otherwise the last <1.2s of typing is silently lost.
      if (dirtyRef.current) {
        saveNowRef.current();
      }
    };
  }, [saveNow]);

  // Floating trigger visibility follows scroll direction: up reveals it,
  // down hides it; near the top it stays hidden (the in-card toolbar is
  // right there). Opening preview hides both.
  useEffect(() => {
    let lastY = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      const dy = y - lastY;
      lastY = y;
      if (Math.abs(dy) < 4) return;
      if (y < 200) {
        setFloatVisible(false);
        return;
      }
      setFloatVisible(dy < 0);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (preview) {
      setFloatOpen(false);
      setFloatVisible(false);
    }
  }, [preview]);

  async function runAction(action: "publish" | "unpublish" | "delete") {    if (!chapter) return;
    setError(null);
    try {
      if (action === "delete") {
        await dp.deleteChapter(chapter.id);
        queryClient.invalidateQueries({ queryKey: ["chapters", story?.id] });
        // Chapter count on public cards/shelves must update too.
        queryClient.invalidateQueries({ queryKey: ["stories"] });
        // And the /write dashboard count (["myStories"]) as well.
        queryClient.invalidateQueries({ queryKey: ["myStories"] });
        navigate(`/write/stories/${story?.id}`);
        return;
      }
      if (action === "publish") {
        const text = docToText(editor?.getJSON() as TiptapDoc);
        if (!title.trim() || !text.trim()) {
          setError(t("errors", "emptyChapter"));
          setConfirmAction(null);
          return;
        }
        await saveNow();
        // First publish gives a placeholder slug its real title slug.
        // Autosave never renames (see doSave), so this is the only rename,
        // and it uses the saved title — never a half-typed one.
        const curTitle = titleRef.current.trim();
        const renameSlug =
          isPlaceholderChapterSlug(chapter.slug) &&
          curTitle &&
          curTitle !== "Untitled chapter" &&
          curTitle !== "শিরোনামহীন অধ্যায়";
        const updated = await dp.updateChapter(chapter.id, {
          status: "published",
          ...(renameSlug ? { slug: slugify(curTitle) } : {}),
        });
        setChapter(updated);
      } else {
        const updated = await dp.updateChapter(chapter.id, { status: "unpublished" });
        setChapter(updated);
      }
      setConfirmAction(null);
      queryClient.invalidateQueries({ queryKey: ["chapters", story?.id] });
      // Publishing/unpublishing changes the public chapter count (and can
      // hide a story that lost its last published chapter) — refresh lists.
      queryClient.invalidateQueries({ queryKey: ["stories"] });
      // And the /write dashboard count (["myStories"]) as well.
      queryClient.invalidateQueries({ queryKey: ["myStories"] });
    } catch (err) {
      setError(err instanceof AppError ? t("errors", err.code) : t("errors", "generic"));
      setConfirmAction(null);
    }
  }

  if (sessionLoading || storyQuery.isLoading || (!isNew && existingQuery.isLoading)) {
    return <Layout><Spinner /></Layout>;
  }
  if (!story || (!isNew && !existingQuery.data)) {
    return (
      <Layout>
        <EmptyState title={t("errors", "notFound")} action={<ButtonLink to="/write">{t("common", "back")}</ButtonLink>} />
      </Layout>
    );
  }
  if (!session) {
    return (
      <Layout>
        <EmptyState
          title={t("errors", "signInRequired")}
          action={<ButtonLink to={`/login?next=${encodeURIComponent(window.location.pathname)}`}>{t("nav", "signIn")}</ButtonLink>}
        />
      </Layout>
    );
  }
  if (denied) {
    return (
      <Layout>
        <EmptyState
          title={t("errors", "notOwner")}
          action={<ButtonLink to="/">{t("nav", "home")}</ButtonLink>}
        />
      </Layout>
    );
  }

  const saveLabel =
    saveState === "saving" ? t("write", "saving")
    : saveState === "error" ? t("write", "saveFailed")
    : saveState === "saved" && savedAt ? `${t("write", "savedAt")} ${timeAgo(savedAt, locale)}`
    : dirtyRef.current ? t("write", "unsavedChanges")
    : "";

  return (
    <Layout>
      <div className="mx-auto mt-6 max-w-3xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <Link to={`/write/stories/${story.id}`} className="text-sm text-river hover:underline">
              ← {story.title}
            </Link>
            <h1 className="mt-1 font-serif text-2xl font-bold">{isNew ? t("write", "newChapter") : (title || t("write", "chapterTitle"))}</h1>
          </div>
          <div className="flex items-center gap-2">
            {chapter && <StatusBadge status={chapter.status} />}
            <span
              className={`text-sm ${saveState === "error" ? "text-clay" : "text-ink-faint"}`}
              role="status"
              aria-live="polite"
            >
              {saveLabel}
            </span>
            {saveState === "error" && (
              <Button size="sm" variant="secondary" onClick={saveNow}>{t("common", "retry")}</Button>
            )}
          </div>
        </div>
        <div className="mt-2 h-0.5 w-10 bg-gold" />

        {error && <p className="mt-3 rounded-lg bg-clay-soft px-3 py-2 text-sm text-clay-dark" role="alert">{error}</p>}

        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant={preview ? "secondary" : "ghost"} size="sm" onClick={() => setPreview((v) => !v)}>
            {t("write", "preview")}
          </Button>
          {chapter && chapter.status !== "published" && (
            <Button size="sm" onClick={() => setConfirmAction("publish")}>{t("write", "publish")}</Button>
          )}
          {chapter && chapter.status === "published" && (
            <Button size="sm" variant="secondary" onClick={() => setConfirmAction("unpublish")}>{t("write", "unpublish")}</Button>
          )}
          {chapter && (
            <Button size="sm" variant="ghost" onClick={() => setConfirmAction("delete")}>
              {t("common", "delete")}
            </Button>
          )}
          <span className="ml-auto self-center text-sm text-ink-faint">
            {liveWords} {t("write", "wordCount")}
          </span>
        </div>

        {preview ? (
          <div className="mt-4 rounded-2xl border-2 border-dashed border-gold bg-white px-5 py-8 leading-[1.85] sm:px-10">
            <p className="mb-6 text-center text-xs font-semibold uppercase tracking-widest text-gold">
              {t("write", "preview")} — {t("write", "draft")}
            </p>
            <h2 className="mb-6 text-center font-serif text-3xl font-bold">{title || "…"}</h2>
            <ChapterBody doc={normalizeChapterDoc((editor?.getJSON() as TiptapDoc) ?? emptyDoc())} />
          </div>
        ) : (
          <div className="mt-4 rounded-xl border border-ink/15 bg-white shadow-card focus-within:border-river">
            <label htmlFor="chapter-title" className="sr-only">{t("write", "chapterTitle")}</label>
            <input
              id="chapter-title"
              value={title}
              onChange={(e) => { setTitle(e.target.value); dirtyRef.current = true; scheduleSave(); }}
              placeholder={t("write", "chapterTitle")}
              className="w-full rounded-t-xl border-b border-ink/15 bg-white px-5 py-3 font-serif text-2xl font-semibold focus:border-river focus:outline-none"
            />
            <Toolbar editor={editor} />
            <EditorContent editor={editor} />
          </div>
        )}
      </div>

      <Modal
        open={confirmAction !== null}
        onClose={() => setConfirmAction(null)}
        title={confirmAction === "publish" ? t("write", "publish") : confirmAction === "unpublish" ? t("write", "unpublish") : t("common", "delete")}
      >
        <p className="text-sm text-ink-soft">
          {confirmAction === "publish" ? t("write", "publishConfirm") : t("write", "deleteConfirm")}
        </p>
        {confirmAction === "unpublish" && chapter?.status === "published" &&
          (story?.status === "ongoing" || story?.status === "complete") && (
          <LastChapterWarning storyId={story.id} chapterId={chapter.id} />
        )}
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirmAction(null)}>{t("common", "cancel")}</Button>
          <Button
            variant={confirmAction === "delete" ? "danger" : "primary"}
            onClick={() => confirmAction && runAction(confirmAction)}
          >
            {t("common", "confirm")}
          </Button>
        </div>
      </Modal>

      {!preview && editor && (
        <>
          <button
            type="button"
            aria-label={t("write", "formatting")}
            onClick={() => setFloatOpen(true)}
            className={`fixed right-4 top-20 z-40 flex h-12 w-12 items-center justify-center rounded-full bg-river text-base font-bold text-white shadow-lift transition-all duration-300 md:right-8 md:top-20 ${floatVisible && !floatOpen ? "translate-y-0 opacity-100" : "pointer-events-none -translate-y-4 opacity-0"}`}
          >
            Aa
          </button>
          {floatOpen && (
            <div className="fixed inset-x-4 top-20 z-50 rounded-2xl border border-ink/15 bg-white p-3 shadow-lift sm:left-auto sm:right-6 sm:w-[380px] md:top-20" role="toolbar" aria-label="Formatting">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-sm font-semibold text-ink-soft">{t("write", "formatting")}</span>
                <button
                  type="button"
                  aria-label={t("common", "close")}
                  onClick={() => {
                    setFloatOpen(false);
                    if (window.scrollY > 200) setFloatVisible(true);
                  }}
                  className="flex h-9 w-9 items-center justify-center rounded-full text-lg text-ink-soft hover:bg-sage"
                >
                  ×
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <ToolbarButtons editor={editor} />
              </div>
            </div>
          )}
        </>
      )}
    </Layout>
  );
}

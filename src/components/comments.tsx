import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useApp } from "../lib/app-context";
import { Avatar, Button } from "./ui";
import { UserBadgeList } from "./badge";
import { CommentSkeleton } from "./skeleton";
import { ReportDialog } from "./report-dialog";
import { AppError, timeAgo, toBnDigits } from "../lib/utils";
import type { Comment } from "../lib/types";

export type CommentTheme = "light" | "warm" | "sepia" | "dark";

function themeBgText(theme: CommentTheme): string {
  return theme === "dark"
    ? "bg-[#1e1d1a] text-[#e8e4d8]"
    : theme === "sepia"
      ? "bg-[#f4ecd8] text-[#3a2f22]"
      : theme === "warm"
        ? "bg-paper text-ink"
        : "bg-white text-ink";
}

function themeCardCls(theme: CommentTheme): string {
  return `${themeBgText(theme)} border ${
    theme === "dark"
      ? "border-white/10"
      : theme === "warm"
        ? "border-ink/10"
        : theme === "sepia"
          ? "border-[#3a2f22]/10"
          : "border-ink/5"
  }`;
}

function themeFaintCls(theme: CommentTheme): string {
  return theme === "dark"
    ? "text-[#e8e4d8]/65"
    : theme === "sepia"
      ? "text-[#3a2f22]/65"
      : "text-ink-faint";
}

function themeSubtleBorderCls(theme: CommentTheme): string {
  return theme === "dark"
    ? "border-white/15"
    : theme === "sepia"
      ? "border-[#3a2f22]/15"
      : "border-ink/15";
}

function fmtCount(n: number, locale: "bn" | "en"): string {
  return locale === "bn" ? toBnDigits(n) : String(n);
}

/** Distinct flat thumbs-up icon for comment likes (not a heart). */
function ThumbsUpIcon({ filled }: { filled: boolean }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className="shrink-0"
    >
      <path d="M7 10v12" />
      <path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z" />
    </svg>
  );
}

/** Crisp heart icon reserved strictly for Author Love. */
function HeartIcon({ filled, size = 14 }: { filled: boolean; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className="shrink-0"
    >
      <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
    </svg>
  );
}

function ReplyIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className="shrink-0"
    >
      <polyline points="9 17 4 12 9 7" />
      <path d="M20 18v-2a4 4 0 0 0-4-4H4" />
    </svg>
  );
}

function AuthorLoveBadge({ label, theme }: { label: string; theme: CommentTheme }) {
  const cls =
    theme === "dark"
      ? "border-[#c88d82]/45 bg-gradient-to-b from-[#4d2824]/90 to-[#3a1f1c]/90 text-[#f3c5be] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
      : "border-[#c88d82]/55 bg-gradient-to-b from-[#fdf3f0] to-[#f4dcd6] text-[#8d3b32] shadow-[inset_0_1px_0_rgba(255,255,255,0.7)]";
  return (
    <span
      className={`inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-tight ${cls}`}
    >
      <HeartIcon filled size={11} />
      <span className="truncate">{label}</span>
    </span>
  );
}

export function CommentSection({
  storyId,
  storyAuthorId,
  chapterId,
  className,
  theme = "light",
}: {
  storyId: string;
  storyAuthorId: string;
  chapterId: string | null;
  className?: string;
  theme?: CommentTheme;
}) {
  const { t, locale, dp, session, profile } = useApp();
  const location = useLocation();
  const queryClient = useQueryClient();

  const [body, setBody] = useState("");
  const [replyParentId, setReplyParentId] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState("");
  const [editId, setEditId] = useState<string | null>(null);
  const [editBody, setEditBody] = useState("");
  const [reportId, setReportId] = useState<string | null>(null);
  const [hideConfirmId, setHideConfirmId] = useState<string | null>(null);
  const [authPromptId, setAuthPromptId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<{ commentId: string; message: string } | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const scrolledHashRef = useRef<string>("");

  const queryKey = useMemo(
    () => (chapterId ? (["comments", "chapter", chapterId] as const) : (["comments", "story", storyId] as const)),
    [chapterId, storyId]
  );

  const commentsQuery = useQuery({
    queryKey,
    queryFn: () => (chapterId ? dp.listComments(chapterId) : dp.listStoryComments(storyId)),
  });

  const commentAuthorIds = useMemo(() => {
    const ids = (commentsQuery.data ?? []).map((c) => c.author_id).filter(Boolean);
    return [...new Set(ids)].sort();
  }, [commentsQuery.data]);

  const commentBadgesQuery = useQuery({
    queryKey: ["user-badges", commentAuthorIds],
    queryFn: () => dp.getUserBadges(commentAuthorIds),
    enabled: commentAuthorIds.length > 0,
    staleTime: 60_000,
  });
  const commentWinCountsQuery = useQuery({
    queryKey: ["anthology-win-counts", commentAuthorIds],
    queryFn: () => dp.getAnthologyWinCounts(commentAuthorIds),
    enabled: commentAuthorIds.length > 0,
    staleTime: 60_000,
  });

  // Group strictly 1-level replies under visible top-level parents.
  // Replies whose parent was hidden/removed by moderation are suppressed cleanly.
  const { topLevel, repliesByParent, visibleCount } = useMemo(() => {
    const all = commentsQuery.data ?? [];
    const top: Comment[] = [];
    const topIds = new Set<string>();
    for (const c of all) {
      if (!c.parent_id) {
        top.push(c);
        topIds.add(c.id);
      }
    }
    const grouped = new Map<string, Comment[]>();
    let replyTotal = 0;
    for (const c of all) {
      if (c.parent_id && topIds.has(c.parent_id)) {
        const list = grouped.get(c.parent_id);
        if (list) list.push(c);
        else grouped.set(c.parent_id, [c]);
        replyTotal++;
      }
    }
    return {
      topLevel: top,
      repliesByParent: grouped,
      visibleCount: top.length + replyTotal,
    };
  }, [commentsQuery.data]);

  // Deep-link scroll + subtle highlight for #comment-<id> links from notifications.
  useEffect(() => {
    const hash = location.hash;
    if (!hash || !hash.startsWith("#comment-")) return;
    if (!commentsQuery.data?.length) return;
    if (scrolledHashRef.current === hash) return;
    const targetId = hash.slice("#comment-".length);
    const el = document.getElementById(`comment-${targetId}`);
    if (!el) return;
    scrolledHashRef.current = hash;
    setHighlightId(targetId);
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    const timer = window.setTimeout(() => {
      setHighlightId((prev) => (prev === targetId ? null : prev));
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [location.hash, commentsQuery.data]);

  const createMutation = useMutation({
    mutationFn: () =>
      chapterId ? dp.createComment(chapterId, body) : dp.createStoryComment(storyId, body),
    onSuccess: () => {
      setBody("");
      setActionError(null);
      queryClient.invalidateQueries({ queryKey });
    },
  });

  const replyMutation = useMutation({
    mutationFn: ({ parentId, text }: { parentId: string; text: string }) =>
      chapterId
        ? dp.createComment(chapterId, text, parentId)
        : dp.createStoryComment(storyId, text, parentId),
    onSuccess: () => {
      setReplyParentId(null);
      setReplyBody("");
      setActionError(null);
      queryClient.invalidateQueries({ queryKey });
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, text }: { id: string; text: string }) => dp.updateComment(id, text),
    onSuccess: () => {
      setEditId(null);
      setActionError(null);
      queryClient.invalidateQueries({ queryKey });
    },
  });

  const formatError = (err: unknown): string | null => {
    if (!err) return null;
    if (err instanceof AppError) {
      const translated = t("errors", err.code);
      return translated === err.code ? t("errors", "generic") : translated;
    }
    return t("errors", "generic");
  };

  const deleteMutation = useMutation({
    mutationFn: (id: string) => dp.deleteComment(id),
    onMutate: () => {
      setActionError(null);
    },
    onSuccess: () => {
      setActionError(null);
      queryClient.invalidateQueries({ queryKey });
    },
    onError: (e, id) => {
      setActionError({ commentId: id, message: formatError(e) ?? t("errors", "generic") });
    },
  });

  const authorHideMutation = useMutation({
    mutationFn: (id: string) => dp.authorHideComment(id),
    onMutate: () => {
      setActionError(null);
    },
    onSuccess: () => {
      setHideConfirmId(null);
      setActionError(null);
      queryClient.invalidateQueries({ queryKey });
    },
    onError: (e, id) => {
      setActionError({ commentId: id, message: formatError(e) ?? t("errors", "generic") });
    },
  });

  const likeMutation = useMutation({
    mutationFn: (commentId: string) => dp.toggleCommentLike(commentId),
    onMutate: async (commentId) => {
      setActionError(null);
      await queryClient.cancelQueries({ queryKey });
      const prev = queryClient.getQueryData<Comment[]>(queryKey);
      queryClient.setQueryData<Comment[]>(queryKey, (old) =>
        (old ?? []).map((c) => {
          if (c.id !== commentId) return c;
          const nextLiked = !c.liked_by_me;
          return {
            ...c,
            liked_by_me: nextLiked,
            like_count: Math.max(0, c.like_count + (nextLiked ? 1 : -1)),
          };
        })
      );
      return { prev };
    },
    onSuccess: (res, commentId) => {
      queryClient.setQueryData<Comment[]>(queryKey, (old) =>
        (old ?? []).map((c) =>
          c.id === commentId ? { ...c, liked_by_me: res.liked, like_count: res.count } : c
        )
      );
    },
    onError: (e, commentId, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(queryKey, ctx.prev);
      setActionError({ commentId, message: formatError(e) ?? t("errors", "generic") });
    },
  });

  const loveMutation = useMutation({
    mutationFn: (commentId: string) => dp.toggleCommentAuthorLove(commentId),
    onMutate: async (commentId) => {
      setActionError(null);
      await queryClient.cancelQueries({ queryKey });
      const prev = queryClient.getQueryData<Comment[]>(queryKey);
      queryClient.setQueryData<Comment[]>(queryKey, (old) =>
        (old ?? []).map((c) =>
          c.id === commentId ? { ...c, author_loved: !c.author_loved } : c
        )
      );
      return { prev };
    },
    onSuccess: (loved, commentId) => {
      queryClient.setQueryData<Comment[]>(queryKey, (old) =>
        (old ?? []).map((c) =>
          c.id === commentId ? { ...c, author_loved: loved } : c
        )
      );
    },
    onError: (e, commentId, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(queryKey, ctx.prev);
      setActionError({ commentId, message: formatError(e) ?? t("errors", "generic") });
    },
  });

  const { reset: resetCreate } = createMutation;
  const { reset: resetReply } = replyMutation;
  const { reset: resetUpdate } = updateMutation;

  const scopeKey = `${storyId}:${chapterId ?? ""}`;
  const [prevScopeKey, setPrevScopeKey] = useState(scopeKey);
  if (prevScopeKey !== scopeKey) {
    setPrevScopeKey(scopeKey);
    setReplyParentId(null);
    setReplyBody("");
    setEditId(null);
    setEditBody("");
    setHideConfirmId(null);
    setAuthPromptId(null);
    setActionError(null);
  }

  useEffect(() => {
    resetCreate();
    resetReply();
    resetUpdate();
  }, [scopeKey, resetCreate, resetReply, resetUpdate]);

  const isStoryAuthor = !!session?.user.id && session.user.id === storyAuthorId;
  const headingId = chapterId ? "comments-heading" : "story-comments-heading";
  const inputId = chapterId ? "comment-body" : "story-comment-body";
  const headingText = chapterId ? t("comments", "title") : t("comments", "storyCommentsHeading");
  const placeholderText = chapterId ? t("comments", "placeholder") : t("comments", "storyPlaceholder");
  const loginNextUrl = `/login?next=${encodeURIComponent(location.pathname)}`;

  const createErr = formatError(createMutation.error);
  const replyErr = formatError(replyMutation.error);
  const editErr = formatError(updateMutation.error);

  const isDark = theme === "dark";
  const activeLikeCls = isDark
    ? "text-[#8cc6b4] font-semibold"
    : "text-river font-semibold";
  const activeLoveBtnCls = isDark
    ? "text-[#f0b4aa] font-semibold"
    : "text-[#9c4036] font-semibold";

  const renderComment = (c: Comment, isReply: boolean) => {
    const author = c.author;
    const username = author?.username?.trim() || "";
    const hasProfileLink = username.length > 0;
    const displayName = author?.display_name?.trim() || t("comments", "deletedUser");
    const badges =
      commentBadgesQuery.data && Object.hasOwn(commentBadgesQuery.data, c.author_id)
        ? commentBadgesQuery.data[c.author_id]
        : null;
    const anthologyWins =
      commentWinCountsQuery.data && Object.hasOwn(commentWinCountsQuery.data, c.author_id)
        ? commentWinCountsQuery.data[c.author_id]
        : undefined;
    const isOwner = !!profile?.id && c.author_id === profile.id;
    const isHighlighted = highlightId === c.id;
    const profileHref = `/authors/${encodeURIComponent(username)}`;

    return (
      <article
        key={c.id}
        id={`comment-${c.id}`}
        className={`min-w-0 scroll-mt-24 rounded-xl transition-shadow ${
          isReply ? "p-3 sm:p-3.5" : "p-3.5 sm:p-4"
        } shadow-card ${themeCardCls(theme)} ${isHighlighted ? "ring-2 ring-gold/70" : ""}`}
      >
        <div className="flex min-w-0 items-start gap-2.5">
          {hasProfileLink ? (
            <Link
              to={profileHref}
              className="shrink-0 rounded-full focus-visible:rounded-full"
              aria-label={displayName}
            >
              <Avatar
                name={displayName}
                size="sm"
                src={dp.avatarUrl(author?.avatar_path ?? null)}
              />
            </Link>
          ) : (
            <span className="shrink-0">
              <Avatar name={displayName} size="sm" src={null} />
            </span>
          )}

          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">
              {hasProfileLink ? (
                <Link
                  to={profileHref}
                  className="max-w-full truncate text-sm font-semibold hover:underline focus-visible:rounded"
                >
                  {displayName}
                </Link>
              ) : (
                <span className={`max-w-full truncate text-sm font-semibold ${themeFaintCls(theme)}`}>
                  {displayName}
                </span>
              )}
              <UserBadgeList badges={badges} max={3} variant="icon" anthologyWins={anthologyWins} />
            </div>

            <div className={`mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs ${themeFaintCls(theme)}`}>
              <span>
                {timeAgo(c.created_at, locale)}
                {c.edited_at ? ` · ${t("comments", "edited")}` : ""}
              </span>
              {c.author_loved && (
                <AuthorLoveBadge label={t("comments", "authorLoved")} theme={theme} />
              )}
            </div>
          </div>
        </div>

        {editId === c.id ? (
          <form
            className="mt-2.5"
            onSubmit={(e) => {
              e.preventDefault();
              if (editBody.trim()) updateMutation.mutate({ id: c.id, text: editBody });
            }}
          >
            <label htmlFor={`comment-edit-${c.id}`} className="sr-only">
              {t("comments", "edit")}
            </label>
            <textarea
              id={`comment-edit-${c.id}`}
              value={editBody}
              onChange={(e) => {
                setEditBody(e.target.value);
                if (updateMutation.error) updateMutation.reset();
              }}
              rows={3}
              maxLength={2000}
              className={`w-full rounded-xl border px-3.5 py-2.5 text-sm focus:border-river focus:outline-none focus:ring-1 focus:ring-river ${themeSubtleBorderCls(theme)} ${themeBgText(theme)}`}
            />
            {editErr && (
              <p className="mt-1 text-sm text-clay" role="alert">
                {editErr}
              </p>
            )}
            <div className="mt-2 flex justify-end gap-2">
              <Button
                variant="ghost"
                size="sm"
                type="button"
                onClick={() => {
                  setEditId(null);
                  updateMutation.reset();
                }}
                className={
                  isDark
                    ? "!text-[#e8e4d8]/80 hover:!bg-white/10 hover:!text-white"
                    : undefined
                }
              >
                {t("common", "cancel")}
              </Button>
              <Button size="sm" type="submit" disabled={updateMutation.isPending || !editBody.trim()}>
                {t("comments", "save")}
              </Button>
            </div>
          </form>
        ) : (
          <p className="mt-2.5 whitespace-pre-line break-words text-[15px] leading-relaxed">
            {c.body}
          </p>
        )}

        <div className={`mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs ${themeFaintCls(theme)}`}>
          <button
            type="button"
            aria-pressed={c.liked_by_me}
            aria-label={c.liked_by_me ? t("comments", "unlike") : t("comments", "like")}
            onClick={() => {
              if (!session) {
                setAuthPromptId((prev) => (prev === c.id ? null : c.id));
                return;
              }
              setAuthPromptId(null);
              likeMutation.mutate(c.id);
            }}
            className={`inline-flex items-center gap-1 rounded-full px-1.5 py-1 transition-colors focus-visible:rounded-full ${
              c.liked_by_me
                ? activeLikeCls
                : isDark
                  ? "hover:bg-white/10 hover:text-white"
                  : "hover:bg-ink/5 hover:text-ink"
            }`}
          >
            <ThumbsUpIcon filled={c.liked_by_me} />
            <span>
              {c.like_count > 0 ? fmtCount(c.like_count, locale) : t("comments", "like")}
            </span>
          </button>

          {!isReply && (
            <button
              type="button"
              onClick={() => {
                if (!session) {
                  setAuthPromptId((prev) => (prev === c.id ? null : c.id));
                  return;
                }
                setAuthPromptId(null);
                replyMutation.reset();
                setActionError(null);
                setReplyParentId((prev) => (prev === c.id ? null : c.id));
                setReplyBody("");
              }}
              className={`inline-flex items-center gap-1 rounded-full px-1.5 py-1 transition-colors focus-visible:rounded-full ${
                isDark
                  ? "hover:bg-white/10 hover:text-white"
                  : "hover:bg-ink/5 hover:text-ink"
              }`}
            >
              <ReplyIcon />
              <span>{t("comments", "reply")}</span>
            </button>
          )}

          {isStoryAuthor && (
            <button
              type="button"
              aria-pressed={c.author_loved}
              aria-label={c.author_loved ? t("comments", "unloveComment") : t("comments", "loveComment")}
              onClick={() => loveMutation.mutate(c.id)}
              className={`inline-flex items-center gap-1 rounded-full px-1.5 py-1 transition-colors focus-visible:rounded-full ${
                c.author_loved
                  ? activeLoveBtnCls
                  : isDark
                    ? "hover:bg-white/10 hover:text-white"
                    : "hover:bg-ink/5 hover:text-ink"
              }`}
            >
              <HeartIcon filled={c.author_loved} size={13} />
              <span>
                {c.author_loved ? t("comments", "unloveComment") : t("comments", "loveComment")}
              </span>
            </button>
          )}

          <div className="ml-auto flex flex-wrap items-center gap-x-2.5 gap-y-1">
            {isOwner && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    updateMutation.reset();
                    setActionError(null);
                    setEditId(c.id);
                    setEditBody(c.body);
                  }}
                  className="underline hover:text-clay focus-visible:rounded"
                >
                  {t("comments", "edit")}
                </button>
                <button
                  type="button"
                  onClick={() => deleteMutation.mutate(c.id)}
                  className="underline hover:text-clay focus-visible:rounded"
                >
                  {t("comments", "delete")}
                </button>
              </>
            )}
            {isStoryAuthor && !isOwner && (
              <button
                type="button"
                onClick={() => setHideConfirmId((prev) => (prev === c.id ? null : c.id))}
                className="underline hover:text-clay focus-visible:rounded"
              >
                {t("comments", "hideComment")}
              </button>
            )}
            {session && !isOwner && (
              <button
                type="button"
                onClick={() => setReportId(c.id)}
                className="underline hover:text-clay focus-visible:rounded"
              >
                {isStoryAuthor ? t("comments", "reportToAdmin") : t("story", "report")}
              </button>
            )}
          </div>
        </div>

        {actionError?.commentId === c.id && (
          <p className="mt-2 text-xs text-clay" role="alert">
            {actionError.message}
          </p>
        )}

        {isStoryAuthor && !isOwner && hideConfirmId === c.id && (
          <div
            className={`mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs ${
              isDark ? "bg-white/10 text-[#e8e4d8]" : "bg-clay-soft/60 text-ink"
            }`}
          >
            <span>{t("comments", "hideCommentConfirm")}</span>
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" type="button" onClick={() => setHideConfirmId(null)}>
                {t("common", "cancel")}
              </Button>
              <Button
                size="sm"
                variant="danger"
                type="button"
                disabled={authorHideMutation.isPending}
                onClick={() => authorHideMutation.mutate(c.id)}
              >
                {t("comments", "hideComment")}
              </Button>
            </div>
          </div>
        )}

        {!session && authPromptId === c.id && (
          <p
            className={`mt-2.5 rounded-lg px-3 py-2 text-xs ${
              isDark ? "bg-white/10 text-[#e8e4d8]" : "bg-sage text-ink-soft"
            }`}
          >
            {t("comments", "signInToInteract")}{" "}
            <Link
              to={loginNextUrl}
              className={`font-semibold underline ${isDark ? "text-[#8cc6b4]" : "text-river"}`}
            >
              {t("nav", "signIn")}
            </Link>
          </p>
        )}

        {!isReply && session && replyParentId === c.id && (
          <form
            className="mt-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (replyBody.trim()) {
                replyMutation.mutate({ parentId: c.id, text: replyBody });
              }
            }}
          >
            <label htmlFor={`reply-body-${c.id}`} className={`mb-1 block text-xs ${themeFaintCls(theme)}`}>
              {t("comments", "replyingTo").replace("{name}", displayName)}
            </label>
            <textarea
              id={`reply-body-${c.id}`}
              value={replyBody}
              onChange={(e) => {
                setReplyBody(e.target.value);
                if (replyMutation.error) replyMutation.reset();
              }}
              placeholder={t("comments", "replyPlaceholder")}
              rows={2}
              maxLength={2000}
              className={`w-full rounded-xl border px-3.5 py-2.5 text-sm focus:border-river focus:outline-none focus:ring-1 focus:ring-river ${themeSubtleBorderCls(theme)} ${themeBgText(theme)}`}
            />
            {replyErr && (
              <p className="mt-1 text-sm text-clay" role="alert">
                {replyErr}
              </p>
            )}
            <div className="mt-2 flex justify-end gap-2">
              <Button
                variant="ghost"
                size="sm"
                type="button"
                onClick={() => {
                  setReplyParentId(null);
                  setReplyBody("");
                  replyMutation.reset();
                }}
                className={
                  isDark
                    ? "!text-[#e8e4d8]/80 hover:!bg-white/10 hover:!text-white"
                    : undefined
                }
              >
                {t("common", "cancel")}
              </Button>
              <Button size="sm" type="submit" disabled={replyMutation.isPending || !replyBody.trim()}>
                {t("comments", "postReply")}
              </Button>
            </div>
          </form>
        )}
      </article>
    );
  };

  return (
    <section
      className={chapterId ? `mx-3 sm:mx-auto mt-12 ${className ?? "max-w-reader"}` : `min-w-0 ${className ?? ""}`}
      aria-labelledby={headingId}
    >
      <h2 id={headingId} className="font-serif text-2xl font-bold">
        {headingText} ({fmtCount(visibleCount, locale)})
      </h2>
      <div className="mt-2 h-0.5 w-10 bg-gold" aria-hidden />

      {session ? (
        <form
          className="mt-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (body.trim()) createMutation.mutate();
          }}
        >
          <label htmlFor={inputId} className="sr-only">
            {placeholderText}
          </label>
          <textarea
            id={inputId}
            value={body}
            onChange={(e) => {
              setBody(e.target.value);
              if (createMutation.error) createMutation.reset();
            }}
            placeholder={placeholderText}
            rows={3}
            maxLength={2000}
            className={`w-full rounded-xl border px-4 py-3 focus:border-river focus:outline-none focus:ring-1 focus:ring-river ${themeSubtleBorderCls(theme)} ${themeBgText(theme)}`}
          />
          {createErr && (
            <p className="mt-1 text-sm text-clay" role="alert">
              {createErr}
            </p>
          )}
          <div className="mt-2 flex justify-end">
            <Button type="submit" disabled={createMutation.isPending || !body.trim()}>
              {t("comments", "post")}
            </Button>
          </div>
        </form>
      ) : (
        <div className="mt-4">
          <p className={`rounded-xl px-4 py-3 text-sm ${isDark ? "bg-white/10 text-[#e8e4d8]" : "bg-sage"}`}>
            <Link
              to={loginNextUrl}
              className={`font-medium hover:underline ${isDark ? "text-[#8cc6b4]" : "text-river"}`}
            >
              {t("comments", "signInToComment")}
            </Link>
          </p>
        </div>
      )}

      <div className="mt-6 flex flex-col gap-4">
        {commentsQuery.isLoading ? (
          <>
            {[0, 1, 2].map((i) => (
              <CommentSkeleton key={i} />
            ))}
          </>
        ) : topLevel.length ? (
          topLevel.map((c) => {
            const replies = repliesByParent.get(c.id) ?? [];
            return (
              <div key={c.id} className="min-w-0">
                {renderComment(c, false)}
                {replies.length > 0 && (
                  <div
                    className={`mt-2.5 ml-3 flex min-w-0 flex-col gap-2.5 border-l-2 pl-2.5 sm:ml-6 sm:pl-4 ${
                      isDark
                        ? "border-white/15"
                        : theme === "sepia"
                          ? "border-[#3a2f22]/15"
                          : "border-ink/10"
                    }`}
                  >
                    {replies.map((r) => renderComment(r, true))}
                  </div>
                )}
              </div>
            );
          })
        ) : (
          <p className={`text-sm ${themeFaintCls(theme)}`}>{t("comments", "empty")}</p>
        )}
      </div>

      <ReportDialog
        open={!!reportId}
        onClose={() => setReportId(null)}
        targetType="comment"
        targetId={reportId ?? ""}
        targetLabel={headingText}
      />
    </section>
  );
}

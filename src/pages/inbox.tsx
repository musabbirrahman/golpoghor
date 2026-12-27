import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useApp } from "../lib/app-context";
import { usePageMeta } from "../lib/page-meta";
import { Layout } from "../components/layout";
import { Badge, Button, ButtonLink, Card, EmptyState, Spinner } from "../components/ui";
import { SentMessagesList } from "../components/sent-messages";
import { NotificationListSkeleton } from "../components/skeleton";
import { notificationText } from "../lib/notifications";
import { timeAgo } from "../lib/utils";
import type { AppNotification } from "../lib/types";

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { t, session, sessionLoading } = useApp();
  if (sessionLoading) return <Layout><Spinner /></Layout>;
  if (!session) {
    return (
      <Layout>
        <EmptyState
          title={t("errors", "signInRequired")}
          action={<ButtonLink to="/login">{t("nav", "signIn")}</ButtonLink>}
        />
      </Layout>
    );
  }
  return <>{children}</>;
}

const TYPE_TONE: Record<AppNotification["type"], "gold" | "clay" | "sage" | "river"> = {
  new_chapter: "sage",
  report_received: "clay",
  report_update: "gold",
  content_hidden: "clay",
  content_restored: "sage",
  appeal_submitted: "gold",
  appeal_decision: "river",
  admin_message: "gold",
  story_featured: "gold",
  comment_new: "river",
  comment_reply: "sage",
  comment_loved: "gold",
  new_follower: "river",
  new_story: "sage",
  keepsake_liked: "gold",
  writer_milestone: "gold",
  writer_weekly_digest: "river",
  anthology_open: "river",
  anthology_winners: "gold",
  payment_approved: "river",
  payment_rejected: "clay",
  payment_reversed: "clay",
  tip_received: "gold",
  tip_reversed: "clay",
  payout_recorded: "river",
};

function NotificationRow({ n }: { n: AppNotification }) {
  const { locale, dp } = useApp();
  const queryClient = useQueryClient();
  const { title, body } = notificationText(locale, n);
  const tone = Object.hasOwn(TYPE_TONE, n.type) ? TYPE_TONE[n.type] : "sage";

  const markRead = async () => {
    if (n.is_read) return;
    await dp.markNotificationRead(n.id, true);
    queryClient.invalidateQueries({ queryKey: ["notifications"] });
  };

  const inner = (
    <div
      className={`flex gap-3 px-5 py-4 ${n.is_read ? "" : "bg-gold-soft/40"}`}
      onClick={() => {
        if (!n.is_read) void markRead();
      }}
    >
      <span
        className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${n.is_read ? "bg-ink/15" : "bg-gold"}`}
        aria-hidden
      />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={tone}>{title}</Badge>
          <span className="ml-auto text-xs text-ink-faint">{timeAgo(n.created_at, locale)}</span>
        </div>
        <p className="mt-1 break-words text-sm text-ink-soft">{body}</p>
      </div>
    </div>
  );

  return n.link ? (
    <Link to={n.link} className="block transition-colors hover:bg-sage/40">
      {inner}
    </Link>
  ) : (
    inner
  );
}

export function InboxPage() {
  usePageMeta({ robots: "noindex" });
  const { t, dp, session, isModerator } = useApp();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<"received" | "sent">("received");
  const digestCheckedRef = useRef<string | null>(null);

  // Generate at most one weekly writer encouragement digest per ISO week (skips zero activity).
  useEffect(() => {
    const uid = session?.user.id;
    if (!uid || digestCheckedRef.current === uid) return;
    digestCheckedRef.current = uid;
    dp.ensureWriterWeeklyDigest()
      .then((created) => {
        if (created) queryClient.invalidateQueries({ queryKey: ["notifications"] });
      })
      .catch(() => {});
  }, [session?.user.id, dp, queryClient]);

  const listQuery = useQuery({
    queryKey: ["notifications"],
    queryFn: () => dp.listNotifications({ limit: 50 }),
    enabled: !!session,
  });
  const sentQuery = useQuery({
    queryKey: ["sent-messages"],
    queryFn: () => dp.listSentMessages({ limit: 50 }),
    enabled: !!session,
    retry: 0,
  });

  const items = listQuery.data ?? [];
  const unread = items.filter((n) => !n.is_read).length;
  const sentItems = sentQuery.isError ? [] : (sentQuery.data ?? []);
  const showTabs = isModerator || sentItems.length > 0;
  const activeTab = showTabs ? tab : "received";

  async function markAll() {
    await dp.markAllNotificationsRead();
    queryClient.invalidateQueries({ queryKey: ["notifications"] });
  }

  return (
    <RequireAuth>
      <Layout>
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-serif text-3xl font-bold">{t("notifications", "inbox")}</h1>
          {activeTab === "received" && unread > 0 && (
            <Button size="sm" variant="secondary" onClick={markAll}>
              {t("notifications", "markAllRead")}
            </Button>
          )}
        </div>
        <div className="mt-2 h-0.5 w-10 bg-gold" />

        {showTabs && (
          <div className="mt-5 flex gap-2" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "received"}
              onClick={() => setTab("received")}
              className={`rounded-lg px-4 py-2 text-sm font-medium ${activeTab === "received" ? "bg-river text-white" : "bg-sage text-ink hover:bg-sage-dark"}`}
            >
              {t("moderation", "receivedTab")}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "sent"}
              onClick={() => setTab("sent")}
              className={`rounded-lg px-4 py-2 text-sm font-medium ${activeTab === "sent" ? "bg-river text-white" : "bg-sage text-ink hover:bg-sage-dark"}`}
            >
              {t("moderation", "sentTab")}
            </button>
          </div>
        )}

        <div className="mt-6">
          {activeTab === "sent" ? (
            <SentMessagesList />
          ) : listQuery.isLoading ? (
            <NotificationListSkeleton />
          ) : items.length ? (
            <Card className="divide-y divide-ink/10 overflow-hidden">
              {items.map((n) => (
                <NotificationRow key={n.id} n={n} />
              ))}
            </Card>
          ) : (
            <EmptyState title={t("notifications", "empty")} hint={t("notifications", "emptyHint")} />
          )}
        </div>
      </Layout>
    </RequireAuth>
  );
}

import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useApp } from "../lib/app-context";
import { Avatar, Card, EmptyState } from "./ui";
import { NotificationListSkeleton } from "./skeleton";
import { formatDate, timeAgo } from "../lib/utils";

/**
 * List of messages sent by the signed-in user (sender-only RLS).
 * Clicking any row expands/reopens the full recipient, title, body, link, and time.
 */
export function SentMessagesList() {
  const { t, locale, dp, session } = useApp();
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const sentQuery = useQuery({
    queryKey: ["sent-messages"],
    queryFn: () => dp.listSentMessages({ limit: 50 }),
    enabled: !!session,
  });

  if (sentQuery.isLoading) {
    return <NotificationListSkeleton />;
  }

  if (sentQuery.isError) {
    return (
      <p className="rounded-lg bg-clay-soft px-4 py-3 text-sm text-clay-dark" role="alert">
        {t("errors", "generic")}
      </p>
    );
  }

  const items = sentQuery.data ?? [];
  if (!items.length) {
    return (
      <EmptyState
        title={t("moderation", "sentEmpty")}
        hint={t("moderation", "sentEmptyHint")}
      />
    );
  }

  return (
    <Card className="divide-y divide-ink/10 overflow-hidden">
      {items.map((m) => {
        const expanded = selectedId === m.id;
        const recipientName = m.recipient?.display_name ?? m.recipient?.username ?? "?";
        const recipientHandle = m.recipient?.username;
        return (
          <div key={m.id} className="min-w-0">
            <button
              type="button"
              onClick={() => setSelectedId(expanded ? null : m.id)}
              aria-expanded={expanded}
              className="flex w-full min-w-0 items-start gap-3 px-4 py-4 text-left transition-colors hover:bg-sage/40 sm:px-5"
            >
              <Avatar
                name={recipientName}
                src={dp.avatarUrl(m.recipient?.avatar_path ?? null)}
                size="sm"
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span className="truncate text-sm font-semibold text-ink">
                    {t("moderation", "sentTo")}: {recipientName}
                  </span>
                  {recipientHandle && (
                    <span className="truncate text-xs text-ink-faint">@{recipientHandle}</span>
                  )}
                  <span className="ml-auto shrink-0 text-xs text-ink-faint">
                    {timeAgo(m.created_at, locale)}
                  </span>
                </div>
                <p className="mt-1 truncate text-sm font-medium text-ink">{m.title}</p>
                {!expanded && (
                  <p className="mt-0.5 truncate text-sm text-ink-soft">{m.body}</p>
                )}
              </div>
            </button>
            {expanded && (
              <div className="border-t border-ink/5 bg-sage/25 px-4 py-4 sm:px-5">
                <div className="flex flex-wrap items-center gap-2 text-xs text-ink-faint">
                  <span>{formatDate(m.created_at, locale)}</span>
                  <span aria-hidden>·</span>
                  <span>{timeAgo(m.created_at, locale)}</span>
                </div>
                <h3 className="mt-2 break-words font-serif text-lg font-semibold text-ink">
                  {m.title}
                </h3>
                <p className="mt-2 whitespace-pre-line break-words text-sm leading-relaxed text-ink-soft">
                  {m.body}
                </p>
                {m.link && (
                  <div className="mt-3">
                    <Link
                      to={m.link}
                      className="inline-flex text-sm font-medium text-river hover:underline"
                    >
                      {t("moderation", "openLink")} →
                    </Link>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </Card>
  );
}

import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useApp } from "../lib/app-context";

/** Header bell with unread badge. Polls lightly (no realtime in MVP). */
export function NotificationBell() {
  const { t, session, dp } = useApp();
  const queryClient = useQueryClient();
  const { data: count = 0 } = useQuery({
    queryKey: ["notifications", "unread-count"],
    queryFn: () => dp.getUnreadNotificationCount(),
    enabled: !!session,
    refetchInterval: 30_000,
  });
  if (!session) return null;
  return (
    <Link
      to="/inbox"
      onClick={() => queryClient.invalidateQueries({ queryKey: ["notifications"] })}
      className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-ink/15 bg-white text-ink-soft hover:bg-sage hover:text-ink"
      aria-label={t("notifications", "inbox")}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]" aria-hidden="true">
        <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
        <path d="M13.73 21a2 2 0 0 1-3.46 0" />
      </svg>
      {count > 0 && (
        <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-clay px-1 text-[11px] font-bold text-white">
          {count > 99 ? "99+" : count}
        </span>
      )}
    </Link>
  );
}

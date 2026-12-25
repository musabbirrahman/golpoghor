/**
 * Renders in-app notifications to localized title/body strings.
 * Notifications store structured `data`; the UI language decides the text.
 */
import { t } from "./i18n";
import { toBnDigits } from "./utils";
import type { AppNotification, Locale } from "./types";

function fill(template: string, data: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, k) => data[k] ?? "");
}

function fmtNum(val: string | undefined, locale: Locale): string {
  const raw = val ?? "0";
  return locale === "bn" ? toBnDigits(raw) : raw;
}

export function notificationText(
  locale: Locale,
  n: AppNotification
): { title: string; body: string } {
  const d = n.data;
  const tr = (section: "notifications" | "moderation" | "appeals", key: string) =>
    t(locale, section, key);
  switch (n.type) {
    case "new_chapter":
      return {
        title: tr("notifications", "newChapterTitle"),
        body: fill(tr("notifications", "newChapterBody"), d),
      };
    case "report_received":
      return {
        title: tr("notifications", "reportReceivedTitle"),
        body: fill(tr("notifications", "reportReceivedBody"), d),
      };
    case "report_update":
      return {
        title: tr("notifications", "reportUpdateTitle"),
        body: fill(tr("notifications", "reportUpdateBody"), {
          ...d,
          status: d.status ? tr("moderation", statusKey(d.status)) : "",
        }),
      };
    case "content_hidden":
      return {
        title: tr("notifications", "contentHiddenTitle"),
        body:
          fill(tr("notifications", "contentHiddenBody"), d) +
          (d.storyHidden === "true" ? " " + tr("notifications", "storyNowHidden") : ""),
      };
    case "content_restored":
      return {
        title: tr("notifications", "contentRestoredTitle"),
        body: fill(tr("notifications", "contentRestoredBody"), d),
      };
    case "appeal_submitted":
      return {
        title: tr("notifications", "appealSubmittedTitle"),
        body: fill(tr("notifications", "appealSubmittedBody"), d),
      };
    case "appeal_decision": {
      const decided = d.decision === "approved" ? tr("appeals", "approved") : tr("appeals", "declined");
      return {
        title: tr("notifications", "appealDecisionTitle"),
        body: fill(tr("notifications", "appealDecisionBody"), { ...d, decision: decided }),
      };
    }
    case "admin_message":
      // Free text written by a moderator/admin; rendered as-is (no template).
      return { title: d.title ?? "", body: d.body ?? "" };
    case "story_featured":
      return {
        title: tr("notifications", "storyFeaturedTitle"),
        body: fill(tr("notifications", "storyFeaturedBody"), d),
      };
    case "comment_new":
      return {
        title: tr("notifications", "commentNewTitle"),
        body: fill(
          tr("notifications", d.chapterTitle ? "commentNewChapterBody" : "commentNewBody"),
          d
        ),
      };
    case "comment_reply":
      return {
        title: tr("notifications", "commentReplyTitle"),
        body: fill(tr("notifications", "commentReplyBody"), d),
      };
    case "comment_loved":
      return {
        title: tr("notifications", "commentLovedTitle"),
        body: fill(tr("notifications", "commentLovedBody"), d),
      };
    case "new_follower":
      return {
        title: tr("notifications", "newFollowerTitle"),
        body: fill(tr("notifications", "newFollowerBody"), d),
      };
    case "new_story":
      return {
        title: tr("notifications", "newStoryTitle"),
        body: fill(tr("notifications", "newStoryBody"), d),
      };
    case "keepsake_liked":
      return {
        title: tr("notifications", "keepsakeLikedTitle"),
        body: fill(tr("notifications", "keepsakeLikedBody"), d),
      };
    case "writer_milestone": {
      const m = d.milestone ?? "";
      const key =
        m === "first_like"
          ? "milestoneFirstLikeBody"
          : m === "first_comment"
            ? "milestoneFirstCommentBody"
            : m === "first_follower"
              ? "milestoneFirstFollowerBody"
              : "milestoneViewsBody";
      return {
        title: tr("notifications", "milestoneTitle"),
        body: fill(tr("notifications", key), {
          ...d,
          count: fmtNum(d.count, locale),
        }),
      };
    }
    case "writer_weekly_digest":
      return {
        title: tr("notifications", "weeklyDigestTitle"),
        body: fill(tr("notifications", "weeklyDigestBody"), {
          views: fmtNum(d.views, locale),
          likes: fmtNum(d.likes, locale),
          comments: fmtNum(d.comments, locale),
          followers: fmtNum(d.followers, locale),
        }),
      };
    case "anthology_open": {
      const title = (locale === "bn" ? d.titleBn || d.titleEn : d.titleEn || d.titleBn) ?? "";
      return {
        title: tr("notifications", "anthologyOpenTitle"),
        body: fill(tr("notifications", "anthologyOpenBody"), { title }),
      };
    }
    case "anthology_winners": {
      const title = (locale === "bn" ? d.titleBn || d.titleEn : d.titleEn || d.titleBn) ?? "";
      if (d.isWinner === "true") {
        const hasRank = Boolean(d.rank && d.rank.trim() !== "");
        return {
          title: tr("notifications", "anthologyYouWonTitle"),
          body: fill(
            tr(
              "notifications",
              hasRank ? "anthologyYouWonBody" : "anthologyYouWonUnrankedBody"
            ),
            {
              title,
              storyTitle: d.storyTitle ?? "",
              rank: hasRank ? fmtNum(d.rank, locale) : "",
            }
          ),
        };
      }
      return {
        title: tr("notifications", "anthologyWinnersTitle"),
        body: fill(tr("notifications", "anthologyWinnersBody"), { title }),
      };
    }
  }
}

function statusKey(s: string): string {
  return s === "open"
    ? "open"
    : s === "in_review"
      ? "inReview"
      : s === "resolved"
        ? "resolved"
        : s === "dismissed"
          ? "dismissed"
          : s;
}

/** App-path links used inside notifications. */
export function storyPath(username: string, slug: string, chapterSlug?: string): string {
  return chapterSlug
    ? `/stories/${username}/${slug}/${chapterSlug}`
    : `/stories/${username}/${slug}`;
}

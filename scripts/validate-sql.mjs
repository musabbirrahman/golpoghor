/**
 * Lightweight structural validation of migration SQL (no Postgres available here).
 * Checks: balanced parens/brackets/dollar-quotes, statement keywords,
 * and a few project-specific invariants. Full execution happens against
 * a real Supabase project (see README.md).
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function checkBalance(sql, file) {
  const errors = [];
  let depth = 0,
    bdepth = 0,
    i = 0,
    line = 1;
  let inLine = false,
    inBlock = false,
    inDollar = false,
    inStr = false;
  const countNl = (s) => (s.match(/\n/g) || []).length;
  while (i < sql.length) {
    const c = sql[i],
      n2 = sql.slice(i, i + 2);
    if (c === "\n") line++;
    if (inLine) {
      if (c === "\n") inLine = false;
      i++;
      continue;
    }
    if (inBlock) {
      if (n2 === "*/") {
        i += 2;
        inBlock = false;
        continue;
      }
      i++;
      continue;
    }
    if (inDollar) {
      if (n2 === "$$") {
        i += 2;
        inDollar = false;
        continue;
      }
      i++;
      continue;
    }
    if (inStr) {
      if (c === "'") {
        if (sql[i + 1] === "'") i += 2;
        else {
          i++;
          inStr = false;
        }
        continue;
      }
      i++;
      continue;
    }
    if (n2 === "--") {
      inLine = true;
      i += 2;
      continue;
    }
    if (n2 === "/*") {
      inBlock = true;
      i += 2;
      continue;
    }
    if (n2 === "$$") {
      inDollar = true;
      i += 2;
      continue;
    }
    if (c === "'") {
      inStr = true;
      i++;
      continue;
    }
    if (c === "(") depth++;
    if (c === ")") {
      depth--;
      if (depth < 0) errors.push(`${file}:${line} unbalanced )`);
    }
    if (c === "[") bdepth++;
    if (c === "]") {
      bdepth--;
      if (bdepth < 0) errors.push(`${file}:${line} unbalanced ]`);
    }
    i++;
  }
  if (depth !== 0) errors.push(`${file}: unbalanced parens (depth ${depth})`);
  if (bdepth !== 0) errors.push(`${file}: unbalanced brackets`);
  if (inDollar) errors.push(`${file}: unterminated $$ block`);
  if (inStr) errors.push(`${file}: unterminated string`);
  if (inBlock) errors.push(`${file}: unterminated block comment`);
  return errors;
}

const files = [
  "supabase/migrations/20261016090000_schema.sql",
  "supabase/migrations/20261016090001_rls.sql",
  "supabase/migrations/20261016090002_storage.sql",
  "supabase/migrations/20261016130000_appeals_notifications.sql",
  "supabase/migrations/20261016140000_story_views.sql",
  "supabase/migrations/20261016140001_notification_hardening.sql",
  "supabase/migrations/20261016140002_story_visibility.sql",
  "supabase/migrations/20261016150000_role_guard_bootstrap.sql",
  "supabase/migrations/20261016160000_story_is_public_definer.sql",
  "supabase/migrations/20261016170000_notify_user_link_recipient_fix.sql",
  "supabase/migrations/20261016170001_story_moderator_columns.sql",
  "supabase/migrations/20261016180000_profile_on_signup.sql",
  "supabase/migrations/20261017190000_bangla_slug_check.sql",
  "supabase/migrations/20261017200000_tag_search.sql",
  "supabase/migrations/20261017210000_notification_prefs_table.sql",
  "supabase/migrations/20261017210001_cover_privacy.sql",
  "supabase/migrations/20261017210002_covers_bucket_private.sql",
  "supabase/migrations/20261018090000_progress_anchor.sql",
  "supabase/migrations/20261020220000_notify_user_respect_prefs.sql",
  "supabase/migrations/20261021090000_account_self_service.sql",
  "supabase/migrations/20261021100000_write_throttles.sql",
  "supabase/migrations/20261021110000_genre_normalize.sql",
  "supabase/migrations/20261021120000_avatars_bucket.sql",
  "supabase/migrations/20261021130000_keepsakes.sql",
  "supabase/migrations/20261021140000_story_attribution.sql",
  "supabase/migrations/20261021150000_keepsakes_public.sql",
  "supabase/migrations/20261021160000_keepsake_keeper_credit.sql",
  "supabase/migrations/20261021170000_admin_metrics.sql",
  "supabase/migrations/20261021170001_comment_edited_at.sql",
  "supabase/migrations/20261023140000_licence_author_gate.sql",
  "supabase/migrations/20261023150000_featured_stories.sql",
  "supabase/migrations/20261024010000_argon_round2_security_fixes.sql",
  "supabase/migrations/20261024120000_argon_round1_fixes.sql",
  "supabase/migrations/20261024161000_avatars_owner_read.sql",
  "supabase/migrations/20261024170000_notify_user_cooldown.sql",
  "supabase/migrations/20261024180000_admin_message.sql",
  "supabase/migrations/20261025160000_story_slug_redirects.sql",
  "supabase/migrations/20261028230000_story_subcategories.sql",
  "supabase/migrations/20261029130000_curated_shelves.sql",
  "supabase/migrations/20261029140000_shelf_slug_tagline.sql",
  "supabase/migrations/20261029160000_finished_stories.sql",
  "supabase/migrations/20261029170000_finished_chapters.sql",
  "supabase/migrations/20261030130000_shelf_accent.sql",
  "supabase/migrations/20261030150000_maker_keepsakes.sql",
  "supabase/migrations/20261030170000_maker_keepsakes_guard_fix.sql",
  "supabase/migrations/20261030180000_cover_thumbs_public.sql",
  "supabase/migrations/20261030190000_cover_thumbs_small.sql",
  "supabase/migrations/20261030230000_cover_folder_guard.sql",
  "supabase/migrations/20261031130000_tag_search_subcategories.sql",
  "supabase/migrations/20261031140000_keepsakes_keeper_id.sql",
  "supabase/migrations/20261031150000_view_counting.sql",
  "supabase/migrations/20261031160000_phase2_dwell.sql",
  "supabase/migrations/20261103140000_story_ranking_guards.sql",
  "supabase/migrations/20261105170000_rename_history_genre.sql",
  "supabase/migrations/20261112090000_cover_thumbs_xs.sql",
  "supabase/migrations/20261224120000_sent_messages.sql",
  "supabase/migrations/20261224180000_badges_and_featured_notif.sql",
  "supabase/migrations/20261224200000_comments_upgrade.sql",
  "supabase/migrations/20261224220000_follow_and_publish_notifs.sql",
  "supabase/migrations/20261224230000_keepsake_art_and_likes.sql",
  "supabase/migrations/20261224235000_discovery_shelves.sql",
  "supabase/migrations/20261225120000_pack_d2.sql",
  "supabase/migrations/20261225180000_reading_activity.sql",
  "supabase/migrations/20261225200000_reading_streak_badges.sql",
  "supabase/migrations/20261225220000_anthology_visibility.sql",
  "supabase/migrations/20261225230000_pack_e.sql",
  "supabase/migrations/20261227120000_payments_tips_support.sql",
  "supabase/migrations/20261227150000_payment_notifications.sql",
  "supabase/migrations/20261227180000_payout_settings_ambiguity_fix.sql",
  "supabase/migrations/20270102120000_comments_story_notify_fix.sql",
  "supabase/migrations/20270102180000_google_auth_profile_trigger.sql",
  "supabase/seed.sql",
];

let failed = false;
for (const f of files) {
  const sql = readFileSync(join(root, f), "utf8");
  const errors = checkBalance(sql, f);

  // every table created in schema must have RLS enabled in the rls migration
  if (f.includes("90000_schema")) {
    const tables = [...sql.matchAll(/create table public\.(\w+)/g)].map((m) => m[1]);
    const rls = readFileSync(join(root, "supabase/migrations/20261016090001_rls.sql"), "utf8");
    for (const t of tables) {
      if (!new RegExp(`alter table public\\.${t}\\s+enable row level security`).test(rls))
        errors.push(`${f}: table ${t} has no ENABLE ROW LEVEL SECURITY`);
      if (!new RegExp(`on public\\.${t}\\b`).test(rls))
        errors.push(`${f}: table ${t} has no policy referencing it`);
    }
    // moderation_events must have no update/delete policy (append-only)
    const rlsPolicies = [...rls.matchAll(/create policy \w+ on public\.(\w+)\s+for (\w+)/g)];
    const meWrite = rlsPolicies.filter((m) => m[1] === "moderation_events");
    if (meWrite.some((m) => m[2] === "update" || m[2] === "delete"))
      errors.push("moderation_events must be append-only (no update/delete policy)");
    const meInsert = meWrite.filter((m) => m[2] === "insert");
    if (!meInsert.some((m) => /is_moderator/.test(rls.slice(rls.indexOf(m[0]), rls.indexOf(m[0]) + 400))))
      errors.push("moderation_events insert policy should require moderator role");
  }

  // appeals/notifications migration: tables it creates must get RLS + policies
  // in the same file, and appeals must stay append-only (no update/delete
  // policy for non-moderators; writers never update rows).
  if (f.includes("16130000_appeals_notifications")) {
    const tables = [...sql.matchAll(/create table public\.(\w+)/g)].map((m) => m[1]);
    for (const t of tables) {
      if (!new RegExp(`alter table public\\.${t}\\s+enable row level security`).test(sql))
        errors.push(`${f}: table ${t} has no ENABLE ROW LEVEL SECURITY`);
      if (!new RegExp(`on public\\.${t}\\b`).test(sql))
        errors.push(`${f}: table ${t} has no policy referencing it`);
    }
    if (!/appeals_one_pending_per_target/.test(sql))
      errors.push(`${f}: missing partial unique index for one pending appeal per target`);
    if (/for update using \(auth\.uid\(\) = author_id\)/.test(sql))
      errors.push(`${f}: writers must not be able to update appeal rows`);
  }

  // story_views: function-only table — reader records must never be directly
  // readable/writable, so no policies are created on purpose.
  if (f.includes("16140000_story_views")) {
    if (!/create table public\.story_views/.test(sql))
      errors.push(`${f}: missing story_views table`);
    if (!/FUNCTION_ONLY:story_views/.test(sql))
      errors.push(`${f}: missing FUNCTION_ONLY exemption marker`);
    if (!/security definer/.test(sql))
      errors.push(`${f}: record_story_view must be SECURITY DEFINER`);
    if (!/on conflict do nothing/.test(sql))
      errors.push(`${f}: expected ON CONFLICT DO NOTHING dedup`);
  }

  // notification hardening: permissive insert must be gone, function gated
  if (f.includes("16140001_notification_hardening")) {
    if (!/drop policy if exists notifications_insert/.test(sql))
      errors.push(`${f}: must drop the permissive notifications_insert policy`);
    if (!/security definer/.test(sql))
      errors.push(`${f}: notify_user must be SECURITY DEFINER`);
  }

  // visibility: story_is_public redefined with chapter check + publish gate
  if (f.includes("16140002_story_visibility")) {
    if (!/story_is_public/.test(sql) || !/c\.status = 'published'/.test(sql))
      errors.push(`${f}: story_is_public must require a published chapter`);
    if (!/stories_publish_gate/.test(sql))
      errors.push(`${f}: missing stories_publish_gate trigger`);
  }

  // sent messages: sender_read policy must scope to admin_message + auth.uid() = sender_id
  if (f.includes("24120000_sent_messages")) {
    if (!/notifications_sender_read/.test(sql) || !/auth\.uid\(\) = sender_id/.test(sql) || !/type = 'admin_message'/.test(sql))
      errors.push(`${f}: notifications_sender_read must scope to type = 'admin_message' and auth.uid() = sender_id`);
    if (!/security definer/.test(sql))
      errors.push(`${f}: notify_user must remain SECURITY DEFINER`);
  }

  // badges & featured notification trigger
  if (f.includes("24180000_badges_and_featured_notif")) {
    if (!/story_featured/.test(sql))
      errors.push(`${f}: missing story_featured notification type`);
    if (!/notify_on_story_featured/.test(sql) || !/old\.featured_position is null\s+and new\.featured_position is not null/i.test(sql))
      errors.push(`${f}: notify_on_story_featured must guard old.featured_position is null and new.featured_position is not null`);
    if (!/get_user_badges/.test(sql))
      errors.push(`${f}: missing get_user_badges RPC`);
    if (!/security definer/.test(sql))
      errors.push(`${f}: functions must be SECURITY DEFINER`);
  }

  // comments upgrade (Pack B1)
  if (f.includes("24200000_comments_upgrade")) {
    if (!/create table if not exists public\.comment_likes/.test(sql))
      errors.push(`${f}: missing comment_likes table`);
    if (!/alter table public\.comment_likes enable row level security/.test(sql))
      errors.push(`${f}: comment_likes must ENABLE ROW LEVEL SECURITY`);
    if (!/comment_likes_owner_insert/.test(sql) || !/comment_likes_owner_delete/.test(sql))
      errors.push(`${f}: comment_likes must define owner insert/delete policies`);
    if (!/create or replace function public\.toggle_comment_author_love/.test(sql) || !/v_story_author_id is distinct from v_uid/i.test(sql))
      errors.push(`${f}: toggle_comment_author_love must restrict to story author`);
    const loveFn = sql.match(/create or replace function public\.toggle_comment_author_love[\s\S]*?\$\$;/);
    if (!loveFn || !/security definer/i.test(loveFn[0]))
      errors.push(`${f}: toggle_comment_author_love must be SECURITY DEFINER`);
    const guardFn = sql.match(/create or replace function public\.comments_guard_columns[\s\S]*?\$\$;/);
    if (!guardFn)
      errors.push(`${f}: missing comments_guard_columns trigger function`);
    else if (/security definer/i.test(guardFn[0]))
      errors.push(`${f}: comments_guard_columns must remain SECURITY INVOKER (never SECURITY DEFINER)`);
    for (const nt of ["comment_new", "comment_reply", "comment_loved"]) {
      if (!sql.includes(`'${nt}'`))
        errors.push(`${f}: missing notification type '${nt}'`);
    }
    if (!/create trigger comments_notify_on_insert/.test(sql) || !/create trigger comments_notify_on_love/.test(sql))
      errors.push(`${f}: missing comment notification triggers`);
    if (/create policy comments_public_read[^;]*?from public\.comments/i.test(sql))
      errors.push(`${f}: comments_public_read must not self-reference public.comments (42P17 recursion)`);
  }

  // follow & publish notifications (Pack B2)
  if (f.includes("24220000_follow_and_publish_notifs")) {
    for (const nt of ["new_follower", "new_story"]) {
      if (!sql.includes(`'${nt}'`))
        errors.push(`${f}: missing notification type '${nt}'`);
    }
    for (const fn of ["follows_notify_on_insert", "chapters_notify_followers", "stories_notify_followers"]) {
      const m = sql.match(new RegExp(`create or replace function public\\.${fn}[\\s\\S]*?\\$\\$;`));
      if (!m) errors.push(`${f}: missing function ${fn}`);
      else if (!/security definer/i.test(m[0]))
        errors.push(`${f}: ${fn} must be SECURITY DEFINER`);
    }
    if (!/after insert or update of status on public\.chapters/i.test(sql))
      errors.push(`${f}: chapters_notify_followers must fire OF status only`);
    if (!/after insert or update of status on public\.stories/i.test(sql))
      errors.push(`${f}: stories_notify_followers must fire OF status only`);
    if ((sql.match(/old\.published_at is not null/gi) || []).length < 2)
      errors.push(`${f}: both chapter and story triggers must guard old.published_at is not null`);
    if ((sql.match(/np\.prefs ->> 'new_chapter'/gi) || []).length < 2)
      errors.push(`${f}: both chapter and story triggers must respect notification_prefs.new_chapter`);
    if (!/f\.follower_id <> v_story\.author_id/i.test(sql) || !/f\.follower_id <> new\.author_id/i.test(sql))
      errors.push(`${f}: triggers must exclude self-notifications`);
  }

  // keepsake art templates, bg_style, and likes (Pack C2)
  if (f.includes("24230000_keepsake_art_and_likes")) {
    for (const tpl of ["ink-wash", "botanical-deep", "maroon-atelier", "starlit-night"]) {
      if (!sql.includes(`'${tpl}'`))
        errors.push(`${f}: missing template '${tpl}'`);
    }
    if (!/keepsakes_bg_style_check/.test(sql))
      errors.push(`${f}: missing keepsakes_bg_style_check`);
    const guardFn = sql.match(/create or replace function public\.keepsakes_guard_columns[\s\S]*?\$\$;/);
    if (!guardFn || !/'bg_style'/.test(guardFn[0]))
      errors.push(`${f}: keepsakes_guard_columns must allow 'bg_style'`);
    else if (/security definer/i.test(guardFn[0]))
      errors.push(`${f}: keepsakes_guard_columns must remain SECURITY INVOKER (never SECURITY DEFINER)`);
    if (!/create table if not exists public\.keepsake_likes/.test(sql))
      errors.push(`${f}: missing keepsake_likes table`);
    if (!/alter table public\.keepsake_likes enable row level security/.test(sql))
      errors.push(`${f}: keepsake_likes must ENABLE ROW LEVEL SECURITY`);
    if ((sql.match(/keepsake_is_public\(keepsake_id\)/g) || []).length < 2)
      errors.push(`${f}: keepsake_likes read and insert policies must require keepsake_is_public`);
    if (!/'keepsake_liked'/.test(sql))
      errors.push(`${f}: missing notification type 'keepsake_liked'`);
    const notifFn = sql.match(/create or replace function public\.keepsake_likes_notify_keeper[\s\S]*?\$\$;/);
    if (!notifFn || !/security definer/i.test(notifFn[0]))
      errors.push(`${f}: keepsake_likes_notify_keeper must be SECURITY DEFINER`);
  }

  // discovery shelves RPCs (Pack C3)
  if (f.includes("24235000_discovery_shelves")) {
    for (const fn of ["get_new_writer_story_ids", "get_rising_story_ids"]) {
      const m = sql.match(new RegExp(`create or replace function public\\.${fn}[\\s\\S]*?\\$\\$;`));
      if (!m) errors.push(`${f}: missing function ${fn}`);
      else {
        if (!/security definer/i.test(m[0]))
          errors.push(`${f}: ${fn} must be SECURITY DEFINER`);
        if (!/set search_path = public/i.test(m[0]))
          errors.push(`${f}: ${fn} must set search_path = public`);
        if (!/story_is_public\(s\)/i.test(m[0]))
          errors.push(`${f}: ${fn} must gate on story_is_public(s)`);
      }
    }
    if (!/'golponeer'/.test(sql))
      errors.push(`${f}: get_new_writer_story_ids must exclude seed account 'golponeer'`);
    if (!/keepsake_is_public\(k\.id\)/.test(sql))
      errors.push(`${f}: get_rising_story_ids must gate keepsake likes on keepsake_is_public(k.id)`);
    if (!/interval '14 days'/i.test(sql))
      errors.push(`${f}: get_rising_story_ids must use a 14-day window`);
  }

  // Pack D2 migration invariants
  if (f.includes("25120000_pack_d2")) {
    for (const tbl of ["anthologies", "anthology_submissions"]) {
      if (!new RegExp(`create table if not exists public\\.${tbl}\\b`).test(sql))
        errors.push(`${f}: missing table ${tbl}`);
      if (!new RegExp(`alter table public\\.${tbl} enable row level security`).test(sql))
        errors.push(`${f}: ${tbl} must ENABLE ROW LEVEL SECURITY`);
    }
    if (!/'anthology_winner'/.test(sql))
      errors.push(`${f}: get_user_badges must award anthology_winner`);
    for (const nt of ["writer_milestone", "writer_weekly_digest"]) {
      if (!sql.includes(`'${nt}'`))
        errors.push(`${f}: missing notification type '${nt}'`);
    }
    const guardFn = sql.match(/create or replace function public\.comments_guard_columns[\s\S]*?\$\$;/);
    if (!guardFn)
      errors.push(`${f}: missing comments_guard_columns`);
    else if (/security definer/i.test(guardFn[0]))
      errors.push(`${f}: comments_guard_columns must remain SECURITY INVOKER (never SECURITY DEFINER)`);
    for (const fn of [
      "author_hide_comment",
      "ensure_writer_weekly_digest",
      "get_start_here_story_ids",
      "get_my_reading_days_this_week",
      "stories_notify_view_milestones",
      "likes_notify_first_like_milestone",
      "comments_notify_first_comment_milestone",
      "follows_notify_first_follower_milestone",
    ]) {
      const m = sql.match(new RegExp(`create or replace function public\\.${fn}[\\s\\S]*?\\$\\$;`));
      if (!m) errors.push(`${f}: missing function ${fn}`);
      else {
        if (!/security definer/i.test(m[0]))
          errors.push(`${f}: ${fn} must be SECURITY DEFINER`);
        if (!/set search_path = public/i.test(m[0]))
          errors.push(`${f}: ${fn} must set search_path = public`);
      }
    }
  }

  // Reading activity migration invariants (2026-12-25)
  if (f.includes("25180000_reading_activity")) {
    const fnMatch = sql.match(/create or replace function public\.get_my_reading_activity[\s\S]*?\$\$;/);
    if (!fnMatch) errors.push(`${f}: missing get_my_reading_activity`);
    else {
      if (!/security definer/i.test(fnMatch[0]))
        errors.push(`${f}: get_my_reading_activity must be SECURITY DEFINER`);
      if (!/set search_path = public/i.test(fnMatch[0]))
        errors.push(`${f}: get_my_reading_activity must set search_path = public`);
      if (!/auth\.uid\(\)/.test(fnMatch[0]))
        errors.push(`${f}: get_my_reading_activity must scope to auth.uid()`);
    }
    if (!/revoke all on function public\.get_my_reading_activity\(integer\) from public, anon/i.test(sql))
      errors.push(`${f}: get_my_reading_activity must revoke from public, anon`);
    if (!/grant execute on function public\.get_my_reading_activity\(integer\) to authenticated/i.test(sql))
      errors.push(`${f}: get_my_reading_activity must grant execute to authenticated`);
  }

  // Reading streak & community badges migration invariants (2026-12-25)
  if (f.includes("25200000_reading_streak_badges")) {
    const fnMatch = sql.match(/create or replace function public\.get_user_badges[\s\S]*?\$\$;/);
    if (!fnMatch) errors.push(`${f}: missing get_user_badges`);
    else {
      if (!/security definer/i.test(fnMatch[0]))
        errors.push(`${f}: get_user_badges must be SECURITY DEFINER`);
      if (!/set search_path = public/i.test(fnMatch[0]))
        errors.push(`${f}: get_user_badges must set search_path = public`);
      for (const bid of [
        "streak_100",
        "streak_30",
        "streak_7",
        "streak_3",
        "bookworm",
        "classic_lover",
        "night_reader",
        "early_supporter",
        "helpful_commenter",
        "keepsake_curator",
      ]) {
        if (!fnMatch[0].includes(`'${bid}'`))
          errors.push(`${f}: get_user_badges must award '${bid}'`);
      }
    }
  }

  // Anthology visibility & champion badge migration invariants (2026-12-25)
  if (f.includes("25220000_anthology_visibility")) {
    for (const nt of ["anthology_open", "anthology_winners"]) {
      if (!sql.includes(`'${nt}'`))
        errors.push(`${f}: missing notification type '${nt}'`);
    }
    if (!/'anthology_champion'/.test(sql))
      errors.push(`${f}: get_user_badges must award 'anthology_champion'`);
    const policyMatch = sql.match(/create policy anthology_submissions_select on public\.anthology_submissions[\s\S]*?;/);
    if (!policyMatch || !/a\.status\s*=\s*'announced'/.test(policyMatch[0]))
      errors.push(`${f}: anthology_submissions_select must gate public winner reads on status = 'announced'`);
    for (const fn of [
      "anthologies_notify_open",
      "anthologies_notify_winners",
      "delete_anthology",
      "get_anthology_win_counts",
      "get_user_badges",
    ]) {
      const m = sql.match(new RegExp(`create or replace function public\\.${fn}[\\s\\S]*?\\$\\$;`));
      if (!m) errors.push(`${f}: missing function ${fn}`);
      else {
        if (!/security definer/i.test(m[0]))
          errors.push(`${f}: ${fn} must be SECURITY DEFINER`);
        if (!/set search_path = public/i.test(m[0]))
          errors.push(`${f}: ${fn} must set search_path = public`);
        if ((fn === "get_anthology_win_counts" || fn === "get_user_badges") && !/a\.status\s*=\s*'announced'/.test(m[0]))
          errors.push(`${f}: ${fn} must restrict anthology wins to a.status = 'announced'`);
      }
    }
  }

  // Pack E migration invariants (2026-12-25)
  if (f.includes("25230000_pack_e")) {
    const hnu = sql.match(/create or replace function public\.handle_new_user[\s\S]*?\$\$;/);
    if (!hnu) errors.push(`${f}: missing handle_new_user`);
    else {
      if (!/security definer/i.test(hnu[0])) errors.push(`${f}: handle_new_user must be SECURITY DEFINER`);
      if (!/set search_path = public/i.test(hnu[0])) errors.push(`${f}: handle_new_user must set search_path = public`);
      if (!/follow_official/.test(hnu[0])) errors.push(`${f}: handle_new_user must check follow_official`);
    }
    const pol = sql.match(/create policy anthology_submissions_author_insert on public\.anthology_submissions[\s\S]*?;/);
    if (!pol || !/origin_type/.test(pol[0]) || !/'original'/.test(pol[0]) || !/pd_verified/.test(pol[0])) {
      errors.push(`${f}: anthology_submissions_author_insert must require origin_type = 'original' and pd_verified = false`);
    }
    for (const fn of ["get_story_anthology_winners", "get_writer_leaderboard"]) {
      const m = sql.match(new RegExp(`create or replace function public\\.${fn}[\\s\\S]*?\\$\\$;`));
      if (!m) errors.push(`${f}: missing function ${fn}`);
      else {
        if (!/security definer/i.test(m[0])) errors.push(`${f}: ${fn} must be SECURITY DEFINER`);
        if (!/set search_path = public/i.test(m[0])) errors.push(`${f}: ${fn} must set search_path = public`);
        if (!/a\.status\s*=\s*'announced'/.test(m[0])) errors.push(`${f}: ${fn} must require a.status = 'announced'`);
      }
    }
  }

  // Payments: Author Tips + Support GolpoNeer invariants (2026-12-27)
  if (f.includes("27120000_payments_tips_support")) {
    for (const tbl of [
      "site_payment_settings",
      "author_payout_settings",
      "payment_submissions",
      "author_earnings",
      "author_payouts",
    ]) {
      if (!new RegExp(`create table if not exists public\\.${tbl}\\b`).test(sql))
        errors.push(`${f}: missing table ${tbl}`);
      if (!new RegExp(`alter table public\\.${tbl}\\s+enable row level security`).test(sql))
        errors.push(`${f}: ${tbl} must ENABLE ROW LEVEL SECURITY`);
    }
    if (!/revoke all on public\.site_payment_settings,\s*public\.author_payout_settings,\s*public\.payment_submissions,\s*public\.author_earnings,\s*public\.author_payouts\s+from public,\s*anon,\s*authenticated;/i.test(sql))
      errors.push(`${f}: must revoke all privileges on all 5 payment tables from public, anon, authenticated`);
    if (!/grant select on public\.site_payment_settings,\s*public\.author_payout_settings,\s*public\.author_payouts\s+to authenticated;/i.test(sql))
      errors.push(`${f}: must grant select only on site_payment_settings, author_payout_settings, author_payouts to authenticated`);
    for (const trigFn of ["prevent_author_earnings_mutation", "prevent_author_payouts_mutation"]) {
      const m = sql.match(new RegExp(`create or replace function public\\.${trigFn}\\b[\\s\\S]*?\\$\\$;`));
      if (!m || !/set search_path = public, pg_temp/i.test(m[0]))
        errors.push(`${f}: ${trigFn} must set search_path = public, pg_temp`);
    }
    if (!/payment_submissions_active_trx_uidx/.test(sql) || !/where status in \('pending', 'approved'\)/i.test(sql))
      errors.push(`${f}: missing partial unique index on active trx_id`);
    if (!/author_earnings_one_credit_per_sub_uidx/.test(sql) || !/author_earnings_one_reversal_uidx/.test(sql))
      errors.push(`${f}: missing author_earnings uniqueness indexes`);
    if (!/author_payouts_trx_uidx/.test(sql))
      errors.push(`${f}: missing unique payout_trx_id index`);
    if (/create policy payment_submissions_author/i.test(sql))
      errors.push(`${f}: authors must never have direct SELECT policy on payment_submissions`);
    for (const fn of [
      "get_public_payment_settings",
      "check_author_tip_eligibility",
      "submit_payment_submission",
      "get_my_contributions",
      "update_my_payout_settings",
      "get_my_author_tip_history",
      "get_my_author_earnings_summary",
      "admin_update_site_payment_settings",
      "admin_list_payment_submissions",
      "admin_approve_payment_submission",
      "admin_reject_payment_submission",
      "admin_reverse_payment_submission",
      "admin_record_author_payout",
      "admin_list_author_balances",
      "admin_list_author_earnings",
      "admin_list_author_payouts",
    ]) {
      const m = sql.match(new RegExp(`create or replace function public\\.${fn}\\b[\\s\\S]*?\\$\\$;`));
      if (!m) errors.push(`${f}: missing function ${fn}`);
      else {
        if (!/security definer/i.test(m[0])) errors.push(`${f}: ${fn} must be SECURITY DEFINER`);
        if (!/set search_path = public, pg_temp/i.test(m[0])) errors.push(`${f}: ${fn} must set search_path = public, pg_temp`);
      }
      if (!new RegExp(`revoke all on function public\\.${fn}\\b[^;]*from public`, "i").test(sql))
        errors.push(`${f}: ${fn} must revoke execute from public`);
    }
    const eligFn = sql.match(/create or replace function public\.check_author_tip_eligibility\b[\s\S]*?\$\$;/);
    if (!eligFn || !/coalesce\(st\.pd_verified,\s*false\)\s*=\s*false/i.test(eligFn[0]))
      errors.push(`${f}: check_author_tip_eligibility must exclude pd_verified stories`);
    const submitFn = sql.match(/create or replace function public\.submit_payment_submission\b[\s\S]*?\$\$;/);
    if (
      !submitFn ||
      !/coalesce\(v_story_rec\.pd_verified,\s*false\)\s*=\s*true/i.test(submitFn[0]) ||
      !/coalesce\(st\.pd_verified,\s*false\)\s*=\s*false/i.test(submitFn[0])
    ) {
      errors.push(`${f}: submit_payment_submission must exclude pd_verified stories in both story and author branches`);
    }
    if (
      !submitFn ||
      !/golponeer_pay_rate_reader/i.test(submitFn[0]) ||
      !/golponeer_pay_rate_last4/i.test(submitFn[0])
    ) {
      errors.push(`${f}: submit_payment_submission must acquire advisory locks for reader and sender_last4 rate limits`);
    }
    const adminSettingsFn = sql.match(/create or replace function public\.admin_update_site_payment_settings\b[\s\S]*?\$\$;/);
    if (!adminSettingsFn || !/if\s+coalesce\(p_guest_submissions_enabled,\s*false\)\s+then[\s\S]*?GUEST_SUBMISSIONS_DISABLED/i.test(adminSettingsFn[0]))
      errors.push(`${f}: admin_update_site_payment_settings must reject enabling guest submissions`);
    if ((sql.match(/pg_advisory_xact_lock/g) || []).length < 4)
      errors.push(`${f}: submit rate limits, reverse, and record_payout must all acquire advisory locks`);
    if (!/guest_submissions_enabled\s+boolean\s+not null\s+default\s+false/i.test(sql))
      errors.push(`${f}: guest_submissions_enabled must default to false (no server-side Turnstile verifier)`);
  }

  // Payment notifications migration invariants (2026-12-27)
  if (f.includes("27150000_payment_notifications")) {
    const existingTypes = [
      "new_chapter", "report_received", "report_update",
      "content_hidden", "content_restored",
      "appeal_submitted", "appeal_decision",
      "admin_message", "story_featured",
      "comment_new", "comment_reply", "comment_loved",
      "new_follower", "new_story",
      "keepsake_liked",
      "writer_milestone", "writer_weekly_digest",
      "anthology_open", "anthology_winners",
    ];
    const newTypes = [
      "payment_approved",
      "payment_rejected",
      "payment_reversed",
      "tip_received",
      "tip_reversed",
      "payout_recorded",
    ];
    const checkMatch = sql.match(/add constraint notifications_type_check\s+check\s*\(([\s\S]*?)\);/i);
    if (!checkMatch) {
      errors.push(`${f}: missing notifications_type_check constraint extension`);
    } else {
      for (const nt of [...existingTypes, ...newTypes]) {
        if (!checkMatch[1].includes(`'${nt}'`))
          errors.push(`${f}: notifications_type_check missing '${nt}'`);
      }
    }

    const insertMatches = [
      ...sql.matchAll(/insert into public\.notifications\s*\(([^)]+)\)\s*values\s*\(([\s\S]*?)\);/gi),
    ];
    if (insertMatches.length !== 6) {
      errors.push(`${f}: expected exactly 6 inserts into public.notifications, found ${insertMatches.length}`);
    }
    for (const nt of newTypes) {
      if (!insertMatches.some((m) => m[2].includes(`'${nt}'`)))
        errors.push(`${f}: missing public.notifications insert for '${nt}'`);
    }
    for (const m of insertMatches) {
      const cols = m[1].toLowerCase().replace(/\s+/g, "");
      if (cols !== "user_id,sender_id,type,data,link")
        errors.push(`${f}: notification insert must target (user_id, sender_id, type, data, link), got (${m[1]})`);
      if (!/,\s*null\s*,\s*'(payment_approved|payment_rejected|payment_reversed|tip_received|tip_reversed|payout_recorded)'/i.test(m[2]))
        errors.push(`${f}: notification insert must set sender_id = null`);
      if (!/'\/settings\/profile'/.test(m[2]))
        errors.push(`${f}: notification insert must link to '/settings/profile'`);
    }

    const dataBlocks = [];
    for (const match of sql.matchAll(/jsonb_build_object\(/gi)) {
      let d = 1;
      let pos = match.index + match[0].length;
      const start = pos;
      while (pos < sql.length && d > 0) {
        if (sql[pos] === "'") {
          pos++;
          while (pos < sql.length) {
            if (sql[pos] === "'") {
              if (sql[pos + 1] === "'") pos += 2;
              else { pos++; break; }
            } else pos++;
          }
          continue;
        }
        if (sql[pos] === "(") d++;
        else if (sql[pos] === ")") d--;
        pos++;
      }
      dataBlocks.push(sql.slice(start, pos - 1));
    }
    if (dataBlocks.length < 6)
      errors.push(`${f}: expected jsonb_build_object data payload for each notification insert`);
    for (const blk of dataBlocks) {
      for (const forbidden of ["trx_id", "sender_last4", "bkash_number", "payout_trx_id", "reader_id", "reader_username"]) {
        if (new RegExp(`\\b${forbidden}\\b`, "i").test(blk))
          errors.push(`${f}: forbidden sensitive key '${forbidden}' found in notification data`);
      }
    }

    const excCount = (sql.match(/exception when others then\s+raise warning 'payment notification insert failed \(%\): %', SQLSTATE, SQLERRM;/gi) || []).length;
    if (excCount !== 6)
      errors.push(`${f}: expected 6 isolated EXCEPTION WHEN OTHERS subtransaction blocks, found ${excCount}`);

    if (/notify_user\s*\(/i.test(sql.replace(/--[^\n]*/g, "")))
      errors.push(`${f}: payment notifications must never route through notify_user()`);

    const rpcNames = [
      "admin_approve_payment_submission",
      "admin_reject_payment_submission",
      "admin_reverse_payment_submission",
      "admin_record_author_payout",
    ];
    for (const fn of rpcNames) {
      const m = sql.match(new RegExp(`create or replace function public\\.${fn}\\b[\\s\\S]*?\\$\\$;`));
      if (!m) {
        errors.push(`${f}: missing function ${fn}`);
      } else {
        if (!/security definer/i.test(m[0])) errors.push(`${f}: ${fn} must be SECURITY DEFINER`);
        if (!/set search_path = public, pg_temp/i.test(m[0])) errors.push(`${f}: ${fn} must set search_path = public, pg_temp`);
      }
      if (!new RegExp(`revoke all on function public\\.${fn}\\b[^;]*from public`, "i").test(sql))
        errors.push(`${f}: ${fn} must revoke execute from public`);
    }

    const approveFn = sql.match(/create or replace function public\.admin_approve_payment_submission\b[\s\S]*?\$\$;/);
    if (approveFn) {
      if (!/if\s+v_sub\.kind\s*=\s*'tip'\s+and\s+v_sub\.author_id\s+is\s+not\s+null\s+then[\s\S]*?'tip_received'[\s\S]*?'net_amount_taka',\s*v_net/i.test(approveFn[0]))
        errors.push(`${f}: tip_received must be inserted only when kind = 'tip' and reuse v_net`);
      if (!/if\s+not\s+v_sub\.is_anonymous\s+then/i.test(approveFn[0]) || !/case\s+when\s+v_sub\.is_anonymous\s+then\s+null\s+else\s+v_reader_name\s+end/i.test(approveFn[0]))
        errors.push(`${f}: tip_received must omit/null reader_name when is_anonymous is true`);
    }
    const rejectFn = sql.match(/create or replace function public\.admin_reject_payment_submission\b[\s\S]*?\$\$;/);
    if (rejectFn) {
      if (!/'payment_rejected'/.test(rejectFn[0]) || /tip_received|tip_reversed|payout_recorded|v_sub\.author_id/i.test(rejectFn[0]))
        errors.push(`${f}: admin_reject_payment_submission must notify only the reader via payment_rejected`);
    }
    const reverseFn = sql.match(/create or replace function public\.admin_reverse_payment_submission\b[\s\S]*?\$\$;/);
    if (reverseFn) {
      if (!/if\s+v_sub\.kind\s*=\s*'tip'\s+and\s+v_sub\.author_id\s+is\s+not\s+null\s+then[\s\S]*?'tip_reversed'[\s\S]*?'net_amount_taka',\s*v_credit\.net_taka/i.test(reverseFn[0]))
        errors.push(`${f}: tip_reversed must be inserted only when kind = 'tip' and reuse v_credit.net_taka`);
    }
    const payoutFn = sql.match(/create or replace function public\.admin_record_author_payout\b[\s\S]*?\$\$;/);
    if (payoutFn && !/'payout_recorded'/.test(payoutFn[0])) {
      errors.push(`${f}: admin_record_author_payout must insert payout_recorded`);
    }
  }

  // Payout settings ambiguity fix invariants (2026-12-27)
  if (f.includes("27180000_payout_settings_ambiguity_fix")) {
    const codeOnly = sql.replace(/--[^\n]*/g, "");
    const fnNames = [...codeOnly.matchAll(/create\s+or\s+replace\s+function\s+public\.(\w+)/gi)].map((m) =>
      m[1].toLowerCase(),
    );
    const expectedFns = ["update_my_payout_settings", "admin_record_author_payout"];
    if (fnNames.length !== 2 || !expectedFns.every((n) => fnNames.includes(n))) {
      errors.push(`${f}: expected exactly [${expectedFns.join(", ")}], found [${fnNames.join(", ")}]`);
    }
    if (/\bcreate\s+table\b|\balter\s+table\b|\bsite_payment_settings\b/i.test(codeOnly)) {
      errors.push(`${f}: migration must be strictly scoped to the two affected RPCs (no table DDL or site_payment_settings changes)`);
    }
    for (const fn of expectedFns) {
      const m = sql.match(new RegExp(`create or replace function public\\.${fn}\\b[\\s\\S]*?\\$\\$;`));
      if (!m) {
        errors.push(`${f}: missing function ${fn}`);
      } else {
        if (!/security definer/i.test(m[0])) errors.push(`${f}: ${fn} must be SECURITY DEFINER`);
        if (!/set search_path = public, pg_temp/i.test(m[0]))
          errors.push(`${f}: ${fn} must set search_path = public, pg_temp`);
        if (!/as\s*\$\$\s*(?:--[^\n]*\n\s*)*#variable_conflict\s+use_column\b[\s\S]*?\bdeclare\b/i.test(m[0]))
          errors.push(`${f}: ${fn} must set #variable_conflict use_column before declare`);
      }
      if (!new RegExp(`revoke all on function public\\.${fn}\\b[^;]*from public`, "i").test(sql))
        errors.push(`${f}: ${fn} must revoke execute from public`);
      if (!new RegExp(`grant execute on function public\\.${fn}\\b[^;]*to authenticated`, "i").test(sql))
        errors.push(`${f}: ${fn} must grant execute to authenticated`);
    }
    const updFn = sql.match(/create or replace function public\.update_my_payout_settings\b[\s\S]*?\$\$;/);
    if (updFn) {
      for (const code of ["SIGN_IN_REQUIRED", "PLATFORM_TIP_NOT_ALLOWED", "INVALID_BKASH_NUMBER", "BKASH_NUMBER_REQUIRED"]) {
        if (!updFn[0].includes(code))
          errors.push(`${f}: update_my_payout_settings missing error code ${code}`);
      }
      if (!/when excluded\.tips_enabled and public\.author_payout_settings\.terms_accepted_at is null then now\(\)/i.test(updFn[0])) {
        errors.push(`${f}: update_my_payout_settings must preserve terms_accepted_at`);
      }
    }
    const payFn = sql.match(/create or replace function public\.admin_record_author_payout\b[\s\S]*?\$\$;/);
    if (payFn) {
      if (!/perform 1 from public\.author_payout_settings aps where aps\.author_id = p_author_id for update;/i.test(payFn[0])) {
        errors.push(`${f}: admin_record_author_payout must qualify aps.author_id = p_author_id`);
      }
      if (!/pg_advisory_xact_lock/i.test(payFn[0])) {
        errors.push(`${f}: admin_record_author_payout must acquire advisory lock`);
      }
      for (const code of ["ADMIN_ONLY", "PAYOUT_BELOW_MINIMUM", "INVALID_TRX_ID", "PAYOUT_EXCEEDS_AVAILABLE", "DUPLICATE_PAYOUT_TRX_ID"]) {
        if (!payFn[0].includes(code))
          errors.push(`${f}: admin_record_author_payout missing error code ${code}`);
      }
      if (!/'payout_recorded'/.test(payFn[0])) {
        errors.push(`${f}: admin_record_author_payout must preserve payout_recorded notification insert`);
      }
      if (!/exception when others then\s+raise warning 'payment notification insert failed \(%\): %', SQLSTATE, SQLERRM;/i.test(payFn[0])) {
        errors.push(`${f}: admin_record_author_payout must preserve isolated notification exception handler`);
      }
      for (const match of payFn[0].matchAll(/jsonb_build_object\(([\s\S]*?)\)/gi)) {
        for (const forbidden of ["trx_id", "sender_last4", "bkash_number", "payout_trx_id", "reader_id", "reader_username"]) {
          if (new RegExp(`\\b${forbidden}\\b`, "i").test(match[1]))
            errors.push(`${f}: forbidden sensitive key '${forbidden}' found in payout_recorded notification data`);
        }
      }
    }
  }

  // Comments story notify trigger fix invariants (2027-01-02)
  if (f.includes("0102120000_comments_story_notify_fix")) {
    const codeOnly = sql.replace(/--[^\n]*/g, "");
    const fnNames = [...codeOnly.matchAll(/create\s+or\s+replace\s+function\s+public\.(\w+)/gi)].map((m) =>
      m[1].toLowerCase(),
    );
    const expectedFns = ["comments_notify_on_insert", "comments_notify_on_love"];
    if (fnNames.length !== 2 || !expectedFns.every((n) => fnNames.includes(n))) {
      errors.push(`${f}: expected exactly [${expectedFns.join(", ")}], found [${fnNames.join(", ")}]`);
    }
    if (/\bcreate\s+table\b|\balter\s+table\b|\bcreate\s+policy\b|\bdrop\s+policy\b/i.test(codeOnly)) {
      errors.push(`${f}: migration must not alter tables or policies`);
    }
    for (const fn of expectedFns) {
      const m = codeOnly.match(new RegExp(`create\\s+or\\s+replace\\s+function\\s+public\\.${fn}\\b[\\s\\S]*?\\$\\$;`, "i"));
      if (!m) {
        errors.push(`${f}: missing function ${fn}`);
      } else {
        if (!/security\s+definer/i.test(m[0])) errors.push(`${f}: ${fn} must be SECURITY DEFINER`);
        if (!/set\s+search_path\s*=\s*public\b/i.test(m[0]))
          errors.push(`${f}: ${fn} must set search_path = public`);
        if (/\bv_chapter\s+record\b/i.test(m[0]) || /\bv_chapter\./i.test(m[0]))
          errors.push(`${f}: ${fn} must not declare or access unassigned v_chapter record (SQLSTATE 55000)`);
        if (!/\bv_chapter_title\b/i.test(m[0]) || !/\bv_chapter_slug\b/i.test(m[0]))
          errors.push(`${f}: ${fn} must declare v_chapter_title and v_chapter_slug`);
      }
    }
    for (const nt of ["comment_new", "comment_reply", "comment_loved"]) {
      if (!codeOnly.includes(`'${nt}'`))
        errors.push(`${f}: missing notification type '${nt}'`);
    }
  }

  // Google OAuth profile trigger hardening invariants (2027-01-02)
  if (f.includes("0102180000_google_auth_profile_trigger")) {
    const codeOnly = sql.replace(/--[^\n]*/g, "");
    const fnNames = [...codeOnly.matchAll(/create\s+or\s+replace\s+function\s+public\.(\w+)/gi)].map((m) =>
      m[1].toLowerCase(),
    );
    if (fnNames.length !== 1 || fnNames[0] !== "handle_new_user") {
      errors.push(`${f}: expected only [handle_new_user], found [${fnNames.join(", ")}]`);
    }
    if (/\bcreate\s+table\b|\balter\s+table\b|\bcreate\s+policy\b|\bdrop\s+policy\b/i.test(codeOnly)) {
      errors.push(`${f}: migration must not alter tables or policies`);
    }
    const hnu = codeOnly.match(/create\s+or\s+replace\s+function\s+public\.handle_new_user\b[\s\S]*?\$\$;/i);
    if (!hnu) {
      errors.push(`${f}: missing handle_new_user function`);
    } else {
      if (!/security\s+definer/i.test(hnu[0])) errors.push(`${f}: handle_new_user must be SECURITY DEFINER`);
      if (!/set\s+search_path\s*=\s*public,\s*pg_temp/i.test(hnu[0]))
        errors.push(`${f}: handle_new_user must set search_path = public, pg_temp`);
      if (!/full_name/i.test(hnu[0]) || !/'name'/i.test(hnu[0]))
        errors.push(`${f}: handle_new_user must check full_name and name metadata`);
      if (!/username_redirects/i.test(hnu[0]))
        errors.push(`${f}: handle_new_user must check username_redirects`);
      if (!/on\s+conflict\s*\(\s*id\s*\)\s+do\s+nothing/i.test(hnu[0]))
        errors.push(`${f}: handle_new_user must guard idempotency with on conflict (id) do nothing`);
      if (!/follow_official/i.test(hnu[0]))
        errors.push(`${f}: handle_new_user must preserve explicit-only follow_official check`);
      if (/'reader_'\s*\|\|/i.test(hnu[0]))
        errors.push(`${f}: handle_new_user must not generate a 'reader_' fallback username`);
      if (/\blike\s+'reader_%'/i.test(hnu[0]))
        errors.push(`${f}: handle_new_user must use left(..., 7) <> 'reader_' instead of LIKE wildcard`);
      if (!/left\s*\(\s*v_explicit\s*,\s*7\s*\)\s*<>\s*'reader_'/i.test(hnu[0]))
        errors.push(`${f}: handle_new_user must guard explicit reader_ via left(v_explicit, 7) <> 'reader_'`);
    }
  }

  // schema: the 42P17-prone GIN indexes were removed (2026-10-16) after
  // verifying on real PostgreSQL 16 that to_tsvector('simple', ...) is
  // STABLE and array_to_string() is not IMMUTABLE. Fail if either creeps
  // back into an index expression.
  if (f.includes("090000_schema")) {
    const codeOnly = sql.replace(/--[^\n]*/g, "");
    if (/(?<!golpoghor_)to_tsvector\s*\(/i.test(codeOnly))
      errors.push(`${f}: to_tsvector() in an index expression fails with 42P17 on real Postgres`);
    if (/using\s+gin\s*\(/i.test(codeOnly))
      errors.push(`${f}: unexpected GIN expression index — FTS was removed, see file note`);
  }

  if (errors.length) {
    failed = true;
    console.log("FAIL", f);
    errors.forEach((e) => console.log("  -", e));
  } else {
    console.log("OK  ", f);
  }
}

// Cross-migration invariant: PL/pgSQL functions with RETURNS TABLE (...)
// implicitly declare each output column name as an OUT variable in scope
// inside the function body. Under PostgreSQL's default
// plpgsql.variable_conflict = error, unqualified references to those names in
// ON CONFLICT (...), WHERE/AND/OR/HAVING predicates, or UPDATE ... SET RHS
// raise SQLSTATE 42702 (column reference is ambiguous -> HTTP 400).
function readBalancedParens(str, openIdx) {
  let depth = 0;
  let i = openIdx;
  let inLine = false;
  let inBlock = false;
  let inStr = false;
  while (i < str.length) {
    const c = str[i];
    const n2 = str.slice(i, i + 2);
    if (inLine) {
      if (c === "\n") inLine = false;
      i++;
      continue;
    }
    if (inBlock) {
      if (n2 === "*/") {
        i += 2;
        inBlock = false;
        continue;
      }
      i++;
      continue;
    }
    if (inStr) {
      if (c === "'") {
        if (str[i + 1] === "'") i += 2;
        else {
          i++;
          inStr = false;
        }
        continue;
      }
      i++;
      continue;
    }
    if (n2 === "--") {
      inLine = true;
      i += 2;
      continue;
    }
    if (n2 === "/*") {
      inBlock = true;
      i += 2;
      continue;
    }
    if (c === "'") {
      inStr = true;
      i++;
      continue;
    }
    if (c === "(") depth++;
    else if (c === ")") {
      depth--;
      if (depth === 0) return i;
    }
    i++;
  }
  return -1;
}

function stripSqlComments(sql) {
  return sql.replace(/--[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
}

function stripSqlCommentsAndStrings(sql) {
  let out = "";
  let i = 0;
  while (i < sql.length) {
    const c = sql[i];
    const n2 = sql.slice(i, i + 2);
    if (n2 === "--") {
      while (i < sql.length && sql[i] !== "\n") i++;
      continue;
    }
    if (n2 === "/*") {
      i += 2;
      while (i < sql.length && sql.slice(i, i + 2) !== "*/") i++;
      i += 2;
      continue;
    }
    if (c === "'") {
      out += "''";
      i++;
      while (i < sql.length) {
        if (sql[i] === "'") {
          if (sql[i + 1] === "'") i += 2;
          else {
            i++;
            break;
          }
        } else {
          i++;
        }
      }
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

function checkPlpgsqlReturnsTableAmbiguity(fileList) {
  const latest = new Map();
  const fnHeadRe = /create\s+or\s+replace\s+function\s+public\.(\w+)\s*\(/gi;

  for (const f of fileList) {
    if (!f.startsWith("supabase/migrations/")) continue;
    const sql = readFileSync(join(root, f), "utf8");
    fnHeadRe.lastIndex = 0;
    let m;
    while ((m = fnHeadRe.exec(sql)) !== null) {
      const name = m[1].toLowerCase();
      const argsOpen = m.index + m[0].length - 1;
      const argsClose = readBalancedParens(sql, argsOpen);
      if (argsClose === -1) continue;
      const bodyStartDollar = sql.indexOf("$$", argsClose + 1);
      if (bodyStartDollar === -1) continue;
      const bodyEndDollar = sql.indexOf("$$", bodyStartDollar + 2);
      if (bodyEndDollar === -1) continue;
      const stmtSemi = sql.indexOf(";", bodyEndDollar + 2);
      const headerPre = sql.slice(argsClose + 1, bodyStartDollar);
      const headerPost = sql.slice(bodyEndDollar + 2, stmtSemi === -1 ? sql.length : stmtSemi);
      const meta = `${stripSqlComments(headerPre)} ${stripSqlComments(headerPost)}`;
      const isPlpgsql = /\blanguage\s+plpgsql\b/i.test(meta);
      const rtMatch = stripSqlComments(headerPre).match(/\breturns\s+table\s*\(/i);
      if (!rtMatch) {
        latest.delete(name);
        continue;
      }
      const rawPre = headerPre;
      const rawRtMatch = rawPre.match(/\breturns\s+table\s*\(/i);
      if (!rawRtMatch) {
        latest.delete(name);
        continue;
      }
      const rtOpen = rawRtMatch.index + rawRtMatch[0].length - 1;
      const rtClose = readBalancedParens(rawPre, rtOpen);
      if (rtClose === -1) continue;
      const outCols = stripSqlComments(rawPre.slice(rtOpen + 1, rtClose))
        .split(",")
        .map((part) => part.trim().split(/\s+/)[0]?.toLowerCase())
        .filter(Boolean);
      const body = sql.slice(bodyStartDollar + 2, bodyEndDollar);
      latest.set(name, { file: f, isPlpgsql, outCols, body });
      fnHeadRe.lastIndex = stmtSemi === -1 ? bodyEndDollar + 2 : stmtSemi + 1;
    }
  }

  const ambErrors = [];
  const skipSetRhs = new Set([
    "null", "true", "false", "default", "excluded", "now", "coalesce", "case", "when", "then", "else", "end",
  ]);
  for (const [name, info] of latest) {
    if (!info.isPlpgsql || !info.outCols.length) continue;
    const noComments = stripSqlComments(info.body);
    const preamble = noComments.split(/\b(?:declare|begin)\b/i)[0] ?? "";
    if (/#variable_conflict\s+use_column\b/i.test(preamble)) continue;

    const code = stripSqlCommentsAndStrings(info.body);
    const outSet = new Set(info.outCols);

    for (const cm of code.matchAll(/\bon\s+conflict\s*\(([^)]+)\)/gi)) {
      const elems = cm[1].split(",").map((x) => x.trim().toLowerCase());
      for (const el of elems) {
        if (outSet.has(el)) {
          ambErrors.push(`${info.file}: ${name}() has ambiguous ON CONFLICT (${el}) colliding with RETURNS TABLE OUT variable`);
        }
      }
    }

    for (const wm of code.matchAll(/\b(?:where|and|or|having)\s+(?!not\b|exists\b)([a-z_][a-z0-9_]*)\s*(?:=|<>|!=|<|>|<=|>=|\bis\b|\bin\b|\blike\b|\bilike\b|~)/gi)) {
      const ident = wm[1].toLowerCase();
      if (outSet.has(ident)) {
        const prevChar = wm.index > 0 ? code[wm.index - 1] : "";
        if (prevChar === ".") continue;
        ambErrors.push(`${info.file}: ${name}() has ambiguous predicate "${wm[0].trim()}" colliding with RETURNS TABLE OUT variable '${ident}'`);
      }
    }

    for (const sm of code.matchAll(/\bset\s+([\s\S]*?)(?:\bwhere\b|\breturning\b|;)/gi)) {
      const setClause = sm[1];
      for (const assign of setClause.matchAll(/=\s*([a-z_][a-z0-9_]*)(?!\s*[.(])/gi)) {
        const rhs = assign[1].toLowerCase();
        if (skipSetRhs.has(rhs)) continue;
        if (outSet.has(rhs)) {
          ambErrors.push(`${info.file}: ${name}() has ambiguous SET RHS "${assign[0].trim()}" colliding with RETURNS TABLE OUT variable '${rhs}'`);
        }
      }
    }
  }
  return ambErrors;
}

const ambiguityErrors = checkPlpgsqlReturnsTableAmbiguity(files);
if (ambiguityErrors.length) {
  failed = true;
  console.log("FAIL plpgsql-returns-table-ambiguity");
  ambiguityErrors.forEach((e) => console.log("  -", e));
} else {
  console.log("OK   plpgsql-returns-table-ambiguity");
}

process.exit(failed ? 1 : 0);

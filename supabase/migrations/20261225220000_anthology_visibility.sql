-- GolpoNeer Anthology Visibility & Champion Badge (2026-12-25)
-- DO NOT apply to production automatically; review and run manually after deploy.
--
-- Changes:
-- 1. Widens notifications_type_check with 'anthology_open' & 'anthology_winners'
--    (preserving all 17 existing notification types).
-- 2. Trigger anthologies_notify_open: notifies all writers when an anthology is
--    created with status='open' (deduped by anthologyId).
-- 3. Trigger anthologies_notify_winners: notifies all writers + submitters when
--    status transitions to 'announced' (personalized rank/story for winners;
--    deduped by anthologyId).
-- 4. RPC delete_anthology(p_anthology_id uuid): moderator-only delete (cascades
--    anthology_submissions & clears stale anthology notifications; winner and
--    champion badges recalculate automatically).
-- 5. RLS anthology_submissions_select: public winners readable ONLY when
--    parent anthology status = 'announced' (own submissions & moderators intact).
-- 6. RPC get_anthology_win_counts(p_user_ids uuid[]): distinct winning announced
--    anthology count per author on public stories.
-- 7. Updates get_user_badges(uuid[]) to preserve all 21 existing badges, count
--    anthology wins only when status = 'announced', and add supreme
--    'anthology_champion' (3+ distinct announced anthology wins).

begin;

-- ---------------------------------------------------------------- 1. Notifications type check
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check
  check (type in (
    'new_chapter', 'report_received', 'report_update',
    'content_hidden', 'content_restored',
    'appeal_submitted', 'appeal_decision',
    'admin_message', 'story_featured',
    'comment_new', 'comment_reply', 'comment_loved',
    'new_follower', 'new_story',
    'keepsake_liked',
    'writer_milestone', 'writer_weekly_digest',
    'anthology_open', 'anthology_winners'
  ));

-- ---------------------------------------------------------------- 2. Notify all writers on new open anthology
create or replace function public.anthologies_notify_open()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status <> 'open' then
    return new;
  end if;

  insert into public.notifications (user_id, type, data, link)
  select distinct
    w.author_id,
    'anthology_open',
    jsonb_build_object(
      'anthologyId', new.id::text,
      'slug', new.slug,
      'titleBn', new.title_bn,
      'titleEn', new.title_en,
      'themeBn', coalesce(new.theme_bn, ''),
      'themeEn', coalesce(new.theme_en, ''),
      'deadline', new.deadline::text
    ),
    '/anthologies/' || new.slug
  from (
    select distinct s.author_id
    from public.stories s
    where s.author_id is not null
  ) w
  where not exists (
    select 1 from public.notifications n
    where n.user_id = w.author_id
      and n.type = 'anthology_open'
      and n.data ->> 'anthologyId' = new.id::text
  );

  return new;
end;
$$;

drop trigger if exists anthologies_open_notify on public.anthologies;
create trigger anthologies_open_notify
  after insert on public.anthologies
  for each row execute function public.anthologies_notify_open();

-- ---------------------------------------------------------------- 3. Notify all writers + submitters on winners announced
create or replace function public.anthologies_notify_winners()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status <> 'announced' or old.status is not distinct from 'announced' then
    return new;
  end if;

  insert into public.notifications (user_id, type, data, link)
  select
    rec.user_id,
    'anthology_winners',
    jsonb_build_object(
      'anthologyId', new.id::text,
      'slug', new.slug,
      'titleBn', new.title_bn,
      'titleEn', new.title_en,
      'isWinner', case when win.author_id is not null then 'true' else 'false' end,
      'rank', coalesce(win.winner_rank::text, ''),
      'storyTitle', coalesce(win.story_title, '')
    ),
    '/anthologies/' || new.slug
  from (
    select distinct s.author_id as user_id
    from public.stories s
    where s.author_id is not null
    union
    select distinct sub.author_id as user_id
    from public.anthology_submissions sub
    where sub.anthology_id = new.id
  ) rec
  left join lateral (
    select sub.author_id, sub.winner_rank, st.title as story_title
    from public.anthology_submissions sub
    join public.stories st on st.id = sub.story_id
    where sub.anthology_id = new.id
      and sub.author_id = rec.user_id
      and sub.is_winner = true
    order by coalesce(sub.winner_rank, 999) asc
    limit 1
  ) win on true
  where not exists (
    select 1 from public.notifications n
    where n.user_id = rec.user_id
      and n.type = 'anthology_winners'
      and n.data ->> 'anthologyId' = new.id::text
  );

  return new;
end;
$$;

drop trigger if exists anthologies_winners_notify on public.anthologies;
create trigger anthologies_winners_notify
  after update of status on public.anthologies
  for each row execute function public.anthologies_notify_winners();

-- ---------------------------------------------------------------- 4. Moderator-only delete anthology RPC
create or replace function public.delete_anthology(p_anthology_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.is_moderator() then
    raise exception 'NOT_MODERATOR: Only moderators can delete anthologies.';
  end if;

  if not exists (select 1 from public.anthologies where id = p_anthology_id) then
    raise exception 'NOT_FOUND: Anthology not found.';
  end if;

  delete from public.notifications
  where type in ('anthology_open', 'anthology_winners')
    and data ->> 'anthologyId' = p_anthology_id::text;

  -- Cascades all rows in public.anthology_submissions; winner & champion badges recalculate live.
  delete from public.anthologies
  where id = p_anthology_id;
end;
$$;

revoke all on function public.delete_anthology(uuid) from public, anon;
grant execute on function public.delete_anthology(uuid) to authenticated;

-- ---------------------------------------------------------------- 5. Public winner RLS (announced only)
drop policy if exists anthology_submissions_select on public.anthology_submissions;
create policy anthology_submissions_select on public.anthology_submissions
  for select using (
    (
      is_winner = true
      and exists (
        select 1 from public.anthologies a
        where a.id = anthology_submissions.anthology_id
          and a.status = 'announced'
      )
    )
    or auth.uid() = author_id
    or public.is_moderator()
  );

-- ---------------------------------------------------------------- 6. Public anthology win counts RPC
create or replace function public.get_anthology_win_counts(p_user_ids uuid[])
returns table (user_id uuid, win_count int)
language sql stable security definer set search_path = public as $$
  with req as (
    select distinct id
    from unnest(coalesce(p_user_ids, '{}'::uuid[])) as id
    where id is not null
    limit 100
  )
  select
    sub.author_id as user_id,
    count(distinct sub.anthology_id)::int as win_count
  from public.anthology_submissions sub
  join req r on r.id = sub.author_id
  join public.anthologies a on a.id = sub.anthology_id
  join public.stories s on s.id = sub.story_id
  where sub.is_winner = true
    and a.status = 'announced'
    and public.story_is_public(s)
  group by sub.author_id;
$$;

revoke all on function public.get_anthology_win_counts(uuid[]) from public;
grant execute on function public.get_anthology_win_counts(uuid[]) to anon, authenticated;

-- ---------------------------------------------------------------- 7. get_user_badges (+ anthology_champion at 3+ wins)
create or replace function public.get_user_badges(p_user_ids uuid[])
returns table (user_id uuid, badges text[])
language sql stable security definer set search_path = public as $$
  with req as (
    select distinct id
    from unnest(coalesce(p_user_ids, '{}'::uuid[])) as id
    where id is not null
    limit 100
  ),
  first_100 as (
    select s.author_id
    from public.stories s
    where public.story_is_public(s)
    group by s.author_id
    order by min(coalesce(s.published_at, s.created_at)) asc, s.author_id asc
    limit 100
  ),
  first_500_profiles as (
    select p.id as user_id
    from public.profiles p
    order by p.created_at asc, p.id asc
    limit 500
  ),
  anthology_wins as (
    select
      sub.author_id as user_id,
      count(distinct sub.anthology_id)::int as win_count
    from public.anthology_submissions sub
    join req r on r.id = sub.author_id
    join public.anthologies a on a.id = sub.anthology_id
    join public.stories s on s.id = sub.story_id
    where sub.is_winner = true
      and a.status = 'announced'
      and public.story_is_public(s)
    group by sub.author_id
  ),
  user_reading_days as (
    select distinct d.user_id, d.read_day
    from (
      select sv.viewer_id as user_id, sv.viewed_on as read_day
      from public.story_views sv
      join req r on r.id = sv.viewer_id
      where sv.viewer_id is not null
      union
      select cv.viewer_id as user_id, cv.viewed_on as read_day
      from public.chapter_views cv
      join req r on r.id = cv.viewer_id
      where cv.viewer_id is not null
      union
      select rp.user_id, (rp.updated_at at time zone 'utc')::date as read_day
      from public.reading_progress rp
      join req r on r.id = rp.user_id
      union
      select fs.user_id, (fs.finished_at at time zone 'utc')::date as read_day
      from public.finished_stories fs
      join req r on r.id = fs.user_id
    ) d
  ),
  streak_runs as (
    select
      user_id,
      (read_day - (row_number() over (partition by user_id order by read_day))::int) as grp
    from user_reading_days
  ),
  best_streaks as (
    select user_id, max(run_len)::int as best_streak
    from (
      select user_id, grp, count(*)::int as run_len
      from streak_runs
      group by user_id, grp
    ) t
    group by user_id
  ),
  night_reading_dates as (
    select user_id, count(distinct local_day)::int as night_days
    from (
      select sv.viewer_id as user_id,
             (sv.created_at at time zone 'Asia/Dhaka')::date as local_day,
             extract(hour from (sv.created_at at time zone 'Asia/Dhaka'))::int as local_hr
      from public.story_views sv
      join req r on r.id = sv.viewer_id
      where sv.viewer_id is not null
      union all
      select cv.viewer_id as user_id,
             (cv.created_at at time zone 'Asia/Dhaka')::date as local_day,
             extract(hour from (cv.created_at at time zone 'Asia/Dhaka'))::int as local_hr
      from public.chapter_views cv
      join req r on r.id = cv.viewer_id
      where cv.viewer_id is not null
      union all
      select rp.user_id,
             (rp.updated_at at time zone 'Asia/Dhaka')::date as local_day,
             extract(hour from (rp.updated_at at time zone 'Asia/Dhaka'))::int as local_hr
      from public.reading_progress rp
      join req r on r.id = rp.user_id
    ) ev
    where ev.local_hr >= 22 or ev.local_hr < 4
    group by user_id
  ),
  finished_counts as (
    select fs.user_id, count(distinct fs.story_id)::int as cnt
    from public.finished_stories fs
    join req r on r.id = fs.user_id
    join public.stories s on s.id = fs.story_id
    where public.story_is_public(s)
    group by fs.user_id
  ),
  classic_counts as (
    select user_id, count(distinct story_id)::int as cnt
    from (
      select sv.viewer_id as user_id, sv.story_id
      from public.story_views sv
      join req r on r.id = sv.viewer_id
      where sv.viewer_id is not null
      union
      select cv.viewer_id as user_id, c.story_id
      from public.chapter_views cv
      join req r on r.id = cv.viewer_id
      join public.chapters c on c.id = cv.chapter_id
      where cv.viewer_id is not null
      union
      select rp.user_id, rp.story_id
      from public.reading_progress rp
      join req r on r.id = rp.user_id
      union
      select fs.user_id, fs.story_id
      from public.finished_stories fs
      join req r on r.id = fs.user_id
    ) rd
    join public.stories s on s.id = rd.story_id
    where public.story_is_public(s)
      and (s.origin_type = 'classic' or coalesce(s.pd_verified, false) = true)
    group by user_id
  ),
  comment_counts as (
    select
      cm.author_id as user_id,
      count(distinct cm.story_id)::int as distinct_stories,
      count(*)::int as total_comments
    from public.comments cm
    join req r on r.id = cm.author_id
    join public.stories s on s.id = cm.story_id
    left join public.chapters c on c.id = cm.chapter_id
    where cm.status = 'visible'
      and (cm.chapter_id is null or c.status = 'published')
      and public.story_is_public(s)
      and s.author_id <> cm.author_id
    group by cm.author_id
  ),
  keepsake_counts as (
    select kp.keeper_id as user_id, count(*)::int as cnt
    from public.keepsakes_public() kp
    join req r on r.id = kp.keeper_id
    group by kp.keeper_id
  )
  select
    p.id as user_id,
    array_remove(array[
      case when p.username = 'golponeer' then 'founder' end,
      case when p.role = 'admin' then 'admin' end,
      case when coalesce(bs.best_streak, 0) >= 100 then 'streak_100' end,
      case when coalesce(aw.win_count, 0) >= 3 then 'anthology_champion' end,
      case when exists (
        select 1 from public.stories s
        where s.author_id = p.id
          and s.featured_position is not null
          and public.story_is_public(s)
      ) then 'featured_writer' end,
      case when coalesce(aw.win_count, 0) >= 1 then 'anthology_winner' end,
      case when exists (
        select 1 from public.stories s
        where s.author_id = p.id
          and s.status = 'complete'
          and public.story_is_public(s)
          and (
            select coalesce(sum(c.word_count), 0)
            from public.chapters c
            where c.story_id = s.id and c.status = 'published'
          ) >= 15000
      ) then 'completed_novel' end,
      case when coalesce(bs.best_streak, 0) >= 30 then 'streak_30' end,
      case when (
        select count(distinct floor(extract(epoch from (now() - coalesce(c.published_at, c.created_at))) / 604800)::int)
        from public.chapters c
        join public.stories s on s.id = c.story_id
        where s.author_id = p.id
          and c.status = 'published'
          and public.story_is_public(s)
          and coalesce(c.published_at, c.created_at) > now() - interval '28 days'
          and coalesce(c.published_at, c.created_at) <= now()
      ) = 4 then 'consistent_writer' end,
      case when exists (
        select 1 from first_100 f where f.author_id = p.id
      ) then 'first_100_writers' end,
      case when coalesce(fc.cnt, 0) >= 10 then 'bookworm' end,
      case when coalesce(kc.cnt, 0) >= 25 then 'keepsake_curator' end,
      case when coalesce(cc.total_comments, 0) >= 25 then 'helpful_commenter' end,
      case when coalesce(clc.cnt, 0) >= 5 then 'classic_lover' end,
      case when exists (
        select 1 from public.stories s
        where s.author_id = p.id
          and s.origin_type = 'translation'
          and public.story_is_public(s)
      ) then 'translator' end,
      case when coalesce(bs.best_streak, 0) >= 7 then 'streak_7' end,
      case when coalesce(nrd.night_days, 0) >= 3 then 'night_reader' end,
      case when coalesce(kc.cnt, 0) >= 5 then 'keepsake_maker' end,
      case when coalesce(cc.distinct_stories, 0) >= 10 then 'encourager' end,
      case when exists (select 1 from first_500_profiles f5 where f5.user_id = p.id)
        and (
          exists (select 1 from user_reading_days urd where urd.user_id = p.id)
          or exists (select 1 from public.likes l where l.user_id = p.id)
          or exists (select 1 from public.follows fw where fw.follower_id = p.id)
          or coalesce(cc.total_comments, 0) > 0
          or coalesce(kc.cnt, 0) > 0
          or exists (select 1 from public.stories s where s.author_id = p.id and public.story_is_public(s))
        ) then 'early_supporter' end,
      case when coalesce(bs.best_streak, 0) >= 3 then 'streak_3' end,
      case when exists (
        select 1 from public.stories s
        where s.author_id = p.id
          and public.story_is_public(s)
      ) then 'first_story' end
    ]::text[], null) as badges
  from req r
  join public.profiles p on p.id = r.id
  left join anthology_wins aw on aw.user_id = p.id
  left join best_streaks bs on bs.user_id = p.id
  left join night_reading_dates nrd on nrd.user_id = p.id
  left join finished_counts fc on fc.user_id = p.id
  left join classic_counts clc on clc.user_id = p.id
  left join comment_counts cc on cc.user_id = p.id
  left join keepsake_counts kc on kc.user_id = p.id;
$$;

grant execute on function public.get_user_badges(uuid[]) to anon, authenticated;

commit;

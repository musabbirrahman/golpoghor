-- GolpoNeer Reading Streak & Community Badges (2026-12-25)
-- Adds 10 gentle, deduped reader & community badges to public.get_user_badges:
--   streak_100 (supreme), streak_30, streak_7, streak_3,
--   bookworm (10 finished public stories),
--   classic_lover (5 public classic stories read/finished),
--   night_reader (3+ late nights 22:00-03:59 Asia/Dhaka),
--   early_supporter (first 500 profiles with >=1 real engagement action),
--   helpful_commenter (25+ visible comments on other writers' public stories),
--   keepsake_curator (25+ public keepsakes).
-- Longest-run streak (gaps-and-islands) ensures rest days never erase earned badges.
begin;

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
      case when exists (
        select 1 from public.stories s
        where s.author_id = p.id
          and s.featured_position is not null
          and public.story_is_public(s)
      ) then 'featured_writer' end,
      case when exists (
        select 1 from public.anthology_submissions sub
        join public.stories s on s.id = sub.story_id
        where sub.author_id = p.id
          and sub.is_winner = true
          and public.story_is_public(s)
      ) then 'anthology_winner' end,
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
  left join best_streaks bs on bs.user_id = p.id
  left join night_reading_dates nrd on nrd.user_id = p.id
  left join finished_counts fc on fc.user_id = p.id
  left join classic_counts clc on clc.user_id = p.id
  left join comment_counts cc on cc.user_id = p.id
  left join keepsake_counts kc on kc.user_id = p.id;
$$;

grant execute on function public.get_user_badges(uuid[]) to anon, authenticated;

commit;

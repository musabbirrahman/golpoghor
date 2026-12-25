-- GolpoNeer Reading Streak Activity RPC (2026-12-25)
-- Returns the signed-in reader's per-day story/chapter reading log and active
-- dwell seconds so the gentle weekly reading streak can show what was read each
-- day, minutes read, and consecutive streak days without pressure or guilt.
-- Strictly scoped to auth.uid(); no other user's reading history is ever exposed.
begin;

create or replace function public.get_my_reading_activity(p_days integer default 30)
returns table (
  read_day date,
  story_id uuid,
  story_title text,
  story_slug text,
  author_username text,
  chapter_id uuid,
  chapter_title text,
  chapter_slug text,
  active_seconds integer
)
language sql
stable
security definer
set search_path = public
as $$
  with params as (
    select
      auth.uid() as uid,
      least(greatest(coalesce(p_days, 30), 1), 60) as win_days,
      (now() at time zone 'utc')::date as today_utc
  ),
  cv_rows as (
    select
      cv.viewed_on as read_day,
      s.id as story_id,
      s.title as story_title,
      s.slug as story_slug,
      coalesce(p.username, '') as author_username,
      c.id as chapter_id,
      c.title as chapter_title,
      c.slug as chapter_slug,
      coalesce(cv.active_seconds, 0)::integer as active_seconds
    from public.chapter_views cv
    cross join params pr
    join public.chapters c on c.id = cv.chapter_id
    join public.stories s on s.id = c.story_id
    left join public.profiles p on p.id = s.author_id
    where pr.uid is not null
      and cv.viewer_id = pr.uid
      and cv.viewed_on >= pr.today_utc - (pr.win_days - 1)
      and cv.viewed_on <= pr.today_utc
      and (public.story_is_public(s) or s.author_id = pr.uid)
  ),
  rp_rows as (
    select
      (rp.updated_at at time zone 'utc')::date as read_day,
      s.id as story_id,
      s.title as story_title,
      s.slug as story_slug,
      coalesce(p.username, '') as author_username,
      c.id as chapter_id,
      c.title as chapter_title,
      c.slug as chapter_slug,
      0::integer as active_seconds
    from public.reading_progress rp
    cross join params pr
    join public.stories s on s.id = rp.story_id
    left join public.profiles p on p.id = s.author_id
    left join public.chapters c on c.id = rp.chapter_id
    where pr.uid is not null
      and rp.user_id = pr.uid
      and (rp.updated_at at time zone 'utc')::date >= pr.today_utc - (pr.win_days - 1)
      and (rp.updated_at at time zone 'utc')::date <= pr.today_utc
      and (public.story_is_public(s) or s.author_id = pr.uid)
      and not exists (
        select 1
        from cv_rows cvr
        where cvr.read_day = (rp.updated_at at time zone 'utc')::date
          and cvr.story_id = rp.story_id
      )
  )
  select
    r.read_day,
    r.story_id,
    r.story_title,
    r.story_slug,
    r.author_username,
    r.chapter_id,
    r.chapter_title,
    r.chapter_slug,
    r.active_seconds
  from (
    select * from cv_rows
    union all
    select * from rp_rows
  ) r
  order by r.read_day desc, r.active_seconds desc, r.story_title asc;
$$;

revoke all on function public.get_my_reading_activity(integer) from public, anon;
grant execute on function public.get_my_reading_activity(integer) to authenticated;

commit;

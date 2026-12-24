-- GolpoNeer Pack C3: Discovery shelves RPCs (New Writers + Rising Stories).
--
-- DO NOT apply to production automatically; review and run manually before
-- deploying the matching client build. Fully idempotent / safe to run once.
--
-- Changes:
-- 1. public.get_new_writer_story_ids(p_limit int default 10)
--    Returns the first public story of each newest eligible author across the
--    FULL catalogue (no newest-N pool flaw), newest author debut first.
--    Excludes seed account username 'golponeer' and classics
--    (origin_type = 'classic' OR pd_verified = true).
-- 2. public.get_rising_story_ids(p_limit int default 10, p_exclude_featured boolean default true)
--    Computes trailing 14-day momentum over existing signals only (no new
--    tracking table):
--      story_views (last 14 days, UTC date) * 1
--      + story likes (last 14 days)         * 3
--      + visible comments (last 14 days)    * 4
--      + public keepsake likes (last 14d)   * 3
--    SECURITY DEFINER so story_views (FUNCTION_ONLY table with no direct RLS
--    policies) is aggregated safely without exposing viewer rows. Only
--    public stories with score > 0 are returned. Excludes featured stories
--    by default so Rising never duplicates the Featured shelf above it.
--
-- Note: Continue Reading remove (Pack C3 item 4) deletes only the caller's
-- own row in public.reading_progress, which is already allowed by existing
-- owner-only RLS policy `reading_progress_owner_all` (no schema change).

begin;

-- ------------------------------------------------------- 1. New Writers shelf
create or replace function public.get_new_writer_story_ids(
  p_limit int default 10
)
returns table (story_id uuid)
language sql
stable
security definer
set search_path = public
as $$
  with first_stories as (
    select distinct on (s.author_id)
      s.id as story_id,
      coalesce(s.published_at, s.created_at) as first_published_at,
      p.created_at as author_created_at
    from public.stories s
    join public.profiles p on p.id = s.author_id
    where public.story_is_public(s)
      and lower(p.username) <> 'golponeer'
      and coalesce(s.origin_type, 'original') <> 'classic'
      and not coalesce(s.pd_verified, false)
    order by s.author_id, coalesce(s.published_at, s.created_at) asc, s.id asc
  )
  select fs.story_id
  from first_stories fs
  order by fs.first_published_at desc, fs.author_created_at desc, fs.story_id asc
  limit greatest(1, least(coalesce(p_limit, 10), 20));
$$;

revoke all on function public.get_new_writer_story_ids(int) from public;
grant execute on function public.get_new_writer_story_ids(int) to anon, authenticated;

-- ---------------------------------------------------- 2. Rising Stories shelf
-- Trailing 14-day momentum score (existing signals only):
--   views (1) + story likes (3) + visible comments (4) + public keepsake likes (3)
create or replace function public.get_rising_story_ids(
  p_limit int default 10,
  p_exclude_featured boolean default true
)
returns table (story_id uuid)
language sql
stable
security definer
set search_path = public
as $$
  with v14 as (
    select sv.story_id, count(*)::bigint as n
    from public.story_views sv
    where sv.viewed_on >= (now() at time zone 'utc')::date - 14
    group by sv.story_id
  ),
  l14 as (
    select l.story_id, count(*)::bigint as n
    from public.likes l
    where l.created_at >= now() - interval '14 days'
    group by l.story_id
  ),
  c14 as (
    select cm.story_id, count(*)::bigint as n
    from public.comments cm
    where cm.status = 'visible'
      and cm.created_at >= now() - interval '14 days'
    group by cm.story_id
  ),
  k14 as (
    select k.story_id, count(*)::bigint as n
    from public.keepsake_likes kl
    join public.keepsakes k on k.id = kl.keepsake_id
    where k.story_id is not null
      and public.keepsake_is_public(k.id)
      and kl.created_at >= now() - interval '14 days'
    group by k.story_id
  ),
  scored as (
    select
      s.id as story_id,
      (
        coalesce(v14.n, 0) * 1
        + coalesce(l14.n, 0) * 3
        + coalesce(c14.n, 0) * 4
        + coalesce(k14.n, 0) * 3
      ) as score,
      coalesce(s.published_at, s.created_at) as sort_at
    from public.stories s
    left join v14 on v14.story_id = s.id
    left join l14 on l14.story_id = s.id
    left join c14 on c14.story_id = s.id
    left join k14 on k14.story_id = s.id
    where public.story_is_public(s)
      and (not coalesce(p_exclude_featured, true) or s.featured_position is null)
  )
  select sc.story_id
  from scored sc
  where sc.score > 0
  order by sc.score desc, sc.sort_at desc, sc.story_id asc
  limit greatest(1, least(coalesce(p_limit, 10), 20));
$$;

revoke all on function public.get_rising_story_ids(int, boolean) from public;
grant execute on function public.get_rising_story_ids(int, boolean) to anon, authenticated;

commit;

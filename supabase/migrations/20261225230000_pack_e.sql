-- GolpoNeer Pack E (2026-12-25)
-- DO NOT apply to production automatically; review and run manually after deploy.
--
-- Changes:
-- 1. Updates public.handle_new_user() to preserve hardened signup profile
--    creation and honor optional raw_user_meta_data->>'follow_official' = 'true'
--    by inserting a follow to @golponeer (idempotent, non-blocking).
-- 2. Updates RLS policy anthology_submissions_author_insert so writers can
--    only submit original, non-public-domain stories (no classics/translations).
-- 3. Adds RPC public.get_story_anthology_winners(p_story_ids uuid[]) to hydrate
--    announced anthology winner badges + best rank on story cards everywhere.
-- 4. Adds RPC public.get_writer_leaderboard(p_limit int default 50) for the
--    public /leaderboard page (active original writers; excludes @golponeer
--    and classic/PD stories).

begin;

-- ---------------------------------------------------------------- 1. Signup opt-in follow @golponeer
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_username text;
  v_display  text;
begin
  v_username := nullif(new.raw_user_meta_data->>'username', '');

  if v_username is null and new.email is not null then
    v_username := left(
      nullif(regexp_replace(lower(split_part(new.email, '@', 1)), '[^a-z0-9_]', '', 'g'), ''),
      20
    );
  end if;

  if v_username is null then
    v_username := 'reader_' || left(new.id::text, 8);
  end if;

  if v_username !~ '^[a-z0-9_]{3,30}$' then
    v_username := 'reader_' || left(new.id::text, 8);
  end if;

  v_display := nullif(new.raw_user_meta_data->>'display_name', '');
  if v_display is null then
    v_display := v_username;
  end if;

  begin
    insert into public.profiles (id, username, display_name, locale, role)
    values (new.id, v_username, v_display, 'bn', 'reader');
  exception when unique_violation or raise_exception then
    begin
      insert into public.profiles (id, username, display_name, locale, role)
      values (new.id, left(v_username, 25) || '_' || left(new.id::text, 4), v_display, 'bn', 'reader');
    exception when unique_violation or raise_exception then
      insert into public.profiles (id, username, display_name, locale, role)
      values (new.id, 'reader_' || left(new.id::text, 8), v_display, 'bn', 'reader');
    end;
  end;

  if coalesce(new.raw_user_meta_data->>'follow_official', '') = 'true' then
    begin
      insert into public.follows (follower_id, author_id)
      select new.id, p.id
      from public.profiles p
      where lower(p.username) = 'golponeer'
        and p.id <> new.id
      on conflict do nothing;
    exception when others then
      null;
    end;
  end if;

  return new;
end;
$$;

-- ---------------------------------------------------------------- 2. Anthology original-only RLS
drop policy if exists anthology_submissions_author_insert on public.anthology_submissions;
create policy anthology_submissions_author_insert on public.anthology_submissions
  for insert with check (
    auth.uid() = author_id
    and is_winner = false
    and winner_rank is null
    and picked_at is null
    and exists (
      select 1 from public.anthologies a
      where a.id = anthology_submissions.anthology_id
        and a.status = 'open'
        and a.deadline > now()
    )
    and exists (
      select 1 from public.stories s
      where s.id = anthology_submissions.story_id
        and s.author_id = auth.uid()
        and public.story_is_public(s)
        and coalesce(s.origin_type, 'original') = 'original'
        and coalesce(s.pd_verified, false) = false
    )
  );

-- ---------------------------------------------------------------- 3. Story winner lookup RPC
create or replace function public.get_story_anthology_winners(p_story_ids uuid[])
returns table (story_id uuid, best_rank int)
language sql stable security definer set search_path = public as $$
  with req as (
    select distinct id
    from unnest(coalesce(p_story_ids, '{}'::uuid[])) as id
    where id is not null
    limit 200
  )
  select
    sub.story_id,
    min(sub.winner_rank)::int as best_rank
  from public.anthology_submissions sub
  join req r on r.id = sub.story_id
  join public.anthologies a on a.id = sub.anthology_id
  where sub.is_winner = true
    and a.status = 'announced'
  group by sub.story_id;
$$;

revoke all on function public.get_story_anthology_winners(uuid[]) from public;
grant execute on function public.get_story_anthology_winners(uuid[]) to anon, authenticated;

-- ---------------------------------------------------------------- 4. Writer leaderboard RPC
create or replace function public.get_writer_leaderboard(p_limit int default 50)
returns table (
  user_id uuid,
  username text,
  display_name text,
  bio text,
  avatar_path text,
  locale text,
  role text,
  created_at timestamptz,
  updated_at timestamptz,
  story_count int,
  total_views bigint,
  total_likes bigint,
  follower_count int,
  anthology_wins int,
  featured_count int,
  score bigint
)
language sql stable security definer set search_path = public as $$
  with eligible_stories as (
    select s.id, s.author_id, coalesce(s.view_count, 0)::bigint as view_count, s.featured_position
    from public.stories s
    join public.profiles p on p.id = s.author_id
    where public.story_is_public(s)
      and coalesce(s.origin_type, 'original') <> 'classic'
      and coalesce(s.pd_verified, false) = false
      and lower(p.username) <> 'golponeer'
  ),
  story_stats as (
    select
      es.author_id,
      count(*)::int as story_count,
      coalesce(sum(es.view_count), 0)::bigint as total_views,
      count(*) filter (where es.featured_position is not null)::int as featured_count
    from eligible_stories es
    group by es.author_id
  ),
  like_stats as (
    select
      es.author_id,
      count(*)::bigint as total_likes
    from public.likes l
    join eligible_stories es on es.id = l.story_id
    group by es.author_id
  ),
  follower_stats as (
    select
      f.author_id,
      count(*)::int as follower_count
    from public.follows f
    join story_stats ss on ss.author_id = f.author_id
    group by f.author_id
  ),
  win_stats as (
    select
      sub.author_id,
      count(distinct sub.anthology_id)::int as anthology_wins
    from public.anthology_submissions sub
    join public.anthologies a on a.id = sub.anthology_id
    join eligible_stories es on es.id = sub.story_id
    where sub.is_winner = true
      and a.status = 'announced'
    group by sub.author_id
  )
  select
    p.id as user_id,
    p.username,
    p.display_name,
    p.bio,
    p.avatar_path,
    p.locale,
    p.role,
    p.created_at,
    p.updated_at,
    ss.story_count,
    ss.total_views,
    coalesce(lk.total_likes, 0)::bigint as total_likes,
    coalesce(fl.follower_count, 0)::int as follower_count,
    coalesce(w.anthology_wins, 0)::int as anthology_wins,
    ss.featured_count,
    (
      coalesce(w.anthology_wins, 0)::bigint * 500
      + ss.featured_count::bigint * 120
      + coalesce(fl.follower_count, 0)::bigint * 15
      + coalesce(lk.total_likes, 0)::bigint * 5
      + ss.total_views
      + ss.story_count::bigint * 25
    )::bigint as score
  from story_stats ss
  join public.profiles p on p.id = ss.author_id
  left join like_stats lk on lk.author_id = ss.author_id
  left join follower_stats fl on fl.author_id = ss.author_id
  left join win_stats w on w.author_id = ss.author_id
  order by
    score desc,
    coalesce(w.anthology_wins, 0) desc,
    coalesce(fl.follower_count, 0) desc,
    ss.story_count desc,
    p.id asc
  limit least(greatest(coalesce(p_limit, 50), 1), 100);
$$;

revoke all on function public.get_writer_leaderboard(int) from public;
grant execute on function public.get_writer_leaderboard(int) to anon, authenticated;

commit;

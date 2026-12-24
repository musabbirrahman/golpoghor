-- GolpoNeer Pack A2: badges RPC + story_featured notification trigger.
--
-- DO NOT apply to production automatically; review and run manually after
-- deploying the matching client build.
--
-- Changes:
-- 1. Widen public.notifications notifications_type_check to allow 'story_featured'.
--    Existing RLS policies are untouched (recipient reads only auth.uid() = user_id;
--    sender_read stays strictly scoped to type = 'admin_message' and auth.uid() = sender_id).
-- 2. Trigger public.notify_on_story_featured() on public.stories (AFTER UPDATE):
--    when featured_position transitions from NULL -> NOT NULL on a public story,
--    insert exactly one 'story_featured' notification for the author.
--    Re-saving or reordering an already-featured story inserts nothing; removing
--    featured does not delete the past notification.
-- 3. Public read-only RPC public.get_user_badges(p_user_ids uuid[]):
--    computes the 10 currently-awardable badges from public data only.
--    Never awards readers_choice, most_loved, rising_writer, top_writer,
--    or popular_writer (defined in the UI registry only, no thresholds yet).

-- ---------------------------------------------------------------- notifications CHECK
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check
  check (type in (
    'new_chapter', 'report_received', 'report_update',
    'content_hidden', 'content_restored',
    'appeal_submitted', 'appeal_decision',
    'admin_message', 'story_featured'
  ));

-- ------------------------------------------------------ story_featured trigger
create or replace function public.notify_on_story_featured()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_username text;
  v_link text;
begin
  if old.featured_position is null
     and new.featured_position is not null
     and new.status in ('ongoing', 'complete')
  then
    select p.username into v_username
    from public.profiles p
    where p.id = new.author_id;

    v_link := case
      when v_username is not null and new.slug is not null
        then '/stories/' || v_username || '/' || new.slug
      else null
    end;

    insert into public.notifications (user_id, type, data, link)
    values (
      new.author_id,
      'story_featured',
      jsonb_build_object(
        'storyId', new.id::text,
        'storyTitle', new.title,
        'storySlug', new.slug
      ),
      v_link
    );
  end if;
  return new;
end;
$$;

drop trigger if exists stories_featured_notify on public.stories;
create trigger stories_featured_notify
  after update on public.stories
  for each row execute function public.notify_on_story_featured();

-- ----------------------------------------------------------- get_user_badges RPC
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
  )
  select
    p.id as user_id,
    array_remove(array[
      case when p.username = 'golponeer' then 'founder' end,
      case when p.role = 'admin' then 'admin' end,
      case when exists (
        select 1 from public.stories s
        where s.author_id = p.id
          and s.featured_position is not null
          and public.story_is_public(s)
      ) then 'featured_writer' end,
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
      case when exists (
        select 1 from public.stories s
        where s.author_id = p.id
          and s.origin_type = 'translation'
          and public.story_is_public(s)
      ) then 'translator' end,
      case when (
        select count(*) from public.keepsakes_public() kp
        where kp.keeper_id = p.id
      ) >= 5 then 'keepsake_maker' end,
      case when (
        select count(distinct c.story_id)
        from public.comments cm
        join public.chapters c on c.id = cm.chapter_id
        join public.stories s on s.id = c.story_id
        where cm.author_id = p.id
          and cm.status = 'visible'
          and c.status = 'published'
          and public.story_is_public(s)
          and s.author_id <> p.id
      ) >= 10 then 'encourager' end,
      case when exists (
        select 1 from public.stories s
        where s.author_id = p.id
          and public.story_is_public(s)
      ) then 'first_story' end
    ]::text[], null) as badges
  from req r
  join public.profiles p on p.id = r.id;
$$;

grant execute on function public.get_user_badges(uuid[]) to anon, authenticated;

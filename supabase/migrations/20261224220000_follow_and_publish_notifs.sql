-- GolpoNeer Pack B2: follow notifications + authoritative new-chapter & new-story triggers.
--
-- DO NOT apply to production automatically; review and run manually after
-- deploying the matching client build. Fully idempotent / safe to run once.
--
-- Existing constraints & RLS kept intact (verified, not weakened):
-- - public.follows: PK (follower_id, author_id), check (follower_id <> author_id),
--   RLS follows_public_read (select using true), follows_owner_write (auth.uid() = follower_id).
-- - public.reading_progress: PK (user_id, story_id),
--   RLS reading_progress_owner_all (auth.uid() = user_id).
-- - public.notifications: recipient-only read (auth.uid() = user_id) and
--   admin_message sender_read untouched.
--
-- Changes:
-- 1. Widen public.notifications notifications_type_check to allow 'new_follower'
--    and 'new_story' alongside all existing types.
-- 2. Add index notifications_user_type_idx on (user_id, type) for dedupe checks.
-- 3. Trigger public.follows_notify_on_insert() (AFTER INSERT on public.follows):
--    notifies the followed author once per (author, follower) pair; unfollow/refollow
--    never sends a duplicate notification; never self-notifies.
-- 4. Trigger public.chapters_notify_followers() (AFTER INSERT OR UPDATE OF status
--    on public.chapters): notifies followers once per (follower, chapter) when a
--    chapter first becomes published on a public story (ongoing/complete).
--    Edits, reorders, drafts, unpublish/republish, and hide/restore never re-notify.
--    Respects notification_prefs.new_chapter opt-out; never self-notifies.
-- 5. Trigger public.stories_notify_followers() (AFTER INSERT OR UPDATE OF status
--    on public.stories): notifies followers once per (follower, story) when a story
--    first becomes public (ongoing/complete). Edits, ongoing<->complete, and
--    hide/restore never re-notify. Respects notification_prefs.new_chapter opt-out;
--    never self-notifies.

-- ---------------------------------------------------------------- 1. notifications CHECK
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check
  check (type in (
    'new_chapter', 'report_received', 'report_update',
    'content_hidden', 'content_restored',
    'appeal_submitted', 'appeal_decision',
    'admin_message', 'story_featured',
    'comment_new', 'comment_reply', 'comment_loved',
    'new_follower', 'new_story'
  ));

create index if not exists notifications_user_type_idx
  on public.notifications (user_id, type);

-- ---------------------------------------------------------------- 2. new_follower trigger
create or replace function public.follows_notify_on_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_follower record;
  v_link text;
begin
  if new.follower_id = new.author_id then
    return new;
  end if;

  -- Permanent per-(author, follower) deduplication: unfollow/refollow never spams.
  if exists (
    select 1 from public.notifications n
    where n.user_id = new.author_id
      and n.type = 'new_follower'
      and n.data ->> 'followerId' = new.follower_id::text
  ) then
    return new;
  end if;

  select p.username, coalesce(nullif(p.display_name, ''), p.username, '') as display_name
    into v_follower
  from public.profiles p
  where p.id = new.follower_id;

  v_link := case
    when v_follower.username is not null and v_follower.username <> ''
      then '/authors/' || v_follower.username
    else null
  end;

  insert into public.notifications (user_id, type, data, link)
  values (
    new.author_id,
    'new_follower',
    jsonb_build_object(
      'followerId', new.follower_id::text,
      'followerName', coalesce(v_follower.display_name, ''),
      'followerUsername', coalesce(v_follower.username, '')
    ),
    v_link
  );

  return new;
end;
$$;

drop trigger if exists follows_notify_on_insert on public.follows;
create trigger follows_notify_on_insert
  after insert on public.follows
  for each row execute function public.follows_notify_on_insert();

-- ---------------------------------------------------------------- 3. new_chapter trigger
create or replace function public.chapters_notify_followers()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_story record;
  v_author record;
  v_link text;
begin
  if new.status <> 'published' then
    return new;
  end if;
  if TG_OP = 'UPDATE' then
    if old.status is not distinct from 'published' then
      return new;
    end if;
    -- First publish only: unpublish/republish and hide/restore never re-notify.
    if old.published_at is not null then
      return new;
    end if;
  end if;

  select s.id, s.slug, s.title, s.author_id, s.status
    into v_story
  from public.stories s
  where s.id = new.story_id;

  if not found or v_story.status not in ('ongoing', 'complete') then
    return new;
  end if;

  select p.username, coalesce(nullif(p.display_name, ''), p.username, '') as display_name
    into v_author
  from public.profiles p
  where p.id = v_story.author_id;

  v_link := case
    when v_author.username is not null and v_story.slug is not null and new.slug is not null
      then '/stories/' || v_author.username || '/' || v_story.slug || '/' || new.slug
    else null
  end;

  insert into public.notifications (user_id, type, data, link)
  select
    f.follower_id,
    'new_chapter',
    jsonb_build_object(
      'authorName', coalesce(v_author.display_name, ''),
      'authorUsername', coalesce(v_author.username, ''),
      'storyId', v_story.id::text,
      'storyTitle', coalesce(v_story.title, ''),
      'storySlug', coalesce(v_story.slug, ''),
      'chapterId', new.id::text,
      'chapterTitle', coalesce(new.title, ''),
      'chapterSlug', coalesce(new.slug, '')
    ),
    v_link
  from public.follows f
  left join public.notification_prefs np on np.user_id = f.follower_id
  where f.author_id = v_story.author_id
    and f.follower_id <> v_story.author_id
    and coalesce(np.prefs ->> 'new_chapter', 'true') <> 'false'
    and not exists (
      select 1 from public.notifications n
      where n.user_id = f.follower_id
        and n.type = 'new_chapter'
        and n.data ->> 'chapterId' = new.id::text
    );

  return new;
end;
$$;

drop trigger if exists chapters_notify_followers on public.chapters;
create trigger chapters_notify_followers
  after insert or update of status on public.chapters
  for each row execute function public.chapters_notify_followers();

-- ---------------------------------------------------------------- 4. new_story trigger
create or replace function public.stories_notify_followers()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_author record;
  v_link text;
begin
  if new.status not in ('ongoing', 'complete') then
    return new;
  end if;
  if TG_OP = 'UPDATE' then
    if old.status in ('ongoing', 'complete') then
      return new;
    end if;
    -- First publish only: hide/restore or re-publish never re-notifies.
    if old.published_at is not null then
      return new;
    end if;
  end if;

  select p.username, coalesce(nullif(p.display_name, ''), p.username, '') as display_name
    into v_author
  from public.profiles p
  where p.id = new.author_id;

  v_link := case
    when v_author.username is not null and new.slug is not null
      then '/stories/' || v_author.username || '/' || new.slug
    else null
  end;

  insert into public.notifications (user_id, type, data, link)
  select
    f.follower_id,
    'new_story',
    jsonb_build_object(
      'authorName', coalesce(v_author.display_name, ''),
      'authorUsername', coalesce(v_author.username, ''),
      'storyId', new.id::text,
      'storyTitle', coalesce(new.title, ''),
      'storySlug', coalesce(new.slug, '')
    ),
    v_link
  from public.follows f
  left join public.notification_prefs np on np.user_id = f.follower_id
  where f.author_id = new.author_id
    and f.follower_id <> new.author_id
    and coalesce(np.prefs ->> 'new_chapter', 'true') <> 'false'
    and not exists (
      select 1 from public.notifications n
      where n.user_id = f.follower_id
        and n.type = 'new_story'
        and n.data ->> 'storyId' = new.id::text
    );

  return new;
end;
$$;

drop trigger if exists stories_notify_followers on public.stories;
create trigger stories_notify_followers
  after insert or update of status on public.stories
  for each row execute function public.stories_notify_followers();

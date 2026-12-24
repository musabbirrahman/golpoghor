-- GolpoNeer Pack B1: comments upgrade.
--
-- DO NOT apply to production automatically; review and run manually after
-- deploying the matching client build. Fully idempotent / safe to run once.
--
-- Changes:
-- 1. Reuse public.comments for story-page comments:
--    - add story_id (NOT NULL, backfilled from chapters.story_id)
--    - make chapter_id nullable (NULL = story-page comment; NOT NULL = chapter comment)
--    - add parent_id (nullable FK to comments(id) ON DELETE CASCADE) for 1-level replies
--    - add author_loved (boolean default false) and author_loved_at (timestamptz)
--    - add partial indexes for story-page comments and reply lookup
-- 2. New table public.comment_likes (comment_id, user_id PK) with RLS:
--    - anyone reads counts; signed-in users insert/delete only their own likes
--    - users may like their own comments (consistent with story likes)
-- 3. Updated comments RLS policies (no self-referencing SELECT in comments_public_read,
--    avoiding Postgres 42P17 recursion).
-- 4. BEFORE INSERT trigger public.comments_validate_insert() (SECURITY DEFINER):
--    - populates/verifies story_id against chapter_id
--    - enforces 1-level replies only (parent must be visible, top-level, same story+chapter)
--    - forces author_loved = false, author_loved_at = null on insert
-- 5. Replaces public.comments_moderator_columns() with SECURITY INVOKER fail-closed
--    trigger public.comments_guard_columns():
--    - comment owner may only change body, edited_at, updated_at
--    - moderator may only change status, updated_at
--    - author_loved / author_loved_at may only be changed via toggle_comment_author_love()
-- 6. RPC public.toggle_comment_author_love(p_comment_id uuid) returns boolean
--    (SECURITY DEFINER): strictly story author only (not non-author admins/moderators).
-- 7. Widens public.notifications notifications_type_check to allow
--    'comment_new', 'comment_reply', 'comment_loved'. Existing RLS untouched.
--    Adds AFTER INSERT trigger public.comments_notify_on_insert() and
--    AFTER UPDATE trigger public.comments_notify_on_love() (no self-notify,
--    no duplicate on edit/re-love, links carry #comment-<id>).
-- 8. Updates public.get_user_badges() so encourager counts visible comments on
--    both chapter pages and story pages of other writers' public stories.

-- ---------------------------------------------------------------- 1. comments schema
alter table public.comments
  add column if not exists story_id uuid references public.stories(id) on delete cascade;

update public.comments cm
set story_id = c.story_id
from public.chapters c
where cm.chapter_id = c.id
  and cm.story_id is null;

do $$
begin
  if exists (select 1 from public.comments where story_id is null) then
    raise exception 'Cannot set comments.story_id NOT NULL: orphan comments found without story_id.';
  end if;
end $$;

alter table public.comments alter column story_id set not null;
alter table public.comments alter column chapter_id drop not null;

alter table public.comments
  add column if not exists parent_id uuid references public.comments(id) on delete cascade;

alter table public.comments
  add column if not exists author_loved boolean not null default false;

alter table public.comments
  add column if not exists author_loved_at timestamptz;

create index if not exists comments_story_top_idx
  on public.comments (story_id, created_at)
  where chapter_id is null;

create index if not exists comments_parent_idx
  on public.comments (parent_id, created_at)
  where parent_id is not null;

-- ---------------------------------------------------------------- 2. comment_likes
create table if not exists public.comment_likes (
  comment_id uuid not null references public.comments(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (comment_id, user_id)
);

create index if not exists comment_likes_user_idx
  on public.comment_likes (user_id);

alter table public.comment_likes enable row level security;

drop policy if exists comment_likes_public_read on public.comment_likes;
create policy comment_likes_public_read on public.comment_likes
  for select using (true);

drop policy if exists comment_likes_owner_insert on public.comment_likes;
create policy comment_likes_owner_insert on public.comment_likes
  for insert with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.comments cm
      where cm.id = comment_likes.comment_id
        and cm.status = 'visible'
    )
  );

drop policy if exists comment_likes_owner_delete on public.comment_likes;
create policy comment_likes_owner_delete on public.comment_likes
  for delete using (auth.uid() = user_id);

-- ---------------------------------------------------------------- 3. comments RLS
-- No self-referencing SELECT inside comments_public_read (prevents 42P17 recursion);
-- UI suppresses replies whose parent is hidden/removed by moderation.
drop policy if exists comments_public_read on public.comments;
create policy comments_public_read on public.comments
  for select using (
    comments.status = 'visible'
    and (
      (
        comments.chapter_id is not null
        and exists (
          select 1
          from public.chapters c
          join public.stories s on s.id = c.story_id
          where c.id = comments.chapter_id
            and c.status = 'published'
            and public.story_is_public(s)
        )
      )
      or (
        comments.chapter_id is null
        and exists (
          select 1
          from public.stories s
          where s.id = comments.story_id
            and public.story_is_public(s)
        )
      )
    )
  );

drop policy if exists comments_author_insert on public.comments;
create policy comments_author_insert on public.comments
  for insert with check (
    auth.uid() = comments.author_id
    and comments.status = 'visible'
    and comments.author_loved = false
    and comments.author_loved_at is null
    and (
      (
        comments.chapter_id is not null
        and exists (
          select 1
          from public.chapters c
          join public.stories s on s.id = c.story_id
          where c.id = comments.chapter_id
            and c.story_id = comments.story_id
            and c.status = 'published'
            and public.story_is_public(s)
        )
      )
      or (
        comments.chapter_id is null
        and exists (
          select 1
          from public.stories s
          where s.id = comments.story_id
            and public.story_is_public(s)
        )
      )
    )
  );

-- ---------------------------------------------------------------- 4. insert validation trigger
create or replace function public.comments_validate_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_chapter_story_id uuid;
  v_parent record;
begin
  if new.chapter_id is not null then
    select c.story_id into v_chapter_story_id
    from public.chapters c
    where c.id = new.chapter_id and c.status = 'published';

    if v_chapter_story_id is null then
      raise exception 'Chapter not found or not published';
    end if;

    if new.story_id is null then
      new.story_id := v_chapter_story_id;
    elsif new.story_id <> v_chapter_story_id then
      raise exception 'Comment story_id does not match chapter';
    end if;
  else
    if new.story_id is null then
      raise exception 'Story comment requires story_id';
    end if;
  end if;

  if new.parent_id is not null then
    select cm.id, cm.story_id, cm.chapter_id, cm.parent_id, cm.status
      into v_parent
    from public.comments cm
    where cm.id = new.parent_id;

    if not found or v_parent.status <> 'visible' then
      raise exception 'Parent comment not found';
    end if;
    if v_parent.parent_id is not null then
      raise exception 'Replies cannot be nested';
    end if;
    if v_parent.story_id <> new.story_id
       or v_parent.chapter_id is distinct from new.chapter_id
    then
      raise exception 'Reply target mismatch';
    end if;
  end if;

  new.author_loved := false;
  new.author_loved_at := null;
  return new;
end;
$$;

drop trigger if exists comments_validate_insert on public.comments;
create trigger comments_validate_insert
  before insert on public.comments
  for each row execute function public.comments_validate_insert();

-- ---------------------------------------------------------------- 5. column guard (SECURITY INVOKER)
create or replace function public.comments_guard_columns()
returns trigger language plpgsql as $$
begin
  if current_setting('app.comment_love_bypass', true) = 'on' then
    return new;
  end if;
  if current_user in ('postgres', 'service_role') then
    return new;
  end if;

  if old.author_id = auth.uid()
     and not (public.is_moderator() and new.status is distinct from old.status)
  then
    if (to_jsonb(new) - 'body' - 'edited_at' - 'updated_at')
       = (to_jsonb(old) - 'body' - 'edited_at' - 'updated_at')
    then
      return new;
    end if;
    raise exception 'Comment authors may only edit the comment body.';
  end if;

  if public.is_moderator() then
    if (to_jsonb(new) - 'status' - 'updated_at')
       = (to_jsonb(old) - 'status' - 'updated_at')
    then
      return new;
    end if;
    raise exception 'Moderators may only change a comment''s status.';
  end if;

  raise exception 'Not authorized to update comment.';
end;
$$;

drop trigger if exists comments_moderator_columns on public.comments;
drop trigger if exists comments_guard_columns on public.comments;
create trigger comments_guard_columns
  before update on public.comments
  for each row execute function public.comments_guard_columns();

-- ---------------------------------------------------------------- 6. toggle_comment_author_love RPC
create or replace function public.toggle_comment_author_love(p_comment_id uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_status text;
  v_loved boolean;
  v_story_author_id uuid;
  v_next boolean;
begin
  if v_uid is null then
    raise exception 'SIGN_IN_REQUIRED: sign in to love comments.';
  end if;

  select cm.status, cm.author_loved, s.author_id
    into v_status, v_loved, v_story_author_id
  from public.comments cm
  join public.stories s on s.id = cm.story_id
  where cm.id = p_comment_id;

  if not found then
    raise exception 'COMMENT_NOT_FOUND: comment not found.';
  end if;
  if v_status <> 'visible' then
    raise exception 'COMMENT_NOT_VISIBLE: comment is not visible.';
  end if;
  if v_story_author_id is distinct from v_uid then
    raise exception 'NOT_AUTHOR: Only the story author can love comments.';
  end if;

  v_next := not coalesce(v_loved, false);
  perform set_config('app.comment_love_bypass', 'on', true);
  update public.comments
  set author_loved = v_next,
      author_loved_at = case when v_next then now() else null end,
      updated_at = now()
  where id = p_comment_id;

  return v_next;
end;
$$;

revoke all on function public.toggle_comment_author_love(uuid) from public;
grant execute on function public.toggle_comment_author_love(uuid) to authenticated;

-- ---------------------------------------------------------------- 7. comment notifications
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check
  check (type in (
    'new_chapter', 'report_received', 'report_update',
    'content_hidden', 'content_restored',
    'appeal_submitted', 'appeal_decision',
    'admin_message', 'story_featured',
    'comment_new', 'comment_reply', 'comment_loved'
  ));

create or replace function public.comments_notify_on_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_story record;
  v_chapter record;
  v_story_author_username text;
  v_actor_name text;
  v_parent_author_id uuid;
  v_link text;
  v_snippet text;
begin
  select s.id, s.title, s.slug, s.author_id into v_story
  from public.stories s
  where s.id = new.story_id;
  if not found then
    return new;
  end if;

  select p.username into v_story_author_username
  from public.profiles p
  where p.id = v_story.author_id;

  select coalesce(nullif(p.display_name, ''), p.username, '') into v_actor_name
  from public.profiles p
  where p.id = new.author_id;

  if new.chapter_id is not null then
    select c.title, c.slug into v_chapter
    from public.chapters c
    where c.id = new.chapter_id;
    v_link := case
      when v_story_author_username is not null and v_story.slug is not null and v_chapter.slug is not null
        then '/stories/' || v_story_author_username || '/' || v_story.slug || '/' || v_chapter.slug || '#comment-' || new.id::text
      else null
    end;
  else
    v_link := case
      when v_story_author_username is not null and v_story.slug is not null
        then '/stories/' || v_story_author_username || '/' || v_story.slug || '#comment-' || new.id::text
      else null
    end;
  end if;

  v_snippet := left(new.body, 140);

  if new.parent_id is null then
    if new.author_id is distinct from v_story.author_id then
      insert into public.notifications (user_id, type, data, link)
      values (
        v_story.author_id,
        'comment_new',
        jsonb_build_object(
          'storyTitle', v_story.title,
          'chapterTitle', case when new.chapter_id is not null then coalesce(v_chapter.title, '') else '' end,
          'actorName', coalesce(v_actor_name, ''),
          'snippet', v_snippet,
          'commentId', new.id::text
        ),
        v_link
      );
    end if;
  else
    select cm.author_id into v_parent_author_id
    from public.comments cm
    where cm.id = new.parent_id;

    if v_parent_author_id is not null and new.author_id is distinct from v_parent_author_id then
      insert into public.notifications (user_id, type, data, link)
      values (
        v_parent_author_id,
        'comment_reply',
        jsonb_build_object(
          'storyTitle', v_story.title,
          'chapterTitle', case when new.chapter_id is not null then coalesce(v_chapter.title, '') else '' end,
          'actorName', coalesce(v_actor_name, ''),
          'snippet', v_snippet,
          'commentId', new.id::text
        ),
        v_link
      );
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists comments_notify_on_insert on public.comments;
create trigger comments_notify_on_insert
  after insert on public.comments
  for each row execute function public.comments_notify_on_insert();

create or replace function public.comments_notify_on_love()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_story record;
  v_chapter record;
  v_story_author record;
  v_link text;
begin
  if not (old.author_loved = false and new.author_loved = true) then
    return new;
  end if;

  select s.id, s.title, s.slug, s.author_id into v_story
  from public.stories s
  where s.id = new.story_id;
  if not found then
    return new;
  end if;

  -- Never notify yourself for loving your own comment
  if new.author_id = v_story.author_id then
    return new;
  end if;

  -- Deduplicate: un-loving and re-loving the same comment never sends a second notification
  if exists (
    select 1 from public.notifications n
    where n.user_id = new.author_id
      and n.type = 'comment_loved'
      and n.data->>'commentId' = new.id::text
  ) then
    return new;
  end if;

  select p.username, coalesce(nullif(p.display_name, ''), p.username, '') as display_name
    into v_story_author
  from public.profiles p
  where p.id = v_story.author_id;

  if new.chapter_id is not null then
    select c.title, c.slug into v_chapter
    from public.chapters c
    where c.id = new.chapter_id;
    v_link := case
      when v_story_author.username is not null and v_story.slug is not null and v_chapter.slug is not null
        then '/stories/' || v_story_author.username || '/' || v_story.slug || '/' || v_chapter.slug || '#comment-' || new.id::text
      else null
    end;
  else
    v_link := case
      when v_story_author.username is not null and v_story.slug is not null
        then '/stories/' || v_story_author.username || '/' || v_story.slug || '#comment-' || new.id::text
      else null
    end;
  end if;

  insert into public.notifications (user_id, type, data, link)
  values (
    new.author_id,
    'comment_loved',
    jsonb_build_object(
      'storyTitle', v_story.title,
      'chapterTitle', case when new.chapter_id is not null then coalesce(v_chapter.title, '') else '' end,
      'actorName', coalesce(v_story_author.display_name, ''),
      'snippet', left(new.body, 140),
      'commentId', new.id::text
    ),
    v_link
  );

  return new;
end;
$$;

drop trigger if exists comments_notify_on_love on public.comments;
create trigger comments_notify_on_love
  after update of author_loved on public.comments
  for each row execute function public.comments_notify_on_love();

-- ---------------------------------------------------------------- 8. get_user_badges RPC (encourager includes story comments)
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
        select count(distinct cm.story_id)
        from public.comments cm
        join public.stories s on s.id = cm.story_id
        left join public.chapters c on c.id = cm.chapter_id
        where cm.author_id = p.id
          and cm.status = 'visible'
          and (cm.chapter_id is null or c.status = 'published')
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

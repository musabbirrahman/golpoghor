-- OWNER MANUAL MIGRATION — DO NOT AUTO-RUN
-- GolpoNeer: Fix SQLSTATE 55000 (record "v_chapter" is not assigned yet) in
-- public.comments_notify_on_insert() and public.comments_notify_on_love() (2027-01-02).
--
-- Root cause:
-- Both trigger functions declared `v_chapter record;` and only assigned it when
-- `new.chapter_id is not null`. On story-discussion comments/replies/loves
-- (`chapter_id is null`), PL/pgSQL binds `v_chapter.title` before evaluating the
-- SQL `CASE` expression, raising SQLSTATE 55000 and rolling back the write.
--
-- Fix:
-- Replace `v_chapter record;` with initialized scalar variables
-- `v_chapter_title text := '';` and `v_chapter_slug text := null;` in both
-- trigger functions. Tables, RLS policies, grants, and trigger bindings are
-- unchanged (`create or replace function` updates the existing triggers in place).

begin;

create or replace function public.comments_notify_on_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_story record;
  v_chapter_title text := '';
  v_chapter_slug  text := null;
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
    select c.title, c.slug into v_chapter_title, v_chapter_slug
    from public.chapters c
    where c.id = new.chapter_id;
    v_chapter_title := coalesce(v_chapter_title, '');
    v_link := case
      when v_story_author_username is not null and v_story.slug is not null and v_chapter_slug is not null
        then '/stories/' || v_story_author_username || '/' || v_story.slug || '/' || v_chapter_slug || '#comment-' || new.id::text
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
          'chapterTitle', v_chapter_title,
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
          'chapterTitle', v_chapter_title,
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

create or replace function public.comments_notify_on_love()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_story record;
  v_chapter_title text := '';
  v_chapter_slug  text := null;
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
    select c.title, c.slug into v_chapter_title, v_chapter_slug
    from public.chapters c
    where c.id = new.chapter_id;
    v_chapter_title := coalesce(v_chapter_title, '');
    v_link := case
      when v_story_author.username is not null and v_story.slug is not null and v_chapter_slug is not null
        then '/stories/' || v_story_author.username || '/' || v_story.slug || '/' || v_chapter_slug || '#comment-' || new.id::text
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
      'chapterTitle', v_chapter_title,
      'actorName', coalesce(v_story_author.display_name, ''),
      'snippet', left(new.body, 140),
      'commentId', new.id::text
    ),
    v_link
  );

  return new;
end;
$$;

commit;

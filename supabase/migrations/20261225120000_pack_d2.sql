-- GolpoNeer Pack D2: Anthology contests, writer encouragement notifications,
-- Start Here full-catalogue RPC, gentle reading streak RPC, and author comment hide.
--
-- DO NOT apply to production automatically; review and run manually after
-- deploying the matching client build. Fully idempotent / safe to run once.
--
-- Changes:
-- 1. Tables public.anthologies & public.anthology_submissions with RLS:
--    - public reads anthologies; moderators/admins create/update/delete.
--    - writers submit own public stories to open anthologies before deadline;
--      winners are publicly visible; own submissions visible to owner; all to mods.
--    - 70/30 net split is display-only UI copy (no payment processing/tables).
-- 2. Updates public.get_user_badges(uuid[]) to award 'anthology_winner' for any
--    writer with at least one winning submission on a public story.
-- 3. Widens public.notifications notifications_type_check to preserve all 15
--    existing types plus 'writer_milestone' and 'writer_weekly_digest'.
--    Adds deduped, self-excluding milestone triggers (views 100/500/1000,
--    first_like, first_comment, first_follower) and RPC
--    public.ensure_writer_weekly_digest() (deduped per ISO week, skips 0 activity).
-- 4. RPC public.get_start_here_story_ids() (full-catalogue, no newest-100 cap).
-- 5. RPC public.get_my_reading_days_this_week() (caller's own trailing 7 UTC days).
-- 6. Author comment moderation: updates public.comments_guard_columns() (remains
--    strictly SECURITY INVOKER) and adds public.author_hide_comment(uuid)
--    (SECURITY DEFINER, strictly story author only).

begin;

-- ---------------------------------------------------------------- 1. Anthologies
create table if not exists public.anthologies (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]+$' and length(slug) between 3 and 80),
  title_bn text not null check (length(btrim(title_bn)) > 0),
  title_en text not null check (length(btrim(title_en)) > 0),
  theme_bn text not null default '',
  theme_en text not null default '',
  prize_text_bn text not null default '',
  prize_text_en text not null default '',
  deadline timestamptz not null,
  status text not null default 'open' check (status in ('open', 'closed', 'announced')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.anthologies enable row level security;

drop policy if exists anthologies_public_read on public.anthologies;
create policy anthologies_public_read on public.anthologies
  for select using (true);

drop policy if exists anthologies_mod_insert on public.anthologies;
create policy anthologies_mod_insert on public.anthologies
  for insert with check (public.is_moderator());

drop policy if exists anthologies_mod_update on public.anthologies;
create policy anthologies_mod_update on public.anthologies
  for update using (public.is_moderator())
  with check (public.is_moderator());

drop policy if exists anthologies_mod_delete on public.anthologies;
create policy anthologies_mod_delete on public.anthologies
  for delete using (public.is_moderator());

create table if not exists public.anthology_submissions (
  id uuid primary key default gen_random_uuid(),
  anthology_id uuid not null references public.anthologies(id) on delete cascade,
  story_id uuid not null references public.stories(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  note text not null default '' check (length(note) <= 500),
  is_winner boolean not null default false,
  winner_rank int check (winner_rank is null or winner_rank between 1 and 50),
  picked_at timestamptz,
  created_at timestamptz not null default now(),
  unique (anthology_id, story_id)
);

create index if not exists anthology_submissions_anthology_idx
  on public.anthology_submissions (anthology_id, is_winner, winner_rank, created_at);

create index if not exists anthology_submissions_author_idx
  on public.anthology_submissions (author_id);

alter table public.anthology_submissions enable row level security;

drop policy if exists anthology_submissions_select on public.anthology_submissions;
create policy anthology_submissions_select on public.anthology_submissions
  for select using (
    is_winner = true
    or auth.uid() = author_id
    or public.is_moderator()
  );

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
    )
  );

drop policy if exists anthology_submissions_author_delete on public.anthology_submissions;
create policy anthology_submissions_author_delete on public.anthology_submissions
  for delete using (
    auth.uid() = author_id
    and is_winner = false
  );

drop policy if exists anthology_submissions_mod_update on public.anthology_submissions;
create policy anthology_submissions_mod_update on public.anthology_submissions
  for update using (public.is_moderator())
  with check (public.is_moderator());

-- ---------------------------------------------------------------- 2. get_user_badges (+ anthology_winner)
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

-- ---------------------------------------------------------------- 3. Writer encouragement notifications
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
    'writer_milestone', 'writer_weekly_digest'
  ));

-- 3a. View milestones: 100 / 500 / 1000
create or replace function public.stories_notify_view_milestones()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_threshold int;
  v_key text;
  v_username text;
  v_link text;
begin
  if not public.story_is_public(new) then
    return new;
  end if;
  if coalesce(new.view_count, 0) <= coalesce(old.view_count, 0) then
    return new;
  end if;

  select p.username into v_username
  from public.profiles p
  where p.id = new.author_id;

  v_link := case
    when v_username is not null and new.slug is not null
      then '/stories/' || v_username || '/' || new.slug
    else '/write'
  end;

  foreach v_threshold in array array[100, 500, 1000] loop
    if coalesce(old.view_count, 0) < v_threshold and new.view_count >= v_threshold then
      v_key := 'views_' || v_threshold::text;
      if not exists (
        select 1 from public.notifications n
        where n.user_id = new.author_id
          and n.type = 'writer_milestone'
          and n.data ->> 'milestone' = v_key
          and n.data ->> 'storyId' = new.id::text
      ) then
        insert into public.notifications (user_id, type, data, link)
        values (
          new.author_id,
          'writer_milestone',
          jsonb_build_object(
            'milestone', v_key,
            'storyId', new.id::text,
            'storyTitle', coalesce(new.title, ''),
            'count', v_threshold::text
          ),
          v_link
        );
      end if;
    end if;
  end loop;

  return new;
end;
$$;

drop trigger if exists stories_view_milestones_notify on public.stories;
create trigger stories_view_milestones_notify
  after update of view_count on public.stories
  for each row execute function public.stories_notify_view_milestones();

-- 3b. First like on a story
create or replace function public.likes_notify_first_like_milestone()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_story record;
  v_username text;
begin
  select s.id, s.author_id, s.title, s.slug
    into v_story
  from public.stories s
  where s.id = new.story_id and public.story_is_public(s);

  if not found or v_story.author_id = new.user_id then
    return new;
  end if;

  if exists (
    select 1 from public.notifications n
    where n.user_id = v_story.author_id
      and n.type = 'writer_milestone'
      and n.data ->> 'milestone' = 'first_like'
      and n.data ->> 'storyId' = v_story.id::text
  ) then
    return new;
  end if;

  select p.username into v_username from public.profiles p where p.id = v_story.author_id;

  insert into public.notifications (user_id, type, data, link)
  values (
    v_story.author_id,
    'writer_milestone',
    jsonb_build_object(
      'milestone', 'first_like',
      'storyId', v_story.id::text,
      'storyTitle', coalesce(v_story.title, '')
    ),
    case when v_username is not null and v_story.slug is not null
      then '/stories/' || v_username || '/' || v_story.slug
      else '/write'
    end
  );
  return new;
end;
$$;

drop trigger if exists likes_first_like_milestone_notify on public.likes;
create trigger likes_first_like_milestone_notify
  after insert on public.likes
  for each row execute function public.likes_notify_first_like_milestone();

-- 3c. First comment on a story
create or replace function public.comments_notify_first_comment_milestone()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_story record;
  v_username text;
begin
  if new.status <> 'visible' then
    return new;
  end if;

  select s.id, s.author_id, s.title, s.slug
    into v_story
  from public.stories s
  where s.id = new.story_id and public.story_is_public(s);

  if not found or v_story.author_id = new.author_id then
    return new;
  end if;

  if exists (
    select 1 from public.notifications n
    where n.user_id = v_story.author_id
      and n.type = 'writer_milestone'
      and n.data ->> 'milestone' = 'first_comment'
      and n.data ->> 'storyId' = v_story.id::text
  ) then
    return new;
  end if;

  select p.username into v_username from public.profiles p where p.id = v_story.author_id;

  insert into public.notifications (user_id, type, data, link)
  values (
    v_story.author_id,
    'writer_milestone',
    jsonb_build_object(
      'milestone', 'first_comment',
      'storyId', v_story.id::text,
      'storyTitle', coalesce(v_story.title, '')
    ),
    case when v_username is not null and v_story.slug is not null
      then '/stories/' || v_username || '/' || v_story.slug || '#comment-' || new.id::text
      else '/write'
    end
  );
  return new;
end;
$$;

drop trigger if exists comments_first_comment_milestone_notify on public.comments;
create trigger comments_first_comment_milestone_notify
  after insert on public.comments
  for each row execute function public.comments_notify_first_comment_milestone();

-- 3d. First follower for a writer
create or replace function public.follows_notify_first_follower_milestone()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_username text;
begin
  if new.follower_id = new.author_id then
    return new;
  end if;

  if exists (
    select 1 from public.notifications n
    where n.user_id = new.author_id
      and n.type = 'writer_milestone'
      and n.data ->> 'milestone' = 'first_follower'
  ) then
    return new;
  end if;

  select p.username into v_username from public.profiles p where p.id = new.author_id;

  insert into public.notifications (user_id, type, data, link)
  values (
    new.author_id,
    'writer_milestone',
    jsonb_build_object('milestone', 'first_follower'),
    case when v_username is not null then '/authors/' || v_username else '/write' end
  );
  return new;
end;
$$;

drop trigger if exists follows_first_follower_milestone_notify on public.follows;
create trigger follows_first_follower_milestone_notify
  after insert on public.follows
  for each row execute function public.follows_notify_first_follower_milestone();

-- 3e. Weekly digest RPC (deduped per ISO week; skips zero-activity writers)
create or replace function public.ensure_writer_weekly_digest()
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_week text := to_char(now() at time zone 'utc', 'IYYY-"W"IW');
  v_views bigint := 0;
  v_likes bigint := 0;
  v_comments bigint := 0;
  v_followers bigint := 0;
begin
  if v_uid is null then
    return false;
  end if;

  -- Must have at least one public story to receive a writer digest.
  if not exists (
    select 1 from public.stories s
    where s.author_id = v_uid and public.story_is_public(s)
  ) then
    return false;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('weekly-digest:' || v_uid::text || ':' || v_week, 0));

  if exists (
    select 1 from public.notifications n
    where n.user_id = v_uid
      and n.type = 'writer_weekly_digest'
      and n.data ->> 'week' = v_week
  ) then
    return false;
  end if;

  select count(*)::bigint into v_views
  from public.story_views sv
  join public.stories s on s.id = sv.story_id
  where s.author_id = v_uid
    and sv.viewed_on >= (now() at time zone 'utc')::date - 7;

  select count(*)::bigint into v_likes
  from public.likes l
  join public.stories s on s.id = l.story_id
  where s.author_id = v_uid
    and l.user_id <> v_uid
    and l.created_at >= now() - interval '7 days';

  select count(*)::bigint into v_comments
  from public.comments cm
  join public.stories s on s.id = cm.story_id
  where s.author_id = v_uid
    and cm.author_id <> v_uid
    and cm.status = 'visible'
    and cm.created_at >= now() - interval '7 days';

  select count(*)::bigint into v_followers
  from public.follows f
  where f.author_id = v_uid
    and f.follower_id <> v_uid
    and f.created_at >= now() - interval '7 days';

  if (v_views + v_likes + v_comments + v_followers) = 0 then
    return false;
  end if;

  insert into public.notifications (user_id, type, data, link)
  values (
    v_uid,
    'writer_weekly_digest',
    jsonb_build_object(
      'week', v_week,
      'views', v_views::text,
      'likes', v_likes::text,
      'comments', v_comments::text,
      'followers', v_followers::text
    ),
    '/write'
  );
  return true;
end;
$$;

revoke all on function public.ensure_writer_weekly_digest() from public;
grant execute on function public.ensure_writer_weekly_digest() to authenticated;

-- ---------------------------------------------------------------- 4. Start Here full-catalogue RPC
create or replace function public.get_start_here_story_ids()
returns table (story_id uuid)
language sql
stable
security definer
set search_path = public
as $$
  with wc as (
    select c.story_id, coalesce(sum(c.word_count), 0)::numeric as words
    from public.chapters c
    where c.status = 'published'
    group by c.story_id
  )
  select s.id as story_id
  from public.stories s
  join wc on wc.story_id = s.id
  where public.story_is_public(s)
    and s.status = 'complete'
    and s.cover_path is not null
    and wc.words > 0
    and greatest(1, round(wc.words / case when s.language = 'bn' then 180.0 else 220.0 end)) between 3 and 13
  order by s.created_at asc, s.id asc;
$$;

revoke all on function public.get_start_here_story_ids() from public;
grant execute on function public.get_start_here_story_ids() to anon, authenticated;

-- ---------------------------------------------------------------- 5. Gentle reading streak RPC
create or replace function public.get_my_reading_days_this_week()
returns table (read_day date)
language sql
stable
security definer
set search_path = public
as $$
  select distinct d.read_day
  from (
    select sv.viewed_on as read_day
    from public.story_views sv
    where sv.viewer_id = auth.uid()
      and sv.viewed_on >= (now() at time zone 'utc')::date - 6
    union
    select cv.viewed_on as read_day
    from public.chapter_views cv
    where cv.viewer_id = auth.uid()
      and cv.viewed_on >= (now() at time zone 'utc')::date - 6
    union
    select (rp.updated_at at time zone 'utc')::date as read_day
    from public.reading_progress rp
    where rp.user_id = auth.uid()
      and rp.updated_at >= now() - interval '7 days'
  ) d
  where auth.uid() is not null
    and d.read_day >= (now() at time zone 'utc')::date - 6
    and d.read_day <= (now() at time zone 'utc')::date
  order by d.read_day asc;
$$;

revoke all on function public.get_my_reading_days_this_week() from public;
grant execute on function public.get_my_reading_days_this_week() to authenticated;

-- ---------------------------------------------------------------- 6. Author comment hide
create or replace function public.comments_guard_columns()
returns trigger language plpgsql as $$
begin
  if current_setting('app.comment_love_bypass', true) = 'on'
     or current_setting('app.comment_author_hide_bypass', true) = 'on'
  then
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

create or replace function public.author_hide_comment(p_comment_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_status text;
  v_story_author_id uuid;
begin
  if v_uid is null then
    raise exception 'SIGN_IN_REQUIRED: sign in to hide comments.';
  end if;

  select cm.status, s.author_id
    into v_status, v_story_author_id
  from public.comments cm
  join public.stories s on s.id = cm.story_id
  where cm.id = p_comment_id;

  if not found then
    raise exception 'COMMENT_NOT_FOUND: comment not found.';
  end if;
  if v_story_author_id is distinct from v_uid then
    raise exception 'NOT_AUTHOR: Only the story author can hide comments on their story.';
  end if;
  if v_status <> 'visible' then
    return;
  end if;

  perform set_config('app.comment_author_hide_bypass', 'on', true);
  update public.comments
  set status = 'hidden',
      updated_at = now()
  where id = p_comment_id;
end;
$$;

revoke all on function public.author_hide_comment(uuid) from public;
grant execute on function public.author_hide_comment(uuid) to authenticated;

commit;

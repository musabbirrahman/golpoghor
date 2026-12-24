-- GolpoNeer: track sender_id on admin_message notifications so senders can
-- reopen their own sent messages without weakening existing inbox RLS.
--
-- DO NOT apply to production automatically; review and run manually after
-- deploying the matching client build.
--
-- Base: 20261024180000_admin_message.sql verbatim, with only:
-- 1. nullable notifications.sender_id -> profiles(id) on delete set null
-- 2. partial index notifications_sender_idx for sender sent-view queries
-- 3. notify_user() writes v_caller into sender_id when p_type = 'admin_message'
-- 4. notifications_sender_read SELECT policy scoped strictly to
--    type = 'admin_message' and sender_id is not null and auth.uid() = sender_id
--
-- Privacy:
-- - Recipient keeps reading only rows where auth.uid() = user_id (unchanged).
-- - Sender reads only admin_message rows where auth.uid() = sender_id.
-- - Third user reads neither.

alter table public.notifications
  add column if not exists sender_id uuid references public.profiles (id) on delete set null;

create index if not exists notifications_sender_idx
  on public.notifications (sender_id, created_at desc)
  where type = 'admin_message' and sender_id is not null;

create or replace function public.notify_user(
  p_user_id uuid,
  p_type text,
  p_data jsonb,
  p_link text
)
returns void language plpgsql security definer as $$
declare
  v_caller uuid := auth.uid();
  v_role text;
begin
  if v_caller is null then
    raise exception 'Sign in required.';
  end if;
  if p_type not in (
    'new_chapter', 'report_received', 'report_update',
    'content_hidden', 'content_restored',
    'appeal_submitted', 'appeal_decision', 'admin_message'
  ) then
    raise exception 'Unknown notification type.';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'Unknown notification recipient.';
  end if;

  -- Links must stay inside the app (the inbox renders them as-is).
  if p_link is not null and (p_link not like '/%' or p_link like '//%') then
    raise exception 'Notification links must be internal.';
  end if;

  if p_type = 'new_chapter' then
    -- Only the story's author may announce a new chapter, and the chapter
    -- must really be theirs and published.
    if not exists (
      select 1 from public.stories s
        join public.chapters c on c.story_id = s.id
      where s.id = (p_data ->> 'storyId')::uuid
        and s.author_id = v_caller
        and c.slug = p_data ->> 'chapterSlug'
        and c.status = 'published'
    ) then
      raise exception 'Not authorized to announce this chapter.';
    end if;
    -- ... and only to readers who actually follow the author.
    if not exists (
      select 1 from public.follows
      where follower_id = p_user_id and author_id = v_caller
    ) then
      raise exception 'New-chapter alerts may only go to followers.';
    end if;

  elsif p_type in ('report_received', 'appeal_submitted') then
    -- Filed by a reader/writer, delivered to moderators. The recipient must
    -- be a moderator, and the caller must have filed something recently
    -- (stops forged alert spam).
    if not exists (
      select 1 from public.profiles where id = p_user_id and role in ('moderator', 'admin')
    ) then
      raise exception 'Alerts may only target moderators.';
    end if;
    if p_type = 'report_received'
      and not exists (
        select 1 from public.reports
        where reporter_id = v_caller and created_at > now() - interval '10 minutes'
      ) then
      raise exception 'No recent report from this caller.';
    end if;
    if p_type = 'appeal_submitted'
      and not exists (
        select 1 from public.appeals
        where author_id = v_caller and created_at > now() - interval '10 minutes'
      ) then
      raise exception 'No recent appeal from this caller.';
    end if;

  elsif p_type in ('report_update', 'content_hidden', 'content_restored', 'appeal_decision') then
    -- Moderation outcomes may only be announced by moderators.
    select role into v_role from public.profiles where id = v_caller;
    if v_role not in ('moderator', 'admin') then
      raise exception 'Only moderators may send this notification.';
    end if;

  elsif p_type = 'admin_message' then
    -- Founder/admin message to one user (see header for the design).
    -- Fail closed: a caller with no profiles row leaves v_role NULL, and
    -- NULL NOT IN (...) is falsy, so coalesce to '' to force the raise.
    select role into v_role from public.profiles where id = v_caller;
    if coalesce(v_role, '') not in ('moderator', 'admin') then
      raise exception 'Only moderators may send this notification.';
    end if;
    if coalesce(char_length(btrim(p_data ->> 'title')), 0) < 1
      or char_length(p_data ->> 'title') > 200 then
      raise exception 'Message title must be 1-200 characters.';
    end if;
    if coalesce(char_length(btrim(p_data ->> 'body')), 0) < 1
      or char_length(p_data ->> 'body') > 2000 then
      raise exception 'Message body must be 1-2000 characters.';
    end if;
  end if;

  -- Respect the recipient's notification preferences. Runs after every
  -- authorization check, so an opted-out recipient who was never entitled
  -- to the alert still gets the authorization error path's behavior.
  if exists (
    select 1
    from public.notification_prefs np
    where np.user_id = p_user_id
      and (np.prefs ->> case p_type
              when 'new_chapter'      then 'new_chapter'
              when 'report_update'    then 'report_updates'
              when 'content_hidden'   then 'moderation_updates'
              when 'content_restored' then 'moderation_updates'
              when 'appeal_decision'  then 'moderation_updates'
              when 'report_received'  then 'moderator_alerts'
              when 'appeal_submitted' then 'moderator_alerts'
            end) = 'false'
  ) then
    return;
  end if;

  -- R2-9 cooldown: same recipient + type + subject within 1 hour ->
  -- silent skip. Exempt for admin_message (see 20261024180000).
  if p_type <> 'admin_message' and exists (
    select 1
    from public.notifications n
    where n.user_id = p_user_id
      and n.type = p_type
      and n.created_at > now() - interval '1 hour'
      and coalesce(n.data ->> 'storyId',
              nullif(concat_ws(':', n.data ->> 'targetType', n.data ->> 'targetLabel'), ''),
              n.data ->> 'targetLabel', '') =
          coalesce(p_data ->> 'storyId',
              nullif(concat_ws(':', p_data ->> 'targetType', p_data ->> 'targetLabel'), ''),
              p_data ->> 'targetLabel', '')
  ) then
    return;
  end if;

  insert into public.notifications (user_id, sender_id, type, data, link)
    values (
      p_user_id,
      case when p_type = 'admin_message' then v_caller else null end,
      p_type,
      coalesce(p_data, '{}'),
      p_link
    );
end $$;

create index if not exists notifications_cooldown_idx
  on public.notifications (user_id, type, created_at desc);

grant execute on function public.notify_user(uuid, text, jsonb, text) to authenticated;
alter function public.notify_user(uuid, text, jsonb, text) set search_path = public;

drop policy if exists notifications_sender_read on public.notifications;
create policy notifications_sender_read on public.notifications
  for select using (
    type = 'admin_message'
    and sender_id is not null
    and auth.uid() = sender_id
  );

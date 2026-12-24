-- GolpoNeer Pack C2: keepsake background style, 4 new art templates, and keepsake likes.
--
-- DO NOT apply to production automatically; review and run manually after
-- deploying the matching client build. Fully idempotent / safe to run once.
--
-- Changes:
-- 1. Widen public.keepsakes.template CHECK constraint to allow 4 new procedural
--    art templates alongside the 6 existing ones (10 total):
--      existing: classic-paper, midnight, quiet-garden, old-letters, modern-ink, neer
--      new:      ink-wash, botanical-deep, maroon-atelier, starlit-night
-- 2. Add public.keepsakes.bg_style text not null default 'cover'
--    check (bg_style in ('cover', 'template')).
--    Existing keepsakes default to 'cover' (preserving Pack C1 appearance).
-- 3. Update public.keepsakes_guard_columns() (strictly SECURITY INVOKER, matching
--    20261030170000_maker_keepsakes_guard_fix.sql) to allow updating 'bg_style'.
-- 4. Update public.keepsakes_public() inside a transaction to return the existing
--    18 columns plus bg_style (19th column). Visibility/eligibility WHERE untouched.
-- 5. Helper public.keepsake_is_public(uuid) delegating directly to keepsakes_public(),
--    so private/restricted/draft-source/withdrawn keepsakes are never readable or
--    likeable via public.keepsake_likes (zero existence leak).
-- 6. New table public.keepsake_likes (keepsake_id, user_id PK) with RLS:
--    - select: public only when keepsake_is_public(keepsake_id)
--    - insert: auth.uid() = user_id AND keepsake_is_public(keepsake_id) (own likes allowed)
--    - delete: auth.uid() = user_id
-- 7. Widen public.notifications notifications_type_check to allow 'keepsake_liked'
--    and add AFTER INSERT trigger public.keepsake_likes_notify_keeper() (SECURITY DEFINER):
--    permanent per-(keepsake, liker) dedupe, no self-notification, links to /k/<slug>.
--    Existing notifications RLS untouched.

begin;

-- ---------------------------------------------------------------- 1. widen template CHECK
do $$
declare
  c text;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.keepsakes'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%template%'
  loop
    execute 'alter table public.keepsakes drop constraint ' || quote_ident(c);
  end loop;
end $$;

alter table public.keepsakes
  add constraint keepsakes_template_check
  check (template in (
    'classic-paper', 'midnight', 'quiet-garden',
    'old-letters', 'modern-ink', 'neer',
    'ink-wash', 'botanical-deep', 'maroon-atelier', 'starlit-night'
  ));

-- ---------------------------------------------------------------- 2. bg_style column
alter table public.keepsakes
  add column if not exists bg_style text not null default 'cover';

alter table public.keepsakes drop constraint if exists keepsakes_bg_style_check;
alter table public.keepsakes
  add constraint keepsakes_bg_style_check
  check (bg_style in ('cover', 'template'));

-- ---------------------------------------------------------------- 3. keepsakes_guard_columns (SECURITY INVOKER)
create or replace function public.keepsakes_guard_columns()
returns trigger language plpgsql as $$
begin
  if current_setting('app.keepsake_guard_bypass', true) = 'on' then
    return new;
  end if;
  if current_user in ('postgres', 'service_role') then
    return new;
  end if;
  if TG_OP = 'INSERT' then
    new.visibility := 'private';
    new.status := 'active';
    new.slug := null;
    new.published_at := null;
    new.eligibility_basis := null;
    if new.story_id is null then
      return new;
    end if;
    select s.title, p.display_name, s.original_author, s.original_title,
           s.translator_name, s.adapter_name, s.edition_source
      into new.source_title, new.source_author_name, new.source_original_author,
           new.source_original_title, new.source_translator_name,
           new.source_adapter_name, new.source_edition
      from public.stories s
      join public.profiles p on p.id = s.author_id
      where s.id = new.story_id;
    if not found then
      raise exception 'KEEPSAKE_SOURCE_NOT_FOUND: the source story does not exist.';
    end if;
    return new;
  end if;
  if (to_jsonb(new) - 'excerpt' - 'template' - 'bg_style' - 'echo' - 'echo_public' - 'updated_at')
     is distinct from
     (to_jsonb(old) - 'excerpt' - 'template' - 'bg_style' - 'echo' - 'echo_public' - 'updated_at')
  then
    raise exception 'KEEPSAKE_READONLY: visibility, status, slug, eligibility and attribution may only change through publish_keepsake, unpublish_keepsake or moderate_keepsake.';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------- 4. keepsakes_public (+ bg_style)
drop function if exists public.keepsakes_public();
create function public.keepsakes_public()
returns table (
  id uuid,
  slug text,
  excerpt text,
  template text,
  echo text,
  source_title text,
  source_author_name text,
  source_original_author text,
  source_original_title text,
  source_translator_name text,
  source_adapter_name text,
  source_edition text,
  source_slug text,
  source_author_username text,
  keeper_name text,
  published_at timestamptz,
  created_at timestamptz,
  keeper_id uuid,
  bg_style text
)
language sql stable security definer set search_path = public as $$
  select k.id, k.slug, k.excerpt, k.template,
    case when k.echo_public then k.echo else null end,
    k.source_title, k.source_author_name, k.source_original_author,
    k.source_original_title, k.source_translator_name, k.source_adapter_name,
    k.source_edition, s.slug, p.username, o.display_name, k.published_at, k.created_at,
    k.owner_id, k.bg_style
  from public.keepsakes k
  join public.stories s on s.id = k.story_id
  join public.profiles p on p.id = s.author_id
  join public.profiles o on o.id = k.owner_id
  where k.visibility = 'public'
    and k.status = 'active'
    and public.story_is_public(s)
    and (
      (k.owner_id = s.author_id and coalesce(s.origin_type, 'original') = 'original')
      or s.pd_verified
      or (coalesce(s.origin_type, 'original') = 'original' and k.eligibility_basis = 'licence')
    );
$$;

-- ---------------------------------------------------------------- 5. keepsake_is_public helper
create or replace function public.keepsake_is_public(p_keepsake_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.keepsakes_public() kp
    where kp.id = p_keepsake_id
  );
$$;

grant execute on function public.keepsake_is_public(uuid) to anon, authenticated;

-- ---------------------------------------------------------------- 6. keepsake_likes table + RLS
create table if not exists public.keepsake_likes (
  keepsake_id uuid not null references public.keepsakes(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (keepsake_id, user_id)
);

create index if not exists keepsake_likes_user_idx
  on public.keepsake_likes (user_id);

alter table public.keepsake_likes enable row level security;

drop policy if exists keepsake_likes_public_read on public.keepsake_likes;
create policy keepsake_likes_public_read on public.keepsake_likes
  for select using (public.keepsake_is_public(keepsake_id));

drop policy if exists keepsake_likes_owner_insert on public.keepsake_likes;
create policy keepsake_likes_owner_insert on public.keepsake_likes
  for insert with check (
    auth.uid() = user_id
    and public.keepsake_is_public(keepsake_id)
  );

drop policy if exists keepsake_likes_owner_delete on public.keepsake_likes;
create policy keepsake_likes_owner_delete on public.keepsake_likes
  for delete using (auth.uid() = user_id);

-- ---------------------------------------------------------------- 7. keepsake_liked notification
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check
  check (type in (
    'new_chapter', 'report_received', 'report_update',
    'content_hidden', 'content_restored',
    'appeal_submitted', 'appeal_decision',
    'admin_message', 'story_featured',
    'comment_new', 'comment_reply', 'comment_loved',
    'new_follower', 'new_story',
    'keepsake_liked'
  ));

create or replace function public.keepsake_likes_notify_keeper()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_k record;
  v_actor_name text;
begin
  if not public.keepsake_is_public(new.keepsake_id) then
    return new;
  end if;

  select k.owner_id, k.slug, k.excerpt, k.source_title
    into v_k
  from public.keepsakes k
  where k.id = new.keepsake_id;

  if not found or v_k.owner_id = new.user_id then
    return new;
  end if;

  -- Permanent per-(keepsake, liker) deduplication: unlike/relike never spams.
  if exists (
    select 1 from public.notifications n
    where n.user_id = v_k.owner_id
      and n.type = 'keepsake_liked'
      and n.data ->> 'keepsakeId' = new.keepsake_id::text
      and n.data ->> 'actorId' = new.user_id::text
  ) then
    return new;
  end if;

  select coalesce(nullif(p.display_name, ''), p.username, '') into v_actor_name
  from public.profiles p
  where p.id = new.user_id;

  insert into public.notifications (user_id, type, data, link)
  values (
    v_k.owner_id,
    'keepsake_liked',
    jsonb_build_object(
      'keepsakeId', new.keepsake_id::text,
      'actorId', new.user_id::text,
      'actorName', coalesce(v_actor_name, ''),
      'storyTitle', coalesce(v_k.source_title, ''),
      'snippet', left(v_k.excerpt, 100)
    ),
    case when v_k.slug is not null then '/k/' || v_k.slug else null end
  );

  return new;
end;
$$;

drop trigger if exists keepsake_likes_notify_keeper on public.keepsake_likes;
create trigger keepsake_likes_notify_keeper
  after insert on public.keepsake_likes
  for each row execute function public.keepsake_likes_notify_keeper();

commit;

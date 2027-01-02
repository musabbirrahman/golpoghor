-- GolpoNeer auth pack: Google OAuth profile trigger hardening (2027-01-02)
-- DO NOT apply to production automatically; review and run manually in Supabase SQL Editor.
--
-- Changes:
-- 1. Replaces public.handle_new_user() so new Google OAuth (and email) signups
--    always get a safe, unique, format-valid username derived from the email
--    prefix (or full_name / name metadata when email prefix is empty),
--    deduplicated against both public.profiles and active public.username_redirects.
-- 2. Reads display name from display_name / full_name / name / given_name+family_name.
-- 3. Avoids reader_ fallback usernames (uses user_<hex> / u_<hex> as last resort).
-- 4. Guarded to be idempotent when a profile row already exists for new.id.
-- 5. Keeps @golponeer follow strictly opt-in via raw_user_meta_data->>'follow_official' = 'true'
--    (never silent for Google OAuth signups; UI shows an explicit opt-in prompt).

begin;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_meta         jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_id_hex       text  := coalesce(nullif(regexp_replace(lower(new.id::text), '[^a-f0-9]', '', 'g'), ''), '00000000');
  v_explicit     text;
  v_source       text;
  v_base         text;
  v_trimmed_base text;
  v_candidate    text;
  v_chosen       text;
  v_display      text;
  v_suffix       int;
begin
  -- Idempotency: never duplicate or overwrite an existing profile row.
  if exists (select 1 from public.profiles where id = new.id) then
    return new;
  end if;

  v_explicit := lower(trim(coalesce(v_meta->>'username', '')));
  if v_explicit ~ '^[a-z0-9_]{3,30}$' and left(v_explicit, 7) <> 'reader_' then
    v_base := v_explicit;
  else
    -- Prefer email local part (before '+'), normalizing separators to underscores.
    if new.email is not null and position('@' in new.email) > 1 then
      v_source := split_part(split_part(lower(trim(new.email)), '@', 1), '+', 1);
      v_source := regexp_replace(v_source, '[.\-\s]+', '_', 'g');
      v_source := regexp_replace(v_source, '[^a-z0-9_]', '', 'g');
      v_source := regexp_replace(v_source, '_+', '_', 'g');
      v_source := trim(both '_' from v_source);
    end if;

    -- Fall back to Google full_name / name if email prefix yielded nothing usable.
    if coalesce(v_source, '') = '' then
      v_source := coalesce(nullif(trim(v_meta->>'full_name'), ''), nullif(trim(v_meta->>'name'), ''));
      if v_source is not null then
        v_source := regexp_replace(lower(v_source), '[.\-\s]+', '_', 'g');
        v_source := regexp_replace(v_source, '[^a-z0-9_]', '', 'g');
        v_source := regexp_replace(v_source, '_+', '_', 'g');
        v_source := trim(both '_' from v_source);
      end if;
    end if;

    v_source := rtrim(left(coalesce(v_source, ''), 24), '_');

    if char_length(v_source) >= 3 then
      v_base := v_source;
    elsif char_length(v_source) > 0 then
      v_base := v_source || '_' || left(v_id_hex, 4);
    else
      v_base := 'user_' || left(v_id_hex, 8);
    end if;
  end if;

  if v_base !~ '^[a-z0-9_]{3,30}$' then
    v_base := 'user_' || left(v_id_hex, 8);
  end if;

  v_trimmed_base := coalesce(nullif(rtrim(left(v_base, 24), '_'), ''), 'user');

  v_display := coalesce(
    nullif(trim(v_meta->>'display_name'), ''),
    nullif(trim(v_meta->>'full_name'), ''),
    nullif(trim(v_meta->>'name'), ''),
    nullif(trim(concat_ws(' ', nullif(trim(v_meta->>'given_name'), ''), nullif(trim(v_meta->>'family_name'), ''))), '')
  );
  if v_display is not null then
    v_display := left(v_display, 80);
  end if;

  for v_suffix in 0..22 loop
    if v_suffix = 0 then
      v_candidate := v_base;
    elsif v_suffix <= 20 then
      v_candidate := left(v_trimmed_base, 26) || '_' || (v_suffix + 1);
    elsif v_suffix = 21 then
      v_candidate := left(v_trimmed_base, 21) || '_' || left(v_id_hex, 8);
    else
      v_candidate := 'u_' || left(v_id_hex, 12);
    end if;

    if v_candidate !~ '^[a-z0-9_]{3,30}$' then
      continue;
    end if;

    if exists (select 1 from public.profiles where username = v_candidate) then
      continue;
    end if;

    if exists (
      select 1 from public.username_redirects
      where old_username = v_candidate
        and expires_at > now()
        and user_id <> new.id
    ) then
      continue;
    end if;

    begin
      insert into public.profiles (id, username, display_name, locale, role)
      values (new.id, v_candidate, coalesce(v_display, v_candidate), 'bn', 'reader')
      on conflict (id) do nothing;
      v_chosen := v_candidate;
      exit;
    exception when unique_violation or raise_exception then
      if exists (select 1 from public.profiles where id = new.id) then
        return new;
      end if;
      -- Username collision or reservation race; try next candidate.
    end;
  end loop;

  if v_chosen is null and not exists (select 1 from public.profiles where id = new.id) then
    v_candidate := 'u_' || left(v_id_hex, 12);
    insert into public.profiles (id, username, display_name, locale, role)
    values (new.id, v_candidate, coalesce(v_display, v_candidate), 'bn', 'reader')
    on conflict (id) do nothing;
  end if;

  -- Strictly opt-in follow (never silent for Google OAuth signups).
  if coalesce(v_meta->>'follow_official', '') = 'true' then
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

commit;

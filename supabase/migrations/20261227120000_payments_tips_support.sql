-- OWNER MANUAL MIGRATION — DO NOT AUTO-RUN
-- GolpoNeer Author Tips + Support GolpoNeer (2026-12-27)
--
-- Review carefully and run manually in the Supabase SQL Editor when ready.
-- After running this migration, payments remain DISABLED (payments_enabled = false,
-- bkash_number = NULL, guest_submissions_enabled = false) until an admin configures
-- a valid bKash Personal Retail Account number and enables payments in /admin/reports.
--
-- Owner-locked rules enforced server-side:
-- 1. Tip split: 90% author / 10% GolpoNeer. net = floor(amount * 0.9), fee = amount - net.
-- 2. Tips only for original authors who opted in, never classics/translations/adaptations,
--    never the platform account (@golponeer), never self-tips.
-- 3. Support GolpoNeer is 100% platform, one-time, author_id IS NULL and story_id IS NULL.
-- 4. Receiving bKash number is hidden (NULL) via public RPC whenever payments_enabled = false.
-- 5. Pending submissions earn nothing until admin approves after verifying Merchant App.
-- 6. Author balance is always derived from immutable ledger entries minus payouts.
-- 7. Minimum payout ৳500. Earnings become payable 7 days after approval.
-- 8. Guest submissions default to disabled because no server-side Turnstile verifier
--    exists in this repository yet. Rate limits apply inside submit_payment_submission
--    regardless of Turnstile (5 pending/hr per reader, 3 pending/hr per sender_last4,
--    guest submissions rejected when total pending queue >= 100).

begin;

-- ================================================================ 1. TABLES

create table if not exists public.site_payment_settings (
  id                        boolean primary key default true check (id = true),
  bkash_number              text check (bkash_number is null or bkash_number ~ '^01[3-9][0-9]{8}$'),
  payments_enabled          boolean not null default false,
  guest_submissions_enabled boolean not null default false,
  updated_by                uuid references public.profiles (id) on delete set null,
  updated_at                timestamptz not null default now(),
  constraint site_payment_settings_enabled_requires_number
    check (not payments_enabled or bkash_number is not null)
);

insert into public.site_payment_settings (id, bkash_number, payments_enabled, guest_submissions_enabled)
values (true, null, false, false)
on conflict (id) do nothing;

create table if not exists public.author_payout_settings (
  author_id         uuid primary key references public.profiles (id) on delete cascade,
  bkash_number      text check (bkash_number is null or bkash_number ~ '^01[3-9][0-9]{8}$'),
  tips_enabled      boolean not null default false,
  terms_accepted_at timestamptz,
  updated_at        timestamptz not null default now(),
  constraint author_payout_settings_enabled_requires_number
    check (not tips_enabled or bkash_number is not null)
);

create table if not exists public.payment_submissions (
  id                   uuid primary key default gen_random_uuid(),
  kind                 text not null check (kind in ('tip', 'support')),
  author_id            uuid references public.profiles (id) on delete restrict,
  story_id             uuid references public.stories (id) on delete set null,
  story_title_snapshot text,
  reader_id            uuid references public.profiles (id) on delete set null,
  display_name         text not null default '' check (char_length(display_name) <= 80),
  is_anonymous         boolean not null default false,
  message              text not null default '' check (char_length(message) <= 300),
  amount_taka          integer not null check (amount_taka between 20 and 5000),
  trx_id               text not null check (trx_id ~ '^[A-Z0-9]{8,20}$'),
  sender_last4         text not null check (sender_last4 ~ '^[0-9]{4}$'),
  status               text not null default 'pending'
                       check (status in ('pending', 'approved', 'rejected', 'reversed')),
  reviewed_by          uuid references public.profiles (id) on delete set null,
  reviewed_at          timestamptz,
  reject_reason        text not null default '' check (char_length(reject_reason) <= 500),
  created_at           timestamptz not null default now(),
  constraint payment_submissions_kind_target_check
    check (
      (kind = 'support' and author_id is null and story_id is null)
      or (kind = 'tip' and author_id is not null)
    )
);

-- Active TrxID uniqueness: rejected/reversed rows never block resubmission.
create unique index if not exists payment_submissions_active_trx_uidx
  on public.payment_submissions (trx_id)
  where status in ('pending', 'approved');

create index if not exists payment_submissions_status_created_idx
  on public.payment_submissions (status, created_at desc);

create index if not exists payment_submissions_author_status_idx
  on public.payment_submissions (author_id, status, created_at desc)
  where author_id is not null;

create index if not exists payment_submissions_reader_created_idx
  on public.payment_submissions (reader_id, created_at desc)
  where reader_id is not null;

create index if not exists payment_submissions_last4_pending_idx
  on public.payment_submissions (sender_last4, created_at desc)
  where status = 'pending';

create table if not exists public.author_earnings (
  id                  uuid primary key default gen_random_uuid(),
  submission_id       uuid not null references public.payment_submissions (id) on delete restrict,
  entry_type          text not null check (entry_type in ('credit', 'reversal')),
  reverses_earning_id uuid references public.author_earnings (id) on delete restrict,
  author_id           uuid not null references public.profiles (id) on delete restrict,
  gross_taka          integer not null,
  fee_taka            integer not null,
  net_taka            integer not null,
  available_at        timestamptz not null,
  created_at          timestamptz not null default now(),
  constraint author_earnings_sign_check
    check (
      (
        entry_type = 'credit'
        and reverses_earning_id is null
        and gross_taka between 20 and 5000
        and net_taka >= 0
        and fee_taka >= 0
        and gross_taka = net_taka + fee_taka
      )
      or (
        entry_type = 'reversal'
        and reverses_earning_id is not null
        and gross_taka between -5000 and -20
        and net_taka <= 0
        and fee_taka <= 0
        and gross_taka = net_taka + fee_taka
      )
    )
);

-- Each tip submission can be credited at most once and each credit reversed at most once.
create unique index if not exists author_earnings_one_credit_per_sub_uidx
  on public.author_earnings (submission_id)
  where entry_type = 'credit';

create unique index if not exists author_earnings_one_reversal_uidx
  on public.author_earnings (reverses_earning_id)
  where reverses_earning_id is not null;

create index if not exists author_earnings_author_avail_idx
  on public.author_earnings (author_id, available_at);

create table if not exists public.author_payouts (
  id            uuid primary key default gen_random_uuid(),
  author_id     uuid not null references public.profiles (id) on delete restrict,
  amount_taka   integer not null check (amount_taka >= 500),
  payout_trx_id text not null check (payout_trx_id ~ '^[A-Z0-9]{8,20}$'),
  paid_by       uuid not null references public.profiles (id) on delete restrict,
  paid_at       timestamptz not null default now(),
  note          text not null default '' check (char_length(note) <= 500),
  created_at    timestamptz not null default now()
);

create unique index if not exists author_payouts_trx_uidx
  on public.author_payouts (payout_trx_id);

create index if not exists author_payouts_author_paid_idx
  on public.author_payouts (author_id, paid_at desc);

-- ================================================================ 2. IMMUTABILITY TRIGGERS

create or replace function public.prevent_author_earnings_mutation()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception 'LEDGER_IMMUTABLE: author_earnings rows cannot be modified or deleted.';
end;
$$;

drop trigger if exists author_earnings_immutable_guard on public.author_earnings;
create trigger author_earnings_immutable_guard
  before update or delete on public.author_earnings
  for each row execute function public.prevent_author_earnings_mutation();

create or replace function public.prevent_author_payouts_mutation()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception 'PAYOUTS_IMMUTABLE: author_payouts rows cannot be modified or deleted.';
end;
$$;

drop trigger if exists author_payouts_immutable_guard on public.author_payouts;
create trigger author_payouts_immutable_guard
  before update or delete on public.author_payouts
  for each row execute function public.prevent_author_payouts_mutation();

-- ================================================================ 3. RLS (DENY BY DEFAULT)

alter table public.site_payment_settings  enable row level security;
alter table public.author_payout_settings enable row level security;
alter table public.payment_submissions    enable row level security;
alter table public.author_earnings        enable row level security;
alter table public.author_payouts         enable row level security;

-- Lock down all table privileges for client roles; grant SELECT only where RLS policies read directly.
-- Reads on payment_submissions and author_earnings go strictly through SECURITY DEFINER RPCs.
revoke all on public.site_payment_settings, public.author_payout_settings,
  public.payment_submissions, public.author_earnings, public.author_payouts
  from public, anon, authenticated;
grant select on public.site_payment_settings, public.author_payout_settings,
  public.author_payouts to authenticated;

-- site_payment_settings: admin SELECT only. Public reads via get_public_payment_settings().
drop policy if exists site_payment_settings_admin_read on public.site_payment_settings;
create policy site_payment_settings_admin_read on public.site_payment_settings
  for select using (public.is_admin());

-- author_payout_settings: owner or admin SELECT only. Public eligibility via check_author_tip_eligibility().
drop policy if exists author_payout_settings_owner_read on public.author_payout_settings;
create policy author_payout_settings_owner_read on public.author_payout_settings
  for select using (auth.uid() = author_id);

drop policy if exists author_payout_settings_admin_read on public.author_payout_settings;
create policy author_payout_settings_admin_read on public.author_payout_settings
  for select using (public.is_admin());

-- payment_submissions: readers read their own submissions; admins read all.
-- NO direct author SELECT policy (authors use get_my_author_tip_history() which masks trx_id/last4/rejected).
drop policy if exists payment_submissions_reader_read on public.payment_submissions;
create policy payment_submissions_reader_read on public.payment_submissions
  for select using (auth.uid() is not null and reader_id = auth.uid());

drop policy if exists payment_submissions_admin_read on public.payment_submissions;
create policy payment_submissions_admin_read on public.payment_submissions
  for select using (public.is_admin());

-- author_earnings: author reads own, admin reads all.
drop policy if exists author_earnings_owner_read on public.author_earnings;
create policy author_earnings_owner_read on public.author_earnings
  for select using (auth.uid() = author_id);

drop policy if exists author_earnings_admin_read on public.author_earnings;
create policy author_earnings_admin_read on public.author_earnings
  for select using (public.is_admin());

-- author_payouts: author reads own, admin reads all.
drop policy if exists author_payouts_owner_read on public.author_payouts;
create policy author_payouts_owner_read on public.author_payouts
  for select using (auth.uid() = author_id);

drop policy if exists author_payouts_admin_read on public.author_payouts;
create policy author_payouts_admin_read on public.author_payouts
  for select using (public.is_admin());

-- ================================================================ 4. PUBLIC & READER RPCS

create or replace function public.get_public_payment_settings()
returns table (
  payments_enabled          boolean,
  bkash_number              text,
  guest_submissions_enabled boolean
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    coalesce(s.payments_enabled and s.bkash_number is not null, false) as payments_enabled,
    case
      when s.payments_enabled and s.bkash_number is not null then s.bkash_number
      else null
    end as bkash_number,
    coalesce(s.guest_submissions_enabled, false) as guest_submissions_enabled
  from public.site_payment_settings s
  where s.id = true
  union all
  select false, null::text, false
  where not exists (select 1 from public.site_payment_settings where id = true)
  limit 1;
$$;

revoke all on function public.get_public_payment_settings() from public;
grant execute on function public.get_public_payment_settings() to anon, authenticated;

create or replace function public.check_author_tip_eligibility(p_author_id uuid)
returns table (
  author_id uuid,
  eligible  boolean
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    p_author_id as author_id,
    (
      p_author_id is not null
      and exists (
        select 1 from public.site_payment_settings s
        where s.id = true
          and s.payments_enabled = true
          and s.bkash_number is not null
      )
      and exists (
        select 1 from public.profiles p
        join public.author_payout_settings aps on aps.author_id = p.id
        where p.id = p_author_id
          and lower(p.username) <> 'golponeer'
          and aps.tips_enabled = true
          and aps.bkash_number is not null
          and aps.bkash_number ~ '^01[3-9][0-9]{8}$'
      )
      and exists (
        select 1 from public.stories st
        where st.author_id = p_author_id
          and public.story_is_public(st)
          and coalesce(st.origin_type, 'original') = 'original'
          and coalesce(st.pd_verified, false) = false
      )
    ) as eligible;
$$;

revoke all on function public.check_author_tip_eligibility(uuid) from public;
grant execute on function public.check_author_tip_eligibility(uuid) to anon, authenticated;

create or replace function public.submit_payment_submission(
  p_kind         text,
  p_amount_taka  integer,
  p_trx_id       text,
  p_sender_last4 text,
  p_author_id    uuid default null,
  p_story_id     uuid default null,
  p_display_name text default '',
  p_is_anonymous boolean default false,
  p_message      text default ''
)
returns table (
  submission_id uuid,
  trx_id        text,
  status        text,
  amount_taka   integer,
  kind          text,
  created_at    timestamptz
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_caller      uuid := auth.uid();
  v_site        public.site_payment_settings%rowtype;
  v_trx         text := upper(trim(coalesce(p_trx_id, '')));
  v_last4       text := trim(coalesce(p_sender_last4, ''));
  v_name        text := trim(coalesce(p_display_name, ''));
  v_msg         text := trim(coalesce(p_message, ''));
  v_story_title text := null;
  v_author_user text;
  v_story_rec   public.stories%rowtype;
  v_sub         public.payment_submissions%rowtype;
begin
  select * into v_site from public.site_payment_settings where id = true;
  if not found or not v_site.payments_enabled or v_site.bkash_number is null then
    raise exception 'PAYMENTS_DISABLED: Payments are not enabled yet.';
  end if;

  if v_caller is null and not v_site.guest_submissions_enabled then
    raise exception 'GUEST_SUBMISSIONS_DISABLED: Please sign in to submit a payment.';
  end if;

  if p_kind not in ('tip', 'support') then
    raise exception 'INVALID_KIND: Kind must be tip or support.';
  end if;

  if p_amount_taka is null or p_amount_taka < 20 or p_amount_taka > 5000 then
    raise exception 'INVALID_AMOUNT: Amount must be an integer between 20 and 5000 taka.';
  end if;

  if v_trx !~ '^[A-Z0-9]{8,20}$' then
    raise exception 'INVALID_TRX_ID: Transaction ID must be 8-20 alphanumeric characters.';
  end if;

  if v_last4 !~ '^[0-9]{4}$' then
    raise exception 'INVALID_SENDER_LAST4: Last 4 digits must be exactly 4 numeric digits.';
  end if;

  if char_length(v_name) > 80 then
    raise exception 'INVALID_INPUT: Display name cannot exceed 80 characters.';
  end if;

  if char_length(v_msg) > 300 then
    raise exception 'INVALID_INPUT: Message cannot exceed 300 characters.';
  end if;

  -- Serialize concurrent rate-limit checks per caller and per sender_last4.
  if v_caller is not null then
    perform pg_advisory_xact_lock(hashtext('golponeer_pay_rate_reader'), hashtext(v_caller::text));
  end if;
  perform pg_advisory_xact_lock(hashtext('golponeer_pay_rate_last4'), hashtext(v_last4));

  -- Server-side rate limits (independent of Turnstile).
  if v_caller is not null then
    if (
      select count(*) from public.payment_submissions ps
      where ps.reader_id = v_caller
        and ps.status = 'pending'
        and ps.created_at > now() - interval '1 hour'
    ) >= 5 then
      raise exception 'RATE_LIMITED_READER: Too many pending submissions in the last hour.';
    end if;
  else
    if (
      select count(*) from public.payment_submissions ps
      where ps.status = 'pending'
    ) >= 100 then
      raise exception 'PENDING_QUEUE_FULL: Guest submissions are temporarily paused while pending payments are verified.';
    end if;
  end if;

  if (
    select count(*) from public.payment_submissions ps
    where ps.sender_last4 = v_last4
      and ps.status = 'pending'
      and ps.created_at > now() - interval '1 hour'
  ) >= 3 then
    raise exception 'RATE_LIMITED_LAST4: Too many pending submissions from this bKash number suffix in the last hour.';
  end if;

  -- Target validation.
  if p_kind = 'support' then
    if p_author_id is not null or p_story_id is not null then
      raise exception 'INVALID_TARGET: Support GolpoNeer submissions cannot specify an author or story.';
    end if;
  else
    if p_author_id is null then
      raise exception 'AUTHOR_NOT_ELIGIBLE: A tip must specify an author.';
    end if;
    if v_caller is not null and v_caller = p_author_id then
      raise exception 'SELF_TIP_NOT_ALLOWED: Authors cannot tip themselves.';
    end if;

    select lower(p.username) into v_author_user
    from public.profiles p
    where p.id = p_author_id;

    if v_author_user is null then
      raise exception 'AUTHOR_NOT_ELIGIBLE: Author not found.';
    end if;
    if v_author_user = 'golponeer' then
      raise exception 'PLATFORM_TIP_NOT_ALLOWED: The golponeer platform account cannot receive tips.';
    end if;

    if not exists (
      select 1 from public.author_payout_settings aps
      where aps.author_id = p_author_id
        and aps.tips_enabled = true
        and aps.bkash_number is not null
        and aps.bkash_number ~ '^01[3-9][0-9]{8}$'
    ) then
      raise exception 'AUTHOR_TIPS_DISABLED: This author is not currently accepting tips.';
    end if;

    if p_story_id is not null then
      select * into v_story_rec
      from public.stories st
      where st.id = p_story_id;

      if not found
         or v_story_rec.author_id is distinct from p_author_id
         or not public.story_is_public(v_story_rec)
         or coalesce(v_story_rec.origin_type, 'original') <> 'original'
         or coalesce(v_story_rec.pd_verified, false) = true then
        raise exception 'STORY_NOT_ELIGIBLE: Tips are only allowed on published original stories by this author.';
      end if;
      v_story_title := v_story_rec.title;
    else
      if not exists (
        select 1 from public.stories st
        where st.author_id = p_author_id
          and public.story_is_public(st)
          and coalesce(st.origin_type, 'original') = 'original'
          and coalesce(st.pd_verified, false) = false
      ) then
        raise exception 'AUTHOR_NOT_ELIGIBLE: Author must have at least one published original story.';
      end if;
    end if;
  end if;

  if p_is_anonymous then
    v_name := '';
  end if;

  begin
    insert into public.payment_submissions (
      kind, author_id, story_id, story_title_snapshot,
      reader_id, display_name, is_anonymous, message,
      amount_taka, trx_id, sender_last4, status
    ) values (
      p_kind,
      case when p_kind = 'tip' then p_author_id else null end,
      case when p_kind = 'tip' then p_story_id else null end,
      case when p_kind = 'tip' then v_story_title else null end,
      v_caller,
      v_name,
      coalesce(p_is_anonymous, false),
      v_msg,
      p_amount_taka,
      v_trx,
      v_last4,
      'pending'
    )
    returning * into v_sub;
  exception when unique_violation then
    raise exception 'DUPLICATE_TRX_ID: This TrxID is already submitted and pending or approved.';
  end;

  return query
  select v_sub.id, v_sub.trx_id, v_sub.status, v_sub.amount_taka, v_sub.kind, v_sub.created_at;
end;
$$;

revoke all on function public.submit_payment_submission(text, integer, text, text, uuid, uuid, text, boolean, text) from public;
grant execute on function public.submit_payment_submission(text, integer, text, text, uuid, uuid, text, boolean, text) to anon, authenticated;

create or replace function public.get_my_contributions()
returns table (
  id                   uuid,
  kind                 text,
  author_id            uuid,
  author_name          text,
  author_username      text,
  story_title_snapshot text,
  amount_taka          integer,
  trx_id               text,
  status               text,
  reject_reason        text,
  created_at           timestamptz,
  reviewed_at          timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_caller uuid := auth.uid();
begin
  if v_caller is null then
    raise exception 'SIGN_IN_REQUIRED: Sign in required.';
  end if;
  return query
  select
    ps.id,
    ps.kind,
    ps.author_id,
    p.display_name,
    p.username,
    ps.story_title_snapshot,
    ps.amount_taka,
    ps.trx_id,
    ps.status,
    ps.reject_reason,
    ps.created_at,
    ps.reviewed_at
  from public.payment_submissions ps
  left join public.profiles p on p.id = ps.author_id
  where ps.reader_id = v_caller
  order by ps.created_at desc
  limit 200;
end;
$$;

revoke all on function public.get_my_contributions() from public;
grant execute on function public.get_my_contributions() to authenticated;

-- ================================================================ 5. AUTHOR RPCS

create or replace function public.update_my_payout_settings(
  p_tips_enabled boolean,
  p_bkash_number text
)
returns table (
  author_id         uuid,
  bkash_number      text,
  tips_enabled      boolean,
  terms_accepted_at timestamptz,
  updated_at        timestamptz
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_caller   uuid := auth.uid();
  v_username text;
  v_num      text := nullif(trim(coalesce(p_bkash_number, '')), '');
  v_row      public.author_payout_settings%rowtype;
begin
  if v_caller is null then
    raise exception 'SIGN_IN_REQUIRED: Sign in required.';
  end if;

  select lower(p.username) into v_username from public.profiles p where p.id = v_caller;
  if v_username = 'golponeer' then
    raise exception 'PLATFORM_TIP_NOT_ALLOWED: The golponeer platform account cannot enable author tips.';
  end if;

  if v_num is not null and v_num !~ '^01[3-9][0-9]{8}$' then
    raise exception 'INVALID_BKASH_NUMBER: bKash number must be 11 digits starting with 013-019.';
  end if;

  if coalesce(p_tips_enabled, false) and v_num is null then
    raise exception 'BKASH_NUMBER_REQUIRED: A valid bKash payout number is required to enable tips.';
  end if;

  insert into public.author_payout_settings (author_id, bkash_number, tips_enabled, terms_accepted_at, updated_at)
  values (
    v_caller,
    v_num,
    coalesce(p_tips_enabled, false),
    case when coalesce(p_tips_enabled, false) then now() else null end,
    now()
  )
  on conflict (author_id) do update
    set bkash_number = excluded.bkash_number,
        tips_enabled = excluded.tips_enabled,
        terms_accepted_at = case
          when excluded.tips_enabled and public.author_payout_settings.terms_accepted_at is null then now()
          else public.author_payout_settings.terms_accepted_at
        end,
        updated_at = now()
  returning * into v_row;

  return query
  select v_row.author_id, v_row.bkash_number, v_row.tips_enabled, v_row.terms_accepted_at, v_row.updated_at;
end;
$$;

revoke all on function public.update_my_payout_settings(boolean, text) from public;
grant execute on function public.update_my_payout_settings(boolean, text) to authenticated;

-- Authors NEVER read payment_submissions directly; they read only this narrowed RPC.
-- Excludes trx_id, sender_last4, reader_id, and all rejected rows.
create or replace function public.get_my_author_tip_history()
returns table (
  id                   uuid,
  story_id             uuid,
  story_title_snapshot text,
  gross_taka           integer,
  author_net_taka      integer,
  status               text,
  display_name         text,
  is_anonymous         boolean,
  message              text,
  created_at           timestamptz,
  reviewed_at          timestamptz,
  available_at         timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_caller uuid := auth.uid();
begin
  if v_caller is null then
    raise exception 'SIGN_IN_REQUIRED: Sign in required.';
  end if;
  return query
  select
    ps.id,
    ps.story_id,
    ps.story_title_snapshot,
    ps.amount_taka as gross_taka,
    (ps.amount_taka * 9 / 10)::integer as author_net_taka,
    ps.status,
    case when ps.is_anonymous then '' else ps.display_name end as display_name,
    ps.is_anonymous,
    ps.message,
    ps.created_at,
    ps.reviewed_at,
    ae.available_at
  from public.payment_submissions ps
  left join public.author_earnings ae
    on ae.submission_id = ps.id and ae.entry_type = 'credit'
  where ps.kind = 'tip'
    and ps.author_id = v_caller
    and ps.status in ('pending', 'approved', 'reversed')
  order by ps.created_at desc
  limit 500;
end;
$$;

revoke all on function public.get_my_author_tip_history() from public;
grant execute on function public.get_my_author_tip_history() to authenticated;

create or replace function public.get_my_author_earnings_summary()
returns table (
  pending_gross_taka  bigint,
  pending_net_taka    bigint,
  held_taka           bigint,
  available_taka      bigint,
  total_paid_out_taka bigint,
  total_earned_taka   bigint
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_caller         uuid := auth.uid();
  v_pending_gross  bigint;
  v_pending_net    bigint;
  v_avail_earnings bigint;
  v_held_earnings  bigint;
  v_paid_out       bigint;
begin
  if v_caller is null then
    raise exception 'SIGN_IN_REQUIRED: Sign in required.';
  end if;

  select
    coalesce(sum(ps.amount_taka), 0)::bigint,
    coalesce(sum((ps.amount_taka * 9 / 10)), 0)::bigint
  into v_pending_gross, v_pending_net
  from public.payment_submissions ps
  where ps.kind = 'tip'
    and ps.author_id = v_caller
    and ps.status = 'pending';

  select
    coalesce(sum(ae.net_taka) filter (where ae.available_at <= now()), 0)::bigint,
    coalesce(sum(ae.net_taka) filter (where ae.available_at > now()), 0)::bigint
  into v_avail_earnings, v_held_earnings
  from public.author_earnings ae
  where ae.author_id = v_caller;

  select coalesce(sum(ap.amount_taka), 0)::bigint
  into v_paid_out
  from public.author_payouts ap
  where ap.author_id = v_caller;

  return query
  select
    v_pending_gross,
    v_pending_net,
    v_held_earnings,
    (v_avail_earnings - v_paid_out)::bigint,
    v_paid_out,
    (v_avail_earnings + v_held_earnings)::bigint;
end;
$$;

revoke all on function public.get_my_author_earnings_summary() from public;
grant execute on function public.get_my_author_earnings_summary() to authenticated;

-- ================================================================ 6. ADMIN RPCS

create or replace function public.admin_update_site_payment_settings(
  p_bkash_number              text,
  p_payments_enabled          boolean,
  p_guest_submissions_enabled boolean default false
)
returns table (
  bkash_number              text,
  payments_enabled          boolean,
  guest_submissions_enabled boolean,
  updated_at                timestamptz
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_caller uuid := auth.uid();
  v_num    text := nullif(trim(coalesce(p_bkash_number, '')), '');
  v_row    public.site_payment_settings%rowtype;
begin
  if v_caller is null or not public.is_admin() then
    raise exception 'ADMIN_ONLY: Only admins may update site payment settings.';
  end if;

  if coalesce(p_guest_submissions_enabled, false) then
    raise exception 'GUEST_SUBMISSIONS_DISABLED: Guest submissions require server-side Turnstile verification first.';
  end if;

  if v_num is not null and v_num !~ '^01[3-9][0-9]{8}$' then
    raise exception 'INVALID_BKASH_NUMBER: bKash number must be 11 digits starting with 013-019.';
  end if;

  if coalesce(p_payments_enabled, false) and v_num is null then
    raise exception 'BKASH_NUMBER_REQUIRED: Set a valid receiving bKash number before enabling payments.';
  end if;

  insert into public.site_payment_settings (id, bkash_number, payments_enabled, guest_submissions_enabled, updated_by, updated_at)
  values (true, v_num, coalesce(p_payments_enabled, false), coalesce(p_guest_submissions_enabled, false), v_caller, now())
  on conflict (id) do update
    set bkash_number = excluded.bkash_number,
        payments_enabled = excluded.payments_enabled,
        guest_submissions_enabled = excluded.guest_submissions_enabled,
        updated_by = excluded.updated_by,
        updated_at = now()
  returning * into v_row;

  return query
  select v_row.bkash_number, v_row.payments_enabled, v_row.guest_submissions_enabled, v_row.updated_at;
end;
$$;

revoke all on function public.admin_update_site_payment_settings(text, boolean, boolean) from public;
grant execute on function public.admin_update_site_payment_settings(text, boolean, boolean) to authenticated;

create or replace function public.admin_list_payment_submissions(p_status text default null)
returns table (
  id                   uuid,
  kind                 text,
  author_id            uuid,
  author_name          text,
  author_username      text,
  story_id             uuid,
  story_title_snapshot text,
  reader_id            uuid,
  reader_username      text,
  display_name         text,
  is_anonymous         boolean,
  message              text,
  amount_taka          integer,
  trx_id               text,
  sender_last4         text,
  status               text,
  reviewed_by          uuid,
  reviewed_at          timestamptz,
  reject_reason        text,
  created_at           timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'ADMIN_ONLY: Only admins may list payment submissions.';
  end if;

  if p_status is not null and p_status not in ('pending', 'approved', 'rejected', 'reversed') then
    raise exception 'INVALID_INPUT: Invalid submission status filter.';
  end if;

  return query
  select
    ps.id,
    ps.kind,
    ps.author_id,
    ap.display_name,
    ap.username,
    ps.story_id,
    ps.story_title_snapshot,
    ps.reader_id,
    rp.username,
    ps.display_name,
    ps.is_anonymous,
    ps.message,
    ps.amount_taka,
    ps.trx_id,
    ps.sender_last4,
    ps.status,
    ps.reviewed_by,
    ps.reviewed_at,
    ps.reject_reason,
    ps.created_at
  from public.payment_submissions ps
  left join public.profiles ap on ap.id = ps.author_id
  left join public.profiles rp on rp.id = ps.reader_id
  where p_status is null or ps.status = p_status
  order by
    case when ps.status = 'pending' then 0 else 1 end,
    ps.created_at desc
  limit 1000;
end;
$$;

revoke all on function public.admin_list_payment_submissions(text) from public;
grant execute on function public.admin_list_payment_submissions(text) to authenticated;

create or replace function public.admin_approve_payment_submission(
  p_submission_id        uuid,
  p_confirmed_amount_taka integer
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_caller uuid := auth.uid();
  v_sub    public.payment_submissions%rowtype;
  v_net    integer;
  v_fee    integer;
begin
  if v_caller is null or not public.is_admin() then
    raise exception 'ADMIN_ONLY: Only admins may approve submissions.';
  end if;

  select * into v_sub
  from public.payment_submissions
  where id = p_submission_id
  for update;

  if not found then
    raise exception 'NOT_FOUND: Submission not found.';
  end if;

  if v_sub.status <> 'pending' then
    raise exception 'INVALID_STATUS_TRANSITION: Only pending submissions can be approved.';
  end if;

  if p_confirmed_amount_taka is distinct from v_sub.amount_taka then
    raise exception 'AMOUNT_MISMATCH: Confirmed amount must match submitted amount_taka.';
  end if;

  update public.payment_submissions
  set status = 'approved',
      reviewed_by = v_caller,
      reviewed_at = now()
  where id = v_sub.id;

  if v_sub.kind = 'tip' then
    v_net := (v_sub.amount_taka * 9 / 10)::integer;
    v_fee := v_sub.amount_taka - v_net;
    insert into public.author_earnings (
      submission_id, entry_type, reverses_earning_id, author_id,
      gross_taka, fee_taka, net_taka, available_at
    ) values (
      v_sub.id, 'credit', null, v_sub.author_id,
      v_sub.amount_taka, v_fee, v_net, now() + interval '7 days'
    );
  end if;
end;
$$;

revoke all on function public.admin_approve_payment_submission(uuid, integer) from public;
grant execute on function public.admin_approve_payment_submission(uuid, integer) to authenticated;

create or replace function public.admin_reject_payment_submission(
  p_submission_id uuid,
  p_reason        text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_caller uuid := auth.uid();
  v_reason text := trim(coalesce(p_reason, ''));
  v_sub    public.payment_submissions%rowtype;
begin
  if v_caller is null or not public.is_admin() then
    raise exception 'ADMIN_ONLY: Only admins may reject submissions.';
  end if;

  if v_reason = '' then
    raise exception 'REJECT_REASON_REQUIRED: A rejection reason is required.';
  end if;
  if char_length(v_reason) > 500 then
    raise exception 'INVALID_INPUT: Rejection reason cannot exceed 500 characters.';
  end if;

  select * into v_sub
  from public.payment_submissions
  where id = p_submission_id
  for update;

  if not found then
    raise exception 'NOT_FOUND: Submission not found.';
  end if;

  if v_sub.status <> 'pending' then
    raise exception 'INVALID_STATUS_TRANSITION: Only pending submissions can be rejected.';
  end if;

  update public.payment_submissions
  set status = 'rejected',
      reviewed_by = v_caller,
      reviewed_at = now(),
      reject_reason = v_reason
  where id = v_sub.id;
end;
$$;

revoke all on function public.admin_reject_payment_submission(uuid, text) from public;
grant execute on function public.admin_reject_payment_submission(uuid, text) to authenticated;

create or replace function public.admin_reverse_payment_submission(
  p_submission_id uuid,
  p_reason        text default ''
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_caller         uuid := auth.uid();
  v_reason         text := trim(coalesce(p_reason, ''));
  v_sub            public.payment_submissions%rowtype;
  v_credit         public.author_earnings%rowtype;
  v_avail_earnings bigint;
  v_paid_out       bigint;
  v_available      bigint;
begin
  if v_caller is null or not public.is_admin() then
    raise exception 'ADMIN_ONLY: Only admins may reverse submissions.';
  end if;

  if char_length(v_reason) > 500 then
    raise exception 'INVALID_INPUT: Reason cannot exceed 500 characters.';
  end if;

  select * into v_sub
  from public.payment_submissions
  where id = p_submission_id
  for update;

  if not found then
    raise exception 'NOT_FOUND: Submission not found.';
  end if;

  if v_sub.status <> 'approved' then
    raise exception 'INVALID_STATUS_TRANSITION: Only approved submissions can be reversed.';
  end if;

  if v_sub.kind = 'tip' then
    -- Per-author transaction lock before any balance calculation.
    perform pg_advisory_xact_lock(hashtext('golponeer_author_pay'), hashtext(v_sub.author_id::text));
    perform 1 from public.author_payout_settings where author_id = v_sub.author_id for update;

    select * into v_credit
    from public.author_earnings
    where submission_id = v_sub.id
      and entry_type = 'credit';

    if not found then
      raise exception 'NOT_FOUND: Original credit ledger entry not found.';
    end if;

    if exists (
      select 1 from public.author_earnings
      where reverses_earning_id = v_credit.id
    ) then
      raise exception 'INVALID_STATUS_TRANSITION: This tip has already been reversed.';
    end if;

    -- If original credit is already available, ensure reversal cannot drive available negative.
    if v_credit.available_at <= now() then
      select coalesce(sum(ae.net_taka), 0)::bigint
      into v_avail_earnings
      from public.author_earnings ae
      where ae.author_id = v_sub.author_id
        and ae.available_at <= now();

      select coalesce(sum(ap.amount_taka), 0)::bigint
      into v_paid_out
      from public.author_payouts ap
      where ap.author_id = v_sub.author_id;

      v_available := v_avail_earnings - v_paid_out;
      if v_available - v_credit.net_taka < 0 then
        raise exception 'REVERSAL_WOULD_OVERDRAW: Reversing this available tip would make the author''s available balance negative.';
      end if;
    end if;

    insert into public.author_earnings (
      submission_id, entry_type, reverses_earning_id, author_id,
      gross_taka, fee_taka, net_taka, available_at
    ) values (
      v_sub.id, 'reversal', v_credit.id, v_sub.author_id,
      -v_credit.gross_taka, -v_credit.fee_taka, -v_credit.net_taka, v_credit.available_at
    );
  end if;

  update public.payment_submissions
  set status = 'reversed',
      reviewed_by = v_caller,
      reviewed_at = now(),
      reject_reason = case when v_reason <> '' then v_reason else reject_reason end
  where id = v_sub.id;
end;
$$;

revoke all on function public.admin_reverse_payment_submission(uuid, text) from public;
grant execute on function public.admin_reverse_payment_submission(uuid, text) to authenticated;

create or replace function public.admin_record_author_payout(
  p_author_id     uuid,
  p_amount_taka   integer,
  p_payout_trx_id text,
  p_paid_at       timestamptz default now(),
  p_note          text default ''
)
returns table (
  id            uuid,
  author_id     uuid,
  amount_taka   integer,
  payout_trx_id text,
  paid_by       uuid,
  paid_at       timestamptz,
  note          text,
  created_at    timestamptz
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_caller         uuid := auth.uid();
  v_trx            text := upper(trim(coalesce(p_payout_trx_id, '')));
  v_note           text := trim(coalesce(p_note, ''));
  v_avail_earnings bigint;
  v_paid_out       bigint;
  v_available      bigint;
  v_row            public.author_payouts%rowtype;
begin
  if v_caller is null or not public.is_admin() then
    raise exception 'ADMIN_ONLY: Only admins may record payouts.';
  end if;

  if p_author_id is null then
    raise exception 'INVALID_INPUT: Author is required.';
  end if;

  if p_amount_taka is null or p_amount_taka < 500 then
    raise exception 'PAYOUT_BELOW_MINIMUM: Minimum payout is 500 taka.';
  end if;

  if v_trx !~ '^[A-Z0-9]{8,20}$' then
    raise exception 'INVALID_TRX_ID: Payout TrxID must be 8-20 alphanumeric characters.';
  end if;

  if char_length(v_note) > 500 then
    raise exception 'INVALID_INPUT: Note cannot exceed 500 characters.';
  end if;

  -- Per-author transaction lock before computing balance.
  perform pg_advisory_xact_lock(hashtext('golponeer_author_pay'), hashtext(p_author_id::text));
  perform 1 from public.author_payout_settings where author_id = p_author_id for update;

  select coalesce(sum(ae.net_taka), 0)::bigint
  into v_avail_earnings
  from public.author_earnings ae
  where ae.author_id = p_author_id
    and ae.available_at <= now();

  select coalesce(sum(ap.amount_taka), 0)::bigint
  into v_paid_out
  from public.author_payouts ap
  where ap.author_id = p_author_id;

  v_available := v_avail_earnings - v_paid_out;

  if p_amount_taka > v_available then
    raise exception 'PAYOUT_EXCEEDS_AVAILABLE: Payout amount exceeds available balance.';
  end if;

  begin
    insert into public.author_payouts (author_id, amount_taka, payout_trx_id, paid_by, paid_at, note)
    values (p_author_id, p_amount_taka, v_trx, v_caller, coalesce(p_paid_at, now()), v_note)
    returning * into v_row;
  exception when unique_violation then
    raise exception 'DUPLICATE_PAYOUT_TRX_ID: This payout TrxID has already been recorded.';
  end;

  return query
  select v_row.id, v_row.author_id, v_row.amount_taka, v_row.payout_trx_id, v_row.paid_by, v_row.paid_at, v_row.note, v_row.created_at;
end;
$$;

revoke all on function public.admin_record_author_payout(uuid, integer, text, timestamptz, text) from public;
grant execute on function public.admin_record_author_payout(uuid, integer, text, timestamptz, text) to authenticated;

create or replace function public.admin_list_author_balances()
returns table (
  author_id           uuid,
  username            text,
  display_name        text,
  tips_enabled        boolean,
  bkash_number        text,
  available_taka      bigint,
  held_taka           bigint,
  total_paid_out_taka bigint,
  pending_net_taka    bigint
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'ADMIN_ONLY: Only admins may view author balances.';
  end if;

  return query
  with authors as (
    select aps.author_id from public.author_payout_settings aps
    union
    select ae.author_id from public.author_earnings ae
    union
    select ap.author_id from public.author_payouts ap
    union
    select ps.author_id from public.payment_submissions ps where ps.author_id is not null
  ),
  earn as (
    select
      ae.author_id,
      coalesce(sum(ae.net_taka) filter (where ae.available_at <= now()), 0)::bigint as avail_e,
      coalesce(sum(ae.net_taka) filter (where ae.available_at > now()), 0)::bigint as held_e
    from public.author_earnings ae
    group by ae.author_id
  ),
  pay as (
    select ap.author_id, coalesce(sum(ap.amount_taka), 0)::bigint as paid_out
    from public.author_payouts ap
    group by ap.author_id
  ),
  pend as (
    select ps.author_id, coalesce(sum((ps.amount_taka * 9 / 10)), 0)::bigint as pend_net
    from public.payment_submissions ps
    where ps.kind = 'tip' and ps.status = 'pending' and ps.author_id is not null
    group by ps.author_id
  )
  select
    p.id,
    p.username,
    p.display_name,
    coalesce(aps.tips_enabled, false),
    aps.bkash_number,
    (coalesce(e.avail_e, 0) - coalesce(py.paid_out, 0))::bigint,
    coalesce(e.held_e, 0)::bigint,
    coalesce(py.paid_out, 0)::bigint,
    coalesce(pn.pend_net, 0)::bigint
  from authors a
  join public.profiles p on p.id = a.author_id
  left join public.author_payout_settings aps on aps.author_id = p.id
  left join earn e on e.author_id = p.id
  left join pay py on py.author_id = p.id
  left join pend pn on pn.author_id = p.id
  order by (coalesce(e.avail_e, 0) - coalesce(py.paid_out, 0)) desc, p.username asc;
end;
$$;

revoke all on function public.admin_list_author_balances() from public;
grant execute on function public.admin_list_author_balances() to authenticated;

create or replace function public.admin_list_author_earnings()
returns table (
  id                  uuid,
  submission_id       uuid,
  entry_type          text,
  reverses_earning_id uuid,
  author_id           uuid,
  author_username     text,
  gross_taka          integer,
  fee_taka            integer,
  net_taka            integer,
  available_at        timestamptz,
  created_at          timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'ADMIN_ONLY: Only admins may view author earnings ledger.';
  end if;

  return query
  select
    ae.id,
    ae.submission_id,
    ae.entry_type,
    ae.reverses_earning_id,
    ae.author_id,
    p.username,
    ae.gross_taka,
    ae.fee_taka,
    ae.net_taka,
    ae.available_at,
    ae.created_at
  from public.author_earnings ae
  join public.profiles p on p.id = ae.author_id
  order by ae.created_at desc
  limit 2000;
end;
$$;

revoke all on function public.admin_list_author_earnings() from public;
grant execute on function public.admin_list_author_earnings() to authenticated;

create or replace function public.admin_list_author_payouts()
returns table (
  id              uuid,
  author_id       uuid,
  author_username text,
  amount_taka     integer,
  payout_trx_id   text,
  paid_by         uuid,
  paid_at         timestamptz,
  note            text,
  created_at      timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'ADMIN_ONLY: Only admins may view author payouts.';
  end if;

  return query
  select
    ap.id,
    ap.author_id,
    p.username,
    ap.amount_taka,
    ap.payout_trx_id,
    ap.paid_by,
    ap.paid_at,
    ap.note,
    ap.created_at
  from public.author_payouts ap
  join public.profiles p on p.id = ap.author_id
  order by ap.paid_at desc, ap.created_at desc
  limit 2000;
end;
$$;

revoke all on function public.admin_list_author_payouts() from public;
grant execute on function public.admin_list_author_payouts() to authenticated;

commit;

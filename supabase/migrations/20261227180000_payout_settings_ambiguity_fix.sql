-- OWNER MANUAL MIGRATION — DO NOT AUTO-RUN
-- GolpoNeer: Fix PL/pgSQL OUT-variable/column ambiguity (SQLSTATE 42702) in
-- update_my_payout_settings and admin_record_author_payout (2026-12-27)
--
-- Additive & idempotent. Does NOT alter tables, enable payments, or change any
-- RPC signature, return shape, SECURITY DEFINER, search_path, GRANT/REVOKE,
-- error code, or business/notification behavior.
--
-- Root cause:
-- 1. public.update_my_payout_settings declares RETURNS TABLE (author_id, ...)
--    in language plpgsql, making `author_id` an OUT variable in scope inside
--    the body. Its `on conflict (author_id) do update` arbiter raises
--    SQLSTATE 42702 (column reference "author_id" is ambiguous) -> HTTP 400.
-- 2. public.admin_record_author_payout declares RETURNS TABLE (..., author_id, ...)
--    in language plpgsql. Its `perform 1 from public.author_payout_settings
--    where author_id = p_author_id for update` uses an unqualified `author_id`
--    in the WHERE clause, which collides with the OUT variable `author_id`
--    (same latent SQLSTATE 42702).
--
-- Fix:
-- - Add `#variable_conflict use_column` before `declare` in both functions.
-- - Qualify `aps.author_id = p_author_id` in admin_record_author_payout.
-- - Preserve the isolated `payout_recorded` notification block introduced in
--   20261227150000_payment_notifications.sql identically.

begin;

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
#variable_conflict use_column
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
#variable_conflict use_column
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
  perform 1 from public.author_payout_settings aps where aps.author_id = p_author_id for update;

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

  if v_row.author_id is not null then
    begin
      insert into public.notifications (user_id, sender_id, type, data, link)
      values (
        v_row.author_id,
        null,
        'payout_recorded',
        jsonb_build_object(
          'amount_taka', v_row.amount_taka
        ),
        '/settings/profile'
      );
    exception when others then
      raise warning 'payment notification insert failed (%): %', SQLSTATE, SQLERRM;
    end;
  end if;

  return query
  select v_row.id, v_row.author_id, v_row.amount_taka, v_row.payout_trx_id, v_row.paid_by, v_row.paid_at, v_row.note, v_row.created_at;
end;
$$;

revoke all on function public.admin_record_author_payout(uuid, integer, text, timestamptz, text) from public;
grant execute on function public.admin_record_author_payout(uuid, integer, text, timestamptz, text) to authenticated;

commit;

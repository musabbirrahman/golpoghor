-- GolpoNeer: In-app inbox notifications for payment events.
-- Additive & idempotent. Does NOT enable payments, alter payment tables,
-- or touch notify_user().
--
-- Schema notes (inspected across supabase/migrations/*.sql):
-- 1. public.notifications columns: id, user_id, type, data, link, is_read,
--    created_at, sender_id (nullable FK to profiles.id). No actor_id column
--    exists; all 6 payment notification inserts explicitly set sender_id = NULL.
-- 2. Zero triggers exist on public.notifications.
-- 3. notifications_type_check currently allows 19 types; this migration widens
--    it idempotently to 25 (preserving all 19 existing values + 6 new ones).
-- 4. Replaces ONLY the 4 SECURITY DEFINER admin RPCs:
--      - admin_approve_payment_submission
--      - admin_reject_payment_submission
--      - admin_reverse_payment_submission
--      - admin_record_author_payout
--    All existing locking (FOR UPDATE / advisory locks), validation, status/
--    idempotency checks, error codes, return shapes, parameter signatures,
--    SECURITY DEFINER, SET search_path, and GRANT/REVOKE permissions are
--    preserved identically.
-- 5. Every notification INSERT runs AFTER all validation, status updates, and
--    ledger/payout writes succeed, directly into public.notifications (never
--    via notify_user, so cooldown/preferences never suppress money alerts),
--    and each INSERT is wrapped in its own BEGIN ... EXCEPTION WHEN OTHERS
--    subtransaction so a notification error can never roll back a money action.

begin;

-- ================================================================ 1. Extend notifications_type_check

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
    'writer_milestone', 'writer_weekly_digest',
    'anthology_open', 'anthology_winners',
    'payment_approved', 'payment_rejected', 'payment_reversed',
    'tip_received', 'tip_reversed', 'payout_recorded'
  ));

-- ================================================================ 2. Replace 4 admin RPCs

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
  v_caller      uuid := auth.uid();
  v_sub         public.payment_submissions%rowtype;
  v_net         integer;
  v_fee         integer;
  v_author_name text;
  v_reader_name text;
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

  if v_sub.reader_id is not null then
    begin
      v_author_name := null;
      if v_sub.kind = 'tip' and v_sub.author_id is not null then
        select nullif(trim(coalesce(display_name, '')), '')
        into v_author_name
        from public.profiles
        where id = v_sub.author_id;
      end if;

      insert into public.notifications (user_id, sender_id, type, data, link)
      values (
        v_sub.reader_id,
        null,
        'payment_approved',
        case
          when v_sub.kind = 'tip' then
            jsonb_strip_nulls(jsonb_build_object(
              'kind', v_sub.kind,
              'amount_taka', v_sub.amount_taka,
              'author_name', v_author_name
            ))
          else
            jsonb_build_object(
              'kind', v_sub.kind,
              'amount_taka', v_sub.amount_taka
            )
        end,
        '/settings/profile'
      );
    exception when others then
      raise warning 'payment notification insert failed (%): %', SQLSTATE, SQLERRM;
    end;
  end if;

  if v_sub.kind = 'tip' and v_sub.author_id is not null then
    begin
      v_reader_name := null;
      if not v_sub.is_anonymous then
        v_reader_name := nullif(trim(coalesce(v_sub.display_name, '')), '');
        if v_reader_name is null and v_sub.reader_id is not null then
          select nullif(trim(coalesce(display_name, '')), '')
          into v_reader_name
          from public.profiles
          where id = v_sub.reader_id;
        end if;
      end if;

      insert into public.notifications (user_id, sender_id, type, data, link)
      values (
        v_sub.author_id,
        null,
        'tip_received',
        jsonb_strip_nulls(jsonb_build_object(
          'amount_taka', v_sub.amount_taka,
          'net_amount_taka', v_net,
          'is_anonymous', v_sub.is_anonymous,
          'reader_name', case when v_sub.is_anonymous then null else v_reader_name end,
          'message', nullif(trim(coalesce(v_sub.message, '')), ''),
          'story_title', nullif(trim(coalesce(v_sub.story_title_snapshot, '')), '')
        )),
        '/settings/profile'
      );
    exception when others then
      raise warning 'payment notification insert failed (%): %', SQLSTATE, SQLERRM;
    end;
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

  if v_sub.reader_id is not null then
    begin
      insert into public.notifications (user_id, sender_id, type, data, link)
      values (
        v_sub.reader_id,
        null,
        'payment_rejected',
        jsonb_strip_nulls(jsonb_build_object(
          'kind', v_sub.kind,
          'amount_taka', v_sub.amount_taka,
          'reason', nullif(v_reason, '')
        )),
        '/settings/profile'
      );
    exception when others then
      raise warning 'payment notification insert failed (%): %', SQLSTATE, SQLERRM;
    end;
  end if;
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

  if v_sub.reader_id is not null then
    begin
      insert into public.notifications (user_id, sender_id, type, data, link)
      values (
        v_sub.reader_id,
        null,
        'payment_reversed',
        jsonb_strip_nulls(jsonb_build_object(
          'kind', v_sub.kind,
          'amount_taka', v_sub.amount_taka,
          'reason', nullif(v_reason, '')
        )),
        '/settings/profile'
      );
    exception when others then
      raise warning 'payment notification insert failed (%): %', SQLSTATE, SQLERRM;
    end;
  end if;

  if v_sub.kind = 'tip' and v_sub.author_id is not null then
    begin
      insert into public.notifications (user_id, sender_id, type, data, link)
      values (
        v_sub.author_id,
        null,
        'tip_reversed',
        jsonb_strip_nulls(jsonb_build_object(
          'amount_taka', v_sub.amount_taka,
          'net_amount_taka', v_credit.net_taka,
          'reason', nullif(v_reason, '')
        )),
        '/settings/profile'
      );
    exception when others then
      raise warning 'payment notification insert failed (%): %', SQLSTATE, SQLERRM;
    end;
  end if;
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

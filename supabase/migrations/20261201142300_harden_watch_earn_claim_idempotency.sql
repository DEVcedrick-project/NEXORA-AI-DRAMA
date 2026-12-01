-- Harden episode Watch-to-Earn claims: serialize per account, avoid seed credits,
-- and only mutate the wallet when the idempotency ledger insert succeeds.
create or replace function public.nexora_claim_watch_earn(p_user_id text, p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_session public.nexora_watch_earn_sessions%rowtype;
  v_day_start timestamptz := (date_trunc('day', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila');
  v_count integer;
  v_ledger_key text;
  v_inserted_key text;
begin
  if p_user_id is null or length(p_user_id) < 1 or length(p_user_id) > 128 or p_session_id is null then
    raise exception 'Invalid watch reward session' using errcode = '22023';
  end if;

  -- Serialize all reward claims for this account, including separate sessions.
  perform pg_advisory_xact_lock(hashtext(p_user_id));

  select * into v_session
    from public.nexora_watch_earn_sessions
   where session_id = p_session_id and user_id = p_user_id
   for update;
  if not found then
    raise exception 'Watch reward session not found' using errcode = '22023';
  end if;

  if v_session.claimed_at is not null then
    return jsonb_build_object('ok', true, 'duplicate', true,
      'credited', v_session.reward_amount, 'cycle', v_session.cycle_number);
  end if;

  if v_session.started_at < v_day_start or v_session.started_at < now() - interval '10 minutes' then
    return jsonb_build_object('ok', false, 'code', 'SESSION_EXPIRED');
  end if;

  if now() < v_session.started_at + interval '15 seconds' then
    return jsonb_build_object('ok', false, 'code', 'TOO_EARLY',
      'waitMs', greatest(0, ceil(extract(epoch from
        (v_session.started_at + interval '15 seconds' - now())) * 1000)::integer));
  end if;

  select count(*)::integer into v_count
    from public.nexora_wallet_ledger
   where user_id = p_user_id
     and entry_type = 'reward_credit'
     and description = 'Watch-to-Earn episode reward'
     and created_at >= v_day_start;
  if coalesce(v_count, 0) >= 10 then
    return jsonb_build_object('ok', false, 'code', 'DAILY_LIMIT_REACHED');
  end if;

  v_ledger_key := 'watch-earn:' || v_session.session_id::text;

  -- Create an empty wallet only. Claiming a mission must not grant a starter balance.
  insert into public.user_wallets(user_id, display_name, purchased_coins, bonus_coins)
  values (p_user_id, 'NEXORA Viewer', 0, 0)
  on conflict (user_id) do nothing;

  -- The unique ledger key is the idempotency gate. Never increment the wallet
  -- unless this transaction actually creates the corresponding ledger row.
  insert into public.nexora_wallet_ledger(
    user_id, transaction_key, entry_type, purchased_delta, bonus_delta, description
  )
  values (
    p_user_id, v_ledger_key, 'reward_credit', 0, v_session.reward_amount,
    'Watch-to-Earn episode reward'
  )
  on conflict (user_id, transaction_key) do nothing
  returning transaction_key into v_inserted_key;

  if v_inserted_key is null then
    update public.nexora_watch_earn_sessions
       set claimed_at = coalesce(claimed_at, now())
     where session_id = p_session_id;
    return jsonb_build_object('ok', true, 'duplicate', true,
      'credited', v_session.reward_amount, 'cycle', v_session.cycle_number);
  end if;

  update public.user_wallets
     set bonus_coins = bonus_coins + v_session.reward_amount,
         updated_at = now()
   where user_id = p_user_id;

  update public.nexora_watch_earn_sessions
     set claimed_at = now()
   where session_id = p_session_id;

  return jsonb_build_object('ok', true, 'duplicate', false,
    'credited', v_session.reward_amount, 'cycle', v_session.cycle_number,
    'completedCycles', coalesce(v_count, 0) + 1);
end;
$$;

revoke all on function public.nexora_claim_watch_earn(text, uuid) from public, anon, authenticated;
grant execute on function public.nexora_claim_watch_earn(text, uuid) to service_role;

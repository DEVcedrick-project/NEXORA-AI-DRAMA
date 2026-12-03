-- Bind each AdMob SSV reward to the exact placement and amount issued for its nonce.
-- Existing sessions default to the legacy five-coin unit so callbacks from older
-- installed APKs remain valid during rollout.
alter table public.nexora_ad_reward_sessions
  add column if not exists ad_unit_id text not null
    default 'ca-app-pub-4497851143738030/9184937369',
  add column if not exists reward_amount integer not null default 5;

alter table public.nexora_ad_reward_sessions
  drop constraint if exists nexora_ad_reward_sessions_unit_reward_check;
alter table public.nexora_ad_reward_sessions
  add constraint nexora_ad_reward_sessions_unit_reward_check
  check (
    reward_amount in (5, 20)
    and (
      (ad_unit_id = 'ca-app-pub-4497851143738030/7456409377' and reward_amount = 20)
      or
      (ad_unit_id <> 'ca-app-pub-4497851143738030/7456409377' and reward_amount = 5)
    )
  ) not valid;
alter table public.nexora_ad_reward_sessions
  validate constraint nexora_ad_reward_sessions_unit_reward_check;

create or replace function public.nexora_credit_verified_ad_reward(
  p_user_id text,
  p_nonce text,
  p_transaction_id text,
  p_reward_amount integer,
  p_ad_unit_id text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_session public.nexora_ad_reward_sessions%rowtype;
  v_daily_count integer;
  v_day_start timestamptz := (date_trunc('day', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila');
  v_inserted_id uuid;
begin
  if p_user_id is null or length(p_user_id) < 1 or length(p_user_id) > 128
     or p_nonce is null or length(p_nonce) < 20 or length(p_nonce) > 128
     or p_transaction_id is null or length(p_transaction_id) < 8 or length(p_transaction_id) > 200
     or p_ad_unit_id is null or length(p_ad_unit_id) < 20 or length(p_ad_unit_id) > 100
     or p_reward_amount not in (5, 20) then
    raise exception 'Invalid verified ad reward' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_user_id));

  select * into v_session
    from public.nexora_ad_reward_sessions
   where nonce = p_nonce and user_id = p_user_id
   for update;
  if not found then
    raise exception 'Reward session not found' using errcode = '22023';
  end if;

  if p_reward_amount <> v_session.reward_amount or p_ad_unit_id <> v_session.ad_unit_id then
    raise exception 'Verified AdMob callback does not match its issued reward session' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.nexora_wallet_ledger
     where user_id = p_user_id and transaction_key = 'admob:' || p_transaction_id
  ) then
    return jsonb_build_object('ok', true, 'duplicate', true, 'credited', 0);
  end if;

  if v_session.consumed_at is not null then
    if v_session.transaction_id = p_transaction_id then
      return jsonb_build_object('ok', true, 'duplicate', true, 'credited', 0);
    end if;
    raise exception 'Reward session already used' using errcode = '22023';
  end if;
  if v_session.expires_at < now() then
    raise exception 'Reward session expired' using errcode = '22023';
  end if;

  insert into public.user_wallets(user_id, display_name, purchased_coins, bonus_coins)
  values (p_user_id, 'NEXORA Viewer', 0, 0)
  on conflict (user_id) do nothing;
  perform 1 from public.user_wallets where user_id = p_user_id for update;

  select count(*)::integer into v_daily_count
    from public.nexora_wallet_ledger
   where user_id = p_user_id
     and entry_type = 'reward_credit'
     and description = 'Verified AdMob rewarded ad'
     and created_at >= v_day_start;

  if coalesce(v_daily_count, 0) >= 5 then
    update public.nexora_ad_reward_sessions
       set consumed_at = now(), transaction_id = p_transaction_id
     where nonce = p_nonce;
    return jsonb_build_object('ok', true, 'credited', 0,
      'dailyLimitReached', true, 'dailyAdCount', v_daily_count);
  end if;

  insert into public.nexora_wallet_ledger(
    user_id, transaction_key, entry_type, purchased_delta, bonus_delta, description
  )
  values (
    p_user_id, 'admob:' || p_transaction_id, 'reward_credit', 0,
    p_reward_amount, 'Verified AdMob rewarded ad'
  )
  on conflict (user_id, transaction_key) do nothing
  returning id into v_inserted_id;

  if v_inserted_id is null then
    return jsonb_build_object('ok', true, 'duplicate', true, 'credited', 0);
  end if;

  update public.user_wallets
     set bonus_coins = bonus_coins + p_reward_amount, updated_at = now()
   where user_id = p_user_id;

  update public.nexora_ad_reward_sessions
     set consumed_at = now(), transaction_id = p_transaction_id
   where nonce = p_nonce;

  return jsonb_build_object('ok', true, 'credited', p_reward_amount,
    'dailyAdCount', coalesce(v_daily_count, 0) + 1);
end;
$$;

revoke all on function public.nexora_credit_verified_ad_reward(text, text, text, integer, text) from public, anon, authenticated;
grant execute on function public.nexora_credit_verified_ad_reward(text, text, text, integer, text) to service_role;

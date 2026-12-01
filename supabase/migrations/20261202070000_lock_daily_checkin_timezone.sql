-- Lock each account to one IANA timezone for daily check-in boundaries.
-- Without this preference, a client can change its timezone between claims
-- and claim twice around UTC date boundaries.
create table if not exists public.nexora_daily_checkin_settings (
  user_id text primary key,
  timezone text not null,
  created_at timestamptz not null default now(),
  check (length(timezone) between 1 and 64)
);
alter table public.nexora_daily_checkin_settings enable row level security;
alter table public.nexora_daily_checkin_settings force row level security;
revoke all on public.nexora_daily_checkin_settings from public, anon, authenticated;
grant all on public.nexora_daily_checkin_settings to service_role;

create or replace function public.nexora_daily_checkin_status(p_user_id text, p_timezone text default 'UTC')
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_today date; v_last_date date; v_last_streak smallint; v_streak smallint;
  v_claimed boolean := false; v_reward integer; v_timezone text;
begin
  if p_user_id is null or length(p_user_id) < 1 or length(p_user_id) > 128 then raise exception 'Invalid user'; end if;
  select timezone into v_timezone from public.nexora_daily_checkin_settings where user_id = p_user_id;
  if not found then v_timezone := p_timezone; end if;
  if v_timezone is null or length(v_timezone) > 64 or not exists (select 1 from pg_timezone_names where name = v_timezone) then v_timezone := 'UTC'; end if;
  v_today := (now() at time zone v_timezone)::date;
  select local_date, streak_day into v_last_date, v_last_streak from public.nexora_daily_checkins
   where user_id = p_user_id order by local_date desc limit 1;
  v_claimed := coalesce(v_last_date = v_today, false);
  if v_claimed then v_streak := v_last_streak;
  elsif v_last_date = v_today - 1 then v_streak := case when v_last_streak >= 7 then 1 else v_last_streak + 1 end;
  else v_streak := 1; end if;
  v_reward := (array[15,20,25,30,40,50,100])[v_streak];
  return jsonb_build_object('ok', true, 'claimedToday', v_claimed, 'streakDay', v_streak, 'nextRewardCoins', v_reward);
end;
$$;

create or replace function public.nexora_claim_daily_checkin(p_user_id text, p_timezone text default 'UTC')
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_today date; v_status jsonb; v_streak smallint; v_reward integer; v_wallet public.user_wallets%rowtype;
begin
  if p_user_id is null or length(p_user_id) < 1 or length(p_user_id) > 128 then raise exception 'Invalid user'; end if;
  if p_timezone is null or length(p_timezone) > 64 or not exists (select 1 from pg_timezone_names where name = p_timezone) then p_timezone := 'UTC'; end if;
  -- First successful claim fixes the timezone for this account. Later client
  -- timezone changes cannot move the account across local-date boundaries.
  insert into public.nexora_daily_checkin_settings(user_id, timezone)
  values (p_user_id, p_timezone) on conflict (user_id) do nothing;
  select timezone into p_timezone from public.nexora_daily_checkin_settings where user_id = p_user_id;
  v_today := (now() at time zone p_timezone)::date;
  insert into public.user_wallets(user_id, display_name, purchased_coins, bonus_coins)
  values (p_user_id, 'NEXORA Viewer', 0, 60) on conflict (user_id) do nothing;
  select * into v_wallet from public.user_wallets where user_id = p_user_id for update;
  v_status := public.nexora_daily_checkin_status(p_user_id, p_timezone);
  if coalesce((v_status->>'claimedToday')::boolean, false) then
    return v_status || jsonb_build_object('alreadyClaimed', true, 'purchasedCoins', v_wallet.purchased_coins, 'bonusCoins', v_wallet.bonus_coins);
  end if;
  v_streak := (v_status->>'streakDay')::smallint;
  v_reward := (v_status->>'nextRewardCoins')::integer;
  insert into public.nexora_daily_checkins(user_id, local_date, streak_day, reward_coins)
  values (p_user_id, v_today, v_streak, v_reward) on conflict (user_id, local_date) do nothing;
  if not found then
    return jsonb_build_object('ok', true, 'alreadyClaimed', true, 'claimedToday', true, 'streakDay', v_streak,
      'purchasedCoins', v_wallet.purchased_coins, 'bonusCoins', v_wallet.bonus_coins);
  end if;
  update public.user_wallets set bonus_coins = bonus_coins + v_reward, updated_at = now()
   where user_id = p_user_id returning * into v_wallet;
  insert into public.nexora_wallet_ledger(user_id, transaction_key, entry_type, purchased_delta, bonus_delta, description)
  values (p_user_id, 'daily-checkin:' || v_today::text, 'reward_credit', 0, v_reward, 'Daily check-in reward · Day ' || v_streak::text)
  on conflict (user_id, transaction_key) do nothing;
  return jsonb_build_object('ok', true, 'alreadyClaimed', false, 'claimedToday', true, 'streakDay', v_streak,
    'rewardCoins', v_reward, 'purchasedCoins', v_wallet.purchased_coins, 'bonusCoins', v_wallet.bonus_coins);
end;
$$;

revoke all on function public.nexora_daily_checkin_status(text, text) from public, anon, authenticated;
revoke all on function public.nexora_claim_daily_checkin(text, text) from public, anon, authenticated;
grant execute on function public.nexora_daily_checkin_status(text, text) to service_role;
grant execute on function public.nexora_claim_daily_checkin(text, text) to service_role;

-- Server-authoritative NEXORA wallet and episode entitlement operations.
-- All writes are exposed only through the Firebase-token-verifying Edge Function.
create table if not exists public.nexora_wallet_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  transaction_key text not null,
  entry_type text not null check (entry_type in ('welcome_credit','coin_unlock','reward_credit','purchase_credit','admin_adjustment')),
  purchased_delta integer not null default 0,
  bonus_delta integer not null default 0,
  series_id text,
  episode_number integer,
  description text not null,
  created_at timestamptz not null default now(),
  constraint nexora_wallet_ledger_user_transaction_unique unique (user_id, transaction_key)
);
create index if not exists nexora_wallet_ledger_user_created_idx
  on public.nexora_wallet_ledger(user_id, created_at desc);

alter table public.nexora_wallet_ledger enable row level security;
revoke all on public.nexora_wallet_ledger from public, anon, authenticated;
grant all on public.nexora_wallet_ledger to service_role;

create or replace function public.nexora_get_wallet(p_user_id text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_wallet public.user_wallets%rowtype;
  v_unlocks jsonb;
begin
  if p_user_id is null or length(p_user_id) < 1 or length(p_user_id) > 128 then
    raise exception 'Invalid user';
  end if;

  insert into public.user_wallets(user_id, display_name, purchased_coins, bonus_coins)
  values (p_user_id, 'NEXORA Viewer', 0, 60)
  on conflict (user_id) do nothing;

  select * into v_wallet
    from public.user_wallets
   where user_id = p_user_id
   for update;

  select coalesce(jsonb_object_agg(episode_key, true), '{}'::jsonb)
    into v_unlocks
    from public.unlocked_episodes
   where user_id = p_user_id;

  return jsonb_build_object(
    'purchasedCoins', v_wallet.purchased_coins,
    'bonusCoins', v_wallet.bonus_coins,
    'isVip', v_wallet.is_vip and (v_wallet.vip_expires_at = 0 or v_wallet.vip_expires_at > (extract(epoch from now()) * 1000)::bigint),
    'vipExpiresAt', v_wallet.vip_expires_at,
    'vipPlanLabel', coalesce(v_wallet.vip_plan_label, ''),
    'unlockedEpisodes', v_unlocks
  );
end;
$$;

create or replace function public.nexora_unlock_episode_with_coins(
  p_user_id text,
  p_series_id text,
  p_episode_number integer
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_wallet public.user_wallets%rowtype;
  v_episode_key text;
  v_existing boolean;
  v_bonus_spent integer;
  v_purchased_spent integer;
begin
  if p_user_id is null or length(p_user_id) < 1 or length(p_user_id) > 128
     or p_series_id is null or length(p_series_id) < 1 or length(p_series_id) > 200
     or p_episode_number is null or p_episode_number < 1 or p_episode_number > 10000 then
    raise exception 'Invalid unlock request' using errcode = '22023';
  end if;

  if p_episode_number <= 3 then
    return jsonb_build_object('ok', true, 'free', true);
  end if;

  if not exists (
    select 1 from public.ai_dramas d
    join public.ai_drama_episodes e on e.drama_id = d.id
    where d.id = p_series_id and d.status = 'published'
      and e.episode_number = p_episode_number and e.status = 'published'
  ) then
    raise exception 'Published episode not found' using errcode = '22023';
  end if;

  insert into public.user_wallets(user_id, display_name, purchased_coins, bonus_coins)
  values (p_user_id, 'NEXORA Viewer', 0, 60)
  on conflict (user_id) do nothing;

  select * into v_wallet
    from public.user_wallets
   where user_id = p_user_id
   for update;

  v_episode_key := p_series_id || '_ep' || p_episode_number::text;
  select exists (
    select 1 from public.unlocked_episodes
    where user_id = p_user_id and episode_key = v_episode_key
  ) into v_existing;

  if v_existing then
    return jsonb_build_object(
      'ok', true, 'alreadyUnlocked', true,
      'purchasedCoins', v_wallet.purchased_coins,
      'bonusCoins', v_wallet.bonus_coins
    );
  end if;

  if v_wallet.is_vip and (v_wallet.vip_expires_at = 0 or v_wallet.vip_expires_at > (extract(epoch from now()) * 1000)::bigint) then
    insert into public.unlocked_episodes(user_id, episode_key, series_id, episode_num)
    values (p_user_id, v_episode_key, p_series_id, p_episode_number)
    on conflict (user_id, episode_key) do nothing;
    return jsonb_build_object('ok', true, 'vip', true);
  end if;

  if (v_wallet.purchased_coins + v_wallet.bonus_coins) < 30 then
    return jsonb_build_object('ok', false, 'reason', 'INSUFFICIENT_COINS',
      'purchasedCoins', v_wallet.purchased_coins, 'bonusCoins', v_wallet.bonus_coins);
  end if;

  v_bonus_spent := least(v_wallet.bonus_coins, 30);
  v_purchased_spent := 30 - v_bonus_spent;

  update public.user_wallets
     set bonus_coins = bonus_coins - v_bonus_spent,
         purchased_coins = purchased_coins - v_purchased_spent,
         updated_at = now()
   where user_id = p_user_id
   returning * into v_wallet;

  insert into public.unlocked_episodes(user_id, episode_key, series_id, episode_num)
  values (p_user_id, v_episode_key, p_series_id, p_episode_number)
  on conflict (user_id, episode_key) do nothing;

  insert into public.nexora_wallet_ledger(
    user_id, transaction_key, entry_type, purchased_delta, bonus_delta,
    series_id, episode_number, description
  ) values (
    p_user_id, 'unlock:' || v_episode_key, 'coin_unlock',
    -v_purchased_spent, -v_bonus_spent, p_series_id, p_episode_number,
    'Unlocked episode ' || p_episode_number::text
  ) on conflict (user_id, transaction_key) do nothing;

  return jsonb_build_object(
    'ok', true, 'unlocked', true,
    'purchasedCoins', v_wallet.purchased_coins,
    'bonusCoins', v_wallet.bonus_coins
  );
end;
$$;

revoke all on function public.nexora_get_wallet(text) from public, anon, authenticated;
revoke all on function public.nexora_unlock_episode_with_coins(text, text, integer) from public, anon, authenticated;
grant execute on function public.nexora_get_wallet(text) to service_role;
grant execute on function public.nexora_unlock_episode_with_coins(text, text, integer) to service_role;

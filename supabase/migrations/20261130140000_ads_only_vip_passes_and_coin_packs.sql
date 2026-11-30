-- Account-bound, server-verified rewarded-ad progress, passes, and ad-earned coin packs.
create table if not exists public.nexora_ad_reward_progress (
  user_id text primary key,
  verified_ad_count integer not null default 0 check (verified_ad_count >= 0),
  claimed_binge_pass_at timestamptz,
  claimed_vip_pass_at timestamptz,
  claimed_coin_packs jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.nexora_ad_reward_progress enable row level security;
alter table public.nexora_ad_reward_progress force row level security;
revoke all on public.nexora_ad_reward_progress from public, anon, authenticated;
grant all on public.nexora_ad_reward_progress to service_role;

-- Count only rows written by the existing AdMob SSV RPC after signature/session checks.
create or replace function public.nexora_track_verified_ad_reward()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.entry_type = 'reward_credit'
     and new.description = 'Verified AdMob rewarded ad'
     and new.bonus_delta = 5
     and new.purchased_delta = 0 then
    insert into public.nexora_ad_reward_progress(user_id, verified_ad_count)
    values (new.user_id, 1)
    on conflict (user_id) do update
      set verified_ad_count = public.nexora_ad_reward_progress.verified_ad_count + 1,
          updated_at = now();
  end if;
  return new;
end;
$$;
revoke all on function public.nexora_track_verified_ad_reward() from public, anon, authenticated;
drop trigger if exists nexora_track_verified_ad_reward on public.nexora_wallet_ledger;
create trigger nexora_track_verified_ad_reward
after insert on public.nexora_wallet_ledger
for each row execute function public.nexora_track_verified_ad_reward();

create or replace function public.nexora_get_ad_reward_progress(p_user_id text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_progress public.nexora_ad_reward_progress%rowtype;
begin
  if p_user_id is null or length(p_user_id) < 1 or length(p_user_id) > 128 then
    raise exception 'Invalid user' using errcode = '22023';
  end if;
  insert into public.nexora_ad_reward_progress(user_id) values (p_user_id)
  on conflict (user_id) do nothing;
  select * into v_progress from public.nexora_ad_reward_progress where user_id = p_user_id;
  return jsonb_build_object(
    'verifiedAdCount', v_progress.verified_ad_count,
    'claimedBingePass', v_progress.claimed_binge_pass_at is not null,
    'claimedVipPass', v_progress.claimed_vip_pass_at is not null,
    'claimedCoinPacks', v_progress.claimed_coin_packs
  );
end;
$$;

create or replace function public.nexora_claim_ad_pass(p_user_id text, p_pass_id text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_progress public.nexora_ad_reward_progress%rowtype;
  v_wallet public.user_wallets%rowtype;
  v_required integer;
  v_duration_ms bigint;
  v_label text;
  v_expiry bigint;
  v_bonus integer := 0;
  v_now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
begin
  if p_user_id is null or length(p_user_id) < 1 or length(p_user_id) > 128
     or p_pass_id not in ('binge_3d', 'vip_7d') then
    raise exception 'Invalid ad pass claim' using errcode = '22023';
  end if;
  insert into public.nexora_ad_reward_progress(user_id) values (p_user_id) on conflict do nothing;
  select * into v_progress from public.nexora_ad_reward_progress where user_id = p_user_id for update;
  v_required := case when p_pass_id = 'binge_3d' then 7 else 15 end;
  if v_progress.verified_ad_count < v_required then
    return jsonb_build_object('ok', false, 'reason', 'INSUFFICIENT_ADS',
      'verifiedAdCount', v_progress.verified_ad_count, 'requiredAds', v_required);
  end if;
  if (p_pass_id = 'binge_3d' and v_progress.claimed_binge_pass_at is not null)
     or (p_pass_id = 'vip_7d' and v_progress.claimed_vip_pass_at is not null) then
    return jsonb_build_object('ok', true, 'alreadyClaimed', true);
  end if;

  insert into public.user_wallets(user_id, display_name, purchased_coins, bonus_coins)
  values (p_user_id, 'NEXORA Viewer', 0, 60) on conflict (user_id) do nothing;
  select * into v_wallet from public.user_wallets where user_id = p_user_id for update;
  if v_wallet.is_vip and v_wallet.vip_expires_at = 0 then
    return jsonb_build_object('ok', false, 'reason', 'ALREADY_PERMANENT_VIP');
  end if;

  if p_pass_id = 'binge_3d' then
    v_duration_ms := 3 * 24 * 60 * 60 * 1000;
    v_label := '3-Day Binge Pass';
    update public.nexora_ad_reward_progress set claimed_binge_pass_at = now(), updated_at = now()
      where user_id = p_user_id;
  else
    v_duration_ms := 7 * 24 * 60 * 60 * 1000;
    v_label := '7-Day VIP Pass';
    v_bonus := 150;
    update public.nexora_ad_reward_progress set claimed_vip_pass_at = now(), updated_at = now()
      where user_id = p_user_id;
  end if;

  v_expiry := greatest(v_now_ms, coalesce(nullif(v_wallet.vip_expires_at, 0), v_now_ms)) + v_duration_ms;
  update public.user_wallets
    set is_vip = true, vip_expires_at = v_expiry, vip_plan_label = v_label,
        bonus_coins = bonus_coins + v_bonus, updated_at = now()
    where user_id = p_user_id;

  insert into public.nexora_wallet_ledger(user_id, transaction_key, entry_type, purchased_delta, bonus_delta, description)
  values (p_user_id, 'adpass:' || p_pass_id, 'reward_credit', 0, v_bonus, v_label || ' claimed with verified ads')
  on conflict (user_id, transaction_key) do nothing;

  return jsonb_build_object('ok', true, 'passId', p_pass_id, 'vipExpiresAt', v_expiry, 'bonusCoins', v_bonus);
end;
$$;

create or replace function public.nexora_claim_ad_coin_pack(p_user_id text, p_pack_id text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_progress public.nexora_ad_reward_progress%rowtype;
  v_required integer;
  v_purchased integer;
  v_bonus integer;
  v_label text;
begin
  if p_user_id is null or length(p_user_id) < 1 or length(p_user_id) > 128
     or p_pack_id not in ('starter', 'coins_300', 'coins_650', 'coins_1600') then
    raise exception 'Invalid ad coin pack claim' using errcode = '22023';
  end if;
  select * into v_progress from public.nexora_ad_reward_progress where user_id = p_user_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'INSUFFICIENT_ADS', 'requiredAds', 2);
  end if;
  case p_pack_id
    when 'starter' then v_required := 2; v_purchased := 100; v_bonus := 60; v_label := 'Starter Bundle';
    when 'coins_300' then v_required := 4; v_purchased := 300; v_bonus := 30; v_label := '300 Coin Pack';
    when 'coins_650' then v_required := 8; v_purchased := 650; v_bonus := 100; v_label := '650 Coin Pack';
    else v_required := 15; v_purchased := 1600; v_bonus := 350; v_label := '1,600 Coin Pack';
  end case;
  if v_progress.verified_ad_count < v_required then
    return jsonb_build_object('ok', false, 'reason', 'INSUFFICIENT_ADS',
      'verifiedAdCount', v_progress.verified_ad_count, 'requiredAds', v_required);
  end if;
  if coalesce((v_progress.claimed_coin_packs ->> p_pack_id)::boolean, false) then
    return jsonb_build_object('ok', true, 'alreadyClaimed', true);
  end if;

  insert into public.user_wallets(user_id, display_name, purchased_coins, bonus_coins)
  values (p_user_id, 'NEXORA Viewer', 0, 60) on conflict (user_id) do nothing;
  update public.user_wallets
    set purchased_coins = purchased_coins + v_purchased,
        bonus_coins = bonus_coins + v_bonus, updated_at = now()
    where user_id = p_user_id;
  update public.nexora_ad_reward_progress
    set claimed_coin_packs = jsonb_set(claimed_coin_packs, array[p_pack_id], 'true'::jsonb, true),
        updated_at = now()
    where user_id = p_user_id;
  insert into public.nexora_wallet_ledger(user_id, transaction_key, entry_type, purchased_delta, bonus_delta, description)
  values (p_user_id, 'adpack:' || p_pack_id, 'purchase_credit', v_purchased, v_bonus, v_label || ' earned with verified ads')
  on conflict (user_id, transaction_key) do nothing;
  return jsonb_build_object('ok', true, 'packId', p_pack_id, 'purchasedCoins', v_purchased, 'bonusCoins', v_bonus);
end;
$$;

revoke all on function public.nexora_get_ad_reward_progress(text) from public, anon, authenticated;
revoke all on function public.nexora_claim_ad_pass(text, text) from public, anon, authenticated;
revoke all on function public.nexora_claim_ad_coin_pack(text, text) from public, anon, authenticated;
grant execute on function public.nexora_get_ad_reward_progress(text) to service_role;
grant execute on function public.nexora_claim_ad_pass(text, text) to service_role;
grant execute on function public.nexora_claim_ad_coin_pack(text, text) to service_role;

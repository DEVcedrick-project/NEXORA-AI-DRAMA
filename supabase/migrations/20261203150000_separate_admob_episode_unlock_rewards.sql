-- Separate verified AdMob episode-unlock sessions from the profile +5 coin reward.
alter table public.nexora_ad_reward_sessions
  add column if not exists purpose text not null default 'coins'
    check (purpose in ('coins', 'episode_unlock')),
  add column if not exists series_id text,
  add column if not exists episode_number integer;

-- The repository's original session-table migration predates ad_unit_id
-- and reward_amount. Add them idempotently so a clean migration replay works,
-- while retaining any values already present in a manually upgraded project.
alter table public.nexora_ad_reward_sessions
  add column if not exists ad_unit_id text,
  add column if not exists reward_amount integer;

-- Remove the previous constraint before normalizing historical rows. The old
-- rewarded unit is retained only as legacy metadata; the Edge Function no
-- longer accepts it for new reward sessions or production SSV credits.
alter table public.nexora_ad_reward_sessions
  drop constraint if exists nexora_ad_reward_sessions_unit_reward_check;

update public.nexora_ad_reward_sessions
   set ad_unit_id = coalesce(ad_unit_id, 'ca-app-pub-4497851143738030/9184937369'),
       reward_amount = coalesce(reward_amount, 5)
 where ad_unit_id is null or reward_amount is null;

alter table public.nexora_ad_reward_sessions
  alter column ad_unit_id set default 'ca-app-pub-4497851143738030/8164219916',
  alter column reward_amount set default 5,
  alter column ad_unit_id set not null,
  alter column reward_amount set not null;

alter table public.nexora_ad_reward_sessions
  add constraint nexora_ad_reward_sessions_unit_reward_check
  check (
    (ad_unit_id = 'ca-app-pub-4497851143738030/8164219916' and reward_amount = 5)
    or (ad_unit_id = 'ca-app-pub-4497851143738030/9389671677' and reward_amount = 1)
    or (ad_unit_id not in (
      'ca-app-pub-4497851143738030/8164219916',
      'ca-app-pub-4497851143738030/9389671677'
    ) and reward_amount in (5, 20))
  );

alter table public.nexora_ad_reward_sessions
  drop constraint if exists nexora_ad_reward_sessions_episode_target_check;
alter table public.nexora_ad_reward_sessions
  add constraint nexora_ad_reward_sessions_episode_target_check
  check (
    (purpose = 'coins' and series_id is null and episode_number is null)
    or
    (purpose = 'episode_unlock' and series_id is not null
      and length(series_id) between 1 and 200
      and episode_number is not null and episode_number between 4 and 10000)
  );

create index if not exists nexora_ad_reward_sessions_episode_target_idx
  on public.nexora_ad_reward_sessions(user_id, series_id, episode_number)
  where purpose = 'episode_unlock';

-- Replace the existing coin-credit RPC with a purpose guard. This prevents an
-- episode-unlock session from ever entering the +5 coin wallet path.
create or replace function public.nexora_credit_verified_ad_reward(
  p_user_id text, p_nonce text, p_transaction_id text, p_reward_amount integer
) returns jsonb
language plpgsql security definer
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
     or p_reward_amount <> 5 then
    raise exception 'Invalid verified coin reward' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_user_id));
  select * into v_session from public.nexora_ad_reward_sessions
   where nonce = p_nonce and user_id = p_user_id for update;
  if not found or v_session.purpose <> 'coins'
     or v_session.ad_unit_id <> 'ca-app-pub-4497851143738030/8164219916'
     or v_session.reward_amount <> 5 then
    raise exception 'Coin reward session not found or wrong unit, amount, or purpose' using errcode = '22023';
  end if;

  if exists (select 1 from public.nexora_wallet_ledger
      where user_id = p_user_id and transaction_key = 'admob:' || p_transaction_id) then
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
  values (p_user_id, 'NEXORA Viewer', 0, 0) on conflict (user_id) do nothing;
  perform 1 from public.user_wallets where user_id = p_user_id for update;

  select count(*)::integer into v_daily_count from public.nexora_wallet_ledger
   where user_id = p_user_id and entry_type = 'reward_credit'
     and description = 'Verified AdMob rewarded ad' and created_at >= v_day_start;
  if coalesce(v_daily_count, 0) >= 5 then
    update public.nexora_ad_reward_sessions set consumed_at = now(), transaction_id = p_transaction_id
     where nonce = p_nonce;
    return jsonb_build_object('ok', true, 'credited', 0, 'dailyLimitReached', true, 'dailyAdCount', v_daily_count);
  end if;

  insert into public.nexora_wallet_ledger(user_id, transaction_key, entry_type, purchased_delta, bonus_delta, description)
  values (p_user_id, 'admob:' || p_transaction_id, 'reward_credit', 0, 5, 'Verified AdMob rewarded ad')
  on conflict (user_id, transaction_key) do nothing returning id into v_inserted_id;
  if v_inserted_id is null then return jsonb_build_object('ok', true, 'duplicate', true, 'credited', 0); end if;

  update public.user_wallets set bonus_coins = bonus_coins + 5, updated_at = now()
   where user_id = p_user_id;
  update public.nexora_ad_reward_sessions set consumed_at = now(), transaction_id = p_transaction_id
   where nonce = p_nonce;
  return jsonb_build_object('ok', true, 'credited', 5, 'dailyAdCount', coalesce(v_daily_count, 0) + 1);
end;
$$;
revoke all on function public.nexora_credit_verified_ad_reward(text, text, text, integer) from public, anon, authenticated;
grant execute on function public.nexora_credit_verified_ad_reward(text, text, text, integer) to service_role;

-- Retire the previous five-argument RPC overload. It accepted the old 20-coin
-- unit and must not remain callable by the Edge Function's service role.
do $$
begin
  if to_regprocedure('public.nexora_credit_verified_ad_reward(text,text,text,integer,text)') is not null then
    execute 'revoke all on function public.nexora_credit_verified_ad_reward(text, text, text, integer, text) from public, anon, authenticated, service_role';
  end if;
end;
$$;

-- Grant only the episode entitlement bound into the one-time session. No wallet
-- balance changes occur. The existing account-scoped unlock table is authoritative.
create or replace function public.nexora_unlock_episode_with_verified_ad(
  p_user_id text, p_nonce text, p_transaction_id text, p_reward_amount integer
) returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_session public.nexora_ad_reward_sessions%rowtype;
  v_episode_key text;
  v_existing boolean;
begin
  if p_user_id is null or length(p_user_id) < 1 or length(p_user_id) > 128
     or p_nonce is null or length(p_nonce) < 20 or length(p_nonce) > 128
     or p_transaction_id is null or length(p_transaction_id) < 8 or length(p_transaction_id) > 200
     or p_reward_amount <> 1 then
    raise exception 'Invalid verified episode reward' using errcode = '22023';
  end if;

  select * into v_session
    from public.nexora_ad_reward_sessions
   where nonce = p_nonce and user_id = p_user_id
   for update;
  if not found or v_session.purpose <> 'episode_unlock'
     or v_session.ad_unit_id <> 'ca-app-pub-4497851143738030/9389671677'
     or v_session.reward_amount <> 1
     or v_session.series_id is null or v_session.episode_number < 4 then
    raise exception 'Episode reward session is invalid or wrong unit, amount, or purpose' using errcode = '22023';
  end if;
  if v_session.consumed_at is not null then
    if v_session.transaction_id = p_transaction_id then
      return jsonb_build_object('ok', true, 'duplicate', true, 'unlocked', true,
        'seriesId', v_session.series_id, 'episodeNumber', v_session.episode_number);
    end if;
    raise exception 'Episode reward session already used' using errcode = '22023';
  end if;
  if v_session.expires_at < now() then
    raise exception 'Episode reward session expired' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.nexora_ad_reward_sessions
    where transaction_id = p_transaction_id and nonce <> p_nonce
  ) then
    return jsonb_build_object('ok', true, 'duplicate', true, 'unlocked', false);
  end if;

  if not exists (
    select 1 from public.ai_dramas d
    join public.ai_drama_episodes e on e.drama_id = d.id
    where d.id::text = v_session.series_id and d.status = 'published'
      and e.episode_number = v_session.episode_number and e.status = 'published'
  ) then
    raise exception 'Published episode not found' using errcode = '22023';
  end if;

  v_episode_key := v_session.series_id || '_ep' || v_session.episode_number::text;
  select exists (
    select 1 from public.unlocked_episodes
    where user_id = p_user_id and episode_key = v_episode_key
  ) into v_existing;

  if not v_existing then
    insert into public.unlocked_episodes(user_id, episode_key, series_id, episode_num)
    values (p_user_id, v_episode_key, v_session.series_id, v_session.episode_number)
    on conflict (user_id, episode_key) do nothing;

    insert into public.nexora_wallet_ledger(
      user_id, transaction_key, entry_type, purchased_delta, bonus_delta,
      series_id, episode_number, description
    ) values (
      p_user_id, 'admob_episode:' || p_transaction_id, 'reward_credit', 0, 0,
      v_session.series_id, v_session.episode_number,
      'Verified AdMob episode unlock'
    ) on conflict (user_id, transaction_key) do nothing;
  end if;

  update public.nexora_ad_reward_sessions
     set consumed_at = now(), transaction_id = p_transaction_id
   where nonce = p_nonce;

  return jsonb_build_object('ok', true, 'unlocked', true, 'alreadyUnlocked', v_existing,
    'seriesId', v_session.series_id, 'episodeNumber', v_session.episode_number);
end;
$$;
revoke all on function public.nexora_unlock_episode_with_verified_ad(text, text, text, integer) from public, anon, authenticated;
grant execute on function public.nexora_unlock_episode_with_verified_ad(text, text, text, integer) to service_role;

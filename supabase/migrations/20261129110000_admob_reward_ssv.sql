-- One-time AdMob SSV reward sessions and idempotent server-side reward credits.
create table if not exists public.nexora_ad_reward_sessions (
  nonce text primary key,
  user_id text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  consumed_at timestamptz,
  transaction_id text unique
);
create index if not exists nexora_ad_reward_sessions_user_created_idx
  on public.nexora_ad_reward_sessions(user_id, created_at desc);
alter table public.nexora_ad_reward_sessions enable row level security;
revoke all on public.nexora_ad_reward_sessions from public, anon, authenticated;
grant all on public.nexora_ad_reward_sessions to service_role;

create or replace function public.nexora_credit_verified_ad_reward(
  p_user_id text, p_nonce text, p_transaction_id text, p_reward_amount integer
) returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_session public.nexora_ad_reward_sessions%rowtype;
  v_existing boolean;
begin
  if p_user_id is null or length(p_user_id) < 1 or length(p_user_id) > 128
     or p_nonce is null or length(p_nonce) < 20 or length(p_nonce) > 128
     or p_transaction_id is null or length(p_transaction_id) < 8 or length(p_transaction_id) > 200
     or p_reward_amount <> 10 then
    raise exception 'Invalid verified ad reward' using errcode = '22023';
  end if;

  select exists (
    select 1 from public.nexora_wallet_ledger
    where transaction_key = 'admob:' || p_transaction_id
  ) into v_existing;
  if v_existing then return jsonb_build_object('ok', true, 'duplicate', true); end if;

  select * into v_session
    from public.nexora_ad_reward_sessions
   where nonce = p_nonce and user_id = p_user_id
   for update;
  if not found or v_session.consumed_at is not null or v_session.expires_at < now() then
    raise exception 'Reward session is invalid, expired, or already used' using errcode = '22023';
  end if;

  insert into public.user_wallets(user_id, display_name, purchased_coins, bonus_coins)
  values (p_user_id, 'NEXORA Viewer', 0, 60)
  on conflict (user_id) do nothing;

  update public.user_wallets
     set bonus_coins = bonus_coins + p_reward_amount, updated_at = now()
   where user_id = p_user_id;

  insert into public.nexora_wallet_ledger(
    user_id, transaction_key, entry_type, purchased_delta, bonus_delta, description
  ) values (
    p_user_id, 'admob:' || p_transaction_id, 'reward_credit', 0, p_reward_amount,
    'Verified AdMob rewarded ad'
  );

  update public.nexora_ad_reward_sessions
     set consumed_at = now(), transaction_id = p_transaction_id
   where nonce = p_nonce;

  return jsonb_build_object('ok', true, 'credited', p_reward_amount);
end;
$$;
revoke all on function public.nexora_credit_verified_ad_reward(text, text, text, integer) from public, anon, authenticated;
grant execute on function public.nexora_credit_verified_ad_reward(text, text, text, integer) to service_role;

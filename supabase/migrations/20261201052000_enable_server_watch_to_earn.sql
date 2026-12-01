create table if not exists public.nexora_watch_earn_sessions (
  session_id uuid primary key default gen_random_uuid(),
  user_id text not null,
  cycle_number integer not null check (cycle_number between 1 and 10),
  reward_amount integer not null check (reward_amount in (10,25,40)),
  started_at timestamptz not null default now(),
  claimed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists nexora_watch_earn_user_started_idx
  on public.nexora_watch_earn_sessions(user_id, started_at desc);
alter table public.nexora_watch_earn_sessions enable row level security;
revoke all on public.nexora_watch_earn_sessions from anon, authenticated;
grant all on public.nexora_watch_earn_sessions to service_role;

create or replace function public.nexora_start_watch_earn(p_user_id text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_day_start timestamptz := (date_trunc('day', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila');
  v_count integer;
  v_active public.nexora_watch_earn_sessions%rowtype;
  v_cycle integer;
  v_reward integer;
begin
  if p_user_id is null or length(p_user_id) < 1 or length(p_user_id) > 128 then
    raise exception 'Invalid user' using errcode = '22023';
  end if;
  select * into v_active from public.nexora_watch_earn_sessions
   where user_id = p_user_id and claimed_at is null and started_at >= now() - interval '10 minutes'
   order by started_at desc limit 1 for update;
  if found then
    return jsonb_build_object('ok', true, 'sessionId', v_active.session_id,
      'cycle', v_active.cycle_number, 'reward', v_active.reward_amount,
      'startedAt', v_active.started_at, 'reused', true);
  end if;
  select count(*)::integer into v_count from public.nexora_wallet_ledger
   where user_id = p_user_id and entry_type = 'reward_credit'
     and description = 'Watch-to-Earn episode reward' and created_at >= v_day_start;
  if coalesce(v_count, 0) >= 10 then
    return jsonb_build_object('ok', false, 'code', 'DAILY_LIMIT_REACHED', 'completedCycles', v_count);
  end if;
  v_cycle := coalesce(v_count, 0) + 1;
  v_reward := case when v_cycle in (3,6) then 25 when v_cycle = 10 then 40 else 10 end;
  insert into public.nexora_watch_earn_sessions(user_id, cycle_number, reward_amount)
  values (p_user_id, v_cycle, v_reward) returning * into v_active;
  return jsonb_build_object('ok', true, 'sessionId', v_active.session_id,
    'cycle', v_cycle, 'reward', v_reward, 'startedAt', v_active.started_at, 'reused', false);
end;
$$;

create or replace function public.nexora_claim_watch_earn(p_user_id text, p_session_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_session public.nexora_watch_earn_sessions%rowtype;
  v_day_start timestamptz := (date_trunc('day', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila');
  v_count integer;
begin
  if p_user_id is null or length(p_user_id) < 1 or length(p_user_id) > 128 or p_session_id is null then
    raise exception 'Invalid watch reward session' using errcode = '22023';
  end if;
  select * into v_session from public.nexora_watch_earn_sessions
   where session_id = p_session_id and user_id = p_user_id for update;
  if not found then raise exception 'Watch reward session not found' using errcode = '22023'; end if;
  if v_session.claimed_at is not null then
    return jsonb_build_object('ok', true, 'duplicate', true, 'credited', v_session.reward_amount, 'cycle', v_session.cycle_number);
  end if;
  if v_session.started_at < now() - interval '10 minutes' then
    return jsonb_build_object('ok', false, 'code', 'SESSION_EXPIRED');
  end if;
  if now() < v_session.started_at + interval '15 seconds' then
    return jsonb_build_object('ok', false, 'code', 'TOO_EARLY',
      'waitMs', greatest(0, ceil(extract(epoch from (v_session.started_at + interval '15 seconds' - now())) * 1000)::integer));
  end if;
  select count(*)::integer into v_count from public.nexora_wallet_ledger
   where user_id = p_user_id and entry_type = 'reward_credit'
     and description = 'Watch-to-Earn episode reward' and created_at >= v_day_start;
  if coalesce(v_count, 0) >= 10 then return jsonb_build_object('ok', false, 'code', 'DAILY_LIMIT_REACHED'); end if;
  insert into public.user_wallets(user_id, display_name, purchased_coins, bonus_coins)
  values (p_user_id, 'NEXORA Viewer', 0, 60) on conflict (user_id) do nothing;
  update public.user_wallets set bonus_coins = bonus_coins + v_session.reward_amount, updated_at = now()
   where user_id = p_user_id;
  insert into public.nexora_wallet_ledger(user_id, transaction_key, entry_type, purchased_delta, bonus_delta, description)
  values (p_user_id, 'watch-earn:' || v_session.session_id::text, 'reward_credit', 0, v_session.reward_amount,
    'Watch-to-Earn episode reward') on conflict (user_id, transaction_key) do nothing;
  update public.nexora_watch_earn_sessions set claimed_at = now() where session_id = p_session_id;
  return jsonb_build_object('ok', true, 'duplicate', false, 'credited', v_session.reward_amount,
    'cycle', v_session.cycle_number, 'completedCycles', coalesce(v_count, 0) + 1);
end;
$$;
revoke all on function public.nexora_start_watch_earn(text) from public, anon, authenticated;
revoke all on function public.nexora_claim_watch_earn(text, uuid) from public, anon, authenticated;
grant execute on function public.nexora_start_watch_earn(text) to service_role;
grant execute on function public.nexora_claim_watch_earn(text, uuid) to service_role;

create or replace function public.nexora_start_watch_earn(p_user_id text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_day_start timestamptz := (date_trunc('day', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila');
  v_count integer;
  v_earned integer;
  v_active public.nexora_watch_earn_sessions%rowtype;
  v_cycle integer;
  v_reward integer;
begin
  if p_user_id is null or length(p_user_id) < 1 or length(p_user_id) > 128 then
    raise exception 'Invalid user' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext(p_user_id));
  select count(*)::integer, coalesce(sum(bonus_delta), 0)::integer into v_count, v_earned
    from public.nexora_wallet_ledger where user_id = p_user_id
      and entry_type = 'reward_credit' and description = 'Watch-to-Earn episode reward'
      and created_at >= v_day_start;
  select * into v_active from public.nexora_watch_earn_sessions
   where user_id = p_user_id and claimed_at is null
     and started_at >= v_day_start and started_at >= now() - interval '10 minutes'
   order by started_at desc limit 1 for update;
  if found then
    return jsonb_build_object('ok', true, 'sessionId', v_active.session_id, 'cycle', v_active.cycle_number,
      'reward', v_active.reward_amount, 'startedAt', v_active.started_at, 'reused', true, 'earnedToday', v_earned);
  end if;
  if coalesce(v_count, 0) >= 10 then
    return jsonb_build_object('ok', false, 'code', 'DAILY_LIMIT_REACHED', 'completedCycles', v_count, 'earnedToday', v_earned);
  end if;
  v_cycle := coalesce(v_count, 0) + 1;
  v_reward := case when v_cycle in (3,6) then 25 when v_cycle = 10 then 40 else 10 end;
  insert into public.nexora_watch_earn_sessions(user_id, cycle_number, reward_amount)
  values (p_user_id, v_cycle, v_reward) returning * into v_active;
  return jsonb_build_object('ok', true, 'sessionId', v_active.session_id, 'cycle', v_cycle,
    'reward', v_reward, 'startedAt', v_active.started_at, 'reused', false, 'earnedToday', v_earned);
end;
$$;
revoke all on function public.nexora_start_watch_earn(text) from public, anon, authenticated;
grant execute on function public.nexora_start_watch_earn(text) to service_role;
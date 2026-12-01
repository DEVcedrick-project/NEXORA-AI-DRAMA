-- Empty accounts must report claimedToday=false, not NULL.
create or replace function public.nexora_daily_checkin_status(p_user_id text, p_timezone text default 'UTC')
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_today date; v_last_date date; v_last_streak smallint; v_streak smallint;
  v_claimed boolean := false; v_reward integer;
begin
  if p_user_id is null or length(p_user_id) < 1 or length(p_user_id) > 128 then raise exception 'Invalid user'; end if;
  if p_timezone is null or length(p_timezone) > 64 or not exists (select 1 from pg_timezone_names where name = p_timezone) then p_timezone := 'UTC'; end if;
  v_today := (now() at time zone p_timezone)::date;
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
revoke all on function public.nexora_daily_checkin_status(text, text) from public, anon, authenticated;
grant execute on function public.nexora_daily_checkin_status(text, text) to service_role;
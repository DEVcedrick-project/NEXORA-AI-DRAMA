-- Only trusted server-side AdMob verification/reporting may insert ad telemetry.
-- This prevents public clients from fabricating impressions/clicks/reward events
-- through a SECURITY DEFINER RPC. Verified revenue remains server-only.
revoke all on function public.log_nexora_ad_event(text, text, numeric, text)
  from public, anon, authenticated;
grant execute on function public.log_nexora_ad_event(text, text, numeric, text)
  to service_role;

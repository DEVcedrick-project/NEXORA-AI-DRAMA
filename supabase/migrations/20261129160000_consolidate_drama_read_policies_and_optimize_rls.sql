-- NEXORA AI DRAMA: consolidate read policies and optimize owner predicates.
-- Preserve the existing owner account access and public published-catalog behavior.
-- Also prevent a published episode from being exposed when its parent drama is not published.

drop policy if exists "Public can read published dramas" on public.ai_dramas;
drop policy if exists "nexora_drama_public_read" on public.ai_dramas;
drop policy if exists "nexora_drama_owner_read" on public.ai_dramas;
create policy "nexora_drama_read_published_or_owner"
on public.ai_dramas for select to anon, authenticated
using (
  status = 'published'
  or lower(coalesce(((select auth.jwt()) ->> 'email'), '')) = 'cedrickdavebajarbausin@gmail.com'
);

drop policy if exists "Public can read published episodes" on public.ai_drama_episodes;
drop policy if exists "nexora_episode_public_read" on public.ai_drama_episodes;
drop policy if exists "nexora_episode_owner_read" on public.ai_drama_episodes;
create policy "nexora_episode_read_published_parent_or_owner"
on public.ai_drama_episodes for select to anon, authenticated
using (
  (
    status = 'published'
    and exists (
      select 1 from public.ai_dramas d
      where d.id = ai_drama_episodes.drama_id and d.status = 'published'
    )
  )
  or lower(coalesce(((select auth.jwt()) ->> 'email'), '')) = 'cedrickdavebajarbausin@gmail.com'
);

drop policy if exists "nexora_drama_owner_insert" on public.ai_dramas;
create policy "nexora_drama_owner_insert" on public.ai_dramas
for insert to authenticated
with check (lower(coalesce(((select auth.jwt()) ->> 'email'), '')) = 'cedrickdavebajarbausin@gmail.com');

drop policy if exists "nexora_drama_owner_update" on public.ai_dramas;
create policy "nexora_drama_owner_update" on public.ai_dramas
for update to authenticated
using (lower(coalesce(((select auth.jwt()) ->> 'email'), '')) = 'cedrickdavebajarbausin@gmail.com')
with check (lower(coalesce(((select auth.jwt()) ->> 'email'), '')) = 'cedrickdavebajarbausin@gmail.com');

drop policy if exists "nexora_episode_owner_insert" on public.ai_drama_episodes;
create policy "nexora_episode_owner_insert" on public.ai_drama_episodes
for insert to authenticated
with check (lower(coalesce(((select auth.jwt()) ->> 'email'), '')) = 'cedrickdavebajarbausin@gmail.com');

drop policy if exists "nexora_episode_owner_update" on public.ai_drama_episodes;
create policy "nexora_episode_owner_update" on public.ai_drama_episodes
for update to authenticated
using (lower(coalesce(((select auth.jwt()) ->> 'email'), '')) = 'cedrickdavebajarbausin@gmail.com')
with check (lower(coalesce(((select auth.jwt()) ->> 'email'), '')) = 'cedrickdavebajarbausin@gmail.com');

drop policy if exists "nexora_episode_owner_delete" on public.ai_drama_episodes;
create policy "nexora_episode_owner_delete" on public.ai_drama_episodes
for delete to authenticated
using (lower(coalesce(((select auth.jwt()) ->> 'email'), '')) = 'cedrickdavebajarbausin@gmail.com');

drop policy if exists "nexora_app_config_owner_write" on public.app_config;
drop policy if exists "nexora_app_config_owner_insert" on public.app_config;
create policy "nexora_app_config_owner_insert" on public.app_config
for insert to authenticated
with check (lower(coalesce(((select auth.jwt()) ->> 'email'), '')) = 'cedrickdavebajarbausin@gmail.com');

drop policy if exists "nexora_app_config_owner_update" on public.app_config;
create policy "nexora_app_config_owner_update" on public.app_config
for update to authenticated
using (lower(coalesce(((select auth.jwt()) ->> 'email'), '')) = 'cedrickdavebajarbausin@gmail.com')
with check (lower(coalesce(((select auth.jwt()) ->> 'email'), '')) = 'cedrickdavebajarbausin@gmail.com');

drop policy if exists "nexora_app_config_owner_delete" on public.app_config;
create policy "nexora_app_config_owner_delete" on public.app_config
for delete to authenticated
using (lower(coalesce(((select auth.jwt()) ->> 'email'), '')) = 'cedrickdavebajarbausin@gmail.com');

drop policy if exists "nexora_admob_owner_read" on public.admob_stats;
create policy "nexora_admob_owner_read" on public.admob_stats
for select to authenticated
using (lower(coalesce(((select auth.jwt()) ->> 'email'), '')) = 'cedrickdavebajarbausin@gmail.com');

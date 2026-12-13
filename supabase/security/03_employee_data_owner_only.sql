-- ============================================================
-- Employee data is the owner's to enter and edit (owner decision 13.12.2026).
-- Tested on the TEST project only. Applying it to the live project
-- needs the owner's explicit approval (and a data export first).
--
-- "Employee data" here is two tables:
--   * public.user_settings - the person's details (name on reports, identity
--     number, phone, e-mail, registrations) and the stamps per report type.
--   * public.profiles      - the display name, e-mail and role.
--
-- Before: every user wrote his own user_settings row and his own profile
-- name, and an admin renamed any non-owner.
-- After:
--   * user_settings: a user READS his own row (reports are printed from it);
--     the owner reads every row. Only the owner inserts or updates a row,
--     his own or anybody's.
--   * The one thing a user still keeps for himself is his personal library
--     of reference photos, which lives inside the same row. He writes it
--     through set_my_reference_photos(), which touches that key and no other.
--   * profiles: only the owner updates a row (the role rules of
--     01_role_escalation_fix.sql stay as they are). Everyone still reads
--     what he read before.
-- Server-side work (SQL editor, service role) is not limited, as before.
-- ============================================================

begin;

-- ── user_settings ────────────────────────────────────────────
drop policy if exists "user reads own settings"        on public.user_settings;
drop policy if exists "user inserts own settings"      on public.user_settings;
drop policy if exists "user updates own settings"      on public.user_settings;
drop policy if exists "Own or owner reads settings"    on public.user_settings;
drop policy if exists "Owner inserts settings"         on public.user_settings;
drop policy if exists "Owner updates settings"         on public.user_settings;

create policy "Own or owner reads settings" on public.user_settings
  for select to authenticated
  using (user_id = auth.uid() or public.get_current_user_role() = 'owner');
create policy "Owner inserts settings" on public.user_settings
  for insert to authenticated
  with check (public.get_current_user_role() = 'owner');
create policy "Owner updates settings" on public.user_settings
  for update to authenticated
  using (public.get_current_user_role() = 'owner')
  with check (public.get_current_user_role() = 'owner');

-- Nobody without a sign-in touches settings at all, and nobody deletes a row
-- through the API (no policy ever allowed it; now the grant says so too).
revoke all on public.user_settings from anon;
revoke delete, truncate on public.user_settings from authenticated;

-- The personal reference-photo library: the signed-in user's own row, that
-- one key, nothing else. Creates the row when the user has none yet.
create or replace function public.set_my_reference_photos(p_photos jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := auth.uid();
  v_now bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
begin
  if v_caller is null then
    raise exception 'permission denied: not signed in';
  end if;
  if p_photos is null or jsonb_typeof(p_photos) <> 'array' then
    raise exception 'invalid input: a list of photos is expected';
  end if;
  insert into public.user_settings as s (user_id, settings, updated_at)
  values (v_caller, jsonb_build_object('referencePhotos', p_photos), v_now)
  on conflict (user_id) do update
    set settings = s.settings || jsonb_build_object('referencePhotos', p_photos),
        updated_at = v_now;
end;
$$;
revoke execute on function public.set_my_reference_photos(jsonb) from public, anon;
grant  execute on function public.set_my_reference_photos(jsonb) to authenticated;

-- ── profiles ─────────────────────────────────────────────────
drop policy if exists "Users can update own profile" on public.profiles;
drop policy if exists "Admins can update profiles"   on public.profiles;
drop policy if exists "Owner can update profiles"    on public.profiles;

create policy "Owner can update profiles" on public.profiles
  for update to authenticated
  using (public.get_current_user_role() = 'owner')
  with check (public.get_current_user_role() = 'owner');

commit;

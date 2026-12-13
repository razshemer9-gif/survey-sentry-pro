-- ROLLBACK for 03_employee_data_owner_only.sql: puts back EXACTLY what the live project had
-- (read from the live project on 13.12.2026, read-only). After it every user writes his own
-- settings and profile name again, and an admin renames non-owners.
begin;

drop policy if exists "Own or owner reads settings" on public.user_settings;
drop policy if exists "Owner inserts settings"      on public.user_settings;
drop policy if exists "Owner updates settings"      on public.user_settings;
drop policy if exists "user reads own settings"     on public.user_settings;
drop policy if exists "user inserts own settings"   on public.user_settings;
drop policy if exists "user updates own settings"   on public.user_settings;
create policy "user reads own settings" on public.user_settings as permissive for select to public
  using (auth.uid() = user_id);
create policy "user inserts own settings" on public.user_settings as permissive for insert to public
  with check (auth.uid() = user_id);
create policy "user updates own settings" on public.user_settings as permissive for update to public
  using (auth.uid() = user_id);
grant all on public.user_settings to anon;
grant delete, truncate on public.user_settings to authenticated;

drop function if exists public.set_my_reference_photos(jsonb);

drop policy if exists "Owner can update profiles"    on public.profiles;
drop policy if exists "Users can update own profile" on public.profiles;
drop policy if exists "Admins can update profiles"   on public.profiles;
create policy "Users can update own profile" on public.profiles as permissive for update to public
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Admins can update profiles" on public.profiles as permissive for update to authenticated
  using (get_current_user_role() = any (array['owner'::text, 'admin'::text]))
  with check (get_current_user_role() = any (array['owner'::text, 'admin'::text]));

commit;

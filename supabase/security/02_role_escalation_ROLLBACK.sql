-- ROLLBACK for 01_role_escalation_fix.sql: puts back EXACTLY what the live project had
-- (read from the live project on 05.12.2026, read-only). Emergency use only: it reopens the holes.
begin;

create or replace function public.prevent_role_escalation()
returns trigger language plpgsql security definer
as $function$
BEGIN
  IF NEW.role IS DISTINCT FROM OLD.role AND auth.uid() IS NOT NULL THEN
    IF NOT (SELECT EXISTS (
      SELECT 1 FROM public.profiles
      WHERE user_id = auth.uid() AND role IN ('owner', 'admin')
    )) THEN
      RAISE EXCEPTION 'permission denied: only admins can change roles';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;
alter function public.prevent_role_escalation() reset search_path;

drop trigger if exists trg_prevent_role_escalation on public.profiles;
create trigger trg_prevent_role_escalation before update on public.profiles
  for each row execute function public.prevent_role_escalation();

drop policy if exists "Admins can update profiles" on public.profiles;
drop policy if exists "Owner can delete profiles"  on public.profiles;
drop policy if exists "Users insert own profile"   on public.profiles;
drop policy if exists "Owner can insert profiles"  on public.profiles;
drop policy if exists "Admins can manage all profiles" on public.profiles;
drop policy if exists "System can insert profiles"     on public.profiles;
create policy "Admins can manage all profiles" on public.profiles as permissive for all to public
  using (get_current_user_role() = any (array['owner'::text, 'admin'::text]));
create policy "System can insert profiles" on public.profiles as permissive for insert to public
  with check (true);

grant insert, update, delete on public.profiles to anon;
alter function public.get_current_user_role() reset search_path;
grant execute on function public.prevent_role_escalation() to public, anon, authenticated;
grant execute on function public.handle_new_user()        to public, anon, authenticated;

commit;

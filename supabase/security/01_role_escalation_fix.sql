-- ============================================================
-- Fix: role escalation on public.profiles (found 04.12.2026).
-- Tested on the TEST project only. Applying it to the live project
-- needs the owner's explicit approval (and a data export first).
--
-- Holes it closes (all verified on the test copy before the fix):
--   1. An admin could set his own role to owner.
--   2. An admin could demote the owner, or make anyone admin/owner.
--   3. An admin could DELETE any profile, the owner's included
--      (the owner then loses every owner right), and that user could
--      then INSERT a new profile for himself with role = owner,
--      because "System can insert profiles" allowed any row and the
--      guard trigger ran on UPDATE only.
-- Rule after the fix (owner decision: only OWNER manages):
--   * Only an owner changes a role, never his own, and never leaving
--     the company without an owner.
--   * Nobody but an owner touches an owner's row (an owner may still
--     edit his own name).
--   * A signed-in user may insert only his own row, as employee
--     (new accounts are created by the handle_new_user trigger anyway).
--   * Only an owner deletes a profile, never an owner's.
--   * Admins keep: seeing all profiles, renaming non-owner users.
-- Server-side work (SQL editor, service role: auth.uid() is null) is
-- not limited, as before.
-- ============================================================

create or replace function public.prevent_role_escalation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := auth.uid();
  v_caller_role text;
begin
  if v_caller is null then
    return coalesce(new, old);              -- server side: unchanged behaviour
  end if;
  select p.role into v_caller_role from public.profiles p where p.user_id = v_caller;

  if tg_op = 'INSERT' then
    if new.user_id is distinct from v_caller and coalesce(v_caller_role, '') <> 'owner' then
      raise exception 'permission denied: only the owner adds profiles for others';
    end if;
    if new.role <> 'employee' and coalesce(v_caller_role, '') <> 'owner' then
      raise exception 'permission denied: only the owner gives a role';
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if coalesce(v_caller_role, '') <> 'owner' then
      raise exception 'permission denied: only the owner deletes profiles';
    end if;
    if old.role = 'owner' then
      raise exception 'permission denied: an owner profile cannot be deleted from the app';
    end if;
    return old;
  end if;

  -- UPDATE
  if old.role = 'owner' and coalesce(v_caller_role, '') <> 'owner' then
    raise exception 'permission denied: only an owner changes an owner profile';
  end if;
  if new.user_id is distinct from old.user_id then
    raise exception 'permission denied: user_id cannot change';
  end if;
  if new.role is distinct from old.role then
    if coalesce(v_caller_role, '') <> 'owner' then
      raise exception 'permission denied: only the owner changes roles';
    end if;
    if old.user_id = v_caller then
      raise exception 'permission denied: nobody changes his own role';
    end if;
    if old.role = 'owner' and not exists (
         select 1 from public.profiles p where p.role = 'owner' and p.user_id <> old.user_id) then
      raise exception 'permission denied: the company must keep an owner';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_prevent_role_escalation on public.profiles;
create trigger trg_prevent_role_escalation
  before insert or update or delete on public.profiles
  for each row execute function public.prevent_role_escalation();

-- Policies: split "manage all" so that admins no longer insert or delete.
drop policy if exists "Admins can manage all profiles" on public.profiles;
drop policy if exists "System can insert profiles"     on public.profiles;
drop policy if exists "Admins can update profiles"     on public.profiles;
drop policy if exists "Owner can delete profiles"      on public.profiles;
drop policy if exists "Users insert own profile"       on public.profiles;
drop policy if exists "Owner can insert profiles"      on public.profiles;

create policy "Admins can update profiles" on public.profiles
  for update to authenticated
  using (public.get_current_user_role() in ('owner', 'admin'))
  with check (public.get_current_user_role() in ('owner', 'admin'));
create policy "Owner can delete profiles" on public.profiles
  for delete to authenticated
  using (public.get_current_user_role() = 'owner');
create policy "Users insert own profile" on public.profiles
  for insert to authenticated
  with check (user_id = auth.uid() and role = 'employee');
create policy "Owner can insert profiles" on public.profiles
  for insert to authenticated
  with check (public.get_current_user_role() = 'owner');

-- Nobody without a sign-in writes profiles at all.
revoke insert, update, delete on public.profiles from anon;

-- Hardening found on the way (no change in behaviour):
alter function public.get_current_user_role() set search_path = '';
-- Trigger functions are not meant to be called through the API.
revoke execute on function public.prevent_role_escalation() from public, anon, authenticated;
revoke execute on function public.handle_new_user()        from public, anon, authenticated;

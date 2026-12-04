-- ============================================================
-- TEST PROJECT ONLY (shemer-projects-TEST, lbyunqijwtwviothfwnh).
-- NEVER apply to the live project: it already has all of this.
--
-- The smallest copy of the live roles setup that the projects module
-- depends on, taken from rbac-migration.sql + admin-reports-access.sql
-- (same table, same functions, same triggers, same policies).
-- No reports tables, no data, no real e-mail addresses.
-- ============================================================

create table if not exists public.profiles (
  user_id    uuid        primary key references auth.users(id) on delete cascade,
  email      text,
  full_name  text,
  role       text        not null default 'employee'
                         check (role in ('owner', 'admin', 'employee')),
  created_at timestamptz default now()
);

alter table public.profiles enable row level security;

create or replace function public.get_current_user_role()
returns text
language sql
security definer
stable
as $$
  select role from public.profiles where user_id = auth.uid();
$$;

create or replace function public.prevent_role_escalation()
returns trigger
language plpgsql
security definer
as $$
begin
  if new.role is distinct from old.role and auth.uid() is not null then
    if not (
      select exists (
        select 1 from public.profiles
        where user_id = auth.uid() and role in ('owner', 'admin')
      )
    ) then
      raise exception 'permission denied: only admins can change roles';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_prevent_role_escalation on public.profiles;
create trigger trg_prevent_role_escalation
  before update on public.profiles
  for each row execute function public.prevent_role_escalation();

drop policy if exists "Users can view own profile"     on public.profiles;
drop policy if exists "Admins can view all profiles"   on public.profiles;
drop policy if exists "Users can update own profile"   on public.profiles;
drop policy if exists "Admins can manage all profiles" on public.profiles;
drop policy if exists "System can insert profiles"     on public.profiles;

create policy "Users can view own profile" on public.profiles
  for select using (auth.uid() = user_id);
create policy "Admins can view all profiles" on public.profiles
  for select using (public.get_current_user_role() in ('owner', 'admin'));
create policy "Users can update own profile" on public.profiles
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Admins can manage all profiles" on public.profiles
  for all using (public.get_current_user_role() in ('owner', 'admin'));
create policy "System can insert profiles" on public.profiles
  for insert with check (true);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (user_id, email, full_name, role)
  values (
    new.id,
    new.email,
    nullif(coalesce(new.raw_user_meta_data ->> 'full_name',
                    new.raw_user_meta_data ->> 'name'), ''),
    'employee'
  )
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

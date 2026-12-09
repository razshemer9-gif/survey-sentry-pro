-- ============================================================
-- Stage 6.0: who may use the projects module at all (owner, 6.12.2026).
-- Written for TEST first; the live project only after the owner approves stage 4 of
-- docs/GO_LIVE_PROJECTS_PLAN_2026-12-06.md.
--
-- One setting, projects.settings.rollout:
--   off         nobody (the module is switched off; every row stays, nothing is deleted)
--   owner_only  the owner and the office PC station only            <- the default
--   selected    as owner_only, plus the users the owner listed in projects.rollout_users
--   open        every user (each still needs his own permission / membership as before)
-- The owner changes it with projects.set_rollout(...) and projects.set_rollout_user(...):
-- no code change is needed to open the module to a chosen worker.
--
-- Enforced in the database, not only in the app:
--   * a restrictive read policy on every table of the schema (AND with the existing ones);
--   * a guard trigger on every table a client can change (through the write functions);
--   * is_member() is false for a user the module is not open to;
--   * is_owner() / is_station() are false while the module is off;
--   * the owner cannot add a member or give "open projects" to a user the module is not open to.
-- Server-side SQL (no user, e.g. a migration) is not limited.
-- ============================================================

insert into projects.settings (key, value) values ('rollout', 'owner_only') on conflict (key) do nothing;

create table if not exists projects.rollout_users (
  user_id   uuid primary key references auth.users(id) on delete cascade,
  added_by  uuid references auth.users(id),
  added_at  timestamptz not null default now(),
  note      text check (note is null or length(note) <= 500)
);
create table if not exists projects.rollout_log (
  id      bigserial primary key,
  at      timestamptz not null default now(),
  actor   uuid,
  change  jsonb not null check (length(change::text) <= 2000)
);
alter table projects.rollout_users enable row level security;
alter table projects.rollout_log   enable row level security;
revoke all on projects.rollout_users, projects.rollout_log from public, anon, authenticated;
revoke all on sequence projects.rollout_log_id_seq from public, anon, authenticated;

-- ── who is the owner, by his app role only (works while the module is off) ──
create or replace function projects.role_is_owner(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select pr.role = 'owner' from public.profiles pr where pr.user_id = p_user), false);
$$;

create or replace function projects.rollout_mode()
returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select s.value from projects.settings s where s.key = 'rollout'), 'owner_only');
$$;

-- Is the module open to this user? (Not "may he do X": the existing checks still decide that.)
create or replace function projects.module_allows(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select case
    when p_user is null then false
    when projects.rollout_mode() = 'off' then false
    when projects.role_is_owner(p_user) then true
    when exists (select 1 from projects.user_permissions p where p.user_id = p_user and p.is_station and p.active) then true
    when projects.rollout_mode() = 'open' then true
    when projects.rollout_mode() = 'selected' then exists (select 1 from projects.rollout_users r where r.user_id = p_user)
    else false end;
$$;

-- ── the existing helpers, now through the gate ──
create or replace function projects.is_owner()
returns boolean language sql stable security definer set search_path = '' as $$
  select projects.role_is_owner(auth.uid()) and projects.rollout_mode() <> 'off';
$$;

create or replace function projects.is_station()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select p.is_station and p.active from projects.user_permissions p
                   where p.user_id = auth.uid()), false)
     and projects.rollout_mode() <> 'off';
$$;

create or replace function projects.is_member(p_project uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from projects.project_members m
                 where m.project_id = p_project and m.user_id = auth.uid())
     and coalesce((select p.active from projects.user_permissions p where p.user_id = auth.uid()), true)
     and projects.module_allows(auth.uid());
$$;

-- ── reads: a restrictive policy on every table (an AND with the policies already there) ──
do $$
declare t text;
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'projects' and c.relkind = 'r'
             and c.relname not in ('rollout_users', 'rollout_log')
  loop
    execute format('alter table projects.%I enable row level security', t);
    execute format('drop policy if exists rollout_gate on projects.%I', t);
    execute format('create policy rollout_gate on projects.%I as restrictive for select to authenticated using (projects.module_allows(auth.uid()))', t);
  end loop;
end $$;

-- ── writes: the caller must be someone the module is open to ──
create or replace function projects.rollout_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and not projects.module_allows(auth.uid()) then
    raise exception 'projects: the projects module is not open for this user' using errcode = '42501';
  end if;
  return coalesce(new, old);
end; $$;

do $$
declare t text;
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'projects' and c.relkind = 'r'
             -- settings: only owner functions write it, and set_rollout must work while the module is off
             and c.relname not in ('rollout_users', 'rollout_log', 'project_types', 'settings')
  loop
    execute format('drop trigger if exists rollout_guard on projects.%I', t);
    execute format('create trigger rollout_guard before insert or update on projects.%I for each row execute function projects.rollout_guard()', t);
  end loop;
end $$;

-- A member, or "may open projects", only for a user the module is open to.
-- Two functions: plpgsql cannot read a column the table does not have (project_members has no "active").
create or replace function projects.rollout_member_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not projects.module_allows(new.user_id) then
    raise exception 'projects: the projects module is not open to this user yet (owner: set_rollout_user)' using errcode = '42501';
  end if;
  return new;
end; $$;
create or replace function projects.rollout_permission_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.active and new.can_create_projects and not new.is_station and not projects.module_allows(new.user_id) then
    raise exception 'projects: the projects module is not open to this user yet (owner: set_rollout_user)' using errcode = '42501';
  end if;
  return new;
end; $$;
drop function if exists projects.rollout_target_guard() cascade;
drop trigger if exists rollout_target on projects.project_members;
create trigger rollout_target before insert on projects.project_members
  for each row execute function projects.rollout_member_guard();
drop trigger if exists rollout_target on projects.user_permissions;
create trigger rollout_target before insert or update on projects.user_permissions
  for each row execute function projects.rollout_permission_guard();

-- ── the owner's switches (by his app role, so he can switch the module back on) ──
create or replace function projects.set_rollout(p_mode text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_old text := projects.rollout_mode();
begin
  if not projects.role_is_owner(auth.uid()) then raise exception 'projects: owner only' using errcode = '42501'; end if;
  if p_mode not in ('off', 'owner_only', 'selected', 'open') then raise exception 'projects: unknown rollout mode %', p_mode; end if;
  insert into projects.settings (key, value, updated_at) values ('rollout', p_mode, now())
    on conflict (key) do update set value = excluded.value, updated_at = now();
  insert into projects.rollout_log (actor, change) values (auth.uid(), jsonb_build_object('mode', p_mode, 'was', v_old));
  return p_mode;
end; $$;

create or replace function projects.set_rollout_user(p_user uuid, p_allowed boolean, p_note text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not projects.role_is_owner(auth.uid()) then raise exception 'projects: owner only' using errcode = '42501'; end if;
  if not exists (select 1 from auth.users u where u.id = p_user) then raise exception 'projects: no such user'; end if;
  if p_allowed then
    insert into projects.rollout_users (user_id, added_by, note) values (p_user, auth.uid(), left(p_note, 500))
      on conflict (user_id) do update set note = coalesce(excluded.note, projects.rollout_users.note);
  else
    delete from projects.rollout_users where user_id = p_user;
  end if;
  insert into projects.rollout_log (actor, change) values (auth.uid(), jsonb_build_object('user', p_user, 'allowed', p_allowed));
  return p_allowed;
end; $$;

create or replace function projects.rollout_status()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not projects.role_is_owner(auth.uid()) then raise exception 'projects: owner only' using errcode = '42501'; end if;
  return jsonb_build_object(
    'mode', projects.rollout_mode(),
    'users', coalesce((select jsonb_agg(jsonb_build_object('user_id', r.user_id, 'added_at', r.added_at, 'note', r.note) order by r.added_at)
                       from projects.rollout_users r), '[]'::jsonb));
end; $$;

-- What the app asks to decide whether to show the module at all. It says only the caller's own access.
create or replace function projects.my_module_access()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'allowed',  projects.module_allows(auth.uid()),
    'is_owner', projects.role_is_owner(auth.uid()),
    'mode',     case when projects.role_is_owner(auth.uid()) then projects.rollout_mode() end);
$$;

revoke all on function projects.role_is_owner(uuid), projects.rollout_mode(), projects.module_allows(uuid),
                       projects.rollout_guard(), projects.rollout_member_guard(), projects.rollout_permission_guard() from public, anon;
revoke all on function projects.rollout_guard(), projects.rollout_member_guard(), projects.rollout_permission_guard() from authenticated;
grant execute on function projects.module_allows(uuid), projects.rollout_mode(), projects.role_is_owner(uuid) to authenticated;
revoke all on function projects.set_rollout(text), projects.set_rollout_user(uuid, boolean, text),
                       projects.rollout_status(), projects.my_module_access() from public, anon;
grant execute on function projects.set_rollout(text), projects.set_rollout_user(uuid, boolean, text),
                          projects.rollout_status(), projects.my_module_access() to authenticated;

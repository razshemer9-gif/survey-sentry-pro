-- ============================================================
-- 22. The app picks the drawing computer by itself (owner, 22.12.2026: "מכונה אוטומטית שתדע להתאים את עצמה למצב").
-- Both computers (PC, Mac) may run a station at once. A project belongs to the computer that first claims it and stays
-- there (its work folder lives there until the job folders are synced); a new project goes to the first READY computer
-- that asks. The owner's pick of one computer (migration 19) stays as an override: picked = only that computer claims.
-- The owner may also move one project to a computer by hand. Time is the database's (now()), never a station's.
-- No silent move: a project whose computer is silent stays with it; the station side mails the owner.
-- ============================================================
create table if not exists projects.bridge_claims (
  project_id  uuid primary key references projects.projects(id) on delete cascade,
  computer    text not null check (computer ~ '^[A-Za-z0-9 ._-]{1,40}$'),
  claimed_at  timestamptz not null default now(),
  by_owner    boolean not null default false
);
alter table projects.bridge_claims enable row level security;   -- no policies: only the functions below read or write it
revoke all on projects.bridge_claims from public, anon, authenticated;

-- A station checks in with its state: ready, or held with a reason (a local "bridge hold", AutoCAD in use, a failed
-- self-test). Returns the switch as bridge_heartbeat(text) does. A held station still checks in, so the app shows it.
create or replace function projects.bridge_checkin(p_computer text, p_ready boolean, p_why text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_on boolean;
begin
  if not projects.is_station() then raise exception 'projects: station only' using errcode = '42501'; end if;
  if p_computer is null or p_computer !~ '^[A-Za-z0-9 ._-]{1,40}$' then raise exception 'projects: bad computer name'; end if;
  insert into projects.settings (key, value, updated_at) values ('bridge_seen', 'station', now())
    on conflict (key) do update set updated_at = now();
  insert into projects.settings (key, value, updated_at) values ('bridge_seen:' || lower(p_computer), p_computer, now())
    on conflict (key) do update set value = excluded.value, updated_at = now();
  v_on := coalesce((select value from projects.settings where key = 'bridge_launch'), 'on') = 'on'
      and coalesce((select lower(nullif(value, '')) from projects.settings where key = 'bridge_computer'), lower(p_computer)) = lower(p_computer);
  insert into projects.settings (key, value, updated_at)
    values ('bridge_ready:' || lower(p_computer),
            case when p_ready then 'ready' else 'held: ' || left(coalesce(nullif(trim(p_why), ''), 'no reason given'), 200) end, now())
    on conflict (key) do update set value = excluded.value, updated_at = now();
  return v_on;
end; $$;

-- A watcher that does not know claims (an old bridge, a wrong rollout order, a bridge restored from a backup) asks
-- bridge_heartbeat: from now on it answers false, so such a watcher starts no run beside a claiming one. It still checks
-- in (the app lists it). New watchers use bridge_checkin.
create or replace function projects.bridge_heartbeat(p_computer text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not projects.is_station() then raise exception 'projects: station only' using errcode = '42501'; end if;
  if p_computer is null or p_computer !~ '^[A-Za-z0-9 ._-]{1,40}$' then raise exception 'projects: bad computer name'; end if;
  insert into projects.settings (key, value, updated_at) values ('bridge_seen', 'station', now())
    on conflict (key) do update set updated_at = now();
  insert into projects.settings (key, value, updated_at) values ('bridge_seen:' || lower(p_computer), p_computer, now())
    on conflict (key) do update set value = excluded.value, updated_at = now();
  return false;
end; $$;

create or replace function projects.bridge_heartbeat()
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not projects.is_station() then raise exception 'projects: station only' using errcode = '42501'; end if;
  insert into projects.settings (key, value, updated_at) values ('bridge_seen', 'station', now())
    on conflict (key) do update set updated_at = now();
  return false;
end; $$;

-- Claim one project for this computer. Atomic: one INSERT ... ON CONFLICT DO UPDATE with the condition inside it.
-- true  = this computer has it (newly, or already: a second call by the same computer answers true);
-- false = another computer is picked, or another computer has the project (owner named in 'owner').
-- The switch is not asked here: it is about automatic starts, and the watcher reads it itself in the same check;
-- a "bridge pull" by hand may claim while the switch is off.
create or replace function projects.claim_project(p_code text, p_computer text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_pick text := (select nullif(value, '') from projects.settings where key = 'bridge_computer');
  v_id   uuid;
  v_got  text;
begin
  if not projects.is_station() then raise exception 'projects: station only' using errcode = '42501'; end if;
  if p_computer is null or p_computer !~ '^[A-Za-z0-9 ._-]{1,40}$' then raise exception 'projects: bad computer name'; end if;
  select id into v_id from projects.projects where code = p_code;
  if v_id is null then raise exception 'projects: no such project' using errcode = 'P0002'; end if;
  if v_pick is not null and lower(v_pick) <> lower(p_computer) then
    return jsonb_build_object('ok', false, 'why', 'picked', 'owner', v_pick);
  end if;
  insert into projects.bridge_claims as c (project_id, computer, claimed_at) values (v_id, p_computer, now())
    on conflict (project_id) do update set computer = c.computer          -- a no-op, only so that RETURNING answers
    where lower(c.computer) = lower(excluded.computer)
    returning c.computer into v_got;
  if v_got is null then
    select computer into v_got from projects.bridge_claims where project_id = v_id;
    return jsonb_build_object('ok', false, 'why', 'claimed', 'owner', v_got);
  end if;
  return jsonb_build_object('ok', true, 'owner', v_got);
end; $$;

-- A station gives a project back. Only the computer that has it, and only while the owner did not place it by hand.
-- The station calls it only for a round with no work folder yet (decided on the station: it knows its folders).
create or replace function projects.release_project(p_code text, p_computer text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  if not projects.is_station() then raise exception 'projects: station only' using errcode = '42501'; end if;
  delete from projects.bridge_claims c using projects.projects p
   where p.id = c.project_id and p.code = p_code and lower(c.computer) = lower(p_computer) and not c.by_owner;
  get diagnostics v_n = row_count;
  return v_n > 0;
end; $$;

-- The owner moves one project to a computer (or frees it: null). Logged.
create or replace function projects.set_project_computer(p_code text, p_name text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not projects.is_owner() then raise exception 'projects: owner only' using errcode = '42501'; end if;
  if p_name is not null and p_name !~ '^[A-Za-z0-9 ._-]{1,40}$' then raise exception 'projects: bad computer name'; end if;
  select id into v_id from projects.projects where code = p_code;
  if v_id is null then raise exception 'projects: no such project' using errcode = 'P0002'; end if;
  if p_name is null then
    delete from projects.bridge_claims where project_id = v_id;
  else
    insert into projects.bridge_claims (project_id, computer, claimed_at, by_owner) values (v_id, p_name, now(), true)
      on conflict (project_id) do update set computer = excluded.computer, claimed_at = now(), by_owner = true;
  end if;
  insert into projects.rollout_log (actor, change) values (auth.uid(), jsonb_build_object('project_computer', p_code, 'computer', p_name));
  return p_name;
end; $$;

-- bridge_status (owner or station): as in 19, plus each computer's state and the computer of each claimed project.
create or replace function projects.bridge_status()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (projects.is_owner() or projects.is_station()) then raise exception 'projects: owner only' using errcode = '42501'; end if;
  return jsonb_build_object(
    'on', coalesce((select value from projects.settings where key = 'bridge_launch'), 'on') = 'on',
    'changed_at', (select updated_at from projects.settings where key = 'bridge_launch'),
    'seen_at', (select updated_at from projects.settings where key = 'bridge_seen'),
    'computer', (select nullif(value, '') from projects.settings where key = 'bridge_computer'),
    'computers', coalesce((select jsonb_agg(jsonb_build_object('name', s.value, 'seen_at', s.updated_at,
                    'state', (select r.value from projects.settings r where r.key = 'bridge_ready:' || substr(s.key, 13))) order by s.value)
                  from projects.settings s where s.key like 'bridge_seen:%'), '[]'::jsonb),
    'claims', coalesce((select jsonb_agg(jsonb_build_object('code', p.code, 'computer', c.computer, 'claimed_at', c.claimed_at,
                    'by_owner', c.by_owner) order by p.code)
                  from projects.bridge_claims c join projects.projects p on p.id = c.project_id
                  where p.status not in ('closed', 'cancelled')), '[]'::jsonb));   -- read every minute: open projects only
end; $$;

revoke all on function projects.bridge_checkin(text, boolean, text) from public, anon;
revoke all on function projects.claim_project(text, text) from public, anon;
revoke all on function projects.release_project(text, text) from public, anon;
revoke all on function projects.set_project_computer(text, text) from public, anon;
grant execute on function projects.bridge_checkin(text, boolean, text) to authenticated;
grant execute on function projects.claim_project(text, text) to authenticated;
grant execute on function projects.release_project(text, text) to authenticated;
grant execute on function projects.set_project_computer(text, text) to authenticated;

-- ============================================================
-- 19. Which computer draws (owner, 21.12.2026: the bridge moves to a MacBook; the same AutoCAD account is signed in
-- on both computers but used on one at a time).
-- Every station reports its computer name on each check. The owner picks one in the app; only that computer starts
-- work. No pick (null) = any computer, as before. The no-argument heartbeat of an older watcher works only while no
-- computer is picked, so an old watcher never draws next to the picked one.
-- ============================================================
create or replace function projects.bridge_status()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (projects.is_owner() or projects.is_station()) then raise exception 'projects: owner only' using errcode = '42501'; end if;
  return jsonb_build_object(
    'on', coalesce((select value from projects.settings where key = 'bridge_launch'), 'on') = 'on',
    'changed_at', (select updated_at from projects.settings where key = 'bridge_launch'),
    'seen_at', (select updated_at from projects.settings where key = 'bridge_seen'),
    'computer', (select nullif(value, '') from projects.settings where key = 'bridge_computer'),
    'computers', coalesce((select jsonb_agg(jsonb_build_object('name', value, 'seen_at', updated_at) order by value)
                           from projects.settings where key like 'bridge_seen:%'), '[]'::jsonb));
end; $$;

create or replace function projects.set_bridge_computer(p_name text)
returns text language plpgsql security definer set search_path = '' as $$
begin
  if not projects.is_owner() then raise exception 'projects: owner only' using errcode = '42501'; end if;
  if p_name is not null and p_name !~ '^[A-Za-z0-9 ._-]{1,40}$' then raise exception 'projects: bad computer name'; end if;
  insert into projects.settings (key, value, updated_at) values ('bridge_computer', coalesce(p_name, ''), now())
    on conflict (key) do update set value = excluded.value, updated_at = now();
  insert into projects.rollout_log (actor, change) values (auth.uid(), jsonb_build_object('bridge_computer', p_name));
  return p_name;
end; $$;

create or replace function projects.bridge_heartbeat(p_computer text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_pick text := (select nullif(value, '') from projects.settings where key = 'bridge_computer');
begin
  if not projects.is_station() then raise exception 'projects: station only' using errcode = '42501'; end if;
  if p_computer is null or p_computer !~ '^[A-Za-z0-9 ._-]{1,40}$' then raise exception 'projects: bad computer name'; end if;
  insert into projects.settings (key, value, updated_at) values ('bridge_seen', 'station', now())
    on conflict (key) do update set updated_at = now();
  insert into projects.settings (key, value, updated_at) values ('bridge_seen:' || lower(p_computer), p_computer, now())
    on conflict (key) do update set value = excluded.value, updated_at = now();
  return coalesce((select value from projects.settings where key = 'bridge_launch'), 'on') = 'on'
     and (v_pick is null or lower(v_pick) = lower(p_computer));
end; $$;

create or replace function projects.bridge_heartbeat()
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not projects.is_station() then raise exception 'projects: station only' using errcode = '42501'; end if;
  insert into projects.settings (key, value, updated_at) values ('bridge_seen', 'station', now())
    on conflict (key) do update set updated_at = now();
  return coalesce((select value from projects.settings where key = 'bridge_launch'), 'on') = 'on'
     and (select nullif(value, '') from projects.settings where key = 'bridge_computer') is null;
end; $$;

revoke all on function projects.set_bridge_computer(text) from public, anon;
revoke all on function projects.bridge_heartbeat(text) from public, anon;
grant execute on function projects.set_bridge_computer(text) to authenticated;
grant execute on function projects.bridge_heartbeat(text) to authenticated;

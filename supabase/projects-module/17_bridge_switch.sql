-- ============================================================
-- 17. The SHEMER Bridge switch (owner, 15.12.2026).
-- On: the office PC starts drawing by itself after the owner's approval. Off: it does not start new work by itself;
-- receiving files and watching go on, and the work waits until the switch is on again.
-- The owner turns it from the app; the station reads it on every check and reports when it was last seen.
-- ============================================================
insert into projects.settings (key, value) values ('bridge_launch', 'on') on conflict (key) do nothing;

create or replace function projects.bridge_status()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (projects.is_owner() or projects.is_station()) then raise exception 'projects: owner only' using errcode = '42501'; end if;
  return jsonb_build_object(
    'on', coalesce((select value from projects.settings where key = 'bridge_launch'), 'on') = 'on',
    'changed_at', (select updated_at from projects.settings where key = 'bridge_launch'),
    'seen_at', (select updated_at from projects.settings where key = 'bridge_seen'));
end; $$;

create or replace function projects.set_bridge_launch(p_on boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not projects.is_owner() then raise exception 'projects: owner only' using errcode = '42501'; end if;
  insert into projects.settings (key, value, updated_at) values ('bridge_launch', case when p_on then 'on' else 'off' end, now())
    on conflict (key) do update set value = excluded.value, updated_at = now();
  insert into projects.rollout_log (actor, change) values (auth.uid(), jsonb_build_object('bridge_launch', p_on));
  return p_on;
end; $$;

-- the station says it is alive on each check; it returns the switch
create or replace function projects.bridge_heartbeat()
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not projects.is_station() then raise exception 'projects: station only' using errcode = '42501'; end if;
  insert into projects.settings (key, value, updated_at) values ('bridge_seen', 'station', now())
    on conflict (key) do update set updated_at = now();
  return coalesce((select value from projects.settings where key = 'bridge_launch'), 'on') = 'on';
end; $$;

revoke all on function projects.bridge_status() from public, anon;
revoke all on function projects.set_bridge_launch(boolean) from public, anon;
revoke all on function projects.bridge_heartbeat() from public, anon;
grant execute on function projects.bridge_status() to authenticated;
grant execute on function projects.set_bridge_launch(boolean) to authenticated;
grant execute on function projects.bridge_heartbeat() to authenticated;

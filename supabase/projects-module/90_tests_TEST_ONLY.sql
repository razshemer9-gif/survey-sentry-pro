-- ============================================================
-- TEST PROJECT ONLY. Dummy users (@test.invalid), dummy data.
-- Runs every check as the real database role a phone would have
-- ("authenticated" / "anon") with that user's id, so row level
-- security and the functions are tested exactly as in use.
-- Result: select * from bridge_test.results order by n;
-- ============================================================

-- ── Harness ────────────────────────────────────────────────
drop schema if exists bridge_test cascade;
create schema bridge_test;
create table bridge_test.results (n serial, name text, ok boolean, detail text);
create table bridge_test.ctx (k text primary key, v text);
grant usage on schema bridge_test to authenticated, anon;
grant select on bridge_test.ctx to authenticated, anon;

create function bridge_test.uid(p text) returns uuid language sql immutable as $$
  select (case p when 'owner'   then '00000000-0000-4000-8000-000000000001'
                 when 'emp1'    then '00000000-0000-4000-8000-000000000002'
                 when 'emp2'    then '00000000-0000-4000-8000-000000000003'
                 when 'station' then '00000000-0000-4000-8000-000000000004'
                 when 'admin'   then '00000000-0000-4000-8000-000000000005' end)::uuid $$;
create function bridge_test.c(p text) returns text language sql stable as $$
  select v from bridge_test.ctx where k = p $$;
create function bridge_test.v(p text) returns int language sql stable security definer as $$
  select row_version from projects.projects where id = bridge_test.c(p)::uuid $$;
grant execute on all functions in schema bridge_test to authenticated, anon;

create function bridge_test.run_as(p_user text, p_sql text) returns text language plpgsql as $$
declare r text;
begin
  perform set_config('request.jwt.claims',
    case when p_user = 'anon' then '{"role":"anon"}'
         else json_build_object('sub', bridge_test.uid(p_user), 'role', 'authenticated')::text end, true);
  perform set_config('role', case when p_user = 'anon' then 'anon' else 'authenticated' end, true);
  execute p_sql into r;
  perform set_config('role', 'none', true);
  perform set_config('request.jwt.claims', '', true);
  return r;
end $$;

create function bridge_test.ok(p_name text, p_user text, p_sql text, p_expect text default null)
returns text language plpgsql as $$
declare r text;
begin
  begin
    r := bridge_test.run_as(p_user, p_sql);
  exception when others then
    insert into bridge_test.results (name, ok, detail) values (p_name, false, 'ERROR: ' || sqlerrm);
    return null;
  end;
  insert into bridge_test.results (name, ok, detail)
  values (p_name, p_expect is null or r = p_expect,
          'got: ' || coalesce(r, 'NULL') || coalesce(' / want: ' || p_expect, ''));
  return r;
end $$;

create function bridge_test.fails(p_name text, p_user text, p_sql text, p_pattern text)
returns void language plpgsql as $$
declare r text;
begin
  begin
    r := bridge_test.run_as(p_user, p_sql);
  exception when others then
    insert into bridge_test.results (name, ok, detail) values (p_name, sqlerrm ~* p_pattern, 'refused: ' || sqlerrm);
    return;
  end;
  insert into bridge_test.results (name, ok, detail) values (p_name, false, 'NOT refused, got: ' || coalesce(r, 'NULL'));
end $$;

-- Same as postgres itself (the server side, e.g. a bug in a function): guards must still hold.
create function bridge_test.fails_as_server(p_name text, p_sql text, p_pattern text)
returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    insert into bridge_test.results (name, ok, detail) values (p_name, sqlerrm ~* p_pattern, 'refused: ' || sqlerrm);
    return;
  end;
  insert into bridge_test.results (name, ok, detail) values (p_name, false, 'NOT refused');
end $$;

create function bridge_test.keep(p_key text, p_val text) returns void language sql as $$
  insert into bridge_test.ctx values (p_key, p_val) on conflict (k) do update set v = excluded.v $$;

-- ── Dummy users (trigger creates their profiles as employee) ──
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
select bridge_test.uid(u), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       u || '@test.invalid', jsonb_build_object('full_name', 'TEST ' || u), now(), now()
from unnest(array['owner','emp1','emp2','station','admin']) u
on conflict (id) do nothing;
update public.profiles set role = 'owner' where user_id = bridge_test.uid('owner');
update public.profiles set role = 'admin' where user_id = bridge_test.uid('admin');

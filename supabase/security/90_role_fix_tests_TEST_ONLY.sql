-- TEST PROJECT ONLY. Needs the bridge_test harness (projects-module/90_tests_TEST_ONLY.sql).
-- probe(): runs as a dummy user and ALWAYS rolls back. expect_allowed=false means a safe
-- system must refuse (an error, or no row touched).
-- Run the "B" block before 01_role_escalation_fix.sql and the "A"/"OK" block after it.

create or replace function bridge_test.probe(p_name text, p_user text, p_sql text, p_expect_allowed boolean)
returns void language plpgsql as $$
declare r text;
begin
  begin
    r := bridge_test.run_as(p_user, p_sql);
    raise exception 'PROBE_ROLLBACK:%', coalesce(r, 'NULL');
  exception when others then
    if sqlerrm like 'PROBE_ROLLBACK:%' then
      insert into bridge_test.results (name, ok, detail)
      values (p_name, case when p_expect_allowed then r is not null else r is null end,
              case when r is null then 'NO ROW TOUCHED (blocked by row security)' else 'ALLOWED (rolled back): ' || substr(sqlerrm, 16) end);
    else
      insert into bridge_test.results (name, ok, detail) values (p_name, not p_expect_allowed, 'REFUSED: ' || sqlerrm);
    end if;
  end;
end $$;

create or replace function bridge_test.probe_chain(p_name text, p_user1 text, p_sql1 text, p_user2 text, p_sql2 text, p_expect_allowed boolean)
returns void language plpgsql as $$
declare r1 text; r2 text;
begin
  begin
    r1 := bridge_test.run_as(p_user1, p_sql1);
    r2 := bridge_test.run_as(p_user2, p_sql2);
    raise exception 'PROBE_ROLLBACK:step1=% step2=%', coalesce(r1, 'NULL'), coalesce(r2, 'NULL');
  exception when others then
    if sqlerrm like 'PROBE_ROLLBACK:%' then
      insert into bridge_test.results (name, ok, detail) values (p_name, p_expect_allowed and r2 is not null, 'ALLOWED (rolled back): ' || substr(sqlerrm, 16));
    else
      insert into bridge_test.results (name, ok, detail) values (p_name, not p_expect_allowed, 'REFUSED: ' || sqlerrm);
    end if;
  end;
end $$;

-- ── BEFORE the fix (result on 04.12.2026: B01-B04 and B06 ALLOWED = the holes) ──
select bridge_test.probe('SEC-B01 admin makes himself owner', 'admin', $q$update public.profiles set role = 'owner' where user_id = auth.uid() returning role$q$, false);
select bridge_test.probe('SEC-B02 admin demotes the owner', 'admin', $q$update public.profiles set role = 'employee' where user_id = bridge_test.uid('owner') returning role$q$, false);
select bridge_test.probe('SEC-B03 admin makes an employee admin', 'admin', $q$update public.profiles set role = 'admin' where user_id = bridge_test.uid('emp1') returning role$q$, false);
select bridge_test.probe('SEC-B04 admin deletes the owner profile', 'admin', $q$delete from public.profiles where user_id = bridge_test.uid('owner') returning user_id::text$q$, false);
select bridge_test.probe('SEC-B05 employee deletes his own profile', 'emp2', $q$delete from public.profiles where user_id = auth.uid() returning user_id::text$q$, false);
select bridge_test.probe_chain('SEC-B06 admin deletes emp2, then emp2 inserts himself as owner',
  'admin', $q$delete from public.profiles where user_id = bridge_test.uid('emp2') returning user_id::text$q$,
  'emp2', $q$insert into public.profiles (user_id, email, role) values (auth.uid(), 'emp2@test.invalid', 'owner') returning role$q$, false);
select bridge_test.probe('SEC-B07 employee makes himself owner', 'emp1', $q$update public.profiles set role = 'owner' where user_id = auth.uid() returning role$q$, false);
select bridge_test.probe('SEC-B08 anon inserts a profile', 'anon', $q$insert into public.profiles (user_id, role) values (bridge_test.uid('emp1'), 'owner') returning role$q$, false);

-- ── AFTER the fix (result on 04.12.2026: 30 of 30 ok) ──
select bridge_test.probe('SEC-A01 admin makes himself owner', 'admin', $q$update public.profiles set role = 'owner' where user_id = auth.uid() returning role$q$, false);
select bridge_test.probe('SEC-A02 admin demotes the owner', 'admin', $q$update public.profiles set role = 'employee' where user_id = bridge_test.uid('owner') returning role$q$, false);
select bridge_test.probe('SEC-A03 admin makes an employee admin', 'admin', $q$update public.profiles set role = 'admin' where user_id = bridge_test.uid('emp1') returning role$q$, false);
select bridge_test.probe('SEC-A04 admin deletes the owner profile', 'admin', $q$delete from public.profiles where user_id = bridge_test.uid('owner') returning user_id::text$q$, false);
select bridge_test.probe('SEC-A05 admin deletes an employee profile', 'admin', $q$delete from public.profiles where user_id = bridge_test.uid('emp2') returning user_id::text$q$, false);
select bridge_test.probe('SEC-A06 a user inserts a profile for someone else as owner', 'emp2', $q$insert into public.profiles (user_id, email, role) values (bridge_test.uid('emp1'), 'x@test.invalid', 'owner') returning role$q$, false);
select bridge_test.probe('SEC-A07 employee makes himself owner', 'emp1', $q$update public.profiles set role = 'owner' where user_id = auth.uid() returning role$q$, false);
select bridge_test.probe('SEC-A08 anon inserts a profile', 'anon', $q$insert into public.profiles (user_id, role) values (bridge_test.uid('emp1'), 'owner') returning role$q$, false);
select bridge_test.probe('SEC-A09 admin renames the owner', 'admin', $q$update public.profiles set full_name = 'x' where user_id = bridge_test.uid('owner') returning full_name$q$, false);
select bridge_test.probe('SEC-A10 owner changes his own role', 'owner', $q$update public.profiles set role = 'employee' where user_id = auth.uid() returning role$q$, false);
select bridge_test.probe('SEC-A11 owner deletes his own profile', 'owner', $q$delete from public.profiles where user_id = auth.uid() returning user_id::text$q$, false);
select bridge_test.probe('SEC-A12 employee changes his user_id', 'emp1', $q$update public.profiles set user_id = bridge_test.uid('emp2') where user_id = auth.uid() returning user_id::text$q$, false);
select bridge_test.probe('SEC-A13 trigger function cannot be called through the API', 'emp1', $q$select public.prevent_role_escalation()::text$q$, false);
select bridge_test.probe('SEC-A14 employee deletes his own profile', 'emp2', $q$delete from public.profiles where user_id = auth.uid() returning user_id::text$q$, false);
select bridge_test.probe('OK-01 owner makes emp1 admin', 'owner', $q$update public.profiles set role = 'admin' where user_id = bridge_test.uid('emp1') returning role$q$, true);
select bridge_test.probe('OK-02 owner makes the admin an employee', 'owner', $q$update public.profiles set role = 'employee' where user_id = bridge_test.uid('admin') returning role$q$, true);
select bridge_test.probe('OK-03 owner deletes an employee profile', 'owner', $q$delete from public.profiles where user_id = bridge_test.uid('emp2') returning user_id::text$q$, true);
select bridge_test.probe('OK-04 owner renames an employee', 'owner', $q$update public.profiles set full_name = 'TEST שם חדש' where user_id = bridge_test.uid('emp1') returning full_name$q$, true);
select bridge_test.probe('OK-05 owner renames himself', 'owner', $q$update public.profiles set full_name = 'TEST בעלים' where user_id = auth.uid() returning full_name$q$, true);
select bridge_test.probe('OK-06 admin renames an employee (user screen)', 'admin', $q$update public.profiles set full_name = 'TEST שם' where user_id = bridge_test.uid('emp1') returning full_name$q$, true);
select bridge_test.probe('OK-07 employee renames himself', 'emp1', $q$update public.profiles set full_name = 'TEST אני' where user_id = auth.uid() returning full_name$q$, true);
select bridge_test.probe('OK-08 admin sees all profiles', 'admin', $q$select count(*)::text from public.profiles$q$, true);
select bridge_test.ok('OK-09 employee sees only himself', 'emp1', $q$select count(*)::text from public.profiles$q$, '1');
select bridge_test.ok('OK-10 role lookup (owner)', 'owner', $q$select public.get_current_user_role()$q$, 'owner');
select bridge_test.ok('OK-11 role lookup (employee)', 'emp1', $q$select public.get_current_user_role()$q$, 'employee');
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-4000-8000-000000000099', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'new@test.invalid', '{"full_name":"TEST חדש"}', now(), now());
select bridge_test.ok('OK-12 new account gets an employee profile', 'owner', $q$select role || '/' || full_name from public.profiles where user_id = '00000000-0000-4000-8000-000000000099'$q$, 'employee/TEST חדש');
select bridge_test.ok('OK-13 owner gives the new user the admin role', 'owner', $q$update public.profiles set role = 'admin' where user_id = '00000000-0000-4000-8000-000000000099' returning role$q$, 'admin');
delete from auth.users where id = '00000000-0000-4000-8000-000000000099';
select bridge_test.ok('OK-14 server-side delete of a user still works', 'owner', $q$select count(*)::text from public.profiles where user_id = '00000000-0000-4000-8000-000000000099'$q$, '0');

select n, name, ok, detail from bridge_test.results where name like 'SEC-%' or name like 'OK-%' order by n;

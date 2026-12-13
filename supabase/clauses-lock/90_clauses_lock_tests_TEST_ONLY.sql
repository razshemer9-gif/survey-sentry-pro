-- TEST PROJECT ONLY (shemer-projects-TEST). Needs the bridge_test harness
-- (projects-module/90_tests_TEST_ONLY.sql) and 01_clauses_owner_lock.sql.
-- Every check builds its own rows, runs as a dummy user (owner / admin /
-- emp1) and ALWAYS rolls back: nothing is left behind in public.reports.
-- 34 checks. The lock (01) is installed on TEST; the first run of this file is
-- still to be recorded here.

create or replace function bridge_test.cl_check(p_name text, p_setup text, p_user text, p_sql text, p_expected text)
returns void language plpgsql as $$
declare r text; got text;
begin
  begin
    -- The fixtures, written server-side (no caller), as the SQL editor would.
    insert into public.reports (id, device_id, data, created_at, updated_at) values
      ('cl-gs-emp',    bridge_test.uid('emp1')::text,  '{"id":"cl-gs-emp","surveyType":"general_safety","placeName":"p","safetyClauses":["A","B"]}', 1, 1),
      ('cl-gs-legacy', bridge_test.uid('emp1')::text,  '{"id":"cl-gs-legacy","surveyType":"general_safety","selectedClauses":[5]}', 1, 1),
      ('cl-risk-emp',  bridge_test.uid('emp1')::text,  '{"id":"cl-risk-emp","surveyType":"risk_survey","riskDisclaimers":["R1","R2"]}', 1, 1),
      ('cl-gs-admin',  bridge_test.uid('admin')::text, '{"id":"cl-gs-admin","surveyType":"general_safety","safetyClauses":["A","B"]}', 1, 1),
      ('cl-gs-owner',  bridge_test.uid('owner')::text, '{"id":"cl-gs-owner","surveyType":"general_safety","safetyClauses":["O1"]}', 1, 1);
    if p_setup is not null then execute p_setup; end if;
    r := bridge_test.run_as(p_user, p_sql);
    raise exception 'CL_ROLLBACK:%', coalesce(r, 'NULL');
  exception when others then
    perform set_config('role', 'none', true);
    perform set_config('request.jwt.claims', '', true);
    got := case when sqlerrm like 'CL_ROLLBACK:%' then substr(sqlerrm, 13) else 'ERROR' end;
    insert into bridge_test.results (name, ok, detail)
    values (p_name, got = p_expected,
            'expected ' || p_expected || ', got ' || got || case when got = 'ERROR' then ' (' || sqlerrm || ')' else '' end);
  end;
end $$;

delete from bridge_test.results where name like 'CL-%';

-- ── An employee cannot edit, delete, add to or reorder the clauses of a report ──
select bridge_test.cl_check('CL-01 employee rewrites a clause', null, 'emp1',
  $q$update public.reports set data = jsonb_set(data, '{safetyClauses}', '["HACK","B"]') where id = 'cl-gs-emp' returning (data -> 'safetyClauses')::text$q$, '["A", "B"]');
select bridge_test.cl_check('CL-02 employee deletes a clause', null, 'emp1',
  $q$update public.reports set data = jsonb_set(data, '{safetyClauses}', '["A"]') where id = 'cl-gs-emp' returning (data -> 'safetyClauses')::text$q$, '["A", "B"]');
select bridge_test.cl_check('CL-03 employee adds a clause', null, 'emp1',
  $q$update public.reports set data = jsonb_set(data, '{safetyClauses}', '["A","B","C"]') where id = 'cl-gs-emp' returning (data -> 'safetyClauses')::text$q$, '["A", "B"]');
select bridge_test.cl_check('CL-04 employee reorders the clauses', null, 'emp1',
  $q$update public.reports set data = jsonb_set(data, '{safetyClauses}', '["B","A"]') where id = 'cl-gs-emp' returning (data -> 'safetyClauses')::text$q$, '["A", "B"]');
select bridge_test.cl_check('CL-05 employee removes the whole list', null, 'emp1',
  $q$update public.reports set data = data - 'safetyClauses' where id = 'cl-gs-emp' returning (data -> 'safetyClauses')::text$q$, '["A", "B"]');
select bridge_test.cl_check('CL-06 employee empties the list', null, 'emp1',
  $q$update public.reports set data = jsonb_set(data, '{safetyClauses}', '[]') where id = 'cl-gs-emp' returning (data -> 'safetyClauses')::text$q$, '["A", "B"]');
select bridge_test.cl_check('CL-07 the rest of an employee''s save still lands', null, 'emp1',
  $q$update public.reports set data = data || '{"placeName":"new name","safetyClauses":["HACK"]}' where id = 'cl-gs-emp' returning (data ->> 'placeName') || '|' || (data -> 'safetyClauses')::text$q$, 'new name|["A", "B"]');
select bridge_test.cl_check('CL-08 a whole-row overwrite by an employee keeps the clauses', null, 'emp1',
  $q$update public.reports set data = '{"id":"cl-gs-emp","surveyType":"general_safety","safetyClauses":["HACK"]}' where id = 'cl-gs-emp' returning (data -> 'safetyClauses')::text$q$, '["A", "B"]');

-- ── A report written before the lock keeps its legacy wording ──
select bridge_test.cl_check('CL-09 employee gives a legacy report clauses of his own', null, 'emp1',
  $q$update public.reports set data = data || '{"safetyClauses":["HACK"]}' where id = 'cl-gs-legacy' returning coalesce((data -> 'safetyClauses')::text, 'ABSENT') || '|' || (data -> 'selectedClauses')::text$q$, 'ABSENT|[5]');
select bridge_test.cl_check('CL-10 employee drops the sixth legacy clause', null, 'emp1',
  $q$update public.reports set data = jsonb_set(data, '{selectedClauses}', '[]') where id = 'cl-gs-legacy' returning (data -> 'selectedClauses')::text$q$, '[5]');

-- ── A manager who is not the owner is in the same position ──
select bridge_test.cl_check('CL-11 admin rewrites a clause of his own report', null, 'admin',
  $q$update public.reports set data = jsonb_set(data, '{safetyClauses}', '["HACK"]') where id = 'cl-gs-admin' returning (data -> 'safetyClauses')::text$q$, '["A", "B"]');
select bridge_test.cl_check('CL-12 admin removes the list from his own report', null, 'admin',
  $q$update public.reports set data = data - 'safetyClauses' where id = 'cl-gs-admin' returning (data -> 'safetyClauses')::text$q$, '["A", "B"]');
select bridge_test.cl_check('CL-13 admin starts a report with clauses of his own', null, 'admin',
  $q$insert into public.reports (id, device_id, data, created_at, updated_at) values ('cl-new', auth.uid()::text, '{"id":"cl-new","surveyType":"general_safety","safetyClauses":["HACK"]}', 2, 2) returning (data -> 'safetyClauses' = (select value from public.company_report_defaults where key = 'general_safety_clauses'))::text$q$, 'true');

-- ── The owner can ──
select bridge_test.cl_check('CL-14 owner rewrites the clauses of an employee''s report', null, 'owner',
  $q$update public.reports set data = jsonb_set(data, '{safetyClauses}', '["OWNER TEXT"]') where id = 'cl-gs-emp' returning (data -> 'safetyClauses')::text$q$, '["OWNER TEXT"]');
select bridge_test.cl_check('CL-15 owner starts a report with a wording of his own', null, 'owner',
  $q$insert into public.reports (id, device_id, data, created_at, updated_at) values ('cl-new', auth.uid()::text, '{"id":"cl-new","surveyType":"general_safety","safetyClauses":["OWNER TEXT"]}', 2, 2) returning (data -> 'safetyClauses')::text$q$, '["OWNER TEXT"]');
select bridge_test.cl_check('CL-16 owner rewrites risk disclaimers', null, 'owner',
  $q$update public.reports set data = jsonb_set(data, '{riskDisclaimers}', '["OWNER TEXT"]') where id = 'cl-risk-emp' returning (data -> 'riskDisclaimers')::text$q$, '["OWNER TEXT"]');

-- ── No way round it by starting, duplicating or retyping a report ──
select bridge_test.cl_check('CL-17 a new report with tampered clauses gets the company list', null, 'emp1',
  $q$insert into public.reports (id, device_id, data, created_at, updated_at) values ('cl-new', auth.uid()::text, '{"id":"cl-new","surveyType":"general_safety","safetyClauses":["HACK"],"selectedClauses":[]}', 2, 2) returning (data -> 'safetyClauses' = (select value from public.company_report_defaults where key = 'general_safety_clauses'))::text || '|' || coalesce((data -> 'selectedClauses')::text, 'ABSENT')$q$, 'true|ABSENT');
select bridge_test.cl_check('CL-18 a new report with no clauses (an old app) gets the company list', null, 'emp1',
  $q$insert into public.reports (id, device_id, data, created_at, updated_at) values ('cl-new', auth.uid()::text, '{"id":"cl-new","surveyType":"general_safety"}', 2, 2) returning jsonb_array_length(data -> 'safetyClauses')::text$q$, '8');
select bridge_test.cl_check('CL-19 a duplicate keeps its original''s clauses, not the ones sent', null, 'emp1',
  $q$insert into public.reports (id, device_id, data, created_at, updated_at) values ('cl-new', auth.uid()::text, '{"id":"cl-new","surveyType":"general_safety","copiedFromId":"cl-gs-emp","safetyClauses":["HACK"]}', 2, 2) returning (data -> 'safetyClauses')::text$q$, '["A", "B"]');
select bridge_test.cl_check('CL-20 an honest duplicate is left exactly as sent', null, 'emp1',
  $q$insert into public.reports (id, device_id, data, created_at, updated_at) values ('cl-new', auth.uid()::text, '{"id":"cl-new","surveyType":"general_safety","copiedFromId":"cl-gs-emp","placeName":"copy","safetyClauses":["A","B"]}', 2, 2) returning (data ->> 'placeName') || '|' || (data -> 'safetyClauses')::text$q$, 'copy|["A", "B"]');
select bridge_test.cl_check('CL-21 a duplicate of a legacy report stays legacy', null, 'emp1',
  $q$insert into public.reports (id, device_id, data, created_at, updated_at) values ('cl-new', auth.uid()::text, '{"id":"cl-new","surveyType":"general_safety","copiedFromId":"cl-gs-legacy","safetyClauses":["HACK"],"selectedClauses":[]}', 2, 2) returning coalesce((data -> 'safetyClauses')::text, 'ABSENT') || '|' || (data -> 'selectedClauses')::text$q$, 'ABSENT|[5]');
select bridge_test.cl_check('CL-22 naming somebody else''s report as the original does not borrow its clauses', null, 'emp1',
  $q$insert into public.reports (id, device_id, data, created_at, updated_at) values ('cl-new', auth.uid()::text, '{"id":"cl-new","surveyType":"general_safety","copiedFromId":"cl-gs-owner","safetyClauses":["HACK"]}', 2, 2) returning jsonb_array_length(data -> 'safetyClauses')::text$q$, '8');
select bridge_test.cl_check('CL-23 naming a report that does not exist as the original', null, 'emp1',
  $q$insert into public.reports (id, device_id, data, created_at, updated_at) values ('cl-new', auth.uid()::text, '{"id":"cl-new","surveyType":"general_safety","copiedFromId":"no-such-report","safetyClauses":["HACK"]}', 2, 2) returning jsonb_array_length(data -> 'safetyClauses')::text$q$, '8');
select bridge_test.cl_check('CL-24 clauses cannot be smuggled in under another report type', null, 'emp1',
  $q$insert into public.reports (id, device_id, data, created_at, updated_at) values ('cl-new', auth.uid()::text, '{"id":"cl-new","surveyType":"accessibility","safetyClauses":["HACK"],"riskDisclaimers":["HACK"]}', 2, 2) returning coalesce((data -> 'safetyClauses')::text, 'ABSENT') || '|' || coalesce((data -> 'riskDisclaimers')::text, 'ABSENT')$q$, 'ABSENT|ABSENT');
select bridge_test.cl_check('CL-25 retyping a report as general safety brings no clauses with it', null, 'emp1',
  $q$update public.reports set data = data || '{"surveyType":"general_safety","safetyClauses":["HACK"]}' where id = 'cl-risk-emp' returning coalesce((data -> 'safetyClauses')::text, 'ABSENT')$q$, 'ABSENT');

-- ── Risk surveys that already exist: same lock on their disclaimers ──
select bridge_test.cl_check('CL-26 employee rewrites risk disclaimers', null, 'emp1',
  $q$update public.reports set data = jsonb_set(data, '{riskDisclaimers}', '["HACK"]') where id = 'cl-risk-emp' returning (data -> 'riskDisclaimers')::text$q$, '["R1", "R2"]');
select bridge_test.cl_check('CL-27 a new risk survey by an employee carries no list of its own', null, 'emp1',
  $q$insert into public.reports (id, device_id, data, created_at, updated_at) values ('cl-new', auth.uid()::text, '{"id":"cl-new","surveyType":"risk_survey","riskDisclaimers":["HACK"]}', 2, 2) returning coalesce((data -> 'riskDisclaimers')::text, 'ABSENT')$q$, 'ABSENT');

-- ── The company's default list ──
select bridge_test.cl_check('CL-28 employee reads the company list', null, 'emp1',
  $q$select jsonb_array_length(value)::text from public.company_report_defaults where key = 'general_safety_clauses'$q$, '8');
select bridge_test.cl_check('CL-29 employee changes the company list', null, 'emp1',
  $q$update public.company_report_defaults set value = '["HACK"]' where key = 'general_safety_clauses' returning key$q$, 'NULL');
select bridge_test.cl_check('CL-30 admin changes the company list', null, 'admin',
  $q$update public.company_report_defaults set value = '["HACK"]' where key = 'general_safety_clauses' returning key$q$, 'NULL');
select bridge_test.cl_check('CL-31 employee adds a list of his own', null, 'emp1',
  $q$insert into public.company_report_defaults (key, value) values ('x', '["HACK"]') returning key$q$, 'ERROR');
select bridge_test.cl_check('CL-32 nobody deletes the company list, the owner included', null, 'owner',
  $q$delete from public.company_report_defaults where key = 'general_safety_clauses' returning key$q$, 'NULL');
select bridge_test.cl_check('CL-33 owner changes the company list', null, 'owner',
  $q$update public.company_report_defaults set value = '["NEW DEFAULT"]' where key = 'general_safety_clauses' returning value::text$q$, '["NEW DEFAULT"]');
select bridge_test.cl_check('CL-34 a new report follows the list the owner saved; existing reports do not',
  $s$update public.company_report_defaults set value = '["NEW DEFAULT"]' where key = 'general_safety_clauses'$s$, 'emp1',
  $q$with n as (insert into public.reports (id, device_id, data, created_at, updated_at) values ('cl-new', auth.uid()::text, '{"id":"cl-new","surveyType":"general_safety"}', 2, 2) returning data) select (select (data -> 'safetyClauses')::text from n) || '|' || (select (data -> 'safetyClauses')::text from public.reports where id = 'cl-gs-emp')$q$, '["NEW DEFAULT"]|["A", "B"]');

select name, ok, detail from bridge_test.results where name like 'CL-%' order by name;

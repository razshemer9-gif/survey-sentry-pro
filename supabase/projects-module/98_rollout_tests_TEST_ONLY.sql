-- ============================================================
-- TEST PROJECT ONLY. Stage 6.0: the rollout gate (09). Run after 09 and the 90 harness.
-- Read: select name, ok, detail from bridge_test.results where name like 'R%' order by n;
-- Ends with the mode back on owner_only and nobody in rollout_users.
-- ============================================================
delete from bridge_test.results where name like 'R%';
delete from projects.rollout_users;
insert into projects.settings (key, value) values ('rollout', 'owner_only') on conflict (key) do update set value = 'owner_only';
-- a project emp1 is already a member of (from the earlier test files), and the count of all projects
select bridge_test.keep('R_EP', (select m.project_id::text from projects.project_members m where m.user_id = bridge_test.uid('emp1') order by m.added_at limit 1));
select bridge_test.keep('R_N', (select count(*)::text from projects.projects));

-- ── owner_only (the default) ───────────────────────────────
select bridge_test.ok('R01 the default is owner_only', 'owner', $q$select projects.rollout_mode()$q$, 'owner_only');
select bridge_test.ok('R02 worker: not open', 'emp1', $q$select (projects.my_module_access()->>'allowed')$q$, 'false');
select bridge_test.fails('R03 worker cannot open a project', 'emp1', $q$select id::text from projects.create_project('a9a9a9a9-0003-4a9a-8a9a-000000000003', 'mass_event', 'R03', null, null, null, null)$q$, 'not open for this user|no permission');
select bridge_test.ok('R04 worker sees no project, even his own', 'emp1', $q$select count(*)::text from projects.projects$q$, '0');
select bridge_test.ok('R05 worker reads nothing in any table', 'emp1', $q$select ((select count(*) from projects.files) + (select count(*) from projects.messages) + (select count(*) from projects.project_members)
  + (select count(*) from projects.user_permissions) + (select count(*) from projects.project_types) + (select count(*) from projects.qualifications))::text$q$, '0');
select bridge_test.fails('R06 worker cannot add a file to his project', 'emp1', $q$select (projects.register_file(bridge_test.c('R_EP')::uuid, 'a9a9a9a9-0006-4a9a-8a9a-000000000006', 'base', 'r06.pdf', 'application/pdf', 100, repeat('d', 64)))::text$q$, 'not open|not allowed|permission|member|not found');
select bridge_test.fails('R07 worker cannot post a message', 'emp1', $q$select projects.post_message(bridge_test.c('R_EP')::uuid, 'a9a9a9a9-0007-4a9a-8a9a-000000000007', 'note', 'worker', 'R07', null, null, false, null)::text$q$, 'not open|not allowed|permission|member|not found');
select bridge_test.fails('R08 worker cannot read the missing list', 'emp1', $q$select projects.missing_essentials(bridge_test.c('R_EP')::uuid)::text$q$, 'not open|not allowed|permission|member|not found');
select bridge_test.ok('R09 owner sees every project', 'owner', $q$select (count(*) = bridge_test.c('R_N')::int)::text from projects.projects$q$, 'true');
select bridge_test.keep('R_OP', bridge_test.ok('R10 owner opens a project', 'owner', $q$select id::text from projects.create_project('a9a9a9a9-0010-4a9a-8a9a-000000000010', 'mass_event', 'TEST R10 בעלים בלבד', null, null, null, null)$q$));
select bridge_test.keep('R_N1', (select count(*)::text from projects.projects));
select bridge_test.fails('R11 owner cannot add a worker the module is not open to', 'owner', $q$select projects.add_member(bridge_test.c('R_OP')::uuid, bridge_test.uid('emp2'), 'field')::text$q$, 'not open to this user');
select bridge_test.fails('R12 owner cannot let such a worker open projects', 'owner', $q$select projects.set_user_permissions(bridge_test.uid('emp2'), true, false, true)::text$q$, 'not open to this user');
select bridge_test.ok('R13 station: open', 'station', $q$select (projects.my_module_access()->>'allowed')$q$, 'true');
select bridge_test.ok('R14 station sees projects', 'station', $q$select (count(*) > 0)::text from projects.projects$q$, 'true');
select bridge_test.fails('R15 admin is blocked like a worker', 'admin', $q$select id::text from projects.create_project('a9a9a9a9-0015-4a9a-8a9a-000000000015', 'mass_event', 'R15', null, null, null, null)$q$, 'not open for this user|no permission');
select bridge_test.ok('R16 admin sees nothing', 'admin', $q$select count(*)::text from projects.projects$q$, '0');
select bridge_test.fails('R17 worker cannot change the mode', 'emp1', $q$select projects.set_rollout('open')$q$, 'owner only');
select bridge_test.fails('R18 worker cannot open it to himself', 'emp1', $q$select projects.set_rollout_user(bridge_test.uid('emp1'), true)::text$q$, 'owner only');
select bridge_test.fails('R19 worker cannot read the status', 'emp1', $q$select projects.rollout_status()::text$q$, 'owner only');
select bridge_test.fails('R20 worker cannot read the list or the log directly', 'emp1', $q$select count(*)::text from projects.rollout_users$q$, 'permission denied');
select bridge_test.fails('R21 anonymous: nothing', 'anon', $q$select projects.my_module_access()::text$q$, 'permission denied');
select bridge_test.fails('R22 worker cannot write the settings directly', 'emp1', $q$update projects.settings set value = 'open' where key = 'rollout' returning value$q$, 'permission denied');

-- ── selected: the owner opens it to emp1 only (no code change) ──
select bridge_test.ok('R23 owner: selected', 'owner', $q$select projects.set_rollout('selected')$q$, 'selected');
select bridge_test.ok('R24 owner opens it to emp1', 'owner', $q$select projects.set_rollout_user(bridge_test.uid('emp1'), true, 'TEST R24')::text$q$, 'true');
select bridge_test.ok('R25 emp1: open', 'emp1', $q$select (projects.my_module_access()->>'allowed')$q$, 'true');
select bridge_test.ok('R26 emp1 sees his project again', 'emp1', $q$select count(*)::text from projects.projects where id = bridge_test.c('R_EP')::uuid$q$, '1');
select bridge_test.ok('R27 emp1 does not see the owner''s project', 'emp1', $q$select count(*)::text from projects.projects where id = bridge_test.c('R_OP')::uuid$q$, '0');
select bridge_test.ok('R28 owner adds emp1 to his project', 'owner', $q$select projects.add_member(bridge_test.c('R_OP')::uuid, bridge_test.uid('emp1'), 'field')::text$q$);
select bridge_test.ok('R29 emp1 now sees it', 'emp1', $q$select count(*)::text from projects.projects where id = bridge_test.c('R_OP')::uuid$q$, '1');
select bridge_test.fails('R30 emp2 is still out', 'emp2', $q$select id::text from projects.create_project('a9a9a9a9-0030-4a9a-8a9a-000000000030', 'mass_event', 'R30', null, null, null, null)$q$, 'not open for this user|no permission');
select bridge_test.fails('R31 and cannot be added', 'owner', $q$select projects.add_member(bridge_test.c('R_OP')::uuid, bridge_test.uid('emp2'), 'field')::text$q$, 'not open to this user');
select bridge_test.ok('R32 owner closes it for emp1 again', 'owner', $q$select projects.set_rollout_user(bridge_test.uid('emp1'), false)::text$q$, 'false');
select bridge_test.ok('R33 emp1 sees nothing again', 'emp1', $q$select count(*)::text from projects.projects$q$, '0');
select bridge_test.ok('R34 ...and his data is kept', 'owner', $q$select count(*)::text from projects.project_members where project_id = bridge_test.c('R_OP')::uuid and user_id = bridge_test.uid('emp1')$q$, '1');

-- ── off: the module switched off, nothing deleted ──────────
select bridge_test.ok('R35 owner: off', 'owner', $q$select projects.set_rollout('off')$q$, 'off');
select bridge_test.ok('R36 owner sees nothing while off', 'owner', $q$select count(*)::text from projects.projects$q$, '0');
select bridge_test.ok('R37 owner is not "owner" for the module while off', 'owner', $q$select projects.is_owner()::text$q$, 'false');
select bridge_test.fails('R38 owner cannot open a project while off', 'owner', $q$select id::text from projects.create_project('a9a9a9a9-0038-4a9a-8a9a-000000000038', 'mass_event', 'R38', null, null, null, null)$q$, 'not open for this user|no permission');
select bridge_test.ok('R39 station sees nothing while off', 'station', $q$select count(*)::text from projects.projects$q$, '0');
insert into bridge_test.results (name, ok, detail)
  select 'R41 projects kept while off', count(*) = bridge_test.c('R_N1')::int, 'count ' || count(*) || ' / want ' || (bridge_test.c('R_N1')::int) from projects.projects;
select bridge_test.ok('R42 owner can switch it back on while off', 'owner', $q$select projects.set_rollout('owner_only')$q$, 'owner_only');
select bridge_test.ok('R43 owner sees everything again', 'owner', $q$select (count(*) = bridge_test.c('R_N1')::int)::text from projects.projects$q$, 'true');

-- ── open: still each user's own permission and membership ──
select bridge_test.ok('R44 owner: open', 'owner', $q$select projects.set_rollout('open')$q$, 'open');
select bridge_test.ok('R45 emp2: open', 'emp2', $q$select (projects.my_module_access()->>'allowed')$q$, 'true');
select bridge_test.ok('R46 emp2 sees only his own projects', 'emp2', $q$select count(*)::text from projects.projects where id = bridge_test.c('R_OP')::uuid$q$, '0');
select bridge_test.ok('R47 back to owner_only', 'owner', $q$select projects.set_rollout('owner_only')$q$, 'owner_only');
insert into bridge_test.results (name, ok, detail) select 'R48 every switch is in the log', count(*) >= 6, 'log rows ' || count(*) from projects.rollout_log;
select bridge_test.ok('R49 nobody left in the list', 'owner', $q$select jsonb_array_length(projects.rollout_status()->'users')::text$q$, '0');
-- the reports app is untouched for a worker
select bridge_test.ok('R50 worker still reads his own profile (reports app)', 'emp1', $q$select count(*)::text from public.profiles where user_id = bridge_test.uid('emp1')$q$, '1');

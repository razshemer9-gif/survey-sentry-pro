-- ============================================================
-- TEST PROJECT ONLY. Stage 4g: the approval is locked to one final version and its exact files.
-- Run after 07 and the 90 harness. Uses its own project (fixed request ids, prefix G).
-- Read: select name, ok, detail from bridge_test.results where name like 'G%' order by n;
-- ============================================================
delete from bridge_test.results where name like 'G%';

-- ── setup: a project up to the final request ───────────────
select bridge_test.keep('G_P', bridge_test.ok('G01 worker opens a project', 'emp1', $q$select id::text from projects.create_project('a7a7a7a7-0001-4a7a-8a7a-000000000001', 'mass_event', 'TEST 4g נעילת אישור', 'רחוב בדיקה 7, עיר בדיקה', date '2027-07-01', 1000, null)$q$));
select bridge_test.ok('G02 details', 'emp1', $q$select status from projects.set_details(bridge_test.c('G_P')::uuid, bridge_test.v('G_P'), '{"stage":"no","pa":"no","emergency_lighting":"no","place_hapak":"marked","place_aran":"marked","place_ev_staging":"marked","place_info_point":"marked","place_crowd_buffer":"marked"}'::jsonb)$q$, 'draft');
select bridge_test.keep('G_B', bridge_test.ok('G03 base', 'emp1', $q$select (projects.register_file(bridge_test.c('G_P')::uuid, 'a7a7a7a7-0003-4a7a-8a7a-000000000003', 'base', 'base-g.pdf', 'application/pdf', 5000, repeat('a', 63) || '1'))->>'file_id'$q$));
select bridge_test.ok('G04 marking', 'emp1', $q$select (projects.register_file(bridge_test.c('G_P')::uuid, 'a7a7a7a7-0004-4a7a-8a7a-000000000004', 'markup_png', 'mark-g.png', 'image/png', 900, repeat('a', 63) || '2', bridge_test.c('G_B')::uuid, 1))->>'transfer_state'$q$, 'declared');
select bridge_test.ok('G05 submit', 'emp1', $q$select status from projects.set_status(bridge_test.c('G_P')::uuid, 'submitted', bridge_test.v('G_P'))$q$, 'submitted');
select bridge_test.ok('G06 owner: start', 'owner', $q$select status from projects.set_status(bridge_test.c('G_P')::uuid, 'ready_for_work', bridge_test.v('G_P'))$q$, 'ready_for_work');
select bridge_test.ok('G07 station: in work', 'station', $q$select status from projects.set_status(bridge_test.c('G_P')::uuid, 'in_work', bridge_test.v('G_P'))$q$, 'in_work');
select bridge_test.ok('G08 station: in review', 'station', $q$select status from projects.set_status(bridge_test.c('G_P')::uuid, 'in_review', bridge_test.v('G_P'))$q$, 'in_review');
select bridge_test.ok('G09 owner asks for the final files', 'owner', $q$select status from projects.set_status(bridge_test.c('G_P')::uuid, 'final_requested', bridge_test.v('G_P'))$q$, 'final_requested');

-- ── finding 13: no internal word in a name the office gives ─
select bridge_test.fails('G10 an internal word in a final file name is refused', 'station', $q$select projects.register_file(bridge_test.c('G_P')::uuid, 'a7a7a7a7-0010-4a7a-8a7a-000000000010', 'final_pdf', 'claude-v1.pdf', 'application/pdf', 10, repeat('a', 63) || '3')::text$q$, 'internal word');
select bridge_test.fails('G11 a path in a note is refused', 'station', $q$select projects.register_file(bridge_test.c('G_P')::uuid, 'a7a7a7a7-0011-4a7a-8a7a-000000000011', 'final_pdf', 'plan.pdf', 'application/pdf', 10, repeat('a', 63) || '3', null, null, 'C:\CAD-Sandbox\x')::text$q$, 'internal word');

-- ── version 1: four files, then rejected ───────────────────
select bridge_test.keep('G_F1', bridge_test.ok('G12 final pdf v1', 'station', $q$select (projects.register_file(bridge_test.c('G_P')::uuid, 'a7a7a7a7-0012-4a7a-8a7a-000000000012', 'final_pdf', 'plan.pdf', 'application/pdf', 100, repeat('b', 63) || '1'))->>'file_id'$q$));
select bridge_test.keep('G_F2', bridge_test.ok('G13 final dwg v1', 'station', $q$select (projects.register_file(bridge_test.c('G_P')::uuid, 'a7a7a7a7-0013-4a7a-8a7a-000000000013', 'final_dwg', 'plan.dwg', 'application/acad', 200, repeat('b', 63) || '2'))->>'file_id'$q$));
select bridge_test.keep('G_F3', bridge_test.ok('G14 final dwf v1', 'station', $q$select (projects.register_file(bridge_test.c('G_P')::uuid, 'a7a7a7a7-0014-4a7a-8a7a-000000000014', 'final_dwf', 'plan.dwf', 'model/vnd.dwf', 300, repeat('b', 63) || '3'))->>'file_id'$q$));
select bridge_test.keep('G_F4', bridge_test.ok('G15 final zip v1', 'station', $q$select (projects.register_file(bridge_test.c('G_P')::uuid, 'a7a7a7a7-0015-4a7a-8a7a-000000000015', 'final_zip', 'plan.zip', 'application/zip', 400, repeat('b', 63) || '4'))->>'file_id'$q$));
select bridge_test.fails('G16 the old door refuses a final version', 'station', $q$select projects.register_build(bridge_test.c('G_P')::uuid, 'final', 1, null, null, true, '{}'::jsonb)::text$q$, 'register_final_build');
select bridge_test.fails('G17 three files are not a final version', 'station', $q$select projects.register_final_build(bridge_test.c('G_P')::uuid, 1, array[bridge_test.c('G_F1'), bridge_test.c('G_F2'), bridge_test.c('G_F3')]::uuid[], '{}'::jsonb)::text$q$, 'exactly four files');
select bridge_test.fails('G18 a worker cannot register a final version', 'emp1', $q$select projects.register_final_build(bridge_test.c('G_P')::uuid, 1, array[bridge_test.c('G_F1'), bridge_test.c('G_F2'), bridge_test.c('G_F3'), bridge_test.c('G_F4')]::uuid[], '{}'::jsonb)::text$q$, 'owner or station only');
select bridge_test.keep('G_V1', bridge_test.ok('G19 station registers final version 1', 'station', $q$select projects.register_final_build(bridge_test.c('G_P')::uuid, 1, array[bridge_test.c('G_F1'), bridge_test.c('G_F2'), bridge_test.c('G_F3'), bridge_test.c('G_F4')]::uuid[], '{"plan":"v1"}'::jsonb)::text$q$));
select bridge_test.ok('G20 the same version again: the same id', 'station', $q$select (projects.register_final_build(bridge_test.c('G_P')::uuid, 1, array[bridge_test.c('G_F4'), bridge_test.c('G_F3'), bridge_test.c('G_F2'), bridge_test.c('G_F1')]::uuid[], '{}'::jsonb) = bridge_test.c('G_V1')::uuid)::text$q$, 'true');
select bridge_test.ok('G21 version 1 holds 4 files', 'owner', $q$select count(*)::text from projects.build_files where build_id = bridge_test.c('G_V1')::uuid$q$, '4');
select bridge_test.ok('G22 station: waiting for approval', 'station', $q$select status from projects.set_status(bridge_test.c('G_P')::uuid, 'awaiting_signoff', bridge_test.v('G_P'))$q$, 'awaiting_signoff');
select bridge_test.fails('G23 set_status cannot approve', 'owner', $q$select status from projects.set_status(bridge_test.c('G_P')::uuid, 'approved', bridge_test.v('G_P'))$q$, 'approve_final');
select bridge_test.fails('G24 the station cannot approve', 'station', $q$select status from projects.approve_final(bridge_test.c('G_P')::uuid, bridge_test.c('G_V1')::uuid, bridge_test.v('G_P'))$q$, 'only the owner');
select bridge_test.fails('G25 a worker cannot approve', 'emp1', $q$select status from projects.approve_final(bridge_test.c('G_P')::uuid, bridge_test.c('G_V1')::uuid, bridge_test.v('G_P'))$q$, 'only the owner');
select bridge_test.ok('G26 owner rejects version 1', 'owner', $q$select status from projects.set_status(bridge_test.c('G_P')::uuid, 'corrections', bridge_test.v('G_P'), 'תיקון רוחב שער')$q$, 'corrections');

-- ── version 2: one file changed ────────────────────────────
select bridge_test.ok('G27 station: in work again', 'station', $q$select status from projects.set_status(bridge_test.c('G_P')::uuid, 'in_work', bridge_test.v('G_P'))$q$, 'in_work');
select bridge_test.ok('G28 station: in review', 'station', $q$select status from projects.set_status(bridge_test.c('G_P')::uuid, 'in_review', bridge_test.v('G_P'))$q$, 'in_review');
select bridge_test.ok('G29 owner asks for the final files again', 'owner', $q$select status from projects.set_status(bridge_test.c('G_P')::uuid, 'final_requested', bridge_test.v('G_P'))$q$, 'final_requested');
select bridge_test.keep('G_F5', bridge_test.ok('G30 a changed pdf', 'station', $q$select (projects.register_file(bridge_test.c('G_P')::uuid, 'a7a7a7a7-0030-4a7a-8a7a-000000000030', 'final_pdf', 'plan.pdf', 'application/pdf', 101, repeat('c', 63) || '1'))->>'file_id'$q$));
select bridge_test.fails('G31 version 1 with a changed file is refused', 'station', $q$select projects.register_final_build(bridge_test.c('G_P')::uuid, 1, array[bridge_test.c('G_F5'), bridge_test.c('G_F2'), bridge_test.c('G_F3'), bridge_test.c('G_F4')]::uuid[], '{}'::jsonb)::text$q$, 'a changed file is a new version');
select bridge_test.keep('G_V2', bridge_test.ok('G32 final version 2', 'station', $q$select projects.register_final_build(bridge_test.c('G_P')::uuid, 2, array[bridge_test.c('G_F5'), bridge_test.c('G_F2'), bridge_test.c('G_F3'), bridge_test.c('G_F4')]::uuid[], '{"plan":"v2"}'::jsonb)::text$q$));
select bridge_test.ok('G33 station: waiting for approval', 'station', $q$select status from projects.set_status(bridge_test.c('G_P')::uuid, 'awaiting_signoff', bridge_test.v('G_P'))$q$, 'awaiting_signoff');
select bridge_test.fails('G34 the rejected version cannot be approved', 'owner', $q$select status from projects.approve_final(bridge_test.c('G_P')::uuid, bridge_test.c('G_V1')::uuid, bridge_test.v('G_P'))$q$, 'only the latest');
select bridge_test.ok('G35 owner approves version 2', 'owner', $q$select status from projects.approve_final(bridge_test.c('G_P')::uuid, bridge_test.c('G_V2')::uuid, bridge_test.v('G_P'), 'מאושר מקצועית')$q$, 'approved');
select bridge_test.ok('G36 the project points at version 2', 'owner', $q$select (approved_build_id = bridge_test.c('G_V2')::uuid and approval_id is not null)::text from projects.projects where id = bridge_test.c('G_P')::uuid$q$, 'true');
select bridge_test.ok('G37 the approval keeps the 4 files with their sha256', 'owner', $q$select (jsonb_array_length(files) = 4 and files @> jsonb_build_array(jsonb_build_object('role','final_pdf','sha256',repeat('c', 63) || '1')))::text from projects.approvals where build_id = bridge_test.c('G_V2')::uuid$q$, 'true');
select bridge_test.fails('G38 an approval is never changed', 'owner', $q$update projects.approvals set note = 'x' returning 'x'$q$, 'permission denied');
select bridge_test.fails_as_server('G39 not even by the server', $q$update projects.approvals set note = 'x' where build_id = bridge_test.c('G_V2')::uuid$q$, 'not allowed');
select bridge_test.fails('G40 a worker cannot read approvals', 'emp1', $q$select case when count(*) = 0 then 1/0 else 0 end::text from projects.approvals$q$, 'division by zero');
select bridge_test.ok('G41 before delivery the worker sees no final file', 'emp1', $q$select count(*)::text from projects.files where project_id = bridge_test.c('G_P')::uuid and role like 'final_%'$q$, '0');
select bridge_test.ok('G42 owner delivers', 'owner', $q$select status from projects.set_status(bridge_test.c('G_P')::uuid, 'delivered', bridge_test.v('G_P'))$q$, 'delivered');
select bridge_test.ok('G43 the worker sees exactly the approved 4 files', 'emp1', $q$select count(*)::text from projects.files where project_id = bridge_test.c('G_P')::uuid and role like 'final_%'$q$, '4');
select bridge_test.ok('G44 the rejected pdf is not among them', 'emp1', $q$select count(*)::text from projects.files where id = bridge_test.c('G_F1')::uuid$q$, '0');
select bridge_test.ok('G45 another worker sees none', 'emp2', $q$select count(*)::text from projects.files where project_id = bridge_test.c('G_P')::uuid$q$, '0');

-- ── a change after the approval needs a new approval ───────
select bridge_test.ok('G46 owner reopens after delivery', 'owner', $q$select status from projects.set_status(bridge_test.c('G_P')::uuid, 'corrections', bridge_test.v('G_P'), 'שינוי אחרי מסירה')$q$, 'corrections');
select bridge_test.ok('G47 the approval is no longer in force', 'owner', $q$select (approved_build_id is null and approval_id is null)::text from projects.projects where id = bridge_test.c('G_P')::uuid$q$, 'true');
select bridge_test.ok('G48 the approval stays in the history', 'owner', $q$select count(*)::text from projects.approvals where project_id = bridge_test.c('G_P')::uuid$q$, '1');
select bridge_test.ok('G49 the revoke is in the log', 'owner', $q$select count(*)::text from projects.events where project_id = bridge_test.c('G_P')::uuid and event_type = 'approval_revoked'$q$, '1');
select bridge_test.ok('G50 the worker no longer sees final files', 'emp1', $q$select count(*)::text from projects.files where project_id = bridge_test.c('G_P')::uuid and role like 'final_%'$q$, '0');
select bridge_test.ok('G51 versions 1 and 2 stay', 'owner', $q$select count(*)::text from projects.builds where project_id = bridge_test.c('G_P')::uuid and kind = 'final'$q$, '2');

-- ── the same lock for another drawing type (energy storage): nothing depends on the type ──
select bridge_test.keep('G_S', bridge_test.ok('G60 a storage project', 'emp1', $q$select id::text from projects.create_project('a7a7a7a7-0060-4a7a-8a7a-000000000060', 'storage', 'TEST 4g אגירה', 'רחוב בדיקה 8, עיר בדיקה', null, null, null)$q$));
select bridge_test.ok('G61 base', 'emp1', $q$select (projects.register_file(bridge_test.c('G_S')::uuid, 'a7a7a7a7-0061-4a7a-8a7a-000000000061', 'base', 'base-s.pdf', 'application/pdf', 5000, repeat('d', 63) || '1'))->>'transfer_state'$q$, 'declared');
select bridge_test.ok('G62 submit', 'emp1', $q$select status from projects.set_status(bridge_test.c('G_S')::uuid, 'submitted', bridge_test.v('G_S'))$q$, 'submitted');
select bridge_test.ok('G63 owner: start', 'owner', $q$select status from projects.set_status(bridge_test.c('G_S')::uuid, 'ready_for_work', bridge_test.v('G_S'))$q$, 'ready_for_work');
select bridge_test.ok('G64 station: work, review', 'station', $q$select status from projects.set_status(bridge_test.c('G_S')::uuid, 'in_review', (projects.set_status(bridge_test.c('G_S')::uuid, 'in_work', bridge_test.v('G_S'))).row_version)$q$, 'in_review');
select bridge_test.ok('G65 owner asks for the final', 'owner', $q$select status from projects.set_status(bridge_test.c('G_S')::uuid, 'final_requested', bridge_test.v('G_S'))$q$, 'final_requested');
select bridge_test.keep('G_SV', bridge_test.ok('G66 four files, one version', 'station', $q$select projects.register_final_build(bridge_test.c('G_S')::uuid, 1, array(
  select (projects.register_file(bridge_test.c('G_S')::uuid, ('a7a7a7a7-006' || i || '-4a7a-8a7a-00000000007' || i)::uuid, r, 'storage-plan.' || e, null, 100 * i, repeat('d', 62) || '7' || i))->>'file_id'
    from (values (1,'final_pdf','pdf'),(2,'final_dwg','dwg'),(3,'final_dwf','dwf'),(4,'final_zip','zip')) v(i,r,e))::uuid[], '{}'::jsonb)::text$q$));
select bridge_test.ok('G67 station: waiting for approval', 'station', $q$select status from projects.set_status(bridge_test.c('G_S')::uuid, 'awaiting_signoff', bridge_test.v('G_S'))$q$, 'awaiting_signoff');
select bridge_test.ok('G68 owner approves the storage version', 'owner', $q$select status from projects.approve_final(bridge_test.c('G_S')::uuid, bridge_test.c('G_SV')::uuid, bridge_test.v('G_S'))$q$, 'approved');
select bridge_test.ok('G69 owner delivers', 'owner', $q$select status from projects.set_status(bridge_test.c('G_S')::uuid, 'delivered', bridge_test.v('G_S'))$q$, 'delivered');
select bridge_test.ok('G70 the worker sees the 4 approved files', 'emp1', $q$select count(*)::text from projects.files where project_id = bridge_test.c('G_S')::uuid and role like 'final_%'$q$, '4');

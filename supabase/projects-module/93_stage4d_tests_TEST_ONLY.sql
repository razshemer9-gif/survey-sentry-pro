-- ============================================================
-- TEST PROJECT ONLY. Stage 4d: files linked to a correction, closing a correction.
-- Run after 04 and the 90 harness. Uses its own project (fixed request ids).
-- Read: select name, ok, detail from bridge_test.results where name like 'D%' order by n;
-- Expected: every row ok = true. Running it again: rows repeat, results stay true.
-- ============================================================
delete from bridge_test.results where name like 'D%';

select bridge_test.keep('D_P', bridge_test.ok('D01 worker opens a test project', 'emp1', $q$select id::text from projects.create_project('d4d4d4d4-0001-4d4d-8d4d-000000000001', 'mass_event', 'TEST 4d קישור תיקונים', 'רחוב בדיקה 9, עיר בדיקה', date '2027-08-01', 1000, null)$q$));
select bridge_test.keep('D_F', bridge_test.ok('D02 worker adds a photo', 'emp1', $q$select (projects.register_file(bridge_test.c('D_P')::uuid, 'd4d4d4d4-0002-4d4d-8d4d-000000000002', 'site_photo', 'gate.jpg', 'image/jpeg', 1000, repeat('a', 63) || '1'))->>'file_id'$q$));
-- Since 4f a review PDF is registered only while drawing or in review (06/07): bring the project to in_work first.
select bridge_test.ok('D02b details', 'emp1', $q$select status from projects.set_details(bridge_test.c('D_P')::uuid, bridge_test.v('D_P'), '{"stage":"no","pa":"no","emergency_lighting":"no","place_hapak":"marked","place_aran":"marked","place_ev_staging":"marked","place_info_point":"marked","place_crowd_buffer":"marked"}'::jsonb)$q$, 'draft');
select bridge_test.keep('D_B', bridge_test.ok('D02c base', 'emp1', $q$select (projects.register_file(bridge_test.c('D_P')::uuid, 'd4d4d4d4-0008-4d4d-8d4d-000000000008', 'base', 'base-d.pdf', 'application/pdf', 5000, repeat('d', 63) || '1'))->>'file_id'$q$));
select bridge_test.ok('D02d marking', 'emp1', $q$select (projects.register_file(bridge_test.c('D_P')::uuid, 'd4d4d4d4-0009-4d4d-8d4d-000000000009', 'markup_png', 'mark-d.png', 'image/png', 900, repeat('d', 63) || '2', bridge_test.c('D_B')::uuid, 1))->>'transfer_state'$q$, 'declared');
select bridge_test.ok('D02e submit', 'emp1', $q$select status from projects.set_status(bridge_test.c('D_P')::uuid, 'submitted', bridge_test.v('D_P'))$q$, 'submitted');
select bridge_test.ok('D02f owner: start', 'owner', $q$select status from projects.set_status(bridge_test.c('D_P')::uuid, 'ready_for_work', bridge_test.v('D_P'))$q$, 'ready_for_work');
select bridge_test.ok('D02g station: in work', 'station', $q$select status from projects.set_status(bridge_test.c('D_P')::uuid, 'in_work', bridge_test.v('D_P'))$q$, 'in_work');
select bridge_test.keep('D_R', bridge_test.ok('D03 station adds a review PDF', 'station', $q$select (projects.register_file(bridge_test.c('D_P')::uuid, 'd4d4d4d4-0003-4d4d-8d4d-000000000003', 'review_pdf', 'review.pdf', 'application/pdf', 2000, repeat('b', 63) || '1'))->>'file_id'$q$));
select bridge_test.keep('D_A', bridge_test.ok('D04 owner adds a correction photo', 'owner', $q$select (projects.register_file(bridge_test.c('D_P')::uuid, 'd4d4d4d4-0004-4d4d-8d4d-000000000004', 'correction_attachment', 'fix.jpg', 'image/jpeg', 1500, repeat('c', 63) || '1'))->>'file_id'$q$));
select bridge_test.keep('D_C1', bridge_test.ok('D05 owner sends correction C1', 'owner', $q$select projects.post_message(bridge_test.c('D_P')::uuid, 'd4d4d4d4-0005-4d4d-8d4d-000000000005', 'correction', 'owner', 'להזיז את השער', null, 'C1')::text$q$));
select bridge_test.keep('D_C2', bridge_test.ok('D06 owner sends correction C2', 'owner', $q$select projects.post_message(bridge_test.c('D_P')::uuid, 'd4d4d4d4-0006-4d4d-8d4d-000000000006', 'correction', 'owner', 'להוסיף ברז', null, 'C2')::text$q$));
select bridge_test.keep('D_Q', bridge_test.ok('D07 owner asks a question', 'owner', $q$select projects.post_message(bridge_test.c('D_P')::uuid, 'd4d4d4d4-0007-4d4d-8d4d-000000000007', 'question', 'owner', 'שאלה', null, 'Q1')::text$q$));

-- linking
select bridge_test.ok('D10 owner links the worker photo to C1', 'owner', $q$select projects.attach_file_to_correction(bridge_test.c('D_F')::uuid, bridge_test.c('D_C1')::uuid)::text$q$, '');
select bridge_test.ok('D11 owner links the correction photo to C1', 'owner', $q$select projects.attach_file_to_correction(bridge_test.c('D_A')::uuid, bridge_test.c('D_C1')::uuid)::text$q$, '');
select bridge_test.ok('D12 linking again changes nothing', 'owner', $q$select projects.attach_file_to_correction(bridge_test.c('D_A')::uuid, bridge_test.c('D_C1')::uuid)::text$q$, '');
select bridge_test.ok('D13 C1 has exactly 2 linked files', 'station', $q$select count(*)::text from projects.correction_files where message_id = bridge_test.c('D_C1')::uuid$q$, '2');
select bridge_test.fails('D14 station cannot link', 'station', $q$select projects.attach_file_to_correction(bridge_test.c('D_F')::uuid, bridge_test.c('D_C2')::uuid)::text$q$, 'only the owner');
select bridge_test.fails('D15 worker cannot link', 'emp1', $q$select projects.attach_file_to_correction(bridge_test.c('D_F')::uuid, bridge_test.c('D_C2')::uuid)::text$q$, 'only the owner');
select bridge_test.fails('D16 an output file cannot be linked', 'owner', $q$select projects.attach_file_to_correction(bridge_test.c('D_R')::uuid, bridge_test.c('D_C2')::uuid)::text$q$, 'only an input file');
select bridge_test.fails('D17 a question is not a correction', 'owner', $q$select projects.attach_file_to_correction(bridge_test.c('D_F')::uuid, bridge_test.c('D_Q')::uuid)::text$q$, 'correction not found');
select bridge_test.fails('D18 a file of another project cannot be linked', 'owner', $q$select projects.attach_file_to_correction((select id from projects.files where project_id <> bridge_test.c('D_P')::uuid limit 1), bridge_test.c('D_C2')::uuid)::text$q$, 'not of this project');
select bridge_test.ok('D19 worker sees no links', 'emp1', $q$select count(*)::text from projects.correction_files$q$, '0');
select bridge_test.fails('D20 a link is never deleted', 'owner', $q$delete from projects.correction_files returning 'x'$q$, 'permission denied');
select bridge_test.fails_as_server('D21 a link is never deleted, even by the server', $q$delete from projects.correction_files where message_id = bridge_test.c('D_C1')::uuid$q$, 'not allowed');

-- closing
select bridge_test.ok('D30 station closes C1 as done', 'station', $q$select projects.close_correction(bridge_test.c('D_C1')::uuid, 'done')->>'status'$q$, 'done');
select bridge_test.ok('D31 C1 status is done', 'owner', $q$select status from projects.messages where id = bridge_test.c('D_C1')::uuid$q$, 'done');
select bridge_test.ok('D32 closing again = repeat, no change', 'station', $q$select projects.close_correction(bridge_test.c('D_C1')::uuid, 'done')->>'repeat'$q$, 'true');
select bridge_test.fails('D33 not_done without a reason is refused', 'station', $q$select projects.close_correction(bridge_test.c('D_C2')::uuid, 'not_done')::text$q$, 'needs a reason');
select bridge_test.ok('D34 station: C2 not done, with a reason', 'station', $q$select projects.close_correction(bridge_test.c('D_C2')::uuid, 'not_done', 'אין מיקום בסימון')->>'status'$q$, 'not_done');
select bridge_test.ok('D35 the reason is a note to the owner under C2', 'owner', $q$select kind || '/' || audience || '/' || body from projects.messages where parent_id = bridge_test.c('D_C2')::uuid$q$, 'note/owner/אין מיקום בסימון');
select bridge_test.fails('D36 worker cannot close', 'emp1', $q$select projects.close_correction(bridge_test.c('D_C2')::uuid, 'done')::text$q$, 'owner or station only');
select bridge_test.fails('D37 only done / not_done', 'station', $q$select projects.close_correction(bridge_test.c('D_C2')::uuid, 'accepted')::text$q$, 'done or not_done');
select bridge_test.fails('D38 a question cannot be closed this way', 'station', $q$select projects.close_correction(bridge_test.c('D_Q')::uuid, 'done')::text$q$, 'correction not found');
select bridge_test.ok('D39 C1 text unchanged', 'owner', $q$select body from projects.messages where id = bridge_test.c('D_C1')::uuid$q$, 'להזיז את השער');

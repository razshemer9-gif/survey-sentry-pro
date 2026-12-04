-- ============================================================
-- TEST PROJECT ONLY. Run after 00 baseline, 01 schema and 90 harness.
-- Each line runs as a dummy user with the real phone role.
-- Read the result: select n, name, ok, detail from bridge_test.results order by n;
-- Expected: every row ok = true.
-- Note: a value changed by a function call and read back in the SAME
-- statement shows the old value (one snapshot per statement). Such reads
-- are separate lines below.
-- ============================================================
truncate bridge_test.results;

-- ── Setup by the owner ─────────────────────────────────────
select bridge_test.ok('S01 owner sets permissions', 'owner', $q$select (projects.set_user_permissions(bridge_test.uid('emp1'), true, false, true))::text || (projects.set_user_permissions(bridge_test.uid('emp2'), true, false, true))::text || (projects.set_user_permissions(bridge_test.uid('station'), false, true, true))::text$q$);
select bridge_test.fails('S02 worker cannot make himself station', 'emp1', $q$select projects.set_user_permissions(bridge_test.uid('emp1'), true, true, true)::text$q$, 'owner only');
select bridge_test.fails('S03 admin (reports admin) cannot set permissions', 'admin', $q$select projects.set_user_permissions(bridge_test.uid('admin'), true, true, true)::text$q$, 'owner only');

-- ── Projects: create, idempotency, codes ───────────────────
select bridge_test.keep('P1', bridge_test.ok('P01 worker creates a draft', 'emp1', $q$select id::text from projects.create_project('11111111-1111-4111-8111-111111111111', 'mass_event', 'TEST אירוע בדיקה', 'רחוב בדיקה 1, עיר בדיקה', date '2027-05-01', null, 'הערת בדיקה')$q$));
select bridge_test.ok('P02 code is EV-<year>-0001', 'emp1', $q$select code from projects.projects where id = bridge_test.c('P1')::uuid$q$, 'EV-' || extract(year from now() at time zone 'Asia/Jerusalem')::int || '-0001');
select bridge_test.ok('P03 same request again = same project, no new code', 'emp1', $q$select (id::text = bridge_test.c('P1'))::text from projects.create_project('11111111-1111-4111-8111-111111111111', 'mass_event', 'TEST אירוע בדיקה')$q$, 'true');
select bridge_test.ok('P04 counter not advanced by the repeat', 'emp2', $q$select code from projects.create_project('22222222-2222-4222-8222-222222222222', 'mass_event', 'TEST אירוע של עובד 2')$q$, 'EV-' || extract(year from now() at time zone 'Asia/Jerusalem')::int || '-0002');
select bridge_test.fails('P05 another user reusing a request id', 'emp2', $q$select id::text from projects.create_project('11111111-1111-4111-8111-111111111111', 'mass_event', 'x')$q$, 'already used');
select bridge_test.fails('P06 station (no create permission) cannot open projects', 'station', $q$select id::text from projects.create_project('33333333-3333-4333-8333-333333333333', 'storage', 'x')$q$, 'no permission');
select bridge_test.fails('P07 unknown type refused', 'emp1', $q$select id::text from projects.create_project('44444444-4444-4444-8444-444444444444', 'evacuation', 'x')$q$, 'unknown project type');
select bridge_test.ok('P08 unknown attendance stays NULL (לא ידוע)', 'emp1', $q$select coalesce(expected_attendance::text, 'NULL') from projects.projects where id = bridge_test.c('P1')::uuid$q$, 'NULL');

-- ── Who sees what ──────────────────────────────────────────
select bridge_test.ok('V01 emp1 sees only his project', 'emp1', $q$select count(*)::text from projects.projects$q$, '1');
select bridge_test.ok('V02 emp2 does not see emp1 project', 'emp2', $q$select count(*)::text from projects.projects where id = bridge_test.c('P1')::uuid$q$, '0');
select bridge_test.ok('V03 reports admin sees no projects', 'admin', $q$select count(*)::text from projects.projects$q$, '0');
select bridge_test.ok('V04 owner sees all', 'owner', $q$select count(*)::text from projects.projects$q$, '2');
select bridge_test.ok('V05 station sees all', 'station', $q$select count(*)::text from projects.projects$q$, '2');
select bridge_test.fails('V06 anon cannot read projects', 'anon', $q$select count(*)::text from projects.projects$q$, 'permission denied');
select bridge_test.fails('V07 anon cannot call functions', 'anon', $q$select id::text from projects.create_project('55555555-5555-4555-8555-555555555555', 'mass_event', 'x')$q$, 'permission denied');
select bridge_test.ok('V08 worker cannot see internal row (job folder, skill)', 'emp1', $q$select count(*)::text from projects.project_internal$q$, '0');
select bridge_test.fails('V09 worker cannot read skill_name column', 'emp1', $q$select skill_name from projects.project_types limit 1$q$, 'permission denied');
select bridge_test.ok('V10 worker reads type list without skill', 'emp1', $q$select count(*)::text from (select code, label_he from projects.project_types) t$q$, '4');
select bridge_test.ok('V11 worker sees no events (logs)', 'emp1', $q$select count(*)::text from projects.events$q$, '0');
select bridge_test.ok('V12 worker sees no settings', 'emp1', $q$select count(*)::text from projects.settings$q$, '0');
select bridge_test.ok('V13 owner sees the internal row with skill', 'owner', $q$select skill_name from projects.project_internal where project_id = bridge_test.c('P1')::uuid$q$, 'safety-plan-cad');

-- ── No direct writes for anyone ────────────────────────────
select bridge_test.fails('W01 worker direct insert', 'emp1', $q$insert into projects.projects (code, type_code, title, created_by, client_request_id) values ('EV-1-1','mass_event','x', auth.uid(), gen_random_uuid()) returning id::text$q$, 'permission denied');
select bridge_test.fails('W02 worker direct status update', 'emp1', $q$update projects.projects set status = 'approved' returning id::text$q$, 'permission denied');
select bridge_test.fails('W03 owner direct status update (must use the function)', 'owner', $q$update projects.projects set status = 'approved' returning id::text$q$, 'permission denied');
select bridge_test.fails('W04 worker direct delete', 'emp1', $q$delete from projects.projects returning id::text$q$, 'permission denied');
select bridge_test.fails('W05 worker cannot call internal log function', 'emp1', $q$select projects.log_event(null, 'fake', null, null, null)::text$q$, 'permission denied');

-- ── Edit details with versions ─────────────────────────────
select bridge_test.ok('E01 edit draft with right version', 'emp1', $q$select row_version::text from projects.update_details(bridge_test.c('P1')::uuid, bridge_test.v('P1'), 'TEST אירוע בדיקה (עודכן)', 'רחוב בדיקה 1, עיר בדיקה', date '2027-05-01', 3000, 'הערה')$q$);
select bridge_test.fails('E02 edit with a stale version = conflict, nothing lost', 'emp1', $q$select row_version::text from projects.update_details(bridge_test.c('P1')::uuid, 1, 'דורס', null, null, null, null)$q$, 'conflict');
select bridge_test.fails('E03 emp2 cannot edit emp1 project', 'emp2', $q$select row_version::text from projects.update_details(bridge_test.c('P1')::uuid, bridge_test.v('P1'), 'x', null, null, null, null)$q$, 'not found|no permission');

-- ── Files ──────────────────────────────────────────────────
select bridge_test.keep('F1', bridge_test.ok('F01 worker declares a base PDF', 'emp1', $q$select (projects.register_file(bridge_test.c('P1')::uuid, 'aaaaaaaa-0000-4000-8000-000000000001', 'base', 'TEST-base.pdf', 'application/pdf', 1048576, repeat('a', 64))) ->> 'file_id'$q$));
select bridge_test.ok('F02 state is declared, not received', 'emp1', $q$select transfer_state from projects.files where id = bridge_test.c('F1')::uuid$q$, 'declared');
select bridge_test.ok('F03 same upload again = same record (repeat)', 'emp1', $q$select (projects.register_file(bridge_test.c('P1')::uuid, 'aaaaaaaa-0000-4000-8000-000000000001', 'base', 'TEST-base.pdf', 'application/pdf', 1048576, repeat('a', 64))) ->> 'repeat'$q$, 'true');
select bridge_test.ok('F04 same bytes, new name = linked, duplicate', 'emp1', $q$select (projects.register_file(bridge_test.c('P1')::uuid, 'aaaaaaaa-0000-4000-8000-000000000002', 'marking', 'copy-of-base.pdf', 'application/pdf', 1048576, upper(repeat('a', 64)))) ->> 'duplicate'$q$, 'true');
select bridge_test.ok('F05 still one file row', 'owner', $q$select count(*)::text from projects.files where project_id = bridge_test.c('P1')::uuid$q$, '1');
select bridge_test.keep('F2', bridge_test.ok('F06 worker adds a marking photo', 'emp1', $q$select (projects.register_file(bridge_test.c('P1')::uuid, 'aaaaaaaa-0000-4000-8000-000000000003', 'marking', 'IMG_TEST.heic', 'image/heic', 3500000, repeat('b', 64))) ->> 'file_id'$q$));
select bridge_test.fails('F07 worker cannot add a review/final file', 'emp1', $q$select (projects.register_file(bridge_test.c('P1')::uuid, 'aaaaaaaa-0000-4000-8000-000000000004', 'final_pdf', 'x.pdf', 'application/pdf', 10, repeat('c', 64))) ->> 'file_id'$q$, 'cannot add files of role');
select bridge_test.fails('F08 bad sha256 refused', 'emp1', $q$select (projects.register_file(bridge_test.c('P1')::uuid, 'aaaaaaaa-0000-4000-8000-000000000005', 'base', 'x.pdf', 'application/pdf', 10, 'not-a-hash')) ->> 'file_id'$q$, 'check constraint');
select bridge_test.fails('F09 emp2 cannot add files to emp1 project', 'emp2', $q$select (projects.register_file(bridge_test.c('P1')::uuid, 'aaaaaaaa-0000-4000-8000-000000000006', 'base', 'x.pdf', 'application/pdf', 10, repeat('d', 64))) ->> 'file_id'$q$, 'not found');
select bridge_test.fails('F10 zero-size file refused', 'emp1', $q$select (projects.register_file(bridge_test.c('P1')::uuid, 'aaaaaaaa-0000-4000-8000-000000000007', 'base', 'x.pdf', 'application/pdf', 0, repeat('e', 64))) ->> 'file_id'$q$, 'check constraint');

-- ── Received only after the PC confirms the same hash ──────
select bridge_test.fails('R01 worker cannot confirm a receipt', 'emp1', $q$select projects.confirm_file_received(bridge_test.c('F1')::uuid, repeat('a', 64), 'src\app\R01\01-base-TEST-base.pdf')$q$, 'owner or station only');
select bridge_test.fails('R02 local_only: phone cannot mark a cloud upload', 'emp1', $q$select projects.mark_file_in_transit(bridge_test.c('F1')::uuid, 'mass_event/x/inputs/y/original.pdf')::text$q$, 'local_only');
select bridge_test.ok('R03 PC reports a different hash', 'station', $q$select projects.confirm_file_received(bridge_test.c('F1')::uuid, repeat('f', 64), 'src\app\R01\01-base-TEST-base.pdf')$q$, 'hash_mismatch');
select bridge_test.ok('R04 after a wrong hash the file is failed, not received', 'owner', $q$select transfer_state from projects.files where id = bridge_test.c('F1')::uuid$q$, 'failed');
select bridge_test.fails('R05 path climbing out of the job folder refused', 'station', $q$select projects.confirm_file_received(bridge_test.c('F1')::uuid, repeat('a', 64), '..\..\Windows\x.pdf')$q$, 'check constraint');
select bridge_test.fails('R06 absolute path refused', 'station', $q$select projects.confirm_file_received(bridge_test.c('F1')::uuid, repeat('a', 64), 'C:\CAD-Sandbox\x.pdf')$q$, 'check constraint');
select bridge_test.ok('R07 PC confirms the right hash', 'station', $q$select projects.confirm_file_received(bridge_test.c('F1')::uuid, repeat('a', 64), 'src\app\R01\01-base-TEST-base.pdf')$q$, 'received');
select bridge_test.ok('R08 confirm again = no change', 'station', $q$select projects.confirm_file_received(bridge_test.c('F1')::uuid, repeat('a', 64), 'src\app\R01\01-base-TEST-base.pdf')$q$, 'already_received');
select bridge_test.ok('R09 worker sees received state', 'emp1', $q$select transfer_state from projects.files where id = bridge_test.c('F1')::uuid$q$, 'received_verified');
select bridge_test.ok('R10 worker cannot see the PC path', 'emp1', $q$select count(*)::text from projects.file_receipts$q$, '0');
select bridge_test.fails('R11 cloud copy cannot be deleted before receipt', 'station', $q$select projects.mark_transit_deleted(bridge_test.c('F2')::uuid)::text$q$, 'has not confirmed');
select bridge_test.fails_as_server('R12 even the server cannot mark received without a receipt', $q$update projects.files set transfer_state = 'received_verified' where id = bridge_test.c('F2')::uuid$q$, 'matching receipt');
select bridge_test.fails_as_server('R13 file bytes record cannot be rewritten', $q$update projects.files set sha256 = repeat('9', 64) where id = bridge_test.c('F1')::uuid$q$, 'cannot be rewritten');
select bridge_test.fails_as_server('R14 receipt cannot be deleted', $q$delete from projects.file_receipts$q$, 'not allowed');

-- ── Status machine ─────────────────────────────────────────
select bridge_test.fails('T01 worker cannot approve start', 'emp1', $q$select status from projects.set_status(bridge_test.c('P1')::uuid, 'ready_for_work', bridge_test.v('P1'))$q$, 'cannot move');
select bridge_test.ok('T02 worker submits his draft', 'emp1', $q$select status || ' R' || current_round from projects.set_status(bridge_test.c('P1')::uuid, 'submitted', bridge_test.v('P1'))$q$, 'submitted R1');
select bridge_test.ok('T03 a repeated click changes nothing', 'emp1', $q$select status || ' R' || current_round from projects.set_status(bridge_test.c('P1')::uuid, 'submitted', 1)$q$, 'submitted R1');
select bridge_test.fails('T04 worker cannot edit after submit', 'emp1', $q$select row_version::text from projects.update_details(bridge_test.c('P1')::uuid, bridge_test.v('P1'), 'x', null, null, null, null)$q$, 'no permission');
select bridge_test.fails('T05 reports admin cannot approve start', 'admin', $q$select status from projects.set_status(bridge_test.c('P1')::uuid, 'ready_for_work', bridge_test.v('P1'))$q$, 'not found');
select bridge_test.fails('T06 station cannot approve start', 'station', $q$select status from projects.set_status(bridge_test.c('P1')::uuid, 'ready_for_work', bridge_test.v('P1'))$q$, 'cannot move');
select bridge_test.fails('T07 stale version refused', 'owner', $q$select status from projects.set_status(bridge_test.c('P1')::uuid, 'ready_for_work', 1)$q$, 'conflict');
select bridge_test.ok('T08 owner approves start', 'owner', $q$select status from projects.set_status(bridge_test.c('P1')::uuid, 'ready_for_work', bridge_test.v('P1'))$q$, 'ready_for_work');
select bridge_test.fails('T09 worker cannot jump to in_work', 'emp1', $q$select status from projects.set_status(bridge_test.c('P1')::uuid, 'in_work', bridge_test.v('P1'))$q$, 'cannot move');
select bridge_test.ok('T10 station pulls (in_work)', 'station', $q$select status from projects.set_status(bridge_test.c('P1')::uuid, 'in_work', bridge_test.v('P1'))$q$, 'in_work');
select bridge_test.fails('T11 worker cannot add files while in work', 'emp1', $q$select (projects.register_file(bridge_test.c('P1')::uuid, 'aaaaaaaa-0000-4000-8000-000000000008', 'site_photo', 'late.jpg', 'image/jpeg', 100, repeat('1', 64))) ->> 'file_id'$q$, 'open for input');

-- ── Questions and answers ──────────────────────────────────
select bridge_test.fails('Q01 question with internal words is refused', 'station', $q$select projects.post_message(bridge_test.c('P1')::uuid, 'bbbbbbbb-0000-4000-8000-000000000001', 'question', 'worker', 'Claude צריך לדעת את גובה הגדר')::text$q$, 'internal words');
select bridge_test.fails('Q02 question with a PC path is refused', 'station', $q$select projects.post_message(bridge_test.c('P1')::uuid, 'bbbbbbbb-0000-4000-8000-000000000002', 'question', 'worker', 'ראה קובץ C:\CAD-Sandbox\x')::text$q$, 'internal words');
select bridge_test.keep('Q1', bridge_test.ok('Q03 station asks the worker (blocking)', 'station', $q$select projects.post_message(bridge_test.c('P1')::uuid, 'bbbbbbbb-0000-4000-8000-000000000003', 'question', 'worker', 'מה גובה הגדר בצד הצפוני?', null, 'Q1', true, 'number_unit', '{"unit":"m","allow":["unknown"]}')::text$q$));
select bridge_test.keep('Q2', bridge_test.ok('Q04 station asks the owner (blocking, professional)', 'station', $q$select projects.post_message(bridge_test.c('P1')::uuid, 'bbbbbbbb-0000-4000-8000-000000000004', 'question', 'owner', 'רוחב הפתחים לא מספיק. איך להמשיך?', null, 'Q2', true, 'text')::text$q$));
select bridge_test.ok('Q05 resend of the same question = same id', 'station', $q$select (projects.post_message(bridge_test.c('P1')::uuid, 'bbbbbbbb-0000-4000-8000-000000000003', 'question', 'worker', 'מה גובה הגדר בצד הצפוני?') = bridge_test.c('Q1')::uuid)::text$q$, 'true');
select bridge_test.fails('Q06 worker cannot ask', 'emp1', $q$select projects.post_message(bridge_test.c('P1')::uuid, 'bbbbbbbb-0000-4000-8000-000000000005', 'question', 'worker', 'x')::text$q$, 'only the office');
select bridge_test.ok('T12 station: waiting for answers', 'station', $q$select status from projects.set_status(bridge_test.c('P1')::uuid, 'waiting_answers', bridge_test.v('P1'))$q$, 'waiting_answers');
select bridge_test.ok('Q07 worker sees his question only (not the owner one)', 'emp1', $q$select count(*)::text from projects.messages where kind = 'question'$q$, '1');
select bridge_test.ok('Q08 worker label = questions for you', 'emp1', $q$select projects.worker_label(bridge_test.c('P1')::uuid)$q$, 'יש שאלות אליך');
select bridge_test.fails('Q09 worker cannot answer the owner question', 'emp1', $q$select projects.post_message(bridge_test.c('P1')::uuid, 'bbbbbbbb-0000-4000-8000-000000000006', 'answer', 'worker', 'x', bridge_test.c('Q2')::uuid)::text$q$, 'only the owner|answer needs');
select bridge_test.fails('Q10 emp2 cannot answer emp1 question', 'emp2', $q$select projects.post_message(bridge_test.c('P1')::uuid, 'bbbbbbbb-0000-4000-8000-000000000007', 'answer', 'worker', 'x', bridge_test.c('Q1')::uuid)::text$q$, 'not found');
select bridge_test.ok('Q11 worker answers "לא ידוע"', 'emp1', $q$select (projects.post_message(bridge_test.c('P1')::uuid, 'bbbbbbbb-0000-4000-8000-000000000008', 'answer', 'worker', 'לא ידוע', bridge_test.c('Q1')::uuid, null, false, 'unknown') is not null)::text$q$, 'true');
select bridge_test.ok('Q12 answer resent (bad signal) = still one answer', 'emp1', $q$select (projects.post_message(bridge_test.c('P1')::uuid, 'bbbbbbbb-0000-4000-8000-000000000008', 'answer', 'worker', 'לא ידוע', bridge_test.c('Q1')::uuid))::text is not null and (select count(*) from projects.messages where kind = 'answer') = 1 $q$, 'true');
select bridge_test.ok('Q13 label now = office handling', 'emp1', $q$select projects.worker_label(bridge_test.c('P1')::uuid)$q$, 'בטיפול המשרד');
select bridge_test.fails('Q14 cannot continue while the owner question is open', 'owner', $q$select status from projects.set_status(bridge_test.c('P1')::uuid, 'ready_for_work', bridge_test.v('P1'))$q$, 'blocking questions');
select bridge_test.ok('Q15 owner answers his question', 'owner', $q$select (projects.post_message(bridge_test.c('P1')::uuid, 'bbbbbbbb-0000-4000-8000-000000000009', 'answer', 'owner', 'להוסיף יציאה בצד המזרחי', bridge_test.c('Q2')::uuid) is not null)::text$q$, 'true');
select bridge_test.ok('T13 owner continues: new round R2 (answers)', 'owner', $q$select status || ' R' || current_round from projects.set_status(bridge_test.c('P1')::uuid, 'ready_for_work', bridge_test.v('P1'))$q$, 'ready_for_work R2');
select bridge_test.fails_as_server('Q16 a sent answer cannot be edited, even by the server', $q$update projects.messages set body = 'שונה' where client_msg_id = 'bbbbbbbb-0000-4000-8000-000000000008'$q$, 'cannot be edited');
select bridge_test.fails_as_server('Q17 messages cannot be deleted', $q$delete from projects.messages$q$, 'not allowed');

-- ── Review round, builds (versions), corrections ───────────
select bridge_test.ok('B01 station pulls R2', 'station', $q$select status from projects.set_status(bridge_test.c('P1')::uuid, 'in_work', bridge_test.v('P1'))$q$, 'in_work');
select bridge_test.keep('RV1', bridge_test.ok('B02 station registers the review PDF', 'station', $q$select (projects.register_file(bridge_test.c('P1')::uuid, 'cccccccc-0000-4000-8000-000000000001', 'review_pdf', 'EV-TEST-v1-review.pdf', 'application/pdf', 4000000, repeat('2', 64))) ->> 'file_id'$q$));
select bridge_test.keep('BL1', bridge_test.ok('B03 station registers build v1 (review)', 'station', $q$select projects.register_build(bridge_test.c('P1')::uuid, 'review', 1, bridge_test.c('RV1')::uuid, true, null, '{"finish":"FINISH OK","gross_m2":null}')::text$q$));
select bridge_test.ok('B04 same build again = same id', 'station', $q$select (projects.register_build(bridge_test.c('P1')::uuid, 'review', 1, bridge_test.c('RV1')::uuid, true, null, null) = bridge_test.c('BL1')::uuid)::text$q$, 'true');
select bridge_test.ok('B05 station: in review', 'station', $q$select status from projects.set_status(bridge_test.c('P1')::uuid, 'in_review', bridge_test.v('P1'))$q$, 'in_review');
select bridge_test.ok('B06 worker does not see builds or the review PDF', 'emp1', $q$select ((select count(*) from projects.builds) + (select count(*) from projects.files where role = 'review_pdf'))::text$q$, '0');
select bridge_test.ok('B07 worker label = professional review', 'emp1', $q$select projects.worker_label(bridge_test.c('P1')::uuid)$q$, 'בבדיקה מקצועית');
select bridge_test.fails('C01 worker cannot send a correction', 'emp1', $q$select projects.post_message(bridge_test.c('P1')::uuid, 'dddddddd-0000-4000-8000-000000000001', 'correction', 'owner', 'x')::text$q$, 'only the owner');
select bridge_test.ok('C02 worker leaves a note instead', 'emp1', $q$select (projects.post_message(bridge_test.c('P1')::uuid, 'dddddddd-0000-4000-8000-000000000002', 'note', 'worker', 'נראה לי שהשער בצד הלא נכון') is not null)::text$q$, 'true');
select bridge_test.ok('C03 owner sends correction C1', 'owner', $q$select (projects.post_message(bridge_test.c('P1')::uuid, 'dddddddd-0000-4000-8000-000000000003', 'correction', 'owner', 'הגובה 2 מטר, לא לא ידוע', null, 'C1', false, null, '{"base_build":"v1","scope":"project","category":"technical","box":[0.41,0.55,0.47,0.60]}') is not null)::text$q$, 'true');
select bridge_test.fails('C04 station cannot open corrections', 'station', $q$select status from projects.set_status(bridge_test.c('P1')::uuid, 'corrections', bridge_test.v('P1'))$q$, 'cannot move');
select bridge_test.ok('C05 owner opens corrections: round R3', 'owner', $q$select status || ' R' || current_round from projects.set_status(bridge_test.c('P1')::uuid, 'corrections', bridge_test.v('P1'))$q$, 'corrections R3');
select bridge_test.ok('C06 worker does not see corrections (owner only)', 'emp1', $q$select count(*)::text from projects.messages where kind = 'correction'$q$, '0');
select bridge_test.fails('C07 base64 in payload is refused (size cap)', 'owner', $q$select projects.post_message(bridge_test.c('P1')::uuid, 'dddddddd-0000-4000-8000-000000000004', 'correction', 'owner', 'x', null, 'C2', false, null, jsonb_build_object('img', repeat('QUJD', 20000)))::text$q$, 'check constraint');

-- ── Lessons: from the station, decided by the owner only ───
select bridge_test.keep('L1', bridge_test.ok('L01 station proposes a lesson', 'station', $q$select projects.post_message(bridge_test.c('P1')::uuid, 'eeeeeeee-0000-4000-8000-000000000001', 'lesson', 'owner', 'הצעת כלל: גובה גדר תמיד נשאל לפני השרטוט', null, 'L1')::text$q$));
select bridge_test.fails('L02 station cannot accept its own lesson', 'station', $q$select projects.set_message_status(bridge_test.c('L1')::uuid, 'accepted')::text$q$, 'only the owner');
select bridge_test.ok('L03 owner accepts', 'owner', $q$select projects.set_message_status(bridge_test.c('L1')::uuid, 'accepted')::text$q$);
select bridge_test.ok('L03b lesson status (separate read)', 'owner', $q$select status from projects.messages where id = bridge_test.c('L1')::uuid$q$, 'accepted');
select bridge_test.ok('L04 worker never sees lessons', 'emp1', $q$select count(*)::text from projects.messages where kind = 'lesson'$q$, '0');

-- ── Final: owner-only approvals, DELIVERY OK required ──────
select bridge_test.ok('D01 station pulls corrections', 'station', $q$select status from projects.set_status(bridge_test.c('P1')::uuid, 'in_work', bridge_test.v('P1'))$q$, 'in_work');
select bridge_test.ok('D02 station: review v2', 'station', $q$select status from projects.set_status(bridge_test.c('P1')::uuid, 'in_review', bridge_test.v('P1'))$q$, 'in_review');
select bridge_test.fails('D03 station cannot request the final', 'station', $q$select status from projects.set_status(bridge_test.c('P1')::uuid, 'final_requested', bridge_test.v('P1'))$q$, 'cannot move');
select bridge_test.ok('D04 owner requests the final', 'owner', $q$select status from projects.set_status(bridge_test.c('P1')::uuid, 'final_requested', bridge_test.v('P1'))$q$, 'final_requested');
select bridge_test.fails('D05 final build without DELIVERY OK refused', 'station', $q$select projects.register_build(bridge_test.c('P1')::uuid, 'final', 2, null, true, false, null, 1)::text$q$, 'DELIVERY OK');
select bridge_test.ok('D06 final build with DELIVERY OK', 'station', $q$select (projects.register_build(bridge_test.c('P1')::uuid, 'final', 2, null, true, true, '{"files":4}', 1) is not null)::text$q$, 'true');
select bridge_test.ok('D07 station registers final PDF', 'station', $q$select (projects.register_file(bridge_test.c('P1')::uuid, 'cccccccc-0000-4000-8000-000000000002', 'final_pdf', 'EV-TEST-final.pdf', 'application/pdf', 9000000, repeat('3', 64))) ->> 'duplicate'$q$, 'false');
select bridge_test.ok('D08 station: awaiting sign-off', 'station', $q$select status from projects.set_status(bridge_test.c('P1')::uuid, 'awaiting_signoff', bridge_test.v('P1'))$q$, 'awaiting_signoff');
select bridge_test.ok('D09 worker cannot see the final yet', 'emp1', $q$select count(*)::text from projects.files where role like 'final_%'$q$, '0');
select bridge_test.fails('D10 station cannot approve', 'station', $q$select status from projects.set_status(bridge_test.c('P1')::uuid, 'approved', bridge_test.v('P1'))$q$, 'cannot move');
select bridge_test.fails('D11 worker cannot approve', 'emp1', $q$select status from projects.set_status(bridge_test.c('P1')::uuid, 'approved', bridge_test.v('P1'))$q$, 'cannot move');
select bridge_test.ok('Q01b qualification recorded for emp2 (grants nothing)', 'owner', $q$select (projects.add_qualification(bridge_test.uid('emp2'), 'TEST qualification', date '2027-12-31', 'dummy') is not null)::text$q$, 'true');
select bridge_test.fails('Q02b qualified worker still cannot approve', 'emp2', $q$select status from projects.set_status(bridge_test.c('P1')::uuid, 'approved', bridge_test.v('P1'))$q$, 'not found');
select bridge_test.ok('D12 owner approves', 'owner', $q$select status from projects.set_status(bridge_test.c('P1')::uuid, 'approved', bridge_test.v('P1'))$q$, 'approved');
select bridge_test.ok('D13 owner marks delivered', 'owner', $q$select status from projects.set_status(bridge_test.c('P1')::uuid, 'delivered', bridge_test.v('P1'))$q$, 'delivered');
select bridge_test.ok('D14 worker now sees the final', 'emp1', $q$select count(*)::text from projects.files where role like 'final_%'$q$, '1');
select bridge_test.ok('D15 owner closes', 'owner', $q$select status from projects.set_status(bridge_test.c('P1')::uuid, 'closed', bridge_test.v('P1'))$q$, 'closed');
select bridge_test.fails('D16 nobody edits a closed project', 'owner', $q$select row_version::text from projects.update_details(bridge_test.c('P1')::uuid, bridge_test.v('P1'), 'x', null, null, null, null)$q$, 'no permission');

-- ── Hold / deactivate on project 2 ─────────────────────────
select bridge_test.keep('P2', bridge_test.ok('H00 project 2 id', 'owner', $q$select id::text from projects.projects where client_request_id = '22222222-2222-4222-8222-222222222222'$q$));
select bridge_test.fails('H01 worker cannot hold', 'emp2', $q$select status from projects.set_status(bridge_test.c('P2')::uuid, 'on_hold', bridge_test.v('P2'))$q$, 'cannot move');
select bridge_test.ok('H02 owner holds', 'owner', $q$select status || '/' || status_before_hold from projects.set_status(bridge_test.c('P2')::uuid, 'on_hold', bridge_test.v('P2'))$q$, 'on_hold/draft');
select bridge_test.fails('H03 cannot leave hold to another status', 'owner', $q$select status from projects.set_status(bridge_test.c('P2')::uuid, 'approved', bridge_test.v('P2'))$q$, 'cannot move');
select bridge_test.ok('H04 owner returns from hold to the previous status', 'owner', $q$select status from projects.set_status(bridge_test.c('P2')::uuid, 'draft', bridge_test.v('P2'))$q$, 'draft');
select bridge_test.ok('H05 owner deactivates emp2', 'owner', $q$select projects.set_user_permissions(bridge_test.uid('emp2'), false, false, false)::text$q$);
select bridge_test.ok('H06 deactivated worker sees nothing', 'emp2', $q$select count(*)::text from projects.projects$q$, '0');

-- ── Cloud later by one setting ─────────────────────────────
select bridge_test.fails('M01 worker cannot change storage mode', 'emp1', $q$select projects.set_storage_mode('retained')::text$q$, 'owner only');
select bridge_test.fails('M02 station cannot change storage mode', 'station', $q$select projects.set_storage_mode('retained')::text$q$, 'owner only');
select bridge_test.ok('M03 owner switches to transit', 'owner', $q$select projects.set_storage_mode('transit')::text$q$);
select bridge_test.ok('M03b mode visible', 'emp1', $q$select projects.client_config() ->> 'storage_mode'$q$, 'transit');
select bridge_test.ok('M04 worker: new project with a declared file', 'emp1', $q$select (projects.register_file((select id from projects.create_project('66666666-6666-4666-8666-666666666666', 'storage', 'TEST אגירה')), 'cccccccc-0000-4000-8000-000000000009', 'base', 'TEST-storage.pdf', 'application/pdf', 2000, repeat('4', 64))) ->> 'transfer_state'$q$, 'declared');
select bridge_test.keep('F9', bridge_test.ok('M05 file id', 'owner', $q$select id::text from projects.files where client_file_id = 'cccccccc-0000-4000-8000-000000000009'$q$));
select bridge_test.ok('M06 phone marks the upload in transit', 'emp1', $q$select projects.mark_file_in_transit(bridge_test.c('F9')::uuid, 'storage/x/inputs/y/original.pdf')::text$q$);
select bridge_test.ok('M06b in transit, mode transit (separate read)', 'emp1', $q$select transfer_state || '/' || storage_mode from projects.files where id = bridge_test.c('F9')::uuid$q$, 'in_transit/transit');
select bridge_test.fails('M07 cloud copy still kept until the PC confirms', 'station', $q$select projects.mark_transit_deleted(bridge_test.c('F9')::uuid)::text$q$, 'has not confirmed');
select bridge_test.ok('M08 PC confirms, then the cloud copy may go', 'station', $q$select projects.confirm_file_received(bridge_test.c('F9')::uuid, repeat('4', 64), 'src\app\R00\01-base-TEST-storage.pdf') || '/' || (projects.mark_transit_deleted(bridge_test.c('F9')::uuid))::text$q$, 'received/');
select bridge_test.ok('M10 transit copy marked deleted after receipt', 'owner', $q$select (transfer_state = 'received_verified' and transit_deleted_at is not null)::text from projects.files where id = bridge_test.c('F9')::uuid$q$, 'true');
select bridge_test.ok('M11 owner switches to retained', 'owner', $q$select projects.set_storage_mode('retained')::text$q$);
select bridge_test.ok('M12 retained visible', 'owner', $q$select projects.client_config() ->> 'storage_mode'$q$, 'retained');
select bridge_test.ok('M13 back to local_only', 'owner', $q$select projects.set_storage_mode('local_only')::text$q$);
select bridge_test.ok('M14 local_only visible', 'emp1', $q$select projects.client_config() ->> 'storage_mode'$q$, 'local_only');

-- ── Log ────────────────────────────────────────────────────
select bridge_test.ok('G01 owner sees the event log', 'owner', $q$select (count(*) > 30)::text from projects.events$q$, 'true');
select bridge_test.ok('G02 every status change of P1 is logged in order', 'owner', $q$select string_agg(to_status, '>' order by id) from projects.events where project_id = bridge_test.c('P1')::uuid and event_type = 'status'$q$, 'submitted>ready_for_work>in_work>waiting_answers>ready_for_work>in_work>in_review>corrections>in_work>in_review>final_requested>awaiting_signoff>approved>delivered>closed');
select bridge_test.fails_as_server('G03 log cannot be edited (even server)', $q$update projects.events set event_type = 'x'$q$, 'not allowed');
select bridge_test.fails_as_server('G04 log cannot be deleted (even server)', $q$delete from projects.events$q$, 'not allowed');
select bridge_test.fails_as_server('G05 projects cannot be deleted (even server)', $q$delete from projects.projects$q$, 'not allowed');
select bridge_test.fails_as_server('G06 there is no bytea (file) column', $q$do $d$ begin if exists (select 1 from information_schema.columns where table_schema = 'projects' and data_type = 'bytea') then raise exception 'bytea found'; end if; raise exception 'no bytea column'; end $d$$q$, 'no bytea column');

-- ── Finding on the EXISTING roles rules (copied from the live repo SQL) ──
-- Expected today: a reports admin CAN make himself owner. This is a finding,
-- not a pass. Fix proposal in the phase 2 report (needs owner approval).
select bridge_test.ok('X01 FINDING: reports admin makes himself owner', 'admin', $q$update public.profiles set role = 'owner' where user_id = auth.uid() returning role$q$);
update public.profiles set role = 'admin' where user_id = bridge_test.uid('admin');
select bridge_test.fails('X03 employee cannot make himself owner', 'emp1', $q$update public.profiles set role = 'owner' where user_id = auth.uid() returning role$q$, 'only admins');

select n, name, ok, detail from bridge_test.results order by n;

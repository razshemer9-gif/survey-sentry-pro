-- ============================================================
-- TEST PROJECT ONLY. Stage 4e: the layout requirement (marking or previous plan + what changed) and answers
-- with files. Run after 05 and the 90 harness. Uses its own projects (fixed request ids).
-- Read: select name, ok, detail from bridge_test.results where name like 'E%' order by n;
-- Expected: every row ok = true. Running it again: rows repeat, results stay true.
-- ============================================================
delete from bridge_test.results where name like 'E%';

-- ── A: previous plan path ──────────────────────────────────
select bridge_test.keep('E_P', bridge_test.ok('E01 worker opens a test project', 'emp1', $q$select id::text from projects.create_project('e4e4e4e4-0001-4e4e-8e4e-000000000001', 'mass_event', 'TEST 4e תוכנית קודמת', 'רחוב בדיקה 4, עיר בדיקה', date '2027-06-01', 2000, null)$q$));
select bridge_test.ok('E02 worker fills the details, no instructions', 'emp1', $q$select status from projects.set_details(bridge_test.c('E_P')::uuid, bridge_test.v('E_P'), '{"stage":"no","pa":"yes","emergency_lighting":"yes","place_hapak":"you_place","place_aran":"you_place","place_ev_staging":"you_place","place_info_point":"you_place","place_crowd_buffer":"you_place"}'::jsonb)$q$, 'draft');
select bridge_test.keep('E_B', bridge_test.ok('E03 worker adds the base', 'emp1', $q$select (projects.register_file(bridge_test.c('E_P')::uuid, 'e4e4e4e4-0003-4e4e-8e4e-000000000003', 'base', 'base.pdf', 'application/pdf', 5000, repeat('e', 63) || '1'))->>'file_id'$q$));
select bridge_test.ok('E04 without a marking or a previous plan: the layout is missing', 'emp1', $q$select (array_to_string(projects.missing_essentials(bridge_test.c('E_P')::uuid), '|') like '%מיקום השערים, הבמה והעמדות%')::text$q$, 'true');
select bridge_test.fails('E05 submit refused: layout missing', 'emp1', $q$select status from projects.set_status(bridge_test.c('E_P')::uuid, 'submitted', bridge_test.v('E_P'))$q$, 'מיקום השערים');
select bridge_test.ok('E06 worker adds a previous plan', 'emp1', $q$select (projects.register_file(bridge_test.c('E_P')::uuid, 'e4e4e4e4-0006-4e4e-8e4e-000000000006', 'previous_plan', 'plan-2025.pdf', 'application/pdf', 6000, repeat('e', 63) || '2'))->>'transfer_state'$q$, 'declared');
select bridge_test.ok('E07 previous plan alone: asks what changed', 'emp1', $q$select (array_to_string(projects.missing_essentials(bridge_test.c('E_P')::uuid), '|') like '%תוכנית קודמת: כתבו בהוראות מה השתנה%')::text$q$, 'true');
select bridge_test.ok('E08 the layout item itself is gone', 'emp1', $q$select (array_to_string(projects.missing_essentials(bridge_test.c('E_P')::uuid), '|') like '%מיקום השערים%')::text$q$, 'false');
select bridge_test.ok('E09 worker writes what changed', 'emp1', $q$select status from projects.set_details(bridge_test.c('E_P')::uuid, bridge_test.v('E_P'), '{"stage":"no","pa":"yes","emergency_lighting":"yes","place_hapak":"you_place","place_aran":"you_place","place_ev_staging":"you_place","place_info_point":"you_place","place_crowd_buffer":"you_place","instructions_text":"לא ידוע מה השתנה"}'::jsonb)$q$, 'draft');
select bridge_test.ok('E10 nothing missing now', 'emp1', $q$select cardinality(projects.missing_essentials(bridge_test.c('E_P')::uuid))::text$q$, '0');
select bridge_test.ok('E11 worker submits', 'emp1', $q$select status from projects.set_status(bridge_test.c('E_P')::uuid, 'submitted', bridge_test.v('E_P'))$q$, 'submitted');

-- ── B: a marking alone is enough ───────────────────────────
select bridge_test.keep('E_P2', bridge_test.ok('E20 worker opens a second test project', 'emp1', $q$select id::text from projects.create_project('e4e4e4e4-0020-4e4e-8e4e-000000000020', 'mass_event', 'TEST 4e סימון', 'רחוב בדיקה 5, עיר בדיקה', date '2027-06-02', 1500, null)$q$));
select bridge_test.ok('E21 details, no instructions', 'emp1', $q$select status from projects.set_details(bridge_test.c('E_P2')::uuid, bridge_test.v('E_P2'), '{"stage":"no","pa":"no","emergency_lighting":"no","place_hapak":"marked","place_aran":"marked","place_ev_staging":"marked","place_info_point":"marked","place_crowd_buffer":"marked"}'::jsonb)$q$, 'draft');
select bridge_test.keep('E_B2', bridge_test.ok('E22 base', 'emp1', $q$select (projects.register_file(bridge_test.c('E_P2')::uuid, 'e4e4e4e4-0022-4e4e-8e4e-000000000022', 'base', 'base2.pdf', 'application/pdf', 5000, repeat('e', 63) || '3'))->>'file_id'$q$));
select bridge_test.ok('E23 marking drawn on the base', 'emp1', $q$select (projects.register_file(bridge_test.c('E_P2')::uuid, 'e4e4e4e4-0023-4e4e-8e4e-000000000023', 'markup_png', 'mark.png', 'image/png', 900, repeat('e', 63) || '4', bridge_test.c('E_B2')::uuid, 1))->>'transfer_state'$q$, 'declared');
select bridge_test.ok('E24 a marking: nothing missing', 'emp1', $q$select cardinality(projects.missing_essentials(bridge_test.c('E_P2')::uuid))::text$q$, '0');

-- ── C: an answer with a photo and a marking ────────────────
select bridge_test.ok('E30 owner approves start', 'owner', $q$select status from projects.set_status(bridge_test.c('E_P')::uuid, 'ready_for_work', bridge_test.v('E_P'))$q$, 'ready_for_work');
select bridge_test.ok('E31 station pulls', 'station', $q$select status from projects.set_status(bridge_test.c('E_P')::uuid, 'in_work', bridge_test.v('E_P'))$q$, 'in_work');
select bridge_test.fails('E32 no open question: an answer file is refused', 'emp1', $q$select (projects.register_file(bridge_test.c('E_P')::uuid, 'e4e4e4e4-0032-4e4e-8e4e-000000000032', 'answer_attachment', 'x.jpg', 'image/jpeg', 100, repeat('e', 63) || '5'))::text$q$, 'no open question');
select bridge_test.keep('E_Q', bridge_test.ok('E33 station asks the worker (mark)', 'station', $q$select projects.post_message(bridge_test.c('E_P')::uuid, 'e4e4e4e4-0033-4e4e-8e4e-000000000033', 'question', 'worker', 'סמנו את שער הכניסה', null, 'Q1', true, 'mark', null)::text$q$));
select bridge_test.ok('E34 station: waiting for answers', 'station', $q$select status from projects.set_status(bridge_test.c('E_P')::uuid, 'waiting_answers', bridge_test.v('E_P'))$q$, 'waiting_answers');
select bridge_test.keep('E_F1', bridge_test.ok('E35 worker adds a photo for the answer', 'emp1', $q$select (projects.register_file(bridge_test.c('E_P')::uuid, 'e4e4e4e4-0035-4e4e-8e4e-000000000035', 'answer_attachment', 'gate.jpg', 'image/jpeg', 1200, repeat('e', 63) || '6'))->>'file_id'$q$));
select bridge_test.keep('E_F2', bridge_test.ok('E36 worker marks on the base for the answer', 'emp1', $q$select (projects.register_file(bridge_test.c('E_P')::uuid, 'e4e4e4e4-0036-4e4e-8e4e-000000000036', 'answer_attachment', 'mark-q1.png', 'image/png', 800, repeat('e', 63) || '7', bridge_test.c('E_B')::uuid, 1))->>'file_id'$q$));
select bridge_test.fails('E37 another worker cannot add files here', 'emp2', $q$select (projects.register_file(bridge_test.c('E_P')::uuid, 'e4e4e4e4-0037-4e4e-8e4e-000000000037', 'answer_attachment', 'y.jpg', 'image/jpeg', 100, repeat('e', 63) || '8'))::text$q$, 'not found');
select bridge_test.keep('E_A', bridge_test.ok('E38 worker answers (mark: files + a short line; a body is required)', 'emp1', $q$select projects.post_message(bridge_test.c('E_P')::uuid, 'e4e4e4e4-0038-4e4e-8e4e-000000000038', 'answer', 'worker', 'ראו את הסימון והתמונה', bridge_test.c('E_Q')::uuid, null, false, 'mark', '{"files":2}'::jsonb)::text$q$));
select bridge_test.ok('E39 worker links the photo', 'emp1', $q$select projects.attach_file_to_answer(bridge_test.c('E_F1')::uuid, bridge_test.c('E_A')::uuid)::text$q$, '');
select bridge_test.ok('E40 worker links the marking', 'emp1', $q$select projects.attach_file_to_answer(bridge_test.c('E_F2')::uuid, bridge_test.c('E_A')::uuid)::text$q$, '');
select bridge_test.ok('E41 linking again changes nothing', 'emp1', $q$select projects.attach_file_to_answer(bridge_test.c('E_F2')::uuid, bridge_test.c('E_A')::uuid)::text$q$, '');
select bridge_test.ok('E42 station sees 2 files on the answer', 'station', $q$select count(*)::text from projects.answer_files where message_id = bridge_test.c('E_A')::uuid$q$, '2');
select bridge_test.ok('E43 worker sees his own links', 'emp1', $q$select count(*)::text from projects.answer_files where message_id = bridge_test.c('E_A')::uuid$q$, '2');
select bridge_test.ok('E44 another worker sees none', 'emp2', $q$select count(*)::text from projects.answer_files$q$, '0');
select bridge_test.fails('E45 station cannot link to the worker answer', 'station', $q$select projects.attach_file_to_answer(bridge_test.c('E_B')::uuid, bridge_test.c('E_A')::uuid)::text$q$, 'only the one who answered');
select bridge_test.fails('E46 a question is not an answer', 'emp1', $q$select projects.attach_file_to_answer(bridge_test.c('E_F1')::uuid, bridge_test.c('E_Q')::uuid)::text$q$, 'answer not found');
select bridge_test.fails('E47 a file of another project cannot be linked', 'owner', $q$select projects.attach_file_to_answer(bridge_test.c('E_B2')::uuid, bridge_test.c('E_A')::uuid)::text$q$, 'not of this project');
select bridge_test.fails('E48 a link is never deleted', 'emp1', $q$delete from projects.answer_files returning 'x'$q$, 'permission denied');
select bridge_test.fails_as_server('E49 a link is never deleted, even by the server', $q$delete from projects.answer_files where message_id = bridge_test.c('E_A')::uuid$q$, 'not allowed');
select bridge_test.ok('E50 the question is answered', 'station', $q$select status from projects.messages where id = bridge_test.c('E_Q')::uuid$q$, 'answered');
select bridge_test.fails('E51 after the answer: no more answer files', 'emp1', $q$select (projects.register_file(bridge_test.c('E_P')::uuid, 'e4e4e4e4-0052-4e4e-8e4e-000000000052', 'answer_attachment', 'late.jpg', 'image/jpeg', 100, repeat('e', 62) || '19'))::text$q$, 'no open question');
select bridge_test.ok('E52 the link is in the log', 'owner', $q$select count(*)::text from projects.events where project_id = bridge_test.c('E_P')::uuid and event_type = 'answer_file'$q$, '2');

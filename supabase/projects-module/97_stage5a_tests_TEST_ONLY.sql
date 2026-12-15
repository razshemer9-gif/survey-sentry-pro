-- ============================================================
-- TEST PROJECT ONLY. Stage 5a: a draft with its questions; the owner passes questions on; no final with a blocker.
-- Run after 08 and the 90 harness. Uses its own project (fixed request ids, prefix S).
-- Read: select name, ok, detail from bridge_test.results where name like 'S%' order by n;
-- ============================================================
delete from bridge_test.results where name like 'S%';

-- ── setup: a project in review (the draft) ─────────────────
select bridge_test.keep('S_P', bridge_test.ok('S01 worker opens a project', 'emp1', $q$select id::text from projects.create_project('a8a8a8a8-0001-4a8a-8a8a-000000000001', 'mass_event', 'TEST 5a טיוטה ושאלות', 'רחוב בדיקה 8, עיר בדיקה', date '2027-07-01', 1000, null)$q$));
select bridge_test.ok('S02 details', 'emp1', $q$select status from projects.set_details(bridge_test.c('S_P')::uuid, bridge_test.v('S_P'), '{"stage":"no","pa":"no","emergency_lighting":"no","place_hapak":"marked","place_aran":"marked","place_ev_staging":"marked","place_info_point":"marked","place_crowd_buffer":"marked"}'::jsonb)$q$, 'draft');
select bridge_test.keep('S_B', bridge_test.ok('S03 base', 'emp1', $q$select (projects.register_file(bridge_test.c('S_P')::uuid, 'a8a8a8a8-0003-4a8a-8a8a-000000000003', 'base', 'base-s.pdf', 'application/pdf', 5000, repeat('c', 63) || '1'))->>'file_id'$q$));
select bridge_test.ok('S04 marking', 'emp1', $q$select (projects.register_file(bridge_test.c('S_P')::uuid, 'a8a8a8a8-0004-4a8a-8a8a-000000000004', 'markup_png', 'mark-s.png', 'image/png', 900, repeat('c', 63) || '2', bridge_test.c('S_B')::uuid, 1))->>'transfer_state'$q$, 'declared');
select bridge_test.ok('S05 submit', 'emp1', $q$select status from projects.set_status(bridge_test.c('S_P')::uuid, 'submitted', bridge_test.v('S_P'))$q$, 'submitted');
select bridge_test.ok('S06 owner: start', 'owner', $q$select status from projects.set_status(bridge_test.c('S_P')::uuid, 'ready_for_work', bridge_test.v('S_P'))$q$, 'ready_for_work');
select bridge_test.ok('S07 station: in work', 'station', $q$select status from projects.set_status(bridge_test.c('S_P')::uuid, 'in_work', bridge_test.v('S_P'))$q$, 'in_work');
select bridge_test.ok('S08 station: the draft is in review', 'station', $q$select status from projects.set_status(bridge_test.c('S_P')::uuid, 'in_review', bridge_test.v('S_P'))$q$, 'in_review');

-- ── the questions go to the owner, one of them blocking ────
select bridge_test.keep('S_Q1', bridge_test.ok('S09 station asks the owner (blocking)', 'station', $q$select projects.post_message(bridge_test.c('S_P')::uuid, 'a8a8a8a8-0009-4a8a-8a8a-000000000009', 'question', 'owner', 'כמה תאי שירותים לשרטט?', null, 'Q1', true, 'text')::text$q$));
select bridge_test.keep('S_Q2', bridge_test.ok('S10 station asks the owner (not blocking)', 'station', $q$select projects.post_message(bridge_test.c('S_P')::uuid, 'a8a8a8a8-0010-4a8a-8a8a-000000000010', 'question', 'owner', 'יש ברז כיבוי באתר?', null, 'Q2', false, 'yes_no')::text$q$));
select bridge_test.ok('S11 the review status stays (draft with questions)', 'owner', $q$select status from projects.projects where id = bridge_test.c('S_P')::uuid$q$, 'in_review');

-- ── 3: no final while a blocker is open ────────────────────
select bridge_test.fails('S12 owner cannot ask for the final with a blocker open', 'owner', $q$select status from projects.set_status(bridge_test.c('S_P')::uuid, 'final_requested', bridge_test.v('S_P'))$q$, 'cannot go final');

-- ── 1: the owner passes his question on to the worker ──────
select bridge_test.keep('S_F', bridge_test.ok('S13 owner passes Q1 on to the worker (text edited)', 'owner', $q$select projects.post_message(bridge_test.c('S_P')::uuid, 'a8a8a8a8-0013-4a8a-8a8a-000000000013', 'question', 'worker', 'כמה תאי שירותים יוצבו באירוע?', bridge_test.c('S_Q1')::uuid, null, true, 'text')::text$q$));
select bridge_test.ok('S14 the passed-on question is not a blocker', 'owner', $q$select blocking::text from projects.messages where id = bridge_test.c('S_F')::uuid$q$, 'false');
select bridge_test.ok('S15 the worker sees it', 'emp1', $q$select count(*)::text from projects.messages where id = bridge_test.c('S_F')::uuid$q$, '1');
select bridge_test.ok('S16 the worker does not see the owner''s own question', 'emp1', $q$select count(*)::text from projects.messages where id = bridge_test.c('S_Q1')::uuid$q$, '0');
select bridge_test.fails('S17 the station cannot pass a question on', 'station', $q$select projects.post_message(bridge_test.c('S_P')::uuid, 'a8a8a8a8-0017-4a8a-8a8a-000000000017', 'question', 'worker', 'נוסח', bridge_test.c('S_Q1')::uuid, null, false, 'text')::text$q$, 'only the owner passes');
select bridge_test.fails('S18 a worker cannot pass a question on', 'emp1', $q$select projects.post_message(bridge_test.c('S_P')::uuid, 'a8a8a8a8-0018-4a8a-8a8a-000000000018', 'question', 'worker', 'נוסח', bridge_test.c('S_Q1')::uuid, null, false, 'text')::text$q$, 'only the office');
select bridge_test.keep('S_W', bridge_test.ok('S19 station asks the worker directly', 'station', $q$select projects.post_message(bridge_test.c('S_P')::uuid, 'a8a8a8a8-0019-4a8a-8a8a-000000000019', 'question', 'worker', 'צלמו את השער', null, 'Q3', false, 'photo')::text$q$));
select bridge_test.fails('S20 a worker question cannot be passed on again', 'owner', $q$select projects.post_message(bridge_test.c('S_P')::uuid, 'a8a8a8a8-0020-4a8a-8a8a-000000000020', 'question', 'worker', 'נוסח', bridge_test.c('S_W')::uuid, null, false, 'text')::text$q$, 'only the owner passes');
select bridge_test.fails('S21 passing on into the owner audience is refused', 'owner', $q$select projects.post_message(bridge_test.c('S_P')::uuid, 'a8a8a8a8-0021-4a8a-8a8a-000000000021', 'question', 'owner', 'נוסח', bridge_test.c('S_Q1')::uuid, null, false, 'text')::text$q$, 'only the owner passes');
select bridge_test.fails('S22 an internal word is still refused when passing on', 'owner', $q$select projects.post_message(bridge_test.c('S_P')::uuid, 'a8a8a8a8-0022-4a8a-8a8a-000000000022', 'question', 'worker', 'Claude שואל כמה תאים', bridge_test.c('S_Q1')::uuid, null, false, 'text')::text$q$, 'internal words');
select bridge_test.ok('S23 the worker answers', 'emp1', $q$select length(projects.post_message(bridge_test.c('S_P')::uuid, 'a8a8a8a8-0023-4a8a-8a8a-000000000023', 'answer', 'worker', '6 תאים, אחד נגיש', bridge_test.c('S_F')::uuid, null, false, 'text')::text)::text$q$, '36');
select bridge_test.ok('S24 the owner''s Q1 stays open until he answers it', 'owner', $q$select status from projects.messages where id = bridge_test.c('S_Q1')::uuid$q$, 'open');
select bridge_test.fails('S25 still no final', 'owner', $q$select status from projects.set_status(bridge_test.c('S_P')::uuid, 'final_requested', bridge_test.v('S_P'))$q$, 'cannot go final');

-- ── 2: continue with the answers, from review ──────────────
select bridge_test.fails('S26 a worker cannot continue', 'emp1', $q$select status from projects.set_status(bridge_test.c('S_P')::uuid, 'ready_for_work', bridge_test.v('S_P'))$q$, 'cannot move');
select bridge_test.fails('S27 the station cannot continue', 'station', $q$select status from projects.set_status(bridge_test.c('S_P')::uuid, 'ready_for_work', bridge_test.v('S_P'))$q$, 'cannot move');
select bridge_test.ok('S28 owner answers Q1', 'owner', $q$select length(projects.post_message(bridge_test.c('S_P')::uuid, 'a8a8a8a8-0028-4a8a-8a8a-000000000028', 'answer', 'owner', '6 תאים, אחד נגיש', bridge_test.c('S_Q1')::uuid, null, false, 'text')::text)::text$q$, '36');
select bridge_test.ok('S29 owner: continue with the answers', 'owner', $q$select status from projects.set_status(bridge_test.c('S_P')::uuid, 'ready_for_work', bridge_test.v('S_P'))$q$, 'ready_for_work');
select bridge_test.ok('S30 a new answers round', 'owner', $q$select kind from projects.rounds where project_id = bridge_test.c('S_P')::uuid order by round_no desc limit 1$q$, 'answers');
select bridge_test.ok('S31 station: in work', 'station', $q$select status from projects.set_status(bridge_test.c('S_P')::uuid, 'in_work', bridge_test.v('S_P'))$q$, 'in_work');
select bridge_test.ok('S32 station: version 2 in review', 'station', $q$select status from projects.set_status(bridge_test.c('S_P')::uuid, 'in_review', bridge_test.v('S_P'))$q$, 'in_review');
select bridge_test.ok('S33 no blocker left: the owner asks for the final', 'owner', $q$select status from projects.set_status(bridge_test.c('S_P')::uuid, 'final_requested', bridge_test.v('S_P'))$q$, 'final_requested');

-- ── a blocker raised after the final request also stops it ─
select bridge_test.ok('S34 station asks a new blocking question', 'station', $q$select length(projects.post_message(bridge_test.c('S_P')::uuid, 'a8a8a8a8-0034-4a8a-8a8a-000000000034', 'question', 'owner', 'הגדר בצפון: 1.8 או 2 מ''?', null, 'Q4', true, 'text')::text)::text$q$, '36');
select bridge_test.fails('S35 station cannot send the final for approval', 'station', $q$select status from projects.set_status(bridge_test.c('S_P')::uuid, 'awaiting_signoff', bridge_test.v('S_P'))$q$, 'cannot go final');

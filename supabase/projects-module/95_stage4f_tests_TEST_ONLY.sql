-- ============================================================
-- TEST PROJECT ONLY. Stage 4f (final review fixes). Run after 06, 94 and the full-cycle project (Z_P, closed).
-- Read: select name, ok, detail from bridge_test.results where name like 'F4f%' order by n;
-- ============================================================
delete from bridge_test.results where name like 'F4f%';

select bridge_test.ok('F4f01 worker sees his own answer files', 'emp1', $q$select (count(*) >= 2)::text from projects.files where project_id = bridge_test.c('E_P')::uuid and role = 'answer_attachment'$q$, 'true');
select bridge_test.ok('F4f02 worker sees the previous plan', 'emp1', $q$select count(*)::text from projects.files where project_id = bridge_test.c('E_P')::uuid and role = 'previous_plan'$q$, '1');
select bridge_test.ok('F4f03 a non-member sees nothing of it', 'emp2', $q$select count(*)::text from projects.files where project_id = bridge_test.c('E_P')::uuid$q$, '0');
select bridge_test.fails('F4f04 station: no final file in a closed project', 'station', $q$select projects.register_file(bridge_test.c('Z_P')::uuid, '4f4f4f4f-0004-4f4f-8f4f-000000000004', 'final_pdf', 'late.pdf', 'application/pdf', 10, repeat('f', 63) || '4')::text$q$, 'final files are registered only');
select bridge_test.fails('F4f05 station: no review file in a closed project', 'station', $q$select projects.register_file(bridge_test.c('Z_P')::uuid, '4f4f4f4f-0005-4f4f-8f4f-000000000005', 'review_pdf', 'late.pdf', 'application/pdf', 10, repeat('f', 63) || '5')::text$q$, 'review version is registered');
select bridge_test.fails('F4f06 station cannot mark a worker question answered', 'station', $q$select projects.set_message_status(bridge_test.c('E_Q')::uuid, 'answered')::text$q$, 'station only withdraws');
select bridge_test.fails('F4f07 station cannot accept a correction', 'station', $q$select projects.set_message_status(bridge_test.c('Z_C1')::uuid, 'accepted')::text$q$, 'station only withdraws');
select bridge_test.fails('F4f08 a worker cannot reuse another user''s file request id', 'emp2', $q$select projects.register_file(bridge_test.c('E_P2')::uuid, 'e4e4e4e4-0022-4e4e-8e4e-000000000022', 'base', 'x.pdf', 'application/pdf', 1, repeat('f', 63) || '8')::text$q$, 'not found|already used');

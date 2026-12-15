-- ============================================================
-- TEST PROJECT ONLY. Storage form (13) and the binder-keys fix of set_details.
-- Run after 13 and the 90 harness. Ids are fixed: before a rerun replace the prefix 5a5a5a5a (last run: 5a5a5a5a).
-- Opens the module to emp1/emp2 for the run and restores owner_only at the end.
-- Read: select name, ok, detail from bridge_test.results where name like 'AG%' order by n;
-- ============================================================
delete from bridge_test.results where name like 'AG%';
select bridge_test.run_as('owner', $q$select projects.set_rollout('selected')$q$);
select bridge_test.run_as('owner', $q$select projects.set_rollout_user(bridge_test.uid('emp1'), true, 'TEST 99b')::text$q$);
select bridge_test.run_as('owner', $q$select projects.set_rollout_user(bridge_test.uid('emp2'), true, 'TEST 99b')::text$q$);

-- ════ the storage form ════
select bridge_test.keep('AG_P', bridge_test.ok('AG01 worker opens a storage project', 'emp1', $q$select id::text from projects.create_project('5a5a5a5a-0001-4a5a-8a5a-000000000001', 'storage', 'TEST אגירה טופס', 'רחוב בדיקה 3, עיר בדיקה', null, null, null)$q$));
select bridge_test.ok('AG02 its code starts with ST', 'emp1', $q$select left(code, 3) from projects.projects where id = bridge_test.c('AG_P')::uuid$q$, 'ST-');
select bridge_test.ok('AG03 an empty storage form saves', 'emp1', $q$select status from projects.set_details(bridge_test.c('AG_P')::uuid, bridge_test.v('AG_P'), '{"form":"storage"}'::jsonb)$q$, 'draft');
select bridge_test.ok('AG04 the whole storage form saves', 'emp1', $q$select status from projects.set_details(bridge_test.c('AG_P')::uuid, bridge_test.v('AG_P'), '{"form":"storage","gush":"1234","helka":"56","migrash":"7א","client_name":"TEST לקוח בע\"מ","client_number":"510000000","client_address":"רחוב בדיקה 1, עיר בדיקה","units":2,"kwh_per_unit":261,"maker":"TEST יצרן","location":"outdoor_near","hydrant":"marked","instructions_text":"TEST הוראה"}'::jsonb)$q$, 'draft');
select bridge_test.ok('AG05 ... and is read back', 'emp1', $q$select (details->>'units') || '/' || (details->>'kwh_per_unit') || '/' || (details->>'location') from projects.projects where id = bridge_test.c('AG_P')::uuid$q$, '2/261/outdoor_near');
select bridge_test.ok('AG06 "unknown" is allowed for the system and the hydrant', 'emp1', $q$select status from projects.set_details(bridge_test.c('AG_P')::uuid, bridge_test.v('AG_P'), '{"form":"storage","units":"unknown","kwh_per_unit":"unknown","location":"unknown","hydrant":"unknown"}'::jsonb)$q$, 'draft');
select bridge_test.ok('AG07a place outdoor_near is offered', 'emp1', $q$select (details->>'location') from projects.set_details(bridge_test.c('AG_P')::uuid, bridge_test.v('AG_P'), '{"form":"storage","location":"outdoor_near"}'::jsonb)$q$, 'outdoor_near');
select bridge_test.ok('AG07b place outdoor_far is offered', 'emp1', $q$select (details->>'location') from projects.set_details(bridge_test.c('AG_P')::uuid, bridge_test.v('AG_P'), '{"form":"storage","location":"outdoor_far"}'::jsonb)$q$, 'outdoor_far');
select bridge_test.ok('AG07c place roof is offered', 'emp1', $q$select (details->>'location') from projects.set_details(bridge_test.c('AG_P')::uuid, bridge_test.v('AG_P'), '{"form":"storage","location":"roof"}'::jsonb)$q$, 'roof');
select bridge_test.ok('AG07d place indoor is offered', 'emp1', $q$select (details->>'location') from projects.set_details(bridge_test.c('AG_P')::uuid, bridge_test.v('AG_P'), '{"form":"storage","location":"indoor"}'::jsonb)$q$, 'indoor');
select bridge_test.fails('AG08 an event field is refused on a storage project', 'emp1', $q$select status from projects.set_details(bridge_test.c('AG_P')::uuid, bridge_test.v('AG_P'), '{"form":"storage","stage":"yes"}'::jsonb)$q$, 'unknown detail');
select bridge_test.fails('AG09 the fence is not a storage question', 'emp1', $q$select status from projects.set_details(bridge_test.c('AG_P')::uuid, bridge_test.v('AG_P'), '{"form":"storage","fence":"none"}'::jsonb)$q$, 'unknown detail');
select bridge_test.fails('AG10 the event form is refused on a storage project', 'emp1', $q$select status from projects.set_details(bridge_test.c('AG_P')::uuid, bridge_test.v('AG_P'), '{"form":2,"products":{"plan":true}}'::jsonb)$q$, 'takes form "storage"');
select bridge_test.fails('AG11 a storage project needs its form mark', 'emp1', $q$select status from projects.set_details(bridge_test.c('AG_P')::uuid, bridge_test.v('AG_P'), '{"units":1}'::jsonb)$q$, 'takes form "storage"');
select bridge_test.fails('AG12 a place the form does not offer is refused', 'emp1', $q$select status from projects.set_details(bridge_test.c('AG_P')::uuid, bridge_test.v('AG_P'), '{"form":"storage","location":"basement"}'::jsonb)$q$, 'does not offer');
select bridge_test.fails('AG13 half a unit is refused', 'emp1', $q$select status from projects.set_details(bridge_test.c('AG_P')::uuid, bridge_test.v('AG_P'), '{"form":"storage","units":1.5}'::jsonb)$q$, 'does not offer');
select bridge_test.fails('AG14 zero kWh is refused', 'emp1', $q$select status from projects.set_details(bridge_test.c('AG_P')::uuid, bridge_test.v('AG_P'), '{"form":"storage","kwh_per_unit":0}'::jsonb)$q$, 'does not offer');
select bridge_test.fails('AG15 letters in the company number are refused', 'emp1', $q$select status from projects.set_details(bridge_test.c('AG_P')::uuid, bridge_test.v('AG_P'), '{"form":"storage","client_number":"51abc000"}'::jsonb)$q$, 'digits only');
select bridge_test.fails('AG16 a number where text is asked is refused', 'emp1', $q$select status from projects.set_details(bridge_test.c('AG_P')::uuid, bridge_test.v('AG_P'), '{"form":"storage","gush":1234}'::jsonb)$q$, 'must be text');
select bridge_test.fails('AG17 another worker cannot edit it', 'emp2', $q$select status from projects.set_details(bridge_test.c('AG_P')::uuid, bridge_test.v('AG_P'), '{"form":"storage"}'::jsonb)$q$, 'not found|no permission');
select bridge_test.ok('AG18 nothing is required yet (owner decides later)', 'emp1', $q$select coalesce(array_length(m, 1), 0)::text from projects.missing_essentials(bridge_test.c('AG_P')::uuid) m$q$, '0');
select bridge_test.ok('AG19 the owner edits it too', 'owner', $q$select status from projects.set_details(bridge_test.c('AG_P')::uuid, bridge_test.v('AG_P'), '{"form":"storage","client_name":"TEST לקוח","client_number":"510000000"}'::jsonb)$q$, 'draft');
select bridge_test.ok('AG20 the log holds no client details', 'owner', $q$select count(*)::text from projects.events where project_id = bridge_test.c('AG_P')::uuid and (detail::text like '%510000000%' or detail::text like '%TEST לקוח%')$q$, '0');
select bridge_test.ok('AG21 the worker sends it for review', 'emp1', $q$select status from projects.set_status(bridge_test.c('AG_P')::uuid, 'submitted', bridge_test.v('AG_P'))$q$, 'submitted');
select bridge_test.fails('AG22 ... after which the worker cannot change it', 'emp1', $q$select status from projects.set_details(bridge_test.c('AG_P')::uuid, bridge_test.v('AG_P'), '{"form":"storage"}'::jsonb)$q$, 'no permission');

-- ════ an event project: unchanged, and the binder keys now save ════
select bridge_test.keep('AG_E', bridge_test.ok('AG30 worker opens an event', 'emp1', $q$select id::text from projects.create_project('5a5a5a5a-0030-4a5a-8a5a-000000000030', 'mass_event', 'TEST אירוע אוגדן', 'רחוב בדיקה 4, עיר בדיקה', date '2027-07-01', 600, null)$q$));
select bridge_test.fails('AG31 the storage form is refused on an event', 'emp1', $q$select status from projects.set_details(bridge_test.c('AG_E')::uuid, bridge_test.v('AG_E'), '{"form":"storage"}'::jsonb)$q$, 'only a storage project');
select bridge_test.ok('AG32 binder answers save (fix)', 'emp1', $q$select status from projects.set_details(bridge_test.c('AG_E')::uuid, bridge_test.v('AG_E'), '{"form":2,"products":{"plan":true,"binder":true},"venue_desc":"TEST פארק","program":"TEST","bar":"yes","bars":2,"cash_50k":"no","toilets":{"count":10,"accessible":2},"transport":["parking"],"fence":"temporary","seats":"yes","seat_fixed":"movable","site_visit":{"visited":"yes","date":"2027-06-01","notes":"TEST"}}'::jsonb)$q$, 'draft');
select bridge_test.ok('AG33 ... and are read back', 'emp1', $q$select (details->>'fence') || '/' || (details->'toilets'->>'count') || '/' || (details->'site_visit'->>'visited') from projects.projects where id = bridge_test.c('AG_E')::uuid$q$, 'temporary/10/yes');
select bridge_test.fails('AG34 a binder value the form does not offer is still refused', 'emp1', $q$select status from projects.set_details(bridge_test.c('AG_E')::uuid, bridge_test.v('AG_E'), '{"form":2,"products":{"plan":true},"fence":"wall"}'::jsonb)$q$, 'does not offer');
select bridge_test.fails('AG35 a binder key without form 2 is still refused (legacy kept)', 'emp1', $q$select status from projects.set_details(bridge_test.c('AG_E')::uuid, bridge_test.v('AG_E'), '{"bars":2}'::jsonb)$q$, 'unknown detail');
select bridge_test.fails('AG36 an unknown key is still refused', 'emp1', $q$select status from projects.set_details(bridge_test.c('AG_E')::uuid, bridge_test.v('AG_E'), '{"form":2,"products":{"plan":true},"gush":"1"}'::jsonb)$q$, 'unknown detail');

-- ── restore the gate ──
select bridge_test.run_as('owner', $q$select projects.set_rollout_user(bridge_test.uid('emp1'), false)::text$q$);
select bridge_test.run_as('owner', $q$select projects.set_rollout_user(bridge_test.uid('emp2'), false)::text$q$);
select bridge_test.run_as('owner', $q$select projects.set_rollout('owner_only')$q$);
select count(*) total, count(*) filter (where ok) passed, string_agg(name || ': ' || detail, ' || ') filter (where not ok) failed,
       projects.rollout_mode() mode_after from bridge_test.results where name like 'AG%';

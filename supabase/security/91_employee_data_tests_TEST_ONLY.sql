-- TEST PROJECT ONLY. Needs the bridge_test harness (projects-module/90_tests_TEST_ONLY.sql).
-- probe(): runs as a dummy user and ALWAYS rolls back. expect_allowed=false means a safe
-- system must refuse (an error, or no row touched).
-- Run the "B" block before 03_employee_data_owner_only.sql and the "A"/"OK" block after it.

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

-- Seed: settings rows for the dummy owner, admin and emp1 (emp2 has none on purpose).
delete from bridge_test.results where name like 'EMP-%';
delete from public.user_settings where user_id in (bridge_test.uid('owner'), bridge_test.uid('admin'), bridge_test.uid('emp1'), bridge_test.uid('emp2'));
insert into public.user_settings (user_id, settings, updated_at) values
  (bridge_test.uid('owner'), '{"consultantName":"TEST בעלים"}', 1),
  (bridge_test.uid('admin'), '{"consultantName":"TEST מנהל"}', 1),
  (bridge_test.uid('emp1'),  '{"consultantName":"TEST עובד","idNumber":"000000018","reportFormats":{"accessibility":{"surveyType":"accessibility","signatureImage":"data:,stamp"}}}', 1);

-- ── BEFORE the fix (result on TEST, 13.12.2026: all five ALLOWED = what the owner asked to close) ──
select bridge_test.probe('EMP-B01 employee edits his own details', 'emp1', $q$update public.user_settings set settings = settings || '{"consultantName":"x"}' where user_id = auth.uid() returning settings->>'consultantName'$q$, false);
select bridge_test.probe('EMP-B02 employee replaces his own stamp', 'emp1', $q$update public.user_settings set settings = jsonb_set(settings, '{reportFormats,accessibility,signatureImage}', '"data:,forged"') where user_id = auth.uid() returning 'changed'$q$, false);
select bridge_test.probe('EMP-B03 employee creates his own settings row', 'emp2', $q$insert into public.user_settings (user_id, settings, updated_at) values (auth.uid(), '{"consultantName":"x"}', 1) returning user_id::text$q$, false);
select bridge_test.probe('EMP-B04 employee renames himself', 'emp1', $q$update public.profiles set full_name = 'x' where user_id = auth.uid() returning full_name$q$, false);
select bridge_test.probe('EMP-B05 admin renames an employee', 'admin', $q$update public.profiles set full_name = 'x' where user_id = bridge_test.uid('emp1') returning full_name$q$, false);

-- ── AFTER the fix (result on TEST, 13.12.2026: 30 of 30 ok) ──
select bridge_test.probe('EMP-A01 employee edits his own details', 'emp1', $q$update public.user_settings set settings = settings || '{"consultantName":"x"}' where user_id = auth.uid() returning settings->>'consultantName'$q$, false);
select bridge_test.probe('EMP-A02 employee replaces his own stamp', 'emp1', $q$update public.user_settings set settings = jsonb_set(settings, '{reportFormats,accessibility,signatureImage}', '"data:,forged"') where user_id = auth.uid() returning 'changed'$q$, false);
select bridge_test.probe('EMP-A03 employee creates his own settings row', 'emp2', $q$insert into public.user_settings (user_id, settings, updated_at) values (auth.uid(), '{"consultantName":"x"}', 1) returning user_id::text$q$, false);
select bridge_test.probe('EMP-A04 employee saves the whole row the way the old app did (upsert)', 'emp1', $q$insert into public.user_settings (user_id, settings, updated_at) values (auth.uid(), '{"consultantName":"x"}', 2) on conflict (user_id) do update set settings = excluded.settings returning user_id::text$q$, false);
select bridge_test.probe('EMP-A05 employee edits another employee''s settings', 'emp2', $q$update public.user_settings set settings = '{}' where user_id = bridge_test.uid('emp1') returning user_id::text$q$, false);
select bridge_test.probe('EMP-A06 employee deletes his own settings', 'emp1', $q$delete from public.user_settings where user_id = auth.uid() returning user_id::text$q$, false);
select bridge_test.probe('EMP-A07 admin edits his own details', 'admin', $q$update public.user_settings set settings = settings || '{"consultantName":"x"}' where user_id = auth.uid() returning settings->>'consultantName'$q$, false);
select bridge_test.probe('EMP-A08 admin edits an employee''s settings', 'admin', $q$update public.user_settings set settings = '{}' where user_id = bridge_test.uid('emp1') returning user_id::text$q$, false);
select bridge_test.probe('EMP-A09 admin creates settings for an employee', 'admin', $q$insert into public.user_settings (user_id, settings, updated_at) values (bridge_test.uid('emp2'), '{}', 1) returning user_id::text$q$, false);
select bridge_test.probe('EMP-A10 anon reads settings', 'anon', $q$select user_id::text from public.user_settings limit 1$q$, false);
select bridge_test.probe('EMP-A11 anon writes settings', 'anon', $q$update public.user_settings set settings = '{}' returning user_id::text$q$, false);
select bridge_test.probe('EMP-A12 employee renames himself', 'emp1', $q$update public.profiles set full_name = 'x' where user_id = auth.uid() returning full_name$q$, false);
select bridge_test.probe('EMP-A13 employee changes his own e-mail on the profile', 'emp1', $q$update public.profiles set email = 'x@test.invalid' where user_id = auth.uid() returning email$q$, false);
select bridge_test.probe('EMP-A14 admin renames an employee', 'admin', $q$update public.profiles set full_name = 'x' where user_id = bridge_test.uid('emp1') returning full_name$q$, false);
select bridge_test.probe('EMP-A15 admin renames himself', 'admin', $q$update public.profiles set full_name = 'x' where user_id = auth.uid() returning full_name$q$, false);
select bridge_test.probe('EMP-A16 anon calls the photo function', 'anon', $q$select public.set_my_reference_photos('[]'::jsonb)::text$q$, false);
select bridge_test.fails('EMP-A17 the photo function refuses anything that is not a list', 'emp1', $q$select public.set_my_reference_photos('{"consultantName":"x"}'::jsonb)::text$q$, 'invalid input');
select bridge_test.ok('EMP-A18 employee sees only his own settings', 'emp1', $q$select count(*)::text || '/' || min(settings->>'consultantName') from public.user_settings$q$, '1/TEST עובד');
select bridge_test.ok('EMP-A19 admin sees only his own settings', 'admin', $q$select count(*)::text || '/' || min(settings->>'consultantName') from public.user_settings$q$, '1/TEST מנהל');

select bridge_test.probe('EMP-OK01 owner edits an employee''s details', 'owner', $q$update public.user_settings set settings = settings || '{"consultantName":"TEST חדש"}' where user_id = bridge_test.uid('emp1') returning settings->>'consultantName'$q$, true);
select bridge_test.probe('EMP-OK02 owner replaces an employee''s stamp', 'owner', $q$update public.user_settings set settings = jsonb_set(settings, '{reportFormats,accessibility,signatureImage}', '"data:,new"') where user_id = bridge_test.uid('emp1') returning 'changed'$q$, true);
select bridge_test.probe('EMP-OK03 owner creates settings for an employee who has none', 'owner', $q$insert into public.user_settings (user_id, settings, updated_at) values (bridge_test.uid('emp2'), '{"consultantName":"TEST"}', 1) on conflict (user_id) do update set settings = excluded.settings returning user_id::text$q$, true);
select bridge_test.probe('EMP-OK04 owner edits his own settings', 'owner', $q$update public.user_settings set settings = settings || '{"phone":"1"}' where user_id = auth.uid() returning settings->>'phone'$q$, true);
select bridge_test.ok('EMP-OK05 owner sees everybody''s settings', 'owner', $q$select (count(*) >= 3)::text from public.user_settings$q$, 'true');
select bridge_test.probe('EMP-OK06 owner renames an employee', 'owner', $q$update public.profiles set full_name = 'TEST שם' where user_id = bridge_test.uid('emp1') returning full_name$q$, true);
select bridge_test.ok('EMP-OK07 employee still reads his own stamp (reports print it)', 'emp1', $q$select settings#>>'{reportFormats,accessibility,signatureImage}' from public.user_settings where user_id = auth.uid()$q$, 'data:,stamp');
select bridge_test.ok('EMP-OK08 employee saves his reference photos', 'emp1', $q$select coalesce(public.set_my_reference_photos('[{"id":"p1","label":"TEST","photo":"data:,"}]'::jsonb)::text, 'done')$q$);
select bridge_test.ok('EMP-OK09 ...and nothing else in his row moved', 'emp1', $q$select (settings->>'consultantName') || '/' || (settings->>'idNumber') || '/' || (settings#>>'{reportFormats,accessibility,signatureImage}') || '/' || jsonb_array_length(settings->'referencePhotos') from public.user_settings where user_id = auth.uid()$q$, 'TEST עובד/000000018/data:,stamp/1');
select bridge_test.ok('EMP-OK10 an employee with no row yet saves his photos', 'emp2', $q$select coalesce(public.set_my_reference_photos('[]'::jsonb)::text, 'done')$q$);
select bridge_test.ok('EMP-OK11 ...and the row holds the photos and nothing else', 'emp2', $q$select settings::text from public.user_settings where user_id = auth.uid()$q$, '{"referencePhotos": []}');

-- Clean up the seed.
delete from public.user_settings where user_id in (bridge_test.uid('owner'), bridge_test.uid('admin'), bridge_test.uid('emp1'), bridge_test.uid('emp2'));

select n, name, ok, detail from bridge_test.results where name like 'EMP-%' order by n;

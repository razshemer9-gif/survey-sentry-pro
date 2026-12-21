-- מתקן משחקים- ת"י 1498 is signed by the owner, whoever wrote it.
--
-- Owner, 21.12.2026: a report of this type is printed with Yossi's name and
-- his מהנדס בטיחות stamp, whichever employee produced it. An employee cannot
-- read the owner's user_settings row (03_employee_data_owner_only.sql), so
-- this function hands every signed-in user exactly what that report prints,
-- and nothing else from the row: the name, and this type's registration
-- number and stamp.
--
-- The stamp is the one set for this type when there is one; otherwise the
-- מהנדס בטיחות stamp the owner keeps on סקר בטיחות כללי, or on סקר סיכונים.
--
-- Additive and read-only. Run it BEFORE the app that calls it goes live: the
-- app does not produce this report without an answer.
-- To undo: drop function public.playground_signer();

create or replace function public.playground_signer()
returns jsonb
language sql
stable
security definer
set search_path to ''
as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'consultantName', s.settings->'consultantName',
    'reportFormats', jsonb_build_object('playground_1498', jsonb_build_object(
      'surveyType',       'playground_1498',
      'professionalName', s.settings->'reportFormats'->'playground_1498'->'professionalName',
      'licenseNumber',    s.settings->'reportFormats'->'playground_1498'->'licenseNumber',
      'signatureImage',   coalesce(
        nullif(s.settings->'reportFormats'->'playground_1498'->>'signatureImage', ''),
        nullif(s.settings->'reportFormats'->'general_safety'->>'signatureImage', ''),
        nullif(s.settings->'reportFormats'->'risk_survey'->>'signatureImage', '')
      )
    ))
  ))
  from public.user_settings s
  join public.profiles p on p.user_id = s.user_id
  where p.role = 'owner'
    and auth.uid() is not null
  order by s.user_id
  limit 1;
$$;

revoke all on function public.playground_signer() from public, anon;
grant execute on function public.playground_signer() to authenticated;

-- מבדק בטיחות רווחה is signed by the owner, whoever wrote it.
--
-- Owner, 22.12.2026: Yossi's details appear on this report for every user.
-- An employee cannot read the owner's user_settings row
-- (03_employee_data_owner_only.sql), so this function hands every signed-in
-- user exactly what the form prints about its inspector, and nothing else:
-- name, identity number, mobile, e-mail, years of experience, and this
-- type's role, registration number and stamp. Not its logo, not any other
-- report type.
--
-- Additive and read-only. Run it BEFORE the app that calls it goes live: the
-- app does not produce this report without an answer.
-- To undo: drop function public.welfare_signer();

create or replace function public.welfare_signer()
returns jsonb
language sql
stable
security definer
set search_path to ''
as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'consultantName',  s.settings->'consultantName',
    'idNumber',        s.settings->'idNumber',
    'phone',           s.settings->'phone',
    'email',           s.settings->'email',
    'yearsExperience', s.settings->'yearsExperience',
    'reportFormats', jsonb_build_object('welfare_inspection', jsonb_build_object(
      'surveyType',             'welfare_inspection',
      'professionalRole',       s.settings->'reportFormats'->'welfare_inspection'->'professionalRole',
      'welfareQualification',   s.settings->'reportFormats'->'welfare_inspection'->'welfareQualification',
      'welfareRegistrationNum', s.settings->'reportFormats'->'welfare_inspection'->'welfareRegistrationNum',
      'signatureImage',         nullif(s.settings->'reportFormats'->'welfare_inspection'->>'signatureImage', '')
    ))
  ))
  from public.user_settings s
  join public.profiles p on p.user_id = s.user_id
  where p.role = 'owner'
    and auth.uid() is not null
  order by s.user_id
  limit 1;
$$;

revoke all on function public.welfare_signer() from public, anon;
grant execute on function public.welfare_signer() to authenticated;

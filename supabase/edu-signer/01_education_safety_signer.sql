-- סקר בטיחות מוסדות חינוך (מוס"ח) is signed by the owner, whoever wrote it.
--
-- Owner, 20.12.2026: only Yossi may appear on this report type. A report of
-- this type is printed with the owner's name, details and stamp, whichever
-- employee produced it. An employee cannot read the owner's user_settings row
-- (03_employee_data_owner_only.sql), so this function hands every signed-in
-- user exactly what that report prints, and nothing else from the row: the
-- details at the top of the settings and the education_safety format. No
-- reference photos, no other report types.
--
-- Additive and read-only. To undo: drop function public.education_safety_signer();

create or replace function public.education_safety_signer()
returns jsonb
language sql
stable
security definer
set search_path to ''
as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'companyName',    s.settings->'companyName',
    'consultantName', s.settings->'consultantName',
    'license',        s.settings->'license',
    'idNumber',       s.settings->'idNumber',
    'phone',          s.settings->'phone',
    'email',          s.settings->'email',
    'address',        s.settings->'address',
    'logo',           s.settings->'logo',
    'reportFormats',  jsonb_build_object('education_safety', s.settings->'reportFormats'->'education_safety')
  ))
  from public.user_settings s
  join public.profiles p on p.user_id = s.user_id
  where p.role = 'owner'
    and auth.uid() is not null
  order by s.user_id
  limit 1;
$$;

revoke all on function public.education_safety_signer() from public, anon;
grant execute on function public.education_safety_signer() to authenticated;

-- ============================================================
-- 18. Business-licence form (owner, 15.12.2026).
-- A project of type "business_license" (תוכנית בטיחות לרישוי עסקים) holds its own form: details.form = "business".
-- The fields are the company template's data sheet "ריכוז נתוני תוכניות לרשיון עסק" (example: Hall Kfar Yona):
-- licence / information / building file numbers, gush, helka, mall name, shop no., neighbourhood, floor, business
-- phone, what the business is, floors in the building, requested area, total occupancy, employees, the business
-- owner (name, company no., private address, phone) and the area table (floor, use, area, ventilation).
-- Nothing is required (as for storage). set_details gets one more branch before the storage branch.
-- ============================================================
create or replace function projects.details_business_check(d jsonb)
returns void language plpgsql immutable set search_path = '' as $$
declare k text; r jsonb;
  txt jsonb := '{"licence_file_no":30,"info_no":30,"building_file_no":30,"gush":30,"helka":30,"mall_name":200,"shop_no":20,
                 "neighborhood":100,"floor_in_building":50,"business_phone":20,"business_kind":200,
                 "owner_name":200,"client_number":20,"owner_address":300,"owner_phone":20,"instructions_text":10000}';
begin
  if pg_column_size(d) > 32768 then raise exception 'projects: details too large'; end if;
  if d->'form' is distinct from '"business"'::jsonb then raise exception 'projects: a business-licence project takes form "business"'; end if;
  for k in select jsonb_object_keys(d) loop
    if k = 'form' or k in ('building_floors','area_m2','occupancy','employees','areas') then continue; end if;
    if not (txt ? k) then raise exception 'projects: unknown detail %', k; end if;
    if jsonb_typeof(d->k) not in ('string', 'null') then raise exception 'projects: detail % must be text', k; end if;
    if length(coalesce(d->>k, '')) > (txt->>k)::int then raise exception 'projects: detail too long'; end if;
  end loop;
  if d->>'client_number' is not null and (d->>'client_number') !~ '^[0-9][0-9 -]{3,18}[0-9]$' then
    raise exception 'projects: the company number takes digits only';
  end if;
  if (d->>'business_phone' is not null and (d->>'business_phone') !~ '^[0-9+][0-9 -]{5,18}[0-9]$')
     or (d->>'owner_phone' is not null and (d->>'owner_phone') !~ '^[0-9+][0-9 -]{5,18}[0-9]$') then
    raise exception 'projects: a phone takes digits only';
  end if;
  if not projects.j_num_ok(d->'building_floors', 1, 200)
     or (jsonb_typeof(d->'building_floors') = 'number' and (d->>'building_floors')::numeric <> trunc((d->>'building_floors')::numeric))
     or not projects.j_num_ok(d->'area_m2', 0.1, 1000000)
     or not projects.j_num_ok(d->'occupancy', 1, 100000)
     or (jsonb_typeof(d->'occupancy') = 'number' and (d->>'occupancy')::numeric <> trunc((d->>'occupancy')::numeric))
     or not projects.j_num_ok(d->'employees', 1, 100000)
     or (jsonb_typeof(d->'employees') = 'number' and (d->>'employees')::numeric <> trunc((d->>'employees')::numeric)) then
    raise exception 'projects: a detail has a value the form does not offer';
  end if;
  if d ? 'areas' and d->'areas' <> 'null'::jsonb then
    if jsonb_typeof(d->'areas') <> 'array' or jsonb_array_length(d->'areas') > 60 then raise exception 'projects: bad area table'; end if;
    for r in select * from jsonb_array_elements(d->'areas') loop
      if jsonb_typeof(r) <> 'object' then raise exception 'projects: bad area row'; end if;
      for k in select jsonb_object_keys(r) loop
        if k not in ('floor','use','area','vent') then raise exception 'projects: unknown area field %', k; end if;
      end loop;
      if (r ? 'floor' and (jsonb_typeof(r->'floor') <> 'string' or length(r->>'floor') > 50))
         or (r ? 'use' and (jsonb_typeof(r->'use') <> 'string' or length(r->>'use') > 100))
         or (r ? 'area' and (jsonb_typeof(r->'area') <> 'number' or (r->>'area')::numeric <= 0 or (r->>'area')::numeric > 1000000))
         or not projects.j_enum_ok(r->'vent', array['natural','mechanical','unknown']) then
        raise exception 'projects: bad area row';
      end if;
    end loop;
  end if;
end; $$;
revoke all on function projects.details_business_check(jsonb) from public, anon;

do $m$
declare
  v_def text := pg_get_functiondef('projects.set_details'::regproc);
  v_old text := '  -- a storage project: its own form only';
  v_new text := $b$  -- a business-licence project: its own form only (18)
  if v_row.type_code = 'business_license' then
    perform projects.details_business_check(p_details);
    update projects.projects set details = jsonb_strip_nulls(p_details) where id = p_project returning * into v_row;
    perform projects.log_event(p_project, 'details_updated', v_row.status, v_row.status,
      jsonb_build_object('details', true, 'form', 'business'));
    return v_row;
  end if;
  if coalesce(p_details->>'form', '') = 'business' then
    raise exception 'projects: only a business-licence project takes the business form';
  end if;
$b$ || v_old;
begin
  if position('(18)' in v_def) > 0 then return; end if;
  if position(v_old in v_def) = 0 then raise exception '18: set_details is not the expected version'; end if;
  execute replace(v_def, v_old, v_new);
end $m$;

-- ============================================================
-- 18. Business-licence form (owner, 15.12.2026).
-- A project of type "business_license" (תוכנית בטיחות לרישוי עסקים) holds its own form: details.form = "business".
-- Fields: the site (gush, helka, migrash), the client (name, company number, address), the business (kind,
-- licensing items, occupancy, area, floors), its safety systems (sprinklers, detectors, PA, emergency lighting:
-- yes / no / unknown), the 3" hydrant and the fire-engine staging area. Nothing is required (as for storage).
-- set_details gets one more branch, put in before the storage branch; the rest of it is unchanged.
-- ============================================================
create or replace function projects.details_business_check(d jsonb)
returns void language plpgsql immutable set search_path = '' as $$
declare k text;
  txt jsonb := '{"gush":30,"helka":30,"migrash":30,"client_name":200,"client_number":20,"client_address":300,
                 "business_kind":200,"licensing_items":300,"instructions_text":10000}';
  yn text[] := array['yes','no','unknown'];
begin
  if pg_column_size(d) > 32768 then raise exception 'projects: details too large'; end if;
  if d->'form' is distinct from '"business"'::jsonb then raise exception 'projects: a business-licence project takes form "business"'; end if;
  for k in select jsonb_object_keys(d) loop
    if k = 'form' or k in ('occupancy','area_m2','floors','sprinklers','detectors','pa_system','em_lighting','hydrant','staging_area') then continue; end if;
    if not (txt ? k) then raise exception 'projects: unknown detail %', k; end if;
    if jsonb_typeof(d->k) not in ('string', 'null') then raise exception 'projects: detail % must be text', k; end if;
    if length(coalesce(d->>k, '')) > (txt->>k)::int then raise exception 'projects: detail too long'; end if;
  end loop;
  if d->>'client_number' is not null and (d->>'client_number') !~ '^[0-9][0-9 -]{3,18}[0-9]$' then
    raise exception 'projects: the company number takes digits only';
  end if;
  if not projects.j_num_ok(d->'occupancy', 1, 100000)
     or (jsonb_typeof(d->'occupancy') = 'number' and (d->>'occupancy')::numeric <> trunc((d->>'occupancy')::numeric))
     or not projects.j_num_ok(d->'area_m2', 0.1, 1000000)
     or not projects.j_num_ok(d->'floors', 1, 200)
     or (jsonb_typeof(d->'floors') = 'number' and (d->>'floors')::numeric <> trunc((d->>'floors')::numeric))
     or not projects.j_enum_ok(d->'sprinklers', yn) or not projects.j_enum_ok(d->'detectors', yn)
     or not projects.j_enum_ok(d->'pa_system', yn) or not projects.j_enum_ok(d->'em_lighting', yn)
     or not projects.j_enum_ok(d->'hydrant', array['marked','you_place','unknown'])
     or not projects.j_enum_ok(d->'staging_area', array['marked','you_place','unknown']) then
    raise exception 'projects: a detail has a value the form does not offer';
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

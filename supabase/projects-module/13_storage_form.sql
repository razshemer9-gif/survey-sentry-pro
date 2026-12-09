-- 13 ── Storage-system form (owner, 9.12.2026; TEST ONLY until he approves live).
-- A project of type "storage" (תוכנית בטיחות למערכת אגירה) holds its own form: details.form = "storage".
-- The fields follow the company's storage plans (the sheet's title block and tables): the site (gush, helka,
-- migrash), the client (name, company number, address), the system (units, kWh per unit, maker and model), where
-- it stands (outdoor near / outdoor far / on a roof / indoor, owner's four kinds) and the 3" hydrant.
-- No fence question (owner: a fence is drawn only when he asks). Nothing here is required yet: the owner decides
-- the required fields later, so essentials_missing_of stays empty for storage, as before.
-- Also fixes set_details for the binder fields of 11 (venue_desc, program, bars, cash_50k, toilets, transport,
-- fence, seat_fixed, site_visit): 11 taught the check their values but set_details still refused them as
-- "unknown detail", so a binder answer could not be saved.
-- An event project is checked exactly as before. Re-running is harmless.

-- ── 1. the storage form check ──
create or replace function projects.details_storage_check(d jsonb)
returns void language plpgsql immutable set search_path = '' as $$
declare k text;
  txt jsonb := '{"gush":30,"helka":30,"migrash":30,"client_name":200,"client_number":20,"client_address":300,
                 "maker":200,"instructions_text":10000}';
begin
  if pg_column_size(d) > 32768 then raise exception 'projects: details too large'; end if;
  if d->'form' is distinct from '"storage"'::jsonb then raise exception 'projects: a storage project takes form "storage"'; end if;
  for k in select jsonb_object_keys(d) loop
    if k = 'form' or k in ('units', 'kwh_per_unit', 'location', 'hydrant') then continue; end if;
    if not (txt ? k) then raise exception 'projects: unknown detail %', k; end if;
    if jsonb_typeof(d->k) not in ('string', 'null') then raise exception 'projects: detail % must be text', k; end if;
    if length(coalesce(d->>k, '')) > (txt->>k)::int then raise exception 'projects: detail too long'; end if;
  end loop;
  if d->>'client_number' is not null and (d->>'client_number') !~ '^[0-9][0-9 -]{3,18}[0-9]$' then
    raise exception 'projects: the company number takes digits only';
  end if;
  if not projects.j_num_ok(d->'units', 1, 100)
     or (jsonb_typeof(d->'units') = 'number' and (d->>'units')::numeric <> trunc((d->>'units')::numeric))
     or not projects.j_num_ok(d->'kwh_per_unit', 0.1, 100000)
     or not projects.j_enum_ok(d->'location', array['outdoor_near','outdoor_far','roof','indoor','unknown'])
     or not projects.j_enum_ok(d->'hydrant', array['marked','you_place','unknown']) then
    raise exception 'projects: a detail has a value the form does not offer';
  end if;
end; $$;

-- ── 2. set_details: the storage form for storage projects; the event forms as before (+ the binder keys) ──
create or replace function projects.set_details(p_project uuid, p_expected_version integer, p_details jsonb)
returns projects.projects
language plpgsql security definer set search_path = '' as $$
declare
  v_row projects.projects;
  k text;
  yn  text[] := array['yes', 'no'];
  pl  text[] := array['marked', 'you_place', 'none'];
  places text[] := array['place_hapak', 'place_aran', 'place_ev_staging', 'place_info_point', 'place_crowd_buffer'];
  legacy_text text[] := array['date_mode', 'stage', 'stage_details', 'pa', 'emergency_lighting', 'uses', 'instructions_text',
                              'place_hapak', 'place_aran', 'place_ev_staging', 'place_info_point', 'place_crowd_buffer'];
  v2_keys text[] := array['form','products','date_to','dates','hours','day_night','gate_open','audience_profile','entry',
                          'onsite_sales','shows_per_day','licensing','licensing_other','standards','licensing_confirmed',
                          'facilities','elements','activities','bar','entrances','exits','seats','seats_count','seat_type',
                          'generators','generators_marked','surroundings','exits_formula',
                          'venue_desc','program','bars','cash_50k','toilets','transport','fence','seat_fixed','site_visit'];
  v_owner boolean := projects.is_owner();
  v_old jsonb;
  v_v2 boolean := coalesce(p_details->>'form', '') = '2';
begin
  select * into v_row from projects.projects where id = p_project for update;
  if not found then raise exception 'projects: not found'; end if;
  if not (v_owner and v_row.status not in ('closed', 'cancelled'))
     and not (v_row.status = 'draft' and v_row.created_by = auth.uid() and projects.is_member(p_project)) then
    raise exception 'projects: no permission to edit this project now';
  end if;
  if v_row.row_version <> p_expected_version then
    raise exception 'projects: conflict, the project changed (version % not %)', v_row.row_version, p_expected_version
      using errcode = '40001';
  end if;
  if jsonb_typeof(p_details) <> 'object' then raise exception 'projects: details must be an object'; end if;
  v_old := coalesce(v_row.details, '{}'::jsonb);

  -- a storage project: its own form only
  if v_row.type_code = 'storage' then
    perform projects.details_storage_check(p_details);
    update projects.projects set details = jsonb_strip_nulls(p_details) where id = p_project returning * into v_row;
    perform projects.log_event(p_project, 'details_updated', v_row.status, v_row.status,
      jsonb_build_object('details', true, 'form', 'storage'));
    return v_row;
  end if;
  if coalesce(p_details->>'form', '') = 'storage' then
    raise exception 'projects: only a storage project takes the storage form';
  end if;

  for k in select jsonb_object_keys(p_details) loop
    if k = any(legacy_text) then
      if jsonb_typeof(p_details->k) not in ('string', 'null') then raise exception 'projects: detail % must be text', k; end if;
    elsif k = any(v2_keys) then
      if not v_v2 then raise exception 'projects: unknown detail %', k; end if;
    else
      raise exception 'projects: unknown detail %', k;
    end if;
  end loop;

  if v_v2 then
    if p_details->'form' <> '2'::jsonb then raise exception 'projects: form must be the number 2'; end if;
    perform projects.details_v2_check(p_details);
    if not v_owner then
      if p_details->'licensing_confirmed' is not null
         and (p_details->'licensing_confirmed') is distinct from (v_old->'licensing_confirmed') then
        raise exception 'projects: only the owner confirms the licensing items and standards' using errcode = '42501';
      end if;
      if (p_details->'exits_formula') is distinct from (v_old->'exits_formula') then
        raise exception 'projects: only the owner decides the exits formula' using errcode = '42501';
      end if;
      if (p_details->'licensing') is distinct from (v_old->'licensing') or (p_details->'standards') is distinct from (v_old->'standards') then
        p_details := p_details - 'licensing_confirmed';
      end if;
    end if;
  else
    if p_details->>'date_mode' is not null and p_details->>'date_mode' not in ('date', 'multi_year') then
      raise exception 'projects: bad date_mode';
    end if;
    if (p_details->>'emergency_lighting' is not null and not (p_details->>'emergency_lighting' = any(yn))) then
      raise exception 'projects: yes/no details take yes or no';
    end if;
  end if;
  if (p_details->>'stage' is not null and not (p_details->>'stage' = any(yn)))
     or (p_details->>'pa' is not null and not (p_details->>'pa' = any(yn))) then
    raise exception 'projects: yes/no details take yes or no';
  end if;
  foreach k in array places loop
    if p_details->>k is not null and not (p_details->>k = any(pl)) then raise exception 'projects: bad %', k; end if;
    if not v_owner and p_details->>k = 'none' and (v_old->>k) is distinct from 'none' then
      raise exception 'projects: only the owner decides not to draw a required item' using errcode = '42501';
    end if;
  end loop;
  if length(coalesce(p_details->>'stage_details', '')) > 500 or length(coalesce(p_details->>'uses', '')) > 500
     or length(coalesce(p_details->>'instructions_text', '')) > 10000 then
    raise exception 'projects: detail too long';
  end if;

  update projects.projects set details = jsonb_strip_nulls(p_details) where id = p_project returning * into v_row;
  perform projects.log_event(p_project, 'details_updated', v_row.status, v_row.status,
    jsonb_build_object('details', true, 'form', p_details->'form',
      'not_to_draw', (select coalesce(jsonb_agg(x), '[]'::jsonb) from unnest(places) x where p_details->>x = 'none' and (v_old->>x) is distinct from 'none')));
  return v_row;
end; $$;

revoke all on function projects.details_storage_check(jsonb) from public, anon;
revoke all on function projects.set_details(uuid, integer, jsonb) from public, anon;
grant execute on function projects.set_details(uuid, integer, jsonb) to authenticated;

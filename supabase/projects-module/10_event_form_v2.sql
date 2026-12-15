-- 10 ── Event form v2: products (plan / binder), typed details, officials with protected IDs,
--        findings, product-aware versions, sync check between the products, final blockers.
-- Owner's approval 7.12.2026, TEST ONLY until he approves live. Keeps every existing mechanism:
-- a project without details.form = 2 is checked exactly as before (legacy form).
-- Principles: an absent value is "not entered"; the string 'unknown' is an explicit "לא ידוע". Neither is "no".
-- No licensing item or standard is applied by default: the owner confirms the list (licensing_confirmed).

-- ── 1. small JSON helpers ──
create or replace function projects.j_answered(v jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select v is not null and v <> 'null'::jsonb and v <> '""'::jsonb and v <> '[]'::jsonb and v <> '{}'::jsonb;
$$;

create or replace function projects.j_known(v jsonb)       -- answered and not "unknown"
returns boolean language sql immutable set search_path = '' as $$
  select projects.j_answered(v) and v <> '"unknown"'::jsonb;
$$;

create or replace function projects.j_num_ok(v jsonb, lo numeric, hi numeric)
returns boolean language sql immutable set search_path = '' as $$
  select v is null or v = 'null'::jsonb or v = '"unknown"'::jsonb
      or (jsonb_typeof(v) = 'number' and (v::text)::numeric between lo and hi);
$$;

create or replace function projects.j_enum_ok(v jsonb, allowed text[])
returns boolean language sql immutable set search_path = '' as $$
  select v is null or v = 'null'::jsonb or (jsonb_typeof(v) = 'string' and (v #>> '{}') = any(allowed));
$$;

create or replace function projects.j_set_ok(v jsonb, allowed text[], maxn int)
returns boolean language sql immutable set search_path = '' as $$
  select v is null or v = 'null'::jsonb or v = '"unknown"'::jsonb
      or (jsonb_typeof(v) = 'array' and jsonb_array_length(v) <= maxn
          and not exists (select 1 from jsonb_array_elements(v) e
                           where jsonb_typeof(e) <> 'string' or not ((e #>> '{}') = any(allowed)))
          and (select count(distinct e) from jsonb_array_elements(v) e) = jsonb_array_length(v));
$$;

create or replace function projects.j_time_ok(v jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select v is null or v = 'null'::jsonb or v = '"unknown"'::jsonb
      or (jsonb_typeof(v) = 'string' and (v #>> '{}') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
$$;

create or replace function projects.j_num(v jsonb)          -- the number, or null when absent / unknown
returns numeric language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(v) = 'number' then (v::text)::numeric end;
$$;

-- ── 2. products and lists ──
create or replace function projects.products_of(d jsonb)
returns text[] language sql immutable set search_path = '' as $$
  -- a legacy project (no products key) is a plan
  select case when d ? 'products' then
           array_remove(array[case when (d->'products'->>'plan')::boolean then 'plan' end,
                              case when (d->'products'->>'binder')::boolean then 'binder' end], null)
         else array['plan'] end;
$$;

create or replace function projects.engineering_types()
returns text[] language sql immutable set search_path = '' as $$ select array['stage','layer','podium','led','tribune']; $$;

-- ── 3. typed validation of the v2 details ──
create or replace function projects.details_v2_check(d jsonb)
returns void language plpgsql immutable set search_path = '' as $$
declare
  e jsonb; ids text[] := '{}'; v_id text; v_type text; n int;
  fac text[] := array['stage','layer','podium','led','tribune','booths','food','game_booths','rides','luna',
                      'inflatables','exhibit','sound','artists','other','none'];
  pre jsonb := '{"stage":"ST","layer":"LY","podium":"PD","led":"LED","tribune":"TR","booths":"BT","food":"FD",
                 "game_booths":"GB","rides":"RD","luna":"LP","inflatables":"INF","exhibit":"EXH","sound":"SND",
                 "artists":"ART","other":"OTH"}';
  yn text[] := array['yes','no','unknown'];
begin
  if pg_column_size(d) > 32768 then raise exception 'projects: details too large'; end if;
  if coalesce(jsonb_typeof(d->'products'), '') <> 'object'
     or jsonb_typeof(coalesce(d->'products'->'plan', 'false')) <> 'boolean'
     or jsonb_typeof(coalesce(d->'products'->'binder', 'false')) <> 'boolean'
     or (select count(*) from jsonb_object_keys(d->'products') k where k not in ('plan','binder')) > 0 then
    raise exception 'projects: products must be {plan, binder}';
  end if;
  if cardinality(projects.products_of(d)) = 0 then raise exception 'projects: choose a plan, a binder or both'; end if;

  if not projects.j_enum_ok(d->'date_mode', array['date','single','range','multi','multi_year']) then raise exception 'projects: bad date_mode'; end if;
  if d ? 'date_to' and not (jsonb_typeof(d->'date_to') = 'string' and (d->>'date_to') ~ '^\d{4}-\d{2}-\d{2}$') then
    raise exception 'projects: bad date_to';
  end if;
  if d ? 'dates' and not (jsonb_typeof(d->'dates') = 'array' and jsonb_array_length(d->'dates') <= 60
      and not exists (select 1 from jsonb_array_elements(d->'dates') x where not (jsonb_typeof(x) = 'string' and (x #>> '{}') ~ '^\d{4}-\d{2}-\d{2}$'))) then
    raise exception 'projects: bad dates';
  end if;
  if d ? 'hours' and not (d->'hours' = '"unknown"'::jsonb or (jsonb_typeof(d->'hours') = 'object'
      and projects.j_time_ok(d->'hours'->'from') and projects.j_time_ok(d->'hours'->'to')
      and (select count(*) from jsonb_object_keys(d->'hours') k where k not in ('from','to')) = 0)) then
    raise exception 'projects: bad hours';
  end if;
  if not projects.j_enum_ok(d->'day_night', array['day','night','both','unknown'])
     or not projects.j_time_ok(d->'gate_open')
     or not projects.j_set_ok(d->'audience_profile', array['families','youth','adults','mixed'], 4)
     or not projects.j_enum_ok(d->'entry', array['free','tickets','registration','unknown'])
     or not projects.j_enum_ok(d->'onsite_sales', yn)
     or not projects.j_num_ok(d->'shows_per_day', 1, 50)
     or not projects.j_set_ok(d->'licensing', array['7.7ה','7.7ז','7.7י','4.8','7.10א','7.10ב','7.7ט','7.7ג','other'], 9)
     or not projects.j_set_ok(d->'standards', array['5688'], 5)
     or not projects.j_enum_ok(d->'licensing_confirmed', array['yes'])
     or not projects.j_set_ok(d->'facilities', fac, 16)
     or not projects.j_set_ok(d->'activities', array['fireworks','laser','open_fire','smoke','drones','none'], 6)
     or not projects.j_enum_ok(d->'bar', yn)
     or not projects.j_num_ok(d->'entrances', 0, 200)
     or not projects.j_num_ok(d->'exits', 0, 200)
     or not projects.j_enum_ok(d->'seats', yn)
     or not projects.j_num_ok(d->'seats_count', 0, 200000)
     or not projects.j_enum_ok(d->'seat_type', array['chairs','benches','picnic','unknown'])
     or not projects.j_num_ok(d->'generators', 0, 50)
     or not projects.j_enum_ok(d->'emergency_lighting', array['needed','not_needed','unknown','yes','no'])
     or not projects.j_set_ok(d->'surroundings', array['water','hazmat','emergency_station','heritage','none'], 5)
     or not projects.j_enum_ok(d->'exits_formula', array['A','B']) then
    raise exception 'projects: a detail has a value the form does not offer';
  end if;
  if d->'facilities' ? 'none' and jsonb_array_length(d->'facilities') > 1 then raise exception 'projects: "none" stands alone'; end if;
  if d->'activities' ? 'none' and jsonb_array_length(d->'activities') > 1 then raise exception 'projects: "none" stands alone'; end if;
  if d->'surroundings' ? 'none' and jsonb_array_length(d->'surroundings') > 1 then raise exception 'projects: "none" stands alone'; end if;
  if length(coalesce(d->>'uses', '')) > 500 or length(coalesce(d->>'licensing_other', '')) > 300 then
    raise exception 'projects: detail too long';
  end if;

  if d ? 'generators_marked' then
    if jsonb_typeof(d->'generators_marked') <> 'array' or jsonb_array_length(d->'generators_marked') > 50
       or exists (select 1 from jsonb_array_elements(d->'generators_marked') x where not projects.j_enum_ok(x, array['yes','no'])) then
      raise exception 'projects: bad generators_marked';
    end if;
  end if;

  if d ? 'elements' then
    if jsonb_typeof(d->'elements') <> 'array' or jsonb_array_length(d->'elements') > 100 then
      raise exception 'projects: bad elements';
    end if;
    for e in select * from jsonb_array_elements(d->'elements') loop
      if jsonb_typeof(e) <> 'object' then raise exception 'projects: bad element'; end if;
      v_type := e->>'type'; v_id := e->>'id';
      if v_type is null or not (v_type = any(fac)) or v_type = 'none' then raise exception 'projects: bad element type'; end if;
      if v_id is null or v_id !~ ('^' || (pre->>v_type) || '-[0-9]{1,3}$') then raise exception 'projects: bad element id %', v_id; end if;
      if v_id = any(ids) then raise exception 'projects: element id % twice', v_id; end if;
      ids := ids || v_id;
      if (select count(*) from jsonb_object_keys(e) k
           where k not in ('id','type','qty','length','width','height','notes','stairs','seats','foreign','gas','desc','static_calc_ref')) > 0 then
        raise exception 'projects: unknown element field';
      end if;
      if not (projects.j_num_ok(e->'qty', 0, 10000) and projects.j_num_ok(e->'length', 0, 1000)
              and projects.j_num_ok(e->'width', 0, 1000) and projects.j_num_ok(e->'height', 0, 100)
              and projects.j_num_ok(e->'stairs', 0, 50) and projects.j_num_ok(e->'seats', 0, 200000)
              and projects.j_enum_ok(e->'foreign', yn) and projects.j_enum_ok(e->'gas', yn)
              and (e->'static_calc_ref' is null or e->'static_calc_ref' = 'null'::jsonb)
              and length(coalesce(e->>'notes', '')) <= 500 and length(coalesce(e->>'desc', '')) <= 500) then
        raise exception 'projects: bad value in element %', v_id;
      end if;
    end loop;
  end if;
end; $$;

-- ── 4. set_details v2 (legacy keys keep their old rules) ──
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
                          'generators','generators_marked','surroundings','exits_formula'];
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
    -- owner-only decisions; a worker who changes the licensing list sends it back to the owner for confirmation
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

-- ── 5. officials; the ID number is kept apart, readable only by the owner and the project's opener ──
create table if not exists projects.parties (
  id              uuid primary key,
  project_id      uuid not null references projects.projects(id),
  role            text not null check (role in ('producer','licensee','event_manager','security_manager','structural_engineer',
                                                'electrical_inspector','generator_operator','gas_technician','pyro_laser',
                                                'consultant','other')),
  label           text check (length(label) <= 80),
  name            text check (length(name) <= 120),
  name_unknown    boolean not null default false,
  phone           text check (phone ~ '^[-0-9+ ]{6,20}$'),
  phone_unknown   boolean not null default false,
  id_unknown      boolean not null default false,
  same_as_producer boolean not null default false,
  updated_by      uuid references auth.users(id),
  updated_at      timestamptz not null default now(),
  check (role <> 'other' or coalesce(trim(label), '') <> '')
);
create unique index if not exists parties_one_per_role on projects.parties (project_id, role) where role <> 'other';
create index if not exists parties_project on projects.parties (project_id);

create table if not exists projects.party_ids (
  party_id   uuid primary key references projects.parties(id) on delete cascade,
  id_number  text not null check (id_number ~ '^[0-9]{5,9}$')
);

alter table projects.parties enable row level security;
alter table projects.party_ids enable row level security;
revoke all on projects.parties, projects.party_ids from public, anon;
grant select on projects.parties, projects.party_ids to authenticated;

drop policy if exists parties_read on projects.parties;
create policy parties_read on projects.parties for select to authenticated using (
  projects.is_staff() or (projects.is_member(project_id) and role <> 'consultant'));
drop policy if exists party_ids_read on projects.party_ids;
create policy party_ids_read on projects.party_ids for select to authenticated using (
  projects.is_owner()
  or exists (select 1 from projects.parties pa join projects.projects p on p.id = pa.project_id
              where pa.id = party_id and p.created_by = auth.uid() and projects.is_member(p.id)));
drop policy if exists rollout_gate on projects.parties;
create policy rollout_gate on projects.parties as restrictive for select to authenticated using (projects.module_allows(auth.uid()));
drop policy if exists rollout_gate on projects.party_ids;
create policy rollout_gate on projects.party_ids as restrictive for select to authenticated using (projects.module_allows(auth.uid()));

create or replace function projects.can_edit_project(p projects.projects)
returns boolean language sql stable security definer set search_path = '' as $$
  select (projects.is_owner() and p.status not in ('closed', 'cancelled'))
      or (p.status = 'draft' and p.created_by = auth.uid() and projects.is_member(p.id));
$$;

create or replace function projects.set_party(
  p_party uuid, p_project uuid, p_role text, p_label text, p_name text, p_name_unknown boolean,
  p_phone text, p_phone_unknown boolean, p_id_unknown boolean, p_same_as_producer boolean default false)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_row projects.projects; v_old projects.parties;
begin
  select * into v_row from projects.projects where id = p_project for update;
  if not found or not (projects.is_staff() or projects.is_member(p_project)) then raise exception 'projects: not found'; end if;
  if not projects.can_edit_project(v_row) then raise exception 'projects: no permission to edit this project now'; end if;
  if p_role = 'consultant' and not projects.is_owner() then raise exception 'projects: only the owner sets the consultant' using errcode = '42501'; end if;
  select * into v_old from projects.parties where id = p_party;
  if found and v_old.project_id <> p_project then raise exception 'projects: party id already used'; end if;
  if found and v_old.role <> p_role then raise exception 'projects: a party keeps its role'; end if;
  p_name := nullif(trim(p_name), ''); p_phone := nullif(trim(p_phone), ''); p_label := nullif(trim(p_label), '');
  insert into projects.parties as t (id, project_id, role, label, name, name_unknown, phone, phone_unknown, id_unknown,
                                     same_as_producer, updated_by, updated_at)
  values (p_party, p_project, p_role, p_label, p_name, coalesce(p_name_unknown, false) and p_name is null, p_phone,
          coalesce(p_phone_unknown, false) and p_phone is null, coalesce(p_id_unknown, false),
          coalesce(p_same_as_producer, false) and p_role = 'licensee', auth.uid(), now())
  on conflict (id) do update set label = excluded.label, name = excluded.name, name_unknown = excluded.name_unknown,
        phone = excluded.phone, phone_unknown = excluded.phone_unknown, id_unknown = excluded.id_unknown,
        same_as_producer = excluded.same_as_producer, updated_by = excluded.updated_by, updated_at = now();
  if coalesce(p_id_unknown, false) then delete from projects.party_ids where party_id = p_party; end if;
  perform projects.log_event(p_project, 'party_set', null, null, jsonb_build_object('role', p_role));
  return p_party;
end; $$;

create or replace function projects.remove_party(p_party uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_pa projects.parties; v_row projects.projects;
begin
  select * into v_pa from projects.parties where id = p_party;
  if not found then raise exception 'projects: not found'; end if;
  select * into v_row from projects.projects where id = v_pa.project_id for update;
  if not projects.can_edit_project(v_row) then raise exception 'projects: no permission to edit this project now'; end if;
  if v_pa.role = 'consultant' and not projects.is_owner() then raise exception 'projects: no permission' using errcode = '42501'; end if;
  delete from projects.parties where id = p_party;
  perform projects.log_event(v_pa.project_id, 'party_removed', null, null, jsonb_build_object('role', v_pa.role));
end; $$;

-- The ID number: only the owner, or the worker who opened the project while he may edit it. Never logged.
create or replace function projects.set_party_id(p_party uuid, p_id_number text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_pa projects.parties; v_row projects.projects;
begin
  select * into v_pa from projects.parties where id = p_party;
  if not found then raise exception 'projects: not found'; end if;
  select * into v_row from projects.projects where id = v_pa.project_id for update;
  if not (projects.is_owner() and v_row.status not in ('closed', 'cancelled'))
     and not (v_row.created_by = auth.uid() and v_row.status = 'draft' and projects.is_member(v_row.id)) then
    raise exception 'projects: only the owner or the project''s opener sets an ID number' using errcode = '42501';
  end if;
  p_id_number := nullif(regexp_replace(coalesce(p_id_number, ''), '[^0-9]', '', 'g'), '');
  if p_id_number is null then
    delete from projects.party_ids where party_id = p_party;
  else
    if p_id_number !~ '^[0-9]{5,9}$' then raise exception 'projects: an ID number is 5 to 9 digits'; end if;
    insert into projects.party_ids (party_id, id_number) values (p_party, p_id_number)
    on conflict (party_id) do update set id_number = excluded.id_number;
    update projects.parties set id_unknown = false where id = p_party;
  end if;
  perform projects.log_event(v_pa.project_id, 'party_id_set', null, null, jsonb_build_object('role', v_pa.role));
end; $$;

revoke all on function projects.set_party(uuid, uuid, text, text, text, boolean, text, boolean, boolean, boolean) from public, anon;
grant execute on function projects.set_party(uuid, uuid, text, text, text, boolean, text, boolean, boolean, boolean) to authenticated;
revoke all on function projects.remove_party(uuid) from public, anon;
grant execute on function projects.remove_party(uuid) to authenticated;
revoke all on function projects.set_party_id(uuid, text) from public, anon;
grant execute on function projects.set_party_id(uuid, text) to authenticated;

-- ── 6. file roles for the binder and for documents from the authorities ──
alter table projects.files drop constraint if exists files_role_check;
alter table projects.files add constraint files_role_check check (role in (
  'base','marking','site_photo','aerial','reference','voice','other','markup_json','markup_png','correction_attachment',
  'review_pdf','final_pdf','final_dwg','final_dwf','final_zip','answer_attachment','previous_plan',
  'binder_review_pdf','final_binder_pdf','final_binder_docx','authority_doc','exhibit'));
alter table projects.build_files drop constraint if exists build_files_role_check;
alter table projects.build_files add constraint build_files_role_check check (role in (
  'final_pdf','final_dwg','final_dwf','final_zip','final_binder_pdf','final_binder_docx'));

drop policy if exists files_read on projects.files;
create policy files_read on projects.files for select to authenticated using (
  projects.is_staff()
  or (projects.is_member(project_id) and (
        role in ('base','marking','site_photo','aerial','reference','voice','other','markup_json','markup_png','previous_plan',
                 'authority_doc','exhibit')
     or (role = 'answer_attachment' and uploaded_by = auth.uid())
     or (role in ('final_pdf','final_dwg','final_dwf','final_zip','final_binder_pdf','final_binder_docx')
         and projects.is_delivered_final(id)))));

create or replace function projects.register_file(
  p_project uuid, p_client_file_id uuid, p_role text, p_original_name text,
  p_mime_type text, p_size_bytes bigint, p_sha256 text,
  p_parent_file_id uuid default null, p_markup_version int default null, p_note text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_file projects.files;
  v_status text;
  v_staff boolean := projects.is_staff();
  worker_roles text[] := array['base','marking','site_photo','aerial','reference','other','markup_json','markup_png','previous_plan',
                               'authority_doc','exhibit'];
  seen_roles text[] := array['base','marking','site_photo','aerial','reference','voice','other','markup_json','markup_png','previous_plan',
                             'authority_doc','exhibit'];
  final_roles text[] := array['final_pdf','final_dwg','final_dwf','final_zip','final_binder_pdf','final_binder_docx'];
begin
  select status into v_status from projects.projects where id = p_project;
  if v_status is null or not (v_staff or projects.is_member(p_project)) then
    raise exception 'projects: not found';
  end if;

  select * into v_file from projects.files where client_file_id = p_client_file_id;
  if found then
    if v_file.project_id <> p_project or (not v_staff and v_file.uploaded_by is distinct from auth.uid()) then
      raise exception 'projects: file id already used';
    end if;
    return jsonb_build_object('file_id', v_file.id, 'duplicate', false, 'repeat', true, 'transfer_state', v_file.transfer_state);
  end if;

  if v_staff then
    if p_role in ('review_pdf', 'binder_review_pdf') and v_status not in ('in_work', 'in_review') then
      raise exception 'projects: a review version is registered while drawing or in review';
    end if;
    if p_role = any(final_roles) and v_status not in ('final_requested', 'awaiting_signoff') then
      raise exception 'projects: final files are registered only after the owner asked for them, before his approval';
    end if;
    if (p_role = any(seen_roles) or p_role = any(final_roles))
       and (projects.leaks_internal(p_original_name) or projects.leaks_internal(p_note)) then
      raise exception 'projects: the file name or note uses an internal word or a path; rename it';
    end if;
  else
    if p_role = 'answer_attachment' then
      if v_status in ('closed', 'cancelled') or not exists (
           select 1 from projects.messages m where m.project_id = p_project and m.kind = 'question'
              and m.audience = 'worker' and m.status = 'open') then
        raise exception 'projects: no open question to answer with a file';
      end if;
    elsif not (p_role = any(worker_roles)) then
      raise exception 'projects: workers cannot add files of role %', p_role using errcode = '42501';
    elsif v_status not in ('draft','submitted','waiting_answers') then
      raise exception 'projects: files can be added only while the project is open for input';
    end if;
  end if;

  select * into v_file from projects.files f
   where f.project_id = p_project and f.sha256 = lower(p_sha256) and f.transfer_state <> 'cancelled'
     and (v_staff or f.role = any(seen_roles)
          or (f.role = 'answer_attachment' and f.uploaded_by = auth.uid()))
   limit 1;
  if found then
    perform projects.log_event(p_project, 'file_duplicate', null, null,
      jsonb_build_object('file_id', v_file.id, 'name', p_original_name));
    return jsonb_build_object('file_id', v_file.id, 'duplicate', true, 'repeat', false, 'transfer_state', v_file.transfer_state);
  end if;

  insert into projects.files (project_id, round_no, role, parent_file_id, markup_version, original_name,
                              mime_type, size_bytes, sha256, uploaded_by, client_file_id, note, storage_mode)
  select p_project, p.current_round, p_role, p_parent_file_id, p_markup_version, p_original_name,
         p_mime_type, p_size_bytes, lower(p_sha256), auth.uid(), p_client_file_id, p_note,
         (select value from projects.settings where key = 'storage_mode')
    from projects.projects p where p.id = p_project
  returning * into v_file;

  perform projects.log_event(p_project, 'file_registered', null, null,
    jsonb_build_object('file_id', v_file.id, 'role', p_role, 'size', p_size_bytes));
  return jsonb_build_object('file_id', v_file.id, 'duplicate', false, 'repeat', false, 'transfer_state', v_file.transfer_state);
end; $$;

-- ── 7. versions per product ──
alter table projects.builds add column if not exists product text not null default 'plan'
  check (product in ('plan', 'binder', 'package'));
alter table projects.builds drop constraint if exists builds_project_id_kind_build_no_key;
alter table projects.builds drop constraint if exists builds_project_kind_product_no_key;
alter table projects.builds add constraint builds_project_kind_product_no_key unique (project_id, kind, product, build_no);

drop function if exists projects.register_build(uuid, text, integer, uuid, boolean, boolean, jsonb, integer);
create or replace function projects.register_build(p_project uuid, p_kind text, p_build_no integer, p_review_file uuid,
  p_finish_ok boolean, p_delivery_ok boolean, p_summary jsonb, p_revision integer default null, p_product text default 'plan')
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_role text;
begin
  if not projects.is_staff() then raise exception 'projects: owner or station only' using errcode = '42501'; end if;
  if p_kind <> 'review' then
    raise exception 'projects: a final version is registered with its files (register_final_build)';
  end if;
  if p_product not in ('plan', 'binder') then raise exception 'projects: a review version is a plan or a binder'; end if;
  if p_review_file is not null then
    select role into v_role from projects.files where id = p_review_file and project_id = p_project;
    if v_role is distinct from (case p_product when 'plan' then 'review_pdf' else 'binder_review_pdf' end) then
      raise exception 'projects: the review file does not match the product';
    end if;
  end if;
  select id into v_id from projects.builds where project_id = p_project and kind = p_kind and product = p_product and build_no = p_build_no;
  if found then return v_id; end if;
  insert into projects.builds (project_id, round_no, kind, product, build_no, revision, review_file_id,
                               finish_ok, delivery_ok, summary, created_by)
  select p_project, p.current_round, p_kind, p_product, p_build_no, p_revision, p_review_file,
         p_finish_ok, p_delivery_ok, p_summary, auth.uid()
    from projects.projects p where p.id = p_project
  returning id into v_id;
  if v_id is null then raise exception 'projects: not found'; end if;
  perform projects.log_event(p_project, 'build', null, null,
    jsonb_build_object('id', v_id, 'kind', p_kind, 'product', p_product, 'build_no', p_build_no));
  return v_id;
end; $$;
revoke all on function projects.register_build(uuid, text, integer, uuid, boolean, boolean, jsonb, integer, text) from public, anon;
grant execute on function projects.register_build(uuid, text, integer, uuid, boolean, boolean, jsonb, integer, text) to authenticated;

create or replace function projects.final_roles_of(p_project uuid)
returns text[] language sql stable security definer set search_path = '' as $$
  select (case when 'plan' = any(projects.products_of(p.details)) then array['final_pdf','final_dwg','final_dwf','final_zip'] else '{}' end)
      || (case when 'binder' = any(projects.products_of(p.details)) then array['final_binder_pdf','final_binder_docx'] else '{}' end)
    from projects.projects p where p.id = p_project;
$$;

create or replace function projects.final_product_of(p_project uuid)
returns text language sql stable security definer set search_path = '' as $$
  select case when cardinality(projects.products_of(p.details)) = 2 then 'package' else (projects.products_of(p.details))[1] end
    from projects.projects p where p.id = p_project;
$$;

create or replace function projects.register_final_build(p_project uuid, p_build_no integer, p_files uuid[], p_summary jsonb,
  p_revision integer default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_status text; v_id uuid; v_same boolean; v_n int;
  v_roles text[] := projects.final_roles_of(p_project);
  v_product text := projects.final_product_of(p_project);
begin
  if not projects.is_staff() then raise exception 'projects: owner or station only' using errcode = '42501'; end if;
  select status into v_status from projects.projects where id = p_project for update;
  if v_status is null then raise exception 'projects: not found'; end if;
  if v_status not in ('final_requested', 'awaiting_signoff') then
    raise exception 'projects: a final version is registered only after the owner asked for it, before his approval';
  end if;
  select count(distinct f.role) into v_n from projects.files f
   where f.id = any(p_files) and f.project_id = p_project and f.transfer_state <> 'cancelled' and f.role = any(v_roles);
  if v_n <> cardinality(v_roles) or cardinality(p_files) <> cardinality(v_roles) then
    if v_product = 'plan' then
      raise exception 'projects: a final version is exactly four files: PDF, DWG, DWF and ZIP';
    end if;
    raise exception 'projects: a final version is exactly these files: %', array_to_string(v_roles, ', ');
  end if;

  select id into v_id from projects.builds where project_id = p_project and kind = 'final' and product = v_product and build_no = p_build_no;
  if found then
    select coalesce(array_agg(file_id order by file_id) = (select array_agg(x order by x) from unnest(p_files) x), false)
      into v_same from projects.build_files where build_id = v_id;
    if not v_same then
      raise exception 'projects: final version % already holds other files; a changed file is a new version', p_build_no;
    end if;
    return v_id;
  end if;

  insert into projects.builds (project_id, round_no, kind, product, build_no, revision, review_file_id,
                               finish_ok, delivery_ok, summary, created_by)
  select p_project, p.current_round, 'final', v_product, p_build_no, p_revision, null, null, true, p_summary, auth.uid()
    from projects.projects p where p.id = p_project
  returning id into v_id;
  insert into projects.build_files (build_id, role, file_id, sha256, size_bytes)
  select v_id, f.role, f.id, f.sha256, f.size_bytes from projects.files f where f.id = any(p_files);
  perform projects.log_event(p_project, 'build', null, null,
    jsonb_build_object('id', v_id, 'kind', 'final', 'product', v_product, 'build_no', p_build_no));
  return v_id;
end; $$;

-- ── 8. the data the products are built from, and the sync check between them ──
create or replace function projects.project_data_hash(p_project uuid)
returns text language sql stable security definer set search_path = '' as $$
  select encode(sha256(convert_to(jsonb_build_object(
           'title', p.title, 'site_address', p.site_address, 'event_date', p.event_date,
           'attendance', p.expected_attendance, 'details', p.details - 'licensing_confirmed',
           'parties', (select coalesce(jsonb_agg(jsonb_build_object('role', pa.role, 'label', pa.label, 'name', pa.name,
                                                                    'phone', pa.phone, 'same', pa.same_as_producer)
                                                 order by pa.role, pa.label, pa.id), '[]'::jsonb)
                         from projects.parties pa where pa.project_id = p.id and pa.role <> 'consultant'))::text, 'UTF8')), 'hex')
    from projects.projects p where p.id = p_project;
$$;

create or replace function projects.data_hash(p_project uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
begin
  if not projects.is_staff() then raise exception 'projects: owner or station only' using errcode = '42501'; end if;
  return projects.project_data_hash(p_project);
end; $$;
revoke all on function projects.data_hash(uuid) from public, anon;
grant execute on function projects.data_hash(uuid) to authenticated;

create table if not exists projects.sync_checks (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references projects.projects(id),
  build_id    uuid references projects.builds(id),
  ok          boolean not null,
  conflicts   jsonb not null default '[]'::jsonb check (jsonb_typeof(conflicts) = 'array' and pg_column_size(conflicts) <= 16384),
  data_hash   text not null check (data_hash ~ '^[0-9a-f]{64}$'),
  created_by  uuid not null references auth.users(id),
  created_at  timestamptz not null default clock_timestamp()  -- ordered even inside one transaction
);
create index if not exists sync_checks_project on projects.sync_checks (project_id, created_at desc);
alter table projects.sync_checks enable row level security;
revoke all on projects.sync_checks from public, anon;
grant select on projects.sync_checks to authenticated;
drop policy if exists sync_read on projects.sync_checks;
create policy sync_read on projects.sync_checks for select to authenticated using (projects.is_staff());
drop policy if exists rollout_gate on projects.sync_checks;
create policy rollout_gate on projects.sync_checks as restrictive for select to authenticated using (projects.module_allows(auth.uid()));

create or replace function projects.register_sync_check(p_project uuid, p_build uuid, p_ok boolean, p_conflicts jsonb, p_data_hash text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not projects.is_staff() then raise exception 'projects: owner or station only' using errcode = '42501'; end if;
  if not exists (select 1 from projects.projects where id = p_project) then raise exception 'projects: not found'; end if;
  if p_build is not null and not exists (select 1 from projects.builds where id = p_build and project_id = p_project) then
    raise exception 'projects: version not found';
  end if;
  if coalesce(p_ok, false) and jsonb_array_length(coalesce(p_conflicts, '[]')) > 0 then
    raise exception 'projects: a check with conflicts is not ok';
  end if;
  insert into projects.sync_checks (project_id, build_id, ok, conflicts, data_hash, created_by)
  values (p_project, p_build, coalesce(p_ok, false), coalesce(p_conflicts, '[]'), lower(p_data_hash), auth.uid())
  returning id into v_id;
  perform projects.log_event(p_project, 'sync_check', null, null,
    jsonb_build_object('id', v_id, 'ok', p_ok, 'conflicts', jsonb_array_length(coalesce(p_conflicts, '[]'))));
  return v_id;
end; $$;
revoke all on function projects.register_sync_check(uuid, uuid, boolean, jsonb, text) from public, anon;
grant execute on function projects.register_sync_check(uuid, uuid, boolean, jsonb, text) to authenticated;

-- ── 9. findings: professional remarks from the skills, to the owner first ──
alter table projects.messages drop constraint if exists messages_kind_check;
alter table projects.messages add constraint messages_kind_check
  check (kind in ('question','answer','correction','note','lesson','finding'));
alter table projects.messages drop constraint if exists messages_ref_code_check;
alter table projects.messages add constraint messages_ref_code_check check (ref_code ~ '^[QCNLF][0-9]{1,4}$');

create or replace function projects.post_message(p_project uuid, p_client_msg_id uuid, p_kind text, p_audience text, p_body text,
  p_parent uuid default null, p_ref_code text default null, p_blocking boolean default false,
  p_answer_type text default null, p_payload jsonb default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_parent projects.messages;
  v_owner boolean := projects.is_owner();
  v_station boolean := projects.is_station();
  v_member boolean := projects.is_member(p_project);
  v_round int;
begin
  select current_round into v_round from projects.projects where id = p_project;
  if v_round is null or not (v_owner or v_station or v_member) then raise exception 'projects: not found'; end if;

  select id into v_id from projects.messages where client_msg_id = p_client_msg_id and project_id = p_project;
  if found then return v_id; end if;
  if exists (select 1 from projects.messages where client_msg_id = p_client_msg_id) then
    raise exception 'projects: message id already used';
  end if;

  if p_kind = 'question' then
    if not (v_owner or v_station) then raise exception 'projects: only the office asks questions' using errcode = '42501'; end if;
    if p_parent is not null then
      select * into v_parent from projects.messages where id = p_parent and project_id = p_project and kind = 'question';
      if not found or v_parent.audience <> 'owner' or not v_owner or p_audience <> 'worker' then
        raise exception 'projects: only the owner passes his own question on to the worker' using errcode = '42501';
      end if;
      p_blocking := false;
    end if;
    if p_audience = 'worker' and projects.leaks_internal(p_body) then
      raise exception 'projects: the question uses internal words; rephrase it';
    end if;
  elsif p_kind = 'answer' then
    select * into v_parent from projects.messages where id = p_parent and project_id = p_project and kind = 'question';
    if not found then raise exception 'projects: answer needs a question of this project'; end if;
    if v_parent.audience = 'owner' and not v_owner then
      raise exception 'projects: only the owner answers this question' using errcode = '42501';
    end if;
    if not (v_owner or v_member) then raise exception 'projects: no permission' using errcode = '42501'; end if;
    p_audience := v_parent.audience;
  elsif p_kind = 'correction' then
    if not v_owner then raise exception 'projects: only the owner sends corrections' using errcode = '42501'; end if;
    p_audience := 'owner';
  elsif p_kind = 'note' then
    if not (v_owner or v_member) then raise exception 'projects: no permission' using errcode = '42501'; end if;
  elsif p_kind = 'lesson' then
    if not v_station then raise exception 'projects: lessons come from the station' using errcode = '42501'; end if;
    p_audience := 'owner';
  elsif p_kind = 'finding' then
    -- a professional remark (required / recommendation / approval / missing); the owner decides what goes on
    if not (v_owner or v_station) then raise exception 'projects: findings come from the office' using errcode = '42501'; end if;
    if coalesce(p_payload->>'category', '') not in ('required', 'recommendation', 'approval', 'missing') then
      raise exception 'projects: a finding needs a category: required, recommendation, approval or missing';
    end if;
    p_audience := 'owner';
  else
    raise exception 'projects: unknown message kind %', p_kind;
  end if;

  insert into projects.messages (project_id, round_no, kind, audience, parent_id, ref_code, body,
                                 blocking, answer_type, payload, author, client_msg_id)
  values (p_project, v_round, p_kind, p_audience, p_parent, p_ref_code, p_body,
          coalesce(p_blocking, false) and p_kind in ('question', 'finding'), p_answer_type, p_payload, auth.uid(), p_client_msg_id)
  returning id into v_id;

  if p_kind = 'answer' then
    update projects.messages set status = 'answered' where id = p_parent and status = 'open';
  end if;
  perform projects.log_event(p_project, 'message', null, null,
    jsonb_build_object('id', v_id, 'kind', p_kind, 'audience', p_audience));
  return v_id;
end; $$;

-- ── 10. what must be there to send / start work (v2 follows the products; legacy unchanged) ──
create or replace function projects.essentials_missing_of(p_project uuid)
returns text[] language plpgsql stable security definer set search_path = '' as $$
declare
  p projects.projects;
  d jsonb;
  m text[] := '{}';
  v_mark boolean;
  v_prev boolean;
  v_plan boolean;
  v_binder boolean;
  v_gen numeric;
begin
  select * into p from projects.projects where id = p_project;
  if not found then raise exception 'projects: not found'; end if;
  d := coalesce(p.details, '{}'::jsonb);
  if p.type_code <> 'mass_event' then return m; end if;

  v_mark := exists (select 1 from projects.files f where f.project_id = p_project
                    and f.role in ('marking', 'markup_png') and f.transfer_state not in ('failed', 'cancelled'));
  v_prev := exists (select 1 from projects.files f where f.project_id = p_project
                    and f.role = 'previous_plan' and f.transfer_state not in ('failed', 'cancelled'));

  if coalesce(d->>'form', '') <> '2' then
    -- legacy form: exactly the checks of stage 4e
    if coalesce(trim(p.site_address), '') = '' then m := array_append(m, 'כתובת: רחוב, מספר, עיר'::text); end if;
    if p.event_date is null and coalesce(d->>'date_mode', '') <> 'multi_year' then
      m := array_append(m, 'תאריך האירוע, או "תוכנית רב שנתית"'::text);
    end if;
    if coalesce(p.expected_attendance, 0) <= 0 then m := array_append(m, 'כמות קהל'::text); end if;
    if coalesce(d->>'stage', '') not in ('yes', 'no') then m := array_append(m, 'יש במה? כן / לא'::text); end if;
    if d->>'stage' = 'yes' and coalesce(trim(d->>'stage_details'), '') = '' then
      m := array_append(m, 'במה: מידות, גובה, ואיפה'::text);
    end if;
    if coalesce(d->>'pa', '') not in ('yes', 'no') then m := array_append(m, 'כריזה: כן / לא'::text); end if;
    if coalesce(d->>'emergency_lighting', '') not in ('yes', 'no') then m := array_append(m, 'תאורת חירום: כן / לא'::text); end if;
  else
    v_plan := 'plan' = any(projects.products_of(d));
    v_binder := 'binder' = any(projects.products_of(d));
    if coalesce(trim(p.site_address), '') = '' then m := array_append(m, 'מיקום: רחוב, מספר, עיר'::text); end if;
    if d->>'date_mode' = 'multi_year' then
      null;
    elsif d->>'date_mode' = 'range' then
      if p.event_date is null or coalesce(d->>'date_to', '') = '' then m := array_append(m, 'תאריכים: מתאריך ועד תאריך'::text); end if;
    elsif d->>'date_mode' = 'multi' then
      if p.event_date is null or jsonb_array_length(coalesce(d->'dates', '[]')) = 0 then m := array_append(m, 'תאריכי האירוע'::text); end if;
    elsif p.event_date is null then
      m := array_append(m, 'תאריך האירוע, או "תוכנית רב שנתית"'::text);
    end if;
    if coalesce(p.expected_attendance, 0) <= 0 then m := array_append(m, 'תפוסת קהל מתוכננת'::text); end if;
    if not projects.j_answered(d->'day_night') then m := array_append(m, 'יום / לילה'::text); end if;
    if not projects.j_answered(d->'licensing') then m := array_append(m, 'פריטי רישוי (אפשר "לא ידוע")'::text); end if;
    if not exists (select 1 from projects.parties pa where pa.project_id = p_project and pa.role = 'producer'
                    and (pa.name is not null or pa.name_unknown)) then
      m := array_append(m, 'מפיק: שם (אפשר "לא ידוע")'::text);
    end if;
    if not projects.j_answered(d->'bar') then m := array_append(m, 'בר / אלכוהול: כן / לא'::text); end if;
    if not projects.j_answered(d->'seats') then m := array_append(m, 'יוצבו מושבים? כן / לא'::text); end if;
    if not projects.j_answered(d->'generators') then m := array_append(m, 'מספר גנרטורים (אפשר "לא ידוע")'::text); end if;
    if not projects.j_answered(d->'emergency_lighting') then m := array_append(m, 'תאורת חירום: נדרשת / לא נדרשת / לא ידוע'::text); end if;
    v_gen := projects.j_num(d->'generators');
    if v_plan and coalesce(v_gen, 0) > 0
       and (jsonb_array_length(coalesce(d->'generators_marked', '[]')) <> v_gen
            or exists (select 1 from jsonb_array_elements(coalesce(d->'generators_marked', '[]')) x where x = 'null'::jsonb)) then
      m := array_append(m, 'לכל גנרטור: האם המיקום מסומן?'::text);
    end if;
    if v_binder and not v_plan and not v_prev
       and not exists (select 1 from projects.files f where f.project_id = p_project and f.role = 'reference'
                       and f.transfer_state not in ('failed', 'cancelled')) then
      m := array_append(m, 'אוגדן בלבד: תוכנית קיימת של האירוע'::text);
    end if;
    if not v_plan then return m; end if;
  end if;

  -- the plan: placements and drawing instructions (unchanged)
  if coalesce(d->>'place_hapak', '') = '' then m := array_append(m, 'חפ"ק: איפה לשים?'::text); end if;
  if coalesce(d->>'place_aran', '') = '' then m := array_append(m, 'אר"ן: איפה לשים?'::text); end if;
  if coalesce(d->>'place_ev_staging', '') = '' then m := array_append(m, 'נקודת היערכות לרכב חירום: איפה לשים?'::text); end if;
  if coalesce(d->>'place_info_point', '') = '' then m := array_append(m, 'עמדת מידע וילדים אובדים: איפה לשים?'::text); end if;
  if coalesce(d->>'place_crowd_buffer', '') = '' then m := array_append(m, 'שטח ויסות קהל לפני הכניסה: איפה לשים?'::text); end if;
  if coalesce(trim(d->>'instructions_text'), '') = ''
     and not exists (select 1 from projects.files f where f.project_id = p_project
                     and f.role in ('marking', 'markup_png', 'site_photo')
                     and f.transfer_state not in ('failed', 'cancelled')) then
    m := array_append(m, 'הוראות שרטוט: סימון, צילום או מלל'::text);
  end if;
  if not v_mark and not v_prev then
    m := array_append(m, 'מיקום השערים, הבמה והעמדות: סימון על תוכנית הבסיס, או תוכנית קודמת של האירוע'::text);
  elsif v_prev and not v_mark and coalesce(trim(d->>'instructions_text'), '') = '' then
    m := array_append(m, 'תוכנית קודמת: כתבו בהוראות מה השתנה מאז (או "לא ידוע"). המשרד יאמת כל נתון'::text);
  end if;
  return m;
end; $$;

-- ── 11. what must be known before the final approval (may stay "לא ידוע" until then) ──
create or replace function projects.final_missing_of(p_project uuid)
returns text[] language plpgsql stable security definer set search_path = '' as $$
declare
  p projects.projects; d jsonb; m text[] := '{}';
  v_binder boolean; e jsonb; v_eng boolean; v_gen numeric; v_gas boolean; v_pyro boolean;
  r record;
begin
  select * into p from projects.projects where id = p_project;
  if not found then raise exception 'projects: not found'; end if;
  d := coalesce(p.details, '{}'::jsonb);
  if p.type_code <> 'mass_event' or coalesce(d->>'form', '') <> '2' then return m; end if;
  v_binder := 'binder' = any(projects.products_of(d));

  m := m || projects.essentials_missing_of(p_project);
  if coalesce(d->>'licensing_confirmed', '') <> 'yes' then m := array_append(m, 'פריטי הרישוי והתקנים: אישור הבעלים'::text); end if;
  if d->'licensing' = '"unknown"'::jsonb then m := array_append(m, 'פריטי רישוי'::text); end if;
  if not projects.j_known(d->'hours') or not projects.j_known(d->'hours'->'from') or not projects.j_known(d->'hours'->'to') then
    m := array_append(m, 'שעות האירוע'::text);
  end if;
  if d->'day_night' = '"unknown"'::jsonb then m := array_append(m, 'יום / לילה'::text); end if;
  if not projects.j_known(d->'entry') then m := array_append(m, 'כניסה: חופשית / כרטיסים / הרשמה'::text); end if;
  if d->>'entry' = 'tickets' and not projects.j_known(d->'onsite_sales') then m := array_append(m, 'מכירת כרטיסים באתר'::text); end if;
  if not projects.j_known(d->'facilities') then m := array_append(m, 'מתקנים (או "אין מתקנים")'::text); end if;
  if not projects.j_known(d->'activities') then m := array_append(m, 'פעילויות מיוחדות (או "אין")'::text); end if;
  if not projects.j_known(d->'bar') then m := array_append(m, 'בר / אלכוהול'::text); end if;
  if not projects.j_known(d->'entrances') then m := array_append(m, 'מספר כניסות'::text); end if;
  if not projects.j_known(d->'exits') then m := array_append(m, 'מספר יציאות'::text); end if;
  if not projects.j_known(d->'seats') then m := array_append(m, 'מושבים: כן / לא'::text); end if;
  if d->>'seats' = 'yes' and (not projects.j_known(d->'seats_count') or not projects.j_known(d->'seat_type')) then
    m := array_append(m, 'מושבים: כמה ואיזה סוג'::text);
  end if;
  if not projects.j_known(d->'generators') then m := array_append(m, 'מספר גנרטורים'::text); end if;
  if not projects.j_known(d->'emergency_lighting') then m := array_append(m, 'תאורת חירום'::text); end if;
  if not projects.j_known(d->'surroundings') then m := array_append(m, 'מה יש בסביבה (או "אין")'::text); end if;

  for e in select * from jsonb_array_elements(coalesce(d->'elements', '[]')) loop
    if e->>'type' = any(projects.engineering_types()) and e->>'type' <> 'tribune'
       and not (projects.j_known(e->'qty') and projects.j_known(e->'length') and projects.j_known(e->'width') and projects.j_known(e->'height')) then
      m := array_append(m, (e->>'id') || ': כמות ומידות');
    elsif e->>'type' = 'tribune' and not (projects.j_known(e->'seats') and projects.j_known(e->'foreign')) then
      m := array_append(m, (e->>'id') || ': מושבים ותקן זר');
    elsif e->>'type' in ('booths','game_booths','rides','luna','inflatables') and not projects.j_known(e->'qty') then
      m := array_append(m, (e->>'id') || ': כמות');
    elsif e->>'type' = 'food' and not (projects.j_known(e->'qty') and projects.j_known(e->'gas')) then
      m := array_append(m, (e->>'id') || ': כמות, וגז או אש גלויה');
    end if;
  end loop;

  if v_binder then
    if not projects.j_known(d->'gate_open') then m := array_append(m, 'שעת פתיחת שערים'::text); end if;
    if not projects.j_known(d->'audience_profile') then m := array_append(m, 'אופי הקהל'::text); end if;
    v_eng := exists (select 1 from jsonb_array_elements(coalesce(d->'elements', '[]')) x where x->>'type' = any(projects.engineering_types()));
    v_gen := projects.j_num(d->'generators');
    v_gas := exists (select 1 from jsonb_array_elements(coalesce(d->'elements', '[]')) x where x->>'type' = 'food' and x->>'gas' = 'yes')
             or coalesce(d->'activities', '[]') ? 'open_fire';
    v_pyro := coalesce(d->'activities', '[]') ? 'fireworks' or coalesce(d->'activities', '[]') ? 'laser';
    for r in select * from (values
        ('producer', 'מפיק', true, true),
        ('licensee', 'מבקש הרישיון', true, true),
        ('event_manager', 'מנהל האירוע', true, false),
        ('security_manager', 'מנהל אבטחה (מנב"ט)', coalesce(p.expected_attendance, 0) >= 1000, false),
        ('structural_engineer', 'מהנדס קונסטרוקציה', v_eng, false),
        ('electrical_inspector', 'בודק חשמל', true, false),
        ('generator_operator', 'מפעיל גנרטור', coalesce(v_gen, 0) > 0, false),
        ('gas_technician', 'טכנאי גז', v_gas, false),
        ('pyro_laser', 'אחראי זיקוקים / לייזר', v_pyro, false)) as t(role, label, needed, need_id)
      where needed loop
      if not exists (select 1 from projects.parties pa where pa.project_id = p_project and pa.role = r.role
                      and ((pa.name is not null and pa.phone is not null) or (r.role = 'licensee' and pa.same_as_producer))) then
        m := array_append(m, r.label || ': שם וטלפון');
      elsif r.need_id and not exists (select 1 from projects.parties pa join projects.party_ids pi on pi.party_id = pa.id
                                       where pa.project_id = p_project and pa.role = r.role)
            and not (r.role = 'licensee' and exists (select 1 from projects.parties pa where pa.project_id = p_project
                                                     and pa.role = 'licensee' and pa.same_as_producer)) then
        m := array_append(m, r.label || ': ת"ז או ח"פ');
      end if;
    end loop;
  end if;
  return (select coalesce(array_agg(x order by o), '{}') from (select distinct on (x) x, o from unnest(m) with ordinality u(x, o) order by x, o) s);
end; $$;

create or replace function projects.final_missing(p_project uuid)
returns text[] language plpgsql stable security definer set search_path = '' as $$
begin
  if not (projects.is_staff() or projects.is_member(p_project)) then raise exception 'projects: not found'; end if;
  return projects.final_missing_of(p_project);
end; $$;
revoke all on function projects.final_missing(uuid) from public, anon;
grant execute on function projects.final_missing(uuid) to authenticated;

-- ── 12. everything that blocks the final approval ──
create or replace function projects.final_blockers_of(p_project uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  p projects.projects; b jsonb := '[]'::jsonb; x text; v_sync projects.sync_checks; v_final projects.builds; v_plan projects.builds;
begin
  select * into p from projects.projects where id = p_project;
  if not found then raise exception 'projects: not found'; end if;
  foreach x in array projects.final_missing_of(p_project) loop
    b := b || jsonb_build_object('code', 'missing', 'text', x);
  end loop;
  if exists (select 1 from projects.messages m where m.project_id = p_project and m.blocking and m.status = 'open'
               and m.kind = 'question') then
    b := b || jsonb_build_object('code', 'open_question', 'text', 'יש שאלה חוסמת פתוחה');
  end if;
  if exists (select 1 from projects.messages m where m.project_id = p_project and m.blocking and m.status = 'open'
               and m.kind = 'finding') then
    b := b || jsonb_build_object('code', 'open_finding', 'text', 'יש ממצא מקצועי חוסם פתוח');
  end if;

  if cardinality(projects.products_of(p.details)) = 2 then
    select * into v_final from projects.builds where project_id = p_project and kind = 'final'
     order by created_at desc, build_no desc limit 1;
    select * into v_sync from projects.sync_checks where project_id = p_project order by created_at desc limit 1;
    if v_sync.id is null then
      b := b || jsonb_build_object('code', 'sync_missing', 'text', 'לא בוצעה בקרת התאמה בין התוכנית לאוגדן');
    elsif not v_sync.ok then
      b := b || jsonb_build_object('code', 'sync_failed', 'text', 'בקרת ההתאמה מצאה סתירות בין התוכנית לאוגדן');
    elsif v_sync.data_hash <> projects.project_data_hash(p_project) then
      b := b || jsonb_build_object('code', 'sync_stale', 'text', 'הנתונים השתנו אחרי בקרת ההתאמה: צריך לבדוק את שני התוצרים מחדש');
    elsif v_final.id is not null and v_sync.build_id is distinct from v_final.id then
      b := b || jsonb_build_object('code', 'sync_stale', 'text', 'בקרת ההתאמה לא נעשתה על הגרסה הסופית האחרונה');
    end if;
  end if;

  if 'plan' = any(projects.products_of(p.details)) then
    select * into v_plan from projects.builds where project_id = p_project and product in ('plan', 'package')
       and summary ? 'exits' order by created_at desc limit 1;
    if v_plan.id is not null and coalesce((v_plan.summary->'exits'->>'ab_affects')::boolean, false)
       and coalesce(p.details->>'exits_formula', '') = '' then
      b := b || jsonb_build_object('code', 'exits_formula', 'text', 'שתי נוסחאות היציאות נותנות תוצאה שונה לעמידה בדרישות: הבעלים מכריע');
    end if;
  end if;
  return b;
end; $$;

create or replace function projects.final_blockers(p_project uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not projects.is_staff() then raise exception 'projects: owner or station only' using errcode = '42501'; end if;
  return projects.final_blockers_of(p_project);
end; $$;
revoke all on function projects.final_blockers(uuid) from public, anon;
grant execute on function projects.final_blockers(uuid) to authenticated;

-- ── 13. approve_final: the product's files, and no blocker ──
create or replace function projects.approve_final(p_project uuid, p_build uuid, p_expected_version integer, p_note text default null)
returns projects.projects language plpgsql security definer set search_path = '' as $$
declare
  v_row   projects.projects;
  v_build projects.builds;
  v_last  uuid;
  v_files jsonb;
  v_appr  uuid;
  v_block jsonb;
begin
  if not projects.is_owner() then raise exception 'projects: only the owner approves' using errcode = '42501'; end if;
  select * into v_row from projects.projects where id = p_project for update;
  if not found then raise exception 'projects: not found'; end if;
  if v_row.status <> 'awaiting_signoff' then
    raise exception 'projects: there is no final version waiting for approval (%)', v_row.status;
  end if;
  select * into v_build from projects.builds where id = p_build and project_id = p_project and kind = 'final';
  if not found then raise exception 'projects: final version not found'; end if;
  select id into v_last from projects.builds where project_id = p_project and kind = 'final'
   order by created_at desc, build_no desc limit 1;
  if v_last <> p_build then raise exception 'projects: only the latest final version can be approved'; end if;
  if v_build.product <> projects.final_product_of(p_project) then
    raise exception 'projects: the products changed after this final version; register a new one';
  end if;
  select jsonb_agg(jsonb_build_object('role', bf.role, 'file_id', bf.file_id, 'name', f.original_name,
                                      'sha256', bf.sha256, 'size_bytes', bf.size_bytes) order by bf.role)
    into v_files
    from projects.build_files bf join projects.files f on f.id = bf.file_id
   where bf.build_id = p_build and f.transfer_state <> 'cancelled' and f.sha256 = bf.sha256;
  if coalesce(jsonb_array_length(v_files), 0) <> cardinality(projects.final_roles_of(p_project)) then
    raise exception 'projects: the final version does not hold all its files';
  end if;
  v_block := projects.final_blockers_of(p_project);
  if jsonb_array_length(v_block) > 0 then
    raise exception 'projects: final approval is blocked: %',
      (select string_agg(x->>'text', ' | ') from jsonb_array_elements(v_block) x) using errcode = 'P0003';
  end if;

  perform set_config('projects.approving', 'on', true);
  v_row := projects.set_status(p_project, 'approved', p_expected_version, p_note);
  perform set_config('projects.approving', 'off', true);

  insert into projects.approvals (project_id, build_id, build_no, files, approved_by, note)
  values (p_project, p_build, v_build.build_no, v_files, auth.uid(), p_note)
  returning id into v_appr;
  update projects.projects set approved_build_id = p_build, approval_id = v_appr where id = p_project
  returning * into v_row;
  perform projects.log_event(p_project, 'approval', null, null,
    jsonb_build_object('approval', v_appr, 'build', p_build, 'build_no', v_build.build_no, 'product', v_build.product));
  return v_row;
end; $$;

-- helpers are internal
revoke all on function projects.final_missing_of(uuid), projects.final_blockers_of(uuid), projects.project_data_hash(uuid),
  projects.final_roles_of(uuid), projects.final_product_of(uuid), projects.can_edit_project(projects.projects)
  from public, anon, authenticated;

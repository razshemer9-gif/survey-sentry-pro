-- SHEMER Bridge, stage 4 refinement (TEST project only until the owner approves going live).
--
-- 1. The essential details of a mass event, from the company intake form
--    (אירועים המוניים\_SYSTEM\references\intake-form.md). Nothing here is
--    invented: each item is a line of that form.
-- 2. A project cannot be sent for review, nor become ready for drawing, while
--    one of them is missing. Enforced by a trigger, so every path is covered
--    (set_status from the app, from the PC, or anything later).
-- 3. A drawing instruction may point at the base plan it was drawn on
--    (parent_file_id); the parent must be a file of the same project.

alter table projects.projects
  add column if not exists details jsonb not null default '{}'::jsonb
  check (jsonb_typeof(details) = 'object' and pg_column_size(details) <= 16384);

-- What is missing before drawing can start. Hebrew labels, shown as they are.
-- The check itself (no caller check: the gate trigger runs it for any caller).
create or replace function projects.essentials_missing_of(p_project uuid)
returns text[] language plpgsql stable security definer set search_path = '' as $$
declare
  p projects.projects;
  d jsonb;
  m text[] := '{}';
begin
  select * into p from projects.projects where id = p_project;
  if not found then raise exception 'projects: not found'; end if;
  d := p.details;
  if p.type_code <> 'mass_event' then return m; end if;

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
  -- Intake lines 16-20: each needs an answer (marked / "תמקם אתה" / "לא לשרטט").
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
  return m;
end; $$;

-- For the app: the same list, only to staff and the project's members.
create or replace function projects.missing_essentials(p_project uuid)
returns text[] language plpgsql stable security definer set search_path = '' as $$
begin
  if not (projects.is_staff() or projects.is_member(p_project)) then
    raise exception 'projects: not found';
  end if;
  return projects.essentials_missing_of(p_project);
end; $$;

-- The details form. Same rule as update_details: the requester while it is a
-- draft, the owner until it is closed. Only known keys and values.
create or replace function projects.set_details(p_project uuid, p_expected_version int, p_details jsonb)
returns projects.projects
language plpgsql security definer set search_path = '' as $$
declare
  v_row projects.projects;
  k text;
  yn  text[] := array['yes', 'no'];
  pl  text[] := array['marked', 'you_place', 'none'];
begin
  select * into v_row from projects.projects where id = p_project for update;
  if not found then raise exception 'projects: not found'; end if;
  if not (projects.is_owner() and v_row.status not in ('closed', 'cancelled'))
     and not (v_row.status = 'draft' and v_row.created_by = auth.uid() and projects.is_member(p_project)) then
    raise exception 'projects: no permission to edit this project now';
  end if;
  if v_row.row_version <> p_expected_version then
    raise exception 'projects: conflict, the project changed (version % not %)', v_row.row_version, p_expected_version
      using errcode = '40001';
  end if;
  if jsonb_typeof(p_details) <> 'object' then raise exception 'projects: details must be an object'; end if;

  for k in select jsonb_object_keys(p_details) loop
    if k not in ('date_mode', 'stage', 'stage_details', 'pa', 'emergency_lighting', 'uses', 'instructions_text',
                 'place_hapak', 'place_aran', 'place_ev_staging', 'place_info_point', 'place_crowd_buffer') then
      raise exception 'projects: unknown detail %', k;
    end if;
    if jsonb_typeof(p_details->k) not in ('string', 'null') then raise exception 'projects: detail % must be text', k; end if;
  end loop;
  if p_details->>'date_mode' is not null and p_details->>'date_mode' not in ('date', 'multi_year') then
    raise exception 'projects: bad date_mode';
  end if;
  if (p_details->>'stage' is not null and not (p_details->>'stage' = any(yn)))
     or (p_details->>'pa' is not null and not (p_details->>'pa' = any(yn)))
     or (p_details->>'emergency_lighting' is not null and not (p_details->>'emergency_lighting' = any(yn))) then
    raise exception 'projects: yes/no details take yes or no';
  end if;
  for k in select unnest(array['place_hapak', 'place_aran', 'place_ev_staging', 'place_info_point', 'place_crowd_buffer']) loop
    if p_details->>k is not null and not (p_details->>k = any(pl)) then raise exception 'projects: bad %', k; end if;
  end loop;
  if length(coalesce(p_details->>'stage_details', '')) > 500 or length(coalesce(p_details->>'uses', '')) > 500
     or length(coalesce(p_details->>'instructions_text', '')) > 10000 then
    raise exception 'projects: detail too long';
  end if;

  update projects.projects set details = jsonb_strip_nulls(p_details) where id = p_project returning * into v_row;
  perform projects.log_event(p_project, 'details_updated', v_row.status, v_row.status, jsonb_build_object('details', true));
  return v_row;
end; $$;

-- The gate: not to review, not ready for drawing, while anything essential is missing.
create or replace function projects.essentials_gate()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_missing text[];
begin
  if new.status is distinct from old.status and new.status in ('submitted', 'ready_for_work') then
    v_missing := projects.essentials_missing_of(new.id);
    if cardinality(v_missing) > 0 then
      raise exception 'projects: essentials missing: %', array_to_string(v_missing, ' | ') using errcode = 'P0002';
    end if;
  end if;
  return new;
end; $$;
drop trigger if exists essentials_gate on projects.projects;
create trigger essentials_gate before update of status on projects.projects
  for each row execute function projects.essentials_gate();

-- A drawing instruction drawn on a base plan points at it: a base file of the same project.
create or replace function projects.files_parent_same_project()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.parent_file_id is not null and not exists (
       select 1 from projects.files f where f.id = new.parent_file_id and f.project_id = new.project_id
       and f.role in ('base', 'aerial')) then
    raise exception 'projects: the linked file is not a base plan of this project';
  end if;
  return new;
end; $$;
drop trigger if exists files_parent_same_project on projects.files;
create trigger files_parent_same_project before insert on projects.files
  for each row execute function projects.files_parent_same_project();

revoke all on function projects.missing_essentials(uuid), projects.set_details(uuid, int, jsonb) from public, anon;
grant execute on function projects.missing_essentials(uuid), projects.set_details(uuid, int, jsonb) to authenticated;
revoke all on function projects.essentials_gate(), projects.files_parent_same_project() from public, anon, authenticated;
revoke all on function projects.essentials_missing_of(uuid) from public, anon, authenticated;

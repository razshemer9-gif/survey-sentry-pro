-- SHEMER Bridge, stage 4c (TEST project only until the owner approves going live).
--
-- 1. A file added by mistake can be removed (marked 'cancelled', never deleted:
--    the record and its log stay). The same bytes may then be added again.
-- 2. Only the drawing station (the PC account) can say "received at the
--    office", and only after it found the same sha256 on its disk.
-- 3. "לא לשרטט" for an item the event regulations may require is a
--    professional decision: the owner's alone. A worker answers "סימנתי" or
--    "המשרד ימקם".
-- 4. The station can read who sent the project and who approved the start.
-- 5. Anything the office writes to a worker is checked for internal words.
-- 6. A file's link and version never change after it is registered.
-- 7. Workers add no voice files (recordings were removed from the module).

-- 1 ── removing a file ───────────────────────────────────────

alter table projects.files drop constraint if exists files_project_id_sha256_key;
create unique index if not exists files_project_sha256_live
  on projects.files (project_id, sha256) where transfer_state <> 'cancelled';

create or replace function projects.cancel_file(p_file uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_file projects.files;
  v_status text;
  v_owner boolean := projects.is_owner();
begin
  select * into v_file from projects.files where id = p_file for update;
  if not found then raise exception 'projects: not found'; end if;
  select status into v_status from projects.projects where id = v_file.project_id;
  if not (v_owner or projects.is_member(v_file.project_id)) then raise exception 'projects: not found'; end if;
  if v_file.transfer_state = 'cancelled' then return; end if;

  if v_file.role in ('review_pdf', 'final_pdf', 'final_dwg', 'final_dwf', 'final_zip') then
    raise exception 'projects: office files cannot be removed here' using errcode = '42501';
  end if;
  if v_owner then
    if v_status in ('closed', 'cancelled') then raise exception 'projects: the project is closed'; end if;
  else
    if v_file.uploaded_by is distinct from auth.uid() then
      raise exception 'projects: only who added the file can remove it' using errcode = '42501';
    end if;
    if v_status not in ('draft', 'submitted', 'waiting_answers') then
      raise exception 'projects: files can be removed only while the project is open for input';
    end if;
    if v_file.transfer_state = 'received_verified' then
      raise exception 'projects: the office already has this file; ask the office to remove it';
    end if;
  end if;
  if exists (select 1 from projects.files c where c.parent_file_id = p_file and c.transfer_state <> 'cancelled') then
    raise exception 'projects: remove the drawing instructions on this plan first';
  end if;

  update projects.files set transfer_state = 'cancelled' where id = p_file;
  perform projects.log_event(v_file.project_id, 'file_cancelled', null, null,
    jsonb_build_object('file_id', p_file, 'name', v_file.original_name, 'was', v_file.transfer_state));
end; $$;

-- register_file: a removed file does not count as "already in the project";
-- workers add no voice files.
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
begin
  select status into v_status from projects.projects where id = p_project;
  if v_status is null or not (v_staff or projects.is_member(p_project)) then
    raise exception 'projects: not found';
  end if;

  select * into v_file from projects.files where client_file_id = p_client_file_id;
  if found then
    if v_file.project_id <> p_project then raise exception 'projects: file id already used'; end if;
    return jsonb_build_object('file_id', v_file.id, 'duplicate', false, 'repeat', true, 'transfer_state', v_file.transfer_state);
  end if;

  select * into v_file from projects.files
   where project_id = p_project and sha256 = lower(p_sha256) and transfer_state <> 'cancelled';
  if found then
    perform projects.log_event(p_project, 'file_duplicate', null, null,
      jsonb_build_object('file_id', v_file.id, 'name', p_original_name));
    return jsonb_build_object('file_id', v_file.id, 'duplicate', true, 'repeat', false, 'transfer_state', v_file.transfer_state);
  end if;

  if not v_staff then
    if p_role not in ('base','marking','site_photo','aerial','reference','other','markup_json','markup_png') then
      raise exception 'projects: workers cannot add files of role %', p_role using errcode = '42501';
    end if;
    if v_status not in ('draft','submitted','waiting_answers') then
      raise exception 'projects: files can be added only while the project is open for input';
    end if;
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

-- A drawing instruction may only point at a live base plan of its project.
create or replace function projects.files_parent_same_project()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.parent_file_id is not null and not exists (
       select 1 from projects.files f where f.id = new.parent_file_id and f.project_id = new.project_id
       and f.role in ('base', 'aerial') and f.transfer_state <> 'cancelled') then
    raise exception 'projects: the linked file is not a base plan of this project';
  end if;
  return new;
end; $$;

-- 6 ── a file's link, version and round never change ────────

create or replace function projects.files_immutable()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (new.project_id, new.role, new.sha256, new.size_bytes, new.original_name,
      new.uploaded_by, new.client_file_id, new.created_at,
      new.parent_file_id, new.markup_version, new.round_no)
     is distinct from
     (old.project_id, old.role, old.sha256, old.size_bytes, old.original_name,
      old.uploaded_by, old.client_file_id, old.created_at,
      old.parent_file_id, old.markup_version, old.round_no) then
    raise exception 'projects: a file record cannot be rewritten; register a new file';
  end if;
  if new.transfer_state = 'received_verified'
     and not exists (select 1 from projects.file_receipts r
                     where r.file_id = new.id and r.received_sha256 = new.sha256) then
    raise exception 'projects: received_verified needs a matching receipt from the PC';
  end if;
  if old.transfer_state = 'cancelled' and new.transfer_state <> 'cancelled' then
    raise exception 'projects: a removed file stays removed; add it again';
  end if;
  return new;
end; $$;

-- 2 ── only the station confirms a receipt ──────────────────

create or replace function projects.confirm_file_received(p_file uuid, p_received_sha256 text, p_local_relpath text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_file projects.files; v_hash text := lower(p_received_sha256);
begin
  if not projects.is_station() then raise exception 'projects: the drawing station only' using errcode = '42501'; end if;
  select * into v_file from projects.files where id = p_file for update;
  if not found then raise exception 'projects: not found'; end if;

  if v_file.transfer_state = 'cancelled' then return 'cancelled'; end if;
  if v_file.transfer_state = 'received_verified' then return 'already_received'; end if;
  if v_hash !~ '^[0-9a-f]{64}$' or v_hash is distinct from v_file.sha256 then
    update projects.files set transfer_state = 'failed' where id = p_file;
    perform projects.log_event(v_file.project_id, 'file_hash_mismatch', null, null,
      jsonb_build_object('file_id', p_file, 'expected', v_file.sha256, 'got', v_hash));
    return 'hash_mismatch';
  end if;

  insert into projects.file_receipts (file_id, received_sha256, local_relpath, received_by)
  values (p_file, v_hash, p_local_relpath, auth.uid());
  update projects.files set transfer_state = 'received_verified' where id = p_file;
  perform projects.log_event(v_file.project_id, 'file_received', null, null,
    jsonb_build_object('file_id', p_file, 'relpath', p_local_relpath));
  return 'received';
end; $$;

-- 3 ── "לא לשרטט" is the owner's decision ─────────────────────

create or replace function projects.set_details(p_project uuid, p_expected_version int, p_details jsonb)
returns projects.projects
language plpgsql security definer set search_path = '' as $$
declare
  v_row projects.projects;
  k text;
  yn  text[] := array['yes', 'no'];
  pl  text[] := array['marked', 'you_place', 'none'];
  places text[] := array['place_hapak', 'place_aran', 'place_ev_staging', 'place_info_point', 'place_crowd_buffer'];
  v_owner boolean := projects.is_owner();
  v_old jsonb;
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
  foreach k in array places loop
    if p_details->>k is not null and not (p_details->>k = any(pl)) then raise exception 'projects: bad %', k; end if;
    -- A worker keeps an owner's "none" but cannot set one.
    if not v_owner and p_details->>k = 'none' and (v_row.details->>k) is distinct from 'none' then
      raise exception 'projects: only the owner decides not to draw a required item' using errcode = '42501';
    end if;
  end loop;
  if length(coalesce(p_details->>'stage_details', '')) > 500 or length(coalesce(p_details->>'uses', '')) > 500
     or length(coalesce(p_details->>'instructions_text', '')) > 10000 then
    raise exception 'projects: detail too long';
  end if;

  v_old := coalesce(v_row.details, '{}'::jsonb);
  update projects.projects set details = jsonb_strip_nulls(p_details) where id = p_project returning * into v_row;
  perform projects.log_event(p_project, 'details_updated', v_row.status, v_row.status,
    jsonb_build_object('details', true,
      'not_to_draw', (select coalesce(jsonb_agg(x), '[]'::jsonb) from unnest(places) x where p_details->>x = 'none' and (v_old->>x) is distinct from 'none')));
  return v_row;
end; $$;

-- 4 ── who sent, who approved the start (for the REQUEST file) ──

create or replace function projects.request_people(p_project uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_p projects.projects;
  v_sub record;
  v_start record;
begin
  if not projects.is_staff() then raise exception 'projects: owner or station only' using errcode = '42501'; end if;
  select * into v_p from projects.projects where id = p_project;
  if not found then raise exception 'projects: not found'; end if;
  select e.actor, e.at into v_sub from projects.events e
   where e.project_id = p_project and e.event_type = 'status' and e.to_status = 'submitted' order by e.at desc limit 1;
  select e.actor, e.at into v_start from projects.events e
   where e.project_id = p_project and e.event_type = 'status' and e.to_status = 'ready_for_work' order by e.at desc limit 1;
  return jsonb_build_object(
    'created_by', jsonb_build_object('id', v_p.created_by,
       'name', (select nullif(trim(full_name), '') from public.profiles where user_id = v_p.created_by)),
    'submitted_by', case when v_sub.actor is null then null else jsonb_build_object('id', v_sub.actor, 'at', v_sub.at,
       'name', (select nullif(trim(full_name), '') from public.profiles where user_id = v_sub.actor)) end,
    'started_by', case when v_start.actor is null then null else jsonb_build_object('id', v_start.actor, 'at', v_start.at,
       'name', (select nullif(trim(full_name), '') from public.profiles where user_id = v_start.actor)) end);
end; $$;

-- 5 ── what the office writes to a worker ────────────────────

create or replace function projects.check_worker_message()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.audience = 'worker' and new.author is distinct from null
     and (projects.is_owner() or projects.is_station())
     and (projects.leaks_internal(new.body)
          or projects.leaks_internal(coalesce(new.payload->>'why_he', ''))
          or projects.leaks_internal(coalesce(new.payload->>'options', ''))) then
    raise exception 'projects: the message to the worker uses internal words; rephrase it';
  end if;
  return new;
end; $$;
drop trigger if exists check_worker_message on projects.messages;
create trigger check_worker_message before insert on projects.messages
  for each row execute function projects.check_worker_message();

revoke all on function projects.cancel_file(uuid), projects.request_people(uuid) from public, anon;
grant execute on function projects.cancel_file(uuid), projects.request_people(uuid) to authenticated;
revoke all on function projects.check_worker_message() from public, anon, authenticated;

-- 6 ── "לא לשרטט" as an answer is the owner's decision too ───────

create or replace function projects.check_skip_answer()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.kind = 'answer' and new.answer_type = 'skip' and not projects.is_owner() then
    raise exception 'projects: only the owner decides not to draw a required item' using errcode = '42501';
  end if;
  return new;
end; $$;
drop trigger if exists check_skip_answer on projects.messages;
create trigger check_skip_answer before insert on projects.messages
  for each row execute function projects.check_skip_answer();
revoke all on function projects.check_skip_answer() from public, anon, authenticated;

-- SHEMER Bridge, stage 4f: fixes from the final quality review (5.12.2026). TEST project only until the owner approves.
--
-- 1. A worker sees his own answer files and the project's previous plan. Without this the phone never offered them for
--    transfer and the office never got them (stage 4e gap).
-- 2. The office files are registered only at their step: a review PDF while drawing / in review, final files only after
--    the owner asked for them and before he approved them.
-- 3. A worker's duplicate check runs after his role and status checks, and only among files he may see: it no longer
--    tells him the id of an office file.
-- 4. The station may only withdraw a question; every other status change of a message is the owner's (corrections are
--    closed through close_correction).

-- 1 ── what a worker reads ─────────────────────────────────────
drop policy if exists files_read on projects.files;
create policy files_read on projects.files for select to authenticated using (
  projects.is_staff()
  or (projects.is_member(project_id) and (
        role in ('base','marking','site_photo','aerial','reference','voice','other','markup_json','markup_png','previous_plan')
     or (role = 'answer_attachment' and uploaded_by = auth.uid())
     or (role in ('final_pdf','final_dwg','final_dwf','final_zip')
         and exists (select 1 from projects.projects p where p.id = files.project_id and p.status in ('delivered','closed'))))));

-- 2 + 3 ── register_file ────────────────────────────────────────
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
    if v_file.project_id <> p_project or (not v_staff and v_file.uploaded_by is distinct from auth.uid()) then
      raise exception 'projects: file id already used';
    end if;
    return jsonb_build_object('file_id', v_file.id, 'duplicate', false, 'repeat', true, 'transfer_state', v_file.transfer_state);
  end if;

  if v_staff then
    if p_role = 'review_pdf' and v_status not in ('in_work', 'in_review') then
      raise exception 'projects: a review version is registered while drawing or in review';
    end if;
    if p_role in ('final_pdf','final_dwg','final_dwf','final_zip') and v_status not in ('final_requested', 'awaiting_signoff') then
      raise exception 'projects: final files are registered only after the owner asked for them, before his approval';
    end if;
  else
    if p_role = 'answer_attachment' then
      if v_status in ('closed', 'cancelled') or not exists (
           select 1 from projects.messages m where m.project_id = p_project and m.kind = 'question'
              and m.audience = 'worker' and m.status = 'open') then
        raise exception 'projects: no open question to answer with a file';
      end if;
    elsif p_role not in ('base','marking','site_photo','aerial','reference','other','markup_json','markup_png','previous_plan') then
      raise exception 'projects: workers cannot add files of role %', p_role using errcode = '42501';
    elsif v_status not in ('draft','submitted','waiting_answers') then
      raise exception 'projects: files can be added only while the project is open for input';
    end if;
  end if;

  -- The same bytes already in the project: linked, not added again. A worker is told only of a file he may see.
  select * into v_file from projects.files f
   where f.project_id = p_project and f.sha256 = lower(p_sha256) and f.transfer_state <> 'cancelled'
     and (v_staff or f.role in ('base','marking','site_photo','aerial','reference','voice','other','markup_json','markup_png','previous_plan')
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

-- 4 ── set_message_status ───────────────────────────────────────
create or replace function projects.set_message_status(p_message uuid, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_msg projects.messages;
begin
  select * into v_msg from projects.messages where id = p_message for update;
  if not found then raise exception 'projects: not found'; end if;
  if not projects.is_staff() then raise exception 'projects: owner or station only' using errcode = '42501'; end if;
  if not projects.is_owner() and not (v_msg.kind = 'question' and p_status = 'withdrawn') then
    raise exception 'projects: the station only withdraws a question; the owner decides the rest' using errcode = '42501';
  end if;
  update projects.messages set status = p_status where id = p_message;
  perform projects.log_event(v_msg.project_id, 'message_status', v_msg.status, p_status, jsonb_build_object('id', p_message));
end; $$;

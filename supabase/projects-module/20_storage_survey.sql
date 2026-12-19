-- ============================================================
-- 20. The safety survey of a storage system (סקר סיכונים, owner 19.12.2026).
-- "וגם בפרויקטים באפליקציה של הדוחות שידע להוציא כזה בנוסף לתוכנית": a storage project's final version holds the
-- plan's four files AND the survey, Word + PDF (roles final_survey_pdf, final_survey_docx). Everything else is as for
-- the binder's two files: office files, registered only by the station between "final requested" and approval, seen by
-- the workers only once that version was approved and delivered.
-- Re-created here with the two roles added (copied from 10 and 12, nothing else changed): the role checks, files_read,
-- register_file, r2_office_role, r2_can_see. final_roles_of asks for the survey in a storage project's plan.
-- ============================================================
alter table projects.files drop constraint if exists files_role_check;
alter table projects.files add constraint files_role_check check (role in (
  'base','marking','site_photo','aerial','reference','voice','other','markup_json','markup_png','correction_attachment',
  'review_pdf','final_pdf','final_dwg','final_dwf','final_zip','answer_attachment','previous_plan',
  'binder_review_pdf','final_binder_pdf','final_binder_docx','final_survey_pdf','final_survey_docx','authority_doc','exhibit'));

alter table projects.build_files drop constraint if exists build_files_role_check;
alter table projects.build_files add constraint build_files_role_check check (role in (
  'final_pdf','final_dwg','final_dwf','final_zip','final_binder_pdf','final_binder_docx','final_survey_pdf','final_survey_docx'));

drop policy if exists files_read on projects.files;
create policy files_read on projects.files for select to authenticated using (
  projects.is_staff()
  or (projects.is_member(project_id) and (
        role in ('base','marking','site_photo','aerial','reference','voice','other','markup_json','markup_png','previous_plan',
                 'authority_doc','exhibit')
     or (role = 'answer_attachment' and uploaded_by = auth.uid())
     or (role in ('final_pdf','final_dwg','final_dwf','final_zip','final_binder_pdf','final_binder_docx','final_survey_pdf','final_survey_docx')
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
  final_roles text[] := array['final_pdf','final_dwg','final_dwf','final_zip','final_binder_pdf','final_binder_docx','final_survey_pdf','final_survey_docx'];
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

create or replace function projects.r2_office_role(p_role text) returns boolean
language sql immutable set search_path = '' as $$
  select p_role in ('review_pdf','final_pdf','final_dwg','final_dwf','final_zip',
                    'binder_review_pdf','final_binder_pdf','final_binder_docx','final_survey_pdf','final_survey_docx');
$$;

create or replace function projects.r2_can_see(p_file uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from projects.files f
     where f.id = p_file
       and projects.module_allows(auth.uid())
       and (projects.is_staff()
            or (projects.is_member(f.project_id)
                and (f.role in ('base','marking','site_photo','aerial','reference','voice','other','markup_json',
                                'markup_png','previous_plan','authority_doc','exhibit')
                     or (f.role = 'answer_attachment' and f.uploaded_by = auth.uid())
                     or (f.role in ('final_pdf','final_dwg','final_dwf','final_zip','final_binder_pdf','final_binder_docx','final_survey_pdf','final_survey_docx')
                         and projects.is_delivered_final(f.id))))));
$$;

create or replace function projects.final_roles_of(p_project uuid)
returns text[] language sql stable security definer set search_path = '' as $$
  select (case when 'plan' = any(projects.products_of(p.details)) then array['final_pdf','final_dwg','final_dwf','final_zip'] else '{}' end)
      || (case when 'plan' = any(projects.products_of(p.details)) and p.type_code = 'storage'
               then array['final_survey_pdf','final_survey_docx'] else '{}' end)
      || (case when 'binder' = any(projects.products_of(p.details)) then array['final_binder_pdf','final_binder_docx'] else '{}' end)
    from projects.projects p where p.id = p_project;
$$;

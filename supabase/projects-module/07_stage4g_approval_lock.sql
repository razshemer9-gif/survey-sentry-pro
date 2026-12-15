-- SHEMER Bridge, stage 4g: the owner's professional approval is locked to one version and its exact files.
-- TEST project only until the owner approves going live.
--
-- Owner, 5.12.2026: "נעילת הגרסה לאחר אישור מקצועי היא דרישה מהותית. האישור חייב להיות מקושר לגרסה ולקבצים המדויקים
-- שאושרו. כל שינוי לאחר האישור יחייב אישור מחדש, תוך שמירת היסטוריית הגרסאות."
--
-- How:
-- * A final version (build) holds exactly its four files (build_files: role, file, sha256, size), written once.
--   The same version number with other files is refused: a changed file is a new version.
-- * The owner approves ONE final version, the latest one, through approve_final. The approval row keeps the
--   version and the four files with their sha256 and size, forever (append-only). set_status cannot reach
--   "approved" any other way.
-- * The project points at the approved version (approved_build_id). Reopening the project (to corrections, or
--   cancelling it) clears the pointer: the approval stays in the history, marked as no longer in force, and the
--   next final version needs a new approval.
-- * After delivery a worker sees only the files of the approved version, never a rejected one.
-- * Nothing here depends on the drawing type: every type delivers the same four files (delivery.md). A future
--   link to the static calculations can hang on the approved build id (one version = one set of elements).

-- 1 ── tables ─────────────────────────────────────────────────
create table if not exists projects.build_files (
  build_id   uuid not null references projects.builds(id),
  role       text not null check (role in ('final_pdf','final_dwg','final_dwf','final_zip')),
  file_id    uuid not null references projects.files(id),
  sha256     text not null,
  size_bytes bigint not null,
  linked_at  timestamptz not null default now(),
  primary key (build_id, role)
);
alter table projects.build_files enable row level security;
revoke all on projects.build_files from public, anon, authenticated;
grant select on projects.build_files to authenticated;
drop policy if exists build_files_read on projects.build_files;
create policy build_files_read on projects.build_files for select to authenticated using (projects.is_staff());
drop trigger if exists build_files_append_only on projects.build_files;
create trigger build_files_append_only before update or delete on projects.build_files
  for each row execute function projects.forbid_change();

create table if not exists projects.approvals (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references projects.projects(id),
  build_id    uuid not null references projects.builds(id),
  build_no    int  not null,
  files       jsonb not null,            -- [{role, file_id, name, sha256, size_bytes}] as approved
  approved_by uuid not null references auth.users(id),
  approved_at timestamptz not null default now(),
  note        text check (length(note) <= 2000)
);
alter table projects.approvals enable row level security;
revoke all on projects.approvals from public, anon, authenticated;
grant select on projects.approvals to authenticated;
drop policy if exists approvals_read on projects.approvals;
create policy approvals_read on projects.approvals for select to authenticated using (projects.is_staff());
drop trigger if exists approvals_append_only on projects.approvals;
create trigger approvals_append_only before update or delete on projects.approvals
  for each row execute function projects.forbid_change();

alter table projects.projects add column if not exists approved_build_id uuid references projects.builds(id);
alter table projects.projects add column if not exists approval_id uuid references projects.approvals(id);

-- 2 ── a final version and its four files ─────────────────────
create or replace function projects.register_final_build(
  p_project uuid, p_build_no int, p_files uuid[], p_summary jsonb, p_revision int default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_status text;
  v_id uuid;
  v_same boolean;
  v_n int;
begin
  if not projects.is_staff() then raise exception 'projects: owner or station only' using errcode = '42501'; end if;
  select status into v_status from projects.projects where id = p_project for update;
  if v_status is null then raise exception 'projects: not found'; end if;
  if v_status not in ('final_requested', 'awaiting_signoff') then
    raise exception 'projects: a final version is registered only after the owner asked for it, before his approval';
  end if;
  -- exactly the four roles, of this project, not removed
  select count(distinct f.role) into v_n from projects.files f
   where f.id = any(p_files) and f.project_id = p_project and f.transfer_state <> 'cancelled'
     and f.role in ('final_pdf','final_dwg','final_dwf','final_zip');
  if v_n <> 4 or cardinality(p_files) <> 4 then
    raise exception 'projects: a final version is exactly four files: PDF, DWG, DWF and ZIP';
  end if;

  select id into v_id from projects.builds where project_id = p_project and kind = 'final' and build_no = p_build_no;
  if found then
    select coalesce(array_agg(file_id order by file_id) = (select array_agg(x order by x) from unnest(p_files) x), false)
      into v_same from projects.build_files where build_id = v_id;
    if not v_same then
      raise exception 'projects: final version % already holds other files; a changed file is a new version', p_build_no;
    end if;
    return v_id;  -- the same version again: nothing changes
  end if;

  insert into projects.builds (project_id, round_no, kind, build_no, revision, review_file_id,
                               finish_ok, delivery_ok, summary, created_by)
  select p_project, p.current_round, 'final', p_build_no, p_revision, null, null, true, p_summary, auth.uid()
    from projects.projects p where p.id = p_project
  returning id into v_id;
  insert into projects.build_files (build_id, role, file_id, sha256, size_bytes)
  select v_id, f.role, f.id, f.sha256, f.size_bytes from projects.files f where f.id = any(p_files);
  perform projects.log_event(p_project, 'build', null, null,
    jsonb_build_object('id', v_id, 'kind', 'final', 'build_no', p_build_no));
  return v_id;
end; $$;

-- The old door stays for review versions only.
create or replace function projects.register_build(p_project uuid, p_kind text, p_build_no integer, p_review_file uuid,
  p_finish_ok boolean, p_delivery_ok boolean, p_summary jsonb, p_revision integer default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not projects.is_staff() then raise exception 'projects: owner or station only' using errcode = '42501'; end if;
  if p_kind <> 'review' then
    raise exception 'projects: a final version is registered with its four files (register_final_build)';
  end if;
  select id into v_id from projects.builds where project_id = p_project and kind = p_kind and build_no = p_build_no;
  if found then return v_id; end if;
  insert into projects.builds (project_id, round_no, kind, build_no, revision, review_file_id,
                               finish_ok, delivery_ok, summary, created_by)
  select p_project, p.current_round, p_kind, p_build_no, p_revision, p_review_file,
         p_finish_ok, p_delivery_ok, p_summary, auth.uid()
    from projects.projects p where p.id = p_project
  returning id into v_id;
  if v_id is null then raise exception 'projects: not found'; end if;
  perform projects.log_event(p_project, 'build', null, null,
    jsonb_build_object('id', v_id, 'kind', p_kind, 'build_no', p_build_no));
  return v_id;
end; $$;

-- 3 ── the approval ────────────────────────────────────────────
create or replace function projects.approve_final(p_project uuid, p_build uuid, p_expected_version int, p_note text default null)
returns projects.projects language plpgsql security definer set search_path = '' as $$
declare
  v_row   projects.projects;
  v_build projects.builds;
  v_last  uuid;
  v_files jsonb;
  v_appr  uuid;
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
  select jsonb_agg(jsonb_build_object('role', bf.role, 'file_id', bf.file_id, 'name', f.original_name,
                                      'sha256', bf.sha256, 'size_bytes', bf.size_bytes) order by bf.role)
    into v_files
    from projects.build_files bf join projects.files f on f.id = bf.file_id
   where bf.build_id = p_build and f.transfer_state <> 'cancelled' and f.sha256 = bf.sha256;
  if coalesce(jsonb_array_length(v_files), 0) <> 4 then
    raise exception 'projects: the final version does not hold its four files';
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
    jsonb_build_object('approval', v_appr, 'build', p_build, 'build_no', v_build.build_no));
  return v_row;
end; $$;

-- 4 ── set_status: "approved" only through approve_final; reopening clears the approval ──
create or replace function projects.set_status(p_project uuid, p_to text, p_expected_version integer, p_note text default null)
returns projects.projects
language plpgsql security definer set search_path = '' as $$
declare
  v_row projects.projects;
  v_from text;
  v_who text;
  v_ok boolean := false;
  v_round_kind text;
  v_revoked uuid;
begin
  select * into v_row from projects.projects where id = p_project for update;
  if not found or not (projects.is_staff() or projects.is_member(p_project)) then
    raise exception 'projects: not found';
  end if;
  v_from := v_row.status;
  if v_from = p_to then return v_row; end if;

  if v_row.row_version <> p_expected_version then
    raise exception 'projects: conflict, the project changed (version % not %)', v_row.row_version, p_expected_version
      using errcode = '40001';
  end if;

  v_who := case when projects.is_owner() then 'owner'
                when projects.is_station() then 'station'
                when exists (select 1 from projects.project_members m where m.project_id = p_project
                             and m.user_id = auth.uid() and m.member_role = 'requester')
                     and projects.is_member(p_project) then 'requester'
                else 'none' end;

  v_ok := case
    when v_from = 'draft'            and p_to = 'submitted'        then v_who in ('requester','owner')
    when v_from = 'submitted'        and p_to = 'draft'            then v_who in ('requester','owner')
    when v_from = 'draft'            and p_to = 'cancelled'        then v_who in ('requester','owner')
    when v_from = 'submitted'        and p_to = 'ready_for_work'   then v_who = 'owner'
    when v_from = 'ready_for_work'   and p_to = 'in_work'          then v_who in ('station','owner')
    when v_from = 'in_work'          and p_to = 'waiting_answers'  then v_who in ('station','owner')
    when v_from = 'in_work'          and p_to = 'in_review'        then v_who in ('station','owner')
    when v_from = 'waiting_answers'  and p_to = 'ready_for_work'   then v_who = 'owner'
    when v_from = 'in_review'        and p_to = 'corrections'      then v_who = 'owner'
    when v_from = 'in_review'        and p_to = 'final_requested'  then v_who = 'owner'
    when v_from = 'corrections'      and p_to = 'in_work'          then v_who in ('station','owner')
    when v_from = 'final_requested'  and p_to = 'awaiting_signoff' then v_who in ('station','owner')
    when v_from = 'awaiting_signoff' and p_to = 'approved'         then v_who = 'owner'
    when v_from = 'awaiting_signoff' and p_to = 'corrections'      then v_who = 'owner'
    when v_from = 'approved'         and p_to = 'delivered'        then v_who = 'owner'
    when v_from = 'approved'         and p_to = 'corrections'      then v_who = 'owner'
    when v_from = 'delivered'        and p_to = 'closed'           then v_who = 'owner'
    when v_from in ('delivered','closed') and p_to = 'corrections' then v_who = 'owner'
    when p_to = 'on_hold'   and v_from not in ('closed','cancelled','on_hold') then v_who = 'owner'
    when v_from = 'on_hold' and p_to = v_row.status_before_hold    then v_who = 'owner'
    when p_to = 'cancelled' and v_from not in ('closed','cancelled') then v_who = 'owner'
    else false end;

  if not v_ok then
    raise exception 'projects: % cannot move % -> %', v_who, v_from, p_to using errcode = '42501';
  end if;

  -- The approval is a record of exact files: it is given only by approve_final.
  if p_to = 'approved' and coalesce(current_setting('projects.approving', true), '') <> 'on' then
    raise exception 'projects: the final files are approved with approve_final (the version and its files)';
  end if;
  if p_to = 'delivered' and v_row.approved_build_id is null then
    raise exception 'projects: no approved version to deliver';
  end if;

  if v_from = 'waiting_answers' and exists (
       select 1 from projects.messages q
        where q.project_id = p_project and q.kind = 'question' and q.blocking and q.status = 'open') then
    raise exception 'projects: blocking questions are still open';
  end if;

  v_round_kind := case
    when p_to = 'submitted' and v_row.current_round = 0 then 'request'
    when v_from = 'waiting_answers' and p_to = 'ready_for_work' then 'answers'
    when p_to = 'corrections' then 'corrections'
    else null end;
  if v_round_kind is not null then
    insert into projects.rounds (project_id, round_no, kind, opened_by)
    values (p_project, v_row.current_round + 1, v_round_kind, auth.uid());
  end if;

  -- Reopened or cancelled: the approval is no longer in force (its row stays in the history).
  v_revoked := case when p_to in ('corrections', 'cancelled') then v_row.approval_id else null end;

  update projects.projects
     set status = p_to,
         status_before_hold = case when p_to = 'on_hold' then v_from else null end,
         current_round = current_round + case when v_round_kind is null then 0 else 1 end,
         approved_build_id = case when p_to in ('corrections', 'cancelled') then null else approved_build_id end,
         approval_id       = case when p_to in ('corrections', 'cancelled') then null else approval_id end
   where id = p_project
  returning * into v_row;

  perform projects.log_event(p_project, 'status', v_from, p_to,
    jsonb_build_object('who', v_who, 'note', p_note, 'round', v_row.current_round));
  if v_revoked is not null then
    perform projects.log_event(p_project, 'approval_revoked', v_from, p_to, jsonb_build_object('approval', v_revoked));
  end if;
  return v_row;
end; $$;

-- 5 ── after delivery a worker sees only the approved version's files ──
-- build_files is staff-only, so the policy asks a definer function (a policy's subquery runs as the reader).
create or replace function projects.is_delivered_final(p_file uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from projects.files f
                   join projects.projects p on p.id = f.project_id and p.status in ('delivered','closed')
                   join projects.build_files bf on bf.build_id = p.approved_build_id and bf.file_id = f.id
                  where f.id = p_file);
$$;
revoke all on function projects.is_delivered_final(uuid) from public, anon;
grant execute on function projects.is_delivered_final(uuid) to authenticated;

drop policy if exists files_read on projects.files;
create policy files_read on projects.files for select to authenticated using (
  projects.is_staff()
  or (projects.is_member(project_id) and (
        role in ('base','marking','site_photo','aerial','reference','voice','other','markup_json','markup_png','previous_plan')
     or (role = 'answer_attachment' and uploaded_by = auth.uid())
     or (role in ('final_pdf','final_dwg','final_dwf','final_zip') and projects.is_delivered_final(id)))));

revoke all on function projects.register_final_build(uuid, int, uuid[], jsonb, int) from public, anon;
grant execute on function projects.register_final_build(uuid, int, uuid[], jsonb, int) to authenticated;
revoke all on function projects.approve_final(uuid, uuid, int, text) from public, anon;
grant execute on function projects.approve_final(uuid, uuid, int, text) to authenticated;

-- 6 ── register_file (as in 06) + no internal words in names the office gives to files a worker may see ──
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
    -- A name or note the office gives to a file a worker may see: no internal words or paths (review 5.12.2026).
    if p_role in ('base','marking','site_photo','aerial','reference','voice','other','markup_json','markup_png','previous_plan',
                  'final_pdf','final_dwg','final_dwf','final_zip')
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

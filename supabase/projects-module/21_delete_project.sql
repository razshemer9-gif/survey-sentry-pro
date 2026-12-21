-- ============================================================
-- 21. Deleting a project for good (owner, 21.12.2026: "לפעמים צריך למחוק").
-- Until now nothing in the module could be deleted, only cancelled. The owner alone may delete, and only a draft or a
-- cancelled project that has no version and no approval: real work stays, with its log. What was deleted, when and by
-- whom is kept in rollout_log. Files still in the cloud are deleted first by the app (files-r2); this function refuses
-- while one is left, so no file is orphaned there.
-- The no-delete triggers stay on: they let a delete through only inside this function (a flag for this transaction,
-- and the function's own role). No client has the DELETE right on these tables.
-- ============================================================
create or replace function projects.forbid_change()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and current_user = 'postgres'
     and coalesce(current_setting('projects.deleting', true), '') = 'on' then
    return old;
  end if;
  raise exception 'projects: % on %.% is not allowed (append-only / no delete)',
    tg_op, tg_table_schema, tg_table_name;
end; $$;

create or replace function projects.delete_project(p_project uuid, p_code text)
returns void language plpgsql security definer set search_path = '' as $$
declare v projects.projects; v_files int; v_messages int;
begin
  if not projects.is_owner() then raise exception 'projects: owner only' using errcode = '42501'; end if;
  select * into v from projects.projects where id = p_project for update;
  if not found then raise exception 'projects: not found'; end if;
  if v.code is distinct from p_code then raise exception 'projects: the project code does not match'; end if;
  if v.status not in ('draft', 'cancelled') then
    raise exception 'projects: only a draft or a cancelled project can be deleted';
  end if;
  if exists (select 1 from projects.builds where project_id = p_project)
     or exists (select 1 from projects.approvals where project_id = p_project) then
    raise exception 'projects: a project with versions is kept';
  end if;
  if exists (select 1 from projects.files
              where project_id = p_project and storage_path is not null and transit_deleted_at is null) then
    raise exception 'projects: files are still in the cloud';
  end if;
  select count(*) into v_files from projects.files where project_id = p_project;
  select count(*) into v_messages from projects.messages where project_id = p_project;

  perform set_config('projects.deleting', 'on', true);
  delete from projects.correction_files where message_id in (select id from projects.messages where project_id = p_project);
  delete from projects.answer_files where message_id in (select id from projects.messages where project_id = p_project);
  delete from projects.file_receipts where file_id in (select id from projects.files where project_id = p_project);
  delete from projects.sync_checks where project_id = p_project;
  delete from projects.messages where project_id = p_project;
  delete from projects.files where project_id = p_project;
  delete from projects.parties where project_id = p_project;
  delete from projects.rounds where project_id = p_project;
  delete from projects.events where project_id = p_project;
  delete from projects.project_members where project_id = p_project;
  delete from projects.project_internal where project_id = p_project;
  delete from projects.projects where id = p_project;
  perform set_config('projects.deleting', 'off', true);

  insert into projects.rollout_log (actor, change) values (auth.uid(), jsonb_build_object(
    'project_deleted', v.code, 'title', v.title, 'status', v.status, 'created_at', v.created_at,
    'files', v_files, 'messages', v_messages));
end; $$;
revoke all on function projects.delete_project(uuid, text) from public, anon;
grant execute on function projects.delete_project(uuid, text) to authenticated;

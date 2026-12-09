-- SHEMER Bridge, stage 4d (TEST project only until the owner approves going live).
--
-- 1. A photo or a marking can be linked straight to the correction it belongs to.
--    A link is a row of its own: the file and the message never change, and a
--    link is never deleted. Only the owner links (he wrote the correction).
-- 2. The drawing station closes a correction it carried out ("done"), or says it
--    could not ("not_done" + a reason). The reason is a note to the owner under
--    the correction; nothing that was sent is rewritten.

-- 1 ── link table ─────────────────────────────────────────────

create table if not exists projects.correction_files (
  message_id uuid not null references projects.messages(id),
  file_id    uuid not null references projects.files(id),
  linked_by  uuid not null references auth.users(id),
  linked_at  timestamptz not null default now(),
  primary key (message_id, file_id)
);

alter table projects.correction_files enable row level security;
revoke all on projects.correction_files from public, anon, authenticated;
grant select on projects.correction_files to authenticated;
drop policy if exists correction_files_read on projects.correction_files;
create policy correction_files_read on projects.correction_files
  for select to authenticated using (projects.is_staff());

drop trigger if exists correction_files_append_only on projects.correction_files;
create trigger correction_files_append_only before update or delete on projects.correction_files
  for each row execute function projects.forbid_change();

-- 2 ── the owner links a file to a correction ─────────────────

create or replace function projects.attach_file_to_correction(p_file uuid, p_message uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_msg  projects.messages;
  v_file projects.files;
begin
  if not projects.is_owner() then
    raise exception 'projects: only the owner links files to corrections' using errcode = '42501';
  end if;
  select * into v_msg from projects.messages where id = p_message;
  if not found or v_msg.kind <> 'correction' then raise exception 'projects: correction not found'; end if;
  select * into v_file from projects.files where id = p_file;
  if not found or v_file.project_id <> v_msg.project_id then
    raise exception 'projects: the file is not of this project';
  end if;
  if v_file.transfer_state = 'cancelled' then raise exception 'projects: the file was removed'; end if;
  if v_file.role not in ('base','marking','site_photo','aerial','reference','other',
                         'markup_json','markup_png','correction_attachment') then
    raise exception 'projects: only an input file can be linked to a correction';
  end if;
  if exists (select 1 from projects.correction_files where message_id = p_message and file_id = p_file) then
    return;                                                  -- linking again changes nothing
  end if;
  insert into projects.correction_files (message_id, file_id, linked_by) values (p_message, p_file, auth.uid());
  perform projects.log_event(v_msg.project_id, 'correction_file', null, null,
    jsonb_build_object('message', p_message, 'file', p_file));
end; $$;

-- 3 ── the station closes a correction ────────────────────────

create or replace function projects.close_correction(p_message uuid, p_status text, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_msg  projects.messages;
  v_note uuid;
begin
  if not projects.is_staff() then raise exception 'projects: owner or station only' using errcode = '42501'; end if;
  if p_status not in ('done', 'not_done') then raise exception 'projects: status must be done or not_done'; end if;
  if p_status = 'not_done' and length(trim(coalesce(p_reason, ''))) = 0 then
    raise exception 'projects: not_done needs a reason';
  end if;
  select * into v_msg from projects.messages where id = p_message for update;
  if not found or v_msg.kind <> 'correction' then raise exception 'projects: correction not found'; end if;
  if v_msg.status = p_status then
    return jsonb_build_object('id', p_message, 'ref_code', v_msg.ref_code, 'status', p_status, 'repeat', true);
  end if;
  if v_msg.status not in ('open', 'done', 'not_done') then
    raise exception 'projects: correction % is %, it cannot be closed', v_msg.ref_code, v_msg.status;
  end if;

  update projects.messages set status = p_status where id = p_message;
  if length(trim(coalesce(p_reason, ''))) > 0 then
    insert into projects.messages (project_id, round_no, kind, audience, parent_id, body, author, client_msg_id)
    select v_msg.project_id, p.current_round, 'note', 'owner', p_message, trim(p_reason), auth.uid(), gen_random_uuid()
      from projects.projects p where p.id = v_msg.project_id
    returning id into v_note;
  end if;
  perform projects.log_event(v_msg.project_id, 'message_status', v_msg.status, p_status,
    jsonb_build_object('id', p_message, 'ref_code', v_msg.ref_code, 'note', v_note));
  return jsonb_build_object('id', p_message, 'ref_code', v_msg.ref_code, 'status', p_status,
                            'repeat', false, 'note', v_note);
end; $$;

revoke all on function projects.attach_file_to_correction(uuid, uuid),
                       projects.close_correction(uuid, text, text) from public, anon;
grant execute on function projects.attach_file_to_correction(uuid, uuid),
                          projects.close_correction(uuid, text, text) to authenticated;

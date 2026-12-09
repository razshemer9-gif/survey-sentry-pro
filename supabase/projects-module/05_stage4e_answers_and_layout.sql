-- SHEMER Bridge, stage 4e (TEST project only until the owner approves going live).
--
-- Owner, 5.12.2026:
-- 1. "ודא שכל השאלות המקצועיות מופיעות בתוך הפרויקט באפליקציה, עם אפשרות לענות בטקסט, בתמונה או בסימון על
--    התוכנית": an answer can carry files (a photo, or a marking drawn on the base plan). A file is linked to the
--    answer by a row of its own; nothing is rewritten and a link is never deleted.
-- 2. "הוסף באפליקציה דרישה לסימון על תוכנית הבסיס או לצירוף תוכנית קודמת כשחסר מידע על מיקום האלמנטים. תוכנית
--    קודמת אינה תחליף לאימות הנתונים העדכניים": a mass event is sent only with a marking, or with a previous plan
--    AND a written word on what changed since (or "לא ידוע"). The previous plan is a file role of its own, so the
--    office reads it as a reference to verify, never as this year's data.

-- 1 ── two new file roles ──────────────────────────────────────
alter table projects.files drop constraint if exists files_role_check;
alter table projects.files add constraint files_role_check check (role = any (array[
  'base','marking','site_photo','aerial','reference','voice','other','markup_json','markup_png',
  'correction_attachment','review_pdf','final_pdf','final_dwg','final_dwf','final_zip',
  'answer_attachment','previous_plan']::text[]));

-- 2 ── register_file: workers may add a previous plan (open for input) and an answer's file (while a question to
--       the worker is open, whatever the project's status) ──────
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

-- 3 ── link table: files of an answer ──────────────────────────
create table if not exists projects.answer_files (
  message_id uuid not null references projects.messages(id),
  file_id    uuid not null references projects.files(id),
  linked_by  uuid not null references auth.users(id),
  linked_at  timestamptz not null default now(),
  primary key (message_id, file_id)
);
alter table projects.answer_files enable row level security;
revoke all on projects.answer_files from public, anon, authenticated;
grant select on projects.answer_files to authenticated;
drop policy if exists answer_files_read on projects.answer_files;
create policy answer_files_read on projects.answer_files
  for select to authenticated using (projects.is_staff() or linked_by = auth.uid());
drop trigger if exists answer_files_append_only on projects.answer_files;
create trigger answer_files_append_only before update or delete on projects.answer_files
  for each row execute function projects.forbid_change();

-- The one who wrote the answer links its files (the owner may too). Linking again changes nothing.
create or replace function projects.attach_file_to_answer(p_file uuid, p_message uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_msg  projects.messages;
  v_file projects.files;
begin
  select * into v_msg from projects.messages where id = p_message;
  if not found or v_msg.kind <> 'answer' then raise exception 'projects: answer not found'; end if;
  if not (v_msg.author = auth.uid() or projects.is_owner()) then
    raise exception 'projects: only the one who answered links files to the answer' using errcode = '42501';
  end if;
  select * into v_file from projects.files where id = p_file;
  if not found or v_file.project_id <> v_msg.project_id then
    raise exception 'projects: the file is not of this project';
  end if;
  if v_file.transfer_state = 'cancelled' then raise exception 'projects: the file was removed'; end if;
  if v_file.role not in ('answer_attachment','marking','site_photo','markup_png','base','aerial','reference','other','previous_plan') then
    raise exception 'projects: only an input file can be linked to an answer';
  end if;
  if exists (select 1 from projects.answer_files where message_id = p_message and file_id = p_file) then
    return;
  end if;
  insert into projects.answer_files (message_id, file_id, linked_by) values (p_message, p_file, auth.uid());
  perform projects.log_event(v_msg.project_id, 'answer_file', null, null,
    jsonb_build_object('message', p_message, 'file', p_file));
end; $$;

revoke all on function projects.attach_file_to_answer(uuid, uuid) from public, anon;
grant execute on function projects.attach_file_to_answer(uuid, uuid) to authenticated;

-- 4 ── a mass event needs its layout: a marking, or a previous plan + what changed ──
create or replace function projects.essentials_missing_of(p_project uuid)
returns text[] language plpgsql stable security definer set search_path = '' as $$
declare
  p projects.projects;
  d jsonb;
  m text[] := '{}';
  v_mark boolean;
  v_prev boolean;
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
  -- 4e: where the gates, the stage and the posts go. Text alone does not place them (Noa Kirel pilot, 5.12.2026).
  v_mark := exists (select 1 from projects.files f where f.project_id = p_project
                    and f.role in ('marking', 'markup_png') and f.transfer_state not in ('failed', 'cancelled'));
  v_prev := exists (select 1 from projects.files f where f.project_id = p_project
                    and f.role = 'previous_plan' and f.transfer_state not in ('failed', 'cancelled'));
  if not v_mark and not v_prev then
    m := array_append(m, 'מיקום השערים, הבמה והעמדות: סימון על תוכנית הבסיס, או תוכנית קודמת של האירוע'::text);
  elsif v_prev and not v_mark and coalesce(trim(d->>'instructions_text'), '') = '' then
    m := array_append(m, 'תוכנית קודמת: כתבו בהוראות מה השתנה מאז (או "לא ידוע"). המשרד יאמת כל נתון'::text);
  end if;
  return m;
end; $$;

-- ============================================================
-- Stage 5a (6.12.2026, owner approved, TEST only): a draft goes out with its questions.
--  1. the owner passes one of his questions on to the worker (post_message with a parent; the original stays his);
--  2. "continue with the answers" from in_review (in_review -> ready_for_work, a new answers round);
--  3. no final while a blocking question is open (final_requested / awaiting_signoff / approved refused).
-- Replaces set_status (from 07) and post_message (from 01); nothing else changes. Never run on the live project.
-- ============================================================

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
    when v_from = 'in_review'        and p_to = 'ready_for_work'   then v_who = 'owner'   -- 5a: continue with the answers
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

  -- 5a: while a professional blocker is open the plan cannot go final (owner, 6.12.2026).
  if p_to in ('final_requested','awaiting_signoff','approved') and exists (
       select 1 from projects.messages q
        where q.project_id = p_project and q.kind = 'question' and q.blocking and q.status = 'open') then
    raise exception 'projects: blocking questions are still open, the plan cannot go final';
  end if;

  v_round_kind := case
    when p_to = 'submitted' and v_row.current_round = 0 then 'request'
    when v_from in ('waiting_answers','in_review') and p_to = 'ready_for_work' then 'answers'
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

create or replace function projects.post_message(
  p_project uuid, p_client_msg_id uuid, p_kind text, p_audience text, p_body text,
  p_parent uuid default null, p_ref_code text default null, p_blocking boolean default false,
  p_answer_type text default null, p_payload jsonb default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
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
  if found then return v_id; end if;                       -- a resend changes nothing
  if exists (select 1 from projects.messages where client_msg_id = p_client_msg_id) then
    raise exception 'projects: message id already used';   -- never hand out another project's message
  end if;

  if p_kind = 'question' then
    if not (v_owner or v_station) then raise exception 'projects: only the office asks questions' using errcode = '42501'; end if;
    -- 5a: a question with a parent is the owner passing his question on to the worker
    if p_parent is not null then
      select * into v_parent from projects.messages where id = p_parent and project_id = p_project and kind = 'question';
      if not found or v_parent.audience <> 'owner' or not v_owner or p_audience <> 'worker' then
        raise exception 'projects: only the owner passes his own question on to the worker' using errcode = '42501';
      end if;
      p_blocking := false;   -- the owner's question stays the blocker until he answers it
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
  else
    raise exception 'projects: unknown message kind %', p_kind;
  end if;

  insert into projects.messages (project_id, round_no, kind, audience, parent_id, ref_code, body,
                                 blocking, answer_type, payload, author, client_msg_id)
  values (p_project, v_round, p_kind, p_audience, p_parent, p_ref_code, p_body,
          coalesce(p_blocking, false) and p_kind = 'question', p_answer_type, p_payload, auth.uid(), p_client_msg_id)
  returning id into v_id;

  if p_kind = 'answer' then
    update projects.messages set status = 'answered' where id = p_parent and status = 'open';
  end if;
  perform projects.log_event(p_project, 'message', null, null,
    jsonb_build_object('id', v_id, 'kind', p_kind, 'audience', p_audience));
  return v_id;
end; $$;

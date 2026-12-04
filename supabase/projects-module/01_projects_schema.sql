-- ============================================================
-- SHEMER Bridge, phase 2: the projects module (schema "projects").
-- Applied ONLY to the TEST project (lbyunqijwtwviothfwnh). Not to the
-- live project until the owner approves a later stage.
--
-- Local First (owner decision A4, 04.12.2026):
--   * The PC folder is the workspace. The database holds metadata, status,
--     questions/answers and file REFERENCES only.
--   * There is no bytea column anywhere and jsonb payloads are size-capped,
--     so files (or base64 copies of them) cannot be stored in tables.
--   * A file counts as received only after the PC confirms the same sha256
--     (confirm_file_received). Nothing else can set that state.
--   * Cloud storage is a setting (settings.storage_mode), not a code path:
--     local_only (now) -> transit (temporary, deleted after a verified
--     receipt) -> retained (after Pro + explicit approval).
--
-- Permissions use the existing roles in public.profiles (owner / admin /
-- employee) through public.get_current_user_role(). No new admin role.
--   * owner   : everything; the only one who approves, starts work, manages
--               corrections, approves the final and closes.
--   * station : the PC bridge account (user_permissions.is_station). Only
--               the bridge transitions (pull / ask / review / deliver).
--   * members : workers added to a project. They see their projects, the
--               worker questions, their files; never internal data, owner
--               questions, builds, events, PC paths or anything automatic.
--   * admin   : treated like any worker here (decision pending).
-- Professional qualification is a separate table and grants nothing.
--
-- Clients never write tables directly: every write goes through the
-- security-definer functions below, which check the caller, the state and
-- the expected version, and append to events.
-- ============================================================

create schema if not exists projects;
revoke all on schema projects from public;
revoke all on schema projects from anon;
grant usage on schema projects to authenticated;

-- ── Tables ─────────────────────────────────────────────────

create table projects.settings (
  key   text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);
insert into projects.settings (key, value) values
  ('storage_mode', 'local_only'),        -- local_only | transit | retained
  ('contract_version', '1.0.0-draft');

create table projects.project_types (
  code       text primary key,
  prefix     text not null unique check (prefix ~ '^[A-Z]{2}$'),
  label_he   text not null,
  skill_name text,                        -- internal: never shown to workers
  active     boolean not null default true
);
insert into projects.project_types (code, prefix, label_he, skill_name) values
  ('mass_event',       'EV', 'תוכנית בטיחות לאירוע המוני', 'safety-plan-cad'),
  ('storage',          'ST', 'תוכנית בטיחות למערכת אגירה', 'storage-plan-cad'),
  ('business_license', 'BL', 'תוכנית בטיחות לרישוי עסקים', 'business-license-plan-cad'),
  ('site_org',         'SO', 'תוכנית ארגון אתר',            'site-org-plan-cad');

create table projects.code_counters (
  prefix  text not null,
  year    int  not null,
  last_no int  not null default 0,
  primary key (prefix, year)
);

create table projects.user_permissions (
  user_id             uuid primary key references auth.users(id) on delete cascade,
  can_create_projects boolean not null default true,
  is_station          boolean not null default false,
  active              boolean not null default true,
  updated_by          uuid references auth.users(id),
  updated_at          timestamptz not null default now()
);

-- Professional qualification: a record only. It gives no system permission.
create table projects.qualifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  kind        text not null check (length(kind) between 1 and 100),
  valid_until date,
  note        text check (length(note) <= 2000),
  created_by  uuid references auth.users(id),
  created_at  timestamptz not null default now()
);

create table projects.projects (
  id                  uuid primary key default gen_random_uuid(),
  code                text not null unique,
  type_code           text not null references projects.project_types(code),
  title               text not null check (length(title) between 1 and 200),
  site_address        text check (length(site_address) <= 500),
  event_date          date,
  expected_attendance int  check (expected_attendance >= 0),   -- null = לא ידוע
  notes               text check (length(notes) <= 20000),
  status              text not null default 'draft' check (status in (
                        'draft','submitted','ready_for_work','in_work','waiting_answers',
                        'in_review','corrections','final_requested','awaiting_signoff',
                        'approved','delivered','closed','on_hold','cancelled')),
  status_before_hold  text,
  current_round       int  not null default 0,
  row_version         int  not null default 1,
  created_by          uuid not null references auth.users(id),
  client_request_id   uuid not null unique,                      -- idempotent create
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

-- Internal, owner/station only: the PC job folder and the skill.
create table projects.project_internal (
  project_id     uuid primary key references projects.projects(id),
  local_job_dir  text check (local_job_dir ~ '^[a-z0-9][a-z0-9-]{1,80}$'),  -- latin folder name only
  skill_name     text,
  internal_notes text check (length(internal_notes) <= 20000),
  updated_at     timestamptz not null default now()
);

create table projects.project_members (
  project_id  uuid not null references projects.projects(id),
  user_id     uuid not null references auth.users(id),
  member_role text not null check (member_role in ('requester','field')),
  added_by    uuid references auth.users(id),
  added_at    timestamptz not null default now(),
  primary key (project_id, user_id)
);

create table projects.rounds (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects.projects(id),
  round_no   int  not null check (round_no >= 1),
  kind       text not null check (kind in ('request','answers','corrections')),
  opened_by  uuid references auth.users(id),
  opened_at  timestamptz not null default now(),
  unique (project_id, round_no)
);

create table projects.files (
  id              uuid primary key default gen_random_uuid(),
  project_id      uuid not null references projects.projects(id),
  round_no        int,
  role            text not null check (role in (
                    'base','marking','site_photo','aerial','reference','voice','other',
                    'markup_json','markup_png','correction_attachment',
                    'review_pdf','final_pdf','final_dwg','final_dwf','final_zip')),
  parent_file_id  uuid references projects.files(id),
  markup_version  int check (markup_version >= 1),
  original_name   text not null check (length(original_name) between 1 and 255),
  mime_type       text check (length(mime_type) <= 100),
  size_bytes      bigint not null check (size_bytes > 0 and size_bytes <= 2147483648),
  sha256          text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  transfer_state  text not null default 'declared' check (transfer_state in (
                    'declared','in_transit','received_verified','failed','cancelled')),
  storage_mode    text not null default 'local_only' check (storage_mode in ('local_only','transit','retained')),
  storage_path    text check (storage_path !~ '\.\.' and storage_path !~ '^/'),
  transit_deleted_at timestamptz,
  uploaded_by     uuid not null references auth.users(id),
  client_file_id  uuid not null unique,                         -- idempotent register
  note            text check (length(note) <= 2000),
  created_at      timestamptz not null default now(),
  unique (project_id, sha256)                                   -- same bytes once per project
);

-- The link between a DB file record and the file on the PC. Owner/station only.
create table projects.file_receipts (
  file_id         uuid primary key references projects.files(id),
  received_sha256 text not null check (received_sha256 ~ '^[0-9a-f]{64}$'),
  local_relpath   text not null check (
                    local_relpath !~ '\.\.'                       -- no climbing out of the job folder
                    and local_relpath !~ '^[\\/]'                 -- not absolute
                    and local_relpath !~ '^[A-Za-z]:'             -- no drive letter
                    and length(local_relpath) <= 400),
  received_at     timestamptz not null default now(),
  received_by     uuid not null references auth.users(id)
);

create table projects.messages (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid not null references projects.projects(id),
  round_no      int,
  kind          text not null check (kind in ('question','answer','correction','note','lesson')),
  audience      text not null check (audience in ('worker','owner')),
  parent_id     uuid references projects.messages(id),
  ref_code      text check (ref_code ~ '^[QCNL][0-9]{1,4}$'),
  body          text not null check (length(body) between 1 and 10000),
  blocking      boolean not null default false,
  answer_type   text check (answer_type in ('text','number_unit','choice','yes_no','photo','mark','unknown','delegate','skip')),
  payload       jsonb check (pg_column_size(payload) <= 16384),   -- small structured data only, never files
  status        text not null default 'open' check (status in ('open','answered','done','not_done','withdrawn','accepted','rejected')),
  author        uuid not null references auth.users(id),
  client_msg_id uuid not null unique,                             -- idempotent post
  created_at    timestamptz not null default now()
);

create table projects.builds (
  id             uuid primary key default gen_random_uuid(),
  project_id     uuid not null references projects.projects(id),
  round_no       int,
  kind           text not null check (kind in ('review','final')),
  build_no       int  not null check (build_no >= 1),
  revision       int  check (revision >= 1),
  review_file_id uuid references projects.files(id),
  finish_ok      boolean,
  delivery_ok    boolean,
  summary        jsonb check (pg_column_size(summary) <= 16384),
  created_by     uuid not null references auth.users(id),
  created_at     timestamptz not null default now(),
  unique (project_id, kind, build_no)
);

create table projects.events (
  id          bigint generated always as identity primary key,
  project_id  uuid references projects.projects(id),
  actor       uuid,
  event_type  text not null,
  from_status text,
  to_status   text,
  detail      jsonb check (pg_column_size(detail) <= 16384),
  at          timestamptz not null default now()
);

create index on projects.project_members (user_id);
create index on projects.files (project_id, round_no);
create index on projects.messages (project_id, round_no);
create index on projects.messages (parent_id);
create index on projects.events (project_id, at);
create index on projects.builds (project_id);
create index on projects.rounds (project_id);
create index on projects.qualifications (user_id);

-- ── Guards that hold even inside the functions ─────────────

create or replace function projects.forbid_change()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'projects: % on %.% is not allowed (append-only / no delete)',
    tg_op, tg_table_schema, tg_table_name;
end; $$;

create trigger events_append_only before update or delete on projects.events
  for each row execute function projects.forbid_change();
create trigger receipts_no_delete before delete on projects.file_receipts
  for each row execute function projects.forbid_change();
create trigger no_delete before delete on projects.projects  for each row execute function projects.forbid_change();
create trigger no_delete before delete on projects.files     for each row execute function projects.forbid_change();
create trigger no_delete before delete on projects.messages  for each row execute function projects.forbid_change();
create trigger no_delete before delete on projects.builds    for each row execute function projects.forbid_change();
create trigger no_delete before delete on projects.rounds    for each row execute function projects.forbid_change();

-- What was sent is never rewritten: only the status of a message may change.
create or replace function projects.messages_immutable()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (new.project_id, new.kind, new.audience, new.parent_id, new.body, new.author,
      new.client_msg_id, new.created_at, new.payload, new.blocking, new.ref_code)
     is distinct from
     (old.project_id, old.kind, old.audience, old.parent_id, old.body, old.author,
      old.client_msg_id, old.created_at, old.payload, old.blocking, old.ref_code) then
    raise exception 'projects: a sent message cannot be edited; post a new one';
  end if;
  return new;
end; $$;
create trigger messages_immutable before update on projects.messages
  for each row execute function projects.messages_immutable();

-- The bytes a file record describes never change; only its transfer state.
create or replace function projects.files_immutable()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (new.project_id, new.role, new.sha256, new.size_bytes, new.original_name,
      new.uploaded_by, new.client_file_id, new.created_at)
     is distinct from
     (old.project_id, old.role, old.sha256, old.size_bytes, old.original_name,
      old.uploaded_by, old.client_file_id, old.created_at) then
    raise exception 'projects: a file record cannot be rewritten; register a new file';
  end if;
  if new.transfer_state = 'received_verified'
     and not exists (select 1 from projects.file_receipts r
                     where r.file_id = new.id and r.received_sha256 = new.sha256) then
    raise exception 'projects: received_verified needs a matching receipt from the PC';
  end if;
  return new;
end; $$;
create trigger files_immutable before update on projects.files
  for each row execute function projects.files_immutable();

create or replace function projects.touch_project()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.row_version := old.row_version + 1;
  new.updated_at  := now();
  if (new.id, new.code, new.created_by, new.client_request_id, new.created_at)
     is distinct from (old.id, old.code, old.created_by, old.client_request_id, old.created_at) then
    raise exception 'projects: identity columns cannot change';
  end if;
  return new;
end; $$;
create trigger touch_project before update on projects.projects
  for each row execute function projects.touch_project();

-- ── Who is calling ─────────────────────────────────────────

create or replace function projects.is_owner()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(public.get_current_user_role() = 'owner', false);
$$;

create or replace function projects.is_station()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select p.is_station and p.active from projects.user_permissions p
                   where p.user_id = auth.uid()), false);
$$;

create or replace function projects.is_member(p_project uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from projects.project_members m
                 where m.project_id = p_project and m.user_id = auth.uid())
     and coalesce((select p.active from projects.user_permissions p where p.user_id = auth.uid()), true);
$$;

create or replace function projects.is_staff()          -- owner or the PC station
returns boolean language sql stable security definer set search_path = '' as $$
  select projects.is_owner() or projects.is_station();
$$;

create or replace function projects.log_event(p_project uuid, p_type text, p_from text, p_to text, p_detail jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into projects.events (project_id, actor, event_type, from_status, to_status, detail)
  values (p_project, auth.uid(), p_type, p_from, p_to, p_detail);
$$;

-- Words a worker must never see (contract §5.3).
create or replace function projects.leaks_internal(p_text text)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(p_text, '') ~* '(claude|\mai\M|anthropic|בינה|סקיל|skill|session|סשן|script|סקריפט|prompt|cad-sandbox|[a-z]:\\|\\\\)';
$$;

-- ── Row level security: reading only; nobody writes tables directly ──

alter table projects.settings         enable row level security;
alter table projects.project_types    enable row level security;
alter table projects.code_counters    enable row level security;
alter table projects.user_permissions enable row level security;
alter table projects.qualifications   enable row level security;
alter table projects.projects         enable row level security;
alter table projects.project_internal enable row level security;
alter table projects.project_members  enable row level security;
alter table projects.rounds           enable row level security;
alter table projects.files            enable row level security;
alter table projects.file_receipts    enable row level security;
alter table projects.messages         enable row level security;
alter table projects.builds           enable row level security;
alter table projects.events           enable row level security;

revoke all on all tables    in schema projects from public, anon, authenticated;
revoke all on all sequences in schema projects from public, anon, authenticated;

grant select on projects.project_types, projects.user_permissions, projects.qualifications,
                projects.projects, projects.project_internal, projects.project_members,
                projects.rounds, projects.files, projects.file_receipts, projects.messages,
                projects.builds, projects.events, projects.settings
  to authenticated;
-- skill_name is internal: workers may read the type list without it.
revoke select on projects.project_types from authenticated;
grant select (code, prefix, label_he, active) on projects.project_types to authenticated;

create policy types_read    on projects.project_types    for select to authenticated using (true);
create policy settings_read on projects.settings         for select to authenticated using (projects.is_staff());
create policy perms_read    on projects.user_permissions for select to authenticated
  using (user_id = auth.uid() or projects.is_owner());
create policy quals_read    on projects.qualifications   for select to authenticated
  using (user_id = auth.uid() or projects.is_owner());
create policy projects_read on projects.projects         for select to authenticated
  using (projects.is_staff() or projects.is_member(id));
create policy internal_read on projects.project_internal for select to authenticated using (projects.is_staff());
create policy members_read  on projects.project_members  for select to authenticated
  using (projects.is_staff() or user_id = auth.uid());
create policy rounds_read   on projects.rounds           for select to authenticated using (projects.is_staff());
create policy files_read    on projects.files            for select to authenticated
  using (projects.is_staff()
         or (projects.is_member(project_id)
             and (role in ('base','marking','site_photo','aerial','reference','voice','other','markup_json','markup_png')
                  or (role in ('final_pdf','final_dwg','final_dwf','final_zip')
                      and exists (select 1 from projects.projects p
                                  where p.id = project_id and p.status in ('delivered','closed'))))));
create policy receipts_read on projects.file_receipts    for select to authenticated using (projects.is_staff());
create policy messages_read on projects.messages         for select to authenticated
  using (projects.is_staff()
         or (projects.is_member(project_id) and audience = 'worker' and kind in ('question','answer','note')));
create policy builds_read   on projects.builds           for select to authenticated using (projects.is_staff());
create policy events_read   on projects.events           for select to authenticated using (projects.is_owner());

-- ── Write functions (the only way in) ──────────────────────

-- Create a draft. Same client_request_id again = the same project back.
create or replace function projects.create_project(
  p_client_request_id uuid, p_type text, p_title text,
  p_site_address text default null, p_event_date date default null,
  p_expected_attendance int default null, p_notes text default null)
returns projects.projects
language plpgsql security definer set search_path = '' as $$
declare
  v_row projects.projects;
  v_prefix text;
  v_year int := extract(year from (now() at time zone 'Asia/Jerusalem'))::int;
  v_no int;
begin
  if auth.uid() is null then raise exception 'projects: sign in first'; end if;

  select * into v_row from projects.projects where client_request_id = p_client_request_id;
  if found then
    if v_row.created_by <> auth.uid() then raise exception 'projects: request id already used'; end if;
    return v_row;
  end if;

  if not projects.is_owner()
     and not coalesce((select can_create_projects and active from projects.user_permissions
                       where user_id = auth.uid()), false) then
    raise exception 'projects: no permission to open projects';
  end if;

  select prefix into v_prefix from projects.project_types where code = p_type and active;
  if v_prefix is null then raise exception 'projects: unknown project type %', p_type; end if;

  insert into projects.code_counters as c (prefix, year, last_no) values (v_prefix, v_year, 1)
  on conflict (prefix, year) do update set last_no = c.last_no + 1
  returning last_no into v_no;

  insert into projects.projects (code, type_code, title, site_address, event_date,
                                 expected_attendance, notes, created_by, client_request_id)
  values (v_prefix || '-' || v_year || '-' || lpad(v_no::text, 4, '0'), p_type, p_title,
          p_site_address, p_event_date, p_expected_attendance, p_notes, auth.uid(), p_client_request_id)
  returning * into v_row;

  insert into projects.project_members (project_id, user_id, member_role, added_by)
  values (v_row.id, auth.uid(), 'requester', auth.uid());
  insert into projects.project_internal (project_id, skill_name)
  select v_row.id, t.skill_name from projects.project_types t where t.code = p_type;

  perform projects.log_event(v_row.id, 'created', null, 'draft', jsonb_build_object('code', v_row.code));
  return v_row;
end; $$;

-- Edit the details. A requester only while it is a draft; the owner until it is closed.
create or replace function projects.update_details(
  p_project uuid, p_expected_version int, p_title text, p_site_address text,
  p_event_date date, p_expected_attendance int, p_notes text)
returns projects.projects
language plpgsql security definer set search_path = '' as $$
declare v_row projects.projects;
begin
  select * into v_row from projects.projects where id = p_project for update;
  if not found then raise exception 'projects: not found'; end if;
  if not (projects.is_owner() and v_row.status not in ('closed','cancelled'))
     and not (v_row.status = 'draft' and v_row.created_by = auth.uid() and projects.is_member(p_project)) then
    raise exception 'projects: no permission to edit this project now';
  end if;
  if v_row.row_version <> p_expected_version then
    raise exception 'projects: conflict, the project changed (version % not %)', v_row.row_version, p_expected_version
      using errcode = '40001';
  end if;
  update projects.projects set title = p_title, site_address = p_site_address, event_date = p_event_date,
         expected_attendance = p_expected_attendance, notes = p_notes
   where id = p_project returning * into v_row;
  perform projects.log_event(p_project, 'details_updated', v_row.status, v_row.status, null);
  return v_row;
end; $$;

-- The status machine (contract §8.1). Same target again = no change, no error.
create or replace function projects.set_status(
  p_project uuid, p_to text, p_expected_version int, p_note text default null)
returns projects.projects
language plpgsql security definer set search_path = '' as $$
declare
  v_row projects.projects;
  v_from text;
  v_who text;            -- owner | station | requester | none
  v_ok boolean := false;
  v_round_kind text;
begin
  select * into v_row from projects.projects where id = p_project for update;
  if not found or not (projects.is_staff() or projects.is_member(p_project)) then
    raise exception 'projects: not found';
  end if;
  v_from := v_row.status;
  if v_from = p_to then return v_row; end if;            -- a repeated click changes nothing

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
    when v_from = 'delivered'        and p_to = 'closed'           then v_who = 'owner'
    when v_from in ('delivered','closed') and p_to = 'corrections' then v_who = 'owner'
    when p_to = 'on_hold'   and v_from not in ('closed','cancelled','on_hold') then v_who = 'owner'
    when v_from = 'on_hold' and p_to = v_row.status_before_hold    then v_who = 'owner'
    when p_to = 'cancelled' and v_from not in ('closed','cancelled') then v_who = 'owner'
    else false end;

  if not v_ok then
    -- (A refused attempt is not logged here: the raise rolls everything back.)
    raise exception 'projects: % cannot move % -> %', v_who, v_from, p_to using errcode = '42501';
  end if;

  if v_from = 'waiting_answers' and exists (
       select 1 from projects.messages q
        where q.project_id = p_project and q.kind = 'question' and q.blocking and q.status = 'open') then
    raise exception 'projects: blocking questions are still open';
  end if;

  -- A new round when work (re)starts from new input.
  v_round_kind := case
    when p_to = 'submitted' and v_row.current_round = 0 then 'request'
    when v_from = 'waiting_answers' and p_to = 'ready_for_work' then 'answers'
    when p_to = 'corrections' then 'corrections'
    else null end;
  if v_round_kind is not null then
    insert into projects.rounds (project_id, round_no, kind, opened_by)
    values (p_project, v_row.current_round + 1, v_round_kind, auth.uid());
  end if;

  update projects.projects
     set status = p_to,
         status_before_hold = case when p_to = 'on_hold' then v_from else null end,
         current_round = current_round + case when v_round_kind is null then 0 else 1 end
   where id = p_project
  returning * into v_row;

  perform projects.log_event(p_project, 'status', v_from, p_to,
    jsonb_build_object('who', v_who, 'note', p_note, 'round', v_row.current_round));
  return v_row;
end; $$;

create or replace function projects.add_member(p_project uuid, p_user uuid, p_role text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not projects.is_owner() then raise exception 'projects: owner only' using errcode = '42501'; end if;
  insert into projects.project_members (project_id, user_id, member_role, added_by)
  values (p_project, p_user, p_role, auth.uid())
  on conflict (project_id, user_id) do update set member_role = excluded.member_role;
  perform projects.log_event(p_project, 'member', null, null, jsonb_build_object('user', p_user, 'role', p_role));
end; $$;

create or replace function projects.set_user_permissions(
  p_user uuid, p_can_create boolean, p_is_station boolean, p_active boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not projects.is_owner() then raise exception 'projects: owner only' using errcode = '42501'; end if;
  insert into projects.user_permissions (user_id, can_create_projects, is_station, active, updated_by)
  values (p_user, p_can_create, p_is_station, p_active, auth.uid())
  on conflict (user_id) do update set can_create_projects = excluded.can_create_projects,
    is_station = excluded.is_station, active = excluded.active,
    updated_by = excluded.updated_by, updated_at = now();
  perform projects.log_event(null, 'permissions', null, null,
    jsonb_build_object('user', p_user, 'can_create', p_can_create, 'is_station', p_is_station, 'active', p_active));
end; $$;

create or replace function projects.add_qualification(p_user uuid, p_kind text, p_valid_until date, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not projects.is_owner() then raise exception 'projects: owner only' using errcode = '42501'; end if;
  insert into projects.qualifications (user_id, kind, valid_until, note, created_by)
  values (p_user, p_kind, p_valid_until, p_note, auth.uid()) returning id into v_id;
  perform projects.log_event(null, 'qualification', null, null, jsonb_build_object('user', p_user, 'kind', p_kind));
  return v_id;
end; $$;

create or replace function projects.set_internal(p_project uuid, p_local_job_dir text, p_internal_notes text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not projects.is_staff() then raise exception 'projects: owner or station only' using errcode = '42501'; end if;
  update projects.project_internal set local_job_dir = p_local_job_dir,
         internal_notes = coalesce(p_internal_notes, internal_notes), updated_at = now()
   where project_id = p_project;
  if not found then raise exception 'projects: not found'; end if;
end; $$;

-- Declare a file (its name, size and sha256). The bytes travel separately.
-- Same client_file_id again = the same record. Same bytes already in the
-- project = the existing record ("duplicate": true) and nothing new.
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

  select * into v_file from projects.files where project_id = p_project and sha256 = lower(p_sha256);
  if found then
    perform projects.log_event(p_project, 'file_duplicate', null, null,
      jsonb_build_object('file_id', v_file.id, 'name', p_original_name));
    return jsonb_build_object('file_id', v_file.id, 'duplicate', true, 'repeat', false, 'transfer_state', v_file.transfer_state);
  end if;

  if not v_staff then
    if p_role not in ('base','marking','site_photo','aerial','reference','voice','other','markup_json','markup_png') then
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

-- The phone finished an upload to the temporary cloud area (only when the
-- setting allows it). It is NOT "received": only the PC can say that.
create or replace function projects.mark_file_in_transit(p_file uuid, p_storage_path text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_file projects.files;
begin
  select * into v_file from projects.files where id = p_file for update;
  if not found or not (projects.is_staff() or v_file.uploaded_by = auth.uid()) then
    raise exception 'projects: not found';
  end if;
  if (select value from projects.settings where key = 'storage_mode') = 'local_only' then
    raise exception 'projects: cloud transfer is off (storage_mode = local_only)';
  end if;
  if v_file.transfer_state = 'received_verified' then return; end if;
  update projects.files set transfer_state = 'in_transit', storage_path = p_storage_path,
         storage_mode = (select value from projects.settings where key = 'storage_mode')
   where id = p_file;
  perform projects.log_event(v_file.project_id, 'file_in_transit', null, null, jsonb_build_object('file_id', p_file));
end; $$;

-- The PC confirms the file is on disk with the same sha256. Only owner/station.
-- A different hash is recorded as failed and the file stays not-received.
create or replace function projects.confirm_file_received(p_file uuid, p_received_sha256 text, p_local_relpath text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_file projects.files; v_hash text := lower(p_received_sha256);
begin
  if not projects.is_staff() then raise exception 'projects: owner or station only' using errcode = '42501'; end if;
  select * into v_file from projects.files where id = p_file for update;
  if not found then raise exception 'projects: not found'; end if;

  if v_file.transfer_state = 'received_verified' then
    return 'already_received';
  end if;
  if v_hash is distinct from v_file.sha256 then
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

-- After a verified receipt the temporary cloud copy may be removed. Before it: refused.
create or replace function projects.mark_transit_deleted(p_file uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_file projects.files;
begin
  if not projects.is_staff() then raise exception 'projects: owner or station only' using errcode = '42501'; end if;
  select * into v_file from projects.files where id = p_file for update;
  if not found then raise exception 'projects: not found'; end if;
  if v_file.transfer_state <> 'received_verified' then
    raise exception 'projects: the PC has not confirmed this file; the cloud copy must stay';
  end if;
  if v_file.storage_mode = 'retained' then
    raise exception 'projects: retained files are kept';
  end if;
  update projects.files set transit_deleted_at = coalesce(transit_deleted_at, now()) where id = p_file;
  perform projects.log_event(v_file.project_id, 'transit_deleted', null, null, jsonb_build_object('file_id', p_file));
end; $$;

-- Questions, answers, corrections, notes and lesson proposals.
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

-- Office marks: correction done / not done, lesson accepted / rejected, question withdrawn.
create or replace function projects.set_message_status(p_message uuid, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_msg projects.messages;
begin
  select * into v_msg from projects.messages where id = p_message for update;
  if not found then raise exception 'projects: not found'; end if;
  if v_msg.kind = 'lesson' and not projects.is_owner() then
    raise exception 'projects: only the owner decides on a lesson' using errcode = '42501';
  end if;
  if not projects.is_staff() then raise exception 'projects: owner or station only' using errcode = '42501'; end if;
  update projects.messages set status = p_status where id = p_message;
  perform projects.log_event(v_msg.project_id, 'message_status', v_msg.status, p_status, jsonb_build_object('id', p_message));
end; $$;

-- A review PDF or a final delivery from the PC. Same build again = no change.
create or replace function projects.register_build(
  p_project uuid, p_kind text, p_build_no int, p_review_file uuid,
  p_finish_ok boolean, p_delivery_ok boolean, p_summary jsonb, p_revision int default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not projects.is_staff() then raise exception 'projects: owner or station only' using errcode = '42501'; end if;
  select id into v_id from projects.builds where project_id = p_project and kind = p_kind and build_no = p_build_no;
  if found then return v_id; end if;
  if p_kind = 'final' and coalesce(p_delivery_ok, false) = false then
    raise exception 'projects: a final build needs DELIVERY OK';
  end if;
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

-- The owner switches the storage mode. One setting, no code change.
create or replace function projects.set_storage_mode(p_mode text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_old text;
begin
  if not projects.is_owner() then raise exception 'projects: owner only' using errcode = '42501'; end if;
  if p_mode not in ('local_only','transit','retained') then raise exception 'projects: unknown mode %', p_mode; end if;
  select value into v_old from projects.settings where key = 'storage_mode';
  update projects.settings set value = p_mode, updated_at = now() where key = 'storage_mode';
  perform projects.log_event(null, 'storage_mode', v_old, p_mode, null);
end; $$;

-- What the app may know about storage (no secrets).
create or replace function projects.client_config()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('storage_mode', (select value from projects.settings where key = 'storage_mode'),
                            'contract', (select value from projects.settings where key = 'contract_version'));
$$;

-- The worker's view of a status (contract §8.1): never "build", "station" or a version.
create or replace function projects.worker_label(p_project uuid)
returns text language sql stable security definer set search_path = '' as $$
  select case p.status
    when 'draft' then 'טיוטה'
    when 'submitted' then 'נשלח לבדיקה'
    when 'ready_for_work' then 'בהכנה'
    when 'in_work' then 'בהכנה'
    when 'waiting_answers' then
      case when exists (select 1 from projects.messages q where q.project_id = p.id and q.kind = 'question'
                        and q.audience = 'worker' and q.status = 'open')
           then 'יש שאלות אליך' else 'בטיפול המשרד' end
    when 'in_review' then 'בבדיקה מקצועית'
    when 'corrections' then 'בתיקון'
    when 'final_requested' then 'בהכנה למסירה'
    when 'awaiting_signoff' then 'בבדיקה מקצועית'
    when 'approved' then 'מוכן למסירה'
    when 'delivered' then 'נמסר'
    when 'closed' then 'נמסר'
    when 'on_hold' then 'מושהה'
    when 'cancelled' then 'בוטל'
  end
  from projects.projects p
  where p.id = p_project and (projects.is_staff() or projects.is_member(p.id));
$$;

-- Functions: only signed-in users may call them; each checks the caller itself.
revoke all on all functions in schema projects from public, anon;
grant execute on function
  projects.create_project(uuid, text, text, text, date, int, text),
  projects.update_details(uuid, int, text, text, date, int, text),
  projects.set_status(uuid, text, int, text),
  projects.add_member(uuid, uuid, text),
  projects.set_user_permissions(uuid, boolean, boolean, boolean),
  projects.add_qualification(uuid, text, date, text),
  projects.set_internal(uuid, text, text),
  projects.register_file(uuid, uuid, text, text, text, bigint, text, uuid, int, text),
  projects.mark_file_in_transit(uuid, text),
  projects.confirm_file_received(uuid, text, text),
  projects.mark_transit_deleted(uuid),
  projects.post_message(uuid, uuid, text, text, text, uuid, text, boolean, text, jsonb),
  projects.set_message_status(uuid, text),
  projects.register_build(uuid, text, int, uuid, boolean, boolean, jsonb, int),
  projects.set_storage_mode(text),
  projects.client_config(),
  projects.worker_label(uuid),
  projects.is_owner(), projects.is_station(), projects.is_member(uuid), projects.is_staff()
to authenticated;
-- Internal helpers stay closed.
revoke execute on function projects.log_event(uuid, text, text, text, jsonb) from authenticated;
revoke execute on function projects.forbid_change(), projects.messages_immutable(),
                           projects.files_immutable(), projects.touch_project() from authenticated;

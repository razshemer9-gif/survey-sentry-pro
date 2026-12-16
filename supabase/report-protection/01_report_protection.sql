-- ============================================================
-- Report protection: soft delete, append-only activity log,
-- original-PDF archive and the owner's report archive.
--
-- Applied to the TEST project only (13.12.2026). Applying it to
-- the live project needs the owner's explicit approval, a backup
-- first, and 02_report_protection_ROLLBACK.sql at hand.
--
-- One mechanism for every report type: everything here hangs off
-- public.reports and reads the type from data->>'surveyType', so a
-- report type added later is covered without a line changed here.
--
-- What it does:
--  1. Deleting a report never removes it. A DELETE from the app is
--     turned into deleted_at/deleted_by by a trigger (old app
--     versions keep working), the row vanishes from the employee's
--     lists through RLS, and the owner still sees it.
--  2. audit.events: an append-only, hash-chained log written by
--     triggers and by the server - never by the client directly.
--     The time and the user come from the server (clock and JWT).
--  3. archive.pdf_versions: every final PDF the server produced,
--     immutable; the files live in the private bucket report-pdfs.
--  4. archive.report_snapshots: a full copy of a report's content
--     taken automatically when a saved report is emptied.
--  5. Owner-only functions for the archive screen.
--
-- Who is a "client": a request carrying a signed JWT whose role is
-- authenticated or anon (auth.role()). The service role (the edge
-- function) and the SQL editor are the server.
-- Safe to re-run.
-- ============================================================

-- ── 0. Schemas that the API never exposes ──────────────────
create schema if not exists audit;
create schema if not exists archive;
revoke all on schema audit   from public, anon, authenticated;
revoke all on schema archive from public, anon, authenticated;

-- ── 1. The activity log ────────────────────────────────────
create sequence if not exists audit.events_id_seq;
create table if not exists audit.events (
  id             bigint      primary key,
  occurred_at    timestamptz not null,
  actor_id       uuid,                 -- null: the server itself
  actor_name     text,                 -- snapshot of the profile at the time
  actor_role     text,                 -- owner / admin / employee / system
  action         text        not null,
  report_id      text,
  report_type    text,
  pdf_version_id uuid,
  details        jsonb       not null default '{}'::jsonb,
  prev_hash      text,
  hash           text        not null
);
create index if not exists events_report_idx on audit.events (report_id, id);
create index if not exists events_action_idx on audit.events (action, occurred_at);
create index if not exists events_actor_idx  on audit.events (actor_id, occurred_at);

-- The hash of one event: everything in it, and the hash before it, so
-- that changing or removing any event breaks every hash after it.
create or replace function audit.event_hash(
  p_id bigint, p_at timestamptz, p_actor uuid, p_name text, p_role text, p_action text,
  p_report text, p_type text, p_version uuid, p_details jsonb, p_prev text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(sha256(convert_to(
    p_id::text || '|' || to_char(p_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US') || '|' ||
    coalesce(p_actor::text, '') || '|' || coalesce(p_name, '') || '|' || coalesce(p_role, '') || '|' ||
    p_action || '|' || coalesce(p_report, '') || '|' || coalesce(p_type, '') || '|' ||
    coalesce(p_version::text, '') || '|' || coalesce(p_details, '{}'::jsonb)::text || '|' ||
    coalesce(p_prev, 'GENESIS'), 'UTF8')), 'hex');
$$;

-- The only way an event is written. Server time; the actor is the
-- signed-in user (auth.uid()) unless the server names one (the edge
-- function, which has verified the user's JWT itself).
create or replace function audit.append(
  p_action      text,
  p_report_id   text,
  p_report_type text,
  p_details     jsonb default '{}'::jsonb,
  p_pdf_version uuid  default null,
  p_actor       uuid  default null)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id    bigint;
  v_prev  text;
  v_at    timestamptz := clock_timestamp();
  v_actor uuid := coalesce(p_actor, auth.uid());
  v_name  text;
  v_role  text;
  v_det   jsonb := coalesce(p_details, '{}'::jsonb);
begin
  -- One writer at a time keeps the chain a chain.
  perform pg_advisory_xact_lock(7340011, 1);
  select e.hash into v_prev from audit.events e order by e.id desc limit 1;
  v_id := nextval('audit.events_id_seq');
  if v_actor is not null then
    select coalesce(nullif(btrim(p.full_name), ''), p.email), p.role
      into v_name, v_role
      from public.profiles p where p.user_id = v_actor;
  end if;
  v_role := coalesce(v_role, case when v_actor is null then 'system' else 'unknown' end);
  insert into audit.events (id, occurred_at, actor_id, actor_name, actor_role, action, report_id,
                            report_type, pdf_version_id, details, prev_hash, hash)
  values (v_id, v_at, v_actor, v_name, v_role, p_action, p_report_id, p_report_type, p_pdf_version,
          v_det, v_prev,
          audit.event_hash(v_id, v_at, v_actor, v_name, v_role, p_action, p_report_id, p_report_type,
                           p_pdf_version, v_det, v_prev));
  return v_id;
end;
$$;

-- Nobody edits or removes an event: not the app, not the service role.
create or replace function audit.forbid_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'append-only: % on %.% is not allowed', tg_op, tg_table_schema, tg_table_name
    using errcode = '42501';
end;
$$;

drop trigger if exists events_append_only on audit.events;
create trigger events_append_only before update or delete on audit.events
  for each row execute function audit.forbid_change();
drop trigger if exists events_no_truncate on audit.events;
create trigger events_no_truncate before truncate on audit.events
  for each statement execute function audit.forbid_change();

-- Recompute the chain. Returns the first event that does not match, or
-- nothing when the whole log is intact.
create or replace function audit.verify_chain()
returns table (bad_event_id bigint, problem text)
language plpgsql
stable
set search_path = ''
as $$
declare
  r record;
  v_prev text := null;
begin
  for r in select * from audit.events order by id loop
    if r.prev_hash is distinct from v_prev then
      bad_event_id := r.id; problem := 'chain broken (an event before it was removed or changed)';
      return next; return;
    end if;
    if r.hash <> audit.event_hash(r.id, r.occurred_at, r.actor_id, r.actor_name, r.actor_role, r.action,
                                  r.report_id, r.report_type, r.pdf_version_id, r.details, r.prev_hash) then
      bad_event_id := r.id; problem := 'event content changed';
      return next; return;
    end if;
    v_prev := r.hash;
  end loop;
end;
$$;

-- ── 2. The archive of produced PDFs and content snapshots ──
create table if not exists archive.pdf_versions (
  id                uuid        primary key,
  report_id         text        not null,
  report_type       text,
  version_no        integer     not null,
  produced_by       uuid        not null,
  produced_by_name  text,
  produced_at       timestamptz not null,
  watermark_id      text        not null unique,
  file_sha256       text        not null,
  content_sha256    text        not null,
  storage_path      text        not null unique,
  size_bytes        bigint      not null,
  page_count        integer,
  report_updated_at bigint,
  unique (report_id, version_no)
);
create index if not exists pdf_versions_report_idx  on archive.pdf_versions (report_id, version_no);
create index if not exists pdf_versions_file_idx    on archive.pdf_versions (file_sha256);
create index if not exists pdf_versions_content_idx on archive.pdf_versions (report_id, content_sha256);

create table if not exists archive.report_snapshots (
  id           bigint generated always as identity primary key,
  report_id    text        not null,
  taken_at     timestamptz not null default clock_timestamp(),
  reason       text        not null,
  actor_id     uuid,
  units_before integer,
  units_after  integer,
  data         jsonb       not null
);
create index if not exists report_snapshots_report_idx on archive.report_snapshots (report_id, taken_at);

-- The report data each final PDF was made from: the evidence of what a PDF
-- was meant to show. The PDF itself is drawn on the phone; if a PDF ever
-- does not match its report, the owner compares the two in the archive.
-- Same data, one row (keyed by its hash). The photographs are kept apart,
-- once per report, so a new version that only changed a sentence does not
-- store every photograph again.
create table if not exists archive.pdf_report_data (
  sha256      text        primary key,   -- of the report data exactly as stored in public.reports
  report_id   text        not null,
  captured_at timestamptz not null default clock_timestamp(),
  data        jsonb       not null       -- the same data, each photograph as 'sb-image:<sha256>'
);
create index if not exists pdf_report_data_report_idx on archive.pdf_report_data (report_id);
create table if not exists archive.pdf_images (
  report_id text not null,
  sha256    text not null,
  data      text not null,               -- the photograph as the report held it (a data: URL)
  primary key (report_id, sha256)
);
alter table archive.pdf_versions add column if not exists report_data_sha256 text;

-- A final PDF is issued as soon as the server has marked it; the phone sends
-- the whole file afterwards, in the background (see report-pdf "issue" and
-- "upload"). Until it arrives the version has no file: file_sha256 and
-- storage_path are empty, and fill in once, when it is stored.
alter table archive.pdf_versions alter column file_sha256 drop not null;
alter table archive.pdf_versions alter column storage_path drop not null;
alter table archive.pdf_versions add column if not exists stored_at timestamptz;
-- Whether the file that arrived is the one the server marked (its pages and
-- marks); false is kept and logged, never hidden.
alter table archive.pdf_versions add column if not exists upload_intact boolean;
-- What the server marked when it had only a light copy: the bytes it added
-- after the file, and which file they belong to (its SHA-256 and length).
create table if not exists archive.pdf_tails (
  version_id      uuid        primary key,
  report_id       text        not null,
  original_sha256 text        not null,
  original_size   bigint      not null,
  marked_at       timestamptz not null,
  tail            bytea       not null
);
create index if not exists pdf_tails_report_idx on archive.pdf_tails (report_id);

-- Immutable, except for a purge the owner runs deliberately from the SQL
-- editor (archive.purge_report below sets the flag it checks).
create or replace function archive.forbid_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and current_setting('app.authorized_purge', true) = 'on' and auth.role() is null then
    return old;
  end if;
  raise exception 'archive is immutable: % on %.% is not allowed', tg_op, tg_table_schema, tg_table_name
    using errcode = '42501';
end;
$$;
-- A version is immutable, except that the file of one issued before its
-- upload is filled in once (nothing else of the row may change then).
create or replace function archive.pdf_versions_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_fill constant text[] := array['file_sha256', 'storage_path', 'stored_at', 'upload_intact'];
begin
  if tg_op = 'UPDATE' and old.storage_path is null and old.file_sha256 is null
     and new.storage_path is not null and new.file_sha256 is not null and new.stored_at is not null
     and (to_jsonb(new) - v_fill) = (to_jsonb(old) - v_fill) then
    return new;
  end if;
  if tg_op = 'DELETE' and current_setting('app.authorized_purge', true) = 'on' and auth.role() is null then
    return old;
  end if;
  raise exception 'archive is immutable: % on %.% is not allowed', tg_op, tg_table_schema, tg_table_name
    using errcode = '42501';
end;
$$;
drop trigger if exists pdf_versions_immutable on archive.pdf_versions;
create trigger pdf_versions_immutable before update or delete on archive.pdf_versions
  for each row execute function archive.pdf_versions_guard();
drop trigger if exists pdf_tails_immutable on archive.pdf_tails;
create trigger pdf_tails_immutable before update or delete on archive.pdf_tails
  for each row execute function archive.forbid_change();
drop trigger if exists pdf_tails_no_truncate on archive.pdf_tails;
create trigger pdf_tails_no_truncate before truncate on archive.pdf_tails
  for each statement execute function audit.forbid_change();
drop trigger if exists pdf_versions_no_truncate on archive.pdf_versions;
create trigger pdf_versions_no_truncate before truncate on archive.pdf_versions
  for each statement execute function audit.forbid_change();
drop trigger if exists snapshots_immutable on archive.report_snapshots;
create trigger snapshots_immutable before update or delete on archive.report_snapshots
  for each row execute function archive.forbid_change();
drop trigger if exists snapshots_no_truncate on archive.report_snapshots;
create trigger snapshots_no_truncate before truncate on archive.report_snapshots
  for each statement execute function audit.forbid_change();
drop trigger if exists pdf_report_data_immutable on archive.pdf_report_data;
create trigger pdf_report_data_immutable before update or delete on archive.pdf_report_data
  for each row execute function archive.forbid_change();
drop trigger if exists pdf_report_data_no_truncate on archive.pdf_report_data;
create trigger pdf_report_data_no_truncate before truncate on archive.pdf_report_data
  for each statement execute function audit.forbid_change();
drop trigger if exists pdf_images_immutable on archive.pdf_images;
create trigger pdf_images_immutable before update or delete on archive.pdf_images
  for each row execute function archive.forbid_change();
drop trigger if exists pdf_images_no_truncate on archive.pdf_images;
create trigger pdf_images_no_truncate before truncate on archive.pdf_images
  for each statement execute function audit.forbid_change();

revoke all on all tables    in schema audit   from public, anon, authenticated, service_role;
revoke all on all tables    in schema archive from public, anon, authenticated, service_role;
revoke all on all sequences in schema audit   from public, anon, authenticated, service_role;
revoke all on all functions in schema audit   from public, anon, authenticated, service_role;
revoke all on all functions in schema archive from public, anon, authenticated, service_role;

-- ── 3. Describing a change without copying photographs ─────
-- A value as the log keeps it: text up to 500 characters, and a
-- photograph or signature (a data: URL) as its size and fingerprint.
create or replace function audit.brief(v jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare t text;
begin
  if v is null or jsonb_typeof(v) = 'null' then return null; end if;
  if jsonb_typeof(v) = 'string' then
    t := v #>> '{}';
    if left(t, 5) = 'data:' then
      return to_jsonb('[file ' || length(t) || ' chars sha256:' ||
                      left(encode(sha256(convert_to(t, 'UTF8')), 'hex'), 16) || ']');
    end if;
    if length(t) > 500 then return to_jsonb(left(t, 500) || '…'); end if;
    return v;
  end if;
  t := v::text;
  if length(t) <= 500 and position('"data:' in t) = 0 then return v; end if;
  return jsonb_strip_nulls(jsonb_build_object(
    'type', jsonb_typeof(v),
    'entries', case when jsonb_typeof(v) = 'array' then jsonb_array_length(v) end,
    'length', length(t),
    'sha256', left(encode(sha256(convert_to(t, 'UTF8')), 'hex'), 16)));
end;
$$;

create or replace function audit.items_of(d jsonb)
returns table (item_id text, pos bigint, e jsonb)
language sql
immutable
set search_path = ''
as $$
  select x.e ->> 'id', x.pos, x.e
  from jsonb_array_elements(case when jsonb_typeof(d -> 'items') = 'array' then d -> 'items' else '[]'::jsonb end)
       with ordinality as x(e, pos);
$$;

-- What changed between two versions of a report's data, or null.
create or replace function audit.report_diff(o jsonb, n jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_fields  jsonb;
  v_added   jsonb;
  v_removed jsonb;
  v_changed jsonb;
  v_order   boolean := false;
  v_out     jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object('field', k, 'before', audit.brief(o -> k), 'after', audit.brief(n -> k)) order by k), '[]'::jsonb)
    into v_fields
    from (select jsonb_object_keys(coalesce(o, '{}'::jsonb)) k
          union select jsonb_object_keys(coalesce(n, '{}'::jsonb))) keys
   where k not in ('items', 'updatedAt', 'createdAt', 'ownerId', 'id')
     and (o -> k) is distinct from (n -> k);

  if (o -> 'items') is distinct from (n -> 'items') then
    select coalesce(jsonb_agg(jsonb_build_object('id', a.item_id, 'title', audit.brief(a.e -> 'title'),
                                                 'content', audit.brief(a.e)) order by a.pos), '[]'::jsonb)
      into v_added
      from audit.items_of(n) a
     where not exists (select 1 from audit.items_of(o) b where b.item_id = a.item_id);

    select coalesce(jsonb_agg(jsonb_build_object('id', b.item_id, 'title', audit.brief(b.e -> 'title'),
                                                 'content', audit.brief(b.e)) order by b.pos), '[]'::jsonb)
      into v_removed
      from audit.items_of(o) b
     where not exists (select 1 from audit.items_of(n) a where a.item_id = b.item_id);

    select coalesce(jsonb_agg(c.change), '[]'::jsonb)
      into v_changed
      from (
        select jsonb_build_object(
                 'id', x.item_id,
                 'title', audit.brief(x.ne -> 'title'),
                 'changes', (select coalesce(jsonb_agg(jsonb_build_object('field', kk, 'before', audit.brief(x.oe -> kk),
                                                                          'after', audit.brief(x.ne -> kk)) order by kk), '[]'::jsonb)
                               from (select jsonb_object_keys(x.oe) kk union select jsonb_object_keys(x.ne)) ks
                              where kk <> 'id' and (x.oe -> kk) is distinct from (x.ne -> kk))) as change
          from (select b.item_id, b.e as oe, a.e as ne
                  from audit.items_of(o) b join audit.items_of(n) a using (item_id)
                 where b.e is distinct from a.e
                 order by a.pos
                 limit 50) x
      ) c;

    select exists (
      select 1 from
        (select item_id, row_number() over (order by pos) r from audit.items_of(o)
          where item_id in (select item_id from audit.items_of(n))) b
        join
        (select item_id, row_number() over (order by pos) r from audit.items_of(n)
          where item_id in (select item_id from audit.items_of(o))) a using (item_id)
      where a.r <> b.r) into v_order;
  end if;

  v_out := jsonb_strip_nulls(jsonb_build_object(
    'fields',          nullif(v_fields,  '[]'::jsonb),
    'items_added',     nullif(v_added,   '[]'::jsonb),
    'items_removed',   nullif(v_removed, '[]'::jsonb),
    'items_changed',   nullif(v_changed, '[]'::jsonb),
    'items_reordered', case when v_order then true end));
  return nullif(v_out, '{}'::jsonb);
end;
$$;

-- How much content a report holds: filled text fields and photographs.
-- Used only to notice a saved report being emptied.
create or replace function audit.content_units(d jsonb)
returns integer
language sql
immutable
set search_path = ''
as $$
  select (
    (select count(*) from jsonb_each(coalesce(d, '{}'::jsonb)) e
      where e.key not in ('id', 'createdAt', 'updatedAt', 'ownerId', 'surveyType', 'surveyDate', 'items')
        and jsonb_typeof(e.value) = 'string' and btrim(e.value #>> '{}') <> '')
    + coalesce((select sum(
        (case when btrim(coalesce(i.e ->> 'title', '')) <> '' then 1 else 0 end) +
        (case when btrim(coalesce(i.e ->> 'notes', '')) <> '' then 1 else 0 end) +
        (case when btrim(coalesce(i.e ->> 'fieldNotes', '')) <> '' then 1 else 0 end) +
        (case when jsonb_typeof(i.e -> 'photo') = 'string' and i.e -> 'photo' <> '""'::jsonb then 1 else 0 end) +
        (case when jsonb_typeof(i.e -> 'photos') = 'array' then jsonb_array_length(i.e -> 'photos') else 0 end)
      ) from audit.items_of(d) i), 0)
  )::integer;
$$;

-- ── 4. Soft delete on public.reports ───────────────────────
alter table public.reports          add column if not exists deleted_at timestamptz;
alter table public.reports          add column if not exists deleted_by uuid;
alter table public.report_summaries add column if not exists deleted_at timestamptz;
create index if not exists reports_deleted_at_idx on public.reports (deleted_at) where deleted_at is not null;

-- Set by the server when the first final PDF of a report is produced.
-- From then on a Worker (role 'employee') can no longer change what the
-- report is about: its name, its site/address, its client (and its type).
-- Admin and owner are exempt; their changes are logged as usual.
alter table public.reports add column if not exists identity_locked_at timestamptz;
-- What was locked, as it stood at the latest final PDF (set by the server
-- only). Today it matters for the bus-stop report's additional stops: the
-- addresses of the stops that were in the PDF stay fixed, while stops added
-- afterwards can still be filled in until the next final PDF.
alter table public.reports add column if not exists locked_identity jsonb;

-- The fields that identify a report, for every report type. The app keeps
-- the same list in supabase/functions/_shared/report-rules.ts (a unit test
-- checks the two agree).
create or replace function archive.identity_keys()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
    'placeName', 'form8BusinessName', 'form8EventName',              -- the report's name
    'address', 'city', 'form8BusinessAddress', 'form8EventAddress',  -- the site
    'clientName', 'form8BusinessOwnerName',                          -- the client
    'surveyType'                                                     -- what kind of report it is
  ]::text[];
$$;

-- A report's identity: its identity fields, plus the address of every
-- additional bus stop (by stop id). Same value for the same identity,
-- whatever else in the report changes.
create or replace function archive.identity_of(d jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce((select jsonb_object_agg(k, d -> k) from unnest(archive.identity_keys()) k where d ? k), '{}'::jsonb)
         || jsonb_build_object('busStops', coalesce((
              select jsonb_object_agg(s ->> 'id', s ->> 'address')
                from jsonb_array_elements(case when jsonb_typeof(d -> 'busStopsMore') = 'array'
                                               then d -> 'busStopsMore' else '[]'::jsonb end) s
               where jsonb_typeof(s) = 'object' and coalesce(s ->> 'id', '') <> ''
                 and coalesce(btrim(s ->> 'address'), '') <> ''), '{}'::jsonb));
$$;

-- Read by the PDF service together with the report, in the same query, so
-- that it can tell later whether the identity changed while the PDF was
-- being made. Reveals nothing but a hash of a row the caller already sees.
create or replace function public.identity_fingerprint(r public.reports)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select md5(archive.identity_of(r.data)::text);
$$;
revoke execute on function public.identity_fingerprint(public.reports) from public, anon;
grant  execute on function public.identity_fingerprint(public.reports) to authenticated, service_role;

-- The report as the PDF service checks it: every image (a data: URL)
-- replaced by a short marker. Whether a finding has a photograph is still
-- visible; the megabytes of the photograph are not moved to look at it.
create or replace function archive.without_images(j jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  t text := jsonb_typeof(j);
  s text;
begin
  if t = 'object' then
    return coalesce((select jsonb_object_agg(e.key, archive.without_images(e.value)) from jsonb_each(j) e), '{}'::jsonb);
  elsif t = 'array' then
    return coalesce((select jsonb_agg(archive.without_images(e.value) order by e.n)
                       from jsonb_array_elements(j) with ordinality as e(value, n)), '[]'::jsonb);
  elsif t = 'string' then
    s := j #>> '{}';
    if length(s) > 512 and left(s, 5) = 'data:' then
      return to_jsonb('data:image'::text);
    end if;
  end if;
  return j;
end;
$$;

create or replace function public.report_check_data(r public.reports)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select archive.without_images(r.data);
$$;
revoke execute on function public.report_check_data(public.reports) from public, anon;
grant  execute on function public.report_check_data(public.reports) to authenticated, service_role;

-- Restrictions that make work harder apply to Workers only. Anything
-- that is not owner or admin (including an account with no profile)
-- counts as a Worker.
create or replace function archive.caller_is_worker()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select p.role not in ('owner', 'admin') from public.profiles p where p.user_id = auth.uid()), true);
$$;

-- Employees: their own rows that are not deleted. The owner: everything,
-- deleted rows included (the archive); the lists hide deleted rows.
drop policy if exists "user reads own reports"   on public.reports;
drop policy if exists "user updates own reports" on public.reports;
drop policy if exists "user deletes own reports" on public.reports;
create policy "user reads own reports" on public.reports
  for select using ((auth.uid())::text = device_id and deleted_at is null);
create policy "user updates own reports" on public.reports
  for update using ((auth.uid())::text = device_id and deleted_at is null)
  with check ((auth.uid())::text = device_id);
-- Kept so that DELETE still "works" for the app (and for any phone still
-- running an older version): the trigger below turns it into a soft delete.
create policy "user deletes own reports" on public.reports
  for delete using ((auth.uid())::text = device_id and deleted_at is null);

drop policy if exists "user reads own summaries" on public.report_summaries;
create policy "user reads own summaries" on public.report_summaries
  for select using ((auth.uid())::text = device_id and deleted_at is null);

-- Nothing the app does needs these, and TRUNCATE ignores RLS.
revoke truncate, references, trigger on public.reports, public.report_summaries from anon, authenticated;

-- The summary keeps the deleted mark, so lists can leave deleted rows out
-- without reading the reports themselves.
create or replace function public.sync_report_summary()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if (tg_op = 'DELETE') then
    begin
      delete from public.report_summaries where id = old.id;
    exception when others then null;
    end;
    return old;
  end if;

  begin
    insert into public.report_summaries (id, device_id, summary, updated_at, deleted_at)
    values (
      new.id,
      new.device_id,
      jsonb_build_object(
        'id',         new.data ->> 'id',
        'surveyType', new.data ->> 'surveyType',
        'placeName',  new.data ->> 'placeName',
        'clientName', new.data ->> 'clientName',
        'address',    new.data ->> 'address',
        'surveyDate', new.data ->> 'surveyDate',
        'createdAt',  new.created_at,
        'updatedAt',  new.updated_at,
        'items', coalesce((
          select jsonb_agg(jsonb_build_object('id', i ->> 'id', 'status', i ->> 'status'))
          from   jsonb_array_elements(new.data -> 'items') i
        ), '[]'::jsonb)
      ),
      new.updated_at,
      new.deleted_at
    )
    on conflict (id) do update
      set device_id  = excluded.device_id,
          summary    = excluded.summary,
          updated_at = excluded.updated_at,
          deleted_at = excluded.deleted_at;
  exception when others then null;
  end;

  return new;
end;
$function$;

update public.report_summaries s set deleted_at = r.deleted_at
  from public.reports r where r.id = s.id and s.deleted_at is distinct from r.deleted_at;

-- The lists: deleted reports are not in them, for anybody.
create or replace function public.list_report_summaries(p_limit integer default 300)
returns table (id text, device_id text, summary jsonb)
language sql
stable
as $function$
  select s.id, s.device_id, s.summary
  from   public.report_summaries s
  where  s.deleted_at is null
  order  by s.updated_at desc
  limit  greatest(1, least(p_limit, 1000));
$function$;
grant execute on function public.list_report_summaries(integer) to authenticated;

-- The client may not change who owns a report, when it was created, or
-- its deleted mark. An attempt is undone (the rest of the save goes
-- through, so no work is lost) and written to the log.
create or replace function public.reports_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_blocked jsonb := '[]'::jsonb;
  k         text;
  v_locked  jsonb;
  v_stop_id text;
  v_addr    text;
  v_stops   jsonb;
  v_idx     integer;
  v_elem    jsonb;
begin
  if coalesce(auth.role(), '') not in ('authenticated', 'anon')
     or current_setting('app.report_lifecycle', true) = 'on' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.deleted_at is not null or new.deleted_by is not null then
      v_blocked := v_blocked || jsonb_build_object('field', 'deleted_at', 'attempted', new.deleted_at);
      new.deleted_at := null;
      new.deleted_by := null;
    end if;
    if new.identity_locked_at is not null or new.locked_identity is not null then
      v_blocked := v_blocked || jsonb_build_object('field', 'identity_locked_at', 'attempted', new.identity_locked_at);
      new.identity_locked_at := null;
      new.locked_identity := null;
    end if;
  else
    if new.device_id is distinct from old.device_id then
      v_blocked := v_blocked || jsonb_build_object('field', 'device_id', 'kept', old.device_id, 'attempted', new.device_id);
      new.device_id := old.device_id;
    end if;
    if new.created_at is distinct from old.created_at then
      v_blocked := v_blocked || jsonb_build_object('field', 'created_at', 'kept', old.created_at, 'attempted', new.created_at);
      new.created_at := old.created_at;
    end if;
    if new.deleted_at is distinct from old.deleted_at or new.deleted_by is distinct from old.deleted_by then
      v_blocked := v_blocked || jsonb_build_object('field', 'deleted_at', 'kept', old.deleted_at, 'attempted', new.deleted_at);
      new.deleted_at := old.deleted_at;
      new.deleted_by := old.deleted_by;
    end if;
    if new.identity_locked_at is distinct from old.identity_locked_at then
      v_blocked := v_blocked || jsonb_build_object('field', 'identity_locked_at', 'kept', old.identity_locked_at,
                                                   'attempted', new.identity_locked_at);
      new.identity_locked_at := old.identity_locked_at;
    end if;
    if new.locked_identity is distinct from old.locked_identity then
      v_blocked := v_blocked || jsonb_build_object('field', 'locked_identity', 'reason', 'server_only');
      new.locked_identity := old.locked_identity;
    end if;
    -- After the first final PDF, a Worker cannot change what the report is
    -- about - not by editing, not by emptying the report, not through the
    -- API. The rest of the save goes through.
    if old.identity_locked_at is not null and archive.caller_is_worker() then
      foreach k in array archive.identity_keys() loop
        if (new.data -> k) is distinct from (old.data -> k) then
          v_blocked := v_blocked || jsonb_build_object('field', 'data.' || k, 'reason', 'identity_locked',
                                                       'kept', audit.brief(old.data -> k),
                                                       'attempted', audit.brief(new.data -> k));
          if old.data ? k then
            new.data := jsonb_set(new.data, array[k], old.data -> k, true);
          else
            new.data := new.data - k;
          end if;
        end if;
      end loop;

      -- Bus stop reports: every additional stop that was in the latest final
      -- PDF keeps its address, and is not removed. (Reports locked before
      -- locked_identity existed: the stops as they stand now.)
      v_locked := coalesce(old.locked_identity, archive.identity_of(old.data)) -> 'busStops';
      for v_stop_id, v_addr in
        select e.key, e.value #>> '{}' from jsonb_each(coalesce(v_locked, '{}'::jsonb)) e
      loop
        v_stops := case when jsonb_typeof(new.data -> 'busStopsMore') = 'array'
                        then new.data -> 'busStopsMore' else '[]'::jsonb end;
        v_idx := null;
        v_elem := null;
        select (t.n - 1)::integer, t.e into v_idx, v_elem
          from jsonb_array_elements(v_stops) with ordinality as t(e, n)
         where t.e ->> 'id' = v_stop_id
         limit 1;
        if v_elem is null then
          select t.e into v_elem
            from jsonb_array_elements(case when jsonb_typeof(old.data -> 'busStopsMore') = 'array'
                                           then old.data -> 'busStopsMore' else '[]'::jsonb end) as t(e)
           where t.e ->> 'id' = v_stop_id
           limit 1;
          v_elem := coalesce(v_elem, jsonb_build_object('id', v_stop_id)) || jsonb_build_object('address', v_addr);
          new.data := jsonb_set(new.data, '{busStopsMore}', v_stops || jsonb_build_array(v_elem), true);
          v_blocked := v_blocked || jsonb_build_object('field', 'data.busStopsMore', 'stop', v_stop_id,
                                                       'reason', 'identity_locked', 'kept', v_addr,
                                                       'attempted', 'removed');
        elsif (v_elem ->> 'address') is distinct from v_addr then
          new.data := jsonb_set(new.data, array['busStopsMore', v_idx::text, 'address'], to_jsonb(v_addr), true);
          v_blocked := v_blocked || jsonb_build_object('field', 'data.busStopsMore', 'stop', v_stop_id,
                                                       'reason', 'identity_locked', 'kept', v_addr,
                                                       'attempted', audit.brief(v_elem -> 'address'));
        end if;
      end loop;
    end if;
  end if;

  if jsonb_array_length(v_blocked) > 0 then
    perform audit.append('tamper_attempt', new.id, coalesce(new.data ->> 'surveyType', 'accessibility'),
                         jsonb_build_object('operation', tg_op, 'blocked', v_blocked));
  end if;
  return new;
end;
$$;

drop trigger if exists reports_guard_trg on public.reports;
create trigger reports_guard_trg before insert or update on public.reports
  for each row execute function public.reports_guard();

-- DELETE from the app = soft delete. Only the server (SQL editor) removes
-- a row for real, and that is logged too.
create or replace function public.reports_soft_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(auth.role(), '') in ('authenticated', 'anon') or auth.role() = 'service_role' then
    perform set_config('app.report_lifecycle', 'on', true);
    update public.reports
       set deleted_at = now(), deleted_by = auth.uid()
     where id = old.id and deleted_at is null;
    perform set_config('app.report_lifecycle', '', true);
    return null;   -- the row stays
  end if;
  perform audit.append('report_purged', old.id, coalesce(old.data ->> 'surveyType', 'accessibility'),
                       jsonb_build_object('by', current_user, 'was_deleted_at', old.deleted_at));
  return old;
end;
$$;

drop trigger if exists reports_soft_delete_trg on public.reports;
create trigger reports_soft_delete_trg before delete on public.reports
  for each row execute function public.reports_soft_delete();

-- Every change to a report, written to the log by the database itself.
create or replace function public.reports_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_type  text := coalesce(new.data ->> 'surveyType', 'accessibility');
  v_diff  jsonb;
  v_rest  jsonb;
  f       jsonb;
  v_ou    integer;
  v_nu    integer;
begin
  if tg_op = 'INSERT' then
    perform audit.append(
      case when new.data ? 'duplicatedFrom' then 'report_duplicated' else 'report_created' end,
      new.id, v_type,
      jsonb_strip_nulls(jsonb_build_object(
        'author',         new.device_id,
        'placeName',      audit.brief(new.data -> 'placeName'),
        'clientName',     audit.brief(new.data -> 'clientName'),
        'address',        audit.brief(new.data -> 'address'),
        'duplicatedFrom', new.data -> 'duplicatedFrom')));
    return new;
  end if;

  if old.deleted_at is null and new.deleted_at is not null then
    perform audit.append('report_deleted', new.id, v_type, jsonb_build_object('deleted_at', new.deleted_at));
  elsif old.deleted_at is not null and new.deleted_at is null then
    perform audit.append('report_restored', new.id, v_type, jsonb_build_object('was_deleted_at', old.deleted_at));
  end if;

  if new.device_id is distinct from old.device_id then
    perform audit.append('report_owner_changed', new.id, v_type,
                         jsonb_build_object('before', old.device_id, 'after', new.device_id));
  end if;

  if new.data is distinct from old.data then
    v_diff := audit.report_diff(old.data, new.data);
    if v_diff is not null then
      for f in select x from jsonb_array_elements(coalesce(v_diff -> 'fields', '[]'::jsonb)) x loop
        -- A change to a locked field can only come from an owner or admin;
        -- it says so in the log.
        if old.identity_locked_at is not null and (f ->> 'field') = any (archive.identity_keys()) then
          f := f || jsonb_build_object('while_locked', true);
        end if;
        if f ->> 'field' = 'clientName' then
          perform audit.append('client_name_changed', new.id, v_type, f);
        elsif f ->> 'field' in ('address', 'form8BusinessAddress', 'form8EventAddress') then
          perform audit.append('address_changed', new.id, v_type, f);
        elsif f ->> 'field' in ('placeName', 'form8BusinessName', 'form8EventName') then
          perform audit.append('site_name_changed', new.id, v_type, f);
        end if;
      end loop;

      select coalesce(jsonb_agg(x), '[]'::jsonb) into v_rest
        from jsonb_array_elements(coalesce(v_diff -> 'fields', '[]'::jsonb)) x
       where x ->> 'field' not in ('clientName', 'address', 'form8BusinessAddress', 'form8EventAddress',
                                   'placeName', 'form8BusinessName', 'form8EventName');
      v_rest := jsonb_strip_nulls(jsonb_set(v_diff, '{fields}', v_rest) );
      if v_rest -> 'fields' = '[]'::jsonb then v_rest := v_rest - 'fields'; end if;
      if v_rest <> '{}'::jsonb then
        perform audit.append('report_edited', new.id, v_type, v_rest);
      end if;
    end if;

    -- A saved report being emptied: keep what it held.
    v_ou := audit.content_units(old.data);
    v_nu := audit.content_units(new.data);
    if v_ou >= 3 and v_nu * 4 <= v_ou then
      insert into archive.report_snapshots (report_id, reason, actor_id, units_before, units_after, data)
      values (new.id, 'content_wipe', auth.uid(), v_ou, v_nu, old.data);
      perform audit.append('content_wipe_snapshot', new.id, v_type,
                           jsonb_build_object('units_before', v_ou, 'units_after', v_nu));
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists reports_audit_trg on public.reports;
create trigger reports_audit_trg after insert or update on public.reports
  for each row execute function public.reports_audit();

revoke execute on function public.reports_guard()       from public, anon, authenticated;
revoke execute on function public.reports_soft_delete() from public, anon, authenticated;
revoke execute on function public.reports_audit()       from public, anon, authenticated;

-- ── 5. The owner's archive (owner only, checked inside) ────
create or replace function archive.is_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select p.role = 'owner' from public.profiles p where p.user_id = auth.uid()), false);
$$;

-- A refusal that is written down. Returns false so callers can
-- `if not archive.allow('...') then return; end if;`
create or replace function archive.allow(p_what text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if archive.is_owner() then return true; end if;
  perform audit.append('archive_access_denied', null, null, jsonb_build_object('function', p_what));
  return false;
end;
$$;

create or replace function public.archive_list_reports(
  p_author     text        default null,
  p_client     text        default null,
  p_address    text        default null,
  p_type       text        default null,
  p_from       timestamptz default null,
  p_to         timestamptz default null,
  p_status     text        default 'all',   -- all | active | deleted | produced | draft
  p_has_pdf    boolean     default null,
  p_report_id  text        default null,
  p_watermark  text        default null,
  p_limit      integer     default 200,
  p_offset     integer     default 0)
returns table (
  id              text,
  author_id       text,
  author_name     text,
  survey_type     text,
  place_name      text,
  client_name     text,
  address         text,
  survey_date     text,
  created_at      timestamptz,
  updated_at      timestamptz,
  last_pdf_at     timestamptz,
  deleted_at      timestamptz,
  deleted_by_name text,
  pdf_count       integer,
  status          text,
  total_count     bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_wm text := nullif(upper(regexp_replace(coalesce(p_watermark, ''), '[^0-9A-Za-z]', '', 'g')), '');
begin
  if not archive.allow('archive_list_reports') then return; end if;
  return query
  with base as (
    select r.id, r.device_id, r.deleted_at, r.deleted_by,
           s.summary,
           coalesce((select min(e.occurred_at) from audit.events e
                      where e.report_id = r.id and e.action in ('report_created', 'report_duplicated')),
                    to_timestamp(r.created_at / 1000.0)) as created,
           coalesce((select max(e.occurred_at) from audit.events e
                      where e.report_id = r.id and e.action in ('report_edited', 'client_name_changed',
                            'address_changed', 'site_name_changed', 'report_created', 'report_duplicated')),
                    to_timestamp(r.updated_at / 1000.0)) as updated,
           (select count(*)::integer from archive.pdf_versions v where v.report_id = r.id) as pdfs,
           (select max(v.produced_at) from archive.pdf_versions v where v.report_id = r.id) as last_pdf
      from public.reports r
      left join public.report_summaries s on s.id = r.id
  ), shaped as (
    select b.*,
           case when b.deleted_at is not null then 'deleted'
                when b.pdfs > 0 then 'produced'
                else 'draft' end as st
      from base b
  )
  select x.id, x.device_id,
         coalesce(nullif(btrim(pa.full_name), ''), pa.email, x.device_id),
         coalesce(x.summary ->> 'surveyType', 'accessibility'),
         x.summary ->> 'placeName', x.summary ->> 'clientName', x.summary ->> 'address',
         x.summary ->> 'surveyDate',
         x.created, x.updated, x.last_pdf, x.deleted_at,
         coalesce(nullif(btrim(pd.full_name), ''), pd.email),
         x.pdfs, x.st,
         count(*) over ()
    from shaped x
    left join public.profiles pa on pa.user_id::text = x.device_id
    left join public.profiles pd on pd.user_id = x.deleted_by
   where (p_author is null or x.device_id = p_author)
     and (p_client is null or x.summary ->> 'clientName' ilike '%' || p_client || '%'
                           or x.summary ->> 'placeName' ilike '%' || p_client || '%')
     and (p_address is null or x.summary ->> 'address' ilike '%' || p_address || '%')
     and (p_type is null or coalesce(x.summary ->> 'surveyType', 'accessibility') = p_type)
     and (p_from is null or x.created >= p_from)
     and (p_to is null or x.created < p_to)
     and (coalesce(p_status, 'all') = 'all'
          or (p_status = 'active' and x.deleted_at is null)
          or x.st = p_status)
     and (p_has_pdf is null or (x.pdfs > 0) = p_has_pdf)
     and (p_report_id is null or x.id ilike p_report_id || '%')
     and (v_wm is null or exists (select 1 from archive.pdf_versions v
                                   where v.report_id = x.id
                                     and replace(v.watermark_id, '-', '') like v_wm || '%'))
   order by x.updated desc nulls last
   limit greatest(1, least(coalesce(p_limit, 200), 1000)) offset greatest(0, coalesce(p_offset, 0));
end;
$$;

create or replace function public.archive_get_report(p_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v jsonb;
begin
  if not archive.allow('archive_get_report') then return null; end if;
  select jsonb_build_object(
    'report', jsonb_build_object(
       'id', r.id, 'author_id', r.device_id,
       'author_name', coalesce(nullif(btrim(pa.full_name), ''), pa.email, r.device_id),
       'data', r.data,
       'created_at', to_timestamp(r.created_at / 1000.0),
       'updated_at', to_timestamp(r.updated_at / 1000.0),
       'deleted_at', r.deleted_at,
       'deleted_by', r.deleted_by,
       'deleted_by_name', coalesce(nullif(btrim(pd.full_name), ''), pd.email)),
    'events', coalesce((select jsonb_agg(to_jsonb(e) - 'prev_hash' - 'hash' order by e.id)
                          from audit.events e where e.report_id = r.id), '[]'::jsonb),
    'versions', coalesce((select jsonb_agg(to_jsonb(pv) - 'storage_path' order by pv.version_no)
                            from archive.pdf_versions pv where pv.report_id = r.id), '[]'::jsonb),
    'snapshots', coalesce((select jsonb_agg(jsonb_build_object('id', sn.id, 'taken_at', sn.taken_at, 'reason', sn.reason,
                                                               'units_before', sn.units_before, 'units_after', sn.units_after) order by sn.id)
                             from archive.report_snapshots sn where sn.report_id = r.id), '[]'::jsonb))
    into v
    from public.reports r
    left join public.profiles pa on pa.user_id::text = r.device_id
    left join public.profiles pd on pd.user_id = r.deleted_by
   where r.id = p_id;
  return v;
end;
$$;

create or replace function public.archive_get_snapshot(p_snapshot_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not archive.allow('archive_get_snapshot') then return null; end if;
  return (select sn.data from archive.report_snapshots sn where sn.id = p_snapshot_id);
end;
$$;

-- The report as it was when a PDF version was produced, photographs included.
create or replace function public.archive_get_version_data(p_version_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_report text;
  v_data   jsonb;
begin
  if not archive.allow('archive_get_version_data') then return null; end if;
  select d.report_id, d.data into v_report, v_data
    from archive.pdf_versions v join archive.pdf_report_data d on d.sha256 = v.report_data_sha256
   where v.id = p_version_id;
  if v_data is null then return null; end if;
  return archive.join_images(v_report, v_data);
end;
$$;

create or replace function public.archive_restore_report(p_id text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare n integer;
begin
  if not archive.allow('archive_restore_report') then return false; end if;
  perform set_config('app.report_lifecycle', 'on', true);
  update public.reports set deleted_at = null, deleted_by = null
   where id = p_id and deleted_at is not null;
  get diagnostics n = row_count;
  perform set_config('app.report_lifecycle', '', true);
  return n > 0;
end;
$$;

create or replace function public.archive_find_watermark(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_wm text := upper(regexp_replace(coalesce(p_code, ''), '[^0-9A-Za-z]', '', 'g'));
begin
  if not archive.allow('archive_find_watermark') then return '[]'::jsonb; end if;
  if length(v_wm) < 4 then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(to_jsonb(v) - 'storage_path' || jsonb_build_object(
             'place_name', s.summary ->> 'placeName', 'client_name', s.summary ->> 'clientName',
             'report_deleted', r.deleted_at is not null) order by v.produced_at desc)
      from archive.pdf_versions v
      left join public.reports r on r.id = v.report_id
      left join public.report_summaries s on s.id = v.report_id
     where replace(v.watermark_id, '-', '') like v_wm || '%'
        or replace(v.watermark_id, '-', '') like 'SB' || v_wm || '%'), '[]'::jsonb);
end;
$$;

create or replace function public.archive_audit_check()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare r record;
begin
  if not archive.allow('archive_audit_check') then return null; end if;
  select * into r from audit.verify_chain() limit 1;
  return jsonb_build_object('intact', r.bad_event_id is null, 'bad_event_id', r.bad_event_id, 'problem', r.problem,
                            'events', (select count(*) from audit.events));
end;
$$;

revoke execute on function public.archive_list_reports(text, text, text, text, timestamptz, timestamptz, text, boolean, text, text, integer, integer) from public, anon;
revoke execute on function public.archive_get_report(text)       from public, anon;
revoke execute on function public.archive_get_snapshot(bigint)   from public, anon;
revoke execute on function public.archive_get_version_data(uuid) from public, anon;
revoke execute on function public.archive_restore_report(text)   from public, anon;
revoke execute on function public.archive_find_watermark(text)   from public, anon;
revoke execute on function public.archive_audit_check()          from public, anon;
grant  execute on function public.archive_list_reports(text, text, text, text, timestamptz, timestamptz, text, boolean, text, text, integer, integer) to authenticated;
grant  execute on function public.archive_get_report(text)       to authenticated;
grant  execute on function public.archive_get_snapshot(bigint)   to authenticated;
grant  execute on function public.archive_get_version_data(uuid) to authenticated;
grant  execute on function public.archive_restore_report(text)   to authenticated;
grant  execute on function public.archive_find_watermark(text)   to authenticated;
grant  execute on function public.archive_audit_check()          to authenticated;

-- ── 6. Server-only functions for the PDF service ───────────
-- Called by the report-pdf edge function with the service role key,
-- after it has verified the user's JWT. No client can call them.
create or replace function public.pdf_reusable_version(p_report_id text, p_content_sha text, p_actor uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select to_jsonb(v) from archive.pdf_versions v
   where v.report_id = p_report_id and v.content_sha256 = p_content_sha and v.produced_by = p_actor
     and v.storage_path is not null
   order by v.version_no desc limit 1;
$$;

-- Photographs out of the report data and into archive.pdf_images (once per
-- report), and back. Anything that is a long data: URL counts as one.
create or replace function archive.split_images(p_report_id text, j jsonb)
returns jsonb
language plpgsql
volatile
set search_path = ''
as $$
declare
  t   text := jsonb_typeof(j);
  s   text;
  sha text;
begin
  if t = 'object' then
    return coalesce((select jsonb_object_agg(e.key, archive.split_images(p_report_id, e.value)) from jsonb_each(j) e), '{}'::jsonb);
  elsif t = 'array' then
    return coalesce((select jsonb_agg(archive.split_images(p_report_id, e.value) order by e.n)
                       from jsonb_array_elements(j) with ordinality as e(value, n)), '[]'::jsonb);
  elsif t = 'string' then
    s := j #>> '{}';
    if length(s) > 512 and left(s, 5) = 'data:' then
      sha := encode(sha256(convert_to(s, 'UTF8')), 'hex');
      insert into archive.pdf_images (report_id, sha256, data) values (p_report_id, sha, s)
        on conflict do nothing;
      return to_jsonb('sb-image:' || sha);
    end if;
  end if;
  return j;
end;
$$;

create or replace function archive.join_images(p_report_id text, j jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  t text := jsonb_typeof(j);
  s text;
begin
  if t = 'object' then
    return coalesce((select jsonb_object_agg(e.key, archive.join_images(p_report_id, e.value)) from jsonb_each(j) e), '{}'::jsonb);
  elsif t = 'array' then
    return coalesce((select jsonb_agg(archive.join_images(p_report_id, e.value) order by e.n)
                       from jsonb_array_elements(j) with ordinality as e(value, n)), '[]'::jsonb);
  elsif t = 'string' then
    s := j #>> '{}';
    if left(s, 9) = 'sb-image:' then
      return coalesce((select to_jsonb(i.data) from archive.pdf_images i
                        where i.report_id = p_report_id and i.sha256 = substr(s, 10)), j);
    end if;
  end if;
  return j;
end;
$$;

-- Keeps the report data the PDF is being drawn from: the row as it is at
-- p_updated_at, the time the app sent with the PDF. If the report has been
-- saved again since, the PDF was not drawn from it: RP409, nothing kept.
create or replace function public.pdf_capture_report(p_report_id text, p_updated_at bigint)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_data jsonb;
  v_sha  text;
begin
  select r.data into v_data from public.reports r where r.id = p_report_id and r.updated_at = p_updated_at;
  if not found then
    raise exception 'report changed before its data could be kept' using errcode = 'RP409';
  end if;
  v_sha := encode(sha256(convert_to(v_data::text, 'UTF8')), 'hex');
  if not exists (select 1 from archive.pdf_report_data d where d.sha256 = v_sha) then
    insert into archive.pdf_report_data (sha256, report_id, data)
    values (v_sha, p_report_id, archive.split_images(p_report_id, v_data))
    on conflict do nothing;
  end if;
  return v_sha;
end;
$$;

-- Earlier forms (without p_identity_fp, p_data_sha, the light copy's tail) must not linger.
drop function if exists public.pdf_record_version(uuid, text, text, uuid, text, text, text, text, bigint, integer, bigint);
drop function if exists public.pdf_record_version(uuid, text, text, uuid, text, text, text, text, bigint, integer, bigint, text);
drop function if exists public.pdf_record_version(uuid, text, text, uuid, text, text, text, text, bigint, integer, bigint, text, text);
create or replace function public.pdf_record_version(
  p_id                uuid,
  p_report_id         text,
  p_report_type       text,
  p_actor             uuid,
  p_watermark_id      text,
  p_file_sha          text,
  p_content_sha       text,
  p_storage_path      text,
  p_size              bigint,
  p_pages             integer,
  p_report_updated_at bigint,
  p_identity_fp       text,
  p_data_sha          text default null,
  -- Issued from a light copy: no file yet (p_file_sha and p_storage_path
  -- null); what was added after the file, and which file it belongs to.
  p_tail              bytea default null,
  p_original_sha      text default null,
  p_original_size     bigint default null,
  p_marked_at         timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_no      integer;
  v_name    text;
  v_at      timestamptz := clock_timestamp();
  v_deleted timestamptz;
  v_data    jsonb;
begin
  perform pg_advisory_xact_lock(7340012, hashtext(p_report_id));
  -- The report as it is now, held until this transaction ends: no save can
  -- slip in between this check and the lock below.
  select r.deleted_at, r.data into v_deleted, v_data
    from public.reports r where r.id = p_report_id for update;
  if not found then
    raise exception 'report not found' using errcode = 'RP404';
  end if;
  if v_deleted is not null then
    raise exception 'report was deleted while the PDF was being made' using errcode = 'RP409';
  end if;
  -- The PDF shows the identity the service read when it started. If the
  -- name, site, client or a stop address changed since, it is not issued.
  if p_identity_fp is null or md5(archive.identity_of(v_data)::text) is distinct from p_identity_fp then
    raise exception 'report identity changed while the PDF was being made' using errcode = 'RP409';
  end if;

  select coalesce(max(version_no), 0) + 1 into v_no from archive.pdf_versions where report_id = p_report_id;
  select coalesce(nullif(btrim(full_name), ''), email) into v_name from public.profiles where user_id = p_actor;
  -- The report data kept for this PDF must be this report's.
  if p_data_sha is not null and not exists (select 1 from archive.pdf_report_data d
                                             where d.sha256 = p_data_sha and d.report_id = p_report_id) then
    raise exception 'report data for this PDF was not kept' using errcode = 'RP422';
  end if;
  -- Either the file is stored now, or what was marked is kept for its upload.
  if (p_storage_path is null) <> (p_tail is not null)
     or (p_storage_path is null) <> (p_file_sha is null)
     or (p_tail is not null and (p_original_sha is null or p_original_size is null or p_marked_at is null)) then
    raise exception 'a version is stored with its file or issued with its tail' using errcode = 'RP422';
  end if;
  insert into archive.pdf_versions (id, report_id, report_type, version_no, produced_by, produced_by_name, produced_at,
                                    watermark_id, file_sha256, content_sha256, storage_path, size_bytes, page_count,
                                    report_updated_at, report_data_sha256)
  values (p_id, p_report_id, p_report_type, v_no, p_actor, v_name, v_at, p_watermark_id, p_file_sha, p_content_sha,
          p_storage_path, p_size, p_pages, p_report_updated_at, p_data_sha);
  if p_tail is not null then
    insert into archive.pdf_tails (version_id, report_id, original_sha256, original_size, marked_at, tail)
    values (p_id, p_report_id, p_original_sha, p_original_size, p_marked_at, p_tail);
  end if;
  -- The first final PDF locks the report's identity fields for Workers; each
  -- final PDF records what is locked (the stops it showed, among others).
  update public.reports
     set identity_locked_at = coalesce(identity_locked_at, v_at),
         locked_identity    = archive.identity_of(v_data)
   where id = p_report_id;
  perform audit.append(case when v_no = 1 then 'pdf_generated' else 'pdf_regenerated' end,
                       p_report_id, p_report_type,
                       jsonb_build_object('version_no', v_no, 'watermark_id', p_watermark_id,
                                          'file_sha256', p_file_sha, 'pages', p_pages, 'size_bytes', p_size)
                       || case when p_tail is null then '{}'::jsonb else jsonb_build_object('awaiting_upload', true) end,
                       p_id, p_actor);
  return jsonb_build_object('id', p_id, 'version_no', v_no, 'produced_at', v_at);
end;
$$;

-- A version issued from a light copy: what the upload must be checked against.
create or replace function public.pdf_pending_version(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select to_jsonb(v) - 'storage_path'
         || jsonb_build_object('stored', v.storage_path is not null,
                               'original_sha256', t.original_sha256, 'original_size', t.original_size,
                               'marked_at', t.marked_at, 'tail', encode(t.tail, 'base64'))
    from archive.pdf_versions v join archive.pdf_tails t on t.version_id = v.id
   where v.id = p_id;
$$;

-- The file of an issued version has arrived and is in the bucket: record it,
-- once. Only the person who produced it sends it.
create or replace function public.pdf_store_version(
  p_id uuid, p_actor uuid, p_file_sha text, p_storage_path text, p_intact boolean, p_problem text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v archive.pdf_versions%rowtype;
begin
  select * into v from archive.pdf_versions where id = p_id for update;
  if not found then
    raise exception 'no such version' using errcode = 'RP404';
  end if;
  if v.produced_by <> p_actor then
    raise exception 'only the person who produced it sends its file' using errcode = 'RP403';
  end if;
  if v.storage_path is not null then
    if v.file_sha256 = p_file_sha then
      return jsonb_build_object('id', v.id, 'version_no', v.version_no, 'file_sha256', v.file_sha256, 'already', true);
    end if;
    raise exception 'this version already has its file' using errcode = 'RP409';
  end if;
  update archive.pdf_versions
     set file_sha256 = p_file_sha, storage_path = p_storage_path, stored_at = clock_timestamp(), upload_intact = p_intact
   where id = p_id;
  perform audit.append('pdf_stored', v.report_id, v.report_type,
                       jsonb_build_object('version_no', v.version_no, 'watermark_id', v.watermark_id,
                                          'file_sha256', p_file_sha, 'intact', p_intact)
                       || case when p_problem is null then '{}'::jsonb else jsonb_build_object('problem', p_problem) end,
                       p_id, p_actor);
  return jsonb_build_object('id', v.id, 'version_no', v.version_no, 'file_sha256', p_file_sha, 'already', false);
end;
$$;

-- Events the PDF service writes itself. Only these actions.
create or replace function public.pdf_log_event(
  p_action text, p_actor uuid, p_report_id text, p_report_type text, p_details jsonb, p_version uuid default null)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_action not in ('pdf_refused', 'pdf_reissued', 'pdf_upload_refused', 'archive_access_denied', 'archive_pdf_downloaded',
                      'archive_pdf_checked') then
    raise exception 'unknown action %', p_action;
  end if;
  return audit.append(p_action, p_report_id, p_report_type, p_details, p_version, p_actor);
end;
$$;

create or replace function public.pdf_lookup(p_version uuid default null, p_watermark text default null,
                                             p_file_sha text default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(to_jsonb(v) || jsonb_build_object(
           'place_name', s.summary ->> 'placeName', 'client_name', s.summary ->> 'clientName')), '[]'::jsonb)
    from archive.pdf_versions v
    left join public.report_summaries s on s.id = v.report_id
   where (p_version is not null and v.id = p_version)
      or (p_watermark is not null and v.watermark_id = p_watermark)
      or (p_file_sha is not null and v.file_sha256 = p_file_sha);
$$;

create or replace function public.pdf_actor_role(p_actor uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select role from public.profiles where user_id = p_actor;
$$;

revoke execute on function public.pdf_reusable_version(text, text, uuid) from public, anon, authenticated;
revoke execute on function archive.split_images(text, jsonb), archive.join_images(text, jsonb) from public, anon, authenticated, service_role;
revoke execute on function public.pdf_capture_report(text, bigint) from public, anon, authenticated;
revoke execute on function public.pdf_record_version(uuid, text, text, uuid, text, text, text, text, bigint, integer, bigint, text, text, bytea, text, bigint, timestamptz) from public, anon, authenticated;
revoke execute on function public.pdf_pending_version(uuid) from public, anon, authenticated;
revoke execute on function public.pdf_store_version(uuid, uuid, text, text, boolean, text) from public, anon, authenticated;
revoke execute on function public.pdf_log_event(text, uuid, text, text, jsonb, uuid) from public, anon, authenticated;
revoke execute on function public.pdf_lookup(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.pdf_actor_role(uuid) from public, anon, authenticated;
grant  execute on function public.pdf_reusable_version(text, text, uuid) to service_role;
grant  execute on function public.pdf_capture_report(text, bigint) to service_role;
grant  execute on function public.pdf_record_version(uuid, text, text, uuid, text, text, text, text, bigint, integer, bigint, text, text, bytea, text, bigint, timestamptz) to service_role;
grant  execute on function public.pdf_pending_version(uuid) to service_role;
grant  execute on function public.pdf_store_version(uuid, uuid, text, text, boolean, text) to service_role;
grant  execute on function public.pdf_log_event(text, uuid, text, text, jsonb, uuid) to service_role;
grant  execute on function public.pdf_lookup(uuid, text, text) to service_role;
grant  execute on function public.pdf_actor_role(uuid) to service_role;

-- ── 7. Private storage for the original PDFs ───────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('report-pdfs', 'report-pdfs', false, 104857600, array['application/pdf'])
on conflict (id) do update set public = false, file_size_limit = 104857600, allowed_mime_types = array['application/pdf'];

-- No app user reaches this bucket, whatever other policy is added later.
drop policy if exists "report-pdfs: no client access" on storage.objects;
create policy "report-pdfs: no client access" on storage.objects
  as restrictive for all to anon, authenticated
  using (bucket_id <> 'report-pdfs') with check (bucket_id <> 'report-pdfs');

-- A stored original is never overwritten or removed, by anybody.
create or replace function archive.protect_pdf_object()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and old.bucket_id = 'report-pdfs' then
    if current_setting('app.authorized_purge', true) = 'on' then return old; end if;
    raise exception 'report-pdfs: originals cannot be deleted' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and old.bucket_id = 'report-pdfs' then
    if new.bucket_id is distinct from old.bucket_id or new.name is distinct from old.name
       or (old.metadata is not null and new.version is distinct from old.version) then
      raise exception 'report-pdfs: originals cannot be overwritten or moved' using errcode = '42501';
    end if;
  end if;
  return coalesce(new, old);
end;
$$;
drop trigger if exists protect_report_pdfs on storage.objects;
create trigger protect_report_pdfs before update or delete on storage.objects
  for each row execute function archive.protect_pdf_object();

-- ── 8. Authorized removal (retention policy), SQL editor only ──
-- Never called by the app. Removes one report and its archive rows for
-- good, and writes that it did. The PDF files themselves must then be
-- removed from the bucket with the flag set in the same session.
create or replace function archive.purge_report(p_id text, p_reason text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if auth.role() is not null then
    raise exception 'purge_report runs from the SQL editor only';
  end if;
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'a reason is required';
  end if;
  perform audit.append('report_purge_authorized', p_id, null, jsonb_build_object('reason', p_reason, 'by', current_user));
  perform set_config('app.authorized_purge', 'on', true);
  delete from archive.pdf_versions where report_id = p_id;
  delete from archive.pdf_tails where report_id = p_id;
  delete from archive.report_snapshots where report_id = p_id;
  delete from archive.pdf_report_data where report_id = p_id;
  delete from archive.pdf_images where report_id = p_id;
  delete from public.reports where id = p_id;
end;
$$;
revoke execute on function archive.purge_report(text, text) from public, anon, authenticated, service_role;

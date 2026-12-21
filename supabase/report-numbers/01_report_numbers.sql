-- ============================================================
-- Report numbers: SH-2026-00001.
--
-- One permanent number for every report of Shemer Safety, given
-- when its first final PDF is produced. Every type is numbered,
-- those added later included; only the institutional types are not
-- (the app's "institutional" category, see institutional_types()).
--
-- Runs after supabase/report-protection/01_report_protection.sql
-- and replaces nothing in it, so either file may be run again.
-- Applying it to the live project needs the owner's explicit
-- approval, a backup first, and 02_report_numbers_ROLLBACK.sql at
-- hand. Safe to re-run.
--
-- How a number is given:
--  1. The number is printed on the pages, and the pages are drawn on
--     the phone, so it must be known before they are. The PDF service
--     RESERVES one (pdf_reserve_number) after the same checks a
--     production makes. A reserved number is shown nowhere.
--  2. When the finished PDF is recorded, the number becomes the
--     report's own (ISSUED) in the same transaction as the version.
--     A PDF of a numbered type is not recorded without its number.
--  3. A production that fails leaves the reservation in place: the
--     next attempt gets the same number. Only a reservation left over
--     from an earlier year is set aside (VOID) - a report is numbered
--     by the year it was produced in. A void number is never reused.
--
-- What keeps numbers unique: one counter row per year, moved under
-- its own row lock; the primary key; and one live number per report.
-- What keeps them permanent: no update or delete path exists for
-- anybody, the service role included. The number a report shows is
-- always read from the registry here, never from what the app sends.
-- ============================================================

create schema if not exists numbering;
revoke all on schema numbering from public, anon, authenticated, service_role;
create schema if not exists extensions;
create extension if not exists pg_trgm with schema extensions;

-- ── 1. The rules ───────────────────────────────────────────
create or replace function numbering.company()
returns text language sql immutable set search_path = ''
as $$ select 'SH'::text $$;

-- The app keeps the same list (NOT_NUMBERED_TYPES in
-- supabase/functions/_shared/report-rules.ts); a unit test checks both
-- against the app's report categories.
create or replace function numbering.institutional_types()
returns text[] language sql immutable set search_path = ''
as $$ select array['education_safety', 'welfare_inspection']::text[] $$;

-- A report with no type is an accessibility survey, as in the app.
create or replace function numbering.applies(p_type text)
returns boolean language sql immutable set search_path = ''
as $$ select coalesce(nullif(p_type, ''), 'accessibility') <> all (numbering.institutional_types()) $$;

-- The year turns at midnight in Israel, not in London.
create or replace function numbering.israel_year(p_at timestamptz)
returns integer language sql stable set search_path = ''
as $$ select extract(year from p_at at time zone 'Asia/Jerusalem')::integer $$;

-- At least five digits; the hundred-thousandth report of a year has six.
create or replace function numbering.format_no(p_company text, p_year integer, p_seq integer)
returns text language sql immutable set search_path = ''
as $$ select p_company || '-' || p_year::text || '-' || lpad(p_seq::text, greatest(5, length(p_seq::text)), '0') $$;

-- ── 2. The registry ────────────────────────────────────────
create table if not exists numbering.counters (
  company text    not null,
  year    integer not null check (year between 2000 and 9999),
  last_no integer not null check (last_no > 0),
  primary key (company, year)
);

-- No reference to public.reports on purpose: if a report is ever removed
-- for good (archive.purge_report), its number stays taken.
create table if not exists numbering.report_numbers (
  company        text        not null,
  year           integer     not null,
  seq            integer     not null check (seq > 0),
  report_no      text        not null generated always as (numbering.format_no(company, year, seq)) stored,
  report_id      text        not null,
  status         text        not null check (status in ('reserved', 'issued', 'void')),
  source         text        not null check (source in ('production', 'backfill')),
  allocated_at   timestamptz not null,
  allocated_by   uuid,
  -- When the report first became a final PDF (for a historical report: the original date).
  issued_at      timestamptz,
  pdf_version_id uuid,
  voided_at      timestamptz,
  void_reason    text,
  primary key (company, year, seq),
  unique (report_no),
  check ((status = 'issued') = (issued_at is not null)),
  check ((status = 'void') = (voided_at is not null))
);
-- One live number per report, whatever happens at the same moment.
create unique index if not exists report_numbers_one_per_report
  on numbering.report_numbers (report_id) where status <> 'void';
create index if not exists report_numbers_report_idx on numbering.report_numbers (report_id);

-- Which historical reports are to be numbered, and by which date, where the
-- system itself cannot know (see section 7). Written by hand after review.
create table if not exists numbering.backfill_decisions (
  report_id  text        primary key,
  decision   text        not null check (decision in ('number', 'skip')),
  final_at   timestamptz,
  note       text,
  decided_at timestamptz not null default clock_timestamp(),
  check (decision = 'skip' or final_at is not null)
);

-- Permanent: a reservation is issued or set aside, once; nothing else of a
-- number ever changes, and none is ever removed.
create or replace function numbering.numbers_guard()
returns trigger language plpgsql set search_path = ''
as $$
declare
  -- report_no is worked out from company, year and seq after this trigger
  -- (it is still empty here); those three are compared.
  v_state constant text[] := array['status', 'issued_at', 'pdf_version_id', 'voided_at', 'void_reason', 'report_no'];
begin
  if tg_op = 'UPDATE' and old.status = 'reserved' and new.status in ('issued', 'void')
     and (to_jsonb(new) - v_state) = (to_jsonb(old) - v_state) then
    return new;
  end if;
  raise exception 'report numbers are permanent: % is not allowed', tg_op using errcode = '42501';
end;
$$;
create or replace function numbering.counters_guard()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.company = old.company and new.year = old.year and new.last_no > old.last_no then
    return new;
  end if;
  raise exception 'a number counter only moves forward: % is not allowed', tg_op using errcode = '42501';
end;
$$;
create or replace function numbering.forbid_truncate()
returns trigger language plpgsql set search_path = ''
as $$
begin
  raise exception 'report numbers are permanent: % is not allowed', tg_op using errcode = '42501';
end;
$$;
drop trigger if exists report_numbers_guard on numbering.report_numbers;
create trigger report_numbers_guard before update or delete on numbering.report_numbers
  for each row execute function numbering.numbers_guard();
drop trigger if exists report_numbers_no_truncate on numbering.report_numbers;
create trigger report_numbers_no_truncate before truncate on numbering.report_numbers
  for each statement execute function numbering.forbid_truncate();
drop trigger if exists counters_guard on numbering.counters;
create trigger counters_guard before update or delete on numbering.counters
  for each row execute function numbering.counters_guard();
drop trigger if exists counters_no_truncate on numbering.counters;
create trigger counters_no_truncate before truncate on numbering.counters
  for each statement execute function numbering.forbid_truncate();

-- ── 3. Giving a number ─────────────────────────────────────
-- The next number of a year. The counter row stays locked until the
-- transaction ends, so two productions at one moment wait for each other
-- and never read the same value; one that is rolled back took nothing.
create or replace function numbering.next_seq(p_year integer)
returns integer language plpgsql set search_path = ''
as $$
declare v_seq integer;
begin
  insert into numbering.counters as c (company, year, last_no)
  values (numbering.company(), p_year, 1)
  on conflict (company, year) do update set last_no = c.last_no + 1
  returning c.last_no into v_seq;
  return v_seq;
end;
$$;

-- The number a report is about to be printed with: its own if it has one,
-- the one already reserved for it, or a new one. Null: a type that is not
-- numbered. p_at is the moment of production (a parameter so that the turn
-- of the year can be tested; the service never sends it).
create or replace function numbering.reserve(p_report_id text, p_actor uuid, p_at timestamptz)
returns text language plpgsql set search_path = ''
as $$
declare
  v_type    text;
  v_deleted timestamptz;
  v_year    integer := numbering.israel_year(p_at);
  v_seq     integer;
  n         numbering.report_numbers%rowtype;
  v_no      text;
begin
  -- The report's row, held to the end: a double tap, or the same report
  -- open on two devices, waits here and then finds the first one's number.
  select r.data ->> 'surveyType', r.deleted_at into v_type, v_deleted
    from public.reports r where r.id = p_report_id for update;
  if not found then
    raise exception 'report not found' using errcode = 'RP404';
  end if;
  if v_deleted is not null then
    raise exception 'report was deleted' using errcode = 'RP409';
  end if;

  select * into n from numbering.report_numbers where report_id = p_report_id and status <> 'void';
  if found and n.status = 'issued' then
    return n.report_no;
  end if;
  if not numbering.applies(v_type) then
    return null;
  end if;
  if found then
    if n.year = v_year then
      return n.report_no;
    end if;
    update numbering.report_numbers
       set status = 'void', voided_at = p_at, void_reason = 'reserved in an earlier year, never produced'
     where company = n.company and year = n.year and seq = n.seq;
    perform audit.append('number_voided', p_report_id, v_type,
                         jsonb_build_object('report_no', n.report_no, 'reason', 'earlier_year'), null, p_actor);
  end if;

  v_seq := numbering.next_seq(v_year);
  insert into numbering.report_numbers (company, year, seq, report_id, status, source, allocated_at, allocated_by)
  values (numbering.company(), v_year, v_seq, p_report_id, 'reserved', 'production', p_at, p_actor)
  returning report_no into v_no;
  perform audit.append('number_reserved', p_report_id, v_type, jsonb_build_object('report_no', v_no), null, p_actor);
  return v_no;
end;
$$;

create or replace function public.pdf_reserve_number(p_report_id text, p_actor uuid)
returns text language sql security definer set search_path = ''
as $$ select numbering.reserve(p_report_id, p_actor, clock_timestamp()) $$;

-- ── 4. A final PDF carries its number ──────────────────────
-- The number printed in that very file. Empty for a file made before
-- reports were numbered: a historical file is never changed.
alter table archive.pdf_versions add column if not exists report_no text;

-- Records a version together with its number; everything else is
-- pdf_record_version, unchanged.
create or replace function public.pdf_record_numbered(
  p_report_no         text,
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
  p_tail              bytea default null,
  p_original_sha      text default null,
  p_original_size     bigint default null,
  p_marked_at         timestamptz default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v jsonb;
begin
  perform set_config('app.report_no', coalesce(p_report_no, ''), true);
  v := public.pdf_record_version(
    p_id => p_id, p_report_id => p_report_id, p_report_type => p_report_type, p_actor => p_actor,
    p_watermark_id => p_watermark_id, p_file_sha => p_file_sha, p_content_sha => p_content_sha,
    p_storage_path => p_storage_path, p_size => p_size, p_pages => p_pages,
    p_report_updated_at => p_report_updated_at, p_identity_fp => p_identity_fp, p_data_sha => p_data_sha,
    p_tail => p_tail, p_original_sha => p_original_sha, p_original_size => p_original_size,
    p_marked_at => p_marked_at);
  perform set_config('app.report_no', '', true);
  return v || jsonb_build_object('report_no', p_report_no);
end;
$$;

-- Whatever records a version passes here: a numbered type must bring the
-- number that belongs to this report, and it becomes the report's own.
create or replace function numbering.version_number()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_no text := nullif(current_setting('app.report_no', true), '');
  n    numbering.report_numbers%rowtype;
begin
  if v_no is null then
    if numbering.applies(new.report_type) then
      raise exception 'a final PDF of this type needs its report number' using errcode = 'RP422';
    end if;
    new.report_no := null;
    return new;
  end if;
  select * into n from numbering.report_numbers
   where report_no = v_no and report_id = new.report_id and status <> 'void' for update;
  if not found then
    raise exception 'the number printed in this PDF is not the report''s' using errcode = 'RP409';
  end if;
  new.report_no := n.report_no;
  if n.status = 'reserved' then
    update numbering.report_numbers
       set status = 'issued', issued_at = new.produced_at, pdf_version_id = new.id
     where company = n.company and year = n.year and seq = n.seq;
    perform audit.append('number_assigned', new.report_id, new.report_type,
                         jsonb_build_object('report_no', n.report_no), new.id, new.produced_by);
  end if;
  return new;
end;
$$;
drop trigger if exists pdf_versions_number_trg on archive.pdf_versions;
create trigger pdf_versions_number_trg before insert on archive.pdf_versions
  for each row execute function numbering.version_number();

-- ── 5. The number on the report and in the lists ───────────
alter table public.reports add column if not exists report_no   text;
alter table public.reports add column if not exists search_text text;

-- What a report is found by, in one line.
create or replace function numbering.search_text(d jsonb)
returns text language sql immutable set search_path = ''
as $$
  select nullif(concat_ws(' · ',
    nullif(btrim(d ->> 'placeName'), ''), nullif(btrim(d ->> 'form8BusinessName'), ''),
    nullif(btrim(d ->> 'form8EventName'), ''), nullif(btrim(d ->> 'form8LocalAuthority'), ''),
    nullif(btrim(d ->> 'clientName'), ''), nullif(btrim(d ->> 'form8BusinessOwnerName'), ''),
    nullif(btrim(d ->> 'address'), ''), nullif(btrim(d ->> 'city'), ''),
    nullif(btrim(d ->> 'form8BusinessAddress'), ''), nullif(btrim(d ->> 'form8EventAddress'), '')), '');
$$;

-- The number shown is always the registry's, whoever writes the row and
-- whatever they send. An app that tries to set another is written down.
create or replace function numbering.reports_number()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_no text;
begin
  select n.report_no into v_no from numbering.report_numbers n
   where n.report_id = new.id and n.status = 'issued';
  if coalesce(auth.role(), '') in ('authenticated', 'anon') and new.report_no is not null
     and new.report_no is distinct from v_no then
    perform audit.append('tamper_attempt', new.id, coalesce(new.data ->> 'surveyType', 'accessibility'),
      jsonb_build_object('operation', tg_op, 'blocked', jsonb_build_array(
        jsonb_build_object('field', 'report_no', 'kept', v_no, 'attempted', left(new.report_no, 60)))));
  end if;
  new.report_no := v_no;
  if new.data ? 'reportNo' then new.data := new.data - 'reportNo'; end if;
  new.search_text := numbering.search_text(new.data);
  return new;
end;
$$;
drop trigger if exists reports_number_trg on public.reports;
create trigger reports_number_trg before insert or update on public.reports
  for each row execute function numbering.reports_number();

alter table public.report_summaries add column if not exists report_no   text;
alter table public.report_summaries add column if not exists report_year integer;
alter table public.report_summaries add column if not exists report_seq  integer;
alter table public.report_summaries add column if not exists search_text text;

create or replace function numbering.summaries_number()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  new.report_no := null; new.report_year := null; new.report_seq := null;
  select n.report_no, n.year, n.seq into new.report_no, new.report_year, new.report_seq
    from numbering.report_numbers n where n.report_id = new.id and n.status = 'issued';
  select r.search_text into new.search_text from public.reports r where r.id = new.id;
  new.summary := (new.summary - 'reportNo')
                 || case when new.report_no is null then '{}'::jsonb
                         else jsonb_build_object('reportNo', new.report_no) end;
  return new;
end;
$$;
drop trigger if exists report_summaries_number_trg on public.report_summaries;
create trigger report_summaries_number_trg before insert or update on public.report_summaries
  for each row execute function numbering.summaries_number();

create index if not exists report_summaries_seq_idx  on public.report_summaries (report_seq, report_year);
create index if not exists report_summaries_no_idx   on public.report_summaries (report_no text_pattern_ops);
create index if not exists report_summaries_text_idx on public.report_summaries
  using gin (search_text extensions.gin_trgm_ops);

-- Reports written before this file: their search line, and after a rollback
-- the number they already had (the trigger fills both; their own dates and
-- content are untouched). Only rows that lack them, so a re-run does nothing.
update public.reports r set search_text = null
 where (r.search_text is null and numbering.search_text(r.data) is not null)
    or r.report_no is distinct from (select n.report_no from numbering.report_numbers n
                                      where n.report_id = r.id and n.status = 'issued');

-- ── 6. Finding a report ────────────────────────────────────
-- A number as people write it: SH-2026-00042, sh2026 42, 2026-42, 00042, 42.
-- (null, null) when the text is not a number.
create or replace function numbering.parse(p_text text, out year integer, out seq integer)
language plpgsql immutable set search_path = ''
as $$
declare
  s text;
  c text;
  m text[];
begin
  -- Marks of direction that come along when copying Hebrew text; dashes of every kind.
  s := regexp_replace(upper(coalesce(p_text, '')), '[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]', '', 'g');
  s := btrim(regexp_replace(s, '[\s\-_/.\u05BE\u2010-\u2015\u2212]+', '-', 'g'), '-');
  m := regexp_match(s, '^(?:SH-?)?(20\d\d)-(\d{1,9})$');
  if m is null then m := regexp_match(s, '^(?:SH-?)?(20\d\d)(\d{5,9})$'); end if;
  if m is null then
    c := replace(s, '-', '');
    m := regexp_match(c, '^SH(20\d\d)(\d{5,9})$');
    if m is null and c ~ '^(SH)?\d{1,9}$' then
      seq := nullif(regexp_replace(c, '\D', '', 'g')::integer, 0);
      return;
    end if;
  end if;
  if m is not null and m[2]::integer > 0 then
    year := m[1]::integer;
    seq := m[2]::integer;
  end if;
end;
$$;

-- Every report the caller may see, found on the server: by number first,
-- then by name, client or address. The condition is the one row security
-- sets on report_summaries (the owner: all; anyone else, an admin
-- included: their own; never a deleted one), written out so that it is
-- worked out once and not again for every row; a test compares the two.
create or replace function public.search_reports(p_query text, p_limit integer default 50)
returns table (id text, device_id text, summary jsonb, matched text)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_uid   text := auth.uid()::text;
  v_all   boolean;
  v_limit integer := greatest(1, least(coalesce(p_limit, 50), 200));
  v_year  integer;
  v_seq   integer;
  v_text  text := btrim(regexp_replace(coalesce(p_query, ''), '\s+', ' ', 'g'));
  v_like  text;
  v_no    text;
  v_found integer := 0;
begin
  if v_uid is null or v_text = '' or length(v_text) > 200 then return; end if;
  v_all := coalesce((select p.role = 'owner' from public.profiles p where p.user_id = auth.uid()), false);

  select p.year, p.seq into v_year, v_seq from numbering.parse(v_text) p;
  if v_seq is not null then
    return query
      select s.id, s.device_id, s.summary, 'number'::text
        from public.report_summaries s
       where s.report_seq = v_seq and (v_year is null or s.report_year = v_year)
         and s.deleted_at is null and (v_all or s.device_id = v_uid)
       order by s.report_year desc
       limit v_limit;
    get diagnostics v_found = row_count;
  end if;
  if v_found >= v_limit or length(v_text) < 2 then return; end if;

  -- The beginning of a number while it is still being typed: SH-2026-0…
  if upper(v_text) ~ '^SH[- ]?\d' then
    v_no := regexp_replace(regexp_replace(upper(v_text), '[^A-Z0-9]', '', 'g'), '^SH(\d{1,4})(\d*)$', 'SH-\1-\2');
    v_no := regexp_replace(v_no, '-$', '') || '%';
  end if;
  v_like := '%' || replace(replace(replace(v_text, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  return query
    select s.id, s.device_id, s.summary, 'text'::text
      from public.report_summaries s
     where (s.search_text ilike v_like or (v_no is not null and s.report_no like v_no))
       and s.deleted_at is null and (v_all or s.device_id = v_uid)
       and not (v_seq is not null and s.report_seq is not distinct from v_seq
                and (v_year is null or s.report_year = v_year))
     order by s.updated_at desc
     limit v_limit - v_found;
end;
$$;

-- The owner's archive list with each report's number, and the same list
-- narrowed to a number. The list itself, and the check that only the owner
-- gets it, are archive_list_reports, unchanged.
create or replace function public.archive_list_numbered(
  p_number     text        default null,
  p_author     text        default null,
  p_client     text        default null,
  p_address    text        default null,
  p_type       text        default null,
  p_from       timestamptz default null,
  p_to         timestamptz default null,
  p_status     text        default 'all',
  p_has_pdf    boolean     default null,
  p_report_id  text        default null,
  p_watermark  text        default null,
  p_limit      integer     default 200,
  p_offset     integer     default 0)
returns table (
  id text, author_id text, author_name text, survey_type text, place_name text, client_name text, address text,
  survey_date text, created_at timestamptz, updated_at timestamptz, last_pdf_at timestamptz, deleted_at timestamptz,
  deleted_by_name text, pdf_count integer, status text, total_count bigint, report_no text)
language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_year integer;
  v_seq  integer;
begin
  if nullif(btrim(coalesce(p_number, '')), '') is null then
    return query
      select l.*, n.report_no
        from public.archive_list_reports(p_author, p_client, p_address, p_type, p_from, p_to, p_status, p_has_pdf,
                                         p_report_id, p_watermark, p_limit, p_offset) l
        left join numbering.report_numbers n on n.report_id = l.id and n.status = 'issued';
    return;
  end if;
  if not archive.allow('archive_list_numbered') then return; end if;
  select p.year, p.seq into v_year, v_seq from numbering.parse(p_number) p;
  return query
    select l.id, l.author_id, l.author_name, l.survey_type, l.place_name, l.client_name, l.address, l.survey_date,
           l.created_at, l.updated_at, l.last_pdf_at, l.deleted_at, l.deleted_by_name, l.pdf_count, l.status,
           count(*) over (), n.report_no
      from numbering.report_numbers n
      cross join lateral public.archive_list_reports(p_author, p_client, p_address, p_type, p_from, p_to, p_status,
                                                     p_has_pdf, n.report_id, p_watermark, 1, 0) l
     where v_seq is not null and n.seq = v_seq and (v_year is null or n.year = v_year) and n.status = 'issued'
       and (nullif(btrim(coalesce(p_report_id, '')), '') is null or n.report_id ilike p_report_id || '%')
     order by n.year desc
     limit greatest(1, least(coalesce(p_limit, 200), 1000)) offset greatest(0, coalesce(p_offset, 0));
end;
$$;

-- ── 7. Reports finished before there were numbers ──────────
-- SQL editor only. Look first, then run:
--   select * from numbering.backfill_plan();            -- changes nothing
--   select * from numbering.backfill_apply('approved by … on …');
--
-- A report is numbered by the date of its first final PDF, oldest first.
-- That date is certain only where the archive holds the PDF. Anything else
-- is listed as needing review and gets no number until a decision for it
-- is written in numbering.backfill_decisions.
create or replace function numbering.backfill_plan()
returns table (
  outcome text, proposed_no text, final_at timestamptz, basis text, review_reason text,
  report_id text, survey_type text, place_name text, client_name text, author_name text,
  created_at timestamptz, updated_at timestamptz, deleted_at timestamptz, final_pdfs integer)
language sql stable set search_path = ''
as $$
  with r as (
    select r.id, r.device_id, coalesce(nullif(s.summary ->> 'surveyType', ''), 'accessibility') as type,
           s.summary ->> 'placeName' as place, s.summary ->> 'clientName' as client,
           to_timestamp(r.created_at / 1000.0) as created, to_timestamp(r.updated_at / 1000.0) as updated,
           r.deleted_at, p.user_id is not null as known_author,
           coalesce(nullif(btrim(p.full_name), ''), p.email, r.device_id) as author,
           v.n as pdfs, v.first_at, d.decision, d.final_at as decided_at
      from public.reports r
      left join public.report_summaries s on s.id = r.id
      left join public.profiles p on p.user_id::text = r.device_id
      left join lateral (select count(*)::integer n, min(v.produced_at) first_at
                           from archive.pdf_versions v where v.report_id = r.id) v on true
      left join numbering.backfill_decisions d on d.report_id = r.id
     where not exists (select 1 from numbering.report_numbers n where n.report_id = r.id and n.status <> 'void')
  ), judged as (
    select r.*,
           case when not numbering.applies(r.type) then 'institutional'
                when r.decision = 'skip' then 'skip'
                when r.decision = 'number' then 'number'
                when r.first_at is not null and r.known_author then 'number'
                else 'review' end as outcome,
           case when r.decision = 'number' then r.decided_at else r.first_at end as at,
           case when r.decision is not null then 'decision' when r.first_at is not null then 'archive' end as basis,
           case when r.decision is not null or not numbering.applies(r.type) then null
                when r.first_at is null then 'no final PDF on record'
                when not r.known_author then 'the author''s account does not exist' end as why
      from r
  ), placed as (
    select j.*, case when j.outcome = 'number' then numbering.israel_year(j.at) end as yr from judged j
  )
  select x.outcome,
         case when x.outcome = 'number' then numbering.format_no(numbering.company(), x.yr,
           (coalesce(c.last_no, 0) + row_number() over (partition by x.outcome, x.yr order by x.at, x.created, x.id))::integer) end,
         x.at, x.basis, x.why, x.id, x.type, x.place, x.client, x.author, x.created, x.updated, x.deleted_at, x.pdfs
    from placed x
    left join numbering.counters c on c.company = numbering.company() and c.year = x.yr
   order by array_position(array['number', 'review', 'skip', 'institutional'], x.outcome), x.at, x.created, x.id;
$$;

-- Gives the numbers the plan shows. Run again it finds nothing left to
-- number. If a year already has numbers, older reports would come out of
-- order after them: it stops, unless told that this is understood.
create or replace function numbering.backfill_apply(p_reason text, p_after_start boolean default false)
returns table (report_no text, report_id text, final_at timestamptz)
language plpgsql set search_path = ''
as $$
#variable_conflict use_column
declare
  x      record;
  v_years integer[];
  v_seq  integer;
  v_no   text;
begin
  if auth.role() is not null then
    raise exception 'backfill_apply runs from the SQL editor only' using errcode = '42501';
  end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'a reason is required'; end if;
  -- Nothing is saved or produced while the numbers are given: a moment's wait.
  lock table public.reports in share row exclusive mode;
  if exists (select 1 from numbering.backfill_plan() p where p.outcome = 'number' and p.final_at > clock_timestamp()) then
    raise exception 'a decision holds a date in the future';
  end if;
  select array_agg(distinct numbering.israel_year(p.final_at)) into v_years
    from numbering.backfill_plan() p where p.outcome = 'number';
  if not p_after_start and exists (select 1 from numbering.counters c
                                    where c.company = numbering.company() and c.year = any (v_years)) then
    raise exception 'numbers of this year were already given; older reports would follow them out of order';
  end if;
  for x in select * from numbering.backfill_plan() p where p.outcome = 'number' order by p.proposed_no loop
    v_seq := numbering.next_seq(numbering.israel_year(x.final_at));
    insert into numbering.report_numbers (company, year, seq, report_id, status, source, allocated_at, issued_at)
    values (numbering.company(), numbering.israel_year(x.final_at), v_seq, x.report_id, 'issued', 'backfill',
            clock_timestamp(), x.final_at)
    returning report_numbers.report_no into v_no;
    if v_no <> x.proposed_no then raise exception 'plan and allocation differ: % and %', x.proposed_no, v_no; end if;
    perform audit.append('number_backfilled', x.report_id, x.survey_type,
                         jsonb_build_object('report_no', v_no, 'final_at', x.final_at, 'basis', x.basis, 'reason', p_reason));
    -- Shown on the report and in the lists (the trigger reads the registry).
    -- Its content, its dates and its final PDFs stay exactly as they were.
    update public.reports set report_no = v_no where id = x.report_id;
    report_no := v_no; report_id := x.report_id; final_at := x.final_at;
    return next;
  end loop;
end;
$$;

-- ── 8. Who may call what ───────────────────────────────────
revoke all on all tables    in schema numbering from public, anon, authenticated, service_role;
revoke all on all functions in schema numbering from public, anon, authenticated, service_role;
revoke execute on function public.pdf_reserve_number(text, uuid) from public, anon, authenticated;
revoke execute on function public.pdf_record_numbered(text, uuid, text, text, uuid, text, text, text, text, bigint, integer, bigint, text, text, bytea, text, bigint, timestamptz) from public, anon, authenticated;
revoke execute on function public.search_reports(text, integer) from public, anon;
revoke execute on function public.archive_list_numbered(text, text, text, text, text, timestamptz, timestamptz, text, boolean, text, text, integer, integer) from public, anon;
grant  execute on function public.pdf_reserve_number(text, uuid) to service_role;
grant  execute on function public.pdf_record_numbered(text, uuid, text, text, uuid, text, text, text, text, bigint, integer, bigint, text, text, bytea, text, bigint, timestamptz) to service_role;
grant  execute on function public.search_reports(text, integer) to authenticated;
grant  execute on function public.archive_list_numbered(text, text, text, text, text, timestamptz, timestamptz, text, boolean, text, text, integer, integer) to authenticated;

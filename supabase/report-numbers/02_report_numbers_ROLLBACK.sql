-- ============================================================
-- ROLLBACK of 01_report_numbers.sql
--
-- Stops numbering and puts every function and list back to what it
-- was, WITHOUT losing a number that was given: the registry
-- (numbering.report_numbers and its counters) and the number recorded
-- with each final PDF stay, read-only, so that running 01 again later
-- goes on from where it stopped and never gives a number twice.
--
-- Order: 1) deploy the previous app and the previous report-pdf
-- function (the numbered one calls functions this removes),
-- 2) run this script. Safe to re-run.
-- ============================================================

begin;

drop trigger if exists pdf_versions_number_trg     on archive.pdf_versions;
drop trigger if exists reports_number_trg          on public.reports;
drop trigger if exists report_summaries_number_trg on public.report_summaries;

drop function if exists public.pdf_reserve_number(text, uuid);
drop function if exists public.pdf_record_numbered(text, uuid, text, text, uuid, text, text, text, text, bigint, integer, bigint, text, text, bytea, text, bigint, timestamptz);
drop function if exists public.search_reports(text, integer);
drop function if exists public.archive_list_numbered(text, text, text, text, text, timestamptz, timestamptz, text, boolean, text, text, integer, integer);

drop index if exists public.report_summaries_seq_idx;
drop index if exists public.report_summaries_no_idx;
drop index if exists public.report_summaries_text_idx;
update public.report_summaries set summary = summary - 'reportNo' where summary ? 'reportNo';
alter table public.report_summaries drop column if exists report_no, drop column if exists report_year,
                                    drop column if exists report_seq, drop column if exists search_text;
alter table public.reports drop column if exists report_no, drop column if exists search_text;

-- Kept on purpose: schema numbering (registry, counters, their guards) and
-- archive.pdf_versions.report_no.

commit;

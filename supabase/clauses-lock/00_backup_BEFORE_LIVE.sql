-- Run on the live project BEFORE 01_clauses_owner_lock.sql, with the
-- owner's approval. Read-only towards public.reports: it copies, into a
-- schema of its own, the clause fields of every general-safety and risk
-- report as they stand, so that what each report said can be proved and
-- put back. (The migration itself changes no existing row; this is the
-- belt to its braces. A full database backup is Supabase's own.)
create schema if not exists backup_20261213;

create table if not exists backup_20261213.report_clauses as
select r.id,
       r.device_id,
       r.updated_at,
       r.data ->> 'surveyType'            as survey_type,
       r.data ?  'safetyClauses'          as had_safety_clauses,
       r.data -> 'safetyClauses'          as safety_clauses,
       r.data -> 'selectedClauses'        as selected_clauses,
       r.data ?  'riskDisclaimers'        as had_risk_disclaimers,
       r.data -> 'riskDisclaimers'        as risk_disclaimers,
       r.data -> 'riskFencingNote'        as risk_fencing_note,
       r.data -> 'riskFencingNoteEnabled' as risk_fencing_note_enabled,
       now()                              as backed_up_at
  from public.reports r
 where r.data ->> 'surveyType' in ('general_safety', 'risk_survey');

revoke all on schema backup_20261213 from anon, authenticated;
revoke all on all tables in schema backup_20261213 from anon, authenticated;

-- After the migration, this must return zero rows (nothing changed):
-- select b.id from backup_20261213.report_clauses b join public.reports r on r.id = b.id
--  where (r.data -> 'safetyClauses')   is distinct from b.safety_clauses
--     or (r.data -> 'selectedClauses') is distinct from b.selected_clauses
--     or (r.data -> 'riskDisclaimers') is distinct from b.risk_disclaimers;

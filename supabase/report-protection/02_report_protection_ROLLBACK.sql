-- ============================================================
-- ROLLBACK of 01_report_protection.sql
--
-- Puts public.reports back to how it behaved before the protection
-- layer, WITHOUT destroying anything the layer has kept: the activity
-- log (audit.events), the PDF versions and snapshots (archive.*) and
-- the stored original PDFs (bucket report-pdfs) all stay, read-only,
-- reachable from the SQL editor. Deleting them is a separate, explicit
-- decision (section 6, commented out).
--
-- Run it only together with returning the app to its previous version
-- (the current app calls the report-pdf edge function and the archive
-- functions this script removes; it would refuse to issue PDFs).
-- Order: 1) deploy the previous app, 2) run this script,
--        3) delete the edge function report-pdf.
--
-- Note: reports soft-deleted while the layer was on are still marked
-- deleted_at. With the old policies they become visible again to their
-- authors. Section 5 lists them before you decide what to do with them.
-- Safe to re-run.
-- ============================================================

begin;

-- ── 1. Triggers on reports and on storage ──────────────────
drop trigger if exists reports_guard_trg       on public.reports;
drop trigger if exists reports_soft_delete_trg on public.reports;
drop trigger if exists reports_audit_trg       on public.reports;
drop trigger if exists protect_report_pdfs     on storage.objects;

-- ── 2. Row security as it was ──────────────────────────────
drop policy if exists "user reads own reports"   on public.reports;
drop policy if exists "user updates own reports" on public.reports;
drop policy if exists "user deletes own reports" on public.reports;
create policy "user reads own reports"   on public.reports for select using ((auth.uid())::text = device_id);
create policy "user updates own reports" on public.reports for update using ((auth.uid())::text = device_id);
create policy "user deletes own reports" on public.reports for delete using ((auth.uid())::text = device_id);

drop policy if exists "user reads own summaries" on public.report_summaries;
create policy "user reads own summaries" on public.report_summaries for select using ((auth.uid())::text = device_id);

-- ── 3. Summary trigger and list function as they were ──────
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
    insert into public.report_summaries (id, device_id, summary, updated_at)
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
      new.updated_at
    )
    on conflict (id) do update
      set device_id  = excluded.device_id,
          summary    = excluded.summary,
          updated_at = excluded.updated_at;
  exception when others then null;
  end;

  return new;
end;
$function$;

create or replace function public.list_report_summaries(p_limit integer default 300)
returns table (id text, device_id text, summary jsonb)
language sql
stable
as $function$
  select s.id, s.device_id, s.summary
  from   public.report_summaries s
  order  by s.updated_at desc
  limit  greatest(1, least(p_limit, 1000));
$function$;
grant execute on function public.list_report_summaries(integer) to authenticated;

-- ── 4. The functions the app and the edge function called ──
drop function if exists public.archive_list_reports(text, text, text, text, timestamptz, timestamptz, text, boolean, text, text, integer, integer);
drop function if exists public.archive_get_report(text);
drop function if exists public.archive_get_snapshot(bigint);
drop function if exists public.archive_get_version_data(uuid);
drop function if exists public.archive_restore_report(text);
drop function if exists public.archive_find_watermark(text);
drop function if exists public.archive_audit_check();
drop function if exists public.pdf_reusable_version(text, text, uuid);
drop function if exists public.pdf_record_version(uuid, text, text, uuid, text, text, text, text, bigint, integer, bigint);
drop function if exists public.pdf_record_version(uuid, text, text, uuid, text, text, text, text, bigint, integer, bigint, text);
drop function if exists public.pdf_record_version(uuid, text, text, uuid, text, text, text, text, bigint, integer, bigint, text, text);
drop function if exists public.pdf_record_version(uuid, text, text, uuid, text, text, text, text, bigint, integer, bigint, text, text, bytea, text, bigint, timestamptz);
drop function if exists public.pdf_pending_version(uuid);
drop function if exists public.pdf_store_version(uuid, uuid, text, text, boolean, text);
drop function if exists public.pdf_capture_report(text, bigint);
drop function if exists public.identity_fingerprint(public.reports);
drop function if exists public.report_check_data(public.reports);
drop function if exists public.pdf_log_event(text, uuid, text, text, jsonb, uuid);
drop function if exists public.pdf_lookup(uuid, text, text);
drop function if exists public.pdf_actor_role(uuid);
drop function if exists public.reports_guard();
drop function if exists public.reports_soft_delete();
drop function if exists public.reports_audit();

-- The columns deleted_at, deleted_by, identity_locked_at and locked_identity stay: the old
-- app ignores them, and dropping them would lose who deleted what.
-- Versions issued from a light copy whose phone never sent the file keep
-- their row (and archive.pdf_tails its marks); they simply have no file.
-- The bucket stays private and closed to app users (its restrictive
-- policy is kept), so nothing stored becomes reachable.

commit;

-- ── 5. Reports that were soft-deleted (review before deciding) ──
-- select id, data->>'placeName' as name, device_id, deleted_at, deleted_by
-- from public.reports where deleted_at is not null order by deleted_at;

-- ── 6. Removing the kept data for good (NOT part of the rollback) ──
-- Only on the owner's written decision, after a backup. Irreversible.
-- drop schema audit cascade;
-- drop schema archive cascade;
-- (stored PDFs: empty the bucket report-pdfs from the dashboard, then
--  delete from storage.buckets where id = 'report-pdfs';)

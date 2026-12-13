-- ============================================================
-- Undo overtime.sql — only if the overtime mail has to be taken back out.
--
-- Puts the delete policy on public.work_hours back exactly as it was on the
-- live database before overtime.sql ran (read from pg_policies, 13.12.2026):
--   "user deletes own hours"  FOR DELETE  USING ((auth.uid())::text = device_id)
--
-- The three new tables are deliberately left in place: overtime_sends is the
-- record of what was sent to payroll, and a rollback script is not the place
-- to lose it. With the app's overtime section gone they are simply unused.
-- ============================================================

drop policy if exists "user deletes own hours" on public.work_hours;
create policy "user deletes own hours" on public.work_hours
  for delete using ((auth.uid())::text = device_id);

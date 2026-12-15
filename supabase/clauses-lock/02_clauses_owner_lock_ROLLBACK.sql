-- Undoes 01_clauses_owner_lock.sql. No report is touched either way.
-- The company's list is kept (the table is left in place) so that putting
-- the lock back later does not lose a wording the owner saved; drop the
-- table by hand only if it is really not wanted.
drop trigger if exists reports_clauses_guard_trg on public.reports;
drop function if exists public.reports_clauses_guard();

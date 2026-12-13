-- ============================================================
-- survey-sentry-pro: the month's overtime, sent from the employee's Outlook.
--
-- Run once in the Supabase SQL Editor → https://supabase.com/dashboard
-- Needs work-hours.sql and rbac-migration.sql to have been run before it.
--
-- Additive: three new tables, and one policy on public.work_hours made
-- narrower (see the end). No row anywhere is changed or removed. Safe to
-- re-run.
--
-- Owner request, 13.12.2026: the owner types each employee's Outlook address
-- into the settings; at the end of a month the employee sends that month's
-- overtime to the payroll contact with one press; the message leaves from
-- the employee's own Outlook address; and the hours stay on record for good.
-- ============================================================

-- ── Which Outlook mailbox belongs to which account ───────────
--
-- Written by the owner only. The server sends from the address in this row
-- and from no other, so an employee who could write here could send mail in
-- somebody else's name. They may read their own row, which is how the hours
-- screen knows whether the button will work.

create table if not exists public.employee_mailboxes (
  user_id        uuid primary key references auth.users(id) on delete cascade,
  outlook_email  text not null check (outlook_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  updated_at     timestamptz not null default now(),
  updated_by     uuid
);

alter table public.employee_mailboxes enable row level security;

drop policy if exists "owner manages mailboxes" on public.employee_mailboxes;
create policy "owner manages mailboxes" on public.employee_mailboxes
  for all using (get_current_user_role() = 'owner')
  with check (get_current_user_role() = 'owner');

drop policy if exists "user reads own mailbox" on public.employee_mailboxes;
create policy "user reads own mailbox" on public.employee_mailboxes
  for select using (auth.uid() = user_id);


-- ── Where the month is sent ──────────────────────────────────
--
-- One row, ever: the boolean key can only be true. Everyone signed in may
-- read it (the button says who the hours go to); only the owner writes it.

create table if not exists public.overtime_config (
  id               boolean primary key default true check (id),
  recipient_email  text not null check (recipient_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  recipient_name   text,
  updated_at       timestamptz not null default now(),
  updated_by       uuid
);

alter table public.overtime_config enable row level security;

drop policy if exists "signed-in users read overtime config" on public.overtime_config;
create policy "signed-in users read overtime config" on public.overtime_config
  for select using (auth.uid() is not null);

drop policy if exists "owner writes overtime config" on public.overtime_config;
create policy "owner writes overtime config" on public.overtime_config
  for all using (get_current_user_role() = 'owner')
  with check (get_current_user_role() = 'owner');


-- ── What was sent, and when ──────────────────────────────────
--
-- A row per message that actually left, holding the message's own figures
-- (report) so that what payroll received can be read back years later even
-- if a day was corrected afterwards.
--
-- There is no insert, update or delete policy at all: rows are written by
-- the send-overtime function with the service role, after the mail service
-- has accepted the message, and by nothing else. Nobody edits or removes
-- them — not the employee, not the owner.

create table if not exists public.overtime_sends (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null,
  month       text not null check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  minutes     integer not null,
  from_email  text not null,
  to_email    text not null,
  report      jsonb not null,
  sent_at     timestamptz not null default now()
);

create index if not exists overtime_sends_user_month_idx on public.overtime_sends (user_id, month);

alter table public.overtime_sends enable row level security;

drop policy if exists "user reads own sends" on public.overtime_sends;
create policy "user reads own sends" on public.overtime_sends
  for select using (auth.uid() = user_id);

drop policy if exists "admins read all sends" on public.overtime_sends;
create policy "admins read all sends" on public.overtime_sends
  for select using (get_current_user_role() = any (array['owner'::text, 'admin'::text]));


-- ── A month that was sent keeps its days ─────────────────────
--
-- Until now an employee could delete any day of their own. Once a month has
-- gone to payroll, its days are the record of what was claimed, so they can
-- no longer be deleted. Days of a month not yet sent can still be removed
-- (a day logged by mistake), exactly as before.
--
-- security definer because the policy runs as the employee, and it has to
-- see overtime_sends regardless of that table's own policies.

create or replace function public.overtime_month_sent(p_user text, p_month text)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.overtime_sends s
    where s.user_id::text = p_user and s.month = p_month
  );
$$;

drop policy if exists "user deletes own hours" on public.work_hours;
create policy "user deletes own hours" on public.work_hours
  for delete using (
    (auth.uid())::text = device_id
    and not public.overtime_month_sent(device_id, left(data->>'date', 7))
  );


-- ── Verify ───────────────────────────────────────────────────
-- select * from public.overtime_config;
-- select count(*) from public.employee_mailboxes;
-- select count(*) from public.overtime_sends;

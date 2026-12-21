-- ============================================================
-- TEST PROJECT ONLY (shemer-projects-TEST, lbyunqijwtwviothfwnh).
-- NEVER apply to the live project: it already has all of this.
--
-- The reports tables exactly as they stand on the live project
-- (read from its catalog on 13.12.2026: columns, indexes, triggers,
-- policies and grants), so that the report-protection work can be
-- built and tested on TEST first. Schema only: no data is copied,
-- and no real client data ever reaches this project.
-- ============================================================

-- ── helpers that exist on live ─────────────────────────────
create or replace function public.account_is_owner(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select exists (
    select 1 from public.profiles
    where user_id = p_user and role = 'owner'
  );
$$;

-- ── reports ────────────────────────────────────────────────
create table if not exists public.reports (
  id                  text   primary key,
  device_id           text   not null,
  data                jsonb  not null,
  created_at          bigint not null,
  updated_at          bigint not null,
  photos_compacted_at timestamptz
);
create index if not exists reports_device_id_updated_at on public.reports (device_id, updated_at desc);
create index if not exists reports_device_id_idx        on public.reports (device_id);
create index if not exists reports_photos_compacted_idx on public.reports (photos_compacted_at) where photos_compacted_at is null;
alter table public.reports enable row level security;

drop policy if exists "user reads own reports"    on public.reports;
drop policy if exists "user inserts own reports"  on public.reports;
drop policy if exists "user updates own reports"  on public.reports;
drop policy if exists "user deletes own reports"  on public.reports;
drop policy if exists "admins read all reports"   on public.reports;
drop policy if exists "admins update all reports" on public.reports;
drop policy if exists "admins delete all reports" on public.reports;
create policy "user reads own reports"    on public.reports for select using ((auth.uid())::text = device_id);
create policy "user inserts own reports"  on public.reports for insert with check ((auth.uid())::text = device_id);
create policy "user updates own reports"  on public.reports for update using ((auth.uid())::text = device_id);
create policy "user deletes own reports"  on public.reports for delete using ((auth.uid())::text = device_id);
create policy "admins read all reports"   on public.reports for select using (public.get_current_user_role() = 'owner');
create policy "admins update all reports" on public.reports for update using (public.get_current_user_role() = 'owner');
create policy "admins delete all reports" on public.reports for delete using (public.get_current_user_role() = 'owner');

-- ── report_summaries (kept by a trigger on reports) ────────
create table if not exists public.report_summaries (
  id         text   primary key,
  device_id  text   not null,
  summary    jsonb  not null,
  updated_at bigint not null
);
create index if not exists report_summaries_updated_at_idx on public.report_summaries (updated_at desc);
create index if not exists report_summaries_device_id_idx  on public.report_summaries (device_id);
alter table public.report_summaries enable row level security;
drop policy if exists "admins read all summaries" on public.report_summaries;
drop policy if exists "user reads own summaries"  on public.report_summaries;
create policy "admins read all summaries" on public.report_summaries for select using (public.get_current_user_role() = 'owner');
create policy "user reads own summaries"  on public.report_summaries for select using ((auth.uid())::text = device_id);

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

drop trigger if exists sync_report_summary_trg on public.reports;
create trigger sync_report_summary_trg
  after insert or delete or update on public.reports
  for each row execute function public.sync_report_summary();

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

-- ── user_settings / user_templates (read by the editor) ────
create table if not exists public.user_settings (
  user_id    uuid   primary key references auth.users(id) on delete cascade,
  settings   jsonb  not null default '{}'::jsonb,
  updated_at bigint not null
);
alter table public.user_settings enable row level security;
drop policy if exists "user inserts own settings" on public.user_settings;
drop policy if exists "user reads own settings"   on public.user_settings;
drop policy if exists "user updates own settings" on public.user_settings;
create policy "user inserts own settings" on public.user_settings for insert with check (auth.uid() = user_id);
create policy "user reads own settings"   on public.user_settings for select using (auth.uid() = user_id);
create policy "user updates own settings" on public.user_settings for update using (auth.uid() = user_id);

create table if not exists public.user_templates (
  id          text    primary key,
  user_id     uuid    not null references auth.users(id) on delete cascade,
  name        text    not null,
  description text,
  items       jsonb   not null default '[]'::jsonb,
  created_at  bigint,
  updated_at  bigint,
  survey_type text,
  shared      boolean not null default false
);
create index if not exists user_templates_user_id_idx on public.user_templates (user_id);
alter table public.user_templates enable row level security;
drop policy if exists "Shared owner lists are readable by any signed-in user" on public.user_templates;
drop policy if exists "Users delete own templates" on public.user_templates;
drop policy if exists "Users insert own templates" on public.user_templates;
drop policy if exists "Users read own templates"   on public.user_templates;
drop policy if exists "Users update own templates" on public.user_templates;
create policy "Shared owner lists are readable by any signed-in user" on public.user_templates
  for select to authenticated using (shared and public.account_is_owner(user_id));
create policy "Users delete own templates" on public.user_templates for delete using (auth.uid() = user_id);
create policy "Users insert own templates" on public.user_templates for insert with check (auth.uid() = user_id);
create policy "Users read own templates"   on public.user_templates for select using (auth.uid() = user_id);
create policy "Users update own templates" on public.user_templates for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Live grants every table privilege to anon/authenticated (Supabase's
-- default); RLS above is what limits them. Same here.
grant all on public.reports, public.report_summaries, public.user_settings, public.user_templates to anon, authenticated;

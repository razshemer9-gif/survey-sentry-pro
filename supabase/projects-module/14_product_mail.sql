-- 14 ── Products by mail (owner, 12.12.2026 + 14.12.2026: straight to live, the bridge only).
-- Every manager with full permission to issue plans and binders (today: the owner, profiles.role = 'owner') sets a
-- "מייל לתוצרים" address in the app. The office PC (station) sends each review version and each approved final to
-- those addresses from the dedicated sender account, and records the send here; the app shows "נשלח למייל" with
-- the date and the subject next to the version. No file is stored anywhere new.
-- Additive only: two new tables and five new functions. Nothing existing is changed. Re-running is harmless.

-- ── 1. the address, one per manager ──
create table if not exists projects.product_mail (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  email      text not null check (length(email) <= 254 and email ~* '^[^@\s<>,;"]+@[^@\s<>,;"]+\.[a-z]{2,}$'),
  updated_at timestamptz not null default now()
);
alter table projects.product_mail enable row level security;
revoke all on projects.product_mail from anon, authenticated;

-- ── 2. what was sent, per version ──
create table if not exists projects.build_mails (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects.projects(id) on delete cascade,
  build_id   uuid not null references projects.builds(id) on delete cascade,
  status     text not null check (status in ('review', 'approved_final')),
  subject    text not null check (length(subject) <= 300),
  recipients integer not null check (recipients between 1 and 20),
  sent_at    timestamptz not null default now(),
  sent_by    uuid default auth.uid()
);
create index if not exists build_mails_project on projects.build_mails(project_id, sent_at);
alter table projects.build_mails enable row level security;
revoke all on projects.build_mails from anon, authenticated;
grant select on projects.build_mails to authenticated;
drop policy if exists build_mails_read on projects.build_mails;
create policy build_mails_read on projects.build_mails for select to authenticated using (projects.is_staff());
drop policy if exists rollout_gate on projects.build_mails;
create policy rollout_gate on projects.build_mails as restrictive for select to authenticated
  using (projects.module_allows(auth.uid()));

-- ── 3. the manager reads and sets his own address ──
create or replace function projects.my_product_mail()
returns text language sql stable security definer set search_path = '' as $$
  select m.email from projects.product_mail m where m.user_id = auth.uid() and projects.is_owner();
$$;

create or replace function projects.set_my_product_mail(p_email text)
returns text language plpgsql security definer set search_path = '' as $$
declare v text := nullif(btrim(lower(coalesce(p_email, ''))), '');
begin
  if not projects.is_owner() then raise exception 'projects: owner only' using errcode = '42501'; end if;
  if v is null then
    delete from projects.product_mail where user_id = auth.uid();
  else
    if length(v) > 254 or v !~* '^[^@\s<>,;"]+@[^@\s<>,;"]+\.[a-z]{2,}$' then
      raise exception 'projects: not a valid mail address';
    end if;
    insert into projects.product_mail (user_id, email) values (auth.uid(), v)
    on conflict (user_id) do update set email = excluded.email, updated_at = now();
  end if;
  perform projects.log_event(null, 'product_mail', null, null, jsonb_build_object('set', v is not null));
  return v;
end; $$;

-- ── 4. the office PC: who gets the products, and the record of a send ──
create or replace function projects.product_mail_recipients()
returns text[] language plpgsql stable security definer set search_path = '' as $$
begin
  if not projects.is_station() then raise exception 'projects: station only' using errcode = '42501'; end if;
  return coalesce((select array_agg(distinct m.email order by m.email) from projects.product_mail m
                   where projects.role_is_owner(m.user_id)), '{}');
end; $$;

create or replace function projects.register_build_mail(p_build uuid, p_status text, p_subject text, p_recipients integer)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_project uuid; v_id uuid;
begin
  if not projects.is_station() then raise exception 'projects: station only' using errcode = '42501'; end if;
  select b.project_id into v_project from projects.builds b where b.id = p_build;
  if v_project is null then raise exception 'projects: no such version'; end if;
  insert into projects.build_mails (project_id, build_id, status, subject, recipients)
  values (v_project, p_build, p_status, p_subject, p_recipients) returning id into v_id;
  perform projects.log_event(v_project, 'product_mail_sent', null, null,
    jsonb_build_object('build', p_build, 'status', p_status, 'recipients', p_recipients));
  return v_id;
end; $$;

revoke all on function projects.my_product_mail(), projects.set_my_product_mail(text),
  projects.product_mail_recipients(), projects.register_build_mail(uuid, text, text, integer) from public, anon;
grant execute on function projects.my_product_mail(), projects.set_my_product_mail(text),
  projects.product_mail_recipients(), projects.register_build_mail(uuid, text, text, integer) to authenticated;

-- 15 ── "מייל לתוצרים" for every worker (owner, 14.12.2026).
-- The owner sets each worker's products address on the permissions screen. A worker gets ONLY the approved final
-- PDF, and only of projects he opened or is assigned to (owner's choice: "סופית מאושרת בלבד"); review drafts stay
-- with the managers (profiles.role = 'owner'), as before. A worker who is switched off, or whom the module is closed
-- to, gets nothing. Only the product_mail functions change; re-running is harmless.

-- ── 1. the owner sets / reads everyone's address ──
create or replace function projects.set_product_mail(p_user uuid, p_email text)
returns text language plpgsql security definer set search_path = '' as $$
declare v text := nullif(btrim(lower(coalesce(p_email, ''))), '');
begin
  if not projects.is_owner() then raise exception 'projects: owner only' using errcode = '42501'; end if;
  if not exists (select 1 from public.profiles pr where pr.user_id = p_user) then raise exception 'projects: no such user'; end if;
  if v is null then
    delete from projects.product_mail where user_id = p_user;
  else
    if length(v) > 254 or v !~* '^[^@\s<>,;"]+@[^@\s<>,;"]+\.[a-z]{2,}$' then
      raise exception 'projects: not a valid mail address';
    end if;
    insert into projects.product_mail (user_id, email) values (p_user, v)
    on conflict (user_id) do update set email = excluded.email, updated_at = now();
  end if;
  perform projects.log_event(null, 'product_mail', null, null, jsonb_build_object('user', p_user, 'set', v is not null));
  return v;
end; $$;

create or replace function projects.product_mail_list()
returns table (user_id uuid, email text) language plpgsql stable security definer set search_path = '' as $$
begin
  if not projects.is_owner() then raise exception 'projects: owner only' using errcode = '42501'; end if;
  return query select m.user_id, m.email from projects.product_mail m;
end; $$;

-- ── 2. the office PC: who gets this product ──
-- Managers get every review and every approved final. Workers get the approved final of their own projects.
drop function if exists projects.product_mail_recipients();
create or replace function projects.product_mail_recipients(p_project uuid default null, p_status text default 'review')
returns text[] language plpgsql stable security definer set search_path = '' as $$
begin
  if not projects.is_station() then raise exception 'projects: station only' using errcode = '42501'; end if;
  if p_status not in ('review', 'approved_final') then raise exception 'projects: unknown mail status'; end if;
  return coalesce((select array_agg(distinct m.email order by m.email) from projects.product_mail m
    where projects.role_is_owner(m.user_id)
       or (p_status = 'approved_final' and p_project is not null
           and projects.module_allows(m.user_id)
           and not exists (select 1 from projects.user_permissions up where up.user_id = m.user_id and not up.active)
           and (exists (select 1 from projects.project_members pm where pm.project_id = p_project and pm.user_id = m.user_id)
                or exists (select 1 from projects.projects p where p.id = p_project and p.created_by = m.user_id)))), '{}');
end; $$;

revoke all on function projects.set_product_mail(uuid, text), projects.product_mail_list(),
  projects.product_mail_recipients(uuid, text) from public, anon;
grant execute on function projects.set_product_mail(uuid, text), projects.product_mail_list(),
  projects.product_mail_recipients(uuid, text) to authenticated;

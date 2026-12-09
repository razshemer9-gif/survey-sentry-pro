-- 11 ── Binder fields (owner, 7.12.2026; TEST ONLY until he approves live).
-- What a binder needs that the system cannot hold or compute by itself, asked only where it applies:
-- the venue in one sentence, the programme, the number of bars, cash takings of ₪50,000 or more, toilets, how the
-- audience arrives, the site fence, fixed or movable seats, the worker's site visit, and a medical provider.
-- Not asked (the system has or computes them): the binder's issue date, plan number and revision (from the plan of
-- the same version, synced), the addressee (from the officials), the cover picture (from the files), the emergency
-- phone list (officials + the office), the status of 7.7ה clauses 2-7 and relief requests (the office decides).
-- All new answers are optional: none blocks sending or the final approval, except the medical provider of a binder.
-- Done by exact text replacement inside the two functions, so nothing else in them changes; re-running is harmless.

do $$
declare src text; old text; new text;
begin
  -- 1. the form check: the new keys must hold values the form offers
  src := pg_get_functiondef('projects.details_v2_check(jsonb)'::regprocedure);
  old := $o$     or not projects.j_enum_ok(d->'exits_formula', array['A','B']) then$o$;
  new := $n$     or not projects.j_enum_ok(d->'exits_formula', array['A','B'])
     or not projects.j_num_ok(d->'bars', 0, 200)
     or not projects.j_enum_ok(d->'cash_50k', yn)
     or not projects.j_set_ok(d->'transport', array['parking','public','shuttles','none'], 4)
     or not projects.j_enum_ok(d->'fence', array['fixed','temporary','both','none','unknown'])
     or not projects.j_enum_ok(d->'seat_fixed', array['fixed','movable','both','unknown']) then$n$;
  if position(new in src) = 0 then
    if position(old in src) = 0 then raise exception 'details_v2_check: anchor 1 not found'; end if;
    src := replace(src, old, new);
  end if;
  old := $o$  if length(coalesce(d->>'uses', '')) > 500 or length(coalesce(d->>'licensing_other', '')) > 300 then$o$;
  new := $n$  if d ? 'toilets' and not (d->'toilets' = '"unknown"'::jsonb or (jsonb_typeof(d->'toilets') = 'object'
      and projects.j_num_ok(d->'toilets'->'count', 0, 2000) and projects.j_num_ok(d->'toilets'->'accessible', 0, 2000)
      and (select count(*) from jsonb_object_keys(d->'toilets') k where k not in ('count','accessible')) = 0)) then
    raise exception 'projects: bad toilets';
  end if;
  if d ? 'site_visit' and not (jsonb_typeof(d->'site_visit') = 'object'
      and projects.j_enum_ok(d->'site_visit'->'visited', array['yes','no'])
      and (not (d->'site_visit' ? 'date') or (jsonb_typeof(d->'site_visit'->'date') = 'string' and (d->'site_visit'->>'date') ~ '^\d{4}-\d{2}-\d{2}$'))
      and length(coalesce(d->'site_visit'->>'notes', '')) <= 3000
      and (select count(*) from jsonb_object_keys(d->'site_visit') k where k not in ('visited','date','notes')) = 0) then
    raise exception 'projects: bad site_visit';
  end if;
  if d->'transport' ? 'none' and jsonb_array_length(d->'transport') > 1 then raise exception 'projects: "none" stands alone'; end if;
  if length(coalesce(d->>'venue_desc', '')) > 300 or length(coalesce(d->>'program', '')) > 1000 then
    raise exception 'projects: detail too long';
  end if;
  if length(coalesce(d->>'uses', '')) > 500 or length(coalesce(d->>'licensing_other', '')) > 300 then$n$;
  if position('bad site_visit' in src) = 0 then
    if position(old in src) = 0 then raise exception 'details_v2_check: anchor 2 not found'; end if;
    src := replace(src, old, new);
  end if;
  execute src;

  -- 2. the medical provider: a role of its own, needed by every binder (name and phone before the final approval)
  alter table projects.parties drop constraint if exists parties_role_check;
  alter table projects.parties add constraint parties_role_check check (role in ('producer','licensee','event_manager',
    'security_manager','structural_engineer','electrical_inspector','generator_operator','gas_technician','pyro_laser',
    'medical','consultant','other'));
  src := pg_get_functiondef('projects.final_missing_of(uuid)'::regprocedure);
  old := $o$        ('pyro_laser', 'אחראי זיקוקים / לייזר', v_pyro, false)) as t(role, label, needed, need_id)$o$;
  new := $n$        ('pyro_laser', 'אחראי זיקוקים / לייזר', v_pyro, false),
        ('medical', 'גורם רפואי', true, false)) as t(role, label, needed, need_id)$n$;
  if position(new in src) = 0 then
    if position(old in src) = 0 then raise exception 'final_missing_of: anchor not found'; end if;
    execute replace(src, old, new);
  end if;
end $$;

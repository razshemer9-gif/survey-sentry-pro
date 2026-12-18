-- ============================================================
-- 19. Exits: one mandatory rule (owner, 18.12.2026: "3,000 people must have at least 4 exits; cancel formula A and B").
-- 2 exits up to 1,000 people, then one more for each further 1,000 or part of it. There is no second formula and no
-- choice, so nothing waits for the owner to "decide the formula": the final approval is no longer blocked by
-- summary.exits.ab_affects. Fewer exits than required is an ordinary finding for the owner, like any other.
-- details.exits_formula stays an allowed key so old projects still save; nothing reads it any more.
-- Removes one block from projects.final_blockers_of; everything else in the function is unchanged. Re-running is harmless.
-- ============================================================
do $m$
declare
  v_def text := pg_get_functiondef('projects.final_blockers_of(uuid)'::regprocedure);
  v_old text := $l$    if v_plan.id is not null and coalesce((v_plan.summary->'exits'->>'ab_affects')::boolean, false)
       and coalesce(p.details->>'exits_formula', '') = '' then
      b := b || jsonb_build_object('code', 'exits_formula', 'text', 'שתי נוסחאות היציאות נותנות תוצאה שונה לעמידה בדרישות: הבעלים מכריע');
    end if;$l$;
  v_new text := $l$    -- 19: exits are one mandatory rule; no formula to decide, so nothing blocks here.$l$;
begin
  if position('-- 19: exits are one mandatory rule' in v_def) > 0 then return; end if;
  if position(v_old in v_def) = 0 then raise exception '19: final_blockers_of is not the expected version'; end if;
  execute replace(v_def, v_old, v_new);
end $m$;

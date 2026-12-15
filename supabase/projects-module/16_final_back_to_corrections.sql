-- ============================================================
-- 16. Back to corrections from "final requested" (owner, 15.12.2026).
-- The owner pressed "final" but the plan still needs a change: he sends it back to corrections (a new round),
-- the office draws a new version for review, and only then the final. Owner only, like the other corrections moves.
-- Adds one line to projects.set_status; everything else in the function is unchanged.
-- ============================================================
do $m$
declare
  v_def text := pg_get_functiondef('projects.set_status'::regproc);
  v_old text := $l$    when v_from = 'final_requested'  and p_to = 'awaiting_signoff' then v_who in ('station','owner')$l$;
  v_new text := v_old || E'\n' || $l$    when v_from = 'final_requested'  and p_to = 'corrections'      then v_who = 'owner'   -- 16: back to corrections$l$;
begin
  if position('16: back to corrections' in v_def) > 0 then return; end if;
  if position(v_old in v_def) = 0 then raise exception '16: set_status is not the expected version'; end if;
  execute replace(v_def, v_old, v_new);
end $m$;

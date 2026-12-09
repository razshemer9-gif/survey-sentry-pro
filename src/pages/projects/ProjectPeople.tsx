/**
 * Who may open projects (D6). Owner only. A permission in the app, kept
 * apart from a professional qualification (which gives no permission at all).
 * The office PC's account is shown but cannot be changed here.
 *
 * Stage 6.0 (owner, 6.12.2026): who the module is open to at all. "רק אני" (owner_only) by default; "עובדים
 * שבחרתי" (selected) opens it to the people ticked below; "כולם" (open). Switching the module off entirely is done
 * in the database (set_rollout('off')), never from here, so the owner cannot lock himself out from a phone.
 */
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { Check, Hint, PageHeader, Section } from "@/components/ds";
import { listPeople, rolloutStatus, setRollout, setRolloutUser, setUserPermissions, type Permissions, type RolloutMode } from "@/lib/projects/api";
import { cn } from "@/lib/utils";
import { errorText, Problem, Spinner, useProjectsAccess } from "./shared";

export default function ProjectPeople() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const access = useProjectsAccess();
  const isOwner = !!access.data?.isOwner;
  const data = useQuery({ queryKey: ["projects", "people"], queryFn: listPeople, enabled: isOwner });
  const rollout = useQuery({ queryKey: ["projects", "rollout"], queryFn: rolloutStatus, enabled: isOwner });
  const mode = rollout.data?.mode;
  const openTo = new Set((rollout.data?.users ?? []).map((u) => u.user_id));

  async function changeMode(next: Exclude<RolloutMode, "off">) {
    try {
      await setRollout(next);
      await qc.invalidateQueries({ queryKey: ["projects"] });
    } catch (err) {
      toast.error(errorText(err));
    }
  }

  async function changeOpen(userId: string, allowed: boolean) {
    try {
      await setRolloutUser(userId, allowed);
      await qc.invalidateQueries({ queryKey: ["projects"] });
    } catch (err) {
      toast.error(errorText(err));
    }
  }

  async function change(userId: string, current: Permissions | undefined, patch: Partial<Permissions>) {
    const next = { can_create_projects: false, is_station: false, active: true, ...current, ...patch };
    try {
      await setUserPermissions(userId, next.can_create_projects, next.is_station, next.active);
      await qc.invalidateQueries({ queryKey: ["projects", "people"] });
    } catch (err) {
      toast.error(errorText(err));
    }
  }

  return (
    <AppShell>
      <PageHeader title="הרשאות פרויקטים" onBack={() => navigate("/projects")} backLabel="חזרה לפרויקטים" />
      <div className="ds-stack px-4 pt-4 pb-8" dir="rtl">
        {access.isLoading && <Spinner />}
        {access.data && !isOwner && <p className="rounded-2xl bg-muted p-4 text-sm font-semibold">המסך הזה למנהל המערכת בלבד.</p>}
        {data.isLoading && <Spinner />}
        {data.error && <Problem error={data.error} />}
        {rollout.error && <Problem error={rollout.error} />}
        {mode && (
          <Section title="למי מודול הפרויקטים פתוח">
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="למי המודול פתוח">
              {([["owner_only", "רק אני"], ["selected", "עובדים שבחרתי"], ["open", "כולם"]] as const).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={mode === m}
                  onClick={() => changeMode(m)}
                  className={cn(
                    "min-h-11 rounded-full border px-3 py-1.5 text-[13px] font-bold transition",
                    mode === m ? "border-transparent bg-primary text-primary-foreground" : "border-border bg-card",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
            <Hint>
              {mode === "owner_only" && "רק אתה רואה את המודול ומשתמש בו. עובדים לא רואים את הכפתור, והמסד מסרב להם."}
              {mode === "selected" && "המודול פתוח רק לעובדים שסימנת למטה ב\"גישה למודול\"."}
              {mode === "open" && "המודול פתוח לכל העובדים. כל עובד עדיין צריך הרשאה לפתוח פרויקט."}
              {mode === "off" && "המודול כבוי במסד."}
            </Hint>
          </Section>
        )}
        {data.data && (
          <Section flush>
            {data.data.people.filter((u) => u.role !== "owner").map((u) => {
              const perm = data.data.perms.find((x) => x.user_id === u.user_id);
              const station = !!perm?.is_station;
              return (
                <div key={u.user_id} className="px-4 py-3">
                  <div className="text-[15px] font-bold">{u.full_name || u.email || "ללא שם"}</div>
                  {station ? (
                    <Hint>חשבון מחשב המשרד. לא משנים מכאן.</Hint>
                  ) : (
                    <div className="mt-1.5 space-y-1">
                      {mode === "selected" && (
                        <Check checked={openTo.has(u.user_id)} onChange={(v) => changeOpen(u.user_id, v)}>
                          גישה למודול
                        </Check>
                      )}
                      <Check checked={!!perm?.can_create_projects && perm.active} onChange={(v) => change(u.user_id, perm, { can_create_projects: v, active: true })}>
                        יכול לפתוח פרויקטים
                      </Check>
                    </div>
                  )}
                </div>
              );
            })}
          </Section>
        )}
        <Hint>מנהל המערכת תמיד יכול לפתוח פרויקטים. הסמכה מקצועית נרשמת בנפרד ואינה נותנת הרשאה.</Hint>
      </div>
    </AppShell>
  );
}

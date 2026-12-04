/**
 * Who may open projects (D6). Owner only. A permission in the app, kept
 * apart from a professional qualification (which gives no permission at all).
 * The office PC's account is shown but cannot be changed here.
 */
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { Check, Hint, PageHeader, Section } from "@/components/ds";
import { listPeople, setUserPermissions, type Permissions } from "@/lib/projects/api";
import { errorText, Problem, Spinner, useProjectsAccess } from "./shared";

export default function ProjectPeople() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const access = useProjectsAccess();
  const isOwner = !!access.data?.isOwner;
  const data = useQuery({ queryKey: ["projects", "people"], queryFn: listPeople, enabled: isOwner });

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

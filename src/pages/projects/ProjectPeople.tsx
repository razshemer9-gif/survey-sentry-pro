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
import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import {
  listPeople, myProductMail, productMailList, rolloutStatus, setMyProductMail, setProductMail, setRollout, setRolloutUser, setUserPermissions,
  type Permissions, type RolloutMode,
} from "@/lib/projects/api";
import { cn } from "@/lib/utils";
import { errorText, Problem, QUIET, Spinner, useProjectsAccess } from "./shared";

/**
 * "מייל לתוצרים" (owner, 12.12.2026): the business address the office PC sends each review version and each
 * approved final to. Kept apart from the sign-in address. Empty = nothing is mailed.
 */
function ProductMail() {
  const qc = useQueryClient();
  const saved = useQuery({ queryKey: ["projects", "product_mail"], queryFn: myProductMail });
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { setValue(saved.data ?? ""); }, [saved.data]);
  const changed = value.trim().toLowerCase() !== (saved.data ?? "");

  async function save() {
    setBusy(true);
    try {
      const v = await setMyProductMail(value);
      await qc.invalidateQueries({ queryKey: ["projects", "product_mail"] });
      toast.success(v ? "נשמר. התוצרים יישלחו לכתובת הזו." : "הכתובת נמחקה. התוצרים לא יישלחו במייל.");
    } catch (err) {
      toast.error(errorText(err).includes("valid mail") ? "כתובת המייל לא תקינה." : errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title="מייל לתוצרים">
      {saved.error && <Problem error={saved.error} />}
      <Input
        type="email" dir="ltr" inputMode="email" autoComplete="email" placeholder="name@company.co.il"
        value={value} onChange={(e) => setValue(e.target.value)} aria-label="מייל לתוצרים" disabled={saved.isLoading}
      />
      <button type="button" className={cn(QUIET, "mt-2")} onClick={save} disabled={busy || !changed}>
        {busy ? "שומר…" : "שמירה"}
      </button>
      <Hint>לכאן יישלחו כל טיוטה לבדיקה וכל תוכנית סופית מאושרת, כקובץ PDF. אפשר כתובת שונה מכתובת הכניסה לאפליקציה.</Hint>
    </Section>
  );
}

/** One worker's "מייל לתוצרים", set by the owner: the worker gets only the approved finals of his own projects. */
function WorkerMail({ userId, saved }: { userId: string; saved: string | null }) {
  const qc = useQueryClient();
  const [value, setValue] = useState(saved ?? "");
  const [busy, setBusy] = useState(false);
  useEffect(() => { setValue(saved ?? ""); }, [saved]);
  const changed = value.trim().toLowerCase() !== (saved ?? "");

  async function save() {
    setBusy(true);
    try {
      await setProductMail(userId, value);
      await qc.invalidateQueries({ queryKey: ["projects", "product_mails"] });
      toast.success("נשמר.");
    } catch (err) {
      toast.error(errorText(err).includes("valid mail") ? "כתובת המייל לא תקינה." : errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-1.5">
      <div className="text-[13px] font-semibold text-muted-foreground">מייל לתוצרים</div>
      <div className="mt-1 flex gap-2">
        <Input
          type="email" dir="ltr" inputMode="email" placeholder="name@company.co.il" className="flex-1"
          value={value} onChange={(e) => setValue(e.target.value)} aria-label="מייל לתוצרים של העובד"
        />
        {changed && (
          <button type="button" className="shrink-0 rounded-2xl border border-border bg-card px-3 text-[14px] font-bold" onClick={save} disabled={busy}>
            {busy ? "שומר…" : "שמירה"}
          </button>
        )}
      </div>
    </div>
  );
}

export default function ProjectPeople() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const access = useProjectsAccess();
  const isOwner = !!access.data?.isOwner;
  const data = useQuery({ queryKey: ["projects", "people"], queryFn: listPeople, enabled: isOwner });
  const rollout = useQuery({ queryKey: ["projects", "rollout"], queryFn: rolloutStatus, enabled: isOwner });
  const mails = useQuery({ queryKey: ["projects", "product_mails"], queryFn: productMailList, enabled: isOwner });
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
        {isOwner && <ProductMail />}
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
                      <WorkerMail userId={u.user_id} saved={(mails.data ?? []).find((m) => m.user_id === u.user_id)?.email ?? null} />
                    </div>
                  )}
                </div>
              );
            })}
          </Section>
        )}
        <Hint>
          "גישה למודול": העובד רואה את מודול הפרויקטים, ובו רק פרויקטים שהוא משויך אליהם. "יכול לפתוח פרויקטים": הוא גם פותח
          פרויקט חדש בעצמו. "מייל לתוצרים" של עובד: רק התוכנית הסופית המאושרת, ורק של הפרויקטים שלו.
        </Hint>
        <Hint>מנהל המערכת תמיד יכול לפתוח פרויקטים. הסמכה מקצועית נרשמת בנפרד ואינה נותנת הרשאה.</Hint>
      </div>
    </AppShell>
  );
}

/**
 * Opening a project: its type (a mass event or a storage system, owner 9.12.2026), the name, and
 * for an event what is ordered (a plan, a binder or both; nothing is pre-chosen). A storage
 * project is a plan only. The rest of the form is filled on the
 * project's own page, where every change saves itself. The project starts as
 * a draft, so the worker can add files and only then send it.
 */
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { BatteryCharging, Building2, Loader2, PartyPopper } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { Check, Field, Hint, PageHeader, Section } from "@/components/ds";
import { Input } from "@/components/ui/input";
import { BUSINESS, createProject, MASS_EVENT, setDetails, STORAGE } from "@/lib/projects/api";
import { uuid } from "@/lib/projects/files";
import { cn } from "@/lib/utils";
import { CTA, errorText, Problem, Spinner, useProjectsAccess } from "./shared";

const DRAFT = "shemer-new-event";

type Kind = typeof MASS_EVENT | typeof STORAGE | typeof BUSINESS;

interface Draft { type: Kind; title: string; plan: boolean; binder: boolean; requestId: string }

const KINDS: { type: Kind; label: string; icon: typeof PartyPopper }[] = [
  { type: MASS_EVENT, label: "אירוע המוני", icon: PartyPopper },
  { type: STORAGE, label: "מערכת אגירה", icon: BatteryCharging },
  { type: BUSINESS, label: "רישוי עסקים", icon: Building2 },
];

function loadDraft(): Draft {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT) ?? "") as Draft;
    if (typeof d.title === "string" && d.requestId) return { ...d, type: d.type === STORAGE || d.type === BUSINESS ? d.type : MASS_EVENT };
  } catch { /* none */ }
  return { type: MASS_EVENT, title: "", plan: false, binder: false, requestId: uuid() };
}

export default function NewProject() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const access = useProjectsAccess();
  const [d, setD] = useState<Draft>(loadDraft);
  const [busy, setBusy] = useState(false);
  // One id for this form, kept with the draft: a second tap, or a retry after a bad
  // connection, returns the same project instead of opening another.
  const requestId = useRef(d.requestId);

  useEffect(() => {
    try { localStorage.setItem(DRAFT, JSON.stringify(d)); } catch { /* full */ }
  }, [d]);

  const storage = d.type === STORAGE;
  const business = d.type === BUSINESS;
  /** a plan only, no binder question (storage and business licence) */
  const planOnly = storage || business;

  /** Another type is another project: a new request id, so a retry never returns the other one. */
  function pickType(type: Kind) {
    if (type === d.type) return;
    requestId.current = uuid();
    setD({ ...d, type, requestId: requestId.current });
  }

  async function create() {
    const title = d.title.trim();
    if (!title) { toast.error(planOnly ? "צריך שם לאתר" : "צריך שם לאירוע"); return; }
    if (!planOnly && !d.plan && !d.binder) { toast.error("צריך לבחור תוכנית, אוגדן או שניהם"); return; }
    setBusy(true);
    try {
      let p = await createProject(requestId.current, d.type, {
        title, site_address: null, event_date: null, expected_attendance: null, notes: null,
      });
      // A retry returns the same project; its details are set again, same values.
      if (storage) {
        if (p.details?.form !== "storage") p = await setDetails(p, { form: "storage" });
      } else if (business) {
        if (p.details?.form !== "business") p = await setDetails(p, { form: "business" });
      } else if (p.details?.form !== 2 || p.details.products?.plan !== d.plan || p.details.products?.binder !== d.binder) {
        p = await setDetails(p, { ...(p.details ?? {}), form: 2, products: { plan: d.plan, binder: d.binder } });
      }
      localStorage.removeItem(DRAFT);
      await qc.invalidateQueries({ queryKey: ["projects"] });
      navigate(`/projects/${p.id}/form`, { replace: true });
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell>
      <PageHeader title="פרויקט חדש" onBack={() => navigate("/projects")} backLabel="חזרה לפרויקטים" />
      <div className="ds-stack px-4 pt-4 pb-8" dir="rtl">
        {access.isLoading && <Spinner />}
        {access.error && <Problem error={access.error} />}
        {access.data && !access.data.canCreate && (
          <p className="rounded-2xl bg-muted p-4 text-sm font-semibold">אין לך הרשאה לפתוח פרויקט. אפשר לבקש מהמשרד.</p>
        )}
        {access.data?.canCreate && (
          <>
            <Section title="סוג הפרויקט" icon={storage ? BatteryCharging : business ? Building2 : PartyPopper}>
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="סוג הפרויקט">
                {KINDS.map((k) => (
                  <button
                    key={k.type}
                    type="button"
                    role="radio"
                    aria-checked={d.type === k.type}
                    onClick={() => pickType(k.type)}
                    className={cn(
                      "flex min-h-[3.25rem] items-center gap-2 rounded-2xl border-2 px-3 py-3 text-start text-[15px] font-bold transition-colors",
                      d.type === k.type ? "border-primary bg-primary/5" : "border-border bg-card text-muted-foreground",
                    )}
                  >
                    <k.icon className="h-5 w-5 shrink-0" /> {k.label}
                  </button>
                ))}
              </div>
            </Section>
            <Section title="פתיחה">
              <Field label={storage ? "שם האתר" : business ? "שם העסק" : "שם האירוע"}>
                <Input value={d.title} maxLength={200} onChange={(e) => setD({ ...d, title: e.target.value })}
                  placeholder={storage ? 'למשל: מתנ"ס נינה, הרצליה' : business ? "למשל: היכל התרבות קריית משה, רחובות" : "למשל: פסטיבל קיץ בפארק"} />
              </Field>
              {planOnly ? (
                <Hint>{storage ? "מזמינים תוכנית בטיחות למערכת אגירה." : "מזמינים תוכנית בטיחות לרישוי עסקים."}</Hint>
              ) : (
                <Field label="מה מזמינים?" hint="אפשר את שניהם. אז התוכנית והאוגדן נבדקים יחד.">
                  <div className="grid grid-cols-2 gap-2">
                    <Check variant="tile" checked={d.plan} onChange={(on) => setD({ ...d, plan: on })}>תוכנית בטיחות</Check>
                    <Check variant="tile" checked={d.binder} onChange={(on) => setD({ ...d, binder: on })}>אוגדן בטיחות</Check>
                  </div>
                </Field>
              )}
            </Section>
            <button className={CTA} onClick={create} disabled={busy}>
              {busy && <Loader2 className="h-5 w-5 animate-spin" />} פתיחת הפרויקט
            </button>
            <Hint className="text-center">
              הפרויקט נשמר כטיוטה. אחר כך ממלאים את הטופס מסך אחרי מסך (כל שינוי נשמר לבד), מוסיפים קבצים ושולחים לבדיקה.
            </Hint>
          </>
        )}
      </div>
    </AppShell>
  );
}

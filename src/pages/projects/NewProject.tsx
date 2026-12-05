/**
 * Opening a project. Stage 4 opens one type: a mass event. The project starts
 * as a draft, so the worker can add files and only then send it.
 */
import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, PartyPopper } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { PageHeader, Section } from "@/components/ds";
import { createProject, MASS_EVENT, setDetails } from "@/lib/projects/api";
import { uuid } from "@/lib/projects/files";
import { cleanForm, DetailsForm, emptyForm } from "./DetailsForm";
import { CTA, errorText, Problem, Spinner, useProjectsAccess } from "./shared";

export default function NewProject() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const access = useProjectsAccess();
  const [form, setForm] = useState(emptyForm());
  const [busy, setBusy] = useState(false);
  // One id for this form: a second tap, or a retry after a bad connection,
  // returns the same project instead of opening another.
  const requestId = useRef(uuid());

  async function create() {
    const d = cleanForm(form);
    if (!d.base.title) {
      toast.error("צריך שם לאירוע");
      return;
    }
    setBusy(true);
    try {
      let p = await createProject(requestId.current, MASS_EVENT, d.base);
      // A retry returns the same project; its details are set again, same values.
      if (Object.keys(d.event).length > 0) p = await setDetails(p, d.event);
      await qc.invalidateQueries({ queryKey: ["projects"] });
      navigate(`/projects/${p.id}`, { replace: true });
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
            <Section title="סוג הפרויקט" icon={PartyPopper}>
              <div className="rounded-2xl border-2 border-primary bg-primary/5 px-4 py-3 text-[15px] font-bold">
                תוכנית בטיחות לאירוע המוני
              </div>
            </Section>
            <Section title="פרטי חובה ומלל חופשי">
              <DetailsForm value={form} onChange={setForm} showInstructionsHint isOwner={!!access.data?.isOwner} />
            </Section>
            <button className={CTA} onClick={create} disabled={busy}>
              {busy && <Loader2 className="h-5 w-5 animate-spin" />} פתיחת הפרויקט
            </button>
            <p className="text-center text-xs text-muted-foreground">
              הפרויקט נשמר כטיוטה. אחר כך מוסיפים תוכנית בסיס והוראות שרטוט, ושולחים לבדיקה.
            </p>
          </>
        )}
      </div>
    </AppShell>
  );
}

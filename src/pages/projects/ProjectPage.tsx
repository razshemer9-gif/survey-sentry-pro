/**
 * One project. Three kinds of information, each in its own place:
 * 1. פרטי חובה ומלל חופשי (the intake form's lines),
 * 2. תוכנית בסיס (what the drawing is drawn on),
 * 3. הוראות שרטוט (what to draw: marks, photos, sketches, text).
 * Then questions from the office, messages and "send for review". The owner
 * sees the same, and below it the management panel.
 *
 * While a required detail is missing, the list of what is missing is shown at
 * the top and the project cannot be sent or approved for drawing (the
 * database refuses it too).
 */
import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ClipboardCheck, Info, Loader2, MapPinned, Pencil, RefreshCw, Send } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { Hint, PageHeader, Section } from "@/components/ds";
import {
  getProject, listFiles, listMessages, missingEssentials, setDetails, setStatus, updateDetails, workerLabel,
  type EventDetails, type Project,
} from "@/lib/projects/api";
import { OWNER_STATUS, shortDate, workerCanAddFiles } from "@/lib/projects/labels";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import { cleanForm, DetailsForm, formOf, PLACEMENTS, type FormValue } from "./DetailsForm";
import { BaseSection, DocsSection, InstructionsSection, OfficeFilesSection, SendToOffice, unsentCount } from "./FilesSection";
import { EventSummary } from "./EventProject";
import { isV2, wantsBinder } from "@/lib/projects/eventForm";
import { NotesSection, QuestionsSection } from "./MessagesSection";
import { OwnerPanel } from "./OwnerPanel";
import { StorageSummary } from "./StorageForm";
import { isStorage } from "@/lib/projects/storageForm";
import { BusinessSummary } from "./BusinessForm";
import { isBusiness } from "@/lib/projects/businessForm";
import { CTA, DANGER, errorText, Problem, QUIET, Spinner, StatusChip, useProjectsAccess } from "./shared";
import { SiteMapper } from "./SiteMapper";

/** Before drawing starts, the list matters; after, it is history. */
const BEFORE_DRAWING: Project["status"][] = ["draft", "submitted", "waiting_answers", "on_hold"];

export default function ProjectPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { user } = useAuth();
  const access = useProjectsAccess();
  const isOwner = !!access.data?.isOwner;

  // Polled: the office moves the project on its own (answers, versions).
  const project = useQuery({ queryKey: ["projects", "one", id], queryFn: () => getProject(id), enabled: !!id, refetchInterval: 20_000 });
  const p = project.data ?? null;
  // Polled too: "received at the office" changes a file, not the project.
  const files = useQuery({ queryKey: ["projects", "files", id, p?.row_version], queryFn: () => listFiles(id), enabled: !!p, refetchInterval: 20_000 });
  const messages = useQuery({ queryKey: ["projects", "messages", id, p?.row_version], queryFn: () => listMessages(id), enabled: !!p });
  const label = useQuery({ queryKey: ["projects", "label", id, p?.row_version, messages.dataUpdatedAt], queryFn: () => workerLabel(id), enabled: !!p && !isOwner });
  const missing = useQuery({
    queryKey: ["projects", "missing", id, p?.row_version, files.dataUpdatedAt],
    queryFn: () => missingEssentials(id),
    enabled: !!p,
  });

  const [textDirty, setTextDirty] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["projects"] });
  };

  const isRequester = !!p && !!user && p.created_by === user.id;
  const canEdit = !!p && ((isOwner && !["closed", "cancelled"].includes(p.status)) || (isRequester && p.status === "draft"));
  const canAddFiles = !!p && (isOwner ? !["closed", "cancelled"].includes(p.status) : workerCanAddFiles(p.status));
  const fileList = files.data ?? [];
  // Unknown (still loading) counts as "not ready": never unlock a button on a guess.
  const missingList = missing.data ?? (missing.isSuccess ? [] : null);

  return (
    <AppShell>
      <PageHeader
        title={p?.title ?? "פרויקט"}
        subtitle={p ? <span dir="ltr">{p.code}</span> : undefined}
        onBack={() => navigate("/projects")}
        backLabel="חזרה לפרויקטים"
        actions={
          <button onClick={refresh} className="toolbar-action grid h-10 w-10 place-items-center rounded-full transition-colors" aria-label="רענון">
            <RefreshCw className={cn("h-4 w-4", project.isFetching && "animate-spin")} />
          </button>
        }
      />
      <div className="ds-stack px-4 pt-4 pb-8" dir="rtl">
        {project.isLoading && <Spinner />}
        {project.error && <Problem error={project.error} />}
        {project.isSuccess && !p && <p className="py-10 text-center text-sm text-muted-foreground">הפרויקט לא נמצא או שאין גישה אליו.</p>}

        {p && (
          <>
            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground">מצב:</span>
              <StatusChip tone="neutral">{isOwner ? OWNER_STATUS[p.status] : label.data ?? "…"}</StatusChip>
            </div>

            {!isV2(p.details) && !isStorage(p) && !isBusiness(p) && BEFORE_DRAWING.includes(p.status) && missingList && missingList.length > 0 && <MissingList items={missingList} />}

            <QuestionsSection project={p} messages={messages.data ?? []} files={fileList} isOwner={isOwner} onChanged={refresh} />

            {isBusiness(p) ? (
              <BusinessSummary
                p={p}
                files={fileList}
                missing={BEFORE_DRAWING.includes(p.status) ? missingList : []}
                canEdit={canEdit}
                isOwner={isOwner}
                unsent={unsentCount(fileList)}
                onChanged={refresh}
                startEditing={!isOwner && isRequester && p.status === "draft"}
              />
            ) : isStorage(p) ? (
              <StorageSummary
                p={p}
                files={fileList}
                missing={BEFORE_DRAWING.includes(p.status) ? missingList : []}
                canEdit={canEdit}
                isOwner={isOwner}
                unsent={unsentCount(fileList)}
                onChanged={refresh}
                startEditing={!isOwner && isRequester && p.status === "draft"}
              />
            ) : isV2(p.details) ? (
              <EventSummary
                p={p}
                files={fileList}
                missing={BEFORE_DRAWING.includes(p.status) ? missingList : []}
                canEdit={canEdit}
                isOwner={isOwner}
                canSeeIds={isOwner || isRequester}
                unsent={unsentCount(fileList)}
                onChanged={refresh}
                startEditing={!isOwner && isRequester && p.status === "draft"}
              />
            ) : (
              <DetailsSection p={p} canEdit={canEdit} isOwner={isOwner} onSaved={refresh} />
            )}

            {canAddFiles && (
              <button className={CTA} onClick={() => setMapOpen(true)}>
                <MapPinned className="h-5 w-5" /> תוכנית בסיס וסימון בשטח
              </button>
            )}
            {mapOpen && <SiteMapper project={p} userId={user?.id} files={fileList} onClose={() => setMapOpen(false)} onSaved={refresh} />}

            <BaseSection project={p} files={fileList} canAdd={canAddFiles} onChanged={refresh} />

            <InstructionsSection project={p} files={fileList} canAdd={canAddFiles} canEditText={canEdit} onChanged={refresh} onTextDirty={setTextDirty} />

            {isV2(p.details) && wantsBinder(p.details) && <DocsSection project={p} files={fileList} canAdd={canAddFiles} onChanged={refresh} />}

            <SendToOffice project={p} files={fileList} onChanged={refresh} />

            {isOwner && <OfficeFilesSection files={fileList} />}

            <NotesSection project={p} messages={messages.data ?? []} onChanged={refresh} />

            {!isOwner && isRequester && <WorkerActions p={p} missing={missingList} textDirty={textDirty} unsent={unsentCount(fileList)} onChanged={refresh} />}

            {isOwner && <OwnerPanel project={p} files={fileList} messages={messages.data ?? []} missing={missingList ?? ["…"]} unsent={unsentCount(fileList)} onChanged={refresh} />}
          </>
        )}
      </div>
    </AppShell>
  );
}

function MissingList({ items }: { items: string[] }) {
  return (
    <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3 dark:border-amber-500/40 dark:bg-amber-500/10" role="status">
      <p className="flex items-center gap-1.5 text-sm font-bold text-amber-900 dark:text-amber-200">
        <ClipboardCheck className="h-4 w-4" /> חסר לפני שאפשר להתחיל לשרטט:
      </p>
      <ul className="mt-1.5 list-disc space-y-0.5 ps-5 text-sm text-amber-900 dark:text-amber-200">
        {items.map((m) => <li key={m}>{m}</li>)}
      </ul>
    </div>
  );
}

const YN: Record<string, string> = { yes: "כן", no: "לא" };
const PLACE_HE: Record<string, string> = { marked: "מסומן בהוראות", you_place: "המשרד ימקם", none: "לא לשרטט (החלטת המשרד)" };

function DetailsSection({ p, canEdit, isOwner, onSaved }: { p: Project; canEdit: boolean; isOwner: boolean; onSaved: () => void }) {
  // The project as it was when editing began: its row_version guards against
  // overwriting a change someone else saved meanwhile.
  const [editing, setEditing] = useState<{ form: FormValue; from: Project } | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!editing) return;
    const d = cleanForm(editing.form);
    if (!d.base.title) {
      toast.error("צריך שם לאירוע");
      return;
    }
    setBusy(true);
    try {
      const after = await updateDetails(editing.from, d.base);
      // The written instructions live in the same store; keep them as they are.
      const event: EventDetails = { ...d.event, instructions_text: after.details?.instructions_text };
      if (!event.instructions_text) delete event.instructions_text;
      await setDetails(after, event);
      setEditing(null);
      toast.success("הפרטים נשמרו");
      onSaved();
    } catch (err) {
      toast.error(errorText(err));
      onSaved();
    } finally {
      setBusy(false);
    }
  }

  if (editing) {
    return (
      <Section title="פרטי חובה ומלל חופשי" icon={Info}>
        <DetailsForm value={editing.form} isOwner={isOwner} onChange={(form) => setEditing({ ...editing, form })} />
        <div className="grid grid-cols-2 gap-2">
          <button className={QUIET} onClick={save} disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} שמירה</button>
          <button className={QUIET} onClick={() => setEditing(null)} disabled={busy}>ביטול</button>
        </div>
      </Section>
    );
  }

  const d = p.details ?? {};
  const row = (k: string, v: React.ReactNode) => (
    <div key={k} className="flex gap-3 text-sm">
      <dt className="w-28 shrink-0 text-muted-foreground">{k}</dt>
      <dd className="min-w-0 flex-1 whitespace-pre-wrap font-semibold" dir="auto">{v}</dd>
    </div>
  );
  const unknown = <span className="font-normal text-muted-foreground">לא ידוע</span>;
  const date = d.date_mode === "multi_year" ? "תוכנית רב שנתית" : p.event_date ? shortDate(p.event_date) : unknown;

  return (
    <Section
      title="פרטי חובה ומלל חופשי"
      icon={Info}
      actions={canEdit ? (
        <button className="flex min-h-11 items-center gap-1 px-2 text-sm font-bold text-primary" onClick={() => setEditing({ form: formOf(p), from: p })}>
          <Pencil className="h-3.5 w-3.5" /> עריכה
        </button>
      ) : undefined}
    >
      <dl className="space-y-2">
        {row("סוג", "אירוע המוני")}
        {row("כתובת", p.site_address ?? unknown)}
        {row("מועד", date)}
        {row("כמות קהל", p.expected_attendance != null ? p.expected_attendance.toLocaleString("he-IL") : unknown)}
        {d.uses && row("לפי שימוש", d.uses)}
        {row("במה", d.stage ? `${YN[d.stage]}${d.stage === "yes" ? ` · ${d.stage_details ?? "מידות ומיקום: לא ידוע"}` : ""}` : unknown)}
        {row("כריזה", d.pa ? YN[d.pa] : unknown)}
        {row("תאורת חירום", d.emergency_lighting ? YN[d.emergency_lighting] : unknown)}
        {PLACEMENTS.map((pl) => row(pl.label, d[pl.key] ? PLACE_HE[d[pl.key] as string] : unknown))}
        {row("מלל חופשי", p.notes ?? unknown)}
      </dl>
    </Section>
  );
}

function WorkerActions({ p, missing, textDirty, unsent, onChanged }: {
  p: Project; missing: string[] | null; textDirty: boolean; unsent: number; onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const blocked = missing === null || missing.length > 0 || textDirty;

  async function go(to: Project["status"], confirmText?: string) {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true);
    try {
      await setStatus(p, to);
      toast.success(to === "submitted" ? "הפרויקט נשלח לבדיקה" : to === "draft" ? "הפרויקט חזר לטיוטה" : "הטיוטה בוטלה");
      onChanged();
    } catch (err) {
      toast.error(errorText(err));
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  if (p.status === "draft") {
    return (
      <div className="space-y-2">
        {missing && missing.length > 0 && <Hint>אפשר לשלוח לבדיקה אחרי שמשלימים את מה שחסר (ברשימה למעלה).</Hint>}
        {textDirty && <Hint>יש הוראות בכתב שעוד לא נשמרו. שמרו אותן קודם.</Hint>}
        {unsent > 0 && <Hint>{unsent === 1 ? "קובץ אחד עוד לא התקבל" : `${unsent} קבצים עוד לא התקבלו`} במשרד. אחרי השליחה לבדיקה, העבירו אותם בכפתור "העברת הקבצים למשרד".</Hint>}
        <button className={CTA} disabled={busy || blocked} onClick={() => go("submitted")}>
          {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />} שליחה לבדיקה
        </button>
        <button className={DANGER} disabled={busy} onClick={() => go("cancelled", "לבטל את הטיוטה?")}>ביטול הטיוטה</button>
      </div>
    );
  }
  if (p.status === "submitted") {
    return (
      <div className="space-y-2">
        <Hint>הפרויקט נשלח. אם צריך לתקן פרטים, אפשר להחזיר אותו לטיוטה.</Hint>
        <button className={QUIET} disabled={busy} onClick={() => go("draft")}>החזרה לטיוטה לעריכה</button>
      </div>
    );
  }
  return null;
}

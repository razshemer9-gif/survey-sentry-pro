/**
 * One project. The worker: details, files (with markup and voice), questions
 * from the office, messages, and "send for review". The owner: the same, and
 * below it the management panel.
 */
import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Info, Loader2, Pencil, RefreshCw, Send } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { Hint, PageHeader, Section } from "@/components/ds";
import {
  getProject, listFiles, listMessages, setStatus, updateDetails, workerLabel, type Project, type ProjectDetails,
} from "@/lib/projects/api";
import { OWNER_STATUS, shortDate, workerCanAddFiles } from "@/lib/projects/labels";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import { cleanDetails, DetailsForm } from "./DetailsForm";
import { FilesSection } from "./FilesSection";
import { NotesSection, QuestionsSection } from "./MessagesSection";
import { OwnerPanel } from "./OwnerPanel";
import { CTA, DANGER, errorText, Problem, QUIET, Spinner, StatusChip, useProjectsAccess } from "./shared";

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
  const files = useQuery({ queryKey: ["projects", "files", id, p?.row_version], queryFn: () => listFiles(id), enabled: !!p });
  const messages = useQuery({ queryKey: ["projects", "messages", id, p?.row_version], queryFn: () => listMessages(id), enabled: !!p });
  const label = useQuery({ queryKey: ["projects", "label", id, p?.row_version, messages.dataUpdatedAt], queryFn: () => workerLabel(id), enabled: !!p && !isOwner });

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["projects"] });
  };

  const isRequester = !!p && !!user && p.created_by === user.id;
  const canEdit = !!p && ((isOwner && !["closed", "cancelled"].includes(p.status)) || (isRequester && p.status === "draft"));
  const canAddFiles = !!p && (isOwner ? !["closed", "cancelled"].includes(p.status) : workerCanAddFiles(p.status));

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

            <QuestionsSection project={p} messages={messages.data ?? []} isOwner={isOwner} onChanged={refresh} />

            <DetailsSection p={p} canEdit={canEdit} onSaved={refresh} />

            <FilesSection project={p} files={files.data ?? []} canAdd={canAddFiles} onChanged={refresh} />

            <NotesSection project={p} messages={messages.data ?? []} onChanged={refresh} />

            {!isOwner && isRequester && <WorkerActions p={p} filesCount={(files.data ?? []).length} onChanged={refresh} />}

            {isOwner && <OwnerPanel project={p} files={files.data ?? []} messages={messages.data ?? []} onChanged={refresh} />}
          </>
        )}
      </div>
    </AppShell>
  );
}

function DetailsSection({ p, canEdit, onSaved }: { p: Project; canEdit: boolean; onSaved: () => void }) {
  const [editing, setEditing] = useState<ProjectDetails | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!editing) return;
    const d = cleanDetails(editing);
    if (!d.title) {
      toast.error("צריך שם לאירוע");
      return;
    }
    setBusy(true);
    try {
      await updateDetails(p, d);
      setEditing(null);
      toast.success("הפרטים נשמרו");
      onSaved();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  if (editing) {
    return (
      <Section title="פרטי האירוע" icon={Info}>
        <DetailsForm value={editing} onChange={setEditing} />
        <div className="grid grid-cols-2 gap-2">
          <button className={QUIET} onClick={save} disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} שמירה</button>
          <button className={QUIET} onClick={() => setEditing(null)}>ביטול</button>
        </div>
      </Section>
    );
  }

  const row = (k: string, v: React.ReactNode) => (
    <div className="flex gap-3 text-sm">
      <dt className="w-28 shrink-0 text-muted-foreground">{k}</dt>
      <dd className="min-w-0 flex-1 whitespace-pre-wrap font-semibold">{v}</dd>
    </div>
  );
  const unknown = <span className="font-normal text-muted-foreground">לא ידוע</span>;

  return (
    <Section
      title="פרטי האירוע"
      icon={Info}
      actions={canEdit ? (
        <button
          className="flex items-center gap-1 text-xs font-bold text-primary"
          onClick={() => setEditing({ title: p.title, site_address: p.site_address, event_date: p.event_date, expected_attendance: p.expected_attendance, notes: p.notes })}
        >
          <Pencil className="h-3.5 w-3.5" /> עריכה
        </button>
      ) : undefined}
    >
      <dl className="space-y-2">
        {row("סוג", "אירוע המוני")}
        {row("מקום", p.site_address ?? unknown)}
        {row("תאריך", p.event_date ? shortDate(p.event_date) : unknown)}
        {row("משתתפים", p.expected_attendance != null ? p.expected_attendance.toLocaleString("he-IL") : unknown)}
        {row("הערות", p.notes ?? unknown)}
      </dl>
    </Section>
  );
}

function WorkerActions({ p, filesCount, onChanged }: { p: Project; filesCount: number; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);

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
        {filesCount === 0 && <Hint>כדאי לצרף לפחות תוכנית בסיס או סימון לפני השליחה.</Hint>}
        <button className={CTA} disabled={busy} onClick={() => go("submitted")}>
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

/**
 * One project (owner, 18.12.2026: "I can't find my way in the projects, too much text; as few screens as possible").
 * The same shape for both readers, on one screen:
 *
 *   1. one card: where the project stands, whose move it is, and what to do now (what is missing sits beside the
 *      button it holds back);
 *   2. three rows, each opening a screen of its own: the form, the files, questions and messages. The owner's
 *      versions and corrections are a fourth row (OwnerPanel).
 *
 * While a required detail is missing the project cannot be sent or approved for drawing (the database refuses it
 * too). A worker reads only the label the database gives him; versions, corrections and the log are never his.
 */
import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ClipboardList, Info, Loader2, MessageSquare, Paperclip, Pencil, RefreshCw, Send, XCircle } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { PageHeader, Section } from "@/components/ds";
import {
  getProject, listFiles, listMessages, missingEssentials, setDetails, setStatus, updateDetails, workerLabel,
  type EventDetails, type Project, type ProjectFile, type ProjectMessage,
} from "@/lib/projects/api";
import { ago, BEFORE_DRAWING, categoryOf, shortDate, TYPE_LABEL, WORKER_STAGES, workerCanAddFiles, workerStage } from "@/lib/projects/labels";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import { cleanForm, DetailsForm, formOf, PLACEMENTS, type FormValue } from "./DetailsForm";
import { BaseSection, DocsSection, InstructionsSection, SendToOffice, unsentCount } from "./FilesSection";
import { EventSummary, ResumeForm } from "./EventProject";
import { isV2, wantsBinder } from "@/lib/projects/eventForm";
import { NotesSection, QuestionsSection, questionsFor } from "./MessagesSection";
import { filesLine, OwnerView } from "./OwnerPanel";
import { StorageSummary } from "./StorageForm";
import { isStorage } from "@/lib/projects/storageForm";
import { BusinessSummary } from "./BusinessForm";
import { isBusiness } from "@/lib/projects/businessForm";
import { CardLink, HeaderMenu, HubCard, MapButton, MissingBox, RowList, Sheets, useSheet, type MenuItem, type Row } from "./ProjectLayout";
import { CTA, errorText, Problem, QUIET, SEND, Spinner, useProjectsAccess } from "./shared";
import { SiteMapper } from "./SiteMapper";
import { savedMaps } from "@/lib/projects/siteSaved";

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
  const [map, setMap] = useState<{ resume?: string } | null>(null);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["projects"] });
  };

  if (!p) {
    return (
      <AppShell>
        <PageHeader title="פרויקט" onBack={() => navigate("/projects")} backLabel="חזרה לפרויקטים" />
        <div className="ds-stack px-4 pt-4 pb-8" dir="rtl">
          {project.isLoading && <Spinner />}
          {project.error && <Problem error={project.error} />}
          {project.isSuccess && <p className="py-10 text-center text-sm text-muted-foreground">הפרויקט לא נמצא או שאין גישה אליו.</p>}
        </div>
      </AppShell>
    );
  }

  const isRequester = !!user && p.created_by === user.id;
  const canEdit = (isOwner && !["closed", "cancelled"].includes(p.status)) || (isRequester && p.status === "draft");
  const canAddFiles = isOwner ? !["closed", "cancelled"].includes(p.status) : workerCanAddFiles(p.status);
  const fileList = files.data ?? [];
  const messageList = messages.data ?? [];
  // Unknown (still loading) counts as "not ready": never unlock a button on a guess.
  const missingList = missing.data ?? (missing.isSuccess ? [] : null);
  const unsent = unsentCount(fileList);

  // The parts both readers see. Each is built once and stays mounted inside its (closed) screen.
  const details = <DetailsPanel p={p} missing={missingList} canEdit={canEdit} isOwner={isOwner} isRequester={isRequester} onChanged={refresh} />;
  // Every file in one screen: what is waiting to reach the office first, then the site map, the base plan, the
  // drawing instructions and the binder's documents. The site map's photo and marks join the base plan.
  const filesPanel = (
    <>
      <SendToOffice project={p} files={fileList} onChanged={refresh} />
      {canAddFiles && <MapButton onClick={() => setMap({})} saved={savedMaps(fileList).length > 0} />}
      <BaseSection project={p} files={fileList} canAdd={canAddFiles} onChanged={refresh} onOpenMap={(resume) => setMap({ resume })} />
      <InstructionsSection project={p} files={fileList} canAdd={canAddFiles} canEditText={canEdit} onChanged={refresh} onTextDirty={setTextDirty} />
      {isV2(p.details) && wantsBinder(p.details) && <DocsSection project={p} files={fileList} canAdd={canAddFiles} onChanged={refresh} />}
    </>
  );
  const notes = <NotesSection project={p} messages={messageList} onChanged={refresh} isOwner={isOwner} />;

  return (
    <AppShell>
      {isOwner ? (
        <OwnerView
          project={p} files={fileList} messages={messageList} missing={missingList} unsent={unsent} onChanged={refresh}
          fetching={project.isFetching} ownDraft={isRequester}
          panels={{ details, files: filesPanel, notes }}
        />
      ) : (
        <WorkerView
          p={p} files={fileList} messages={messageList} missing={missingList} label={label.data ?? null} isRequester={isRequester}
          textDirty={textDirty} unsent={unsent} onChanged={refresh} fetching={project.isFetching}
          panels={{ details, files: filesPanel, notes }}
        />
      )}
      {/* Full screen, over everything: a closed screen must never hide it. */}
      {map && <SiteMapper project={p} userId={user?.id} resume={map.resume} onClose={() => setMap(null)} onSaved={refresh} />}
    </AppShell>
  );
}

/** The intake form as it was filled, by the kind of project. */
function DetailsPanel({ p, missing, canEdit, isOwner, isRequester, onChanged }: {
  p: Project; missing: string[] | null; canEdit: boolean; isOwner: boolean; isRequester: boolean; onChanged: () => void;
}) {
  const startEditing = !isOwner && isRequester && p.status === "draft";
  if (isBusiness(p)) return <BusinessSummary p={p} canEdit={canEdit} startEditing={startEditing} />;
  if (isStorage(p)) return <StorageSummary p={p} canEdit={canEdit} startEditing={startEditing} />;
  if (isV2(p.details)) {
    return (
      <EventSummary
        p={p} missing={BEFORE_DRAWING.includes(p.status) ? missing : []} canEdit={canEdit} isOwner={isOwner}
        canSeeIds={isOwner || isRequester} onChanged={onChanged} startEditing={startEditing}
      />
    );
  }
  return <DetailsSection p={p} canEdit={canEdit} isOwner={isOwner} onSaved={onChanged} />;
}

/** What a worker reads when nothing waits for him, by the label the database gave him. */
const WORKER_GUIDE: Record<string, string> = {
  "נשלח לבדיקה": "הבקשה מחכה לאישור המשרד.",
  "מוכן למסירה": "התוכנית מוכנה למסירה.",
  "נמסר": "הפרויקט נמסר.",
  "מושהה": "הפרויקט מושהה כרגע.",
  "בוטל": "הפרויקט בוטל ונשאר לקריאה בלבד.",
};

const count = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`);

/**
 * A worker's page of one project: the plain label the database gives him, what he has to do now (finish the
 * draft and send it, or answer the office's questions), and three rows: the form, the files, questions and messages.
 */
function WorkerView({ p, files, messages, missing, label, isRequester, textDirty, unsent, onChanged, fetching, panels }: {
  p: Project; files: ProjectFile[]; messages: ProjectMessage[]; missing: string[] | null;
  /** The database's `worker_label`; null while it loads. */
  label: string | null;
  isRequester: boolean; textDirty: boolean; unsent: number; onChanged: () => void; fetching: boolean;
  panels: { details: React.ReactNode; files: React.ReactNode; notes: React.ReactNode };
}) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);

  const draft = p.status === "draft" && isRequester;
  const sent = p.status === "submitted" && isRequester;
  const questions = questionsFor(messages, false);
  const openQ = questions.filter((q) => q.status === "open");
  const answered = questions.length - openQ.length;
  const blocked = missing === null || missing.length > 0 || textDirty;
  const live = files.filter((f) => f.transfer_state !== "cancelled" && f.role !== "markup_json");
  const baseCount = live.filter((f) => categoryOf(f.role) === "base").length;
  const noteCount = messages.filter((m) => m.kind === "note" && m.audience === "worker").length;
  const wizard = isV2(p.details) || isStorage(p) || isBusiness(p);
  const lacking = draft && missing ? missing.length : 0;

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

  const mine = draft || openQ.length > 0;
  const chip: [string, "neutral" | "attention" | "done" | "muted"] =
    label === null ? ["…", "neutral"]
    : mine ? ["התור שלך", "attention"]
    : label === "נמסר" || label === "מוכן למסירה" ? ["הסתיים", "done"]
    : label === "בוטל" || label === "מושהה" ? [label, "muted"]
    : label === "טיוטה" ? ["טיוטה", "neutral"]
    : ["אצל המשרד", "neutral"];
  const stage = workerStage(label);

  const rows: Row[] = [
    {
      id: "details", label: "טופס", icon: ClipboardList, tone: lacking > 0 ? "warn" : undefined,
      detail: lacking > 0 ? `חסרים ${lacking}` : "מה שהוזן", panel: panels.details,
    },
    {
      id: "files", label: "קבצים", icon: Paperclip,
      tone: unsent > 0 || textDirty || (draft && baseCount === 0) ? "warn" : undefined,
      detail: textDirty ? "יש הוראות בכתב שלא נשמרו"
        : draft && baseCount === 0 && unsent === 0 ? "עוד אין תוכנית בסיס"
        : filesLine(live.length, unsent),
      panel: panels.files,
    },
    {
      id: "talk", label: "שאלות והודעות", icon: MessageSquare, badge: openQ.length,
      detail: openQ.length > 0 ? count(openQ.length, "שאלה אליך", "שאלות אליך")
        : noteCount > 0 ? count(noteCount, "הודעה אחת", "הודעות") : "אין",
      panel: (
        <>
          <QuestionsSection project={p} messages={messages} files={files} isOwner={false} onChanged={onChanged} only="open" />
          {panels.notes}
          {answered > 0 && <QuestionsSection project={p} messages={messages} files={files} isOwner={false} onChanged={onChanged} only="answered" />}
        </>
      ),
    },
  ];
  const sheet = useSheet(rows.map((r) => r.id));

  const menu: MenuItem[] = [
    { label: "רענון", icon: RefreshCw, onSelect: onChanged },
    ...(draft ? [{ label: "ביטול הטיוטה", icon: XCircle, onSelect: () => void go("cancelled", "לבטל את הטיוטה?"), disabled: busy, danger: true }] : []),
  ];

  return (
    <>
      <PageHeader
        title={p.title}
        subtitle={<>{TYPE_LABEL[p.type_code] ?? "פרויקט"} · <span dir="ltr">{p.code}</span></>}
        onBack={() => navigate("/projects")}
        backLabel="חזרה לפרויקטים"
        actions={menu.length > 1 ? <HeaderMenu items={menu} busy={fetching} /> : (
          <button onClick={onChanged} className="toolbar-action grid h-10 w-10 place-items-center rounded-full transition-colors" aria-label="רענון">
            <RefreshCw className={cn("h-4 w-4", fetching && "animate-spin")} />
          </button>
        )}
      />
      <div className="ds-stack px-4 pt-4 pb-8" dir="rtl">
        <HubCard chip={chip[0]} tone={chip[1]} title={label ?? "…"} meta={ago(p.updated_at)} stages={WORKER_STAGES} at={stage.at} done={stage.done}>
          {openQ.length > 0 && (
            <CardLink onClick={() => sheet.show("talk")}>
              <b>{count(openQ.length, "שאלה מחכה לתשובה שלך", "שאלות מחכות לתשובה שלך")}</b>
              <span className="block truncate font-normal">{openQ[0].body}</span>
            </CardLink>
          )}
          {draft && (
            <>
              <MissingBox title="חסר לפני השליחה:" items={missing ?? []} />
              {wizard && <ResumeForm p={p} prominent={false} />}
              {textDirty && <CardLink tone="warn" onClick={() => sheet.show("files")}>יש הוראות בכתב שעוד לא נשמרו</CardLink>}
              <button className={CTA} disabled={busy || blocked} onClick={() => go("submitted")}>
                {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />} שליחה לבדיקה
              </button>
            </>
          )}
          {sent && <button className={QUIET} disabled={busy} onClick={() => go("draft")}>החזרה לטיוטה לעריכה</button>}
          {!draft && !sent && openQ.length === 0 && (
            <p className="text-[15px] text-muted-foreground">{(label && WORKER_GUIDE[label]) ?? "אין כרגע מה לעשות. כשהמשרד יצטרך משהו, זה יופיע כאן."}</p>
          )}
          {unsent > 0 && (
            <CardLink tone="warn" onClick={() => sheet.show("files")}>
              {count(unsent, "קובץ אחד עוד לא במשרד", "קבצים עוד לא במשרד")}
            </CardLink>
          )}
        </HubCard>
        <RowList rows={rows} onOpen={sheet.show} />
      </div>
      <Sheets rows={rows} open={sheet.open} onClose={sheet.close} />
    </>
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
          <button className={SEND} onClick={save} disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} שמירה</button>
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

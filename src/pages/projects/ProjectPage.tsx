/**
 * One project (owner, 16.12.2026: "clean and clear, in one screen or two"). The same shape for both readers:
 *
 *   1. where the project stands and whose move it is,
 *   2. the one next step (what is missing sits beside the button it holds back),
 *   3. six tiles that fold: the form, the base plan, the drawing instructions, questions, messages, the transfer
 *      to the office. The owner's tiles hold what is his alone as well (OwnerPanel).
 *
 * While a required detail is missing the project cannot be sent or approved for drawing (the database refuses it
 * too). A worker reads only the label the database gives him; versions, corrections and the log are never his.
 */
import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ClipboardList, HelpCircle, Info, Loader2, Map as MapIcon, MapPinned, MessageSquare, PenLine, Pencil, RefreshCw, Send, Upload, XCircle } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { Hint, PageHeader, Section } from "@/components/ds";
import {
  getProject, listFiles, listMessages, missingEssentials, setDetails, setStatus, updateDetails, workerLabel,
  type EventDetails, type Project, type ProjectFile, type ProjectMessage,
} from "@/lib/projects/api";
import { ago, BEFORE_DRAWING, categoryOf, shortDate, TYPE_LABEL, WORKER_STAGES, workerCanAddFiles, workerStage } from "@/lib/projects/labels";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import { cleanForm, DetailsForm, formOf, PLACEMENTS, type FormValue } from "./DetailsForm";
import { BaseSection, DocsSection, InstructionsSection, SendToOffice, unsentCount } from "./FilesSection";
import { EventSummary, FilesOverview, ResumeForm } from "./EventProject";
import { isV2, wantsBinder } from "@/lib/projects/eventForm";
import { NotesSection, QuestionsSection, questionsFor } from "./MessagesSection";
import { OwnerView } from "./OwnerPanel";
import { StorageSummary } from "./StorageForm";
import { isStorage } from "@/lib/projects/storageForm";
import { BusinessSummary } from "./BusinessForm";
import { isBusiness } from "@/lib/projects/businessForm";
import { HeaderMenu, MissingBox, NextStep, StatusCard, TileGrid, type MenuItem, type Tile } from "./ProjectLayout";
import { CTA, errorText, Problem, QUIET, SEND, Spinner, useProjectsAccess } from "./shared";
import { SiteMapper } from "./SiteMapper";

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

  // The parts both readers see. Each is built once and stays mounted inside its (folded) tile.
  const details = <DetailsPanel p={p} missing={missingList} canEdit={canEdit} isOwner={isOwner} isRequester={isRequester} onChanged={refresh} />;
  // The site map (owner, 18.12.2026): its photo and marks join the base plan, so it opens from the files' tile.
  const base = (
    <>
      {canAddFiles && (
        <button className={CTA} onClick={() => setMapOpen(true)}>
          <MapPinned className="h-5 w-5" /> מפת האתר: מיקום וסימון על תצלום
        </button>
      )}
      <BaseSection project={p} files={fileList} canAdd={canAddFiles} onChanged={refresh} />
    </>
  );
  const instructions = (
    <>
      <InstructionsSection project={p} files={fileList} canAdd={canAddFiles} canEditText={canEdit} onChanged={refresh} onTextDirty={setTextDirty} />
      {isV2(p.details) && wantsBinder(p.details) && <DocsSection project={p} files={fileList} canAdd={canAddFiles} onChanged={refresh} />}
    </>
  );
  const send = <SendToOffice project={p} files={fileList} onChanged={refresh} />;
  const overview = <FilesOverview files={fileList} />;
  const notes = <NotesSection project={p} messages={messageList} onChanged={refresh} isOwner={isOwner} />;

  return (
    <AppShell>
      {isOwner ? (
        <OwnerView
          project={p} files={fileList} messages={messageList} missing={missingList} unsent={unsent} onChanged={refresh}
          fetching={project.isFetching} ownDraft={isRequester}
          panels={{ details, files: <>{base}{instructions}{send}{overview}</>, notes }}
        />
      ) : (
        <WorkerView
          p={p} files={fileList} messages={messageList} missing={missingList} label={label.data ?? null} isRequester={isRequester}
          textDirty={textDirty} unsent={unsent} onChanged={refresh} fetching={project.isFetching}
          panels={{ details, base, instructions, send: <>{send}{overview}</>, notes }}
        />
      )}
      {/* Full screen, outside the tiles: a folded tile must never hide it. */}
      {mapOpen && <SiteMapper project={p} userId={user?.id} onClose={() => setMapOpen(false)} onSaved={refresh} />}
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

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-2xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">{children}</p>;
}

/** What a worker reads when nothing waits for him, by the label the database gave him. */
const WORKER_GUIDE: Record<string, string> = {
  "נשלח לבדיקה": "הבקשה נשלחה ומחכה לאישור המשרד.",
  "מוכן למסירה": "התוכנית מוכנה למסירה.",
  "נמסר": "הפרויקט נמסר.",
  "מושהה": "הפרויקט מושהה כרגע.",
  "בוטל": "הפרויקט בוטל ונשאר לקריאה בלבד.",
};

/**
 * A worker's page of one project: the plain label the database gives him, what he has to do now (finish the
 * draft and send it, or answer the office's questions), and his six tiles.
 */
function WorkerView({ p, files, messages, missing, label, isRequester, textDirty, unsent, onChanged, fetching, panels }: {
  p: Project; files: ProjectFile[]; messages: ProjectMessage[]; missing: string[] | null;
  /** The database's `worker_label`; null while it loads. */
  label: string | null;
  isRequester: boolean; textDirty: boolean; unsent: number; onChanged: () => void; fetching: boolean;
  panels: { details: React.ReactNode; base: React.ReactNode; instructions: React.ReactNode; send: React.ReactNode; notes: React.ReactNode };
}) {
  const navigate = useNavigate();
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const draft = p.status === "draft" && isRequester;
  const sent = p.status === "submitted" && isRequester;
  const questions = questionsFor(messages, false);
  const openQ = questions.filter((q) => q.status === "open");
  const blocked = missing === null || missing.length > 0 || textDirty;
  const live = files.filter((f) => f.transfer_state !== "cancelled");
  const baseCount = live.filter((f) => categoryOf(f.role) === "base").length;
  const instructionCount = live.filter((f) => categoryOf(f.role) === "instructions" && f.role !== "markup_json").length;
  const noteCount = messages.filter((m) => m.kind === "note" && m.audience === "worker").length;
  const wizard = isV2(p.details) || isStorage(p) || isBusiness(p);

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

  const tiles: Tile[] = [
    {
      id: "details", label: "הטופס", icon: ClipboardList,
      tone: draft && missing && missing.length > 0 ? "warn" : undefined,
      note: draft && missing && missing.length > 0 ? `חסרים ${missing.length}` : "מה שהוזן",
      panel: panels.details,
    },
    {
      id: "base", label: "תוכנית בסיס", icon: MapIcon, value: baseCount, tone: draft && baseCount === 0 ? "warn" : undefined,
      note: baseCount > 0 ? "על מה משרטטים" : "עוד אין", panel: panels.base,
    },
    {
      id: "instructions", label: "הוראות שרטוט", icon: PenLine, value: instructionCount,
      tone: textDirty ? "warn" : undefined,
      note: textDirty ? "טקסט לא נשמר" : "מה לשרטט",
      panel: panels.instructions,
    },
    {
      id: "questions", label: "שאלות", icon: HelpCircle, value: questions.length, tone: openQ.length > 0 ? "attention" : undefined,
      note: openQ.length > 0 ? `${openQ.length} פתוחות` : questions.length > 0 ? "נענו" : "אין",
      panel: (
        <>
          {questions.length === 0 && <Empty>המשרד עוד לא שאל שאלות.</Empty>}
          {openQ.length > 0 && <Empty>השאלות הפתוחות מופיעות למעלה, ב"שאלות אליך".</Empty>}
          <QuestionsSection project={p} messages={messages} files={files} isOwner={false} onChanged={onChanged} only="answered" />
        </>
      ),
    },
    { id: "notes", label: "הודעות", icon: MessageSquare, value: noteCount, note: "עם המשרד", panel: panels.notes },
    {
      id: "send", label: "העברה למשרד", icon: Upload, value: unsent > 0 ? unsent : undefined, tone: unsent > 0 ? "warn" : undefined,
      note: unsent > 0 ? "עוד לא במשרד" : live.length > 0 ? "הכל התקבל" : "אין קבצים",
      panel: <>{unsent === 0 && <Empty>אין קבצים שמחכים להעברה.</Empty>}{panels.send}</>,
    },
  ];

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
        <StatusCard
          chip={chip[0]} tone={chip[1]} title={label ?? "…"} meta={<>עודכן {ago(p.updated_at)}</>}
          stages={WORKER_STAGES} at={stage.at} done={stage.done}
        />

        {/* Open questions ARE the next step: answered right here, not behind a tile. */}
        <QuestionsSection project={p} messages={messages} files={files} isOwner={false} onChanged={onChanged} only="open" />

        {draft ? (
          <NextStep>
            <p className="text-[15px] leading-relaxed">
              {missing && missing.length > 0 ? "משלימים את מה שחסר, ואז שולחים לבדיקה." : "כשהכל מוכן, שולחים את הבקשה למשרד."}
            </p>
            <MissingBox title="חסר לפני השליחה:" items={missing ?? []} />
            {wizard && missing && missing.length > 0 && <ResumeForm p={p} prominent={false} />}
            {textDirty && <Hint>יש הוראות בכתב שעוד לא נשמרו. שמרו אותן קודם (בקובייה "הוראות שרטוט").</Hint>}
            {unsent > 0 && <Hint>{unsent === 1 ? "קובץ אחד עוד לא התקבל" : `${unsent} קבצים עוד לא התקבלו`} במשרד. אחרי השליחה לבדיקה, העבירו אותם בקובייה "העברה למשרד".</Hint>}
            <button className={CTA} disabled={busy || blocked} onClick={() => go("submitted")}>
              {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />} שליחה לבדיקה
            </button>
            {missing && missing.length > 0 && <p className="text-center text-xs text-muted-foreground">הכפתור נפתח אחרי שמשלימים את מה שחסר.</p>}
          </NextStep>
        ) : (sent || unsent > 0 || openQ.length === 0) && (
          <NextStep title="מה קורה עכשיו">
            {sent ? (
              <>
                <p className="text-[15px] leading-relaxed">הבקשה נשלחה ומחכה לאישור המשרד. אם צריך לתקן פרטים, אפשר להחזיר אותה לטיוטה.</p>
                <button className={QUIET} disabled={busy} onClick={() => go("draft")}>החזרה לטיוטה לעריכה</button>
              </>
            ) : openQ.length === 0 && (
              <p className="text-[15px] leading-relaxed">{(label && WORKER_GUIDE[label]) ?? "אין כרגע מה לעשות. כשהמשרד יצטרך ממך משהו, זה יופיע כאן."}</p>
            )}
            {unsent > 0 && (
              <>
                <p className="rounded-2xl border border-amber-300 bg-amber-50 p-3 text-sm font-semibold text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200" role="status">
                  {unsent === 1 ? "קובץ אחד עוד לא התקבל" : `${unsent} קבצים עוד לא התקבלו`} במשרד.
                </p>
                <button className={QUIET} onClick={() => setPicked("send")}><Upload className="h-4 w-4" /> להעברה למשרד</button>
              </>
            )}
          </NextStep>
        )}

        <TileGrid tiles={tiles} open={picked} onOpen={setPicked} />
      </div>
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

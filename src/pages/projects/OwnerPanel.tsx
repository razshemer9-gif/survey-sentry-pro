/**
 * The owner's side of one project (owner, 18.12.2026: "too much text, as few screens as possible").
 *
 * The page is the same shape a worker sees: one card with where the project stands and what to do now, then a short
 * list whose rows open screens of their own. What is the owner's alone sits there: the moves only he makes (approve
 * to start, continue after answers, send to correction, ask for the final files, approve them, delivered, closed),
 * what waits for his decision (questions, findings, lesson proposals), versions and corrections. The two moves that
 * are not a "next step" (hold, cancel) and the log are in the header's menu, away from the button pressed every day.
 *
 * Shown only to the owner. The database refuses every one of these moves to anyone else anyway (set_status,
 * post_message, set_message_status).
 */
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Camera, ClipboardList, FileText, GitBranch, History, Lightbulb, Link2, Loader2, Mail, MessageCirclePlus, MessageSquare,
  Paperclip, PauseCircle, Plus, RefreshCw, Send, ShieldAlert, Trash2, Wrench, X, XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Check, Hint, PageHeader, Section } from "@/components/ds";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  approveFinal, attachFileToCorrection, bridgeStatus, deleteProject, finalBlockers, listApprovals, listBuildFiles, listBuildMails, listBuilds,
  listCorrectionFiles, listEvents, postMessage, setMessageStatus, setStatus, type Approval, type Build,
  type AnswerType, type FileRole, type Project, type ProjectFile, type ProjectMessage,
} from "@/lib/projects/api";
import { uuid } from "@/lib/projects/files";
import {
  ago, BEFORE_DRAWING, FINAL_MOVES, leaksInternal, OWNER_STAGES, OWNER_STATUS, ownerActions, ownerStage, ownerTurn, ROLE_LABEL, shortDate, TYPE_LABEL,
  type OwnerAction,
} from "@/lib/projects/labels";
import { cn } from "@/lib/utils";
import { addFileGetId, OfficeFilesSection, OpenProduct } from "./FilesSection";
import { isV2 } from "@/lib/projects/eventForm";
import { QuestionsSection, questionsFor } from "./MessagesSection";
import { CardLink, HeaderMenu, HubCard, MissingBox, RowList, Sheets, useSheet, type MenuItem, type Row } from "./ProjectLayout";
import { ProjectComputer } from "./ProjectComputer";
import { CTA, errorText, QUIET, SEND, StatusChip } from "./shared";

/** Files a final version of each product holds (the database checks the same). */
const FINAL_COUNT: Record<NonNullable<Build["product"]>, number> = { plan: 4, binder: 2, package: 6 };
const PRODUCT_HE: Record<NonNullable<Build["product"]>, string> = { plan: "תוכנית", binder: "אוגדן", package: "תוכנית + אוגדן" };
const FINDING_CAT: Record<string, string> = { required: "נדרש", recommendation: "המלצה", approval: "לאישורך", missing: "חסר" };

const EVENT_LABEL: Record<string, string> = {
  created: "נפתח", status: "שינוי מצב", details_updated: "עדכון פרטים", file_registered: "קובץ נוסף",
  file_received: "קובץ התקבל במשרד", file_hash_mismatch: "קובץ לא תקין", file_duplicate: "קובץ כפול",
  message: "הודעה", message_status: "עדכון הודעה", build: "גרסה", member: "שיוך עובד",
  correction_file: "קובץ קושר לתיקון", answer_file: "קובץ צורף לתשובה", file_cancelled: "קובץ הוסר",
  file_in_transit: "קובץ בדרך למשרד", permissions: "שינוי הרשאות", qualification: "הסמכה מקצועית",
  storage_mode: "שינוי שיטת שמירה", transit_deleted: "עותק זמני נמחק",
  approval: "אישור מקצועי של גרסה", approval_revoked: "האישור בוטל (נפתח מחדש)",
  product_mail: "עדכון מייל לתוצרים", product_mail_sent: "נשלח למייל",
};

/** Moves the database refuses while a required detail is missing. */
const GATED: Project["status"][] = ["submitted", "ready_for_work"];

/** Not a "next step": these two wait in the header's menu. */
const SIDE_MOVES: Project["status"][] = ["on_hold", "cancelled"];

/** One line under the status: what the owner is looking at, or what he is waiting for. */
const GUIDE: Record<Project["status"], string> = {
  draft: "הטיוטה עוד לא נשלחה למשרד.",
  submitted: "עבור על הפרטים והקבצים, ואשר את תחילת העבודה.",
  ready_for_work: "העבודה מאושרת. המחשב במשרד יתחיל לשרטט.",
  in_work: "המשרד משרטט. כשתהיה גרסה לבדיקה, היא תופיע כאן.",
  waiting_answers: "אחרי שכל השאלות נענו, ממשיכים בעבודה.",
  in_review: "פתח את הגרסה, ואז בחר איך ממשיכים.",
  corrections: "המשרד מתקן. הגרסה הבאה תחזור אליך לבדיקה.",
  final_requested: "המשרד מפיק את הקבצים הסופיים. הם יחזרו אליך לאישור.",
  awaiting_signoff: "בדוק את הקבצים הסופיים, ואשר.",
  approved: "הקבצים מאושרים. אחרי המסירה ללקוח, סמן כאן.",
  delivered: "הפרויקט נמסר ללקוח. אפשר לסגור אותו.",
  closed: "אפשר לפתוח אותו מחדש לתיקון.",
  on_hold: "שום דבר לא זז עד שמחדשים.",
  cancelled: "הפרויקט נשאר לקריאה בלבד.",
};

/** The status as a sentence; the three that the chip already says in one word get a fuller line. */
const statusTitle = (s: Project["status"]) =>
  s === "cancelled" ? "הפרויקט בוטל" : s === "closed" ? "הפרויקט סגור" : s === "on_hold" ? "הפרויקט מושהה" : OWNER_STATUS[s];

export interface OwnerProps {
  project: Project;
  files: ProjectFile[];
  messages: ProjectMessage[];
  /** Required details still missing (empty = complete; null = not known yet, so nothing is unlocked on a guess). */
  missing: string[] | null;
  /** Worker files the office has not verified yet. */
  unsent: number;
  onChanged: () => void;
}

/** Everything the owner's tiles read and every move he makes: loaded once, shared by the card, the tiles and the menu. */
export function useOwnerDesk({ project, files, messages, missing, unsent, onChanged }: OwnerProps) {
  const builds = useQuery({ queryKey: ["projects", "builds", project.id, project.row_version], queryFn: () => listBuilds(project.id) });
  const finalIds = (builds.data ?? []).filter((b) => b.kind === "final").map((b) => b.id);
  const buildFiles = useQuery({
    queryKey: ["projects", "build_files", project.id, finalIds.join(",")],
    queryFn: () => listBuildFiles(finalIds), enabled: finalIds.length > 0,
  });
  const approvals = useQuery({ queryKey: ["projects", "approvals", project.id, project.row_version], queryFn: () => listApprovals(project.id) });
  // Products by mail (owner, 12.12.2026): "נשלח למייל" with the date and the subject, next to each version.
  const mails = useQuery({ queryKey: ["projects", "build_mails", project.id, project.row_version], queryFn: () => listBuildMails(project.id) });
  const mailsOf = (b: Build) => (mails.data ?? []).filter((m) => m.build_id === b.id);
  const v2 = isV2(project.details);
  // Event form v2: everything that blocks the final approval now (missing data, open questions and findings, sync).
  const finalBlock = useQuery({
    queryKey: ["projects", "final_blockers", project.id, project.row_version, messages.length],
    queryFn: () => finalBlockers(project.id), enabled: v2,
  });
  const [noteFor, setNoteFor] = useState<OwnerAction | null>(null);
  const [busy, setBusy] = useState(false);

  const corrections = messages.filter((m) => m.kind === "correction");
  const lessons = messages.filter((m) => m.kind === "lesson");
  const findings = messages.filter((m) => m.kind === "finding");
  const actions = ownerActions(project.status, project.status_before_hold);
  // 5a: open blocking questions keep the plan from going final (the database refuses too).
  const blockers = messages.filter((m) => m.kind === "question" && m.blocking && m.status === "open");
  const blockedFinal = (a: OwnerAction) => FINAL_MOVES.includes(a.to) && blockers.length > 0;
  /** Unknown (still loading) counts as missing: never unlock a button on a guess. */
  const detailsMissing = missing === null || missing.length > 0;
  const locked = (a: OwnerAction) => busy || (GATED.includes(a.to) && detailsMissing) || blockedFinal(a);

  /** The latest final version: the only one that can be approved. */
  const latestFinal = [...(builds.data ?? [])].filter((b) => b.kind === "final").pop() ?? null;
  const filesOf = (b: Build) => (buildFiles.data ?? []).filter((f) => f.build_id === b.id);

  async function approve() {
    if (!latestFinal) { toast.error("אין גרסה סופית רשומה."); return; }
    const four = filesOf(latestFinal);
    const need = FINAL_COUNT[latestFinal.product ?? "plan"];
    if (four.length !== need) { toast.error(`לגרסה הסופית אין ${need} קבצים רשומים. רעננו את הדף.`); return; }
    if ((finalBlock.data ?? []).length > 0) { toast.error("אי אפשר לאשר עדיין: יש חסמים (ברשימה)."); return; }
    const list = four.map((f) => `• ${fileName(f.file_id)} (${fmtSize(f.size_bytes)}, ${f.sha256.slice(0, 8)})`).join("\n");
    if (!window.confirm(`לאשר את הגרסה הסופית #${latestFinal.build_no}?\n\n${list}\n\n`
      + "האישור נרשם על שמך ונעול לקבצים האלה בדיוק. כל שינוי אחרי האישור יחייב גרסה חדשה ואישור מחדש.")) return;
    setBusy(true);
    try {
      await approveFinal(project, latestFinal.id);
      toast.success(`גרסה #${latestFinal.build_no} אושרה`);
      onChanged();
    } catch (err) {
      toast.error(errorText(err));
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  async function move(a: OwnerAction, note?: string, items?: CorrItem[]) {
    if (a.to === "approved") return approve();
    if (a.confirm && !window.confirm(a.confirm)) return;
    // The return note goes to the worker: same rule as the office's questions.
    if (a.to === "draft" && note && leaksInternal(note)) {
      toast.error("ההערה לעובד כוללת מילה פנימית (למשל שם כלי או נתיב). נסחו מחדש.");
      return;
    }
    if (a.to === "ready_for_work" && unsent > 0
        && !window.confirm(`${unsent === 1 ? "קובץ אחד עוד לא התקבל" : `${unsent} קבצים עוד לא התקבלו`} במחשב המשרד. לאשר בכל זאת?`)) return;
    setBusy(true);
    try {
      // The move first: going to corrections opens the new round, and each
      // correction must belong to that round (the PC reads it from there).
      await setStatus(project, a.to, note);
      if ((a.to === "corrections" || a.to === "ready_for_work") && items) {
        // Each correction with its own photos, sent together (owner, 12.12.2026): the text, then its files.
        // Also with "continue with the answers": free corrections the owner noticed on the way (owner, 15.12.2026).
        let n = corrections.length, failed = 0;
        for (const it of items) {
          n += 1;
          const ref = `C${n}`;
          const id = await postMessage({ projectId: project.id, clientMsgId: uuid(), kind: "correction", audience: "owner", body: it.text.trim(), refCode: ref });
          for (const f of it.files) {
            const r = await addFileGetId(project, f, f.name || `תיקון-${ref}-${Date.now()}.jpg`, "correction_attachment", { note: `לתיקון ${ref}` });
            if (r.fileId && r.result !== "refused") await attachFileToCorrection(r.fileId, id); else failed += 1;
          }
        }
        if (failed) toast.error(failed === 1 ? "קובץ אחד לא צורף. אפשר לצרף אותו שוב ליד התיקון." : `${failed} קבצים לא צורפו. אפשר לצרף אותם שוב ליד התיקון.`);
      }
      if (a.to === "draft" && note) {
        await postMessage({ projectId: project.id, clientMsgId: uuid(), kind: "note", audience: "worker", body: note });
      }
      toast.success(OWNER_STATUS[a.to]);
      setNoteFor(null);
      onChanged();
    } catch (err) {
      toast.error(errorText(err));
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  async function mark(m: ProjectMessage, status: ProjectMessage["status"]) {
    try {
      await setMessageStatus(m.id, status);
      onChanged();
    } catch (err) {
      toast.error(errorText(err));
    }
  }

  const fileOf = (id: string | null) => files.find((f) => f.id === id);
  const fileName = (id: string) => fileOf(id)?.original_name ?? "קובץ";
  const approvalOf = (b: Build): Approval | undefined => (approvals.data ?? []).find((x) => x.build_id === b.id);

  return {
    project, files, messages, missing, v2,
    builds: builds.data ?? [], approvals: approvals.data ?? [], finalBlock: finalBlock.data ?? [],
    corrections, lessons, findings, actions, blockers, blockedFinal, locked, latestFinal,
    filesOf, mailsOf, fileOf, fileName, approvalOf,
    noteFor, setNoteFor, busy, move, mark,
  };
}

export type OwnerDesk = ReturnType<typeof useOwnerDesk>;

/**
 * What to do now, inside the status card: one filled button for what moves the project on, the other ways to
 * continue beside it, and what holds a button back written next to it. Writing corrections (or a note back to the
 * worker) takes the place over, with one clear "send" and an X to back out.
 */
export function OwnerNextStep({ desk, onShowDetails, onShowWaiting }: { desk: OwnerDesk; onShowDetails?: () => void; onShowWaiting?: () => void }) {
  const { project, noteFor, setNoteFor, busy, move, missing, blockers } = desk;
  // While the PC is switched off, an approved job starts nothing: say so where the owner is waiting for it.
  const bridge = useQuery({ queryKey: ["projects", "bridge_status"], queryFn: bridgeStatus, enabled: project.status === "ready_for_work" });

  if (noteFor) {
    const corr = noteFor.to === "corrections" || noteFor.to === "ready_for_work";
    return (
      <div className="space-y-3 border-t border-border/60 pt-3" aria-label={noteFor.label} role="group">
        <div className="flex items-center gap-2">
          <p className="min-w-0 flex-1 text-[17px] font-extrabold leading-snug">{noteFor.label}</p>
          <button
            type="button" aria-label="סגירה בלי לשלוח" disabled={busy} onClick={() => setNoteFor(null)}
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-border bg-card text-muted-foreground"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        {corr
          ? <CorrectionsBox busy={busy} optional={noteFor.to === "ready_for_work"}
              onSend={(items) => move(noteFor, items.map((it) => it.text.trim()).join("\n") || undefined, items)} />
          : <NoteBox busy={busy} onSend={(t) => move(noteFor, t)} />}
      </div>
    );
  }

  const steps = desk.actions.filter((a) => !SIDE_MOVES.includes(a.to));
  const primary = steps.find((a) => a.tone === "primary");
  const rest = steps.filter((a) => a !== primary);
  const press = (a: OwnerAction) => (a.askNote ? setNoteFor(a) : void move(a));
  const gatedHere = steps.some((a) => GATED.includes(a.to));
  const review = [...desk.builds].filter((b) => b.kind === "review").pop();
  const reviewFile = project.status === "in_review" && review ? desk.fileOf(review.review_file_id) : undefined;
  const finals = project.status === "awaiting_signoff" && desk.latestFinal ? desk.filesOf(desk.latestFinal) : [];
  const refs = blockers.map((b) => b.ref_code).filter(Boolean).join(", ");

  return (
    <>
      {/* Nothing to press: one quiet line says what happens next. */}
      {steps.length === 0 && <p className="text-[15px] text-muted-foreground">{GUIDE[project.status]}</p>}

      {project.status === "ready_for_work" && bridge.data && !bridge.data.on && (
        <p className="rounded-2xl border border-amber-300 bg-amber-50 p-3 text-sm font-semibold text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200" role="status">
          Shemer CAD כבוי, אז העבודה לא תתחיל לבד (המתג בתחתית רשימת הפרויקטים).
        </p>
      )}

      {reviewFile && review && (
        <div className="flex items-center gap-2 rounded-2xl border border-border/70 p-2.5">
          <FileText className="h-5 w-5 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate text-sm font-semibold" dir="auto">{reviewFile.original_name}</span>
          <span className="shrink-0 text-xs font-bold text-muted-foreground" dir="ltr">v{review.build_no}</span>
          <OpenProduct f={reviewFile} />
        </div>
      )}

      {finals.length > 0 && desk.latestFinal && (
        <ul className="divide-y divide-border/60 rounded-2xl border border-border/70">
          {finals.map((f) => {
            const file = desk.fileOf(f.file_id);
            return (
              <li key={f.role} className="flex items-center gap-2 p-2.5">
                <FileText className="h-5 w-5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate text-sm font-semibold" dir="auto">{desk.fileName(f.file_id)}</span>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{fmtSize(f.size_bytes)}</span>
                {file && <OpenProduct f={file} />}
              </li>
            );
          })}
        </ul>
      )}

      {gatedHere && missing && missing.length > 0 && (
        <MissingBox title="חסר לפני שאפשר להתחיל לעבוד:" items={missing} onOpen={onShowDetails} />
      )}

      {primary && (
        <button className={CTA} disabled={desk.locked(primary)} onClick={() => press(primary)}>
          {busy && <Loader2 className="h-5 w-5 animate-spin" />}
          {primary.label}
        </button>
      )}
      {/* Why a final move is closed, under it: the open questions themselves are linked at the top of the card. */}
      {steps.some(desk.blockedFinal) && (
        <p className="-mt-1 text-center text-xs font-semibold text-amber-800 dark:text-amber-200" role="status">
          נפתח אחרי מענה על {blockers.length === 1 ? "השאלה הפתוחה" : `${blockers.length} השאלות הפתוחות`}{refs && <> (<span dir="ltr">{refs}</span>)</>}
          {onShowWaiting && <> · <button type="button" className="font-bold underline underline-offset-2" onClick={onShowWaiting}>לשאלות</button></>}
        </p>
      )}
      {rest.length > 0 && (
        <div className={cn("grid gap-2", rest.length > 1 ? "grid-cols-2" : "grid-cols-1")}>
          {rest.map((a) => (
            <button key={a.to + a.label} className={cn(QUIET, rest.length > 1 && "px-1 text-[14px]")} disabled={desk.locked(a)} onClick={() => press(a)}>
              {a.label}
            </button>
          ))}
        </div>
      )}

      {/* Near the final approval, what blocks it sits by its button; before that, in "גרסאות ותיקונים". */}
      {SIGNOFF.includes(project.status) && <FinalBlockers desk={desk} />}
    </>
  );
}

/** The statuses where the final approval is the next thing. */
const SIGNOFF: Project["status"][] = ["final_requested", "awaiting_signoff"];

/** Everything that blocks the final approval now (event form v2: missing data, open questions and findings, sync). */
function FinalBlockers({ desk }: { desk: OwnerDesk }) {
  if (!desk.v2 || desk.finalBlock.length === 0 || ["closed", "cancelled"].includes(desk.project.status)) return null;
  return (
    <details className="rounded-2xl border border-border/70 bg-card px-3 py-2" open={desk.project.status === "awaiting_signoff"}>
      <summary className="flex min-h-9 cursor-pointer items-center gap-1.5 text-sm font-bold">
        <ShieldAlert className="h-4 w-4" /> חוסם אישור סופי ({desk.finalBlock.length})
      </summary>
      <ul className="mt-1 list-disc space-y-0.5 ps-5 text-sm">
        {desk.finalBlock.map((b, i) => <li key={b.code + i}>{b.text}</li>)}
      </ul>
    </details>
  );
}

/** Every version the office made, the final ones with their exact files. */
export function VersionsSection({ desk }: { desk: OwnerDesk }) {
  const { project, builds } = desk;
  return (
    <Section title="גרסאות" icon={GitBranch}>
      {builds.length === 0 && <Hint>עוד אין גרסאות.</Hint>}
      {builds.map((b) => {
        const review = desk.fileOf(b.review_file_id);
        return (
          <div key={b.id} className="rounded-2xl border border-border/70 p-3 text-sm">
            <div className="flex items-center gap-2">
              <span className="font-bold" dir="ltr">{b.kind === "review" ? `v${b.build_no}` : `סופי #${b.build_no}`}</span>
              {desk.v2 && b.product && <span className="text-xs text-muted-foreground">{PRODUCT_HE[b.product]}</span>}
              <span className="min-w-0 flex-1 truncate text-muted-foreground" dir="auto">{review?.original_name ?? ""}</span>
              {b.kind === "final" && <FinalChip build={b} approval={desk.approvalOf(b)} inForce={project.approved_build_id === b.id} />}
              <span className="text-xs text-muted-foreground">{shortDate(b.created_at)}</span>
            </div>
            {desk.mailsOf(b).map((m) => (
              <div key={m.sent_at} className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                <Mail className="h-3.5 w-3.5 shrink-0" />
                <span className="shrink-0">נשלח למייל {shortDate(m.sent_at)}</span>
                <span className="min-w-0 flex-1 truncate" dir="auto" title={m.subject}>· {m.subject}</span>
              </div>
            ))}
            {b.kind === "final" && desk.filesOf(b).length > 0 && (
              <ul className="mt-2 space-y-0.5 text-xs text-muted-foreground">
                {desk.filesOf(b).map((f) => (
                  <li key={f.role} className="flex gap-2">
                    <span className="min-w-0 flex-1 truncate" dir="auto">{desk.fileName(f.file_id)}</span>
                    <span className="tabular-nums">{fmtSize(f.size_bytes)}</span>
                    <span className="font-mono" dir="ltr" title={f.sha256}>{f.sha256.slice(0, 8)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
      {desk.approvals.length > 0 && (
        <Hint>אישור נעול לגרסה ולקבצים שלה. פתיחה מחדש מבטלת אותו.</Hint>
      )}
    </Section>
  );
}

/** Findings of the professional check, or lesson proposals: the open ones wait for "מאשר / לא מאשר". */
export function Decisions({ desk, kind, only }: { desk: OwnerDesk; kind: "finding" | "lesson"; only: "open" | "handled" }) {
  const list = (kind === "finding" ? desk.findings : desk.lessons).filter((m) => (only === "open") === (m.status === "open"));
  if (list.length === 0) return null;
  return (
    <Section title={kind === "finding" ? "ממצאים מקצועיים" : "הצעות ללמידה"} icon={kind === "finding" ? ShieldAlert : Lightbulb}>
      {only === "open" && (kind === "finding"
        ? <Hint>ממצא פתוח חוסם אישור סופי.</Hint>
        : <Hint>הצעות בלבד: שום כלל לא משתנה בלי שתבקש.</Hint>)}
      {list.map((m) => (
        <div key={m.id} className="rounded-2xl border border-border/70 p-3">
          <div className="flex items-start gap-2">
            {m.ref_code && <span className="text-xs font-bold text-muted-foreground" dir="ltr">{m.ref_code}</span>}
            {kind === "finding" && typeof m.payload?.category === "string" && <StatusChip tone="neutral">{FINDING_CAT[m.payload.category] ?? m.payload.category}</StatusChip>}
            <p className="flex-1 whitespace-pre-wrap text-sm">{m.body}</p>
          </div>
          {m.status === "open" ? (
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button className={QUIET} onClick={() => desk.mark(m, "accepted")}>מאשר</button>
              <button className={QUIET} onClick={() => desk.mark(m, "rejected")}>לא מאשר</button>
            </div>
          ) : (
            <div className="mt-2"><StatusChip tone={m.status === "accepted" ? "done" : "muted"}>{m.status === "accepted" ? "אושר" : "לא אושר"}</StatusChip></div>
          )}
        </div>
      ))}
    </Section>
  );
}

/** The project's log, opened from the header's menu (owner, 6.12.2026: closed until asked for). */
export function ProjectLog({ project, open, onOpenChange }: { project: Project; open: boolean; onOpenChange: (o: boolean) => void }) {
  const events = useQuery({
    queryKey: ["projects", "events", project.id, project.row_version], queryFn: () => listEvents(project.id), enabled: open,
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] w-[92vw] max-w-sm overflow-y-auto rounded-[28px] p-5 sm:rounded-[28px]" dir="rtl" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle className="text-center text-[19px] font-extrabold">יומן הפרויקט</DialogTitle>
        </DialogHeader>
        {events.isLoading && <p className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> טוען…</p>}
        {events.error && <p className="text-sm font-semibold text-red-600" role="alert">{errorText(events.error)}</p>}
        {events.isSuccess && events.data.length === 0 && <Hint>אין עדיין רישומים.</Hint>}
        <ul className="space-y-2">
          {(events.data ?? []).slice(0, 25).map((e) => (
            <li key={e.id} className="flex items-baseline gap-2 text-[13px]">
              <span className="w-20 shrink-0 tabular-nums text-muted-foreground">{shortDate(e.at)}</span>
              <span className="min-w-0 flex-1">
                <span className="font-semibold">{EVENT_LABEL[e.event_type] ?? e.event_type}</span>
                {e.to_status && <span className="text-muted-foreground"> → {OWNER_STATUS[e.to_status as Project["status"]] ?? e.to_status}</span>}
              </span>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

/** What is already behind: closed until asked for, so the open items stand alone. */
function Fold({ label, children }: { label: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={QUIET} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <History className="h-4 w-4" /> {open ? "הסתרה" : label}
      </button>
      {open && children}
    </>
  );
}

/** Whose move it is on this project, in two words, for the chip above the status. */
function turnChip(p: Project, messages: ProjectMessage[], ownDraft: boolean): [string, "neutral" | "attention" | "done" | "muted"] {
  if (p.status === "cancelled") return ["בוטל", "muted"];
  if (p.status === "closed") return ["סגור", "muted"];
  if (p.status === "on_hold") return ["מושהה", "muted"];
  if (p.status === "draft") return ownDraft ? ["התור שלך", "attention"] : ["אצל העובד", "neutral"];
  if (p.status === "waiting_answers") {
    // A question sent to the worker (or passed on to him) waits for him, not for the owner.
    const open = questionsFor(messages, true).filter((q) => q.status === "open");
    const atWorker = (q: ProjectMessage) => q.audience === "worker"
      || messages.some((m) => m.kind === "question" && m.parent_id === q.id && m.status === "open");
    if (open.length > 0 && open.every(atWorker)) return ["אצל העובד", "neutral"];
  }
  const t = ownerTurn(p.status);
  if (t === "mine") return ["התור שלך", "attention"];
  if (t === "done") return ["הסתיים", "done"];
  return ["אצל המשרד", "neutral"];
}

const count = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`);

/** "4 קבצים · 1 עוד לא במשרד": how many files, and how many still have to reach the office. */
export function filesLine(n: number, unsent: number): string {
  if (n === 0) return "עוד אין";
  const all = count(n, "קובץ אחד", "קבצים");
  return `${all} · ${unsent === 0 ? "הכל במשרד" : unsent >= n ? "עוד לא במשרד" : `${unsent} עוד לא במשרד`}`;
}

/**
 * The owner's page of one project: the card (status and what to do now) and four rows, each opening its own
 * screen: the form, the files, the questions and messages, the versions with the review (findings, corrections).
 * The parts both readers share (the form, the files, the messages) come ready from the page; the rest is his alone.
 */
export function OwnerView({ fetching, ownDraft, panels, ...props }: OwnerProps & {
  fetching: boolean;
  /** A draft the owner opened himself: the move is his. */
  ownDraft: boolean;
  panels: { details: React.ReactNode; files: React.ReactNode; notes: React.ReactNode };
}) {
  const { project, files, messages, missing, unsent, onChanged } = props;
  const navigate = useNavigate();
  const desk = useOwnerDesk(props);
  const [asking, setAsking] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const qc = useQueryClient();
  const [deleting, setDeleting] = useState(false);

  /** For good (owner, 21.12.2026): only a draft or a cancelled project that has no version. */
  const canDelete = ["draft", "cancelled"].includes(project.status) && desk.builds.length === 0;
  async function remove() {
    const n = files.filter((f) => f.transfer_state !== "cancelled").length;
    if (!window.confirm(`למחוק לצמיתות את "${project.title}" (${project.code})?\n\n${n > 0 ? `יימחקו גם ${n} קבצים. ` : ""}אי אפשר לשחזר.`)) return;
    setDeleting(true);
    try {
      await deleteProject(project);
      toast.success("הפרויקט נמחק");
      navigate("/projects", { replace: true });
      void qc.invalidateQueries({ queryKey: ["projects"] });
    } catch (err) {
      toast.error(errorText(err));
      setDeleting(false);
    }
  }

  const questions = questionsFor(messages, true);
  const openQ = questions.filter((q) => q.status === "open");
  const mineQ = openQ.filter((q) => q.audience === "owner");
  const openF = desk.findings.filter((m) => m.status === "open");
  const openL = desk.lessons.filter((m) => m.status === "open");
  const decide = openF.length + openL.length;
  const handledQ = questions.length - openQ.length;
  const handledD = desk.findings.length - openF.length + desk.lessons.length - openL.length;

  const notes = messages.filter((m) => m.kind === "note" && m.audience === "worker").length;
  const mineFiles = files.filter((f) => f.transfer_state !== "cancelled" && !OFFICE_FILE.test(f.role)).length;
  const openC = desk.corrections.filter((c) => c.status === "open").length;
  const notDone = desk.corrections.filter((c) => c.status === "not_done").length;
  const last = desk.builds[desk.builds.length - 1];
  const closed = ["closed", "cancelled"].includes(project.status);
  // After drawing began (and on a project that ended) the list of missing details is history, not a warning.
  const lacking = BEFORE_DRAWING.includes(project.status) ? missing?.length ?? 0 : 0;
  const [chip, tone] = turnChip(project, messages, ownDraft);
  const stage = ownerStage(project.status, project.status_before_hold);
  const reviewed = desk.builds.length + desk.corrections.length + desk.findings.length + desk.lessons.length > 0;

  const rows: Row[] = [
    {
      id: "details", label: "טופס", icon: ClipboardList, tone: lacking > 0 ? "warn" : undefined,
      detail: lacking > 0 ? `חסרים ${lacking}` : "מה שהוזן",
      panel: panels.details,
    },
    {
      id: "files", label: "קבצים", icon: Paperclip, tone: unsent > 0 ? "warn" : undefined,
      detail: filesLine(mineFiles, unsent),
      panel: panels.files,
    },
    {
      id: "talk", label: "שאלות והודעות", icon: MessageSquare, badge: mineQ.length,
      detail: mineQ.length > 0 ? count(mineQ.length, "שאלה מחכה לך", "שאלות מחכות לך")
        : openQ.length > 0 ? `${openQ.length} אצל העובד`
        : notes > 0 ? count(notes, "הודעה אחת", "הודעות") : "אין",
      panel: (
        <>
          <QuestionsSection project={project} messages={messages} files={files} isOwner onChanged={onChanged} only="open" />
          <AskWorker project={project} messages={messages} open={asking} onOpenChange={setAsking} onChanged={onChanged} />
          {panels.notes}
          {handledQ > 0 && (
            <Fold label={`שאלות שנענו (${handledQ})`}>
              <QuestionsSection project={project} messages={messages} files={files} isOwner onChanged={onChanged} only="answered" />
            </Fold>
          )}
        </>
      ),
    },
    ...(reviewed ? [{
      id: "review", label: "גרסאות ותיקונים", icon: GitBranch, badge: decide,
      detail: [
        last ? (last.kind === "review" ? `v${last.build_no}` : `סופי #${last.build_no}`) : "עוד אין גרסה",
        decide > 0 ? count(decide, "ממצא להחלטה", "ממצאים להחלטה") : "",
        openC > 0 ? `${openC} תיקונים פתוחים` : notDone > 0 ? `${notDone} לא בוצעו` : "",
      ].filter(Boolean).join(" · "),
      panel: (
        <>
          {!SIGNOFF.includes(project.status) && <FinalBlockers desk={desk} />}
          <Decisions desk={desk} kind="finding" only="open" />
          <Decisions desk={desk} kind="lesson" only="open" />
          <VersionsSection desk={desk} />
          {desk.corrections.length > 0 && (
            <CorrectionsSection project={project} files={files} messages={messages} corrections={desk.corrections} onChanged={onChanged} />
          )}
          <OfficeFilesSection files={files} />
          {handledD > 0 && (
            <Fold label={`ממצאים שטופלו (${handledD})`}>
              <Decisions desk={desk} kind="finding" only="handled" />
              <Decisions desk={desk} kind="lesson" only="handled" />
            </Fold>
          )}
        </>
      ),
    } satisfies Row] : []),
  ];
  const sheet = useSheet(rows.map((r) => r.id));

  const hold = desk.actions.find((a) => a.to === "on_hold");
  const cancel = desk.actions.find((a) => a.to === "cancelled");
  const menu: MenuItem[] = [
    ...(!closed ? [{ label: "שאלה חדשה לעובד", icon: MessageCirclePlus, onSelect: () => { sheet.show("talk"); setAsking(true); } }] : []),
    { label: "יומן הפרויקט", icon: History, onSelect: () => setLogOpen(true) },
    { label: "רענון", icon: RefreshCw, onSelect: onChanged },
    ...(hold ? [{ label: "השהיית הפרויקט", icon: PauseCircle, onSelect: () => void desk.move(hold), disabled: desk.busy }] : []),
    ...(cancel ? [{ label: cancel.label, icon: XCircle, onSelect: () => void desk.move(cancel), disabled: desk.busy, danger: true }] : []),
    ...(canDelete ? [{ label: "מחיקה לצמיתות", icon: Trash2, onSelect: () => void remove(), disabled: desk.busy || deleting, danger: true }] : []),
  ];

  return (
    <>
      <PageHeader
        title={project.title}
        subtitle={<>{TYPE_LABEL[project.type_code] ?? "פרויקט"} · <span dir="ltr">{project.code}</span></>}
        onBack={() => navigate("/projects")}
        backLabel="חזרה לפרויקטים"
        actions={<HeaderMenu items={menu} busy={fetching} />}
      />
      <div className="ds-stack px-4 pt-4 pb-8" dir="rtl">
        <HubCard
          chip={chip} tone={tone} title={statusTitle(project.status)}
          meta={<>{project.current_round > 0 && `סבב ${project.current_round} · `}{ago(project.updated_at)}</>}
          stages={OWNER_STAGES} at={project.status === "cancelled" ? -1 : stage.at} done={stage.done}
        >
          {!desk.noteFor && mineQ.length > 0 && (
            <CardLink onClick={() => sheet.show("talk")}>
              <b>{count(mineQ.length, "שאלה מחכה לתשובה שלך", "שאלות מחכות לתשובה שלך")}</b>
              <span className="block truncate font-normal">{mineQ[0].body}</span>
            </CardLink>
          )}
          {!desk.noteFor && decide > 0 && (
            <CardLink onClick={() => sheet.show("review")}>
              <b>{count(decide, "ממצא מחכה להחלטה שלך", "ממצאים מחכים להחלטה שלך")}</b>
            </CardLink>
          )}
          <OwnerNextStep desk={desk} onShowDetails={() => sheet.show("details")} onShowWaiting={() => sheet.show("talk")} />
          {/* 22.12.2026: which drawing computer has it, a wait for it with the time, and the move to the other one. */}
          {!desk.noteFor && <ProjectComputer project={project} />}
        </HubCard>
        <RowList rows={rows} onOpen={sheet.show} />
      </div>
      <Sheets rows={rows} open={sheet.open} onClose={sheet.close} />
      <ProjectLog project={project} open={logOpen} onOpenChange={setLogOpen} />
    </>
  );
}

/** Files the office made (versions, final files): counted under "גרסאות", not under the worker's files. */
const OFFICE_FILE = /^(final_|review_pdf$|binder_review_pdf$)/;

function fmtSize(n: number): string {
  return n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`;
}

/** A final version: approved and in force, approved earlier (no longer in force), or not approved. */
function FinalChip({ build, approval, inForce }: { build: Build; approval?: Approval; inForce: boolean }) {
  if (approval && inForce) return <StatusChip tone="done">אושר {shortDate(approval.approved_at)} · בתוקף</StatusChip>;
  if (approval) return <StatusChip tone="muted">אושר {shortDate(approval.approved_at)} · בוטל בפתיחה מחדש</StatusChip>;
  return <StatusChip tone={build.delivery_ok ? "attention" : "muted"}>{build.delivery_ok ? `${FINAL_COUNT[build.product ?? "plan"]} קבצים · לא אושר` : "לא תקין"}</StatusChip>;
}

/** One correction as the owner writes it: its text and the photos that go with it. */
type CorrItem = { key: string; text: string; files: File[] };

/**
 * Corrections, each one with its own text and photos in one place (owner, 12.12.2026: "יחד, לא זה ואז זה").
 * Nothing is sent until "שליחה": then the corrections go out with their photos attached.
 */
function CorrectionsBox({ busy, optional = false, onSend }: { busy: boolean; optional?: boolean; onSend: (items: CorrItem[]) => void }) {
  const blank = (): CorrItem => ({ key: uuid(), text: "", files: [] });
  const [items, setItems] = useState<CorrItem[]>([blank()]);
  const input = useRef<HTMLInputElement>(null);
  const pickFor = useRef<string | null>(null);
  const edit = (key: string, ch: Partial<CorrItem>) => setItems((xs) => xs.map((x) => (x.key === key ? { ...x, ...ch } : x)));
  const filled = items.filter((x) => x.text.trim());
  const photoWithoutText = items.some((x) => x.files.length > 0 && !x.text.trim());

  function onPicked(list: FileList | null) {
    const key = pickFor.current;
    if (key && list?.length) {
      const add = Array.from(list);
      setItems((xs) => xs.map((x) => (x.key === key ? { ...x, files: [...x.files, ...add] } : x)));
    }
    if (input.current) input.current.value = "";
  }

  return (
    <div className="space-y-2">
      {optional && <Hint>עוד משהו לתקן? לא חובה.</Hint>}
      <input ref={input} type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => onPicked(e.target.files)} />
      {items.map((it, i) => (
        <div key={it.key} className="space-y-2 rounded-2xl border border-border/70 bg-muted/40 p-2.5">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-muted-foreground">תיקון {i + 1}</span>
            <span className="flex-1" />
            {items.length > 1 && (
              <button className="rounded-lg p-1 text-muted-foreground" aria-label="הסרת התיקון" onClick={() => setItems((xs) => xs.filter((x) => x.key !== it.key))}>
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <Textarea rows={2} value={it.text} onChange={(e) => edit(it.key, { text: e.target.value })}
            placeholder={'מה לתקן? למשל: להזיז את ארון הכיבוי לפינה הצפונית'} />
          {it.files.length > 0 && (
            <ul className="space-y-1 text-xs">
              {it.files.map((f, j) => (
                <li key={j} className="flex items-center gap-1.5 text-muted-foreground">
                  <Paperclip className="h-3.5 w-3.5 shrink-0" />
                  <span className="min-w-0 flex-1 truncate" dir="auto">{f.name || "תמונה"}</span>
                  <button aria-label="הסרת הקובץ" onClick={() => edit(it.key, { files: it.files.filter((_, k) => k !== j) })}>
                    <X className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <button className={QUIET} disabled={busy} onClick={() => { pickFor.current = it.key; input.current?.click(); }}>
            <Camera className="h-4 w-4" /> {it.files.length ? `הוספת עוד תמונה (${it.files.length} צורפו)` : "צרף תמונות"}
          </button>
        </div>
      ))}
      <button className={QUIET} disabled={busy} onClick={() => setItems((xs) => [...xs, blank()])}>
        <Plus className="h-4 w-4" /> תיקון נוסף
      </button>
      {photoWithoutText && <Hint>לכל תמונה צריך לכתוב מה לתקן.</Hint>}
      <button className={SEND} disabled={busy || (!optional && filled.length === 0) || photoWithoutText} onClick={() => onSend(filled)}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
        {optional ? (filled.length ? "המשך עם התיקונים" : "המשך") : filled.length > 1 ? `שליחת ${filled.length} תיקונים למשרד` : "שליחת התיקון למשרד"}
      </button>
    </div>
  );
}

/** The note that goes back to the worker with a returned draft. */
function NoteBox({ busy, onSend }: { busy: boolean; onSend: (t: string) => void }) {
  const [text, setText] = useState("");
  return (
    <div className="space-y-2">
      <Textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="מה חסר? (העובד יראה את ההודעה)" />
      <button className={SEND} disabled={busy || !text.trim()} onClick={() => onSend(text.trim())}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} שליחה
      </button>
    </div>
  );
}

/** A new question from the owner to the worker. Opened from the messages tile or from the header's menu. */
function AskWorker({ project, messages, open, onOpenChange, onChanged }: {
  project: Project; messages: ProjectMessage[]; open: boolean; onOpenChange: (o: boolean) => void; onChanged: () => void;
}) {
  const [text, setText] = useState("");
  const [type, setType] = useState<AnswerType>("text");
  const [blocking, setBlocking] = useState(true);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  // Opened from the menu, the box may be far down the page: bring it to the reader (once the menu has closed
  // and handed the focus back, or the page would jump up again).
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => box.current?.scrollIntoView?.({ block: "center", behavior: "smooth" }), 300);
    return () => clearTimeout(t);
  }, [open]);
  const closed = ["closed", "cancelled"].includes(project.status);
  if (closed) return null;

  async function send() {
    if (leaksInternal(text)) {
      toast.error("הניסוח כולל מילים פנימיות. נסחו מחדש.");
      return;
    }
    setBusy(true);
    try {
      const n = messages.filter((m) => m.kind === "question").length + 1;
      await postMessage({
        projectId: project.id, clientMsgId: uuid(), kind: "question", audience: "worker", body: text.trim(),
        refCode: `Q${n}`, blocking, answerType: type,
      });
      toast.success("השאלה נשלחה לעובד");
      setText("");
      onOpenChange(false);
      onChanged();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button className={QUIET} onClick={() => onOpenChange(true)}>
        <MessageCirclePlus className="h-4 w-4" /> שאלה לעובד
      </button>
    );
  }
  return (
    <div ref={box}>
      <Section
        title="שאלה לעובד" icon={MessageCirclePlus}
        actions={(
          <button type="button" aria-label="סגירה בלי לשלוח" disabled={busy} onClick={() => onOpenChange(false)} className="grid h-9 w-9 place-items-center rounded-full text-muted-foreground">
            <X className="h-5 w-5" />
          </button>
        )}
      >
        <Textarea rows={3} value={text} maxLength={10000} onChange={(e) => setText(e.target.value)} placeholder="מה צריך לדעת?" />
        <div className="flex flex-wrap gap-1.5">
          {([["text", "תשובה חופשית"], ["yes_no", "כן / לא"], ["number_unit", "מספר"], ["mark", "סימון על התוכנית או תמונה"]] as [AnswerType, string][]).map(([v, l]) => (
            <button
              key={v}
              onClick={() => setType(v)}
              aria-pressed={type === v}
              className={cn("min-h-9 rounded-full border px-3 py-1.5 text-xs font-bold", type === v ? "border-transparent bg-primary text-primary-foreground" : "border-border bg-card")}
            >
              {l}
            </button>
          ))}
        </div>
        <Check checked={blocking} onChange={setBlocking}>אי אפשר להמשיך בלי תשובה</Check>
        <button className={SEND} disabled={busy || !text.trim()} onClick={send}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} שליחה לעובד
        </button>
      </Section>
    </div>
  );
}

/** Input files that may be linked to a correction (the database checks the same list). */
const LINKABLE: FileRole[] = ["base", "marking", "site_photo", "aerial", "reference", "other", "markup_json", "markup_png", "correction_attachment"];

/**
 * Each correction with the photos and markings that belong to it. The owner
 * adds a new photo straight to a correction, or links a file already in the
 * project. A link is never removed (the database keeps it); the office reads
 * them under the correction. The office's "not done" reason shows under it.
 */
function CorrectionsSection({ project, files, messages, corrections, onChanged }: {
  project: Project; files: ProjectFile[]; messages: ProjectMessage[]; corrections: ProjectMessage[]; onChanged: () => void;
}) {
  const ids = corrections.map((c) => c.id);
  const links = useQuery({
    queryKey: ["projects", "correction_files", project.id, ids.join(","), files.length],
    queryFn: () => listCorrectionFiles(ids),
  });
  const [busy, setBusy] = useState<string | null>(null);
  const [linkFor, setLinkFor] = useState<string | null>(null);
  const pickFor = useRef<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const byId = new Map(files.map((f) => [f.id, f]));
  const linkable = files.filter((f) => LINKABLE.includes(f.role));

  async function attach(fileId: string, c: ProjectMessage) {
    await attachFileToCorrection(fileId, c.id);
    await links.refetch();
  }

  async function onPicked(list: FileList | null) {
    const c = corrections.find((x) => x.id === pickFor.current);
    if (!c || !list?.length) return;
    setBusy(c.id);
    try {
      let n = 0;
      for (const f of Array.from(list)) {
        const r = await addFileGetId(project, f, f.name || `תיקון-${c.ref_code ?? ""}-${Date.now()}.jpg`, "correction_attachment", { note: `לתיקון ${c.ref_code ?? ""}` });
        if (r.fileId && r.result !== "refused") { await attach(r.fileId, c); n += 1; }
      }
      if (n) toast.success(n === 1 ? `הקובץ צורף ל-${c.ref_code}` : `${n} קבצים צורפו ל-${c.ref_code}`);
      onChanged();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(null);
      if (input.current) input.current.value = "";
    }
  }

  async function linkExisting(fileId: string, c: ProjectMessage) {
    setBusy(c.id);
    try {
      await attach(fileId, c);
      toast.success(`קושר ל-${c.ref_code}`);
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Section title="תיקונים" icon={Wrench}>
      <input ref={input} type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => void onPicked(e.target.files)} />
      {corrections.map((c) => {
        const mine = (links.data ?? []).filter((l) => l.message_id === c.id).map((l) => l.file_id);
        const reasons = messages.filter((m) => m.kind === "note" && m.parent_id === c.id);
        const others = linkable.filter((f) => !mine.includes(f.id));
        return (
          <div key={c.id} className="space-y-2 rounded-2xl border border-border/70 p-3">
            <div className="flex items-start gap-2">
              <span className="text-xs font-bold text-muted-foreground" dir="ltr">{c.ref_code}</span>
              <p className="flex-1 whitespace-pre-wrap text-sm">{c.body}</p>
              <StatusChip tone={c.status === "done" ? "done" : c.status === "not_done" ? "attention" : "neutral"}>
                {c.status === "done" ? "בוצע" : c.status === "not_done" ? "לא בוצע" : "פתוח"}
              </StatusChip>
            </div>
            {reasons.map((r) => (
              <p key={r.id} className="rounded-xl bg-amber-50 p-2 text-xs dark:bg-amber-500/10">למה לא בוצע: {r.body}</p>
            ))}
            {mine.length > 0 && (
              <ul className="space-y-1 text-xs">
                {mine.map((id) => {
                  const f = byId.get(id);
                  return (
                    <li key={id} className="flex items-center gap-1.5 text-muted-foreground">
                      <Paperclip className="h-3.5 w-3.5 shrink-0" />
                      <span className="min-w-0 flex-1 truncate" dir="auto">{f?.original_name ?? "קובץ שהוסר"}</span>
                      {f && <span>{ROLE_LABEL[f.role]}</span>}
                    </li>
                  );
                })}
              </ul>
            )}
            {c.status === "open" && (
              <div className="grid grid-cols-2 gap-2">
                <button className={QUIET} disabled={busy === c.id} onClick={() => { pickFor.current = c.id; input.current?.click(); }}>
                  {busy === c.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />} צרף תמונה
                </button>
                <button className={QUIET} disabled={busy === c.id || others.length === 0} onClick={() => setLinkFor(linkFor === c.id ? null : c.id)}>
                  <Link2 className="h-4 w-4" /> קשר קובץ קיים
                </button>
              </div>
            )}
            {linkFor === c.id && (
              <ul className="divide-y divide-border/60 rounded-xl border border-border/70 text-sm">
                {others.map((f) => (
                  <li key={f.id}>
                    <button className="flex min-h-11 w-full items-center gap-2 px-3 py-2 text-start" disabled={busy === c.id} onClick={() => void linkExisting(f.id, c)}>
                      <span className="min-w-0 flex-1 truncate" dir="auto">{f.original_name}</span>
                      <span className="text-xs text-muted-foreground">{ROLE_LABEL[f.role]}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </Section>
  );
}

/**
 * The owner's management of one project: its full status, the moves only he
 * makes (approve to start, continue after answers, send to correction, ask
 * for the final files, approve them, delivered, closed, hold, cancel),
 * questions to the worker, corrections, versions, lesson proposals and the log.
 *
 * Shown only to the owner. The database refuses every one of these moves to
 * anyone else anyway (set_status, post_message, set_message_status).
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ClipboardList, GitBranch, History, Lightbulb, Loader2, MessageCirclePlus, Wrench } from "lucide-react";
import { toast } from "sonner";
import { Check, Hint, Section } from "@/components/ds";
import { Textarea } from "@/components/ui/textarea";
import {
  listBuilds, listEvents, postMessage, setMessageStatus, setStatus,
  type AnswerType, type Project, type ProjectFile, type ProjectMessage,
} from "@/lib/projects/api";
import { uuid } from "@/lib/projects/files";
import { leaksInternal, OWNER_STATUS, ownerActions, shortDate, type OwnerAction } from "@/lib/projects/labels";
import { cn } from "@/lib/utils";
import { CTA, DANGER, errorText, QUIET, StatusChip } from "./shared";

const EVENT_LABEL: Record<string, string> = {
  created: "נפתח", status: "שינוי מצב", details_updated: "עדכון פרטים", file_registered: "קובץ נוסף",
  file_received: "קובץ התקבל במשרד", file_hash_mismatch: "קובץ לא תקין", file_duplicate: "קובץ כפול",
  message: "הודעה", message_status: "עדכון הודעה", build: "גרסה", member: "שיוך עובד",
};

/** Moves the database refuses while a required detail is missing. */
const GATED: Project["status"][] = ["submitted", "ready_for_work"];

export function OwnerPanel({ project, files, messages, missing, unsent, onChanged }: {
  project: Project;
  files: ProjectFile[];
  messages: ProjectMessage[];
  /** Required details still missing (empty = complete). */
  missing: string[];
  /** Worker files the office has not verified yet. */
  unsent: number;
  onChanged: () => void;
}) {
  const builds = useQuery({ queryKey: ["projects", "builds", project.id, project.row_version], queryFn: () => listBuilds(project.id) });
  const events = useQuery({ queryKey: ["projects", "events", project.id, project.row_version], queryFn: () => listEvents(project.id) });
  const [noteFor, setNoteFor] = useState<OwnerAction | null>(null);
  const [busy, setBusy] = useState(false);

  const corrections = messages.filter((m) => m.kind === "correction");
  const lessons = messages.filter((m) => m.kind === "lesson");
  const actions = ownerActions(project.status, project.status_before_hold);

  async function move(a: OwnerAction, note?: string) {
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
      if (a.to === "corrections" && note) {
        // Each line is one correction (C1, C2…), numbered after the earlier ones.
        const lines = note.split("\n").map((l) => l.trim()).filter(Boolean);
        let n = corrections.length;
        for (const line of lines) {
          n += 1;
          await postMessage({ projectId: project.id, clientMsgId: uuid(), kind: "correction", audience: "owner", body: line, refCode: `C${n}` });
        }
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

  const reviewName = (id: string | null) => files.find((f) => f.id === id)?.original_name;

  return (
    <>
      <Section title="ניהול (רק אתה רואה)" icon={ClipboardList}>
        <div className="flex flex-wrap items-center gap-2">
          <StatusChip tone="attention">{OWNER_STATUS[project.status]}</StatusChip>
          {project.current_round > 0 && <span className="text-xs text-muted-foreground">סבב {project.current_round}</span>}
        </div>
        {actions.length === 0 && <Hint>אין פעולות במצב הזה.</Hint>}
        <div className="space-y-2">
          {actions.map((a) => (
            <button
              key={a.to + a.label}
              disabled={busy || (GATED.includes(a.to) && missing.length > 0)}
              className={a.tone === "primary" ? CTA : a.tone === "danger" ? DANGER : QUIET}
              onClick={() => (a.askNote ? setNoteFor(a) : move(a))}
            >
              {busy && a.tone === "primary" && <Loader2 className="h-5 w-5 animate-spin" />}
              {a.label}
            </button>
          ))}
        </div>
        {missing.length > 0 && actions.some((a) => GATED.includes(a.to)) && (
          <Hint>אי אפשר לאשר התחלת עבודה: חסרים פרטי חובה (ברשימה למעלה). אפשר להשלים אותם בעצמך או להחזיר לעובד.</Hint>
        )}
        {noteFor && <NoteBox action={noteFor} busy={busy} onCancel={() => setNoteFor(null)} onSend={(t) => move(noteFor, t)} />}
        <Hint>האישור הסופי נשמר רק אצלך. המחשב במשרד לא יכול לאשר.</Hint>
      </Section>

      <AskWorker project={project} messages={messages} onChanged={onChanged} />

      {corrections.length > 0 && (
        <Section title="תיקונים" icon={Wrench}>
          {corrections.map((c) => (
            <div key={c.id} className="flex items-start gap-2 rounded-2xl border border-border/70 p-3">
              <span className="text-xs font-bold text-muted-foreground" dir="ltr">{c.ref_code}</span>
              <p className="flex-1 whitespace-pre-wrap text-sm">{c.body}</p>
              <StatusChip tone={c.status === "done" ? "done" : c.status === "not_done" ? "attention" : "neutral"}>
                {c.status === "done" ? "בוצע" : c.status === "not_done" ? "לא בוצע" : "פתוח"}
              </StatusChip>
            </div>
          ))}
        </Section>
      )}

      <Section title="גרסאות" icon={GitBranch}>
        {(builds.data ?? []).length === 0 && <Hint>עוד אין גרסאות.</Hint>}
        {(builds.data ?? []).map((b) => (
          <div key={b.id} className="flex items-center gap-2 rounded-2xl border border-border/70 p-3 text-sm">
            <span className="font-bold" dir="ltr">{b.kind === "review" ? `v${b.build_no}` : `סופי #${b.build_no}`}</span>
            <span className="min-w-0 flex-1 truncate text-muted-foreground" dir="auto">{reviewName(b.review_file_id) ?? ""}</span>
            {b.kind === "final" && <StatusChip tone={b.delivery_ok ? "done" : "attention"}>{b.delivery_ok ? "4 קבצים תקינים" : "לא תקין"}</StatusChip>}
            <span className="text-xs text-muted-foreground">{shortDate(b.created_at)}</span>
          </div>
        ))}
        <Hint>הקבצים עצמם נמצאים במחשב המשרד (אין העלאה לענן).</Hint>
      </Section>

      {lessons.length > 0 && (
        <Section title="הצעות ללמידה" icon={Lightbulb}>
          <Hint>הצעות בלבד. גם אחרי "מאשר", שום כלל לא משתנה בלי שתבקש.</Hint>
          {lessons.map((l) => (
            <div key={l.id} className="rounded-2xl border border-border/70 p-3">
              <p className="whitespace-pre-wrap text-sm">{l.body}</p>
              {l.status === "open" ? (
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <button className={QUIET} onClick={() => mark(l, "accepted")}>מאשר</button>
                  <button className={QUIET} onClick={() => mark(l, "rejected")}>לא מאשר</button>
                </div>
              ) : (
                <StatusChip tone={l.status === "accepted" ? "done" : "muted"}>{l.status === "accepted" ? "אושר" : "לא אושר"}</StatusChip>
              )}
            </div>
          ))}
        </Section>
      )}

      <Section title="יומן" icon={History}>
        {(events.data ?? []).slice(0, 25).map((e) => (
          <div key={e.id} className="flex items-center gap-2 text-xs">
            <span className="w-20 shrink-0 tabular-nums text-muted-foreground">{shortDate(e.at)}</span>
            <span className="font-semibold">{EVENT_LABEL[e.event_type] ?? e.event_type}</span>
            {e.to_status && <span className="text-muted-foreground">→ {OWNER_STATUS[e.to_status as Project["status"]] ?? e.to_status}</span>}
          </div>
        ))}
      </Section>
    </>
  );
}

function NoteBox({ action, busy, onCancel, onSend }: { action: OwnerAction; busy: boolean; onCancel: () => void; onSend: (t: string) => void }) {
  const [text, setText] = useState("");
  const isCorrection = action.to === "corrections";
  return (
    <div className="space-y-2 rounded-2xl bg-muted/50 p-3">
      <p className="text-sm font-bold">{action.label}</p>
      <Textarea
        rows={4}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={isCorrection ? "כל שורה = תיקון אחד. למשל: להזיז את עמדת מד\"א לשער הראשי" : "מה חסר? (העובד יראה את ההודעה)"}
      />
      <div className="grid grid-cols-2 gap-2">
        <button className={QUIET} disabled={busy || !text.trim()} onClick={() => onSend(text.trim())}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} שליחה
        </button>
        <button className={QUIET} onClick={onCancel}>ביטול</button>
      </div>
    </div>
  );
}

function AskWorker({ project, messages, onChanged }: { project: Project; messages: ProjectMessage[]; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [type, setType] = useState<AnswerType>("text");
  const [blocking, setBlocking] = useState(true);
  const [busy, setBusy] = useState(false);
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
      setOpen(false);
      onChanged();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button className={QUIET} onClick={() => setOpen(true)}>
        <MessageCirclePlus className="h-4 w-4" /> שאלה לעובד
      </button>
    );
  }
  return (
    <Section title="שאלה לעובד" icon={MessageCirclePlus}>
      <Textarea rows={3} value={text} maxLength={10000} onChange={(e) => setText(e.target.value)} placeholder="מה צריך לדעת?" />
      <div className="flex flex-wrap gap-1.5">
        {([["text", "תשובה חופשית"], ["yes_no", "כן / לא"], ["number_unit", "מספר"]] as [AnswerType, string][]).map(([v, l]) => (
          <button
            key={v}
            onClick={() => setType(v)}
            className={cn("rounded-full border px-3 py-1.5 text-xs font-bold", type === v ? "border-transparent bg-primary text-primary-foreground" : "border-border bg-card")}
          >
            {l}
          </button>
        ))}
      </div>
      <Check checked={blocking} onChange={setBlocking}>אי אפשר להמשיך בלי תשובה</Check>
      <div className="grid grid-cols-2 gap-2">
        <button className={QUIET} disabled={busy || !text.trim()} onClick={send}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" />} שליחה
        </button>
        <button className={QUIET} onClick={() => setOpen(false)}>ביטול</button>
      </div>
    </Section>
  );
}

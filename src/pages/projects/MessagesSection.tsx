/**
 * Questions from the office and the worker's answers, and short messages.
 *
 * The worker sees only what row level security lets him see: questions for
 * him, their answers, and notes. An answer may honestly be "לא ידוע": the
 * office then knows it is unknown instead of guessing.
 */
import { useState } from "react";
import { HelpCircle, Loader2, MessageSquare, Send } from "lucide-react";
import { toast } from "sonner";
import { Section, Hint } from "@/components/ds";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { postMessage, type Project, type ProjectMessage } from "@/lib/projects/api";
import { uuid } from "@/lib/projects/files";
import { shortDate } from "@/lib/projects/labels";
import { cn } from "@/lib/utils";
import { errorText, QUIET, StatusChip } from "./shared";

export function QuestionsSection({ project, messages, isOwner, onChanged }: {
  project: Project;
  messages: ProjectMessage[];
  isOwner: boolean;
  onChanged: () => void;
}) {
  const questions = messages.filter((m) => m.kind === "question" && m.status !== "withdrawn"
    && (isOwner || m.audience === "worker"));
  if (questions.length === 0) return null;
  const open = questions.filter((q) => q.status === "open");
  const answersOf = (id: string) => messages.filter((m) => m.kind === "answer" && m.parent_id === id);

  return (
    <Section
      title={isOwner ? "שאלות" : open.length ? "שאלות אליך" : "שאלות ותשובות"}
      icon={HelpCircle}
      actions={open.length > 0 ? <StatusChip tone="attention">{open.length} פתוחות</StatusChip> : undefined}
    >
      {questions.map((q) => (
        <div key={q.id} className={cn("rounded-2xl border p-3", q.status === "open" ? "border-amber-300 dark:border-amber-700" : "border-border/70")}>
          <div className="flex items-start gap-2">
            {q.ref_code && <span className="mt-0.5 text-xs font-bold text-muted-foreground" dir="ltr">{q.ref_code}</span>}
            <p className="flex-1 whitespace-pre-wrap text-[15px] font-semibold">{q.body}</p>
          </div>
          {typeof q.payload?.why_he === "string" && q.payload.why_he && (
            <p className="mt-0.5 text-xs text-muted-foreground">{q.payload.why_he}</p>
          )}
          <div className="mt-1 flex flex-wrap gap-1.5">
            {q.blocking && q.status === "open" && <StatusChip tone="attention">נדרשת תשובה</StatusChip>}
            {isOwner && <StatusChip tone="muted">{q.audience === "owner" ? "אליך" : "לעובד"}</StatusChip>}
          </div>
          {answersOf(q.id).map((a) => (
            <p key={a.id} className="mt-2 whitespace-pre-wrap rounded-xl bg-muted/60 p-2.5 text-sm">
              <span className="font-bold">תשובה: </span>{a.body}
            </p>
          ))}
          {q.status === "open" && (isOwner || q.audience === "worker") && (
            <AnswerBox project={project} q={q} onDone={onChanged} />
          )}
        </div>
      ))}
    </Section>
  );
}

/** Units the office writes in short (m, m2) shown as a worker reads them. */
const UNIT_HE: Record<string, string> = {
  m: "מטר", cm: "ס\"מ", m2: "מ\"ר", "m²": "מ\"ר", km: "ק\"מ", people: "אנשים", pcs: "יחידות", units: "יחידות",
};

function AnswerBox({ project, q, onDone }: { project: Project; q: ProjectMessage; onDone: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msgId] = useState(uuid);
  const rawUnit = typeof q.payload?.unit === "string" ? q.payload.unit : "";
  const unit = UNIT_HE[rawUnit] ?? rawUnit;
  const options = Array.isArray(q.payload?.options) ? (q.payload!.options as unknown[]).map(String) : [];

  async function answer(body: string, type: ProjectMessage["answer_type"], payload?: Record<string, unknown>) {
    if (!body.trim()) {
      toast.error("כתבו תשובה, או בחרו \"לא ידוע\"");
      return;
    }
    setBusy(true);
    try {
      await postMessage({
        projectId: project.id, clientMsgId: msgId, kind: "answer", audience: q.audience, body: body.trim(),
        parent: q.id, answerType: type, payload: payload ?? null,
      });
      toast.success("התשובה נשלחה");
      onDone();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  // A worker may always say he does not know (nothing is guessed). A question
  // to the owner may ask for a definite answer (allow without "unknown").
  const allow = Array.isArray(q.payload?.allow) ? (q.payload!.allow as unknown[]).map(String) : null;
  const unknown = q.audience === "owner" && allow && !allow.includes("unknown") ? null : (
    <button className={QUIET} disabled={busy} onClick={() => answer("לא ידוע", "unknown")}>לא ידוע</button>
  );

  if (q.answer_type === "yes_no") {
    return (
      <div className="mt-3 grid grid-cols-3 gap-2">
        <button className={QUIET} disabled={busy} onClick={() => answer("כן", "yes_no", { value: true })}>כן</button>
        <button className={QUIET} disabled={busy} onClick={() => answer("לא", "yes_no", { value: false })}>לא</button>
        {unknown}
      </div>
    );
  }
  if (q.answer_type === "choice" && options.length > 0) {
    return (
      <div className="mt-3 grid grid-cols-2 gap-2">
        {options.map((o) => (
          <button key={o} className={QUIET} disabled={busy} onClick={() => answer(o, "choice", { value: o })}>{o}</button>
        ))}
        {unknown}
      </div>
    );
  }
  if (q.answer_type === "number_unit") {
    return (
      <div className="mt-3 space-y-2">
        <div className="flex items-center gap-2">
          <Input inputMode="decimal" dir="ltr" value={text} onChange={(e) => setText(e.target.value.replace(/[^\d.]/g, ""))} placeholder="מספר" />
          {unit && <span className="shrink-0 text-sm font-semibold">{unit}</span>}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button className={QUIET} disabled={busy || !text} onClick={() => answer(`${text}${unit ? ` ${unit}` : ""}`, "number_unit", { value: Number(text), unit: rawUnit })}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} שליחה
          </button>
          {unknown}
        </div>
      </div>
    );
  }
  return (
    <div className="mt-3 space-y-2">
      <Textarea rows={2} value={text} maxLength={10000} onChange={(e) => setText(e.target.value)} placeholder="התשובה שלך" />
      <div className="grid grid-cols-2 gap-2">
        <button className={QUIET} disabled={busy || !text.trim()} onClick={() => answer(text, "text")}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} שליחה
        </button>
        {unknown}
      </div>
    </div>
  );
}

/** Short messages between the worker and the office (kind "note"). */
export function NotesSection({ project, messages, onChanged }: {
  project: Project;
  messages: ProjectMessage[];
  onChanged: () => void;
}) {
  const notes = messages.filter((m) => m.kind === "note" && m.audience === "worker");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msgId, setMsgId] = useState(uuid);
  const closed = project.status === "closed" || project.status === "cancelled";

  async function send() {
    if (!text.trim()) return;
    setBusy(true);
    try {
      await postMessage({ projectId: project.id, clientMsgId: msgId, kind: "note", audience: "worker", body: text.trim() });
      setText("");
      setMsgId(uuid());
      onChanged();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title="הודעות" icon={MessageSquare}>
      {notes.length === 0 && <Hint>אין הודעות.</Hint>}
      {notes.map((n) => (
        <div key={n.id} className="rounded-2xl bg-muted/50 p-3">
          <p className="whitespace-pre-wrap text-sm">{n.body}</p>
          <p className="mt-1 text-[11px] text-muted-foreground">{shortDate(n.created_at)}</p>
        </div>
      ))}
      {!closed && (
        <div className="space-y-2">
          <Textarea rows={2} value={text} maxLength={10000} onChange={(e) => setText(e.target.value)} placeholder="הודעה קצרה למשרד" />
          <button className={QUIET} disabled={busy || !text.trim()} onClick={send}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} שליחת הודעה
          </button>
        </div>
      )}
    </Section>
  );
}

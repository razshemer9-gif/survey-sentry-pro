/**
 * Questions from the office and the worker's answers, and short messages.
 *
 * The worker sees only what row level security lets him see: questions for
 * him, their answers, and notes. An answer may honestly be "לא ידוע": the
 * office then knows it is unknown instead of guessing.
 */
import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Camera, Forward, HelpCircle, Loader2, MessageSquare, Paperclip, PenLine, Send, X } from "lucide-react";
import { toast } from "sonner";
import { Section, Hint } from "@/components/ds";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  attachFileToAnswer, cancelFile, listAnswerFiles, postMessage, type Project, type ProjectFile, type ProjectMessage,
} from "@/lib/projects/api";
import { useAuth } from "@/contexts/AuthContext";
import { uuid } from "@/lib/projects/files";
import { categoryOf, leaksInternal, shortDate } from "@/lib/projects/labels";
import { cn } from "@/lib/utils";
import { errorText, QUIET, SEND, StatusChip } from "./shared";
import { addFileGetId, markupName, useBaseMarkup } from "./FilesSection";

/** The questions this reader sees: the owner his own (one passed on to the worker shows under it), a worker those sent to him. */
export function questionsFor(messages: ProjectMessage[], isOwner: boolean): ProjectMessage[] {
  return messages.filter((m) => m.kind === "question" && m.status !== "withdrawn"
    && (isOwner ? !m.parent_id : m.audience === "worker"));
}

export function QuestionsSection({ project, messages, files, isOwner, onChanged, only }: {
  project: Project;
  messages: ProjectMessage[];
  /** The project's files: the base plans to mark on, and the files sent with answers. */
  files: ProjectFile[];
  isOwner: boolean;
  onChanged: () => void;
  /** Only the questions still open (what waits for an answer), or only those already answered. Default: all. */
  only?: "open" | "answered";
}) {
  const { user } = useAuth();
  // A question the owner passed on to the worker (5a) has his question as parent: the owner sees it under his own.
  const questions = questionsFor(messages, isOwner)
    .filter((q) => !only || (only === "open") === (q.status === "open"));
  const passedOn = (id: string) => messages.filter((m) => m.kind === "question" && m.parent_id === id && m.status !== "withdrawn");
  const answerIds = messages.filter((m) => m.kind === "answer").map((m) => m.id);
  // Files sent with answers (4e). Row level security: the one who answered, the owner and the PC.
  // Before the early return below: a hook must run on every render.
  const linked = useQuery({
    queryKey: ["projects", "answer-files", project.id, answerIds.join(",")],
    queryFn: () => listAnswerFiles(answerIds),
    enabled: answerIds.length > 0,
  });
  if (questions.length === 0) return null;
  const open = questions.filter((q) => q.status === "open" && (isOwner || q.audience === "worker"));
  const answersOf = (id: string) => messages.filter((m) => m.kind === "answer" && m.parent_id === id);
  const filesOf = (answerId: string) => (linked.data ?? []).filter((l) => l.message_id === answerId)
    .map((l) => files.find((f) => f.id === l.file_id)).filter((f): f is ProjectFile => !!f);
  // An answer sent while a file link failed (network): the ids are in its payload, so the link can be finished later.
  const unlinkedOf = (a: ProjectMessage) => {
    const ids = Array.isArray(a.payload?.file_ids) ? (a.payload!.file_ids as unknown[]).map(String) : [];
    if (!linked.isSuccess || a.author !== user?.id) return [];
    return ids.filter((id) => !(linked.data ?? []).some((l) => l.message_id === a.id && l.file_id === id));
  };

  return (
    <Section
      title={only === "answered" ? "שאלות שנענו" : isOwner ? "שאלות" : open.length ? "שאלות אליך" : "שאלות ותשובות"}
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
            <div key={a.id} className="mt-2 rounded-xl bg-muted/60 p-2.5 text-sm">
              <p className="whitespace-pre-wrap"><span className="font-bold">תשובה: </span>{a.body}</p>
              {filesOf(a.id).map((f) => (
                <p key={f.id} className="mt-1 flex items-center gap-1 text-xs text-muted-foreground" dir="auto">
                  <Paperclip className="h-3.5 w-3.5 shrink-0" aria-hidden /> {f.original_name}
                  <span>· {f.transfer_state === "received_verified" ? "התקבל במשרד" : "ממתין להעברה למשרד"}</span>
                </p>
              ))}
              {unlinkedOf(a).length > 0 && (
                <FinishLinks answerId={a.id} fileIds={unlinkedOf(a)} onDone={() => void linked.refetch()} />
              )}
            </div>
          ))}
          {isOwner && passedOn(q.id).map((w) => (
            <div key={w.id} className="mt-2 rounded-xl border border-dashed border-border p-2.5 text-sm">
              <p className="flex items-center gap-1 text-xs font-semibold text-muted-foreground">
                <Forward className="h-3.5 w-3.5" aria-hidden /> הועבר לעובד · {w.status === "open" ? "ממתין לתשובה" : "העובד ענה"}
              </p>
              <p className="mt-0.5 whitespace-pre-wrap">{w.body}</p>
              {answersOf(w.id).map((a) => (
                <div key={a.id} className="mt-1.5 rounded-lg bg-muted/60 p-2">
                  <p className="whitespace-pre-wrap"><span className="font-bold">תשובת העובד: </span>{a.body}</p>
                  {filesOf(a.id).map((f) => (
                    <p key={f.id} className="mt-1 flex items-center gap-1 text-xs text-muted-foreground" dir="auto">
                      <Paperclip className="h-3.5 w-3.5 shrink-0" aria-hidden /> {f.original_name}
                    </p>
                  ))}
                </div>
              ))}
              {answersOf(w.id).length > 0 && q.status === "open" && (
                <p className="mt-1 text-xs text-muted-foreground">בדוק את התשובה וענה על השאלה שלך למטה. רק התשובה שלך נכנסת לעבודה.</p>
              )}
            </div>
          ))}
          {isOwner && q.audience === "owner" && q.status === "open" && !passedOn(q.id).some((w) => w.status === "open") && (
            <ForwardBox project={project} q={q} onDone={onChanged} />
          )}
          {q.status === "open" && (isOwner || q.audience === "worker") && (
            <AnswerBox project={project} q={q} files={files} onDone={onChanged} />
          )}
        </div>
      ))}
    </Section>
  );
}

/**
 * The owner passes one of his questions on to the worker (5a). The text can be edited first; the worker's
 * answer comes back to the owner, whose own question stays open (and blocking) until he answers it himself.
 */
function ForwardBox({ project, q, onDone }: { project: Project; q: ProjectMessage; onDone: () => void }) {
  const [text, setText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (text === null) {
    return (
      <button className={cn(QUIET, "mt-2")} onClick={() => setText(q.body)}>
        <Forward className="h-4 w-4" aria-hidden /> העבר לעובד
      </button>
    );
  }
  async function send() {
    const body = (text ?? "").trim();
    if (!body) return;
    if (leaksInternal(body)) { toast.error("בנוסח יש מילה פנימית (למשל שם כלי או נתיב). נסחו מחדש."); return; }
    setBusy(true);
    try {
      const p = q.payload ?? {};
      await postMessage({
        projectId: project.id, clientMsgId: uuid(), kind: "question", audience: "worker", body, parent: q.id,
        answerType: q.answer_type, payload: { unit: p.unit ?? null, options: p.options ?? null, allow: p.allow ?? ["unknown"] },
      });
      toast.success("השאלה הועברה לעובד");
      setText(null);
      onDone();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mt-2 space-y-2 rounded-xl bg-muted/40 p-2.5">
      <p className="text-xs font-semibold">הנוסח שהעובד יראה (אפשר לערוך):</p>
      <Textarea rows={3} value={text} maxLength={10000} onChange={(e) => setText(e.target.value)} />
      <div className="flex flex-wrap gap-2">
        <button className={SEND} disabled={busy || !text.trim()} onClick={send}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} שליחה לעובד
        </button>
        <button className={QUIET} disabled={busy} onClick={() => setText(null)}>ביטול</button>
      </div>
    </div>
  );
}

/** The answer was sent but linking a file failed (e.g. no network): link the rest. Linking again changes nothing. */
function FinishLinks({ answerId, fileIds, onDone }: { answerId: string; fileIds: string[]; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    try {
      for (const id of fileIds) await attachFileToAnswer(id, answerId);
      toast.success("הקבצים צורפו לתשובה");
      onDone();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mt-2 space-y-1">
      <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">
        {fileIds.length === 1 ? "קובץ אחד לא צורף לתשובה" : `${fileIds.length} קבצים לא צורפו לתשובה`} (בעיית תקשורת).
      </p>
      <button className={QUIET} disabled={busy} onClick={run}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Paperclip className="h-4 w-4" />} השלמת צירוף הקבצים
      </button>
    </div>
  );
}

/** Units the office writes in short (m, m2) shown as a worker reads them. */
const UNIT_HE: Record<string, string> = {
  m: "מטר", cm: "ס\"מ", m2: "מ\"ר", "m²": "מ\"ר", km: "ק\"מ", people: "אנשים", pcs: "יחידות", units: "יחידות",
};

/**
 * Files added to an answer before it is sent: a photo, or a marking drawn on a base plan. Each is declared at once
 * (role answer_attachment, while the question is open) and linked to the answer when it is sent.
 */
function AnswerFiles({ project, q, files, att, setAtt, busy }: {
  project: Project; q: ProjectMessage; files: ProjectFile[];
  att: { id: string; name: string }[]; setAtt: (f: (a: { id: string; name: string }[]) => { id: string; name: string }[]) => void;
  busy: boolean;
}) {
  const bases = files.filter((f) => categoryOf(f.role) === "base");
  const camRef = useRef<HTMLInputElement>(null);
  const galRef = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState(false);
  const word = `תשובה${q.ref_code ? `-${q.ref_code}` : ""}`;
  const markup = useBaseMarkup(project, async (blob, parent, page) => {
    const n = att.length + 1;
    const name = markupName(parent, n, page, word);
    const r = await addFileGetId(project, blob, name, "answer_attachment", {
      parentId: parent.id, version: n, note: page ? `עמוד ${page}` : undefined,
    });
    if (r.fileId && r.result !== "refused") setAtt((a) => [...a, { id: r.fileId!, name }]);
  });
  const markable = bases.filter((b) => markup.canMark(b));

  async function onPicked(list: FileList | null) {
    const picked = Array.from(list ?? []);
    if (camRef.current) camRef.current.value = "";
    if (galRef.current) galRef.current.value = "";
    if (picked.length === 0) return;
    setAdding(true);
    try {
      for (const f of picked) {
        const name = f.name || `${word}-${Date.now()}.jpg`;
        const r = await addFileGetId(project, f, name, "answer_attachment");
        if (r.fileId && r.result !== "refused") setAtt((a) => [...a, { id: r.fileId!, name }]);
      }
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setAdding(false);
      void markup.refreshLocal();
    }
  }

  return (
    <div className="space-y-2">
      {att.length > 0 && (
        <ul className="space-y-1">
          {att.map((f) => (
            <li key={f.id} className="flex items-center gap-1.5 rounded-lg bg-muted/50 px-2 py-1 text-xs" dir="auto">
              <Paperclip className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span className="flex-1 truncate">{f.name}</span>
              <button className="grid h-8 w-8 place-items-center" aria-label={`הורדת ${f.name} מהתשובה`} onClick={() => {
                setAtt((a) => a.filter((x) => x.id !== f.id));
                // Not part of the answer: removed from the project too, so the office does not wait for it.
                void cancelFile(f.id).catch(() => undefined);
              }}>
                <X className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="grid grid-cols-2 gap-2">
        <button className={QUIET} disabled={busy || adding} onClick={() => camRef.current?.click()}>
          {adding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />} צילום
        </button>
        <button className={QUIET} disabled={busy || adding} onClick={() => galRef.current?.click()}>
          <Paperclip className="h-4 w-4" /> מהגלריה
        </button>
        {markable.map((b) => (
          <button key={b.id} className={`${QUIET} last:odd:col-span-2`} disabled={busy || markup.busyId === b.id} onClick={() => markup.open(b)}>
            {markup.busyId === b.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <PenLine className="h-4 w-4" />}
            {markable.length > 1 ? `סימון על ${b.original_name}` : "סימון על התוכנית"}
          </button>
        ))}
      </div>
      {q.answer_type === "mark" && markable.length === 0 && (
        <p className="text-xs text-muted-foreground">תוכנית הבסיס לא שמורה בטלפון הזה. אפשר לצלם דף מודפס שסימנתם בעט.</p>
      )}
      {/* `capture` asks for the camera by name: without it a recent Android opens the gallery alone. */}
      <input ref={camRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => onPicked(e.target.files)} />
      <input ref={galRef} type="file" accept="image/*,application/pdf,.pdf" className="hidden" multiple onChange={(e) => onPicked(e.target.files)} />
      {markup.ui}
    </div>
  );
}

function AnswerBox({ project, q, files, onDone }: { project: Project; q: ProjectMessage; files: ProjectFile[]; onDone: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msgId] = useState(uuid);
  const [att, setAtt] = useState<{ id: string; name: string }[]>([]);
  const rawUnit = typeof q.payload?.unit === "string" ? q.payload.unit : "";
  const unit = UNIT_HE[rawUnit] ?? rawUnit;
  const options = Array.isArray(q.payload?.options) ? (q.payload!.options as unknown[]).map(String) : [];

  async function answer(body: string, type: ProjectMessage["answer_type"], payload?: Record<string, unknown>) {
    // A photo or a marking may be the whole answer; the database keeps a short line with it.
    const line = body.trim() || (att.length > 0 ? "ראו את הקובץ המצורף" : "");
    if (!line) {
      toast.error("כתבו תשובה, צרפו תמונה או סמנו על התוכנית. או בחרו \"לא ידוע\"");
      return;
    }
    setBusy(true);
    try {
      const id = await postMessage({
        projectId: project.id, clientMsgId: msgId, kind: "answer", audience: q.audience, body: line,
        parent: q.id, answerType: type,
        // The file ids go with the answer: if a link below fails, the answer still says which files are its own.
        payload: att.length > 0 ? { ...(payload ?? {}), files: att.length, file_ids: att.map((f) => f.id) } : payload ?? null,
      });
      for (const f of att) await attachFileToAnswer(f.id, id);
      toast.success(att.length > 0 ? "התשובה והקבצים נשלחו. העבירו את הקבצים למשרד" : "התשובה נשלחה");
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
      <div className="mt-3 space-y-2">
      <AnswerFiles project={project} q={q} files={files} att={att} setAtt={setAtt} busy={busy} />
      <div className="grid grid-cols-3 gap-2">
        <button className={QUIET} disabled={busy} onClick={() => answer("כן", "yes_no", { value: true })}>כן</button>
        <button className={QUIET} disabled={busy} onClick={() => answer("לא", "yes_no", { value: false })}>לא</button>
        {unknown}
      </div>
      </div>
    );
  }
  if (q.answer_type === "choice" && options.length > 0) {
    return (
      <div className="mt-3 space-y-2">
      <AnswerFiles project={project} q={q} files={files} att={att} setAtt={setAtt} busy={busy} />
      <div className="grid grid-cols-2 gap-2">
        {options.map((o) => (
          <button key={o} className={QUIET} disabled={busy} onClick={() => answer(o, "choice", { value: o })}>{o}</button>
        ))}
        {unknown}
      </div>
      </div>
    );
  }
  if (q.answer_type === "number_unit") {
    return (
      <div className="mt-3 space-y-2">
        <AnswerFiles project={project} q={q} files={files} att={att} setAtt={setAtt} busy={busy} />
        <div className="flex items-center gap-2">
          <Input inputMode="decimal" dir="ltr" value={text} onChange={(e) => setText(e.target.value.replace(/[^\d.]/g, ""))} placeholder="מספר" />
          {unit && <span className="shrink-0 text-sm font-semibold">{unit}</span>}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button className={SEND} disabled={busy || !text} onClick={() => answer(`${text}${unit ? ` ${unit}` : ""}`, "number_unit", { value: Number(text), unit: rawUnit })}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} שליחה
          </button>
          {unknown}
        </div>
      </div>
    );
  }
  return (
    <div className="mt-3 space-y-2">
      <Textarea rows={2} value={text} maxLength={10000} onChange={(e) => setText(e.target.value)}
        placeholder={q.answer_type === "mark" ? "סמנו על התוכנית או צרפו תמונה. אפשר גם לכתוב" : "התשובה שלך"} />
      <AnswerFiles project={project} q={q} files={files} att={att} setAtt={setAtt} busy={busy} />
      <div className="grid grid-cols-2 gap-2">
        <button className={SEND} disabled={busy || (!text.trim() && att.length === 0)}
          onClick={() => answer(text, q.answer_type === "mark" || q.answer_type === "photo" ? q.answer_type : "text")}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} שליחה
        </button>
        {unknown}
      </div>
    </div>
  );
}

/** Short messages between the worker and the office (kind "note"). */
export function NotesSection({ project, messages, onChanged, isOwner = false }: {
  project: Project;
  messages: ProjectMessage[];
  onChanged: () => void;
  /** The owner writes to the worker; a worker writes to the office. */
  isOwner?: boolean;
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
          <Textarea rows={2} value={text} maxLength={10000} onChange={(e) => setText(e.target.value)} placeholder={isOwner ? "הודעה קצרה לעובד" : "הודעה קצרה למשרד"} />
          <button className={SEND} disabled={busy || !text.trim()} onClick={send}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} שליחת הודעה
          </button>
        </div>
      )}
    </Section>
  );
}

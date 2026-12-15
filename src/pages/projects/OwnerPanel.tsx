/**
 * The owner's management of one project: its full status, the moves only he
 * makes (approve to start, continue after answers, send to correction, ask
 * for the final files, approve them, delivered, closed, hold, cancel),
 * questions to the worker, corrections, versions, lesson proposals and the log.
 *
 * Shown only to the owner. The database refuses every one of these moves to
 * anyone else anyway (set_status, post_message, set_message_status).
 */
import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Camera, ClipboardList, GitBranch, Mail, History, Lightbulb, Link2, Loader2, MessageCirclePlus, Paperclip, Plus, ShieldAlert, Wrench, X } from "lucide-react";
import { toast } from "sonner";
import { Check, Hint, Section } from "@/components/ds";
import { Textarea } from "@/components/ui/textarea";
import {
  approveFinal, attachFileToCorrection, finalBlockers, listApprovals, listBuildFiles, listBuildMails, listBuilds, listCorrectionFiles, listEvents, postMessage,
  setMessageStatus, setStatus, type Approval, type Build,
  type AnswerType, type FileRole, type Project, type ProjectFile, type ProjectMessage,
} from "@/lib/projects/api";
import { uuid } from "@/lib/projects/files";
import { FINAL_MOVES, leaksInternal, OWNER_STATUS, ownerActions, ROLE_LABEL, shortDate, type OwnerAction } from "@/lib/projects/labels";
import { cn } from "@/lib/utils";
import { addFileGetId } from "./FilesSection";
import { isV2 } from "@/lib/projects/eventForm";

/** Files a final version of each product holds (the database checks the same). */
const FINAL_COUNT: Record<NonNullable<Build["product"]>, number> = { plan: 4, binder: 2, package: 6 };
const PRODUCT_HE: Record<NonNullable<Build["product"]>, string> = { plan: "תוכנית", binder: "אוגדן", package: "תוכנית + אוגדן" };
const FINDING_CAT: Record<string, string> = { required: "נדרש", recommendation: "המלצה", approval: "לאישורך", missing: "חסר" };
import { CTA, DANGER, errorText, QUIET, StatusChip } from "./shared";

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
  const finalIds = (builds.data ?? []).filter((b) => b.kind === "final").map((b) => b.id);
  const buildFiles = useQuery({
    queryKey: ["projects", "build_files", project.id, finalIds.join(",")],
    queryFn: () => listBuildFiles(finalIds), enabled: finalIds.length > 0,
  });
  const approvals = useQuery({ queryKey: ["projects", "approvals", project.id, project.row_version], queryFn: () => listApprovals(project.id) });
  const events = useQuery({ queryKey: ["projects", "events", project.id, project.row_version], queryFn: () => listEvents(project.id) });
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
  // The log stays closed until asked for (owner, 6.12.2026).
  const [showLog, setShowLog] = useState(false);

  const corrections = messages.filter((m) => m.kind === "correction");
  const lessons = messages.filter((m) => m.kind === "lesson");
  const findings = messages.filter((m) => m.kind === "finding");
  const actions = ownerActions(project.status, project.status_before_hold);
  // 5a: open blocking questions keep the plan from going final (the database refuses too).
  const blockers = messages.filter((m) => m.kind === "question" && m.blocking && m.status === "open");
  const blockedFinal = (a: OwnerAction) => FINAL_MOVES.includes(a.to) && blockers.length > 0;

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
      } else if (a.to === "corrections" && note) {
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
  const fileName = (id: string) => files.find((f) => f.id === id)?.original_name ?? "קובץ";
  const approvalOf = (b: Build): Approval | undefined => (approvals.data ?? []).find((x) => x.build_id === b.id);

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
              disabled={busy || (GATED.includes(a.to) && missing.length > 0) || blockedFinal(a)}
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
        {actions.some(blockedFinal) && (
          <Hint>
            אי אפשר להפיק גרסה סופית: {blockers.length === 1 ? "שאלה חוסמת אחת עוד פתוחה" : `${blockers.length} שאלות חוסמות עוד פתוחות`}
            {blockers.some((b) => b.ref_code) && <> (<span dir="ltr">{blockers.map((b) => b.ref_code).filter(Boolean).join(", ")}</span>)</>}.
            {" "}ענה עליהן או העבר אותן לעובד, ואז "המשך עם התשובות".
          </Hint>
        )}
        {noteFor && (noteFor.to === "corrections" || noteFor.to === "ready_for_work") && (
          <CorrectionsBox action={noteFor} busy={busy} optional={noteFor.to === "ready_for_work"} onCancel={() => setNoteFor(null)}
            onSend={(items) => move(noteFor, items.map((it) => it.text.trim()).join("\n") || undefined, items)} />
        )}
        {noteFor && noteFor.to !== "corrections" && noteFor.to !== "ready_for_work" && <NoteBox action={noteFor} busy={busy} onCancel={() => setNoteFor(null)} onSend={(t) => move(noteFor, t)} />}
        {v2 && (finalBlock.data ?? []).length > 0 && (
          <div className="rounded-2xl border border-border/70 p-3">
            <p className="flex items-center gap-1.5 text-sm font-bold"><ShieldAlert className="h-4 w-4" /> חוסם אישור סופי:</p>
            <ul className="mt-1.5 list-disc space-y-0.5 ps-5 text-sm">
              {(finalBlock.data ?? []).map((b, i) => <li key={b.code + i}>{b.text}</li>)}
            </ul>
          </div>
        )}
        <Hint>האישור הסופי נשמר רק אצלך. המחשב במשרד לא יכול לאשר.</Hint>
      </Section>

      <AskWorker project={project} messages={messages} onChanged={onChanged} />

      {corrections.length > 0 && (
        <CorrectionsSection project={project} files={files} messages={messages} corrections={corrections} onChanged={onChanged} />
      )}

      <Section title="גרסאות" icon={GitBranch}>
        {(builds.data ?? []).length === 0 && <Hint>עוד אין גרסאות.</Hint>}
        {(builds.data ?? []).map((b) => (
          <div key={b.id} className="rounded-2xl border border-border/70 p-3 text-sm">
            <div className="flex items-center gap-2">
              <span className="font-bold" dir="ltr">{b.kind === "review" ? `v${b.build_no}` : `סופי #${b.build_no}`}</span>
              {v2 && b.product && <span className="text-xs text-muted-foreground">{PRODUCT_HE[b.product]}</span>}
              <span className="min-w-0 flex-1 truncate text-muted-foreground" dir="auto">{reviewName(b.review_file_id) ?? ""}</span>
              {b.kind === "final" && <FinalChip build={b} approval={approvalOf(b)} inForce={project.approved_build_id === b.id} />}
              <span className="text-xs text-muted-foreground">{shortDate(b.created_at)}</span>
            </div>
            {mailsOf(b).map((m) => (
              <div key={m.sent_at} className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                <Mail className="h-3.5 w-3.5 shrink-0" />
                <span className="shrink-0">נשלח למייל {shortDate(m.sent_at)}</span>
                <span className="min-w-0 flex-1 truncate" dir="auto" title={m.subject}>· {m.subject}</span>
              </div>
            ))}
            {b.kind === "final" && filesOf(b).length > 0 && (
              <ul className="mt-2 space-y-0.5 text-xs text-muted-foreground">
                {filesOf(b).map((f) => (
                  <li key={f.role} className="flex gap-2">
                    <span className="min-w-0 flex-1 truncate" dir="auto">{fileName(f.file_id)}</span>
                    <span className="tabular-nums">{fmtSize(f.size_bytes)}</span>
                    <span className="font-mono" dir="ltr" title={f.sha256}>{f.sha256.slice(0, 8)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
        {(approvals.data ?? []).length > 0 && (
          <Hint>
            אישור נעול לגרסה ולקבצים שלה. פתיחה מחדש מבטלת את תוקף האישור (הוא נשאר בהיסטוריה), והגרסה הבאה צריכה אישור חדש.
          </Hint>
        )}
        <Hint>הקבצים עצמם נמצאים במחשב המשרד (אין העלאה לענן).</Hint>
      </Section>

      {findings.length > 0 && (
        <Section title="ממצאים מקצועיים" icon={ShieldAlert}>
          <Hint>מה שעלה בבדיקה של התוכנית והאוגדן. ממצא פתוח חוסם אישור סופי.</Hint>
          {findings.map((f) => (
            <div key={f.id} className="rounded-2xl border border-border/70 p-3">
              <div className="flex items-start gap-2">
                <span className="text-xs font-bold text-muted-foreground" dir="ltr">{f.ref_code}</span>
                {typeof f.payload?.category === "string" && <StatusChip tone="neutral">{FINDING_CAT[f.payload.category] ?? f.payload.category}</StatusChip>}
                <p className="flex-1 whitespace-pre-wrap text-sm">{f.body}</p>
              </div>
              {f.status === "open" ? (
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <button className={QUIET} onClick={() => mark(f, "accepted")}>מאשר</button>
                  <button className={QUIET} onClick={() => mark(f, "rejected")}>לא מאשר</button>
                </div>
              ) : (
                <StatusChip tone={f.status === "accepted" ? "done" : "muted"}>{f.status === "accepted" ? "אושר" : "לא אושר"}</StatusChip>
              )}
            </div>
          ))}
        </Section>
      )}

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
        <button type="button" className={QUIET} onClick={() => setShowLog((v) => !v)} aria-expanded={showLog}>
          {showLog ? "הסתרת היומן" : "הצג יומן"}
        </button>
        {showLog && (events.data ?? []).length === 0 && <Hint>אין עדיין רישומים.</Hint>}
        {showLog && (events.data ?? []).slice(0, 25).map((e) => (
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
function CorrectionsBox({ action, busy, optional = false, onCancel, onSend }: {
  action: OwnerAction; busy: boolean; optional?: boolean; onCancel: () => void; onSend: (items: CorrItem[]) => void;
}) {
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
    <div className="space-y-2 rounded-2xl bg-muted/50 p-3">
      <p className="text-sm font-bold">{action.label}</p>
      {optional && <Hint>ראית עוד משהו לתקן, גם אם לא נשאלת עליו? כתוב אותו כאן (לא חובה). אם אין, לחץ "המשך".</Hint>}
      <input ref={input} type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => onPicked(e.target.files)} />
      {items.map((it, i) => (
        <div key={it.key} className="space-y-2 rounded-xl border border-border/70 bg-background p-2">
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
      <div className="grid grid-cols-2 gap-2">
        <button className={QUIET} disabled={busy || (!optional && filled.length === 0) || photoWithoutText} onClick={() => onSend(filled)}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {optional ? (filled.length ? "המשך עם התיקונים" : "המשך") : "שליחה"}
        </button>
        <button className={QUIET} onClick={onCancel}>ביטול</button>
      </div>
    </div>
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
        {([["text", "תשובה חופשית"], ["yes_no", "כן / לא"], ["number_unit", "מספר"], ["mark", "סימון על התוכנית או תמונה"]] as [AnswerType, string][]).map(([v, l]) => (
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
      <Hint>תמונה או סימון שמקושרים לתיקון מופיעים במשרד ליד התיקון הזה. תמונה חדשה נשמרת בטלפון, ונשלחת למשרד עם שאר הקבצים.</Hint>
    </Section>
  );
}

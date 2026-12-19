/**
 * The thread: what came into the project, oldest first. A person's words sit in a soft bubble; what the
 * system made of them answers underneath as a title block, so the two are never confused.
 */
import { Fragment } from "react";
import { Check, FileText, Image as ImageIcon, Loader2 } from "lucide-react";
import { clock, dayLabel, type StoredIntake, type ThreadItem } from "@/lib/projects/chatThread";
import { ROLE_LABEL } from "@/lib/projects/labels";
import { Block } from "./Block";

export interface PendingNote {
  id: string;
  body: string;
  at: string;
  /** reading = the service is reading it; sending = on its way; sent = waiting to show in the list. */
  phase: "reading" | "sending" | "sent";
  sentId?: string;
  intake?: StoredIntake | null;
}

export function Result({ intake, undone, onUndo, busy }: {
  intake: StoredIntake;
  undone?: boolean;
  /** Present while this message's update can still be taken back. */
  onUndo?: () => void;
  busy?: boolean;
}) {
  const cells = intake.changes.map((c, i) => ({ key: String(i), label: c.label, value: c.value, was: c.was }));
  return (
    <>
      {cells.length > 0 && (
        <div className="pc-result">
          <p className="pc-result-cap">
            {intake.state === "written" && !undone && <><Check className="h-3.5 w-3.5" aria-hidden /> נכתב בטופס</>}
            {intake.state === "written" && undone && "העדכון בוטל"}
            {intake.state === "failed" && "לא נכתב בטופס"}
          </p>
          <Block cells={cells} undone={undone || intake.state === "failed"} />
          {(onUndo || intake.state === "failed") && (
            <div className="pc-result-foot">
              {intake.state === "failed" && <span>הפרויקט השתנה בינתיים. אפשר לכתוב שוב.</span>}
              {onUndo && !undone && (
                <button type="button" className="pc-link" onClick={onUndo} disabled={busy}>
                  {busy ? "מבטל…" : "ביטול העדכון"}
                </button>
              )}
            </div>
          )}
        </div>
      )}
      {cells.length === 0 && intake.state === "off" && <p className="pc-quiet">נשמר כהודעה. ההבנה האוטומטית לא זמינה כרגע.</p>}
      {cells.length === 0 && intake.state === "none" && intake.ask.length === 0 && <p className="pc-quiet">נשמר כהודעה</p>}
      {intake.ask.map((q) => <p key={q} className="pc-ask">{q}</p>)}
    </>
  );
}

export function Thread({ items, pending, isOwner, undoable, undoing, onUndo, onAnswer }: {
  items: ThreadItem[];
  pending: PendingNote[];
  isOwner: boolean;
  /** Ids of the notes whose update this session can still take back. */
  undoable: string[];
  undoing: string | null;
  onUndo: (id: string) => void;
  onAnswer: () => void;
}) {
  const other = isOwner ? "העובד" : "המשרד";
  let day = "";
  const divider = (at: string) => {
    const d = dayLabel(at);
    if (d === day) return null;
    day = d;
    return <p className="pc-day">{d}</p>;
  };

  return (
    <>
      {items.map((it) => (
        <Fragment key={it.id}>
          {divider(it.at)}
          {it.kind === "note" && (
            <>
              <div className="pc-bubble" data-mine={it.mine}>
                {!it.mine && <span className="pc-who">{other}</span>}
                {it.body}
                <time className="pc-time" dateTime={it.at}>{clock(it.at)}</time>
              </div>
              {it.intake && (
                <Result
                  intake={it.intake} undone={it.undone} busy={undoing === it.id}
                  onUndo={undoable.includes(it.id) && !it.undone ? () => onUndo(it.id) : undefined}
                />
              )}
            </>
          )}
          {it.kind === "undo" && <p className="pc-status"><span>העדכון בוטל</span><time dateTime={it.at}>{clock(it.at)}</time></p>}
          {it.kind === "question" && (
            <div className="pc-question" data-open={it.open}>
              <span className="pc-who">{it.open ? "שאלה מהמשרד" : "שאלה מהמשרד, נענתה"}</span>
              {it.body}
              {it.open && <div><button type="button" className="pc-link" onClick={onAnswer}>לענות</button></div>}
            </div>
          )}
          {it.kind === "answer" && (
            <div className="pc-bubble" data-mine={it.mine}>
              <span className="pc-who">תשובה</span>
              {it.body}
              <time className="pc-time" dateTime={it.at}>{clock(it.at)}</time>
            </div>
          )}
          {it.kind === "files" && (
            <div className="pc-files" data-mine={it.mine}>
              {it.files.map((f) => (
                <div key={f.id} className="pc-file">
                  {(f.mime_type ?? "").startsWith("image/") ? <ImageIcon className="h-4 w-4 shrink-0" aria-hidden /> : <FileText className="h-4 w-4 shrink-0" aria-hidden />}
                  <b>{ROLE_LABEL[f.role]}</b>
                  <span dir="auto">{f.original_name}</span>
                </div>
              ))}
            </div>
          )}
          {it.kind === "status" && <p className="pc-status"><b>{it.text}</b><time dateTime={it.at}>{clock(it.at)}</time></p>}
        </Fragment>
      ))}

      {pending.map((n) => (
        <Fragment key={n.id}>
          {divider(n.at)}
          <div className="pc-bubble" data-mine="true">{n.body}</div>
          {n.phase === "reading" && <p className="pc-quiet flex items-center gap-2"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> קורא…</p>}
          {n.phase !== "reading" && n.intake && <Result intake={n.intake} />}
        </Fragment>
      ))}
    </>
  );
}

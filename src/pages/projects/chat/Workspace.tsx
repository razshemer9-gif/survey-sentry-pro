/**
 * Projects as a chat (owner, 19.12.2026: "the work is dynamic; it is easier to say what I know than to
 * fill tab after tab").
 *
 * Three columns: every project on the left, the project's thread in the middle, and its sheet on the
 * right. Whatever a person writes in the thread is kept as a message; what it holds for the form is
 * written into the form and shown back as a title block, with a way to take it back. The form stays the
 * one truth: the wizard, the summary and the office all read what the chat wrote.
 *
 * On a phone the thread is the screen, and the two side columns slide in over it.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUp, ExternalLink, List, Loader2, MapPin, Paperclip, Table2, X } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/contexts/AuthContext";
import {
  getProject, listEvents, listFiles, listMessages, listProjects, postMessage, understand, workerLabel,
  type FileRole, type Project,
} from "@/lib/projects/api";
import { storeIntake, threadOf, type IntakeState } from "@/lib/projects/chatThread";
import { uuid } from "@/lib/projects/files";
import { applyIntake, kindOf, missingOf, sheetCells, specOf, undoIntake, type Change, type Intake, type Undo } from "@/lib/projects/intake";
import { OWNER_STATUS, turnFor, TYPE_LABEL, workerCanAddFiles } from "@/lib/projects/labels";
import { chatCanWrite, saveSheet, sheetOf } from "@/lib/projects/sheetSave";
import { addFileGetId, BASE_EXT, useAutoUpload } from "../FilesSection";
import { QuestionsSection } from "../MessagesSection";
import { errorText, Problem, Spinner, useProjectsAccess } from "../shared";
import { SiteMapper } from "../SiteMapper";
import { Block, type BlockCell } from "./Block";
import { Rail } from "./Rail";
import { Thread, type PendingNote } from "./Thread";
import "./chat.css";

function useWide(): boolean {
  const [wide, setWide] = useState(() => window.matchMedia("(min-width: 1024px)").matches);
  useEffect(() => {
    const m = window.matchMedia("(min-width: 1024px)");
    const on = () => setWide(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return wide;
}

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export default function ChatWorkspace() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const access = useProjectsAccess();
  const isOwner = !!access.data?.isOwner;
  const wide = useWide();
  const [railOpen, setRailOpen] = useState(false);

  const list = useQuery({ queryKey: ["projects", "list"], queryFn: listProjects, enabled: access.isSuccess, refetchInterval: 30_000 });
  const projects = useMemo(() => list.data ?? [], [list.data]);
  // The worker's labels come from the database, one per project.
  const labels = useQuery({
    queryKey: ["projects", "labels", projects.map((p) => p.id + p.row_version).join()],
    queryFn: async () => {
      const out: Record<string, string> = {};
      await Promise.all(projects.map(async (p) => { out[p.id] = (await workerLabel(p.id)) ?? ""; }));
      return out;
    },
    enabled: !!list.data && !isOwner,
  });

  // A wide screen with no project chosen opens the first one that waits for me.
  useEffect(() => {
    if (id || !wide || projects.length === 0) return;
    const first = projects.find((p) => turnFor(p.status, isOwner, labels.data?.[p.id]) === "mine") ?? projects[0];
    navigate(`/projects/chat/${first.id}`, { replace: true });
  }, [id, wide, projects, isOwner, labels.data, navigate]);

  const project = useQuery({ queryKey: ["projects", "one", id], queryFn: () => getProject(id!), enabled: !!id, refetchInterval: 20_000 });
  const p = project.data ?? null;

  return (
    <div className="pc" dir="rtl">
      <Rail
        projects={projects} labels={labels.data} isOwner={isOwner} currentId={id} canCreate={!!access.data?.canCreate}
        open={railOpen} full={!id && !wide} onClose={() => setRailOpen(false)}
      />
      {railOpen && <button type="button" className="pc-scrim" aria-label="סגירת הרשימה" onClick={() => setRailOpen(false)} />}

      {p && (
        <Conversation
          key={p.id} p={p} isOwner={isOwner} userId={user?.id ?? null} label={labels.data?.[p.id]}
          onOpenRail={() => setRailOpen(true)}
        />
      )}
      {!p && (
        <main className="pc-main" dir="rtl">
          <div />
          <div className="pc-scroll grid">
            <div className="pc-empty">
              {(access.isLoading || list.isLoading || project.isLoading) && <Spinner />}
              {list.error && <Problem error={list.error} />}
              {project.error && <Problem error={project.error} />}
              {id && project.isSuccess && <p>הפרויקט לא נמצא או שאין גישה אליו.</p>}
              {!id && list.isSuccess && projects.length === 0 && <p>עוד אין פרויקטים.</p>}
            </div>
          </div>
        </main>
      )}
    </div>
  );
}

function Conversation({ p, isOwner, userId, label, onOpenRail }: {
  p: Project; isOwner: boolean; userId: string | null; label: string | undefined; onOpenRail: () => void;
}) {
  const qc = useQueryClient();
  const refresh = useCallback(() => { void qc.invalidateQueries({ queryKey: ["projects"] }); }, [qc]);
  const kind = kindOf(p);
  const closed = p.status === "closed" || p.status === "cancelled";
  const isRequester = !!userId && p.created_by === userId;
  const canEdit = (isOwner && !closed) || (isRequester && p.status === "draft");
  // The chat writes the form only where this person may edit it; elsewhere a message is a message.
  const writes = canEdit && chatCanWrite(p);
  const canAddFiles = isOwner ? !closed : workerCanAddFiles(p.status);

  const files = useQuery({ queryKey: ["projects", "files", p.id, p.row_version], queryFn: () => listFiles(p.id), refetchInterval: 20_000 });
  const messages = useQuery({ queryKey: ["projects", "messages", p.id, p.row_version], queryFn: () => listMessages(p.id), refetchInterval: 20_000 });
  const events = useQuery({ queryKey: ["projects", "events", p.id, p.row_version], queryFn: () => listEvents(p.id), enabled: isOwner });
  const fileList = useMemo(() => files.data ?? [], [files.data]);
  const messageList = useMemo(() => messages.data ?? [], [messages.data]);
  useAutoUpload(p, fileList, refresh);

  // The project as the last write left it: two messages in a row never write over each other.
  const latest = useRef(p);
  if (p.row_version > latest.current.row_version) latest.current = p;
  const queue = useRef<Promise<void>>(Promise.resolve());

  const [text, setText] = useState("");
  const [pending, setPending] = useState<PendingNote[]>([]);
  const undos = useRef(new Map<string, { undo: Undo; labels: string[] }>());
  const [undoable, setUndoable] = useState<string[]>([]);
  const [undoing, setUndoing] = useState<string | null>(null);
  const [fresh, setFresh] = useState<string[]>([]);
  const [picked, setPicked] = useState<File[]>([]);
  const [adding, setAdding] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [answering, setAnswering] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const items = useMemo(
    () => threadOf({ messages: messageList, files: fileList, events: events.data ?? [], userId, isOwner }),
    [messageList, fileList, events.data, userId, isOwner],
  );
  // A sent note leaves the waiting list once the thread itself shows it.
  const waiting = pending.filter((n) => !n.sentId || !messageList.some((m) => m.id === n.sentId));

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [items.length, waiting.length]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [text]);

  useEffect(() => {
    if (fresh.length === 0) return;
    const t = window.setTimeout(() => setFresh([]), 2600);
    return () => window.clearTimeout(t);
  }, [fresh]);

  const patch = (id: string, over: Partial<PendingNote>) => setPending((ps) => ps.map((n) => (n.id === id ? { ...n, ...over } : n)));

  async function deliver(id: string, body: string) {
    let state: IntakeState = "none";
    let changes: Change[] = [];
    let ask: string[] = [];
    let undo: Undo | null = null;
    if (writes) {
      let intake: Intake | null = null;
      try {
        intake = await understand(specOf(kind, sheetOf(latest.current), today()), body);
      } catch {
        state = "off";
      }
      if (intake) {
        const applied = applyIntake(kind, sheetOf(latest.current), intake);
        ask = applied.ask;
        if (applied.changes.length > 0) {
          changes = applied.changes;
          try {
            latest.current = await saveSheet(latest.current, applied.sheet);
            state = "written";
            undo = applied.undo;
            setFresh(changes.map((c) => c.key));
          } catch {
            state = "failed";
          }
        }
      }
    }
    const payload = writes ? storeIntake(state, changes, ask) : null;
    patch(id, { phase: "sending", intake: writes ? { state, changes, ask } : null });
    try {
      const sentId = await postMessage({ projectId: p.id, clientMsgId: id, kind: "note", audience: "worker", body, payload });
      if (undo) {
        undos.current.set(sentId, { undo, labels: changes.map((c) => c.label) });
        setUndoable((ids) => [...ids, sentId]);
      }
      patch(id, { phase: "sent", sentId });
    } catch (err) {
      toast.error(errorText(err));
      setPending((ps) => ps.filter((n) => n.id !== id));
      setText((t) => t || body);
    }
    refresh();
  }

  function send() {
    const body = text.trim();
    if (!body) return;
    const id = uuid();
    setPending((ps) => [...ps, { id, body, at: new Date().toISOString(), phase: writes ? "reading" : "sending" }]);
    setText("");
    queue.current = queue.current.then(() => deliver(id, body));
  }

  async function takeBack(noteId: string) {
    const kept = undos.current.get(noteId);
    if (!kept) return;
    setUndoing(noteId);
    try {
      await queue.current;
      latest.current = await saveSheet(latest.current, undoIntake(kind, sheetOf(latest.current), kept.undo));
      await postMessage({
        projectId: p.id, clientMsgId: uuid(), kind: "note", audience: "worker",
        body: `בוטל עדכון הטופס: ${kept.labels.join(", ")}`, payload: { undo_of: noteId },
      });
      undos.current.delete(noteId);
      setUndoable((ids) => ids.filter((x) => x !== noteId));
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setUndoing(null);
      refresh();
    }
  }

  async function addFiles(role: FileRole) {
    const list = picked;
    setPicked([]);
    setAdding(true);
    try {
      const bases = fileList.filter((f) => f.role === "base");
      let added = 0;
      for (const f of list) {
        if (role === "base" && f.name && !BASE_EXT.test(f.name)) { toast.error(`${f.name}: תוכנית היא PDF, DWG או תמונה`); continue; }
        // A sketch or a photo belongs to the base plan when there is exactly one.
        const extra = role === "marking" && bases.length === 1 ? { parentId: bases[0].id } : undefined;
        const r = await addFileGetId(p, f, f.name || `קובץ-${Date.now()}.jpg`, role, extra);
        if (r.result === "added") added += 1;
        if (r.result === "duplicate") toast.message(`${f.name} כבר נמצא בפרויקט`);
      }
      if (added > 0) toast.success(added === 1 ? "הקובץ נוסף" : `${added} קבצים נוספו`);
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setAdding(false);
      refresh();
    }
  }

  const ask = (labelText: string) => {
    setSheetOpen(false);
    setText((t) => `${t}${t && !t.endsWith("\n") ? "\n" : ""}${labelText}: `);
    window.setTimeout(() => box.current?.focus(), 0);
  };

  const sheet = sheetOf(p);
  const groups = sheetCells(kind, sheet);
  const missing = writes ? missingOf(kind, sheet) : [];
  const turn = turnFor(p.status, isOwner, label);
  const statusText = isOwner ? OWNER_STATUS[p.status] : label ?? "";
  const hasOpenQuestion = items.some((it) => it.kind === "question" && it.open);
  const nameCells: BlockCell[] = [
    { key: "code", label: "מספר", value: p.code },
    { key: "type", label: "סוג", value: TYPE_LABEL[p.type_code] ?? p.type_code },
    ...(statusText ? [{ key: "status", label: "מצב", value: statusText, wide: true }] : []),
  ];

  return (
    <>
      <main className="pc-main" dir="rtl">
        <header className="pc-head">
          <button type="button" className="pc-icon pc-only-narrow" aria-label="דף הפרויקט" onClick={() => setSheetOpen(true)}>
            <Table2 className="h-5 w-5" />
          </button>
          <div className="pc-head-text">
            <h1 className="pc-head-title">{p.title}</h1>
            <p className="pc-head-sub">
              {statusText && <b data-turn={turn}>{statusText}</b>}
              <span dir="ltr">{p.code}</span>
            </p>
          </div>
          <button type="button" className="pc-icon pc-only-narrow" aria-label="כל הפרויקטים" onClick={onOpenRail}>
            <List className="h-5 w-5" />
          </button>
        </header>

        <div className="pc-scroll" ref={scroller}>
          <div className="pc-col pc-thread" style={{ minHeight: "100%" }} aria-live="polite">
            {(messages.isLoading || files.isLoading) && <Spinner />}
            {messages.error && <Problem error={messages.error} />}
            {messages.isSuccess && items.length === 0 && waiting.length === 0 && (
              <div className="pc-empty">
                <h2>{writes ? "מה ידוע על הפרויקט?" : "עוד אין הודעות"}</h2>
                {writes && <p>כתבו כל פרט שמגיע, בכל סדר. מה שמתאים לטופס נכתב בו, והשאר נשמר כהודעה.</p>}
              </div>
            )}
            <Thread
              items={items} pending={waiting} isOwner={isOwner} undoable={undoable} undoing={undoing}
              onUndo={(noteId) => void takeBack(noteId)} onAnswer={() => setAnswering(true)}
            />
          </div>
        </div>

        <footer className="pc-foot">
          <div className="pc-col">
            {closed ? (
              <p className="pc-closed">הפרויקט {p.status === "cancelled" ? "בוטל" : "סגור"}. אי אפשר לכתוב בו.</p>
            ) : (
              <>
                {missing.length > 0 && (
                  <div className="pc-chips" role="group" aria-label="פרטים חסרים">
                    <span className="pc-chips-label">חסר</span>
                    {missing.map((c) => <button key={c.key} type="button" className="pc-chip" onClick={() => ask(c.label)}>{c.label}</button>)}
                  </div>
                )}
                <div className="pc-box">
                  {picked.length > 0 && (
                    <div className="pc-what" role="group" aria-label="סוג הקובץ">
                      <b dir="auto">{picked.length === 1 ? picked[0].name : `${picked.length} קבצים`}</b>
                      <button type="button" className="pc-pick" onClick={() => void addFiles("base")}>תוכנית בסיס</button>
                      <button type="button" className="pc-pick" onClick={() => void addFiles("marking")}>תמונה או סקיצה</button>
                      <button type="button" className="pc-icon" aria-label="ביטול הצירוף" onClick={() => setPicked([])}><X className="h-4 w-4" /></button>
                    </div>
                  )}
                  <textarea
                    ref={box} rows={1} value={text} maxLength={10000} dir="auto"
                    aria-label="הודעה" placeholder={writes ? "מה חדש בפרויקט?" : isOwner ? "הודעה לעובד" : "הודעה למשרד"}
                    onChange={(e) => setText(e.target.value)}
                    onKeyDown={(e) => {
                      // A keyboard with a real Enter key sends; on a phone Enter is a new line.
                      if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia("(pointer: fine)").matches) {
                        e.preventDefault();
                        send();
                      }
                    }}
                  />
                  <div className="pc-tools">
                    {canAddFiles && (
                      <>
                        <input
                          ref={fileInput} type="file" multiple hidden accept="image/*,application/pdf,.pdf,.dwg,.dxf"
                          onChange={(e) => { setPicked(Array.from(e.target.files ?? [])); e.target.value = ""; }}
                        />
                        <button type="button" className="pc-tool" disabled={adding} onClick={() => fileInput.current?.click()}>
                          {adding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Paperclip className="h-4 w-4" />} קובץ
                        </button>
                      </>
                    )}
                    {canEdit && (
                      <button type="button" className="pc-tool" onClick={() => setMapOpen(true)}>
                        <MapPin className="h-4 w-4" /> מפת האתר
                      </button>
                    )}
                    <button type="button" className="pc-send" aria-label="שליחה" disabled={!text.trim()} onClick={send}>
                      <ArrowUp className="h-5 w-5" />
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </footer>
      </main>

      {sheetOpen && <button type="button" className="pc-scrim" aria-label="סגירת דף הפרויקט" onClick={() => setSheetOpen(false)} />}
      <aside className="pc-sheet" dir="rtl" aria-label="דף הפרויקט" data-open={sheetOpen}>
        <div className="pc-sheet-head">
          <h2 className="pc-rail-title">דף הפרויקט</h2>
          <button type="button" className="pc-icon pc-only-narrow" aria-label="סגירת דף הפרויקט" onClick={() => setSheetOpen(false)}>
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="pc-sheet-body">
          <Block className="pc-name" cells={[{ key: "title", label: kind === "event" ? "שם האירוע" : kind === "storage" ? "שם האתר" : "שם מסחרי", value: p.title, wide: true }, ...nameCells]} />
          {groups.map((g, gi) => {
            // The name already heads the sheet.
            const cells = g.cells.filter((c) => !(gi === 0 && c.key === "title"));
            return (
              <section key={g.title} aria-label={g.title}>
                <h3 className="pc-sheet-group">{g.title}</h3>
                <Block
                  cells={cells.map((c) => ({ ...c, fresh: fresh.includes(c.key) }))}
                  onAsk={writes ? ask : undefined}
                />
              </section>
            );
          })}
        </div>
        <div className="pc-sheet-links">
          <Link to={`/projects/${p.id}`} className="pc-out">
            <ExternalLink className="h-4 w-4" /> הפרויקט המלא
          </Link>
        </div>
      </aside>

      {mapOpen && <SiteMapper project={p} userId={userId} onClose={() => setMapOpen(false)} onSaved={refresh} />}

      <Dialog open={answering && hasOpenQuestion} onOpenChange={setAnswering}>
        <DialogContent className="max-h-[88dvh] w-[94vw] max-w-lg overflow-y-auto rounded-[24px] p-4 sm:rounded-[24px]" dir="rtl" aria-describedby={undefined}>
          <DialogHeader><DialogTitle className="text-center text-[18px] font-extrabold">שאלות מהמשרד</DialogTitle></DialogHeader>
          <QuestionsSection project={p} messages={messageList} files={fileList} isOwner={isOwner} onChanged={refresh} only="open" />
        </DialogContent>
      </Dialog>
    </>
  );
}

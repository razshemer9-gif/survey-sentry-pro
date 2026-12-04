/**
 * A project's files: add, mark up, record, and send to the office.
 *
 * Local First (storage_mode = local_only): the bytes stay on the phone; the
 * database gets the name, size and sha256 only. "Send to the office" hands
 * the files to the share sheet. A file shows "התקבל במשרד" only after the
 * office PC found the same sha256 on its disk; the phone never says so itself.
 *
 * Markup reuses the reports app's photo editor. A PDF page is drawn to an
 * image first (pdf-pages), then marked like a photo. Each markup is a new file
 * pointing at its source (parent_file_id) with its own version number.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Camera, CheckCircle2, FileText, Image as ImageIcon, Loader2, Mic, Paperclip, PenLine, Send, Square, Trash2, TriangleAlert,
} from "lucide-react";
import { toast } from "sonner";
import { Section, Hint } from "@/components/ds";
import { PhotoEditor } from "@/components/PhotoEditor";
import {
  postMessage, registerFile, type FileRole, type Project, type ProjectFile,
} from "@/lib/projects/api";
import {
  dataUrlToBlob, forgetLocal, keepLocal, localFiles, sendToOffice, sha256, uuid, type LocalFile,
} from "@/lib/projects/files";
import { fileSize, ROLE_LABEL, WORKER_FILE_ROLES } from "@/lib/projects/labels";
import { canRecord, MicError, startRecording, type RecordingHandle } from "@/lib/go/recorder";
import { goTranscribe } from "@/lib/go/api";
import { cn } from "@/lib/utils";
import { errorText, QUIET } from "./shared";

const MAX_BYTES = 200 * 1024 * 1024;

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

function isImage(f: { mime_type?: string | null; mime?: string }) {
  return (f.mime_type ?? f.mime ?? "").startsWith("image/");
}
function isPdf(f: { mime_type?: string | null; mime?: string; original_name?: string }) {
  return (f.mime_type ?? f.mime ?? "") === "application/pdf" || /\.pdf$/i.test(f.original_name ?? "");
}

export function FilesSection({ project, files, canAdd, onChanged }: {
  project: Project;
  files: ProjectFile[];
  canAdd: boolean;
  onChanged: () => void;
}) {
  const qc = useQueryClient();
  const [role, setRole] = useState<FileRole>("base");
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ src: string; parent: ProjectFile; page?: number } | null>(null);
  const [pdfPick, setPdfPick] = useState<{ file: ProjectFile; data: ArrayBuffer; pages: number } | null>(null);
  const camRef = useRef<HTMLInputElement>(null);
  const anyRef = useRef<HTMLInputElement>(null);

  const local = useQuery({
    queryKey: ["projects", "local", project.id],
    queryFn: () => localFiles(project.id),
  });
  const localById = useMemo(() => new Map((local.data ?? []).map((f) => [f.id, f])), [local.data]);
  const refreshLocal = () => qc.invalidateQueries({ queryKey: ["projects", "local", project.id] });

  // ── Adding ──

  async function add(blob: Blob, name: string, fileRole: FileRole, extra?: { parent?: ProjectFile; version?: number; note?: string }) {
    if (blob.size === 0) throw new Error("empty");
    if (blob.size > MAX_BYTES) {
      toast.error("הקובץ גדול מדי (עד 200MB)");
      return null;
    }
    const hash = await sha256(blob);
    const res = await registerFile({
      projectId: project.id, clientFileId: uuid(), role: fileRole, name: name.slice(-255),
      mime: blob.type || null, size: blob.size, sha256: hash,
      parentFileId: extra?.parent?.id ?? null, markupVersion: extra?.version ?? null, note: extra?.note ?? null,
    });
    if (!localById.has(res.file_id)) {
      await keepLocal({ id: res.file_id, projectId: project.id, name, mime: blob.type, sha256: hash, blob, savedAt: Date.now() });
    }
    if (res.duplicate) toast.message("הקובץ הזה כבר נמצא בפרויקט");
    return res.file_id;
  }

  async function onPicked(list: FileList | null) {
    const picked = Array.from(list ?? []);
    if (picked.length === 0) return;
    setBusy("add");
    try {
      for (const f of picked) await add(f, f.name || `קובץ-${Date.now()}`, role);
      toast.success(picked.length === 1 ? "הקובץ נוסף" : `${picked.length} קבצים נוספו`);
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(null);
      void refreshLocal();
      onChanged();
      if (camRef.current) camRef.current.value = "";
      if (anyRef.current) anyRef.current.value = "";
    }
  }

  // ── Markup ──

  async function openMarkup(f: ProjectFile) {
    const lf = localById.get(f.id);
    if (!lf) {
      toast.error("הקובץ לא שמור בטלפון הזה");
      return;
    }
    setBusy(f.id);
    try {
      if (isPdf(f)) {
        const data = await lf.blob.arrayBuffer();
        const { pdfPageCount } = await import("@/lib/projects/pdf-pages");
        const pages = await pdfPageCount(data);
        if (pages === 1) await openPdfPage(f, data, 1);
        else setPdfPick({ file: f, data, pages });
      } else {
        setEditing({ src: await readAsDataUrl(lf.blob), parent: f });
      }
    } catch {
      toast.error("לא הצלחנו לפתוח את הקובץ לסימון");
    } finally {
      setBusy(null);
    }
  }

  async function openPdfPage(f: ProjectFile, data: ArrayBuffer, page: number) {
    setPdfPick(null);
    setBusy(f.id);
    try {
      const { renderPdfPage } = await import("@/lib/projects/pdf-pages");
      const r = await renderPdfPage(data, page);
      setEditing({ src: r.dataUrl, parent: f, page });
    } catch {
      toast.error("לא הצלחנו להציג את עמוד ה-PDF");
    } finally {
      setBusy(null);
    }
  }

  async function saveMarkup(dataUrl: string) {
    const ed = editing;
    setEditing(null);
    if (!ed) return;
    setBusy(ed.parent.id);
    try {
      const version = files.filter((x) => x.parent_file_id === ed.parent.id && x.role === "markup_png").length + 1;
      const base = ed.parent.original_name.replace(/\.[^.]+$/, "");
      const name = `${base}${ed.page ? `-עמ${ed.page}` : ""}-סימון-v${version}.jpg`;
      await add(dataUrlToBlob(dataUrl), name, "markup_png", {
        parent: ed.parent, version, note: ed.page ? `עמוד ${ed.page}` : undefined,
      });
      toast.success(`הסימון נשמר (גרסה ${version})`);
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(null);
      void refreshLocal();
      onChanged();
    }
  }

  // ── Sending ──

  const pending = files.filter((f) => !OFFICE_ROLES.includes(f.role) && f.transfer_state !== "received_verified" && localById.has(f.id));

  async function send() {
    const list = pending.map((f) => localById.get(f.id)!);
    const how = await sendToOffice(project.code, list);
    if (how === "shared") toast.success("הקבצים הועברו לשליחה. המשרד יאשר כשיקבל.");
    if (how === "downloaded") toast.message("הקבצים ירדו למחשב. שלחו אותם למשרד.");
  }

  async function freeLocal(id: string) {
    await forgetLocal(id);
    void refreshLocal();
  }

  const markupsOf = (id: string) => files.filter((x) => x.parent_file_id === id);
  const top = files.filter((f) => !f.parent_file_id);

  return (
    <Section title="קבצים" icon={Paperclip}>
      {top.length === 0 && <Hint>עוד אין קבצים. מוסיפים תוכנית בסיס, סימון ידני, תמונות מהשטח או הקלטה.</Hint>}

      {top.length > 0 && (
        <ul className="divide-y divide-border/60 rounded-2xl border border-border/70">
          {top.map((f) => (
            <FileRow
              key={f.id}
              f={f}
              local={localById.get(f.id)}
              busy={busy === f.id}
              canMark={canAdd && !OFFICE_ROLES.includes(f.role) && (isImage(f) || isPdf(f)) && localById.has(f.id)}
              onMark={() => openMarkup(f)}
              onFree={() => freeLocal(f.id)}
              children={markupsOf(f.id).map((m) => (
                <FileRow key={m.id} f={m} local={localById.get(m.id)} nested busy={false} canMark={false} onMark={() => {}} onFree={() => freeLocal(m.id)} />
              ))}
            />
          ))}
        </ul>
      )}

      {canAdd && (
        <div className="space-y-3 pt-1">
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="סוג הקובץ">
            {WORKER_FILE_ROLES.filter((r) => r.role !== "voice").map((r) => (
              <button
                key={r.role}
                role="radio"
                aria-checked={role === r.role}
                onClick={() => setRole(r.role)}
                className={cn(
                  "rounded-full border px-3 py-1.5 text-xs font-bold transition",
                  role === r.role ? "border-transparent bg-primary text-primary-foreground" : "border-border bg-card",
                )}
              >
                {r.label}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button className={QUIET} onClick={() => camRef.current?.click()} disabled={busy === "add"}>
              <Camera className="h-4 w-4" /> צילום
            </button>
            <button className={QUIET} onClick={() => anyRef.current?.click()} disabled={busy === "add"}>
              {busy === "add" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />} קובץ / PDF
            </button>
          </div>
          <VoiceRecorder project={project} add={add} onAdded={() => { void refreshLocal(); onChanged(); }} />
          <input ref={camRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => onPicked(e.target.files)} />
          <input ref={anyRef} type="file" accept="image/*,application/pdf,.pdf,.dwg,.dxf,.doc,.docx,.xls,.xlsx,.zip" multiple className="hidden" onChange={(e) => onPicked(e.target.files)} />
        </div>
      )}

      {pending.length > 0 && (
        <div className="rounded-2xl bg-amber-50 p-3 dark:bg-amber-500/10">
          <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">
            {pending.length === 1 ? "קובץ אחד ממתין" : `${pending.length} קבצים ממתינים`} להעברה למשרד.
          </p>
          <button className={cn(QUIET, "mt-2")} onClick={() => send()}>
            <Send className="h-4 w-4" /> שליחת הקבצים למשרד
          </button>
          <p className="mt-2 text-xs text-amber-900/80 dark:text-amber-200/80">
            נפתח חלון השיתוף של הטלפון (וואטסאפ, מייל). הקבצים לא עולים לענן.
          </p>
        </div>
      )}

      {pdfPick && (
        <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/50 p-4" onClick={() => setPdfPick(null)}>
          <div className="w-full max-w-sm rounded-[28px] bg-card p-5" dir="rtl" onClick={(e) => e.stopPropagation()}>
            <p className="mb-3 text-base font-bold">איזה עמוד לסמן?</p>
            <div className="grid grid-cols-4 gap-2">
              {Array.from({ length: Math.min(pdfPick.pages, 40) }, (_, i) => i + 1).map((n) => (
                <button key={n} className={QUIET} onClick={() => openPdfPage(pdfPick.file, pdfPick.data, n)}>{n}</button>
              ))}
            </div>
          </div>
        </div>
      )}

      {editing && (
        <PhotoEditor src={editing.src} onDone={(url) => saveMarkup(url)} onCancel={() => setEditing(null)} />
      )}
    </Section>
  );
}

function FileRow({ f, local, busy, canMark, onMark, onFree, nested, children }: {
  f: ProjectFile;
  local?: LocalFile;
  busy: boolean;
  canMark: boolean;
  onMark: () => void;
  onFree: () => void;
  nested?: boolean;
  children?: React.ReactNode;
}) {
  const Icon = f.role === "voice" ? Mic : isImage(f) || f.role === "markup_png" ? ImageIcon : FileText;
  return (
    <li className={cn(nested && "border-t border-dashed border-border/60 bg-muted/30")}>
      <div className={cn("flex items-center gap-3 px-3 py-2.5", nested && "ps-8")}>
        <Icon className="h-5 w-5 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold" dir="auto">{f.original_name}</div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            <span>{f.role === "markup_png" && f.markup_version ? `סימון גרסה ${f.markup_version}` : ROLE_LABEL[f.role]}</span>
            <span>·</span>
            <span dir="ltr">{fileSize(f.size_bytes)}</span>
            {f.note && <><span>·</span><span>{f.note}</span></>}
          </div>
          <TransferLine f={f} local={!!local} />
        </div>
        {canMark && (
          <button onClick={onMark} disabled={busy} className="flex shrink-0 items-center gap-1 rounded-xl border border-border px-2.5 py-1.5 text-xs font-bold">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PenLine className="h-3.5 w-3.5" />} סימון
          </button>
        )}
        {local && f.transfer_state === "received_verified" && (
          <button onClick={onFree} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted-foreground" aria-label="מחיקה מהטלפון (נשמר במשרד)" title="מחיקה מהטלפון (נשמר במשרד)">
            <Trash2 className="h-4 w-4" />
          </button>
        )}
      </div>
      {children && <ul>{children}</ul>}
    </li>
  );
}

const OFFICE_ROLES = ["review_pdf", "final_pdf", "final_dwg", "final_dwf", "final_zip"];

function TransferLine({ f, local }: { f: ProjectFile; local: boolean }) {
  if (OFFICE_ROLES.includes(f.role)) {
    return <div className="mt-0.5 text-xs font-semibold text-muted-foreground">נמצא במחשב המשרד</div>;
  }
  if (f.transfer_state === "received_verified") {
    return <div className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400"><CheckCircle2 className="h-3.5 w-3.5" /> התקבל במשרד</div>;
  }
  if (f.transfer_state === "failed") {
    return <div className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-red-600"><TriangleAlert className="h-3.5 w-3.5" /> הקובץ שהגיע למשרד לא תקין. שלחו שוב</div>;
  }
  return (
    <div className="mt-0.5 text-xs font-semibold text-amber-700 dark:text-amber-300">
      {local ? "ממתין להעברה למשרד" : "ממתין להעברה למשרד (לא שמור בטלפון הזה)"}
    </div>
  );
}

/** A voice note: kept as a file like any other; its words, when the transcription is available, as a note. */
function VoiceRecorder({ project, add, onAdded }: {
  project: Project;
  add: (blob: Blob, name: string, role: FileRole) => Promise<string | null>;
  onAdded: () => void;
}) {
  const [rec, setRec] = useState<RecordingHandle | null>(null);
  const [secs, setSecs] = useState(0);
  const [saving, setSaving] = useState(false);
  const chunks = useRef<ArrayBuffer[]>([]);

  useEffect(() => {
    if (!rec) return;
    const t = setInterval(() => setSecs((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [rec]);

  // Leaving the screen mid-recording drops it.
  const live = useRef<RecordingHandle | null>(null);
  live.current = rec;
  useEffect(() => () => live.current?.cancel(), []);

  if (!canRecord()) return null;

  async function start() {
    chunks.current = [];
    setSecs(0);
    try {
      const h = await startRecording({
        onChunk: (_seq, data) => { chunks.current.push(data); },
        onAutoStop: () => { void stop(h); },
      });
      setRec(h);
    } catch (err) {
      toast.error(err instanceof MicError ? err.message : "לא הצלחנו להתחיל הקלטה");
    }
  }

  async function stop(h = rec) {
    if (!h) return;
    setRec(null);
    setSaving(true);
    try {
      const { durationSec } = await h.stop();
      const mime = h.mime || "audio/mp4";
      const blob = new Blob(chunks.current, { type: mime });
      const ext = mime.includes("webm") ? "webm" : mime.includes("ogg") ? "ogg" : "m4a";
      const stamp = new Date().toLocaleString("he-IL", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(/[/:,\s]+/g, "-");
      const id = await add(blob, `הקלטה-${stamp}.${ext}`, "voice");
      onAdded();
      if (!id) return;
      toast.success("ההקלטה נשמרה");
      // The words too, where the transcription service is available here.
      try {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 45_000);
        const text = await goTranscribe(blob, { mime, durationSec, requestId: uuid(), signal: ctl.signal });
        clearTimeout(timer);
        if (text) {
          await postMessage({
            projectId: project.id, clientMsgId: uuid(), kind: "note", audience: "worker",
            body: `תמלול הקלטה: ${text}`.slice(0, 10000), payload: { voice_file_id: id },
          });
          toast.success("התמלול נוסף להודעות");
          onAdded();
        }
      } catch {
        toast.message("התמלול לא זמין כרגע. ההקלטה עצמה נשמרה.");
      }
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  return rec ? (
    <button className={cn(QUIET, "border-red-300 text-red-600")} onClick={() => stop()}>
      <Square className="h-4 w-4 fill-current" /> עצירת הקלטה {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, "0")}
    </button>
  ) : (
    <button className={QUIET} onClick={start} disabled={saving}>
      {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mic className="h-4 w-4" />} הקלטה קולית
    </button>
  );
}

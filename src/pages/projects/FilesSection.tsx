/**
 * A project's files, in two kinds kept apart all the way to the office PC:
 *
 * - תוכנית בסיס: what the AutoCAD drawing is drawn ON (a PDF, DWG or image of
 *   the plan, or an aerial photo).
 * - הוראות שרטוט: what to draw: markup made here on the base plan, a photo of
 *   a printed page marked in pen, a sketch, a photo from the gallery. Each can
 *   say which base plan it belongs to (parent_file_id), so the office knows
 *   which marks go on which plan.
 *
 * Local First (storage_mode = local_only): the bytes stay on the phone; the
 * database gets the name, size and sha256 only. "Send to the office" hands
 * the files to the share sheet. A file shows "התקבל במשרד" only after the
 * office PC found the same sha256 on its disk; the phone never says so itself.
 *
 * Transit (storage_mode = transit, owner 7.12.2026): the same files go up by
 * themselves, as they are, to a temporary cloud copy (lib/projects/uploads),
 * with a small progress line; the office PC takes them from there, checks the
 * sha256 and only then says "התקבל במשרד". No send button.
 *
 * Markup reuses the reports app's photo editor. A PDF page is drawn to an
 * image first (pdf-pages), then marked like a photo.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Camera, CheckCircle2, CloudUpload, ExternalLink, FileText, X, Image as ImageIcon, Images, Layers, Loader2, PenLine, Send, Trash2, TriangleAlert,
} from "lucide-react";
import { toast } from "sonner";
import { Hint, Section } from "@/components/ds";
import { Textarea } from "@/components/ui/textarea";
import { PhotoEditor } from "@/components/PhotoEditor";
import { cancelFile, registerFile, setDetails, storageMode, type FileRole, type Project, type ProjectFile } from "@/lib/projects/api";
import { onResume, openLink, retryUpload, startUploads, useUploads, type UploadProgress } from "@/lib/projects/uploads";
import { useAuth } from "@/contexts/AuthContext";
import {
  dataUrlToBlob, forgetLocal, keepLocal, localFiles, markShared, sendToOffice, sha256, uuid, type LocalFile,
} from "@/lib/projects/files";
import { categoryOf, fileSize, ROLE_LABEL } from "@/lib/projects/labels";
import { countText, savedMaps } from "@/lib/projects/siteSaved";
import { cn } from "@/lib/utils";
import { errorText, QUIET, useProjectsAccess } from "./shared";

// A phone tab reads the whole file to hash it and keeps a copy: 50 MB is safe on an iPhone when the file is sent by
// hand; with the automatic upload (transit) a file may be up to 200 MB (a big binder or DWG).
const MAX_BYTES = 50 * 1024 * 1024;
const MAX_BYTES_TRANSIT = 200 * 1024 * 1024;
let modeCache: Promise<string> | null = null;
const currentMode = () => (modeCache ??= storageMode().catch(() => { modeCache = null; return "local_only"; }));

/** "local_only" or "transit" (the owner's setting). */
export function useStorageMode() {
  return useQuery({ queryKey: ["projects", "storage-mode"], queryFn: () => currentMode(), staleTime: 5 * 60_000 }).data ?? "local_only";
}

/**
 * Starts the automatic upload of this project's files on this phone, and again when the app is back in front or the
 * network returns. Used by the project page and the form wizard; the progress shows on each file's line.
 */
export function useAutoUpload(project: Project | undefined, files: ProjectFile[], onChanged: () => void) {
  const mode = useStorageMode();
  const local = useLocal(project?.id ?? "");
  useEffect(() => {
    if (mode !== "transit" || !project) return;
    const go = () => startUploads(files, local.byId, () => { void local.refresh(); onChanged(); });
    go();
    onResume(go);
  }, [mode, files, local.byId]); // eslint-disable-line react-hooks/exhaustive-deps
  return mode;
}
export const BASE_EXT = /\.(pdf|dwg|dxf|jpe?g|png|heic|heif|webp|tiff?)$/i;
const OFFICE_ROLES: FileRole[] = ["review_pdf", "final_pdf", "final_dwg", "final_dwf", "final_zip",
  "binder_review_pdf", "final_binder_pdf", "final_binder_docx"];

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

export const isImage = (f: ProjectFile) => (f.mime_type ?? "").startsWith("image/") || /\.(jpe?g|png|heic|webp)$/i.test(f.original_name);
export const isPdf = (f: ProjectFile) => f.mime_type === "application/pdf" || /\.pdf$/i.test(f.original_name);

/** The phone's own copies of this project's files. */
export function useLocal(projectId: string) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["projects", "local", projectId], queryFn: () => localFiles(projectId) });
  const byId = useMemo(() => new Map((q.data ?? []).map((f) => [f.id, f])), [q.data]);
  const refresh = () => qc.invalidateQueries({ queryKey: ["projects", "local", projectId] });
  return { byId, refresh };
}

/**
 * Removing a file added by mistake. The worker: his own files, while the
 * project is open for input and before the office received them. The owner:
 * any worker file until the project is closed. The database checks again.
 */
function useRemove(canAdd: boolean, onDone: () => void) {
  const { user } = useAuth();
  const isOwner = !!useProjectsAccess().data?.isOwner;
  const [busy, setBusy] = useState<string | null>(null);
  const allowed = (f: ProjectFile) =>
    canAdd && !OFFICE_ROLES.includes(f.role)
    && (isOwner || (f.uploaded_by === user?.id && f.transfer_state !== "received_verified"));
  async function remove(f: ProjectFile, linked: number) {
    if (linked > 0) {
      toast.error("על התוכנית הזו יש הוראות שרטוט. הסירו אותן קודם.");
      return;
    }
    if (!window.confirm(`להסיר את "${f.original_name}" מהפרויקט?`)) return;
    setBusy(f.id);
    try {
      await cancelFile(f.id);
      await forgetLocal(f.id);
      toast.success("הקובץ הוסר");
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(null);
      onDone();
    }
  }
  return { allowed, remove, busy };
}

export type AddResult = "added" | "duplicate" | "refused";

/**
 * Declare a file to the database and keep its bytes on this phone. Returns the
 * file's id too (for a duplicate: the file already in the project).
 * The phone's room is checked first, so a file is not declared that the phone
 * then cannot keep. A file already in the project is not added again, and its
 * local copy is left as it is.
 */
export async function addFileGetId(project: Project, blob: Blob, name: string, role: FileRole, extra?: { parentId?: string | null; version?: number; note?: string }): Promise<{ result: AddResult; fileId?: string }> {
  if (blob.size === 0) {
    toast.error(`הקובץ ${name} ריק`);
    return { result: "refused" };
  }
  const max = (await currentMode()) === "transit" ? MAX_BYTES_TRANSIT : MAX_BYTES;
  if (blob.size > max) {
    toast.error(`הקובץ ${name} גדול מדי (עד ${max / 1024 / 1024}MB). אפשר לשלוח אותו למשרד ישירות.`);
    return { result: "refused" };
  }
  try {
    void navigator.storage?.persist?.();
    const est = await navigator.storage?.estimate?.();
    if (est?.quota != null && est.usage != null && est.quota - est.usage < blob.size * 1.2) {
      toast.error("אין מספיק מקום בטלפון לשמור את הקובץ");
      return { result: "refused" };
    }
  } catch {
    // No estimate: keepLocal below still fails loudly if there is no room.
  }
  const hash = await sha256(blob);
  const res = await registerFile({
    projectId: project.id, clientFileId: uuid(), role, name: name.slice(-255),
    mime: blob.type || null, size: blob.size, sha256: hash,
    parentFileId: extra?.parentId ?? null, markupVersion: extra?.version ?? null, note: extra?.note ?? null,
  });
  if (res.duplicate) {
    // The first try may have reached the database while its answer was lost: the phone then has no copy. The bytes
    // are the same (same sha256), so keep them now; a copy already on the phone is left as it is.
    if (res.transfer_state !== "received_verified" && !(await localFiles(project.id)).some((l) => l.id === res.file_id)) {
      await keepLocal({ id: res.file_id, projectId: project.id, name, mime: blob.type, sha256: hash, blob, savedAt: Date.now() });
    }
    toast.message(`${name}: הקובץ הזה כבר נמצא בפרויקט, לא נוסף שוב`);
    return { result: "duplicate", fileId: res.file_id };
  }
  await keepLocal({ id: res.file_id, projectId: project.id, name, mime: blob.type, sha256: hash, blob, savedAt: Date.now() });
  return { result: "added", fileId: res.file_id };
}

async function addFile(project: Project, blob: Blob, name: string, role: FileRole, extra?: { parentId?: string | null; version?: number; note?: string }): Promise<AddResult> {
  return (await addFileGetId(project, blob, name, role, extra)).result;
}

function addedToast(results: AddResult[], one: string, many: (n: number) => string) {
  const n = results.filter((r) => r === "added").length;
  if (n === 1) toast.success(one);
  else if (n > 1) toast.success(many(n));
}

function Chips<T extends string>({ value, options, onChange, label }: {
  value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string;
}) {
  return (
    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "min-h-11 rounded-full border px-3 py-1.5 text-[13px] font-bold transition",
            value === o.value ? "border-transparent bg-primary text-primary-foreground" : "border-border bg-card",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ── סימון על תוכנית הבסיס (משותף: תוכנית הבסיס, תשובה לשאלה) ──

/**
 * Marking on a base plan: a photo, or one page of a PDF drawn to an image, opened in the photo editor. The caller
 * decides what the marking is (an instruction in the base section, a file of an answer) in onSave. The base plan
 * itself never changes.
 */
export function useBaseMarkup(project: Project, onSave: (blob: Blob, parent: ProjectFile, page?: number) => Promise<void>) {
  const local = useLocal(project.id);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ src: string; parent: ProjectFile; page?: number } | null>(null);
  const [pdfPick, setPdfPick] = useState<{ file: ProjectFile; data: ArrayBuffer; pages: number } | null>(null);

  const canMark = (f: ProjectFile) => (isImage(f) || isPdf(f)) && local.byId.has(f.id);

  async function open(f: ProjectFile) {
    const lf = local.byId.get(f.id);
    if (!lf) {
      toast.error("הקובץ לא שמור בטלפון הזה");
      return;
    }
    setBusyId(f.id);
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
      setBusyId(null);
    }
  }

  async function openPdfPage(f: ProjectFile, data: ArrayBuffer, page: number) {
    setPdfPick(null);
    setBusyId(f.id);
    try {
      const { renderPdfPage } = await import("@/lib/projects/pdf-pages");
      const r = await renderPdfPage(data, page);
      setEditing({ src: r.dataUrl, parent: f, page });
    } catch {
      toast.error("לא הצלחנו להציג את עמוד ה-PDF");
    } finally {
      setBusyId(null);
    }
  }

  async function save(dataUrl: string) {
    const ed = editing;
    setEditing(null);
    if (!ed) return;
    setBusyId(ed.parent.id);
    try {
      await onSave(dataUrlToBlob(dataUrl), ed.parent, ed.page);
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusyId(null);
    }
  }

  const ui = (
    <>
      {pdfPick && (
        <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/50 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]" onClick={() => setPdfPick(null)}>
          <div className="w-full max-w-sm rounded-[28px] bg-card p-5" dir="rtl" role="dialog" aria-label="בחירת עמוד" onClick={(e) => e.stopPropagation()}>
            <p className="mb-3 text-base font-bold">איזה עמוד לסמן?</p>
            {pdfPick.pages > 60 && <p className="mb-2 text-xs text-muted-foreground">מוצגים 60 העמודים הראשונים מתוך {pdfPick.pages}.</p>}
            <div className="grid max-h-[50vh] grid-cols-4 gap-2 overflow-y-auto">
              {Array.from({ length: Math.min(pdfPick.pages, 60) }, (_, i) => i + 1).map((n) => (
                <button key={n} className={QUIET} onClick={() => openPdfPage(pdfPick.file, pdfPick.data, n)}>{n}</button>
              ))}
            </div>
            <button className={cn(QUIET, "mt-3")} onClick={() => setPdfPick(null)}>ביטול</button>
          </div>
        </div>
      )}
      {editing && <PhotoEditor src={editing.src} onDone={(url) => save(url)} onCancel={() => setEditing(null)} />}
    </>
  );

  return { open, canMark, busyId, ui, refreshLocal: local.refresh };
}

/** A file name for a marking: "<base>-עמ<page>-סימון-<n>.jpg". */
export function markupName(parent: ProjectFile, n: number, page?: number, word = "סימון"): string {
  const base = parent.original_name.replace(/\.[^.]+$/, "");
  return `${base}${page ? `-עמ${page}` : ""}-${word}-${n}.jpg`;
}

// ── תוכנית בסיס ─────────────────────────────────────────────

export function BaseSection({ project, files, canAdd, onChanged, onOpenMap }: {
  project: Project; files: ProjectFile[]; canAdd: boolean; onChanged: () => void;
  /** Opens the site map on a saved map's photo. Without it "סימון" draws free-hand on the photo, as on any plan. */
  onOpenMap?: (aerialFileId: string) => void;
}) {
  const local = useLocal(project.id);
  const rm = useRemove(canAdd, () => { void local.refresh(); onChanged(); });
  // One choice (owner, 6.12.2026): a plan or an aerial photo are both "base"; the office checks which by the file itself.
  const role: FileRole = "base";
  const [busy, setBusy] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);
  const prevRef = useRef<HTMLInputElement>(null);

  const bases = files.filter((f) => categoryOf(f.role) === "base");
  const previous = files.filter((f) => categoryOf(f.role) === "previous");
  const linkedCount = (id: string) => files.filter((f) => f.parent_file_id === id).length;
  // A photo the site map saved: its "סימון" goes back to the map itself, every mark where it was, to go on from there.
  const maps = useMemo(() => new Map(savedMaps(files).map((m) => [m.aerial.id, m])), [files]);
  const onMap = (f: ProjectFile) => (onOpenMap ? maps.get(f.id) : undefined);
  const marksText = (f: ProjectFile) => {
    const n = maps.get(f.id)?.count;
    if (n != null) return `${countText(n)} במפה`;
    return linkedCount(f.id) > 0 ? `${linkedCount(f.id)} סימונים עליה` : undefined;
  };

  const markup = useBaseMarkup(project, async (blob, parent, page) => {
    const version = files.filter((x) => x.parent_file_id === parent.id && x.role === "markup_png").length + 1;
    const res = await addFile(project, blob, markupName(parent, version, page), "markup_png", {
      parentId: parent.id, version, note: page ? `עמוד ${page}` : undefined,
    });
    if (res === "added") toast.success("הסימון נשמר בהוראות השרטוט");
    void local.refresh();
    onChanged();
  });

  async function onPicked(list: FileList | null, asRole: FileRole) {
    const picked = Array.from(list ?? []);
    for (const r of [fileRef, camRef, prevRef]) if (r.current) r.current.value = "";
    if (picked.length === 0) return;
    setBusy(asRole === "previous_plan" ? "prev" : "add");
    try {
      const results: AddResult[] = [];
      for (const f of picked) {
        if (f.name && !BASE_EXT.test(f.name)) {
          toast.error(`${f.name}: תוכנית היא PDF, DWG או תמונה`);
          results.push("refused");
          continue;
        }
        results.push(await addFile(project, f, f.name || `תוכנית-${Date.now()}.jpg`, asRole));
      }
      if (asRole === "previous_plan") addedToast(results, "התוכנית הקודמת נוספה", (n) => `${n} תוכניות קודמות נוספו`);
      else addedToast(results, "התוכנית נוספה", (n) => `${n} קבצים נוספו`);
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(null);
      void local.refresh();
      onChanged();
    }
  }

  return (
    <Section title="תוכנית בסיס" icon={Layers}>
      {bases.length === 0 && <Hint>תוכנית נקייה של המקום (PDF, DWG או תמונה), או תצלום אוויר.</Hint>}

      {bases.length > 0 && (
        <ul className="divide-y divide-border/60 rounded-2xl border border-border/70">
          {bases.map((f) => (
            <FileRow
              key={f.id}
              f={f}
              local={local.byId.get(f.id)}
              onFree={() => forgetLocal(f.id).then(local.refresh)}
              extra={marksText(f)}
              onRemove={rm.allowed(f) ? () => rm.remove(f, linkedCount(f.id)) : undefined}
              removing={rm.busy === f.id}
              onLocalChanged={() => void local.refresh()}
              action={canAdd && onMap(f) ? (
                <button onClick={() => onOpenMap?.(f.id)} className="flex min-h-11 shrink-0 items-center gap-1 rounded-xl border border-border px-3 text-[13px] font-bold">
                  <PenLine className="h-4 w-4" /> סימון
                </button>
              ) : canAdd && markup.canMark(f) ? (
                <button onClick={() => markup.open(f)} disabled={markup.busyId === f.id} className="flex min-h-11 shrink-0 items-center gap-1 rounded-xl border border-border px-3 text-[13px] font-bold">
                  {markup.busyId === f.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <PenLine className="h-4 w-4" />} סימון
                </button>
              ) : undefined}
            />
          ))}
        </ul>
      )}
      {canAdd && bases.some((f) => isImage(f) || isPdf(f)) && (
        <Hint>"סימון": לסמן על התוכנית את השערים, הבמה והעמדות.</Hint>
      )}

      {canAdd && (
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 gap-2">
            <button className={QUIET} onClick={() => fileRef.current?.click()} disabled={busy === "add"}>
              {busy === "add" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />} בחירת קובץ
            </button>
            <button className={QUIET} onClick={() => camRef.current?.click()} disabled={busy === "add"}>
              <Camera className="h-4 w-4" /> צילום
            </button>
          </div>
          {/* No accept list: the iPhone greys out DWG files when one is given. The name is checked instead. */}
          <input ref={fileRef} type="file" multiple className="hidden" onChange={(e) => onPicked(e.target.files, role)} />
          <input ref={camRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => onPicked(e.target.files, role)} />
        </div>
      )}

      {/* 4e (owner, 5.12.2026): when the layout is not marked, a previous plan of the event may help, but it never
          replaces checking this year's data. */}
      {(previous.length > 0 || canAdd) && (
        <details className="group space-y-2 rounded-2xl border border-dashed border-border px-3 py-2" open={previous.length > 0}>
          <summary className="flex min-h-9 cursor-pointer items-center text-[13px] font-semibold">
            תוכנית משנה קודמת{previous.length > 0 ? ` (${previous.length})` : " (לא חובה)"}
          </summary>
          <Hint>לעיון בלבד: כתבו בהוראות מה השתנה. המשרד יאמת כל נתון.</Hint>
          {previous.length > 0 && (
            <ul className="divide-y divide-border/60 rounded-2xl border border-border/70">
              {previous.map((f) => (
                <FileRow
                  key={f.id}
                  f={f}
                  local={local.byId.get(f.id)}
                  onFree={() => forgetLocal(f.id).then(local.refresh)}
                  extra="לעיון בלבד"
                  onRemove={rm.allowed(f) ? () => rm.remove(f, 0) : undefined}
                  removing={rm.busy === f.id}
                  onLocalChanged={() => void local.refresh()}
                />
              ))}
            </ul>
          )}
          {canAdd && (
            <>
              <button className={QUIET} onClick={() => prevRef.current?.click()} disabled={busy === "prev"}>
                {busy === "prev" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />} צירוף תוכנית קודמת
              </button>
              <input ref={prevRef} type="file" className="hidden" onChange={(e) => onPicked(e.target.files, "previous_plan")} />
            </>
          )}
        </details>
      )}

      {markup.ui}
    </Section>
  );
}

// ── הוראות שרטוט ────────────────────────────────────────────

export function InstructionsSection({ project, files, canAdd, canEditText, onChanged, onTextDirty }: {
  project: Project; files: ProjectFile[]; canAdd: boolean; canEditText: boolean; onChanged: () => void;
  /** Tells the page that written instructions are typed but not saved yet. */
  onTextDirty?: (dirty: boolean) => void;
}) {
  const local = useLocal(project.id);
  const rm = useRemove(canAdd, () => { void local.refresh(); onChanged(); });
  const bases = files.filter((f) => categoryOf(f.role) === "base");
  const items = files.filter((f) => categoryOf(f.role) === "instructions");
  // One choice (owner, 6.12.2026): a marked page, a sketch or a gallery photo are all "marking" (the same for the office).
  const role: FileRole = "marking";
  const [linkTo, setLinkTo] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const camRef = useRef<HTMLInputElement>(null);
  const galRef = useRef<HTMLInputElement>(null);

  // One base plan: the marks belong to it unless the worker says otherwise.
  // Several: the worker must choose (or say "general").
  const effective = linkTo || (bases.length === 1 ? bases[0].id : "");
  const mustChoose = bases.length > 1 && !linkTo;
  const parentId = effective && effective !== "none" ? effective : null;
  const baseName = (id: string) => files.find((f) => f.id === id)?.original_name ?? "תוכנית";

  async function onPicked(list: FileList | null) {
    const picked = Array.from(list ?? []);
    if (camRef.current) camRef.current.value = "";
    if (galRef.current) galRef.current.value = "";
    if (picked.length === 0) return;
    setBusy(true);
    try {
      const results: AddResult[] = [];
      for (const f of picked) results.push(await addFile(project, f, f.name || `הוראות-${Date.now()}.jpg`, role, { parentId }));
      addedToast(results, "נוסף להוראות השרטוט", (n) => `${n} קבצים נוספו להוראות`);
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
      void local.refresh();
      onChanged();
    }
  }

  function pick(ref: React.RefObject<HTMLInputElement>) {
    if (mustChoose) {
      toast.error("בחרו לאיזו תוכנית שייכות ההוראות");
      return;
    }
    ref.current?.click();
  }

  return (
    <Section title="הוראות שרטוט" icon={PenLine}>
      {items.length === 0 && <Hint>מה לשרטט: צילום של סקיצה או דף שסומן בעט, או לכתוב למטה.</Hint>}

      {items.length > 0 && (
        <ul className="divide-y divide-border/60 rounded-2xl border border-border/70">
          {items.map((f) => (
            <FileRow
              key={f.id}
              f={f}
              local={local.byId.get(f.id)}
              onFree={() => forgetLocal(f.id).then(local.refresh)}
              extra={f.parent_file_id ? `על התוכנית: ${baseName(f.parent_file_id)}` : "כללי"}
              onRemove={rm.allowed(f) ? () => rm.remove(f, 0) : undefined}
              removing={rm.busy === f.id}
              onLocalChanged={() => void local.refresh()}
            />
          ))}
        </ul>
      )}

      {canAdd && (
        <div className="space-y-2.5">
          {bases.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[13px] font-semibold">על איזו תוכנית הסימונים?</p>
              <Chips<string>
                value={effective}
                onChange={setLinkTo}
                label="על איזו תוכנית"
                options={[...bases.map((b) => ({ value: b.id, label: b.original_name })), { value: "none", label: "כללי, לא על תוכנית" }]}
              />
              {mustChoose && <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">בחרו תוכנית לפני שמוסיפים.</p>}
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button className={QUIET} onClick={() => pick(camRef)} disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />} צילום
            </button>
            <button className={QUIET} onClick={() => pick(galRef)} disabled={busy}>
              <Images className="h-4 w-4" /> מהגלריה
            </button>
          </div>
          <input ref={camRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => onPicked(e.target.files)} />
          <input ref={galRef} type="file" accept="image/*,application/pdf,.pdf" multiple className="hidden" onChange={(e) => onPicked(e.target.files)} />
        </div>
      )}

      <InstructionsText project={project} canEdit={canEditText} onSaved={onChanged} onDirty={onTextDirty} />
    </Section>
  );
}

function InstructionsText({ project, canEdit, onSaved, onDirty }: {
  project: Project; canEdit: boolean; onSaved: () => void; onDirty?: (dirty: boolean) => void;
}) {
  const saved = project.details?.instructions_text ?? "";
  const [text, setText] = useState(saved);
  const [busy, setBusy] = useState(false);
  const dirty = canEdit && text.trim() !== saved.trim();
  // Someone else saved a newer text: show it, unless this box has unsaved typing.
  const lastSaved = useRef(saved);
  useEffect(() => {
    if (saved !== lastSaved.current) {
      if (text.trim() === lastSaved.current.trim()) setText(saved);
      lastSaved.current = saved;
    }
  }, [saved, text]);
  useEffect(() => {
    onDirty?.(dirty);
  }, [dirty, onDirty]);

  async function save() {
    setBusy(true);
    try {
      await setDetails(project, { ...project.details, instructions_text: text.trim() || undefined });
      toast.success("ההוראות נשמרו");
      onSaved();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  if (!canEdit) {
    return saved ? (
      <div className="rounded-2xl bg-muted/50 p-3">
        <p className="text-[13px] font-semibold text-muted-foreground">הוראות בכתב</p>
        <p className="mt-1 whitespace-pre-wrap text-sm" dir="auto">{saved}</p>
      </div>
    ) : null;
  }
  return (
    <div className="space-y-2">
      <label className="block text-[13px] font-semibold" htmlFor="instructions-text">הוראות בכתב</label>
      <Textarea
        id="instructions-text"
        rows={4}
        maxLength={10000}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="למשל: גדר 2 מ' לאורך הכביש, 3 שערי כניסה בצד מזרח, יציאת חירום ליד המגרש"
        className="text-base"
      />
      {dirty && (
        <>
          <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">ההוראות עוד לא נשמרו.</p>
          <button className={QUIET} onClick={save} disabled={busy}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} שמירת ההוראות
          </button>
        </>
      )}
    </div>
  );
}

// ── שליחה למשרד ─────────────────────────────────────────────

export function SendToOffice({ project, files, onChanged }: { project: Project; files: ProjectFile[]; onChanged?: () => void }) {
  const mode = useAutoUpload(project, files, onChanged ?? (() => {}));
  if (mode === "transit") return <UploadBanner project={project} files={files} />;
  return <ShareToOffice project={project} files={files} />;
}

/**
 * The automatic upload, in one quiet line: how many files are going up and how far, an error with "try again", and
 * on an iPhone the one thing the worker must know: the upload runs while the app is open.
 */
function UploadBanner({ project, files }: { project: Project; files: ProjectFile[] }) {
  const local = useLocal(project.id);
  const { user } = useAuth();
  const up = useUploads();
  const qc = useQueryClient();
  const mine = files.filter((f) => !OFFICE_ROLES.includes(f.role) && (f.transfer_state === "declared" || f.transfer_state === "failed"));
  const here = mine.filter((f) => local.byId.has(f.id));
  // Someone else's file goes up from that person's phone: nothing to say about it here.
  const missingHere = mine.filter((f) => !local.byId.has(f.id) && f.uploaded_by === user?.id);
  const active = here.filter((f) => ["waiting", "uploading"].includes(up.get(f.id)?.state ?? "waiting"));
  const errors = here.filter((f) => up.get(f.id)?.state === "error");
  if (here.length === 0 && missingHere.length === 0) return null;
  const bytes = active.reduce((a, f) => a + f.size_bytes, 0);
  const done = active.reduce((a, f) => a + (f.size_bytes * (up.get(f.id)?.pct ?? 0)) / 100, 0);
  const pct = bytes ? Math.floor((100 * done) / bytes) : 0;
  return (
    <div className="space-y-2 rounded-2xl bg-muted/60 p-3" aria-live="polite">
      {active.length > 0 && (
        <>
          <div className="flex items-center gap-2 text-sm font-semibold">
            <CloudUpload className="h-4 w-4 shrink-0" aria-hidden />
            <span>{active.length === 1 ? "מעלה קובץ אחד למשרד" : `מעלה ${active.length} קבצים למשרד`}</span>
            <span className="ms-auto tabular-nums" dir="ltr">{pct}%</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-border" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${pct}%` }} />
          </div>
          <p className="text-xs text-muted-foreground">השאירו את האפליקציה פתוחה עד הסוף.</p>
        </>
      )}
      {errors.map((f) => (
        <div key={f.id} className="flex items-center gap-2 text-xs font-semibold text-red-600">
          <TriangleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1 truncate" dir="auto">{f.original_name}: {up.get(f.id)?.error}</span>
          <button className="min-h-9 shrink-0 rounded-lg border border-border px-2 text-foreground" onClick={() => retryUpload(f, () => { void local.refresh(); void qc.invalidateQueries({ queryKey: ["projects"] }); })}>
            נסה שוב
          </button>
        </div>
      ))}
      {missingHere.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {missingHere.length === 1 ? "קובץ אחד" : `${missingHere.length} קבצים`} לא בטלפון הזה: יעלו מהמכשיר שבו צורפו, או "צירוף מחדש".
        </p>
      )}
    </div>
  );
}

function ShareToOffice({ project, files }: { project: Project; files: ProjectFile[] }) {
  const local = useLocal(project.id);
  const { user } = useAuth();
  const mine = files.filter((f) => !OFFICE_ROLES.includes(f.role) && f.transfer_state !== "received_verified");
  const pending = mine.filter((f) => local.byId.has(f.id));
  // Someone else's file is sent from that person's phone: nothing to say about it here.
  const missingHere = mine.filter((f) => !local.byId.has(f.id) && f.uploaded_by === user?.id);
  if (pending.length === 0 && missingHere.length === 0) return null;

  async function send() {
    const list = pending.map((f) => local.byId.get(f.id) as LocalFile);
    const how = await sendToOffice(project.code, list);
    if (how === "shared" || how === "downloaded") {
      await markShared(list);
      void local.refresh();
    }
    if (how === "shared") toast.success("הקבצים הועברו לשליחה. כשהמשרד יקבל, יופיע ✔ ליד כל קובץ.");
    if (how === "downloaded") toast.message("הקבצים ירדו למכשיר. שלחו אותם למשרד.");
  }

  return (
    <div className="rounded-2xl bg-amber-50 p-3 dark:bg-amber-500/10">
      {pending.length > 0 && (
        <>
          <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">
            {pending.length === 1 ? "קובץ אחד ממתין" : `${pending.length} קבצים ממתינים`} להעברה למשרד.
          </p>
          <button className={cn(QUIET, "mt-2")} onClick={send}>
            <Send className="h-4 w-4" /> העברת הקבצים למשרד
          </button>
          <p className="mt-2 text-xs text-amber-900/80 dark:text-amber-200/80">בוואטסאפ: לשלוח כ"מסמך", לא כתמונה.</p>
        </>
      )}
      {missingHere.length > 0 && (
        <p className="mt-2 text-xs text-amber-900/80 dark:text-amber-200/80">
          {missingHere.length === 1 ? "קובץ אחד" : `${missingHere.length} קבצים`} לא בטלפון הזה: לשלוח מהמכשיר שבו צורפו, או "צירוף מחדש".
        </p>
      )}
    </div>
  );
}

// ── שורת קובץ ───────────────────────────────────────────────

function FileRow({ f, local, onFree, extra, action, onRemove, removing, onLocalChanged }: {
  f: ProjectFile; local?: LocalFile; onFree?: () => void; extra?: string; action?: React.ReactNode;
  onRemove?: () => void; removing?: boolean;
  /** Given: a file not on this phone and not yet received can be picked again here. */
  onLocalChanged?: () => void;
}) {
  const Icon = isImage(f) || f.role === "markup_png" ? ImageIcon : FileText;
  const canReattach = !!onLocalChanged && !local && !OFFICE_ROLES.includes(f.role) && f.transfer_state !== "received_verified";
  return (
    <li className="flex items-center gap-3 px-3 py-2.5">
      <Icon className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-semibold" dir="auto">{f.original_name}</div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
          <span>{ROLE_LABEL[f.role]}</span>
          <span aria-hidden>·</span>
          <span dir="ltr">{fileSize(f.size_bytes)}</span>
          {f.note && <><span aria-hidden>·</span><span>{f.note}</span></>}
        </div>
        {extra && <div className="mt-0.5 truncate text-xs text-muted-foreground" dir="auto">{extra}</div>}
        <TransferLine f={f} local={local} />
      </div>
      {canReattach && <Reattach f={f} onDone={onLocalChanged} />}
      {action}
      {onRemove && (
        <button onClick={onRemove} disabled={removing} className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-muted-foreground" aria-label={`הסרת ${f.original_name} מהפרויקט`} title="הסרה מהפרויקט">
          {removing ? <Loader2 className="h-4 w-4 animate-spin" /> : <X className="h-5 w-5" />}
        </button>
      )}
      {!onRemove && local && onFree && f.transfer_state === "received_verified" && (
        <button onClick={onFree} className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-muted-foreground" aria-label="מחיקה מהטלפון (נשמר במשרד)" title="מחיקה מהטלפון (נשמר במשרד)">
          <Trash2 className="h-4 w-4" />
        </button>
      )}
    </li>
  );
}

/**
 * The phone lost its copy (another phone, cleared storage): pick the same
 * file again. Only its sha256 is compared with the one on record; nothing is
 * sent to the database, and a different file is refused.
 */
function Reattach({ f, onDone }: { f: ProjectFile; onDone: () => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  async function onPicked(list: FileList | null) {
    const file = list?.[0];
    if (ref.current) ref.current.value = "";
    if (!file) return;
    setBusy(true);
    try {
      const hash = await sha256(file);
      if (hash !== f.sha256) {
        toast.error("זה לא אותו קובץ. בחרו את הקובץ המקורי, או הוסיפו את החדש כקובץ נוסף.");
        return;
      }
      await keepLocal({ id: f.id, projectId: f.project_id, name: f.original_name, mime: file.type || f.mime_type || "", sha256: hash, blob: file, savedAt: Date.now() });
      toast.success("הקובץ חזר לטלפון. אפשר להעביר אותו למשרד.");
      onDone();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button onClick={() => ref.current?.click()} disabled={busy} className="flex min-h-11 shrink-0 items-center gap-1 rounded-xl border border-border px-3 text-[13px] font-bold">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />} צירוף מחדש
      </button>
      <input ref={ref} type="file" className="hidden" onChange={(e) => onPicked(e.target.files)} />
    </>
  );
}

function TransferLine({ f, local }: { f: ProjectFile; local?: LocalFile }) {
  const mode = useStorageMode();
  const up = useUploads().get(f.id);
  if (OFFICE_ROLES.includes(f.role)) {
    return <div className="mt-0.5 text-xs font-semibold text-muted-foreground">{f.storage_path ? "זמין לצפייה" : "נמצא במחשב המשרד"}</div>;
  }
  if (f.transfer_state === "received_verified") {
    return <div className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400"><CheckCircle2 className="h-3.5 w-3.5" /> התקבל במשרד</div>;
  }
  if (mode === "transit") return <UploadLine f={f} local={local} up={up} />;
  if (f.transfer_state === "failed") {
    return <div className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-red-600"><TriangleAlert className="h-3.5 w-3.5" /> הקובץ שהגיע למשרד השתנה בדרך. שלחו שוב (במייל, או בוואטסאפ כ"מסמך")</div>;
  }
  return (
    <div className="mt-0.5 text-xs font-semibold text-amber-700 dark:text-amber-300">
      {!local ? "ממתין להעברה · לא בטלפון הזה" : local.sharedAt ? "נשלח, ממתין לאישור המשרד" : "ממתין להעברה למשרד"}
    </div>
  );
}

/** One file's line under the automatic upload: going up (with %), up and waiting for the office, or stopped. */
function UploadLine({ f, local, up }: { f: ProjectFile; local?: LocalFile; up?: UploadProgress }) {
  if (f.transfer_state === "in_transit") {
    return <div className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-muted-foreground"><CloudUpload className="h-3.5 w-3.5" /> עלה, ממתין לבדיקת המשרד</div>;
  }
  if (up?.state === "uploading" || up?.state === "waiting") {
    return (
      <div className="mt-1 flex items-center gap-2">
        <div className="h-1 flex-1 overflow-hidden rounded-full bg-border"><div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${up.pct}%` }} /></div>
        <span className="text-xs font-semibold tabular-nums text-muted-foreground" dir="ltr">{up.state === "waiting" ? "…" : `${up.pct}%`}</span>
      </div>
    );
  }
  if (up?.state === "error") {
    return <div className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-red-600"><TriangleAlert className="h-3.5 w-3.5" /> {up.error}</div>;
  }
  if (f.transfer_state === "failed") {
    return <div className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-red-600"><TriangleAlert className="h-3.5 w-3.5" /> הקובץ השתנה בדרך. הוא עולה שוב מהטלפון</div>;
  }
  return <div className="mt-0.5 text-xs font-semibold text-amber-700 dark:text-amber-300">{local ? "ממתין להעלאה" : "ממתין להעלאה · לא בטלפון הזה"}</div>;
}

/** Opens a product of the office (a version for review, the final files) through a 15-minute link. */
export function OpenProduct({ f }: { f: ProjectFile }) {
  const [busy, setBusy] = useState(false);
  if (!f.storage_path) return null;
  async function open() {
    // Open the tab first (an iPhone blocks a window opened after an await), then point it at the link.
    const w = window.open("", "_blank");
    setBusy(true);
    try {
      const url = await openLink(f.id, isPdf(f));
      if (w) w.location.href = url; else window.location.href = url;
    } catch (err) {
      w?.close();
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <button onClick={open} disabled={busy} className="flex min-h-11 shrink-0 items-center gap-1 rounded-xl border border-border px-3 text-[13px] font-bold" aria-label={`פתיחת ${f.original_name}`}>
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ExternalLink className="h-4 w-4" />} פתיחה
    </button>
  );
}

/** Binder documents (event form v2): the authorities' requirements and exhibits, kept apart from the drawing files. */
const DOC_ROLES: FileRole[] = ["authority_doc", "exhibit"];

export function DocsSection({ project, files, canAdd, onChanged }: {
  project: Project; files: ProjectFile[]; canAdd: boolean; onChanged: () => void;
}) {
  const local = useLocal(project.id);
  const rm = useRemove(canAdd, () => { void local.refresh(); onChanged(); });
  const [busy, setBusy] = useState<FileRole | null>(null);
  const authRef = useRef<HTMLInputElement>(null);
  const exhRef = useRef<HTMLInputElement>(null);
  const docs = files.filter((f) => DOC_ROLES.includes(f.role));

  async function onPicked(list: FileList | null, role: FileRole) {
    const picked = Array.from(list ?? []);
    for (const r of [authRef, exhRef]) if (r.current) r.current.value = "";
    if (picked.length === 0) return;
    setBusy(role);
    try {
      const results: AddResult[] = [];
      for (const f of picked) results.push(await addFile(project, f, f.name || `${ROLE_LABEL[role]}-${Date.now()}.jpg`, role));
      addedToast(results, "הקובץ נוסף", (n) => `${n} קבצים נוספו`);
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(null);
      void local.refresh();
      onChanged();
    }
  }

  if (docs.length === 0 && !canAdd) return null;
  return (
    <Section title="מסמכים לאוגדן" icon={FileText}>
      {docs.length === 0 && <Hint>דרישות מהרשויות ומיצגים. לא חובה.</Hint>}
      {docs.length > 0 && (
        <ul className="divide-y divide-border/60 rounded-2xl border border-border/70">
          {docs.map((f) => (
            <FileRow
              key={f.id}
              f={f}
              local={local.byId.get(f.id)}
              onFree={() => forgetLocal(f.id).then(local.refresh)}
              onRemove={rm.allowed(f) ? () => rm.remove(f, 0) : undefined}
              removing={rm.busy === f.id}
              onLocalChanged={() => void local.refresh()}
            />
          ))}
        </ul>
      )}
      {canAdd && (
        <div className="grid grid-cols-2 gap-2">
          <button className={QUIET} onClick={() => authRef.current?.click()} disabled={busy !== null}>
            {busy === "authority_doc" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />} דרישות מהרשויות
          </button>
          <button className={QUIET} onClick={() => exhRef.current?.click()} disabled={busy !== null}>
            {busy === "exhibit" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Images className="h-4 w-4" />} מיצג
          </button>
          <input ref={authRef} type="file" multiple className="hidden" onChange={(e) => onPicked(e.target.files, "authority_doc")} />
          <input ref={exhRef} type="file" multiple className="hidden" onChange={(e) => onPicked(e.target.files, "exhibit")} />
        </div>
      )}
    </Section>
  );
}

/** Files the office made (versions for review, final files), and anything else. */
export function OfficeFilesSection({ files }: { files: ProjectFile[] }) {
  const done = files.filter((f) => (categoryOf(f.role) === "office" || categoryOf(f.role) === "other") && !DOC_ROLES.includes(f.role));
  if (done.length === 0) return null;
  return (
    <Section title="קבצים נוספים" icon={FileText}>
      <ul className="divide-y divide-border/60 rounded-2xl border border-border/70">
        {done.map((f) => <FileRow key={f.id} f={f} action={<OpenProduct f={f} />} />)}
      </ul>
    </Section>
  );
}

/** Files the worker added that the office has not verified yet. */
export function unsentCount(files: ProjectFile[]): number {
  // A file already up in the cloud (in_transit) is on its way: the office takes it by itself.
  return files.filter((f) => !OFFICE_ROLES.includes(f.role) && f.transfer_state !== "received_verified" && f.transfer_state !== "in_transit").length;
}

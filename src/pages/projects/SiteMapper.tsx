/**
 * מפת האתר (owner, 18.12.2026): one button on every project, whatever its type. It takes the phone's place (or an
 * address), opens the govmap aerial photo round it, and lets the worker mark what the plan needs: the contour, the
 * storage system, the hydrant, the stage, the exits. The app checks while marking (areas, distances, the company's
 * rules for this type, what is missing), and on "save" three files join the project:
 *   - the clean photo (aerial, a base the office can draw on),
 *   - the photo with the marks (markup_png, on that base),
 *   - the marks with their ITM coordinates (markup_json, on that base), which the office PC draws from directly.
 *
 * A draft is kept on the phone (marks + where the photo was), so a reload or a lost signal loses nothing.
 *
 * Saving is not the end of the map (owner, 20.12.2026). Opening it again goes straight back to the photo with every
 * mark where it was: unsaved work first, then the map that was saved, read back from its own marks file. Saving
 * again puts the next version of the marks on the same photo and takes the earlier one out; it never makes a second
 * photo. "מקום אחר" is the way to a new map.
 *
 * How far round the place the photo reaches is chosen on the photo itself (owner, 20.12.2026), not before it: the
 * first photo comes at the type's usual reach, and the board offers the others. A photo that opened a little off the
 * place is dragged into place (same day). Either way the marks move with the ground; a saved map whose photo was
 * changed is saved as a new photo, in place of the old one.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Crosshair, Loader2, MapPin, PenLine, Search, X } from "lucide-react";
import { toast } from "sonner";
import { cancelFile, listFiles, type Project, type ProjectFile } from "@/lib/projects/api";
import { forgetLocal, localFiles } from "@/lib/projects/files";
import { openLink } from "@/lib/projects/uploads";
import { addFileGetId } from "./FilesSection";
import { totalKwh } from "@/lib/projects/storageForm";
import { inIsrael, type LatLon, type Px } from "@/lib/projects/geo";
import {
  fetchPhoto, fetchPhotoFrame, frameFns, frameFor, myPlace, RADII, searchPlaces, shiftedFrame, shiftPhoto, type Photo,
} from "@/lib/projects/siteMap";
import { findPlaces, isShortLink, type Found } from "@/lib/projects/placeSearch";
import { inFrame, reframe, shiftWithin } from "@/lib/projects/siteEdit";
import { kindsOf, marksFile, type Mark, type PhotoFrame } from "@/lib/projects/siteMarks";
import { countText, MAP_PICTURE_NOTE, markingName, readMarksFile, sameMarks, savedMaps, type SavedMap } from "@/lib/projects/siteSaved";
import { errorText } from "./shared";
import { SiteBoard } from "./SiteBoard";
import { drawMarks } from "@/lib/projects/siteDraw";

/** Where to fetch a new photo: what the first screen hands over. */
interface Spot { at: LatLon; radius: number; z: number; locatedBy: PhotoFrame["locatedBy"]; acc: number | null; query: string | null }
interface Draft extends Partial<Spot> {
  /** The photo's own frame: the draft opens on the very photo it was marked on. A draft kept before 20.12.2026 has
   *  only the place (`at`, `radius`, `z`), which gives the same photo back. */
  frame?: PhotoFrame;
  marks: Mark[];
  savedAt: number;
  /** The saved map this unsaved work continues: its aerial photo's file id. */
  from?: string | null;
  /** The photo is no longer that map's photo (its reach was changed): saving makes a new photo. */
  moved?: boolean;
}
/** The saved map being continued: its marks as saved (unknown when it came back from a draft), its photo's frame
 *  when known, and whether the photo on the board is still that photo. */
interface Origin { map: SavedMap; saved: Mark[] | null; frame: PhotoFrame | null; moved: boolean }
const sameFrame = (a: PhotoFrame, b: PhotoFrame) => a.z === b.z && a.x0 === b.x0 && a.y0 === b.y0 && a.width === b.width && a.height === b.height;
const draftKey = (id: string) => `shemer-sitemap-draft-${id}`;
function readDraft(id: string): Draft | null {
  try { return JSON.parse(localStorage.getItem(draftKey(id)) ?? "null"); } catch { return null; }
}
function writeDraft(id: string, d: Draft | null) {
  try { if (d) localStorage.setItem(draftKey(id), JSON.stringify(d)); else localStorage.removeItem(draftKey(id)); } catch { /* full: the marks stay in memory */ }
}

const DEFAULT_RADIUS: Record<string, number> = { storage: 75, business_license: 75, mass_event: 150, site_org: 150 };

export function SiteMapper({ project, userId, resume, onClose, onSaved }: {
  project: Project; userId?: string | null;
  /** Open this saved map (its aerial photo's file id), not whatever is newest. */
  resume?: string | null;
  onClose: () => void; onSaved: () => void;
}) {
  const [stage, setStage] = useState<"boot" | "find" | "loading" | "mark">("boot");
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [progress, setProgress] = useState<[number, number]>([0, 0]);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [here, setHere] = useState<{ at: LatLon; acc: number } | null>(null);
  const [origin, setOrigin] = useState<Origin | null>(null);
  const [ranging, setRanging] = useState(false);
  const [draft, setDraft] = useState(() => readDraft(project.id));
  const files = useQuery({ queryKey: ["projects", "files", project.id, project.row_version], queryFn: () => listFiles(project.id) });
  const maps = useMemo(() => savedMaps(files.data ?? []), [files.data]);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, []);

  // Keep the unsaved work on the phone on every change. A saved map that was opened and left as it was is not
  // unsaved work: its own file is the map.
  useEffect(() => {
    if (!photo || stage !== "mark") return;
    if (origin?.saved && !origin.moved && sameMarks(marks, origin.saved)) {
      if (readDraft(project.id)?.from === origin.map.aerial.id) writeDraft(project.id, null);
      return;
    }
    writeDraft(project.id, { frame: photo.frame, marks, savedAt: Date.now(), from: origin?.map.aerial.id ?? null, moved: origin?.moved });
  }, [photo, marks, stage, origin, project.id]);

  const onProgress = (d: number, t: number) => setProgress([d, t]);

  /** Bring a photo and open the board on it. On a failure: back to the first screen, with the reason. */
  async function show(load: () => Promise<Photo>, keep: Mark[], from: Origin | null) {
    setStage("loading");
    setProgress([0, 0]);
    try {
      const ph = await load();
      if (ph.missing === ph.total) throw new Error("govmap לא החזיר תצלום");
      if (ph.missing > 0) toast.message(`${ph.missing} חלקים של התצלום חסרים (אפורים)`);
      setPhoto(ph);
      setMarks(keep);
      setOrigin(from);
      setStage("mark");
    } catch (err) {
      toast.error(`לא הצלחתי להביא תצלום: ${errorText(err)}`);
      setStage("find");
    }
  }

  function openSpot(p: Spot) {
    if (!inIsrael(p.at)) { toast.error("המקום מחוץ לישראל: ל-govmap אין שם תצלום"); return; }
    void show(() => fetchPhoto(p.at, p.radius, p.z, onProgress, p.locatedBy, p.acc, p.query), [], null);
  }

  function openDraft(d: Draft) {
    const map = d.from ? maps.find((m) => m.aerial.id === d.from) : undefined;
    if (d.frame) {
      const frame = d.frame;
      void show(() => fetchPhotoFrame(frame, onProgress), d.marks, map ? { map, saved: null, frame: d.moved ? null : frame, moved: !!d.moved } : null);
      return;
    }
    if (d.at && d.radius && d.z) {
      const { at, radius, z } = d;
      void show(() => fetchPhoto(at, radius, z, onProgress, d.locatedBy ?? "gps", d.acc ?? null, d.query ?? null), d.marks, null);
      return;
    }
    setStage("find");
  }

  async function openSaved(map: SavedMap) {
    setStage("loading");
    setProgress([0, 0]);
    const got = readMarksFile(await savedJson(project.id, map.json), project.type_code);
    if (!got) {
      toast.error("הסימונים של המפה הזו לא שמורים בטלפון הזה וכבר לא בענן. אפשר לסמן מפה חדשה.");
      setStage("find");
      return;
    }
    await show(() => fetchPhotoFrame(got.frame, onProgress), got.marks, { map, saved: got.marks, frame: got.frame, moved: false });
  }

  /**
   * A changed photo of the same place: it takes the board's photo's place, and the marks keep their spots. A moved
   * photo (`part`) keeps the ground it already showed, so new ground govmap lacks only leaves a grey strip.
   */
  async function swapPhoto(load: () => Promise<Photo>, part = false) {
    const old = photo!.frame;
    setRanging(true);
    try {
      const ph = await load();
      if (!part && ph.missing === ph.total) throw new Error("govmap לא החזיר תצלום");
      if (ph.missing > 0) toast.message(`${ph.missing} חלקים של התצלום חסרים (אפורים)`);
      setMarks((ms) => reframe(ms, old, ph.frame));
      setPhoto(ph);
      setOrigin((o) => (o ? { ...o, moved: o.frame ? !sameFrame(ph.frame, o.frame) : true } : o));
    } catch (err) {
      toast.error(`לא הצלחתי להביא תצלום: ${errorText(err)}`);
    } finally {
      setRanging(false);
    }
  }

  /**
   * Another photo of the same place, `metres` round the same point. The marks keep their spots on the ground. A
   * narrower photo that would leave a mark outside is not taken; a photo that does not arrive changes nothing.
   */
  function changeRange(metres: number) {
    const opt = RADII.find((r) => r.r === metres);
    if (!photo || !opt || ranging) return;
    const old = photo.frame;
    const at = { lat: old.centre.lat, lon: old.centre.lon };
    const next = frameFor(at, opt.r, opt.z);
    if (!inFrame(reframe(marks, old, next), next)) { toast.error(`יש סימונים רחוקים יותר מ-${opt.r} מ'. התצלום נשאר כמו שהוא.`); return; }
    void swapPhoto(() => fetchPhoto(at, opt.r, opt.z, undefined, old.locatedBy, old.gpsAccuracyM ?? null, old.query ?? null));
  }

  /**
   * The photo was dragged past its edge: the same photo, moved `want` of its pixels, keeping what it already shows.
   * It moves only as far as keeps every mark on it.
   */
  function movePhoto(want: Px) {
    if (!photo || ranging) return;
    const { d, held } = shiftWithin(want, marks.flatMap((m) => m.px), photo.frame);
    if (held) toast.message("יש סימונים בצד השני של התצלום. כדי לראות עוד, אפשר להרחיב את המרחק");
    if (Math.abs(d.x) < 8 && Math.abs(d.y) < 8) return;
    const next = shiftedFrame(photo.frame, d);
    if (!inIsrael(next.centre)) { toast.error("שם כבר אין תצלום של govmap"); return; }
    const from = photo;
    void swapPhoto(() => shiftPhoto(from, next), true);
  }

  // Opening the map goes back to where the worker was: his unsaved work first (the newest thing he did), then the
  // map he saved. Only a project with neither starts from "where is the place".
  // The list of files may be on its way in (a save a moment ago): wait for it, so the newest map is the one that
  // opens. Not for long: on a weak signal the map opens from what the phone already knows.
  const booted = useRef(false);
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setWaited(true), 3000);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    if (booted.current || (files.isFetching && !waited)) return;
    booted.current = true;
    const wanted = resume ? maps.find((m) => m.aerial.id === resume) : undefined;
    if (draft && draft.marks.length > 0 && (!wanted || draft.from === wanted.aerial.id)) openDraft(draft);
    else if (wanted ?? maps[0]) void openSaved((wanted ?? maps[0])!);
    else setStage("find");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the project's files are known
  }, [files.isFetching, waited]);

  return (
    // Solid, not glass: a map over a page that shows through it is hard to read.
    <div className="fixed inset-0 z-[80] flex flex-col bg-background" style={{ background: "hsl(var(--background))" }} dir="rtl">
      {stage === "find" && (
        <FindPlace
          project={project}
          draft={draft}
          maps={maps}
          onClose={onClose}
          onHere={setHere}
          onPick={openSpot}
          onResume={openDraft}
          onSaved={(m) => void openSaved(m)}
        />
      )}
      {(stage === "loading" || stage === "boot") && (
        <div className="grid flex-1 place-items-center p-6 text-center">
          <div className="space-y-3">
            <Loader2 className="mx-auto h-8 w-8 animate-spin text-primary" />
            <p className="text-sm font-semibold">{stage === "boot" ? "פותח את מפת האתר…" : "מביא תצלום אוויר מ-govmap…"}</p>
            {progress[1] > 0 && <p className="text-xs text-muted-foreground" dir="ltr">{progress[0]} / {progress[1]}</p>}
            <button onClick={onClose} className="min-h-11 px-4 text-sm font-bold text-primary">סגירה</button>
          </div>
        </div>
      )}
      {stage === "mark" && photo && (
        <SiteBoard
          project={project}
          photo={photo}
          marks={marks}
          setMarks={setMarks}
          here={here}
          onBack={() => { setDraft(readDraft(project.id)); setStage("find"); }}
          onClose={onClose}
          onRange={changeRange}
          onShift={movePhoto}
          ranging={ranging}
          onSave={async () => {
            if (origin?.saved && !origin.moved && sameMarks(marks, origin.saved)) toast.message("אין שינוי: הסימון כבר שמור");
            else if (origin && !origin.moved) await saveAgain(project, photo, marks, origin.map, userId);
            else {
              // A new map, or a saved one whose photo was changed: the photo is saved too, and the old map goes.
              await saveAll(project, photo, marks, userId);
              if (origin) await dropMap(origin.map);
            }
            writeDraft(project.id, null);
            onSaved();
            onClose();
          }}
        />
      )}
    </div>
  );
}

function blobText(b: Blob): Promise<string> {
  if (typeof b.text === "function") return b.text();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsText(b);
  });
}

/** A saved map's marks: this phone's own copy first, then the cloud while the file is still there. */
async function savedJson(projectId: string, f: ProjectFile): Promise<unknown> {
  try {
    const mine = (await localFiles(projectId)).find((l) => l.id === f.id);
    if (mine) return JSON.parse(await blobText(mine.blob));
  } catch {
    // Not readable on this phone: the cloud may still have it.
  }
  if (!f.storage_path) return null;
  try {
    const r = await fetch(await openLink(f.id));
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

// ── step 1: where ─────────────────────────────────────────

function FindPlace({ project, draft, maps, onClose, onPick, onResume, onSaved, onHere }: {
  project: Project; draft: Draft | null; maps: SavedMap[]; onClose: () => void;
  onPick: (p: Spot) => void; onResume: (d: Draft) => void; onSaved: (m: SavedMap) => void;
  onHere: (h: { at: LatLon; acc: number }) => void;
}) {
  // The first photo comes at this type's usual reach; on the photo itself the worker widens or narrows it.
  const radius = DEFAULT_RADIUS[project.type_code] ?? 150;
  const z = RADII.find((r) => r.r === radius)?.z ?? 19;
  const [q, setQ] = useState(project.site_address ?? "");
  const [busy, setBusy] = useState<"gps" | "search" | null>(null);
  const [found, setFound] = useState<{ q: string; list: Found[] } | null>(null);

  async function gps() {
    setBusy("gps");
    try {
      const p = await myPlace();
      onHere({ at: p.at, acc: p.accuracy });
      if (p.accuracy > 50) toast.message(`דיוק המיקום ${Math.round(p.accuracy)} מ' בלבד. בדקו על התצלום שזה המקום`);
      onPick({ at: p.at, radius, z, locatedBy: "gps", acc: Math.round(p.accuracy), query: null });
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  // The answers come while typing (a short pause is enough); Enter or the button asks at once. Only the answer to
  // what is in the box now is shown.
  const asked = useRef("");
  async function search(text = q.trim()) {
    if (text.length < 2 || isShortLink(text)) return;
    asked.current = text;
    setBusy("search");
    try {
      const list = await findPlaces(text, searchPlaces);
      if (asked.current === text) setFound({ q: text, list });
    } catch (err) {
      if (asked.current === text) toast.error(`החיפוש נכשל: ${errorText(err)}`);
    } finally {
      if (asked.current === text) setBusy(null);
    }
  }
  useEffect(() => {
    const text = q.trim();
    if (text.length < 3 || text === asked.current) return;
    const t = setTimeout(() => void search(text), 600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- on what is typed
  }, [q]);

  return (
    <>
      <Bar title="מפת האתר" onClose={onClose} />
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {draft && draft.marks.length > 0 && (
          <button className="w-full rounded-2xl border-2 border-primary bg-primary/5 p-3 text-start" onClick={() => onResume(draft)}>
            <p className="text-sm font-bold">להמשיך את הסימון שלא נשמר</p>
            <p className="text-xs text-muted-foreground">{draft.marks.length} סימונים · {new Date(draft.savedAt).toLocaleString("he-IL")}</p>
          </button>
        )}

        {/* The maps already saved in the project: each opens again with its marks, to go on from there. */}
        {maps.map((m) => (
          <button key={m.aerial.id} className="flex w-full items-center gap-3 rounded-2xl border border-border bg-card p-3 text-start" onClick={() => onSaved(m)}>
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><PenLine className="h-[18px] w-[18px]" /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-bold">להמשיך את המפה השמורה</span>
              <span className="block truncate text-xs text-muted-foreground">
                {m.count != null ? `${countText(m.count)} · ` : ""}נשמרה {new Date(m.json.created_at).toLocaleString("he-IL", { dateStyle: "short", timeStyle: "short" })}
              </span>
            </span>
          </button>
        ))}
        {maps.length > 0 && <p className="pt-1 text-[13px] font-bold">מפה חדשה, במקום אחר</p>}

        <button onClick={gps} disabled={!!busy}
          className="home-cta flex h-14 w-full items-center justify-center gap-2 rounded-[24px] text-[17px] font-extrabold text-white disabled:opacity-50">
          {busy === "gps" ? <Loader2 className="h-5 w-5 animate-spin" /> : <Crosshair className="h-5 w-5" />} המיקום שלי עכשיו
        </button>

        <div className="space-y-2">
          <p className="text-[13px] font-semibold">או כתובת / שם מקום</p>
          <div className="flex gap-2">
            <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void search(); }}
              placeholder="רחוב ומספר, עיר" aria-label="כתובת או מקום" enterKeyHint="search" type="search" autoComplete="off" dir="auto"
              className="h-12 min-w-0 flex-1 rounded-2xl border border-border bg-card px-3 text-[16px]" />
            <button onClick={() => void search()} disabled={busy === "gps" || q.trim().length < 2} className="grid h-12 w-12 place-items-center rounded-2xl border border-border" aria-label="חיפוש">
              {busy === "search" ? <Loader2 className="h-5 w-5 animate-spin" /> : <Search className="h-5 w-5" />}
            </button>
          </div>
          {isShortLink(q) && (
            <p className="text-[13px] text-muted-foreground">קישור מקוצר לא נפתח מכאן. בגוגל מפות: לחיצה ארוכה על המקום, ולהעתיק את המספרים שמופיעים בחיפוש</p>
          )}
          {found && found.q === q.trim() && found.list.length === 0 && (
            <p className="text-[13px] text-muted-foreground">לא נמצא. אפשר רחוב ומספר ועיר, שם מקום, גוש וחלקה, או נקודה מגוגל מפות</p>
          )}
          {found && found.list.length > 0 && q.trim().length >= 2 && !isShortLink(q) && (
            <ul className="divide-y divide-border/60 rounded-2xl border border-border/70" aria-label="תוצאות">
              {found.list.map((f) => (
                <li key={f.text}>
                  <button className="flex min-h-12 w-full items-center gap-2 px-3 text-start text-sm"
                    onClick={() => onPick({ at: f.at, radius, z, locatedBy: found.q === project.site_address?.trim() ? "project_address" : "address", acc: null, query: f.text })}>
                    <MapPin className="h-4 w-4 shrink-0 text-primary" />
                    <span className="min-w-0 flex-1 text-right" dir="auto">{f.text}</span>
                    {f.note && <span className="shrink-0 text-xs text-muted-foreground">{f.note}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </>
  );
}

function Bar({ title, onClose, children }: { title: string; onClose: () => void; children?: React.ReactNode }) {
  return (
    <div className="flex min-h-14 items-center gap-2 border-b border-border px-3" style={{ paddingTop: "env(safe-area-inset-top)" }}>
      <button onClick={onClose} className="grid h-11 w-11 place-items-center rounded-full" aria-label="סגירה"><X className="h-5 w-5" /></button>
      <h2 className="flex-1 truncate text-[17px] font-bold">{title}</h2>
      {children}
    </div>
  );
}

// ── save: three files into the project ──

function toBlob(c: HTMLCanvasElement, type: string, q?: number): Promise<Blob> {
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("שמירת התמונה נכשלה"))), type, q));
}

/** A new map: the clean photo, then the marks on it. */
async function saveAll(project: Project, photo: Photo, marks: Mark[], userId?: string | null) {
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");
  const name = `govmap-${project.code}-${stamp}.jpg`;
  const clean = await toBlob(photo.canvas, "image/jpeg", 0.9);
  const a = await addFileGetId(project, clean, name, "aerial", {
    note: `תצלום govmap ${photo.frame.mpp.toFixed(3)} מ'/פיקסל, מרכז ITM ${Math.round(photo.frame.centre.E)} / ${Math.round(photo.frame.centre.N)}`,
  });
  if (!a.fileId) throw new Error("התצלום לא נשמר");
  if (marks.length === 0) { toast.success("התצלום נשמר בתוכנית הבסיס"); return; }
  await saveMarks(project, photo, marks, { id: a.fileId, original_name: name }, 1, userId);
  toast.success("התצלום והסימונים נשמרו בפרויקט");
}

/**
 * A map that was already saved, saved again: the photo stays as it is, the marks get the next version on it, and
 * the version they replace goes where it still can (one map on a photo, not a pile of them). What the office already
 * collected stays there; the new files' version and note say they are the newer ones.
 */
async function saveAgain(project: Project, photo: Photo, marks: Mark[], map: SavedMap, userId?: string | null) {
  // What was just saved is never taken out, even if the project answered "this file is already here" with an old id.
  const fresh = marks.length > 0 ? await saveMarks(project, photo, marks, map.aerial, map.next, userId) : [];
  let kept = 0;
  for (const f of [map.json, ...(map.picture ? [map.picture] : []), ...map.older]) {
    if (fresh.includes(f.id)) continue;
    try {
      await cancelFile(f.id);
      await forgetLocal(f.id);
    } catch {
      kept++;
    }
  }
  if (marks.length > 0) toast.success("הסימון עודכן בפרויקט");
  else if (kept > 0) toast.message("הסימון הקודם כבר במשרד ולא הוסר. כתבו למשרד שהוא לא בתוקף.");
  else toast.success("הסימונים הוסרו. התצלום נשאר בתוכנית הבסיס");
}

/** A saved map whose photo was replaced: its marks, then its photo, where the project still lets them go. */
async function dropMap(map: SavedMap) {
  let stayed = false;
  for (const f of [map.json, ...(map.picture ? [map.picture] : []), ...map.older, map.aerial]) {
    try {
      await cancelFile(f.id);
      await forgetLocal(f.id);
    } catch {
      stayed = true;
    }
  }
  if (stayed) toast.message("התצלום הקודם נשאר בפרויקט");
}

/** The marks on a photo that is already in the project: the picture (numbered, with a legend) and the data file. */
async function saveMarks(project: Project, photo: Photo, marks: Mark[], aerial: Pick<ProjectFile, "id" | "original_name">,
  version: number, userId?: string | null): Promise<string[]> {
  const kinds = kindsOf(project.type_code);
  const byId = new Map(kinds.map((k) => [k.id, k]));
  const fns = frameFns(photo.frame);
  const facts = { attendance: project.expected_attendance, totalKwh: totalKwh(project.details ?? {}) };
  const again = version > 1 ? ` · גרסה ${version}, מחליפה את הקודמות` : "";

  // the photo with the marks, numbered, and a legend
  const numbers = new Map<string, number>();
  const counts = new Map<string, number>();
  for (const m of marks) { const n = (counts.get(m.kind) ?? 0) + 1; counts.set(m.kind, n); if (byId.get(m.kind)?.shape === "point") numbers.set(m.id, n); }
  const W = photo.canvas.width, H = photo.canvas.height;
  const used = kinds.filter((k) => counts.has(k.id));
  const s = Math.max(1, W / 900);
  const legendH = Math.ceil((used.length + 1) * 22 * s + 16 * s);
  const out = document.createElement("canvas");
  out.width = W;
  out.height = H + legendH;
  const g = out.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, out.width, out.height);
  g.drawImage(photo.canvas, 0, 0);
  drawMarks(g, marks, byId, (p) => p, { scale: s, numbers });
  g.direction = "rtl";
  g.textAlign = "right";
  g.textBaseline = "middle";
  g.font = `bold ${14 * s}px Arial, sans-serif`;
  g.fillStyle = "#000";
  g.fillText(`${project.code} · ${project.title} · סימון שטח ${new Date().toLocaleDateString("he-IL")}`, W - 12 * s, H + 14 * s);
  used.forEach((k, i) => {
    const y = H + 14 * s + (i + 1) * 22 * s;
    g.fillStyle = k.color;
    g.beginPath(); g.arc(W - 20 * s, y, 6 * s, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#000";
    g.font = `${13 * s}px Arial, sans-serif`;
    g.fillText(`${k.label} (${counts.get(k.id)})`, W - 34 * s, y);
  });
  const png = await toBlob(out, "image/jpeg", 0.9);
  const pic = await addFileGetId(project, png, markingName(aerial, version, "jpg"), "markup_png", {
    parentId: aerial.id, version, note: `${MAP_PICTURE_NOTE}${again}`,
  });

  // the marks with ITM coordinates
  const data = marksFile({
    project: { id: project.id, code: project.code, type_code: project.type_code, title: project.title },
    frame: photo.frame, marks, toItm: fns.toItm, toWgs: fns.toWgs, facts, by: userId, photoName: aerial.original_name,
  });
  const json = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const j = await addFileGetId(project, json, markingName(aerial, version, "json"), "markup_json", {
    parentId: aerial.id, version, note: `${data.marks.length} סימונים עם קואורדינטות ITM${again}`,
  });
  // The data file is the map itself. If it did not go in, say so: nothing older may be taken out for it.
  if (!j.fileId) throw new Error("הסימון לא נשמר");
  return [j.fileId, ...(pic.fileId ? [pic.fileId] : [])];
}

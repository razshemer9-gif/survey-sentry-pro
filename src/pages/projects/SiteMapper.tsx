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
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Crosshair, Loader2, MapPin, Search, X } from "lucide-react";
import { toast } from "sonner";
import type { Project, ProjectFile } from "@/lib/projects/api";
import { addFileGetId } from "./FilesSection";
import { totalKwh } from "@/lib/projects/storageForm";
import { inIsrael, type LatLon } from "@/lib/projects/geo";
import { fetchPhoto, frameFns, myPlace, RADII, searchPlaces, type Photo, type Place } from "@/lib/projects/siteMap";
import { kindsOf, marksFile, type Mark, type PhotoFrame } from "@/lib/projects/siteMarks";
import { cn } from "@/lib/utils";
import { errorText } from "./shared";
import { SiteBoard } from "./SiteBoard";
import { drawMarks } from "@/lib/projects/siteDraw";

interface Draft { at: LatLon; radius: number; z: number; locatedBy: PhotoFrame["locatedBy"]; acc: number | null; query: string | null; marks: Mark[]; savedAt: number }
const draftKey = (id: string) => `shemer-sitemap-draft-${id}`;
function readDraft(id: string): Draft | null {
  try { return JSON.parse(localStorage.getItem(draftKey(id)) ?? "null"); } catch { return null; }
}
function writeDraft(id: string, d: Draft | null) {
  try { if (d) localStorage.setItem(draftKey(id), JSON.stringify(d)); else localStorage.removeItem(draftKey(id)); } catch { /* full: the marks stay in memory */ }
}

const DEFAULT_RADIUS: Record<string, number> = { storage: 75, business_license: 75, mass_event: 150, site_org: 150 };

export function SiteMapper({ project, userId, onClose, onSaved }: {
  project: Project; userId?: string | null; onClose: () => void; onSaved: () => void;
}) {
  const [stage, setStage] = useState<"find" | "loading" | "mark">("find");
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [progress, setProgress] = useState<[number, number]>([0, 0]);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [here, setHere] = useState<{ at: LatLon; acc: number } | null>(null);
  const [place, setPlace] = useState<Omit<Draft, "marks" | "savedAt"> | null>(null);
  const draft = useMemo(() => readDraft(project.id), [project.id]);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, []);

  // Keep the draft on the phone on every change.
  useEffect(() => {
    if (place && stage === "mark") writeDraft(project.id, { ...place, marks, savedAt: Date.now() });
  }, [place, marks, stage, project.id]);

  async function open(p: Omit<Draft, "marks" | "savedAt">, keep: Mark[] = []) {
    if (!inIsrael(p.at)) { toast.error("המקום מחוץ לישראל: ל-govmap אין שם תצלום"); return; }
    setStage("loading");
    setProgress([0, 0]);
    try {
      const ph = await fetchPhoto(p.at, p.radius, p.z, (d, t) => setProgress([d, t]), p.locatedBy, p.acc, p.query);
      if (ph.missing === ph.total) throw new Error("govmap לא החזיר תצלום");
      if (ph.missing > 0) toast.message(`${ph.missing} חלקים של התצלום חסרים (אפורים)`);
      setPhoto(ph);
      setPlace(p);
      setMarks(keep);
      setStage("mark");
    } catch (err) {
      toast.error(`לא הצלחתי להביא תצלום: ${errorText(err)}`);
      setStage("find");
    }
  }

  return (
    // Solid, not glass: a map over a page that shows through it is hard to read.
    <div className="fixed inset-0 z-[80] flex flex-col bg-background" style={{ background: "hsl(var(--background))" }} dir="rtl">
      {stage === "find" && (
        <FindPlace
          project={project}
          draft={draft}
          onClose={onClose}
          onHere={setHere}
          onPick={(p) => void open(p)}
          onResume={(d) => void open(d, d.marks)}
        />
      )}
      {stage === "loading" && (
        <div className="grid flex-1 place-items-center p-6 text-center">
          <div className="space-y-3">
            <Loader2 className="mx-auto h-8 w-8 animate-spin text-primary" />
            <p className="text-sm font-semibold">מביא תצלום אוויר מ-govmap…</p>
            {progress[1] > 0 && <p className="text-xs text-muted-foreground" dir="ltr">{progress[0]} / {progress[1]}</p>}
          </div>
        </div>
      )}
      {stage === "mark" && photo && place && (
        <SiteBoard
          project={project}
          photo={photo}
          marks={marks}
          setMarks={setMarks}
          here={here}
          onBack={() => setStage("find")}
          onClose={onClose}
          onSave={async () => {
            await saveAll(project, photo, marks, userId);
            writeDraft(project.id, null);
            onSaved();
            onClose();
          }}
        />
      )}
    </div>
  );
}

// ── step 1: where ─────────────────────────────────────────

function FindPlace({ project, draft, onClose, onPick, onResume, onHere }: {
  project: Project; draft: Draft | null; onClose: () => void;
  onPick: (p: Omit<Draft, "marks" | "savedAt">) => void; onResume: (d: Draft) => void;
  onHere: (h: { at: LatLon; acc: number }) => void;
}) {
  const [radius, setRadius] = useState<number>(DEFAULT_RADIUS[project.type_code] ?? 150);
  const z = RADII.find((r) => r.r === radius)?.z ?? 19;
  const [q, setQ] = useState(project.site_address ?? "");
  const [busy, setBusy] = useState<"gps" | "search" | null>(null);
  const [found, setFound] = useState<Place[] | null>(null);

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

  async function search() {
    if (q.trim().length < 2) return;
    setBusy("search");
    try {
      const r = await searchPlaces(q.trim());
      setFound(r);
      if (r.length === 0) toast.message("לא נמצא. נסו רחוב ועיר, או שם מקום");
    } catch (err) {
      toast.error(`החיפוש נכשל: ${errorText(err)}`);
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <Bar title="מפת האתר" onClose={onClose} />
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        <p className="text-sm text-muted-foreground">
          תצלום אוויר מ-govmap של המקום, ועליו מסמנים את מה שצריך לתוכנית. כל סימון נשמר עם קואורדינטות אמיתיות, והמשרד משרטט ממנו ישר.
        </p>

        {draft && draft.marks.length > 0 && (
          <button className="w-full rounded-2xl border-2 border-primary bg-primary/5 p-3 text-start" onClick={() => onResume(draft)}>
            <p className="text-sm font-bold">להמשיך את הסימון שלא נשמר</p>
            <p className="text-xs text-muted-foreground">{draft.marks.length} סימונים · {new Date(draft.savedAt).toLocaleString("he-IL")}</p>
          </button>
        )}

        <div className="space-y-1.5">
          <p className="text-[13px] font-semibold">כמה שטח מסביב</p>
          <div className="flex flex-wrap gap-2">
            {RADII.map((r) => (
              <button key={r.r} onClick={() => setRadius(r.r)}
                className={cn("min-h-11 rounded-xl border px-3 text-sm font-bold", radius === r.r ? "border-primary bg-primary text-primary-foreground" : "border-border")}>
                {r.label}
              </button>
            ))}
          </div>
        </div>

        <button onClick={gps} disabled={!!busy}
          className="home-cta flex h-14 w-full items-center justify-center gap-2 rounded-[24px] text-[17px] font-extrabold text-white disabled:opacity-50">
          {busy === "gps" ? <Loader2 className="h-5 w-5 animate-spin" /> : <Crosshair className="h-5 w-5" />} המיקום שלי עכשיו
        </button>

        <div className="space-y-2">
          <p className="text-[13px] font-semibold">או כתובת / שם מקום</p>
          <div className="flex gap-2">
            <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void search(); }}
              placeholder="רחוב ומספר, עיר" className="h-12 min-w-0 flex-1 rounded-2xl border border-border bg-card px-3 text-[16px]" />
            <button onClick={search} disabled={!!busy || q.trim().length < 2} className="grid h-12 w-12 place-items-center rounded-2xl border border-border" aria-label="חיפוש">
              {busy === "search" ? <Loader2 className="h-5 w-5 animate-spin" /> : <Search className="h-5 w-5" />}
            </button>
          </div>
          {found && found.length > 0 && (
            <ul className="divide-y divide-border/60 rounded-2xl border border-border/70">
              {found.map((f) => (
                <li key={f.text}>
                  <button className="flex min-h-12 w-full items-center gap-2 px-3 text-start text-sm"
                    onClick={() => onPick({ at: f.at, radius, z, locatedBy: q === project.site_address ? "project_address" : "address", acc: null, query: f.text })}>
                    <MapPin className="h-4 w-4 shrink-0 text-primary" /> {f.text}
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

async function saveAll(project: Project, photo: Photo, marks: Mark[], userId?: string | null) {
  const kinds = kindsOf(project.type_code);
  const byId = new Map(kinds.map((k) => [k.id, k]));
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");
  const base = `govmap-${project.code}-${stamp}`;
  const fns = frameFns(photo.frame);
  const facts = { attendance: project.expected_attendance, totalKwh: totalKwh(project.details ?? {}) };

  // 1. the clean photo
  const clean = await toBlob(photo.canvas, "image/jpeg", 0.9);
  const a = await addFileGetId(project, clean, `${base}.jpg`, "aerial", {
    note: `תצלום govmap ${photo.frame.mpp.toFixed(3)} מ'/פיקסל, מרכז ITM ${Math.round(photo.frame.centre.E)} / ${Math.round(photo.frame.centre.N)}`,
  });
  if (!a.fileId) throw new Error("התצלום לא נשמר");
  const parentId = a.fileId;
  if (marks.length === 0) { toast.success("התצלום נשמר בתוכנית הבסיס"); return; }

  // 2. the photo with the marks, numbered, and a legend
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
  await addFileGetId(project, png, `${base}-סימון-1.jpg`, "markup_png", { parentId, version: 1, note: "סימון שטח על תצלום govmap" });

  // 3. the marks with ITM coordinates
  const data = marksFile({
    project: { id: project.id, code: project.code, type_code: project.type_code, title: project.title },
    frame: photo.frame, marks, toItm: fns.toItm, toWgs: fns.toWgs, facts, by: userId, photoName: `${base}.jpg`,
  });
  const json = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  await addFileGetId(project, json, `${base}-סימון-1.json`, "markup_json", {
    parentId, version: 1, note: `${data.marks.length} סימונים עם קואורדינטות ITM`,
  });
  toast.success("התצלום והסימונים נשמרו בפרויקט");
}

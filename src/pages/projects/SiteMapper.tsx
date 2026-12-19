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
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Check as CheckIcon, Crosshair, Loader2, MapPin, Search, Trash2, Undo2, X } from "lucide-react";
import { toast } from "sonner";
import type { Project, ProjectFile } from "@/lib/projects/api";
import { addFileGetId } from "./FilesSection";
import { uuid } from "@/lib/projects/files";
import { totalKwh } from "@/lib/projects/storageForm";
import { inIsrael, type LatLon, type Px } from "@/lib/projects/geo";
import { fetchPhoto, frameFns, myPlace, RADII, searchPlaces, type Photo, type Place } from "@/lib/projects/siteMap";
import {
  checks, kindsOf, marksFile, measure, minPoints, noteText, type Check, type Mark, type MarkKind, type Measure, type PhotoFrame,
} from "@/lib/projects/siteMarks";
import { cn } from "@/lib/utils";
import { errorText } from "./shared";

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
    <div className="fixed inset-0 z-[80] flex flex-col bg-background" dir="rtl">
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
        <MarkPhoto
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

// ── step 2: mark ──────────────────────────────────────────

interface View { s: number; tx: number; ty: number }

function MarkPhoto({ project, photo, marks, setMarks, here, onBack, onClose, onSave }: {
  project: Project; photo: Photo; marks: Mark[]; setMarks: React.Dispatch<React.SetStateAction<Mark[]>>;
  here: { at: LatLon; acc: number } | null; onBack: () => void; onClose: () => void; onSave: () => Promise<void>;
}) {
  const kinds = useMemo(() => kindsOf(project.type_code), [project.type_code]);
  const byId = useMemo(() => new Map(kinds.map((k) => [k.id, k])), [kinds]);
  const fns = useMemo(() => frameFns(photo.frame), [photo.frame]);
  const facts = useMemo(() => ({ attendance: project.expected_attendance, totalKwh: totalKwh(project.details ?? {}) }), [project]);

  const [tool, setTool] = useState<string | null>(kinds[0]?.id ?? null);
  const [drawing, setDrawing] = useState<string | null>(null); // id of the line / ring being drawn
  const [selected, setSelected] = useState<string | null>(null);
  const [showChecks, setShowChecks] = useState(true);
  const [saving, setSaving] = useState(false);

  const boxRef = useRef<HTMLDivElement>(null);
  const cvRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<View | null>(null);

  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  // Fit the photo once.
  useEffect(() => {
    if (view || size.w === 0) return;
    const s = Math.min(size.w / photo.canvas.width, size.h / photo.canvas.height);
    setView({ s, tx: (size.w - photo.canvas.width * s) / 2, ty: (size.h - photo.canvas.height * s) / 2 });
  }, [size, view, photo.canvas]);

  const herePx = useMemo(() => (here ? fns.fromWgs(here.at) : null), [here, fns]);
  const live: Check[] = useMemo(() => checks(project.type_code, marks, fns.toItm, facts), [project.type_code, marks, fns, facts]);

  // ── draw ──
  useEffect(() => {
    const cv = cvRef.current;
    if (!cv || !view) return;
    const dpr = window.devicePixelRatio || 1;
    cv.width = size.w * dpr;
    cv.height = size.h * dpr;
    const g = cv.getContext("2d")!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = "#18181b";
    g.fillRect(0, 0, size.w, size.h);
    g.imageSmoothingEnabled = view.s < 2;
    g.drawImage(photo.canvas, view.tx, view.ty, photo.canvas.width * view.s, photo.canvas.height * view.s);
    const sp = (p: Px) => ({ x: p.x * view.s + view.tx, y: p.y * view.s + view.ty });
    if (herePx) {
      const c = sp(herePx);
      g.beginPath(); g.arc(c.x, c.y, 8, 0, Math.PI * 2); g.fillStyle = "#3b82f6"; g.fill();
      g.lineWidth = 3; g.strokeStyle = "#fff"; g.stroke();
    }
    drawMarks(g, marks, byId, sp, { selected, drawing, scale: 1 });
  }, [view, size, photo.canvas, marks, byId, selected, drawing, herePx]);

  // ── touch: one finger taps or pans, two fingers zoom ──
  const ptrs = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ moved: boolean; start: { x: number; y: number }; view: View; dist?: number; mid?: { x: number; y: number }; vertex?: { mark: string; i: number } } | null>(null);

  const toPhoto = useCallback((x: number, y: number): Px => ({ x: (x - view!.tx) / view!.s, y: (y - view!.ty) / view!.s }), [view]);
  const local = (e: React.PointerEvent) => { const r = cvRef.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };

  function nearVertex(x: number, y: number): { mark: string; i: number } | null {
    if (!view || !selected) return null;
    const m = marks.find((mm) => mm.id === selected);
    if (!m) return null;
    let best: { mark: string; i: number } | null = null, bd = 22;
    m.px.forEach((p, i) => {
      const d = Math.hypot(p.x * view.s + view.tx - x, p.y * view.s + view.ty - y);
      if (d < bd) { bd = d; best = { mark: m.id, i }; }
    });
    return best;
  }

  function onDown(e: React.PointerEvent) {
    if (!view) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    const p = local(e);
    ptrs.current.set(e.pointerId, p);
    if (ptrs.current.size === 1) gesture.current = { moved: false, start: p, view, vertex: nearVertex(p.x, p.y) ?? undefined };
    else if (ptrs.current.size === 2) {
      const [a, b] = [...ptrs.current.values()];
      gesture.current = { moved: true, start: p, view, dist: Math.hypot(a.x - b.x, a.y - b.y), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
    }
  }

  function onMove(e: React.PointerEvent) {
    const gs = gesture.current;
    if (!gs || !ptrs.current.has(e.pointerId)) return;
    const p = local(e);
    ptrs.current.set(e.pointerId, p);
    if (ptrs.current.size >= 2 && gs.dist && gs.mid) {
      const [a, b] = [...ptrs.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const s = clampScale(gs.view.s * d / gs.dist);
      const k = s / gs.view.s;
      setView({ s, tx: mid.x - (gs.mid.x - gs.view.tx) * k, ty: mid.y - (gs.mid.y - gs.view.ty) * k });
      return;
    }
    const dx = p.x - gs.start.x, dy = p.y - gs.start.y;
    if (!gs.moved && Math.hypot(dx, dy) < 8) return;
    gs.moved = true;
    if (gs.vertex) {
      const q = toPhoto(p.x, p.y);
      const { mark, i } = gs.vertex;
      setMarks((ms) => ms.map((m) => (m.id === mark ? { ...m, px: m.px.map((pp, j) => (j === i ? q : pp)) } : m)));
    } else {
      setView({ ...gs.view, tx: gs.view.tx + dx, ty: gs.view.ty + dy });
    }
  }

  function onUp(e: React.PointerEvent) {
    const gs = gesture.current;
    ptrs.current.delete(e.pointerId);
    if (ptrs.current.size > 0) { if (gs) gs.moved = true; return; }
    gesture.current = null;
    if (!gs || gs.moved || !view) return;
    tap(gs.start.x, gs.start.y);
  }

  function onWheel(e: React.WheelEvent) {
    if (!view) return;
    const r = cvRef.current!.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    const s = clampScale(view.s * (e.deltaY < 0 ? 1.2 : 1 / 1.2));
    const k = s / view.s;
    setView({ s, tx: x - (x - view.tx) * k, ty: y - (y - view.ty) * k });
  }

  function clampScale(s: number) {
    const fit = Math.min(size.w / photo.canvas.width, size.h / photo.canvas.height);
    return Math.max(fit * 0.8, Math.min(s, 12));
  }

  function tap(x: number, y: number) {
    const q = toPhoto(x, y);
    if (q.x < 0 || q.y < 0 || q.x > photo.canvas.width || q.y > photo.canvas.height) return;
    const k = tool ? byId.get(tool) : null;
    if (!k) {
      // No tool: select the nearest mark.
      setSelected(hitMark(marks, x, y, view!) ?? null);
      return;
    }
    if (drawing) {
      setMarks((ms) => ms.map((m) => (m.id === drawing ? { ...m, px: [...m.px, q] } : m)));
      return;
    }
    if (k.single && marks.some((m) => m.kind === k.id)) {
      toast.message(`${k.label} כבר מסומן. בחרו אותו כדי לערוך או למחוק`);
      return;
    }
    const m: Mark = { id: uuid(), kind: k.id, px: [q] };
    setMarks((ms) => [...ms, m]);
    setSelected(m.id);
    if (k.shape !== "point") setDrawing(m.id);
  }

  function finishShape() {
    if (!drawing) return;
    const m = marks.find((mm) => mm.id === drawing);
    const k = m && byId.get(m.kind);
    if (m && k && m.px.length < minPoints(k.shape)) {
      toast.error(k.shape === "ring" ? "צריך לפחות 3 נקודות" : "צריך לפחות 2 נקודות");
      return;
    }
    setDrawing(null);
  }

  function undoPoint() {
    if (drawing) {
      const m = marks.find((mm) => mm.id === drawing);
      if (!m || m.px.length <= 1) { setMarks((ms) => ms.filter((mm) => mm.id !== drawing)); setDrawing(null); setSelected(null); return; }
      setMarks((ms) => ms.map((mm) => (mm.id === drawing ? { ...mm, px: mm.px.slice(0, -1) } : mm)));
      return;
    }
    const last = marks[marks.length - 1];
    if (last) { setMarks((ms) => ms.slice(0, -1)); if (selected === last.id) setSelected(null); }
  }

  const sel = marks.find((m) => m.id === selected) ?? null;
  const selKind = sel ? byId.get(sel.kind) : undefined;
  const selMeasure = sel ? measure(sel, selKind, fns.toItm) : {};
  const stops = live.filter((c) => c.level === "stop").length;

  async function save() {
    if (drawing) finishShape();
    if (marks.length === 0 && !window.confirm("אין סימונים. לשמור רק את התצלום?")) return;
    if (stops > 0 && !window.confirm(`יש ${stops} בעיות מול כללי החברה (באדום). לשמור בכל זאת? המשרד יראה אותן.`)) return;
    setSaving(true);
    try { await onSave(); } catch (err) { toast.error(errorText(err)); } finally { setSaving(false); }
  }

  return (
    <>
      <Bar title="סימון על התצלום" onClose={() => { if (marks.length === 0 || window.confirm("לצאת? הסימון נשמר בטלפון ואפשר להמשיך אחר כך")) onClose(); }}>
        <button onClick={onBack} className="min-h-11 px-2 text-sm font-bold text-primary">מקום אחר</button>
        <button onClick={save} disabled={saving} className="flex min-h-11 items-center gap-1 rounded-xl bg-primary px-3 text-sm font-bold text-primary-foreground disabled:opacity-50">
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckIcon className="h-4 w-4" />} שמירה
        </button>
      </Bar>

      <div ref={boxRef} className="relative min-h-0 flex-1 touch-none select-none">
        <canvas ref={cvRef} className="absolute inset-0 h-full w-full" style={{ touchAction: "none" }}
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onWheel={onWheel} />
        {/* live checks */}
        <div className="pointer-events-none absolute inset-x-2 top-2 flex flex-col items-start gap-1">
          <button className="pointer-events-auto rounded-full bg-black/70 px-3 py-1 text-xs font-bold text-white" onClick={() => setShowChecks(!showChecks)}>
            בדיקות {stops > 0 ? `· ${stops} באדום` : ""} {showChecks ? "▲" : "▼"}
          </button>
          {showChecks && live.length > 0 && (
            <ul className="pointer-events-auto max-h-[40vh] max-w-full space-y-0.5 overflow-y-auto rounded-xl bg-black/70 p-2 text-[12.5px] leading-snug text-white">
              {live.map((c, i) => (
                <li key={i} className={cn(c.level === "stop" && "font-bold text-rose-300", c.level === "warn" && "text-amber-200", c.level === "ok" && "text-emerald-300")}>
                  {c.level === "stop" ? "⛔ " : c.level === "warn" ? "⚠ " : c.level === "ok" ? "✓ " : "• "}{c.text}
                </li>
              ))}
            </ul>
          )}
        </div>
        <p className="pointer-events-none absolute bottom-1 left-2 rounded bg-black/50 px-1.5 text-[10px] text-white" dir="ltr">
          govmap · {photo.frame.mpp.toFixed(2)} m/px
        </p>
      </div>

      {/* the selected mark */}
      {sel && selKind && !drawing && (
        <MarkPanel mark={sel} kind={selKind} size={selMeasure}
          onText={(text) => setMarks((ms) => ms.map((m) => (m.id === sel.id ? { ...m, text } : m)))}
          onFlag={(key, on) => setMarks((ms) => ms.map((m) => (m.id === sel.id ? { ...m, flags: { ...m.flags, [key]: on } } : m)))}
          onDelete={() => { setMarks((ms) => ms.filter((m) => m.id !== sel.id)); setSelected(null); }}
          onClose={() => setSelected(null)} />
      )}

      {/* tools */}
      <div className="border-t border-border bg-card" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
        {drawing ? (
          <div className="flex items-center gap-2 p-2">
            <DrawHint kind={byId.get(marks.find((m) => m.id === drawing)?.kind ?? "")} points={marks.find((m) => m.id === drawing)?.px.length ?? 0} />
            <button onClick={undoPoint} className="grid h-11 w-11 place-items-center rounded-xl border border-border" aria-label="ביטול נקודה"><Undo2 className="h-4 w-4" /></button>
            <button onClick={finishShape} className="min-h-11 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground">סיום</button>
          </div>
        ) : (
          <>
          {!sel && <ToolHint kind={tool ? byId.get(tool) : undefined} marked={!!tool && marks.some((m) => m.kind === tool)} />}
          <div className="flex items-center gap-1.5 overflow-x-auto p-2">
            <button onClick={() => setTool(null)}
              className={cn("min-h-11 shrink-0 rounded-xl border px-3 text-[13px] font-bold", tool === null ? "border-primary bg-primary text-primary-foreground" : "border-border")}>
              בחירה
            </button>
            {kinds.map((k) => (
              <button key={k.id} onClick={() => { setTool(k.id); setSelected(null); }}
                className={cn("flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-[13px] font-bold", tool === k.id ? "border-primary bg-primary/10" : "border-border")}>
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: k.color }} />
                {k.label}{k.required && !marks.some((m) => m.kind === k.id) ? " *" : ""}
              </button>
            ))}
            <button onClick={undoPoint} disabled={marks.length === 0} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-border disabled:opacity-40" aria-label="ביטול אחרון">
              <Undo2 className="h-4 w-4" />
            </button>
          </div>
          </>
        )}
      </div>
    </>
  );
}

const fmtM = (v: number) => v.toLocaleString("he-IL", { maximumFractionDigits: 1 });

/**
 * The selected mark, in one slim line: what it is, its size, delete, close. A box only where there is something worth
 * typing (an exit's width, a hydrant's diameter, a room's use): nothing to type on a contour or a stage.
 */
export function MarkPanel({ mark, kind, size, onText, onFlag, onDelete, onClose }: {
  mark: Mark; kind: MarkKind; size: Measure;
  onText: (text: string) => void; onFlag: (key: string, on: boolean) => void; onDelete: () => void; onClose: () => void;
}) {
  // A text typed before a kind lost its box stays editable, so it can be cleared.
  const note = kind.note ?? (mark.text ? { label: "מלל" } : undefined);
  const sub = [
    size.area != null ? `${fmtM(size.area)} מ"ר` : size.length != null ? `${fmtM(size.length)} מ'` : null,
    kind.shape !== "point" ? "גוררים פינה כדי לתקן" : null,
  ].filter(Boolean).join(" · ");
  return (
    <div className="border-t border-border bg-card px-2 py-1.5" role="group" aria-label={kind.label}>
      <div className="flex items-center gap-1.5">
        <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: kind.color }} aria-hidden />
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate text-sm font-bold">{kind.label}</p>
          {sub && <p className="truncate text-[11.5px] text-muted-foreground">{sub}</p>}
        </div>
        {note && (
          <input value={mark.text ?? ""} aria-label={note.unit ? `${note.label} (${note.unit})` : note.label}
            placeholder={note.unit ? `${note.label} (${note.unit})` : note.label}
            inputMode={note.unit ? "decimal" : "text"} enterKeyHint="done"
            onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
            onChange={(e) => onText(e.target.value)}
            className={cn("h-10 min-w-0 shrink-0 rounded-xl border border-border bg-background px-2 text-[16px]", note.unit ? "w-[6.5rem]" : "w-36")} />
        )}
        <button className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-border text-destructive" aria-label="מחיקה" onClick={onDelete}>
          <Trash2 className="h-4 w-4" />
        </button>
        <button className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-border" aria-label="סגירה" onClick={onClose}>
          <X className="h-4 w-4" />
        </button>
      </div>
      {kind.flag && (
        <label className="mt-1 flex min-h-10 items-center gap-2 text-sm">
          <input type="checkbox" className="h-5 w-5" checked={!!mark.flags?.[kind.flag.key]}
            onChange={(e) => onFlag(kind.flag!.key, e.target.checked)} />
          {kind.flag.label}
        </label>
      )}
    </div>
  );
}

/** While drawing a line or an area: what it is, how to draw it, and how many points so far. */
export function DrawHint({ kind, points }: { kind: MarkKind | undefined; points: number }) {
  return (
    <div className="min-w-0 flex-1 leading-tight">
      <p className="truncate text-sm font-bold">{kind?.label} · {points === 1 ? "נקודה אחת" : `${points} נקודות`}</p>
      <p className="text-[12px] text-muted-foreground">{kind?.draw ? `${kind.draw}. ` : ""}כל נגיעה מוסיפה נקודה.</p>
    </div>
  );
}

/** Above the tools, before touching the photo: what a touch will do with the chosen tool. */
export function ToolHint({ kind, marked }: { kind: MarkKind | undefined; marked?: boolean }) {
  const text = !kind ? "נוגעים בסימון כדי לבחור, לתקן או למחוק אותו."
    : kind.single && marked ? `${kind.label} כבר מסומן. ב"בחירה" נוגעים בו כדי לתקן.`
    : kind.shape === "point" ? `${kind.label}: נוגעים בתצלום במקום.`
    : `${kind.label}: ${kind.draw ? `${kind.draw}. ` : ""}נגיעה בתצלום מתחילה.`;
  return <p className="px-3 pt-1.5 text-[12px] leading-snug text-muted-foreground">{text}</p>;
}

function hitMark(marks: Mark[], x: number, y: number, v: View): string | null {
  let best: string | null = null, bd = 24;
  for (const m of marks) for (const p of m.px) {
    const d = Math.hypot(p.x * v.s + v.tx - x, p.y * v.s + v.ty - y);
    if (d < bd) { bd = d; best = m.id; }
  }
  return best;
}

/** Marks on a 2D context; `sp` maps photo pixels to the target. `scale` grows lines and text for the saved image. */
function drawMarks(g: CanvasRenderingContext2D, marks: Mark[], byId: Map<string, MarkKind>, sp: (p: Px) => Px,
  o: { selected?: string | null; drawing?: string | null; scale: number; numbers?: Map<string, number> }) {
  const s = o.scale;
  for (const m of marks) {
    const k = byId.get(m.kind);
    if (!k || m.px.length === 0) continue;
    const pts = m.px.map(sp);
    const hi = m.id === o.selected || m.id === o.drawing;
    g.lineJoin = "round";
    if (k.shape !== "point" && pts.length > 1) {
      g.beginPath();
      pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
      if (k.shape === "ring" && m.id !== o.drawing && pts.length > 2) {
        g.closePath();
        g.fillStyle = k.color + "33";
        g.fill();
      }
      g.lineWidth = (hi ? 4 : 3) * s;
      g.strokeStyle = "#ffffff";
      g.stroke();
      g.lineWidth = (hi ? 2.5 : 1.8) * s;
      g.strokeStyle = k.color;
      g.stroke();
    }
    const r = (k.shape === "point" ? 8 : hi ? 5.5 : 3.5) * s;
    for (const p of pts) {
      g.beginPath();
      g.arc(p.x, p.y, r, 0, Math.PI * 2);
      g.fillStyle = k.color;
      g.fill();
      g.lineWidth = 2 * s;
      g.strokeStyle = "#fff";
      g.stroke();
    }
    const label = [o.numbers?.get(m.id), noteText(k, m.text)].filter(Boolean).join(" ");
    if (label) {
      const at = k.shape === "ring"
        ? { x: pts.reduce((a, p) => a + p.x, 0) / pts.length, y: pts.reduce((a, p) => a + p.y, 0) / pts.length }
        : { x: pts[0].x, y: pts[0].y - r - 4 * s };
      g.font = `bold ${13 * s}px Arial, sans-serif`;
      g.textAlign = "center";
      g.textBaseline = "bottom";
      g.direction = "rtl";
      g.lineWidth = 3.5 * s;
      g.strokeStyle = "#000";
      g.strokeText(label, at.x, at.y);
      g.fillStyle = "#fff";
      g.fillText(label, at.x, at.y);
    }
  }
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

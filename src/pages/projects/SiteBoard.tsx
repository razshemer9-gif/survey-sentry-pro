/**
 * The site map's board (owner, 19.12.2026: "like a game"): the aerial photo, and on it what the plan needs.
 *
 *   - A stage, a stand, a storage unit or a container is a real-size block. Picking it asks for its size in metres
 *     first (owner, 20.12.2026); then it lands on the photo, where it is only moved and turned. A tap on it offers
 *     its size again, or to remove it.
 *   - An exit, a hydrant, a gate is a pin: drag it to its place.
 *   - The contour and lines are traced with one finger (or tapped corner by corner); then "התאמה לתצלום" moves the
 *     sides onto the edges the photo shows, and the worker says whether that is right.
 *   - Two fingers move and zoom the photo; zoomed in, govmap's sharper tiles come in for what is on the screen.
 *   - A photo that opened a little off the place is dragged (owner, 20.12.2026): once the screen shows ground past
 *     its edge, the photo comes again round where the screen is, and every mark stays on its spot.
 *   - What the map still needs is a short list of missions at the top; the measurements and rules fold under "בדיקות".
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Check as CheckIcon, ChevronUp, Loader2, Maximize, Minus, Pencil, Plus, Sparkles, Trash2, Undo2, X } from "lucide-react";
import { toast } from "sonner";
import type { Project } from "@/lib/projects/api";
import { uuid } from "@/lib/projects/files";
import type { LatLon, Px } from "@/lib/projects/geo";
import { fetchTiles, frameFns, RADII, reachOf, sharpTiles, type Photo, type Tile } from "@/lib/projects/siteMap";
import {
  checks, kindsOf, measure, minPoints, missions, type Check, type Mark, type MarkKind, type Measure,
} from "@/lib/projects/siteMarks";
import {
  blockCorners, distToPath, edgeShift, movePts, pointInPoly, reframe, reframePx, rotateBlock, rotateHandle, type Block,
} from "@/lib/projects/siteEdit";
import { dropStraight, fitBox, fitShape, simplify } from "@/lib/projects/siteFit";
import { drawMarks } from "@/lib/projects/siteDraw";
import { totalKwh } from "@/lib/projects/storageForm";
import { cn } from "@/lib/utils";

interface View { s: number; tx: number; ty: number }
type Grab =
  | { t: "pan" }
  | { t: "trace"; id: string; from: number; last: { x: number; y: number }; pts: Px[] }
  | { t: "move"; id: string; last: Px; press?: boolean }
  | { t: "vertex"; id: string; i: number }
  | { t: "turn"; id: string };
interface Gesture { start: { x: number; y: number }; view: View; moved: boolean; grab: Grab; dist?: number; mid?: { x: number; y: number } }
interface Suggestion { id: string; px: Px[]; moved: number }
/** A block's size being asked: a new one of `kind` (dropped at `at`, or the middle of the screen), or the block `id`. */
interface Ask { kind: MarkKind; at: Px | null; id?: string }

const HIT = 22; // finger reach, screen pixels
const TURN_GAP = 34; // the turning handle's distance from a block, screen pixels
const complete = (m: Mark, k?: MarkKind) => !!k && m.px.length >= minPoints(k.shape);
const fmtM = (v: number) => v.toLocaleString("he-IL", { maximumFractionDigits: 1 });

export function SiteBoard({ project, photo, marks, setMarks, here, onBack, onClose, onSave, onRange, onShift, ranging = false }: {
  project: Project; photo: Photo; marks: Mark[]; setMarks: React.Dispatch<React.SetStateAction<Mark[]>>;
  here: { at: LatLon; acc: number } | null; onBack: () => void; onClose: () => void; onSave: () => Promise<void>;
  /** Another photo of the same place, this many metres round it; the marks stay where they are on the ground. */
  onRange?: (metres: number) => void;
  /** The photo was dragged past its edge: the same photo moved this many of its pixels, the marks with the ground. */
  onShift?: (d: Px) => void;
  /** That photo is on its way. */
  ranging?: boolean;
}) {
  const kinds = useMemo(() => kindsOf(project.type_code), [project.type_code]);
  const byId = useMemo(() => new Map(kinds.map((k) => [k.id, k])), [kinds]);
  const fns = useMemo(() => frameFns(photo.frame), [photo.frame]);
  const mpp = photo.frame.mpp;
  const facts = useMemo(() => ({ attendance: project.expected_attendance, totalKwh: totalKwh(project.details ?? {}) }), [project]);

  const [drawing, setDrawing] = useState<string | null>(null); // the contour / line being drawn
  const [selected, setSelected] = useState<string | null>(null);
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);
  const [showChecks, setShowChecks] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loupe, setLoupe] = useState<{ x: number; y: number } | null>(null);
  const [ghost, setGhost] = useState<{ k: MarkKind; x: number; y: number } | null>(null);
  const [asking, setAsking] = useState<Ask | null>(null);
  const [rangeOpen, setRangeOpen] = useState(false);
  const [tick, setTick] = useState(0); // a sharper tile arrived

  const boxRef = useRef<HTMLDivElement>(null);
  const cvRef = useRef<HTMLCanvasElement>(null);
  const loupeRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<View | null>(null);

  // ── undo: every finished change can be taken back ──
  const past = useRef<Mark[][]>([]);
  const remember = useCallback(() => {
    past.current.push(marks);
    if (past.current.length > 60) past.current.shift();
  }, [marks]);
  const change = (fn: (ms: Mark[]) => Mark[]) => { remember(); setMarks(fn); };
  const patch = (id: string, fn: (m: Mark) => Mark) => setMarks((ms) => ms.map((m) => (m.id === id ? fn(m) : m)));

  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  const fitView = useCallback((): View => {
    const s = Math.min(size.w / photo.canvas.width, size.h / photo.canvas.height);
    return { s, tx: (size.w - photo.canvas.width * s) / 2, ty: (size.h - photo.canvas.height * s) / 2 };
  }, [size, photo.canvas]);
  useEffect(() => { if (!view && size.w > 0) setView(fitView()); }, [size, view, fitView]);

  const herePx = useMemo(() => (here ? fns.fromWgs(here.at) : null), [here, fns]);
  const live: Check[] = useMemo(() => checks(project.type_code, marks, fns.toItm, facts), [project.type_code, marks, fns, facts]);
  const todo = useMemo(() => missions(project.type_code, marks, facts), [project.type_code, marks, facts]);

  // ── sharper tiles for what is on the screen when zoomed in ──
  const tiles = useRef(new Map<string, Tile | "loading">());
  useEffect(() => {
    if (!view || size.w === 0) return;
    const t = setTimeout(() => {
      const want = sharpTiles(photo.frame, view, size);
      if (!want) return;
      const list = want.filter(([z, x, y]) => !tiles.current.has(`${z}/${x}/${y}`));
      if (list.length === 0) return;
      list.forEach(([z, x, y]) => tiles.current.set(`${z}/${x}/${y}`, "loading"));
      fetchTiles(list)
        .then((got) => { got.forEach((g) => tiles.current.set(`${g.z}/${g.x}/${g.y}`, g)); setTick((n) => n + 1); })
        .catch(() => list.forEach(([z, x, y]) => tiles.current.delete(`${z}/${x}/${y}`)));
    }, 250);
    return () => clearTimeout(t);
  }, [view, size, photo.frame]);

  // Another photo of the place came in (moved, or of another reach). The marks came over already; here the rest
  // follows: the undo steps, a block whose size is being asked, and the view. A moved photo keeps the screen on the
  // same ground; another reach shows its whole photo. The sharper tiles stay: they are govmap's own squares, and
  // only those sharper than the new photo are drawn.
  const shownFrame = useRef(photo.frame);
  useLayoutEffect(() => {
    const from = shownFrame.current, to = photo.frame;
    if (from === to) return;
    shownFrame.current = to;
    past.current = past.current.map((ms) => reframe(ms, from, to));
    setSuggestion(null);
    setAsking((a) => (a?.at ? { ...a, at: reframePx(a.at, from, to) } : a));
    if (to.z !== from.z || Math.abs(to.width - from.width) > 2 || Math.abs(to.height - from.height) > 2) setView(null);
    else setView((v) => v && { ...v, tx: v.tx + (to.x0 - from.x0) * v.s, ty: v.ty + (to.y0 - from.y0) * v.s });
  }, [photo.frame]);

  /** The photo (and any sharper tiles) as seen through `v`, on a context of `w`×`h`. */
  const paintPhoto = useCallback((g: CanvasRenderingContext2D, v: View, w: number, h: number) => {
    g.fillStyle = "#18181b";
    g.fillRect(0, 0, w, h);
    g.imageSmoothingEnabled = v.s < 2;
    g.drawImage(photo.canvas, v.tx, v.ty, photo.canvas.width * v.s, photo.canvas.height * v.s);
    const sharp = [...tiles.current.values()].filter((t): t is Tile => t !== "loading" && !!t.img && t.z > photo.frame.z).sort((a, b) => a.z - b.z);
    if (sharp.length === 0) return;
    g.imageSmoothingEnabled = true;
    g.save();
    g.beginPath();
    g.rect(v.tx, v.ty, photo.canvas.width * v.s, photo.canvas.height * v.s);
    g.clip();
    for (const t of sharp) {
      const k = 2 ** (t.z - photo.frame.z);
      const x = (t.x * 256 / k - photo.frame.x0) * v.s + v.tx, y = (t.y * 256 / k - photo.frame.y0) * v.s + v.ty, d = 256 / k * v.s;
      if (x > w || y > h || x + d < 0 || y + d < 0) continue;
      g.drawImage(t.img!, x, y, d, d);
    }
    g.restore();
  }, [photo]);

  // ── draw ──
  useEffect(() => {
    const cv = cvRef.current;
    if (!cv || !view) return;
    const dpr = window.devicePixelRatio || 1;
    cv.width = size.w * dpr;
    cv.height = size.h * dpr;
    const g = cv.getContext("2d")!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    paintPhoto(g, view, size.w, size.h);
    const sp = (p: Px) => ({ x: p.x * view.s + view.tx, y: p.y * view.s + view.ty });
    if (herePx) {
      const c = sp(herePx);
      g.beginPath(); g.arc(c.x, c.y, 8, 0, Math.PI * 2); g.fillStyle = "#3b82f6"; g.fill();
      g.lineWidth = 3; g.strokeStyle = "#fff"; g.stroke();
    }
    drawMarks(g, marks, byId, sp, { selected, drawing, scale: 1 });
    const sel = marks.find((m) => m.id === selected);
    if (sel && !suggestion) drawHandles(g, sel, byId.get(sel.kind), sp, view.s, mpp);
    if (suggestion) drawSuggestion(g, suggestion.px.map(sp), byId.get(marks.find((m) => m.id === suggestion.id)?.kind ?? "")?.shape !== "line");

    // The loupe: what is under the finger, three times nearer, with a cross on the exact spot.
    const lc = loupeRef.current;
    if (lc && loupe) {
      const D = 120;
      lc.width = D * dpr; lc.height = D * dpr;
      const lg = lc.getContext("2d")!;
      lg.setTransform(dpr, 0, 0, dpr, 0, 0);
      const q = { x: (loupe.x - view.tx) / view.s, y: (loupe.y - view.ty) / view.s };
      const s = Math.min(view.s * 3, 24);
      const lv = { s, tx: D / 2 - q.x * s, ty: D / 2 - q.y * s };
      paintPhoto(lg, lv, D, D);
      drawMarks(lg, marks, byId, (p) => ({ x: p.x * s + lv.tx, y: p.y * s + lv.ty }), { selected, drawing, scale: 1 });
      lg.strokeStyle = "#fff"; lg.lineWidth = 1.5;
      lg.beginPath(); lg.moveTo(D / 2 - 10, D / 2); lg.lineTo(D / 2 + 10, D / 2); lg.moveTo(D / 2, D / 2 - 10); lg.lineTo(D / 2, D / 2 + 10); lg.stroke();
    }
  }, [view, size, marks, byId, selected, drawing, herePx, suggestion, loupe, tick, paintPhoto, mpp]);

  // ── where things are ──
  const toPhoto = useCallback((x: number, y: number): Px => ({ x: (x - view!.tx) / view!.s, y: (y - view!.ty) / view!.s }), [view]);
  const toScreen = useCallback((p: Px) => ({ x: p.x * view!.s + view!.tx, y: p.y * view!.s + view!.ty }), [view]);
  const local = (e: { clientX: number; clientY: number }) => { const r = cvRef.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const inPhoto = (q: Px) => q.x >= 0 && q.y >= 0 && q.x <= photo.canvas.width && q.y <= photo.canvas.height;
  const clampIn = (q: Px): Px => ({ x: Math.max(0, Math.min(photo.canvas.width, q.x)), y: Math.max(0, Math.min(photo.canvas.height, q.y)) });

  /** The mark under the finger: a pin first, then the smallest area that holds the spot, then a line. */
  function hitAt(x: number, y: number): string | null {
    let best: { id: string; rank: number } | null = null;
    const p = toPhoto(x, y);
    for (const m of marks) {
      const k = byId.get(m.kind);
      if (!k || !complete(m, k) || m.id === drawing) continue;
      const pts = m.px.map(toScreen);
      let rank = Infinity;
      if (k.shape === "point") { const d = Math.hypot(pts[0].x - x, pts[0].y - y); if (d < HIT) rank = d; }
      else if (k.shape === "ring" && pointInPoly(p, m.px)) rank = 1000 + Math.abs(area(m.px)) * view!.s * view!.s;
      else if (distToPath({ x, y }, pts, k.shape === "ring") < 14) rank = 500;
      if (rank < (best?.rank ?? Infinity)) best = { id: m.id, rank };
    }
    return best?.id ?? null;
  }

  /** A handle of the selected mark under the finger. */
  function handleAt(x: number, y: number): Grab | null {
    const m = marks.find((mm) => mm.id === selected);
    const k = m && byId.get(m.kind);
    if (!m || !k || !view) return null;
    const near = (p: Px) => { const s = toScreen(p); return Math.hypot(s.x - x, s.y - y) < HIT; };
    // A block's size was typed: on the photo it only moves and turns.
    if (m.block) return near(rotateHandle(m.block, mpp, TURN_GAP / view.s)) ? { t: "turn", id: m.id } : null;
    if (k.shape === "point") return near(m.px[0]) ? { t: "move", id: m.id, last: m.px[0] } : null;
    const i = m.px.findIndex(near);
    return i >= 0 ? { t: "vertex", id: m.id, i } : null;
  }

  // ── adding ──
  function screenCentre(): Px { return clampIn(toPhoto(size.w / 2, size.h / 2)); }

  function addAt(k: MarkKind, at: Px) {
    const id = uuid();
    change((ms) => [...ms, { id, kind: k.id, px: [at] }]);
    setSelected(id);
  }

  /** The size was typed: a new block lands (where it was dropped, or the middle of the screen), or an old one changes. */
  function sized(w: number, l: number, text: string) {
    const ask = asking;
    if (!ask) return;
    setAsking(null);
    const note = text.trim() ? { text: text.trim() } : {};
    if (ask.id) {
      change((ms) => ms.map((m) => {
        if (m.id !== ask.id || !m.block) return m;
        const b: Block = { ...m.block, w, l };
        return { ...m, text: note.text, block: b, px: blockCorners(b, mpp) };
      }));
      return;
    }
    const id = uuid();
    const b: Block = { c: ask.at ?? screenCentre(), w, l, a: 0 };
    change((ms) => [...ms, { id, kind: ask.kind.id, px: blockCorners(b, mpp), block: b, ...note }]);
    setSelected(id);
  }

  /** A tap on a piece in the row: a block asks its size, a pin drops in the middle, a contour or a line starts drawing. */
  function pick(k: MarkKind) {
    setSuggestion(null);
    setRangeOpen(false);
    if (drawing) finishDrawing();
    const existing = marks.find((m) => m.kind === k.id && complete(m, k));
    if (k.single && existing) { setSelected(existing.id); toast.message(`${k.label} כבר מסומן: אפשר לגרור את הפינות שלו`); return; }
    if (k.block) { setSelected(null); setAsking({ kind: k, at: null }); return; }
    setAsking(null);
    if (k.shape === "point") { addAt(k, screenCentre()); return; }
    const id = uuid();
    change((ms) => [...ms, { id, kind: k.id, px: [] }]);
    setDrawing(id);
    setSelected(null);
  }

  function finishDrawing() {
    if (!drawing) return;
    const m = marks.find((mm) => mm.id === drawing);
    const k = m && byId.get(m.kind);
    if (!m || !k) { setDrawing(null); return; }
    if (m.px.length < minPoints(k.shape)) {
      // Nothing usable drawn: it goes, quietly.
      setMarks((ms) => ms.filter((mm) => mm.id !== drawing));
      setDrawing(null);
      return;
    }
    setDrawing(null);
    setSelected(m.id);
  }

  function undo() {
    setSuggestion(null);
    if (drawing) {
      const m = marks.find((mm) => mm.id === drawing);
      if (m && m.px.length > 0) { patch(drawing, (mm) => ({ ...mm, px: mm.px.slice(0, -1) })); return; }
    }
    const prev = past.current.pop();
    if (!prev) return;
    setMarks(prev);
    if (drawing && !prev.some((m) => m.id === drawing)) setDrawing(null);
    if (selected && !prev.some((m) => m.id === selected)) setSelected(null);
  }

  // ── auto-fit ──
  function fit(m: Mark) {
    const k = byId.get(m.kind);
    if (!k || k.shape === "point" || m.block) return;
    const search = Math.max(8, Math.min(40, 6 / mpp)); // up to 6 m from where it was drawn
    const box = fitBox(m.px, search, photo.canvas.width, photo.canvas.height);
    const img = photo.canvas.getContext("2d")!.getImageData(box.x0, box.y0, box.width, box.height);
    const r = fitShape({ ...box, data: img.data }, m.px, { closed: k.shape === "ring", search });
    if (r.snapped === 0) { toast.message("לא מצאתי בתצלום קו ברור ליד הסימון. אפשר לתקן בגרירת הפינות"); return; }
    if (r.maxMove * mpp < 0.2) { toast.success("הסימון כבר יושב על הקווים שבתצלום"); return; }
    // Two sides that landed on one edge become one side (a corner left in a straight line goes).
    const tol = Math.max(0.4 / mpp, 1);
    const px = k.shape === "ring" ? dropStraight(r.px, tol) : simplify(r.px, tol, false);
    setSuggestion({ id: m.id, px, moved: r.maxMove * mpp });
  }
  function acceptFit() {
    const s = suggestion;
    if (!s) return;
    change((ms) => ms.map((m) => (m.id === s.id ? { ...m, px: s.px } : m)));
    setSuggestion(null);
    toast.success("הותאם לתצלום");
  }

  // ── touch: one finger drags (or pans), two fingers move and zoom ──
  const ptrs = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<Gesture | null>(null);
  const lastTap = useRef<{ t: number; x: number; y: number } | null>(null);

  function onDown(e: React.PointerEvent) {
    if (!view) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    const p = local(e);
    ptrs.current.set(e.pointerId, p);
    if (ptrs.current.size === 2) {
      // A second finger: the photo moves. A trace the first finger had only begun is dropped; a longer one is kept.
      const gs = gesture.current;
      if (gs?.grab.t === "trace" && gs.moved) {
        const { id, from, pts } = gs.grab;
        if (pts.length < 8) patch(id, (m) => ({ ...m, px: m.px.slice(0, from) }));
        else endTrace(id, from, pts, false);
      }
      setLoupe(null);
      const [a, b] = [...ptrs.current.values()];
      gesture.current = { start: p, view, moved: true, grab: { t: "pan" }, dist: Math.hypot(a.x - b.x, a.y - b.y), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
      return;
    }
    // While a suggestion or a size is being answered, a finger only moves the photo.
    if (ptrs.current.size > 2 || suggestion || asking) { gesture.current = { start: p, view, moved: true, grab: { t: "pan" } }; return; }
    let grab: Grab = { t: "pan" };
    if (drawing) {
      const m = marks.find((mm) => mm.id === drawing);
      grab = { t: "trace", id: drawing, from: m?.px.length ?? 0, last: p, pts: [] };
    } else {
      const h = selected ? handleAt(p.x, p.y) : null;
      const hit = h ? null : hitAt(p.x, p.y);
      const hm = hit ? marks.find((mm) => mm.id === hit) : undefined;
      // A pin or a block moves at the first touch. A contour or a line is big, and a finger on it usually means
      // "move the photo": it moves only once it is selected.
      const grabbable = !!hm && (!!hm.block || byId.get(hm.kind)?.shape === "point" || hit === selected);
      if (h) grab = h;
      else if (hit && grabbable) grab = { t: "move", id: hit, last: toPhoto(p.x, p.y), press: hit !== selected };
    }
    gesture.current = { start: p, view, moved: false, grab };
  }

  function onMove(e: React.PointerEvent) {
    const gs = gesture.current;
    if (!gs || !ptrs.current.has(e.pointerId) || !view) return;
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
    if (!gs.moved && Math.hypot(dx, dy) < 6) return;
    const first = !gs.moved;
    gs.moved = true;
    const g = gs.grab;
    const q = clampIn(toPhoto(p.x, p.y));
    if (g.t === "pan") { setView({ ...gs.view, tx: gs.view.tx + dx, ty: gs.view.ty + dy }); return; }
    if (first) remember();
    if (g.t === "trace") {
      if (first) { const q0 = clampIn(toPhoto(gs.start.x, gs.start.y)); g.pts.push(q0); patch(g.id, (m) => ({ ...m, px: [...m.px, q0] })); }
      if (Math.hypot(p.x - g.last.x, p.y - g.last.y) >= 4) { g.last = p; g.pts.push(q); patch(g.id, (m) => ({ ...m, px: [...m.px, q] })); }
      setLoupe(p);
      return;
    }
    if (g.t === "move") {
      if (first && g.press) setSelected(g.id);
      const ddx = q.x - g.last.x, ddy = q.y - g.last.y;
      g.last = q;
      patch(g.id, (m) => ({ ...m, px: movePts(m.px, ddx, ddy), ...(m.block ? { block: { ...m.block, c: { x: m.block.c.x + ddx, y: m.block.c.y + ddy } } } : {}) }));
      if (byId.get(marks.find((m) => m.id === g.id)?.kind ?? "")?.shape === "point") setLoupe(p);
      return;
    }
    if (g.t === "vertex") { patch(g.id, (m) => ({ ...m, px: m.px.map((pp, j) => (j === g.i ? q : pp)) })); setLoupe(p); return; }
    if (g.t === "turn") patch(g.id, (m) => { if (!m.block) return m; const b = rotateBlock(m.block, q); return { ...m, block: b, px: blockCorners(b, mpp) }; });
  }

  function onUp(e: React.PointerEvent) {
    const gs = gesture.current;
    ptrs.current.delete(e.pointerId);
    if (ptrs.current.size > 0) { if (gs) gs.moved = true; return; }
    gesture.current = null;
    setLoupe(null);
    if (!gs || !view) return;
    if (gs.moved) {
      if (gs.grab.t === "trace") endTrace(gs.grab.id, gs.grab.from, gs.grab.pts, true);
      else if (gs.grab.t === "pan" && onShift && !ranging) {
        // Dragged past the edge: the photo comes again round what the screen shows.
        const d = edgeShift(view, size, photo.canvas);
        if (d && (d.x !== 0 || d.y !== 0)) onShift(d);
      }
      return;
    }
    tap(gs.start.x, gs.start.y);
  }

  /**
   * A finger's trace becomes a few corners (the points tapped before it stay); a contour closes itself. A whole
   * trace (`done`) ends the drawing once the shape has its corners, and the mark is selected, "fit to photo" at hand.
   */
  function endTrace(id: string, from: number, raw: Px[], done: boolean) {
    const m = marks.find((mm) => mm.id === id);
    const k = m && byId.get(m.kind);
    if (!m || !k || !view || raw.length === 0) return;
    // A finger wobbles: what it drew becomes the few corners it meant (a side within ~12 screen px, or 1.5 m, is
    // straight). "Fit to photo" then puts each side on the edge.
    const tol = Math.max(12 / view.s, 1.5 / mpp);
    let pts = simplify(raw, tol, false);
    const ends = pts.length > 3 && Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) < tol * 4;
    if (k.shape === "ring" && ends) pts = pts.slice(0, -1);
    let px = [...m.px.slice(0, from), ...pts];
    if (k.shape === "ring" && px.length > 3) px = dropStraight(px, tol);
    patch(id, (mm) => ({ ...mm, px }));
    if (done && px.length >= minPoints(k.shape)) { setDrawing(null); setSelected(id); }
  }

  function tap(x: number, y: number) {
    const q = toPhoto(x, y);
    const now = Date.now();
    const dbl = lastTap.current && now - lastTap.current.t < 320 && Math.hypot(lastTap.current.x - x, lastTap.current.y - y) < 30;
    lastTap.current = { t: now, x, y };
    if (drawing) {
      if (!inPhoto(q)) return;
      change((ms) => ms.map((m) => (m.id === drawing ? { ...m, px: [...m.px, q] } : m)));
      return;
    }
    if (dbl) { zoomAt(x, y, 2); lastTap.current = null; return; }
    setRangeOpen(false);
    setSelected(hitAt(x, y));
  }

  function clampScale(s: number) {
    const fit = Math.min(size.w / photo.canvas.width, size.h / photo.canvas.height);
    return Math.max(fit * 0.8, Math.min(s, 24));
  }
  function zoomAt(x: number, y: number, f: number) {
    if (!view) return;
    const s = clampScale(view.s * f);
    const k = s / view.s;
    setView({ s, tx: x - (x - view.tx) * k, ty: y - (y - view.ty) * k });
  }
  function onWheel(e: React.WheelEvent) { const p = local(e); zoomAt(p.x, p.y, e.deltaY < 0 ? 1.2 : 1 / 1.2); }

  // ── drag a piece from the row onto the photo ──
  const drag = useRef<{ k: MarkKind; x0: number; y0: number; on: boolean } | null>(null);
  const swallowClick = useRef(false);
  useEffect(() => {
    function move(e: PointerEvent) {
      const d = drag.current;
      if (!d) return;
      if (!d.on && d.y0 - e.clientY > 14 && Math.abs(e.clientY - d.y0) > Math.abs(e.clientX - d.x0)) d.on = true;
      if (d.on) setGhost({ k: d.k, x: e.clientX, y: e.clientY });
    }
    function up(e: PointerEvent) {
      const d = drag.current;
      drag.current = null;
      if (!d?.on) return;
      swallowClick.current = true;
      setTimeout(() => { swallowClick.current = false; }, 400);
      setGhost(null);
      const r = cvRef.current?.getBoundingClientRect();
      if (!r || !view || e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
      const q = toPhoto(e.clientX - r.left, e.clientY - r.top);
      if (!inPhoto(q)) return;
      setSuggestion(null);
      if (drawing) finishDrawing();
      if (d.k.block) { setSelected(null); setAsking({ kind: d.k, at: q }); } else addAt(d.k, q);
    }
    function cancel() { drag.current = null; setGhost(null); }
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    return () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", cancel); };
  });

  const sel = marks.find((m) => m.id === selected) ?? null;
  const selKind = sel ? byId.get(sel.kind) : undefined;
  const selMeasure = sel ? measure(sel, selKind, fns.toItm) : {};
  const stops = live.filter((c) => c.level === "stop").length;
  const warns = live.filter((c) => c.level === "warn").length;
  const drawingMark = drawing ? marks.find((m) => m.id === drawing) : undefined;
  const reach = reachOf(photo.frame);

  async function save() {
    if (drawing) finishDrawing();
    if (marks.length === 0 && !window.confirm("אין סימונים. לשמור רק את התצלום?")) return;
    if (stops > 0 && !window.confirm(`יש ${stops} בעיות מול כללי החברה (באדום). לשמור בכל זאת? המשרד יראה אותן.`)) return;
    setSaving(true);
    try { await onSave(); } catch (err) { toast.error(err instanceof Error ? err.message : String(err)); } finally { setSaving(false); }
  }

  return (
    <>
      <div className="flex min-h-14 items-center gap-2 border-b border-border px-3" style={{ paddingTop: "env(safe-area-inset-top)" }}>
        <button onClick={() => { if (marks.length === 0 || window.confirm("לצאת? הסימון נשמר בטלפון ואפשר להמשיך אחר כך")) onClose(); }}
          className="grid h-11 w-11 place-items-center rounded-xl" aria-label="סגירה"><X className="h-5 w-5" /></button>
        <h2 className="flex-1 truncate text-[17px] font-bold">סימון על התצלום</h2>
        <button onClick={onBack} className="min-h-11 px-2 text-sm font-bold text-primary">מקום אחר</button>
        <button onClick={save} disabled={saving} className="flex min-h-11 items-center gap-1 rounded-xl bg-primary px-3 text-sm font-bold text-primary-foreground disabled:opacity-50">
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckIcon className="h-4 w-4" />} שמירה
        </button>
      </div>

      <div ref={boxRef} className="relative min-h-0 flex-1 touch-none select-none">
        <canvas ref={cvRef} className="absolute inset-0 h-full w-full" style={{ touchAction: "none" }}
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onWheel={onWheel} />

        {/* A block's size, asked before it lands. At the top: the keypad covers the bottom of the screen. */}
        {asking && (
          <div className="absolute inset-x-2 top-2 z-10">
            <SizeAsk key={asking.id ?? `new-${asking.kind.id}`} kind={asking.kind}
              block={asking.id ? marks.find((m) => m.id === asking.id)?.block : undefined}
              text={asking.id ? marks.find((m) => m.id === asking.id)?.text : undefined}
              onOk={sized} onCancel={() => setAsking(null)} />
          </div>
        )}

        {/* missions: what the map still needs */}
        <div className={cn("pointer-events-none absolute inset-x-2 top-2 flex flex-col items-start gap-1.5", asking && "hidden")}>
          <div className="pointer-events-auto flex max-w-full flex-wrap gap-1.5" role="group" aria-label="משימות">
            {todo.map((t) => {
              const done = t.have >= t.need;
              return (
                <button key={t.kind} onClick={() => { const k = byId.get(t.kind); if (k) pick(k); }}
                  className={cn("flex min-h-9 items-center gap-1 rounded-full px-3 text-[13px] font-bold shadow",
                    done ? "bg-emerald-600 text-white" : "bg-black/75 text-white")}>
                  {done ? <CheckIcon className="h-3.5 w-3.5" /> : <span className="h-2.5 w-2.5 rounded-full" style={{ background: byId.get(t.kind)?.color }} />}
                  {t.label}{t.need > 1 ? ` ${Math.min(t.have, t.need)}/${t.need}` : ""}
                </button>
              );
            })}
            <button onClick={() => setShowChecks(!showChecks)} aria-expanded={showChecks}
              className={cn("min-h-9 rounded-full px-3 text-[13px] font-bold shadow", stops > 0 ? "bg-red-600 text-white" : "bg-white/90 text-foreground")}>
              בדיקות{stops > 0 ? ` · ${stops} באדום` : warns > 0 ? ` · ${warns}` : ""} {showChecks ? "▲" : "▼"}
            </button>
          </div>
          {showChecks && live.length > 0 && (
            <ul className="pointer-events-auto max-h-[40vh] max-w-full space-y-0.5 overflow-y-auto rounded-xl bg-black/75 p-2 text-[12.5px] leading-snug text-white">
              {live.map((c, i) => (
                <li key={i} className={cn(c.level === "stop" && "font-bold text-red-300", c.level === "warn" && "text-amber-200", c.level === "ok" && "text-emerald-300")}>
                  {c.level === "stop" ? "⛔ " : c.level === "warn" ? "⚠ " : c.level === "ok" ? "✓ " : "• "}{c.text}
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* zoom */}
        <div className="absolute bottom-3 left-3 flex flex-col gap-1.5">
          <button onClick={() => zoomAt(size.w / 2, size.h / 2, 1.6)} className="grid h-11 w-11 place-items-center rounded-xl bg-white/90 shadow" aria-label="התקרבות"><Plus className="h-5 w-5" /></button>
          <button onClick={() => zoomAt(size.w / 2, size.h / 2, 1 / 1.6)} className="grid h-11 w-11 place-items-center rounded-xl bg-white/90 shadow" aria-label="התרחקות"><Minus className="h-5 w-5" /></button>
          <button onClick={() => setView(fitView())} className="grid h-11 w-11 place-items-center rounded-xl bg-white/90 shadow" aria-label="כל התצלום"><Maximize className="h-4 w-4" /></button>
        </div>

        <canvas ref={loupeRef} aria-hidden
          className={cn("pointer-events-none absolute top-14 h-[120px] w-[120px] rounded-full border-4 border-white shadow-xl", loupe ? "block" : "hidden",
            loupe && loupe.x < size.w / 2 ? "right-3" : "left-3")} />

        {/* how far round the place the photo reaches: changed here, the marks stay on their spots */}
        {onRange && (
          <div className="absolute bottom-7 right-3 flex flex-col items-end gap-1.5">
            {rangeOpen && (
              <div className="flex flex-col gap-1 rounded-2xl bg-white/95 p-1.5 shadow-xl" role="group" aria-label="כמה שטח מסביב">
                {RADII.map((r) => (
                  <button key={r.r} aria-pressed={r.r === reach}
                    onClick={() => { setRangeOpen(false); if (r.r !== reach) onRange(r.r); }}
                    className={cn("min-h-10 rounded-xl px-4 text-sm font-bold", r.r === reach ? "bg-primary text-primary-foreground" : "text-foreground active:bg-muted")}>
                    {r.label}
                  </button>
                ))}
              </div>
            )}
            <button onClick={() => setRangeOpen(!rangeOpen)} aria-expanded={rangeOpen}
              className="flex min-h-11 items-center gap-1 rounded-xl bg-white/90 px-3 text-[13px] font-bold shadow">
              {reach} מ' מסביב <ChevronUp className={cn("h-4 w-4 transition-transform", rangeOpen && "rotate-180")} />
            </button>
          </div>
        )}

        <p className="pointer-events-none absolute bottom-1 right-2 rounded bg-black/50 px-1.5 text-[10px] text-white" dir="ltr">
          govmap · {mpp.toFixed(2)} m/px{view && view.s >= 1.4 && photo.frame.z < 20 ? " · חד" : ""}
        </p>

        {ranging && (
          <div className="absolute inset-0 z-20 grid place-items-center bg-black/55 text-white" role="status">
            <div className="flex items-center gap-2 text-sm font-bold"><Loader2 className="h-5 w-5 animate-spin" /> מביא תצלום…</div>
          </div>
        )}
      </div>

      {/* the bottom: a suggestion to accept, the selected mark, the drawing in progress, or the pieces */}
      <div className="border-t border-border bg-card" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
        {suggestion ? (
          <FitBar moved={suggestion.moved} onYes={acceptFit} onNo={() => setSuggestion(null)} />
        ) : drawing ? (
          <div className="flex items-center gap-2 p-2">
            <DrawHint kind={drawingMark ? byId.get(drawingMark.kind) : undefined} points={drawingMark?.px.length ?? 0} />
            <button onClick={undo} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-border" aria-label="ביטול נקודה"><Undo2 className="h-4 w-4" /></button>
            <button onClick={finishDrawing} className="min-h-11 shrink-0 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground">סיום</button>
          </div>
        ) : sel && selKind ? (
          <MarkPanel mark={sel} kind={selKind} size={selMeasure}
            onText={(text) => patch(sel.id, (m) => ({ ...m, text }))}
            onFlag={(key, on) => change((ms) => ms.map((m) => (m.id === sel.id ? { ...m, flags: { ...m.flags, [key]: on } } : m)))}
            onDelete={() => { change((ms) => ms.filter((m) => m.id !== sel.id)); setSelected(null); setAsking(null); }}
            onClose={() => { setSelected(null); setAsking(null); }}
            onFit={selKind.shape !== "point" && !sel.block ? () => fit(sel) : undefined}
            onEdit={sel.block ? () => setAsking({ kind: selKind, at: null, id: sel.id }) : undefined}
          />
        ) : (
          <>
            <div className="flex items-center gap-1.5 overflow-x-auto p-2" style={{ touchAction: "pan-x" }} role="group" aria-label="פריטים">
              {kinds.map((k) => (
                <button key={k.id}
                  onPointerDown={(e) => { if (k.shape === "point" || k.block) drag.current = { k, x0: e.clientX, y0: e.clientY, on: false }; }}
                  onClick={() => { if (swallowClick.current) { swallowClick.current = false; return; } pick(k); }}
                  className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-border bg-background px-3 text-[13px] font-bold active:scale-95">
                  <span className={cn("h-2.5 w-2.5", k.shape === "point" ? "rounded-full" : k.block ? "rounded-[2px]" : "rounded-full ring-2 ring-offset-1")}
                    style={{ background: k.color, ...(k.shape !== "point" && !k.block ? { background: "transparent", boxShadow: `inset 0 0 0 2px ${k.color}` } : {}) }} />
                  {k.label}
                </button>
              ))}
              <button onClick={undo} disabled={past.current.length === 0} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-border disabled:opacity-40" aria-label="ביטול אחרון">
                <Undo2 className="h-4 w-4" />
              </button>
            </div>
          </>
        )}
      </div>

      {ghost && (
        <div className="pointer-events-none fixed z-[90] flex -translate-x-1/2 -translate-y-[130%] items-center gap-1.5 rounded-xl bg-white px-3 py-2 text-[13px] font-bold shadow-xl"
          style={{ left: ghost.x, top: ghost.y }}>
          <span className="h-3 w-3 rounded-full" style={{ background: ghost.k.color }} />{ghost.k.label}
        </div>
      )}
    </>
  );
}

function area(px: Px[]): number {
  let s = 0;
  for (let i = 0, j = px.length - 1; i < px.length; j = i++) s += (px[j].x + px[i].x) * (px[j].y - px[i].y);
  return s / 2;
}

/** After "fit to photo": the suggestion is drawn dashed; the worker keeps it or not. */
export function FitBar({ moved, onYes, onNo }: { moved: number; onYes: () => void; onNo: () => void }) {
  return (
    <div className="flex items-center gap-2 p-2" role="group" aria-label="התאמה לתצלום">
      <div className="min-w-0 flex-1 leading-tight">
        <p className="text-sm font-bold">ככה זה נראה נכון?</p>
        <p className="text-[12px] text-muted-foreground">זז עד {fmtM(moved)} מ'</p>
      </div>
      <button onClick={onNo} className="min-h-11 shrink-0 rounded-xl border border-border px-3 text-sm font-bold">לא</button>
      <button onClick={onYes} className="flex min-h-11 shrink-0 items-center gap-1 rounded-xl bg-emerald-600 px-4 text-sm font-bold text-white">
        <CheckIcon className="h-4 w-4" /> טוב
      </button>
    </div>
  );
}

const metres = (t: string) => { const v = Number(t.trim().replace(",", ".")); return t.trim() !== "" && v > 0 && v < 1000 ? v : null; };

/**
 * A block's size, asked before it lands on the photo (owner, 20.12.2026), and again when the worker wants to change
 * it. The boxes start empty: the size is the worker's number, never one made up here. A kind with something worth
 * typing (what a stand is) asks it here too, so the block's own bar stays one line.
 */
export function SizeAsk({ kind, block, text, onOk, onCancel }: {
  kind: MarkKind; block?: { w: number; l: number }; text?: string;
  onOk: (w: number, l: number, text: string) => void; onCancel: () => void;
}) {
  const [w, setW] = useState(block ? String(block.w) : "");
  const [l, setL] = useState(block ? String(block.l) : "");
  const [note, setNote] = useState(text ?? "");
  const lRef = useRef<HTMLInputElement>(null);
  const wv = metres(w), lv = metres(l);
  const ok = () => { if (wv != null && lv != null) onOk(wv, lv, note); };
  const box = "h-11 w-[4.75rem] shrink-0 rounded-xl border border-border bg-background px-2 text-center text-[16px]";
  return (
    // Solid, not glass: it sits on the photo.
    <form className="space-y-2 rounded-2xl p-2.5 shadow-xl ring-1 ring-border" style={{ background: "hsl(var(--background))" }}
      role="group" aria-label={`מידות: ${kind.label}`} onSubmit={(e) => { e.preventDefault(); ok(); }}>
      <div className="flex items-center gap-2">
        <span className="h-3 w-3 shrink-0 rounded-[3px]" style={{ background: kind.color }} aria-hidden />
        <p className="min-w-0 flex-1 truncate text-sm font-bold">{kind.label}: מידות במטרים</p>
        <button type="button" onClick={onCancel} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-border" aria-label="ביטול">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <input value={w} onChange={(e) => setW(e.target.value)} autoFocus aria-label="רוחב (מ')" placeholder="רוחב" inputMode="decimal" enterKeyHint="next"
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); lRef.current?.focus(); } }} className={box} />
        <span className="text-sm text-muted-foreground" aria-hidden>×</span>
        <input ref={lRef} value={l} onChange={(e) => setL(e.target.value)} aria-label="אורך (מ')" placeholder="אורך" inputMode="decimal" enterKeyHint="done" className={box} />
        {kind.note && (
          <input value={note} onChange={(e) => setNote(e.target.value)} aria-label={kind.note.label} placeholder={kind.note.label} enterKeyHint="done"
            className="h-11 min-w-0 flex-1 rounded-xl border border-border bg-background px-2 text-[16px]" />
        )}
        <button type="submit" disabled={wv == null || lv == null}
          className="ms-auto flex min-h-11 shrink-0 items-center gap-1 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground disabled:opacity-40">
          <CheckIcon className="h-4 w-4" /> {block ? "עדכון" : "הוספה"}
        </button>
      </div>
    </form>
  );
}

/**
 * The selected mark, slim: what it is and its size, then what can be done with it. A block: its size again
 * ("עריכה"), or out. An area or a line: "fit to photo". A box only where there is something worth typing (an exit's
 * width, a use). No line that explains a button: each says what it does.
 */
export function MarkPanel({ mark, kind, size, onText, onFlag, onDelete, onClose, onFit, onEdit }: {
  mark: Mark; kind: MarkKind; size: Measure;
  onText: (text: string) => void; onFlag: (key: string, on: boolean) => void; onDelete: () => void; onClose: () => void;
  onFit?: () => void; onEdit?: () => void;
}) {
  // A block's text is typed with its size. Elsewhere: a text typed before a kind lost its box stays editable.
  const note = mark.block ? undefined : kind.note ?? (mark.text ? { label: "מלל" } : undefined);
  const sub = mark.block ? [`${fmtM(mark.block.w)} × ${fmtM(mark.block.l)} מ'`, mark.text?.trim()].filter(Boolean).join(" · ")
    : size.area != null ? `${fmtM(size.area)} מ"ר` : size.length != null ? `${fmtM(size.length)} מ'` : null;
  const noteBox = note && (
    <input value={mark.text ?? ""} aria-label={note.unit ? `${note.label} (${note.unit})` : note.label}
      placeholder={note.unit ? `${note.label} (${note.unit})` : note.label}
      inputMode={note.unit ? "decimal" : "text"} enterKeyHint="done"
      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
      onChange={(e) => onText(e.target.value)}
      className={cn("h-10 min-w-0 rounded-xl border border-border bg-background px-2 text-[16px]",
        kind.shape === "point" ? (note.unit ? "w-[6.5rem] shrink-0" : "w-36 shrink-0") : "flex-1")} />
  );
  return (
    <div className="space-y-1.5 px-2 py-1.5" role="group" aria-label={kind.label}>
      <div className="flex items-center gap-1.5">
        <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: kind.color }} aria-hidden />
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate text-sm font-bold">{kind.label}</p>
          {sub && <p className="truncate text-[11.5px] text-muted-foreground">{sub}</p>}
        </div>
        {kind.shape === "point" && noteBox}
        {onFit && (
          <button onClick={onFit} className="flex h-10 shrink-0 items-center gap-1 rounded-xl bg-violet-600 px-3 text-[13px] font-bold text-white shadow">
            <Sparkles className="h-4 w-4" /> התאמה לתצלום
          </button>
        )}
        {onEdit && (
          <button onClick={onEdit} className="flex h-10 shrink-0 items-center gap-1 rounded-xl border border-border px-3 text-[13px] font-bold">
            <Pencil className="h-4 w-4" /> עריכה
          </button>
        )}
        <button className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-border text-destructive" aria-label="מחיקה" onClick={onDelete}>
          <Trash2 className="h-4 w-4" />
        </button>
        <button className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-border" aria-label="סגירה" onClick={onClose}>
          <X className="h-4 w-4" />
        </button>
      </div>
      {kind.shape !== "point" && noteBox}
      {kind.flag && (
        <label className="flex min-h-10 items-center gap-2 text-sm">
          <input type="checkbox" className="h-5 w-5" checked={!!mark.flags?.[kind.flag.key]}
            onChange={(e) => onFlag(kind.flag!.key, e.target.checked)} />
          {kind.flag.label}
        </label>
      )}
    </div>
  );
}

/** While drawing a contour or a line: what it is, how many corners so far, and what to go round. */
export function DrawHint({ kind, points }: { kind: MarkKind | undefined; points: number }) {
  return (
    <div className="min-w-0 flex-1 leading-tight">
      <p className="truncate text-sm font-bold">{kind?.label}{points > 0 ? ` · ${points === 1 ? "נקודה אחת" : `${points} נקודות`}` : ""}</p>
      {kind?.draw && <p className="truncate text-[12px] text-muted-foreground">{kind.draw}</p>}
    </div>
  );
}

/** The selected mark's handles: a pin's halo, an area's corners, a block's turning handle and its size. */
function drawHandles(g: CanvasRenderingContext2D, m: Mark, k: MarkKind | undefined, sp: (p: Px) => Px, s: number, mpp: number) {
  if (!k) return;
  const knob = (p: Px, r: number) => {
    g.beginPath(); g.arc(p.x, p.y, r, 0, Math.PI * 2);
    g.fillStyle = "#fff"; g.fill();
    g.lineWidth = 2.5; g.strokeStyle = k.color; g.stroke();
  };
  if (k.shape === "point") {
    const p = sp(m.px[0]);
    g.beginPath(); g.arc(p.x, p.y, 15, 0, Math.PI * 2);
    g.lineWidth = 3; g.strokeStyle = "#fff"; g.stroke();
    return;
  }
  if (m.block) {
    const top = sp({ x: (m.px[0].x + m.px[1].x) / 2, y: (m.px[0].y + m.px[1].y) / 2 });
    const h = sp(rotateHandle(m.block, mpp, TURN_GAP / s));
    g.beginPath(); g.moveTo(top.x, top.y); g.lineTo(h.x, h.y); g.lineWidth = 2; g.strokeStyle = "#fff"; g.stroke();
    knob(h, 11);
    g.fillStyle = k.color; g.font = "bold 15px Arial, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText("↻", h.x, h.y + 1);
    // The size, under the block.
    const b0 = sp({ x: (m.px[2].x + m.px[3].x) / 2, y: (m.px[2].y + m.px[3].y) / 2 });
    const c = sp(m.block.c);
    const dx = b0.x - c.x, dy = b0.y - c.y, d = Math.hypot(dx, dy) || 1;
    const at = { x: b0.x + dx / d * 16, y: b0.y + dy / d * 16 };
    const label = `${fmtM(m.block.w)} × ${fmtM(m.block.l)} מ'`;
    g.font = "bold 13px Arial, sans-serif"; g.direction = "rtl";
    g.lineWidth = 3.5; g.strokeStyle = "#000"; g.strokeText(label, at.x, at.y);
    g.fillStyle = "#fff"; g.fillText(label, at.x, at.y);
    return;
  }
  m.px.forEach((p) => knob(sp(p), 7.5));
}

function drawSuggestion(g: CanvasRenderingContext2D, pts: Px[], closed: boolean) {
  g.save();
  g.setLineDash([8, 6]);
  g.beginPath();
  pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
  if (closed) g.closePath();
  g.lineWidth = 5; g.strokeStyle = "#000"; g.stroke();
  g.lineWidth = 3; g.strokeStyle = "#22d3ee"; g.stroke();
  g.restore();
  for (const p of pts) { g.beginPath(); g.arc(p.x, p.y, 5, 0, Math.PI * 2); g.fillStyle = "#22d3ee"; g.fill(); g.lineWidth = 2; g.strokeStyle = "#000"; g.stroke(); }
}

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Check, Circle, Crop, Download, Loader2, Maximize2, Minus, MoveUpLeft, Pencil, RotateCcw, RotateCw, Shapes, Square, Trash2, Type, Undo2, X,
} from "lucide-react";
import { toast } from "sonner";
import { cropToRect, loadImage, rotateImageDataUrl } from "@/lib/image";
import { isMobileDevice } from "@/lib/pdf";
import {
  Box, drawMark, hitMark, isLight, isNegligible, Mark, MARK_COLORS, MARK_FONT, MARK_WIDTHS, markBounds, markUnit, moveMark,
  onText, renderMarked, scaleMark, SHAPE_LABELS, ShapeKind, stretchesFreely, TEXT_SIZES, textBox,
} from "@/lib/photo-markup";
import { cn } from "@/lib/utils";

type Tool = "pen" | "shape" | "text" | "crop" | null;

const TEXT_PLACEHOLDER = "הקלד טקסט";
type Snapshot = { base: string; marks: Mark[] };
/** A crop rectangle, as fractions of the photograph: 0..1 on each axis. */
type Rect = { x: number; y: number; w: number; h: number };
type Corner = "nw" | "ne" | "sw" | "se";
type Pt = { x: number; y: number };

type Gesture =
  | { type: "draw" }
  | { type: "move"; index: number; last: Pt; start: Pt; moved: boolean; wasSelected: boolean }
  | { type: "corner"; index: number; start: Mark; anchor: Pt; corner: Pt; pushed: boolean }
  | { type: "end"; index: number; start: Mark; which: 1 | 2; pushed: boolean }
  | { type: "pinch"; index: number; start: Mark; center: Pt; dist: number; mid: Pt; turn: number; pushed: boolean }
  /** A text grows or shrinks about its centre, whichever corner is pulled. */
  | { type: "grow"; index: number; start: Mark; dist: number; pushed: boolean }
  | { type: "rotate"; index: number; start: Mark; turn: number; pushed: boolean }
  | { type: "crop"; mode: "move" | Corner; start: Rect; sx: number; sy: number };

const FULL: Rect = { x: 0, y: 0, w: 1, h: 1 };

/** Turned to within 4° of level or upright, it settles there. */
function snapAngle(a: number): number {
  const q = Math.PI / 2;
  const r = Math.round(a / q) * q;
  return Math.abs(a - r) < (4 * Math.PI) / 180 ? (r === 0 ? 0 : r) : a;
}
const MIN_CROP = 0.08;
const BLUE = "#1D7AE8";

const SHAPE_ICONS: Record<ShapeKind, typeof Circle> = {
  arrow: MoveUpLeft,
  ellipse: Circle,
  rect: Square,
  line: Minus,
};

/**
 * A photograph, opened to be marked up before it goes into the report.
 *
 * The layout is the phone's own photo editor: cancel and done along the top,
 * the tools along the bottom, each with its name under it, and between them
 * whatever the tool in hand needs — colours, sizes, which shape — or a line
 * saying what to do next. Anything drawn stays a separate mark until "סיום":
 * tap it to move it, resize it, recolour it or throw it away.
 */
export function PhotoEditor({
  src, onDone, onCancel, large, allowLarge, mode = "edit",
}: {
  src: string;
  onDone: (dataUrl: string, large: boolean) => void;
  onCancel: () => void;
  /** Whether it prints enlarged now. */
  large?: boolean;
  /** Offered only where the report can print a photo larger. */
  allowLarge?: boolean;
  /** "capture": the photo was just taken, and closing leaves it out. */
  mode?: "edit" | "capture";
}) {
  const [base, setBase] = useState(src);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [history, setHistory] = useState<Snapshot[]>([]);
  const [tool, setTool] = useState<Tool>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [color, setColor] = useState<string>(MARK_COLORS[0]);
  const [weight, setWeight] = useState(1);
  const [shape, setShape] = useState<ShapeKind>("arrow");
  const [draft, setDraft] = useState<Mark | null>(null);
  /**
   * The text being typed: a mark like any other, already on the photo, its
   * words typed straight onto it — moved, resized and recoloured while the
   * keyboard is up. `hist` is the length of the history once typing began,
   * so a text opened and left as it was leaves no step to undo.
   */
  const [typing, setTyping] = useState<{ index: number; isNew: boolean; before: Mark | null; hist: number } | null>(null);
  /** How far the photo is raised so the text being typed clears the keyboard. */
  const [lift, setLift] = useState(0);
  const [isLarge, setIsLarge] = useState(!!large);
  const [crop, setCrop] = useState<{ start: Snapshot; rect: Rect; changed: boolean } | null>(null);
  const [confirmExit, setConfirmExit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<{ w: number; h: number } | null>(null);

  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const draftRef = useRef<Mark | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const pointers = useRef(new Map<number, Pt>());
  const typingRef = useRef<HTMLTextAreaElement>(null);
  const typingDrag = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadImage(base).then((i) => { if (!cancelled) setImg(i); }).catch(() => toast.error("לא הצלחתי לפתוח את התמונה"));
    return () => { cancelled = true; };
  }, [base]);

  // The editor takes the whole screen; the page behind it should not scroll.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, []);

  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => setStage((prev) =>
      prev && prev.w === el.clientWidth && prev.h === el.clientHeight ? prev : { w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const unit = img ? markUnit(img.naturalWidth, img.naturalHeight) : 1;
  const fit = img && stage && stage.w > 0 && stage.h > 0
    ? (() => {
        const pad = 6;
        const scale = Math.min((stage.w - pad * 2) / img.naturalWidth, (stage.h - pad * 2) / img.naturalHeight);
        return { scale, w: img.naturalWidth * scale, h: img.naturalHeight * scale };
      })()
    : null;

  useLayoutEffect(() => {
    const c = canvasRef.current;
    if (!c || !img || !fit) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(fit.w * dpr);
    c.height = Math.round(fit.h * dpr);
    const ctx = c.getContext("2d")!;
    ctx.setTransform(dpr * fit.scale, 0, 0, dpr * fit.scale, 0, 0);
    ctx.drawImage(img, 0, 0);
    marks.forEach((m, i) => { if (typing?.index !== i) drawMark(ctx, m); });
    if (draft) drawMark(ctx, draft);
  }, [img, fit?.w, fit?.h, marks, draft, typing?.index]); // eslint-disable-line react-hooks/exhaustive-deps

  // On a phone the keyboard slides over the lower half of the screen. While a
  // text is typed, raise the photo just enough that the text stays in sight.
  useLayoutEffect(() => {
    if (!typing) { setLift(0); return; }
    const vv = window.visualViewport;
    const update = () => {
      const el = typingRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const top = vv ? vv.offsetTop : 0;
      const bottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
      setLift((cur) => {
        const naturalTop = r.top + cur, naturalBottom = r.bottom + cur;
        const need = Math.max(0, naturalBottom - (bottom - 16));
        return Math.round(Math.max(0, Math.min(need, naturalTop - top - 72)));
      });
    };
    update();
    vv?.addEventListener("resize", update);
    vv?.addEventListener("scroll", update);
    return () => {
      vv?.removeEventListener("resize", update);
      vv?.removeEventListener("scroll", update);
    };
  }, [typing, marks]);

  const changed = marks.length > 0 || base !== src || isLarge !== !!large;
  const sel = selected !== null && selected < marks.length ? marks[selected] : null;

  function measureCtx(): CanvasRenderingContext2D {
    return canvasRef.current!.getContext("2d")!;
  }

  function pushHistory() {
    setHistory((h) => [...h, { base, marks }]);
  }

  function undo() {
    const last = history[history.length - 1];
    if (!last) return;
    setTyping(null);
    setHistory((h) => h.slice(0, -1));
    setBase(last.base);
    // A text that was still empty when the step was taken is no mark at all.
    setMarks(last.marks.filter((m) => m.kind !== "text" || m.text.trim()));
    setSelected(null);
  }

  function replaceMark(index: number, m: Mark) {
    setMarks((ms) => ms.map((x, i) => (i === index ? m : x)));
  }

  function deleteSelected() {
    if (selected === null) return;
    pushHistory();
    setMarks((ms) => ms.filter((_, i) => i !== selected));
    setSelected(null);
  }

  // ── Style: for the next mark, or for the one selected ────────────────────

  function weightOf(m: Mark): number {
    const target = m.kind === "text" ? m.size / unit : m.width / unit;
    const scale: readonly number[] = m.kind === "text" ? TEXT_SIZES : MARK_WIDTHS;
    let best = 0;
    scale.forEach((v, i) => { if (Math.abs(v - target) < Math.abs(scale[best] - target)) best = i; });
    return best;
  }

  function pickColor(c: string) {
    setColor(c);
    if (sel && selected !== null && sel.color !== c) {
      pushHistory();
      replaceMark(selected, { ...sel, color: c });
    }
  }

  function pickWeight(w: number) {
    setWeight(w);
    if (sel && selected !== null && weightOf(sel) !== w) {
      pushHistory();
      replaceMark(selected, sel.kind === "text" ? { ...sel, size: TEXT_SIZES[w] * unit } : { ...sel, width: MARK_WIDTHS[w] * unit });
    }
  }

  // ── Touch ─────────────────────────────────────────────────────────────────

  function toImage(clientX: number, clientY: number): Pt {
    const r = surfaceRef.current!.getBoundingClientRect();
    return { x: (clientX - r.left) / fit!.scale, y: (clientY - r.top) / fit!.scale };
  }

  function select(index: number) {
    setSelected(index);
    const m = marks[index];
    if (m) { setColor(m.color); setWeight(weightOf(m)); }
  }

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (!fit || !img || tool === "crop") return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = toImage(e.clientX, e.clientY);

    // A second finger: pinch the selected mark to resize it.
    if (pointers.current.size === 2) {
      if (draftRef.current) { draftRef.current = null; setDraft(null); }
      if (sel && selected !== null) {
        const [a, b] = [...pointers.current.values()].map((q) => toImage(q.x, q.y));
        const box = markBounds(measureCtx(), sel);
        gesture.current = {
          type: "pinch", index: selected, start: sel, pushed: false,
          center: { x: box.x + box.w / 2, y: box.y + box.h / 2 },
          dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
          mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
          turn: Math.atan2(b.y - a.y, b.x - a.x),
        };
      } else {
        gesture.current = null;
      }
      return;
    }
    if (pointers.current.size > 2) return;

    // A handle of the selected mark.
    const handle = (e.target as HTMLElement).closest<HTMLElement>("[data-handle]")?.dataset.handle;
    if (handle && sel && selected !== null) {
      // Resizing the text being typed keeps the keyboard up.
      if (typing) e.preventDefault();
      if (sel.kind === "text") {
        gesture.current = handle === "rotate"
          ? { type: "rotate", index: selected, start: sel, turn: Math.atan2(p.y - sel.y, p.x - sel.x), pushed: false }
          : { type: "grow", index: selected, start: sel, dist: Math.max(1, Math.hypot(p.x - sel.x, p.y - sel.y)), pushed: false };
      } else if (handle === "end1" || handle === "end2") {
        gesture.current = { type: "end", index: selected, start: sel, which: handle === "end1" ? 1 : 2, pushed: false };
      } else {
        const box = markBounds(measureCtx(), sel);
        const corner = cornerPoint(box, handle as Corner);
        const anchor = cornerPoint(box, opposite(handle as Corner));
        gesture.current = { type: "corner", index: selected, start: sel, anchor, corner, pushed: false };
      }
      return;
    }

    // A tap anywhere but on the text being typed finishes it.
    if (typing) {
      endTyping();
      setSelected(null);
      gesture.current = null;
      return;
    }

    const width = MARK_WIDTHS[weight] * unit;
    if (tool === "pen") {
      setSelected(null);
      draftRef.current = { kind: "pen", color, width, points: [p.x, p.y] };
      setDraft(draftRef.current);
      gesture.current = { type: "draw" };
      return;
    }

    // Pick up a mark — the selected one first, then whatever is on top.
    const tol = 14 / fit.scale;
    const ctx = measureCtx();
    let hit = -1;
    if (sel && selected !== null && sel.kind === "text") {
      if (onText(ctx, sel, p.x, p.y, tol)) hit = selected;
    } else if (sel && selected !== null) {
      const b = markBounds(ctx, sel);
      if (p.x >= b.x - tol && p.x <= b.x + b.w + tol && p.y >= b.y - tol && p.y <= b.y + b.h + tol) hit = selected;
    }
    if (hit < 0) hit = hitMark(ctx, marks, p.x, p.y, tol);
    if (hit >= 0) {
      const wasSelected = hit === selected;
      if (!wasSelected) select(hit);
      // Reaching for a mark that is already there means adjusting it, not
      // drawing another: the shape tool is put down.
      if (tool === "shape") setTool(null);
      gesture.current = { type: "move", index: hit, last: p, start: p, moved: false, wasSelected };
      return;
    }

    setSelected(null);
    if (tool === "shape") {
      draftRef.current = { kind: shape, color, width, x1: p.x, y1: p.y, x2: p.x, y2: p.y };
      setDraft(draftRef.current);
      gesture.current = { type: "draw" };
    }
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!fit || !pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = toImage(e.clientX, e.clientY);
    const g = gesture.current;
    if (!g) return;

    if (g.type === "draw") {
      const d = draftRef.current;
      if (!d) return;
      draftRef.current = d.kind === "pen"
        ? { ...d, points: [...d.points, p.x, p.y] }
        : d.kind === "text" ? d : { ...d, x2: p.x, y2: p.y };
      setDraft(draftRef.current);
      return;
    }
    if (g.type === "move") {
      if (!g.moved && Math.hypot(p.x - g.start.x, p.y - g.start.y) < 4 / fit.scale) return;
      if (!g.moved) { pushHistory(); g.moved = true; }
      const dx = p.x - g.last.x, dy = p.y - g.last.y;
      g.last = p;
      setMarks((ms) => ms.map((m, i) => (i === g.index ? moveMark(m, dx, dy) : m)));
      return;
    }
    if (g.type === "corner") {
      if (!g.pushed) { pushHistory(); g.pushed = true; }
      const cx = g.corner.x - g.anchor.x, cy = g.corner.y - g.anchor.y;
      let sx: number, sy: number;
      if (stretchesFreely(g.start)) {
        sx = Math.max(0.08, cx ? (p.x - g.anchor.x) / cx : 1);
        sy = Math.max(0.08, cy ? (p.y - g.anchor.y) / cy : 1);
      } else {
        const len2 = cx * cx + cy * cy || 1;
        sx = sy = Math.max(0.1, ((p.x - g.anchor.x) * cx + (p.y - g.anchor.y) * cy) / len2);
      }
      replaceMark(g.index, scaleMark(g.start, sx, sy, g.anchor.x, g.anchor.y));
      return;
    }
    if (g.type === "grow") {
      if (!g.pushed) { pushHistory(); g.pushed = true; }
      const s = g.start;
      if (s.kind !== "text") return;
      const k = Math.max(0.15, Math.hypot(p.x - s.x, p.y - s.y) / g.dist);
      replaceMark(g.index, { ...s, size: Math.max(4, s.size * k) });
      return;
    }
    if (g.type === "rotate") {
      if (!g.pushed) { pushHistory(); g.pushed = true; }
      const s = g.start;
      if (s.kind !== "text") return;
      const turn = Math.atan2(p.y - s.y, p.x - s.x) - g.turn;
      replaceMark(g.index, { ...s, angle: snapAngle((s.angle ?? 0) + turn) });
      return;
    }
    if (g.type === "end") {
      if (!g.pushed) { pushHistory(); g.pushed = true; }
      const s = g.start;
      if (s.kind === "line" || s.kind === "arrow") {
        replaceMark(g.index, g.which === 1 ? { ...s, x1: p.x, y1: p.y } : { ...s, x2: p.x, y2: p.y });
      }
      return;
    }
    if (g.type === "pinch" && pointers.current.size === 2) {
      if (!g.pushed) { pushHistory(); g.pushed = true; }
      const [a, b] = [...pointers.current.values()].map((q) => toImage(q.x, q.y));
      const s = Math.max(0.1, Math.hypot(a.x - b.x, a.y - b.y) / g.dist);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      let next = moveMark(scaleMark(g.start, s, s, g.center.x, g.center.y), mid.x - g.mid.x, mid.y - g.mid.y);
      // Two fingers turning turn a text with them.
      if (next.kind === "text") {
        next = { ...next, angle: snapAngle((next.angle ?? 0) + Math.atan2(b.y - a.y, b.x - a.x) - g.turn) };
      }
      replaceMark(g.index, next);
    }
  }

  function onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (g?.type === "pinch") {
      // Lifting one finger of two ends the pinch; nothing else starts.
      if (pointers.current.size === 0) gesture.current = null;
      return;
    }
    gesture.current = null;
    if (typing && (g?.type === "grow" || g?.type === "rotate")) typingRef.current?.focus({ preventScroll: true });

    const d = draftRef.current;
    if (g?.type === "draw" && d) {
      draftRef.current = null;
      setDraft(null);
      if (!isNegligible(d, unit)) {
        pushHistory();
        setMarks((ms) => [...ms, d]);
        // A shape is usually placed roughly, then put right: leave it
        // picked up, with its handles showing — and put the tool down, as
        // "טקסט" does, so the next tap adjusts it instead of starting
        // another. "צורות" again draws the next one, same shape as last.
        if (d.kind !== "pen") {
          setSelected(marks.length);
          setTool(null);
        }
      }
      return;
    }
    // The first tap on a text picks it up, to move or resize it; a second
    // tap on it opens it to change the words.
    if (g?.type === "move" && !g.moved && g.wasSelected) startTyping(g.index);
  }

  /** "טקסט": a new text, on the photo at once, with the keyboard up. */
  function newText() {
    if (!img) return;
    const m: Mark = {
      kind: "text", color, size: TEXT_SIZES[1] * unit,
      // In the upper part of the photo, clear of the keyboard; it can be
      // dragged to its place while it is typed, or afterwards.
      x: img.naturalWidth / 2, y: img.naturalHeight * 0.35, text: "",
    };
    pushHistory();
    setMarks((ms) => [...ms, m]);
    setSelected(marks.length);
    setTyping({ index: marks.length, isNew: true, before: null, hist: history.length + 1 });
  }

  function startTyping(index: number) {
    const m = marks[index];
    if (m?.kind !== "text") return;
    pushHistory();
    setSelected(index);
    setColor(m.color);
    setTyping({ index, isNew: false, before: m, hist: history.length + 1 });
  }

  function typeText(value: string) {
    if (!typing) return;
    setMarks((ms) => ms.map((m, i) => (i === typing.index && m.kind === "text" ? { ...m, text: value } : m)));
  }

  /** The keyboard goes away; the text stays picked up, to be adjusted. */
  function endTyping() {
    const t = typing;
    if (!t) return;
    setTyping(null);
    const m = marks[t.index];
    if (m?.kind !== "text") return;
    const text = m.text.replace(/\s+$/, "");
    const untouched = history.length === t.hist;
    if (!text.trim()) {
      // Nothing typed, or every word taken out: no text on the photo.
      setMarks((ms) => ms.filter((_, i) => i !== t.index));
      setSelected(null);
      if (t.isNew && untouched) setHistory((h) => h.slice(0, -1));
      return;
    }
    const done = { ...m, text };
    if (text !== m.text) replaceMark(t.index, done);
    if (untouched && t.before && JSON.stringify(t.before) === JSON.stringify(done)) setHistory((h) => h.slice(0, -1));
  }

  function onTypingDown(e: React.PointerEvent<HTMLTextAreaElement>) {
    // The surface underneath must not take this touch: it places the caret,
    // or — once it travels — drags the text.
    e.stopPropagation();
    typingDrag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
  }

  function onTypingMove(e: React.PointerEvent<HTMLTextAreaElement>) {
    const d = typingDrag.current;
    if (!d || d.id !== e.pointerId || !fit || !typing) return;
    if (!d.moved) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 8) return;
      d.moved = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    const dx = (e.clientX - d.x) / fit.scale, dy = (e.clientY - d.y) / fit.scale;
    d.x = e.clientX; d.y = e.clientY;
    setMarks((ms) => ms.map((m, i) => (i === typing.index ? moveMark(m, dx, dy) : m)));
  }

  function onTypingUp(e: React.PointerEvent<HTMLTextAreaElement>) {
    // A drag is no selection of words: the caret goes back to the end.
    if (typingDrag.current?.moved) {
      const n = e.currentTarget.value.length;
      e.currentTarget.setSelectionRange(n, n);
    }
    typingDrag.current = null;
  }

  function chooseTool(next: Exclude<Tool, null>) {
    endTyping();
    if (next === "crop") { startCrop(); return; }
    setSelected(null);
    if (next === "text") {
      // One text, typed in place; the tool is not left in hand.
      setTool(null);
      newText();
      return;
    }
    setTool((t) => (t === next ? null : next));
  }

  // ── Crop and rotate ───────────────────────────────────────────────────────
  // The marks are drawn into the photo first, so that cropping and turning
  // take them along; until "אישור" nothing is final, and "ביטול" puts the
  // photo and its marks back exactly as they were.

  function startCrop() {
    if (!img) return;
    const start = { base, marks };
    if (marks.length) {
      setBase(renderMarked(img, marks));
      setMarks([]);
    }
    setSelected(null);
    setTool("crop");
    setCrop({ start, rect: FULL, changed: false });
  }

  function cancelCrop() {
    if (!crop) return;
    setBase(crop.start.base);
    setMarks(crop.start.marks);
    setCrop(null);
    setTool(null);
  }

  async function applyCrop() {
    if (!crop || !img) return;
    const r = crop.rect;
    const cut = r.x > 0.001 || r.y > 0.001 || r.w < 0.999 || r.h < 0.999;
    if (!cut && !crop.changed) { cancelCrop(); return; }
    setBusy(true);
    try {
      const next = cut
        ? await cropToRect(base, { x: r.x * img.naturalWidth, y: r.y * img.naturalHeight, w: r.w * img.naturalWidth, h: r.h * img.naturalHeight })
        : base;
      setHistory((h) => [...h, crop.start]);
      setBase(next);
      setCrop(null);
      setTool(null);
    } finally {
      setBusy(false);
    }
  }

  async function rotate() {
    if (!crop) return;
    setBusy(true);
    try {
      setBase(await rotateImageDataUrl(base, -90));
      setCrop({ ...crop, rect: FULL, changed: true });
    } finally {
      setBusy(false);
    }
  }

  function onCropDown(m: "move" | Corner) {
    return (e: React.PointerEvent) => {
      if (!crop) return;
      e.stopPropagation();
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      gesture.current = { type: "crop", mode: m, start: crop.rect, sx: e.clientX, sy: e.clientY };
    };
  }

  function onCropMove(e: React.PointerEvent) {
    const g = gesture.current;
    if (g?.type !== "crop" || !fit || !crop) return;
    const dx = (e.clientX - g.sx) / fit.w;
    const dy = (e.clientY - g.sy) / fit.h;
    const s = g.start;
    let { x, y, w, h } = s;
    if (g.mode === "move") {
      x = clamp(s.x + dx, 0, 1 - s.w);
      y = clamp(s.y + dy, 0, 1 - s.h);
    } else {
      const right = s.x + s.w, bottom = s.y + s.h;
      if (g.mode === "nw" || g.mode === "sw") { x = clamp(s.x + dx, 0, right - MIN_CROP); w = right - x; }
      else { w = clamp(s.w + dx, MIN_CROP, 1 - s.x); }
      if (g.mode === "nw" || g.mode === "ne") { y = clamp(s.y + dy, 0, bottom - MIN_CROP); h = bottom - y; }
      else { h = clamp(s.h + dy, MIN_CROP, 1 - s.y); }
    }
    setCrop({ ...crop, rect: { x, y, w, h } });
  }

  function onCropUp() {
    gesture.current = null;
  }

  // ── Leaving ───────────────────────────────────────────────────────────────

  function current(): string {
    return img && marks.length ? renderMarked(img, marks) : base;
  }

  function finish() {
    if (crop || !img) return;
    onDone(current(), isLarge);
  }

  function close() {
    if (typing) { endTyping(); return; }
    if (crop) { cancelCrop(); return; }
    if (changed) setConfirmExit(true);
    else onCancel();
  }

  /**
   * A copy on the phone. The share sheet is how a web page reaches the
   * photo library on an iPhone — "שמור תמונה" is the first thing on it; a
   * computer simply downloads the file.
   */
  async function saveToGallery() {
    if (!img) return;
    endTyping();
    setSelected(null);
    const url = current();
    const file = dataUrlToFile(url, `photo-${stamp()}.jpg`);
    try {
      if (isMobileDevice() && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file] });
      } else {
        const a = document.createElement("a");
        a.href = url; a.download = file.name; a.rel = "noopener"; a.style.display = "none";
        document.body.appendChild(a); a.click(); a.remove();
        toast.success("התמונה נשמרה");
      }
    } catch (err) {
      if ((err as DOMException)?.name !== "AbortError") {
        console.error("[photo] save", err);
        toast.error("לא הצלחתי לשמור את התמונה");
      }
    }
  }

  // ── What the strip above the tools says or offers ─────────────────────────

  const hint = sel
    ? null
    : tool === "pen" ? "pen"
    : tool === "shape" ? null
    : marks.length ? "לחץ על סימון כדי להזיז, לשנות גודל או למחוק"
    : "בחר כלי למטה כדי לסמן על התמונה";

  return createPortal(
    <div
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-label="עריכת תמונה"
      className="fixed inset-0 z-[100] flex select-none flex-col bg-black text-white"
      style={{ paddingTop: "env(safe-area-inset-top, 0px)", paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
    >
      {/* ── Top: leave on one side, finish on the other ── */}
      {crop ? (
        <div className="flex h-14 items-center gap-2 px-3">
          <PillButton onClick={cancelCrop}>ביטול</PillButton>
          <span className="flex-1 text-center text-[15px] font-bold">חיתוך וסיבוב</span>
          <DoneButton onClick={applyCrop} busy={busy} label="אישור" />
        </div>
      ) : (
        <div className="flex h-14 items-center gap-2 px-3">
          <RoundButton label={mode === "capture" ? "ביטול" : "סגור"} onClick={close}>
            <X className="h-5 w-5" />
          </RoundButton>
          <RoundButton label="בטל פעולה אחרונה" onClick={undo} disabled={history.length === 0}>
            <Undo2 className="h-5 w-5" />
          </RoundButton>
          <span className="flex-1" />
          {allowLarge && (
            <button
              type="button"
              onClick={() => setIsLarge((v) => !v)}
              aria-pressed={isLarge}
              className={cn(
                "flex h-10 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold transition-colors",
                isLarge ? "bg-white text-black" : "bg-white/10 text-white hover:bg-white/20",
              )}
            >
              {isLarge ? <Check className="h-4 w-4" strokeWidth={3} /> : <Maximize2 className="h-4 w-4" />}
              {isLarge ? "מוגדלת בדוח" : "הגדלה בדוח"}
            </button>
          )}
          <DoneButton onClick={finish} disabled={!img} label="סיום" />
        </div>
      )}

      {/* ── The photo ── */}
      <div ref={stageRef} className="relative min-h-0 flex-1 overflow-hidden">
        {fit ? (
          <div
            ref={surfaceRef}
            className="absolute left-1/2 top-1/2"
            style={{
              width: fit.w, height: fit.h, touchAction: "none",
              transform: `translate(-50%, calc(-50% - ${lift}px))`,
              transition: "transform 0.2s ease-out",
            }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
          >
            <canvas ref={canvasRef} className="block h-full w-full" />

            {typing && sel?.kind === "text" && (() => {
              const b = textBox(measureCtx(), sel.text ? sel : { ...sel, text: TEXT_PLACEHOLDER });
              const fs = sel.size * fit.scale;
              return (
                <textarea
                  key={typing.index}
                  ref={typingRef}
                  autoFocus
                  // Opening a text to change it puts the cursor after the
                  // words, where an addition goes — not before them.
                  onFocus={(e) => { const n = e.currentTarget.value.length; e.currentTarget.setSelectionRange(n, n); }}
                  dir="rtl"
                  value={sel.text}
                  onChange={(e) => typeText(e.target.value)}
                  onPointerDown={onTypingDown}
                  onPointerMove={onTypingMove}
                  onPointerUp={onTypingUp}
                  onPointerCancel={onTypingUp}
                  placeholder={TEXT_PLACEHOLDER}
                  aria-label="הטקסט על התמונה"
                  spellCheck={false}
                  className="absolute resize-none overflow-hidden whitespace-pre border-0 bg-transparent p-0 text-center font-bold outline-none focus-visible:outline-none placeholder:text-white/75 placeholder:[-webkit-text-stroke:0] placeholder:[text-shadow:0_1px_3px_rgba(0,0,0,0.8)]"
                  style={{
                    left: b.x * fit.scale - 3,
                    top: b.y * fit.scale,
                    width: b.w * fit.scale + 6,
                    height: b.h * fit.scale,
                    padding: `${sel.size * 0.4 * fit.scale}px 0`,
                    fontFamily: MARK_FONT,
                    fontSize: fs,
                    lineHeight: 1.25,
                    color: sel.color,
                    caretColor: sel.color,
                    WebkitTextStroke: `${sel.size * 0.2 * fit.scale}px ${isLight(sel.color) ? "rgba(0,0,0,0.75)" : "rgba(255,255,255,0.9)"}`,
                    paintOrder: "stroke fill",
                    touchAction: "none",
                    transform: sel.angle ? `rotate(${sel.angle}rad)` : undefined,
                    transformOrigin: "50% 50%",
                  }}
                />
              );
            })()}

            {sel && selected !== null && (
              <Selection
                mark={sel}
                box={sel.kind === "text"
                  ? textBox(measureCtx(), typing && !sel.text ? { ...sel, text: TEXT_PLACEHOLDER } : sel)
                  : markBounds(measureCtx(), sel)}
                bounds={markBounds(measureCtx(), sel)}
                height={fit.h}
                scale={fit.scale}
                onDelete={() => { setTyping(null); deleteSelected(); }}
                onEdit={sel.kind === "text" && !typing ? () => startTyping(selected) : undefined}
              />
            )}

            {crop && (
              <div
                className="absolute"
                style={{
                  left: crop.rect.x * fit.w,
                  top: crop.rect.y * fit.h,
                  width: crop.rect.w * fit.w,
                  height: crop.rect.h * fit.h,
                  boxShadow: "0 0 0 9999px rgba(0,0,0,0.6)",
                  outline: "1.5px solid rgba(255,255,255,0.95)",
                  touchAction: "none",
                }}
                onPointerDown={onCropDown("move")}
                onPointerMove={onCropMove}
                onPointerUp={onCropUp}
                onPointerCancel={onCropUp}
              >
                {/* Thirds, the way a camera shows them. */}
                <span aria-hidden className="pointer-events-none absolute inset-y-0 left-1/3 w-px bg-white/35" />
                <span aria-hidden className="pointer-events-none absolute inset-y-0 left-2/3 w-px bg-white/35" />
                <span aria-hidden className="pointer-events-none absolute inset-x-0 top-1/3 h-px bg-white/35" />
                <span aria-hidden className="pointer-events-none absolute inset-x-0 top-2/3 h-px bg-white/35" />
                {(["nw", "ne", "sw", "se"] as Corner[]).map((c) => (
                  <span
                    key={c}
                    onPointerDown={onCropDown(c)}
                    className="absolute h-9 w-9"
                    style={{
                      [c.includes("n") ? "top" : "bottom"]: -18,
                      [c.includes("w") ? "left" : "right"]: -18,
                      touchAction: "none",
                    }}
                  >
                    <span
                      className="absolute h-5 w-5 border-white"
                      style={{
                        [c.includes("n") ? "top" : "bottom"]: 15,
                        [c.includes("w") ? "left" : "right"]: 15,
                        borderTopWidth: c.includes("n") ? 4 : 0,
                        borderBottomWidth: c.includes("s") ? 4 : 0,
                        borderLeftWidth: c.includes("w") ? 4 : 0,
                        borderRightWidth: c.includes("e") ? 4 : 0,
                      }}
                    />
                  </span>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="grid h-full place-items-center">
            <Loader2 className="h-6 w-6 animate-spin text-white/60" />
          </div>
        )}
      </div>

      {crop ? (
        <div className="flex h-[186px] items-center justify-center gap-3 px-3">
          <PillButton onClick={rotate} disabled={busy}>
            <RotateCcw className="h-4 w-4" />
            סיבוב
          </PillButton>
          {crop.rect !== FULL && (
            <PillButton onClick={() => setCrop({ ...crop, rect: FULL })}>איפוס</PillButton>
          )}
        </div>
      ) : (
        <>
          {/* ── Between the photo and the tools: what the tool in hand needs.
              The same height always, so the photo never shifts under a
              finger about to draw. ── */}
          <div className="flex h-[92px] flex-col justify-center gap-2.5 px-3">
            {tool === "shape" && !sel && (
              <div className="flex justify-center gap-4">
                {(Object.keys(SHAPE_LABELS) as ShapeKind[]).map((k) => {
                  const Icon = SHAPE_ICONS[k];
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setShape(k)}
                      aria-pressed={shape === k}
                      aria-label={SHAPE_LABELS[k]}
                      title={SHAPE_LABELS[k]}
                      className={cn(
                        "grid h-11 w-11 place-items-center rounded-full transition-colors",
                        shape === k ? "bg-white text-black" : "bg-white/10 text-white hover:bg-white/20",
                      )}
                    >
                      <Icon className="h-[22px] w-[22px]" strokeWidth={2.25} />
                    </button>
                  );
                })}
              </div>
            )}
            {(sel || tool === "pen" || tool === "shape") && (
              <StyleRow color={color} onColor={pickColor} weight={weight} onWeight={pickWeight} noWeight={sel?.kind === "text"} />
            )}
            {sel && (
              <p className="text-center text-[12px] text-white/55">
                {typing
                  ? "גרור להזזה · פינה לגודל · ↻ לסיבוב · לחץ מחוץ לטקסט לסיום"
                  : sel.kind === "text"
                    ? "גרור להזזה · פינה לגודל · ↻ לסיבוב · לחץ שוב לעריכה"
                    : "גרור להזזה · משוך בפינה או בשתי אצבעות לשינוי גודל"}
              </p>
            )}
            {hint === "pen" ? (
              <p className="text-center text-[12px] text-white/55">מצב ציור פעיל · לסיום לחץ שוב על ״ציור״</p>
            ) : hint && <p className="text-center text-[13px] text-white/60">{hint}</p>}
          </div>

          {/* ── The tools, each with its name ── */}
          <div className="grid grid-cols-5 gap-1 px-2 pb-2 pt-1.5">
            <ToolTab label="ציור" active={tool === "pen"} onClick={() => chooseTool("pen")}>
              <Pencil className="h-6 w-6" />
            </ToolTab>
            <ToolTab label="צורות" active={tool === "shape"} onClick={() => chooseTool("shape")}>
              <Shapes className="h-6 w-6" />
            </ToolTab>
            <ToolTab label="טקסט" active={!!typing} onClick={() => chooseTool("text")}>
              <Type className="h-6 w-6" />
            </ToolTab>
            <ToolTab label="חיתוך" onClick={() => chooseTool("crop")}>
              <Crop className="h-6 w-6" />
            </ToolTab>
            <ToolTab label="לגלריה" onClick={saveToGallery}>
              <Download className="h-6 w-6" />
            </ToolTab>
          </div>
        </>
      )}

      {/* ── Leaving with changes ── */}
      {confirmExit && (
        <div className="absolute inset-0 z-20 grid place-items-center bg-black/60 px-6">
          <div className="w-full max-w-xs rounded-3xl bg-neutral-900 p-5 text-center shadow-2xl">
            <p className="text-[16px] font-bold">
              {mode === "capture" ? "לצאת בלי להוסיף את התמונה?" : "לצאת בלי לשמור את השינויים?"}
            </p>
            <div className="mt-4 grid gap-2">
              <button
                type="button"
                onClick={() => setConfirmExit(false)}
                className="h-11 rounded-full bg-white text-[15px] font-bold text-black"
              >
                המשך עריכה
              </button>
              <button
                type="button"
                onClick={onCancel}
                className="h-11 rounded-full bg-white/10 text-[15px] font-semibold text-red-400"
              >
                {mode === "capture" ? "צא בלי להוסיף" : "צא בלי לשמור"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}

/**
 * The selected mark: a dashed frame, handles to resize it — the two ends of
 * a line or an arrow, the corners of anything else — and a bin by it. A
 * text's frame turns with the text, and has one more handle, above it, to
 * turn it by. Touches on the handles are read by the surface underneath,
 * which knows them by data-handle.
 */
function Selection({
  mark, box, bounds, height, scale, onDelete, onEdit,
}: {
  mark: Mark;
  /** The frame: for a text, its box before it is turned. */
  box: Box;
  /** All the mark reaches into, turned — what the buttons keep clear of. */
  bounds: Box;
  /** The photo's height on screen. */
  height: number;
  scale: number;
  onDelete: () => void;
  onEdit?: () => void;
}) {
  const pad = 6;
  const text = mark.kind === "text";
  const angle = mark.kind === "text" ? mark.angle ?? 0 : 0;
  const w = box.w * scale + pad * 2, h = box.h * scale + pad * 2;
  const cx = (box.x + box.w / 2) * scale, cy = (box.y + box.h / 2) * scale;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  /** A point given from the frame's centre, in the frame's own turn. */
  const at = (dx: number, dy: number) => ({ x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos });
  const ends = mark.kind === "line" || mark.kind === "arrow";
  const handles: { id: string; x: number; y: number }[] = ends
    ? [{ id: "end1", x: mark.x1 * scale, y: mark.y1 * scale }, { id: "end2", x: mark.x2 * scale, y: mark.y2 * scale }]
    : [
        { id: "nw", ...at(-w / 2, -h / 2) }, { id: "ne", ...at(w / 2, -h / 2) },
        { id: "sw", ...at(-w / 2, h / 2) }, { id: "se", ...at(w / 2, h / 2) },
      ];
  const STEM = 30;
  const knob = at(0, -h / 2 - STEM);
  // The buttons sit above the frame, or below it when there is no room
  // above. A text keeps its top for the turning handle: its buttons go
  // below, unless the photo ends there.
  const top = Math.min(bounds.y * scale - pad, text ? knob.y - 22 : Infinity);
  const bottom = Math.max((bounds.y + bounds.h) * scale + pad, text ? knob.y + 22 : -Infinity);
  const below = text ? bottom + 8 + 36 <= height || top < 52 : top < 52;
  const binTop = below ? bottom + 8 : top - 46;
  const stop = (e: React.PointerEvent) => e.stopPropagation();
  return (
    <>
      <div
        aria-hidden
        className="pointer-events-none absolute rounded-md"
        style={{
          left: cx - w / 2, top: cy - h / 2, width: w, height: h,
          border: "1.5px dashed rgba(255,255,255,0.95)", boxShadow: "0 0 0 1px rgba(0,0,0,0.35)",
          transform: angle ? `rotate(${angle}rad)` : undefined,
        }}
      />
      {text && (
        <>
          {/* The stem from the frame to the turning handle, turned with it. */}
          <span
            aria-hidden
            className="pointer-events-none absolute w-[1.5px] bg-white/95"
            style={{
              left: cx, top: cy - h / 2 - STEM, height: STEM,
              transform: angle ? `rotate(${angle}rad)` : undefined, transformOrigin: `0 ${h / 2 + STEM}px`,
            }}
          />
          <span
            data-handle="rotate"
            title="סיבוב"
            className="absolute grid h-11 w-11 -translate-x-1/2 -translate-y-1/2 place-items-center"
            style={{ left: knob.x, top: knob.y, touchAction: "none" }}
          >
            <span className="grid h-7 w-7 place-items-center rounded-full border-2 border-white text-white shadow" style={{ background: BLUE }}>
              <RotateCw className="h-3.5 w-3.5" strokeWidth={2.75} />
            </span>
          </span>
        </>
      )}
      {handles.map((hd) => (
        <span
          key={hd.id}
          data-handle={hd.id}
          className="absolute grid h-10 w-10 -translate-x-1/2 -translate-y-1/2 place-items-center"
          style={{ left: hd.x, top: hd.y, touchAction: "none" }}
        >
          <span className="h-4 w-4 rounded-full border-2 border-white shadow" style={{ background: BLUE }} />
        </span>
      ))}
      <div
        className="absolute flex -translate-x-1/2 gap-2"
        style={{ left: (bounds.x + bounds.w / 2) * scale, top: binTop }}
        onPointerDown={stop}
      >
        {onEdit && (
          <button
            type="button"
            onClick={onEdit}
            aria-label="עריכת הטקסט"
            className="flex h-9 items-center gap-1.5 rounded-full bg-white px-3 text-[13px] font-semibold text-black shadow-lg"
          >
            <Pencil className="h-4 w-4" />
            עריכה
          </button>
        )}
        <button
          type="button"
          onClick={onDelete}
          aria-label="מחיקת הסימון"
          className="grid h-9 w-9 place-items-center rounded-full bg-white text-red-600 shadow-lg"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
    </>
  );
}

function cornerPoint(b: Box, c: Corner): Pt {
  return { x: c.includes("w") ? b.x : b.x + b.w, y: c.includes("n") ? b.y : b.y + b.h };
}

function opposite(c: Corner): Corner {
  return ({ nw: "se", ne: "sw", sw: "ne", se: "nw" } as const)[c];
}

function RoundButton({
  label, onClick, disabled, children,
}: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20 disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
    >
      {children}
    </button>
  );
}

function DoneButton({ onClick, disabled, busy, label }: { onClick: () => void; disabled?: boolean; busy?: boolean; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || busy}
      className="flex h-10 shrink-0 items-center gap-1.5 rounded-full px-5 text-[15px] font-bold text-white shadow-lg transition-transform active:scale-95 disabled:opacity-60"
      style={{ background: BLUE }}
    >
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" strokeWidth={3} />}
      {label}
    </button>
  );
}

function ToolTab({
  label, active, onClick, children,
}: { label: string; active?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className="flex flex-col items-center gap-1.5 rounded-2xl py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
    >
      <span
        className={cn(
          "grid h-[54px] w-[54px] place-items-center rounded-full transition-colors",
          active ? "bg-white text-black" : "bg-white/10 text-white",
        )}
      >
        {children}
      </span>
      <span className={cn("text-[12.5px] leading-none", active ? "font-bold text-white" : "text-white/70")}>{label}</span>
    </button>
  );
}

function PillButton({
  onClick, disabled, children,
}: { onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex h-10 items-center gap-1.5 rounded-full bg-white/10 px-4 text-[14px] font-semibold text-white hover:bg-white/20 disabled:opacity-60"
    >
      {children}
    </button>
  );
}

/**
 * Colour, and line weight — one row, the same for every tool. A text has no
 * weight to choose: its size is set by pulling a corner.
 */
function StyleRow({
  color, onColor, weight, onWeight, noWeight,
}: {
  color: string;
  onColor: (c: string) => void;
  weight: number;
  onWeight: (w: number) => void;
  noWeight?: boolean;
}) {
  // A tap here must not take the focus off a text being typed — that would
  // put the keyboard away mid-word.
  const keepFocus = (e: React.MouseEvent) => e.preventDefault();
  return (
    <div className="flex items-center justify-center gap-3">
      <div className="flex items-center gap-2">
        {MARK_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            onMouseDown={keepFocus}
            onClick={() => onColor(c)}
            aria-label={`צבע ${c}`}
            aria-pressed={color === c}
            className={cn(
              "h-8 w-8 rounded-full border-2 transition-transform",
              color === c ? "scale-110 border-white" : "border-white/30",
            )}
            style={{ background: c }}
          />
        ))}
      </div>
      {!noWeight && (
        <>
          <span className="h-6 w-px bg-white/20" aria-hidden />
          <div className="flex items-center gap-1">
            {[0, 1, 2].map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => onWeight(w)}
                aria-label={["קו דק", "קו בינוני", "קו עבה"][w]}
                aria-pressed={weight === w}
                className={cn(
                  "grid h-8 w-8 place-items-center rounded-full transition-colors",
                  weight === w ? "bg-white/25" : "hover:bg-white/10",
                )}
              >
                <span className="rounded-full bg-white" style={{ width: [5, 9, 13][w], height: [5, 9, 13][w] }} />
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function stamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

/** A data URL as a file, without a round trip through fetch — the share sheet
 *  wants the tap that opened it to be recent. */
function dataUrlToFile(url: string, name: string): File {
  const [head, data] = url.split(",");
  const mime = /data:([^;]+)/.exec(head)?.[1] ?? "image/jpeg";
  const bin = atob(data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new File([bytes], name, { type: mime });
}

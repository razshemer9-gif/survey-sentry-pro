import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Check, Circle, Crop, Download, Loader2, Maximize2, Minus, MoveUpLeft, Pencil, RotateCcw, Shapes, Square, Trash2, Type, Undo2, X,
} from "lucide-react";
import { toast } from "sonner";
import { cropToRect, loadImage, rotateImageDataUrl } from "@/lib/image";
import { isMobileDevice } from "@/lib/pdf";
import {
  Box, drawMark, hitMark, isNegligible, Mark, MARK_COLORS, MARK_FONT, MARK_WIDTHS, markBounds, markUnit, moveMark,
  renderMarked, scaleMark, SHAPE_LABELS, ShapeKind, stretchesFreely, TEXT_SIZES,
} from "@/lib/photo-markup";
import { cn } from "@/lib/utils";

type Tool = "pen" | "shape" | "text" | "crop" | null;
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
  | { type: "pinch"; index: number; start: Mark; center: Pt; dist: number; mid: Pt; pushed: boolean }
  | { type: "crop"; mode: "move" | Corner; start: Rect; sx: number; sy: number };

const FULL: Rect = { x: 0, y: 0, w: 1, h: 1 };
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
  const [textEdit, setTextEdit] = useState<{ index: number | null; x: number; y: number; text: string } | null>(null);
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
    marks.forEach((m, i) => { if (textEdit?.index !== i) drawMark(ctx, m); });
    if (draft) drawMark(ctx, draft);
  }, [img, fit?.w, fit?.h, marks, draft, textEdit?.index]); // eslint-disable-line react-hooks/exhaustive-deps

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
    setHistory((h) => h.slice(0, -1));
    setBase(last.base);
    setMarks(last.marks);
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
      if (handle === "end1" || handle === "end2") {
        gesture.current = { type: "end", index: selected, start: sel, which: handle === "end1" ? 1 : 2, pushed: false };
      } else {
        const box = markBounds(measureCtx(), sel);
        const corner = cornerPoint(box, handle as Corner);
        const anchor = cornerPoint(box, opposite(handle as Corner));
        gesture.current = { type: "corner", index: selected, start: sel, anchor, corner, pushed: false };
      }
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
    if (sel && selected !== null) {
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
    } else if (tool === "text") {
      setTextEdit({ index: null, x: p.x, y: p.y, text: "" });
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
      replaceMark(g.index, moveMark(scaleMark(g.start, s, s, g.center.x, g.center.y), mid.x - g.mid.x, mid.y - g.mid.y));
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
    if (g?.type === "move" && !g.moved && g.wasSelected) editText(g.index);
  }

  function editText(index: number) {
    const m = marks[index];
    if (m?.kind !== "text") return;
    setColor(m.color);
    setWeight(weightOf(m));
    setTextEdit({ index, x: m.x, y: m.y, text: m.text });
  }

  /** "טקסט" adds one text; once it is placed the editor is back to picking
   *  up and moving, so a tap on the photo does not start another. */
  function closeText() {
    setTextEdit(null);
    if (tool === "text") setTool(null);
  }

  function commitText() {
    const t = textEdit;
    closeText();
    if (!t) return;
    const text = t.text.replace(/\s+$/, "");
    const size = TEXT_SIZES[weight] * unit;
    if (t.index === null) {
      if (!text.trim()) return;
      pushHistory();
      setMarks((ms) => [...ms, { kind: "text", color, size, x: t.x, y: t.y, text }]);
      setSelected(marks.length);
      return;
    }
    const before = marks[t.index];
    if (before?.kind !== "text") return;
    if (!text.trim()) {
      // Emptying a text takes it off the photo.
      pushHistory();
      setMarks((ms) => ms.filter((_, i) => i !== t.index));
      setSelected(null);
      return;
    }
    // A text resized by hand keeps its size unless another size was chosen.
    const keptSize = weight === weightOf(before) ? before.size : size;
    if (before.text === text && before.color === color && before.size === keptSize) return;
    pushHistory();
    replaceMark(t.index, { ...before, text, color, size: keptSize });
  }

  function chooseTool(next: Exclude<Tool, null>) {
    if (next === "crop") { startCrop(); return; }
    setSelected(null);
    if (next === "text") {
      // Straight to typing, in the middle of the photo; it can be dragged
      // to its place afterwards.
      setTool("text");
      if (img) setTextEdit({ index: null, x: img.naturalWidth / 2, y: img.naturalHeight / 2, text: "" });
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
    if (textEdit) { closeText(); return; }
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
    : tool === "text" ? "לחץ על התמונה כדי להוסיף טקסט"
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
            style={{ width: fit.w, height: fit.h, transform: "translate(-50%, -50%)", touchAction: "none" }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
          >
            <canvas ref={canvasRef} className="block h-full w-full" />

            {sel && selected !== null && !textEdit && (
              <Selection
                mark={sel}
                box={markBounds(measureCtx(), sel)}
                scale={fit.scale}
                onDelete={deleteSelected}
                onEdit={sel.kind === "text" ? () => editText(selected) : undefined}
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
              <StyleRow color={color} onColor={pickColor} weight={weight} onWeight={pickWeight} text={sel?.kind === "text"} />
            )}
            {sel && (
              <p className="text-center text-[12px] text-white/55">
                {sel.kind === "text"
                  ? "גרור להזזה · משוך בפינה לשינוי גודל · לחץ שוב לעריכה"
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
            <ToolTab label="טקסט" active={tool === "text"} onClick={() => chooseTool("text")}>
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

      {/* ── Typing a text ── */}
      {textEdit && (
        <TextSheet>
          {/* Solid, so the editor's own buttons don't show through. */}
          <div className="shrink-0 bg-black pb-3" style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}>
            <div className="flex h-14 items-center gap-2 px-3">
              <PillButton onClick={closeText}>ביטול</PillButton>
              <span className="flex-1" />
              <DoneButton onClick={commitText} label="אישור" />
            </div>
            <div className="px-3">
              <StyleRow color={color} onColor={setColor} weight={weight} onWeight={setWeight} text />
            </div>
          </div>
          {/* Just under the colours, not in the middle of the screen: the
              lower half is where the phone's keyboard comes up. */}
          <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-4 pt-6">
            <textarea
              autoFocus
              // Opening a text to change it puts the cursor after the words,
              // where an addition goes — not before them.
              onFocus={(e) => { const n = e.currentTarget.value.length; e.currentTarget.setSelectionRange(n, n); }}
              dir="auto"
              value={textEdit.text}
              onChange={(e) => setTextEdit({ ...textEdit, text: e.target.value })}
              placeholder="הקלד טקסט…"
              rows={Math.max(1, textEdit.text.split("\n").length)}
              className="w-full resize-none border-0 bg-transparent text-center font-bold leading-tight outline-none focus-visible:outline-none placeholder:text-white/40"
              style={{
                color,
                fontFamily: MARK_FONT,
                fontSize: [22, 30, 40][weight],
                textShadow: color === "#111111" ? "0 0 6px rgba(255,255,255,0.9)" : "0 0 6px rgba(0,0,0,0.8)",
              }}
            />
          </div>
        </TextSheet>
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
 * a line or an arrow, the corners of anything else — and a bin above it.
 * Touches on the handles are read by the surface underneath, which knows
 * them by data-handle.
 */
function Selection({
  mark, box, scale, onDelete, onEdit,
}: { mark: Mark; box: Box; scale: number; onDelete: () => void; onEdit?: () => void }) {
  const pad = 6;
  const left = box.x * scale - pad, top = box.y * scale - pad;
  const w = box.w * scale + pad * 2, h = box.h * scale + pad * 2;
  const ends = mark.kind === "line" || mark.kind === "arrow";
  const handles: { id: string; x: number; y: number }[] = ends
    ? [{ id: "end1", x: mark.x1 * scale, y: mark.y1 * scale }, { id: "end2", x: mark.x2 * scale, y: mark.y2 * scale }]
    : [
        { id: "nw", x: left, y: top }, { id: "ne", x: left + w, y: top },
        { id: "sw", x: left, y: top + h }, { id: "se", x: left + w, y: top + h },
      ];
  // The buttons sit above the frame, or below it when the frame is at the top.
  const binTop = top > 52 ? top - 46 : top + h + 8;
  const stop = (e: React.PointerEvent) => e.stopPropagation();
  return (
    <>
      <div
        aria-hidden
        className="pointer-events-none absolute rounded-md"
        style={{ left, top, width: w, height: h, border: "1.5px dashed rgba(255,255,255,0.95)", boxShadow: "0 0 0 1px rgba(0,0,0,0.35)" }}
      />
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
        style={{ left: left + w / 2, top: binTop }}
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

/**
 * The sheet a text is typed on. It covers only the part of the screen the
 * keyboard leaves visible: on a phone the keyboard does not shrink the page,
 * it slides over it — and may scroll it — so the sheet follows the visual
 * viewport rather than the window.
 */
function TextSheet({ children }: { children: React.ReactNode }) {
  const [box, setBox] = useState<{ top: number; height: number } | null>(null);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => setBox({ top: vv.offsetTop, height: vv.height });
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
    };
  }, []);
  return (
    <div
      className={cn("absolute inset-x-0 z-10 flex flex-col bg-black/75", !box && "inset-y-0")}
      style={box ? { top: box.top, height: box.height } : undefined}
    >
      {children}
    </div>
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

/** Colour, and line weight or text size — one row, the same for every tool. */
function StyleRow({
  color, onColor, weight, onWeight, text,
}: {
  color: string;
  onColor: (c: string) => void;
  weight: number;
  onWeight: (w: number) => void;
  text?: boolean;
}) {
  return (
    <div className="flex items-center justify-center gap-3">
      <div className="flex items-center gap-2">
        {MARK_COLORS.map((c) => (
          <button
            key={c}
            type="button"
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
      <span className="h-6 w-px bg-white/20" aria-hidden />
      <div className="flex items-center gap-1">
        {[0, 1, 2].map((w) => (
          <button
            key={w}
            type="button"
            onClick={() => onWeight(w)}
            aria-label={text ? ["טקסט קטן", "טקסט בינוני", "טקסט גדול"][w] : ["קו דק", "קו בינוני", "קו עבה"][w]}
            aria-pressed={weight === w}
            className={cn(
              "grid h-8 w-8 place-items-center rounded-full transition-colors",
              weight === w ? "bg-white/25" : "hover:bg-white/10",
            )}
          >
            {text ? (
              <span className="font-bold leading-none" style={{ fontSize: [11, 15, 19][w] }}>א</span>
            ) : (
              <span className="rounded-full bg-white" style={{ width: [5, 9, 13][w], height: [5, 9, 13][w] }} />
            )}
          </button>
        ))}
      </div>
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

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Check, Circle, Crop, Download, Loader2, Maximize2, Minus, MoveUpLeft, Pencil, RotateCcw, Shapes, Square, Type, Undo2, X,
} from "lucide-react";
import { toast } from "sonner";
import { cropToRect, loadImage, rotateImageDataUrl } from "@/lib/image";
import { isMobileDevice } from "@/lib/pdf";
import {
  drawMark, hitText, isNegligible, Mark, MARK_COLORS, MARK_FONT, MARK_WIDTHS, markUnit, renderMarked,
  SHAPE_LABELS, ShapeKind, TEXT_SIZES,
} from "@/lib/photo-markup";
import { cn } from "@/lib/utils";

type Tool = "pen" | "shape" | "text" | "crop" | null;
type Snapshot = { base: string; marks: Mark[] };
/** A crop rectangle, as fractions of the photograph: 0..1 on each axis. */
type Rect = { x: number; y: number; w: number; h: number };
type Corner = "nw" | "ne" | "sw" | "se";

const FULL: Rect = { x: 0, y: 0, w: 1, h: 1 };
const MIN_CROP = 0.08;

const SHAPE_ICONS: Record<ShapeKind, typeof Circle> = {
  arrow: MoveUpLeft,
  ellipse: Circle,
  rect: Square,
  line: Minus,
};

/**
 * A photograph, opened to be marked up before it goes into the report.
 *
 * Laid out the way the messaging apps on the same phone lay theirs out —
 * close at the corner, the tools in a row across the top, done at the
 * bottom — so there is nothing new to learn: draw, an arrow or a ring around
 * the fault, a word or two, crop away what does not matter, save a copy to
 * the phone. Plus the one thing that is this app's own: whether the photo
 * prints enlarged in the report.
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
  const draftRef = useRef<Mark | null>(null);
  const gesture = useRef<
    | { type: "drag"; index: number; dx: number; dy: number; moved: boolean; sx: number; sy: number }
    | { type: "crop"; mode: "move" | Corner; start: Rect; sx: number; sy: number }
    | null
  >(null);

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
        const pad = 12;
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

  function snapshot(): Snapshot {
    return { base, marks };
  }

  function pushHistory() {
    setHistory((h) => [...h, snapshot()]);
  }

  function undo() {
    const last = history[history.length - 1];
    if (!last) return;
    setHistory((h) => h.slice(0, -1));
    setBase(last.base);
    setMarks(last.marks);
  }

  function toImage(e: React.PointerEvent) {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / fit!.scale, y: (e.clientY - r.top) / fit!.scale };
  }

  function onPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!fit || !img || tool === "crop") return;
    const { x, y } = toImage(e);
    const width = MARK_WIDTHS[weight] * unit;
    if (tool === "pen") {
      e.currentTarget.setPointerCapture(e.pointerId);
      draftRef.current = { kind: "pen", color, width, points: [x, y] };
      setDraft(draftRef.current);
      return;
    }
    if (tool === "shape") {
      e.currentTarget.setPointerCapture(e.pointerId);
      draftRef.current = { kind: shape, color, width, x1: x, y1: y, x2: x, y2: y };
      setDraft(draftRef.current);
      return;
    }
    // No drawing tool, or the text tool: text can be picked up and moved.
    const ctx = canvasRef.current!.getContext("2d")!;
    const hit = hitText(ctx, marks, x, y);
    if (hit >= 0) {
      const m = marks[hit] as Extract<Mark, { kind: "text" }>;
      e.currentTarget.setPointerCapture(e.pointerId);
      gesture.current = { type: "drag", index: hit, dx: m.x - x, dy: m.y - y, moved: false, sx: x, sy: y };
      return;
    }
    if (tool === "text") openText(null, x, y, "");
  }

  function onPointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!fit) return;
    const { x, y } = toImage(e);
    const d = draftRef.current;
    if (d) {
      if (d.kind === "pen") {
        draftRef.current = { ...d, points: [...d.points, x, y] };
      } else if (d.kind !== "text") {
        draftRef.current = { ...d, x2: x, y2: y };
      }
      setDraft(draftRef.current);
      return;
    }
    const g = gesture.current;
    if (g?.type === "drag") {
      if (!g.moved && Math.hypot(x - g.sx, y - g.sy) < unit * 3) return;
      if (!g.moved) { pushHistory(); g.moved = true; }
      setMarks((ms) => ms.map((m, i) => (i === g.index && m.kind === "text" ? { ...m, x: x + g.dx, y: y + g.dy } : m)));
    }
  }

  function onPointerUp() {
    const d = draftRef.current;
    if (d) {
      draftRef.current = null;
      setDraft(null);
      if (!isNegligible(d, unit)) {
        pushHistory();
        setMarks((ms) => [...ms, d]);
      }
      return;
    }
    const g = gesture.current;
    gesture.current = null;
    if (g?.type === "drag" && !g.moved) {
      // A tap on a text, rather than a drag: open it to be changed.
      const m = marks[g.index];
      if (m?.kind === "text") {
        setColor(m.color);
        const sizeIdx = TEXT_SIZES.findIndex((s) => Math.abs(s * unit - m.size) < 0.5);
        if (sizeIdx >= 0) setWeight(sizeIdx);
        setTool("text");
        openText(g.index, m.x, m.y, m.text);
      }
    }
  }

  function openText(index: number | null, x: number, y: number, text: string) {
    setTextEdit({ index, x, y, text });
  }

  function commitText() {
    const t = textEdit;
    setTextEdit(null);
    if (!t) return;
    const text = t.text.replace(/\s+$/, "");
    const size = TEXT_SIZES[weight] * unit;
    if (t.index === null) {
      if (!text.trim()) return;
      pushHistory();
      setMarks((ms) => [...ms, { kind: "text", color, size, x: t.x, y: t.y, text }]);
      return;
    }
    const before = marks[t.index];
    if (before?.kind !== "text") return;
    if (!text.trim()) {
      // Emptying a text takes it off the photo.
      pushHistory();
      setMarks((ms) => ms.filter((_, i) => i !== t.index));
      return;
    }
    if (before.text === text && before.color === color && before.size === size) return;
    pushHistory();
    setMarks((ms) => ms.map((m, i) => (i === t.index ? { ...before, text, color, size } : m)));
  }

  function chooseTool(next: Tool) {
    if (next === "crop") { startCrop(); return; }
    if (next === "text") {
      // Straight to typing, in the middle of the photo; it can be dragged
      // to its place afterwards.
      setTool("text");
      if (img) openText(null, img.naturalWidth / 2, img.naturalHeight / 2, "");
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
    const start = snapshot();
    if (marks.length) {
      setBase(renderMarked(img, marks));
      setMarks([]);
    }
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

  function onCropDown(mode: "move" | Corner) {
    return (e: React.PointerEvent) => {
      if (!crop) return;
      e.stopPropagation();
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      gesture.current = { type: "crop", mode, start: crop.rect, sx: e.clientX, sy: e.clientY };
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
    if (textEdit) { setTextEdit(null); return; }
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

  const drawing = tool === "pen" || tool === "shape" || tool === "text";

  return createPortal(
    <div
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-label="עריכת תמונה"
      className="fixed inset-0 z-[100] flex select-none flex-col bg-black text-white"
      style={{ paddingTop: "env(safe-area-inset-top, 0px)", paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
    >
      {/* ── Top: close at the corner, the tools in one row ── */}
      <div className="flex items-center gap-2 px-3 pt-3">
        <ToolButton label={mode === "capture" ? "ביטול" : "סגור"} onClick={close}>
          <X className="h-5 w-5" />
        </ToolButton>
        {history.length > 0 && !crop && (
          <ToolButton label="בטל פעולה אחרונה" onClick={undo}>
            <Undo2 className="h-5 w-5" />
          </ToolButton>
        )}
        <span className="flex-1" />
        {!crop && (
          <div className="flex items-center gap-1.5">
            <ToolButton label="שמירה לגלריה" onClick={saveToGallery}>
              <Download className="h-5 w-5" />
            </ToolButton>
            <ToolButton label="חיתוך וסיבוב" onClick={() => chooseTool("crop")}>
              <Crop className="h-5 w-5" />
            </ToolButton>
            <ToolButton label="צורות" active={tool === "shape"} onClick={() => chooseTool("shape")}>
              <Shapes className="h-5 w-5" />
            </ToolButton>
            <ToolButton label="טקסט" active={tool === "text"} onClick={() => chooseTool("text")}>
              <Type className="h-5 w-5" />
            </ToolButton>
            <ToolButton label="ציור" active={tool === "pen"} onClick={() => chooseTool("pen")}>
              <Pencil className="h-5 w-5" />
            </ToolButton>
          </div>
        )}
      </div>

      {/* ── The photo ── */}
      <div ref={stageRef} className="relative min-h-0 flex-1 overflow-hidden">
        {fit ? (
          <div
            className="absolute left-1/2 top-1/2"
            style={{ width: fit.w, height: fit.h, transform: "translate(-50%, -50%)" }}
          >
            <canvas
              ref={canvasRef}
              className="block h-full w-full"
              style={{ touchAction: "none", cursor: drawing ? "crosshair" : "default" }}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
            />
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

      {/* ── Bottom: the choices for the tool in hand, then done ── */}
      <div className="space-y-3 px-3 pb-3 pt-2">
        {/* Room for the tool's choices is kept whether or not a tool is in
            hand, so picking one up does not shift the photo under the
            finger that is about to draw on it. */}
        {!crop && (
        <div className="flex h-[84px] flex-col justify-end gap-3">
        {tool === "shape" && (
          <div className="flex justify-center gap-1.5">
            {(Object.keys(SHAPE_LABELS) as ShapeKind[]).map((k) => {
              const Icon = SHAPE_ICONS[k];
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => setShape(k)}
                  aria-pressed={shape === k}
                  className={cn(
                    "flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold transition-colors",
                    shape === k ? "bg-white text-black" : "bg-white/10 text-white hover:bg-white/20",
                  )}
                >
                  <Icon className="h-4 w-4" strokeWidth={2.5} />
                  {SHAPE_LABELS[k]}
                </button>
              );
            })}
          </div>
        )}

        {(tool === "pen" || tool === "shape") && (
          <StyleRow color={color} onColor={setColor} weight={weight} onWeight={setWeight} />
        )}
        </div>
        )}

        {crop ? (
          <div className="flex items-center gap-2">
            <PillButton onClick={rotate} disabled={busy}>
              <RotateCcw className="h-4 w-4" />
              סיבוב
            </PillButton>
            {(crop.rect !== FULL) && (
              <PillButton onClick={() => setCrop({ ...crop, rect: FULL })}>איפוס</PillButton>
            )}
            <span className="flex-1" />
            <PillButton onClick={cancelCrop}>ביטול</PillButton>
            <button
              type="button"
              onClick={applyCrop}
              disabled={busy}
              className="flex h-11 items-center gap-1.5 rounded-full bg-[#1D7AE8] px-5 text-[15px] font-bold text-white disabled:opacity-60"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" strokeWidth={3} />}
              אישור
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            {allowLarge && (
              <button
                type="button"
                onClick={() => setIsLarge((v) => !v)}
                aria-pressed={isLarge}
                className={cn(
                  "flex h-11 items-center gap-2 rounded-full px-4 text-[14px] font-semibold transition-colors",
                  isLarge ? "bg-white text-black" : "bg-white/10 text-white hover:bg-white/20",
                )}
              >
                <Maximize2 className="h-4 w-4" />
                {isLarge ? "תמונה מוגדלת בדוח" : "הגדלה בדוח"}
              </button>
            )}
            <span className="flex-1" />
            <button
              type="button"
              onClick={finish}
              disabled={!img}
              className="flex h-12 items-center gap-2 rounded-full bg-[#1D7AE8] px-6 text-[16px] font-bold text-white shadow-lg transition-transform active:scale-95 disabled:opacity-60"
            >
              <Check className="h-5 w-5" strokeWidth={3} />
              סיום
            </button>
          </div>
        )}
      </div>

      {/* ── Typing a text ── */}
      {textEdit && (
        <div className="absolute inset-0 z-10 flex flex-col bg-black/70" style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}>
          <div className="flex items-center gap-2 px-3 pt-3">
            <ToolButton label="ביטול" onClick={() => setTextEdit(null)}>
              <X className="h-5 w-5" />
            </ToolButton>
            <span className="flex-1" />
            <button
              type="button"
              onClick={commitText}
              className="flex h-10 items-center gap-1.5 rounded-full bg-[#1D7AE8] px-5 text-[15px] font-bold text-white"
            >
              <Check className="h-4 w-4" strokeWidth={3} />
              אישור
            </button>
          </div>
          <div className="px-3 pt-3">
            <StyleRow color={color} onColor={setColor} weight={weight} onWeight={setWeight} text />
          </div>
          <div className="grid flex-1 place-items-center px-6">
            <textarea
              autoFocus
              dir="auto"
              value={textEdit.text}
              onChange={(e) => setTextEdit({ ...textEdit, text: e.target.value })}
              placeholder="הקלד טקסט…"
              rows={Math.max(1, textEdit.text.split("\n").length)}
              className="w-full resize-none bg-transparent text-center font-bold leading-tight outline-none placeholder:text-white/40"
              style={{
                color,
                fontFamily: MARK_FONT,
                fontSize: [22, 30, 40][weight],
                textShadow: color === "#111111" ? "0 0 6px rgba(255,255,255,0.9)" : "0 0 6px rgba(0,0,0,0.8)",
              }}
            />
          </div>
        </div>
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

function ToolButton({
  label, active, onClick, children,
}: { label: string; active?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-pressed={active}
      className={cn(
        "grid h-10 w-10 shrink-0 place-items-center rounded-full transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70",
        active ? "bg-white text-black" : "bg-white/10 text-white hover:bg-white/20",
      )}
    >
      {children}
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
      className="flex h-11 items-center gap-1.5 rounded-full bg-white/10 px-4 text-[14px] font-semibold text-white hover:bg-white/20 disabled:opacity-60"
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
              "h-7 w-7 rounded-full border-2 transition-transform",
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

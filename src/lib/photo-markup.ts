// Marking up a site photograph: what can be drawn on it, and how.
//
// Every mark is kept in the photograph's own pixels, not the screen's, so the
// same list draws the preview on a phone and the finished image at full size,
// and the two look alike. Sizes are in "units" of 1/400 of the photograph's
// long edge: a medium line is as heavy on a photo from the camera as on a
// small one from the gallery.

export type ShapeKind = "arrow" | "ellipse" | "rect" | "line";

export type Mark =
  | { kind: "pen"; color: string; width: number; points: number[] }
  | { kind: ShapeKind; color: string; width: number; x1: number; y1: number; x2: number; y2: number }
  | { kind: "text"; color: string; size: number; x: number; y: number; text: string };

/**
 * Colours that read on a photograph, red first: the one a fault is marked
 * in. Not a palette to choose a mood from.
 */
export const MARK_COLORS = ["#ef4444", "#facc15", "#22c55e", "#3b82f6", "#ffffff", "#111111"] as const;

/** Thin, medium, heavy — in units. */
export const MARK_WIDTHS = [1.5, 3, 5] as const;
/** Small, medium, large text — in units. */
export const TEXT_SIZES = [11, 17, 25] as const;

export const SHAPE_LABELS: Record<ShapeKind, string> = {
  arrow: "חץ",
  ellipse: "עיגול",
  rect: "מלבן",
  line: "קו",
};

export const MARK_FONT = "Heebo, Assistant, Arial, sans-serif";

/** One unit, in the photograph's pixels. */
export function markUnit(width: number, height: number): number {
  return Math.max(width, height) / 400;
}

/** A light colour gets a dark halo and the other way round, so text and lines
 *  stay legible over a white wall or a dark doorway alike. */
function isLight(color: string): boolean {
  const hex = color.replace("#", "");
  if (hex.length !== 6) return false;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 160;
}

export function drawMark(ctx: CanvasRenderingContext2D, m: Mark): void {
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = m.color;
  ctx.fillStyle = m.color;

  if (m.kind === "text") {
    drawText(ctx, m);
    ctx.restore();
    return;
  }

  // A soft shadow lifts the line off a busy background without the cost of
  // a second colour around it.
  ctx.shadowColor = isLight(m.color) ? "rgba(0,0,0,0.45)" : "rgba(255,255,255,0.35)";
  ctx.shadowBlur = m.width * 0.9;
  ctx.lineWidth = m.width;

  switch (m.kind) {
    case "pen": {
      const p = m.points;
      ctx.beginPath();
      if (p.length <= 2) {
        // A tap leaves a dot.
        ctx.arc(p[0], p[1], m.width / 2, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      ctx.moveTo(p[0], p[1]);
      // Through the midpoints, so a quick stroke comes out smooth rather
      // than as a chain of straight pieces.
      for (let i = 2; i < p.length - 2; i += 2) {
        const mx = (p[i] + p[i + 2]) / 2;
        const my = (p[i + 1] + p[i + 3]) / 2;
        ctx.quadraticCurveTo(p[i], p[i + 1], mx, my);
      }
      ctx.lineTo(p[p.length - 2], p[p.length - 1]);
      ctx.stroke();
      break;
    }
    case "line":
      ctx.beginPath();
      ctx.moveTo(m.x1, m.y1);
      ctx.lineTo(m.x2, m.y2);
      ctx.stroke();
      break;
    case "rect": {
      const x = Math.min(m.x1, m.x2), y = Math.min(m.y1, m.y2);
      ctx.strokeRect(x, y, Math.abs(m.x2 - m.x1), Math.abs(m.y2 - m.y1));
      break;
    }
    case "ellipse": {
      const cx = (m.x1 + m.x2) / 2, cy = (m.y1 + m.y2) / 2;
      const rx = Math.max(Math.abs(m.x2 - m.x1) / 2, 0.5);
      const ry = Math.max(Math.abs(m.y2 - m.y1) / 2, 0.5);
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case "arrow": {
      // Drawn from where the finger went down to where it lifted: the head
      // lands on the thing being pointed at.
      const dx = m.x2 - m.x1, dy = m.y2 - m.y1;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len, uy = dy / len;
      const head = Math.min(Math.max(m.width * 5, 12), len * 0.6);
      const half = head * 0.6;
      const bx = m.x2 - ux * head, by = m.y2 - uy * head;
      ctx.beginPath();
      ctx.moveTo(m.x1, m.y1);
      ctx.lineTo(bx + ux * head * 0.2, by + uy * head * 0.2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(m.x2, m.y2);
      ctx.lineTo(bx - uy * half, by + ux * half);
      ctx.lineTo(bx + uy * half, by - ux * half);
      ctx.closePath();
      ctx.lineWidth = Math.max(1, m.width * 0.5);
      ctx.fill();
      ctx.stroke();
      break;
    }
  }
  ctx.restore();
}

function textLines(m: Extract<Mark, { kind: "text" }>): string[] {
  return m.text.split("\n");
}

function drawText(ctx: CanvasRenderingContext2D, m: Extract<Mark, { kind: "text" }>): void {
  ctx.font = `700 ${m.size}px ${MARK_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.direction = "rtl";
  const lines = textLines(m);
  const lh = m.size * 1.25;
  const top = m.y - ((lines.length - 1) * lh) / 2;
  ctx.lineWidth = m.size * 0.2;
  ctx.strokeStyle = isLight(m.color) ? "rgba(0,0,0,0.75)" : "rgba(255,255,255,0.9)";
  lines.forEach((line, i) => {
    ctx.strokeText(line, m.x, top + i * lh);
    ctx.fillText(line, m.x, top + i * lh);
  });
}

/** The box a text mark covers, in the photograph's pixels — for picking it up. */
export function textBounds(ctx: CanvasRenderingContext2D, m: Extract<Mark, { kind: "text" }>) {
  ctx.save();
  ctx.font = `700 ${m.size}px ${MARK_FONT}`;
  const lines = textLines(m);
  const w = Math.max(...lines.map((l) => ctx.measureText(l).width), m.size);
  ctx.restore();
  const h = lines.length * m.size * 1.25;
  const pad = m.size * 0.4;
  return { x: m.x - w / 2 - pad, y: m.y - h / 2 - pad, w: w + pad * 2, h: h + pad * 2 };
}

/** The topmost text mark under a point, if any. */
export function hitText(ctx: CanvasRenderingContext2D, marks: Mark[], x: number, y: number): number {
  for (let i = marks.length - 1; i >= 0; i--) {
    const m = marks[i];
    if (m.kind !== "text") continue;
    const b = textBounds(ctx, m);
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return i;
  }
  return -1;
}

/** Too small to have been meant: a shape from a tap rather than a drag. */
export function isNegligible(m: Mark, unit: number): boolean {
  if (m.kind === "text") return !m.text.trim();
  if (m.kind === "pen") return false;
  return Math.hypot(m.x2 - m.x1, m.y2 - m.y1) < unit * 4;
}

/** The photograph with its marks, as one JPEG at the photograph's own size. */
export function renderMarked(img: HTMLImageElement, marks: Mark[], quality = 0.86): string {
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(img, 0, 0);
  for (const m of marks) drawMark(ctx, m);
  return canvas.toDataURL("image/jpeg", quality);
}

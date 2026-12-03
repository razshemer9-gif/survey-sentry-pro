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
  /** `x`, `y` is the text's centre; `angle` turns it about it, in radians. */
  | { kind: "text"; color: string; size: number; x: number; y: number; text: string; angle?: number };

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
export function isLight(color: string): boolean {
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
  const top = -((lines.length - 1) * lh) / 2;
  ctx.lineWidth = m.size * 0.2;
  ctx.strokeStyle = isLight(m.color) ? "rgba(0,0,0,0.75)" : "rgba(255,255,255,0.9)";
  ctx.translate(m.x, m.y);
  if (m.angle) ctx.rotate(m.angle);
  lines.forEach((line, i) => {
    ctx.strokeText(line, 0, top + i * lh);
    ctx.fillText(line, 0, top + i * lh);
  });
}

/**
 * The box a text mark covers before it is turned, centred on the text, in
 * the photograph's pixels. Turned by `angle` about its centre, it is the
 * frame the text is picked up by.
 */
export function textBox(ctx: CanvasRenderingContext2D, m: Extract<Mark, { kind: "text" }>): Box {
  ctx.save();
  ctx.font = `700 ${m.size}px ${MARK_FONT}`;
  const lines = textLines(m);
  const w = Math.max(...lines.map((l) => ctx.measureText(l).width), m.size);
  ctx.restore();
  const h = lines.length * m.size * 1.25;
  const pad = m.size * 0.4;
  return { x: m.x - w / 2 - pad, y: m.y - h / 2 - pad, w: w + pad * 2, h: h + pad * 2 };
}

/** The square box a turned text reaches into. */
function textBounds(ctx: CanvasRenderingContext2D, m: Extract<Mark, { kind: "text" }>): Box {
  const b = textBox(ctx, m);
  if (!m.angle) return b;
  const c = Math.abs(Math.cos(m.angle)), s = Math.abs(Math.sin(m.angle));
  const w = b.w * c + b.h * s, h = b.w * s + b.h * c;
  return { x: m.x - w / 2, y: m.y - h / 2, w, h };
}

/** A point in a text's own, unturned frame. */
export function toTextFrame(m: Extract<Mark, { kind: "text" }>, x: number, y: number): { x: number; y: number } {
  if (!m.angle) return { x, y };
  const c = Math.cos(-m.angle), s = Math.sin(-m.angle);
  const dx = x - m.x, dy = y - m.y;
  return { x: m.x + dx * c - dy * s, y: m.y + dx * s + dy * c };
}

/** Whether a point is on a text, turned or not, within `tol`. */
export function onText(ctx: CanvasRenderingContext2D, m: Extract<Mark, { kind: "text" }>, x: number, y: number, tol = 0): boolean {
  const b = textBox(ctx, m);
  const p = toTextFrame(m, x, y);
  return p.x >= b.x - tol && p.x <= b.x + b.w + tol && p.y >= b.y - tol && p.y <= b.y + b.h + tol;
}

/** Too small to have been meant: a shape from a tap rather than a drag. */
export function isNegligible(m: Mark, unit: number): boolean {
  if (m.kind === "text") return !m.text.trim();
  // A tap with the pen is nearly always a finger that meant something else.
  if (m.kind === "pen") {
    const xs = m.points.filter((_, i) => i % 2 === 0), ys = m.points.filter((_, i) => i % 2 === 1);
    return Math.max(...xs) - Math.min(...xs) < unit * 3 && Math.max(...ys) - Math.min(...ys) < unit * 3;
  }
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

// ── Picking a mark up again ─────────────────────────────────────────────────
//
// Until "סיום" the marks are still a list, so any of them can be selected,
// moved, resized, recoloured or deleted. All in the photograph's pixels.

export type Box = { x: number; y: number; w: number; h: number };

/** The box a mark covers, its line weight included. */
export function markBounds(ctx: CanvasRenderingContext2D, m: Mark): Box {
  if (m.kind === "text") return textBounds(ctx, m);
  const xs: number[] = [];
  const ys: number[] = [];
  if (m.kind === "pen") {
    for (let i = 0; i < m.points.length; i += 2) { xs.push(m.points[i]); ys.push(m.points[i + 1]); }
  } else {
    xs.push(m.x1, m.x2); ys.push(m.y1, m.y2);
  }
  const pad = m.kind === "arrow" ? Math.max(m.width * 3, 8) : m.width / 2 + 2;
  const x0 = Math.min(...xs) - pad, y0 = Math.min(...ys) - pad;
  return { x: x0, y: y0, w: Math.max(...xs) + pad - x0, h: Math.max(...ys) + pad - y0 };
}

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/**
 * The topmost mark under a point, within `tol` pixels of it. A line or a
 * stroke is hit near the line itself; a ring or a frame anywhere inside it,
 * which is where a finger lands when it means "that circle".
 */
export function hitMark(ctx: CanvasRenderingContext2D, marks: Mark[], x: number, y: number, tol: number): number {
  for (let i = marks.length - 1; i >= 0; i--) {
    const m = marks[i];
    if (m.kind === "pen") {
      const p = m.points;
      if (p.length <= 2) {
        if (Math.hypot(x - p[0], y - p[1]) <= m.width / 2 + tol) return i;
        continue;
      }
      for (let j = 0; j + 3 < p.length; j += 2) {
        if (distToSegment(x, y, p[j], p[j + 1], p[j + 2], p[j + 3]) <= m.width / 2 + tol) return i;
      }
      continue;
    }
    if (m.kind === "line" || m.kind === "arrow") {
      if (distToSegment(x, y, m.x1, m.y1, m.x2, m.y2) <= m.width / 2 + tol) return i;
      continue;
    }
    if (m.kind === "text") {
      if (onText(ctx, m, x, y, tol)) return i;
      continue;
    }
    const b = markBounds(ctx, m);
    if (x >= b.x - tol && x <= b.x + b.w + tol && y >= b.y - tol && y <= b.y + b.h + tol) return i;
  }
  return -1;
}

export function moveMark(m: Mark, dx: number, dy: number): Mark {
  switch (m.kind) {
    case "pen": return { ...m, points: m.points.map((v, i) => v + (i % 2 ? dy : dx)) };
    case "text": return { ...m, x: m.x + dx, y: m.y + dy };
    default: return { ...m, x1: m.x1 + dx, y1: m.y1 + dy, x2: m.x2 + dx, y2: m.y2 + dy };
  }
}

/**
 * Stretch a mark about a fixed point. The line keeps its weight — a circle
 * drawn bigger is a bigger circle, not a heavier one — but text grows with
 * its box, since for text the size is the point.
 */
export function scaleMark(m: Mark, sx: number, sy: number, ox: number, oy: number): Mark {
  const X = (v: number) => ox + (v - ox) * sx;
  const Y = (v: number) => oy + (v - oy) * sy;
  switch (m.kind) {
    case "pen": return { ...m, points: m.points.map((v, i) => (i % 2 ? Y(v) : X(v))) };
    case "text": return { ...m, x: X(m.x), y: Y(m.y), size: Math.max(4, m.size * sx) };
    default: return { ...m, x1: X(m.x1), y1: Y(m.y1), x2: X(m.x2), y2: Y(m.y2) };
  }
}

/** Shapes that stretch freely; the rest keep their proportions. */
export function stretchesFreely(m: Mark): boolean {
  return m.kind === "rect" || m.kind === "ellipse";
}

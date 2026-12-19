/**
 * "התאמה לתצלום" (owner, 19.12.2026): a contour drawn by a finger on a phone is never exact, so the app looks at the
 * aerial photo itself and moves each side onto the edge it most likely follows: a fence, a kerb, a path, the line
 * where grass meets asphalt. The worker then says whether the result is right; nothing changes without that "yes".
 *
 * How, in plain terms: for every side, try lines near it (shifted up to `search` pixels and turned a few degrees) and
 * score each by how strongly the photo changes ACROSS it, consistently along its length (a real edge), not by random
 * texture (trees, cars). The best line wins only if it is clearly an edge; otherwise the side stays where it was drawn.
 * The new corners are where neighbouring lines meet. A rectangle stays a rectangle.
 *
 * Runs on the phone, on the photo's own pixels: no service, no cost, the same answer every time.
 */
import type { Px } from "./geo";

/** Pixels of the photo, RGBA, covering [x0, x0 + width) × [y0, y0 + height) in photo pixels. */
export interface Raster { x0: number; y0: number; width: number; height: number; data: Uint8ClampedArray }

export interface FitResult {
  px: Px[];
  /** How many sides found an edge to sit on. */
  snapped: number;
  sides: number;
  /** The largest corner move, in photo pixels. */
  maxMove: number;
}

// ── simplify a finger's trace ──

function segDist(p: Px, a: Px, b: Px): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

function dp(pts: Px[], tol: number): Px[] {
  if (pts.length < 3) return pts.slice();
  let worst = 0, at = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = segDist(pts[i], pts[0], pts[pts.length - 1]);
    if (d > worst) { worst = d; at = i; }
  }
  if (worst <= tol) return [pts[0], pts[pts.length - 1]];
  const a = dp(pts.slice(0, at + 1), tol);
  return [...a.slice(0, -1), ...dp(pts.slice(at), tol)];
}

/** Douglas–Peucker: the few corners a traced path really has. A closed trace is split at its two farthest points. */
export function simplify(pts: Px[], tol: number, closed: boolean): Px[] {
  if (pts.length < 3) return pts.slice();
  if (!closed) return dp(pts, tol);
  let far = 0, fd = -1;
  pts.forEach((p, i) => { const d = Math.hypot(p.x - pts[0].x, p.y - pts[0].y); if (d > fd) { fd = d; far = i; } });
  const a = dp(pts.slice(0, far + 1), tol);
  const b = dp([...pts.slice(far), pts[0]], tol);
  const out = [...a.slice(0, -1), ...b.slice(0, -1)];
  return out.length >= 3 ? out : pts.slice(0, 3);
}

/**
 * A closed shape without the corners that sit on a straight line between their neighbours (within `tol`): where a
 * trace began mid-side, or where two sides were fitted onto one edge. Never fewer than three corners.
 */
export function dropStraight(pts: Px[], tol: number): Px[] {
  const out = pts.slice();
  for (let changed = true; changed && out.length > 3;) {
    changed = false;
    for (let i = 0; i < out.length && out.length > 3; i++) {
      const a = out[(i + out.length - 1) % out.length], p = out[i], b = out[(i + 1) % out.length];
      const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy);
      const d = l ? Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / l : Math.hypot(p.x - a.x, p.y - a.y);
      if (d < tol) { out.splice(i, 1); changed = true; break; }
    }
  }
  return out;
}

// ── the photo's edges ──

interface Field { x0: number; y0: number; w: number; h: number; gx: Float32Array; gy: Float32Array }

/** Sobel on each colour, keeping the strongest: grass and asphalt can be equally bright but are never the same colour. */
export function edgeField(r: Raster): Field {
  const { width: w, height: h, data } = r;
  const gx = new Float32Array(w * h), gy = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      let bx = 0, by = 0, bm = -1;
      for (let c = 0; c < 3; c++) {
        const v = (xx: number, yy: number) => data[(yy * w + xx) * 4 + c];
        const sx = (v(x + 1, y - 1) + 2 * v(x + 1, y) + v(x + 1, y + 1)) - (v(x - 1, y - 1) + 2 * v(x - 1, y) + v(x - 1, y + 1));
        const sy = (v(x - 1, y + 1) + 2 * v(x, y + 1) + v(x + 1, y + 1)) - (v(x - 1, y - 1) + 2 * v(x, y - 1) + v(x + 1, y - 1));
        const m = sx * sx + sy * sy;
        if (m > bm) { bm = m; bx = sx; by = sy; }
      }
      gx[y * w + x] = bx;
      gy[y * w + x] = by;
    }
  }
  return { x0: r.x0, y0: r.y0, w, h, gx, gy };
}

function sample(f: Field, a: Float32Array, px: number, py: number): number | null {
  // Photo pixel i covers [i, i+1): its value sits at i + ½.
  const x = px - f.x0 - 0.5, y = py - f.y0 - 0.5;
  if (x < 1 || y < 1 || x >= f.w - 2 || y >= f.h - 2) return null;
  const ix = Math.floor(x), iy = Math.floor(y), tx = x - ix, ty = y - iy, i = iy * f.w + ix;
  return (a[i] * (1 - tx) + a[i + 1] * tx) * (1 - ty) + (a[i + f.w] * (1 - tx) + a[i + f.w + 1] * tx) * ty;
}

/** How much the photo changes across a→b, consistently along it (random texture cancels out). */
function score(f: Field, a: Px, b: Px): number {
  const L = Math.hypot(b.x - a.x, b.y - a.y);
  if (L < 2) return 0;
  const nx = -(b.y - a.y) / L, ny = (b.x - a.x) / L;
  const n = Math.max(8, Math.min(240, Math.round(L * 0.8)));
  let sum = 0, cnt = 0;
  for (let k = 0; k < n; k++) {
    const t = 0.1 + 0.8 * (k / (n - 1));
    const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t;
    const sx = sample(f, f.gx, x, y), sy = sample(f, f.gy, x, y);
    if (sx === null || sy === null) continue;
    sum += sx * nx + sy * ny;
    cnt++;
  }
  return cnt < n / 2 ? 0 : Math.abs(sum / cnt);
}

interface Line { a: Px; b: Px; snapped: boolean }

/** A clear edge: Sobel across a step of ~10 grey levels, the least a fence or a kerb makes on a govmap photo. */
const MIN_EDGE = 40;

function fitSide(f: Field, a: Px, b: Px, search: number): Line {
  const L = Math.hypot(b.x - a.x, b.y - a.y);
  if (L < 4) return { a, b, snapped: false };
  const ux = (b.x - a.x) / L, uy = (b.y - a.y) / L;
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  const maxTurn = Math.min(12 * Math.PI / 180, Math.atan2(search, L / 2));
  const turnStep = Math.max(0.5 / (L / 2), maxTurn / 12);
  const line = (d: number, t: number) => {
    const c = Math.cos(t), s = Math.sin(t);
    const vx = ux * c - uy * s, vy = ux * s + uy * c;
    const cx = mx - vy * d, cy = my + vx * d;
    return { a: { x: cx - vx * L / 2, y: cy - vy * L / 2 }, b: { x: cx + vx * L / 2, y: cy + vy * L / 2 } };
  };
  const rate = (d: number, t: number) => {
    const l = line(d, t);
    // The nearer of two equal edges: the worker drew near the one meant.
    return score(f, l.a, l.b) * (1 - 0.2 * Math.abs(d) / search) * (1 - 0.1 * Math.abs(t) / (maxTurn || 1));
  };
  let best = { s: -1, d: 0, t: 0 };
  // Coarse (1 px, a few degrees), then fine round the best (¼ px).
  for (let t = -maxTurn; t <= maxTurn + 1e-9; t += turnStep)
    for (let d = -search; d <= search + 1e-9; d += 1) { const sc = rate(d, t); if (sc > best.s) best = { s: sc, d, t }; }
  const c0 = best;
  for (let t = c0.t - turnStep; t <= c0.t + turnStep + 1e-9; t += turnStep / 4)
    for (let d = c0.d - 1; d <= c0.d + 1 + 1e-9; d += 0.25) {
      if (Math.abs(d) > search || Math.abs(t) > maxTurn) continue;
      const sc = rate(d, t);
      if (sc > best.s) best = { s: sc, d, t };
    }
  if (best.s < MIN_EDGE) return { a, b, snapped: false };
  return { ...line(best.d, best.t), snapped: true };
}

function meet(l1: Line, l2: Line): Px | null {
  const d1x = l1.b.x - l1.a.x, d1y = l1.b.y - l1.a.y, d2x = l2.b.x - l2.a.x, d2y = l2.b.y - l2.a.y;
  const den = d1x * d2y - d1y * d2x;
  const sin = Math.abs(den) / (Math.hypot(d1x, d1y) * Math.hypot(d2x, d2y));
  if (sin < Math.sin(15 * Math.PI / 180)) return null;
  const t = ((l2.a.x - l1.a.x) * d2y - (l2.a.y - l1.a.y) * d2x) / den;
  return { x: l1.a.x + d1x * t, y: l1.a.y + d1y * t };
}

function onto(p: Px, l: Line): Px {
  const dx = l.b.x - l.a.x, dy = l.b.y - l.a.y, l2 = dx * dx + dy * dy;
  const t = ((p.x - l.a.x) * dx + (p.y - l.a.y) * dy) / l2;
  return { x: l.a.x + dx * t, y: l.a.y + dy * t };
}

/**
 * Moves a drawn shape onto the photo's edges. `search` is how far (photo pixels) a side may move; `rect` keeps four
 * corners square. The raster must cover the shape plus `search` on every side.
 */
export function fitShape(r: Raster, pts: Px[], o: { closed: boolean; search: number; rect?: boolean }): FitResult {
  const n = pts.length;
  const sides = o.closed ? n : n - 1;
  if (sides < 1) return { px: pts.slice(), snapped: 0, sides: 0, maxMove: 0 };
  const f = edgeField(r);
  const lines: Line[] = [];
  for (let i = 0; i < sides; i++) lines.push(fitSide(f, pts[i], pts[(i + 1) % n], o.search));
  const snapped = lines.filter((l) => l.snapped).length;
  if (snapped === 0) return { px: pts.slice(), snapped: 0, sides, maxMove: 0 };

  let out: Px[];
  if (o.rect && o.closed && n === 4) out = squareUp(pts, lines);
  else {
    out = pts.map((p, k) => {
      if (!o.closed && (k === 0 || k === n - 1)) {
        const l = lines[k === 0 ? 0 : sides - 1];
        return l.snapped ? onto(p, l) : p;
      }
      const prev = lines[(k - 1 + sides) % sides], next = lines[k % sides];
      if (!prev.snapped && !next.snapped) return p;
      const m = prev.snapped && next.snapped ? meet(prev, next) : null;
      if (m) return m;
      if (prev.snapped && next.snapped) { const a = onto(p, prev), b = onto(p, next); return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }
      const only = prev.snapped ? prev : next;
      // One side found its edge, the other did not: slide the corner along the unmoved side onto the edge.
      const other = prev.snapped ? next : prev;
      return meet(only, other) ?? onto(p, only);
    });
  }
  // A corner that ran away (two lines meeting far off) stays where it was drawn.
  const limit = o.search * 2.5;
  out = out.map((q, i) => (Math.hypot(q.x - pts[i].x, q.y - pts[i].y) > limit ? pts[i] : q));
  const maxMove = Math.max(...out.map((q, i) => Math.hypot(q.x - pts[i].x, q.y - pts[i].y)));
  return { px: out, snapped, sides, maxMove };
}

/** Four fitted sides back into a rectangle: one angle, the place of each side, corners where they meet. */
function squareUp(pts: Px[], lines: Line[]): Px[] {
  const dir = (l: { a: Px; b: Px }) => Math.atan2(l.b.y - l.a.y, l.b.x - l.a.x);
  const base = dir({ a: pts[0], b: pts[1] });
  // The rectangle's angle: the snapped sides' angles folded onto side 0's, weighted by length.
  let sx = 0, sy = 0;
  lines.forEach((l) => {
    if (!l.snapped) return;
    const w = Math.hypot(l.b.x - l.a.x, l.b.y - l.a.y);
    const t = 4 * (dir(l) - base); // ×4 folds every 90°
    sx += w * Math.cos(t); sy += w * Math.sin(t);
  });
  const ang = base + Math.atan2(sy, sx) / 4;
  const u = { x: Math.cos(ang), y: Math.sin(ang) }, v = { x: -u.y, y: u.x };
  const on = (l: Line, axis: Px) => ((l.a.x + l.b.x) / 2) * axis.x + ((l.a.y + l.b.y) / 2) * axis.y;
  // Sides 0 and 2 run along u (their place is read on v); sides 1 and 3 run along v.
  const v0 = on(lines[0], v), v2 = on(lines[2], v), u1 = on(lines[1], u), u3 = on(lines[3], u);
  const at = (a: number, b: number): Px => ({ x: u.x * a + v.x * b, y: u.y * a + v.y * b });
  // Corner k sits between side k-1 and side k.
  return [at(u3, v0), at(u1, v0), at(u1, v2), at(u3, v2)];
}

/** The photo pixels a fit needs: the shape's box plus the search distance, clamped to the photo. */
export function fitBox(pts: Px[], search: number, w: number, h: number) {
  const pad = search + 4;
  const x0 = Math.max(0, Math.floor(Math.min(...pts.map((p) => p.x)) - pad));
  const y0 = Math.max(0, Math.floor(Math.min(...pts.map((p) => p.y)) - pad));
  const x1 = Math.min(w, Math.ceil(Math.max(...pts.map((p) => p.x)) + pad));
  const y1 = Math.min(h, Math.ceil(Math.max(...pts.map((p) => p.y)) + pad));
  return { x0, y0, width: Math.max(1, x1 - x0), height: Math.max(1, y1 - y0) };
}

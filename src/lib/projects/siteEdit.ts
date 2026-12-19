/**
 * The site map as a game board (owner, 19.12.2026): a stage, a stand or a container is a real-size block that the
 * worker drops on the photo, drags, turns and stretches; a hydrant or an exit is a pin dragged to its place. This is
 * the geometry behind it, in photo pixels; sizes the worker sees are metres (`mpp` = metres per photo pixel).
 */
import type { Px } from "./geo";

/** A block: centre in photo pixels, width and length in metres, angle in degrees (clockwise on the photo). */
export interface Block { c: Px; w: number; l: number; a: number }

const RAD = Math.PI / 180;
const axes = (a: number) => {
  const u = { x: Math.cos(a * RAD), y: Math.sin(a * RAD) };
  return { u, v: { x: -u.y, y: u.x } };
};
/** Corner k: its side on the width (u) and on the length (v). */
const SU = [-1, 1, 1, -1], SV = [-1, -1, 1, 1];

export function blockCorners(b: Block, mpp: number): Px[] {
  const { u, v } = axes(b.a);
  const hw = b.w / mpp / 2, hl = b.l / mpp / 2;
  return SU.map((su, k) => ({ x: b.c.x + u.x * su * hw + v.x * SV[k] * hl, y: b.c.y + u.y * su * hw + v.y * SV[k] * hl }));
}

/** A block from four corners in order (after "fit to photo"). */
export function blockOf(px: Px[], mpp: number): Block {
  const c = { x: px.reduce((s, p) => s + p.x, 0) / 4, y: px.reduce((s, p) => s + p.y, 0) / 4 };
  const w = Math.hypot(px[1].x - px[0].x, px[1].y - px[0].y) * mpp;
  const l = Math.hypot(px[3].x - px[0].x, px[3].y - px[0].y) * mpp;
  return { c, w: round2(w), l: round2(l), a: norm(Math.atan2(px[1].y - px[0].y, px[1].x - px[0].x) / RAD) };
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const norm = (a: number) => ((a % 360) + 360) % 360;

/** Drag corner k to `to`; the opposite corner stays. Never smaller than `min` metres, never turned inside out. */
export function resizeBlock(b: Block, k: number, to: Px, mpp: number, min = 0.5): Block {
  const { u, v } = axes(b.a);
  const fixed = blockCorners(b, mpp)[(k + 2) % 4];
  const dx = to.x - fixed.x, dy = to.y - fixed.y;
  const wpx = Math.max(min / mpp, (dx * u.x + dy * u.y) * SU[k]);
  const lpx = Math.max(min / mpp, (dx * v.x + dy * v.y) * SV[k]);
  return {
    ...b,
    w: round2(wpx * mpp), l: round2(lpx * mpp),
    c: { x: fixed.x + u.x * SU[k] * wpx / 2 + v.x * SV[k] * lpx / 2, y: fixed.y + u.y * SU[k] * wpx / 2 + v.y * SV[k] * lpx / 2 },
  };
}

/** Turn so the turning handle points at `to`; lands on 0°, 45°, 90°… when within 4° of one. */
export function rotateBlock(b: Block, to: Px): Block {
  let a = norm(Math.atan2(to.y - b.c.y, to.x - b.c.x) / RAD + 90);
  const snap = Math.round(a / 45) * 45;
  if (Math.abs(a - snap) < 4) a = norm(snap);
  return { ...b, a: Math.round(a * 10) / 10 };
}

/** Where the turning handle sits: beyond the middle of the top side, `gap` photo pixels out. */
export function rotateHandle(b: Block, mpp: number, gap: number): Px {
  const { v } = axes(b.a);
  const d = b.l / mpp / 2 + gap;
  return { x: b.c.x - v.x * d, y: b.c.y - v.y * d };
}

export function pointInPoly(p: Px, poly: Px[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Distance from p to a line through `pts` (closed: back to the first). */
export function distToPath(p: Px, pts: Px[], closed: boolean): number {
  if (pts.length === 1) return Math.hypot(p.x - pts[0].x, p.y - pts[0].y);
  let best = Infinity;
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
    best = Math.min(best, Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy));
  }
  return best;
}

export function movePts(pts: Px[], dx: number, dy: number): Px[] {
  return pts.map((p) => ({ x: p.x + dx, y: p.y + dy }));
}

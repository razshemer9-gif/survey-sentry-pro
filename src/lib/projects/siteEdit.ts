/**
 * The site map as a game board (owner, 19.12.2026): a stage, a stand or a container is a real-size block; a hydrant
 * or an exit is a pin dragged to its place. A block's size is typed in metres before it lands (owner, 20.12.2026):
 * on the photo it is only moved and turned. This is the geometry behind it, in photo pixels; sizes the worker sees
 * are metres (`mpp` = metres per photo pixel).
 */
import type { Px } from "./geo";
import type { Mark, PhotoFrame } from "./siteMarks";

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

type Box = Pick<PhotoFrame, "z" | "x0" | "y0" | "width" | "height" | "mpp">;

/**
 * The same marks on another photo of the same place (wider or narrower, another zoom): every point keeps its spot
 * on the ground, and a block keeps its size in metres and its angle.
 */
export function reframe(marks: Mark[], from: Box, to: Box): Mark[] {
  const f = (p: Px) => reframePx(p, from, to);
  return marks.map((m) => {
    if (!m.block) return { ...m, px: m.px.map(f) };
    const block = { ...m.block, c: f(m.block.c) };
    return { ...m, block, px: blockCorners(block, to.mpp) };
  });
}

/** One point of one photo on another photo of the same place: the same spot on the ground. */
export function reframePx(p: Px, from: Pick<Box, "z" | "x0" | "y0">, to: Pick<Box, "z" | "x0" | "y0">): Px {
  const k = 2 ** (to.z - from.z);
  return { x: (from.x0 + p.x) * k - to.x0, y: (from.y0 + p.y) * k - to.y0 };
}

/**
 * The photo was dragged so that the screen shows ground past its edge (owner, 20.12.2026: "לגרור קצת את התצלום"):
 * how far to move the photo, in its own pixels, for that ground to come in. Null while the screen shows less than
 * `min` screen pixels past an edge (the bands of a photo narrower than the screen do not count).
 *
 * On a side where the whole photo is on the screen, the photo moves to be centred where the screen is: the worker
 * put the place in the middle. On a side where it is zoomed in, it moves just enough to cover the screen, and a
 * tenth of the photo more, so the next small drag does not ask again.
 */
export function edgeShift(view: { s: number; tx: number; ty: number }, screen: { w: number; h: number },
  photo: { width: number; height: number }, min = 36): Px | null {
  const axis = (t: number, scr: number, len: number) => {
    const v0 = -t / view.s, v1 = (scr - t) / view.s;
    const spare = Math.max(0, (scr - len * view.s) / 2); // the band of a photo narrower than the screen
    const past = Math.max(t - spare, scr - (t + len * view.s) - spare);
    let d = 0;
    if (v1 - v0 >= len) d = (v0 + v1) / 2 - len / 2;
    else if (v0 < 0) d = v0 - len * 0.1;
    else if (v1 > len) d = v1 - len + len * 0.1;
    return { past, d: Math.round(d) };
  };
  const x = axis(view.tx, screen.w, photo.width), y = axis(view.ty, screen.h, photo.height);
  if (Math.max(x.past, y.past) < min) return null;
  return { x: x.d, y: y.d };
}

/**
 * How far a photo of `size` can move by `want` while every point of `keep` stays on it (`margin` pixels in from its
 * edge). `held` when the marks kept it from moving all the way.
 */
export function shiftWithin(want: Px, keep: Px[], size: { width: number; height: number }, margin = 6): { d: Px; held: boolean } {
  if (keep.length === 0) return { d: want, held: false };
  const xs = keep.map((p) => p.x), ys = keep.map((p) => p.y);
  const clamp = (v: number, lo: number, hi: number) => Math.max(Math.min(0, lo), Math.min(Math.max(0, hi), v));
  const d = {
    x: Math.round(clamp(want.x, Math.max(...xs) - size.width + margin, Math.min(...xs) - margin)),
    y: Math.round(clamp(want.y, Math.max(...ys) - size.height + margin, Math.min(...ys) - margin)),
  };
  return { d, held: Math.abs(d.x - want.x) > 1 || Math.abs(d.y - want.y) > 1 };
}

/** Every point of every mark is inside the photo. */
export function inFrame(marks: Mark[], frame: Pick<PhotoFrame, "width" | "height">): boolean {
  return marks.every((m) => m.px.every((p) => p.x >= 0 && p.y >= 0 && p.x <= frame.width && p.y <= frame.height));
}

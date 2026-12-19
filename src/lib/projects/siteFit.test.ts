import { describe, expect, it } from "vitest";
import type { Px } from "./geo";
import { dropStraight, fitBox, fitShape, simplify, type Raster } from "./siteFit";

/** A synthetic aerial photo: `inside` paints the shape, the rest is ground; optional noise like grass and gravel. */
function photo(w: number, h: number, inside: (x: number, y: number) => boolean, o: { a?: number[]; b?: number[]; noise?: number } = {}): Raster {
  const data = new Uint8ClampedArray(w * h * 4);
  const a = o.a ?? [150, 150, 145], b = o.b ?? [96, 128, 80];
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = inside(x + 0.5, y + 0.5) ? a : b;
    const n = o.noise ? (rnd() - 0.5) * o.noise : 0;
    const i = (y * w + x) * 4;
    data[i] = c[0] + n; data[i + 1] = c[1] + n; data[i + 2] = c[2] + n; data[i + 3] = 255;
  }
  return { x0: 0, y0: 0, width: w, height: h, data };
}

const near = (got: Px[], want: Px[], tol: number) => got.forEach((p, i) => {
  expect(Math.hypot(p.x - want[i].x, p.y - want[i].y), `corner ${i}: ${p.x.toFixed(1)},${p.y.toFixed(1)}`).toBeLessThan(tol);
});

function inPoly(poly: Px[]) {
  return (x: number, y: number) => {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i], b = poly[j];
      if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
  };
}

describe("auto-fit: the contour moves onto the edge in the photo", () => {
  it("a rough four-sided contour lands on the paved area's edge", () => {
    const truth = [{ x: 60, y: 50 }, { x: 260, y: 50 }, { x: 260, y: 190 }, { x: 60, y: 190 }];
    const r = photo(320, 240, inPoly(truth), { noise: 24 });
    const drawn = [{ x: 66, y: 44 }, { x: 255, y: 57 }, { x: 266, y: 184 }, { x: 54, y: 196 }];
    const f = fitShape(r, drawn, { closed: true, search: 14 });
    expect(f.snapped).toBe(4);
    near(f.px, truth, 1.2);
  });

  it("a turned, odd-shaped area (five corners) keeps its corners", () => {
    const truth = [{ x: 80, y: 40 }, { x: 250, y: 70 }, { x: 270, y: 180 }, { x: 150, y: 220 }, { x: 50, y: 150 }];
    const r = photo(320, 260, inPoly(truth), { noise: 20 });
    const drawn = truth.map((p, i) => ({ x: p.x + [5, -6, 4, -3, 6][i], y: p.y + [-5, 4, 6, -6, -3][i] }));
    const f = fitShape(r, drawn, { closed: true, search: 14 });
    expect(f.snapped).toBe(5);
    near(f.px, truth, 1.5);
  });

  it("a storage unit stays a rectangle, squared to the photo even when drawn askew", () => {
    const c = { x: 160, y: 120 }, a = 20 * Math.PI / 180;
    const corner = (u: number, v: number) => ({ x: c.x + u * Math.cos(a) - v * Math.sin(a), y: c.y + u * Math.sin(a) + v * Math.cos(a) });
    const truth = [corner(-60, -25), corner(60, -25), corner(60, 25), corner(-60, 25)];
    const r = photo(320, 240, inPoly(truth), { a: [210, 212, 215], noise: 16 });
    const b = a - 6 * Math.PI / 180;
    const askew = (u: number, v: number) => ({ x: c.x + 4 + u * Math.cos(b) - v * Math.sin(b), y: c.y - 3 + u * Math.sin(b) + v * Math.cos(b) });
    const drawn = [askew(-56, -28), askew(57, -28), askew(57, 21), askew(-56, 21)];
    const f = fitShape(r, drawn, { closed: true, search: 12, rect: true });
    near(f.px, truth, 1.5);
    const side = (i: number) => Math.hypot(f.px[(i + 1) % 4].x - f.px[i].x, f.px[(i + 1) % 4].y - f.px[i].y);
    expect(Math.abs(side(0) - side(2))).toBeLessThan(0.01);
    const dot = (f.px[1].x - f.px[0].x) * (f.px[3].x - f.px[0].x) + (f.px[1].y - f.px[0].y) * (f.px[3].y - f.px[0].y);
    expect(Math.abs(dot)).toBeLessThan(0.01);
  });

  it("an access road's edge: an open line snaps onto it", () => {
    const r = photo(300, 200, (_x, y) => y > 100, { a: [90, 90, 95], b: [140, 160, 110], noise: 20 });
    const f = fitShape(r, [{ x: 30, y: 106 }, { x: 150, y: 95 }, { x: 270, y: 104 }], { closed: false, search: 12 });
    expect(f.snapped).toBe(2);
    f.px.forEach((p) => expect(Math.abs(p.y - 100)).toBeLessThan(1));
  });

  it("grass and asphalt of the same brightness still show an edge (colour, not only light)", () => {
    const truth = [{ x: 50, y: 50 }, { x: 200, y: 50 }, { x: 200, y: 150 }, { x: 50, y: 150 }];
    const r = photo(260, 200, inPoly(truth), { a: [120, 120, 120], b: [80, 140, 100] });
    const f = fitShape(r, [{ x: 55, y: 45 }, { x: 196, y: 55 }, { x: 205, y: 146 }, { x: 46, y: 154 }], { closed: true, search: 12 });
    near(f.px, truth, 1.2);
  });

  it("nothing to find (one even surface, or only texture): the drawing stays as it was", () => {
    const flat = photo(200, 200, () => false);
    const drawn = [{ x: 50, y: 50 }, { x: 150, y: 55 }, { x: 145, y: 150 }, { x: 52, y: 148 }];
    expect(fitShape(flat, drawn, { closed: true, search: 12 })).toMatchObject({ px: drawn, snapped: 0 });
    const texture = photo(200, 200, () => false, { noise: 60 });
    const t = fitShape(texture, drawn, { closed: true, search: 12 });
    expect(t.snapped).toBe(0);
    expect(t.px).toEqual(drawn);
  });

  it("an edge farther than the search reach is not grabbed", () => {
    const truth = [{ x: 40, y: 40 }, { x: 260, y: 40 }, { x: 260, y: 200 }, { x: 40, y: 200 }];
    const r = photo(300, 240, inPoly(truth));
    const drawn = [{ x: 90, y: 90 }, { x: 210, y: 90 }, { x: 210, y: 150 }, { x: 90, y: 150 }];
    const f = fitShape(r, drawn, { closed: true, search: 10 });
    expect(f.snapped).toBe(0);
    expect(f.px).toEqual(drawn);
  });
});

describe("a finger's trace becomes a few corners", () => {
  it("a wobbly loop round a square: four corners", () => {
    const pts: Px[] = [];
    const sq = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 80 }, { x: 0, y: 80 }];
    for (let k = 0; k < 4; k++) {
      const a = sq[k], b = sq[(k + 1) % 4];
      for (let t = 0; t < 1; t += 0.05) pts.push({ x: a.x + (b.x - a.x) * t + Math.sin(t * 40) * 1.2, y: a.y + (b.y - a.y) * t + Math.cos(t * 30) * 1.2 });
    }
    const s = simplify(pts, 4, true);
    expect(s.length).toBe(4);
  });

  it("an open path keeps its ends", () => {
    const pts = Array.from({ length: 50 }, (_, i) => ({ x: i * 2, y: i < 25 ? 0 : (i - 25) * 2 }));
    const s = simplify(pts, 2, false);
    expect(s).toHaveLength(3);
    expect(s[0]).toEqual(pts[0]);
    expect(s[2]).toEqual(pts[49]);
  });

  it("the pixels a fit needs: the shape, the reach, inside the photo", () => {
    expect(fitBox([{ x: 10, y: 20 }, { x: 100, y: 80 }], 12, 90, 200)).toEqual({ x0: 0, y0: 4, width: 90, height: 92 });
  });
});

describe("corners on a straight line go", () => {
  it("a trace that began mid-side keeps only the four real corners", () => {
    const sq = [{ x: 50, y: 0.6 }, { x: 100, y: 0 }, { x: 100, y: 80 }, { x: 0, y: 80 }, { x: 0, y: 0 }];
    expect(dropStraight(sq, 2)).toEqual([{ x: 100, y: 0 }, { x: 100, y: 80 }, { x: 0, y: 80 }, { x: 0, y: 0 }]);
  });
  it("a real corner stays, and never fewer than three", () => {
    const tri = [{ x: 0, y: 0 }, { x: 10, y: 0.5 }, { x: 20, y: 0 }];
    expect(dropStraight(tri, 2)).toHaveLength(3);
    const l = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 10 }, { x: 50, y: 10 }, { x: 50, y: 60 }, { x: 0, y: 60 }];
    expect(dropStraight(l, 2)).toEqual(l);
  });
});

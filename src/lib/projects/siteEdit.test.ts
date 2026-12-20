import { describe, expect, it } from "vitest";
import {
  blockCorners, blockOf, distToPath, edgeShift, inFrame, movePts, pointInPoly, reframe, reframePx, rotateBlock, rotateHandle, shiftWithin, type Block,
} from "./siteEdit";
import type { Mark } from "./siteMarks";

const MPP = 0.1; // 10 photo pixels to the metre
const close = (a: number, b: number, tol = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(tol);

describe("a block is real size on the photo", () => {
  const stage: Block = { c: { x: 500, y: 400 }, w: 12, l: 8, a: 0 };

  it("12 × 8 m at 0.1 m a pixel is 120 × 80 pixels round its centre", () => {
    const px = blockCorners(stage, MPP);
    expect(px.map((p) => [Math.round(p.x), Math.round(p.y)])).toEqual([[440, 360], [560, 360], [560, 440], [440, 440]]);
  });

  it("a quarter turn swaps the sides on the photo, the size stays", () => {
    const px = blockCorners({ ...stage, a: 90 }, MPP);
    const xs = px.map((p) => p.x), ys = px.map((p) => p.y);
    close(Math.max(...xs) - Math.min(...xs), 80, 1e-6);
    close(Math.max(...ys) - Math.min(...ys), 120, 1e-6);
  });

  it("corners back to a block give the same block (after fit to photo)", () => {
    const b: Block = { c: { x: 300, y: 200 }, w: 6, l: 2.5, a: 30 };
    const back = blockOf(blockCorners(b, MPP), MPP);
    close(back.c.x, 300); close(back.c.y, 200);
    expect(back.w).toBe(6); expect(back.l).toBe(2.5);
    close(back.a, 30, 1e-6);
  });
});

// Owner, 20.12.2026: how far round the place the photo reaches is changed on the map itself, marks kept.
describe("the same marks on a wider or a narrower photo", () => {
  // 150 m round a point at zoom 19, and 300 m round the same point at zoom 18 (half the pixels to the metre).
  const near = { z: 19, x0: 312000, y0: 211000, width: 1200, height: 1200, mpp: 0.25 };
  const wide = { z: 18, x0: 155700, y0: 105200, width: 1200, height: 1200, mpp: 0.5 };
  const stage: Block = { c: { x: 600, y: 600 }, w: 12, l: 8, a: 30 };
  const marks: Mark[] = [
    { id: "e", kind: "exit", px: [{ x: 100, y: 200 }], text: "1.8" },
    { id: "s", kind: "stage", px: blockCorners(stage, near.mpp), block: stage },
  ];

  it("a pin keeps its spot on the ground", () => {
    const [e] = reframe(marks, near, wide);
    // global pixel (312100, 211200) at zoom 19 is (156050, 105600) at zoom 18
    expect(e.px[0]).toEqual({ x: 156050 - 155700, y: 105600 - 105200 });
    expect(e.text).toBe("1.8");
  });

  it("a block keeps its metres and its angle; on the wider photo it is half the pixels", () => {
    const [, s] = reframe(marks, near, wide);
    expect(s.block).toMatchObject({ w: 12, l: 8, a: 30 });
    close(Math.hypot(s.px[1].x - s.px[0].x, s.px[1].y - s.px[0].y), 12 / 0.5);
    close(Math.hypot(s.px[3].x - s.px[0].x, s.px[3].y - s.px[0].y), 8 / 0.5);
    close(s.block!.c.x, (312000 + 600) / 2 - 155700);
  });

  it("there and back is the same map", () => {
    const back = reframe(reframe(marks, near, wide), wide, near);
    back.forEach((m, i) => m.px.forEach((p, k) => { close(p.x, marks[i].px[k].x); close(p.y, marks[i].px[k].y); }));
  });

  it("knows when a narrower photo would leave a mark outside", () => {
    const tight = { z: 20, x0: 624600, y0: 422600, width: 1200, height: 1200, mpp: 0.125 };
    expect(inFrame(reframe(marks, near, wide), wide)).toBe(true);
    expect(inFrame(reframe(marks, near, tight), tight)).toBe(false); // the exit is 125 m from the middle
    expect(inFrame(reframe([marks[1]], near, tight), tight)).toBe(true);
  });
});

describe("turning by the round handle", () => {
  const b: Block = { c: { x: 0, y: 0 }, w: 4, l: 4, a: 0 };

  it("the handle sits above the block, and pointing it right turns a quarter", () => {
    const h = rotateHandle(b, MPP, 30);
    close(h.x, 0); close(h.y, -50);
    expect(rotateBlock(b, { x: 100, y: 0 }).a).toBe(90);
  });

  it("lands on 45° steps when near one, and stays free otherwise", () => {
    expect(rotateBlock(b, { x: 100, y: -97 }).a).toBe(45);
    const free = rotateBlock(b, { x: 100, y: -60 }).a;
    expect(free).toBeGreaterThan(55); expect(free).toBeLessThan(62);
  });

  it("the handle follows the turn", () => {
    const t = rotateBlock(b, { x: 100, y: 0 });
    const h = rotateHandle(t, MPP, 30);
    close(h.x, 50, 1e-6); close(h.y, 0, 1e-6);
  });
});

describe("hit tests", () => {
  const sq = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
  it("inside or out, and how far from a side", () => {
    expect(pointInPoly({ x: 5, y: 5 }, sq)).toBe(true);
    expect(pointInPoly({ x: 15, y: 5 }, sq)).toBe(false);
    expect(distToPath({ x: 5, y: -3 }, sq, true)).toBe(3);
    expect(distToPath({ x: -4, y: 5 }, sq, true)).toBe(4);
    expect(distToPath({ x: -4, y: 5 }, sq, false)).toBeCloseTo(Math.hypot(4, 5), 6);
    expect(movePts(sq, 2, -1)[2]).toEqual({ x: 12, y: 9 });
  });
});

// Owner, 20.12.2026: the photo opens a little off the place; it is dragged into place.
describe("dragging the photo past its edge", () => {
  const screen = { w: 400, h: 600 };
  const photo = { width: 800, height: 800 };
  const fit = { s: 0.5, tx: 0, ty: 100 }; // the whole photo, a band above and below it

  it("the whole photo on the screen, untouched: nothing to fetch, the bands do not count", () => {
    expect(edgeShift(fit, screen, photo)).toBeNull();
  });

  it("a small drag is nothing; past the edge, the photo comes centred where the screen is", () => {
    expect(edgeShift({ ...fit, tx: 20 }, screen, photo)).toBeNull();
    // 100 screen px to the right = 200 photo px: the photo moves 200 px west.
    expect(edgeShift({ ...fit, tx: 100 }, screen, photo)).toEqual({ x: -200, y: 0 });
    // Up by 60 into the lower band: 120 px south.
    expect(edgeShift({ ...fit, ty: 40 }, screen, photo)).toEqual({ x: 0, y: 120 });
  });

  it("zoomed in at the edge: just enough to cover the screen, and a tenth of the photo more", () => {
    // At 2x the screen shows 200 × 300 photo px; here from x = -50 (50 px past the west edge).
    const v = { s: 2, tx: 100, ty: -400 };
    expect(edgeShift(v, screen, photo)).toEqual({ x: -130, y: 0 });
    // Zoomed in, inside the photo: nothing.
    expect(edgeShift({ s: 2, tx: -400, ty: -400 }, screen, photo)).toBeNull();
  });

  it("a mark keeps the photo from leaving it behind; without marks it goes all the way", () => {
    expect(shiftWithin({ x: 200, y: 0 }, [], photo)).toEqual({ d: { x: 200, y: 0 }, held: false });
    // A mark 100 px from the west edge: the photo can go 94 px east at most (6 px margin).
    expect(shiftWithin({ x: 200, y: 0 }, [{ x: 100, y: 400 }], photo)).toEqual({ d: { x: 94, y: 0 }, held: true });
    // West it goes as far as asked: the mark only moves further in.
    expect(shiftWithin({ x: -200, y: 0 }, [{ x: 100, y: 400 }], photo)).toEqual({ d: { x: -200, y: 0 }, held: false });
    // A mark on the very edge: it does not move that way at all (never pushed backwards).
    expect(shiftWithin({ x: 50, y: 0 }, [{ x: 0, y: 400 }], photo).d.x).toBe(0);
  });

  it("a point keeps its ground spot from photo to photo", () => {
    expect(reframePx({ x: 10, y: 20 }, { z: 19, x0: 1000, y0: 2000 }, { z: 19, x0: 1100, y0: 1950 })).toEqual({ x: -90, y: 70 });
    expect(reframePx({ x: 10, y: 20 }, { z: 19, x0: 1000, y0: 2000 }, { z: 18, x0: 500, y0: 1000 })).toEqual({ x: 5, y: 10 });
  });
});

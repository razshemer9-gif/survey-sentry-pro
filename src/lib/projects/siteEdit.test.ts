import { describe, expect, it } from "vitest";
import { blockCorners, blockOf, distToPath, movePts, pointInPoly, resizeBlock, rotateBlock, rotateHandle, type Block } from "./siteEdit";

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

describe("stretching by a corner", () => {
  const b: Block = { c: { x: 500, y: 400 }, w: 12, l: 8, a: 0 };

  it("the opposite corner stays put", () => {
    const r = resizeBlock(b, 2, { x: 600, y: 460 }, MPP);
    expect(r.w).toBe(16); expect(r.l).toBe(10);
    const px = blockCorners(r, MPP);
    close(px[0].x, 440); close(px[0].y, 360);
  });

  it("never smaller than half a metre, never inside out", () => {
    const r = resizeBlock(b, 2, { x: 300, y: 100 }, MPP);
    expect(r.w).toBe(0.5); expect(r.l).toBe(0.5);
  });

  it("works on a turned block too", () => {
    const t: Block = { ...b, a: 90 };
    const before = blockCorners(t, MPP);
    const r = resizeBlock(t, 1, { x: before[1].x, y: before[1].y + 20 }, MPP);
    expect(r.w).toBe(14); expect(r.l).toBe(8);
    const after = blockCorners(r, MPP);
    close(after[3].x, before[3].x); close(after[3].y, before[3].y);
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

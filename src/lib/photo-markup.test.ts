import { describe, expect, it } from "vitest";
import { hitMark, isNegligible, Mark, markBounds, moveMark, scaleMark } from "./photo-markup";

// Only text measures; the shapes never touch the context.
const ctx = { save() {}, restore() {}, measureText: (s: string) => ({ width: s.length * 10 }), font: "" } as unknown as CanvasRenderingContext2D;

const ring: Mark = { kind: "ellipse", color: "#f00", width: 4, x1: 100, y1: 100, x2: 200, y2: 160 };
const arrow: Mark = { kind: "arrow", color: "#f00", width: 4, x1: 0, y1: 0, x2: 100, y2: 0 };
const stroke: Mark = { kind: "pen", color: "#f00", width: 4, points: [0, 50, 50, 50, 100, 50] };

describe("hitMark", () => {
  it("finds a ring anywhere inside it", () => {
    expect(hitMark(ctx, [ring], 150, 130, 5)).toBe(0);
    expect(hitMark(ctx, [ring], 300, 300, 5)).toBe(-1);
  });

  it("finds a line or a stroke only near the line", () => {
    expect(hitMark(ctx, [arrow], 50, 4, 5)).toBe(0);
    expect(hitMark(ctx, [arrow], 50, 30, 5)).toBe(-1);
    expect(hitMark(ctx, [stroke], 70, 55, 5)).toBe(0);
    expect(hitMark(ctx, [stroke], 70, 80, 5)).toBe(-1);
  });

  it("prefers the mark on top", () => {
    const frame: Mark = { kind: "rect", color: "#00f", width: 4, x1: 90, y1: 90, x2: 210, y2: 170 };
    expect(hitMark(ctx, [ring, frame], 150, 130, 5)).toBe(1);
  });
});

describe("moving and scaling", () => {
  it("moves every kind of mark by the same amount", () => {
    expect(moveMark(ring, 10, -5)).toMatchObject({ x1: 110, y1: 95, x2: 210, y2: 155 });
    expect((moveMark(stroke, 1, 2) as Extract<Mark, { kind: "pen" }>).points).toEqual([1, 52, 51, 52, 101, 52]);
  });

  it("scales about a fixed point and keeps the line weight", () => {
    const big = scaleMark(ring, 2, 2, 100, 100);
    expect(big).toMatchObject({ x1: 100, y1: 100, x2: 300, y2: 220, width: 4 });
  });

  it("grows text with its box", () => {
    const t: Mark = { kind: "text", color: "#fff", size: 20, x: 50, y: 50, text: "סדק" };
    expect(scaleMark(t, 1.5, 1.5, 0, 0)).toMatchObject({ x: 75, y: 75, size: 30 });
  });

  it("bounds a mark with room for its weight", () => {
    const b = markBounds(ctx, ring);
    expect(b.x).toBeLessThan(100);
    expect(b.x + b.w).toBeGreaterThan(200);
  });
});

describe("isNegligible", () => {
  it("drops a tap with the pen but keeps a stroke", () => {
    expect(isNegligible({ kind: "pen", color: "#f00", width: 4, points: [10, 10, 11, 11] }, 3)).toBe(true);
    expect(isNegligible({ kind: "pen", color: "#f00", width: 4, points: [10, 10, 30, 12] }, 3)).toBe(false);
  });

  it("drops a shape that was tapped rather than dragged", () => {
    expect(isNegligible({ ...ring, x2: 102, y2: 101 }, 3)).toBe(true);
    expect(isNegligible(ring, 3)).toBe(false);
  });
});

describe("turned text", () => {
  // 10 letters at 10px: a box of 100 + padding, across; 25 + padding, down.
  const level: Mark = { kind: "text", color: "#fff", size: 20, x: 200, y: 200, text: "סדקסדקסדקס" };
  const upright: Mark = { ...level, angle: Math.PI / 2 };

  it("is picked up along its own length, not the level one", () => {
    expect(hitMark(ctx, [level], 250, 200, 0)).toBe(0);
    expect(hitMark(ctx, [level], 200, 250, 0)).toBe(-1);
    expect(hitMark(ctx, [upright], 200, 250, 0)).toBe(0);
    expect(hitMark(ctx, [upright], 250, 200, 0)).toBe(-1);
  });

  it("is bounded by the box it turns into", () => {
    const a = markBounds(ctx, level), b = markBounds(ctx, upright);
    expect(b.w).toBeCloseTo(a.h);
    expect(b.h).toBeCloseTo(a.w);
    expect(b.x + b.w / 2).toBeCloseTo(200);
  });
});

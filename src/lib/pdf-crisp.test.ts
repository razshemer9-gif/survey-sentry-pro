import { describe, expect, it } from "vitest";
import { containRect, withinSlice } from "./pdf-crisp";

describe("containRect", () => {
  it("fills a box that already has the image's proportions", () => {
    expect(containRect({ x: 10, y: 20, w: 200, h: 100 }, 1200, 600)).toEqual({ x: 10, y: 20, w: 200, h: 100 });
  });

  it("centres an image narrower than its box", () => {
    expect(containRect({ x: 0, y: 0, w: 200, h: 100 }, 100, 100)).toEqual({ x: 50, y: 0, w: 100, h: 100 });
  });

  it("leaves the box alone when the image has no size yet", () => {
    expect(containRect({ x: 1, y: 2, w: 3, h: 4 }, 0, 0)).toEqual({ x: 1, y: 2, w: 3, h: 4 });
  });
});

describe("withinSlice", () => {
  it("takes an image wholly on the page", () => {
    expect(withinSlice({ x: 0, y: 1100, w: 200, h: 80 }, 1000, 500)).toBe(true);
  });

  it("leaves one a page break cuts through to the page's picture", () => {
    expect(withinSlice({ x: 0, y: 1450, w: 200, h: 80 }, 1000, 500)).toBe(false);
    expect(withinSlice({ x: 0, y: 980, w: 200, h: 80 }, 1000, 500)).toBe(false);
  });
});

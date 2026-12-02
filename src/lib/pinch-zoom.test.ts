import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PINCH_ZOOM_CLASS, VIEWPORT_ZOOMABLE, allowPinchZoom } from "./pinch-zoom";

const LOCKED = "width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no";
const viewport = () => document.querySelector('meta[name="viewport"]')!.getAttribute("content");

describe("pinch-to-zoom on the report editor", () => {
  beforeEach(() => {
    document.head.innerHTML = `<meta name="viewport" content="${LOCKED}">`;
    document.documentElement.className = "eng-ui";
  });
  afterEach(() => { document.head.innerHTML = ""; });

  it("lets the page zoom while the editor is open", () => {
    allowPinchZoom();
    expect(viewport()).toBe(VIEWPORT_ZOOMABLE);
    expect(viewport()).not.toMatch(/user-scalable|maximum-scale/);
    expect(document.documentElement.classList.contains(PINCH_ZOOM_CLASS)).toBe(true);
  });

  it("puts the app's own setting back on the way out", () => {
    const close = allowPinchZoom();
    close();
    expect(viewport()).toBe(LOCKED);
    expect(document.documentElement.classList.contains(PINCH_ZOOM_CLASS)).toBe(false);
    // The page's other classes are left alone.
    expect(document.documentElement.classList.contains("eng-ui")).toBe(true);
  });

  it("does nothing harmful on a page with no viewport tag", () => {
    document.head.innerHTML = "";
    const close = allowPinchZoom();
    expect(() => close()).not.toThrow();
  });
});

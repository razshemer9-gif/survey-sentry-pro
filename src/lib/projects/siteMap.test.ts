import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PhotoFrame } from "./siteMarks";

const h = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/lib/supabase", () => ({ supabase: { functions: { invoke: h.invoke } } }));

import { frameFor, shiftedFrame, shiftPhoto, type Photo } from "./siteMap";
import { pxToWgs } from "./geo";

// Owner, 20.12.2026: "can the photo be dragged a little? sometimes it opens not quite on the place".
const AT = { lat: 32.08, lon: 34.78 };
const frame: PhotoFrame = {
  provider: "govmap", layer: "orto", ...frameFor(AT, 150, 19),
  centre: { ...AT, E: 180000, N: 665000 }, locatedBy: "address", gpsAccuracyM: null, query: "הרצל 13 תל אביב",
};

const drawn: unknown[][] = [];
const restore: (() => void)[] = [];
beforeAll(() => {
  const ctx = new Proxy({}, {
    get: (_t, key) => (key === "drawImage" ? (...a: unknown[]) => { drawn.push(a); } : () => undefined),
    set: () => true,
  });
  const gc = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = (() => ctx) as unknown as typeof gc;
  restore.push(() => { HTMLCanvasElement.prototype.getContext = gc; });
});
afterAll(() => restore.forEach((f) => f()));
beforeEach(() => {
  drawn.length = 0;
  h.invoke.mockReset();
  // govmap has none of the tiles here: each one asked for comes back empty (and is counted).
  h.invoke.mockImplementation(async (_fn: string, { body }: { body: { tiles: number[][] } }) => ({
    data: { tiles: body.tiles.map(([z, x, y]) => ({ z, x, y, jpg: null })) }, error: null,
  }));
});
const asked = () => h.invoke.mock.calls.flatMap((c) => (c[1] as { body: { tiles: number[][] } }).body.tiles);
const tilesOf = (f: Pick<PhotoFrame, "x0" | "y0" | "width" | "height">) =>
  (Math.floor((f.x0 + f.width - 1) / 256) - Math.floor(f.x0 / 256) + 1) * (Math.floor((f.y0 + f.height - 1) / 256) - Math.floor(f.y0 / 256) + 1);

describe("the photo moved by a drag", () => {
  it("the same zoom and size round a new centre; how the place was found stays", () => {
    const to = shiftedFrame(frame, { x: 300, y: -100 });
    expect([to.x0, to.y0, to.width, to.height, to.z]).toEqual([frame.x0 + 300, frame.y0 - 100, frame.width, frame.height, 19]);
    const c = pxToWgs({ x: to.x0 + to.width / 2, y: to.y0 + to.height / 2 }, 19);
    expect(to.centre.lat).toBeCloseTo(c.lat, 9);
    expect(to.centre.lon).toBeCloseTo(c.lon, 9);
    expect(to.centre.lon).toBeGreaterThan(AT.lon);
    expect(to.centre.E).toBeGreaterThan(170000); // ITM too
    expect([to.locatedBy, to.query]).toEqual(["address", "הרצל 13 תל אביב"]);
  });

  it("keeps what the photo already showed and asks govmap only for the new ground", async () => {
    const canvas = document.createElement("canvas");
    canvas.width = frame.width; canvas.height = frame.height;
    const photo: Photo = { canvas, frame, missing: 0, total: tilesOf(frame) };
    const to = shiftedFrame(frame, { x: 300, y: 0 });
    const got = await shiftPhoto(photo, to);

    expect(got.frame).toBe(to);
    expect([got.canvas.width, got.canvas.height]).toEqual([to.width, to.height]);
    // The old photo is drawn in, 300 px to the west of the new one's corner.
    expect(drawn[0]).toEqual([canvas, -300, 0]);
    // Only the tiles with new ground on them: far fewer than the whole photo.
    const list = asked();
    expect(list.length).toBe(got.total);
    expect(list.length).toBeLessThan(tilesOf(to) / 2);
    // Each one brings ground east of the old photo.
    expect(list.every(([z, x]) => z === 19 && (x + 1) * 256 > frame.x0 + frame.width)).toBe(true);
  });
});

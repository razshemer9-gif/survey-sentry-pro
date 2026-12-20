/**
 * The govmap photo for the site map: address search and a stitched aerial photo round a point, through the site-map
 * function (govmap answers only its own pages). The photo is drawn on a canvas, so its pixels and its ground frame are
 * known exactly: every mark is turned into ITM from them.
 */
import { supabase } from "@/lib/supabase";
import { metresPerPx, mercToWgs, pxToWgs, wgsToItm, wgsToPx, type Itm, type LatLon, type Px } from "./geo";
import type { PhotoFrame } from "./siteMarks";

export const LAYER = "orto2025me_update";

export interface Place { text: string; type: string; at: LatLon }

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("site-map", { body });
  if (error) {
    let msg = error.message;
    try {
      const ctx = (error as { context?: Response }).context;
      const j = ctx ? await ctx.json() : null;
      if (j?.error) msg = j.error;
    } catch { /* keep the first message */ }
    throw new Error(msg);
  }
  return data as T;
}

export async function searchPlaces(q: string): Promise<Place[]> {
  const r = await call<{ results: { text: string; type: string; x: number; y: number }[] }>({ action: "search", q });
  return (r.results ?? []).map((p) => ({ text: p.text, type: p.type, at: mercToWgs(p.x, p.y) }));
}

/** How far round the point, in metres, and the zoom that keeps the photo between 1,200 and 1,600 px across. */
export const RADII = [
  { r: 75, z: 20, label: "75 מ'" },
  { r: 100, z: 20, label: "100 מ'" },
  { r: 150, z: 19, label: "150 מ'" },
  { r: 200, z: 19, label: "200 מ'" },
  { r: 300, z: 18, label: "300 מ'" },
  { r: 600, z: 17, label: "600 מ'" },
] as const;

/** Where a photo sits and how big it is: enough to move a mark from one photo of a place to another. */
export type FrameBox = Pick<PhotoFrame, "z" | "x0" | "y0" | "width" | "height" | "mpp">;

/** The frame of the photo round `at`, `radius` metres each way at zoom `z`: known before a single tile is fetched. */
export function frameFor(at: LatLon, radius: number, z: number): FrameBox {
  const c = wgsToPx(at, z);
  const mpp = metresPerPx(at.lat, z);
  const half = radius / mpp;
  const x0 = Math.floor(c.x - half), y0 = Math.floor(c.y - half);
  return { z, x0, y0, width: Math.ceil(c.x + half) - x0, height: Math.ceil(c.y + half) - y0, mpp };
}

/** How far round its centre a photo reaches, in whole metres. */
export const reachOf = (f: Pick<PhotoFrame, "width" | "mpp">): number => Math.round((f.width * f.mpp) / 2);

export interface Photo {
  canvas: HTMLCanvasElement;
  frame: PhotoFrame;
  missing: number;
  total: number;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => reject(new Error("tile"));
    im.src = src;
  });
}

/**
 * The tiles under a box of global pixels at zoom `z`, drawn on one canvas. A tile govmap does not have stays grey.
 * With `have` (a photo already drawn at the same zoom), what it covers is copied from it, and only the tiles that
 * bring new ground are fetched.
 */
async function paint(z: number, x0: number, y0: number, width: number, height: number,
  onProgress?: (done: number, total: number) => void,
  have?: { canvas: HTMLCanvasElement; x0: number; y0: number }): Promise<{ canvas: HTMLCanvasElement; missing: number; total: number }> {
  const x1 = x0 + width, y1 = y0 + height;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#d4d4d8";
  g.fillRect(0, 0, canvas.width, canvas.height);
  if (have) g.drawImage(have.canvas, have.x0 - x0, have.y0 - y0);
  // A tile is held when all of it that falls on the new photo is on the old one.
  const held = (tx: number, ty: number) => !!have
    && Math.max(tx * 256, x0) >= have.x0 && Math.max(ty * 256, y0) >= have.y0
    && Math.min((tx + 1) * 256, x1) <= have.x0 + have.canvas.width && Math.min((ty + 1) * 256, y1) <= have.y0 + have.canvas.height;

  const list: [number, number, number][] = [];
  for (let tx = Math.floor(x0 / 256); tx <= Math.floor((x1 - 1) / 256); tx++)
    for (let ty = Math.floor(y0 / 256); ty <= Math.floor((y1 - 1) / 256); ty++) if (!held(tx, ty)) list.push([z, tx, ty]);

  let done = 0, missing = 0;
  onProgress?.(0, list.length);
  const batches: [number, number, number][][] = [];
  for (let i = 0; i < list.length; i += 16) batches.push(list.slice(i, i + 16));
  // Two batches at a time: quick on a good line, gentle on a weak one.
  for (let i = 0; i < batches.length; i += 2) {
    await Promise.all(batches.slice(i, i + 2).map(async (b) => {
      const r = await call<{ tiles: { z: number; x: number; y: number; jpg: string | null }[] }>({ action: "tiles", tiles: b });
      for (const t of r.tiles) {
        if (t.jpg) {
          try {
            const im = await loadImage(`data:image/jpeg;base64,${t.jpg}`);
            g.drawImage(im, t.x * 256 - x0, t.y * 256 - y0);
          } catch { missing++; }
        } else missing++;
        done++;
      }
      onProgress?.(done, list.length);
    }));
  }
  return { canvas, missing, total: list.length };
}

/**
 * The aerial photo round `at`: `radius` metres each way at zoom `z`. Tiles come 16 at a time; a tile govmap does not
 * have stays grey and is counted in `missing`.
 */
export async function fetchPhoto(at: LatLon, radius: number, z: number, onProgress?: (done: number, total: number) => void,
  locatedBy: PhotoFrame["locatedBy"] = "gps", gpsAccuracyM: number | null = null, query: string | null = null): Promise<Photo> {
  const f = frameFor(at, radius, z);
  const p = await paint(z, f.x0, f.y0, f.width, f.height, onProgress);
  const ci = wgsToItm(at);
  return { ...p, frame: { provider: "govmap", layer: LAYER, ...f, centre: { ...at, ...ci }, locatedBy, gpsAccuracyM, query } };
}

/**
 * The same photo again, for a map that was saved: the very frame it was marked on, so every mark falls on the pixel
 * it was put on.
 */
export async function fetchPhotoFrame(frame: PhotoFrame, onProgress?: (done: number, total: number) => void): Promise<Photo> {
  const p = await paint(frame.z, frame.x0, frame.y0, frame.width, frame.height, onProgress);
  return { ...p, frame };
}

/**
 * The same photo moved `d` of its pixels (the worker dragged it): the same zoom and size, round a new centre. How
 * the place was found stays as it was.
 */
export function shiftedFrame(frame: PhotoFrame, d: Px): PhotoFrame {
  const x0 = frame.x0 + d.x, y0 = frame.y0 + d.y;
  const at = pxToWgs({ x: x0 + frame.width / 2, y: y0 + frame.height / 2 }, frame.z);
  return { ...frame, x0, y0, mpp: metresPerPx(at.lat, frame.z), centre: { ...at, ...wgsToItm(at) } };
}

/** The photo on the frame `to` (moved, same zoom): what the photo already shows is kept, only the new ground is fetched. */
export async function shiftPhoto(photo: Photo, to: PhotoFrame, onProgress?: (done: number, total: number) => void): Promise<Photo> {
  const from = photo.frame;
  const have = from.z === to.z ? { canvas: photo.canvas, x0: from.x0, y0: from.y0 } : undefined;
  const p = await paint(to.z, to.x0, to.y0, to.width, to.height, onProgress, have);
  return { ...p, frame: to };
}

/** One govmap tile, for the sharper layer drawn over the photo when the worker zooms in. */
export interface Tile { z: number; x: number; y: number; img: HTMLImageElement | null }

/** Tiles by [z, x, y], 16 to a request (the site-map function's limit); a tile govmap lacks comes back empty. */
export async function fetchTiles(list: [number, number, number][]): Promise<Tile[]> {
  const out: Tile[] = [];
  for (let i = 0; i < list.length; i += 16) {
    const r = await call<{ tiles: { z: number; x: number; y: number; jpg: string | null }[] }>({ action: "tiles", tiles: list.slice(i, i + 16) });
    for (const t of r.tiles) {
      let img: HTMLImageElement | null = null;
      if (t.jpg) { try { img = await loadImage(`data:image/jpeg;base64,${t.jpg}`); } catch { img = null; } }
      out.push({ z: t.z, x: t.x, y: t.y, img });
    }
  }
  return out;
}

/**
 * The tiles that show the visible part of the photo sharper: one zoom step per doubling of the on-screen scale, up to
 * govmap's 20, and never more than `max` tiles (a step less when that is too many). Null when the photo is sharp enough.
 */
export function sharpTiles(frame: Pick<PhotoFrame, "x0" | "y0" | "z" | "width" | "height">, view: { s: number; tx: number; ty: number },
  screen: { w: number; h: number }, max = 48): [number, number, number][] | null {
  if (view.s < 1.4 || frame.z >= 20) return null;
  const px0 = Math.max(0, -view.tx / view.s), py0 = Math.max(0, -view.ty / view.s);
  const px1 = Math.min(frame.width, (screen.w - view.tx) / view.s), py1 = Math.min(frame.height, (screen.h - view.ty) / view.s);
  if (px1 <= px0 || py1 <= py0) return null;
  for (let zt = Math.min(20, frame.z + Math.max(1, Math.round(Math.log2(view.s)))); zt > frame.z; zt--) {
    const k = 2 ** (zt - frame.z);
    const tx0 = Math.floor((frame.x0 + px0) * k / 256), tx1 = Math.floor(((frame.x0 + px1) * k - 1) / 256);
    const ty0 = Math.floor((frame.y0 + py0) * k / 256), ty1 = Math.floor(((frame.y0 + py1) * k - 1) / 256);
    if ((tx1 - tx0 + 1) * (ty1 - ty0 + 1) > max) continue;
    const list: [number, number, number][] = [];
    for (let x = tx0; x <= tx1; x++) for (let y = ty0; y <= ty1; y++) list.push([zt, x, y]);
    return list;
  }
  return null;
}

/** Photo pixel -> WGS84 / ITM, for this photo's frame. */
export function frameFns(frame: Pick<PhotoFrame, "x0" | "y0" | "z">) {
  const toWgs = (p: Px): LatLon => pxToWgs({ x: frame.x0 + p.x, y: frame.y0 + p.y }, frame.z);
  const toItm = (p: Px): Itm => wgsToItm(toWgs(p));
  const fromWgs = (g: LatLon): Px => { const q = wgsToPx(g, frame.z); return { x: q.x - frame.x0, y: q.y - frame.y0 }; };
  return { toWgs, toItm, fromWgs };
}

/** The phone's place, once. */
export function myPlace(): Promise<{ at: LatLon; accuracy: number }> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject(new Error("הדפדפן לא נותן מיקום")); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ at: { lat: p.coords.latitude, lon: p.coords.longitude }, accuracy: p.coords.accuracy }),
      (e) => reject(new Error(e.code === 1 ? "אין הרשאה למיקום. אפשר לאשר בהגדרות הדפדפן, או לחפש כתובת" : "לא התקבל מיקום. נסו שוב או חפשו כתובת")),
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 10_000 },
    );
  });
}

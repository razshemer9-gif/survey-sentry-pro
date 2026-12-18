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

/** How far round the point, in metres, and the zoom that keeps the photo near 1,200 px across. */
export const RADII = [
  { r: 75, z: 20, label: "75 מ'" },
  { r: 150, z: 19, label: "150 מ'" },
  { r: 300, z: 18, label: "300 מ'" },
  { r: 600, z: 17, label: "600 מ'" },
] as const;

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
 * The aerial photo round `at`: `radius` metres each way at zoom `z`. Tiles come 16 at a time; a tile govmap does not
 * have stays grey and is counted in `missing`.
 */
export async function fetchPhoto(at: LatLon, radius: number, z: number, onProgress?: (done: number, total: number) => void,
  locatedBy: PhotoFrame["locatedBy"] = "gps", gpsAccuracyM: number | null = null, query: string | null = null): Promise<Photo> {
  const c = wgsToPx(at, z);
  const half = radius / metresPerPx(at.lat, z);
  const x0 = Math.floor(c.x - half), y0 = Math.floor(c.y - half), x1 = Math.ceil(c.x + half), y1 = Math.ceil(c.y + half);
  const canvas = document.createElement("canvas");
  canvas.width = x1 - x0;
  canvas.height = y1 - y0;
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#d4d4d8";
  g.fillRect(0, 0, canvas.width, canvas.height);

  const list: [number, number, number][] = [];
  for (let tx = Math.floor(x0 / 256); tx <= Math.floor((x1 - 1) / 256); tx++)
    for (let ty = Math.floor(y0 / 256); ty <= Math.floor((y1 - 1) / 256); ty++) list.push([z, tx, ty]);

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
  const ci = wgsToItm(at);
  return {
    canvas,
    missing,
    total: list.length,
    frame: {
      provider: "govmap", layer: LAYER, z, x0, y0, width: canvas.width, height: canvas.height,
      mpp: metresPerPx(at.lat, z), centre: { ...at, ...ci }, locatedBy, gpsAccuracyM, query,
    },
  };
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

/** The project's files a plan can be marked on: the uploaded plans and the saved govmap photos (PDF or picture). */
export const sheetFiles = <F extends { role: string; mime_type: string | null; original_name: string }>(files: F[]): F[] =>
  files.filter((f) => (f.role === "base" || f.role === "aerial")
    && ((f.mime_type ?? "").startsWith("image/") || f.mime_type === "application/pdf" || /\.(jpe?g|png|heic|webp|pdf)$/i.test(f.original_name)));

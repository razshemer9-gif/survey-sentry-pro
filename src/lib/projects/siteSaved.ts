/**
 * Going back to a site map that was already saved (owner, 20.12.2026: "I pressed save by mistake and could not go
 * back to mark the rest").
 *
 * Saving the map leaves three files in the project: the aerial photo, the photo with the marks drawn on it, and the
 * marks themselves with their coordinates (see SiteMapper). That last file holds everything the board needs to open
 * again exactly as it was: where the photo sits on the ground, and every mark in the photo's own pixels. So the
 * saved file is the map; nothing else has to be remembered.
 *
 * Saving again does not make a second map. The photo stays, the marks get the next version on it, and the version
 * they replace is taken out where the office has not collected it yet.
 */
import type { ProjectFile } from "./api";
import type { Px } from "./geo";
import { blockOf } from "./siteEdit";
import { kindsOf, minPoints, SCHEMA, type Mark, type PhotoFrame } from "./siteMarks";

/** The note on the picture of a saved map. It tells that picture from a free-hand marking on the same photo. */
export const MAP_PICTURE_NOTE = "סימון שטח על תצלום govmap";

export interface SavedMap {
  /** The aerial photo the marks sit on. */
  aerial: ProjectFile;
  /** The newest marks on it. */
  json: ProjectFile;
  /** The picture of those marks, when it is still in the project. */
  picture: ProjectFile | null;
  version: number;
  /** Earlier versions on the same photo. */
  older: ProjectFile[];
  /** The version the next save gets: above every marking on this photo, the map's or a free-hand one. */
  next: number;
  /** How many marks the newest file holds, by its note. Null when the note does not say. */
  count: number | null;
}

const version = (f: ProjectFile) => f.markup_version ?? 1;
const isMapPicture = (f: ProjectFile) => f.role === "markup_png" && (f.note ?? "").startsWith(MAP_PICTURE_NOTE);

/** The site maps saved in this project, the newest first. */
export function savedMaps(files: ProjectFile[]): SavedMap[] {
  const live = files.filter((f) => f.transfer_state !== "cancelled");
  const out: SavedMap[] = [];
  for (const aerial of live) {
    if (aerial.role !== "aerial") continue;
    const kids = live.filter((f) => f.parent_file_id === aerial.id);
    const jsons = kids.filter((f) => f.role === "markup_json")
      .sort((a, b) => version(b) - version(a) || b.created_at.localeCompare(a.created_at));
    const json = jsons[0];
    if (!json) continue;
    const pictures = kids.filter(isMapPicture);
    const picture = pictures.find((f) => version(f) === version(json)) ?? null;
    const count = /^(\d+)\s/.exec(json.note ?? "");
    out.push({
      aerial, json, picture,
      version: version(json),
      older: [...jsons.slice(1), ...pictures.filter((f) => f.id !== picture?.id)],
      next: Math.max(0, ...kids.map(version)) + 1,
      count: count ? Number(count[1]) : null,
    });
  }
  return out.sort((a, b) => b.json.created_at.localeCompare(a.json.created_at));
}

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/**
 * The board's state back from a saved marks file: the photo's frame and the marks in its pixels. Null when the file
 * is not one of ours, or cannot place a photo. A mark of a kind this project type does not have is left out: the
 * board could not show it.
 */
export function readMarksFile(raw: unknown, typeCode: string): { frame: PhotoFrame; marks: Mark[] } | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (r.schema !== SCHEMA || !r.photo || typeof r.photo !== "object") return null;
  const p = r.photo as Record<string, unknown>;
  const c = (p.centre ?? {}) as Record<string, unknown>;
  if (p.provider !== "govmap" || ![p.z, p.x0, p.y0, p.width, p.height, p.mpp, c.lat, c.lon, c.E, c.N].every(num)) return null;
  const z = p.z as number, width = p.width as number, height = p.height as number, mpp = p.mpp as number;
  if (!Number.isInteger(z) || z < 10 || z > 22 || width < 16 || height < 16 || width > 8192 || height > 8192 || mpp <= 0) return null;
  const frame: PhotoFrame = {
    provider: "govmap",
    layer: typeof p.layer === "string" ? p.layer : "",
    z, x0: p.x0 as number, y0: p.y0 as number, width, height, mpp,
    centre: { lat: c.lat as number, lon: c.lon as number, E: c.E as number, N: c.N as number },
    locatedBy: p.locatedBy === "address" || p.locatedBy === "project_address" ? p.locatedBy : "gps",
    gpsAccuracyM: num(p.gpsAccuracyM) ? p.gpsAccuracyM : null,
    query: typeof p.query === "string" ? p.query : null,
  };

  const byId = new Map(kindsOf(typeCode).map((k) => [k.id, k]));
  const marks: Mark[] = [];
  const seen = new Set<string>();
  for (const [i, x] of (Array.isArray(r.marks) ? r.marks : []).entries()) {
    if (!x || typeof x !== "object") continue;
    const m = x as Record<string, unknown>;
    const kind = typeof m.kind === "string" ? byId.get(m.kind) : undefined;
    if (!kind || !Array.isArray(m.px)) continue;
    const px: Px[] = [];
    for (const q of m.px) if (Array.isArray(q) && num(q[0]) && num(q[1])) px.push({ x: q[0], y: q[1] });
    if (px.length !== m.px.length || px.length < minPoints(kind.shape)) continue;
    let id = typeof m.id === "string" && m.id ? m.id : `saved-${i}`;
    if (seen.has(id)) id = `saved-${i}`;
    seen.add(id);
    const mark: Mark = { id, kind: kind.id, px };
    if (typeof m.text === "string" && m.text.trim()) mark.text = m.text;
    if (m.flags && typeof m.flags === "object") {
      const flags = Object.fromEntries(Object.entries(m.flags as Record<string, unknown>).filter(([, v]) => typeof v === "boolean")) as Record<string, boolean>;
      if (Object.keys(flags).length) mark.flags = flags;
    }
    // A block comes back as a block, so it can still be dragged, turned and stretched. Its size is the one that was
    // typed, not one measured back from corners rounded to a tenth of a pixel.
    if (m.block && typeof m.block === "object" && kind.block && px.length === 4) {
      const b = m.block as Record<string, unknown>;
      const frameOf = blockOf(px, mpp);
      mark.block = { ...frameOf, w: num(b.width_m) && b.width_m > 0 ? b.width_m : frameOf.w, l: num(b.length_m) && b.length_m > 0 ? b.length_m : frameOf.l };
    }
    marks.push(mark);
  }
  return { frame, marks };
}

const tenth = (n: number) => Math.round(n * 10) / 10;

/** Are these the same marks? Compared the way the file keeps them, so a map opened and saved untouched is "no change". */
export function sameMarks(a: Mark[], b: Mark[]): boolean {
  const key = (ms: Mark[]) => JSON.stringify(ms.map((m) => [
    m.kind,
    m.px.map((p) => [tenth(p.x), tenth(p.y)]),
    m.text?.trim() || "",
    Object.entries(m.flags ?? {}).filter(([, v]) => v).map(([k]) => k).sort(),
    m.block ? [m.block.w, m.block.l] : null,
  ]));
  return key(a) === key(b);
}

/** "סימון אחד" / "3 סימונים". */
export const countText = (n: number) => (n === 1 ? "סימון אחד" : `${n} סימונים`);

/** Under the site-map button: what is saved there, or nothing. It says what there is, not what the button does. */
export function savedText(files: ProjectFile[]): string | undefined {
  const m = savedMaps(files)[0];
  if (!m) return undefined;
  if (m.count == null) return "מפה שמורה";
  if (m.count === 0) return "תצלום שמור, בלי סימונים";
  return `${countText(m.count)} ${m.count === 1 ? "שמור" : "שמורים"}`;
}

/** A marking's file name on a saved map: "<photo name>-סימון-<n>.<ext>". */
export function markingName(aerial: Pick<ProjectFile, "original_name">, n: number, ext: "jpg" | "json"): string {
  return `${aerial.original_name.replace(/\.[^.]+$/, "")}-סימון-${n}.${ext}`;
}

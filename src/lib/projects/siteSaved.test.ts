import { describe, expect, it } from "vitest";
import type { ProjectFile } from "./api";
import { blockCorners } from "./siteEdit";
import { marksFile, type Mark, type PhotoFrame } from "./siteMarks";
import { countText, markingName, readMarksFile, sameMarks, savedMaps, savedText } from "./siteSaved";

const file = (over: Partial<ProjectFile> & { id: string }): ProjectFile => ({
  project_id: "p", round_no: 1, role: "aerial", parent_file_id: null, markup_version: null, original_name: `${over.id}.jpg`,
  mime_type: "image/jpeg", size_bytes: 1000, sha256: "x", transfer_state: "declared", uploaded_by: "u", storage_path: null,
  note: null, created_at: "2026-12-20T10:00:00Z", ...over,
} as ProjectFile);

const frame: PhotoFrame = {
  provider: "govmap", layer: "orto", z: 19, x0: 312000, y0: 211000, width: 1200, height: 1180, mpp: 0.253,
  centre: { lat: 31.94, lon: 34.83, E: 184210, N: 649573 }, locatedBy: "gps", gpsAccuracyM: 8, query: null,
};
const stage = { c: { x: 600, y: 500 }, w: 12, l: 8, a: 30 };
const marks: Mark[] = [
  { id: "c1", kind: "contour", px: [{ x: 100, y: 100 }, { x: 900.26, y: 110 }, { x: 880, y: 800 }, { x: 120, y: 790.04 }] },
  { id: "s1", kind: "stage", px: blockCorners(stage, frame.mpp), block: stage },
  { id: "e1", kind: "exit", px: [{ x: 300, y: 100 }], text: "1.8" },
  { id: "h1", kind: "hydrant", px: [{ x: 50, y: 60 }] },
];
const written = (ms: Mark[], type = "mass_event") => JSON.parse(JSON.stringify(marksFile({
  project: { id: "p", code: "EV-2026-0005", type_code: type, title: "פורים" },
  frame, marks: ms, toItm: (p) => ({ E: 184000 + p.x * frame.mpp, N: 649800 - p.y * frame.mpp }),
  toWgs: (p) => ({ lat: 31.94 - p.y * 1e-6, lon: 34.83 + p.x * 1e-6 }), facts: {}, by: "u", photoName: "govmap-EV-2026-0005.jpg",
})));

describe("a saved map opens again as it was", () => {
  it("the file the office reads gives the board back: the same photo frame and every mark", () => {
    const got = readMarksFile(written(marks), "mass_event")!;
    expect(got.frame).toEqual(frame);
    expect(got.marks.map((m) => [m.id, m.kind])).toEqual([["c1", "contour"], ["s1", "stage"], ["e1", "exit"], ["h1", "hydrant"]]);
    // To a tenth of a pixel: under 3 cm on this photo.
    for (const [i, m] of got.marks.entries()) m.px.forEach((p, k) => {
      expect(Math.abs(p.x - marks[i].px[k].x)).toBeLessThan(0.051);
      expect(Math.abs(p.y - marks[i].px[k].y)).toBeLessThan(0.051);
    });
    expect(got.marks[2].text).toBe("1.8");
    expect(sameMarks(got.marks, marks)).toBe(true);
  });

  it("a stage comes back as a block: still dragged, turned and stretched, at the size that was typed", () => {
    const s = readMarksFile(written(marks), "mass_event")!.marks[1];
    expect(s.block?.w).toBe(12);
    expect(s.block?.l).toBe(8);
    expect(s.block!.a).toBeCloseTo(30, 0);
    expect(s.block!.c.x).toBeCloseTo(600, 0);
    expect(s.block!.c.y).toBeCloseTo(500, 0);
  });

  it("a ticked flag comes back with its mark", () => {
    const ms: Mark[] = [{ id: "u", kind: "unit", px: blockCorners({ c: { x: 300, y: 300 }, w: 6, l: 2.5, a: 0 }, frame.mpp) }, { id: "h", kind: "hydrant", px: [{ x: 10, y: 10 }], flags: { double: true } }];
    expect(readMarksFile(written(ms, "storage"), "storage")!.marks[1].flags).toEqual({ double: true });
  });

  it("a file that is not a site map, or cannot place a photo, opens nothing", () => {
    expect(readMarksFile(null, "mass_event")).toBeNull();
    expect(readMarksFile({ schema: "something-else/1", photo: frame, marks: [] }, "mass_event")).toBeNull();
    const broken = written(marks);
    delete broken.photo.x0;
    expect(readMarksFile(broken, "mass_event")).toBeNull();
    const huge = written(marks);
    huge.photo.width = 90000;
    expect(readMarksFile(huge, "mass_event")).toBeNull();
  });

  it("a mark the board cannot show is left out, and the rest still open", () => {
    const f = written(marks);
    f.marks.push({ id: "z", kind: "no_such_kind", px: [[1, 2]] }, { id: "bad", kind: "contour", px: [[1, 2], ["a", 3], [4, 5]] }, { id: "short", kind: "contour", px: [[1, 2], [3, 4]] });
    expect(readMarksFile(f, "mass_event")!.marks.map((m) => m.id)).toEqual(["c1", "s1", "e1", "h1"]);
    // Another project type has its own marks: a stage is not one of a storage plan's.
    expect(readMarksFile(written(marks), "storage")!.marks.map((m) => m.kind)).toEqual(["hydrant"]);
  });

  it("two marks with one id do not come back as one", () => {
    const f = written(marks);
    f.marks[2].id = "c1";
    const ids = readMarksFile(f, "mass_event")!.marks.map((m) => m.id);
    expect(new Set(ids).size).toBe(4);
  });
});

describe("the same marks or not", () => {
  it("a moved pin, a new text, a new mark, a resized block: each is a change", () => {
    expect(sameMarks(marks, marks.map((m) => ({ ...m })))).toBe(true);
    expect(sameMarks(marks, marks.map((m) => (m.id === "e1" ? { ...m, px: [{ x: 301, y: 100 }] } : m)))).toBe(false);
    expect(sameMarks(marks, marks.map((m) => (m.id === "e1" ? { ...m, text: "2" } : m)))).toBe(false);
    expect(sameMarks(marks, [...marks, { id: "n", kind: "aran", px: [{ x: 5, y: 5 }] }])).toBe(false);
    expect(sameMarks(marks, marks.map((m) => (m.id === "s1" ? { ...m, block: { ...m.block!, w: 14 } } : m)))).toBe(false);
    expect(sameMarks(marks, marks.slice(0, 3))).toBe(false);
  });

  it("a hair's move under the file's own precision, an unticked flag, a space after the text: no change", () => {
    expect(sameMarks(marks, marks.map((m) => (m.id === "e1" ? { ...m, px: [{ x: 300.02, y: 100 }], text: "1.8 ", flags: { x: false } } : m)))).toBe(true);
  });
});

describe("the maps saved in a project", () => {
  const a = file({ id: "a", original_name: "govmap-EV-2026-0005-202612191141.jpg" });
  const j1 = file({ id: "j1", role: "markup_json", parent_file_id: "a", markup_version: 1, note: "1 סימונים עם קואורדינטות ITM", created_at: "2026-12-19T11:41:00Z" });
  const p1 = file({ id: "p1", role: "markup_png", parent_file_id: "a", markup_version: 1, note: "סימון שטח על תצלום govmap", created_at: "2026-12-19T11:41:00Z" });

  it("a photo with its marks is a map: the newest marks, their picture, how many", () => {
    const [m] = savedMaps([a, p1, j1]);
    expect(m.aerial.id).toBe("a");
    expect(m.json.id).toBe("j1");
    expect(m.picture?.id).toBe("p1");
    expect([m.version, m.next, m.count, m.older.length]).toEqual([1, 2, 1, 0]);
  });

  it("a photo with no marks file, or whose marks were removed, is not a map to go back to", () => {
    expect(savedMaps([a])).toEqual([]);
    expect(savedMaps([a, { ...j1, transfer_state: "cancelled" }])).toEqual([]);
    expect(savedMaps([file({ id: "b", role: "base" }), { ...j1, parent_file_id: "b" }])).toEqual([]);
  });

  it("after a second save the newer version is the map, and the earlier one is what it replaces", () => {
    const j2 = file({ id: "j2", role: "markup_json", parent_file_id: "a", markup_version: 2, note: "4 סימונים עם קואורדינטות ITM · גרסה 2, מחליפה את הקודמות", created_at: "2026-12-20T09:00:00Z" });
    const p2 = file({ id: "p2", role: "markup_png", parent_file_id: "a", markup_version: 2, note: "סימון שטח על תצלום govmap · גרסה 2, מחליפה את הקודמות", created_at: "2026-12-20T09:00:00Z" });
    const [m] = savedMaps([a, p1, j1, p2, j2]);
    expect([m.json.id, m.picture?.id, m.version, m.next, m.count]).toEqual(["j2", "p2", 2, 3, 4]);
    expect(m.older.map((f) => f.id).sort()).toEqual(["j1", "p1"]);
  });

  it("a free-hand marking on the same photo is not the map's picture, and is never among what a save replaces", () => {
    const hand = file({ id: "hand", role: "markup_png", parent_file_id: "a", markup_version: 2, note: null });
    const [m] = savedMaps([a, p1, j1, hand]);
    expect(m.picture?.id).toBe("p1");
    expect(m.older).toEqual([]);
    expect(m.next).toBe(3); // above the free-hand one too
  });

  it("several maps: the one saved last comes first", () => {
    const b = file({ id: "b" });
    const jb = file({ id: "jb", role: "markup_json", parent_file_id: "b", markup_version: 1, created_at: "2026-12-20T12:00:00Z" });
    expect(savedMaps([a, j1, b, jb]).map((m) => m.aerial.id)).toEqual(["b", "a"]);
  });

  it("names and counts", () => {
    expect(markingName(a, 2, "json")).toBe("govmap-EV-2026-0005-202612191141-סימון-2.json");
    expect(markingName(a, 1, "jpg")).toBe("govmap-EV-2026-0005-202612191141-סימון-1.jpg");
    expect(countText(1)).toBe("סימון אחד");
    expect(countText(4)).toBe("4 סימונים");
  });

  it("under the map's button: what is saved, and nothing when there is no map", () => {
    const j = (note: string | null) => file({ id: "j", role: "markup_json", parent_file_id: "a", markup_version: 1, note });
    expect(savedText([a])).toBeUndefined();
    expect(savedText([a, j("1 סימונים עם קואורדינטות ITM")])).toBe("סימון אחד שמור");
    expect(savedText([a, j("3 סימונים עם קואורדינטות ITM · גרסה 2, מחליפה את הקודמות")])).toBe("3 סימונים שמורים");
    expect(savedText([a, j("0 סימונים עם קואורדינטות ITM")])).toBe("תצלום שמור, בלי סימונים");
    expect(savedText([a, j(null)])).toBe("מפה שמורה");
  });
});

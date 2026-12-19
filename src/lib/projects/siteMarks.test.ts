import { describe, expect, it } from "vitest";
import { area, diagonal, distToShape, itmToWgs, mercToWgs, wgsToItm, wgsToPx, type Itm } from "./geo";
import { checks, KINDS, kindsOf, marksFile, missions, noteText, openQuestions, type Mark } from "./siteMarks";

// Numbers from SHEMER CAD _CORE/scripts/gis/georef.py (the office's own conversion).
const REF = [
  { E: 178566, N: 634902, lat: 31.80613156003785, lon: 34.772609955519776 },
  { E: 219529.584, N: 626907.39, lat: 31.73476425876171, lon: 35.20520767438641 },
  { E: 182000, N: 646000, lat: 31.906333170122288, lon: 34.80844668359207 },
];

describe("geo: same numbers as the office", () => {
  it("ITM -> WGS84 matches georef.py", () => {
    for (const r of REF) {
      const g = itmToWgs(r);
      expect(g.lat).toBeCloseTo(r.lat, 9);
      expect(g.lon).toBeCloseTo(r.lon, 9);
    }
  });
  it("WGS84 -> ITM round trip within a centimetre", () => {
    for (const r of REF) {
      const i = wgsToItm({ lat: r.lat, lon: r.lon });
      expect(Math.abs(i.E - r.E)).toBeLessThan(0.01);
      expect(Math.abs(i.N - r.N)).toBeLessThan(0.01);
    }
  });
  it("tile pixels match georef.wgs_to_px", () => {
    const p = wgsToPx({ lat: 31.9, lon: 34.8 }, 19);
    expect(p.x).toBeCloseTo(80083244.37333333, 4);
    expect(p.y).toBeCloseTo(54548865.610832386, 4);
  });
  it("govmap search point (EPSG:3857) lands in Rehovot", () => {
    const g = mercToWgs(3875305.2446734346, 3749081.008229668);
    expect(g.lat).toBeGreaterThan(31.8);
    expect(g.lat).toBeLessThan(31.95);
    expect(g.lon).toBeGreaterThan(34.75);
    expect(g.lon).toBeLessThan(34.9);
  });
  it("area, diagonal, distance to a face", () => {
    const sq: Itm[] = [{ E: 0, N: 0 }, { E: 10, N: 0 }, { E: 10, N: 10 }, { E: 0, N: 10 }];
    expect(area(sq)).toBe(100);
    expect(diagonal(sq)).toBeCloseTo(Math.SQRT2 * 10);
    expect(distToShape({ E: 40, N: 5 }, sq, true)).toBe(30);
    expect(distToShape({ E: 5, N: 5 }, sq, true)).toBe(0);
  });
});

// A fake photo frame: 1 px = 1 m, y down.
const toItm = (p: { x: number; y: number }): Itm => ({ E: p.x, N: -p.y });
const ring = (x: number, y: number, w: number, h: number) => [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];

describe("live checks: storage (owner's rules of 15.12.2026)", () => {
  const unit: Mark = { id: "u", kind: "unit", px: ring(0, 0, 2, 1) };
  it("hydrant under 30 m from the nearest face is a stop", () => {
    const c = checks("storage", [unit, { id: "h", kind: "hydrant", px: [{ x: 30, y: 0.5 }] }], toItm, { totalKwh: 200 });
    expect(c.some((x) => x.level === "stop" && x.text.includes("28.0"))).toBe(true);
  });
  it("hydrant 30-100 m is ok", () => {
    const c = checks("storage", [unit, { id: "h", kind: "hydrant", px: [{ x: 52, y: 0.5 }] }], toItm, { totalKwh: 200 });
    expect(c.find((x) => x.text.includes("50.0"))?.level).toBe("ok");
    expect(c.some((x) => x.level === "stop")).toBe(false);
  });
  it("over 600 kWh asks for a double hydrant until one is ticked", () => {
    const h: Mark = { id: "h", kind: "hydrant", px: [{ x: 52, y: 0.5 }] };
    expect(checks("storage", [unit, h], toItm, { totalKwh: 1827 }).some((x) => x.level === "warn" && x.text.includes("כפול"))).toBe(true);
    expect(checks("storage", [unit, { ...h, flags: { double: true } }], toItm, { totalKwh: 1827 }).some((x) => x.level === "ok" && x.text.includes("כפול"))).toBe(true);
  });
  it("a building inside the 3 m and a fire wall under 0.90 m", () => {
    const c = checks("storage", [unit, { id: "b", kind: "building", px: ring(4, 0, 5, 5) }, { id: "w", kind: "fire_wall", px: [{ x: -0.5, y: -1 }, { x: -0.5, y: 3 }] }], toItm, {});
    expect(c.some((x) => x.level === "warn" && x.text.includes("3 מ'"))).toBe(true);
    expect(c.some((x) => x.level === "stop" && x.text.includes("0.90"))).toBe(true);
  });
  it("missing system and hydrant are open questions", () => {
    expect(openQuestions("storage", [], toItm, {})).toEqual(["חסר: מערכת האגירה", "חסר: ברז 3\""]);
  });
});

describe("live checks: events", () => {
  it("gross, net, diagonal and the exits rule (2 to 1,000, +1 per 1,000 or part)", () => {
    const marks: Mark[] = [
      { id: "c", kind: "contour", px: ring(0, 0, 100, 50) },
      { id: "s", kind: "stage", px: ring(10, 10, 20, 10) },
      { id: "e1", kind: "exit", px: [{ x: 0, y: 5 }], text: "3.3" },
      { id: "e2", kind: "exit", px: [{ x: 100, y: 5 }], text: "3.3" },
    ];
    const c = checks("mass_event", marks, toItm, { attendance: 2000 });
    expect(c.some((x) => x.text.includes("5,000.0") || x.text.includes("5000.0"))).toBe(true);
    expect(c.some((x) => x.text.includes("4,800.0") || x.text.includes("4800.0"))).toBe(true);
    expect(c.find((x) => x.text.startsWith("יציאות"))).toMatchObject({ level: "warn", text: "יציאות: סומנו 2, נדרשות 3 ל-2,000 איש" });
    expect(checks("mass_event", marks, toItm, { attendance: 1000 }).find((x) => x.text.startsWith("יציאות"))?.level).toBe("ok");
  });
  it("unknown audience is said, not guessed", () => {
    expect(checks("mass_event", [], toItm, {}).some((x) => x.text.includes("כמות הקהל לא ידועה"))).toBe(true);
  });
});

describe("types stay apart", () => {
  it("each type has its own marks; an unknown type gets only general ones", () => {
    expect(kindsOf("storage").map((k) => k.id)).toContain("unit");
    expect(kindsOf("mass_event").map((k) => k.id)).not.toContain("unit");
    expect(kindsOf("something_new").map((k) => k.id)).toEqual(["area", "point", "line", "note"]);
  });
});

describe("the file for the office", () => {
  it("keeps only complete marks, with ITM and measures", () => {
    const f = marksFile({
      project: { id: "p", code: "ST-2026-0009", type_code: "storage", title: "t" },
      frame: { provider: "govmap", layer: "x", z: 20, x0: 0, y0: 0, width: 10, height: 10, mpp: 0.13, centre: { lat: 0, lon: 0, E: 0, N: 0 }, locatedBy: "gps" },
      marks: [{ id: "u", kind: "unit", px: ring(0, 0, 2, 1) }, { id: "x", kind: "route", px: [{ x: 1, y: 1 }] }],
      toItm, toWgs: () => ({ lat: 31, lon: 34 }), facts: {}, photoName: "a.jpg",
    });
    expect(f.schema).toBe("shemer-site-marks/1");
    expect(f.marks).toHaveLength(1);
    expect(f.marks[0]).toMatchObject({ kind: "unit", shape: "ring", area_m2: 2 });
    expect(f.open_questions).toContain("חסר: ברז 3\"");
  });
});

describe("what is typed on a mark, and how to draw it (owner, 19.12.2026)", () => {
  const ev = new Map(kindsOf("mass_event").map((k) => [k.id, k]));

  it("nothing to type on a contour or a stage; their instruction is for drawing", () => {
    expect(ev.get("contour")!.note).toBeUndefined();
    expect(ev.get("contour")!.draw).toBe("הקיפו את כל שטח האירוע");
    expect(ev.get("stage")!.note).toBeUndefined();
    expect(kindsOf("business_license").find((k) => k.id === "building")!.note).toBeUndefined();
  });

  it("an exit asks for its width in metres, a hydrant for its diameter", () => {
    expect(ev.get("exit")!.note).toEqual({ label: "רוחב", unit: "מ'" });
    expect(kindsOf("business_license").find((k) => k.id === "exit")!.note).toEqual({ label: "רוחב", unit: "מ'" });
    expect(ev.get("hydrant")!.note!.label).toBe("קוטר");
  });

  it("a point has no drawing instruction; every area and line has one", () => {
    for (const kinds of [...Object.values(KINDS), kindsOf("other")]) {
      for (const k of kinds) {
        if (k.shape === "point") expect(k.draw, k.id).toBeUndefined();
        else expect(k.draw, k.id).toBeTruthy();
      }
    }
  });

  it("the photo shows the unit after a bare number, and any other text as typed", () => {
    expect(noteText(ev.get("exit"), " 1.8 ")).toBe("1.8 מ'");
    expect(noteText(ev.get("exit"), "1,8")).toBe("1,8 מ'");
    expect(noteText(ev.get("exit"), "1.8 מ' כפולה")).toBe("1.8 מ' כפולה");
    expect(noteText(ev.get("hydrant"), "3")).toBe('3"');
    expect(noteText(ev.get("structure"), "דוכן מזון")).toBe("דוכן מזון");
    expect(noteText(ev.get("exit"), undefined)).toBe("");
  });
});

describe("missions: what the map still needs (owner, 19.12.2026: like a game)", () => {
  it("an event of 3,000: the contour and four exits, ticked off as they are marked", () => {
    const facts = { attendance: 3000 };
    expect(missions("mass_event", [], facts)).toEqual([
      { kind: "contour", label: "קונטור האירוע / גדר", have: 0, need: 1 },
      { kind: "exit", label: "יציאת חירום", have: 0, need: 4 },
    ]);
    const marks: Mark[] = [
      { id: "c", kind: "contour", px: ring(0, 0, 100, 80) },
      { id: "e1", kind: "exit", px: [{ x: 0, y: 5 }] },
      { id: "e2", kind: "exit", px: [{ x: 100, y: 5 }] },
      { id: "half", kind: "contour", px: [{ x: 1, y: 1 }] }, // only begun: not counted
    ];
    expect(missions("mass_event", marks, facts).map((m) => [m.kind, m.have, m.need])).toEqual([["contour", 1, 1], ["exit", 2, 4]]);
  });

  it("an unknown crowd asks for one exit; storage asks for the system and the hydrant", () => {
    expect(missions("mass_event", []).find((m) => m.kind === "exit")!.need).toBe(1);
    expect(missions("storage", []).map((m) => m.kind)).toEqual(["unit", "hydrant"]);
  });

  it("a stage, a stand, a storage unit and a container start at a real size", () => {
    expect(kindsOf("mass_event").find((k) => k.id === "stage")!.block).toEqual({ w: 12, l: 8 });
    expect(kindsOf("storage").find((k) => k.id === "unit")!.block).toEqual({ w: 6, l: 2.5 });
    expect(kindsOf("site_org").find((k) => k.id === "container")!.block).toEqual({ w: 6, l: 2.5 });
    expect(kindsOf("mass_event").find((k) => k.id === "contour")!.block).toBeUndefined();
  });
});

import { describe, expect, it } from "vitest";
import { applyIntake, check, fieldsOf, kindOf, missingOf, sheetCells, show, specOf, undoIntake, type Sheet } from "./intake";

const empty = (): Sheet => ({
  base: { title: "", site_address: null, event_date: null, expected_attendance: null, notes: null },
  event: { form: 2, products: { plan: true } },
});

const field = (key: string) => fieldsOf("event").find((f) => f.key === key)!;

describe("kindOf", () => {
  it("reads the form from the project type", () => {
    expect(kindOf({ type_code: "storage" })).toBe("storage");
    expect(kindOf({ type_code: "business_license" })).toBe("business");
    expect(kindOf({ type_code: "mass_event" })).toBe("event");
  });
});

describe("check", () => {
  it("takes whole numbers in range, and refuses the rest", () => {
    expect(check(field("exits"), 4)).toBe(4);
    expect(check(field("exits"), "4")).toBe(4);
    expect(check(field("expected_attendance"), "3,000")).toBe(3000);
    expect(check(field("exits"), 4.5)).toBeUndefined();
    expect(check(field("exits"), -1)).toBeUndefined();
    expect(check(field("exits"), 5000)).toBeUndefined();
    expect(check(field("exits"), "הרבה")).toBeUndefined();
  });

  it("takes a real date only", () => {
    expect(check(field("event_date"), "2027-03-14")).toBe("2027-03-14");
    expect(check(field("event_date"), "2027-02-30")).toBeUndefined();
    expect(check(field("event_date"), "14.3.2027")).toBeUndefined();
  });

  it("takes hours, even half of them", () => {
    expect(check(field("hours"), { from: "18:00", to: "23:30" })).toEqual({ from: "18:00", to: "23:30" });
    expect(check(field("hours"), { from: "18:00", to: "late" })).toEqual({ from: "18:00" });
    expect(check(field("hours"), { from: "25:00" })).toBeUndefined();
  });

  it("takes only choices the form knows", () => {
    expect(check(field("entry"), "tickets")).toBe("tickets");
    expect(check(field("entry"), "vip")).toBeUndefined();
    expect(check(field("activities"), ["laser", "fireworks", "dragons"])).toEqual(["fireworks", "laser"]);
    expect(check(field("activities"), ["none", "laser"])).toEqual(["laser"]);
    expect(check(field("activities"), ["none"])).toEqual(["none"]);
  });

  it("keeps an explicit 'not known' where the form has one", () => {
    expect(check(field("exits"), "unknown")).toBe("unknown");
    expect(check(field("title"), "unknown")).toBeUndefined();
    expect(check(field("event_date"), "unknown")).toBeUndefined();
  });

  it("cuts text to the field's length", () => {
    expect(check(field("title"), "  פסטיבל   האביב ")).toBe("פסטיבל האביב");
    expect((check(field("title"), "א".repeat(500)) as string).length).toBe(120);
    expect(check(field("title"), "   ")).toBeUndefined();
  });
});

describe("show", () => {
  it("says a value the way a person reads it", () => {
    expect(show(field("expected_attendance"), 3000)).toBe("3,000 איש");
    expect(show(field("event_date"), "2027-03-14")).toBe("14.3.2027");
    expect(show(field("hours"), { from: "18:00", to: "23:00" })).toBe("18:00 עד 23:00");
    expect(show(field("entry"), "free")).toBe("חופשית");
    expect(show(field("activities"), ["fireworks", "laser"])).toBe("זיקוקים, לייזר");
    expect(show(field("exits"), "unknown")).toBe("לא ידוע");
    expect(show(field("exits"), undefined)).toBeNull();
  });
});

describe("applyIntake", () => {
  it("writes what was understood and says what changed", () => {
    const r = applyIntake("event", empty(), {
      fields: { title: "פסטיבל האביב", expected_attendance: 3000, exits: 4, hours: { from: "18:00", to: "23:00" } },
    });
    expect(r.sheet.base.title).toBe("פסטיבל האביב");
    expect(r.sheet.base.expected_attendance).toBe(3000);
    expect(r.sheet.event.exits).toBe(4);
    expect(r.changes.map((c) => `${c.label}: ${c.value}`)).toEqual([
      "שם האירוע: פסטיבל האביב", "שעות: 18:00 עד 23:00", "קהל צפוי: 3,000 איש", "יציאות: 4", "יום או לילה: לילה",
    ]);
    expect(r.sheet.event.day_night).toBe("night");
  });

  it("drops what does not pass, without failing the rest", () => {
    const r = applyIntake("event", empty(), { fields: { exits: "הרבה", entrances: 2, nonsense: 1, event_date: "מחר" } });
    expect(r.changes.map((c) => c.key)).toEqual(["entrances"]);
    expect(r.sheet.event.exits).toBeUndefined();
  });

  it("says what stood there before, when an answer is replaced", () => {
    const s = empty();
    s.event.exits = 4;
    const r = applyIntake("event", s, { fields: { exits: 6 } });
    expect(r.changes).toEqual([{ key: "exits", label: "יציאות", value: "6", was: "4" }]);
  });

  it("does not report a value that was already there", () => {
    const s = empty();
    s.event.exits = 4;
    expect(applyIntake("event", s, { fields: { exits: 4 } }).changes).toEqual([]);
  });

  it("keeps the other half of the hours", () => {
    const s = empty();
    s.event.hours = { from: "18:00" };
    const r = applyIntake("event", s, { fields: { hours: { to: "23:00" } } });
    expect(r.sheet.event.hours).toEqual({ from: "18:00", to: "23:00" });
  });

  it("reads day or night from the hours, unless it was already answered", () => {
    const day = applyIntake("event", empty(), { fields: { hours: { from: "10:00", to: "16:00" } } });
    expect(day.sheet.event.day_night).toBe("day");
    const half = applyIntake("event", empty(), { fields: { hours: { from: "10:00" } } });
    expect(half.sheet.event.day_night).toBeUndefined();
    const s = empty();
    s.event.day_night = "both";
    expect(applyIntake("event", s, { fields: { hours: { from: "10:00", to: "16:00" } } }).sheet.event.day_night).toBe("both");
    const back = undoIntake("event", day.sheet, day.undo);
    expect(back.event.day_night).toBeUndefined();
    expect(back.event.hours).toBeUndefined();
  });

  it("leaves the date alone when the form holds several dates", () => {
    const s = empty();
    s.event.date_mode = "multi";
    s.event.dates = ["2027-03-14", "2027-03-21"];
    const r = applyIntake("event", s, { fields: { event_date: "2027-05-01" } });
    expect(r.changes).toEqual([]);
    expect(sheetCells("event", s)[0].cells.find((c) => c.key === "event_date")).toMatchObject({ value: "2 תאריכים", missing: false });
    expect(specOf("event", s, "2026-12-19").fields.some((f) => f.key === "event_date")).toBe(false);
  });

  it("reads an older yes / no about emergency lighting", () => {
    const s = empty();
    s.event.emergency_lighting = "yes";
    expect(missingOf("event", s).some((c) => c.key === "emergency_lighting")).toBe(false);
    expect(sheetCells("event", s).flatMap((g) => g.cells).find((c) => c.key === "emergency_lighting")?.value).toBe("נדרשת");
  });

  it("adds an element with its size, and its facility with it", () => {
    const r = applyIntake("event", empty(), { elements: [{ type: "stage", length: 12, width: 8, height: 1.5 }] });
    expect(r.sheet.event.facilities).toEqual(["stage"]);
    expect(r.sheet.event.elements).toEqual([{ id: "ST-1", type: "stage", length: 12, width: 8, height: 1.5 }]);
    expect(r.changes).toEqual([{ key: "el:ST-1", label: "במה", value: "12 × 8 מ', גובה 1.5 מ'" }]);
  });

  it("fills an empty row before adding another, and never doubles the same one", () => {
    let s = applyIntake("event", empty(), { elements: [{ type: "stage" }] }).sheet;
    expect(s.event.elements).toEqual([{ id: "ST-1", type: "stage" }]);
    s = applyIntake("event", s, { elements: [{ type: "stage", length: 12, width: 8 }] }).sheet;
    expect(s.event.elements).toHaveLength(1);
    const again = applyIntake("event", s, { elements: [{ type: "stage", length: 12, width: 8 }] });
    expect(again.changes).toEqual([]);
    const second = applyIntake("event", s, { elements: [{ type: "stage", length: 6, width: 4 }] });
    expect(second.sheet.event.elements?.map((e) => e.id)).toEqual(["ST-1", "ST-2"]);
  });

  it("counts what is counted, and ignores a size on it", () => {
    const r = applyIntake("event", empty(), { elements: [{ type: "booths", qty: 6, length: 3 }, { type: "castle" }] });
    expect(r.sheet.event.elements).toEqual([{ id: "BT-1", type: "booths", qty: 6 }]);
    expect(r.changes).toEqual([{ key: "el:BT-1", label: "דוכנים", value: "6" }]);
  });

  it("marks seats when a number of seats was said", () => {
    const r = applyIntake("event", empty(), { fields: { seats_count: 400 } });
    expect(r.sheet.event.seats).toBe("yes");
  });

  it("keeps generators and their marks in step", () => {
    const r = applyIntake("event", empty(), { fields: { generators: 2 } });
    expect(r.sheet.event.generators).toBe(2);
    expect(r.sheet.event.generators_marked).toEqual([]);
  });

  it("passes questions on, trimmed and at most three", () => {
    const r = applyIntake("event", empty(), { ask: ["12 על 8: זו הבמה או המסך?", "", "ב", "ג", "ד"] });
    expect(r.ask).toEqual(["12 על 8: זו הבמה או המסך?", "ב", "ג"]);
  });

  it("stands a bad answer from the service", () => {
    expect(applyIntake("event", empty(), null).changes).toEqual([]);
    expect(applyIntake("event", empty(), { fields: "x" as never, elements: "y" as never }).changes).toEqual([]);
  });

  it("fills the storage and business forms by their own fields", () => {
    const st = applyIntake("storage", { ...empty(), event: { form: "storage" } }, { fields: { units: 4, kwh_per_unit: 372.5, location: "roof", exits: 3 } });
    expect(st.changes.map((c) => `${c.label}: ${c.value}`)).toEqual(["מספר יחידות: 4", 'הספק ליחידה: 372.5 קוט"ש', "מיקום המערכת: על גג"]);
    const bl = applyIntake("business", { ...empty(), event: { form: "business" } }, { fields: { business_kind: "מספרה", area_m2: 85, owner_name: "דנה לוי" } });
    expect(bl.sheet.event.business_kind).toBe("מספרה");
    expect(bl.sheet.event.area_m2).toBe(85);
  });
});

describe("undoIntake", () => {
  it("puts back what one message changed and leaves what came after", () => {
    const start = empty();
    start.event.exits = 4;
    const a = applyIntake("event", start, { fields: { exits: 6, title: "פסטיבל" }, elements: [{ type: "stage", length: 12, width: 8 }] });
    const later = applyIntake("event", a.sheet, { fields: { entrances: 3 } }).sheet;
    const back = undoIntake("event", later, a.undo);
    expect(back.event.exits).toBe(4);
    expect(back.base.title).toBe("");
    expect(back.event.elements).toBeUndefined();
    expect(back.event.facilities).toBeUndefined();
    expect(back.event.entrances).toBe(3);
  });

  it("removes the seats mark it added", () => {
    const a = applyIntake("event", empty(), { fields: { seats_count: 400 } });
    const back = undoIntake("event", a.sheet, a.undo);
    expect(back.event.seats).toBeUndefined();
    expect(back.event.seats_count).toBeUndefined();
  });
});

describe("the project sheet", () => {
  it("lists every cell, and marks what the plan cannot go without", () => {
    const groups = sheetCells("event", empty());
    expect(groups.map((g) => g.title)).toEqual(["האירוע", "קהל ותנועה", "בשטח"]);
    // The facts the database asks for before an event can be sent, as far as the chat reaches them.
    expect(missingOf("event", empty()).map((c) => c.label)).toEqual([
      "שם האירוע", "מקום", "תאריך", "יום או לילה", "קהל צפוי", "מושבים", "גנרטורים", "בר", "תאורת חירום",
    ]);
  });

  it("shows elements by name and drops them from the missing list", () => {
    const s = applyIntake("event", empty(), { fields: { title: "פסטיבל", exits: 4 }, elements: [{ type: "stage", length: 12, width: 8 }] }).sheet;
    const site = sheetCells("event", s).find((g) => g.title === "בשטח")!;
    expect(site.cells[0]).toEqual({ key: "el:ST-1", label: "במה", value: "12 × 8 מ'", missing: false });
    expect(missingOf("event", s).map((c) => c.label)).not.toContain("שם האירוע");
    expect(site.cells.some((c) => c.key === "facilities")).toBe(false);
  });

  it("asks for the number of seats only when there are seats", () => {
    const s = empty();
    expect(sheetCells("event", s).flatMap((g) => g.cells).some((c) => c.key === "seats_count")).toBe(false);
    s.event.seats = "yes";
    expect(sheetCells("event", s).flatMap((g) => g.cells).some((c) => c.key === "seats_count")).toBe(true);
  });

  it("treats 'not known' as an answer", () => {
    const s = empty();
    s.event.generators = "unknown";
    expect(missingOf("event", s).some((c) => c.key === "generators")).toBe(false);
    expect(missingOf("event", empty()).some((c) => c.key === "generators")).toBe(true);
  });
});

describe("specOf", () => {
  it("tells the service the fields, their choices and what stands there now", () => {
    const s = empty();
    s.event.exits = 4;
    const spec = specOf("event", s, "2026-12-19");
    expect(spec.today).toBe("2026-12-19");
    expect(spec.fields.find((f) => f.key === "exits")).toMatchObject({ label: "יציאות", kind: "int", now: "4" });
    expect(spec.fields.find((f) => f.key === "entry")?.options).toEqual({ free: "חופשית", tickets: "בכרטיסים", registration: "בהרשמה" });
    expect(spec.elements?.find((e) => e.type === "stage")).toEqual({ type: "stage", label: "במה", size: true });
    expect(specOf("storage", s, "2026-12-19").elements).toBeUndefined();
  });
});

import { describe, expect, it } from "vitest";
import {
  INTAKE_SYSTEM_PROMPT, buildIntakeMessage, cleanMessage, intakeSchema, sanitizeIntakeContext, typedValue, validateIntake,
  type IntakeContext,
} from "../../../supabase/functions/go-assistant/intake";
import { applyIntake, specOf, type Sheet } from "./intake";

const sheet = (): Sheet => ({
  base: { title: "", site_address: null, event_date: null, expected_attendance: null, notes: null },
  event: { form: 2, products: { plan: true } },
});

const ctx = (): IntakeContext => sanitizeIntakeContext(specOf("event", sheet(), "2026-12-19"))!;

describe("the form as the service takes it", () => {
  it("accepts what the app describes, whole", () => {
    const c = ctx();
    expect(c.kind).toBe("event");
    expect(c.fields.map((f) => f.key)).toContain("exits");
    expect(c.fields.find((f) => f.key === "entry")?.options).toEqual({ free: "חופשית", tickets: "בכרטיסים", registration: "בהרשמה" });
    expect(c.elements.find((e) => e.type === "stage")).toEqual({ type: "stage", label: "במה", size: true });
    for (const kind of ["storage", "business"] as const) {
      const s = sanitizeIntakeContext(specOf(kind, sheet(), "2026-12-19"))!;
      expect(s.fields.length).toBe(specOf(kind, sheet(), "2026-12-19").fields.length);
      expect(s.elements).toEqual([]);
    }
  });

  it("refuses what is not a form, and cuts what is too long", () => {
    expect(sanitizeIntakeContext(null)).toBeNull();
    expect(sanitizeIntakeContext({ kind: "event", fields: [], today: "2026-12-19" })).toBeNull();
    expect(sanitizeIntakeContext({ kind: "other", fields: [{ key: "a", label: "א", kind: "text" }], today: "2026-12-19" })).toBeNull();
    expect(sanitizeIntakeContext({ kind: "event", fields: [{ key: "a", label: "א", kind: "text" }], today: "מחר" })).toBeNull();
    const c = sanitizeIntakeContext({
      kind: "event", today: "2026-12-19",
      fields: [
        { key: "ok", label: "א".repeat(500), kind: "text", now: "ב".repeat(900) },
        { key: "Bad Key", label: "x", kind: "text" },
        { key: "nochoices", label: "x", kind: "choice" },
        { key: "ok", label: "כפול", kind: "text" },
      ],
    })!;
    expect(c.fields).toHaveLength(1);
    expect(c.fields[0].label).toHaveLength(60);
    expect(c.fields[0].now).toHaveLength(200);
  });
});

describe("what the model is told", () => {
  it("gets the fields, what they hold now, today's date and the message", () => {
    const s = sheet();
    s.event.exits = 4;
    const c = sanitizeIntakeContext(specOf("event", s, "2026-12-19"))!;
    const m = buildIntakeMessage(c, "3000 איש, במה 12 על 8");
    expect(m).toContain("Today's date: 2026-12-19");
    expect(m).toContain("key: exits | label: יציאות | kind: int");
    expect(m).toContain("now: 4");
    expect(m).toContain("now: (empty)");
    expect(m).toContain("stage = במה | takes length, width, height");
    expect(m).toContain("<message>\n3000 איש, במה 12 על 8\n</message>");
    expect(INTAKE_SYSTEM_PROMPT).toContain("only when the message states it");
  });

  it("says so when the form has no elements", () => {
    const c = sanitizeIntakeContext(specOf("storage", sheet(), "2026-12-19"))!;
    expect(buildIntakeMessage(c, "4 יחידות")).toContain("no element types");
  });

  it("keeps the answer inside the form's own keys", () => {
    const schema = intakeSchema(ctx()) as { properties: { fields: { items: { properties: { key: { enum: string[] } } } }; elements: { items: { properties: { type: { enum: string[] } } } } } };
    expect(schema.properties.fields.items.properties.key.enum).toContain("expected_attendance");
    expect(schema.properties.elements.items.properties.type.enum).toContain("stage");
  });

  it("cleans a message of control characters and cuts a very long one", () => {
    expect(cleanMessage("  שלום\u0000 עולם  ")).toBe("שלום  עולם");
    expect(cleanMessage("א".repeat(9000))).toHaveLength(4000);
    expect(cleanMessage(12)).toBe("");
  });
});

describe("the model's answer", () => {
  const f = (key: string) => ctx().fields.find((x) => x.key === key)!;

  it("turns each string into the value the form takes", () => {
    expect(typedValue(f("exits"), "4")).toBe(4);
    expect(typedValue(f("exits"), "4.5")).toBeUndefined();
    expect(typedValue(f("expected_attendance"), "3,000")).toBe(3000);
    expect(typedValue(f("event_date"), "2027-03-14")).toBe("2027-03-14");
    expect(typedValue(f("event_date"), "14/3")).toBeUndefined();
    expect(typedValue(f("hours"), "18:00-23:00")).toEqual({ from: "18:00", to: "23:00" });
    expect(typedValue(f("hours"), "9:30-")).toEqual({ from: "09:30" });
    expect(typedValue(f("hours"), "-23:00")).toEqual({ to: "23:00" });
    expect(typedValue(f("hours"), "ערב")).toBeUndefined();
    expect(typedValue(f("entry"), "tickets")).toBe("tickets");
    expect(typedValue(f("entry"), "בכרטיסים")).toBeUndefined();
    expect(typedValue(f("activities"), "laser, fireworks, dragons")).toEqual(["laser", "fireworks"]);
    expect(typedValue(f("exits"), "unknown")).toBe("unknown");
    expect(typedValue(f("title"), "unknown")).toBeUndefined();
  });

  it("keeps only what fits the form", () => {
    const r = validateIntake({
      fields: [{ key: "exits", value: "4" }, { key: "made_up", value: "x" }, { key: "entry", value: "vip" }, "junk"],
      elements: [{ type: "stage", qty: null, length: 12, width: 8, height: null }, { type: "castle", qty: 1 }, { type: "booths", qty: -3 }],
      ask: ["זו הבמה או המסך?", "", "ב", "ג"],
    }, ctx());
    expect(r.fields).toEqual({ exits: 4 });
    expect(r.elements).toEqual([{ type: "stage", length: 12, width: 8 }, { type: "booths" }]);
    expect(r.ask).toEqual(["זו הבמה או המסך?", "ב"]);
  });

  it("stands an answer that is not an answer", () => {
    expect(validateIntake(null, ctx())).toEqual({ fields: {}, elements: [], ask: [] });
    expect(validateIntake({ fields: "x", elements: 3, ask: {} }, ctx())).toEqual({ fields: {}, elements: [], ask: [] });
  });

  it("lands in the form through the app's own checks", () => {
    const r = validateIntake({
      fields: [{ key: "expected_attendance", value: "3000" }, { key: "hours", value: "18:00-23:00" }, { key: "activities", value: "fireworks" }],
      elements: [{ type: "stage", qty: null, length: 12, width: 8, height: 1.5 }],
      ask: [],
    }, ctx());
    const a = applyIntake("event", sheet(), r);
    expect(a.changes.map((c) => `${c.label}: ${c.value}`)).toEqual([
      "שעות: 18:00 עד 23:00", "קהל צפוי: 3,000 איש", "פעילויות מיוחדות: זיקוקים", "יום או לילה: לילה", "במה: 12 × 8 מ', גובה 1.5 מ'",
    ]);
  });
});

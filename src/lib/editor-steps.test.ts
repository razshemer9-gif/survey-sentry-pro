import { describe, expect, it } from "vitest";
import { EDITOR_STEPS, closingStepOf, editorSteps, forgetStep, keepStep, keptStep, openingStep, stepNames } from "./editor-steps";
import { newReport } from "./storage";
import { SURVEY_TYPES, SurveyReport, SurveyType } from "./types";

const labels = (r: SurveyReport) => editorSteps(r).map((s) => s.label);

describe("the report editor's steps", () => {
  it("places every report type there is", () => {
    for (const t of SURVEY_TYPES) expect(EDITOR_STEPS[t.id], t.id).toBeDefined();
    expect(Object.keys(EDITOR_STEPS).sort()).toEqual(SURVEY_TYPES.map((t) => t.id).sort());
  });

  it("names the steps of each type", () => {
    const expected: Record<SurveyType, string[]> = {
      accessibility: ["פרטים", "ממצאים", "סיכום"],
      education_safety: ["פרטים", "ממצאים", "סיכום"],
      general_safety: ["פרטים", "ממצאים", "אישורים וסיכום"],
      welfare_inspection: ["פרטים", "ממצאים", "אישורים וסיכום"],
      element_stability: ["פרטים", "אלמנטים", "תוצאה"],
      risk_survey: ["פרטים", "מפגעים", "אישורים"],
      bus_stop_accessibility: ["פרטים", "תחנות"],
      safety_controller: ["פרטים", "בדיקה", "חתימות"],
      accessibility_form_8: ["פרטים", "חוות הדעת"],
      accessibility_form_8b: ["פרטים", "חוות הדעת"],
      construction_ronit_farm: ["פרטים", "הבדיקה"],
      playground_1498: ["פרטים", "הבדיקה"],
      police_annex_a: ["פרטים", "האישור"],
      accessibility_form_8_event: ["פרטים"],
    };
    for (const t of SURVEY_TYPES) expect(labels(newReport(t.id)), t.id).toEqual(expected[t.id]);
  });

  it("always starts with the details, and never repeats a step", () => {
    for (const t of SURVEY_TYPES) {
      const ids = editorSteps(newReport(t.id)).map((s) => s.id);
      expect(ids[0]).toBe("details");
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it("gives the closing part a step on every type, so it is never left off the screen", () => {
    for (const t of SURVEY_TYPES) {
      const ids = editorSteps(newReport(t.id)).map((s) => s.id);
      expect(ids, t.id).toContain(closingStepOf(t.id));
      // …and it is the last one: the part that closes the report closes the editor.
      expect(closingStepOf(t.id), t.id).toBe(ids[ids.length - 1]);
    }
    expect(closingStepOf("general_safety")).toBe("closing");
    expect(closingStepOf("bus_stop_accessibility")).toBe("findings");
    expect(closingStepOf("accessibility_form_8_event")).toBe("details");
  });

  it("treats a report from before types as an accessibility survey", () => {
    expect(stepNames(undefined)).toEqual(EDITOR_STEPS.accessibility);
    expect(closingStepOf(undefined)).toBe("closing");
  });

  it("shows every part of a type it does not know", () => {
    const strange = { ...newReport("general_safety"), surveyType: "something_new" as SurveyType };
    expect(editorSteps(strange).map((s) => s.id)).toEqual(["details", "findings", "closing"]);
    expect(closingStepOf("something_new" as SurveyType)).toBe("closing");
  });

  it("opens a report with no name on its details", () => {
    for (const t of SURVEY_TYPES) {
      const r = { ...newReport(t.id), placeName: "", form8BusinessName: "", form8EventName: "", form8LocalAuthority: "" };
      expect(openingStep(editorSteps(r)), t.id).toBe("details");
    }
  });

  it("opens a named report on the step after the details", () => {
    const named = (t: SurveyType) => ({ ...newReport(t), placeName: "קניון הצפון" });
    expect(openingStep(editorSteps(named("general_safety")))).toBe("findings");
    expect(openingStep(editorSteps(named("element_stability")))).toBe("findings");
    expect(openingStep(editorSteps(named("accessibility_form_8b")))).toBe("closing");
    expect(openingStep(editorSteps(named("playground_1498")))).toBe("closing");
    // One page: there is nowhere else to open.
    expect(openingStep(editorSteps(named("accessibility_form_8_event")))).toBe("details");
  });

  it("names a טופס 8 by its business, as the lists do", () => {
    const r = { ...newReport("accessibility_form_8b"), placeName: "", form8BusinessName: "מסעדת הנמל" };
    expect(editorSteps(r)[0].named).toBe(true);
    expect(openingStep(editorSteps(r))).toBe("closing");
  });

  it("counts the findings that are in the report", () => {
    const item = (id: string, included?: boolean) => ({
      id, title: id, status: "non_compliant" as const, notes: "", estimatedCost: 0,
      ...(included === undefined ? {} : { included }),
    });
    const findings = (r: SurveyReport) => editorSteps(r).find((s) => s.id === "findings");

    // An accessibility survey: only the findings switched on.
    const acc = { ...newReport("accessibility"), items: [item("a", true), item("b", false), item("c", false), item("d")] };
    expect(findings(acc)?.count).toBe(2);

    // Every other type: all of them.
    const safety = { ...newReport("general_safety"), items: [item("a"), item("b"), item("c")] };
    expect(findings(safety)?.count).toBe(3);

    // A bus stop survey counts its stops, not its rows.
    expect(findings(newReport("bus_stop_accessibility"))?.count).toBe(1);

    // בקר בטיחות is a fixed form: a count of its lines would say nothing.
    expect(findings(newReport("safety_controller"))?.count).toBeUndefined();
  });
});

describe("the step a reloaded page comes back on", () => {
  const store = () => {
    const kept = new Map<string, string>();
    return {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
      removeItem: (k: string) => void kept.delete(k),
      kept,
    };
  };

  it("gives back the step that was kept, for the report it was kept on", () => {
    const s = store();
    expect(keptStep("a", s)).toBeNull();
    keepStep("a", "closing", s);
    expect(keptStep("a", s)).toBe("closing");
    // Another report is not opened on this one's step.
    expect(keptStep("b", s)).toBeNull();
    // The latest step is the one kept.
    keepStep("a", "details", s);
    expect(keptStep("a", s)).toBe("details");
  });

  it("is forgotten on leaving the editor", () => {
    const s = store();
    keepStep("a", "findings", s);
    forgetStep(s);
    expect(keptStep("a", s)).toBeNull();
    expect(s.kept.size).toBe(0);
  });

  it("takes nothing it does not recognise for a step", () => {
    const s = store();
    for (const junk of ["", "not json", "null", "[]", '"closing"', '{"id":"a"}', '{"id":"a","step":"summary"}', '{"id":7,"step":"closing"}']) {
      s.kept.set("editor-step", junk);
      expect(keptStep("a", s), junk).toBeNull();
    }
  });

  it("does without storage, and with storage that refuses", () => {
    expect(() => keepStep("a", "closing", null)).not.toThrow();
    expect(keptStep("a", null)).toBeNull();
    expect(() => forgetStep(null)).not.toThrow();
    const refusing = {
      getItem: () => { throw new Error("denied"); },
      setItem: () => { throw new Error("full"); },
      removeItem: () => { throw new Error("denied"); },
    };
    expect(() => keepStep("a", "closing", refusing)).not.toThrow();
    expect(keptStep("a", refusing)).toBeNull();
    expect(() => forgetStep(refusing)).not.toThrow();
  });
});

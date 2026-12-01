import { describe, expect, it } from "vitest";
import { newReport } from "../storage";
import type { SurveyReport, SurveyType } from "../types";
import { voiceScriptFor } from "../voice/script";
import {
  askedContext,
  classify,
  followupsFor,
  isDoneWithItems,
  newGuideState,
  nextQuestion,
  satisfied,
  writeLocal,
  type Question,
} from "./guide";

function report(type: SurveyType, edit: (r: SurveyReport) => SurveyReport = (r) => r): SurveyReport {
  return edit({ ...newReport(type), surveyDate: "2026-12-01" });
}

describe("nextQuestion", () => {
  it("asks the empty headings in the editor's order, with the script's own words", () => {
    const r = report("element_stability");
    const steps = voiceScriptFor(r.surveyType)!;
    const st = newGuideState();
    const q = nextQuestion(r, steps, st)!;
    expect(q).toMatchObject({ kind: "field", key: "placeName", text: "מה שם הסקר?" });
    const filled = { ...r, placeName: "עיריית לוד" };
    expect(nextQuestion(filled, steps, st)).toMatchObject({ key: "clientName", text: "מי המזמין?" });
  });

  it("passes over what was skipped, and comes to the findings", () => {
    const r = report("risk_survey", (x) => ({ ...x, placeName: "פסטיבל", clientName: "עירייה" }));
    const steps = voiceScriptFor(r.surveyType)!;
    const st = newGuideState();
    st.skipped.add("address");
    const q = nextQuestion(r, steps, st)!;
    expect(q.kind).toBe("items");
    expect(q.text).toContain("מפגעים");
    st.asked.set(q.key, 1);
    expect(nextQuestion(r, steps, st)!.text).toBe("מפגע נוסף? תאר אותו, או תגיד סיימתי.");
    st.itemsDone.add(q.key);
    expect(nextQuestion(r, steps, st)).toBeNull();
  });

  it("asks what a new finding still lacks before the next one", () => {
    const r = report("general_safety", (x) => ({
      ...x,
      items: [{ id: "f1", title: "מעקה רופף", status: "non_compliant", notes: "", estimatedCost: 0, fieldNotes: "המעקה רופף" }],
    }));
    const steps = voiceScriptFor(r.surveyType)!;
    const st = newGuideState();
    st.followups.push(...followupsFor(r, "f1", false));
    expect(st.followups.map((f) => f.field)).toEqual(["recommendation", "priority"]);
    expect(nextQuestion(r, steps, st)).toMatchObject({ kind: "followup", text: "מה ההמלצה לתיקון?", number: 1 });
    const fixed = { ...r, items: [{ ...r.items[0], suggestedCorrection: "יש לחזק" }] };
    const q = nextQuestion(fixed, steps, st)!;
    expect(q).toMatchObject({ kind: "followup", field: "priority" });
    expect(q.text).toContain("אפס היא הדחופה ביותר");
  });

  it("does not follow up documentation, and asks an element's status", () => {
    const gs = report("general_safety", (x) => ({
      ...x, items: [{ id: "d", title: "", status: "non_compliant", notes: "", estimatedCost: 0, fieldNotes: "כניסה", documentation: true }],
    }));
    expect(followupsFor(gs, "d", false)).toEqual([]);
    const el = report("element_stability", (x) => ({
      ...x, items: [{ id: "e", title: "סל כדורסל", status: "non_compliant", notes: "", estimatedCost: 0 }],
    }));
    expect(followupsFor(el, "e", false)).toEqual([{ itemId: "e", field: "status" }]);
    expect(followupsFor(el, "e", true)).toEqual([]);
    // Asked and answered once, it is not asked again.
    const st = newGuideState();
    st.followups.push(...followupsFor(el, "e", false));
    st.itemsDone.add("items");
    const steps = voiceScriptFor("element_stability")!;
    const done = { ...el, placeName: "א", clientName: "ב", address: "ג", elementIntroText: "ד", elementNotes: "ה",
      elementStabilityStatus: "stable" as const, elementValidUntil: "2026-12-31T23:59", reportMode: "survey" as const };
    const q = nextQuestion(done, steps, st)!;
    expect(q.kind).toBe("followup");
    st.answered.add(q.key);
    expect(nextQuestion(done, steps, st)).toBeNull();
  });

  it("goes past a gate answered no, to its end", () => {
    const r = report("accessibility_form_8", (x) => ({
      ...x,
      form8LocalAuthority: "לוד", form8FileNumber: "1", form8BusinessName: "עסק", form8EventDate: "2026-12-01",
      form8Attendance: "50", form8LicenseItemNumber: "4.2", form8BusinessAddress: "הרצל", form8BusinessOwnerName: "דנה",
      form8BusinessOwnerId: "1", form8BuildingApproved: true, form8ServiceApproved: true,
      form8InspectionDataDate: "2026-12-01", form8OpinionDate: "2026-12-01",
    }));
    const steps = voiceScriptFor(r.surveyType)!;
    const st = newGuideState();
    const gate = nextQuestion(r, steps, st)!;
    expect(gate.kind).toBe("gate");
    st.gates.set(gate.key, false);
    // דנה is the owner: the signatory reads from her, so the date is what is left.
    expect(nextQuestion(r, steps, st)).toMatchObject({ key: "form8OwnerSignatureDate" });
    st.gates.set(gate.key, true);
    // Into חלק ד': the first of its requirements still empty.
    expect(nextQuestion(r, steps, st)!.key).toMatch(/^form8Requirement\d+$/);
  });
});

describe("classify", () => {
  const steps = voiceScriptFor("general_safety")!;
  const st = newGuideState();
  const field = nextQuestion(report("general_safety"), steps, st)!;
  const items: Question = { kind: "items", key: "items", text: "", sec: steps.find((s) => s.type === "items") as never, first: false };
  const prio: Question = { kind: "followup", key: "p", text: "", itemId: "f1", field: "priority", number: 1 };
  const status: Question = { kind: "followup", key: "s", text: "", itemId: "e", field: "status", number: 1 };

  it("knows a command to a text heading", () => {
    expect(classify("דלג", field)).toEqual({ kind: "command", command: "skip" });
    expect(classify("שוב", field)).toEqual({ kind: "command", command: "repeat" });
    expect(classify("עצור", field)).toEqual({ kind: "command", command: "stop" });
    expect(classify("קניון הזהב ברחוב הרצל", field)).toEqual({ kind: "speech" });
  });

  it("hears 'that's all' to another finding", () => {
    for (const t of ["סיימתי", "זהו", "אין עוד", "לא", "זהו זה", "סיום"]) expect(classify(t, items)).toEqual({ kind: "done" });
    expect(classify("בלובי אין מטף", items)).toEqual({ kind: "speech" });
    expect(isDoneWithItems("אין מטף בלובי")).toBe(false);
  });

  it("takes a priority and a status on the phone", () => {
    expect(classify("אפס", prio)).toEqual({ kind: "local", field: "priority", value: "0" });
    expect(classify("דחוף", prio)).toEqual({ kind: "local", field: "priority", value: "0" });
    expect(classify("שתיים", prio)).toEqual({ kind: "local", field: "priority", value: "2" });
    expect(classify("לא תקין", status)).toEqual({ kind: "local", field: "status", value: "non_compliant" });
    expect(classify("תקין", status)).toEqual({ kind: "local", field: "status", value: "compliant" });
  });

  it("reads 'אין' as an answer to a choice, not a skip", () => {
    const choice = { ...field, step: { ...(field as { step: object }).step, input: { kind: "choice", options: [] } } } as Question;
    expect(classify("אין", choice)).toEqual({ kind: "speech" });
  });

  it("writes a priority into its finding", () => {
    const r = report("general_safety", (x) => ({ ...x, items: [{ id: "f1", title: "x", status: "non_compliant", notes: "", estimatedCost: 0 }] }));
    expect(writeLocal(r, "f1", "priority", "0").items[0].priority).toBe(0);
  });
});

describe("satisfied and context", () => {
  it("knows whether the heading got its value", () => {
    const steps = voiceScriptFor("element_stability")!;
    const r = report("element_stability");
    const q = nextQuestion(r, steps, newGuideState())!;
    expect(satisfied(q, r, r)).toBe(false);
    expect(satisfied(q, r, { ...r, placeName: "עיריית לוד" })).toBe(true);
    expect(askedContext(q, "אלמנט")).toBe('GO שאל: "מה שם הסקר?" (שדה placeName)');
  });
});

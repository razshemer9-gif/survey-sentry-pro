import { describe, expect, it } from "vitest";
import { newReport } from "../storage";
import type { SurveyReport, SurveyType } from "../types";
import { applyProposals, composeNotes, findingId, toProposals, type Proposals } from "./apply";
import { buildContext } from "./context";
import type { GoFinding, GoResult } from "./context";

const NOW = new Date(2026, 11, 1, 9, 30);

function report(type: SurveyType, edit: (r: SurveyReport) => SurveyReport = (r) => r): SurveyReport {
  return edit({ ...newReport(type), createdAt: NOW.getTime(), surveyDate: "2026-12-01" });
}

const f = (over: Partial<GoFinding> = {}): GoFinding => ({
  op: "add", target: null, location: "קומה 2, ליד המדרגות", title: "מעקה מדרגות רופף",
  description: "המעקה רופף ואינו מקובע כראוי", risk: "סכנת נפילה", recommendation: "יש לחזק את חיבורי המעקה",
  priority: null, status: null, documentation: false, cost: null, replaceText: false, ...over,
});

const result = (findings: GoFinding[], fields: GoResult["fields"] = []): GoResult =>
  ({ findings, fields, questions: [], unplaced: null });

describe("context", () => {
  it("numbers findings as the editor does, leaving out the empty one", () => {
    const r = report("general_safety", (x) => ({
      ...x,
      items: [...x.items, { id: "a", title: "שילוט חסר", status: "non_compliant", notes: "", estimatedCost: 0, fieldNotes: "אין שילוט ביציאה" }],
    }));
    const ctx = buildContext(r, NOW);
    expect(r.items).toHaveLength(2); // the blank one a new report opens on, and ours
    expect(ctx.existing).toEqual([{ n: 2, title: "שילוט חסר", summary: "אין שילוט ביציאה" }]);
    expect(ctx.today).toBe("2026-12-01");
    expect(ctx.findings?.fields).toContain("risk");
    expect(ctx.reportFields.find((x) => x.key === "accessibilityComplianceStatus")?.options).toEqual([
      "המקום נמצא בטיחותי", "בטיחותי בכפוף לאישורים", "נדרשת ביקורת נוספת",
    ]);
  });

  it("has no findings for טופס 8, only its fields", () => {
    const ctx = buildContext(report("accessibility_form_8"), NOW);
    expect(ctx.findings).toBeNull();
    expect(ctx.reportFields.some((x) => x.key === "form8BusinessName")).toBe(true);
  });
});

describe("applying", () => {
  it("writes a finding with its place and risk in the description, the fix in its own field", () => {
    const r = report("general_safety");
    const p = toProposals(result([f({ priority: 0 })]), r);
    const { report: out, added } = applyProposals(r, p, "draft-1");
    expect(added).toBe(1);
    // The blank finding the report opened on is replaced, not left above.
    expect(out.items).toHaveLength(1);
    const it0 = out.items[0];
    expect(it0.id).toBe(findingId("draft-1", 0));
    expect(it0.title).toBe("מעקה מדרגות רופף");
    expect(it0.fieldNotes).toBe("מיקום: קומה 2, ליד המדרגות.\nהמעקה רופף ואינו מקובע כראוי.\nסיכון: סכנת נפילה.");
    expect(it0.suggestedCorrection).toBe("יש לחזק את חיבורי המעקה.");
    expect(it0.priority).toBe(0);
    expect(it0.status).toBe("non_compliant");
  });

  it("adds nothing twice when the same draft is approved again", () => {
    const r = report("general_safety");
    const p = toProposals(result([f(), f({ title: "מטף חסר", location: "לובי", description: "אין מטף", risk: null, recommendation: null })]), r);
    const once = applyProposals(r, p, "d").report;
    const twice = applyProposals(once, p, "d");
    expect(twice.added).toBe(0);
    expect(twice.report.items).toEqual(once.items);
    expect(once.items.map((x) => x.title)).toEqual(["מעקה מדרגות רופף", "מטף חסר"]);
  });

  it("adds to an existing finding without repeating itself, or replaces when told to", () => {
    const r = report("general_safety", (x) => ({
      ...x,
      items: [{ id: "rail", title: "מעקה רופף", status: "non_compliant", notes: "", estimatedCost: 0, fieldNotes: "המעקה רופף.", suggestedCorrection: "יש לחזק." }],
    }));
    const upd = f({ op: "update", target: 1, location: null, title: null, description: null, risk: null, recommendation: "יש לצבוע את המעקה" });
    const p = toProposals(result([upd]), r);
    expect(p.findings[0]).toMatchObject({ op: "update", targetId: "rail", targetNumber: 1 });
    const once = applyProposals(r, p, "d").report;
    expect(once.items[0].suggestedCorrection).toBe("יש לחזק.\nיש לצבוע את המעקה.");
    expect(once.items[0].title).toBe("מעקה רופף");
    expect(applyProposals(once, p, "d").report.items[0].suggestedCorrection).toBe("יש לחזק.\nיש לצבוע את המעקה.");

    const replace = toProposals(result([{ ...upd, replaceText: true }]), r);
    expect(applyProposals(r, replace, "d").report.items[0].suggestedCorrection).toBe("יש לצבוע את המעקה.");
  });

  it("adds an update as a new finding when its finding was deleted meanwhile", () => {
    const r = report("general_safety", (x) => ({
      ...x, items: [{ id: "rail", title: "מעקה", status: "non_compliant", notes: "", estimatedCost: 0, fieldNotes: "x" }],
    }));
    const p = toProposals(result([f({ op: "update", target: 1 })]), r);
    const gone = { ...r, items: [] };
    const out = applyProposals(gone, p, "d");
    expect(out.added).toBe(1);
    expect(out.report.items).toHaveLength(1);
  });

  it("leaves out what was unticked, and what was edited is what is written", () => {
    const r = report("general_safety");
    const p = toProposals(result([f(), f({ title: "שני" })]), r);
    const edited: Proposals = {
      ...p,
      findings: [
        { ...p.findings[0], values: { ...p.findings[0].values, title: "מעקה במדרגות הראשיות רופף" } },
        { ...p.findings[1], include: false },
      ],
    };
    const out = applyProposals(r, edited, "d").report;
    expect(out.items.map((x) => x.title)).toEqual(["מעקה במדרגות הראשיות רופף"]);
  });

  it("marks documentation, with no priority and out of the totals", () => {
    const r = report("general_safety");
    const p = toProposals(result([f({ documentation: true, priority: 1, title: "כניסה ראשית" })]), r);
    const it0 = applyProposals(r, p, "d").report.items[0];
    expect(it0.documentation).toBe(true);
    expect(it0.priority).toBeUndefined();
    expect(it0.includeInCost).toBe(false);
  });

  it("puts a risk survey's whole finding in its one field", () => {
    const r = report("risk_survey");
    const p = toProposals(result([f({ title: null })]), r);
    const it0 = applyProposals(r, p, "d").report.items[0];
    expect(it0.fieldNotes).toBe(
      "מיקום: קומה 2, ליד המדרגות.\nהמעקה רופף ואינו מקובע כראוי.\nסיכון: סכנת נפילה.\nהמלצה: יש לחזק את חיבורי המעקה.",
    );
  });

  it("writes cost on an education survey and status on element stability", () => {
    const edu = report("education_safety");
    // An education survey opens on its standing list; the new finding joins its end.
    const e = applyProposals(edu, toProposals(result([f({ cost: 1200 })]), edu), "d").report.items.at(-1)!;
    expect(e.estimatedCost).toBe(1200);
    expect(e.includeInCost).toBe(true);

    const el = report("element_stability");
    const s = applyProposals(el, toProposals(result([f({ status: "compliant", title: "סל כדורסל" })]), el), "d").report.items[0];
    expect(s.status).toBe("compliant");
    expect(s.title).toBe("סל כדורסל");
    expect(s.suggestedCorrection).toBeUndefined();
  });

  it("writes report fields through their own write: a choice, a date, a yes/no", () => {
    const gs = report("general_safety");
    const p = toProposals(result([], [
      { key: "clientName", value: "עיריית חיפה" },
      { key: "accessibilityComplianceStatus", value: "נדרשת ביקורת נוספת" },
      { key: "safetyValidUntil", value: "2026-12-05T18:00" },
    ]), gs);
    const out = applyProposals(gs, p, "d");
    expect(out.fields).toBe(3);
    expect(out.report.clientName).toBe("עיריית חיפה");
    expect(out.report.accessibilityComplianceStatus).toBe("no");
    expect(out.report.safetyValidUntil).toBe("2026-12-05T18:00");

    const f8 = report("accessibility_form_8");
    const q = toProposals(result([], [{ key: "form8BuildingApproved", value: "כן" }, { key: "form8Attendance", value: "500" }]), f8);
    const o8 = applyProposals(f8, q, "d").report;
    expect(o8.form8BuildingApproved).toBe(true);
    expect(o8.form8Attendance).toBe("500");
  });

  it("does not propose a field already holding the same value", () => {
    const gs = report("general_safety", (x) => ({ ...x, clientName: "עיריית חיפה" }));
    const p = toProposals(result([], [{ key: "clientName", value: "עיריית חיפה" }]), gs);
    expect(p.fields).toEqual([]);
    const changed = toProposals(result([], [{ key: "clientName", value: "עיריית עכו" }]), gs);
    expect(changed.fields[0]).toMatchObject({ current: "עיריית חיפה", value: "עיריית עכו" });
  });
});

describe("composeNotes", () => {
  it("writes only what there is", () => {
    const v = { location: "", title: "", description: "אין שילוט", risk: "", recommendation: "", priority: "" as const, status: "" as const, cost: "", documentation: false };
    expect(composeNotes(v, ["location", "description", "risk"])).toBe("אין שילוט.");
  });
});

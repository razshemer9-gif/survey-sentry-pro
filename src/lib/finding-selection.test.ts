import { describe, expect, it } from "vitest";
import { isIncluded, printedReport, startUnselected, usesFindingSelection } from "./finding-selection";
import { newReport } from "./storage";
import { ChecklistItem, SurveyReport } from "./types";

const item = (id: string, extra: Partial<ChecklistItem> = {}): ChecklistItem => ({
  id, title: id, status: "non_compliant", notes: "", estimatedCost: 0, ...extra,
});

describe("finding selection — סקר נגישות מתו\"ס ושירות", () => {
  it("applies to the accessibility and education surveys only", () => {
    expect(usesFindingSelection("accessibility")).toBe(true);
    expect(usesFindingSelection(undefined)).toBe(true); // reports from before types
    expect(usesFindingSelection("education_safety")).toBe(true);
    expect(usesFindingSelection("welfare_inspection")).toBe(false);
    expect(usesFindingSelection("general_safety")).toBe(false);
    expect(usesFindingSelection("bus_stop_accessibility")).toBe(false);
  });

  it("a new accessibility survey opens with every finding switched off", () => {
    const r = newReport("accessibility");
    expect(r.items.length).toBeGreaterThan(0);
    expect(r.items.every((it) => it.included === false)).toBe(true);
  });

  it("switches off the consultant's saved list too, and keeps what it carries", () => {
    const r = newReport("accessibility", [item("a", { suggestedCorrection: "תיקון", clause: "7.1" })]);
    expect(r.items).toEqual([item("a", { suggestedCorrection: "תיקון", clause: "7.1", included: false })]);
  });

  it("leaves the other report types as they were", () => {
    for (const type of ["general_safety", "welfare_inspection", "element_stability", "bus_stop_accessibility", "safety_controller"] as const) {
      expect(newReport(type).items.every((it) => it.included === undefined)).toBe(true);
    }
  });

  it("a finding from before the checkbox is in the report", () => {
    expect(isIncluded(item("old"))).toBe(true);
    expect(isIncluded(item("on", { included: true }))).toBe(true);
    expect(isIncluded(item("off", { included: false }))).toBe(false);
  });

  it("startUnselected does not change the list it was given", () => {
    const list = [item("a")];
    startUnselected(list);
    expect(list[0].included).toBeUndefined();
  });

  it("prints only the findings switched on, in their order", () => {
    const report = { ...newReport("accessibility"), items: [
      item("a", { included: false }), item("b", { included: true }), item("c", { included: false }), item("d", { included: true }),
    ] };
    expect(printedReport(report).items.map((it) => it.id)).toEqual(["b", "d"]);
    // The report being edited keeps every finding.
    expect(report.items).toHaveLength(4);
  });

  it("prints an older accessibility report whole", () => {
    const report: SurveyReport = { ...newReport("accessibility"), items: [item("a"), item("b")] };
    expect(printedReport(report)).toBe(report);
  });

  it("never drops a finding of another report type", () => {
    const report = { ...newReport("general_safety"), items: [item("a", { included: false })] };
    expect(printedReport(report)).toBe(report);
  });

  it("a new education survey opens on its standing list, every finding switched off", () => {
    const r = newReport("education_safety");
    expect(r.items).toHaveLength(16);
    expect(r.items.every((it) => it.included === false)).toBe(true);
    const fingers = r.items.find((it) => it.clause === "5.21");
    expect(fingers).toMatchObject({ title: "דלתות", notes: "מגיני אצבעות" });
  });

  it("prints only the education findings switched on", () => {
    const report = { ...newReport("education_safety"), items: [item("a", { included: false }), item("b", { included: true })] };
    expect(printedReport(report).items.map((it) => it.id)).toEqual(["b"]);
  });
});

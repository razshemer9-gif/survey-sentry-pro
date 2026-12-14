import { describe, expect, it } from "vitest";
import { REPORT_CATEGORIES, categoryTypes, uncategorizedTypes } from "./report-categories";
import { SURVEY_TYPES, getSurveyType } from "./types";

describe("report categories in the new-report picker", () => {
  const byLabel = (label: string) => REPORT_CATEGORIES.find((c) => c.label === label)!;

  it("offers the three categories the owner asked for, in his order", () => {
    expect(REPORT_CATEGORIES.map((c) => c.label)).toEqual(["נגישות", "קונסטרוקציה", "בדיקות מוסדיות"]);
  });

  it("נגישות opens the two surveys and the three טופס 8", () => {
    expect(categoryTypes(byLabel("נגישות")).map((t) => t.id)).toEqual([
      "accessibility", "bus_stop_accessibility", "accessibility_form_8b", "accessibility_form_8", "accessibility_form_8_event",
    ]);
  });

  it("קונסטרוקציה opens the element stability report and חוות רונית's form", () => {
    expect(categoryTypes(byLabel("קונסטרוקציה")).map((t) => t.id)).toEqual(["element_stability", "construction_ronit_farm"]);
  });

  it("בדיקות מוסדיות opens the education survey and the welfare inspection", () => {
    expect(categoryTypes(byLabel("בדיקות מוסדיות")).map((t) => t.id)).toEqual([
      "education_safety", "welfare_inspection",
    ]);
  });

  it("puts no type in two categories", () => {
    const all = REPORT_CATEGORIES.flatMap((c) => c.types);
    expect(new Set(all).size).toBe(all.length);
  });

  it("loses no type: every one is in a category or listed on its own", () => {
    const shown = [
      ...REPORT_CATEGORIES.flatMap((c) => categoryTypes(c).map((t) => t.id)),
      ...uncategorizedTypes().map((t) => t.id),
    ];
    expect([...shown].sort()).toEqual(SURVEY_TYPES.map((t) => t.id).sort());
  });

  it("keeps the general safety survey and בקר בטיחות outside the categories", () => {
    const loose = uncategorizedTypes().map((t) => t.id);
    expect(loose).toContain("general_safety");
    expect(loose).toContain("safety_controller");
  });

  it("drops a type that is no longer offered instead of leaving a gap", () => {
    const offered = SURVEY_TYPES.filter((t) => t.id !== "welfare_inspection");
    expect(categoryTypes(byLabel("בדיקות מוסדיות"), offered).map((t) => t.id)).toEqual(["education_safety"]);
    expect(uncategorizedTypes(offered).some((t) => t.id === "welfare_inspection")).toBe(false);
  });
});

describe("the two טופס 8 names", () => {
  it("names the מורשה נגישות opinion for the mass event, without טופס 8", () => {
    expect(getSurveyType("accessibility_form_8").label).toBe("חוות דעת מורשה נגישות לאירוע המוני");
  });

  it("leaves the approved-opinion form as it was", () => {
    expect(getSurveyType("accessibility_form_8_event").label).toBe("טופס 8 - חוות דעת מאושרת לאירוע המוני");
  });

  it("leaves what a filed report prints and is saved as untouched", () => {
    const t = getSurveyType("accessibility_form_8");
    expect(t.pdfTitle).toBe("חוות דעת מורשה נגישות");
    expect(t.filePrefix).toBe("טופס-8-חוות-דעת-נגישות");
  });

  it("tells the two apart on a report card", () => {
    expect(getSurveyType("accessibility_form_8").shortLabel)
      .not.toBe(getSurveyType("accessibility_form_8_event").shortLabel);
  });

  it("names טופס 8ב for business licensing", () => {
    expect(getSurveyType("accessibility_form_8b").label).toBe("טופס 8 ב - אישור נגישות לרישוי עסקים");
  });
});

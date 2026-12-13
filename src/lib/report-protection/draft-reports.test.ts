// A new report is created only by a real change (lib/draft-reports).
import { describe, expect, it } from "vitest";
import { holdDraft, peekDraft, releaseDraft, reportContentDiffers } from "../draft-reports";
import type { SurveyReport } from "../types";

const base = (): SurveyReport => ({
  id: "d1", createdAt: 1, updatedAt: 1, surveyType: "general_safety", placeName: "", clientName: "", address: "",
  surveyDate: "2026-12-13", items: [{ id: "i", title: "", status: "non_compliant", notes: "", estimatedCost: 0 }],
  generalNotes: "",
} as SurveyReport);

describe("unsaved new reports", () => {
  it("are held in memory only, and let go of", () => {
    const r = base();
    holdDraft(r);
    expect(peekDraft("d1")).toBe(r);
    releaseDraft("d1");
    expect(peekDraft("d1")).toBeUndefined();
  });
});

describe("what is a change", () => {
  it("the moment of saving is not", () => {
    expect(reportContentDiffers(base(), { ...base(), updatedAt: 999 })).toBe(false);
  });

  it("an equal copy is not, even when the objects are new", () => {
    expect(reportContentDiffers(base(), JSON.parse(JSON.stringify(base())))).toBe(false);
  });

  it("a field that was empty staying empty is not", () => {
    expect(reportContentDiffers(base(), { ...base(), city: "" } as SurveyReport)).toBe(false);
  });

  it("typing in a field is", () => {
    expect(reportContentDiffers(base(), { ...base(), placeName: "א" })).toBe(true);
  });

  it("a photo, a finding or a status is", () => {
    const b = base();
    expect(reportContentDiffers(b, { ...b, items: [{ ...b.items[0], photo: "data:image/jpeg;base64,AA" }] })).toBe(true);
    expect(reportContentDiffers(b, { ...b, items: [...b.items, { ...b.items[0], id: "j" }] })).toBe(true);
    expect(reportContentDiffers(b, { ...b, items: [{ ...b.items[0], status: "compliant" }] })).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { PrintableReport } from "./PrintableReport";
import { DEFAULT_SETTINGS, type SurveyReport } from "@/lib/types";

const report = (over: Partial<SurveyReport> = {}): SurveyReport => ({
  id: "r", createdAt: 1, updatedAt: 1, surveyType: "accessibility_form_8b",
  placeName: "", clientName: "", address: "", surveyDate: "2026-12-10",
  items: [], generalNotes: "",
  form8LocalAuthority: "בית שמש", form8BusinessName: "עסק לדוגמה", form8LicenseItemNumber: "4.2",
  form8BuildingApproved: true, form8ServiceApproved: true,
  ...over,
});

const text = (r: SurveyReport) =>
  render(<PrintableReport report={r} settings={DEFAULT_SETTINGS} />).container.textContent ?? "";

describe("the printed טופס 8ב", () => {
  it("prints the four parts of the licensing form with the business details", () => {
    const t = text(report());
    for (const part of ["חלק א' - פרטי העסק", "חלק ב' - פרטי מורשה נגישות", "חלק ג' - חוות הדעת של מורשה הנגישות",
      "חלק ד' - התאמות נגישות בבניין קיים שאינן באחריות בעל העסק", "אישור בעל העסק לעניין העברת הרשימה לחייב"]) {
      expect(t).toContain(part);
    }
    expect(t).toContain("בית שמש");
    expect(t).toContain("עסק לדוגמה");
    expect(t).toContain("לאחר שביקרתי במקום בו ניתן השירות ביום");
  });

  it("carries none of the event form's wording", () => {
    const t = text(report());
    expect(t).not.toContain("מקום שאינו בנין");
    expect(t).not.toContain("לא מאשר/ת");
    expect(t).not.toContain("תאריך האירוע");
  });

  it("prints אין הערות in חלק ד' when no adjustment is listed, and the rows when there are", () => {
    expect(text(report())).toContain("אין הערות");
    const t = text(report({ form8bAdjustments: [{ id: "a", description: "השלמת מעקה בכבש", clause: "2.3" }] }));
    expect(t).toContain("השלמת מעקה בכבש");
    expect(t).not.toContain("אין הערות");
  });

  it("prints the מורשה's stamp at the owner's signature too, unless the owner signed", () => {
    const settings = { ...DEFAULT_SETTINGS, reportFormats: { accessibility: { surveyType: "accessibility", signatureImage: "data:,S" } } } as never;
    const stamps = (r: SurveyReport) =>
      render(<PrintableReport report={r} settings={settings} />).container.querySelectorAll('img[alt="חותמת המורשה"]').length;
    expect(stamps(report())).toBe(2);
    expect(stamps(report({ form8OwnerSignature: "data:,O" }))).toBe(1);
  });
});

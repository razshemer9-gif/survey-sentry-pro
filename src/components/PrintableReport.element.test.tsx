import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { PrintableReport } from "./PrintableReport";
import { DEFAULT_SETTINGS, type SurveyReport } from "@/lib/types";

const report = (over: Partial<SurveyReport> = {}): SurveyReport => ({
  id: "r", createdAt: 1, updatedAt: 1, surveyType: "element_stability", reportMode: "approval",
  placeName: "אולם הספורט", clientName: "המועצה", address: "מיתר", surveyDate: "2026-12-15",
  items: [], generalNotes: "",
  ...over,
});
const text = (r: SurveyReport) =>
  render(<PrintableReport report={r} settings={DEFAULT_SETTINGS} />).container.textContent ?? "";

describe("the printed element stability approval", () => {
  it("prints the opening the editor shows, before what was inspected is typed", () => {
    expect(text(report())).toContain("הקדמה: בתאריך ה-15.12.2026, ערכתי סיור באולם הספורט, מיתר, בוצעה בדיקת קונסטרוקציה.");
  });

  it("prints the opening with what was inspected, and one typed by hand", () => {
    expect(text(report({ elementIntroDetail: "סלי כדורסל" }))).toContain("בוצעה בדיקת קונסטרוקציה בסלי כדורסל");
    expect(text(report({ elementIntroText: "הבדיקה נערכה לבקשת המועצה." }))).toContain("הקדמה: הבדיקה נערכה לבקשת המועצה.");
  });

  it("puts the opening after the cover details and before the elements", () => {
    const t = text(report());
    expect(t.indexOf("תוקף האישור")).toBeLessThan(t.indexOf("הקדמה:"));
    expect(t.indexOf("הקדמה:")).toBeLessThan(t.indexOf("תיאור האלמנט"));
  });
});

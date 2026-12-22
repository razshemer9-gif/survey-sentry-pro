import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { PrintableReport } from "./PrintableReport";
import { withOwnerSigner } from "@/lib/owner-signer";
import { DEFAULT_SETTINGS, type ConsultantSettings, type SurveyReport } from "@/lib/types";

// Owner, 22.12.2026: a מבדק בטיחות רווחה prints Yossi's details, whoever wrote it.
const report: SurveyReport = {
  id: "w", createdAt: 1, updatedAt: 1, surveyType: "welfare_inspection",
  placeName: "מעון לדוגמה", clientName: "", address: "", surveyDate: "2026-12-22", items: [], generalNotes: "",
  // The copy an older report keeps of the employee who wrote it.
  welfareInspectorFirstName: "דור", welfareInspectorLastName: "כובני", welfareInspectorId: "111111111",
  welfareInspectorPhone: "050-1111111", welfareInspectorEmail: "dor@example.invalid", welfareInspectorYearsExperience: "2",
  welfareQualification: "safety_officer", welfareRegistrationNum: "999",
  signatureDataUrl: "data:image/png;base64,DRAWN",
};
const dor: ConsultantSettings = {
  ...DEFAULT_SETTINGS, consultantName: "דור כובני", idNumber: "111111111", phone: "050-1111111",
  reportFormats: { accessibility: { surveyType: "accessibility", signatureImage: "data:image/png;base64,DOR" } },
};
const yossi = {
  consultantName: "יוסי שמר", idNumber: "222222222", phone: "052-2222222", email: "yossi@example.invalid", yearsExperience: "15",
  reportFormats: { welfare_inspection: {
    surveyType: "welfare_inspection" as const, professionalRole: "עורך מבדקים במוסדות חינוך",
    welfareRegistrationNum: "1806", signatureImage: "data:image/png;base64,YOSSI",
  } },
};

describe("the printed מבדק בטיחות רווחה", () => {
  it("prints the owner's details and stamp when an employee wrote and signed it", () => {
    const c = render(<PrintableReport report={report} settings={withOwnerSigner(report, dor, yossi)} />).container;
    const text = c.textContent ?? "";
    for (const v of ["יוסי", "שמר", "222222222", "052-2222222", "yossi@example.invalid", "1806", "15"]) expect(text).toContain(v);
    for (const v of ["כובני", "111111111", "050-1111111", "dor@example.invalid", "999"]) expect(text).not.toContain(v);
    const stamps = [...c.querySelectorAll('img[alt="חתימה"]')].map((i) => i.getAttribute("src"));
    expect(stamps).toEqual(["data:image/png;base64,YOSSI"]);
  });

  it("ticks the owner's qualification, not the one the report kept", () => {
    const c = render(<PrintableReport report={report} settings={withOwnerSigner(report, dor, yossi)} />).container;
    const box = (label: string) => [...c.querySelectorAll("div")].find((d) => d.lastElementChild?.textContent === label)!;
    expect(box("עורך מבדקי בטיחות של מוסדות חינוך").querySelector("svg")).not.toBeNull();
    expect(box("ממונה על הבטיחות (יש לצרף אישור כשירות בתוקף)").querySelector("svg")).toBeNull();
  });

  it("prints no stamp at all rather than the employee's when the owner has none", () => {
    const bare = { ...yossi, reportFormats: { welfare_inspection: { ...yossi.reportFormats.welfare_inspection, signatureImage: undefined } } };
    const c = render(<PrintableReport report={report} settings={withOwnerSigner(report, dor, bare)} />).container;
    expect(c.querySelector('img[alt="חתימה"]')).toBeNull();
  });
});

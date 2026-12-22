import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { PrintableReport } from "./PrintableReport";
import { DEFAULT_SETTINGS, type ConsultantSettings, type SurveyReport } from "@/lib/types";

// Owner, 22.12.2026: the inspector a מבדק בטיחות רווחה prints is whoever this
// type's settings name — Yossi, filled in for every employee.
const report: SurveyReport = {
  id: "w", createdAt: 1, updatedAt: 1, surveyType: "welfare_inspection",
  placeName: "מעון לדוגמה", clientName: "", address: "", surveyDate: "2026-12-22", items: [], generalNotes: "",
  // The copy an older report keeps of the employee who wrote it.
  welfareInspectorFirstName: "דור", welfareInspectorLastName: "כובני", welfareInspectorId: "111111111",
  welfareInspectorPhone: "050-1111111", welfareInspectorEmail: "dor@example.invalid", welfareInspectorYearsExperience: "2",
  welfareQualification: "safety_officer", welfareRegistrationNum: "999",
  signatureDataUrl: "data:image/png;base64,DRAWN",
};
const dor = (welfare: Record<string, string | undefined>): ConsultantSettings => ({
  ...DEFAULT_SETTINGS, consultantName: "דור כובני", idNumber: "111111111", phone: "050-1111111",
  email: "dor@example.invalid", yearsExperience: "2",
  reportFormats: {
    accessibility: { surveyType: "accessibility", signatureImage: "data:image/png;base64,DOR" },
    welfare_inspection: { surveyType: "welfare_inspection", ...welfare },
  },
});
const yossi = {
  professionalName: "יוסי שמר", signerIdNumber: "222222222", signerPhone: "052-2222222", signerEmail: "yossi@example.invalid",
  signerYearsExperience: "15", professionalRole: "עורך מבדקים במוסדות חינוך", welfareRegistrationNum: "536.10.15.12",
  signatureImage: "data:image/png;base64,YOSSI",
};
const dom = (s: ConsultantSettings) => render(<PrintableReport report={report} settings={s} />).container;

describe("the printed מבדק בטיחות רווחה", () => {
  it("prints the signer in this type's settings, not the employee or the report's old copy", () => {
    const c = dom(dor(yossi));
    const text = c.textContent ?? "";
    for (const v of ["יוסי", "שמר", "222222222", "052-2222222", "yossi@example.invalid", "536.10.15.12", "15"]) expect(text).toContain(v);
    for (const v of ["כובני", "111111111", "050-1111111", "dor@example.invalid", "999"]) expect(text).not.toContain(v);
    expect([...c.querySelectorAll('img[alt="חתימה"]')].map((i) => i.getAttribute("src"))).toEqual(["data:image/png;base64,YOSSI"]);
  });

  it("ticks the qualification its settings give", () => {
    const c = dom(dor(yossi));
    const box = (label: string) => [...c.querySelectorAll("div")].find((d) => d.lastElementChild?.textContent === label)!;
    expect(box("עורך מבדקי בטיחות של מוסדות חינוך").querySelector("svg")).not.toBeNull();
    expect(box("ממונה על הבטיחות (יש לצרף אישור כשירות בתוקף)").querySelector("svg")).toBeNull();
  });

  it("left empty, prints the person's own details, as any report does", () => {
    const text = dom(dor({})).textContent ?? "";
    expect(text).toContain("כובני");
    expect(text).toContain("111111111");
  });
});

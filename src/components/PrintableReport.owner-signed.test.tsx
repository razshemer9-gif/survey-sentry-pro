import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { PrintableReport } from "./PrintableReport";
import { newReport } from "@/lib/storage";
import { DEFAULT_SETTINGS, type ConsultantSettings, type SurveyReport, type SurveyType } from "@/lib/types";

// Owner, 22.12.2026: on these three types only Yossi appears, as though he
// had written the report himself, once his details are in the employee's settings.
const DOR = ["דור כובני", "כובני", "111111111", "050-1111111", "dor@example.invalid", "רחוב העובד", "חברת העובד", "רישיון-העובד", "DOR-STAMP", "DOR-DRAWN", "DOR-LOGO"];
const dorStamp = "data:image/png;base64,DOR-STAMP";
const format = (type: SurveyType) => ({
  surveyType: type, signatureImage: dorStamp, professionalName: "דור כובני", professionalRole: "ממונה בטיחות",
  licenseNumber: "רישיון-העובד", welfareRegistrationNum: "רישיון-העובד", companyLogo: "data:image/png;base64,DOR-LOGO",
});
const dor: ConsultantSettings = {
  ...DEFAULT_SETTINGS, consultantName: "דור כובני", companyName: "חברת העובד", idNumber: "111111111",
  phone: "050-1111111", email: "dor@example.invalid", address: "רחוב העובד", license: "רישיון-העובד",
  yearsExperience: "2", logo: "data:image/png;base64,DOR-LOGO",
  reportFormats: Object.fromEntries((["education_safety", "playground_1498", "welfare_inspection", "general_safety", "accessibility"] as SurveyType[]).map((t) => [t, format(t)])),
};
// Yossi, as the owner fills him in on every employee's settings for these types.
const yossi = (type: "education_safety" | "playground_1498" | "welfare_inspection") => ({
  surveyType: type, professionalName: "יוסי שמר", signerCompanyName: "שמר בטיחות", companyLogo: "data:image/png;base64,YOSSI-LOGO", signerIdNumber: "222222222", signerPhone: "052-2222222",
  signerEmail: "yossi@example.invalid", signerAddress: "משרד יוסי", signerYearsExperience: "15",
  signatureImage: "data:image/png;base64,YOSSI", professionalRole: "עורך מבדקים במוסדות חינוך",
  licenseNumber: "536.10.15.12", welfareRegistrationNum: "536.10.15.12",
});
const written = (type: SurveyType): SurveyReport => ({
  ...newReport(type), placeName: "מקום לדוגמה", surveyDate: "2026-12-22", generalNotes: "הערה",
  // What an employee's report can carry of its author.
  signatureDataUrl: "data:image/png;base64,DOR-DRAWN", signatureConsultantName: "דור כובני",
  playInspectorName: "דור כובני", elementInspectorName: "דור כובני", riskInspectorName: "דור כובני",
  welfareInspectorFirstName: "דור", welfareInspectorLastName: "כובני", welfareInspectorId: "111111111",
  welfareInspectorPhone: "050-1111111", welfareInspectorEmail: "dor@example.invalid", welfareInspectorYearsExperience: "2",
  items: [{ id: "i1", title: "ממצא", status: "non_compliant", notes: "תיאור", estimatedCost: 0, fieldNotes: "תיאור" }],
});

describe.each(["education_safety", "playground_1498", "welfare_inspection"] as const)("%s produced by an employee", (type) => {
  it("shows only Yossi: no name, detail or stamp of the employee anywhere on it", () => {
    const report = written(type);
    const c = render(<PrintableReport report={report} settings={{ ...dor, reportFormats: { ...dor.reportFormats, [type]: yossi(type) } }} />).container;
    const text = c.textContent ?? "";
    const images = [...c.querySelectorAll("img")].map((i) => i.getAttribute("src") ?? "");
    for (const v of DOR) {
      expect(text, `text: ${v}`).not.toContain(v);
      expect(images.join(" "), `image: ${v}`).not.toContain(v);
    }
    expect(text).toContain("יוסי");
    expect(images).toContain("data:image/png;base64,YOSSI");
  });
});

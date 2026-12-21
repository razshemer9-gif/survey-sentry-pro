import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { PrintableReport } from "./PrintableReport";
import { DEFAULT_SETTINGS, type ConsultantSettings, type SurveyReport } from "@/lib/types";
import { newReport } from "@/lib/storage";
import { getSurveyType } from "@/lib/types";
import { policeIdentity, policeProfessional, policeStamp } from "@/lib/police-annex";
import { reportIdentitySync } from "@/lib/report-identity";

const report = (over: Partial<SurveyReport> = {}): SurveyReport => ({
  ...newReport("police_annex_a"),
  id: "r", placeName: "מסעדת הים", address: "הרצל 5 נתניה", clientName: "ישראל ישראלי",
  surveyDate: "2026-12-20", policeCapacity: "120", policePlanNumber: "2026-55",
  policeConsultantName: "דור כובני", policeConsultantId: "204240501",
  ...over,
});

const settings: ConsultantSettings = {
  ...DEFAULT_SETTINGS,
  consultantName: "דור כובני", idNumber: "204240501", phone: "0506307181",
  reportFormats: {
    element_stability: { surveyType: "element_stability", signatureImage: "data:image/png;base64,CONSTRUCTOR" },
    police_annex_a: {
      surveyType: "police_annex_a", policeProfession: "הנדסאי", policeTraining: "הנדסאי בניין - הנדסת מבנים",
      policeTechniciansRegistered: "yes", policeRegistration: "47025007", policeAddress: "הבנים 78 אבן יהודה", policePhone: "050-6307181",
    },
  },
};
const dom = (r: SurveyReport, s: ConsultantSettings = settings) => render(<PrintableReport report={r} settings={s} />).container;

describe("נספח ב' משטרה", () => {
  it("is a report type that starts empty", () => {
    expect(getSurveyType("police_annex_a").label).toBe("נספח ב' משטרה");
    expect(newReport("police_annex_a").items).toEqual([]);
  });

  it("prints the form's sections in order, with the police banner on every sheet", () => {
    const c = dom(report());
    const t = c.textContent ?? "";
    const order = ["נספח ב'", "פרטי העסק", "פרטי בעל העסק", "אישור תוכנית", "אישור ביצוע", "המקום אינו מהווה סיכון", "פרטי מהנדס", "תוקף האישור", "תאריך הבדיקה", "נספח ג'", "תיק שטח"];
    const at = order.map((h) => t.indexOf(h));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(c.querySelector("[data-pdf-page-header] img")!.getAttribute("src")).toMatch(/^data:image\/jpeg/);
    expect(t).toContain("2026-55");
    expect(t).toContain("120");
  });

  it("fills section ה' from the author's settings and marks the chosen options", () => {
    const c = dom(report());
    const t = c.textContent ?? "";
    for (const v of ["דור כובני", "204240501", "הבנים 78 אבן יהודה", "050-6307181", "הנדסאי בניין - הנדסת מבנים", "47025007"]) expect(t).toContain(v);
    expect(Array.from(c.querySelectorAll("[data-police-chosen]")).map((e) => e.textContent)).toEqual(["הנדסאי", "כן"]);
  });

  it("signs with the type's stamp, else the constructor stamp", () => {
    expect(policeStamp({}, settings)).toBe("data:image/png;base64,CONSTRUCTOR");
    const own = { reportFormats: { ...settings.reportFormats, police_annex_a: { surveyType: "police_annex_a" as const, signatureImage: "OWN" } } };
    expect(policeStamp({}, own)).toBe("OWN");
    expect(dom(report()).querySelector('img[alt="חתימה וחותמת"]')!.getAttribute("src")).toBe("data:image/png;base64,CONSTRUCTOR");
  });

  it("leaves the field file blank, and out when asked", () => {
    const c = dom(report());
    expect(c.querySelector("[data-police-field-file]")!.textContent).not.toContain("ישראל ישראלי");
    expect(dom(report({ policeFieldFileOff: true })).querySelector("[data-police-field-file]")).toBeNull();
  });

  it("prints the validity's hour when one is given", () => {
    expect(dom(report({ policeValidity: "20.12.2026", policeValidityHour: "23:00" })).textContent).toContain("20.12.2026 עד השעה 23:00");
    expect(dom(report({ policeValidity: "20.12.2026" })).textContent).not.toContain("עד השעה");
  });

  it("falls back to the person's own address and phone", () => {
    const p = policeProfessional({}, { consultantName: "א", idNumber: "1", address: "נס ציונה", phone: "052" }, undefined);
    expect([p.name, p.address, p.phone, p.profession]).toEqual(["א", "נס ציונה", "052", ""]);
  });

  it("copies the name and identity number onto the author's report", () => {
    expect(policeIdentity(settings)).toEqual({ policeConsultantName: "דור כובני", policeConsultantId: "204240501" });
    const r = { ...newReport("police_annex_a"), ownerId: "me" };
    expect(reportIdentitySync(r, settings, "me")).toEqual({ policeConsultantName: "דור כובני", policeConsultantId: "204240501" });
  });
});

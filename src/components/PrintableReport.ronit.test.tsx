import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { PrintableReport } from "./PrintableReport";
import { DEFAULT_SETTINGS, type ConsultantSettings, type SurveyReport } from "@/lib/types";

const report = (over: Partial<SurveyReport> = {}): SurveyReport => ({
  id: "r", createdAt: 1, updatedAt: 1, surveyType: "construction_ronit_farm",
  placeName: "חוות רונית", clientName: "הפקות בע\"מ", address: "חוות רונית", surveyDate: "2026-12-14",
  items: [], generalNotes: "",
  elementInspectorName: "ישראל ישראלי", ronitConsultantId: "123456782", ronitConsultantPhone: "050-0000000",
  ronitCapacity: "350",
  ...over,
});

const dom = (r: SurveyReport, settings: ConsultantSettings = DEFAULT_SETTINGS) =>
  render(<PrintableReport report={r} settings={settings} />).container;
const text = (r: SurveyReport, settings?: ConsultantSettings) => dom(r, settings).textContent ?? "";

describe("the printed קונסטרוקציה- חוות רונית", () => {
  it("prints the approval and then the stability report, on a page of its own", () => {
    const c = dom(report());
    const t = c.textContent ?? "";
    for (const part of ["נוסח בעל מקצוע – יועץ בטיחות", "נוסח אישור בעל מקצוע – יועץ בטיחות", "אישור תוכניות", "אישור ביצוע", "פרטי יועץ בטיחות",
      "דוח בדיקת יציבות אלמנטים", "נבדקו:", "הערות:"]) {
      expect(t).toContain(part);
    }
    expect(t).toContain("שם בעל העסק:חוות רונית");
    expect(t.indexOf("פרטי יועץ בטיחות")).toBeLessThan(t.indexOf("דוח בדיקת יציבות אלמנטים"));
    expect(c.querySelectorAll("[data-pdf-page-break]")).toHaveLength(1);
    // The business number is printed as the form has it, with nothing filled in.
    expect(t).toContain("רשומים לעיל, ואשר מספרו הינו – (להלן תוכניות העסק), עונות");
  });

  it("names the writer as consultant and as inspector, with their details", () => {
    const t = text(report());
    expect(t).toContain("שם ומשפחה:ישראל ישראלי");
    expect(t).toContain("שם הבודק:ישראל ישראלי");
    expect(t).toContain("מספר תעודת זהות:123456782");
    expect(t).toContain("סלולארי:050-0000000");
    expect(t).toContain("הפקות בע\"מ");
  });

  it("ticks the topics that were left ticked, and only those", () => {
    const c = dom(report({ ronitTopicsOff: [10] }));
    expect(c.querySelectorAll('[data-ronit-topic="on"]')).toHaveLength(11);
    const off = c.querySelectorAll('[data-ronit-topic="off"]');
    expect(off).toHaveLength(1);
    expect(off[0].textContent).toContain("אישור מפעיל גז");
    expect(off[0].querySelector("svg")).toBeNull();
  });

  it("lists the structures that were inspected", () => {
    const t = text(report({ ronitElements: [{ id: "a", text: "במה מרכזית" }, { id: "b", text: "" }, { id: "c", text: "גגון הצללה" }] }));
    expect(t).toContain("1.במה מרכזית");
    expect(t).toContain("2.גגון הצללה");
  });

  it("closes with the stamp set for this type in the writer's settings", () => {
    const settings = {
      ...DEFAULT_SETTINGS,
      reportFormats: { construction_ronit_farm: { surveyType: "construction_ronit_farm" as const, signatureImage: "data:image/png;base64,STAMP" } },
    };
    const img = dom(report(), settings).querySelector('img[alt="חתימה וחותמת"]');
    expect(img?.getAttribute("src")).toBe("data:image/png;base64,STAMP");
    expect(dom(report()).querySelector('img[alt="חתימה וחותמת"]')).toBeNull();
  });
});

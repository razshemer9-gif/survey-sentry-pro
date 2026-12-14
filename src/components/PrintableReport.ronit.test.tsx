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
    for (const part of ["נוסח אישור בעל מקצוע – יועץ בטיחות", "אישור תוכניות", "אישור ביצוע", "פרטי יועץ בטיחות",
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

  it("ticks the topics that were left ticked, and an approval only when it was received", () => {
    const c = dom(report({ ronitTopicsOff: [6], ronitElectricianStatus: "number", ronitElectricianApproval: "E-77" }));
    expect(c.querySelectorAll('[data-ronit-topic="on"]')).toHaveLength(10);
    const off = Array.from(c.querySelectorAll('[data-ronit-topic="off"]'));
    expect(off.map((e) => e.textContent)).toEqual(["7.תאורת התמצאות.", "11.אישור טכנאי גז – לא רלוונטי."]);
    expect(off[0].querySelector("svg")).toBeNull();
    expect(c.textContent).toContain("שמספרו E-77");
  });

  it("says one thing on every page: capacity, date, inspector and validity are each typed once", () => {
    const t = text(report({ ronitValidDates: "14.12.2026 – 15.12.2026", ronitValidUntilHour: "23:00" }));
    const count = (s: string) => t.split(s).length - 1;
    expect(count("350 איש")).toBe(2);                 // topic 1 and the last closing clause
    expect(count("14.12.2026 – 15.12.2026")).toBe(2); // תוקף האישור and תוקף הבדיקה
    expect(t).toContain("תוקף האישור:14.12.2026 – 15.12.2026 עד השעה 23:00");
    expect(t).toContain("ועד לשעה 23:00.");
    expect(count("ישראל ישראלי")).toBe(3);            // consultant, inspector, beside the stamp
    expect(t).toContain("כי ביום 14.12.2026 ביקרתי");
    expect(t).toContain("תאריך הבדיקה:14.12.2026");
  });

  it("lists the structures that were inspected", () => {
    const t = text(report({ ronitElements: [{ id: "a", text: "במה מרכזית" }, { id: "b", text: "" }, { id: "c", text: "גגון הצללה" }] }));
    expect(t).toContain("1.במה מרכזית");
    expect(t).toContain("2.גגון הצללה");
  });

  it("prints an element's description and its photographs, each with its note", () => {
    const c = dom(report({ ronitElements: [
      { id: "a", text: "במה מרכזית", details: "8x6 מ', רגליים מעוגנות", photos: ["data:image/png;base64,AAA", "data:image/png;base64,BBB"], photoNotes: ["", "חיבור הקורות"] },
      { id: "b", text: "גגון הצללה" },
    ] }));
    const els = c.querySelectorAll("[data-ronit-element]");
    expect(els).toHaveLength(2);
    expect(els[0].textContent).toContain("8x6 מ', רגליים מעוגנות");
    expect(els[0].textContent).toContain("חיבור הקורות");
    expect(Array.from(els[0].querySelectorAll("img")).map((i) => i.getAttribute("src")))
      .toEqual(["data:image/png;base64,AAA", "data:image/png;base64,BBB"]);
    expect(els[1].querySelectorAll("img")).toHaveLength(0);
  });

  it("gives a photograph marked for enlarging a row of its own", () => {
    const c = dom(report({ ronitElements: [
      { id: "a", text: "במה", photos: ["data:image/png;base64,AAA", "data:image/png;base64,BBB", "data:image/png;base64,CCC"], photoLarge: [false, true] },
    ] }));
    const photos = Array.from(c.querySelectorAll<HTMLElement>("[data-ronit-photo]"));
    expect(photos.map((p) => p.dataset.ronitPhoto)).toEqual(["regular", "large", "regular"]);
    expect(photos[1].style.gridColumn).toBe("1 / -1");
    expect(photos[0].style.gridColumn).toBe("");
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

  it("prints what was typed in bold, the dates underlined, and the topics one under the other", () => {
    const c = dom(report());
    const entered = [...c.querySelectorAll<HTMLElement>("[data-ronit-entered]")];
    expect(entered.length).toBeGreaterThan(5);
    for (const e of entered) expect(Number(e.style.fontWeight)).toBeGreaterThanOrEqual(600);
    const dates = entered.filter((e) => e.dataset.ronitEntered === "date");
    expect(dates.length).toBeGreaterThanOrEqual(2);
    for (const d of dates) expect(d.style.textDecoration).toContain("underline");
    // No marker character reaches the page.
    expect(c.textContent).not.toMatch(/[\uE000-\uE002]/);
    const topics = c.querySelectorAll<HTMLElement>("[data-ronit-topic]");
    expect(topics).toHaveLength(12);
    expect(topics[0].parentElement!.style.display).not.toBe("grid");
  });

  it("keeps the four things that were checked on one page with their heading", () => {
    const block = dom(report()).querySelector<HTMLElement>("[data-ronit-checked]")!;
    expect(block.hasAttribute("data-pdf-no-break")).toBe(true);
    expect(block.textContent).toContain("נבדקו:");
    expect(block.textContent).toContain("4.תקינות משטחי הדריכה.");
  });
});

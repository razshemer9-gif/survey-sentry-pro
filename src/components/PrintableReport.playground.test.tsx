import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { PrintableReport } from "./PrintableReport";
import { withOwnerSigner } from "@/lib/owner-signer";
import { DEFAULT_SETTINGS, type ConsultantSettings, type SurveyReport } from "@/lib/types";

const report = (over: Partial<SurveyReport> = {}): SurveyReport => ({
  id: "r", createdAt: 1, updatedAt: 1, surveyType: "playground_1498",
  placeName: "פעלטון יפו", clientName: 'ש.ת פעלטון בע"מ', address: "פעלטון בנמל יפו ביתן מס' 2", surveyDate: "2026-02-03",
  items: [], generalNotes: "",
  playCertificateSerial: "002", playManufacturer: "ש.ת פעלטון", playInspectorName: "דור כובני",
  playAgeGroups: ["עד גיל 8 בליווי מבוגר"], playSurfaces: ["ספוג"], playSurfaceSupplier: "פעלטון",
  playFacilities: [{ id: "f1", text: "מתקן רב מרחב עשוי ממתכת", details: "קומה ראשונה:\nמגלשות\nקיר טיפוס", photos: ["data:image/png;base64,AAAA", "data:image/png;base64,BBBB"], photoLarge: [false, true] }],
  ...over,
});

const settings: ConsultantSettings = {
  ...DEFAULT_SETTINGS,
  consultantName: "יוסי שמר",
  reportFormats: { playground_1498: { surveyType: "playground_1498", licenseNumber: "630.10.10" } },
};
const dom = (r: SurveyReport, s: ConsultantSettings = settings) => render(<PrintableReport report={r} settings={s} />).container;

describe("the printed מתקן משחקים- ת\"י 1498", () => {
  it("prints the certificate's sections in order, with its number across the top of every sheet", () => {
    const c = dom(report());
    const t = c.textContent ?? "";
    const order = ["פרטי ההזמנה", "מפרט הבדיקה", "מהות הבדיקה", "סיכום", "הערות", "תיאור המתקנים", "טבלת סיווג הפגמים", "בודק מוסמך"];
    const at = order.map((h) => t.indexOf(h));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    const header = c.querySelector("[data-pdf-page-header]")!;
    // The company banner, and the certificate's number under it.
    expect(header.querySelector("img")!.getAttribute("src")).toMatch(/^data:image\/jpeg/);
    expect(header.textContent).toBe("בדיקת תחזוקה שנתיתתעודת בדיקה מס' 03/02/2026-002");
    expect(c.querySelector("[data-pdf-page-footer]")).not.toBeNull();
    expect(c.firstElementChild!.hasAttribute("data-pdf-page-numbers")).toBe(true);
  });

  it("fills in the order and the specification", () => {
    const t = dom(report()).textContent ?? "";
    expect(t).toContain('שם המזמין: ש.ת פעלטון בע"מ');
    expect(t).toContain("תאריך הבדיקה: 03.02.2026");
    expect(t).toContain("מענו: פעלטון בנמל יפו ביתן מס' 2");
    expect(t).toContain("מתקני משחקים לילדים מתוצרת ש.ת פעלטון");
    expect(t).toContain("המותקנים פעלטון יפו");
  });

  it("prints only the parts ticked for the site, and no line for the others", () => {
    const c = dom(report({ playParts: [1, 3] }));
    expect(Array.from(c.querySelectorAll("[data-play-part]")).map((e) => e.textContent!.slice(0, 6))).toEqual(["חלק 1 ", "חלק 3 "]);
    expect(c.textContent).toContain("למגלשות");
    expect(c.textContent).not.toContain("לקרוסלות");
    expect(c.textContent).toContain("בחלקים המפורטים להלן:");
    // A new certificate: parts 1, 7 and 8.
    expect(dom(report()).querySelectorAll("[data-play-part]")).toHaveLength(3);
  });

  it("describes a facility, heads its floors, and gives an enlarged photograph a row of its own", () => {
    const c = dom(report());
    const f = c.querySelector("[data-play-facility]")!;
    expect(f.textContent).toContain("מתקן מס' 1מתקן רב מרחב עשוי ממתכת");
    expect(f.textContent).toContain("קומה ראשונהמגלשותקיר טיפוס");
    expect(f.querySelectorAll('[data-play-photo="regular"]')).toHaveLength(1);
    expect(f.querySelectorAll('[data-play-photo="large"]')).toHaveLength(1);
  });

  it("says so when no defect was found, and says nothing about stopping the facility", () => {
    const c = dom(report());
    expect(c.querySelector("[data-play-no-defects]")).not.toBeNull();
    expect(c.textContent).not.toContain("7.2");
    expect(c.textContent).toContain('המתקנים הנ"ל מתאימים לדרישות התקן');
  });

  it("prints the defects table and the notes that follow from it", () => {
    const c = dom(report({ playDefects: [{ id: "d", text: "ריפוד קרוע", facility: "1", clause: "4.2.5", severity: "severe" }] }));
    const row = c.querySelector('[data-play-defect="severe"]')!;
    expect(row.textContent).toBe("11ריפוד קרוע4.2.5חמור");
    expect(c.querySelector("[data-play-no-defects]")).toBeNull();
    expect(c.textContent).toContain("לאור הפגמים אשר סווגו חמור – התגלו במתקן מס' 1.");
    expect(c.textContent).toContain("על בעלי המתקן למנוע הפעלתו עד לתיקונו");
    expect(c.textContent).toContain('המתקנים הנ"ל לא מתאימים לדרישות התקן');
  });

  it("closes with the name and registration in the settings, not the copy an older report keeps", () => {
    const c = dom(report());
    expect(c.querySelector("[data-play-inspector]")!.textContent).toBe("בודק מוסמךיוסי שמרמ.ר 630.10.10");
  });

  it("is signed by the owner when an employee wrote it, and even signed it", () => {
    const dor: ConsultantSettings = {
      ...DEFAULT_SETTINGS, consultantName: "דור כובני",
      reportFormats: { accessibility: { surveyType: "accessibility", signatureImage: "data:image/png;base64,DOR" } },
    };
    const signer = {
      consultantName: "יוסי שמר",
      reportFormats: { playground_1498: { surveyType: "playground_1498" as const, signatureImage: "data:image/png;base64,ENGINEER" } },
    };
    const r = report({ signatureDataUrl: "data:image/png;base64,DRAWN", signatureConsultantName: "דור כובני" });
    const c = dom(r, withOwnerSigner(r, dor, signer));
    expect(c.querySelector("[data-play-inspector]")!.textContent).toBe("בודק מוסמךיוסי שמר");
    expect(c.querySelector('img[alt="חתימה וחותמת"]')!.getAttribute("src")).toBe("data:image/png;base64,ENGINEER");
    expect(c.textContent).not.toContain("דור כובני");
    // No stamp from the owner prints none, never the author's.
    const bare = dom(r, withOwnerSigner(r, dor, { consultantName: "יוסי שמר" }));
    expect(bare.querySelector('img[alt="חתימה וחותמת"]')).toBeNull();
  });
});

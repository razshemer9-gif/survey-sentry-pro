import { describe, expect, it } from "vitest";
import {
  BUS_STOP_DEFAULT_REGULATION, BUS_STOP_DEFAULT_REQUIREMENTS,
  busStopIdentity, busStopPlaceName, busStopRegulation, busStopStartingItems, busStopTypeLabel,
  isBusStopTemplateRow, busStopExtraItem,
} from "./bus-stop";
import { reportIdentitySync } from "./report-identity";
import { newReport } from "./storage";
import type { ConsultantSettings, SurveyReport } from "./types";

const settings = (over: Partial<ConsultantSettings> = {}): ConsultantSettings => ({
  companyName: "", consultantName: "", license: "", phone: "", email: "", address: "",
  ...over,
});

describe("a new bus-stop report", () => {
  it("opens on the template's seven requirements, none of them judged yet", () => {
    const r = newReport("bus_stop_accessibility");
    expect(r.items).toHaveLength(7);
    expect(r.items.map((i) => i.title)).toEqual(BUS_STOP_DEFAULT_REQUIREMENTS.map((q) => q.title));
    expect(r.items.every((i) => i.status === "pending")).toBe(true);
    expect(r.items.every(isBusStopTemplateRow)).toBe(true);
    expect(new Set(r.items.map((i) => i.id)).size).toBe(7);
  });

  it("opens on the list in הגדרות when there is one", () => {
    const items = busStopStartingItems(settings({
      reportFormats: {
        bus_stop_accessibility: {
          surveyType: "bus_stop_accessibility",
          busStopRequirementsDefault: [
            { title: "דרך נגישה", check: "", requirement: "לפי סעיף 2.7" },
            { title: "  ", check: "", requirement: " " }, // left blank — dropped
          ],
        },
      },
    }));
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ title: "דרך נגישה", notes: "לפי סעיף 2.7", checkMethod: "" });
    expect(isBusStopTemplateRow(items[0])).toBe(true);
  });

  it("falls back to the template when the list in הגדרות was emptied", () => {
    const items = busStopStartingItems(settings({
      reportFormats: { bus_stop_accessibility: { surveyType: "bus_stop_accessibility", busStopRequirementsDefault: [] } },
    }));
    expect(items).toHaveLength(7);
  });

  it("tells an added row from the template's", () => {
    expect(isBusStopTemplateRow(busStopExtraItem())).toBe(false);
  });
});

describe("what the report prints", () => {
  it("names the stop by number and address", () => {
    expect(busStopPlaceName("1234", "הרצל 5, ראשון לציון")).toBe("תחנה 1234 — הרצל 5, ראשון לציון");
    expect(busStopPlaceName("", "הרצל 5")).toBe("הרצל 5");
    expect(busStopPlaceName(" 7 ", "")).toBe("תחנה 7");
  });

  it("prints the stop's type, and what was typed for אחר", () => {
    expect(busStopTypeLabel({ busStopType: "pole" })).toBe("תחנת עמוד");
    expect(busStopTypeLabel({ busStopType: "other", busStopTypeOther: "תחנה זמנית" })).toBe("תחנה זמנית");
    expect(busStopTypeLabel({})).toBe("");
  });

  it("prints the regulations line from הגדרות, or the template's", () => {
    expect(busStopRegulation(undefined)).toBe(BUS_STOP_DEFAULT_REGULATION);
    expect(busStopRegulation({ surveyType: "bus_stop_accessibility", busStopRegulation: "  " })).toBe(BUS_STOP_DEFAULT_REGULATION);
    expect(busStopRegulation({ surveyType: "bus_stop_accessibility", busStopRegulation: "תקנות X" })).toBe("תקנות X");
  });
});

describe("the inspector's details", () => {
  const mine = settings({
    consultantName: "יוסי שמר", idNumber: "123456789", phone: "050-0000000", email: "a@b.c",
    address: "שד' האלונים 9", accessibilityMatosRegistration: "52502",
    accessibilityMatosRegistry: 'מורשה נגישות מתו"ס ושירות',
  });

  it("are copied from הגדרות", () => {
    expect(busStopIdentity(mine)).toEqual({
      busStopExpertName: "יוסי שמר",
      busStopExpertId: "123456789",
      busStopExpertRegistration: "52502",
      busStopExpertRegistry: 'מורשה נגישות מתו"ס ושירות',
      busStopExpertAddress: "שד' האלונים 9",
      busStopExpertPhone: "050-0000000",
      busStopExpertEmail: "a@b.c",
    });
  });

  it("never let an empty box in הגדרות wipe what the report holds", () => {
    expect(busStopIdentity(settings())).toEqual({});
  });

  it("reach a report its author opens, and only its author", () => {
    const report = { ...newReport("bus_stop_accessibility"), ownerId: "me" } as SurveyReport;
    expect(reportIdentitySync(report, mine, "me")).toMatchObject({ busStopExpertName: "יוסי שמר" });
    expect(reportIdentitySync(report, mine, "someone-else")).toBeNull();
    expect(reportIdentitySync({ ...report, ...busStopIdentity(mine) }, mine, "me")).toBeNull();
  });
});

/**
 * The template's table, transcribed from the Word file a second time and
 * independently of the constant, so a slip in either is caught. The template
 * is a document the office has been filing for years; its words are not ours
 * to improve.
 */
describe("the template's seven rows, word for word", () => {
  const original = [
    ["דרך נגישה", "נגישות הדרך מהמדרכה הסמוכה לתחנה. במידה וקיים צומת סמוך יש לבחון הנמכת מדרכות. עד 4 הנמכות (שתי חציות).", '1. הדרך בקטע שבין המדרכה הסמוכה לסככת ההמתנה לתוך הסככה, וממנה לבין רחבת ההיערכות, תעמוד בדרישות ת"י 1918 חלק 1 סעיף 2.7.'],
    ["מידות התחנה והסככה", "בדיקת הצבת התחנה בהתאם לסעיף הדן במכשולים", 'א. תחנה וסככת המתנה יתאימו לדרישות ת"י 1918 חלק 1 סעיף 2.9.'],
    ["שטח מקום המתנה בסככה", "מדידת שטח ההמתנה בפועל ובדיקת ההתאמה לנדרש בתקנות", 'ב. שטח מקום ההמתנה בסככה לאדם הנע בכיסא גלגלים, בסככת המתנה, לא יפחת מ-120 ס"מ על 80 ס"מ.'],
    ["רוחב מעבר פנוי", "מדידת רוחב המעבר הפנוי בחזית הסככה/עמוד", 'ג. רוחב המעבר הפנוי בחזית הסככה ועד לשפת המדרכה, לא יפחת מ-110 ס"מ.'],
    ["מידות רחבת היערכות", "מדידת רחבת היערכות בפועל", 'ד. 1. מידות רחבת ההיערכות לא יפחתו מ-250 ס"מ לאורך המדרכה ומ-200 ס"מ לרוחבה.'],
    ["סימון רחבת היערכות", "בדיקת סימון רחבת היערכות בסככה", '2. מסגרת הרחבה תסומן בפס בצבע כחול ברוחב של 8 ס"מ לפחות צמוד לדופן סככת ההמתנה שבצד הפונה לכיוון שממנו מגיע האוטובוס.'],
    ["תחנת עמוד", "בדיקת סימון רחבת היערכות בתחנת עמוד", "הוצב בתחנה עמוד בלבד, תסומן המסגרת של רחבת ההיערכות במרחק של 5.5 מטרים מהכיוון שממנו מגיע האוטובוס."],
  ];

  it("has the template's rows, in the template's order", () => {
    expect(BUS_STOP_DEFAULT_REQUIREMENTS.map((r) => [r.title, r.check, r.requirement])).toEqual(original);
  });

  it("carries them into a new report unchanged", () => {
    const r = newReport("bus_stop_accessibility");
    expect(r.items.map((i) => [i.title, i.checkMethod, i.notes])).toEqual(original);
  });

  it("has the regulations as the template words them", () => {
    expect(BUS_STOP_DEFAULT_REGULATION.split("\n")).toEqual([
      "בהתאם לתקנות שוויון זכויות לאנשים עם מוגבלות",
      '(הסדרת נגישות לתחבורה ציבורית) תשס"ג-2003',
    ]);
  });
});

describe("the PDF's file name", () => {
  it("names the survey, the stop and the date", async () => {
    const { buildPdfFileName } = await import("./pdf");
    const r = { ...newReport("bus_stop_accessibility"), surveyDate: "2026-12-02", placeName: busStopPlaceName("21458", "הרצל 112, רמלה") };
    const name = buildPdfFileName(r);
    expect(name.startsWith("סקר-נגישות-תחנת-אוטובוס-")).toBe(true);
    expect(name).toContain("21458");
    expect(name.endsWith("2026-12-02.pdf")).toBe(true);
  });
});

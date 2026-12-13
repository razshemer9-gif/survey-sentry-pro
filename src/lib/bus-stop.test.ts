import { describe, expect, it } from "vitest";
import {
  BUS_STOP_DEFAULT_REGULATION, BUS_STOP_DEFAULT_REQUIREMENTS,
  busStopIdentity, busStopPlaceName, busStopRegulation, busStopStartingItems, busStopTypeLabel,
  isBusStopTemplateRow, busStopExtraItem,
  addBusStop, addBusStopRow, busStopReportName, busStopViewTypeLabel, busStops, removeBusStop, updateBusStop,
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

  // The company's own template: the stamp is enough, so no identity number,
  // registration number or register name (owner decision 13.12.2026).
  it("are copied from הגדרות — without identity number or registration", () => {
    expect(busStopIdentity(mine)).toEqual({
      busStopExpertName: "יוסי שמר",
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

describe("several stops in one report", () => {
  const start = (): SurveyReport => ({
    ...newReport("bus_stop_accessibility"),
    busStopNumber: "12", busStopType: "shelter", address: "הרצל 5, גבעת שמואל",
  });

  it("reads a report written before there could be more than one as one stop", () => {
    const r = start();
    const stops = busStops(r);
    expect(stops).toHaveLength(1);
    expect(stops[0]).toMatchObject({ id: undefined, number: "12", type: "shelter", address: "הרצל 5, גבעת שמואל" });
    expect(stops[0].items).toEqual(r.items);
  });

  it("adds a stop with the first stop's requirements, unjudged and its own", () => {
    const r0 = start();
    r0.items[0] = { ...r0.items[0], status: "non_compliant", fieldNotes: "אאא", photo: "data:x", title: "דרך נגישה (נוסח הדוח)" };
    const r = addBusStop(r0, settings());
    const [first, second] = busStops(r);
    expect(first.items).toHaveLength(7);
    expect(second.id).toBe(r.busStopsMore![0].id);
    expect(second.items).toHaveLength(7);
    // The report's own wording, not הגדרות' — and none of the first stop's findings.
    expect(second.items[0]).toMatchObject({ title: "דרך נגישה (נוסח הדוח)", status: "pending", busStopId: second.id });
    expect(second.items[0].fieldNotes).toBeUndefined();
    expect(second.items[0].photo).toBeUndefined();
    expect(new Set(r.items.map((i) => i.id)).size).toBe(14);
  });

  it("copies only the template's rows to a new stop, not rows the inspector added", () => {
    const r0 = addBusStopRow(start(), undefined);
    expect(busStops(r0)[0].items).toHaveLength(8);
    const r = addBusStop(r0, settings());
    expect(busStops(r)[1].items).toHaveLength(7);
  });

  it("keeps each stop's details apart, and the first stop where it always was", () => {
    let r = addBusStop(start(), settings());
    const id = r.busStopsMore![0].id;
    r = updateBusStop(r, id, { number: "34", type: "other", typeOther: "עמוד זמני", address: "ויצמן 2" });
    r = updateBusStop(r, undefined, { number: "13" });
    expect(r.busStopNumber).toBe("13");
    expect(r.address).toBe("הרצל 5, גבעת שמואל");
    const second = busStops(r)[1];
    expect(second).toMatchObject({ number: "34", address: "ויצמן 2" });
    expect(busStopViewTypeLabel(second)).toBe("עמוד זמני");
  });

  it("names the report in the lists by its first stop and how many follow", () => {
    let r = updateBusStop(start(), undefined, { number: "12" });
    expect(r.placeName).toBe("תחנה 12 — הרצל 5, גבעת שמואל");
    r = updateBusStop(addBusStop(r, settings()), undefined, {});
    expect(r.placeName).toBe("תחנה 12 — הרצל 5, גבעת שמואל (ועוד תחנה אחת)");
    r = updateBusStop(addBusStop(r, settings()), undefined, {});
    expect(r.placeName).toBe("תחנה 12 — הרצל 5, גבעת שמואל (ועוד 2 תחנות)");
    expect(busStopReportName({ address: "", busStopsMore: [{ id: "a" }] })).toBe("2 תחנות");
  });

  it("adds a row at the end of its own stop, so each stop's rows stay together", () => {
    let r = addBusStop(start(), settings());
    r = addBusStopRow(r, undefined);
    expect(r.items[7].busStopId).toBeUndefined();
    expect(isBusStopTemplateRow(r.items[7])).toBe(false);
    expect(r.items.slice(8).every((i) => i.busStopId === r.busStopsMore![0].id)).toBe(true);
    const id = r.busStopsMore![0].id;
    r = addBusStopRow(r, id);
    expect(r.items[r.items.length - 1].busStopId).toBe(id);
  });

  it("removes a stop with its rows, and leaves the others as they were", () => {
    let r = addBusStop(addBusStop(start(), settings()), settings());
    const [a, b] = r.busStopsMore!;
    r = removeBusStop(r, a.id);
    expect(r.busStopsMore).toEqual([b]);
    expect(busStops(r).map((s) => s.items.length)).toEqual([7, 7]);
    r = removeBusStop(r, b.id);
    expect(r.busStopsMore).toBeUndefined();
    expect(r.items).toHaveLength(7);
  });

  it("shows a row whose stop is missing with the first stop, rather than losing it", () => {
    const r = start();
    r.items[3] = { ...r.items[3], busStopId: "gone" };
    expect(busStops(r)[0].items).toHaveLength(7);
  });

  it("falls back to הגדרות when the first stop has no template rows left", () => {
    const r0 = { ...start(), items: [] };
    const r = addBusStop(r0, settings());
    expect(busStops(r)[1].items.map((i) => i.title)).toEqual(BUS_STOP_DEFAULT_REQUIREMENTS.map((q) => q.title));
  });
});

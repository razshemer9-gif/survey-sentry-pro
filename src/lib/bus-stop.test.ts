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

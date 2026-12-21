// The rules a Worker's report must meet before a final PDF, shared by the
// app and the server (supabase/functions/_shared/report-rules.ts).
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS, SURVEY_TYPES, type ConsultantSettings, type SurveyReport, type SurveyType } from "../types";
import { hasText, IDENTITY_KEYS, isRestrictedRole, reportReadiness } from "../report-rules";
import { form8ExpertPrefill } from "../form8-prefill";
import { welfareInspectorPrefill } from "../welfare-prefill";
import { busStopIdentity, busStopStartingItems } from "../bus-stop";
import { safetyControllerPrefill } from "../safety-controller";

vi.mock("../supabase", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: null } }) } } }));
vi.mock("../offline-db", () => ({
  getAllCachedReports: async () => [], getCachedReport: async () => undefined,
  putCachedReport: async () => {}, getDirtyRows: async () => [], isDirty: async () => false,
  markDeletedLocally: async () => {}, rowBelongsTo: () => true,
}));
vi.mock("../sync-engine", () => ({ startSyncEngine: () => {}, syncPendingReports: async () => {} }));
const { newReport } = await import("../storage");

/** A consultant whose הגדרות are all filled in - so every prefill fires. */
const settings: ConsultantSettings = {
  ...DEFAULT_SETTINGS,
  consultantName: "יועץ בדיקה", idNumber: "000000000", phone: "050-0000000", email: "x@test.invalid",
  address: "רחוב היועץ 1", companyName: "חברת בדיקה",
} as ConsultantSettings;

/** A new report exactly as the app opens it, with everything the app fills in by itself. */
function opened(type: SurveyType): SurveyReport {
  const base = newReport(type, type === "bus_stop_accessibility" ? busStopStartingItems(settings) : undefined);
  const prefill =
    type === "accessibility_form_8" || type === "accessibility_form_8_event" ? form8ExpertPrefill(settings)
    : type === "welfare_inspection" ? welfareInspectorPrefill(settings)
    : type === "bus_stop_accessibility" ? busStopIdentity(settings)
    : type === "safety_controller" ? safetyControllerPrefill(settings)
    : {};
  return {
    ...base, ...prefill,
    surveyDate: "2026-12-13",
    signatureDataUrl: "data:image/png;base64,AAAA",
    ...(type === "accessibility_form_8_event" && { form8BuildingApproved: true, form8ServiceApproved: true }),
  } as SurveyReport;
}

describe("who the restrictions apply to", () => {
  it("restricts Workers and anything unknown, never the owner or an admin", () => {
    expect(isRestrictedRole("employee")).toBe(true);
    expect(isRestrictedRole(null)).toBe(true);
    expect(isRestrictedRole(undefined)).toBe(true);
    expect(isRestrictedRole("station")).toBe(true);
    expect(isRestrictedRole("admin")).toBe(false);
    expect(isRestrictedRole("owner")).toBe(false);
  });
});

describe("a report as it is opened is never ready", () => {
  for (const { id } of SURVEY_TYPES) {
    it(`${id}: defaults, the date, the consultant's details and the signature are not content`, () => {
      const r = reportReadiness(opened(id));
      expect(r.ready).toBe(false);
      expect(r.missing.length).toBeGreaterThan(0);
    });
  }

  it("a report type added later is covered by the generic rule", () => {
    const r = reportReadiness({ surveyType: "future_type", items: [], placeName: "", address: "" });
    expect(r.ready).toBe(false);
  });
});

describe("what counts as content, per type", () => {
  const site = { placeName: "אתר בדיקה", address: "רחוב 1", city: "עיר" };

  it("written-from-scratch types need a finding with words or a photo", () => {
    for (const type of ["general_safety", "education_safety", "welfare_inspection", "element_stability", "risk_survey"] as SurveyType[]) {
      const r = { ...opened(type), ...site };
      expect(reportReadiness(r).ready, `${type} without findings`).toBe(false);
      const withFinding = { ...r, items: [{ id: "f", title: "", status: "non_compliant", notes: "", estimatedCost: 0, fieldNotes: "נמצא ליקוי" }] };
      expect(reportReadiness(withFinding).ready, `${type} with a finding`).toBe(true);
      const withPhoto = { ...r, items: [{ id: "f", title: "", status: "non_compliant", notes: "", estimatedCost: 0, photo: "data:image/jpeg;base64,AAAA" }] };
      expect(reportReadiness(withPhoto).ready, `${type} with a photo`).toBe(true);
    }
  });

  it("checklist types need a status chosen, not the one every row starts with", () => {
    for (const type of ["accessibility", "bus_stop_accessibility", "safety_controller"] as SurveyType[]) {
      const r = { ...opened(type), ...site, busStopNumber: "123" };
      expect(reportReadiness(r).ready, `${type} untouched`).toBe(false);
      const items = r.items.length ? r.items : [{ id: "x", title: "שורה", status: "pending", notes: "", estimatedCost: 0 }];
      const chosen = { ...r, items: items.map((it, i) => (i === 0 ? { ...it, status: "compliant" } : it)) };
      expect(reportReadiness(chosen).ready, `${type} with a status chosen`).toBe(true);
    }
  });

  it("טופס 8 needs its case details, not the requirement rows it starts with", () => {
    for (const type of ["accessibility_form_8", "accessibility_form_8_event"] as SurveyType[]) {
      const named = type === "accessibility_form_8"
        ? { form8BusinessName: "עסק", form8BusinessAddress: "רחוב 2" }
        : { form8EventName: "אירוע", form8EventAddress: "רחוב 3" };
      const r = { ...opened(type), ...named };
      expect(reportReadiness(r).ready, `${type} untouched`).toBe(false);
      expect(reportReadiness({ ...r, form8OpinionDate: "2026-12-13" }).ready, `${type} with a date`).toBe(true);
    }
  });

  it("the forms that hold no findings need their own details", () => {
    const cases: [SurveyType, Partial<SurveyReport>, Partial<SurveyReport>][] = [
      ["accessibility_form_8b", { form8BusinessName: "עסק", form8BusinessAddress: "רחוב 2" }, { form8OpinionDate: "2026-12-13" }],
      ["accessibility_form_8b", { form8BusinessName: "עסק", form8BusinessAddress: "רחוב 2" }, { form8bAdjustments: [{ id: "a", description: "רמפה", clause: "" }] }],
      ["construction_ronit_farm", { placeName: "חוות רונית – אירוע" }, { ronitCapacity: "500" }],
      ["construction_ronit_farm", { placeName: "חוות רונית – אירוע" }, { ronitElements: [{ id: "a", text: "במה" }] }],
      ["playground_1498", { placeName: "פארק" }, { playDefects: [{ id: "a", text: "בורג חסר" }] }],
      ["police_annex_a", { placeName: "מסעדה", address: "רחוב 2" }, { policeCapacity: "120" }],
    ];
    for (const [type, named, content] of cases) {
      const r = { ...opened(type), ...named };
      expect(reportReadiness(r).ready, `${type} untouched`).toBe(false);
      expect(reportReadiness({ ...r, ...content }).ready, `${type} filled in`).toBe(true);
    }
    // A row added and left blank is nothing.
    const blank = { ...opened("construction_ronit_farm"), placeName: "חוות רונית", ronitElements: [{ id: "a", text: " " }] };
    expect(reportReadiness(blank).ready).toBe(false);
  });

  it("a standing list counts once a finding is switched on", () => {
    for (const type of ["education_safety", "accessibility"] as SurveyType[]) {
      const r = { ...opened(type), ...site };
      expect(r.items.length).toBeGreaterThan(0);
      expect(reportReadiness(r).ready, `${type} untouched`).toBe(false);
      const on = { ...r, items: r.items.map((it, i) => (i === 0 ? { ...it, included: true } : it)) };
      expect(reportReadiness(on).ready, `${type} with a finding switched on`).toBe(true);
    }
  });

  it("spaces and invisible characters are not text", () => {
    expect(hasText("   ")).toBe(false);
    expect(hasText("​‏ ﻿")).toBe(false);
    expect(hasText(" א ")).toBe(true);
    const r = { ...opened("general_safety"), placeName: " ​", address: " ",
      items: [{ id: "f", title: "  ", status: "non_compliant", notes: "​", estimatedCost: 0, fieldNotes: " " }] };
    expect(reportReadiness(r).missing).toHaveLength(3);
  });

  it("names exactly what is missing, in Hebrew", () => {
    const r = reportReadiness({ ...opened("education_safety"), placeName: "בית ספר" });
    expect(r.missing).toEqual(["כתובת או יישוב", "תוכן מקצועי: לפחות ממצא אחד עם תיאור, תמונה או סטטוס שנבחר"]);
  });
});

describe("identity fields", () => {
  it("are the same list the database locks", () => {
    const sql = readFileSync("supabase/report-protection/01_report_protection.sql", "utf8");
    const body = /function archive\.identity_keys\(\)[\s\S]*?array\[([\s\S]*?)\]::text\[\]/.exec(sql)?.[1] ?? "";
    const keys = [...body.matchAll(/'(\w+)'/g)].map((m) => m[1]);
    expect(keys).toEqual([...IDENTITY_KEYS]);
  });
});

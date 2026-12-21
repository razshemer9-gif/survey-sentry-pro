import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildPdfFileName } from "./pdf";
import { copyOfReport } from "./duplicate-report";
import { reportContentDiffers } from "./draft-reports";
import { isNumber, parseReportNumber } from "./report-number";
import { NOT_NUMBERED_TYPES, isNumberedType } from "./report-rules";
import { REPORT_CATEGORIES } from "./report-categories";
import { arrangeReports } from "./report-sort";
import type { SurveyReport } from "./types";

const report = {
  id: "r1", createdAt: 1, updatedAt: 1, surveyType: "general_safety", placeName: "בית אבות אורנים גדרה", address: "",
  clientName: "", surveyDate: "2026-12-13", generalNotes: "", items: [],
} as unknown as SurveyReport;

describe("a report number as people type it", () => {
  it.each(["SH-2026-00042", "sh-2026-00042", "SH202600042", "2026-00042", "2026-42", " sh 2026 42 ", "SH–2026–00042", "\u2066SH-2026-00042\u2069"])(
    "%s is number 42 of 2026", (t) => expect(parseReportNumber(t)).toEqual({ year: 2026, seq: 42 }));
  it.each(["00042", "42", "SH-42"])("%s is number 42 of any year", (t) => expect(parseReportNumber(t)).toEqual({ seq: 42 }));
  it.each(["", "גדרה", "0", "2026-0", "רחוב 42", "SH"])("%j is not a number", (t) => expect(parseReportNumber(t)).toBeNull());

  it("matches exactly, never a part of a number", () => {
    expect(isNumber("SH-2026-00042", { seq: 42 })).toBe(true);
    expect(isNumber("SH-2026-00420", { seq: 42 })).toBe(false);
    expect(isNumber("SH-2027-00042", { year: 2026, seq: 42 })).toBe(false);
    expect(isNumber(null, { seq: 42 })).toBe(false);
  });
});

describe("which reports are numbered", () => {
  it("every type but the app's institutional category, the same in the app and the database", () => {
    const institutional = REPORT_CATEGORIES.find((c) => c.id === "institutional")!.types;
    expect(institutional.length).toBeGreaterThan(0);
    expect([...NOT_NUMBERED_TYPES].sort()).toEqual([...institutional].sort());
    const sql = readFileSync("supabase/report-numbers/01_report_numbers.sql", "utf8");
    const body = /function numbering\.institutional_types\(\)[\s\S]*?\$\$([\s\S]*?)\$\$/i.exec(sql)![1];
    expect([...body.matchAll(/'([a-z0-9_]+)'/g)].map((m) => m[1]).sort()).toEqual([...institutional].sort());
  });
  it("a type added later is numbered", () => expect(isNumberedType("a_type_of_the_future")).toBe(true));
});

describe("the number around the app", () => {
  it("opens the file name, and changes nothing without one", () => {
    const plain = buildPdfFileName(report), named = buildPdfFileName(report, "SH-2026-00001");
    expect(named.startsWith("SH-2026-00001 - ")).toBe(true);
    expect(named).toContain("בית אבות אורנים גדרה");
    expect(plain).not.toContain("SH-");
    expect(buildPdfFileName(report, null)).toBe(plain);
  });
  it("is not carried to a copy, and is not an edit", () => {
    const numbered = { ...report, reportNo: "SH-2026-00001" } as SurveyReport;
    expect(copyOfReport(numbered, { id: "r2", itemId: () => "i2", now: 2 })).not.toHaveProperty("reportNo");
    expect(reportContentDiffers(numbered, report)).toBe(false);
  });
  it("puts the exact number first and keeps what the server found", () => {
    const rows = ["a", "b", "c"].map((id, i) => ({ ...report, id, updatedAt: 9 - i })) as SurveyReport[];
    const got = arrangeReports(rows, { query: "42", sort: "updated", alsoMatches: (r) => r.id !== "a", first: (r) => r.id === "c" }, () => []);
    expect(got.map((r) => r.id)).toEqual(["c", "b"]);
  });
});

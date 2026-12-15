import { describe, expect, it } from "vitest";
import { derivedRowText, viewingPositionsFromText } from "./form8-derived";

// These two rows go into a חוות דעת filed with a licensing authority, so the
// wording and the count are pinned rather than assumed.
describe("derivedRowText", () => {
  it("states one adapted seat per viewing position for row 6", () => {
    expect(derivedRowText(6, 4)).toBe("4 מושבים מותאמים — אחד ליד כל מקום צפייה מיוחד.");
    expect(derivedRowText(6, 1)).toBe("1 מושבים מותאמים — אחד ליד כל מקום צפייה מיוחד.");
  });

  it("states one accessible parking space per viewing position for row 7", () => {
    expect(derivedRowText(7, 12)).toBe("12 חניות נגישות — כמספר מקומות הצפייה המיוחדים.");
  });

  it("leaves every other row alone, so nothing else is auto-written", () => {
    for (const id of [1, 2, 3, 4, 5, 8, 9, 10, 11, 12, 13, 14]) {
      expect(derivedRowText(id, 4), `row ${id}`).toBeNull();
    }
  });

  it("returns null for a count that is not a usable number", () => {
    expect(derivedRowText(6, 0)).toBeNull();
    expect(derivedRowText(6, -3)).toBeNull();
    expect(derivedRowText(7, Number.NaN)).toBeNull();
  });
});

// The count is read back from row 4's own text, so what the consultant
// actually types there has to come out right.
describe("viewingPositionsFromText", () => {
  it("reads a bare count", () => {
    expect(viewingPositionsFromText("6")).toBe(6);
    expect(viewingPositionsFromText(" 13 ")).toBe(13);
  });

  it("reads the count out of a written answer", () => {
    expect(viewingPositionsFromText("נדרשות 6 עמדות צפייה מיוחדות")).toBe(6);
    expect(viewingPositionsFromText("נדרשות 13 עמדות צפייה מיוחדות (לפי 700 מקומות ישיבה).")).toBe(13);
  });

  it("returns null when the row holds no count yet", () => {
    expect(viewingPositionsFromText("")).toBeNull();
    expect(viewingPositionsFromText("טרם נקבע")).toBeNull();
    expect(viewingPositionsFromText("0")).toBeNull();
  });
});

// ── The rows calculated from the audience figure ────────────────────────────
import {
  accessibleToiletsText, attendanceFromText, form8AutoRows, FORM8_NO_SEATS_TEXT,
  hearingReceivers, viewingPositions, withForm8Attendance, withForm8HasSeats, withForm8Requirement,
} from "./form8-derived";
import type { SurveyReport } from "./types";

const blank = (extra: Partial<SurveyReport> = {}) =>
  ({
    surveyType: "accessibility_form_8",
    form8Requirements: Array.from({ length: 14 }, (_, i) => ({ id: i + 1, response: i === 0 ? "יוצבו בכל עמדה הנותנת שירות." : "" })),
    ...extra,
  }) as SurveyReport;
const row = (r: SurveyReport, id: number) => r.form8Requirements!.find((x) => x.id === id)!.response;

describe("attendanceFromText", () => {
  it("reads the figure however it is typed", () => {
    expect(attendanceFromText("2000")).toBe(2000);
    expect(attendanceFromText("2,000")).toBe(2000);
    expect(attendanceFromText("כ-12.500 איש")).toBe(12500);
    expect(attendanceFromText("")).toBeNull();
    expect(attendanceFromText(undefined)).toBeNull();
    expect(attendanceFromText("0")).toBeNull();
  });
});

describe("the form's tables", () => {
  it("row 3 — receivers by the printed scale", () => {
    expect(hearingReceivers(500)).toBe(25);
    expect(hearingReceivers(1000)).toBe(50);
    expect(hearingReceivers(2000)).toBe(110);
    expect(hearingReceivers(10000)).toBe(350);
    expect(hearingReceivers(15000)).toBe(470);
    expect(hearingReceivers(30)).toBe(2); // 1.5 rounds up
  });

  it("row 4 — viewing positions by the printed table", () => {
    expect(viewingPositions(100)).toBe(4);
    expect(viewingPositions(600)).toBe(4);
    expect(viewingPositions(700)).toBe(13);
    expect(viewingPositions(1000)).toBe(16);
    expect(viewingPositions(2000)).toBe(24);
    expect(viewingPositions(5000)).toBe(53);
    expect(viewingPositions(20000)).toBe(113);
  });

  it("row 5 — accessible toilets by table 8.147", () => {
    expect(accessibleToiletsText(4)).toContain("8.146");
    expect(accessibleToiletsText(13)).toMatch(/^3 בתי שימוש נגישים, שמתוכם 1 משותף/);
    expect(accessibleToiletsText(24)).toMatch(/^3 /);
    expect(accessibleToiletsText(40)).toMatch(/^4 בתי שימוש נגישים, שמתוכם 1 משותף/);
    expect(accessibleToiletsText(53)).toMatch(/^5 בתי שימוש נגישים, שמתוכם 2 משותפים/);
    expect(accessibleToiletsText(80)).toMatch(/^5 /);
    expect(accessibleToiletsText(81)).toMatch(/^6 /);
    expect(accessibleToiletsText(113)).toMatch(/^7 /);
  });
});

describe("withForm8Attendance", () => {
  it("fills rows 3–7 and nothing else", () => {
    const r = withForm8Attendance(blank(), "700");
    expect(r.form8Attendance).toBe("700");
    expect(row(r, 3)).toBe("35 מקלטים אישיים למערכת עזר לשמיעה (לפי 700 משתתפים).");
    expect(row(r, 4)).toBe("נדרשות 13 עמדות צפייה מיוחדות (לפי 700 מקומות ישיבה).");
    expect(row(r, 5)).toBe("3 בתי שימוש נגישים, שמתוכם 1 משותף לשני המינים (לפי 13 מקומות ישיבה מיוחדים).");
    expect(row(r, 6)).toBe("13 מושבים מותאמים — אחד ליד כל מקום צפייה מיוחד.");
    expect(row(r, 7)).toBe("13 חניות נגישות — כמספר מקומות הצפייה המיוחדים.");
    expect(row(r, 1)).toBe("יוצבו בכל עמדה הנותנת שירות.");
    for (const id of [2, 8, 9, 10, 11, 12, 13, 14]) expect(row(r, id), `row ${id}`).toBe("");
  });

  it("follows the figure as it is typed, digit by digit", () => {
    let r = blank();
    for (const typed of ["2", "20", "200", "2000"]) r = withForm8Attendance(r, typed);
    expect(row(r, 4)).toBe("נדרשות 24 עמדות צפייה מיוחדות (לפי 2,000 מקומות ישיבה).");
    expect(row(r, 7)).toBe("24 חניות נגישות — כמספר מקומות הצפייה המיוחדים.");
  });

  it("keeps a row the מורשה wrote over", () => {
    let r = withForm8Attendance(blank(), "700");
    r = withForm8Requirement(r, 3, "40 אוזניות, לפי סיכום עם המפיק.");
    r = withForm8Attendance(r, "2000");
    expect(row(r, 3)).toBe("40 אוזניות, לפי סיכום עם המפיק.");
    expect(row(r, 4)).toMatch(/^נדרשות 24 /);
  });

  it("clears what it wrote when the figure is erased", () => {
    let r = withForm8Attendance(blank(), "700");
    r = withForm8Requirement(r, 7, "חניה ברחוב הסמוך.");
    r = withForm8Attendance(r, "");
    expect(row(r, 3)).toBe("");
    expect(row(r, 4)).toBe("");
    expect(row(r, 7)).toBe("חניה ברחוב הסמוך.");
  });

  it("a report with no rows yet gets all fourteen", () => {
    const r = withForm8Attendance(blank({ form8Requirements: undefined }), "700");
    expect(r.form8Requirements).toHaveLength(14);
    expect(row(r, 6)).toMatch(/^13 /);
  });
});

describe("האירוע כולל מושבים", () => {
  it("an event without seats gets no adapted seats, and the rest is still calculated", () => {
    let r = withForm8Attendance(blank(), "700");
    r = withForm8HasSeats(r, false);
    expect(r.form8HasSeats).toBe(false);
    expect(row(r, 6)).toBe(FORM8_NO_SEATS_TEXT);
    expect(row(r, 4)).toBe("נדרשות 13 עמדות צפייה מיוחדות (לפי 700 משתתפים).");
    expect(row(r, 3)).toMatch(/^35 /);
    expect(row(r, 7)).toMatch(/^13 חניות/);
    // …and a later change of the figure keeps it that way.
    r = withForm8Attendance(r, "2000");
    expect(row(r, 6)).toBe(FORM8_NO_SEATS_TEXT);
    expect(row(r, 7)).toMatch(/^24 חניות/);
  });

  it("switching the seats back restores the adapted seats", () => {
    let r = withForm8HasSeats(withForm8Attendance(blank(), "700"), false);
    r = withForm8HasSeats(r, true);
    expect(row(r, 6)).toBe("13 מושבים מותאמים — אחד ליד כל מקום צפייה מיוחד.");
  });

  it("unset reads as an event with seats, so earlier reports are unchanged", () => {
    expect(form8AutoRows(700, true)[6]).toBe(row(withForm8Attendance(blank(), "700"), 6));
  });
});

describe("withForm8Requirement", () => {
  it("a count typed in row 4 rewrites rows 5, 6 and 7", () => {
    const r = withForm8Requirement(withForm8Attendance(blank(), "700"), 4, "נדרשות 30 עמדות צפייה מיוחדות");
    expect(row(r, 5)).toMatch(/^4 בתי שימוש/);
    expect(row(r, 6)).toMatch(/^30 מושבים/);
    expect(row(r, 7)).toMatch(/^30 חניות/);
    expect(row(r, 3)).toMatch(/^35 /);
  });

  it("without seats, row 4 does not bring the adapted seats back", () => {
    const r = withForm8Requirement(withForm8HasSeats(blank(), false), 4, "6");
    expect(row(r, 6)).toBe(FORM8_NO_SEATS_TEXT);
    expect(row(r, 7)).toMatch(/^6 חניות/);
  });
});

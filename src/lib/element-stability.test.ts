import { describe, expect, it } from "vitest";
import {
  ELEMENT_STABILITY_DEFAULT_TERMS,
  composeElementIntro,
  resolveElementIntro,
  resolveElementValidity,
  resolveStabilityTermList,
} from "./element-stability";

const printed = (
  report: Parameters<typeof resolveElementValidity>[0],
  status?: "stable" | "unstable",
  terms?: string[],
) => resolveStabilityTermList(terms, resolveElementValidity(report), status).filter((t) => !t.hidden).map((t) => t.text);

describe("element stability — validity period", () => {
  it("a report written before the validity ticks prints exactly as it did", () => {
    const out = printed({ surveyDate: "2026-12-01", elementValidUntil: "2026-12-02T18:00" });
    expect(out).toHaveLength(8);
    expect(out[3]).toBe("תוקף האישור הינו ליום הבדיקה בלבד.");
    expect(out[7]).toBe("תוקף הבדיקה הינו לשנה ועד לתאריך ה 02.12.2026 בשעה 18:00");
    expect(resolveElementValidity({ elementValidUntil: "2026-12-02T18:00" }).coverText).toBe("02.12.2026 בשעה 18:00");
  });

  it("24 hours: clause 4 says so, and the year clause is dropped", () => {
    const report = { surveyDate: "2026-12-31", elementValidityMode: "24h" as const };
    const out = printed(report);
    expect(out).toHaveLength(7);
    expect(out[3]).toBe("תוקף האישור הינו ל-24 שעות מעת הבדיקה.");
    expect(out.join("\n")).not.toContain("לשנה");
    const v = resolveElementValidity(report);
    expect(v.until).toBe("2027-01-01");
    expect(v.coverText).toBe("24 שעות מעת הבדיקה");
  });

  it("a year: both clauses speak of the year, and the date is worked out", () => {
    const report = { surveyDate: "2026-12-13", elementValidityMode: "year" as const };
    const out = printed(report);
    expect(out).toHaveLength(8);
    expect(out[3]).toBe("תוקף האישור הינו לשנה מעת הבדיקה.");
    expect(out[7]).toBe("תוקף הבדיקה הינו לשנה ועד לתאריך ה 13.12.2027");
    expect(resolveElementValidity(report).coverText).toBe("שנה מעת הבדיקה, עד לתאריך 13.12.2027");
  });

  it("a year ignores a date typed earlier", () => {
    const v = resolveElementValidity({ surveyDate: "2026-12-13", elementValidityMode: "year", elementValidUntil: "2026-12-20T10:00" });
    expect(v.until).toBe("2027-12-13");
  });

  it("until a date (an event): clause 4 carries the date, the year clause is dropped", () => {
    const out = printed({ surveyDate: "2026-12-13", elementValidityMode: "date", elementValidUntil: "2026-12-20T23:00" });
    expect(out).toHaveLength(7);
    expect(out[3]).toBe("תוקף האישור הינו עד לתאריך ה 20.12.2026 בשעה 23:00.");
  });

  it("unstable still drops clauses 1, 3, 4 and 8 whatever the period", () => {
    const out = printed({ surveyDate: "2026-12-13", elementValidityMode: "year" }, "unstable");
    expect(out).toEqual([1, 4, 5, 6].map((i) => ELEMENT_STABILITY_DEFAULT_TERMS[i]));
  });

  it("a validity clause the owner rewrote keeps the owner's words", () => {
    const terms = ["א", "תוקף האישור לפי שיקול דעת הבודק."];
    expect(printed({ surveyDate: "2026-12-13", elementValidityMode: "24h" }, "stable", terms)).toEqual(terms);
  });

  it("the editor is told which clauses were rewritten or left out, by stored position", () => {
    const list = resolveStabilityTermList(undefined, resolveElementValidity({ surveyDate: "2026-12-13", elementValidityMode: "24h" }));
    expect(list.map((t) => t.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(list[3]).toMatchObject({ auto: true, hidden: false });
    expect(list[7]).toMatchObject({ hidden: true, hiddenReason: "validity" });
  });
});

describe("element stability — opening sentence", () => {
  const base = { surveyDate: "2026-12-13", placeName: "פארק הירקון", address: "רוקח 80, תל אביב" };

  it("fills the date and the place from the report", () => {
    expect(composeElementIntro({ ...base, elementIntroDetail: "במה מרכזית ושני מגדלי תאורה" }))
      .toBe("בתאריך ה-13.12.2026, ערכתי סיור בפארק הירקון, רוקח 80, תל אביב, בוצעה בדיקת קונסטרוקציה בבמה מרכזית ושני מגדלי תאורה");
  });

  it("uses whichever of the name and the address there is", () => {
    expect(composeElementIntro({ surveyDate: "2026-12-13", address: "רוקח 80", elementIntroDetail: "במה" }))
      .toBe("בתאריך ה-13.12.2026, ערכתי סיור ברוקח 80, בוצעה בדיקת קונסטרוקציה בבמה");
  });

  it("prints the opening before what was inspected is typed, as a whole sentence", () => {
    expect(resolveElementIntro(base))
      .toBe("בתאריך ה-13.12.2026, ערכתי סיור בפארק הירקון, רוקח 80, תל אביב, בוצעה בדיקת קונסטרוקציה.");
  });

  it("a sentence typed by hand wins, and an old free-text opening is kept", () => {
    expect(resolveElementIntro({ ...base, elementIntroDetail: "במה", elementIntroText: "הבדיקה נערכה לבקשת העירייה." }))
      .toBe("הבדיקה נערכה לבקשת העירייה.");
  });
});

import { describe, expect, it } from "vitest";
import {
  PLAY_AGE_GROUPS, PLAY_BLANK, playCertificateNumber, playCompliant, playDefectRows, playFacilityRows,
  playIdentity, playKind, playPartPatch, playParts, playSpecification, playText, toggled,
} from "./playground";
import { newReport } from "./storage";
import { DEFAULT_SETTINGS, SURVEY_TYPES, getSurveyType } from "./types";
import { uncategorizedTypes } from "./report-categories";
import { hasSettingsScreen, usesCredentials } from "./settings-types";

describe("מתקן משחקים- ת\"י 1498 as a report type", () => {
  it("is offered under the name the owner gave it, on a row of its own", () => {
    expect(getSurveyType("playground_1498").label).toBe("מתקן משחקים- ת״י 1498");
    expect(SURVEY_TYPES.some((t) => t.id === "playground_1498")).toBe(true);
    expect(uncategorizedTypes().map((t) => t.id)).toContain("playground_1498");
  });

  it("has a settings screen, without the generic role and licence rows", () => {
    expect(hasSettingsScreen("playground_1498")).toBe(true);
    expect(usesCredentials("playground_1498")).toBe(false);
  });

  it("starts with no checklist and one facility to describe", () => {
    const r = newReport("playground_1498");
    expect(r.items).toEqual([]);
    expect(r.playFacilities).toHaveLength(1);
  });

  it("carries the inspector's name from their settings", () => {
    expect(playIdentity({ ...DEFAULT_SETTINGS, consultantName: " יוסי שמר " })).toEqual({ playInspectorName: "יוסי שמר" });
    expect(playIdentity(DEFAULT_SETTINGS)).toEqual({});
  });
});

describe("the certificate's number and kind", () => {
  it("is the date of the inspection and the serial", () => {
    expect(playCertificateNumber({ surveyDate: "2026-02-03", playCertificateSerial: "002" })).toBe("03/02/2026-002");
    expect(playCertificateNumber({ surveyDate: "2026-02-03" })).toBe("03/02/2026");
  });

  it("is an annual maintenance inspection until said otherwise", () => {
    expect(playKind({})).toBe("בדיקת תחזוקה שנתית");
    expect(playKind({ playInspectionKind: "בדיקה לאחר התקנה" })).toBe("בדיקה לאחר התקנה");
  });
});

describe("the parts of the standard", () => {
  it("starts with parts 1, 7 and 8", () => {
    expect(playParts({})).toEqual([1, 7, 8]);
  });

  it("marks and unmarks a part, in the standard's order", () => {
    expect(playPartPatch({}, 3, true)).toEqual({ playParts: [1, 3, 7, 8] });
    expect(playPartPatch({ playParts: [1, 3, 7, 8] }, 7, false)).toEqual({ playParts: [1, 3, 8] });
    expect(playParts({ playParts: [] })).toEqual([]);
  });
});

describe("the facilities and the defects", () => {
  it("leaves out an empty facility and keeps the numbers of the others", () => {
    const rows = playFacilityRows({ playFacilities: [
      { id: "a", text: "מתקן רב מרחב" }, { id: "b", text: " " }, { id: "c", text: "", photos: ["p"], photoNotes: ["הערה"] },
    ] });
    expect(rows.map((r) => r.number)).toEqual([1, 3]);
    expect(rows[1].photos).toEqual([{ src: "p", note: "הערה", large: false }]);
  });

  it("leaves out a defect with nothing written and classifies one that was not as קל", () => {
    const rows = playDefectRows({ playDefects: [{ id: "a", text: "" }, { id: "b", text: "בורג חסר", facility: "2" }] });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ text: "בורג חסר", facility: "2", severity: "light" });
  });
});

describe("the summary and the notes", () => {
  const defect = (severity: "critical" | "severe" | "light", facility = "1") => ({ id: severity + facility, text: "פגם", severity, facility });

  it("without defects says the facilities meet the standard and prints the three standing notes", () => {
    const t = playText({ playAgeGroups: ["עד גיל 8 בליווי מבוגר"], playSurfaces: ["ספוג"], playSurfaceSupplier: "פעלטון" });
    expect(t.summary[0]).toBe('המתקנים הנ"ל מתאימים לדרישות התקן ת"י 1498 בסעיפים המופיעים במהות הבדיקה.');
    expect(t.notes).toEqual([
      'מתקני המשחקים הנ"ל נבדקו בהתאם לדרישות התקן לילדים עד גיל 8 בליווי מבוגר.',
      "כיסוי השטח באתר בוצע באמצעות ספוג, ספק: פעלטון.",
      "על מתקני משחקים חלה חובת תו תקן, בעל המתקן נדרש לתחזק את המתקנים באמצעות גוף בעל היתר ממכון התקנים.",
    ]);
  });

  it("with defects names their classes and facilities, and the owner's duty under 7.2", () => {
    const t = playText({ playDefects: [defect("light", "2"), defect("critical", "1"), defect("critical", "2")] });
    expect(t.notes[0]).toBe("לאור הפגמים אשר סווגו קריטי, קל – התגלו במתקן מס' 2, 1.");
    expect(t.notes[1]).toBe("לפי דרישות סעיף 7.2 חלק 7 בתקן, על בעלי המתקן למנוע הפעלתו עד לתיקונו.");
    expect(t.notes).toHaveLength(5);
  });

  it("leaves the 7.2 note out when the inspector switches it off", () => {
    const t = playText({ playDefects: [defect("light")], playStopNoteOff: true });
    expect(t.notes.some((n) => n.includes("7.2"))).toBe(false);
    expect(t.notes[0]).toContain("אשר סווגו קל");
  });

  it("follows the table until the inspector decides: a critical or severe defect is לא מתאימים", () => {
    expect(playCompliant({})).toBe(true);
    expect(playCompliant({ playDefects: [defect("light")] })).toBe(true);
    expect(playCompliant({ playDefects: [defect("severe")] })).toBe(false);
    expect(playCompliant({ playDefects: [defect("severe")], playCompliance: "compliant" })).toBe(true);
    expect(playCompliant({ playCompliance: "non_compliant" })).toBe(false);
    expect(playText({ playDefects: [defect("critical")] }).summary[0]).toContain('הנ"ל לא מתאימים לדרישות');
  });

  it("leaves a line to fill in by hand where nothing was chosen", () => {
    const t = playText({});
    expect(t.notes[0]).toContain(`לילדים ${PLAY_BLANK}.`);
    expect(playSpecification({ placeName: "פעלטון יפו" })).toEqual([
      `מתקני משחקים לילדים מתוצרת ${PLAY_BLANK}`, "המותקנים פעלטון יפו", "תיאור מפורט של המתקנים בהמשך תעודת הבדיקה",
    ]);
  });

  it("keeps ticked choices in the certificate's order", () => {
    expect(toggled(PLAY_AGE_GROUPS, ["עד גיל 8 בליווי מבוגר"], "עד גיל 3", true)).toEqual(["עד גיל 3", "עד גיל 8 בליווי מבוגר"]);
    expect(toggled(PLAY_AGE_GROUPS, ["עד גיל 3"], "עד גיל 3", false)).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import { newReport } from "../storage";
import type { SurveyReport, SurveyType } from "../types";
import { itemPhotos } from "../item-photos";
import { ConversationIO, Heard, PickedPhoto, runConversation } from "./conversation";
import { PhotoMeta } from "./photo-visits";
import { voiceScriptFor } from "./script";
import { parseChoice } from "./hebrew";

const NOW = new Date(2026, 10, 30, 19, 42);

/** Answers the questions in order, as the consultant would out loud. */
function scripted(answers: (string | Heard)[], photos: PickedPhoto[] | null = null) {
  const said: string[] = [];
  const queue = [...answers];
  const io: ConversationIO = {
    say: async (t) => { said.push(t); },
    hear: async () => {
      const next = queue.shift();
      // Out of answers: end the run rather than loop for ever.
      if (next === undefined) return { kind: "command", command: "stop" };
      return typeof next === "string" ? { kind: "speech", text: next } : next;
    },
    pickPhotos: async () => photos,
    show: () => {},
    wrote: () => {},
  };
  return { io, said, remaining: () => queue.length };
}

function harness(type: SurveyType, edit: (r: SurveyReport) => SurveyReport = (r) => r) {
  let report = edit({ ...newReport(type), createdAt: NOW.getTime(), surveyDate: "2026-11-30" });
  let n = 0;
  return {
    get report() { return report; },
    ctx: {
      getReport: () => report,
      apply: (fn: (r: SurveyReport) => SurveyReport) => { report = fn(report); },
      newId: () => `new-${++n}`,
      now: () => NOW,
    },
  };
}

const photo = (name: string, meta: PhotoMeta): PickedPhoto => ({ meta, load: async () => `data:image/jpeg;base64,${name}` });
const at = (d: number, h: number, m: number): PhotoMeta => ({ takenAt: new Date(2026, 10, d, h, m).getTime(), lat: 32.08, lon: 34.78 });

describe("general safety survey, start to finish", () => {
  it("fills the cover, the findings from photos, and the closing sections", async () => {
    const h = harness("general_safety");
    const photos = [
      photo("front", at(30, 10, 0)),
      photo("rail", at(30, 10, 5)),
      photo("elsewhere", at(29, 15, 0)), // yesterday, another site
    ];
    const { io, said, remaining } = scripted([
      "בית קפה הגליל",          // שם המקום
      "דני כהן",                // שם הלקוח
      "הרצל 5 חיפה",            // כתובת
      // the date is not asked: the report was created today
      "אישור",                  // סקר או אישור
      "דלג",                    // הערות כלליות
      "כן",                     // יש תמונות בגלריה
      "כן",                     // תמונה ראשונה לשער
      "מעקה שבור",              // ממצא — כותרת
      "אממ המעקה במדרגות שבור", // מצב קיים
      "להחליף את המעקה",        // פתרון
      "אפס",                    // קדימות
      "להוסיף ממצא בלי תמונה",  // להוסיף עוד ממצא?
      "חסר שילוט יציאה",
      "אפשר לדלג",              // מצב קיים — a skip, not words to write down
      "להתקין שילוט יציאה מואר",
      "שתיים",
      "זהו",                    // להוסיף עוד ממצא?
      "חשמלאי ואגרונום",        // אישורים
      "בטיחותי בכפוף לאישורים",
      "12 בדצמבר",              // תוקף
      "שש בערב",                // באיזו שעה
    ], photos);

    const result = await runConversation(voiceScriptFor("general_safety")!, io, h.ctx);

    expect(result).toBe("done");
    expect(remaining()).toBe(0);
    const r = h.report;
    expect(r.placeName).toBe("בית קפה הגליל");
    expect(r.clientName).toBe("דני כהן");
    expect(r.address).toBe("הרצל 5 חיפה");
    expect(r.surveyDate).toBe("2026-11-30");
    expect(r.reportMode).toBe("approval");
    expect(r.generalNotes).toBe("");
    expect(r.coverPhoto).toBe("data:image/jpeg;base64,front");
    expect(r.items).toHaveLength(2);
    // The empty finding the report opened on took the first photo.
    expect(r.items[0].title).toBe("מעקה שבור");
    expect(itemPhotos(r.items[0])).toEqual(["data:image/jpeg;base64,rail"]);
    expect(r.items[0].fieldNotes).toBe("המעקה במדרגות שבור.");
    expect(r.items[0].suggestedCorrection).toBe("להחליף את המעקה.");
    expect(r.items[0].priority).toBe(0);
    expect(r.items[1].title).toBe("חסר שילוט יציאה");
    expect(r.items[1].fieldNotes).toBeUndefined();
    expect(r.items[1].priority).toBe(2);
    expect(r.requiredApprovals).toEqual(["אישור חשמלאי בודק", "אגרונום"]);
    expect(r.accessibilityComplianceStatus).toBe("yes");
    expect(r.safetyValidUntil).toBe("2026-12-12T18:00");
    // The photo from another day was left out, and she said so.
    expect(said).toContain("יש 2 תמונות מהאתר. תמונה אחת אחרת צולמה במקום או ביום אחר, והיא לא תיכנס. נעבור עליהן אחת אחת.");
    // Read back once, with a single full stop.
    expect(said).toContain("רשמתי: המעקה במדרגות שבור.");
  });
});

describe("navigation", () => {
  it("חזור asks the previous question again; סיום stops and keeps what was said", async () => {
    const h = harness("element_stability");
    const { io, said } = scripted(["בדיקה א", "חזור", "בדיקה ב", "עיריית חיפה", "סיום"]);
    const result = await runConversation(voiceScriptFor("element_stability")!, io, h.ctx);
    expect(result).toBe("stopped");
    expect(h.report.placeName).toBe("בדיקה ב");
    expect(h.report.clientName).toBe("עיריית חיפה");
    expect(said.some((s) => s.startsWith("שם הסקר רשום: בדיקה א"))).toBe(true);
    expect(said[said.length - 1]).toContain("עצרתי");
  });

  it("buttons on the screen work like the words", async () => {
    const h = harness("risk_survey");
    const { io } = scripted([{ kind: "command", command: "skip" }, "עיריית אריאל", { kind: "command", command: "stop" }]);
    await runConversation(voiceScriptFor("risk_survey")!, io, h.ctx);
    expect(h.report.placeName).toBe("");
    expect(h.report.clientName).toBe("עיריית אריאל");
  });

  it("two silences move on instead of stalling", async () => {
    const h = harness("risk_survey");
    const { io } = scripted([{ kind: "silence" }, { kind: "silence" }, "הלקוח"]);
    await runConversation(voiceScriptFor("risk_survey")!, io, h.ctx);
    expect(h.report.placeName).toBe("");
    expect(h.report.clientName).toBe("הלקוח");
  });

  it("does not ask what is already filled", async () => {
    const h = harness("risk_survey", (r) => ({ ...r, placeName: "פסטיבל", clientName: "עירייה" }));
    const { io, said } = scripted(["פארק הירקון"]);
    await runConversation(voiceScriptFor("risk_survey")!, io, h.ctx);
    expect(h.report.address).toBe("פארק הירקון");
    expect(said.some((s) => s.includes("מה שם האירוע"))).toBe(false);
  });
});

describe("the survey date", () => {
  it("is read back for a report from another day, and can be changed by voice", async () => {
    const h = harness("risk_survey", (r) => ({
      ...r,
      placeName: "א", clientName: "ב", address: "ג",
      createdAt: new Date(2026, 10, 25).getTime(),
      surveyDate: "2026-11-25",
    }));
    const { io, said } = scripted(["אתמול"]);
    await runConversation(voiceScriptFor("risk_survey")!, io, h.ctx);
    expect(said.some((s) => s.includes("תאריך הסיור רשום 25 בנובמבר 2026. להשאיר אותו?"))).toBe(true);
    expect(h.report.surveyDate).toBe("2026-11-29");
  });
});

describe("photos", () => {
  it("a further photo can join the element before it", async () => {
    const h = harness("element_stability", (r) => ({
      ...r, placeName: "א", clientName: "ב", address: "ג", elementIntroText: "הקדמה",
    }));
    const photos = [photo("pole1", at(30, 9, 0)), photo("pole2", at(30, 9, 2)), photo("bench", at(30, 9, 10))];
    const { io } = scripted([
      "כן",           // יש תמונות
      "עמוד תאורה",   // תמונה 1 — האלמנט
      "תקין",
      "דלג",
      "אותו אלמנט",   // תמונה 2 — אותו עמוד
      "ספסל",         // תמונה 3
      "לא תקין",
      "הספסל רעוע",
      "לא",           // אלמנט נוסף בלי תמונה
    ], photos);
    await runConversation(voiceScriptFor("element_stability")!, io, h.ctx);
    const items = h.report.items;
    expect(items).toHaveLength(2);
    expect(items[0].title).toBe("עמוד תאורה");
    expect(items[0].status).toBe("compliant");
    expect(itemPhotos(items[0])).toEqual(["data:image/jpeg;base64,pole1", "data:image/jpeg;base64,pole2"]);
    expect(items[1].title).toBe("ספסל");
    expect(items[1].status).toBe("non_compliant");
    expect(items[1].fieldNotes).toBe("הספסל רעוע.");
  });

  it("asks which visit when the photos are from two places on the survey day", async () => {
    const h = harness("risk_survey", (r) => ({ ...r, placeName: "א", clientName: "ב", address: "ג" }));
    const photos = [
      photo("a1", { takenAt: new Date(2026, 10, 30, 9, 0).getTime(), lat: 32.08, lon: 34.78 }),
      photo("b1", { takenAt: new Date(2026, 10, 30, 9, 40).getTime(), lat: 32.79, lon: 34.99 }),
      photo("b2", { takenAt: new Date(2026, 10, 30, 9, 45).getTime(), lat: 32.79, lon: 34.99 }),
    ];
    const { io, said } = scripted(["כן", "השני", "בור פתוח", "כבל חשוף", "לא"], photos);
    await runConversation(voiceScriptFor("risk_survey")!, io, h.ctx);
    expect(said.some((s) => s.includes("איזה מהם שייך לדוח"))).toBe(true);
    expect(h.report.items.map((it) => it.fieldNotes)).toEqual(["בור פתוח.", "כבל חשוף."]);
    expect(h.report.items.map((it) => it.photo)).toEqual(["data:image/jpeg;base64,b1", "data:image/jpeg;base64,b2"]);
  });

  it("מחק drops the photo and its finding", async () => {
    const h = harness("risk_survey", (r) => ({ ...r, placeName: "א", clientName: "ב", address: "ג" }));
    const photos = [photo("x", at(30, 9, 0)), photo("y", at(30, 9, 1))];
    const { io } = scripted(["כן", "מחק", "כן", "שלולית", "לא"], photos);
    await runConversation(voiceScriptFor("risk_survey")!, io, h.ctx);
    expect(h.report.items).toHaveLength(1);
    expect(h.report.items[0].photo).toBe("data:image/jpeg;base64,y");
    expect(h.report.items[0].fieldNotes).toBe("שלולית.");
  });
});

describe("טופס 8", () => {
  it("row 4 fills rows 6 and 7, and part D can be skipped altogether", async () => {
    const filled = (r: SurveyReport): SurveyReport => ({
      ...r,
      form8LocalAuthority: "א", form8FileNumber: "1", form8BusinessName: "ב", form8EventDate: "2026-12-01",
      form8Attendance: "500", form8LicenseItemNumber: "2", form8BusinessAddress: "ג", form8BusinessOwnerName: "ד",
      form8BusinessOwnerId: "3", form8BuildingApproved: true, form8ServiceApproved: true,
      form8InspectionDataDate: "2026-11-30", form8OpinionDate: "2026-11-30",
    });

    const yes = harness("accessibility_form_8", filled);
    const empty = yes.report.form8Requirements!.filter((x) => !x.response).map((x) => x.id);
    expect(empty).toContain(4);
    const answers = ["כן", ...empty.map((id) => (id === 4 ? "6 עמדות צפייה" : "דלג"))];
    const run1 = scripted(answers);
    await runConversation(voiceScriptFor("accessibility_form_8")!, run1.io, yes.ctx);
    const rows = yes.report.form8Requirements!;
    expect(rows.find((x) => x.id === 4)!.response).toBe("6 עמדות צפייה.");
    expect(rows.find((x) => x.id === 6)!.response).toContain("6 מושבים מותאמים");
    expect(rows.find((x) => x.id === 7)!.response).toContain("6 חניות נגישות");

    const no = harness("accessibility_form_8", filled);
    const run2 = scripted(["לא", "דלג"]); // no part D; no owner's signature date
    const result = await runConversation(voiceScriptFor("accessibility_form_8")!, run2.io, no.ctx);
    expect(result).toBe("done");
    expect(run2.said.some((s) => s.includes("סעיף"))).toBe(false);
  });
});

describe("coverage", () => {
  it("every report type but the accessibility survey has a script", () => {
    const types: SurveyType[] = [
      "general_safety", "education_safety", "welfare_inspection", "element_stability",
      "risk_survey", "accessibility_form_8", "accessibility_form_8_event",
    ];
    for (const t of types) expect(voiceScriptFor(t)?.length).toBeGreaterThan(0);
    expect(voiceScriptFor("accessibility")).toBeNull();
    expect(voiceScriptFor(undefined)).toBeNull();
  });

  it("every field of every script can be written", async () => {
    // Answer every question with something sensible and make sure nothing throws.
    for (const t of ["education_safety", "welfare_inspection", "accessibility_form_8_event"] as SurveyType[]) {
      const h = harness(t);
      const answers = Array.from({ length: 80 }, (_, i) => (i % 3 === 0 ? "כן" : i % 3 === 1 ? "היום" : "טקסט לדוגמה"));
      const { io } = scripted(answers);
      const result = await runConversation(voiceScriptFor(t)!, io, h.ctx);
      expect(["done", "stopped"]).toContain(result);
    }
  });
});

describe("choices that are hard to hear", () => {
  const ready = (r: SurveyReport): SurveyReport => ({ ...r, placeName: "א", clientName: "ב", address: "ג" });

  it("a misheard word still picks the right option", async () => {
    const h = harness("general_safety", ready);
    const { io } = scripted(["שקר", "סיום"]);
    await runConversation(voiceScriptFor("general_safety")!, io, h.ctx);
    expect(h.report.reportMode).toBe("survey");
  });

  it("says what she heard, offers numbers, and in the end asks a plain yes or no", async () => {
    const h = harness("general_safety", ready);
    const { io, said } = scripted(["בננה", "תפוז", "לא", "סיום"]);
    await runConversation(voiceScriptFor("general_safety")!, io, h.ctx);
    expect(said).toContain("לא הבנתי. שמעתי: בננה. אפשר לומר את המספר. אחת: סקר. שתיים: אישור.");
    expect(said).toContain("כן או לא: סקר?");
    expect(h.report.reportMode).toBe("approval");
  });

  it("a number picks by position", async () => {
    const h = harness("general_safety", ready);
    const { io } = scripted(["שתיים", "סיום"]);
    await runConversation(voiceScriptFor("general_safety")!, io, h.ctx);
    expect(h.report.reportMode).toBe("approval");
  });

  it("every option of every question is understood as itself", () => {
    const types: SurveyType[] = [
      "general_safety", "education_safety", "welfare_inspection", "element_stability",
      "risk_survey", "accessibility_form_8", "accessibility_form_8_event",
    ];
    for (const t of types) {
      for (const step of voiceScriptFor(t)!) {
        const inputs = step.type === "field" ? [step.input] : step.type === "items" ? step.fields.map((f) => f.input) : [];
        for (const input of inputs) {
          if (input.kind !== "choice") continue;
          for (const option of input.options) {
            for (const k of option.keywords) {
              expect(parseChoice(k, input.options)?.value, `${t}: "${k}"`).toBe(option.value);
            }
          }
        }
      }
    }
  });
});

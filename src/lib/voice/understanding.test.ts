// What she understands of the way people actually answer — not only the one
// word the prompt suggests. Each table is a list of real answers and what
// they mean.

import { describe, expect, it } from "vitest";
import { newReport } from "../storage";
import type { SurveyReport, SurveyType } from "../types";
import { ConversationIO, Heard, PickedPhoto, runConversation } from "./conversation";
import {
  detectCommand,
  detectItemCommand,
  echoReadings,
  isYesOnly,
  parseAnother,
  parseChoice,
  parseSpokenDate,
  parseSpokenTime,
  parseYesNo,
} from "./hebrew";
import { approvalsFromSpeech, isDocumentationAnswer, voiceScriptFor } from "./script";

describe("commands, said any way", () => {
  const table: [string, string | null][] = [
    // skip
    ["דלג", "skip"], ["לדלג", "skip"], ["אפשר לדלג", "skip"], ["תדלגי", "skip"], ["דלג על זה", "skip"],
    ["תדלגי על זה בבקשה", "skip"], ["בוא נדלג", "skip"], ["נדלג", "skip"], ["לשאלה הבאה", "skip"],
    ["הבא", "skip"], ["תמשיכי", "skip"], ["המשך", "skip"], ["אין", "skip"], ["אין לי", "skip"],
    ["לא יודע", "skip"], ["לא, דלג", "skip"], ["טוב, דלג", "skip"], ["יאללה תמשיכי", "skip"],
    // back
    ["חזור", "back"], ["תחזרי", "back"], ["חזרה", "back"], ["לחזור אחורה", "back"], ["בואי נחזור", "back"],
    ["חזור לשאלה הקודמת", "back"], ["טעות", "back"], ["טעיתי", "back"], ["תתקני", "back"],
    // stop
    ["סיום", "stop"], ["סיימנו", "stop"], ["לסיים", "stop"], ["תעצרי", "stop"], ["עצור", "stop"],
    ["די", "stop"], ["מספיק", "stop"], ["אפשר לסיים", "stop"],
    // repeat, help
    ["שוב", "repeat"], ["עוד פעם", "repeat"], ["מה", "repeat"], ["לא שמעתי", "repeat"], ["לא הבנתי", "repeat"],
    ["תחזרי על השאלה", "repeat"], ["תגידי שוב", "repeat"], ["מה השאלה", "repeat"], ["עזרה", "help"],
    // answers that only contain a command word
    ["יש לחזור ולתקן את המעקה", null], ["צריך לסיים את העבודות", null], ["המשך הגדר שבור", null],
    ["די רחב", null], ["השער סגור", null], ["יציאה חסומה", null], ["מעקה שבור", null], ["כן", null], ["לא", null],
  ];
  it.each(table)("%s → %s", (said, command) => {
    expect(detectCommand(said)).toBe(command);
  });
});

describe("inside a finding", () => {
  const table: [string, string | null][] = [
    ["אותו ממצא", "attach"], ["זה אותו ממצא", "attach"], ["אותו דבר", "attach"], ["צרף לקודם", "attach"],
    ["תצרפי לממצא הקודם", "attach"], ["זה המשך של הקודם", "attach"], ["שייך לקודם", "attach"],
    ["אותו אלמנט", "attach"], ["גם לקודם", "attach"], ["אותו מפגע", "attach"],
    ["מחק", "delete"], ["תמחקי", "delete"], ["תמחקי את זה", "delete"], ["למחוק", "delete"],
    ["תמחקי את התמונה", "delete"], ["לא רלוונטי", "delete"], ["התמונה לא רלוונטית", "delete"],
    ["בלי התמונה הזאת", "delete"], ["לא צריך את התמונה", "delete"], ["תורידי את זה", "delete"],
    ["חזור לקודם", null], ["הקודם", null], ["לא צריך", null], ["הממצא הקודם היה שבור", null], ["מעקה", null],
  ];
  it.each(table)("%s → %s", (said, command) => {
    expect(detectItemCommand(said)).toBe(command);
  });
});

describe("yes and no, said any way", () => {
  const table: [string, boolean | null][] = [
    ["כן", true], ["כן כן", true], ["כן יש", true], ["יש", true], ["יש לי", true], ["בטח", true],
    ["ברור", true], ["אין בעיה", true], ["למה לא", true], ["אוקיי", true], ["בסדר", true], ["קדימה", true],
    ["תוסיפי", true], ["להוסיף", true], ["אני רוצה להוסיף", true], ["כן תשימי", true], ["תשימי", true],
    ["נכון", true], ["כאן", true], ["אני חושב שכן", true], ["צריך", true],
    ["לא", false], ["לא תודה", false], ["אין", false], ["אין לי", false], ["אין עוד", false], ["זהו", false],
    ["זה הכל", false], ["סיימתי", false], ["מספיק", false], ["ממש לא", false], ["בכלל לא", false],
    ["לא צריך", false], ["אל תשימי", false], ["לא להוסיף", false], ["בטח שלא", false], ["אני חושב שלא", false],
    ["לא יודע", null], ["לא בטוח", null], ["בננה", null], ["דלג", null], ["טוב, דלג", null], ["אפשר לדלג", null],
  ];
  it.each(table)("%s → %s", (said, yes) => {
    expect(parseYesNo(said)).toBe(yes);
  });

  it("answers for one question only", () => {
    const keep = ["להשאיר", "תשאירי"];
    expect(parseYesNo("תשאירי", { yes: keep })).toBe(true);
    expect(parseYesNo("תשאירי", { yes: ["תמחקי"], no: keep })).toBe(false);
    expect(parseYesNo("תמחקי", { yes: ["תמחקי"], no: keep })).toBe(true);
  });
});

describe("להוסיף עוד ממצא?", () => {
  const table: [string, string | null][] = [
    ["כן", "yes"], ["להוסיף", "yes"], ["עוד ממצא", "yes"], ["יש עוד", "yes"],
    ["להוסיף ממצא נוסף עם תמונה", "photo"], ["עם תמונה", "photo"], ["כן עם תמונה", "photo"],
    ["יש לי עוד תמונות", "photo"], ["מהגלריה", "photo"], ["לא, עם תמונה", "photo"],
    ["בלי תמונה", "noPhoto"], ["כן בלי", "noPhoto"], ["להוסיף ממצא בלי תמונה", "noPhoto"], ["ללא תמונה", "noPhoto"],
    ["לא", "no"], ["זהו", "no"], ["אין עוד", "no"], ["סיימתי", "no"], ["לא תודה", "no"], ["אין עוד תמונות", "no"],
    ["בננה", null],
  ];
  it.each(table)("%s → %s", (said, answer) => {
    expect(parseAnother(said)).toBe(answer);
  });
});

describe("the end of her question, caught by the microphone", () => {
  it("is taken off for every reading of a yes or a command", () => {
    const readings = echoReadings("לא בדוח כן", "יש לך בגלריה תמונות מהאתר שעוד לא בדוח?").map((r) => r.text);
    expect(readings[0]).toBe("כן");
    expect(readings[readings.length - 1]).toBe("לא בדוח כן");
  });
});

// ── The three things that went wrong on the road ────────────────────────────

const NOW = new Date(2026, 11, 1, 9, 0);

function run(type: SurveyType, answers: (string | Heard)[], opts: { edit?: (r: SurveyReport) => SurveyReport; photos?: PickedPhoto[] } = {}) {
  let report: SurveyReport = (opts.edit ?? ((r) => r))({ ...newReport(type), createdAt: NOW.getTime(), surveyDate: "2026-12-01" });
  const said: string[] = [];
  let photoRequests = 0;
  const queue = [...answers];
  const io: ConversationIO = {
    say: async (t) => { said.push(t); },
    hear: async () => {
      const next = queue.shift();
      if (next === undefined) return { kind: "command", command: "stop" };
      return typeof next === "string" ? { kind: "speech", text: next } : next;
    },
    pickPhotos: async () => { photoRequests++; return opts.photos ?? null; },
    show: () => {},
    wrote: () => {},
  };
  let n = 0;
  return runConversation(voiceScriptFor(type)!, io, {
    getReport: () => report,
    apply: (fn) => { report = fn(report); },
    newId: () => `id-${++n}`,
    now: () => NOW,
  }).then((result) => ({ result, report, said, photoRequests, left: queue.length }));
}

const filled = (r: SurveyReport): SurveyReport => ({ ...r, placeName: "א", clientName: "ב", address: "ג" });

describe("on the road", () => {
  it.each([
    "לדלג",
    "אפשר לדלג",
    "לדלג לדלג",           // her "…אפשר לדלג" caught, then the answer
    "אפשר לדלג אפשר לדלג",
    "תדלגי על זה בבקשה",
    "בוא נדלג",
  ])("'%s' to the introduction skips it instead of writing it down", async (answer) => {
    const out = await run("element_stability", [answer, "סיום"], { edit: filled });
    expect(out.report.elementIntroText ?? "").toBe("");
    expect(out.said).toContain("דילגתי.");
    expect(out.said.some((s) => s.startsWith("רשמתי"))).toBe(false);
  });

  it.each([
    "כן",
    "כן יש",
    "יש לי",
    "בגלריה כן",            // the last word of her question, then the answer
    "מהאתר בגלריה כן",
  ])("'%s' to 'photos in the gallery?' opens the gallery", async (answer) => {
    const out = await run("risk_survey", [answer, "לא"], { edit: filled });
    expect(out.photoRequests).toBe(1);
    expect(out.said.some((s) => s.startsWith("לא הבנתי"))).toBe(false);
  });

  it("'להוסיף ממצא נוסף עם תמונה' opens the gallery again", async () => {
    const out = await run("general_safety", [
      "סקר", "דלג",                       // סוג מסמך, הערות כלליות
      "לא",                               // תמונות בגלריה — not yet
      "להוסיף ממצא נוסף עם תמונה",        // להוסיף עוד ממצא?
      "זהו",
    ], { edit: filled });
    expect(out.photoRequests).toBe(1);
    expect(out.said.some((s) => s.startsWith("לא הבנתי"))).toBe(false);
  });

  it("a plain yes to 'another one?' asks with or without a photo", async () => {
    const out = await run("risk_survey", ["לא", "כן", "בלי", "שלולית מים", "זהו"], { edit: filled });
    expect(out.said).toContain("עם תמונה מהגלריה, או בלי?");
    expect(out.report.items.map((i) => i.fieldNotes)).toEqual(["שלולית מים."]);
    expect(out.result).toBe("done");
  });

  it("'דלג' works on every kind of question, and is never written down", async () => {
    // A welfare inspection has text, choice, date and yes/no questions.
    const answers = Array.from({ length: 60 }, () => "דלג");
    const out = await run("welfare_inspection", answers);
    expect(out.said.some((s) => s.startsWith("רשמתי") || s.startsWith("סימנתי"))).toBe(false);
    expect(out.report.placeName).toBe("");
    expect(out.report.welfarePurposeType).toBeUndefined();
    expect(out.result).toBe("done");
  });
});

describe("more of how people talk", () => {
  it.each([
    ["רגע", "wait"], ["חכי רגע", "wait"], ["שנייה", "wait"], ["תני לי רגע", "wait"],
    ["לא נכון", "back"], ["זה לא נכון", "back"], ["מה רשמת", "back"], ["תקריאי", "back"], ["טעית", "back"],
  ])("%s → %s", (said, command) => {
    expect(detectCommand(said)).toBe(command);
  });

  it.each(["דלג על התמונה", "תדלגי על התמונה הזאת"])("'%s' inside a finding drops the photo", (said) => {
    expect(detectItemCommand(said)).toBe("delete");
  });

  it("a choice said with a 'not' in it", () => {
    const mode = voiceScriptFor("general_safety")!.find((s) => s.id === "reportMode")!;
    const options = mode.type === "field" && mode.input.kind === "choice" ? mode.input.options : [];
    expect(parseChoice("זה סקר ולא אישור", options)?.value).toBe("survey");
    expect(parseChoice("לא אישור, סקר", options)?.value).toBe("survey");
    expect(parseChoice("לא סקר", options)).toBeNull();
  });

  it.each([["כן", true], ["כן יש", true], ["יש לי", true], ["כן המעקה שבור", false], ["פסקה קצרה", false]])(
    "'%s' is only a yes: %s",
    (said, only) => {
      expect(isYesOnly(said as string)).toBe(only);
    },
  );

  it("'כן' to 'יש פסקת הקדמה?' waits for the words instead of writing 'כן'", async () => {
    const out = await run("element_stability", ["כן", "הבדיקה נערכה לבקשת העירייה", "סיום"], { edit: filled });
    expect(out.said).toContain("בבקשה, אני מקשיבה.");
    expect(out.report.elementIntroText).toBe("הבדיקה נערכה לבקשת העירייה.");
  });

  it("'רגע' holds the question; what is said next is the answer", async () => {
    const out = await run("risk_survey", ["רגע", { kind: "silence" }, "פסטיבל האביב", "סיום"]);
    expect(out.said).toContain("בסדר, אני מחכה.");
    expect(out.report.placeName).toBe("פסטיבל האביב");
  });

  it("'רגע', then 'מוכן', asks the question again", async () => {
    const out = await run("risk_survey", ["רגע", "מוכן", "פסטיבל האביב", "סיום"]);
    expect(out.said.filter((s) => s === "מה שם האירוע?")).toHaveLength(2);
    expect(out.report.placeName).toBe("פסטיבל האביב");
  });

  it("'לא נכון' goes back to the answer before and reads it out", async () => {
    const out = await run("risk_survey", ["פסטיבל הסתיו", "לא נכון", "פסטיבל האביב", "סיום"]);
    expect(out.said.some((s) => s.startsWith("שם האירוע רשום: פסטיבל הסתיו"))).toBe(true);
    expect(out.report.placeName).toBe("פסטיבל האביב");
  });

  it("'לא נכון' to a yes/no question is a correction, not a no", async () => {
    // "יש לך תמונות?" follows the address; "לא נכון" goes back to it.
    const out = await run(
      "risk_survey",
      ["פארק", "לא נכון", "פארק הירקון", "לא", "זהו"],
      { edit: (r) => ({ ...r, placeName: "א", clientName: "ב" }) },
    );
    expect(out.said.some((s) => s.startsWith("מיקום האירוע רשום: פארק."))).toBe(true);
    expect(out.report.address).toBe("פארק הירקון");
    expect(out.photoRequests).toBe(0);
    expect(out.result).toBe("done");
  });
});

describe("dates and times, said naturally", () => {
  // Tuesday, 1 December 2026
  const tue = new Date(2026, 11, 1, 9, 0);
  it.each([
    ["ה-12 לחודש", false, "2026-11-12"],
    ["ה-12 לחודש", true, "2026-12-12"],
    ["ב-3 בחודש הבא", false, "2027-01-03"],
    ["ביום ראשון", false, "2026-11-29"],
    ["ביום שלישי", false, "2026-12-01"],
    ["עד יום חמישי", true, "2026-12-03"],
    ["יום שלישי הבא", false, "2026-12-08"],
    ["בשבת שעברה", false, "2026-11-28"],
    ["לפני שבוע", false, "2026-11-24"],
    ["לפני שבועיים", false, "2026-11-17"],
    ["לפני שלושה ימים", false, "2026-11-28"],
    ["בעוד חודש", true, "2027-01-01"],
    ["שנה מהיום", true, "2027-12-01"],
    ["לשנה", true, "2027-12-01"],
    ["לחצי שנה", true, "2027-06-01"],
    ["שלושה חודשים מהיום", true, "2027-03-01"],
    ["סוף החודש", true, "2026-12-31"],
    ["עד סוף השנה", true, "2026-12-31"],
    ["שבוע הבא", true, "2026-12-08"],
    ["מחר", true, "2026-12-02"],
  ] as [string, boolean, string][])("%s (ahead: %s) → %s", (said, future, iso) => {
    expect(parseSpokenDate(said, tue, { future })).toBe(iso);
  });

  it("an hour said with ב in front of it", () => {
    expect(parseSpokenTime("מחר בשש בערב")).toBe("18:00");
    expect(parseSpokenTime("ב-6 וחצי בערב")).toBe("18:30");
    expect(parseSpokenTime("ב-12 בדצמבר")).toBeNull();
  });

  it("a validity date and hour in one breath, with no second question", async () => {
    // photos? another? notes, result, validity
    const out = await run("element_stability", ["דלג", "דלג", "דלג", "יציבים", "מחר בשש בערב", "סיום"], {
      edit: (r) => ({ ...filled(r), elementIntroText: "הקדמה", items: [] }),
    });
    expect(out.report.elementValidUntil).toBe("2026-12-02T18:00");
    expect(out.said).not.toContain("ובאיזו שעה?");
  });
});

describe("and a few more", () => {
  it.each([["לא בטוח", "skip"], ["סיימתי", "skip"], ["אין הערות", "skip"]])("%s → %s", (said, c) => {
    expect(detectCommand(said)).toBe(c);
  });

  it("provisions that hold are a yes", () => {
    expect(parseYesNo("מתקיימות")).toBe(true);
    expect(parseYesNo("לא מתקיימות")).toBe(false);
  });

  it("a documentation photo said in a sentence", () => {
    expect(isDocumentationAnswer("זו תמונת תיעוד")).toBe(true);
    expect(isDocumentationAnswer("תיעוד")).toBe(true);
    expect(isDocumentationAnswer("תיעוד של הכניסה לבניין הראשי")).toBe(false);
    expect(isDocumentationAnswer("מעקה שבור")).toBe(false);
  });

  it("an approval not on the list keeps its own name", () => {
    expect(approvalsFromSpeech("צריך אישור כיבוי אש")).toEqual(["אישור כיבוי אש"]);
    expect(approvalsFromSpeech("חשמלאי ואגרונום")).toEqual(["אישור חשמלאי בודק", "אגרונום"]);
  });

  it("'תודה' after she reads an answer back is not the next answer", async () => {
    const out = await run("risk_survey", ["פסטיבל האביב", "תודה", "עיריית אריאל", "סיום"]);
    expect(out.report.placeName).toBe("פסטיבל האביב");
    expect(out.report.clientName).toBe("עיריית אריאל");
    expect(out.said.some((s) => s.startsWith("לא הבנתי"))).toBe(false);
  });

  it("'תודה' to a choice question is not an answer either", async () => {
    const out = await run("general_safety", ["תודה", "אישור", "סיום"], { edit: filled });
    expect(out.report.reportMode).toBe("approval");
    expect(out.said.some((s) => s.startsWith("לא הבנתי"))).toBe(false);
  });
});

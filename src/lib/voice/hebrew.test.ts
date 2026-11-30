import { describe, expect, it } from "vitest";
import {
  cleanDictation,
  detectCommand,
  detectItemCommand,
  hebrewWordsToNumber,
  mergeTranscriptSegments,
  parseChoice,
  parseNumber,
  parseSpokenDate,
  parseSpokenTime,
  parseYesNo,
  speakableDate,
} from "./hebrew";

const NOW = new Date(2026, 10, 30, 19, 42); // 30 Nov 2026

describe("commands", () => {
  it("are recognised only as the whole answer", () => {
    expect(detectCommand("דלג")).toBe("skip");
    expect(detectCommand("תדלגי בבקשה")).toBe("skip");
    expect(detectCommand("חזור")).toBe("back");
    expect(detectCommand("סיום")).toBe("stop");
    expect(detectCommand("די")).toBe("stop");
    expect(detectCommand("די רחב")).toBeNull();
    expect(detectCommand("מעקה שבור בכניסה")).toBeNull();
    expect(detectCommand("עוד פעם")).toBe("repeat");
  });

  it("item commands are separate", () => {
    expect(detectItemCommand("אותו ממצא")).toBe("attach");
    expect(detectItemCommand("מחק")).toBe("delete");
    expect(detectItemCommand("דלג")).toBeNull();
  });
});

describe("yes / no", () => {
  it("reads the first word", () => {
    expect(parseYesNo("כן")).toBe(true);
    expect(parseYesNo("כן, בטח")).toBe(true);
    expect(parseYesNo("אוקיי")).toBe(true);
    expect(parseYesNo("לא")).toBe(false);
    expect(parseYesNo("ממש לא")).toBe(false);
    expect(parseYesNo("אין")).toBe(false);
    expect(parseYesNo("מעקה")).toBeNull();
  });
});

describe("choices", () => {
  const stability = [
    { value: "stable", label: "יציבים", keywords: ["יציבים", "יציב"] },
    { value: "unstable", label: "לא יציבים", keywords: ["לא יציבים", "לא יציב", "לא"] },
  ];
  it("prefers the longest matching phrase", () => {
    expect(parseChoice("לא יציבים", stability)?.value).toBe("unstable");
    expect(parseChoice("המתקנים יציבים", stability)?.value).toBe("stable");
  });
  it("accepts a prefixed word", () => {
    expect(parseChoice("ביציבים", stability)?.value).toBe("stable");
  });
  it("picks by ordinal", () => {
    expect(parseChoice("השני", stability)?.value).toBe("unstable");
    expect(parseChoice("אפשרות 1", stability)?.value).toBe("stable");
  });
  it("whole words only", () => {
    const opts = [{ value: "x", label: "x", keywords: ["יש"] }];
    expect(parseChoice("ישן", opts)).toBeNull();
  });
});

describe("numbers", () => {
  it("words", () => {
    expect(hebrewWordsToNumber("שתים עשרה")).toBe(12);
    expect(hebrewWordsToNumber("עשרים ואחת")).toBe(21);
    expect(hebrewWordsToNumber("שלוש מאות וחמישים")).toBe(350);
    expect(hebrewWordsToNumber("אלף וחמש מאות")).toBe(1500);
    expect(hebrewWordsToNumber("שלושת אלפים")).toBe(3000);
    expect(hebrewWordsToNumber("שלושה אלף")).toBe(3000);
    expect(hebrewWordsToNumber("אלפיים")).toBe(2000);
  });
  it("digits, with a multiplier word after them", () => {
    expect(parseNumber("1,500 שקל")).toBe(1500);
    expect(parseNumber("בערך 5 אלף")).toBe(5000);
    expect(parseNumber("מאתיים שקל")).toBe(200);
    expect(parseNumber("לא יודע")).toBeNull();
  });
});

describe("dates", () => {
  it("relative days", () => {
    expect(parseSpokenDate("היום", NOW)).toBe("2026-11-30");
    expect(parseSpokenDate("אתמול", NOW)).toBe("2026-11-29");
    expect(parseSpokenDate("שלשום", NOW)).toBe("2026-11-28");
    expect(parseSpokenDate("מחר", NOW)).toBe("2026-12-01");
  });
  it("day and month, in digits or words", () => {
    expect(parseSpokenDate("ה-12 בנובמבר", NOW)).toBe("2026-11-12");
    expect(parseSpokenDate("שתים עשרה בנובמבר", NOW)).toBe("2026-11-12");
    expect(parseSpokenDate("עשרים ואחת לאוקטובר 2025", NOW)).toBe("2025-10-21");
    expect(parseSpokenDate("12/11", NOW)).toBe("2026-11-12");
    expect(parseSpokenDate("3.1.27", NOW)).toBe("2027-01-03");
  });
  it("takes the nearest year when none is said", () => {
    const jan = new Date(2027, 0, 5);
    expect(parseSpokenDate("28 בדצמבר", jan)).toBe("2026-12-28");
  });
  it("is null when there is no date", () => {
    expect(parseSpokenDate("לא זוכר", NOW)).toBeNull();
    expect(parseSpokenDate("31 בפברואר", NOW)).toBeNull();
  });
  it("reads a date back", () => {
    expect(speakableDate("2026-11-12")).toBe("12 בנובמבר 2026");
    expect(speakableDate("2026-12-01T18:00")).toBe("1 בדצמבר 2026, בשעה 18:00");
  });
});

describe("times", () => {
  it("after בשעה only, inside a longer answer", () => {
    expect(parseSpokenTime("12 בדצמבר בשעה 18:00")).toBe("18:00");
    expect(parseSpokenTime("12 בדצמבר בשעה שש בערב")).toBe("18:00");
    expect(parseSpokenTime("עד 12 בדצמבר")).toBeNull();
  });
  it("bare, as the answer to באיזו שעה", () => {
    expect(parseSpokenTime("שש בערב", { bare: true })).toBe("18:00");
    expect(parseSpokenTime("עד שמונה וחצי", { bare: true })).toBe("08:30");
    expect(parseSpokenTime("22", { bare: true })).toBe("22:00");
  });
});

describe("dictation", () => {
  it("drops hesitations and stutters, keeps emphasis", () => {
    expect(cleanDictation("אממ מעקה ה ה שבור", { sentence: true })).toBe("מעקה ה שבור.");
    expect(cleanDictation("גבוה מאוד מאוד")).toBe("גבוה מאוד מאוד");
  });
  it("a sentence ends with a full stop, a name does not", () => {
    expect(cleanDictation("חסר מאחז יד", { sentence: true })).toBe("חסר מאחז יד.");
    expect(cleanDictation("חסר מאחז יד.", { sentence: true })).toBe("חסר מאחז יד.");
    expect(cleanDictation("דני כהן")).toBe("דני כהן");
  });
  it("merges cumulative recogniser segments", () => {
    expect(mergeTranscriptSegments(["מעקה", "מעקה שבור", "מעקה שבור בכניסה"])).toBe("מעקה שבור בכניסה");
    expect(mergeTranscriptSegments(["מעקה שבור", "בכניסה"])).toBe("מעקה שבור בכניסה");
  });
});

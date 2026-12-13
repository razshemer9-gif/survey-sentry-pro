import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  canEditClauses, canStartReportOfType, OWNER_ONLY_CLAUSE_FIELDS, startableTypes,
  startingSafetyClauses, withoutLockedClauses,
} from "./clause-lock";
import {
  SAFETY_CLAUSES_DEFAULT, SAFETY_CLAUSES_LEGACY, SAFETY_CLAUSE_OPTIONAL,
  safetyClauses, safetyFencingNote,
} from "./general-safety";
import { RISK_SURVEY_DEFAULT_FENCING_NOTE, riskDisclaimers, RISK_DISCLAIMERS_DEFAULT } from "./risk-survey";
import { copyOfReport } from "./duplicate-report";
import { getSurveyType, SURVEY_TYPES, type SurveyReport } from "./types";

vi.mock("./supabase", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: null } }) } } }));
vi.mock("./offline-db", () => ({
  getAllCachedReports: async () => [], getCachedReport: async () => undefined,
  putCachedReport: async () => {}, getDirtyRows: async () => [], isDirty: async () => false,
  markDeletedLocally: async () => {}, rowBelongsTo: () => true,
}));
vi.mock("./sync-engine", () => ({ startSyncEngine: () => {}, syncPendingReports: async () => {} }));

const { newReport } = await import("./storage");

/**
 * The owner merged the risk survey into the general-safety survey on
 * 13.12.2026 and made the notes and disclaimers his alone to write. These
 * are the promises that came with it, each one as a test.
 */

const md5 = (s: string) => createHash("md5").update(s, "utf8").digest("hex");

describe("the wording every new general-safety report starts with", () => {
  // Fingerprints of the eight clauses as the owner saved them in his own
  // report (live report b196dc07…, read on 13.12.2026). A changed comma
  // fails here: the wording is his, and is not to be tidied.
  const OWNER_WORDING_MD5 = [
    "88a6ac7ad1255b11a46828453225c59a",
    "ba656c7c5bb934dae064704dfb065bda",
    "1387d3c237c4e8cd78795a87686981f5",
    "25322d5254394d5be542f6815f50e6e2",
    "e8ad03057948e4ef094048b3dccce4be",
    "2ce645b80deb9f73f46cb810b5a8e86e",
    "0fdbf349b517cdac95b947d9706c2e0b",
    "6f852c07a6e16e24c9600528915d8127",
  ];

  it("is the owner's eight clauses, letter for letter and in his order", () => {
    expect(SAFETY_CLAUSES_DEFAULT.map(md5)).toEqual(OWNER_WORDING_MD5);
  });

  it("is stamped on a new report when it is created", () => {
    const r = newReport("general_safety");
    expect(r.safetyClauses).toEqual([...SAFETY_CLAUSES_DEFAULT]);
    expect(safetyClauses(r)).toEqual([...SAFETY_CLAUSES_DEFAULT]);
  });

  it("is a copy of its own, so one report cannot change another's", () => {
    const a = newReport("general_safety");
    const b = newReport("general_safety");
    a.safetyClauses!.push("רק כאן");
    expect(b.safetyClauses).toHaveLength(8);
    expect(SAFETY_CLAUSES_DEFAULT).toHaveLength(8);
  });

  it("gives way to the company's list once the owner has saved one", () => {
    expect(newReport("general_safety", undefined, ["א", "ב"]).safetyClauses).toEqual(["א", "ב"]);
  });

  it("never opens a report with no disclaimers because the company list was unreadable", () => {
    for (const broken of [undefined, null, [], ["", "  "], "טקסט", { a: 1 }, [1, 2]]) {
      expect(startingSafetyClauses(broken), JSON.stringify(broken)).toEqual([...SAFETY_CLAUSES_DEFAULT]);
    }
  });

  it("is given to no other report type", () => {
    for (const t of SURVEY_TYPES.filter((t) => t.id !== "general_safety")) {
      expect(newReport(t.id).safetyClauses, t.id).toBeUndefined();
    }
  });
});

describe("reports written before the change", () => {
  const old = (over: Partial<SurveyReport> = {}) => ({ surveyType: "general_safety", ...over }) as SurveyReport;

  it("go on printing the five clauses they always printed, and the sixth", () => {
    expect(safetyClauses(old())).toEqual([...SAFETY_CLAUSES_LEGACY, SAFETY_CLAUSE_OPTIONAL]);
  });

  it("go on leaving the sixth out where its box was off", () => {
    expect(safetyClauses(old({ selectedClauses: [] }))).toEqual([...SAFETY_CLAUSES_LEGACY]);
  });

  it("keep the wording somebody gave them by hand", () => {
    expect(safetyClauses(old({ safetyClauses: ["נוסח ישן שנערך"] }))).toEqual(["נוסח ישן שנערך"]);
  });

  it("have the old wording itself left exactly as it was", () => {
    expect(SAFETY_CLAUSES_LEGACY.map(md5)).toEqual([
      md5("המקום נבדק באזורים המיועדים להימצאות קהל בלבד."),
      md5("מובהר בזאת כי האישור שנמסר הינו עבור השירות שהתקבל ונכון לרגע הבדיקה בלבד."),
      md5("במידה ובוצע כל שינוי במקום לאחר הבדיקה, יש לעצור את הפעילות ולזמן בדיקה מחודשת."),
      md5("במידה וקיימות מערכות חשמל ו/או גז, מחובת המזמין לזמן בדיקה."),
      md5("אין לעשות כל שינוי במבנים אלא בידיעת הבודק ובאישורו. כל שינוי/שימוש שיעשה ללא אישור יהיה באחריות המזמין בלבד ותוקף האישור יבוטל."),
    ]);
  });

  it("print no fencing instruction they never had", () => {
    expect(safetyFencingNote(old(), RISK_SURVEY_DEFAULT_FENCING_NOTE).enabled).toBe(false);
  });

  it("leave an existing risk survey's disclaimers and fencing note alone", () => {
    const risk = { surveyType: "risk_survey" } as SurveyReport;
    expect(riskDisclaimers(risk)).toEqual([...RISK_DISCLAIMERS_DEFAULT]);
    expect(riskDisclaimers({ riskDisclaimers: ["שלי"] })).toEqual(["שלי"]);
  });
});

describe("the fencing instruction in a general-safety report", () => {
  it("starts switched off", () => {
    const r = newReport("general_safety");
    expect(r.riskFencingNoteEnabled).toBe(false);
    expect(safetyFencingNote(r, RISK_SURVEY_DEFAULT_FENCING_NOTE).enabled).toBe(false);
  });

  it("prints the risk survey's wording once its box is ticked", () => {
    const r = { ...newReport("general_safety"), riskFencingNoteEnabled: true };
    expect(safetyFencingNote(r, RISK_SURVEY_DEFAULT_FENCING_NOTE))
      .toEqual({ enabled: true, text: RISK_SURVEY_DEFAULT_FENCING_NOTE });
  });

  it("prints what was typed over it", () => {
    const r = { ...newReport("general_safety"), riskFencingNoteEnabled: true, riskFencingNote: "נוסח אחר" };
    expect(safetyFencingNote(r, RISK_SURVEY_DEFAULT_FENCING_NOTE).text).toBe("נוסח אחר");
  });
});

describe("who may change the notes and disclaimers", () => {
  it("is the owner, and nobody else", () => {
    expect(canEditClauses("owner")).toBe(true);
    for (const role of ["admin", "employee", null, undefined, "", "OWNER", "manager"]) {
      expect(canEditClauses(role), String(role)).toBe(false);
    }
  });

  it("covers every field a clause is kept in", () => {
    expect([...OWNER_ONLY_CLAUSE_FIELDS].sort()).toEqual(["riskDisclaimers", "safetyClauses", "selectedClauses"]);
  });

  it.each(["employee", "admin", null, undefined])("drops a change to them made by %s", (role) => {
    const patch = withoutLockedClauses(
      { placeName: "גן העיר", safetyClauses: ["שונה"], selectedClauses: [], riskDisclaimers: [] }, role,
    );
    expect(patch).toEqual({ placeName: "גן העיר" });
  });

  it("drops an attempt to remove them, which is a change like any other", () => {
    expect(withoutLockedClauses({ safetyClauses: undefined, riskDisclaimers: undefined }, "employee")).toEqual({});
  });

  it("lets the owner's change through untouched", () => {
    const patch = { safetyClauses: ["נוסח חדש"], selectedClauses: undefined };
    expect(withoutLockedClauses(patch, "owner")).toBe(patch);
  });

  it("leaves everything else an employee does exactly as it was", () => {
    const patch = { placeName: "א", riskFencingNoteEnabled: true, requiredApprovals: ["קונסטרוקציה"] };
    expect(withoutLockedClauses(patch, "employee")).toBe(patch);
  });
});

describe("duplicating a report", () => {
  const original = {
    ...newReport("general_safety"),
    safetyClauses: ["סעיף שהבעלים כתב לדוח הזה", "ועוד אחד"],
  };
  const copy = copyOfReport(original, { id: "copy", itemId: () => "i", now: 5 });

  it("carries the original's clauses across unchanged", () => {
    expect(copy.safetyClauses).toEqual(original.safetyClauses);
  });

  it("names the original, so the database can hold the copy to its clauses", () => {
    expect(copy.copiedFromId).toBe(original.id);
  });
});

describe("סקר סיכונים after the merge", () => {
  it("cannot be started", () => {
    expect(canStartReportOfType("risk_survey")).toBe(false);
    expect(startableTypes(SURVEY_TYPES).map((t) => t.id)).not.toContain("risk_survey");
  });

  it("is the only type taken away", () => {
    expect(startableTypes(SURVEY_TYPES)).toHaveLength(SURVEY_TYPES.length - 1);
    expect(canStartReportOfType("general_safety")).toBe(true);
  });

  it("is still a known type, so its existing reports open, list and print as before", () => {
    expect(SURVEY_TYPES.map((t) => t.id)).toContain("risk_survey");
    expect(getSurveyType("risk_survey").label).toBe("סקר סיכונים");
    expect(getSurveyType("risk_survey").pdfTitle).toBe("סקר סיכונים");
  });
});

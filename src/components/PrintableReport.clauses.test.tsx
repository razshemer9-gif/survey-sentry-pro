import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { PrintableReport } from "./PrintableReport";
import { SAFETY_CLAUSES_DEFAULT, SAFETY_CLAUSES_LEGACY, SAFETY_CLAUSE_OPTIONAL } from "@/lib/general-safety";
import { RISK_DISCLAIMERS_DEFAULT, RISK_SURVEY_DEFAULT_FENCING_NOTE, RISK_SURVEY_SUBTITLE } from "@/lib/risk-survey";
import { DEFAULT_SETTINGS, type SurveyReport } from "@/lib/types";

/**
 * The printed page — the same component draws the preview and the PDF, so
 * what is found here is what the client receives.
 */
const report = (over: Partial<SurveyReport> = {}): SurveyReport => ({
  id: "r", createdAt: 1, updatedAt: 1, surveyType: "general_safety",
  placeName: "גן העיר", clientName: "", address: "", surveyDate: "2026-12-13",
  items: [], generalNotes: "", ...over,
});

const printed = (r: SurveyReport) => render(<PrintableReport report={r} settings={DEFAULT_SETTINGS} />).container;

describe("the notes and disclaimers on the printed general-safety report", () => {
  it("prints all eight clauses in full, numbered and in order", () => {
    const page = printed(report({ safetyClauses: [...SAFETY_CLAUSES_DEFAULT] }));
    const text = page.textContent ?? "";
    let from = text.indexOf("הערות וסייגים");
    expect(from).toBeGreaterThan(-1);
    SAFETY_CLAUSES_DEFAULT.forEach((clause, i) => {
      const at = text.indexOf(`${i + 1}.${clause}`, from);
      expect(at, `clause ${i + 1}`).toBeGreaterThan(-1);
      from = at;
    });
  });

  it("prints an old report with the wording it always had", () => {
    const text = printed(report()).textContent ?? "";
    for (const clause of [...SAFETY_CLAUSES_LEGACY, SAFETY_CLAUSE_OPTIONAL]) expect(text).toContain(clause);
    expect(text).not.toContain(SAFETY_CLAUSES_DEFAULT[0]);
  });

  it("leaves the fencing instruction out unless its box was ticked", () => {
    expect(printed(report()).textContent).not.toContain(RISK_SURVEY_DEFAULT_FENCING_NOTE);
    expect(printed(report({ riskFencingNoteEnabled: false })).textContent).not.toContain(RISK_SURVEY_DEFAULT_FENCING_NOTE);
  });

  it("prints the fencing instruction once its box is ticked", () => {
    expect(printed(report({ riskFencingNoteEnabled: true })).textContent).toContain(RISK_SURVEY_DEFAULT_FENCING_NOTE);
  });
});

describe("an existing risk survey on the printed page", () => {
  it("still prints, with its fencing instruction on as before", () => {
    const text = printed(report({ surveyType: "risk_survey" })).textContent ?? "";
    expect(text).toContain(RISK_SURVEY_SUBTITLE);
    expect(text).toContain(RISK_SURVEY_DEFAULT_FENCING_NOTE);
    for (const line of RISK_DISCLAIMERS_DEFAULT) expect(text).toContain(line);
  });
});

describe("the notes box at a page break", () => {
  // "fit": kept whole whenever one sheet can hold it (lib/pdf-generate).
  it.each(["general_safety", "risk_survey"] as const)("is marked to stay whole in %s, and its clauses too", (surveyType) => {
    const page = printed(report({ surveyType }));
    const title = [...page.querySelectorAll<HTMLElement>("[data-pdf-no-break]")].find((el) => el.textContent === "הערות וסייגים");
    const box = title?.parentElement;
    expect(box?.getAttribute("data-pdf-no-break")).toBe("fit");
    expect(box!.querySelectorAll('[data-pdf-no-break=""]').length).toBeGreaterThan(5);
  });
});

import { ChecklistItem, SurveyReport, SurveyType } from "./types";

/**
 * Choosing which findings of an accessibility survey go into the report.
 *
 * A סקר נגישות מתו"ס ושירות opens on the consultant's whole list of
 * findings. It used to be worked by deleting, with a bin on every finding,
 * the ones that did not apply to the place. Now every finding carries a
 * checkbox instead: a new report opens with all of them off, and only the
 * ones switched on are printed, numbered and costed.
 *
 * The סקר בטיחות מוסדות חינוך works the same way, on its own standing list
 * (lib/edu-findings, owner, 18.12.2026).
 *
 * `included` is written only by this flow. A finding that does not carry it
 * — every finding of every report written before the checkbox, and every
 * finding of the other report types — is in the report, exactly as before.
 */
export function usesFindingSelection(surveyType: SurveyType | undefined): boolean {
  return !surveyType || surveyType === "accessibility" || surveyType === "education_safety";
}

/** Whether the finding is part of the report. Only an explicit "off" leaves it out. */
export function isIncluded(item: Pick<ChecklistItem, "included">): boolean {
  return item.included !== false;
}

/** The list a new accessibility survey opens on: every finding there, none chosen yet. */
export function startUnselected(items: ChecklistItem[]): ChecklistItem[] {
  return items.map((it) => ({ ...it, included: false }));
}

/**
 * The report as it is printed: an accessibility survey without the findings
 * that were not switched on. Every other report is handed back as it is.
 */
export function printedReport(report: SurveyReport): SurveyReport {
  if (!usesFindingSelection(report.surveyType)) return report;
  if (report.items.every(isIncluded)) return report;
  return { ...report, items: report.items.filter(isIncluded) };
}

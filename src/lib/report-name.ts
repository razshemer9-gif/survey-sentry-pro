import { SurveyReport } from "./types";

/**
 * What to call a report in a list.
 *
 * Every survey type but one names its report by the place it was written
 * about, and `placeName` is the box the consultant fills in at the top of
 * the editor. טופס 8 has no such box: it is a licensing opinion, and the
 * thing it is about is a business, named in שם העסק, filed with a licensing
 * authority named in אל: רשות רישוי עסקים.
 *
 * So every טופס 8 ever filed showed as "דוח ללא שם" — 23 of the 24 on this
 * deployment — while the name was sitting in the report the whole time, one
 * field along. The list reads those fields now, in the order somebody
 * looking for a report would recognise it: the business first, then the
 * event where the form is for one, then the authority it went to.
 *
 * Returns "" when there is genuinely nothing to show; the caller decides
 * what to print in that case, because a list row and a toast say it
 * differently.
 */
export function reportDisplayName(report: Partial<SurveyReport> | null | undefined): string {
  if (!report) return "";
  const candidates = [
    report.placeName,
    report.form8BusinessName,
    report.form8EventName,
    report.form8LocalAuthority,
  ];
  for (const candidate of candidates) {
    const trimmed = (candidate ?? "").trim();
    if (trimmed) return trimmed;
  }
  return "";
}

/** The same, with the words a list row shows when there is no name. */
export function reportDisplayNameOr(
  report: Partial<SurveyReport> | null | undefined,
  fallback: string,
): string {
  return reportDisplayName(report) || fallback;
}

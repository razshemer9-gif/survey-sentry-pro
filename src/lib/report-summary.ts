import { reportDisplayNameOr } from "./report-name";
import { SurveyReport } from "./types";

/**
 * A report as a list shows it: the name, the dates, the type — and none of
 * the photographs.
 *
 * A report carries its photographs inside it and weighs megabytes. The lists
 * used to be drawn from the reports themselves, so showing two hundred names
 * meant reading two hundred megabytes off the phone, and the same again every
 * time the app looked for work waiting to be sent. That is what made the app
 * freeze, and on an iPhone what made it close.
 *
 * So the device keeps this beside every report, and a list reads only these.
 * It is never the report: a row built from one must not be saved as one —
 * see `summaryOnly`, and the guard in storage.saveReport.
 */
export type ReportListItem = SurveyReport & {
  /** Set on every list row. This is not the report and is never saved as one. */
  summaryOnly?: true;
  /** The report has a cover photograph that this row does not carry yet. */
  coverPending?: boolean;
  /**
   * The report's number (SH-2026-00001), once a final PDF gave it one. The
   * server's to say: it is on the list row and never in the report's data.
   */
  reportNo?: string;
};

/** Longer than any name, address or date a list could show. */
const MAX_TEXT = 400;

/**
 * What a list needs of a report: every short field written at its top level.
 *
 * Deliberately not a list of names. The lists show different fields for
 * different survey types (a טופס 8 is named for its business, not its
 * place), and a field added tomorrow should reach the lists without anybody
 * remembering to add it here. What is left out is what weighs: photographs,
 * signatures, the findings and anything else nested.
 */
export function summaryOf(report: SurveyReport | null | undefined): SurveyReport {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(report ?? {})) {
    if (typeof value === "number" || typeof value === "boolean") {
      out[key] = value;
    } else if (typeof value === "string" && value.length <= MAX_TEXT && !value.startsWith("data:")) {
      out[key] = value;
    }
  }
  out.items = [];
  return out as unknown as SurveyReport;
}

/**
 * Tells one cover photograph from another without keeping either.
 *
 * Its length, and a little from the middle and the end: enough that a
 * changed photograph is noticed, and a few dozen characters to store.
 * "" when the report has no cover photograph.
 */
export function coverSignature(report: Pick<SurveyReport, "coverPhoto"> | null | undefined): string {
  const cover = report?.coverPhoto;
  if (!cover) return "";
  const mid = Math.floor(cover.length / 2);
  return `${cover.length}:${cover.slice(mid, mid + 24)}:${cover.slice(-24)}`;
}

/**
 * Whether two copies of a report make the same list row.
 *
 * A list is handed fresh copies of its reports several times as it loads —
 * the device's, then the server's. A row whose copies agree on everything it
 * shows is left as it is rather than drawn again.
 */
export function showsTheSame(a: SurveyReport, b: SurveyReport): boolean {
  if (a === b) return true;
  return a.id === b.id &&
    a.updatedAt === b.updatedAt &&
    a.createdAt === b.createdAt &&
    a.surveyType === b.surveyType &&
    (a as ReportListItem).reportNo === (b as ReportListItem).reportNo &&
    a.coverPhoto === b.coverPhoto &&
    !!(a as ReportListItem).coverPending === !!(b as ReportListItem).coverPending &&
    reportDisplayNameOr(a, "") === reportDisplayNameOr(b, "");
}

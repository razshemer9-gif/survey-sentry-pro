import { SAFETY_CLAUSES_DEFAULT } from "./general-safety";
import type { SurveyReport, SurveyType } from "./types";

/**
 * Who may change a report's notes and disclaimers (הערות וסייגים).
 *
 * The clauses are the company's legal and professional protection, so only
 * the owner writes them — on a single report, or as the list every new
 * report starts with. An employee, and a manager who is not the owner, read
 * them and nothing more: no editing, no deleting, no adding, no reordering.
 *
 * This file is the screen's half of the rule. It keeps the buttons away and
 * keeps a patch that should never have been made from reaching the report.
 * The half that cannot be talked round is in the database
 * (supabase/clauses-lock): whatever a device sends, a save by anyone but
 * the owner leaves these fields exactly as they were.
 */

/** The fields of a report that hold its clauses, and belong to the owner. */
export const OWNER_ONLY_CLAUSE_FIELDS = [
  "safetyClauses",
  "selectedClauses",
  "riskDisclaimers",
] as const satisfies readonly (keyof SurveyReport)[];

export function canEditClauses(role: string | null | undefined): boolean {
  return role === "owner";
}

/**
 * A patch with the clause fields taken out, unless the owner is making it.
 *
 * The editor shows nobody else a way to produce such a patch; this is for
 * the paths that are not the editor's own buttons — an assistant filling in
 * a report, a keyboard shortcut added next year — so that the rule holds on
 * the device whichever of them asks.
 */
export function withoutLockedClauses(
  patch: Partial<SurveyReport>,
  role: string | null | undefined,
): Partial<SurveyReport> {
  if (canEditClauses(role)) return patch;
  if (!OWNER_ONLY_CLAUSE_FIELDS.some((k) => k in patch)) return patch;
  const next = { ...patch };
  for (const k of OWNER_ONLY_CLAUSE_FIELDS) delete next[k];
  return next;
}

/**
 * The clauses a new general-safety report is stamped with.
 *
 * The company's own list when the owner has saved one and it could be read,
 * and otherwise the list built into the app. Blank lines are dropped and an
 * empty or malformed list is not a list: a report must never open with no
 * disclaimers because a row in a table was wrong.
 */
export function startingSafetyClauses(companyList?: unknown): string[] {
  if (Array.isArray(companyList)) {
    const lines = companyList.filter((l): l is string => typeof l === "string" && l.trim() !== "");
    if (lines.length > 0) return lines;
  }
  return [...SAFETY_CLAUSES_DEFAULT];
}

/** Where the company's general-safety clauses are kept (company_report_defaults.key). */
export const SAFETY_CLAUSES_KEY = "general_safety_clauses";

/**
 * The report types that can be started.
 *
 * סקר סיכונים is not among them since 13.12.2026: it did the same job as
 * סקר בטיחות כללי, which is now the one type for it. Its reports are all
 * still there — listed, opened, edited, printed, filtered — and nothing
 * here touches them. It is only that no new one can be begun.
 */
export const RETIRED_SURVEY_TYPES: readonly SurveyType[] = ["risk_survey"];

export function canStartReportOfType(type: SurveyType): boolean {
  return !RETIRED_SURVEY_TYPES.includes(type);
}

export function startableTypes<T extends { id: SurveyType }>(types: readonly T[]): T[] {
  return types.filter((t) => canStartReportOfType(t.id));
}

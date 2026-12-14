import { SURVEY_TYPES, SurveyType, SurveyTypeConfig } from "./types";

/**
 * How "יצירת דוח חדש" groups the report types (owner, 13.12.2026).
 *
 * The list had grown to ten rows of equal weight, and it is about to grow
 * again. A category is a button that opens onto its own types; a type that
 * belongs to none of them stays a row of its own under the categories, so
 * nothing that could be started before has become unreachable.
 *
 * Only the picker reads this. A report does not record its category, and
 * the filters on the report lists still go by type.
 */
export interface ReportCategory {
  id: string;
  label: string;
  types: SurveyType[];
}

export const REPORT_CATEGORIES: ReportCategory[] = [
  {
    id: "accessibility",
    label: "נגישות",
    types: ["accessibility", "bus_stop_accessibility", "accessibility_form_8b", "accessibility_form_8", "accessibility_form_8_event"],
  },
  {
    id: "construction",
    label: "קונסטרוקציה",
    types: ["element_stability", "construction_ronit_farm"],
  },
  {
    id: "institutional",
    label: "בדיקות מוסדיות",
    types: ["education_safety", "welfare_inspection"],
  },
];

/** A category's types, in the order the category lists them. A type that is
 *  no longer offered (not in `offered`) drops out rather than leaving a gap. */
export function categoryTypes(
  category: ReportCategory,
  offered: SurveyTypeConfig[] = SURVEY_TYPES,
): SurveyTypeConfig[] {
  return category.types
    .map((id) => offered.find((t) => t.id === id))
    .filter((t): t is SurveyTypeConfig => !!t);
}

/** The offered types that sit in no category, in registry order. */
export function uncategorizedTypes(offered: SurveyTypeConfig[] = SURVEY_TYPES): SurveyTypeConfig[] {
  const grouped = new Set(REPORT_CATEGORIES.flatMap((c) => c.types));
  return offered.filter((t) => !grouped.has(t.id));
}

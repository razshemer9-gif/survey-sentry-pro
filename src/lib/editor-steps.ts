import { busStops } from "./bus-stop";
import { isIncluded, usesFindingSelection } from "./finding-selection";
import { reportDisplayName } from "./report-name";
import type { SurveyReport, SurveyType } from "./types";

/**
 * The parts of the report editor.
 *
 * The editor was one long page: the report's details, its findings and its
 * closing part (summary, approvals, signatures), all in boxes of the same
 * weight. It shows one part at a time now, and this says which parts a
 * report type has and what each is called.
 */
export type EditorStep = "details" | "findings" | "closing";

interface StepNames {
  /** What the type calls its list of findings; null when it has no such list. */
  findings: string | null;
  /** What the type calls the part after them; null when it has nothing there. */
  closing: string | null;
}

/**
 * Every report type, by hand. It is a Record over SurveyType on purpose: a
 * type added later does not compile until somebody has decided where its
 * parts go, so a new report cannot quietly open without one of them.
 */
export const EDITOR_STEPS: Record<SurveyType, StepNames> = {
  accessibility: { findings: "ממצאים", closing: "סיכום" },
  education_safety: { findings: "ממצאים", closing: "סיכום" },
  general_safety: { findings: "ממצאים", closing: "אישורים וסיכום" },
  welfare_inspection: { findings: "ממצאים", closing: "אישורים וסיכום" },
  element_stability: { findings: "אלמנטים", closing: "תוצאה" },
  risk_survey: { findings: "מפגעים", closing: "אישורים" },
  bus_stop_accessibility: { findings: "תחנות", closing: null },
  safety_controller: { findings: "בדיקה", closing: "חתימות" },
  // The forms: no list of findings — their body is the form's own parts.
  accessibility_form_8: { findings: null, closing: "חוות הדעת" },
  accessibility_form_8b: { findings: null, closing: "חוות הדעת" },
  construction_ronit_farm: { findings: null, closing: "הבדיקה" },
  playground_1498: { findings: null, closing: "הבדיקה" },
  police_annex_a: { findings: null, closing: "האישור" },
  // Short enough to stay one page.
  accessibility_form_8_event: { findings: null, closing: null },
};

/** A report of a type this build does not know: every part, so nothing is hidden. */
const UNKNOWN_TYPE: StepNames = { findings: "ממצאים", closing: "סיכום" };

export function stepNames(surveyType: SurveyType | undefined): StepNames {
  return EDITOR_STEPS[surveyType ?? "accessibility"] ?? UNKNOWN_TYPE;
}

export interface EditorStepInfo {
  id: EditorStep;
  label: string;
  /** The details carry the report's name — what a list shows it by. */
  named?: boolean;
  /** How many findings (elements, hazards, stops) the report holds. */
  count?: number;
}

/** The steps of this report, in order. A single step means: no steps, one page. */
export function editorSteps(report: SurveyReport): EditorStepInfo[] {
  const names = stepNames(report.surveyType);
  const steps: EditorStepInfo[] = [
    { id: "details", label: "פרטים", named: reportDisplayName(report) !== "" },
  ];
  if (names.findings) {
    steps.push({
      id: "findings",
      label: names.findings,
      count: report.surveyType === "safety_controller" ? undefined
        : report.surveyType === "bus_stop_accessibility" ? busStops(report).length
        : usesFindingSelection(report.surveyType) ? report.items.filter(isIncluded).length
        : report.items.length,
    });
  }
  if (names.closing) steps.push({ id: "closing", label: names.closing });
  return steps;
}

/**
 * Where a report opens: on its details while it has no name yet, and on the
 * work itself — the step after the details — once it has.
 */
export function openingStep(steps: EditorStepInfo[]): EditorStep {
  return steps.length > 1 && steps[0].named ? steps[1].id : "details";
}

/**
 * The step the closing part is shown in. A type with no closing step still
 * has a place for that part — the last step it does have — so whatever is
 * ever put there is on screen, not lost.
 */
export function closingStepOf(surveyType: SurveyType | undefined): EditorStep {
  const names = stepNames(surveyType);
  return names.closing ? "closing" : names.findings ? "findings" : "details";
}

/**
 * The step a report is on, remembered for as long as the page that shows
 * it — and no longer.
 *
 * A phone does not always keep the page while its camera is open: an
 * iPhone short of memory lets it go and loads it again on the way back,
 * and the app reloads itself when a newer build is out. A report loaded
 * again like that would start on its opening step — the findings, for
 * someone who had just named it and gone to photograph its cover. So the
 * step is kept in the tab's own session (it does not outlive the tab, and
 * no other tab sees it), and leaving the editor forgets it: a report
 * opened from the list still opens where reports open.
 */
const KEPT_STEP_KEY = "editor-step";
type StepStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function sessionStore(): StepStore | null {
  try {
    return typeof window !== "undefined" ? window.sessionStorage : null;
  } catch {
    return null; // a browser that refuses storage: nothing is kept, nothing breaks
  }
}

const isStep = (v: unknown): v is EditorStep => v === "details" || v === "findings" || v === "closing";

export function keepStep(reportId: string, step: EditorStep, store: StepStore | null = sessionStore()): void {
  try {
    store?.setItem(KEPT_STEP_KEY, JSON.stringify({ id: reportId, step }));
  } catch {
    /* full, or refused: the report opens on its opening step, as it would have */
  }
}

/** The step this report was left on by a page that was loaded again; null when there is none. */
export function keptStep(reportId: string, store: StepStore | null = sessionStore()): EditorStep | null {
  try {
    const kept = JSON.parse(store?.getItem(KEPT_STEP_KEY) ?? "null") as { id?: unknown; step?: unknown } | null;
    return kept && kept.id === reportId && isStep(kept.step) ? kept.step : null;
  } catch {
    return null;
  }
}

export function forgetStep(store: StepStore | null = sessionStore()): void {
  try {
    store?.removeItem(KEPT_STEP_KEY);
  } catch {
    /* nothing to forget */
  }
}

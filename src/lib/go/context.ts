// What GO tells the model about the report in hand: its type, which finding
// fields it prints, the findings already in it, and the report's own fields.
//
// The report fields and their choices come from the voice script — the one
// place the app already describes each report type field by field — so a
// field added there is known to GO too.

import type { ChecklistItem, SurveyReport, SurveyType } from "../types";
import { getSurveyType } from "../types";
import { isoLocalDate } from "../voice/hebrew";
import { ItemsSection, ReportField, isBlankItem, voiceScriptFor } from "../voice/script";
import type { FindingField, GoContext, GoReportField } from "../../../supabase/functions/go-assistant/logic";

export type { FindingField, GoContext, GoReportField, GoResult, GoFinding, GoFieldValue } from "../../../supabase/functions/go-assistant/logic";

/**
 * Which parts of a finding each report type prints. Location and risk have no
 * field of their own: they are written into the finding's description
 * (fieldNotes), where the PDF already prints them. See ./apply.
 */
const FINDING_SHAPE: Partial<Record<SurveyType, FindingField[]>> = {
  general_safety: ["location", "title", "description", "risk", "recommendation", "priority", "documentation"],
  education_safety: ["location", "title", "description", "risk", "recommendation", "priority", "cost"],
  welfare_inspection: ["location", "title", "description", "risk", "recommendation", "priority", "cost"],
  element_stability: ["location", "title", "status", "description"],
  risk_survey: ["location", "description", "risk", "recommendation"],
};

export function findingFieldsFor(type: SurveyType | undefined): FindingField[] {
  return (type && FINDING_SHAPE[type]) || [];
}

/** GO runs on every report type the voice script knows. */
export function goSupported(type: SurveyType | undefined): boolean {
  return voiceScriptFor(type) !== null;
}

export function itemsSectionFor(type: SurveyType | undefined): ItemsSection | null {
  const steps = voiceScriptFor(type);
  return (steps?.find((s) => s.type === "items") as ItemsSection | undefined) ?? null;
}

export function reportFieldSteps(report: SurveyReport): ReportField[] {
  const steps = voiceScriptFor(report.surveyType) ?? [];
  return steps.filter((s): s is ReportField => s.type === "field" && !s.skipIf?.(report));
}

/** The first words of a finding — enough for "the one about the railing" to be found. */
export function findingSummary(it: ChecklistItem): string {
  const t = (it.fieldNotes || it.notes || it.suggestedCorrection || "").replace(/\s+/g, " ").trim();
  return t.length > 80 ? `${t.slice(0, 80)}…` : t;
}

export function buildContext(report: SurveyReport, now: Date = new Date()): GoContext {
  const sec = itemsSectionFor(report.surveyType);
  const fields = findingFieldsFor(report.surveyType);
  const existing = report.items.flatMap((it, i) =>
    isBlankItem(it) ? [] : [{ n: i + 1, title: (it.title || "").trim() || "(ללא כותרת)", summary: findingSummary(it) }],
  );
  const reportFields: GoReportField[] = reportFieldSteps(report).map((s) => ({
    key: s.id,
    label: s.label,
    kind: s.input.kind,
    options: s.input.kind === "choice" ? s.input.options.map((o) => o.label) : undefined,
    filled: !!s.read(report),
  }));
  return {
    surveyType: report.surveyType ?? "accessibility",
    reportLabel: getSurveyType(report.surveyType).label,
    today: isoLocalDate(now),
    findings: sec && fields.length ? { noun: sec.noun, plural: sec.plural, fields } : null,
    existing: existing.slice(-40),
    reportFields,
  };
}

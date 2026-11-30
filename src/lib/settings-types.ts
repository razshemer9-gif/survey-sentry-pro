import { ConsultantSettings, SurveyReportFormat, SurveyType } from "./types";

/** The survey types, in the order the settings screens list them. */
export const SETTINGS_TYPES: { id: SurveyType; label: string }[] = [
  { id: "accessibility",        label: "נגישות" },
  { id: "accessibility_form_8", label: "טופס 8" },
  { id: "element_stability",    label: "יציבות אלמנטים" },
  { id: "welfare_inspection",   label: "מבדק רווחה" },
  { id: "education_safety",     label: 'בטיחות מוסדות חינוך' },
  { id: "risk_survey",          label: "סקר סיכונים" },
  { id: "general_safety",       label: "בטיחות כללי" },
];

export function labelForType(type: SurveyType): string {
  return SETTINGS_TYPES.find((t) => t.id === type)?.label ?? type;
}

/**
 * Whether anything has been set for this survey type.
 *
 * The list shows "לא הוגדר" only where this is false, so a type that is
 * ready says nothing at all — absence is the signal that everything is in
 * order, and the eye goes straight to the three that are not.
 *
 * surveyType is the block's own name and is written whenever a block is
 * created, so it never counts as something the person set.
 */
export function isTypeConfigured(settings: ConsultantSettings | null, type: SurveyType): boolean {
  const fmt = settings?.reportFormats?.[type] as unknown as Record<string, unknown> | undefined;
  if (!fmt) return false;
  return Object.entries(fmt).some(([key, value]) => {
    if (key === "surveyType") return false;
    if (typeof value === "string") return value.trim() !== "";
    if (Array.isArray(value)) return value.length > 0;
    return value !== undefined && value !== null;
  });
}

/** The settings a type carries, for the one-line summary under its name. */
export function configuredSummary(fmt: SurveyReportFormat | undefined): string[] {
  if (!fmt) return [];
  const bits: string[] = [];
  if (fmt.signatureImage) bits.push("חותמת");
  if (fmt.professionalRole?.trim()) bits.push("תפקיד");
  if (fmt.companyLogo) bits.push("לוגו");
  return bits;
}

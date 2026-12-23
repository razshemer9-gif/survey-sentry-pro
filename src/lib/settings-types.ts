import { ConsultantSettings, SurveyType } from "./types";
import { hasTypeSigner } from "./type-signer";

/**
 * The survey types, in the order the settings screens list them.
 *
 * סקר סיכונים is not listed since it stopped being offered (13.12.2026).
 * Whatever was set for it stays stored, and its existing reports go on
 * printing with it.
 */
export const SETTINGS_TYPES: { id: SurveyType; label: string }[] = [
  { id: "accessibility",        label: "נגישות" },
  { id: "accessibility_form_8", label: "טופס 8" },
  { id: "accessibility_form_8b", label: "טופס 8 ב - אישור נגישות לרישוי עסקים" },
  { id: "element_stability",    label: "יציבות אלמנטים" },
  { id: "construction_ronit_farm", label: "קונסטרוקציה- חוות רונית" },
  { id: "welfare_inspection",   label: "מבדק רווחה" },
  { id: "education_safety",     label: 'בטיחות מוסדות חינוך' },
  { id: "general_safety",       label: "בטיחות כללי" },
  { id: "bus_stop_accessibility", label: "תחנות אוטובוס" },
  { id: "safety_controller",    label: "בקר בטיחות" },
  { id: "playground_1498",      label: "מתקן משחקים- ת״י 1498" },
  { id: "police_annex_a",       label: "נספח ב' משטרה" },
];

/**
 * Whether a type has a settings screen at all. The retired סקר סיכונים is
 * off the list but its screen still opens by address, because its existing
 * reports go on printing with the stamp and logo set there.
 */
export function hasSettingsScreen(type: string | undefined): boolean {
  return type === "risk_survey" || SETTINGS_TYPES.some((t) => t.id === type);
}

/**
 * The type whose settings a type's screen shows and writes.
 *
 * טופס 8ב is signed by the same מורשה, with the same registrations and the
 * same stamps, as טופס 8; its row opens those settings rather than a second
 * copy of them that could drift apart (owner, 13.12.2026).
 */
export function settingsSourceType(type: SurveyType): SurveyType {
  return type === "accessibility_form_8b" ? "accessibility_form_8" : type;
}

export function labelForType(type: SurveyType): string {
  if (type === "risk_survey") return "סקר סיכונים";
  return SETTINGS_TYPES.find((t) => t.id === type)?.label ?? type;
}

/**
 * The report types that are the company's own templates, as against a form
 * that belongs to the state or to an organisation (מבדק רווחה, טופס 8,
 * בטיחות מוסדות חינוך), whose owner decides what is filled in.
 *
 * On the company's own reports the stamp is enough — it carries the name,
 * the licence number and the certification — so these types neither ask for
 * a role / certification or a licence number in the settings nor print them
 * (owner decision 13.12.2026). A value typed before that decision stays in
 * the account's settings, unused.
 */
export const COMPANY_TEMPLATE_TYPES: readonly SurveyType[] = [
  "accessibility", "element_stability", "risk_survey", "general_safety", "safety_controller",
  "bus_stop_accessibility",
  // חוות רונית's form asks for a profession and a register of its own, on
  // its own settings section — not for the generic role and licence.
  "construction_ronit_farm",
  // The certificate prints "בודק מוסמך" and the inspector's מ.ר, set on its
  // own settings section.
  "playground_1498",
  // The police's annex asks for a profession, a training and registers of
  // its own, on its own settings section.
  "police_annex_a",
];

/** Whether this type's settings ask for, and its report prints, the role /
 *  certification and licence number. A report with no type is נגישות. */
export function usesCredentials(type: SurveyType | undefined | null): boolean {
  return !COMPANY_TEMPLATE_TYPES.includes(type ?? "accessibility");
}

/**
 * The types whose printed report carries a licence number.
 *
 * Only a form that is not the company's own prints one, and of those only
 * בטיחות מוסדות חינוך — the others have registrations of their own.
 */
export const LICENSE_TYPES: readonly SurveyType[] = ["education_safety"];

const filled = (v: string | undefined): v is string => !!v && v.trim() !== "";

/**
 * The two registrations טופס 8 prints. They are the person's — one value on
 * the account, not one per type — but טופס 8 is the only report that asks
 * for them, so its screen is where they are kept.
 */
function form8Registrations(settings: ConsultantSettings | null) {
  return [
    { label: 'מתו"ס',             value: settings?.accessibilityMatosRegistration },
    { label: 'פנקס מתו"ס',        value: settings?.accessibilityMatosRegistry },
    { label: "שירות",             value: settings?.accessibilityServiceRegistration },
    { label: "פנקס שירות",        value: settings?.accessibilityServiceRegistry },
  ];
}

/**
 * Whether anything has been set for this survey type.
 *
 * The list shows "לא הוגדר" only where this is false, so a type that is
 * ready says nothing at all — absence is the signal that everything is in
 * order, and the eye goes straight to the ones that are not.
 *
 * surveyType is the block's own name and is written whenever a block is
 * created, so it never counts as something the person set.
 */
export function isTypeConfigured(settings: ConsultantSettings | null, shown: SurveyType): boolean {
  const type = settingsSourceType(shown);
  if (type === "accessibility_form_8" && form8Registrations(settings).some((r) => filled(r.value))) return true;
  const fmt = settings?.reportFormats?.[type] as unknown as Record<string, unknown> | undefined;
  if (!fmt) return false;
  return Object.entries(fmt).some(([key, value]) => {
    if (key === "surveyType") return false;
    if (typeof value === "string") return value.trim() !== "";
    if (Array.isArray(value)) return value.length > 0;
    return value !== undefined && value !== null;
  });
}

export interface TypeFact { label: string; value: string }

/**
 * The fixed values a type's reports are printed with, as label and value,
 * for the card that stands for the type on the settings screen. Only what
 * has been filled in is listed; the stamp is shown as a picture beside them,
 * not as a line.
 */
export function typeFacts(settings: ConsultantSettings | null, shown: SurveyType): TypeFact[] {
  const type = settingsSourceType(shown);
  const fmt = settings?.reportFormats?.[type];
  const facts: { label: string; value: string | undefined }[] = [];
  if (hasTypeSigner(type)) facts.push({ label: "חותם", value: fmt?.professionalName });

  if (type === "accessibility" || type === "accessibility_form_8") {
    facts.push({ label: 'חותמת מתו"ס', value: fmt?.matosSignatureImage ? "הוגדרה" : undefined });
  }
  if (type === "accessibility_form_8") {
    facts.push(...form8Registrations(settings));
  } else if (type === "bus_stop_accessibility") {
    facts.push(
      { label: "סעיפים", value: fmt?.busStopRequirementsDefault ? `${fmt.busStopRequirementsDefault.length} סעיפים` : undefined },
    );
  } else if (type === "safety_controller") {
    facts.push({ label: "לוגו", value: fmt?.companyLogo ? "הוגדר" : undefined });
  } else if (type === "playground_1498") {
    facts.push({ label: "מ.ר", value: fmt?.licenseNumber });
  } else if (usesCredentials(type)) {
    facts.push({ label: "תפקיד", value: fmt?.professionalRole });
  }
  if (LICENSE_TYPES.includes(type)) {
    facts.push({ label: "רישיון", value: fmt?.licenseNumber || settings?.license });
  }
  if (type === "welfare_inspection") {
    facts.push(
      { label: "תעודת רישום", value: fmt?.welfareRegistrationNum },
      { label: "ותק", value: filled(settings?.yearsExperience) ? `${settings!.yearsExperience} שנים` : undefined },
    );
  }
  if (type === "construction_ronit_farm") {
    facts.push(
      { label: "מקצוע", value: fmt?.ronitProfession },
      { label: "פנקס", value: fmt?.ronitRegistry },
    );
  }
  if (type === "police_annex_a") {
    facts.push(
      { label: "מקצוע", value: fmt?.policeProfession },
      { label: "מס' רישום", value: fmt?.policeRegistration },
    );
  }
  if (type === "element_stability") {
    facts.push(
      { label: "יציבים", value: fmt?.resultStableText },
      { label: "לא יציבים", value: fmt?.resultUnstableText },
      { label: "תנאים", value: fmt?.stabilityTermsDefault ? `${fmt.stabilityTermsDefault.length} סעיפים` : undefined },
    );
  }
  return facts.filter((f): f is TypeFact => filled(f.value));
}

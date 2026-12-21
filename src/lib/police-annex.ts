// ── נספח א' משטרה ────────────────────────────────────────────────────────────
// The police's annex for a new business licence (owner, 20.12.2026): the
// professional's approval ("אישור בעל מקצוע / מורשה בטיחות – אישור סופי",
// printed on the form as נספח ב') on the first page, and the field file
// ("תיק שטח – נתונים כלליים של העסק", נספח ג') on the second.
//
// The field file is written by the business owner or manager, not by us
// (the owner circled its heading), so it prints as the blank form and the
// editor asks nothing about it.
//
// Section ה' — the professional's details — is filled from הגדרות: name and
// identity number are the person's own; the profession, the training, the
// registers and the address and phones as this form prints them are set per
// employee on this type's settings screen.
import { anySignature } from "./report-signature";
import type { ConsultantSettings, SurveyReport, SurveyReportFormat } from "./types";

/** What a blank prints as: a line to fill in by hand. */
export const POLICE_BLANK = "____________";

export const POLICE_PROFESSIONS = ["מהנדס", "אדריכל", "הנדסאי", "ממונה בטיחות בעבודה"] as const;
export type PoliceProfession = (typeof POLICE_PROFESSIONS)[number];

export type PoliceYesNo = "yes" | "no";

/** The professional, as section ה' prints them. */
export interface PoliceProfessional {
  name: string;
  idNumber: string;
  address: string;
  phone: string;
  mobile: string;
  /** One of the form's four, or "" for none marked. */
  profession: string;
  training: string;
  /** Registered with פנקס המהנדסים והאדריכלים; unset marks neither. */
  engineers?: PoliceYesNo;
  /** Registered with פנקס ההנדסאים; unset marks neither. */
  technicians?: PoliceYesNo;
  registration: string;
}

const t = (v: string | undefined) => v?.trim() ?? "";

/**
 * Section ה' for this report. The name and identity number are the copy the
 * report keeps (see policeIdentity), falling back to the author's הגדרות;
 * the rest is this type's settings, where the address and telephone fall
 * back to the person's own.
 */
export function policeProfessional(
  report: Pick<SurveyReport, "policeConsultantName" | "policeConsultantId">,
  settings: Pick<ConsultantSettings, "consultantName" | "idNumber" | "address" | "phone">,
  fmt: Partial<SurveyReportFormat> | undefined,
): PoliceProfessional {
  return {
    name: t(report.policeConsultantName) || t(settings.consultantName),
    idNumber: t(report.policeConsultantId) || t(settings.idNumber),
    address: t(fmt?.policeAddress) || t(settings.address),
    phone: t(fmt?.policePhone) || t(settings.phone),
    mobile: t(fmt?.policeMobile),
    profession: t(fmt?.policeProfession),
    training: t(fmt?.policeTraining),
    engineers: fmt?.policeEngineersRegistered,
    technicians: fmt?.policeTechniciansRegistered,
    registration: t(fmt?.policeRegistration),
  };
}

/** The professional's own details this report keeps a copy of, from their הגדרות. */
export function policeIdentity(settings: ConsultantSettings): Partial<SurveyReport> {
  const out: Partial<SurveyReport> = {};
  if (t(settings.consultantName)) out.policeConsultantName = t(settings.consultantName);
  if (t(settings.idNumber)) out.policeConsultantId = t(settings.idNumber);
  return out;
}

/**
 * The stamp the form is signed with: one signed onto the report, the one
 * set for this type, the person's constructor stamp (יציבות אלמנטים), or
 * whichever they have set.
 */
export function policeStamp(
  report: Pick<SurveyReport, "signatureDataUrl">,
  settings: Pick<ConsultantSettings, "reportFormats">,
): string | undefined {
  return report.signatureDataUrl
    || settings.reportFormats?.police_annex_a?.signatureImage
    || settings.reportFormats?.element_stability?.signatureImage
    || anySignature(settings);
}

/** "תוקף האישור" as printed: the date as typed, and the hour when one is given. */
export function policeValidityText(report: Pick<SurveyReport, "policeValidity" | "policeValidityHour">): string {
  const date = t(report.policeValidity);
  const hour = t(report.policeValidityHour);
  if (!hour) return date;
  return date ? `${date} עד השעה ${hour}` : `עד השעה ${hour}`;
}

/** Whether the second page — the field file, for the business owner — prints. */
export function policeIncludesFieldFile(report: Pick<SurveyReport, "policeFieldFileOff">): boolean {
  return !report.policeFieldFileOff;
}

/** The fixed wording of sections ג' and ד', with this report's values in it. */
export function policeText(report: Pick<SurveyReport, "policePlanNumber" | "policeCapacity">) {
  const plan = t(report.policePlanNumber) || POLICE_BLANK;
  const capacity = t(report.policeCapacity) || POLICE_BLANK;
  return {
    plans: {
      before: "הריני לאשר כי התכנית לעסק אשר פרטיו רשומים לעיל, ואשר מספרה הינו ",
      plan,
      after: " (להלן - תכנית העסק) עונה לכל הדרישות הקבועות בחוק דיני התכנון והבניה ועמידה בדרישות המשטרה בפריט 7.7 א' בצו רישוי עסקים.",
    },
    execution1: "הריני לאשר כי ביקרתי בעסק הנדון ומצאתי כי הוא תואם את תוכניות העסק שאושרו.",
    execution2: { before: "תפוסת קהל מאושרת היא ", capacity, after: " אנשים." },
    notRisk: "המקום אינו מהווה סיכון בטיחותי למשתמשים בו.",
  };
}

// ── The field file (נספח ג') — printed blank ───────────────────────────────
export const POLICE_FIELD_PEOPLE_COLUMNS = ["כללי", "שם", "משפחה", "טלפון", "פלאפון", "פקס'", "מייל אזרחי"] as const;
export const POLICE_FIELD_OWNERS = ["בעל העסק", "מנהל העסק"] as const;
export const POLICE_FIELD_GENERAL = ["מהות/ייעוד העסק", "כתובת העסק", "תיאור כללי של העסק", "מספר עובדים", "ח.פ/ע.מ", "תפוסת קהל"] as const;
export const POLICE_FIELD_SECURITY_PEOPLE = ["מנהל אבטחה", "חברת אבטחה", "אחראי משמרת"] as const;
export const POLICE_FIELD_PROTECTION_COLUMNS = ["סוג המיגון", "קיים", "לא קיים", "חלקי", "הערות"] as const;
export const POLICE_FIELD_PROTECTIONS = ["אבטחה פיזית", "גדר היקפית", "מוקד בקרה", "מערכת אזעקה וחיבור למוקד", "מצלמות אבטחה במעגל סגור", "כספת"] as const;

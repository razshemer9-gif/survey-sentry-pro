// ── קונסטרוקציה- חוות רונית ──────────────────────────────────────────────────
// The venue's own form (owner, 14.12.2026): a safety consultant's approval
// ("נוסח אישור בעל מקצוע – יועץ בטיחות") on the first page, and the element
// stability report with the consultant's closing clauses after it. The
// wording is the form's and is fixed; a report fills in the blanks.
//
// All of it lives here as plain text, so that it can be read and corrected
// in one place and the PDF keeps it as selectable text.
import type { ConsultantSettings, SurveyReport, SurveyReportFormat } from "./types";

export const RONIT_VENUE = "חוות רונית";
export const RONIT_TITLE = "נוסח אישור בעל מקצוע – יועץ בטיחות";
// The heading of the first page. It stands right under the banner, which
// already says "אישור", so the word is not said twice (owner, 14.12.2026).
// The closing clauses further down keep the form's full heading.
export const RONIT_PAGE_TITLE = "נוסח בעל מקצוע – יועץ בטיחות";
export const RONIT_STABILITY_TITLE = "דוח בדיקת יציבות אלמנטים";

/** What a blank prints as: a line to fill in by hand. */
export const RONIT_BLANK = "__________";
const fill = (v: string | undefined) => v?.trim() || RONIT_BLANK;

export interface RonitText {
  /** The clauses of "אישור תוכניות". */
  plans: string[];
  /** The clauses of "אישור ביצוע"; the last one opens the list of topics. */
  execution: string[];
  /** The twelve topics the approval covers, as printed. */
  topics: { text: string; checked: boolean }[];
  /** "נבדקו" on the stability report. */
  checked: string[];
  /** "הערות" on the stability report. */
  notes: string[];
  /** The consultant's closing clauses. */
  closing: string[];
}

export const RONIT_TOPIC_COUNT = 12;

/** Whether topic `i` (0-based) is ticked. All twelve are, until one is unticked. */
export function ronitTopicChecked(report: Pick<SurveyReport, "ronitTopicsOff">, i: number): boolean {
  return !(report.ronitTopicsOff ?? []).includes(i);
}

/** The patch that ticks or unticks topic `i`. */
export function ronitTopicPatch(report: Pick<SurveyReport, "ronitTopicsOff">, i: number, checked: boolean): Partial<SurveyReport> {
  const off = (report.ronitTopicsOff ?? []).filter((n) => n !== i);
  return { ronitTopicsOff: checked ? off : [...off, i].sort((a, b) => a - b) };
}

/**
 * "תוקף הבדיקה" as the stability report words it, and "תוקף האישור" on the
 * first page. The first page has a box of its own; left empty, it says what
 * the stability report says, so the period is typed once.
 */
export function ronitValidity(report: Pick<SurveyReport, "ronitValidDates" | "ronitValidUntilHour" | "ronitApprovalValidity">) {
  const dates = report.ronitValidDates?.trim();
  const hour = report.ronitValidUntilHour?.trim();
  const derived = dates ? (hour ? `${dates} עד השעה ${hour}` : dates) : "";
  return {
    inspection: `תוקף הבדיקה הינו לתאריכים ${fill(dates)} ועד לשעה ${fill(hour)}.`,
    approval: report.ronitApprovalValidity?.trim() || derived,
  };
}

/**
 * The form's text with this report's values in it.
 *
 * `visitDate` and `policeDate` arrive already formatted for print. The
 * permitted capacity is typed once and printed twice — in the first topic
 * and in the last closing clause.
 */
export function ronitText(
  report: Pick<SurveyReport,
    "ronitCapacity" | "ronitStageCapacity" | "ronitElectricianApproval" | "ronitGasApproval" | "ronitTopicsOff"
    | "ronitValidDates" | "ronitValidUntilHour" | "ronitApprovalValidity">,
  dates: { visitDate?: string; policeDate?: string } = {},
): RonitText {
  const capacity = fill(report.ronitCapacity);
  const topics = [
    `תפוסת קהל – סך הכול כמות מבקרים מותרת ${capacity} איש.`,
    "יציאות חירום (מספר, רוחב וכיווני פתיחה).",
    "כניסות.",
    "מעברי מילוט, מדרגות מילוט (מספר ורוחב).",
    "מרחקי הליכה.",
    "גישה לרכב חירום.",
    "תאורת התמצאות.",
    "מערכת כריזה וספק כוח עצמאי.",
    "שילוט יציאה.",
    `אישור חשמלאי מוסמך/מהנדס חשמל שמספרו ${fill(report.ronitElectricianApproval)}`,
    `אישור מפעיל גז שמספרו ${fill(report.ronitGasApproval)}`,
    "כל מערכות החשמל באתר בכפוף לאישור חשמל בלבד.",
  ];
  return {
    plans: [
      "המקום נבדק באזורים המיועדים לאירוח קהל.",
      // The business number is printed as the form has it — a dash, with
      // nothing after it. It is not asked for (owner, 14.12.2026).
      "הריני לאשר כי התוכניות לעסק אשר פרטיו רשומים לעיל, ואשר מספרו הינו – (להלן תוכניות העסק), עונות על כל הדרישות הקבועות בדיני התכנון והבניה בכל הקשור לנושאים המפורטים: תפוסת קהל, יציאות חירום (מספר ורוחב, מנעולי בהלה, כיווני פתיחה), כניסות, תאורת התמצאות, מערכת כריזה ושילוט.",
      `תוכניות העסק עונות לתנאים שנקבעו ביום ${fill(dates.policeDate)}, ע"י נותן האישור המשטרתי לעסק האמור בנושאים שפורטו בס"ק (1) (להלן – תנאי המשטרה).`,
      "תוכניות העסק עונות לתנאים (כפי שמופיעים בתנאי המשטרה לפריט 7.7 ה' צו רישוי עסקים).",
    ],
    execution: [
      `הריני לאשר כי ביום ${fill(dates.visitDate)} ביקרתי בעסק האמור ומצאתי כי הוא תואם את תוכניות העסק שאושרו על ידי ואת תנאי המשטרה, ואני מאשר כי התוספות שהותקנו ומפורטות ברשימה, הותקנו כיאות ואינן גורעות מבטיחות הקהל.`,
      'יש לבצע בדייקנות את כל הנדרש בנושא בטיחות האתר על פי התוכנית שהוגשה ותוכננה ע"י גורמי בטיחות, כל סטייה מהתוכנית תחשב כהפרה ואישור זה יאבד מתוקפו.',
      "להלן הנושאים לגביהם מתייחס אישור זה (סמן V במקומות המתאימים):",
    ],
    topics: topics.map((text, i) => ({ text, checked: ronitTopicChecked(report, i) })),
    checked: [
      "יציבות המתקנים.",
      "יציבות הקרקע עליה מונחים המתקנים.",
      "תקינות המחברים.",
      "תקינות משטחי הדריכה.",
    ],
    notes: [
      "אין לעשות כל שינוי במבנים אלא בידיעת הבודק ובאישורו, כל שינוי שיעשה ללא אישור יהיה באחריות המזמין בלבד ותוקף האישור יבוטל.",
      "האישור מתייחס לבטיחות המשתמשים וליציבות האלמנטים ההנדסיים בכלל.",
      "מובהר בזאת כי האישור שנמסר הינו עבור השירות שהתבקש בלבד ונכון לרגע הבדיקה בלבד.",
      `תפוסת קהל על הבמה הינה ${fill(report.ronitStageCapacity)} איש.`,
      "המתקנים נמצאו מורכבים באופן יציב.",
      ronitValidity(report).inspection,
    ],
    closing: [
      "המקום נבדק באזורים המיועדים לקהל.",
      "נבדקו: תפוסת קהל, יציאות חירום (מספר ורוחב, מנעולי בהלה, כיווני פתיחה) כניסות, מעברי מילוט, מדרגות מילוט (מספר ורוחב) מרחקי הליכה, גישה לרכבי חירום, תאורת התמצאות, מערכת כריזה, שילוט. מובהר כי אישור בטיחות זה מתייחס ומכיל בתוכו את המבנים הארעיים והתוספות שנבנו לצורך האירוע, נבדקו ונמצאים ברשימה לעיל.",
      "מובהר בזאת כי האישור שנמסר הינו עבור השירות שהתבקש בלבד ונכון לרגע הבדיקה בלבד.",
      "האישור מתייחס למצב האלמנט הנבדק ביום הבדיקה בלבד. האישור אינו רלוונטי ביחס לאופן השימוש באלמנט ו/או תחזוקתו לאחר ביצוע הבדיקה.",
      "ככל שיהיה שינוי במקום הנבדק לאחר הבדיקה לרבות היווצרות מפגע / בור / שקע וכדומה – באחריות המזמין לעצור את הפעילות עד לטיפול בליקוי.",
      "במידה וקיימות מערכות חשמל ו/או גז ארעיות, שהותקנו לצורך האירוע בלבד, מחובת המזמין לזמן בדיקה.",
      `תפוסת קהל במקום הינה ${capacity} איש.`,
    ],
  };
}

/** The structures and additions that were inspected, without the empty rows. */
export function ronitElements(report: Pick<SurveyReport, "ronitElements">): string[] {
  return (report.ronitElements ?? []).map((e) => e.text.trim()).filter(Boolean);
}

// ── The consultant ("פרטי יועץ בטיחות") ─────────────────────────────────────
// Name, identity number and mobile are the person's own and come from their
// הגדרות (lib/report-identity copies them onto the report). What this form
// adds — the profession and the register — is set once, on this type's
// settings screen.

export const RONIT_PROFESSIONS = ["מהנדס", "אדריכל", "הנדסאי בניין", "טכנאי", "ממונה בטיחות"] as const;
export const RONIT_REGISTRIES = ["הנדסאים", "מהנדסים ואדריכלים"] as const;
export const RONIT_DEFAULT_PROFESSION: string = "הנדסאי בניין";
export const RONIT_DEFAULT_REGISTRY: string = "הנדסאים";

export interface RonitConsultant {
  profession: string;
  /** A profession that is not one of the form's five: printed after "אחר". */
  otherProfession?: string;
  registry: string;
  registered: boolean;
}

export function ronitConsultant(fmt: Partial<SurveyReportFormat> | undefined): RonitConsultant {
  // Unset is the form's default. Set to anything that is not one of the
  // five — an empty box included — is "אחר".
  const raw = fmt?.ronitProfession;
  const profession = raw === undefined ? RONIT_DEFAULT_PROFESSION : raw.trim();
  const listed = (RONIT_PROFESSIONS as readonly string[]).includes(profession);
  return {
    profession,
    otherProfession: listed ? undefined : profession,
    registry: fmt?.ronitRegistry?.trim() || RONIT_DEFAULT_REGISTRY,
    registered: fmt?.ronitRegistered !== false,
  };
}

/** The consultant's own details this report carries, from their הגדרות. */
export function ronitIdentity(settings: ConsultantSettings): Partial<SurveyReport> {
  const pick = (v: string | undefined) => v?.trim() || undefined;
  const fields: Partial<SurveyReport> = {
    elementInspectorName: pick(settings.consultantName),
    ronitConsultantId: pick(settings.idNumber),
    ronitConsultantPhone: pick(settings.phone),
  };
  return Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) as Partial<SurveyReport>;
}

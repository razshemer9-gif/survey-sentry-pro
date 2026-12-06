import { v4 as uuid } from "uuid";
import { ChecklistItem, ConsultantSettings, SurveyReport } from "./types";

/**
 * בקר בטיחות — the site visit of a safety controller on a building site,
 * after the office's Word form "מבדק בטיחות-בקר בטיחות".
 *
 * The form is a table of topics (נושא), each with one or more lines to check
 * (תת נושא), and a column for findings and photographs. A report is copied
 * from that table when it is created — topic into item.topic, line into
 * item.title — and the controller writes into fieldNotes and photos.
 *
 * It may be used by contractors who do nothing else in the app, so nothing
 * in the printed report is the office's own: no company banner, no footer.
 * The logo at the top is the report's own (safetyControllerLogo), taken from
 * this type's settings when the report is created and changeable at the
 * bottom of the editor.
 */

/** Printed at the top of the report, as the form heads it. */
export const SAFETY_CONTROLLER_TITLE = "טופס מנחה לבקר";
export const SAFETY_CONTROLLER_SUBTITLE =
  'לפי תקנה 2א לתקנות הבטיחות בעבודה (עבודות בנייה) (תיקון), התשפ"ו-2025';
export const SAFETY_CONTROLLER_NOTE =
  "תחילה: 16.10.2026 | מסמך עבודה מנחה, שאינו מחליף את הוראות הדין";

/** The topic rows the controller adds stand under. */
export const SAFETY_CONTROLLER_EXTRA_TOPIC = "נושאים נוספים";

/** The form's table, in its order and its words. */
export const SAFETY_CONTROLLER_CHECKLIST: readonly { topic: string; title: string }[] = [
  { topic: "ניהול סיכונים", title: "קיימת תוכנית בטיחות לאתר מאושרת ומעודכנת" },
  { topic: "ניהול סיכונים", title: "התוכנית חתומה על ידי הגורמים הרלוונטיים" },
  { topic: "ניהול סיכונים", title: "בתוכנית הוגדרו משאבים לבטיחות" },
  { topic: "ניהול סיכונים", title: "קיום סקרי סיכונים עדכני בהתאם לפעילות האתר" },
  { topic: "ניהול סיכונים", title: "זוהו סיכונים בלתי קבילים במסגרת הבקרה" },
  { topic: "ניהול סיכונים", title: "ניתן מענה לסיכונים בהתאם לתוכנית הבטיחות" },
  { topic: "ניהול סיכונים", title: "בדוק סקר סיכונים אחרון שהוא תואם לפעילות בפועל ולשלבי העבודה באתר" },
  { topic: "הדרכות והכשרות", title: "העובדים עברו הדרכת בטיחות של האתר כנדרש" },
  { topic: "הדרכות והכשרות", title: "נמסר לעובדים מידע עדכני בדבר הסיכונים הקיימים בעמדת העבודה שאליהם הם חשופים" },
  { topic: "הדרכות והכשרות", title: "עובדים בתפקידים ייעודיים בעלי הסמכה בתוקף" },
  { topic: "הדרכות והכשרות", title: "מתקיימים תדריכי בטיחות שוטפים + הדרכות בוקר" },
  { topic: "ארגון הבטיחות באתר", title: "מעברים נקיים ממכשולים, מעברים בטוחים, דרכי גישה, משטחי עבודה יציבים, סדר וניקיון, שמירה על שטח סטרילי, תאורה נאותה, פתחים, גידור ההיקפי של האתר." },
  { topic: "ציוד מגן אישי", title: "ציוד מגן אישי מסופק, תקין, מותאם לעבודה ונעשה בו שימוש בפועל באתר." },
  { topic: "פנקס כללי", title: "הפנקס הכללי מנוהל כנדרש, מעודכן ומשמש ככלי בקרה פעיל באתר של מנהל העבודה." },
  { topic: "תוכניות הנדסיות", title: "העבודה מתבצעת בהתאם לתוכניות הנדסיות מאושרות, מעודכנות ומיושמות בפועל באתר. קיימת התאמה בין הביצוע בפועל לבין התוכניות באתר." },
  { topic: "כלים טעוני בדיקה באתר", title: "הציוד והכלים טעוני הבדיקה נבדקו, תקינים ובעלי אישור בתוקף" },
  { topic: "תוכנית הבטיחות", title: "קיימת תוכנית בטיחות מאושרת ומעודכנת באתר" },
  { topic: "תוכנית הבטיחות", title: "התוכנית משקפת את שלבי העבודה והפעילות בפועל" },
  { topic: "תוכנית הבטיחות", title: "קיימת התאמה בין הסיכונים המוגדרים בתוכנית לבין הסיכונים בשטח" },
  { topic: "תוכנית הבטיחות", title: "אמצעי הבקרה המוגדרים בתוכנית מיושמים בפועל באתר" },
  { topic: "תוכנית הבטיחות", title: "תוכנית הבטיחות מיושמת בפועל ומשקפת את תנאי העבודה והסיכונים באתר" },
  { topic: "גידור האתר ובקרת כניסה", title: "האתר מגודר ומבוקר אשר מונע גישה לא מורשית ושומר על הפרדה מהציבור" },
  { topic: "גידור למניעת נפילה", title: "קיימים אמצעי הגנה תקניים למניעת נפילה ומיושמים בפועל בכל אזור מסוכן באתר כגון: מרפסות, פירים, פתחים, גגות" },
  { topic: "חשמל", title: "לוחות חשמל עברו בדיקה, סימון ברור, תקינות מפסקי פחת, קיום הארקה, כבלים מבודדים, סביבה" },
  { topic: "הנפת מטענים", title: "אתת מוסמך, סימון עומסים, קשירה ואחיזה, תקשורת בין האתת למנופאי, קשר עין עם המטען" },
  { topic: "עבודה בגובה", title: "עובדים בעלי הסמכה בתוקף, הדרכה לפי תחומי העבודה (גגות, פיגומים..) אמצעי הגנה לעבודה בגובה" },
  { topic: "הדרכות עובדים", title: "העובדים עברו הדרכת בטיחות כללית והדרכת בטיחות ספציפית לאתר העבודה." },
  { topic: "וידוא העובדים את הסיכונים אליהם הם חשופים", title: "העובדים מבינים את הסיכונים אליהם הם חשופים במהלך עבודתם." },
  { topic: "קיום משאבים", title: "האם המשאבים המוקצים ליישום תוכנית הבטיחות אכן מיושמים?" },
  { topic: "אירועים חריגים באתר העבודה מהביקור האחרון", title: "יש לפרט כל אירוע חריג" },
  { topic: "הפסקת עבודה באתר מהביקור האחרון", title: "האם ממונה הבטיחות / מנהל עבודה / מנהל אתר הפסיק או הורה על הפסקת עבודה?" },
  { topic: "תוכניות הנדסיות", title: "האם קיימים באתר תוכניות הנדסיות כמתחייב בתקנות?" },
  { topic: "מפקח עבודה", title: "האם היה ביקור ו/או התקבל דו\"ח ו/או צו של מפקח עבודה מהסיור האחרון?" },
];

/** The two notes the form closes with. */
export const SAFETY_CONTROLLER_CLOSING_NOTES: readonly string[] = [
  'דו"ח "סיכום מבדק ביקור באתר" יישלח למזמין ולמבצע הבנייה, עד 48 שעות מהביקור באתר.',
  'באיתור סיכון "בלתי קביל", על בקר הבטיחות לעדכן מיידית (בטלפון + בהודעת וואטסאפ + בדו"ח) את: המזמין, מבצע הבנייה, מנהל הפרויקט, מנהל העבודה וממונה הבטיחות.',
];

/** A line's verdict, in the order it is offered. */
export const SAFETY_CONTROLLER_STATUS = {
  compliant: "תקין",
  non_compliant: "לא תקין",
} as const;

export type SafetyControllerStatus = keyof typeof SAFETY_CONTROLLER_STATUS;

export function safetyControllerStatus(it: ChecklistItem): SafetyControllerStatus | undefined {
  return it.status in SAFETY_CONTROLLER_STATUS ? (it.status as SafetyControllerStatus) : undefined;
}

/**
 * Who signs the form besides the inspector, in its order, and where each
 * one's name is kept. מנהל העבודה and מבצע הבנייה are the names asked for
 * in פרטי הבדיקה; the other two are asked for beside their signatures.
 * Their signatures are kept in safetyControllerSignatures, by role.
 */
export const SAFETY_CONTROLLER_SIGNATORIES = [
  { role: "מנהל עבודה", name: "safetyControllerWorkManager" },
  { role: "מנהל פרויקט", name: "safetyControllerProjectManager" },
  { role: "ממונה בטיחות", name: "safetyControllerSafetyOfficer" },
  { role: "מבצע הבנייה", name: "safetyControllerContractor" },
] as const satisfies readonly { role: string; name: keyof SurveyReport }[];

function item(topic: string, title: string): ChecklistItem {
  return { id: uuid(), topic, title, notes: "", status: "pending", estimatedCost: 0 };
}

/** The rows a new report starts with: the form's table. */
export function safetyControllerItems(): ChecklistItem[] {
  return SAFETY_CONTROLLER_CHECKLIST.map((r) => item(r.topic, r.title));
}

/** A row the controller adds for something the table does not cover. */
export function safetyControllerExtraItem(): ChecklistItem {
  return item(SAFETY_CONTROLLER_EXTRA_TOPIC, "");
}

export function isSafetyControllerExtra(it: ChecklistItem): boolean {
  return (it.topic ?? SAFETY_CONTROLLER_EXTRA_TOPIC) === SAFETY_CONTROLLER_EXTRA_TOPIC;
}

/**
 * The rows grouped by topic, in the order they stand. A topic that appears
 * twice apart (תוכניות הנדסיות does) stays two groups, as in the form.
 * Rows the controller added come last, in a group of their own.
 */
export function safetyControllerGroups(items: ChecklistItem[]): { topic: string; items: ChecklistItem[] }[] {
  const groups: { topic: string; items: ChecklistItem[] }[] = [];
  for (const it of items) {
    if (isSafetyControllerExtra(it)) continue;
    const topic = it.topic ?? "";
    const last = groups[groups.length - 1];
    if (last && last.topic === topic) last.items.push(it);
    else groups.push({ topic, items: [it] });
  }
  return groups;
}

export function safetyControllerExtras(items: ChecklistItem[]): ChecklistItem[] {
  return items.filter(isSafetyControllerExtra);
}

/**
 * What a new report takes from whoever creates it: the inspector's name and
 * the logo set for this type. Copied, so a report keeps the logo it was
 * written with and an owner opening it does not print their own.
 */
export function safetyControllerPrefill(settings: ConsultantSettings | null | undefined): Partial<SurveyReport> {
  const name = settings?.consultantName?.trim();
  const logo = settings?.reportFormats?.safety_controller?.companyLogo;
  return {
    ...(name && { safetyControllerInspector: name }),
    ...(logo && { safetyControllerLogo: logo }),
  };
}

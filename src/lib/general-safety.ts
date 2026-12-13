import { SurveyReport } from "./types";

/**
 * The general-safety approval: its closing clauses, and how long it holds.
 *
 * Both used to be fixed. The clauses were five lines written into the page
 * and a sixth behind a tick box, so a consultant who needed to say something
 * else about a particular site had nowhere to say it. And the approval was
 * assumed to be open-ended, while in practice one is often given for a
 * single evening — a street festival, a school fair — and the hours it
 * covers are the whole point of it.
 */

/**
 * What a new general-safety report says.
 *
 * The owner's own wording, taken word for word from the report he wrote on
 * 13.12.2026 after merging these clauses with the risk survey's (that survey
 * can no longer be started: general safety does its work). A new report is
 * stamped with its own copy of this list when it is created, so a later
 * change here never reaches a report that already exists.
 *
 * The owner can replace this list from inside the app; the company's list
 * then lives in the database (company_report_defaults) and this one is what
 * a report falls back on when that cannot be read. Only the owner edits the
 * clauses, of a report or of the default: see ./clause-lock and
 * supabase/clauses-lock.
 */
export const SAFETY_CLAUSES_DEFAULT: readonly string[] = [
  "הממצאים, המסקנות והאישורים, ככל שניתנו במסגרת דוח זה, מתייחסים להיקף הבדיקה שבוצעה ולמצב המקום במועד הבדיקה בלבד, בהתאם לתנאים ולממצאים שנצפו בעת הביקור.",
  "הבדיקה מבוססת על סקירה חזותית ומקצועית של האזורים שנבדקו, שהיו נגישים במועד הביקור ונכללו במסגרת השירות שהוזמן, אלא אם צוין אחרת בדוח.",
  "כל שינוי במבנה, במערכות, בציוד, בשימושים או בתנאי הפעילות, שיש בו כדי להשפיע על הבטיחות או על תנאי הבדיקה, מחייב הפסקת הפעילות המושפעת, בחינה ובדיקה מחודשת. אין להסתמך על אישור שניתן קודם לכן ביחס למצב ששונה ללא אישור מתאים.",
  "ככל שנדרשות בדיקות ייעודיות, לרבות בדיקות מערכות חשמל, גז ומערכות אחרות, או קבלת אישורים מבעלי מקצוע ומגורמים מוסמכים, באחריות המזמין לדאוג לביצוען ולקבלת האישורים הנדרשים. בדיקה זו אינה מחליפה דרישות אלה.",
  "האחריות לביצוע ההמלצות, לתיקון הליקויים, לשמירה על תנאי בטיחות נאותים, לביצוע בדיקות תקופתיות ולתחזוקה שוטפת חלה על בעלי המקום, מחזיקיו או הגורמים האחראים להפעלתו, בהתאם לחובות החלות עליהם.",
  "דוח זה אינו מהווה כשלעצמו אישור בטיחות סופי, אישור להפעלת המקום, אישור אכלוס, רישיון עסק או תחליף לאישור הנדרש על פי דין. ככל שניתן אישור מפורש במסגרת הדוח, תחולתו מוגבלת לנושאים, לתנאים ולהיקף הבדיקה המפורטים בו.",
  "עצם ביצוע הבדיקה והפקת הדוח אינם מהווים אישור לכך שהליקויים תוקנו או שההמלצות יושמו. אישור בדבר תיקון הליקויים, ככל שיידרש, יינתן רק לאחר ביצוע הבדיקות והאימותים המתאימים.",
  "דוח זה מהווה כלי מקצועי לאיתור מפגעים ולשיפור רמת הבטיחות בסביבה שנבדקה. אין בו כדי להבטיח היעדר מוחלט של סיכונים, מפגעים סמויים או מפגעים שלא אותרו במועד הבדיקה, ואין בו משום אישור לבטיחותם האישית של המשתמשים או לאופן התנהלותם במקום.",
];

/**
 * What a general-safety report said before 13.12.2026.
 *
 * Kept, and never to be edited: a report written before the clauses could
 * be changed has no list of its own and reads this one every time it is
 * opened or printed. Changing a word here would change what a report
 * already handed to a client says.
 */
export const SAFETY_CLAUSES_LEGACY: readonly string[] = [
  "המקום נבדק באזורים המיועדים להימצאות קהל בלבד.",
  "מובהר בזאת כי האישור שנמסר הינו עבור השירות שהתקבל ונכון לרגע הבדיקה בלבד.",
  "במידה ובוצע כל שינוי במקום לאחר הבדיקה, יש לעצור את הפעילות ולזמן בדיקה מחודשת.",
  "במידה וקיימות מערכות חשמל ו/או גז, מחובת המזמין לזמן בדיקה.",
  "אין לעשות כל שינוי במבנים אלא בידיעת הבודק ובאישורו. כל שינוי/שימוש שיעשה ללא אישור יהיה באחריות המזמין בלבד ותוקף האישור יבוטל.",
];

/** The sixth legacy clause, which used to be the only one that could be left out. */
export const SAFETY_CLAUSE_OPTIONAL = "אין האישור מתייחס לבטיחות המשתמשים אלא לבטיחות הסביבה.";

/**
 * The clauses this report actually prints.
 *
 * A report written before the list could be edited has no safetyClauses of
 * its own; it keeps printing exactly what it printed then — the five fixed
 * lines, and the sixth if its tick box was on. Only once the consultant
 * edits the list does the report carry its own copy, and from then on what
 * is on screen is what is printed.
 */
export function safetyClauses(
  report: Pick<SurveyReport, "safetyClauses" | "selectedClauses">,
): string[] {
  return safetyClauseDrafts(report).filter((c) => c.trim());
}

/**
 * The same list as it stands in the editor, blank lines and all.
 *
 * Printing drops an empty clause, because an empty numbered line is not
 * something anybody meant to publish. Editing must not: pressing "הוספת
 * סעיף" adds an empty one to type into, and if the editor read the printed
 * list the new box would vanish the moment it appeared.
 */
export function safetyClauseDrafts(
  report: Pick<SurveyReport, "safetyClauses" | "selectedClauses">,
): string[] {
  if (report.safetyClauses) return [...report.safetyClauses];
  const sixth = report.selectedClauses === undefined || report.selectedClauses.includes(5);
  return sixth
    ? [...SAFETY_CLAUSES_LEGACY, SAFETY_CLAUSE_OPTIONAL]
    : [...SAFETY_CLAUSES_LEGACY];
}

/**
 * "22.11.2026 בשעה 22:00", or just the date when no time was given.
 *
 * The same reading the construction approval prints, because a consultant
 * holding both should not have to work out that they mean the same thing.
 */
export function formatValidUntil(value: string | undefined): string {
  const v = (value ?? "").trim();
  if (!v) return "";
  const [datePart, timePart] = v.split("T");
  const m = datePart.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return v;
  const date = `${m[3]}.${m[2]}.${m[1]}`;
  const time = (timePart ?? "").match(/^(\d{2}:\d{2})/);
  return time ? `${date} בשעה ${time[1]}` : date;
}

/**
 * Findings and documentation are both photographed on site, and until now
 * both were filed as faults. A fire door that is perfectly in order, a
 * stage, the layout of a yard — they belong in the report because they
 * describe what was inspected, not because anything is wrong with them.
 */
export function isDocumentation(item: Pick<SurveyReport["items"][number], "documentation">): boolean {
  return item.documentation === true;
}

export function splitItems(report: Pick<SurveyReport, "items">) {
  const items = report.items ?? [];
  return {
    findings: items.filter((i) => !isDocumentation(i)),
    documentation: items.filter(isDocumentation),
  };
}

/**
 * The fencing instruction (הנחיה בנושא גידור), brought over from the risk
 * survey when that survey stopped being offered.
 *
 * There it was on unless switched off. Here it is off unless switched on:
 * most general-safety reports are not about an event with fences, and an
 * instruction about cable ties in a report on a café reads as a mistake.
 * So only `true` prints it — an untouched report, and every report written
 * before this existed, prints none.
 */
export function safetyFencingNote(
  report: Pick<SurveyReport, "riskFencingNote" | "riskFencingNoteEnabled">,
  fallback: string,
): { enabled: boolean; text: string } {
  const text = report.riskFencingNote ?? fallback;
  return { enabled: report.riskFencingNoteEnabled === true, text };
}

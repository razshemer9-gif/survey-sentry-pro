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
export const RONIT_STABILITY_TITLE = "דוח בדיקת יציבות אלמנטים";

/** What a blank prints as: a line to fill in by hand. */
export const RONIT_BLANK = "__________";
const fill = (v: string | undefined) => v?.trim() || RONIT_BLANK;

// ── What was typed in, marked so that it can be printed in bold ─────────────
// Everything a person fills in on the report has to stand out from the form's
// fixed wording, and the dates more than the rest (owner, 14.12.2026). The
// text stays plain strings; with `mark` on, each typed value is wrapped in a
// pair of private-use characters that `ronitSegments` turns back into pieces.
const MARK_VALUE = "\uE000";
const MARK_DATE = "\uE002";
const MARK_END = "\uE001";

export interface RonitSegment {
  text: string;
  /** Typed in by whoever wrote the report, not part of the form's wording. */
  entered: boolean;
  /** A typed-in date or period of validity. */
  date: boolean;
}

/** A clause as pieces: the form's wording, and the values typed into it. */
export function ronitSegments(text: string): RonitSegment[] {
  const out: RonitSegment[] = [];
  const re = new RegExp(`([${MARK_VALUE}${MARK_DATE}])([^${MARK_END}]*)${MARK_END}`, "g");
  let at = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > at) out.push({ text: text.slice(at, m.index), entered: false, date: false });
    if (m[2]) out.push({ text: m[2], entered: true, date: m[1] === MARK_DATE });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({ text: text.slice(at), entered: false, date: false });
  return out;
}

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

// ── The electrician's and the gas operator's approvals (topics 10 and 11) ──
// The venue rarely brings in temporary electricity or gas, so each starts as
// "לא רלוונטי" (owner, 14.12.2026). The other two answers are that the
// approval has not arrived yet, or its number.
export type RonitApprovalStatus = "not_relevant" | "pending" | "number";
export const RONIT_APPROVAL_STATUS_LABELS: Record<RonitApprovalStatus, string> = {
  not_relevant: "לא רלוונטי",
  pending: "טרם התקבל אישור",
  number: "התקבל — מספר אישור",
};
export const RONIT_ELECTRICIAN_TOPIC = 9;
export const RONIT_GAS_TOPIC = 10;

type ApprovalFields = Pick<SurveyReport,
  "ronitElectricianStatus" | "ronitElectricianApproval" | "ronitGasStatus" | "ronitGasApproval">;

/** Where one of the two approvals stands, and the number when there is one. */
export function ronitApproval(report: ApprovalFields, which: "electrician" | "gas"): { status: RonitApprovalStatus; number: string } {
  const status = (which === "electrician" ? report.ronitElectricianStatus : report.ronitGasStatus) ?? "not_relevant";
  const number = (which === "electrician" ? report.ronitElectricianApproval : report.ronitGasApproval)?.trim() ?? "";
  return { status, number };
}

type Marker = (v: string | undefined, kind?: "date") => string;

function approvalText(subject: string, a: { status: RonitApprovalStatus; number: string }, val: Marker): string {
  if (a.status === "number") return `${subject} שמספרו ${val(a.number)}`;
  return `${subject} – ${val(a.status === "pending" ? "טרם התקבל אישור" : "לא רלוונטי")}.`;
}

/**
 * Whether topic `i` (0-based) is ticked.
 *
 * Ten of the twelve are ticked until one is unticked. The two approvals are
 * ticked by what was answered about them — only an approval that exists is
 * covered — so the tick can never say something the line beside it does not.
 */
export function ronitTopicChecked(report: Pick<SurveyReport, "ronitTopicsOff"> & Partial<ApprovalFields>, i: number): boolean {
  if (i === RONIT_ELECTRICIAN_TOPIC) return ronitApproval(report, "electrician").status === "number";
  if (i === RONIT_GAS_TOPIC) return ronitApproval(report, "gas").status === "number";
  return !(report.ronitTopicsOff ?? []).includes(i);
}

/** The patch that ticks or unticks topic `i`. */
export function ronitTopicPatch(report: Pick<SurveyReport, "ronitTopicsOff">, i: number, checked: boolean): Partial<SurveyReport> {
  const off = (report.ronitTopicsOff ?? []).filter((n) => n !== i);
  return { ronitTopicsOff: checked ? off : [...off, i].sort((a, b) => a - b) };
}

/**
 * "תוקף הבדיקה" as the stability report words it, and "תוקף האישור" on the
 * first page. The period is typed once and both pages print it, so the two
 * can never disagree.
 */
export function ronitValidity(report: Pick<SurveyReport, "ronitValidDates" | "ronitValidUntilHour">, val: Marker = fill) {
  const dates = report.ronitValidDates?.trim();
  const hour = report.ronitValidUntilHour?.trim();
  const derived = dates ? (hour ? `${dates} עד השעה ${hour}` : dates) : "";
  return {
    inspection: `תוקף הבדיקה הינו לתאריכים ${val(dates, "date")} ועד לשעה ${val(hour, "date")}.`,
    approval: derived,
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
    "ronitCapacity" | "ronitStageCapacity" | "ronitTopicsOff" | "ronitBusinessNumber"
    | "ronitValidDates" | "ronitValidUntilHour"> & Partial<ApprovalFields>,
  dates: { visitDate?: string; policeDate?: string } = {},
  /** `mark` wraps each typed-in value for `ronitSegments`; see there. */
  { mark = false }: { mark?: boolean } = {},
): RonitText {
  const val: Marker = (v, kind) => {
    const t = v?.trim();
    if (!t) return RONIT_BLANK;
    return mark ? `${kind === "date" ? MARK_DATE : MARK_VALUE}${t}${MARK_END}` : t;
  };
  const capacity = val(report.ronitCapacity);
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
    approvalText("אישור חשמלאי מוסמך/מהנדס חשמל", ronitApproval(report, "electrician"), val),
    approvalText("אישור טכנאי גז", ronitApproval(report, "gas"), val),
    "כל מערכות החשמל באתר בכפוף לאישור חשמל בלבד.",
  ];
  return {
    plans: [
      "המקום נבדק באזורים המיועדים לאירוח קהל.",
      // The business number is rarely filled in; without one the clause
      // reads as the form does, with its dash.
      `הריני לאשר כי התוכניות לעסק אשר פרטיו רשומים לעיל, ואשר מספרו הינו ${report.ronitBusinessNumber?.trim() ? val(report.ronitBusinessNumber) : "–"} (להלן תוכניות העסק), עונות על כל הדרישות הקבועות בדיני התכנון והבניה בכל הקשור לנושאים המפורטים: תפוסת קהל, יציאות חירום (מספר ורוחב, מנעולי בהלה, כיווני פתיחה), כניסות, תאורת התמצאות, מערכת כריזה ושילוט.`,
      `תוכניות העסק עונות לתנאים שנקבעו ביום ${val(dates.policeDate, "date")}, ע"י נותן האישור המשטרתי לעסק האמור בנושאים שפורטו בס"ק (1) (להלן – תנאי המשטרה).`,
      "תוכניות העסק עונות לתנאים (כפי שמופיעים בתנאי המשטרה לפריט 7.7 ה' צו רישוי עסקים).",
    ],
    execution: [
      `הריני לאשר כי ביום ${val(dates.visitDate, "date")} ביקרתי בעסק האמור ומצאתי כי הוא תואם את תוכניות העסק שאושרו על ידי ואת תנאי המשטרה, ואני מאשר כי התוספות שהותקנו ומפורטות ברשימה, הותקנו כיאות ואינן גורעות מבטיחות הקהל.`,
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
      "אין לעשות כל שינוי במבנים אלא בידיעת הבודק ובאישורו, כל שינוי שייעשה ללא אישור יהיה באחריות המזמין בלבד ותוקף האישור יבוטל.",
      "האישור מתייחס לבטיחות המשתמשים וליציבות האלמנטים ההנדסיים בכלל.",
      "מובהר בזאת כי האישור שנמסר הינו עבור השירות שהתבקש בלבד ונכון לרגע הבדיקה בלבד.",
      `תפוסת קהל על הבמה הינה ${val(report.ronitStageCapacity)} איש.`,
      "המתקנים נמצאו מורכבים באופן יציב.",
      ronitValidity(report, val).inspection,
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
  return ronitElementRows(report).map((e) => e.text);
}

export type RonitElement = NonNullable<SurveyReport["ronitElements"]>[number];
// The photograph helpers below keep whatever else the row carries, so the
// lists of other report types that hold photographs the same way (מתקן
// משחקים's facilities and defects) use them too.

/** One inspected element as it prints: its name, what was written about it, and its photographs. */
export interface RonitElementRow {
  text: string;
  details: string;
  photos: { src: string; note: string; large: boolean }[];
}

/**
 * The inspected elements as printed. A row with nothing in it — no name, no
 * description, no photograph — is left out; one that has a description or a
 * photograph but no name is kept, so nothing the inspector recorded is lost.
 */
export function ronitElementRows(report: Pick<SurveyReport, "ronitElements">): RonitElementRow[] {
  return (report.ronitElements ?? [])
    .map((e) => ({
      text: e.text.trim(),
      details: e.details?.trim() ?? "",
      photos: (e.photos ?? []).map((src, i) => ({ src, note: e.photoNotes?.[i]?.trim() ?? "", large: !!e.photoLarge?.[i] })),
    }))
    .filter((e) => e.text || e.details || e.photos.length);
}

/** One printed row of an element's photographs. */
export interface RonitPhotoRow {
  /** An enlarged photograph, two regular ones side by side, or one regular one. */
  kind: "large" | "pair" | "single";
  /** Each with its place among the element's photographs. */
  photos: (RonitElementRow["photos"][number] & { index: number })[];
}

/**
 * How an element's photographs are laid out on the page.
 *
 * An enlarged photograph takes a row of its own; the others go two to a
 * row. A regular photograph is paired with the next regular one even when
 * an enlarged one was taken between them — otherwise each would stand
 * alone beside half a row of empty paper — so the pair keeps the place of
 * its first photograph and the enlarged one follows it.
 */
export function ronitPhotoRows(photos: RonitElementRow["photos"]): RonitPhotoRow[] {
  const rows: RonitPhotoRow[] = [];
  let open: RonitPhotoRow | undefined;
  photos.forEach((p, index) => {
    if (p.large) rows.push({ kind: "large", photos: [{ ...p, index }] });
    else if (open) { open.kind = "pair"; open.photos.push({ ...p, index }); open = undefined; }
    else rows.push(open = { kind: "single", photos: [{ ...p, index }] });
  });
  return rows;
}

// An element's photographs. The same photograph is never stored twice — it is
// a data URL, and an unseen copy is real weight on a phone — and a photograph
// that is taken off takes its note and its size with it.

const trimNotes = (notes: string[]): string[] | undefined => {
  const end = notes.reduce((last, n, i) => (n.trim() ? i + 1 : last), 0);
  return end ? notes.slice(0, end) : undefined;
};

/** The element with these photographs added at the end. */
export function addRonitElementPhotos<T extends RonitElement>(el: T, urls: string[]): T & RonitElement {
  const photos = [...(el.photos ?? [])];
  for (const u of urls) if (u && !photos.includes(u)) photos.push(u);
  return { ...el, photos };
}

/** The element without photograph `index`, and without its note. */
export function removeRonitElementPhoto<T extends RonitElement>(el: T, index: number): T & RonitElement {
  const photos = (el.photos ?? []).filter((_, i) => i !== index);
  const notes = (el.photos ?? []).map((_, i) => el.photoNotes?.[i] ?? "").filter((_, i) => i !== index);
  const large = (el.photos ?? []).map((_, i) => !!el.photoLarge?.[i]).filter((_, i) => i !== index);
  return { ...el, photos: photos.length ? photos : undefined, photoNotes: trimNotes(notes), photoLarge: trimFlags(large) };
}

const trimFlags = (flags: boolean[]): boolean[] | undefined => {
  const end = flags.reduce((last, f, i) => (f ? i + 1 : last), 0);
  return end ? flags.slice(0, end) : undefined;
};

/**
 * The element with photograph `index` as it came back from the photo editor:
 * the edited picture in the same place — so its note stays with it — and
 * whether it prints enlarged.
 */
export function editRonitElementPhoto<T extends RonitElement>(el: T, index: number, url: string, large: boolean): T & RonitElement {
  const photos = [...(el.photos ?? [])];
  if (index < 0 || index >= photos.length) return el;
  // An edit that produced a photograph the element already has would leave
  // the same picture twice; the old one is kept.
  if (url && !photos.some((p, i) => p === url && i !== index)) photos[index] = url;
  const flags = photos.map((_, i) => (i === index ? large : !!el.photoLarge?.[i]));
  return { ...el, photos, photoLarge: trimFlags(flags) };
}

/** The element with the note under photograph `index` set. */
export function setRonitElementPhotoNote<T extends RonitElement>(el: T, index: number, note: string): T & RonitElement {
  const notes = (el.photos ?? []).map((_, i) => el.photoNotes?.[i] ?? "");
  if (index < 0 || index >= notes.length) return el;
  notes[index] = note;
  return { ...el, photoNotes: trimNotes(notes) };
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

// What the voice assistant asks, report type by report type, in the order the
// editor shows it. Each step knows how to read its field (so a field that is
// already filled is not asked again) and how to write an answer back.
//
// The accessibility survey has no script: it is a long list worked through on
// screen, and is deliberately left out.

import type { ChecklistItem, SurveyReport, SurveyType } from "../types";
import { FORM8_REQUIREMENTS } from "../form8-data";
import { derivedRowText, viewingPositionsFromText } from "../form8-derived";
import { ChoiceOption, cleanDictation, normalizeUtterance, speakableDate } from "./hebrew";

export type FieldInput =
  | { kind: "text"; sentence?: boolean }
  /** `future`: "ביום שלישי" means the coming one — a validity date, an event. */
  | { kind: "date"; future?: boolean }
  | { kind: "datetime"; future?: boolean }
  | { kind: "choice"; options: ChoiceOption[] }
  | { kind: "yesno" }
  | { kind: "number" };

export type FieldValue = string | number | boolean;

export interface ReportField {
  type: "field";
  id: string;
  /** Shown on screen, and used when she reads a value back. */
  label: string;
  /** What she says. */
  prompt: string;
  input: FieldInput;
  /** The field's value as she would say it; empty when there is none. */
  read: (r: SurveyReport) => string | undefined;
  write: (r: SurveyReport, v: FieldValue) => SurveyReport;
  skipIf?: (r: SurveyReport) => boolean;
  /**
   * The survey's own date. Not asked for a report created today — it already
   * holds today — and otherwise read back for a yes or a new date.
   */
  surveyDate?: boolean;
}

/** A yes/no that only decides whether the steps up to `until` are asked. */
export interface Gate {
  type: "gate";
  id: string;
  label: string;
  prompt: string;
  until: string;
  skipIf?: (r: SurveyReport) => boolean;
}

export interface ItemField {
  id: string;
  label: string;
  prompt: (it: ChecklistItem, ctx: { first: boolean }) => string;
  input: FieldInput;
  read: (it: ChecklistItem) => string | undefined;
  write: (it: ChecklistItem, v: FieldValue) => ChecklistItem;
  skipIf?: (it: ChecklistItem) => boolean;
  /** Asked on an item added in this session even though it holds a default. */
  askOnNew?: boolean;
}

export interface ItemsSection {
  type: "items";
  id: string;
  /** "ממצא", "אלמנט", "מפגע" — all masculine, so "נוסף" fits each. */
  noun: string;
  plural: string;
  /** A further photo may join the item before it. The risk card shows one photo only. */
  multiPhoto: boolean;
  /** The report has a cover photo, offered from the first picked photo. */
  coverPhoto: boolean;
  fields: ItemField[];
  blank: () => Omit<ChecklistItem, "id">;
}

export type ScriptStep = ReportField | Gate | ItemsSection;

// ── Building blocks ─────────────────────────────────────────────────────────

type StringKey = {
  [K in keyof SurveyReport]-?: NonNullable<SurveyReport[K]> extends string ? K : never;
}[keyof SurveyReport];

function nonEmpty(v: string | undefined | null): string | undefined {
  const t = (v ?? "").trim();
  return t ? t : undefined;
}

function text(
  key: StringKey,
  label: string,
  prompt: string,
  opts: { sentence?: boolean; also?: (v: string) => Partial<SurveyReport>; skipIf?: (r: SurveyReport) => boolean } = {},
): ReportField {
  return {
    type: "field",
    id: key,
    label,
    prompt,
    input: { kind: "text", sentence: opts.sentence },
    read: (r) => nonEmpty(r[key] as string | undefined),
    write: (r, v) => ({ ...r, [key]: String(v), ...(opts.also?.(String(v)) ?? {}) }),
    skipIf: opts.skipIf,
  };
}

function date(
  key: StringKey,
  label: string,
  prompt: string,
  opts: { skipIf?: (r: SurveyReport) => boolean; withTime?: boolean; future?: boolean } = {},
): ReportField {
  return {
    type: "field",
    id: key,
    label,
    prompt,
    input: { kind: opts.withTime ? "datetime" : "date", future: opts.future },
    read: (r) => nonEmpty(r[key] as string | undefined),
    write: (r, v) => ({ ...r, [key]: String(v) }),
    skipIf: opts.skipIf,
  };
}

function surveyDate(label: string): ReportField {
  return {
    type: "field",
    id: "surveyDate",
    label,
    prompt: `מה ${label}?`,
    input: { kind: "date" },
    read: (r) => nonEmpty(r.surveyDate),
    write: (r, v) => ({ ...r, surveyDate: String(v) }),
    surveyDate: true,
  };
}

function choice<V extends string>(
  id: string,
  label: string,
  prompt: string,
  options: ChoiceOption<V>[],
  get: (r: SurveyReport) => V | undefined,
  set: (r: SurveyReport, v: V) => SurveyReport,
  skipIf?: (r: SurveyReport) => boolean,
): ReportField {
  return {
    type: "field",
    id,
    label,
    prompt,
    input: { kind: "choice", options },
    read: (r) => {
      const v = get(r);
      return v === undefined ? undefined : options.find((o) => o.value === v)?.label;
    },
    write: (r, v) => set(r, String(v) as V),
    skipIf,
  };
}

function yesno(
  id: string,
  label: string,
  prompt: string,
  get: (r: SurveyReport) => boolean | undefined,
  set: (r: SurveyReport, v: boolean) => SurveyReport,
): ReportField {
  return {
    type: "field",
    id,
    label,
    prompt,
    input: { kind: "yesno" },
    read: (r) => {
      const v = get(r);
      return v === undefined ? undefined : v ? "כן" : "לא";
    },
    write: (r, v) => set(r, v === true),
  };
}

const REPORT_MODE = (docWord: "סקר" | "דוח"): ReportField =>
  choice(
    "reportMode",
    "סוג מסמך",
    `זה ${docWord} או אישור?`,
    [
      { value: "survey", label: docWord, keywords: ["סקר", "סקר רגיל", "דוח", "דו״ח", "דוח רגיל", "סקירה", "רגיל"] },
      { value: "approval", label: "אישור", keywords: ["אישור", "אישורים", "מאשר", "מאשרת", "מאשרים", "היתר"] },
    ],
    (r) => r.reportMode,
    (r, v) => ({ ...r, reportMode: v as "survey" | "approval" }),
  );

// ── Findings ────────────────────────────────────────────────────────────────

const DEFAULT_TITLE = "ממצא חדש";

function itemTitle(prompt: ItemField["prompt"], label = "שם הממצא"): ItemField {
  return {
    id: "title",
    label,
    prompt,
    input: { kind: "text" },
    read: (it) => (it.title && it.title.trim() && it.title !== DEFAULT_TITLE ? it.title : undefined),
    write: (it, v) => ({ ...it, title: String(v) }),
  };
}

function itemNotes(label: string, prompt: ItemField["prompt"], skipIf?: ItemField["skipIf"]): ItemField {
  return {
    id: "fieldNotes",
    label,
    prompt,
    input: { kind: "text", sentence: true },
    read: (it) => nonEmpty(it.fieldNotes),
    write: (it, v) => ({ ...it, fieldNotes: String(v) }),
    skipIf,
  };
}

const ITEM_CORRECTION: ItemField = {
  id: "suggestedCorrection",
  label: "פתרון",
  prompt: () => "מה הפתרון?",
  input: { kind: "text", sentence: true },
  read: (it) => nonEmpty(it.suggestedCorrection),
  write: (it, v) => ({ ...it, suggestedCorrection: String(v) }),
  skipIf: (it) => it.documentation === true,
};

export const PRIORITY_OPTIONS: ChoiceOption<"0" | "1" | "2">[] = [
  { value: "0", label: "קדימות אפס", keywords: ["אפס", "0", "דחוף", "דחופה", "מיידי", "מיידית"] },
  { value: "1", label: "קדימות אחת", keywords: ["אחת", "אחד", "1", "גבוה", "גבוהה"] },
  { value: "2", label: "קדימות שתיים", keywords: ["שתיים", "שתים", "שניים", "2", "רגיל", "רגילה", "נמוך", "נמוכה"] },
];

const ITEM_PRIORITY: ItemField = {
  id: "priority",
  label: "קדימות",
  prompt: (_it, { first }) => first
    ? "מה הקדימות לתיקון? אפס, אחת או שתיים. אפס היא הדחופה ביותר."
    : "קדימות? אפס, אחת או שתיים.",
  input: { kind: "choice", options: PRIORITY_OPTIONS },
  read: (it) => (it.priority === undefined ? undefined : PRIORITY_OPTIONS[it.priority].label),
  write: (it, v) => ({ ...it, priority: Number(v) as 0 | 1 | 2 }),
  skipIf: (it) => it.documentation === true,
};

const ITEM_COST: ItemField = {
  id: "estimatedCost",
  label: "עלות התיקון",
  prompt: () => "אפשר לדלג. כמה יעלה התיקון, בשקלים?",
  input: { kind: "number" },
  read: (it) => (it.estimatedCost ? `${it.estimatedCost} שקלים` : undefined),
  write: (it, v) => {
    const n = Math.max(0, Math.round(Number(v) || 0));
    return { ...it, estimatedCost: n, includeInCost: n > 0 ? true : it.includeInCost };
  },
};

/** "תיעוד", "זו תמונת תיעוד", "רק תיעוד" — a photo of the place, not a fault. */
export function isDocumentationAnswer(said: string): boolean {
  const words = normalizeUtterance(said).split(" ").filter(Boolean);
  return words.length > 0 && words.length <= 4 && words.some((w) => w === "תיעוד" || w === "לתיעוד" || w === "בתיעוד");
}

function blankItem(): Omit<ChecklistItem, "id"> {
  return { title: "", status: "non_compliant", notes: "", estimatedCost: 0 };
}

function safetyFindings(opts: { documentation: boolean; cost: boolean; cover: boolean }): ItemsSection {
  const title = itemTitle((_it, { first }) =>
    first && opts.documentation
      ? "אם זו רק תמונת תיעוד ולא ליקוי, תגיד תיעוד. מה הממצא? כותרת קצרה."
      : "מה הממצא? כותרת קצרה.",
  );
  const titleWithDocumentation: ItemField = {
    ...title,
    write: (it, v) => {
      if (opts.documentation && isDocumentationAnswer(String(v))) {
        return { ...it, documentation: true, includeInCost: false, priority: undefined };
      }
      return { ...it, title: String(v) };
    },
  };
  return {
    type: "items",
    id: "items",
    noun: "ממצא",
    plural: "ממצאים",
    multiPhoto: true,
    coverPhoto: opts.cover,
    blank: blankItem,
    fields: [
      titleWithDocumentation,
      itemNotes(
        "פירוט מצב קיים",
        (it) => (it.documentation ? "תאר את מה שרואים בתמונה." : "תאר את המצב הקיים."),
      ),
      ITEM_CORRECTION,
      ITEM_PRIORITY,
      ...(opts.cost ? [ITEM_COST] : []),
    ],
  };
}

export const ELEMENT_STATUS_OPTIONS: ChoiceOption<"compliant" | "non_compliant">[] = [
  { value: "compliant", label: "תקין", keywords: ["תקין", "יציב", "בסדר", "כן", "עבר"] },
  { value: "non_compliant", label: "לא תקין", keywords: ["לא תקין", "לא יציב", "לא", "פגום", "ליקוי", "נכשל"] },
];

const ELEMENTS: ItemsSection = {
  type: "items",
  id: "items",
  noun: "אלמנט",
  plural: "אלמנטים",
  multiPhoto: true,
  coverPhoto: false,
  blank: blankItem,
  fields: [
    itemTitle(() => "מה האלמנט שנבדק?", "תיאור האלמנט"),
    {
      id: "status",
      label: "סטטוס",
      prompt: () => "האלמנט תקין, או לא תקין?",
      input: { kind: "choice", options: ELEMENT_STATUS_OPTIONS },
      read: (it) => (it.status === "compliant" ? "תקין" : it.status === "non_compliant" ? "לא תקין" : undefined),
      write: (it, v) => ({ ...it, status: v === "compliant" ? "compliant" : "non_compliant" }),
      askOnNew: true,
    },
    itemNotes("חישוב / מלל טכני", () => "אפשר לדלג. יש חישוב או הערה טכנית?"),
  ],
};

const HAZARDS: ItemsSection = {
  type: "items",
  id: "items",
  noun: "מפגע",
  plural: "מפגעים",
  multiPhoto: false,
  coverPhoto: false,
  blank: blankItem,
  fields: [itemNotes("תיאור המפגע", () => "מה המפגע?")],
};

// ── Per report type ─────────────────────────────────────────────────────────

const GENERAL_APPROVALS: [string, string][] = [
  ["חשמלאי", "אישור חשמלאי בודק"],
  ["חשמל", "אישור חשמלאי בודק"],
  ["אגרונום", "אגרונום"],
  ["קונסטרוקטור", "קונסטרוקטור"],
  ["מהנדס מבנים", "קונסטרוקטור"],
  ["קונסטרוקציה", "קונסטרוקטור"],
];
const APPROVAL_LEAD = new Set(["צריך", "נדרש", "נדרשת", "נדרשים", "יש", "גם", "רק", "את", "ו", "וגם", "להביא", "להמציא"]);
const APPROVAL_FILLER = new Set(["אישור", "אישורים", "של", "גם", "וגם", "בודק", "צריך", "נדרש", "נדרשים", "את", "ו", "עם", "מ", "ממהנדס", "או", "למשל"]);

/** The approvals an answer names: the three listed ones by keyword, anything else as said. */
export function approvalsFromSpeech(said: string, current: string[] = []): string[] {
  const list = [...current];
  const words = normalizeUtterance(said).split(" ").filter(Boolean);
  const used = new Set<number>();
  for (const [key, name] of GENERAL_APPROVALS) {
    const keyWords = key.split(" ");
    for (let i = 0; i + keyWords.length <= words.length; i++) {
      const hit = keyWords.every((k, j) => words[i + j] === k || words[i + j] === `ו${k}` || words[i + j] === `ה${k}` || words[i + j] === `וה${k}` || words[i + j].startsWith(k));
      if (hit) {
        if (!list.includes(name)) list.push(name);
        for (let j = 0; j < keyWords.length; j++) used.add(i + j);
      }
    }
  }
  const rest = words.filter((w, i) => !used.has(i) && !APPROVAL_FILLER.has(w));
  if (rest.length && rest.join("").length >= 3) {
    // "צריך אישור כיבוי אש" is the approval "אישור כיבוי אש".
    const saidWords = said.trim().split(/\s+/);
    while (saidWords.length > 1 && APPROVAL_LEAD.has(normalizeUtterance(saidWords[0]))) saidWords.shift();
    const name = used.size === 0 ? cleanDictation(saidWords.join(" ")) : cleanDictation(rest.join(" "));
    if (name && !list.includes(name)) list.push(name);
  }
  return list;
}

function generalSafety(): ScriptStep[] {
  return [
    text("placeName", "שם המקום / העסק", "מה שם המקום או העסק?"),
    text("clientName", "שם הלקוח", "מה שם הלקוח?"),
    text("address", "כתובת", "מה הכתובת?"),
    surveyDate("תאריך הסקר"),
    REPORT_MODE("סקר"),
    text("generalNotes", "הערות כלליות", "אפשר לדלג. יש הערות כלליות לעמוד התקציר?", { sentence: true }),
    safetyFindings({ documentation: true, cost: false, cover: true }),
    {
      type: "field",
      id: "requiredApprovals",
      label: "אישורים נדרשים",
      prompt: "אם אין, תגיד אין. אילו אישורים נדרשים? למשל חשמלאי בודק, אגרונום, או קונסטרוקטור.",
      input: { kind: "text" },
      read: (r) => (r.requiredApprovals?.length ? r.requiredApprovals.join(", ") : undefined),
      write: (r, v) => ({ ...r, requiredApprovals: approvalsFromSpeech(String(v), r.requiredApprovals ?? []) }),
    },
    choice(
      "accessibilityComplianceStatus",
      "סיכום ממצאי הבדיקה",
      "סיכום הבדיקה: המקום בטיחותי, בטיחותי בכפוף לאישורים, או שנדרשת ביקורת נוספת?",
      [
        { value: "safe", label: "המקום נמצא בטיחותי", keywords: ["בטיחותי", "תקין", "המקום בטיחותי"] },
        { value: "yes", label: "בטיחותי בכפוף לאישורים", keywords: ["בכפוף", "בכפוף לאישורים", "מותנה", "אישורים", "בתנאי"] },
        { value: "no", label: "נדרשת ביקורת נוספת", keywords: ["ביקורת", "ביקורת נוספת", "ליקויים", "לא בטיחותי", "טיפול"] },
      ],
      (r) => r.accessibilityComplianceStatus,
      (r, v) => ({ ...r, accessibilityComplianceStatus: v as "yes" | "no" | "safe" }),
    ),
    date("safetyValidUntil", "תוקף האישור", "אם האישור לא מוגבל בזמן, תגיד דלג. עד מתי הוא בתוקף? תאריך ושעה.", { withTime: true, future: true }),
  ];
}

function educationSafety(): ScriptStep[] {
  return [
    text("city", "הישוב", "באיזה ישוב?"),
    text("clientName", "הבעלות / הרשות", "מי הבעלות או הרשות?"),
    text("placeName", "שם המוסד", "מה שם המוסד?"),
    text("institutionSymbol", "סמל המוסד", "מה סמל המוסד?"),
    text("studentCount", "מספר תלמידים וכיתות", "כמה תלמידים וכמה כיתות?"),
    text("address", "כתובת המוסד", "מה כתובת המוסד?"),
    text("establishedYear", "שנת הקמה", "באיזו שנה הוקם?"),
    text("institutionPhone", "טלפון המוסד", "מה הטלפון של המוסד?"),
    text("principalName", "שם המנהל/ת", "מה שם המנהל או המנהלת?"),
    text("supervisorName", "שם המפקח", "מה שם המפקח?"),
    text("institutionParticipants", "משתתפים מטעם המוסד", "מי השתתף מטעם המוסד?"),
    text("authorityParticipants", "משתתפים מטעם הרשות", "מי השתתף מטעם הרשות?"),
    surveyDate("תאריך המבדק"),
    text("generalNotes", "הערות כלליות", "אפשר לדלג. יש הערות כלליות לפני הממצאים?", { sentence: true }),
    safetyFindings({ documentation: false, cost: true, cover: false }),
    text("eduNotes", "הערות", "אפשר לדלג. יש הערות לסיכום הדוח?", { sentence: true }),
    choice(
      "eduApprovalStatus",
      "סיכום",
      "לסיכום: יש במוסד מפגעים בקדימות אפס או אחת?",
      [
        { value: "approve", label: "אין מפגעים בקדימות אפס ואחת", keywords: ["לא", "אין", "אין מפגעים"] },
        { value: "reject", label: "יש מפגעים בקדימות אפס ואחת", keywords: ["כן", "יש", "יש מפגעים"] },
      ],
      (r) => r.eduApprovalStatus,
      (r, v) => ({ ...r, eduApprovalStatus: v as "approve" | "reject" }),
    ),
  ];
}

const WELFARE_APPROVAL_NAMES = [
  "כיבוי אש ואמצעי מילוט",
  "תעודת גמר, טופס 4, או אישור הרשות המקומית",
  "מתקני משחקים וספורט",
  "בדיקת יציבות מבנים",
];

type WelfareApproval = NonNullable<SurveyReport["welfareApprovals"]>[number];

function setWelfareApproval(r: SurveyReport, i: number, patch: WelfareApproval): SurveyReport {
  const next = [...(r.welfareApprovals ?? [])];
  while (next.length <= i) next.push({});
  next[i] = { ...next[i], ...patch };
  return { ...r, welfareApprovals: next };
}

function welfareApprovalSteps(): ReportField[] {
  return WELFARE_APPROVAL_NAMES.flatMap((name, i): ReportField[] => [
    choice(
      `welfareApproval${i}`,
      `אישור ${i + 1}: ${name}`,
      `${name}: הוצג אישור, לא הוצג, או לא רלוונטי?`,
      [
        { value: "yes", label: "הוצג אישור", keywords: ["הוצג", "הוצג אישור", "יש", "כן", "יש אישור"] },
        { value: "no", label: "לא הוצג אישור", keywords: ["לא הוצג", "לא הוצג אישור", "לא", "אין", "אין אישור"] },
        { value: "na", label: "לא רלוונטי", keywords: ["לא רלוונטי", "לא רלוונטית", "לא קיים", "לא קיימים", "אין מתקנים"] },
      ],
      (r) => r.welfareApprovals?.[i]?.presented,
      (r, v) => setWelfareApproval(r, i, { presented: v as "yes" | "no" | "na" }),
    ),
    {
      type: "field",
      id: `welfareApproval${i}Given`,
      label: `אישור ${i + 1}: תאריך מתן`,
      prompt: "מתי ניתן האישור?",
      input: { kind: "date" },
      read: (r) => nonEmpty(r.welfareApprovals?.[i]?.dateGiven),
      write: (r, v) => setWelfareApproval(r, i, { dateGiven: String(v) }),
      skipIf: (r) => r.welfareApprovals?.[i]?.presented !== "yes",
    },
    {
      type: "field",
      id: `welfareApproval${i}Until`,
      label: `אישור ${i + 1}: בתוקף עד`,
      prompt: "עד מתי הוא בתוקף?",
      input: { kind: "date", future: true },
      read: (r) => nonEmpty(r.welfareApprovals?.[i]?.validUntil),
      write: (r, v) => setWelfareApproval(r, i, { validUntil: String(v) }),
      skipIf: (r) => r.welfareApprovals?.[i]?.presented !== "yes",
    },
  ]);
}

function setRepair(r: SurveyReport, idx: number, value: string): SurveyReport {
  const cur: [string, string, string] = r.welfareRepairList ? [...r.welfareRepairList] as [string, string, string] : ["", "", ""];
  cur[idx] = value;
  return { ...r, welfareRepairList: cur };
}

function welfareInspection(): ScriptStep[] {
  const afterRepair = (r: SurveyReport) => r.welfareSummaryStatus !== "after_repair";
  return [
    text("placeName", "שם המסגרת", "מה שם המסגרת?"),
    text("welfareFrameworkPurpose", "סוג המסגרת", "מה סוג המסגרת? היא משמשת כ...?"),
    text("welfareFrameworkSymbol", "סמל מסגרת", "מה סמל המסגרת?"),
    text("welfareInquiry", "שאלה פרטיה", "אפשר לדלג. מה לרשום בשאלה פרטיה?"),
    text("address", "כתובת", "מה הכתובת? עיר, רחוב ומספר."),
    text("welfarePropertyOwner", "בעלות הנכס", "של מי הנכס?"),
    text("welfareManagerName", "שם המנהל", "מה שם המנהל?"),
    text("welfareManagerPhone", "נייד המנהל", "מה הנייד של המנהל?"),
    choice(
      "welfarePurposeType",
      "ייעוד המסגרת",
      "ייעוד המסגרת: חוץ ביתית, יומית, או אחר?",
      [
        { value: "outside_home", label: "מסגרת חוץ ביתית", keywords: ["חוץ ביתית", "חוץ ביתי", "חוץ", "פנימייה"] },
        { value: "daily", label: "מסגרת יומית", keywords: ["יומית", "יומי", "יום"] },
        { value: "other", label: "אחר", keywords: ["אחר", "אחרת"] },
      ],
      (r) => r.welfarePurposeType,
      (r, v) => ({ ...r, welfarePurposeType: v as "outside_home" | "daily" | "other" }),
    ),
    text("welfarePurposeOther", "ייעוד אחר", "מה הייעוד?", { skipIf: (r) => r.welfarePurposeType !== "other" }),
    surveyDate("תאריך המבדק"),
    safetyFindings({ documentation: false, cost: true, cover: true }),
    ...welfareApprovalSteps(),
    choice(
      "welfareDefectsStatus",
      "פערים",
      "התגלו פערים ביחס לדרישות הבטיחות?",
      [
        { value: "found", label: "התגלו פערים", keywords: ["כן", "התגלו", "יש", "יש פערים", "התגלו פערים"] },
        { value: "none", label: "לא התגלו פערים", keywords: ["לא", "אין", "לא התגלו", "אין פערים"] },
      ],
      (r) => r.welfareDefectsStatus,
      (r, v) => ({ ...r, welfareDefectsStatus: v as "none" | "found" }),
    ),
    text("welfareSignatoryName", "מורשה החתימה מטעם המסגרת", "מי מורשה החתימה מטעם המסגרת?"),
    choice(
      "welfareSummaryStatus",
      "סיכום",
      "לסיכום: אין מניעה להשתמש במתקן, או שאפשר להמשיך רק אחרי תיקון ליקויים?",
      [
        { value: "no_impediment", label: "אין מניעה לשימוש", keywords: ["אין מניעה", "אפשר להשתמש", "תקין", "אין"] },
        { value: "after_repair", label: "שימוש לאחר תיקון ליקויים", keywords: ["אחרי תיקון", "לאחר תיקון", "תיקון", "ליקויים", "לתקן"] },
      ],
      (r) => r.welfareSummaryStatus,
      (r, v) => ({ ...r, welfareSummaryStatus: v as "no_impediment" | "after_repair" }),
    ),
    text("welfareSummaryUsage", "ישמש כ", "למה ישמש המתקן?", { skipIf: (r) => r.welfareSummaryStatus !== "no_impediment" }),
    ...(["הראשון", "השני", "השלישי"] as const).map((ord, idx): ReportField => ({
      type: "field",
      id: `welfareRepair${idx}`,
      label: `ליקוי לתיקון ${"אבג"[idx]}`,
      prompt: idx === 0 ? "מה הליקוי הראשון שצריך לתקן?" : `אפשר לדלג. מה הליקוי ${ord}?`,
      input: { kind: "text", sentence: true },
      read: (r) => nonEmpty(r.welfareRepairList?.[idx]),
      write: (r, v) => setRepair(r, idx, String(v)),
      skipIf: afterRepair,
    })),
    choice(
      "welfareQualification",
      "הגדרת הכשירות",
      "מה הכשירות שלך: מהנדס בטיחות, ממונה על הבטיחות, או עורך מבדקים במוסדות חינוך?",
      [
        { value: "safety_engineer", label: "מהנדס בטיחות רשום", keywords: ["מהנדס", "מהנדס בטיחות"] },
        { value: "safety_officer", label: "ממונה על הבטיחות", keywords: ["ממונה", "ממונה בטיחות", "ממונה על הבטיחות"] },
        { value: "school_safety_inspector", label: "עורך מבדקי בטיחות", keywords: ["עורך", "מבדקים", "עורך מבדקים", "מוסדות חינוך"] },
      ],
      (r) => r.welfareQualification,
      (r, v) => ({ ...r, welfareQualification: v as SurveyReport["welfareQualification"] }),
    ),
  ];
}

function elementStability(): ScriptStep[] {
  return [
    text("placeName", "שם הסקר", "מה שם הסקר?"),
    text("clientName", "שם המזמין", "מי המזמין?"),
    text("address", "מיקום", "איפה המיקום?"),
    surveyDate("תאריך הבדיקה"),
    text("elementIntroText", "הקדמה", "אפשר לדלג. יש פסקת הקדמה?", { sentence: true }),
    ELEMENTS,
    text("elementNotes", "הערות", "אפשר לדלג. יש הערות לדוח?", { sentence: true }),
    choice(
      "elementStabilityStatus",
      "תוצאת הבדיקה",
      "תוצאת הבדיקה: המתקנים נמצאו יציבים, או לא יציבים?",
      [
        { value: "stable", label: "המתקנים נמצאו יציבים", keywords: ["יציבים", "יציב", "כן", "תקינים"] },
        { value: "unstable", label: "המתקנים נמצאו לא יציבים", keywords: ["לא יציבים", "לא יציב", "לא", "לא תקינים"] },
      ],
      (r) => r.elementStabilityStatus,
      (r, v) => ({ ...r, elementStabilityStatus: v as "stable" | "unstable" }),
    ),
    date("elementValidUntil", "תוקף הבדיקה", "עד מתי הבדיקה בתוקף? תאריך ושעה.", { withTime: true, future: true }),
    REPORT_MODE("דוח"),
  ];
}

function riskSurvey(): ScriptStep[] {
  return [
    text("placeName", "שם האירוע", "מה שם האירוע?"),
    text("clientName", "שם הלקוח / הרשות", "מי הלקוח או הרשות?"),
    text("address", "מיקום האירוע", "איפה האירוע?"),
    surveyDate("תאריך הסיור"),
    HAZARDS,
  ];
}

function requirementsOf(r: SurveyReport): { id: number; response: string }[] {
  return r.form8Requirements?.length
    ? r.form8Requirements
    : Array.from({ length: 14 }, (_, i) => ({ id: i + 1, response: "" }));
}

/** The editor's own rule: the count in row 4 rewrites rows 6 and 7. */
export function writeForm8Requirement(r: SurveyReport, id: number, response: string): SurveyReport {
  const requirements = requirementsOf(r);
  const rows = requirements.map((x) => (x.id === id ? { ...x, response } : x));
  if (id !== 4) return { ...r, form8Requirements: rows };
  const prev = viewingPositionsFromText(requirements.find((x) => x.id === 4)?.response ?? "");
  const next = viewingPositionsFromText(response);
  if (next === null || next === prev) return { ...r, form8Requirements: rows };
  return {
    ...r,
    form8Requirements: rows.map((x) => {
      const derived = derivedRowText(x.id, next);
      return derived === null ? x : { ...x, response: derived };
    }),
  };
}

function form8(): ScriptStep[] {
  return [
    text("form8LocalAuthority", "רשות רישוי עסקים", "לאיזו רשות רישוי עסקים?"),
    text("form8FileNumber", "מס' תיק / בקשה", "מה מספר התיק או הבקשה לרישיון עסק?"),
    text("form8BusinessName", "שם העסק", "מה שם העסק?"),
    date("form8EventDate", "תאריך האירוע", "אפשר לדלג. מתי האירוע, אם יש?", { future: true }),
    text("form8Attendance", "מספר משתתפים / תפוסה", "כמה משתתפים, או מה התפוסה?"),
    text("form8LicenseItemNumber", "מס' פריט רישוי", "מה מספר פריט הרישוי?"),
    text("form8BusinessAddress", "כתובת העסק", "מה כתובת העסק?"),
    text("form8BusinessOwnerName", "בעל/ת העסק", "מי בעל העסק?"),
    text("form8BusinessOwnerId", "ת.ז. / ח.פ", "מה תעודת הזהות או החברה של בעל העסק?"),
    surveyDate("תאריך הבדיקה"),
    yesno(
      "form8Approval",
      "מאשר/ת את חוות הדעת",
      "חוות הדעת מאשרת שהוראות הנגישות מתקיימות?",
      (r) => (r.form8Approval ?? "approved") === "approved",
      (r, v) => ({ ...r, form8Approval: v ? "approved" : "not_approved" }),
    ),
    yesno(
      "form8BuildingApproved",
      "הוראות הנגישות לבניין מתקיימות",
      "הוראות הנגישות לבניין מתקיימות בעסק?",
      (r) => r.form8BuildingApproved,
      (r, v) => ({ ...r, form8BuildingApproved: v }),
    ),
    yesno(
      "form8ServiceApproved",
      "הוראות הנגישות לשירות מתקיימות",
      "והוראות הנגישות לשירות מתקיימות?",
      (r) => r.form8ServiceApproved,
      (r, v) => ({ ...r, form8ServiceApproved: v }),
    ),
    date("form8InspectionDataDate", "יום הכרת הנתונים", "מה יום הכרת הנתונים?"),
    date("form8OpinionDate", "תאריך חוות הדעת", "מה תאריך חוות הדעת?"),
    {
      type: "gate",
      id: "form8PartD",
      label: "חלק ד'",
      prompt: "צריך למלא את חלק ד', ההתאמות בבניין קיים שאינן באחריות בעל העסק?",
      until: "form8OwnerDeclarationName",
      skipIf: (r) => requirementsOf(r).every((x) => x.response.trim()),
    },
    ...FORM8_REQUIREMENTS.map((def): ReportField => ({
      type: "field",
      id: `form8Requirement${def.id}`,
      label: `סעיף ${def.id}: ${def.label}`,
      prompt: `סעיף ${def.id}, ${def.label}. מה הדרישה עבור העסק?`,
      input: { kind: "text", sentence: true },
      read: (r) => nonEmpty(requirementsOf(r).find((x) => x.id === def.id)?.response),
      write: (r, v) => writeForm8Requirement(r, def.id, String(v)),
    })),
    {
      ...text("form8OwnerDeclarationName", "שם בעל העסק החתום", "מי חותם בשם העסק?"),
      read: (r) => nonEmpty(r.form8OwnerDeclarationName ?? r.form8BusinessOwnerName),
    },
    date("form8OwnerSignatureDate", "תאריך חתימת בעל העסק", "אפשר לדלג. מתי חתם בעל העסק?"),
  ];
}

function form8Event(): ScriptStep[] {
  return [
    text("form8LocalAuthority", "שם העיר", "באיזו עיר, כלומר איזו רשות רישוי?"),
    text("form8EventName", "שם האירוע", "מה שם האירוע?", { also: (v) => ({ placeName: v }) }),
    text("form8EventAddress", "כתובת האירוע", "מה כתובת האירוע?"),
    date("form8EventDate", "תאריך האירוע", "מתי האירוע?", { future: true }),
    text("form8Attendance", "כמות האנשים", "כמה אנשים צפויים?"),
    text("form8EventManagerName", "שם מנהל האירוע", "מי מנהל האירוע?"),
    text("form8EventPhone", "טלפון", "אפשר לדלג. מה הטלפון?"),
    text("form8EventCompanyId", "ח.פ", "אפשר לדלג. מה הח.פ?"),
    text("form8FileNumber", "מס' תיק / בקשה", "אפשר לדלג. מה מספר התיק או הבקשה לרישיון עסק?"),
    yesno(
      "form8Approval",
      "מאשר/ת את חוות הדעת",
      "חוות הדעת מאשרת שהוראות הנגישות מתקיימות?",
      (r) => (r.form8Approval ?? "approved") === "approved",
      (r, v) => ({ ...r, form8Approval: v ? "approved" : "not_approved" }),
    ),
    yesno(
      "form8BuildingApproved",
      "הוראות הנגישות לבניין",
      "הוראות הנגישות לבניין, למקום שאינו בניין, מתקיימות?",
      (r) => r.form8BuildingApproved,
      (r, v) => ({ ...r, form8BuildingApproved: v }),
    ),
    yesno(
      "form8ServiceApproved",
      "הוראות הנגישות לשירות",
      "והוראות הנגישות לשירות?",
      (r) => r.form8ServiceApproved,
      (r, v) => ({ ...r, form8ServiceApproved: v }),
    ),
    date("form8OpinionDate", "תאריך הביקור והחתימה", "מה תאריך הביקור והחתימה?"),
  ];
}

/** The steps for a report type, or null for a type the assistant does not run on. */
export function voiceScriptFor(type: SurveyType | undefined): ScriptStep[] | null {
  switch (type) {
    case "general_safety": return generalSafety();
    case "education_safety": return educationSafety();
    case "welfare_inspection": return welfareInspection();
    case "element_stability": return elementStability();
    case "risk_survey": return riskSurvey();
    case "accessibility_form_8": return form8();
    case "accessibility_form_8_event": return form8Event();
    default: return null; // the accessibility survey, and reports from before types
  }
}

export function supportsVoice(type: SurveyType | undefined): boolean {
  return voiceScriptFor(type) !== null;
}

/** How a stored value is said back. */
export function speakValue(input: FieldInput, value: string): string {
  return input.kind === "date" || input.kind === "datetime" ? speakableDate(value) : value;
}

/** An item with nothing in it yet — the empty finding a new report opens on. */
export function isBlankItem(it: ChecklistItem): boolean {
  const title = (it.title ?? "").trim();
  return (!title || title === DEFAULT_TITLE)
    && !it.photo && !(it.photos?.length)
    && !(it.fieldNotes ?? "").trim()
    && !(it.notes ?? "").trim()
    && !(it.suggestedCorrection ?? "").trim()
    && !it.referencePhoto && !(it.referencePhotos?.length);
}

export type ComplianceStatus = "compliant" | "non_compliant" | "not_applicable" | "pending";

// ── Survey types registry ──────────────────────────────────────────────────
export type SurveyType = "accessibility" | "education_safety" | "general_safety" | "welfare_inspection" | "element_stability" | "construction_ronit_farm" | "risk_survey" | "accessibility_form_8" | "accessibility_form_8_event" | "accessibility_form_8b" | "bus_stop_accessibility" | "safety_controller" | "playground_1498" | "police_annex_a";

export interface SurveyTypeConfig {
  id: SurveyType;
  label: string;       // Hebrew full name shown in dialogs
  shortLabel: string;  // Badge label on report cards
  pdfTitle: string;    // Cover page H1
  filePrefix: string;  // PDF filename prefix
  color: string;       // Accent hex for badges / cover
}

export const SURVEY_TYPES: SurveyTypeConfig[] = [
  {
    id: "accessibility",
    label: 'סקר נגישות מתו״ס ושירות',
    shortLabel: "נגישות",
    pdfTitle: 'סקר נגישות מתו״ס ושירות',
    filePrefix: "סקר-נגישות",
    color: "#2563eb",
  },
  {
    id: "education_safety",
    label: "סקר בטיחות מוסדות חינוך",
    shortLabel: "בטיחות חינוך",
    pdfTitle: "סקר בטיחות מוסדות חינוך",
    filePrefix: "סקר-בטיחות-חינוך",
    color: "#16a34a",
  },
  {
    id: "general_safety",
    label: "סקר בטיחות כללי",
    shortLabel: "בטיחות כללית",
    pdfTitle: "סקר בטיחות",
    filePrefix: "סקר-בטיחות",
    color: "#1e3a8a",
  },
  {
    id: "welfare_inspection",
    label: "דוח מבדק משרד הרווחה",
    shortLabel: "רווחה",
    pdfTitle: "נספח בדיקת עמידה בדרישות בטיחות",
    filePrefix: "דוח-מבדק",
    color: "#0891b2",
  },
  {
    id: "element_stability",
    label: "דוח בדיקת יציבות אלמנטים",
    shortLabel: "יציבות אלמנטים",
    pdfTitle: "דוח בדיקת יציבות אלמנטים",
    filePrefix: "דוח-יציבות-אלמנטים",
    color: "#0f766e",
  },
  {
    id: "construction_ronit_farm",
    // The venue's own form (owner, 14.12.2026): the safety consultant's
    // approval and the element stability report, in its wording.
    label: "קונסטרוקציה- חוות רונית",
    shortLabel: "קונסטרוקציה- חוות רונית",
    pdfTitle: "אישור בטיחות ויציבות אלמנטים – חוות רונית",
    filePrefix: "קונסטרוקציה-חוות-רונית",
    color: "#0e7490",
  },
  {
    id: "risk_survey",
    label: "סקר סיכונים",
    shortLabel: "סיכונים",
    pdfTitle: "סקר סיכונים",
    filePrefix: "סקר-סיכונים",
    color: "#c2410c",
  },
  {
    id: "accessibility_form_8",
    // Renamed at the owner's call (13.12.2026). Only the name on screen: the
    // id, the PDF title and the file name are what filed reports carry.
    label: "חוות דעת מורשה נגישות לאירוע המוני",
    shortLabel: "מורשה נגישות — אירוע המוני",
    pdfTitle: "חוות דעת מורשה נגישות",
    filePrefix: "טופס-8-חוות-דעת-נגישות",
    color: "#7c3aed",
  },
  {
    id: "accessibility_form_8_event",
    label: "טופס 8 - חוות דעת מאושרת לאירוע המוני",
    shortLabel: "טופס 8 — אירוע המוני",
    pdfTitle: "חוות דעת מורשה נגישות — אירוע המוני",
    filePrefix: "טופס-8-אירוע-המוני",
    color: "#9333ea",
  },
  {
    id: "accessibility_form_8b",
    // טופס 8ב as the רשות רישוי עסקים gives it (owner, 13.12.2026): the
    // business form, without the event rows accessibility_form_8 grew into.
    label: "טופס 8 ב - אישור נגישות לרישוי עסקים",
    shortLabel: "טופס 8ב — רישוי עסקים",
    pdfTitle: "חוות דעת מורשה נגישות – רישוי עסקים",
    filePrefix: "טופס-8ב-רישוי-עסקים",
    color: "#6d28d9",
  },
  {
    id: "bus_stop_accessibility",
    label: "סקר נגישות תחנות אוטובוס",
    shortLabel: "תחנות אוטובוס",
    pdfTitle: "סקר נגישות תחנות אוטובוס",
    filePrefix: "סקר-נגישות-תחנת-אוטובוס",
    color: "#a16207",
  },
  {
    id: "safety_controller",
    label: "בקר בטיחות",
    shortLabel: "בקר בטיחות",
    pdfTitle: "טופס מנחה לבקר",
    filePrefix: "בקר-בטיחות",
    color: "#b91c1c",
  },
  {
    id: "playground_1498",
    // The certified inspector's certificate for playground equipment (owner,
    // 14.12.2026). See lib/playground.
    label: "מתקן משחקים- ת״י 1498",
    shortLabel: "מתקן משחקים",
    pdfTitle: "תעודת בדיקה – מתקני משחקים ת״י 1498",
    filePrefix: "מתקן-משחקים-תי-1498",
    color: "#be185d",
  },
  {
    id: "police_annex_a",
    // The police's annex for a new business licence (owner, 20.12.2026).
    // See lib/police-annex.
    // Renamed at the owner's call (21.12.2026); the id stays.
    label: "נספח ב' משטרה",
    shortLabel: "נספח ב' משטרה",
    pdfTitle: "אישור בעל מקצוע / מורשה בטיחות - אישור סופי",
    filePrefix: "נספח-ב-משטרה",
    color: "#1d4ed8",
  },
];

// Returns the config for a type, defaulting to accessibility for old reports.
export function getSurveyType(id?: SurveyType): SurveyTypeConfig {
  return SURVEY_TYPES.find((t) => t.id === id) ?? SURVEY_TYPES[0];
}
// ──────────────────────────────────────────────────────────────────────────

export interface ChecklistItem {
  id: string;
  title: string;
  status: ComplianceStatus;
  notes: string;           // ממצא — מגיע מתבנית, read-only בדוח
  fieldNotes?: string;     // פירוט מצב קיים — נמלא בשטח, ייעודי לדוח
  estimatedCost: number; // ILS — unit price
  quantity?: number;     // units (default 1); total = estimatedCost × quantity
  includeInCost?: boolean;
  priority?: 0 | 1 | 2; // קדימות לתיקון (0=דחוף, 1=גבוה, 2=רגיל)
  /** Not a fault: a photograph and a line describing the place or the event
   *  itself. Printed in its own section, counted in no total, given no
   *  status. See lib/general-safety. */
  documentation?: boolean;
  // One item can carry several photos: the first lives in `photo` and the
  // rest in `photos`, so a report written before that still opens correctly.
  // Read and write them through ./item-photos, never directly.
  photo?: string; // dataURL — תמונת מצב קיים (הראשונה)
  photos?: string[]; // dataURL[] — שאר התמונות
  /** A note under each photo — what it shows, or what should be done —
   *  in the order of itemPhotos(item): the first for `photo`, then one per
   *  entry of `photos`. Read and write through ./item-photos. */
  photoNotes?: string[];
  /** Which photos print enlarged — the full width their place in the report
   *  allows, capped to fit a page. Same order as photoNotes. Read and write
   *  through ./item-photos. */
  photoLarge?: boolean[];
  referencePhoto?: string; // legacy single photo — read for backwards compat
  referencePhotos?: string[]; // multiple detail photos (preferred)
  referenceLabel?: string; // טקסט תיאור הפרט
  // Auto-recommendation fields
  suggestedCorrection?: string; // הצעת תיקון מת"י 1918
  matchedRequirementId?: string; // ID של הדרישה
  correctionApplied?: boolean; // האם המשתמש אישר את ההצעה
  // Standard reference (from accessibility_requirements) — shown in PDF
  standardPart?: string; // למשל 'ת"י 1918 חלק 4'
  clause?: string; // למשל '16.1'
  /** סקר נגישות תחנות אוטובוס: what the inspector checks for this row
   *  (title is the subject, notes the requirement). Set only on the rows a
   *  report starts with — see lib/bus-stop. */
  checkMethod?: string;
  /** סקר נגישות תחנות אוטובוס: which stop of the report the row belongs to
   *  — the id of one of report.busStopsMore. Unset on the first stop's rows,
   *  which is every row of a report written before a report could hold more
   *  than one stop. */
  busStopId?: string;
  /** בקר בטיחות: the form's נושא the row stands under (title is its תת
   *  נושא). See lib/safety-controller. */
  topic?: string;
  /** סקר נגישות מתו"ס ושירות: whether the finding was switched on for this
   *  report. Only `false` leaves it out of the printed report; unset — every
   *  finding written before the checkbox — is in. See lib/finding-selection. */
  included?: boolean;
}

export interface ChecklistTemplate {
  id: string;
  name: string;
  description?: string;
  surveyType?: SurveyType;
  items: (Omit<ChecklistItem, "id" | "status" | "notes" | "estimatedCost" | "photo"> & { notes?: string; defaultCost?: number; defaultPriority?: 0 | 1 | 2 })[];
  builtIn?: boolean;
}

export interface SurveyReport {
  id: string;
  createdAt: number;
  updatedAt: number;
  // Cover
  placeName: string;
  clientName: string;
  address: string;
  surveyDate: string; // YYYY-MM-DD
  coverPhoto?: string; // dataURL
  // Body
  items: ChecklistItem[];
  // Building type
  buildingType?: "existing_public" | "new_public" | "other";
  buildingTypeOther?: string;
  // Survey type — undefined means legacy report, treated as "accessibility"
  surveyType?: SurveyType;
  // Optional notes
  generalNotes?: string;
  // Education safety specific fields
  city?: string;
  institutionSymbol?: string;
  studentCount?: string;
  establishedYear?: string;
  institutionPhone?: string;
  principalName?: string;
  supervisorName?: string;
  institutionParticipants?: string;
  authorityParticipants?: string;
  // Digital signature
  signatureDataUrl?: string;
  signatureDate?: string;
  signatureConsultantName?: string;

  // Account that owns this report. Stamped from the row's device_id when a
  // report is loaded, so that an admin editing someone else's report saves it
  // back under the ORIGINAL author rather than taking it over. Undefined for a
  // freshly created report, which is always owned by whoever creates it.
  /** The report this one was copied from (שכפול), for the activity log. */
  duplicatedFrom?: string;
  ownerId?: string;
  // Opinion summary
  accessibilityComplianceStatus?: "yes" | "no" | "safe";
  // סקר נגישות בלבד: באילו הסמכות הדוח עוסק — מתו״ס, שירות או שתיהן.
  // ריק בדוחות ישנים, ומשמעותו "שתיהן" (ראה accessibility-scope.ts).
  accessibilityScope?: "both" | "matos" | "service";
  // Document mode
  reportMode?: "survey" | "approval";
  // Required approvals (general_safety only)
  requiredApprovals?: string[];
  // Predefined disclaimer clauses (general_safety only) — indices of selected
  // clauses. Superseded by safetyClauses below, and kept because reports
  // written before the list could be edited still print from it.
  selectedClauses?: number[];
  /** general_safety: the closing clauses as this report prints them. Every
   *  report started since 13.12.2026 carries its own copy from the moment it
   *  is created; an older one has none and prints the legacy wording. Only
   *  the owner changes it: see lib/clause-lock. */
  safetyClauses?: string[];
  /** general_safety: how long the approval holds — "YYYY-MM-DD" or
   *  "YYYY-MM-DDTHH:mm". An approval for one evening is as common as one
   *  for a year. */
  safetyValidUntil?: string;
  // Education-safety inspection table — selected row numbers (1..20) that appear in PDF
  eduInspectionRows?: number[];
  // Education-safety free-text notes (appears above the inspection table in PDF)
  eduNotes?: string;
  // Education-safety final approval status (appears above the inspection table in PDF)
  eduApprovalStatus?: "approve" | "reject";
  // ── Welfare inspection (משרד הרווחה) ─────────────────────────────────────
  welfareFrameworkPurpose?: string;   // "לשמש כ __"
  welfareFrameworkSymbol?: string;    // סמל מסגרת
  welfareInquiry?: string;            // שאלה פרטיה
  welfarePropertyOwner?: string;      // בעלות הנכס
  welfareManagerName?: string;        // פרטי המנהל
  welfareManagerPhone?: string;       // נייד המנהל
  welfarePurposeType?: "outside_home" | "daily" | "other";
  welfarePurposeOther?: string;
  welfareApprovals?: Array<{
    presented?: "yes" | "no" | "na";
    dateGiven?: string;
    validUntil?: string;
  }>;
  welfareDefectsStatus?: "none" | "found";
  welfareSummaryStatus?: "no_impediment" | "after_repair";
  welfareSummaryUsage?: string;
  welfareRepairList?: [string, string, string];
  welfareSignatoryName?: string;
  welfareInspectorFirstName?: string;
  welfareInspectorLastName?: string;
  welfareInspectorId?: string;
  welfareQualification?: "safety_engineer" | "safety_officer" | "school_safety_inspector";
  welfareRegistrationNum?: string;
  welfareInspectorPhone?: string;
  welfareInspectorEmail?: string;
  welfareInspectorYearsExperience?: string;
  // ── קונסטרוקציה- חוות רונית (construction_ronit_farm) — see lib/ronit-farm.
  // The inspector's name is elementInspectorName; the visit and inspection
  // date is surveyDate; שם המזמין and מיקום are clientName and address.
  ronitConsultantId?: string;       // ת"ז of the consultant, from their הגדרות
  ronitConsultantPhone?: string;    // סלולארי, from their הגדרות
  ronitPoliceTermsDate?: string;    // the day the police's terms were set
  ronitCapacity?: string;           // תפוסת קהל מותרת — printed in two places
  ronitTopicsOff?: number[];        // topics (0-based) that are NOT ticked; the two approvals follow their status instead
  ronitBusinessNumber?: string;     // מספר העסק in אישור תוכניות; usually left empty (prints the form's dash)
  // The two approvals: not relevant (the default), not received yet, or a number.
  ronitElectricianStatus?: "not_relevant" | "pending" | "number";
  ronitElectricianApproval?: string; // מס' אישור חשמלאי מוסמך / מהנדס חשמל
  ronitGasStatus?: "not_relevant" | "pending" | "number";
  ronitGasApproval?: string;        // מס' אישור טכנאי גז
  // The structures and additions inspected. Each may carry a description and
  // photographs; photoNotes and photoLarge ("הגדלה בדוח") run alongside
  // photos (the note and the flag at a place belong to the photo there).
  ronitElements?: { id: string; text: string; details?: string; photos?: string[]; photoNotes?: string[]; photoLarge?: boolean[] }[];
  ronitStageCapacity?: string;      // תפוסת קהל על הבמה
  ronitValidDates?: string;         // תוקף הבדיקה: the dates, as typed
  ronitValidUntilHour?: string;     // ...and the hour it runs to ("HH:mm")
  // ── Element stability inspection (דוח בדיקת יציבות אלמנטים) ───────────────
  elementInspectorName?: string;   // שם הבודק
  elementIntroText?: string;       // the whole opening, typed by hand — replaces the automatic sentence
  elementIntroDetail?: string;     // what was inspected: the end of the automatic opening (see composeElementIntro)
  elementNotes?: string;           // הערות (free text below the table)
  elementStabilityStatus?: "stable" | "unstable"; // המתקנים נמצאו יציבים/לא יציבים
  elementValidUntil?: string;      // date filled into the last default clause
  // How long the approval holds: ticked "24 שעות" / "שנה מעת הבדיקה", or a
  // date typed by hand. Unset on reports written before 13.12.2026, which
  // print as they always did (see resolveElementValidity).
  elementValidityMode?: "24h" | "year" | "date";
  // Editable list of fixed terms shown below the result (per-report override).
  // undefined ⇒ use ELEMENT_STABILITY_DEFAULT_TERMS.
  stabilityTerms?: string[];
  // ── Risk survey (סקר סיכונים) ──────────────────────────────────────────────
  // Findings themselves are the existing report.items — each uses only
  // photo (the hazard image) and fieldNotes (its short description).
  riskInspectorName?: string;        // שם עורך הדו"ח
  // The fencing note is shared with general_safety since the risk survey
  // stopped being offered. There it prints only when Enabled is true (off by
  // default); in a risk survey it prints unless Enabled is false.
  riskFencingNote?: string;          // הנחיה בנושא גידור — free text, editable
  riskFencingNoteEnabled?: boolean;  // allows hiding the note entirely
  /**
   * The disclaimers printed under the required approvals.
   *
   * Unset means the standard set; an edited list replaces it wholesale, and
   * an empty one prints nothing. Same shape as stabilityTerms, so the editor
   * that reorders and removes them is the one people already know.
   */
  riskDisclaimers?: string[];
  /** The report this one was duplicated from. Set by שכפול and read by the
   *  database, which lets a copy keep its original's clauses and nothing
   *  else: see supabase/clauses-lock. */
  copiedFromId?: string;
  // ── Form 8 — חוות דעת מורשה נגישות (טופס 8) ────────────────────────────────
  // חלק א' — פרטי העסק (report-specific; never taken from the sample DOCX)
  form8LocalAuthority?: string;      // אל: רשות רישוי עסקים __
  form8FileNumber?: string;          // מס' תיק/בקשה לרישיון עסק
  form8BusinessName?: string;        // שם העסק (עשוי לכלול גם שם/תיאור אירוע)
  form8EventDate?: string;           // תאריך האירוע — כשרלוונטי, בנפרד משם העסק
  // The mass-event form's חלק א' is a single row about the event rather than
  // the business details grid, so these three stand on their own.
  form8EventName?: string;           // אירוע
  form8EventAddress?: string;        // כתובת האירוע
  form8EventManagerName?: string;    // מנהל האירוע
  // The template's row has these two cells as well. Nothing is written in
  // them on the form we were given, so they stay optional — but a cell that
  // can never be filled would be worse than one left blank by choice.
  form8EventPhone?: string;          // טלפון
  form8EventCompanyId?: string;      // ח.פ
  form8Attendance?: string;          // מספר משתתפים / תפוסה
  // "האירוע כולל מושבים". Unset reads as true — what every report written
  // before the choice assumed. False leaves the adapted seats (row 6) out of
  // the rows calculated from the audience figure (lib/form8-derived).
  form8HasSeats?: boolean;
  form8LicenseItemNumber?: string;   // מס' פריט רישוי
  form8BusinessAddress?: string;     // כתובת העסק
  form8BusinessOwnerName?: string;   // בעל/ת העסק
  form8BusinessOwnerId?: string;     // ת.ז./ח.פ
  // חלק ג' — חוות הדעת (report-specific)
  // "בחוות דעת זו אני מאשר/ת / לא מאשר/ת כי מתקיימות…". Unset reads as
  // מאשר/ת, which is what every report written before the choice said.
  form8Approval?: "approved" | "not_approved";
  form8BuildingApproved?: boolean;   // הוראות נגישות לבניין קיים/חדש מתקיימות
  form8ServiceApproved?: boolean;    // הוראות נגישות לשירות מתקיימות
  form8InspectionDataDate?: string;  // יום הכרת הנתונים
  form8OpinionDate?: string;         // תאריך חוות הדעת (ליד חתימת המורשה)
  // חלק ד' — טבלת 14 הדרישות הקבועות; רק response משתנה בין דוחות
  form8Requirements?: { id: number; response: string }[];
  // אישור בעל העסק לעניין העברת הרשימה לחייב
  form8OwnerDeclarationName?: string; // ברירת מחדל מ-form8BusinessOwnerName, ניתן לעריכה
  form8OwnerSignature?: string;       // dataURL, אופציונלי
  form8OwnerSignatureDate?: string;
  // טופס 8ב (accessibility_form_8b) — חלק ד': התאמות נגישות לפי התקנות שאינן
  // באחריות בעל העסק. Free rows, written by the מורשה; none prints "אין הערות".
  form8bAdjustments?: { id: string; description: string; clause: string }[];
  // חלק ב' — פרטי מורשה נגישות: SNAPSHOT שהועתק מהגדרות היועץ (reportFormats.
  // accessibility_form_8) בעת יצירת הדוח — לעולם לא נקרא מחדש מההגדרות
  // החיות, כדי שדוחות ישנים לא ישתנו רטרואקטיבית אם היועץ יעדכן את פרטיו.
  form8ExpertName?: string;
  form8ExpertId?: string;
  form8ExpertRegistrationNumber?: string;   // מס' רישום בפנקס — מתו"ס
  form8ExpertRegistryName?: string;         // שם הפנקס — מתו"ס
  form8ExpertAddress?: string;
  form8ExpertPhone?: string;
  form8ExpertEmail?: string;
  form8ServiceExpertName?: string;
  form8ServiceExpertId?: string;
  form8ServiceRegistrationNumber?: string;  // מס' רישום בפנקס — שירות
  form8ServiceRegistryName?: string;        // שם הפנקס — שירות
  form8ExpertSignature?: string;            // dataURL, snapshot
  form8MatosSignature?: string;             // dataURL, snapshot — the מתו"ס stamp, when one is set
  // ── סקר נגישות תחנות אוטובוס — one or more stops. The rows checked are
  // report.items (see lib/bus-stop); address is the first stop's כתובת
  // התחנה, surveyDate the date signed beside the stamp, generalNotes the
  // closing remarks. ─────────────────────────────────────────────────────────
  busStopNumber?: string;                   // מס' התחנה — the first stop's
  busStopType?: "shelter" | "pole" | "other"; // סוג התחנה — the first stop's
  busStopTypeOther?: string;
  /** The stops after the first, in order. Their rows are report.items
   *  carrying their id in busStopId. */
  busStopsMore?: BusStopEntry[];
  busStopEscorts?: string;                  // שם המלווים — the whole tour's
  // פרטי מורשה הנגישות — copied from הגדרות, never typed: lib/report-identity.
  busStopExpertName?: string;
  busStopExpertId?: string;
  busStopExpertRegistration?: string;       // מס' רישום בפנקס הרשם — מתו"ס
  busStopExpertRegistry?: string;           // שם הפנקס
  busStopExpertAddress?: string;
  busStopExpertPhone?: string;
  busStopExpertEmail?: string;
  // ── בקר בטיחות — see lib/safety-controller. placeName is the site,
  // clientName the developer (היזם), surveyDate the date of the visit. ──
  safetyControllerInspector?: string;       // שם הבודק
  safetyControllerContractor?: string;      // שם הקבלן
  safetyControllerWorkManager?: string;     // שם מנהל העבודה
  safetyControllerProjectManager?: string;  // שם מנהל הפרויקט
  safetyControllerSafetyOfficer?: string;   // שם ממונה הבטיחות
  /** The signatures of the site's people, by role (see
   *  SAFETY_CONTROLLER_SIGNATORIES). The inspector's is signatureDataUrl. */
  safetyControllerSignatures?: Record<string, string>; // role → dataURL
  /** The logo printed at the top: copied from this type's settings when
   *  the report is created, changeable at the bottom of the editor. */
  safetyControllerLogo?: string;            // dataURL
  // ── מתקן משחקים- ת"י 1498 — see lib/playground. clientName is שם המזמין,
  // address is מענו, placeName is where the facilities are installed (and
  // the report's name), surveyDate the date of the inspection. ──
  playCertificateSerial?: string;           // the serial after the date in "תעודת בדיקה מס'"
  playInspectionKind?: string;              // unset: "בדיקת תחזוקה שנתית"
  playManufacturer?: string;                // מתוצרת
  playParts?: number[];                     // the parts of the standard tested (1..8); unset: 1, 7, 8
  /** Unset follows the defects table — see playCompliant. */
  playCompliance?: "compliant" | "non_compliant";
  playAgeGroups?: string[];                 // of PLAY_AGE_GROUPS
  playSurfaces?: string[];                  // of PLAY_SURFACES
  playSurfaceSupplier?: string;             // ספק כיסוי השטח
  /** True leaves out the note that the owner must keep the facility out of
   *  use until it is repaired (clause 7.2 of part 7). */
  playStopNoteOff?: boolean;
  /** The facilities: "מתקן מס' N" is a row's place in the list. Photographs
   *  as on ronitElements. */
  playFacilities?: { id: string; text: string; details?: string; photos?: string[]; photoNotes?: string[]; photoLarge?: boolean[] }[];
  /** The defects table. `text` is the defect, `facility` the number of the
   *  facility it was found on, `clause` the clause of the standard. */
  playDefects?: { id: string; text: string; facility?: string; clause?: string; severity?: "critical" | "severe" | "light"; details?: string; photos?: string[]; photoNotes?: string[]; photoLarge?: boolean[] }[];
  playInspectorName?: string;               // on older reports; no longer printed: lib/type-signer
  // ── נספח ב' משטרה — see lib/police-annex. address is the business's
  // כתובת, clientName שם בעל העסק, placeName the report's name in the list,
  // surveyDate תאריך הבדיקה. ──
  policeGush?: string;                      // גוש
  policeHelka?: string;                     // חלקה
  policeBusinessPhone?: string;             // טלפון בעסק
  policeOwnerId?: string;                   // מספר ת.זהות of the owner
  policeOwnerAddress?: string;              // כתובת פרטית
  policeOwnerHomePhone?: string;            // טלפון בבית
  policeOwnerMobile?: string;               // טלפון סלולארי
  policePlanNumber?: string;                // the plan's number in אישור תוכנית
  policeCapacity?: string;                  // תפוסת קהל מאושרת
  policeValidity?: string;                  // תוקף האישור, as typed
  policeValidityHour?: string;              // ...and the hour it runs to ("HH:mm")
  policeInspectionTime?: string;            // שעת הבדיקה ("HH:mm")
  /** True leaves out the second page (תיק שטח), the business owner's. */
  policeFieldFileOff?: boolean;
  policeConsultantName?: string;            // from הגדרות: lib/report-identity
  policeConsultantId?: string;              // from הגדרות: lib/report-identity
}

/** One stop of a bus-stop survey after the first — see lib/bus-stop. */
export interface BusStopEntry {
  id: string;
  number?: string;
  type?: "shelter" | "pole" | "other";
  typeOther?: string;
  address?: string;
}

export interface ReferencePhotoEntry {
  id: string;
  label: string;
  photo: string; // dataURL
}

// ── Per-survey-type report format ─────────────────────────────────────────
export interface SurveyReportFormat {
  surveyType: SurveyType;
  reportTitle?: string;
  fixedIntroduction?: string;
  surveyPurposeText?: string;
  professionalDeclarationText?: string;
  professionalName?: string;
  professionalRole?: string;
  licenseNumber?: string;
  certificationText?: string;
  signatureImage?: string; // dataURL — signature and/or stamp, combined into one image
  /** נגישות and טופס 8: the מתו"ס stamp, printed when the report covers מתו"ס.
   *  signatureImage is then the שירות stamp. */
  matosSignatureImage?: string; // dataURL
  companyLogo?: string; // dataURL — overrides global logo for this survey type
  closingText?: string;
  legalNotes?: string;
  checklistPageTitle?: string;
  opinionSectionTitle?: string;
  opinionQuestion?: string;
  correctionLabel?: string;
  // ── Element stability (דוח בדיקת יציבות אלמנטים) type-level defaults ──
  footerImage?: string;              // dataURL — overrides the text footer
  stabilityTermsDefault?: string[];  // default fixed terms for new reports
  resultStableText?: string;         // override "המתקנים נמצאו יציבים"
  resultUnstableText?: string;       // override "המתקנים נמצאו לא יציבים"
  showFooter?: boolean;              // default true
  showSignature?: boolean;           // default true
  // ── קונסטרוקציה- חוות רונית: what "פרטי יועץ בטיחות" adds to the person's
  // own details. Unset prints the form's defaults — see lib/ronit-farm.
  ronitProfession?: string;          // מקצוע; one of the form's five, or free text ("אחר")
  ronitRegistry?: string;            // רשום בפנקס: הנדסאים / מהנדסים ואדריכלים
  ronitRegistered?: boolean;         // כן / לא; default כן
  // ── נספח ב' משטרה: section ה' as each employee's form prints it. The
  // address and telephone fall back to the person's own. See lib/police-annex.
  policeProfession?: string;         // מהנדס / אדריכל / הנדסאי / ממונה בטיחות בעבודה
  policeTraining?: string;           // הכשרה רלבנטית
  policeEngineersRegistered?: "yes" | "no"; // רשום בפנקס המהנדסים והאדריכלים
  policeTechniciansRegistered?: "yes" | "no"; // רשום בפנקס ההנדסאים
  policeRegistration?: string;       // מס' רישום / רשוי
  policeAddress?: string;
  policePhone?: string;
  policeMobile?: string;
  // ── Welfare inspection (מבדק משרד הרווחה) — what is particular to this
  // ministry's form and to nothing else. The inspector's name, identity
  // number, telephone, e-mail and years of experience are not here: they
  // are the person's own, up in ConsultantSettings, where טופס 8 reads them
  // too. See lib/welfare-prefill. ────────────────────────────────────────
  welfareQualification?: "safety_engineer" | "safety_officer" | "school_safety_inspector";
  welfareRegistrationNum?: string;
  // ── מוס"ח, מתקן משחקים and רווחה: the details of whoever signs this type,
  // in place of the person's own (professionalName is the name). Empty is
  // the person's own. See lib/type-signer. ──
  signerCompanyName?: string;
  signerIdNumber?: string;
  signerPhone?: string;
  signerEmail?: string;
  signerAddress?: string;
  signerYearsExperience?: string;
  // ── סקר נגישות תחנות אוטובוס — what every stop's report shares. ──
  busStopRegulation?: string;        // the regulations line under the title
  /** The rows new reports start with; unset means the template's seven. */
  busStopRequirementsDefault?: { title: string; check: string; requirement: string }[];
}

export interface ConsultantSettings {
  companyName: string;
  consultantName: string;
  /**
   * The identity details that belong to the person, not to a report type.
   *
   * They used to live inside reportFormats.accessibility_form_8, one copy
   * per survey type, and in practice nobody ever filled them: across 24
   * filed טופס 8 reports the same details had been retyped every time, and
   * the retyping had produced three spellings of one address and three of
   * one registry name — on a statutory form. They are the person's, so they
   * are asked for once, here, and every report type that needs them reads
   * them from here.
   */
  idNumber?: string;                          // מספר ת"ז
  yearsExperience?: string;                   // שנות ותק
  /** מורשה נגישות מתו"ס — the registrar's register. */
  accessibilityMatosRegistration?: string;    // מס' רישום בפנקס הרשם
  accessibilityMatosRegistry?: string;        // שם הפנקס
  /** מורשה נגישות שירות — the same, for the other registration. */
  accessibilityServiceRegistration?: string;
  accessibilityServiceRegistry?: string;
  /** What the app calls this person on screen. Falls back to consultantName;
   *  never an e-mail address — see lib/display-name. */
  license: string; // מספר רישוי שירות (מורשה נגישות)
  phone: string;
  email: string;
  address: string;
  logo?: string; // dataURL
  referencePhotos?: ReferencePhotoEntry[]; // personal photo library
  reportFormats?: Partial<Record<SurveyType, SurveyReportFormat>>;
}

export const DEFAULT_SETTINGS: ConsultantSettings = {
  companyName: 'יועצי נגישות מתו"ס',
  consultantName: "",
  license: "",
  phone: "",
  email: "",
  address: "",
};

export const DEFAULT_CHECKLIST: Omit<ChecklistItem, "id" | "status" | "notes" | "estimatedCost" | "photo">[] = [
  { title: "שילוט הכוונה לכניסה הנגישה" },
  { title: "כניסה נגישה ראשית" },
  { title: "כניסת חיית שירות" },
  { title: "דלפק קבלה / שירות בגובה נגיש" },
  { title: "דרכי תנועה פנימיות (רוחב מינימלי)" },
  { title: "מעלית נגישה" },
  { title: "שירותי נכים תקניים" },
  { title: "מקומות חניה לנכים" },
  { title: "לחצן מצוקה בשירותים ובמעליות" },
  { title: "מלתחה נגישה" },
  { title: "מקלט / מרחב מוגן נגיש" },
  { title: "לולאת השראה לכבדי שמיעה" },
  { title: "שילוט מידע ושילוט בטיחות" },
  { title: "תקני ישיבה / מקומות מותאמים בקהל" },
  { title: "תאורה והדגשת מכשולים" },
  { title: "אזהרות לעיוורים (פסי אזהרה / אריחי הכוונה)" },
  { title: "מדרגות ומאחזי יד" },
  { title: "רמפות וכבשים" },
];

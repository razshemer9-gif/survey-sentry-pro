/**
 * The projects module (SHEMER Bridge, stage 4): everything the app says to
 * the `projects` schema.
 *
 * The database is the judge of every permission. Nothing here writes a table
 * directly: each change goes through one of the schema's functions, which
 * checks who is asking, and every read is filtered by row level security.
 * Every write carries an id made on the phone, so a tap repeated after a bad
 * connection changes nothing twice.
 *
 * Files never travel through here: only their name, size and sha256
 * (storage_mode = local_only). The bytes reach the office by hand.
 */
import { supabase } from "@/lib/supabase";
import type { Intake, IntakeSpec } from "./intake";

export type ProjectStatus =
  | "draft" | "submitted" | "ready_for_work" | "in_work" | "waiting_answers"
  | "in_review" | "corrections" | "final_requested" | "awaiting_signoff"
  | "approved" | "delivered" | "closed" | "on_hold" | "cancelled";

export interface Project {
  id: string;
  code: string;
  type_code: string;
  title: string;
  site_address: string | null;
  event_date: string | null;
  expected_attendance: number | null;
  notes: string | null;
  /** The essential details of the type (mass event: the company intake form). */
  details: EventDetails;
  status: ProjectStatus;
  status_before_hold: string | null;
  current_round: number;
  row_version: number;
  /** The final version the owner approved, while that approval is in force (null after reopening). */
  approved_build_id?: string | null;
  approval_id?: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export type YesNo = "yes" | "no";
export type Placement = "marked" | "you_place" | "none";

/** "unknown" is an explicit "לא ידוע"; an absent key is "not entered yet". Neither is "no". */
export type Unknown = "unknown";
export type Maybe<T> = T | Unknown;
export type YesNoUnknown = YesNo | Unknown;

export type FacilityType =
  | "stage" | "layer" | "podium" | "led" | "tribune" | "booths" | "food" | "game_booths" | "rides" | "luna"
  | "inflatables" | "exhibit" | "sound" | "artists" | "other";

/** An engineering element or facility, with a fixed id (ST-1, LED-2…) shared by the plan and the binder. */
export interface EventElement {
  id: string;
  type: FacilityType;
  qty?: Maybe<number>;
  length?: Maybe<number>;
  width?: Maybe<number>;
  height?: Maybe<number>;
  notes?: string;
  /** Stage only: flights of stairs. */
  stairs?: Maybe<number>;
  /** Tribune: seats, and a foreign standard. */
  seats?: Maybe<number>;
  foreign?: YesNoUnknown;
  /** Food stalls: gas or open fire. */
  gas?: YesNoUnknown;
  /** Exhibits, "other": what it is. */
  desc?: string;
  /** Kept empty until the static-calculation tool is connected (owner, 7.12.2026). */
  static_calc_ref?: null;
}

/**
 * Lines of the company intake form (אירועים המוניים/_SYSTEM/references/intake-form.md).
 * form = 2 is the event opening form of 7.12.2026 (products, officials, elements); a project
 * without it is a legacy project and keeps the old fields and checks.
 */
export interface EventDetails {
  /** 2 = the event form; "storage" = the storage-system form (storageForm.ts); "business" = the business-licence form (businessForm.ts). */
  form?: 2 | "storage" | "business";
  products?: { plan?: boolean; binder?: boolean };
  date_mode?: "date" | "single" | "range" | "multi" | "multi_year";
  date_to?: string;
  dates?: string[];
  hours?: { from?: Maybe<string>; to?: Maybe<string> } | Unknown;
  day_night?: Maybe<"day" | "night" | "both">;
  gate_open?: Maybe<string>;
  audience_profile?: ("families" | "youth" | "adults" | "mixed")[] | Unknown;
  entry?: Maybe<"free" | "tickets" | "registration">;
  onsite_sales?: YesNoUnknown;
  shows_per_day?: Maybe<number>;
  licensing?: string[] | Unknown;
  licensing_other?: string;
  standards?: string[] | Unknown;
  /** The owner alone: the licensing items and standards were checked for this event. */
  licensing_confirmed?: "yes";
  facilities?: (FacilityType | "none")[] | Unknown;
  elements?: EventElement[];
  activities?: ("fireworks" | "laser" | "open_fire" | "smoke" | "drones" | "none")[] | Unknown;
  bar?: YesNoUnknown;
  entrances?: Maybe<number>;
  exits?: Maybe<number>;
  seats?: YesNoUnknown;
  seats_count?: Maybe<number>;
  seat_type?: Maybe<"chairs" | "benches" | "picnic">;
  generators?: Maybe<number>;
  generators_marked?: ("yes" | "no")[];
  surroundings?: ("water" | "hazmat" | "emergency_station" | "heritage" | "none")[] | Unknown;
  /** The owner alone, when the two exit formulas differ in compliance. */
  exits_formula?: "A" | "B";
  // Binder fields (owner, 7.12.2026): asked only where they apply; none blocks sending.
  /** The venue in one sentence, as the binder's letter says it (binder). */
  venue_desc?: string;
  /** Programme / artists (binder; 7.7ה 3). */
  program?: string;
  /** Number of bars, when there is a bar. */
  bars?: Maybe<number>;
  /** Cash takings of ₪50,000 or more (binder; chapter 43), when something is sold on site. */
  cash_50k?: YesNoUnknown;
  /** Toilets planned (binder). */
  toilets?: { count?: Maybe<number>; accessible?: Maybe<number> } | Unknown;
  /** How the audience arrives (binder). */
  transport?: ("parking" | "public" | "shuttles" | "none")[] | Unknown;
  /** The site's perimeter fence. */
  fence?: Maybe<"fixed" | "temporary" | "both" | "none">;
  /** Seats fixed to the ground or movable, when there are seats. */
  seat_fixed?: Maybe<"fixed" | "movable" | "both">;
  /** What the worker saw on site: the risk survey rests on it and never invents a finding (binder). */
  site_visit?: { visited?: "yes" | "no"; date?: string; notes?: string };
  stage?: YesNo;
  stage_details?: string;
  pa?: YesNo;
  emergency_lighting?: YesNo | Maybe<"needed" | "not_needed">;
  /** Capacity per use, when there are several (e.g. events / sport). */
  uses?: string;
  /** Written drawing instructions. */
  instructions_text?: string;
  place_hapak?: Placement;
  place_aran?: Placement;
  place_ev_staging?: Placement;
  place_info_point?: Placement;
  place_crowd_buffer?: Placement;
  // Storage-system form (owner, 9.12.2026): a project of type "storage" only.
  gush?: string;
  helka?: string;
  migrash?: string;
  client_name?: string;
  /** ח.פ / ע.מ of the client, digits. */
  client_number?: string;
  client_address?: string;
  units?: Maybe<number>;
  kwh_per_unit?: Maybe<number>;
  /** Maker and model of the system. */
  maker?: string;
  location?: Maybe<"outdoor_near" | "outdoor_far" | "roof" | "indoor">;
  /** The 3" hydrant: marked in the drawing instructions, or the office finds one. */
  hydrant?: Maybe<"marked" | "you_place">;
  // Business-licence form (owner, 15.12.2026): the company template's sheet "ריכוז נתוני תוכניות לרשיון עסק".
  // A project of type "business_license" only (+ gush, helka, client_number above).
  licence_file_no?: string;   // מס' תיק רישוי
  info_no?: string;           // מספר מידע
  building_file_no?: string;  // מס' תיק בניין
  mall_name?: string;         // שם מרכז מסחרי
  shop_no?: string;           // מס' חנות
  neighborhood?: string;      // שכונה
  floor_in_building?: string; // קומה (e.g. "קרקע וא'")
  business_phone?: string;    // טלפון בעסק
  business_kind?: string;     // מהות העסק
  building_floors?: Maybe<number>; // מס' קומות בבניין
  area_m2?: Maybe<number>;    // שטח מבוקש לרשיון
  occupancy?: Maybe<number>;  // סה"כ תפוסת קהל
  employees?: Maybe<number>;  // מס' עובדים
  owner_name?: string;        // שם בעל העסק
  owner_address?: string;     // כתובת פרטית
  owner_phone?: string;       // טלפון
  /** טבלת שטחים: one row per floor and use. */
  areas?: { floor?: string; use?: string; area?: number; vent?: "natural" | "mechanical" | "unknown" }[];
}

export type FileRole =
  | "base" | "marking" | "site_photo" | "aerial" | "reference" | "voice" | "other"
  | "markup_json" | "markup_png" | "correction_attachment"
  | "review_pdf" | "final_pdf" | "final_dwg" | "final_dwf" | "final_zip"
  | "answer_attachment" | "previous_plan"
  | "binder_review_pdf" | "final_binder_pdf" | "final_binder_docx" | "authority_doc" | "exhibit";

export interface ProjectFile {
  id: string;
  project_id: string;
  round_no: number | null;
  role: FileRole;
  parent_file_id: string | null;
  markup_version: number | null;
  original_name: string;
  mime_type: string | null;
  size_bytes: number;
  sha256: string;
  transfer_state: "declared" | "in_transit" | "received_verified" | "failed" | "cancelled";
  uploaded_by: string;
  /** Where the bytes wait in the cloud (transit) or stay for viewing (a product); null when only on a device. */
  storage_path?: string | null;
  note: string | null;
  created_at: string;
}

export type MessageKind = "question" | "answer" | "correction" | "note" | "lesson" | "finding";
export type AnswerType =
  | "text" | "number_unit" | "choice" | "yes_no" | "photo" | "mark" | "unknown" | "delegate" | "skip";

export interface ProjectMessage {
  id: string;
  project_id: string;
  round_no: number | null;
  kind: MessageKind;
  audience: "worker" | "owner";
  parent_id: string | null;
  ref_code: string | null;
  body: string;
  blocking: boolean;
  answer_type: AnswerType | null;
  payload: Record<string, unknown> | null;
  status: "open" | "answered" | "done" | "not_done" | "withdrawn" | "accepted" | "rejected";
  author: string;
  created_at: string;
}

export interface Build {
  id: string;
  project_id: string;
  round_no: number | null;
  kind: "review" | "final";
  /** plan, binder, or package (both, in sync). */
  product?: "plan" | "binder" | "package";
  build_no: number;
  revision: number | null;
  review_file_id: string | null;
  finish_ok: boolean | null;
  delivery_ok: boolean | null;
  created_at: string;
}

/** One of the four files of a final version, as registered (owner and the PC only). */
export interface BuildFile {
  build_id: string;
  role: "final_pdf" | "final_dwg" | "final_dwf" | "final_zip" | "final_binder_pdf" | "final_binder_docx";
  file_id: string;
  sha256: string;
  size_bytes: number;
}

/** The owner's approval of one final version and its exact files (append-only history). */
export interface Approval {
  id: string;
  project_id: string;
  build_id: string;
  build_no: number;
  files: { role: string; file_id: string; name: string; sha256: string; size_bytes: number }[];
  approved_by: string;
  approved_at: string;
  note: string | null;
}

export interface ProjectEvent {
  id: number;
  project_id: string | null;
  actor: string | null;
  event_type: string;
  from_status: string | null;
  to_status: string | null;
  detail: Record<string, unknown> | null;
  at: string;
}

export interface Permissions {
  user_id: string;
  can_create_projects: boolean;
  is_station: boolean;
  active: boolean;
}

export interface Person {
  user_id: string;
  full_name: string | null;
  email: string | null;
  role: string | null;
}

/** The mass event is the first type the app opens (stage 4). */
export const MASS_EVENT = "mass_event";
export const STORAGE = "storage";
export const BUSINESS = "business_license";

const db = () => supabase.schema("projects");

/** One Hebrew sentence for anything the database refused. */
export class ProjectsError extends Error {
  constructor(message: string, public readonly raw?: string, public readonly conflict = false) {
    super(message);
  }
}

const FILE_IN_CLOUD = "קובץ של הפרויקט עוד בדרך למשרד, לכן הפרויקט לא נמחק. נסו שוב אחרי שמחשב המשרד יקלוט אותו.";

const KNOWN: [RegExp, string][] = [
  [/files are still in the cloud/, FILE_IN_CLOUD],
  [/a project with versions is kept/, "לפרויקט הזה כבר הוכנה גרסה, ולכן אפשר רק לבטל אותו."],
  [/only a draft or a cancelled project can be deleted/, "אפשר למחוק רק טיוטה או פרויקט שבוטל."],
  [/essentials missing/, "חסרים פרטי חובה. השלימו אותם ונסו שוב."],
  [/remove the drawing instructions on this plan first/, "על התוכנית הזו יש הוראות שרטוט. הסירו אותן קודם."],
  [/the office already has this file/, "הקובץ כבר התקבל במשרד. כדי להסיר אותו, פנו למשרד."],
  [/only who added the file/, "רק מי שצירף את הקובץ יכול להסיר אותו."],
  [/files can be removed only while/, "אפשר להסיר קבצים רק כשהפרויקט פתוח לעדכון."],
  [/only the owner decides not to draw/, "\"לא לשרטט\" הוא החלטה של מנהל המערכת. בחרו \"המשרד ימקם\"."],
  [/drawing station only/, "רק מחשב המשרד מאשר קבלת קובץ."],
  [/linked file is not a base plan of this project/, "אפשר לקשר רק לתוכנית בסיס של הפרויקט הזה."],
  [/no permission to open projects/, "אין לך הרשאה לפתוח פרויקט. אפשר לבקש מהמשרד."],
  [/conflict, the project changed/, "הפרויקט השתנה בינתיים. רעננו ונסו שוב."],
  [/blocking questions are still open/, "יש עדיין שאלות פתוחות שצריך לענות עליהן."],
  [/files can be added only while/, "אפשר להוסיף קבצים רק כשהפרויקט פתוח לעדכון."],
  [/cannot move/, "הפעולה הזו לא אפשרית במצב הנוכחי."],
  [/internal words/, "הניסוח כולל מילים פנימיות. נסחו מחדש."],
  [/final approval is blocked/, "אי אפשר לאשר עדיין: יש חסמים (ברשימה)."],
  [/only the owner confirms the licensing/, "רק מנהל המערכת מאשר את פריטי הרישוי והתקנים."],
  [/only the owner decides the exits formula/, "רק מנהל המערכת מכריע בנוסחת היציאות."],
  [/sets an ID number/, "ת\"ז או ח\"פ: רק מנהל המערכת או מי שפתח את הפרויקט."],
  [/an ID number is 5 to 9 digits/, "ת\"ז או ח\"פ: 5 עד 9 ספרות."],
  [/parties_one_per_role|duplicate key/, "בעל התפקיד הזה כבר קיים בפרויקט."],
  [/choose a plan, a binder or both/, "צריך לבחור תוכנית, אוגדן או שניהם."],
  [/details too large/, "הטופס גדול מדי. קצרו את ההערות."],
  [/does not offer|bad element|bad value in element|stands alone/, "אחד השדות לא תקין. בדקו ונסו שוב."],
  [/not found/, "הפרויקט לא נמצא או שאין גישה אליו."],
  [/owner only|only the owner/, "רק מנהל המערכת יכול לבצע את הפעולה."],
  [/no permission/, "אין הרשאה לפעולה הזו."],
];

function fail(error: { message?: string; code?: string } | null): never {
  const raw = error?.message ?? "";
  const hit = KNOWN.find(([re]) => re.test(raw));
  throw new ProjectsError(hit ? hit[1] : "הפעולה לא הצליחה. בדקו את החיבור ונסו שוב.", raw, error?.code === "40001");
}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await db().rpc(fn, args);
  if (error) fail(error);
  return data as T;
}

// ── Reads (row level security decides what comes back) ──

export async function listProjects(): Promise<Project[]> {
  const { data, error } = await db().from("projects").select("*").order("updated_at", { ascending: false });
  if (error) fail(error);
  return (data ?? []) as Project[];
}

export async function getProject(id: string): Promise<Project | null> {
  const { data, error } = await db().from("projects").select("*").eq("id", id).maybeSingle();
  if (error) fail(error);
  return (data ?? null) as Project | null;
}

export async function listFiles(projectId: string): Promise<ProjectFile[]> {
  const { data, error } = await db().from("files")
    .select("id,project_id,round_no,role,parent_file_id,markup_version,original_name,mime_type,size_bytes,sha256,transfer_state,storage_path,uploaded_by,note,created_at")
    .eq("project_id", projectId).neq("transfer_state", "cancelled").order("created_at");
  if (error) fail(error);
  return (data ?? []) as ProjectFile[];
}

export async function listMessages(projectId: string): Promise<ProjectMessage[]> {
  const { data, error } = await db().from("messages").select("*").eq("project_id", projectId).order("created_at");
  if (error) fail(error);
  return (data ?? []) as ProjectMessage[];
}

/** Owner and the PC only; a worker gets an empty list. */
export async function listBuilds(projectId: string): Promise<Build[]> {
  const { data, error } = await db().from("builds")
    .select("id,project_id,round_no,kind,product,build_no,revision,review_file_id,finish_ok,delivery_ok,created_at")
    .eq("project_id", projectId).order("created_at");
  if (error) fail(error);
  return (data ?? []) as Build[];
}

/** A version that the office PC sent by mail to the managers' "מייל לתוצרים" (owner, 12.12.2026). */
export interface BuildMail {
  build_id: string;
  status: "review" | "approved_final";
  subject: string;
  sent_at: string;
}

/** Owner and the PC only: the mails sent for this project's versions. */
export async function listBuildMails(projectId: string): Promise<BuildMail[]> {
  const { data, error } = await db().from("build_mails").select("build_id,status,subject,sent_at")
    .eq("project_id", projectId).order("sent_at");
  if (error) fail(error);
  return (data ?? []) as BuildMail[];
}

/** The owner's own "מייל לתוצרים" (null = not set). */
export async function myProductMail(): Promise<string | null> {
  return rpc<string | null>("my_product_mail", {});
}
/** Sets (or clears, with an empty value) the owner's own "מייל לתוצרים"; returns what was saved. */
export async function setMyProductMail(email: string): Promise<string | null> {
  return rpc<string | null>("set_my_product_mail", { p_email: email });
}

/** Owner only: every "מייל לתוצרים" (a worker gets only the approved finals of his own projects, owner 14.12.2026). */
export async function productMailList(): Promise<{ user_id: string; email: string }[]> {
  return (await rpc<{ user_id: string; email: string }[]>("product_mail_list", {})) ?? [];
}
/** Owner only: sets (or clears, with an empty value) one person's "מייל לתוצרים". */
export async function setProductMail(userId: string, email: string): Promise<string | null> {
  return rpc<string | null>("set_product_mail", { p_user: userId, p_email: email });
}

/** Owner and the PC only: the files of the final versions. */
export async function listBuildFiles(buildIds: string[]): Promise<BuildFile[]> {
  if (!buildIds.length) return [];
  const { data, error } = await db().from("build_files").select("build_id,role,file_id,sha256,size_bytes").in("build_id", buildIds);
  if (error) fail(error);
  return (data ?? []) as BuildFile[];
}

/** Owner and the PC only: every approval ever given, newest first (the history is never changed). */
export async function listApprovals(projectId: string): Promise<Approval[]> {
  const { data, error } = await db().from("approvals").select("*").eq("project_id", projectId)
    .order("approved_at", { ascending: false });
  if (error) fail(error);
  return (data ?? []) as Approval[];
}

/** The owner approves ONE final version, the latest, with its exact four files. The only way to "approved". */
export async function approveFinal(p: Project, buildId: string, note?: string): Promise<Project> {
  return rpc<Project>("approve_final", {
    p_project: p.id, p_build: buildId, p_expected_version: p.row_version, p_note: note ?? null,
  });
}

/** Owner only. */
export async function listEvents(projectId: string): Promise<ProjectEvent[]> {
  const { data, error } = await db().from("events").select("*").eq("project_id", projectId)
    .order("at", { ascending: false }).limit(100);
  if (error) fail(error);
  return (data ?? []) as ProjectEvent[];
}

export async function workerLabel(projectId: string): Promise<string | null> {
  return rpc<string | null>("worker_label", { p_project: projectId });
}

/** What I may do here: open projects, and whether I am the owner. */
/**
 * The caller's own access (stage 6.0): whether the module is open to him at all (projects.module_allows, decided
 * in the database by the owner's rollout setting), whether he is the owner, and whether he may open projects.
 */
export type Access = { allowed: boolean; isOwner: boolean; canCreate: boolean; mode: RolloutMode | null };
export type RolloutMode = "off" | "owner_only" | "selected" | "open";

export async function myAccess(userId: string): Promise<Access> {
  const a = await rpc<{ allowed: boolean; is_owner: boolean; mode: RolloutMode | null }>("my_module_access", {});
  const allowed = !!a?.allowed;
  const isOwner = allowed && !!a?.is_owner;
  if (!allowed) return { allowed: false, isOwner: false, canCreate: false, mode: a?.mode ?? null };
  if (isOwner) return { allowed, isOwner, canCreate: true, mode: a?.mode ?? null };
  const { data, error } = await db().from("user_permissions")
    .select("can_create_projects,active").eq("user_id", userId).maybeSingle();
  if (error) fail(error);
  const row = data as { can_create_projects: boolean; active: boolean } | null;
  return { allowed, isOwner: false, canCreate: !!row && row.can_create_projects && row.active, mode: null };
}

/** Owner only: the rollout mode and the users the module is open to (no code change needed to open it to one more). */
export async function rolloutStatus(): Promise<{ mode: RolloutMode; users: { user_id: string; added_at: string; note: string | null }[] }> {
  return rpc("rollout_status", {});
}
export async function setRollout(mode: Exclude<RolloutMode, "off">): Promise<void> {
  await rpc<string>("set_rollout", { p_mode: mode });
}
export async function setRolloutUser(userId: string, allowed: boolean): Promise<void> {
  await rpc<boolean>("set_rollout_user", { p_user: userId, p_allowed: allowed, p_note: null });
}

export async function storageMode(): Promise<string> {
  const cfg = await rpc<{ storage_mode: string }>("client_config", {});
  return cfg?.storage_mode ?? "local_only";
}

/** Owner only: everyone, their app role and their projects permissions. */
export async function listPeople(): Promise<{ people: Person[]; perms: Permissions[] }> {
  const [p, q] = await Promise.all([
    supabase.from("profiles").select("user_id,full_name,email,role").order("full_name"),
    db().from("user_permissions").select("user_id,can_create_projects,is_station,active"),
  ]);
  if (p.error) fail(p.error);
  if (q.error) fail(q.error);
  return { people: (p.data ?? []) as Person[], perms: (q.data ?? []) as Permissions[] };
}

// ── Writes (through the schema's functions only) ──

export interface ProjectDetails {
  title: string;
  site_address: string | null;
  event_date: string | null;
  expected_attendance: number | null;
  notes: string | null;
}

export async function createProject(requestId: string, type: string, d: ProjectDetails): Promise<Project> {
  return rpc<Project>("create_project", {
    p_client_request_id: requestId, p_type: type, p_title: d.title,
    p_site_address: d.site_address, p_event_date: d.event_date,
    p_expected_attendance: d.expected_attendance, p_notes: d.notes,
  });
}

export async function updateDetails(p: Project, d: ProjectDetails): Promise<Project> {
  return rpc<Project>("update_details", {
    p_project: p.id, p_expected_version: p.row_version, p_title: d.title,
    p_site_address: d.site_address, p_event_date: d.event_date,
    p_expected_attendance: d.expected_attendance, p_notes: d.notes,
  });
}

export async function setDetails(p: Project, details: EventDetails): Promise<Project> {
  return rpc<Project>("set_details", { p_project: p.id, p_expected_version: p.row_version, p_details: details });
}

/** Remove a file added by mistake (kept in the log; the same file may be added again). */
export async function cancelFile(fileId: string): Promise<void> {
  await rpc<null>("cancel_file", { p_file: fileId });
}

/** Owner only, for good: a draft or a cancelled project with no version (the database checks it). Its files in the
 *  cloud go first; while one is left the database refuses, so a failure leaves the project in place. */
export async function deleteProject(p: Pick<Project, "id" | "code">): Promise<void> {
  const { data, error } = await db().from("files").select("id")
    .eq("project_id", p.id).not("storage_path", "is", null).is("transit_deleted_at", null);
  if (error) fail(error);
  for (const f of (data ?? []) as { id: string }[]) {
    const r = await supabase.functions.invoke("files-r2", { body: { action: "delete", file_id: f.id, reason: "removed_by_owner" } });
    if (r.error || r.data?.error) throw new ProjectsError(FILE_IN_CLOUD);
  }
  await rpc<null>("delete_project", { p_project: p.id, p_code: p.code });
}

/** What is still missing before the project may go for review or drawing (empty = nothing). */
export async function missingEssentials(projectId: string): Promise<string[]> {
  return (await rpc<string[] | null>("missing_essentials", { p_project: projectId })) ?? [];
}

export async function setStatus(p: Project, to: ProjectStatus, note?: string): Promise<Project> {
  return rpc<Project>("set_status", {
    p_project: p.id, p_to: to, p_expected_version: p.row_version, p_note: note ?? null,
  });
}

export interface RegisterResult {
  file_id: string;
  duplicate: boolean;
  repeat: boolean;
  transfer_state: string;
}

export async function registerFile(args: {
  projectId: string; clientFileId: string; role: FileRole; name: string; mime: string | null;
  size: number; sha256: string; parentFileId?: string | null; markupVersion?: number | null; note?: string | null;
}): Promise<RegisterResult> {
  return rpc<RegisterResult>("register_file", {
    p_project: args.projectId, p_client_file_id: args.clientFileId, p_role: args.role,
    p_original_name: args.name, p_mime_type: args.mime, p_size_bytes: args.size, p_sha256: args.sha256,
    p_parent_file_id: args.parentFileId ?? null, p_markup_version: args.markupVersion ?? null,
    p_note: args.note ?? null,
  });
}

export async function postMessage(args: {
  projectId: string; clientMsgId: string; kind: MessageKind; audience: "worker" | "owner"; body: string;
  parent?: string | null; refCode?: string | null; blocking?: boolean; answerType?: AnswerType | null;
  payload?: Record<string, unknown> | null;
}): Promise<string> {
  return rpc<string>("post_message", {
    p_project: args.projectId, p_client_msg_id: args.clientMsgId, p_kind: args.kind,
    p_audience: args.audience, p_body: args.body, p_parent: args.parent ?? null,
    p_ref_code: args.refCode ?? null, p_blocking: args.blocking ?? false,
    p_answer_type: args.answerType ?? null, p_payload: args.payload ?? null,
  });
}

/**
 * The chat: what a typed message holds for the form. The answer is a suggestion; intake.ts checks
 * every value before anything is written. Throws when the service cannot answer, and the caller
 * keeps the message as a plain note either way.
 */
export async function understand(form: IntakeSpec, text: string): Promise<Intake> {
  const { data, error } = await supabase.functions.invoke("go-assistant", { body: { action: "intake", form, text } });
  if (error) throw new Error(error.message);
  if (!data?.result || typeof data.result !== "object") throw new Error("no result");
  return data.result as Intake;
}

export async function setMessageStatus(messageId: string, status: ProjectMessage["status"]): Promise<void> {
  await rpc<null>("set_message_status", { p_message: messageId, p_status: status });
}

/** A photo or marking linked to the correction it belongs to (owner and the PC only). */
export interface CorrectionFile { message_id: string; file_id: string; linked_at: string }

/** Owner and the PC only; a worker gets an empty list. */
export async function listCorrectionFiles(messageIds: string[]): Promise<CorrectionFile[]> {
  if (messageIds.length === 0) return [];
  const { data, error } = await db().from("correction_files").select("message_id,file_id,linked_at")
    .in("message_id", messageIds).order("linked_at");
  if (error) fail(error);
  return (data ?? []) as CorrectionFile[];
}

/** The owner links an input file (photo, marking, plan) to one correction. Linking again changes nothing. */
export async function attachFileToCorrection(fileId: string, messageId: string): Promise<void> {
  await rpc<null>("attach_file_to_correction", { p_file: fileId, p_message: messageId });
}

/** A photo or a marking sent with an answer (the one who answered, the owner and the PC see it). */
export interface AnswerFile { message_id: string; file_id: string; linked_at: string }

export async function listAnswerFiles(messageIds: string[]): Promise<AnswerFile[]> {
  if (messageIds.length === 0) return [];
  const { data, error } = await db().from("answer_files").select("message_id,file_id,linked_at")
    .in("message_id", messageIds).order("linked_at");
  if (error) fail(error);
  return (data ?? []) as AnswerFile[];
}

/** The one who answered links a file to his answer. Linking again changes nothing. */
export async function attachFileToAnswer(fileId: string, messageId: string): Promise<void> {
  await rpc<null>("attach_file_to_answer", { p_file: fileId, p_message: messageId });
}

export async function setUserPermissions(userId: string, canCreate: boolean, isStation: boolean, active: boolean): Promise<void> {
  await rpc<null>("set_user_permissions", {
    p_user: userId, p_can_create: canCreate, p_is_station: isStation, p_active: active,
  });
}

// ── Officials (event form v2). The ID number lives apart: only the owner and the project's opener read it. ──

export type PartyRole =
  | "producer" | "licensee" | "event_manager" | "security_manager" | "structural_engineer" | "electrical_inspector"
  | "generator_operator" | "gas_technician" | "pyro_laser" | "medical" | "consultant" | "other";

export interface Party {
  id: string;
  project_id: string;
  role: PartyRole;
  label: string | null;
  name: string | null;
  name_unknown: boolean;
  phone: string | null;
  phone_unknown: boolean;
  id_unknown: boolean;
  same_as_producer: boolean;
}

export async function listParties(projectId: string): Promise<Party[]> {
  const { data, error } = await db().from("parties")
    .select("id,project_id,role,label,name,name_unknown,phone,phone_unknown,id_unknown,same_as_producer")
    .eq("project_id", projectId).order("updated_at");
  if (error) fail(error);
  return (data ?? []) as Party[];
}

/** Rows come back only for the owner and the project's opener (row level security). */
export async function listPartyIds(partyIds: string[]): Promise<{ party_id: string; id_number: string }[]> {
  if (!partyIds.length) return [];
  const { data, error } = await db().from("party_ids").select("party_id,id_number").in("party_id", partyIds);
  if (error) fail(error);
  return (data ?? []) as { party_id: string; id_number: string }[];
}

export async function setParty(projectId: string, p: Omit<Party, "project_id">): Promise<string> {
  return rpc<string>("set_party", {
    p_party: p.id, p_project: projectId, p_role: p.role, p_label: p.label, p_name: p.name, p_name_unknown: p.name_unknown,
    p_phone: p.phone, p_phone_unknown: p.phone_unknown, p_id_unknown: p.id_unknown, p_same_as_producer: p.same_as_producer,
  });
}

export async function removeParty(partyId: string): Promise<void> {
  await rpc<null>("remove_party", { p_party: partyId });
}

export async function setPartyId(partyId: string, idNumber: string | null): Promise<void> {
  await rpc<null>("set_party_id", { p_party: partyId, p_id_number: idNumber });
}

/** What may stay "לא ידוע" now but blocks the final approval. */
export async function finalMissing(projectId: string): Promise<string[]> {
  return (await rpc<string[] | null>("final_missing", { p_project: projectId })) ?? [];
}

export interface Blocker { code: string; text: string }

/** Owner and the PC only: everything that blocks the final approval now. */
export async function finalBlockers(projectId: string): Promise<Blocker[]> {
  return (await rpc<Blocker[] | null>("final_blockers", { p_project: projectId })) ?? [];
}

export async function addMember(projectId: string, userId: string, role: "requester" | "field"): Promise<void> {
  await rpc<null>("add_member", { p_project: projectId, p_user: userId, p_role: role });
}

// ── The SHEMER Bridge switch (owner, 15.12.2026) ──
/** state (22.12.2026, migration 22): "ready", or "held: <why>" (AutoCAD in use, no Claude, a hold on that computer). */
export type BridgeComputer = { name: string; seen_at: string; state?: string | null };
/** Which computer has each project (22.12.2026): the first ready computer claims a new one; it stays there. */
export type BridgeClaim = { code: string; computer: string; claimed_at: string; by_owner: boolean };
/** computer: the one picked to draw (null = automatic); computers: every computer that checked in (21.12.2026);
 *  claims: present once the database hands projects out by itself (migration 22). */
export type BridgeStatus = { on: boolean; changed_at: string | null; seen_at: string | null; computer?: string | null; computers?: BridgeComputer[]; claims?: BridgeClaim[] };
/** Owner only: is the office PC allowed to start drawing by itself, and when it was last seen. */
export async function bridgeStatus(): Promise<BridgeStatus> {
  return rpc<BridgeStatus>("bridge_status", {});
}
export async function setBridgeLaunch(on: boolean): Promise<void> {
  await rpc<boolean>("set_bridge_launch", { p_on: on });
}
/** Owner only: which computer draws (null = any). The same AutoCAD account is used on one computer at a time. */
export async function setBridgeComputer(name: string | null): Promise<void> {
  await rpc<string | null>("set_bridge_computer", { p_name: name });
}
/** Owner only: move one project to a computer (null = free it; the next ready computer takes it). */
export async function setProjectComputer(code: string, name: string | null): Promise<void> {
  await rpc<string | null>("set_project_computer", { p_code: code, p_name: name });
}

/**
 * The business-licence form (owner, 15.12.2026): a project of type "business_license"
 * (תוכנית בטיחות לרישוי עסקים) keeps details.form = "business".
 *
 * The fields follow the company's licence plans (the first page's data summary and the owner's brief):
 * the site (gush, helka, migrash), the client, the business (kind, licensing items, occupancy, area,
 * floors), its safety systems (sprinklers, detectors, PA, emergency lighting), the 3" hydrant and the
 * fire-engine staging area. Nothing is required yet (as in the storage form).
 * Absent = not entered, "unknown" = an explicit "לא ידוע".
 */
import type { EventDetails, Project } from "./api";
import { UNKNOWN } from "./eventForm";
import { COMPANY_NUMBER, HYDRANT_LABEL } from "./storageForm";

export const YES_NO_LABEL = { yes: "יש", no: "אין" } as const;
export const STAGING_LABEL = { marked: "סימנתי בהוראות", you_place: "המשרד ימקם" } as const;
export const SYSTEMS = [
  ["sprinklers", "מתזים (ספרינקלרים)"],
  ["detectors", "גלאי עשן"],
  ["pa_system", "כריזה"],
  ["em_lighting", "תאורת חירום"],
] as const;

export const isBusiness = (p: Pick<Project, "type_code"> | null | undefined): boolean => p?.type_code === "business_license";

const TEXT = ["gush", "helka", "migrash", "client_name", "client_number", "client_address", "business_kind", "licensing_items"] as const;
const LIMIT = { occupancy: 100000, area_m2: 1000000, floors: 200 } as const;

const okNum = (v: unknown, max: number, int: boolean) =>
  v === UNKNOWN || (typeof v === "number" && v >= (int ? 1 : 0.1) && v <= max && (!int || Number.isInteger(v)));

/** What is sent: only the business keys, only what was answered (a half-typed value waits on the phone). */
export function cleanBusiness(d: EventDetails): EventDetails {
  const out: EventDetails = { form: "business" };
  for (const k of TEXT) {
    const v = d[k];
    if (typeof v === "string" && v.trim()) out[k] = v.trim();
  }
  if (out.client_number && !COMPANY_NUMBER.test(out.client_number)) delete out.client_number;
  if (okNum(d.occupancy, LIMIT.occupancy, true)) out.occupancy = d.occupancy;
  if (okNum(d.area_m2, LIMIT.area_m2, false)) out.area_m2 = d.area_m2;
  if (okNum(d.floors, LIMIT.floors, true)) out.floors = d.floors;
  for (const [k] of SYSTEMS) {
    const v = d[k];
    if (v && (v === UNKNOWN || v in YES_NO_LABEL)) out[k] = v;
  }
  if (d.hydrant && (d.hydrant === UNKNOWN || d.hydrant in HYDRANT_LABEL)) out.hydrant = d.hydrant;
  if (d.staging_area && (d.staging_area === UNKNOWN || d.staging_area in STAGING_LABEL)) out.staging_area = d.staging_area;
  return out;
}

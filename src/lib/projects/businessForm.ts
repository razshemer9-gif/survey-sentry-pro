/**
 * The business-licence form (owner, 15.12.2026): a project of type "business_license"
 * (תוכנית בטיחות לרישוי עסקים) keeps details.form = "business".
 *
 * The fields are the company template's own data sheet, "ריכוז נתוני תוכניות לרשיון עסק" (example: Hall Kfar Yona):
 * פרטי העסק (licence / information / building file numbers, gush, helka, mall and trade name, address, floor, phone,
 * what the business is, floors in the building), the licence data (requested area, total occupancy, employees),
 * the business owner (name, company no., private address, phone) and the area table (floor, use, area, ventilation).
 * The request's editor is always the company (Yossi Shemer): not asked. Nothing is required yet.
 * Absent = not entered, "unknown" = an explicit "לא ידוע".
 */
import type { EventDetails, Project } from "./api";
import { UNKNOWN } from "./eventForm";
import { COMPANY_NUMBER } from "./storageForm";

export const VENT_LABEL = { natural: "טבעי", mechanical: "מערכת מיזוג / מכני", unknown: "לא ידוע" } as const;
export type AreaRow = NonNullable<EventDetails["areas"]>[number];

export const isBusiness = (p: Pick<Project, "type_code"> | null | undefined): boolean => p?.type_code === "business_license";

export const TEXT_LIMITS = {
  licence_file_no: 30, info_no: 30, building_file_no: 30, gush: 30, helka: 30, mall_name: 200, shop_no: 20,
  neighborhood: 100, floor_in_building: 50, business_phone: 20, business_kind: 200,
  owner_name: 200, client_number: 20, owner_address: 300, owner_phone: 20,
} as const;
const NUMS = { building_floors: [1, 200, true], area_m2: [0.1, 1000000, false], occupancy: [1, 100000, true], employees: [1, 100000, true] } as const;
export const PHONE = /^[0-9+][0-9 -]{5,18}[0-9]$/;

/** The area total, only over the rows that have a number. */
export function areaTotal(rows: AreaRow[] | undefined): number | null {
  const n = (rows ?? []).map((r) => r.area).filter((a): a is number => typeof a === "number");
  return n.length ? Math.round(n.reduce((a, b) => a + b, 0) * 100) / 100 : null;
}

/** What is sent: only the business keys, only what was answered (a half-typed value waits on the phone). */
export function cleanBusiness(d: EventDetails): EventDetails {
  const out: EventDetails = { form: "business" };
  for (const k of Object.keys(TEXT_LIMITS) as (keyof typeof TEXT_LIMITS)[]) {
    const v = d[k];
    if (typeof v === "string" && v.trim()) out[k] = v.trim().slice(0, TEXT_LIMITS[k]);
  }
  if (out.client_number && !COMPANY_NUMBER.test(out.client_number)) delete out.client_number;
  for (const k of ["business_phone", "owner_phone"] as const) if (out[k] && !PHONE.test(out[k]!)) delete out[k];
  for (const [k, [lo, hi, int]] of Object.entries(NUMS) as [keyof typeof NUMS, readonly [number, number, boolean]][]) {
    const v = d[k];
    if (v === UNKNOWN || (typeof v === "number" && v >= lo && v <= hi && (!int || Number.isInteger(v)))) out[k] = v;
  }
  const rows = (d.areas ?? []).map((r) => {
    const row: AreaRow = {};
    if (r.floor?.trim()) row.floor = r.floor.trim().slice(0, 50);
    if (r.use?.trim()) row.use = r.use.trim().slice(0, 100);
    if (typeof r.area === "number" && r.area > 0 && r.area <= 1000000) row.area = r.area;
    if (r.vent && r.vent in VENT_LABEL) row.vent = r.vent;
    return row;
  }).filter((r) => Object.keys(r).length > 0).slice(0, 60);
  if (rows.length) out.areas = rows;
  return out;
}

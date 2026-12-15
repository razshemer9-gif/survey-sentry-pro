/**
 * The storage-system form (owner, 9.12.2026; TEST first): a project of type "storage"
 * (תוכנית בטיחות למערכת אגירה) keeps details.form = "storage".
 *
 * The fields follow the company's storage plans: the site (gush, helka, migrash), the client
 * (name, company number, address: the title block), the system (units, kWh per unit, maker and
 * model: the size and summary tables), where it stands (the owner's four kinds) and the 3"
 * hydrant. No fence question: the office draws a fence only when the owner asks.
 * Nothing is required yet: the owner decides that later (the database requires nothing either).
 * As in the event form, absent = not entered, "unknown" = an explicit "לא ידוע".
 */
import type { EventDetails, Project } from "./api";
import { UNKNOWN } from "./eventForm";

export const LOCATION_LABEL = {
  outdoor_near: "חיצוני קרוב", outdoor_far: "חיצוני רחוק", roof: "על גג", indoor: "פנימי",
} as const;

export const HYDRANT_LABEL = { marked: "סימנתי בהוראות", you_place: "המשרד ימצא" } as const;

export const isStorage = (p: Pick<Project, "type_code"> | null | undefined): boolean => p?.type_code === "storage"; // = STORAGE in api.ts (kept literal: the screen tests mock api)
export const isStorageForm = (d: EventDetails | null | undefined): boolean => d?.form === "storage";

const TEXT = ["gush", "helka", "migrash", "client_name", "client_number", "client_address", "maker"] as const;

/** The company number as the database takes it: 5 to 20 digits (spaces and dashes inside are kept). */
export const COMPANY_NUMBER = /^[0-9][0-9 -]{3,18}[0-9]$/;

/** Total kWh, only when both numbers are known. */
export function totalKwh(d: EventDetails): number | null {
  return typeof d.units === "number" && typeof d.kwh_per_unit === "number"
    ? Math.round(d.units * d.kwh_per_unit * 100) / 100 : null;
}

/**
 * What is sent: only the storage keys, only what was answered. A value the database would
 * refuse while it is still being typed (a company number of two digits, 0 kWh) waits on
 * the phone until it is whole, so typing never shows an error.
 */
export function cleanStorage(d: EventDetails): EventDetails {
  const out: EventDetails = { form: "storage" };
  for (const k of TEXT) {
    const v = d[k];
    if (typeof v === "string" && v.trim()) out[k] = v.trim();
  }
  if (out.client_number && !COMPANY_NUMBER.test(out.client_number)) delete out.client_number;
  if (d.units === UNKNOWN || (typeof d.units === "number" && Number.isInteger(d.units) && d.units >= 1 && d.units <= 100)) out.units = d.units;
  if (d.kwh_per_unit === UNKNOWN || (typeof d.kwh_per_unit === "number" && d.kwh_per_unit >= 0.1 && d.kwh_per_unit <= 100000)) {
    out.kwh_per_unit = d.kwh_per_unit;
  }
  if (d.location && (d.location === UNKNOWN || d.location in LOCATION_LABEL)) out.location = d.location;
  if (d.hydrant && (d.hydrant === UNKNOWN || d.hydrant in HYDRANT_LABEL)) out.hydrant = d.hydrant;
  return out;
}

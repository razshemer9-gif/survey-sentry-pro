// Whose details a report type is signed with.
//
// Owner, 22.12.2026: סקר בטיחות מוסדות חינוך, מתקן משחקים- ת"י 1498 and מבדק
// בטיחות רווחה go out with Yossi's details and stamp, whichever employee
// produces them — and the owner wants that to be what each employee's own
// הגדרות say, so that it can be seen and changed there. So these types keep,
// in the type's own settings, the name and details of whoever signs them:
// filled in with Yossi's for every employee, they print Yossi's; an
// employee's own details, which their other reports print, stay as they are.
//
// A detail this type's settings leave empty is the person's own, as before.
import type { ConsultantSettings, SurveyType } from "./types";

export const TYPE_SIGNER_TYPES: readonly SurveyType[] = ["education_safety", "playground_1498", "welfare_inspection"];

export function hasTypeSigner(type: SurveyType | undefined | null): boolean {
  return !!type && TYPE_SIGNER_TYPES.includes(type);
}

const pick = (own: string | undefined, account: string | undefined) => own?.trim() || account;

/** The settings to print a report of this type with: the signer's details
 *  from this type's settings in place of the person's own, where set. */
export function withTypeSigner(type: SurveyType | undefined | null, settings: ConsultantSettings): ConsultantSettings {
  if (!hasTypeSigner(type)) return settings;
  const fmt = settings.reportFormats?.[type!];
  if (!fmt) return settings;
  return {
    ...settings,
    companyName: pick(fmt.signerCompanyName, settings.companyName) ?? "",
    consultantName: pick(fmt.professionalName, settings.consultantName) ?? "",
    idNumber: pick(fmt.signerIdNumber, settings.idNumber),
    phone: pick(fmt.signerPhone, settings.phone) ?? "",
    email: pick(fmt.signerEmail, settings.email) ?? "",
    address: pick(fmt.signerAddress, settings.address) ?? "",
    yearsExperience: pick(fmt.signerYearsExperience, settings.yearsExperience),
  };
}

/**
 * True when a report of this type must not be printed from these settings:
 * they are the copy kept on the device, not the server's answer, and they
 * name no signer. Such a copy may be older than the day the signer was filled
 * in, and the report would go out in the employee's own name, with nothing on
 * screen saying so. A kept copy that does name the signer is good offline.
 *
 * `ownersAccount`: the settings are the owner's own. He is the signer, and
 * his settings name no other.
 */
export function signerUnknown(
  type: SurveyType | undefined | null,
  settings: ConsultantSettings,
  source: "server" | "cache" | "none" | undefined,
  ownersAccount: boolean,
): boolean {
  if (!hasTypeSigner(type) || source === "server" || ownersAccount) return false;
  return !settings.reportFormats?.[type!]?.professionalName?.trim();
}

export const SIGNER_UNKNOWN_MESSAGE =
  "פרטי החותם של הדוח לא התעדכנו במכשיר הזה — בדוק חיבור לאינטרנט ונסה שוב. הדוח לא הופק.";

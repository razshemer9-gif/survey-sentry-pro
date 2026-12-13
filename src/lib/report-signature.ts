// Finding the consultant's stamp.
//
// Settings keep a signature per report type, which is useful when a report
// is signed in a different capacity — but it means every new report type
// starts with an empty one, and a consultant who set their stamp once is told
// by the app that it is set while the report prints blank. One person signs
// all of these reports, so a type that has no stamp of its own falls back to
// whichever the consultant has already set.
//
// It is a fallback, never an override: a stamp set for this type, or signed
// onto this report, still wins, and a report type told not to show a
// signature at all still shows none.

import { ConsultantSettings, SURVEY_TYPES } from "./types";

/**
 * Any signature the consultant has set, taken in the order the report types
 * are listed so that the same report always picks the same one.
 */
export function anySignature(settings: Pick<ConsultantSettings, "reportFormats">): string | undefined {
  for (const { id } of SURVEY_TYPES) {
    const sig = settings.reportFormats?.[id]?.signatureImage;
    if (sig) return sig;
  }
  return undefined;
}

/**
 * The מתו"ס stamp, for the two accessibility reports that may print it
 * (סקר נגישות מתו"ס ושירות and טופס 8). It is set on either type's settings
 * screen; the type's own comes first, so uploading it once is enough.
 */
export function matosSignature(
  settings: Pick<ConsultantSettings, "reportFormats">,
  type: "accessibility" | "accessibility_form_8",
): string | undefined {
  const other = type === "accessibility" ? "accessibility_form_8" : "accessibility";
  return settings.reportFormats?.[type]?.matosSignatureImage
    || settings.reportFormats?.[other]?.matosSignatureImage;
}

/**
 * Which stamps an accessibility report prints, by the certifications it
 * covers: מתו"ס only — the מתו"ס stamp; שירות only — the שירות stamp; both —
 * both. With no מתו"ס stamp set, the one stamp there is prints, as before.
 */
export function stampsForScope(
  scope: { matos: boolean; service: boolean },
  serviceStamp: string | undefined,
  matosStamp: string | undefined,
): string[] {
  if (!matosStamp) return serviceStamp ? [serviceStamp] : [];
  if (scope.matos && !scope.service) return [matosStamp];
  if (scope.matos && scope.service) return [serviceStamp, matosStamp].filter((s): s is string => !!s);
  return serviceStamp ? [serviceStamp] : [];
}

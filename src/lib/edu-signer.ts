// סקר בטיחות מוסדות חינוך (מוס"ח) goes out in the owner's name.
//
// Owner, 20.12.2026: only יוסי may appear on this report type. Whoever
// produces it, a מוס"ח report prints the owner's name, details, licence and
// stamp. Every other report type is still printed with its author's own
// settings (see ./report-author-settings).
//
// An employee cannot read the owner's settings row, so the database hands out
// just what this report prints, through education_safety_signer() — see
// supabase/edu-signer. The last answer is kept on the device, as the
// settings are (./settings-cache), so a phone with one bar still prints it.

import { withTimeout } from "./async";
import { cacheSettings, cachedSettings } from "./settings-cache";
import { supabase } from "./supabase";
import { ConsultantSettings, SurveyReport } from "./types";

export const EDU_SIGNER_TYPE = "education_safety" as const;
const CACHE_ID = "edu-signer";

/** The owner's details a מוס"ח report prints, as the server gives them. */
export type EduSigner = Partial<ConsultantSettings>;

export function signedByOwner(report: Pick<SurveyReport, "surveyType">): boolean {
  return report.surveyType === EDU_SIGNER_TYPE;
}

/**
 * The settings to print this report with: for a מוס"ח report, the owner's
 * details and stamp in place of whoever's these are; for any other report,
 * the settings as given.
 */
export function withEduSigner(
  report: Pick<SurveyReport, "surveyType">,
  settings: ConsultantSettings,
  signer: EduSigner | null | undefined,
): ConsultantSettings {
  if (!signedByOwner(report) || !signer) return settings;
  const format = signer.reportFormats?.education_safety;
  return {
    ...settings,
    companyName: signer.companyName ?? "",
    consultantName: signer.consultantName ?? "",
    license: signer.license ?? "",
    idNumber: signer.idNumber,
    phone: signer.phone ?? "",
    email: signer.email ?? "",
    address: signer.address ?? "",
    logo: signer.logo,
    reportFormats: {
      ...settings.reportFormats,
      education_safety: {
        ...format,
        surveyType: EDU_SIGNER_TYPE,
        // The name under the signature: never the name of whoever drew a
        // signature on the report, which the report also keeps.
        professionalName: format?.professionalName || signer.consultantName || undefined,
      },
    },
  };
}

/**
 * The owner's details for a מוס"ח report: from the server, else the copy
 * kept on this device, else null — and a null must stop the report rather
 * than print it in someone else's name.
 */
export async function loadEduSigner(timeoutMs = 6000): Promise<EduSigner | null> {
  try {
    const answer = await withTimeout<{ data: unknown; error: unknown } | "no-answer">(
      Promise.resolve(supabase.rpc("education_safety_signer")) as Promise<{ data: unknown; error: unknown }>,
      timeoutMs,
      "no-answer",
    );
    if (answer !== "no-answer" && !answer.error && answer.data && typeof answer.data === "object") {
      const signer = answer.data as EduSigner;
      if (signer.consultantName?.trim()) {
        cacheSettings(CACHE_ID, signer as ConsultantSettings);
        return signer;
      }
    }
  } catch {
    // Offline or slow — the copy kept here.
  }
  return cachedSettings(CACHE_ID);
}

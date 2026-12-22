// The report types that go out in the owner's name.
//
// Owner, 20.12.2026: only יוסי may appear on a סקר בטיחות מוסדות חינוך
// (מוס"ח). Owner, 21.12.2026: the same for מתקן משחקים- ת"י 1498, signed with
// his מהנדס בטיחות stamp. Owner, 22.12.2026: and for מבדק בטיחות רווחה.
// Whoever produces one of these, it prints the
// owner's name, details and stamp. Every other report type is still printed
// with its author's own settings (see ./report-author-settings).
//
// An employee cannot read the owner's settings row, so the database hands out
// just what each of these reports prints, through a function per type — see
// supabase/edu-signer, supabase/playground-signer and supabase/welfare-signer. The last answer is kept
// on the device, as the settings are (./settings-cache), so a phone with one
// bar still prints it.

import { withTimeout } from "./async";
import { cacheSettings, cachedSettings } from "./settings-cache";
import { supabase } from "./supabase";
import { ConsultantSettings, SurveyReport } from "./types";

export type OwnerSignedType = "education_safety" | "playground_1498" | "welfare_inspection";

const SOURCES: Record<OwnerSignedType, { rpc: string; cacheId: string; label: string }> = {
  education_safety: { rpc: "education_safety_signer", cacheId: "edu-signer", label: 'מוס"ח' },
  playground_1498: { rpc: "playground_signer", cacheId: "playground-signer", label: "מתקן משחקים" },
  welfare_inspection: { rpc: "welfare_signer", cacheId: "welfare-signer", label: "מבדק רווחה" },
};

/** The owner's details such a report prints, as the server gives them. */
export type OwnerSigner = Partial<ConsultantSettings>;

/** This report's type when it goes out in the owner's name, else null. */
export function ownerSignedType(report: Pick<SurveyReport, "surveyType">): OwnerSignedType | null {
  const type = report.surveyType;
  return type === "education_safety" || type === "playground_1498" || type === "welfare_inspection" ? type : null;
}

/** What to call the type when its signer could not be loaded. */
export function ownerSignedLabel(type: OwnerSignedType): string {
  return SOURCES[type].label;
}

/**
 * The settings to print this report with: for a type the owner signs, the
 * owner's details and stamp in place of whoever's these are; for any other
 * report, the settings as given.
 */
export function withOwnerSigner(
  report: Pick<SurveyReport, "surveyType">,
  settings: ConsultantSettings,
  signer: OwnerSigner | null | undefined,
): ConsultantSettings {
  const type = ownerSignedType(report);
  if (!type || !signer) return settings;
  const format = signer.reportFormats?.[type];
  return {
    ...settings,
    companyName: signer.companyName ?? "",
    consultantName: signer.consultantName ?? "",
    license: signer.license ?? "",
    idNumber: signer.idNumber,
    phone: signer.phone ?? "",
    email: signer.email ?? "",
    address: signer.address ?? "",
    yearsExperience: signer.yearsExperience,
    logo: signer.logo,
    reportFormats: {
      // A type with no stamp falls back to any other type's (see
      // ./report-signature). On the other types that must never reach the
      // author's stamps, so they are not here to be found.
      ...(type === "education_safety" ? settings.reportFormats : {}),
      [type]: {
        ...format,
        surveyType: type,
        // The name under the signature: never the name of whoever drew a
        // signature on the report, which the report also keeps.
        professionalName: format?.professionalName || signer.consultantName || undefined,
      },
    },
  };
}

/**
 * The owner's details for a report type he signs: from the server, else the
 * copy kept on this device, else null — and a null must stop the report
 * rather than print it in someone else's name.
 */
export async function loadOwnerSigner(type: OwnerSignedType, timeoutMs = 6000): Promise<OwnerSigner | null> {
  const { rpc, cacheId } = SOURCES[type];
  try {
    const answer = await withTimeout<{ data: unknown; error: unknown } | "no-answer">(
      Promise.resolve(supabase.rpc(rpc)) as Promise<{ data: unknown; error: unknown }>,
      timeoutMs,
      "no-answer",
    );
    if (answer !== "no-answer" && !answer.error && answer.data && typeof answer.data === "object") {
      const signer = answer.data as OwnerSigner;
      if (signer.consultantName?.trim()) {
        cacheSettings(cacheId, signer as ConsultantSettings);
        return signer;
      }
    }
  } catch {
    // Offline or slow — the copy kept here.
  }
  return cachedSettings(cacheId);
}

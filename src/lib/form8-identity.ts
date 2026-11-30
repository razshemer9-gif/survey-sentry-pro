import { anySignature } from "./report-signature";
import { resolveOwnerId } from "./reports-remote";
import { ConsultantSettings, SurveyReport, SurveyType } from "./types";

/**
 * Keeping a טופס 8's מורשה נגישות details in step with הגדרות.
 *
 * The details used to be typed into every report by hand, which is how one
 * registration number ended up wrong on twenty filed opinions. They are asked
 * for once in הגדרות now, and the editor no longer shows them at all — so
 * this is what carries a change in הגדרות into the reports.
 *
 * It copies rather than reads live, and that is the whole point. An owner and
 * an admin can open every account's reports; a live read would print whoever
 * happens to be looking at it onto somebody else's statutory opinion. So the
 * report keeps its own copy of who signed it, and only the person who wrote
 * it can refresh that copy.
 */
export const FORM8_TYPES: SurveyType[] = ["accessibility_form_8", "accessibility_form_8_event"];

/** The report's own details, as הגדרות would fill them in today. */
function identityFrom(settings: ConsultantSettings): Partial<SurveyReport> {
  const name = settings.consultantName?.trim();
  const id = settings.idNumber?.trim();
  const stamp = anySignature(settings);
  return {
    ...(name && { form8ExpertName: name, form8ServiceExpertName: name }),
    ...(id && { form8ExpertId: id, form8ServiceExpertId: id }),
    ...(settings.address?.trim() && { form8ExpertAddress: settings.address.trim() }),
    ...(settings.phone?.trim() && { form8ExpertPhone: settings.phone.trim() }),
    ...(settings.email?.trim() && { form8ExpertEmail: settings.email.trim() }),
    ...(settings.accessibilityMatosRegistration?.trim() && {
      form8ExpertRegistrationNumber: settings.accessibilityMatosRegistration.trim(),
    }),
    ...(settings.accessibilityMatosRegistry?.trim() && {
      form8ExpertRegistryName: settings.accessibilityMatosRegistry.trim(),
    }),
    ...(settings.accessibilityServiceRegistration?.trim() && {
      form8ServiceRegistrationNumber: settings.accessibilityServiceRegistration.trim(),
    }),
    ...(settings.accessibilityServiceRegistry?.trim() && {
      form8ServiceRegistryName: settings.accessibilityServiceRegistry.trim(),
    }),
    ...(stamp && { form8ExpertSignature: stamp }),
  };
}

/**
 * What to change on this report, or null to leave it alone.
 *
 * Null when the report is not a טופס 8, when the person looking at it did not
 * write it, or when הגדרות says nothing the report does not already say. A
 * detail that הגדרות has not been given is never copied, so an empty box in
 * הגדרות cannot wipe a value the report already carries.
 */
export function form8IdentitySync(
  report: SurveyReport,
  settings: ConsultantSettings,
  viewerId: string,
): Partial<SurveyReport> | null {
  if (!FORM8_TYPES.includes(report.surveyType)) return null;
  if (!viewerId) return null;
  if (resolveOwnerId(report, viewerId) !== viewerId) return null;

  const wanted = identityFrom(settings);
  const current = report as unknown as Record<string, unknown>;
  const changed: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(wanted)) {
    if (current[key] !== value) changed[key] = value;
  }
  return Object.keys(changed).length ? (changed as Partial<SurveyReport>) : null;
}

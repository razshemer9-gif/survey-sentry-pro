import { anySignature, matosSignature } from "./report-signature";
import { busStopIdentity } from "./bus-stop";
import { ronitIdentity } from "./ronit-farm";
import { playIdentity } from "./playground";
import { policeIdentity } from "./police-annex";
import { splitName, welfareInspectorPrefill } from "./welfare-prefill";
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
export const FORM8_TYPES: SurveyType[] = ["accessibility_form_8", "accessibility_form_8_event", "accessibility_form_8b"];

/**
 * The consultant's own details each survey type carries, by type.
 *
 * Every one of these was a box in the report editor, and the editor was
 * filled in by hand. Across this deployment that produced four spellings of
 * two inspectors' names on 142 stability reports, three identity numbers for
 * one person on 13 welfare reports, and two different lengths of service for
 * the same career. A person's own details are asked for once, in הגדרות.
 *
 * Deliberately absent: supervisorName on a safety report. It reads like one
 * of these and is not — the two filed reports name יצחק בשירי and רעות, who
 * are the institution's people, not the consultant's. It stays in the editor.
 */
function identityForType(type: SurveyType, settings: ConsultantSettings): Partial<SurveyReport> {
  const name = settings.consultantName?.trim();
  switch (type) {
    case "element_stability":
      return name ? { elementInspectorName: name } : {};
    case "risk_survey":
      return name ? { riskInspectorName: name } : {};
    case "welfare_inspection":
      return welfareInspectorPrefill(settings);
    case "accessibility_form_8":
    case "accessibility_form_8_event":
    case "accessibility_form_8b":
      return form8Identity(settings);
    case "bus_stop_accessibility":
      return busStopIdentity(settings);
    case "construction_ronit_farm":
      return ronitIdentity(settings);
    case "playground_1498":
      return playIdentity(settings);
    case "police_annex_a":
      return policeIdentity(settings);
    default:
      return {};
  }
}

/** The טופס 8 half of it: one person fills both halves of the form. */
function form8Identity(settings: ConsultantSettings): Partial<SurveyReport> {
  const name = settings.consultantName?.trim();
  const id = settings.idNumber?.trim();
  const stamp = anySignature(settings);
  // Taking the מתו"ס stamp out of הגדרות takes it off the report too — but
  // only when הגדרות hold a stamp at all, which says they were really read.
  const matos = matosSignature(settings, "accessibility_form_8");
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
    ...(stamp && { form8MatosSignature: matos || undefined }),
  };
}

/**
 * What to change on this report, or null to leave it alone.
 *
 * Null when the report's type carries no such details, when the settings are
 * not those of the person who wrote it, or when הגדרות says nothing the
 * report does not already say. A detail that הגדרות has not been given is
 * never copied, so an empty box in הגדרות cannot wipe a value the report
 * already carries.
 *
 * `settingsOf` is the account the settings belong to. It is the viewer's own
 * unless said otherwise; the owner, who can read every account's settings,
 * passes the author's — see ./report-author-settings — so that a report is
 * brought up to date whoever opens it, and never with anyone's details but
 * its author's.
 */
export function reportIdentitySync(
  report: SurveyReport,
  settings: ConsultantSettings,
  viewerId: string,
  settingsOf: string = viewerId,
): Partial<SurveyReport> | null {
  if (!viewerId || !settingsOf) return null;
  if (resolveOwnerId(report, viewerId) !== settingsOf) return null;

  const wanted = identityForType(report.surveyType, settings);
  const current = report as unknown as Record<string, unknown>;
  const changed: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(wanted)) {
    if (current[key] !== value) changed[key] = value;
  }
  return Object.keys(changed).length ? (changed as Partial<SurveyReport>) : null;
}

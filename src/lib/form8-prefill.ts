import { ConsultantSettings, SurveyReport } from "./types";

/**
 * The מורשה נגישות details a new טופס 8 starts with.
 *
 * Every one of these is the person's own, so they are asked for once in
 * הגדרות and copied into the report at the moment it is created. They are
 * copied rather than read live on purpose: a טופס 8 is a statutory opinion
 * filed with a licensing authority, and what it said on the day it was
 * signed must not change afterwards because somebody edited their profile.
 *
 * They used to live in reportFormats.accessibility_form_8 — a block nobody
 * ever filled. Across the 24 forms already filed, the same details had been
 * typed in by hand every time, and the typing had produced two spellings of
 * one identity number, two of one telephone, three of one address and three
 * of one registry name. The point of asking once is that the form stops
 * disagreeing with itself.
 *
 * The same person holds both registrations — מתו"ס and שירות — so the name
 * and identity number are one value filled into both halves of the form,
 * and only the register differs.
 */
export function form8ExpertPrefill(settings: ConsultantSettings): Partial<SurveyReport> {
  const name = settings.consultantName?.trim() || undefined;
  const id = settings.idNumber?.trim() || undefined;
  const address = settings.address?.trim() || undefined;
  const phone = settings.phone?.trim() || undefined;
  const email = settings.email?.trim() || undefined;

  return {
    ...(name && { form8ExpertName: name, form8ServiceExpertName: name }),
    ...(id && { form8ExpertId: id, form8ServiceExpertId: id }),
    ...(address && { form8ExpertAddress: address }),
    ...(phone && { form8ExpertPhone: phone }),
    ...(email && { form8ExpertEmail: email }),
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
  };
}

/**
 * Whether enough is on file to fill the form's own details.
 *
 * Used only to decide whether to say so when a report is created; a missing
 * detail never stops one being started, because the form can be completed
 * inside the report as it always could.
 */
export function form8IdentityMissing(settings: ConsultantSettings): string[] {
  const missing: string[] = [];
  if (!settings.consultantName?.trim()) missing.push("שם מלא");
  if (!settings.idNumber?.trim()) missing.push('מספר ת"ז');
  if (!settings.accessibilityMatosRegistration?.trim()) missing.push("מס׳ רישום בפנקס — מתו״ס");
  if (!settings.accessibilityServiceRegistration?.trim()) missing.push("מס׳ רישום בפנקס — שירות");
  return missing;
}

import { describe, expect, it } from "vitest";
import { reportIdentitySync } from "./report-identity";
import { ConsultantSettings, SurveyReport } from "./types";

/**
 * An owner and an admin can open every account's reports. These tests are
 * mostly about what must NOT happen when they do.
 */

const ME = "user-yosi";
const SOMEONE_ELSE = "user-ziv";

const settings = {
  companyName: "שמר בטיחות יועצים",
  consultantName: "יוסי שמר",
  idNumber: "028702819",
  accessibilityMatosRegistration: "52521",
  accessibilityServiceRegistration: "2337",
  license: "",
  phone: "052-6886601",
  email: "Yosi@shemera.co.il",
  address: "קמפוס יובלים- נס ציונה",
  reportFormats: { accessibility: { signatureImage: "data:image/jpeg;base64,NEW" } },
} as unknown as ConsultantSettings;

const report = (over: Partial<SurveyReport> = {}): SurveyReport =>
  ({ id: "r1", surveyType: "accessibility_form_8", ownerId: ME, items: [], ...over }) as SurveyReport;

describe("refreshing a טופס 8's own details from הגדרות", () => {
  it("fills what the report is missing", () => {
    const patch = reportIdentitySync(report(), settings, ME);
    expect(patch).toMatchObject({
      form8ExpertName: "יוסי שמר",
      form8ServiceExpertName: "יוסי שמר",
      form8ExpertId: "028702819",
      form8ServiceExpertId: "028702819",
      form8ExpertRegistrationNumber: "52521",
      form8ServiceRegistrationNumber: "2337",
      form8ExpertPhone: "052-6886601",
    });
  });

  it("carries a corrected registration number into the report", () => {
    const patch = reportIdentitySync(
      report({ form8ExpertRegistrationNumber: "52502" }), settings, ME);
    expect(patch?.form8ExpertRegistrationNumber).toBe("52521");
  });

  it("replaces a stamp that is out of date", () => {
    const patch = reportIdentitySync(
      report({ form8ExpertSignature: "data:image/jpeg;base64,OLD" }), settings, ME);
    expect(patch?.form8ExpertSignature).toBe("data:image/jpeg;base64,NEW");
  });

  it("does nothing when the report already agrees", () => {
    const already = reportIdentitySync(report(), settings, ME)!;
    expect(reportIdentitySync(report(already), settings, ME)).toBeNull();
  });

  it("never touches someone else's report", () => {
    // The owner opening an employee's טופס 8 must not sign it in their name.
    expect(reportIdentitySync(report({ ownerId: SOMEONE_ELSE }), settings, ME)).toBeNull();
  });

  it("treats a report with no stamped owner as the viewer's own", () => {
    // resolveOwnerId falls back to the current user; a report written offline
    // and not yet synced has no ownerId of its own.
    expect(reportIdentitySync(report({ ownerId: undefined }), settings, ME)).not.toBeNull();
  });

  it("leaves a survey type with no details of its own alone", () => {
    expect(reportIdentitySync(report({ surveyType: "accessibility" }), settings, ME)).toBeNull();
  });

  it("covers the event variant of the form", () => {
    expect(reportIdentitySync(report({ surveyType: "accessibility_form_8_event" }), settings, ME))
      .not.toBeNull();
  });

  it("never wipes a value הגדרות has not been given", () => {
    const empty = { ...settings, idNumber: "", accessibilityServiceRegistry: "" };
    const patch = reportIdentitySync(
      report({ form8ExpertId: "028702819", form8ServiceRegistryName: "מורשה שירות" }),
      empty as ConsultantSettings, ME);
    expect(patch).not.toHaveProperty("form8ExpertId");
    expect(patch).not.toHaveProperty("form8ServiceRegistryName");
  });

  it("copies the מתו\"ס stamp, and takes it off once it is removed from הגדרות", () => {
    const withMatos = {
      ...settings,
      reportFormats: { ...settings.reportFormats, accessibility_form_8: { surveyType: "accessibility_form_8", matosSignatureImage: "data:,M" } },
    } as unknown as ConsultantSettings;
    expect(reportIdentitySync(report(), withMatos, ME)?.form8MatosSignature).toBe("data:,M");
    const patch = reportIdentitySync(report({ form8MatosSignature: "data:,M" }), settings, ME);
    expect(patch).toHaveProperty("form8MatosSignature", undefined);
  });

  it("does nothing without a signed-in account", () => {
    expect(reportIdentitySync(report(), settings, "")).toBeNull();
  });
});

describe("the other survey types that ask who inspected", () => {
  it("names the inspector on a stability report", () => {
    // 142 of these carried four spellings of two names, one of them with an
    // invisible right-to-left mark in front of it.
    const patch = reportIdentitySync(
      report({ surveyType: "element_stability", elementInspectorName: "יוסי" }), settings, ME);
    expect(patch).toEqual({ elementInspectorName: "יוסי שמר" });
  });

  it("names the author on a risk survey", () => {
    const patch = reportIdentitySync(
      report({ surveyType: "risk_survey", riskInspectorName: "יוסי שמר מהנדס בטיחות" }), settings, ME);
    expect(patch).toEqual({ riskInspectorName: "יוסי שמר" });
  });

  it("fills the welfare inspector's details, split into given and family name", () => {
    const patch = reportIdentitySync(report({ surveyType: "welfare_inspection" }), settings, ME);
    expect(patch).toMatchObject({
      welfareInspectorFirstName: "יוסי",
      welfareInspectorLastName: "שמר",
      welfareInspectorId: "028702819",
      welfareInspectorPhone: "052-6886601",
    });
  });

  it("corrects a mistyped identity number on a welfare report", () => {
    const patch = reportIdentitySync(
      report({ surveyType: "welfare_inspection", welfareInspectorId: "02870289" }), settings, ME);
    expect(patch?.welfareInspectorId).toBe("028702819");
  });

  it("still refuses to touch another person's report", () => {
    expect(reportIdentitySync(
      report({ surveyType: "element_stability", ownerId: SOMEONE_ELSE }), settings, ME)).toBeNull();
  });
});

describe("the owner opening an employee's report (owner, 13.12.2026)", () => {
  const zivSettings = { ...settings, consultantName: "זיו כהן", idNumber: "111111118" } as ConsultantSettings;

  it("brings it up to date from the author's own הגדרות", () => {
    const patch = reportIdentitySync(
      report({ ownerId: SOMEONE_ELSE, form8ExpertName: "זיו" }), zivSettings, ME, SOMEONE_ELSE);
    expect(patch).toMatchObject({ form8ExpertName: "זיו כהן", form8ExpertId: "111111118" });
  });

  it("never with settings that are not the author's", () => {
    expect(reportIdentitySync(report({ ownerId: SOMEONE_ELSE }), settings, ME, ME)).toBeNull();
    expect(reportIdentitySync(report({ ownerId: ME }), zivSettings, ME, SOMEONE_ELSE)).toBeNull();
  });
});

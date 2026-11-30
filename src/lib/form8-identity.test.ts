import { describe, expect, it } from "vitest";
import { form8IdentitySync } from "./form8-identity";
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
    const patch = form8IdentitySync(report(), settings, ME);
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
    const patch = form8IdentitySync(
      report({ form8ExpertRegistrationNumber: "52502" }), settings, ME);
    expect(patch?.form8ExpertRegistrationNumber).toBe("52521");
  });

  it("replaces a stamp that is out of date", () => {
    const patch = form8IdentitySync(
      report({ form8ExpertSignature: "data:image/jpeg;base64,OLD" }), settings, ME);
    expect(patch?.form8ExpertSignature).toBe("data:image/jpeg;base64,NEW");
  });

  it("does nothing when the report already agrees", () => {
    const already = form8IdentitySync(report(), settings, ME)!;
    expect(form8IdentitySync(report(already), settings, ME)).toBeNull();
  });

  it("never touches someone else's report", () => {
    // The owner opening an employee's טופס 8 must not sign it in their name.
    expect(form8IdentitySync(report({ ownerId: SOMEONE_ELSE }), settings, ME)).toBeNull();
  });

  it("treats a report with no stamped owner as the viewer's own", () => {
    // resolveOwnerId falls back to the current user; a report written offline
    // and not yet synced has no ownerId of its own.
    expect(form8IdentitySync(report({ ownerId: undefined }), settings, ME)).not.toBeNull();
  });

  it("leaves other survey types alone", () => {
    expect(form8IdentitySync(report({ surveyType: "accessibility" }), settings, ME)).toBeNull();
    expect(form8IdentitySync(report({ surveyType: "welfare_inspection" }), settings, ME)).toBeNull();
  });

  it("covers the event variant of the form", () => {
    expect(form8IdentitySync(report({ surveyType: "accessibility_form_8_event" }), settings, ME))
      .not.toBeNull();
  });

  it("never wipes a value הגדרות has not been given", () => {
    const empty = { ...settings, idNumber: "", accessibilityServiceRegistry: "" };
    const patch = form8IdentitySync(
      report({ form8ExpertId: "028702819", form8ServiceRegistryName: "מורשה שירות" }),
      empty as ConsultantSettings, ME);
    expect(patch).not.toHaveProperty("form8ExpertId");
    expect(patch).not.toHaveProperty("form8ServiceRegistryName");
  });

  it("does nothing without a signed-in account", () => {
    expect(form8IdentitySync(report(), settings, "")).toBeNull();
  });
});

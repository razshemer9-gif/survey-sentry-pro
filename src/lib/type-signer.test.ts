import { describe, expect, it } from "vitest";
import { withTypeSigner } from "./type-signer";
import { DEFAULT_SETTINGS, type ConsultantSettings } from "./types";

const dor: ConsultantSettings = {
  ...DEFAULT_SETTINGS, consultantName: "דור כובני", phone: "050-1111111", email: "dor@x", idNumber: "1", address: "א", yearsExperience: "2",
  reportFormats: {
    education_safety: { surveyType: "education_safety", professionalName: "יוסי שמר", signerPhone: "052-2222222", signerEmail: "yossi@x", signerIdNumber: "2", signerAddress: "ב", signerYearsExperience: "15" },
    general_safety: { surveyType: "general_safety", professionalName: "יוסי שמר" },
  },
};

describe("type-signer", () => {
  it("prints מוס\"ח with the signer this type's settings name", () => {
    expect(withTypeSigner("education_safety", dor)).toMatchObject({
      consultantName: "יוסי שמר", phone: "052-2222222", email: "yossi@x", idNumber: "2", address: "ב", yearsExperience: "15",
    });
  });
  it("leaves every other type with the person's own details", () => {
    expect(withTypeSigner("general_safety", dor)).toBe(dor);
  });
  it("fills what the type leaves empty with the person's own", () => {
    const s = { ...dor, reportFormats: { playground_1498: { surveyType: "playground_1498" as const, professionalName: "יוסי שמר" } } };
    expect(withTypeSigner("playground_1498", s)).toMatchObject({ consultantName: "יוסי שמר", phone: "050-1111111" });
  });
});

import { describe, expect, it } from "vitest";
import { withTypeSigner, signerUnknown } from "./type-signer";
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

describe("settings kept on the device from before the signer was filled in", () => {
  const old: ConsultantSettings = { ...DEFAULT_SETTINGS, consultantName: "דור כובני", reportFormats: { welfare_inspection: { surveyType: "welfare_inspection" } } };
  const filled: ConsultantSettings = { ...old, reportFormats: { welfare_inspection: { surveyType: "welfare_inspection", professionalName: "יוסי שמר" } } };

  it("are not enough to print a type that has its own signer", () => {
    for (const type of ["welfare_inspection", "education_safety", "playground_1498"] as const) {
      expect(signerUnknown(type, old, "cache", false)).toBe(true);
    }
  });

  it("are enough offline once they name the signer, and for any other type", () => {
    expect(signerUnknown("welfare_inspection", filled, "cache", false)).toBe(false);
    expect(signerUnknown("general_safety", old, "cache", false)).toBe(false);
  });

  it("do not hold up the server's own answer, nor the owner's account", () => {
    expect(signerUnknown("welfare_inspection", old, "server", false)).toBe(false);
    expect(signerUnknown("welfare_inspection", old, "cache", true)).toBe(false);
  });
});

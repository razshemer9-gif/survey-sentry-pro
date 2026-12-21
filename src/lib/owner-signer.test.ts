import { describe, expect, it } from "vitest";
import { withOwnerSigner } from "./owner-signer";
import { ConsultantSettings, DEFAULT_SETTINGS } from "./types";

const ofir: ConsultantSettings = {
  ...DEFAULT_SETTINGS,
  consultantName: "אופיר דדון",
  phone: "050-1111111",
  reportFormats: {
    education_safety: { surveyType: "education_safety", signatureImage: "data:ofir", professionalName: "אופיר" },
    general_safety: { surveyType: "general_safety", signatureImage: "data:ofir-general" },
  },
};
const yossi = {
  companyName: "שמר בטיחות",
  consultantName: "יוסי שמר",
  phone: "050-2222222",
  license: "1806",
  reportFormats: {
    education_safety: {
      surveyType: "education_safety" as const,
      signatureImage: "data:yossi",
      licenseNumber: "536.10.15.12",
      professionalRole: "עורך מבדקים במוסדות חינוך",
    },
  },
};

describe("owner-signer — a מוס\"ח report goes out in the owner's name", () => {
  it("prints the owner's name, details and stamp on an education_safety report", () => {
    const s = withOwnerSigner({ surveyType: "education_safety" }, ofir, yossi);
    expect(s.consultantName).toBe("יוסי שמר");
    expect(s.phone).toBe("050-2222222");
    expect(s.companyName).toBe("שמר בטיחות");
    const fmt = s.reportFormats!.education_safety!;
    expect(fmt.signatureImage).toBe("data:yossi");
    expect(fmt.licenseNumber).toBe("536.10.15.12");
    expect(fmt.professionalName).toBe("יוסי שמר");
    // The author's other report types are left as they are.
    expect(s.reportFormats!.general_safety!.signatureImage).toBe("data:ofir-general");
  });

  it("leaves every other report type with its author's settings", () => {
    expect(withOwnerSigner({ surveyType: "general_safety" }, ofir, yossi)).toBe(ofir);
  });

  it("changes nothing when the owner's details have not arrived", () => {
    expect(withOwnerSigner({ surveyType: "education_safety" }, ofir, null)).toBe(ofir);
  });
});

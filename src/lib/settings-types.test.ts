import { describe, expect, it } from "vitest";
import { isTypeConfigured, labelForType, SETTINGS_TYPES, typeFacts } from "./settings-types";
import { ConsultantSettings } from "./types";

const base = { reportFormats: {} } as unknown as ConsultantSettings;
const withFormat = (type: string, block: Record<string, unknown>) =>
  ({ reportFormats: { [type]: { surveyType: type, ...block } } }) as unknown as ConsultantSettings;

describe("which survey types say 'לא הוגדר'", () => {
  it("a type with nothing at all", () => {
    expect(isTypeConfigured(base, "accessibility")).toBe(false);
    expect(isTypeConfigured(null, "accessibility")).toBe(false);
  });

  it("a block that holds only its own name", () => {
    // Opening a type's screen creates the block; that must not make it look set.
    expect(isTypeConfigured(withFormat("accessibility", {}), "accessibility")).toBe(false);
  });

  it("a block whose values are all empty", () => {
    expect(isTypeConfigured(withFormat("accessibility", { professionalRole: "  " }), "accessibility")).toBe(false);
  });

  it("a stamp counts", () => {
    expect(isTypeConfigured(withFormat("accessibility", { signatureImage: "data:," }), "accessibility")).toBe(true);
  });

  it("a role counts", () => {
    expect(isTypeConfigured(withFormat("risk_survey", { professionalRole: "מהנדס בטיחות" }), "risk_survey")).toBe(true);
  });

  it("a list of terms counts, and an empty list does not", () => {
    expect(isTypeConfigured(withFormat("element_stability", { stabilityTermsDefault: ["א"] }), "element_stability")).toBe(true);
    expect(isTypeConfigured(withFormat("element_stability", { stabilityTermsDefault: [] }), "element_stability")).toBe(false);
  });

  it("a switch turned off counts — somebody chose it", () => {
    expect(isTypeConfigured(withFormat("element_stability", { showFooter: false }), "element_stability")).toBe(true);
  });

  it("one type being set says nothing about another", () => {
    const s = withFormat("accessibility", { signatureImage: "data:," });
    expect(isTypeConfigured(s, "accessibility")).toBe(true);
    expect(isTypeConfigured(s, "welfare_inspection")).toBe(false);
  });
});

describe("טופס 8's registrations", () => {
  it("count as setting the type, though they are held on the account", () => {
    const s = { reportFormats: {}, accessibilityMatosRegistration: "52521" } as unknown as ConsultantSettings;
    expect(isTypeConfigured(s, "accessibility_form_8")).toBe(true);
    expect(isTypeConfigured(s, "accessibility")).toBe(false);
  });

  it("show on its card, and only on its card", () => {
    const s = {
      reportFormats: {},
      accessibilityMatosRegistration: "52521",
      accessibilityServiceRegistry: 'מורשה נגישות שירות',
    } as unknown as ConsultantSettings;
    expect(typeFacts(s, "accessibility_form_8")).toEqual([
      { label: 'מתו"ס', value: "52521" },
      { label: "פנקס שירות", value: "מורשה נגישות שירות" },
    ]);
    expect(typeFacts(s, "accessibility")).toEqual([]);
  });
});

describe("what a type's card lists", () => {
  it("nothing, when nothing is set", () => {
    expect(typeFacts(base, "risk_survey")).toEqual([]);
    expect(typeFacts(null, "risk_survey")).toEqual([]);
  });

  it("the licence number only on the types that print it", () => {
    const s = {
      reportFormats: {
        general_safety: { surveyType: "general_safety", licenseNumber: "123" },
        risk_survey: { surveyType: "risk_survey", licenseNumber: "456" },
        element_stability: { surveyType: "element_stability", licenseNumber: "789" },
      },
    } as unknown as ConsultantSettings;
    expect(typeFacts(s, "general_safety")).toContainEqual({ label: "רישיון", value: "123" });
    expect(typeFacts(s, "risk_survey")).toContainEqual({ label: "רישיון", value: "456" });
    expect(typeFacts(s, "element_stability").some((f) => f.label === "רישיון")).toBe(false);
  });

  it("the old shared licence number, where a type has none of its own", () => {
    const s = { reportFormats: {}, license: "999" } as unknown as ConsultantSettings;
    expect(typeFacts(s, "accessibility")).toEqual([{ label: "רישיון", value: "999" }]);
  });

  it("the welfare particulars, in words", () => {
    const s = {
      yearsExperience: "10",
      reportFormats: { welfare_inspection: { surveyType: "welfare_inspection", professionalRole: "ממונה על הבטיחות" } },
    } as unknown as ConsultantSettings;
    expect(typeFacts(s, "welfare_inspection")).toEqual([
      { label: "תפקיד", value: "ממונה על הבטיחות" },
      { label: "ותק", value: "10 שנים" },
    ]);
  });
});

describe("the list itself", () => {
  it("covers every survey type the editor can create", () => {
    expect(SETTINGS_TYPES).toHaveLength(9);
    expect(new Set(SETTINGS_TYPES.map((t) => t.id)).size).toBe(9);
  });

  it("names a type, and falls back to the id rather than showing nothing", () => {
    expect(labelForType("welfare_inspection")).toBe("מבדק רווחה");
    expect(labelForType("accessibility_form_8_event")).toBe("accessibility_form_8_event");
  });
});

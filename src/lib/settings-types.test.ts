import { describe, expect, it } from "vitest";
import { COMPANY_TEMPLATE_TYPES, isTypeConfigured, labelForType, LICENSE_TYPES, SETTINGS_TYPES, typeFacts, usesCredentials } from "./settings-types";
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

  it("the licence number only on a form that is not the company's own", () => {
    const s = {
      license: "999",
      reportFormats: {
        education_safety: { surveyType: "education_safety", licenseNumber: "123" },
        general_safety: { surveyType: "general_safety", licenseNumber: "456" },
        accessibility: { surveyType: "accessibility", licenseNumber: "789" },
      },
    } as unknown as ConsultantSettings;
    expect(typeFacts(s, "education_safety")).toContainEqual({ label: "רישיון", value: "123" });
    expect(typeFacts(s, "general_safety").some((f) => f.label === "רישיון")).toBe(false);
    expect(typeFacts(s, "accessibility").some((f) => f.label === "רישיון")).toBe(false);
    expect(typeFacts(s, "risk_survey").some((f) => f.label === "רישיון")).toBe(false);
  });

  it("no role on the company's own templates, even one typed before the rule", () => {
    const s = {
      reportFormats: {
        accessibility: { surveyType: "accessibility", professionalRole: 'מורשה נגישות מתו"ס' },
        education_safety: { surveyType: "education_safety", professionalRole: "עורך מבדקים" },
      },
    } as unknown as ConsultantSettings;
    expect(typeFacts(s, "accessibility")).toEqual([]);
    expect(typeFacts(s, "education_safety")).toEqual([{ label: "תפקיד", value: "עורך מבדקים" }]);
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
    expect(SETTINGS_TYPES).toHaveLength(12);
    expect(new Set(SETTINGS_TYPES.map((t) => t.id)).size).toBe(12);
  });

  it("names a type, and falls back to the id rather than showing nothing", () => {
    expect(labelForType("welfare_inspection")).toBe("מבדק רווחה");
    expect(labelForType("accessibility_form_8_event")).toBe("accessibility_form_8_event");
  });
});

describe("which types ask for a role, certification and licence number", () => {
  it("not the company's own templates — the stamp carries them", () => {
    for (const t of ["accessibility", "element_stability", "risk_survey", "general_safety", "safety_controller", "bus_stop_accessibility"] as const) {
      expect(usesCredentials(t)).toBe(false);
    }
    // A report saved before types existed is נגישות.
    expect(usesCredentials(undefined)).toBe(false);
  });

  it("the forms that belong to the state or an organisation are left as they were", () => {
    for (const t of ["welfare_inspection", "education_safety", "accessibility_form_8", "accessibility_form_8_event"] as const) {
      expect(usesCredentials(t)).toBe(true);
      expect(COMPANY_TEMPLATE_TYPES).not.toContain(t);
    }
  });

  it("no company template is asked for a licence number", () => {
    expect(LICENSE_TYPES.filter((t) => COMPANY_TEMPLATE_TYPES.includes(t))).toEqual([]);
    expect(LICENSE_TYPES).toContain("education_safety");
  });
});

describe("טופס 8ב in הגדרות", () => {
  it("has a row under its full name that shows טופס 8's settings", async () => {
    const { SETTINGS_TYPES, settingsSourceType, isTypeConfigured } = await import("./settings-types");
    expect(SETTINGS_TYPES.find((t) => t.id === "accessibility_form_8b")?.label)
      .toBe("טופס 8 ב - אישור נגישות לרישוי עסקים");
    expect(settingsSourceType("accessibility_form_8b")).toBe("accessibility_form_8");
    const s = { reportFormats: { accessibility_form_8: { surveyType: "accessibility_form_8", matosSignatureImage: "data:,M" } } } as never;
    expect(isTypeConfigured(s, "accessibility_form_8b")).toBe(isTypeConfigured(s, "accessibility_form_8"));
  });
});

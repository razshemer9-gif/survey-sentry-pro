import { describe, expect, it } from "vitest";
import { isTypeConfigured, labelForType, SETTINGS_TYPES } from "./settings-types";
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

describe("the list itself", () => {
  it("covers every survey type the editor can create", () => {
    expect(SETTINGS_TYPES).toHaveLength(7);
    expect(new Set(SETTINGS_TYPES.map((t) => t.id)).size).toBe(7);
  });

  it("names a type, and falls back to the id rather than showing nothing", () => {
    expect(labelForType("welfare_inspection")).toBe("מבדק רווחה");
    expect(labelForType("accessibility_form_8_event")).toBe("accessibility_form_8_event");
  });
});

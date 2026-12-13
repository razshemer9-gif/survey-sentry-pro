import { describe, expect, it } from "vitest";
import { matosSignature, stampsForScope } from "./report-signature";
import { ConsultantSettings } from "./types";

const S = "service", M = "matos";

describe("stamps by the certifications a report covers", () => {
  it("prints both for both", () => {
    expect(stampsForScope({ matos: true, service: true }, S, M)).toEqual([S, M]);
  });
  it("prints only the מתו\"ס stamp for מתו\"ס", () => {
    expect(stampsForScope({ matos: true, service: false }, S, M)).toEqual([M]);
  });
  it("prints only the שירות stamp for שירות", () => {
    expect(stampsForScope({ matos: false, service: true }, S, M)).toEqual([S]);
  });
  it("prints the one stamp there is when no מתו\"ס stamp is set", () => {
    expect(stampsForScope({ matos: true, service: false }, S, undefined)).toEqual([S]);
    expect(stampsForScope({ matos: true, service: true }, S, undefined)).toEqual([S]);
  });
  it("takes the מתו\"ס stamp from either accessibility screen", () => {
    const s = { reportFormats: { accessibility: { surveyType: "accessibility", matosSignatureImage: M } } } as unknown as ConsultantSettings;
    expect(matosSignature(s, "accessibility_form_8")).toBe(M);
    expect(matosSignature(s, "accessibility")).toBe(M);
  });
});

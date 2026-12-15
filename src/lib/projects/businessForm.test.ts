import { describe, expect, it } from "vitest";
import { cleanBusiness, isBusiness } from "./businessForm";
import { businessSteps, wizardSteps } from "./wizard";

describe("business-licence form (15.12.2026)", () => {
  it("is the form of a business_license project", () => {
    expect(isBusiness({ type_code: "business_license" })).toBe(true);
    expect(isBusiness({ type_code: "storage" })).toBe(false);
  });
  it("sends only the business keys, only what was answered", () => {
    const out = cleanBusiness({
      form: "business", gush: " 123 ", business_kind: "אולם", occupancy: 450, area_m2: 620.5, floors: 2,
      sprinklers: "yes", detectors: "unknown", pa_system: "no", hydrant: "you_place", staging_area: "marked",
      units: 3, location: "roof", client_number: "12",
    } as never);
    expect(out).toEqual({
      form: "business", gush: "123", business_kind: "אולם", occupancy: 450, area_m2: 620.5, floors: 2,
      sprinklers: "yes", detectors: "unknown", pa_system: "no", hydrant: "you_place", staging_area: "marked",
    });
  });
  it("drops a half-typed number", () => {
    expect(cleanBusiness({ form: "business", occupancy: 0, floors: 1.5 } as never)).toEqual({ form: "business" });
  });
  it("has its own screens", () => {
    expect(wizardSteps({ form: "business" }, null).map((s) => s.id)).toEqual(businessSteps().map((s) => s.id));
    expect(businessSteps().map((s) => s.id).slice(0, 4)).toEqual(["bl_site", "bl_client", "bl_business", "bl_systems"]);
  });
});

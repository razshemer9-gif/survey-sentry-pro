import { describe, expect, it } from "vitest";
import { areaTotal, cleanBusiness, isBusiness } from "./businessForm";
import { businessSteps, wizardSteps } from "./wizard";

describe("business-licence form = the template's data sheet (15.12.2026)", () => {
  it("is the form of a business_license project", () => {
    expect(isBusiness({ type_code: "business_license" })).toBe(true);
    expect(isBusiness({ type_code: "storage" })).toBe(false);
  });
  it("sends only the sheet's keys, only what was answered", () => {
    const out = cleanBusiness({
      form: "business", licence_file_no: " 1002004231 ", gush: "8149", helka: "131", business_kind: "היכל תרבות",
      floor_in_building: "קרקע וא'", building_floors: 2, area_m2: 1279.5, occupancy: 420, owner_name: "עיריית כפר יונה",
      client_number: "500201686", owner_phone: "09-8971138", units: 3, sprinklers: "yes",
      areas: [{ floor: "קרקע", use: "מבואה", area: 237.8, vent: "mechanical" }, {}],
    } as never);
    expect(out).toEqual({
      form: "business", licence_file_no: "1002004231", gush: "8149", helka: "131", business_kind: "היכל תרבות",
      floor_in_building: "קרקע וא'", building_floors: 2, area_m2: 1279.5, occupancy: 420, owner_name: "עיריית כפר יונה",
      client_number: "500201686", owner_phone: "09-8971138",
      areas: [{ floor: "קרקע", use: "מבואה", area: 237.8, vent: "mechanical" }],
    });
  });
  it("drops a half-typed number or phone", () => {
    expect(cleanBusiness({ form: "business", occupancy: 0, building_floors: 1.5, owner_phone: "05" } as never)).toEqual({ form: "business" });
  });
  it("adds up the area table", () => {
    expect(areaTotal([{ area: 237.8 }, { area: 41.4 }, {}])).toBe(279.2);
    expect(areaTotal([])).toBeNull();
  });
  it("has the sheet's screens", () => {
    expect(wizardSteps({ form: "business" }, null).map((s) => s.id)).toEqual(businessSteps().map((s) => s.id));
    expect(businessSteps().map((s) => s.id).slice(0, 6)).toEqual(["bl_business", "bl_address", "base", "bl_data", "bl_owner", "bl_areas"]);
  });
});

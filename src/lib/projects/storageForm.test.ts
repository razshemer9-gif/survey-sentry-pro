import { describe, expect, it } from "vitest";
import { cleanStorage, isStorage, totalKwh } from "./storageForm";
import { stepStatus, storageSteps, wizardSteps } from "./wizard";

const base = { title: "TEST אתר", site_address: null, event_date: null, expected_attendance: null, notes: null };

describe("storage form", () => {
  it("knows a storage project by its type", () => {
    expect(isStorage({ type_code: "storage" })).toBe(true);
    expect(isStorage({ type_code: "mass_event" })).toBe(false);
  });

  it("sends only the storage keys, trimmed, and only what was answered", () => {
    expect(cleanStorage({ form: "storage", gush: " 1234 ", helka: "", stage: "yes", products: { plan: true } })).toEqual({ form: "storage", gush: "1234" });
  });

  it("keeps 'unknown' for the system and the hydrant", () => {
    expect(cleanStorage({ form: "storage", units: "unknown", kwh_per_unit: "unknown", location: "unknown", hydrant: "unknown" }))
      .toEqual({ form: "storage", units: "unknown", kwh_per_unit: "unknown", location: "unknown", hydrant: "unknown" });
  });

  it("holds back a value the database would refuse while it is still typed", () => {
    expect(cleanStorage({ form: "storage", client_number: "51", units: 0, kwh_per_unit: 0 })).toEqual({ form: "storage" });
    expect(cleanStorage({ form: "storage", client_number: "510000000", units: 2, kwh_per_unit: 261 }))
      .toEqual({ form: "storage", client_number: "510000000", units: 2, kwh_per_unit: 261 });
    expect(cleanStorage({ form: "storage", units: 1.5 })).toEqual({ form: "storage" });
  });

  it("drops a place the form does not offer", () => {
    expect(cleanStorage({ form: "storage", location: "basement" as never })).toEqual({ form: "storage" });
    expect(cleanStorage({ form: "storage", location: "roof" })).toEqual({ form: "storage", location: "roof" });
  });

  it("totals the kWh only when both numbers are known", () => {
    expect(totalKwh({ units: 2, kwh_per_unit: 261 })).toBe(522);
    expect(totalKwh({ units: "unknown", kwh_per_unit: 261 })).toBeNull();
    expect(totalKwh({})).toBeNull();
  });

  it("has its own wizard screens, without the event's", () => {
    const ids = wizardSteps({ form: "storage" }, null).map((s) => s.id);
    expect(ids).toEqual(storageSteps().map((s) => s.id));
    // The map and base plan right after the place (owner, 19.12.2026).
    expect(ids).toEqual(["st_site", "base", "st_client", "st_system", "st_hydrant", "instructions", "notes"]);
    expect(ids).not.toContain("dates");
  });

  it("shows how complete each screen is", () => {
    expect(stepStatus("st_system", { form: "storage" }, base).state).toBe("empty");
    expect(stepStatus("st_system", { form: "storage", units: 2 }, base).state).toBe("partial");
    const done = stepStatus("st_system", { form: "storage", units: 2, kwh_per_unit: "unknown", location: "roof" }, base);
    expect(done).toEqual({ state: "done", unknown: 1 });
  });
});

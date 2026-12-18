import { describe, expect, it } from "vitest";
import type { EventDetails } from "./api";
import {
  cleanV2, dayNightOf, exitsRequired, exitsShort, firstDate, neededParties, nextElementId, suggestedLicensing, toggleFacility, withGenerators,
} from "./eventForm";

const both: EventDetails = { form: 2, products: { plan: true, binder: true } };

describe("event form v2 logic", () => {
  it("gives the next free id and never reuses one in the list", () => {
    expect(nextElementId([], "stage")).toBe("ST-1");
    expect(nextElementId([{ id: "ST-1", type: "stage" }, { id: "ST-3", type: "stage" }], "stage")).toBe("ST-2");
    expect(nextElementId([{ id: "ST-1", type: "stage" }], "led")).toBe("LED-1");
  });

  it("adds the first row with a facility, removes its rows without it, and 'none' stands alone", () => {
    let d = toggleFacility(both, "stage", true);
    expect(d.facilities).toEqual(["stage"]);
    expect(d.elements).toEqual([{ id: "ST-1", type: "stage" }]);
    d = toggleFacility(d, "led", true);
    expect(d.facilities).toEqual(["stage", "led"]);
    d = toggleFacility(d, "stage", false);
    expect(d.elements?.map((e) => e.id)).toEqual(["LED-1"]);
    d = toggleFacility(d, "none", true);
    expect(d.facilities).toEqual(["none"]);
    expect(d.elements).toEqual([]);
    d = toggleFacility(d, "food", true);
    expect(d.facilities).toEqual(["food"]);
  });

  it("suggests day / night only from two known hours", () => {
    expect(dayNightOf("10:00", "16:00")).toBe("day");
    expect(dayNightOf("20:00", "02:00")).toBe("night");
    expect(dayNightOf("16:00", "23:00")).toBe("both");
    expect(dayNightOf("16:00", undefined)).toBeNull();
  });

  it("suggests licensing items, never by default, and nothing without an answer", () => {
    expect(suggestedLicensing({ form: 2 }, null)).toEqual([]);
    expect(suggestedLicensing({ form: 2, facilities: ["food", "luna"], bar: "yes" }, 600)).toEqual(["7.7ה", "7.7י", "4.8", "7.10ב"]);
    expect(suggestedLicensing({ form: 2, bar: "unknown" }, 100)).toEqual([]);
  });

  it("requires one mandatory number of exits, no second formula", () => {
    expect(exitsRequired(null)).toBeNull();
    expect(exitsRequired(0)).toBeNull();
    expect(exitsRequired(800)).toBe(2);
    expect(exitsRequired(1000)).toBe(2);
    expect(exitsRequired(1001)).toBe(3);
    expect(exitsRequired(2000)).toBe(3);
    expect(exitsRequired(3000)).toBe(4);
    expect(exitsRequired(5000)).toBe(6);
  });

  it("says when fewer exits are planned than required", () => {
    expect(exitsShort(3000, 3)).toEqual({ planned: 3, required: 4 });
    expect(exitsShort(3000, 4)).toBeNull();
    expect(exitsShort(3000, "unknown")).toBeNull();
    expect(exitsShort(3000, undefined)).toBeNull();
    expect(exitsShort(null, 1)).toBeNull();
  });

  it("asks for the binder's officials only with a binder", () => {
    expect(neededParties({ form: 2, products: { plan: true } }, 5000)).toEqual(["producer"]);
    const r = neededParties({ ...both, generators: 2, activities: ["fireworks"], elements: [{ id: "ST-1", type: "stage" }] }, 1500);
    expect(r).toEqual(["producer", "licensee", "event_manager", "security_manager", "structural_engineer", "electrical_inspector",
      "generator_operator", "pyro_laser", "medical"]);
    expect(neededParties({ ...both, generators: "unknown" }, 200)).not.toContain("generator_operator");
  });

  it("keeps one marked answer per generator, for a plan only", () => {
    const d = withGenerators({ ...both, generators_marked: ["yes", "no", "yes"] }, 2);
    expect(d.generators_marked).toEqual(["yes", "no"]);
    expect(withGenerators({ form: 2, products: { binder: true }, generators_marked: ["yes"] }, 2).generators_marked).toBeUndefined();
    expect(withGenerators(both, "unknown").generators_marked).toBeUndefined();
  });

  it("sends only answers: empty is dropped, 'unknown' and 0 are kept, other products' fields go", () => {
    const out = cleanV2({
      form: 2, products: { plan: true }, gate_open: "18:00", audience_profile: ["families"], entry: "free", onsite_sales: "yes",
      seats: "no", seats_count: 5, generators: 0, generators_marked: ["yes"], bar: "unknown", exits: "unknown",
      hours: { from: "", to: "" }, licensing: [], uses: "  ",
      elements: [{ id: "ST-1", type: "stage", length: 10, width: "unknown", height: undefined, notes: "" }],
    } as unknown as EventDetails);
    expect(out).toEqual({
      form: 2, products: { plan: true }, entry: "free", seats: "no", generators: 0, bar: "unknown", exits: "unknown",
      elements: [{ id: "ST-1", type: "stage", length: 10, width: "unknown" }],
    });
  });

  it("sends the generators' answers only in order, so an answer never moves to another generator", () => {
    const out = cleanV2({ ...both, generators: 3, generators_marked: [undefined as never, "yes", "no"] });
    expect(out.generators_marked).toBeUndefined();
    expect(cleanV2({ ...both, generators: 3, generators_marked: ["no", undefined as never, "yes"] }).generators_marked).toEqual(["no"]);
  });

  it("takes the project's first date by the date mode", () => {
    expect(firstDate({ date_mode: "multi", dates: ["2027-05-03", "2027-05-01"] }, null)).toBe("2027-05-01");
    expect(firstDate({ date_mode: "multi_year" }, "2027-01-01")).toBeNull();
    expect(firstDate({ date_mode: "range" }, "2027-02-02")).toBe("2027-02-02");
  });
});

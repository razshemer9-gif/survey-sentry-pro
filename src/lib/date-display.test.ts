import { describe, expect, it } from "vitest";
import { formatDateIL } from "./date-display";

describe("a date as it reads on screen", () => {
  it("day, month, year", () => {
    expect(formatDateIL("2026-11-30")).toBe("30/11/2026");
  });

  it("keeps the leading zeros, so a column of dates lines up", () => {
    expect(formatDateIL("2026-03-05")).toBe("05/03/2026");
  });

  it("with the time, when the field holds one", () => {
    expect(formatDateIL("2026-11-30T18:05")).toBe("30/11/2026 18:05");
  });

  it("a month on its own, in words", () => {
    expect(formatDateIL("2026-12")).toBe("דצמבר 2026");
    expect(formatDateIL("2027-01")).toBe("ינואר 2027");
  });

  it("nothing for nothing", () => {
    expect(formatDateIL("")).toBe("");
    expect(formatDateIL(undefined)).toBe("");
    expect(formatDateIL(null)).toBe("");
  });

  it("anything it does not recognise, as it was", () => {
    expect(formatDateIL("30.11.2026")).toBe("30.11.2026");
  });
});

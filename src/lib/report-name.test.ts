import { describe, expect, it } from "vitest";
import { reportDisplayName, reportDisplayNameOr } from "./report-name";

/**
 * Naming a report in a list.
 *
 * 23 of the 24 טופס 8 forms on this deployment showed as "דוח ללא שם",
 * because the list read one field and that form fills another. These tests
 * are about the fields it reads now and the order it reads them in.
 */

describe("naming a report", () => {
  it("uses the place, as every other survey type fills it", () => {
    expect(reportDisplayName({ placeName: "בית ספר הדקל" })).toBe("בית ספר הדקל");
  });

  it("uses the business a טופס 8 was written about", () => {
    expect(reportDisplayName({ form8BusinessName: "מסעדת הנמל" })).toBe("מסעדת הנמל");
  });

  it("uses the event where the form is for one", () => {
    expect(reportDisplayName({ form8EventName: "פסטיבל אור ראשון" })).toBe("פסטיבל אור ראשון");
  });

  it("falls back to the authority the form was filed with", () => {
    expect(reportDisplayName({ form8LocalAuthority: "עיריית נס ציונה" })).toBe("עיריית נס ציונה");
  });

  it("prefers the place over everything, where there is one", () => {
    expect(reportDisplayName({
      placeName: "בית ספר הדקל",
      form8BusinessName: "מסעדת הנמל",
      form8LocalAuthority: "עיריית נס ציונה",
    })).toBe("בית ספר הדקל");
  });

  it("prefers the business over the authority", () => {
    // The authority is who it was sent to, not what it is about. It is the
    // last resort precisely because every form filed with one shares it.
    expect(reportDisplayName({
      form8BusinessName: "מסעדת הנמל",
      form8LocalAuthority: "עיריית נס ציונה",
    })).toBe("מסעדת הנמל");
  });

  it("ignores a field holding nothing but spaces", () => {
    expect(reportDisplayName({ placeName: "   ", form8BusinessName: "מסעדת הנמל" }))
      .toBe("מסעדת הנמל");
  });

  it("trims what it returns", () => {
    expect(reportDisplayName({ placeName: "  בית ספר הדקל  " })).toBe("בית ספר הדקל");
  });

  it("says nothing rather than something invented", () => {
    expect(reportDisplayName({})).toBe("");
    expect(reportDisplayName(null)).toBe("");
    expect(reportDisplayName(undefined)).toBe("");
  });
});

describe("the words shown when there is no name", () => {
  it("is the caller's, because a row and a toast word it differently", () => {
    expect(reportDisplayNameOr({}, "דוח ללא שם")).toBe("דוח ללא שם");
    expect(reportDisplayNameOr({}, "ללא שם")).toBe("ללא שם");
  });

  it("is not used when there is a name", () => {
    expect(reportDisplayNameOr({ form8BusinessName: "מסעדת הנמל" }, "דוח ללא שם"))
      .toBe("מסעדת הנמל");
  });
});

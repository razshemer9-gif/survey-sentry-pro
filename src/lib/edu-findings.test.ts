import { describe, expect, it } from "vitest";
import { EDU_FINDINGS, eduFindingItems, eduFindingLabel } from "./edu-findings";

describe("edu-findings — סקר בטיחות מוסדות חינוך", () => {
  it("carries the owner's sixteen findings, each with its clause", () => {
    expect(EDU_FINDINGS).toHaveLength(16);
    expect(new Set(EDU_FINDINGS.map((f) => f.clause)).size).toBe(16);
  });

  it("lands each finding in the PDF's columns: area, clause, requirement", () => {
    const it0 = eduFindingItems().find((i) => i.clause === "5.21")!;
    expect(it0.title).toBe("דלתות");
    expect(it0.notes).toBe("מגיני אצבעות");
  });

  it("names a finding the way the list words it", () => {
    expect(eduFindingLabel({ title: "דלתות", clause: "5.21", notes: "מגיני אצבעות" })).toBe("5.21 מגיני אצבעות - דלתות");
    expect(eduFindingLabel({ title: "שבר בספסל", notes: "" })).toBe("שבר בספסל");
  });
});

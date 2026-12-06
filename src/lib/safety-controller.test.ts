import { describe, expect, it } from "vitest";
import { newReport } from "./storage";
import {
  SAFETY_CONTROLLER_CHECKLIST,
  SAFETY_CONTROLLER_EXTRA_TOPIC,
  safetyControllerExtraItem,
  safetyControllerExtras,
  safetyControllerGroups,
  safetyControllerItems,
  safetyControllerPrefill,
  safetyControllerStatus,
} from "./safety-controller";
import { DEFAULT_SETTINGS } from "./types";

describe("בקר בטיחות", () => {
  it("opens on the form's table, every row under its topic", () => {
    const r = newReport("safety_controller");
    expect(r.items).toHaveLength(SAFETY_CONTROLLER_CHECKLIST.length);
    expect(r.items.every((it) => it.topic && it.title)).toBe(true);
    expect(safetyControllerExtras(r.items)).toEqual([]);
  });

  it("groups consecutive rows of a topic, and keeps a topic that returns as its own group", () => {
    const groups = safetyControllerGroups(safetyControllerItems());
    expect(groups[0].topic).toBe("ניהול סיכונים");
    expect(groups[0].items).toHaveLength(7);
    expect(groups.filter((g) => g.topic === "תוכניות הנדסיות")).toHaveLength(2);
    expect(groups.reduce((n, g) => n + g.items.length, 0)).toBe(SAFETY_CONTROLLER_CHECKLIST.length);
  });

  it("keeps rows the controller adds apart from the form's", () => {
    const extra = safetyControllerExtraItem();
    const items = [...safetyControllerItems(), extra];
    expect(extra.topic).toBe(SAFETY_CONTROLLER_EXTRA_TOPIC);
    expect(safetyControllerExtras(items)).toEqual([extra]);
    expect(safetyControllerGroups(items).some((g) => g.topic === SAFETY_CONTROLLER_EXTRA_TOPIC)).toBe(false);
  });

  it("takes the inspector's name and this type's logo from settings", () => {
    const settings = {
      ...DEFAULT_SETTINGS,
      consultantName: " דנה כהן ",
      reportFormats: { safety_controller: { surveyType: "safety_controller" as const, companyLogo: "data:image/png;base64,x" } },
    };
    expect(safetyControllerPrefill(settings)).toEqual({
      safetyControllerInspector: "דנה כהן",
      safetyControllerLogo: "data:image/png;base64,x",
    });
    expect(safetyControllerPrefill(DEFAULT_SETTINGS)).toEqual({});
    expect(safetyControllerPrefill(null)).toEqual({});
  });

  it("leaves every line unjudged until somebody marks it", () => {
    const [a] = safetyControllerItems();
    expect(safetyControllerStatus(a)).toBeUndefined();
    expect(safetyControllerStatus({ ...a, status: "compliant" })).toBe("compliant");
    expect(safetyControllerStatus({ ...a, status: "non_compliant" })).toBe("non_compliant");
    expect(safetyControllerStatus({ ...a, status: "not_applicable" })).toBeUndefined();
  });
});

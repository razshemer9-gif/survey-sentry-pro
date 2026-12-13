import { describe, expect, it, vi } from "vitest";
import { loadSettingsForReports, settingsAccountFor } from "./report-author-settings";
import { ConsultantSettings, DEFAULT_SETTINGS } from "./types";

const OWNER = "user-owner";
const ZIV = "user-ziv";
const DOR = "user-dor";

describe("whose הגדרות a report is printed with", () => {
  it("the author's, when the owner opens an employee's report", () => {
    expect(settingsAccountFor({ ownerId: ZIV }, OWNER, "owner")).toBe(ZIV);
  });

  it("one's own, for one's own report", () => {
    expect(settingsAccountFor({ ownerId: ZIV }, ZIV, "employee")).toBe(ZIV);
    expect(settingsAccountFor({ ownerId: OWNER }, OWNER, "owner")).toBe(OWNER);
  });

  it("the viewer's own for a report not yet stamped with an owner", () => {
    expect(settingsAccountFor({ ownerId: undefined }, OWNER, "owner")).toBe(OWNER);
  });

  it("an admin cannot read another account's settings, so keeps their own", () => {
    expect(settingsAccountFor({ ownerId: ZIV }, "user-admin", "admin")).toBe("user-admin");
    expect(settingsAccountFor({ ownerId: ZIV }, "user-admin", null)).toBe("user-admin");
  });
});

describe("settings for several reports at once", () => {
  it("gives each report its author's, reading each account once", async () => {
    const load = vi.fn(async (id: string) => ({ ...DEFAULT_SETTINGS, consultantName: id }) as ConsultantSettings);
    const map = await loadSettingsForReports(
      [{ id: "a", ownerId: ZIV }, { id: "b", ownerId: DOR }, { id: "c", ownerId: ZIV }, { id: "d", ownerId: OWNER }],
      OWNER, "owner", load,
    );
    expect(map.get("a")).toMatchObject({ accountId: ZIV, settings: { consultantName: ZIV } });
    expect(map.get("b")?.settings.consultantName).toBe(DOR);
    expect(map.get("c")?.settings.consultantName).toBe(ZIV);
    expect(map.get("d")?.accountId).toBe(OWNER);
    expect(load).toHaveBeenCalledTimes(3);
  });
});

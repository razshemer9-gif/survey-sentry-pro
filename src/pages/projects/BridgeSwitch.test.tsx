import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const api = vi.hoisted(() => ({
  bridgeStatus: vi.fn(async () => ({ on: true, changed_at: null, seen_at: new Date().toISOString() })),
  setBridgeLaunch: vi.fn(async () => undefined),
  setBridgeComputer: vi.fn(async () => undefined),
}));
vi.mock("@/lib/projects/api", () => api);
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
import { BridgeSwitch, checkedInRecently, computerStateText, drawingNow, seenText } from "./BridgeSwitch";

const show = () => render(<QueryClientProvider client={new QueryClient()}><BridgeSwitch /></QueryClientProvider>);

describe("the SHEMER Bridge switch", () => {
  beforeEach(() => api.setBridgeLaunch.mockClear());
  it("says plainly it is the bridge's switch, and turns it off after a confirm", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    show();
    expect(await screen.findByText(/Shemer CAD: פועל/)).toBeTruthy();
    expect(screen.getByText(/מחובר עכשיו/)).toBeTruthy();
    fireEvent.click(screen.getByRole("switch", { name: "כיבוי Shemer CAD" }));
    await waitFor(() => expect(api.setBridgeLaunch).toHaveBeenCalledWith(false));
  });
  it("does nothing when the confirm is cancelled", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    show();
    fireEvent.click(await screen.findByRole("switch"));
    expect(api.setBridgeLaunch).not.toHaveBeenCalled();
  });
  it("picks which computer draws once two have checked in (21.12.2026)", async () => {
    const t = new Date().toISOString();
    api.bridgeStatus.mockResolvedValueOnce({ on: true, changed_at: null, seen_at: t, computer: null,
      computers: [{ name: "Mac", seen_at: t }, { name: "PC", seen_at: t }] } as never);
    show();
    const mac = await screen.findByRole("radio", { name: "MacBook" });
    expect(screen.getByRole("radio", { name: "מחשב המשרד" })).toBeTruthy();
    fireEvent.click(mac);
    await waitFor(() => expect(api.setBridgeComputer).toHaveBeenCalledWith("Mac"));
  });
  it("shows no computer choice with one computer", async () => {
    show();
    await screen.findByText(/Shemer CAD: פועל/);
    expect(screen.queryByRole("radiogroup")).toBeNull();
  });
  it("tells how long ago the PC was seen", () => {
    const now = Date.parse("2026-12-15T12:00:00Z");
    expect(seenText(null, now)).toMatch(/עוד לא דיווח/);
    expect(seenText("2026-12-15T11:30:00Z", now)).toMatch(/לפני 30 דק'/);
    expect(seenText("2026-12-15T07:00:00Z", now)).toMatch(/לפני 5 שע'/);
  });
});

describe("the app picks the computer by itself (22.12.2026)", () => {
  it("shows each computer's state and 'automatic' as the default; a pick forces one computer", async () => {
    const now = new Date().toISOString();
    api.bridgeStatus.mockResolvedValueOnce({ on: true, changed_at: null, seen_at: now, computer: null, claims: [],
      computers: [{ name: "PC", seen_at: now, state: "ready" }, { name: "Mac", seen_at: now, state: "held: AutoCAD in use" }] } as never);
    show();
    expect((await screen.findByRole("radio", { name: "אוטומטי" })).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText("מוכן")).toBeTruthy();
    expect(screen.getByText("לא לוקח עבודות עכשיו")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "רק MacBook" }));
    await waitFor(() => expect(api.setBridgeComputer).toHaveBeenCalledWith("Mac"));
  });
  it("a computer silent for more than 5 minutes is shown as not connected", () => {
    const t = Date.parse("2026-12-22T20:00:00Z");
    expect(computerStateText({ name: "Mac", seen_at: "2026-12-22T19:40:00Z", state: "ready" }, t)).toBe("לא מחובר, נראה לאחרונה לפני 20 דק'");
    expect(computerStateText({ name: "PC", seen_at: "2026-12-22T19:58:00Z", state: "ready" }, t)).toBe("מוכן");
  });
});

describe("23.12 round 2: a computer that is drawing a project", () => {
  const T = Date.parse("2026-12-23T20:00:00Z");
  const at = (sec: number) => new Date(T - sec * 1000).toISOString();

  it("drawingNow: only 'held: drawing <code>', and only within 5 minutes", () => {
    expect(drawingNow({ name: "PC", seen_at: at(60), state: "held: drawing EV-2026-0013" }, T)).toBe("EV-2026-0013");
    expect(drawingNow({ name: "PC", seen_at: at(300), state: "held: drawing ST-2026-0002" }, T)).toBe("ST-2026-0002");
    expect(drawingNow({ name: "PC", seen_at: at(301), state: "held: drawing EV-2026-0013" }, T)).toBeNull();
    for (const state of ["held: drawing EV-2026-0013 x", "held: drawing ev-2026-0013", "held:drawing EV-2026-0013", "held: drawing ", "held: AutoCAD in use", "ready", null]) {
      expect(drawingNow({ name: "PC", seen_at: at(60), state }, T), String(state)).toBeNull();
    }
  });

  it("the list line says it draws that project now, not 'not taking work'; a stale one is silent", () => {
    expect(computerStateText({ name: "PC", seen_at: at(60), state: "held: drawing EV-2026-0013" }, T)).toBe("משרטט עכשיו את EV-2026-0013");
    expect(computerStateText({ name: "PC", seen_at: at(60), state: "held: AutoCAD in use" }, T)).toBe("לא לוקח עבודות עכשיו");
    expect(computerStateText({ name: "PC", seen_at: at(20 * 60), state: "held: drawing EV-2026-0013" }, T)).toMatch(/^לא מחובר, נראה לאחרונה/);
  });

  it("one 5-minute rule: 5:10 ago is silent (the rounded minutes said 'ready' before)", () => {
    expect(computerStateText({ name: "PC", seen_at: at(310), state: "ready" }, T)).toBe("לא מחובר, נראה לאחרונה לפני 5 דק'");
    expect(computerStateText({ name: "PC", seen_at: at(300), state: "ready" }, T)).toBe("מוכן");
    expect(checkedInRecently({ name: "PC", seen_at: at(300) }, T)).toBe(true);
    expect(checkedInRecently({ name: "PC", seen_at: at(301) }, T)).toBe(false);
  });

  it("the card at the bottom of the list: 'drawing <code> now', and never the English state", async () => {
    const now = new Date().toISOString();
    api.bridgeStatus.mockResolvedValueOnce({ on: true, changed_at: null, seen_at: now, computer: null, claims: [],
      computers: [{ name: "PC", seen_at: now, state: "held: drawing EV-2026-0013" }, { name: "Mac", seen_at: now, state: "held: AutoCAD in use" }] } as never);
    const { container } = show();
    expect(await screen.findByText("משרטט עכשיו את EV-2026-0013")).toBeTruthy();
    expect(screen.getAllByText("לא לוקח עבודות עכשיו")).toHaveLength(1);   // the Mac's hold only
    expect(container.textContent).not.toMatch(/held|drawing|AutoCAD in use/);
  });
});

describe("23.12 round 3: a drawing computer is calm on the card", () => {
  it("the dot of a computer that draws is the same calm colour as a ready one, not amber", async () => {
    const now = new Date().toISOString();
    api.bridgeStatus.mockResolvedValueOnce({ on: true, changed_at: null, seen_at: now, computer: null, claims: [],
      computers: [{ name: "PC", seen_at: now, state: "held: drawing EV-2026-0013" }, { name: "Mac", seen_at: now, state: "ready" },
        { name: "Other", seen_at: now, state: "held: AutoCAD in use" }] } as never);
    show();
    const dot = (text: string) => screen.getByText(text).closest("li")!.querySelector("span")!.className;
    await screen.findByText("משרטט עכשיו את EV-2026-0013");
    expect(dot("משרטט עכשיו את EV-2026-0013")).toContain("bg-emerald-500");
    expect(dot("מוכן")).toContain("bg-emerald-500");
    expect(dot("לא לוקח עבודות עכשיו")).toContain("bg-amber-500");
  });
});

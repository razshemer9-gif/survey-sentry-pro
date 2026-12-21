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
import { BridgeSwitch, seenText } from "./BridgeSwitch";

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

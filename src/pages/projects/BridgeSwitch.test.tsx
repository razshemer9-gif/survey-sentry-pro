import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const api = vi.hoisted(() => ({
  bridgeStatus: vi.fn(async () => ({ on: true, changed_at: null, seen_at: new Date().toISOString() })),
  setBridgeLaunch: vi.fn(async () => undefined),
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
    expect(await screen.findByText(/השלטר של SHEMER Bridge: למעלה/)).toBeTruthy();
    expect(screen.getByText(/מחובר עכשיו/)).toBeTruthy();
    fireEvent.click(screen.getByRole("switch", { name: "השלטר של SHEMER Bridge" }));
    await waitFor(() => expect(api.setBridgeLaunch).toHaveBeenCalledWith(false));
  });
  it("does nothing when the confirm is cancelled", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    show();
    fireEvent.click(await screen.findByRole("switch"));
    expect(api.setBridgeLaunch).not.toHaveBeenCalled();
  });
  it("tells how long ago the PC was seen", () => {
    const now = Date.parse("2026-12-15T12:00:00Z");
    expect(seenText(null, now)).toMatch(/עוד לא דיווח/);
    expect(seenText("2026-12-15T11:30:00Z", now)).toMatch(/לפני 30 דק'/);
    expect(seenText("2026-12-15T07:00:00Z", now)).toMatch(/לפני 5 שע'/);
  });
});

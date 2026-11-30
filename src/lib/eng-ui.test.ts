import { beforeEach, describe, expect, it, vi } from "vitest";
import { engUiPreferred, setEngUiPreferred, subscribeEngUi } from "./eng-ui";

/**
 * The design everyone gets, and the one switch that can send a device back.
 *
 * These tests used to be about a list of two addresses allowed to see the new
 * design ahead of everybody else. The list is gone, so what is left to get
 * right is the default — on — and that the switch is remembered per device
 * and never throws where storage is unavailable.
 */

beforeEach(() => {
  localStorage.clear();
});

describe("which design a device shows", () => {
  it("is the new one, for anyone who has not said otherwise", () => {
    expect(engUiPreferred()).toBe(true);
  });

  it("is the old one once it has been switched off", () => {
    setEngUiPreferred(false);
    expect(engUiPreferred()).toBe(false);
  });

  it("comes back on again", () => {
    setEngUiPreferred(false);
    setEngUiPreferred(true);
    expect(engUiPreferred()).toBe(true);
  });

  it("remembers the choice past a reload", () => {
    setEngUiPreferred(false);
    // A fresh read, as a new page load would make: the answer lives in
    // storage, not in a variable this module is holding.
    expect(engUiPreferred()).toBe(false);
    expect(localStorage.getItem("ui:engineering")).toBe("off");
  });

  it("falls back to the new design where storage cannot be read", () => {
    // A private window, or site data blocked. The app still has to draw
    // something, and the something is what everyone else sees.
    const getItem = vi.spyOn(Storage.prototype, "getItem")
      .mockImplementation(() => { throw new Error("storage unavailable"); });
    expect(engUiPreferred()).toBe(true);
    getItem.mockRestore();
  });

  it("does not throw where the choice cannot be written", () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => { throw new Error("storage unavailable"); });
    expect(() => setEngUiPreferred(false)).not.toThrow();
    setItem.mockRestore();
  });
});

describe("telling the screens the choice changed", () => {
  it("wakes every listener", () => {
    const seen: boolean[] = [];
    const stop = subscribeEngUi(() => seen.push(engUiPreferred()));

    setEngUiPreferred(false);
    setEngUiPreferred(true);

    expect(seen).toEqual([false, true]);
    stop();
  });

  it("stops waking one that has unsubscribed", () => {
    let calls = 0;
    const stop = subscribeEngUi(() => { calls += 1; });
    setEngUiPreferred(false);
    stop();
    setEngUiPreferred(true);
    expect(calls).toBe(1);
  });

  it("still notifies when the write itself failed", () => {
    // The screen must redraw either way: the choice holds for this visit even
    // where it could not be saved, and a screen left showing the other design
    // would be lying about what it is doing.
    const setItem = vi.spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => { throw new Error("storage unavailable"); });
    let calls = 0;
    const stop = subscribeEngUi(() => { calls += 1; });
    setEngUiPreferred(false);
    expect(calls).toBe(1);
    stop();
    setItem.mockRestore();
  });
});

import { describe, expect, it } from "vitest";
import { takesText } from "./use-keyboard-open";

// The bar at the foot of the editor steps aside while the keyboard is up.
// Which fields bring a keyboard up is the part that can be got wrong.

const input = (type: string, attrs: Partial<HTMLInputElement> = {}) =>
  Object.assign(document.createElement("input"), { type, ...attrs });

describe("which fields bring up the keyboard", () => {
  it("text boxes do", () => {
    expect(takesText(input("text"))).toBe(true);
    expect(takesText(input("number"))).toBe(true);
    expect(takesText(input("search"))).toBe(true);
    expect(takesText(document.createElement("textarea"))).toBe(true);
  });

  it("what is tapped rather than typed into does not", () => {
    expect(takesText(input("checkbox"))).toBe(false);
    expect(takesText(input("radio"))).toBe(false);
    expect(takesText(input("file"))).toBe(false);
    expect(takesText(document.createElement("button"))).toBe(false);
    expect(takesText(document.body)).toBe(false);
    expect(takesText(null)).toBe(false);
  });

  it("a field that cannot be written in does not", () => {
    expect(takesText(input("text", { readOnly: true }))).toBe(false);
    expect(takesText(input("text", { disabled: true }))).toBe(false);
    expect(takesText(Object.assign(document.createElement("textarea"), { readOnly: true }))).toBe(false);
  });
});

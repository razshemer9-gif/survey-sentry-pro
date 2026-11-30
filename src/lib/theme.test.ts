import { describe, expect, it } from "vitest";
import { nextPreference, readPreference, resolveTheme, savePreference } from "./theme";
import { resolveDisplayName, greeting, greetingName } from "./display-name";
import { SURVEY_COLOR_ON_DARK, surveyColor } from "./survey-colors";
import { SURVEY_TYPES } from "./types";

function fakeStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
    removeItem: (k: string) => { map.delete(k); },
    dump: () => Object.fromEntries(map),
  };
}

describe("theme preference", () => {
  it("follows the phone until the consultant chooses", () => {
    const store = fakeStorage();
    expect(readPreference(store)).toBe("system");
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
  });

  it("keeps a chosen theme whatever the phone does", () => {
    expect(resolveTheme("dark", false)).toBe("dark");
    expect(resolveTheme("light", true)).toBe("light");
  });

  it("remembers the choice, and forgets it when handed back to the phone", () => {
    const store = fakeStorage();
    savePreference("dark", store);
    expect(readPreference(store)).toBe("dark");
    savePreference("system", store);
    expect(readPreference(store)).toBe("system");
    expect(store.dump()).toEqual({});
  });

  it("treats anything unexpected in storage as no choice at all", () => {
    expect(readPreference(fakeStorage({ "shemer.theme": "neon" }))).toBe("system");
    expect(readPreference(null)).toBe("system");
  });

  it("makes the toggle an explicit choice, never a return to the phone", () => {
    expect(nextPreference("dark")).toBe("light");
    expect(nextPreference("light")).toBe("dark");
  });
});

describe("what to call the person", () => {
  it("uses the name the owner recorded on the account", () => {
    expect(resolveDisplayName(null, "דנה לוי")).toBe("דנה לוי");
  });

  it("greets a brand-new employee who has filled in nothing", () => {
    // The whole point of recording it when the account is opened.
    expect(greeting(null, "דנה לוי")).toBe("שלום דנה");
  });

  it("falls back to the professional name a report is signed with", () => {
    expect(resolveDisplayName({ consultantName: "יוסי שמר" })).toBe("יוסי שמר");
    expect(greeting({ consultantName: "יוסי שמר" })).toBe("שלום יוסי");
  });

  it("prefers the recorded name over the signing one", () => {
    // An employee signing on behalf of the office must not be greeted by
    // their employer's name.
    expect(greeting({ consultantName: "רז שמר" }, "דנה לוי")).toBe("שלום דנה");
  });

  it("greets without a name rather than inventing one", () => {
    expect(greeting(null)).toBe("שלום");
    expect(greeting({ consultantName: "" }, "")).toBe("שלום");
    expect(greeting({ consultantName: "   " }, "   ")).toBe("שלום");
  });

  it("never puts an address on screen, from either source", () => {
    expect(greeting(null, "dana@shemera.co.il")).toBe("שלום");
    expect(greeting({ consultantName: "office@example.com" })).toBe("שלום");
    expect(resolveDisplayName({ consultantName: "a@b.co" }, "c@d.co")).toBe("");
  });

  it("greets with the first name only", () => {
    expect(greetingName(null, "זיו שלמה שמר")).toBe("זיו");
    expect(greeting(null, "דנה לוי כהן")).toBe("שלום דנה");
  });

  // The two stopgaps this replaced. Neither should come back: one kept real
  // people's names in the source, the other let two answers disagree.
  it("has no table of addresses, and no name of its own to offer", async () => {
    const mod = await import("./display-name");
    expect(Object.keys(mod).sort()).toEqual(["greeting", "greetingName", "resolveDisplayName"]);
  });

  it("does not read a name out of the address", () => {
    expect(greeting(null, "", )).toBe("שלום");
    expect(resolveDisplayName({ consultantName: "" }, null)).toBe("");
  });
});

describe("survey-type colour", () => {
  it("prints with the colours the PDFs have always used", () => {
    for (const type of SURVEY_TYPES) {
      expect(surveyColor(type.id, false)).toBe(type.color);
    }
  });

  it("has a readable stand-in for every type on the dark interface", () => {
    for (const type of SURVEY_TYPES) {
      expect(SURVEY_COLOR_ON_DARK[type.id]).toMatch(/^#[0-9A-F]{6}$/);
      expect(surveyColor(type.id, true)).toBe(SURVEY_COLOR_ON_DARK[type.id]);
    }
  });

  it("clears the contrast floor on the card it sits on", () => {
    const CARD = "#182939";
    for (const type of SURVEY_TYPES) {
      expect(contrast(SURVEY_COLOR_ON_DARK[type.id], CARD)).toBeGreaterThanOrEqual(3);
    }
  });

  it("leaves the printed colours alone", () => {
    const beforeChange = SURVEY_TYPES.map((t) => t.color);
    surveyColor("general_safety", true);
    expect(SURVEY_TYPES.map((t) => t.color)).toEqual(beforeChange);
  });
});

function contrast(a: string, b: string): number {
  const l = (hex: string) => {
    const parts = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const lin = parts.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
  };
  const [hi, lo] = [l(a), l(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

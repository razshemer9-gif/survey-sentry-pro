import { describe, expect, it, vi } from "vitest";
import { findPlaces, isShortLink, readAddress, readSpot } from "./placeSearch";
import type { Place } from "./siteMap";

// Owner, 20.12.2026: "the govmap address search is not fun: you cannot type an exact address".
// A stand-in for govmap that behaves as it was seen to on 20.12.2026: Herzl 15 and 21 in Tel Aviv are not in its
// list (13, 17, 19, 23 are), so it answers with the street's middle; "15" also finds 150-159; the city first finds
// those before 15.
const at = (n: number) => ({ lat: 32.06 + n * 1e-5, lon: 34.77 });
const HOUSES = [13, 14, 16, 17, 19, 23, 150, 152];
function govmap(q: string): Place[] {
  const m = /^הרצל (\d+) תל אביב$/.exec(q);
  if (m) {
    const n = Number(m[1]);
    if (HOUSES.includes(n)) return [{ text: `הרצל ${n} תל אביב`, type: "address", at: at(n) }];
    return [
      { text: "הרצל תל אביב", type: "street", at: at(0) },
      { text: "גבעת הרצל תל אביב-יפו", type: "neighborhood", at: at(1) },
    ];
  }
  if (q === "תל אביב הרצל 15") return [150, 152].map((n) => ({ text: `הרצל ${n} תל אביב-יפו`, type: "address", at: at(n) }));
  if (q === "דיזנגוף 99 תל אביב") return [{ text: "דיזנגוף 99 תל אביב", type: "address", at: at(99) }];
  if (q === "פארק הירקון") return [{ text: "פארק הירקון תל אביב-יפו", type: "poi", at: at(5) }];
  return [];
}

describe("reading what was typed", () => {
  it("street, number, city; with the city first, each split is a reading", () => {
    expect(readAddress("הרצל 15, תל אביב")).toEqual([{ street: "הרצל", num: 15, letter: "", city: "תל אביב" }]);
    expect(readAddress("שדרות רוטשילד 15א תל אביב")[0]).toEqual({ street: "שדרות רוטשילד", num: 15, letter: "א", city: "תל אביב" });
    expect(readAddress("תל אביב הרצל 15").map((a) => `${a.street}|${a.city}`)).toEqual(["תל אביב הרצל|", "הרצל|תל אביב", "אביב הרצל|תל"]);
    expect(readAddress("פארק הירקון")).toEqual([]);
    expect(readAddress("גוש 6106 חלקה 12")).toEqual([]);
    expect(readAddress("15 הרצל")).toEqual([]);
  });

  it("a point: as Google Maps shows it, in a map link, or ITM; nothing outside Israel", () => {
    expect(readSpot("32.0853, 34.7818")).toEqual({ lat: 32.0853, lon: 34.7818 });
    expect(readSpot("34.7818, 32.0853")).toEqual({ lat: 32.0853, lon: 34.7818 });
    // Google: the place's own pin, not where the map was looking.
    expect(readSpot("https://www.google.com/maps/place/x/@32.08,34.78,17z/data=!3m1!4b1!8m2!3d32.0855!4d34.782")).toEqual({ lat: 32.0855, lon: 34.782 });
    expect(readSpot("https://maps.google.com/?q=32.0853,34.7818")).toEqual({ lat: 32.0853, lon: 34.7818 });
    expect(readSpot("https://waze.com/ul?ll=32.0853%2C34.7818&navigate=yes")).toEqual({ lat: 32.0853, lon: 34.7818 });
    const itm = readSpot("180000 665000")!;
    expect(itm.lat).toBeCloseTo(32.0776, 3);
    expect(itm.lon).toBeCloseTo(34.7865, 3);
    expect(readSpot("48.8584, 2.2945")).toBeNull();
    expect(readSpot("הרצל 15 תל אביב")).toBeNull();
    expect(isShortLink("https://maps.app.goo.gl/AbC123")).toBe(true);
    expect(isShortLink("https://maps.google.com/?q=32.0853,34.7818")).toBe(false);
  });
});

describe("finding the place", () => {
  it("an address govmap has: that address, nothing more to ask", async () => {
    const search = vi.fn(async (q: string) => govmap(q));
    const got = await findPlaces("דיזנגוף 99 תל אביב", search);
    expect(got).toEqual([{ text: "דיזנגוף 99 תל אביב", type: "address", at: at(99), note: undefined }]);
    expect(search).toHaveBeenCalledTimes(1);
  });

  it("a house govmap does not list: the nearest houses on the street first, and the street's middle says what it is", async () => {
    const got = await findPlaces("הרצל 15 תל אביב", async (q) => govmap(q));
    expect(got.map((p) => [p.text, p.note])).toEqual([
      ["הרצל 13 תל אביב", "קרוב ל-15"],
      ["הרצל 17 תל אביב", "קרוב ל-15"],
      ["הרצל תל אביב", "אמצע הרחוב"],
      ["גבעת הרצל תל אביב-יפו", "שכונה"],
    ]);
  });

  it("the city first: 150 and 152 are not 15; the other order finds the street", async () => {
    const got = await findPlaces("תל אביב הרצל 15", async (q) => govmap(q));
    expect(got.map((p) => p.text)).toEqual(["הרצל 13 תל אביב", "הרצל 17 תל אביב", "הרצל תל אביב", "גבעת הרצל תל אביב-יפו"]);
  });

  it("the other order finds the house itself: that is the answer", async () => {
    const got = await findPlaces("תל אביב הרצל 16", async (q) => (q === "תל אביב הרצל 16" ? [] : govmap(q)));
    expect(got[0]).toMatchObject({ text: "הרצל 16 תל אביב", note: undefined });
  });

  it("a place by name, and a point that needs no search at all", async () => {
    expect(await findPlaces("פארק הירקון", async (q) => govmap(q))).toEqual([{ text: "פארק הירקון תל אביב-יפו", type: "poi", at: at(5), note: "מקום" }]);
    const search = vi.fn(async () => [] as Place[]);
    expect(await findPlaces("32.0853, 34.7818", search)).toEqual([{ text: "32.08530, 34.78180", type: "point", at: { lat: 32.0853, lon: 34.7818 }, note: "נקודה" }]);
    expect(search).not.toHaveBeenCalled();
  });

  it("a nearest-house search that fails costs nothing: the street is still offered", async () => {
    const got = await findPlaces("הרצל 15 תל אביב", async (q) => { if (q !== "הרצל 15 תל אביב") throw new Error("אין קליטה"); return govmap(q); });
    expect(got.map((p) => p.note)).toEqual(["אמצע הרחוב", "שכונה"]);
  });
});

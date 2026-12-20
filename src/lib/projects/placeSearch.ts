/**
 * Finding the place for the site map (owner, 20.12.2026: "you cannot type an exact address").
 *
 * govmap's search is strict in ways a worker cannot see:
 *   - a house number it does not list (it lists most, not all) gives back only the street, at its middle: on a long
 *     street that is far from the house, and nothing said so;
 *   - "15" also finds 150 to 159, and with the city first it finds those before 15 itself;
 *   - the order matters: "הרצל 15 תל אביב" works, "תל אביב הרצל 15" does not.
 * So the search here asks again where it helps: the other order, and the nearest numbers on the same street. Every
 * answer says what it is (the address, the house nearest to it, the middle of the street, a place, a parcel).
 *
 * A point can also be pasted: coordinates (as Google Maps shows them on a long press), a map link that carries them
 * (Google Maps, Waze, Apple), or ITM.
 */
import { inIsrael, itmToWgs, type LatLon } from "./geo";
import type { Place } from "./siteMap";

/** A found place, and what it is when that is worth saying. */
export interface Found extends Place { note?: string }

/** One way to read an address: street, house number (and its letter), city. */
export interface Addr { street: string; num: number; letter: string; city: string }

const clean = (q: string) => q.replace(/[,،]/g, " ").replace(/\s+/g, " ").trim();
const HOUSE = /^(\d{1,4})([א-ת]?)$/;
const WORDY = /[א-תa-z]/i;

/**
 * The ways `q` can be an address, most likely first. "רחוב 15 עיר" is read one way. With the number last
 * ("תל אביב הרצל 15") the city may be in front: each split is a reading. Not an address: no house number, or a parcel.
 */
export function readAddress(q: string): Addr[] {
  const words = clean(q).split(" ");
  if (/גוש|חלקה/.test(q)) return [];
  const i = words.findIndex((w, j) => j > 0 && HOUSE.test(w));
  if (i < 0) return [];
  const before = words.slice(0, i), after = words.slice(i + 1);
  if (!before.some((w) => WORDY.test(w))) return [];
  const [, n, letter] = HOUSE.exec(words[i])!;
  const num = Number(n);
  if (num === 0) return [];
  if (after.length > 0) return [{ street: before.join(" "), num, letter, city: after.join(" ") }];
  const out: Addr[] = [{ street: before.join(" "), num, letter, city: "" }];
  for (let j = Math.min(before.length - 1, 3); j >= 1; j--) out.push({ street: before.slice(j).join(" "), num, letter, city: before.slice(0, j).join(" ") });
  return out;
}

const asText = (a: Addr, num = a.num, letter = a.letter) => [a.street, `${num}${letter}`, a.city].filter(Boolean).join(" ");
const numbers = (text: string) => text.split(" ").map((w) => HOUSE.exec(w)).filter((m): m is RegExpExecArray => !!m).map((m) => Number(m[1]));

/** An address govmap found at house `num` (15א counts as 15). */
export const isHouse = (p: Place, num: number) => p.type === "address" && numbers(p.text).includes(num);
/** "15" found 150 or 152: not what was asked. */
const isLonger = (p: Place, num: number) => p.type === "address" && !numbers(p.text).includes(num)
  && numbers(p.text).some((n) => String(n).startsWith(String(num)) && n !== num);

const NOTE: Record<string, string> = {
  street: "אמצע הרחוב", neighborhood: "שכונה", settlement: "יישוב", poi: "מקום", parcel: "גוש/חלקה",
};

/**
 * A pasted point: "32.0853, 34.7818", a Google Maps / Waze / Apple link that carries one, or ITM ("180000 665000").
 * Null when there is none, or it is outside Israel.
 */
export function readSpot(q: string): LatLon | null {
  let t = q;
  try { t = decodeURIComponent(q); } catch { /* as it is */ }
  // Google's place pin (!3d lat !4d lon) is the place itself; "@lat,lon" is only where the map looked.
  const pin = /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/.exec(t);
  if (pin) return near({ lat: Number(pin[1]), lon: Number(pin[2]) });
  const deg = /(-?\d{1,2}\.\d{3,})\s*[,/ ]\s*(-?\d{1,3}\.\d{3,})/.exec(t);
  if (deg) {
    const a = Number(deg[1]), b = Number(deg[2]);
    return near({ lat: a, lon: b }) ?? near({ lat: b, lon: a });
  }
  const itm = /(?:^|[^\d.])(\d{6}(?:\.\d+)?)\s*[,/ ]\s*(\d{6}(?:\.\d+)?)(?![\d])/.exec(t);
  if (itm) {
    const a = Number(itm[1]), b = Number(itm[2]);
    const E = a < b ? a : b, N = a < b ? b : a;
    if (E > 100_000 && E < 300_000 && N > 350_000 && N < 820_000) return near(itmToWgs({ E, N }));
  }
  return null;
}
const near = (g: LatLon): LatLon | null => (inIsrael(g) ? g : null);

/** A short link holds no point: the app cannot open it from here. */
export const isShortLink = (q: string) => /maps\.app\.goo\.gl|goo\.gl\/maps|waze\.com\/ul\/h|maps\.apple\/p\//i.test(q);

/**
 * The places for what was typed, best first: the address itself; when govmap does not list that house, the nearest
 * houses on the same street; then whatever else it found, each saying what it is.
 */
export async function findPlaces(q: string, search: (q: string) => Promise<Place[]>): Promise<Found[]> {
  const spot = readSpot(q);
  if (spot) return [{ text: `${spot.lat.toFixed(5)}, ${spot.lon.toFixed(5)}`, type: "point", at: spot, note: "נקודה" }];

  const readings = readAddress(q);
  const first = await search(clean(q));
  const tag = (ps: Place[]): Found[] => ps.map((p) => ({ ...p, note: NOTE[p.type] }));
  if (readings.length === 0) return tag(first);

  const num = readings[0].num;
  let rest = first.filter((p) => !isLonger(p, num));
  let exact = rest.filter((p) => isHouse(p, num));
  // The street the number is on: the reading whose search found it.
  let reading = readings[0];
  if (exact.length === 0 && readings.length > 1) {
    const tries = await Promise.all(readings.slice(1).map(async (a) => ({ a, got: await search(asText(a)).catch(() => [] as Place[]) })));
    const hit = tries.find((t) => t.got.some((p) => isHouse(p, num))) ?? tries.find((t) => t.got.some((p) => p.type === "street"));
    if (hit) {
      reading = hit.a;
      const got = hit.got.filter((p) => !isLonger(p, num));
      exact = got.filter((p) => isHouse(p, num));
      rest = [...got, ...rest];
    }
  }
  rest = rest.filter((p) => !isHouse(p, num));

  let close: Found[] = [];
  if (exact.length === 0) {
    // Same side of the street first (two either way), then across it.
    const ks = [num - 2, num + 2, num - 1, num + 1].filter((k) => k > 0);
    const got = await Promise.all(ks.map(async (k) => (await search(asText(reading, k, "")).catch(() => [] as Place[])).find((p) => isHouse(p, k))));
    close = got.filter((p): p is Place => !!p).slice(0, 2).map((p) => ({ ...p, note: `קרוב ל-${num}` }));
  }

  const seen = new Set<string>();
  return [...tag(exact).map((p) => ({ ...p, note: undefined })), ...close, ...tag(rest)].filter((p) => {
    if (seen.has(p.text)) return false;
    seen.add(p.text);
    return true;
  }).slice(0, 8);
}

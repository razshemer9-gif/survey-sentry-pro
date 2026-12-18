/**
 * Geo helpers for the site map (owner, 18.12.2026): govmap tiles are Web Mercator on WGS84; the office draws in ITM
 * (Israel 1993 / EPSG:2039). A port of SHEMER CAD `_CORE/scripts/gis/georef.py`, the same numbers the office uses,
 * datum shift included, so a point marked on the phone lands on the same metre in AutoCAD.
 *
 * Every measurement is taken in ITM metres, never in screen or tile pixels.
 */

const A = 6378137.0;
const F = 1 / 298.257222101; // GRS80
const E2 = F * (2 - F);
const RAD = Math.PI / 180;
const K0 = 1.0000067;
const LAT0 = 31.7343936111 * RAD;
const LON0 = 35.2045169444 * RAD;
const FE = 219529.584;
const FN = 626907.39;
// Israel 1993 -> WGS84, position-vector convention (EPSG:2039 +towgs84)
const TX = -24.0024, TY = -17.1032, TZ = -17.8444, RX = -0.33077, RY = -1.85269, RZ = 1.66969, S = 5.4248;
const SEC = Math.PI / (180 * 3600);

export interface LatLon { lat: number; lon: number }
export interface Itm { E: number; N: number }
export interface Px { x: number; y: number }

function meridian(p: number): number {
  return A * ((1 - E2 / 4 - 3 * E2 ** 2 / 64 - 5 * E2 ** 3 / 256) * p
    - (3 * E2 / 8 + 3 * E2 ** 2 / 32 + 45 * E2 ** 3 / 1024) * Math.sin(2 * p)
    + (15 * E2 ** 2 / 256 + 45 * E2 ** 3 / 1024) * Math.sin(4 * p)
    - (35 * E2 ** 3 / 3072) * Math.sin(6 * p));
}

function geo2ecef(lat: number, lon: number): [number, number, number] {
  const p = lat * RAD, l = lon * RAD;
  const n = A / Math.sqrt(1 - E2 * Math.sin(p) ** 2);
  return [n * Math.cos(p) * Math.cos(l), n * Math.cos(p) * Math.sin(l), n * (1 - E2) * Math.sin(p)];
}

function ecef2geo(x: number, y: number, z: number): LatLon {
  const lon = Math.atan2(y, x);
  const p = Math.hypot(x, y);
  let lat = Math.atan2(z, p * (1 - E2));
  for (let i = 0; i < 8; i++) {
    const n = A / Math.sqrt(1 - E2 * Math.sin(lat) ** 2);
    lat = Math.atan2(z + E2 * n * Math.sin(lat), p);
  }
  return { lat: lat / RAD, lon: lon / RAD };
}

function wgsToIsr({ lat, lon }: LatLon): LatLon {
  let [x, y, z] = geo2ecef(lat, lon);
  const s = 1 + S * 1e-6, rx = RX * SEC, ry = RY * SEC, rz = RZ * SEC;
  x = (x - TX) / s; y = (y - TY) / s; z = (z - TZ) / s;
  return ecef2geo(x + rz * y - ry * z, -rz * x + y + rx * z, ry * x - rx * y + z);
}

function isrToWgs({ lat, lon }: LatLon): LatLon {
  const [x, y, z] = geo2ecef(lat, lon);
  const s = 1 + S * 1e-6, rx = RX * SEC, ry = RY * SEC, rz = RZ * SEC;
  return ecef2geo(TX + s * (x - rz * y + ry * z), TY + s * (rz * x + y - rx * z), TZ + s * (-ry * x + rx * y + z));
}

function isrToItm({ lat, lon }: LatLon): Itm {
  const p = lat * RAD, l = lon * RAD;
  const ep = E2 / (1 - E2);
  const n = A / Math.sqrt(1 - E2 * Math.sin(p) ** 2);
  const t = Math.tan(p) ** 2, c = ep * Math.cos(p) ** 2, a = (l - LON0) * Math.cos(p);
  const x = K0 * n * (a + (1 - t + c) * a ** 3 / 6 + (5 - 18 * t + t * t + 72 * c - 58 * ep) * a ** 5 / 120);
  const y = K0 * (meridian(p) - meridian(LAT0) + n * Math.tan(p) * (a * a / 2 + (5 - t + 9 * c + 4 * c * c) * a ** 4 / 24
    + (61 - 58 * t + t * t + 600 * c - 330 * ep) * a ** 6 / 720));
  return { E: FE + x, N: FN + y };
}

function itmToIsr({ E, N }: Itm): LatLon {
  const m = meridian(LAT0) + (N - FN) / K0;
  const mu = m / (A * (1 - E2 / 4 - 3 * E2 ** 2 / 64 - 5 * E2 ** 3 / 256));
  const e1 = (1 - Math.sqrt(1 - E2)) / (1 + Math.sqrt(1 - E2));
  const p = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 ** 2 / 16) * Math.sin(4 * mu)
    + (151 * e1 ** 3 / 96) * Math.sin(6 * mu);
  const ep = E2 / (1 - E2), c = ep * Math.cos(p) ** 2, t = Math.tan(p) ** 2;
  const nu = A / Math.sqrt(1 - E2 * Math.sin(p) ** 2);
  const r = A * (1 - E2) / (1 - E2 * Math.sin(p) ** 2) ** 1.5;
  const d = (E - FE) / (nu * K0);
  const lat = p - (nu * Math.tan(p) / r) * (d * d / 2 - (5 + 3 * t + 10 * c - 4 * c * c - 9 * ep) * d ** 4 / 24
    + (61 + 90 * t + 298 * c + 45 * t * t - 252 * ep - 3 * c * c) * d ** 6 / 720);
  const lon = LON0 + (d - (1 + 2 * t + c) * d ** 3 / 6 + (5 - 2 * c + 28 * t - 3 * c * c + 8 * ep + 24 * t * t) * d ** 5 / 120) / Math.cos(p);
  return { lat: lat / RAD, lon: lon / RAD };
}

export const wgsToItm = (g: LatLon): Itm => isrToItm(wgsToIsr(g));
export const itmToWgs = (i: Itm): LatLon => isrToWgs(itmToIsr(i));

/** Global Web Mercator pixel at zoom z (256 px tiles). */
export function wgsToPx({ lat, lon }: LatLon, z: number): Px {
  const size = 256 * 2 ** z;
  const p = lat * RAD;
  return { x: (lon + 180) / 360 * size, y: (1 - Math.log(Math.tan(p) + 1 / Math.cos(p)) / Math.PI) / 2 * size };
}

export function pxToWgs({ x, y }: Px, z: number): LatLon {
  const size = 256 * 2 ** z;
  return { lon: x / size * 360 - 180, lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * y / size))) / RAD };
}

/** EPSG:3857 metres (govmap search answers in these) -> WGS84. */
export function mercToWgs(x: number, y: number): LatLon {
  return { lon: x / A / RAD, lat: (2 * Math.atan(Math.exp(y / A)) - Math.PI / 2) / RAD };
}

/** Ground metres per pixel at this latitude and zoom. */
export const metresPerPx = (lat: number, z: number) => 156543.03392 * Math.cos(lat * RAD) / 2 ** z;

/** Roughly inside Israel (where govmap has tiles and ITM makes sense). */
export const inIsrael = ({ lat, lon }: LatLon) => lat > 29.3 && lat < 33.5 && lon > 34.0 && lon < 36.0;

// ── measuring, in ITM metres ──

export const dist = (a: Itm, b: Itm) => Math.hypot(a.E - b.E, a.N - b.N);

/** Area of a closed ring (shoelace), m². */
export function area(ring: Itm[]): number {
  let s = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    s += a.E * b.N - b.E * a.N;
  }
  return Math.abs(s) / 2;
}

export function length(line: Itm[]): number {
  let s = 0;
  for (let i = 1; i < line.length; i++) s += dist(line[i - 1], line[i]);
  return s;
}

function distToSegment(p: Itm, a: Itm, b: Itm): number {
  const dx = b.E - a.E, dy = b.N - a.N;
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.E - a.E) * dx + (p.N - a.N) * dy) / l2));
  return Math.hypot(p.E - (a.E + t * dx), p.N - (a.N + t * dy));
}

export function pointInRing(p: Itm, ring: Itm[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a.N > p.N) !== (b.N > p.N) && p.E < (b.E - a.E) * (p.N - a.N) / (b.N - a.N) + a.E) inside = !inside;
  }
  return inside;
}

/**
 * Distance from a point to a shape: to the nearest face of a ring (0 inside it), to the nearest part of a line, or to a
 * point. Storage rule (owner, 15.12.2026): the hydrant is measured to the nearest face of the nearest unit.
 */
export function distToShape(p: Itm, pts: Itm[], closed: boolean): number {
  if (pts.length === 0) return Infinity;
  if (pts.length === 1) return dist(p, pts[0]);
  if (closed && pts.length >= 3 && pointInRing(p, pts)) return 0;
  let best = Infinity;
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) best = Math.min(best, distToSegment(p, pts[i], pts[(i + 1) % pts.length]));
  return best;
}

/** The longest straight line between two corners of a ring (the "A" diagonal of an event area). */
export function diagonal(ring: Itm[]): number {
  let best = 0;
  for (let i = 0; i < ring.length; i++) for (let j = i + 1; j < ring.length; j++) best = Math.max(best, dist(ring[i], ring[j]));
  return best;
}

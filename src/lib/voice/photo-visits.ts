// Which of the photos picked out of the gallery were taken at this site.
//
// A web page cannot browse the phone's gallery on its own: the consultant
// picks the photos (all of today's, say) and the app sorts them out. Each
// photo carries, in its EXIF block, when it was taken and — when the picker's
// "Location" option is left on — where. Photos taken one after another in the
// same place are one visit; a long break or a drive to somewhere else starts
// the next one. The visit on the survey's date is this report's.

export interface PhotoMeta {
  /** When it was taken, as a timestamp. */
  takenAt?: number;
  lat?: number;
  lon?: number;
}

// ── EXIF ────────────────────────────────────────────────────────────────────

const TAG_EXIF_IFD = 0x8769;
const TAG_GPS_IFD = 0x8825;
const TAG_DATETIME = 0x0132;
const TAG_DATETIME_ORIGINAL = 0x9003;
const TAG_DATETIME_DIGITIZED = 0x9004;
const TAG_OFFSET_TIME_ORIGINAL = 0x9011;
const GPS_LAT_REF = 1;
const GPS_LAT = 2;
const GPS_LON_REF = 3;
const GPS_LON = 4;

const TYPE_SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };

interface Entry { type: number; count: number; valuePos: number }

/**
 * The capture time and position out of a JPEG's EXIF block. Anything missing
 * or malformed is simply left out — a photo without metadata is still a
 * photo.
 */
export function readJpegExif(buffer: ArrayBuffer): PhotoMeta {
  try {
    const view = new DataView(buffer);
    if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return {};
    let offset = 2;
    while (offset + 4 <= view.byteLength) {
      const marker = view.getUint16(offset);
      if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) break;
      const size = view.getUint16(offset + 2);
      if (marker === 0xffe1 && offset + 10 <= view.byteLength && readAscii(view, offset + 4, 4) === "Exif") {
        return readTiff(view, offset + 10);
      }
      offset += 2 + size;
    }
  } catch {
    // A truncated or unusual file: no metadata.
  }
  return {};
}

function readAscii(view: DataView, pos: number, len: number): string {
  let s = "";
  for (let i = 0; i < len && pos + i < view.byteLength; i++) {
    const c = view.getUint8(pos + i);
    if (c === 0) break;
    s += String.fromCharCode(c);
  }
  return s;
}

function readTiff(view: DataView, tiff: number): PhotoMeta {
  const order = view.getUint16(tiff);
  const little = order === 0x4949;
  if (!little && order !== 0x4d4d) return {};
  const u16 = (p: number) => view.getUint16(p, little);
  const u32 = (p: number) => view.getUint32(p, little);
  if (u16(tiff + 2) !== 42) return {};

  const readIfd = (rel: number): Map<number, Entry> => {
    const map = new Map<number, Entry>();
    const start = tiff + rel;
    if (rel <= 0 || start + 2 > view.byteLength) return map;
    const n = u16(start);
    for (let i = 0; i < n; i++) {
      const e = start + 2 + i * 12;
      if (e + 12 > view.byteLength) break;
      const tag = u16(e);
      const type = u16(e + 2);
      const count = u32(e + 4);
      const bytes = (TYPE_SIZE[type] ?? 1) * count;
      const valuePos = bytes <= 4 ? e + 8 : tiff + u32(e + 8);
      map.set(tag, { type, count, valuePos });
    }
    return map;
  };
  const ascii = (e?: Entry) => (e && e.type === 2 ? readAscii(view, e.valuePos, e.count) : undefined);
  const rationals = (e?: Entry): number[] | undefined => {
    if (!e || (e.type !== 5 && e.type !== 10) || e.valuePos + e.count * 8 > view.byteLength) return undefined;
    const out: number[] = [];
    for (let i = 0; i < e.count; i++) {
      const num = e.type === 5 ? u32(e.valuePos + i * 8) : view.getInt32(e.valuePos + i * 8, little);
      const den = e.type === 5 ? u32(e.valuePos + i * 8 + 4) : view.getInt32(e.valuePos + i * 8 + 4, little);
      out.push(den ? num / den : 0);
    }
    return out;
  };

  const ifd0 = readIfd(u32(tiff + 4));
  const exifPtr = ifd0.get(TAG_EXIF_IFD);
  const exif = exifPtr ? readIfd(u32(exifPtr.valuePos)) : new Map<number, Entry>();
  const gpsPtr = ifd0.get(TAG_GPS_IFD);
  const gps = gpsPtr ? readIfd(u32(gpsPtr.valuePos)) : new Map<number, Entry>();

  const meta: PhotoMeta = {};
  const when = ascii(exif.get(TAG_DATETIME_ORIGINAL)) ?? ascii(exif.get(TAG_DATETIME_DIGITIZED)) ?? ascii(ifd0.get(TAG_DATETIME));
  const takenAt = parseExifDate(when, ascii(exif.get(TAG_OFFSET_TIME_ORIGINAL)));
  if (takenAt !== undefined) meta.takenAt = takenAt;

  const lat = rationals(gps.get(GPS_LAT));
  const lon = rationals(gps.get(GPS_LON));
  if (lat && lon && lat.length >= 3 && lon.length >= 3) {
    let la = lat[0] + lat[1] / 60 + lat[2] / 3600;
    let lo = lon[0] + lon[1] / 60 + lon[2] / 3600;
    if ((ascii(gps.get(GPS_LAT_REF)) ?? "N").toUpperCase().startsWith("S")) la = -la;
    if ((ascii(gps.get(GPS_LON_REF)) ?? "E").toUpperCase().startsWith("W")) lo = -lo;
    if (Number.isFinite(la) && Number.isFinite(lo) && !(la === 0 && lo === 0)) {
      meta.lat = la;
      meta.lon = lo;
    }
  }
  return meta;
}

/** "2026:11:30 10:15:42", read in the given offset or else as local time. */
export function parseExifDate(value: string | undefined, offset?: string): number | undefined {
  const m = (value ?? "").match(/^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return undefined;
  const [y, mo, d, h, mi, s] = [m[1], m[2], m[3], m[4], m[5], m[6] ?? "0"].map(Number);
  if (y < 1990 || mo < 1 || mo > 12) return undefined;
  const off = (offset ?? "").match(/^([+-])(\d{2}):?(\d{2})$/);
  if (off) {
    const sign = off[1] === "-" ? -1 : 1;
    const minutes = sign * (Number(off[2]) * 60 + Number(off[3]));
    return Date.UTC(y, mo - 1, d, h, mi, s) - minutes * 60_000;
  }
  return new Date(y, mo - 1, d, h, mi, s).getTime();
}

// ── Visits ──────────────────────────────────────────────────────────────────

/** Metres between two points. */
export function distanceMeters(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const R = 6_371_000;
  const toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface Visit<T> {
  photos: T[];
  /** Earliest and latest capture time, when known. */
  start?: number;
  end?: number;
  /** True when at least one photo carried a position. */
  located: boolean;
}

export interface VisitOptions {
  /** A break longer than this between two photos starts a new visit. */
  maxGapMs?: number;
  /** Two photos taken further apart than this are at different places. */
  maxDistanceM?: number;
}

/**
 * Splits photos into visits: runs of photos taken close together in time and
 * place. Photos with no capture time cannot be placed, so they make a visit
 * of their own, in the order they were picked.
 */
export function groupIntoVisits<T>(
  photos: T[],
  metaOf: (p: T) => PhotoMeta,
  opts: VisitOptions = {},
): Visit<T>[] {
  const maxGap = opts.maxGapMs ?? 90 * 60_000;
  const maxDist = opts.maxDistanceM ?? 600;
  const timed = photos.filter((p) => metaOf(p).takenAt !== undefined)
    .sort((a, b) => (metaOf(a).takenAt! - metaOf(b).takenAt!));
  const untimed = photos.filter((p) => metaOf(p).takenAt === undefined);

  const visits: Visit<T>[] = [];
  let current: Visit<T> | null = null;
  let lastPlace: { lat: number; lon: number } | null = null;
  for (const p of timed) {
    const m = metaOf(p);
    const place = m.lat !== undefined && m.lon !== undefined ? { lat: m.lat, lon: m.lon } : null;
    const breakHere = !current
      || m.takenAt! - (current.end ?? m.takenAt!) > maxGap
      || (place && lastPlace && distanceMeters(place, lastPlace) > maxDist);
    if (breakHere) {
      current = { photos: [], start: m.takenAt, end: m.takenAt, located: false };
      visits.push(current);
      lastPlace = null;
    }
    current!.photos.push(p);
    current!.end = m.takenAt;
    if (place) {
      current!.located = true;
      lastPlace = place;
    }
  }
  if (untimed.length) visits.push({ photos: untimed, located: false });
  return visits;
}

/** The local date ("YYYY-MM-DD") a visit began on, if known. */
export function visitDate(v: Visit<unknown>): string | undefined {
  if (v.start === undefined) return undefined;
  const d = new Date(v.start);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** "10:05" — the hour a visit started, as she says it. */
export function visitClock(v: Visit<unknown>): string | undefined {
  if (v.start === undefined) return undefined;
  const d = new Date(v.start);
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
}

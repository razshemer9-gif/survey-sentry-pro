import { describe, expect, it } from "vitest";
import { PhotoMeta, distanceMeters, groupIntoVisits, parseExifDate, readJpegExif, visitDate } from "./photo-visits";

/** A minimal JPEG holding only an EXIF block — what a phone camera writes, minus the picture. */
function jpegWithExif(opts: {
  when?: string;
  offset?: string;
  lat?: [number, number, number];
  lon?: [number, number, number];
  latRef?: string;
  little?: boolean;
}): ArrayBuffer {
  const little = opts.little ?? true;
  const tiff: number[] = [];
  const u16 = (v: number) => (little ? [v & 0xff, (v >> 8) & 0xff] : [(v >> 8) & 0xff, v & 0xff]);
  const u32 = (v: number) =>
    little
      ? [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff]
      : [(v >>> 24) & 0xff, (v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff];
  const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0)).concat([0]);

  // Layout: header(8) | IFD0 | ExifIFD | GPS IFD | data
  const ifd0Entries = 2;
  const exifEntries = (opts.when ? 1 : 0) + (opts.offset ? 1 : 0);
  const gpsEntries = opts.lat && opts.lon ? 4 : 0;
  const ifdSize = (n: number) => 2 + n * 12 + 4;
  const ifd0At = 8;
  const exifAt = ifd0At + ifdSize(ifd0Entries);
  const gpsAt = exifAt + ifdSize(exifEntries);
  let dataAt = gpsAt + ifdSize(gpsEntries);
  const data: number[] = [];
  const put = (bytes: number[]) => {
    const at = dataAt + data.length;
    data.push(...bytes);
    return at;
  };
  const entry = (tag: number, type: number, count: number, value: number[]) => [...u16(tag), ...u16(type), ...u32(count), ...value];
  const inline4 = (bytes: number[]) => [...bytes, 0, 0, 0, 0].slice(0, 4);

  tiff.push(...(little ? [0x49, 0x49] : [0x4d, 0x4d]), ...u16(42), ...u32(ifd0At));
  // IFD0
  tiff.push(...u16(ifd0Entries));
  tiff.push(...entry(0x8769, 4, 1, u32(exifAt)));
  tiff.push(...entry(0x8825, 4, 1, u32(gpsAt)));
  tiff.push(...u32(0));
  // Exif IFD
  tiff.push(...u16(exifEntries));
  if (opts.when) {
    const s = ascii(opts.when);
    tiff.push(...entry(0x9003, 2, s.length, u32(put(s))));
  }
  if (opts.offset) {
    const s = ascii(opts.offset);
    tiff.push(...entry(0x9011, 2, s.length, u32(put(s))));
  }
  tiff.push(...u32(0));
  // GPS IFD
  tiff.push(...u16(gpsEntries));
  if (opts.lat && opts.lon) {
    const rat = (parts: [number, number, number]) =>
      parts.flatMap((p) => [...u32(Math.round(p * 1000)), ...u32(1000)]);
    tiff.push(...entry(1, 2, 2, inline4(ascii(opts.latRef ?? "N"))));
    tiff.push(...entry(2, 5, 3, u32(put(rat(opts.lat)))));
    tiff.push(...entry(3, 2, 2, inline4(ascii("E"))));
    tiff.push(...entry(4, 5, 3, u32(put(rat(opts.lon)))));
  }
  tiff.push(...u32(0));
  dataAt = tiff.length;
  const body = [...[0x45, 0x78, 0x69, 0x66, 0, 0], ...tiff, ...data];
  const segLen = body.length + 2;
  const bytes = [0xff, 0xd8, 0xff, 0xe1, (segLen >> 8) & 0xff, segLen & 0xff, ...body, 0xff, 0xd9];
  return new Uint8Array(bytes).buffer;
}

describe("readJpegExif", () => {
  it("reads the capture time and position", () => {
    const meta = readJpegExif(jpegWithExif({
      when: "2026:11:30 10:15:00",
      offset: "+02:00",
      lat: [32, 4, 30],
      lon: [34, 46, 48],
    }));
    expect(meta.takenAt).toBe(Date.UTC(2026, 10, 30, 8, 15, 0));
    expect(meta.lat).toBeCloseTo(32.075, 4);
    expect(meta.lon).toBeCloseTo(34.78, 4);
  });

  it("works in big-endian files too, and the southern hemisphere", () => {
    const meta = readJpegExif(jpegWithExif({ when: "2026:11:30 10:15:00", lat: [33, 52, 0], lon: [151, 12, 0], latRef: "S", little: false }));
    expect(meta.lat).toBeCloseTo(-33.8667, 3);
    expect(meta.takenAt).toBe(new Date(2026, 10, 30, 10, 15, 0).getTime());
  });

  it("returns nothing for a file without EXIF, or that is not a JPEG", () => {
    expect(readJpegExif(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]).buffer)).toEqual({});
    expect(readJpegExif(new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer)).toEqual({});
    expect(readJpegExif(new ArrayBuffer(0))).toEqual({});
  });

  it("parses EXIF dates", () => {
    expect(parseExifDate("2026:11:30 10:15:42")).toBe(new Date(2026, 10, 30, 10, 15, 42).getTime());
    expect(parseExifDate("0000:00:00 00:00:00")).toBeUndefined();
    expect(parseExifDate(undefined)).toBeUndefined();
  });
});

describe("groupIntoVisits", () => {
  const at = (h: number, m: number, lat?: number, lon?: number): PhotoMeta => ({
    takenAt: new Date(2026, 10, 30, h, m).getTime(),
    lat,
    lon,
  });
  const TLV = [32.0853, 34.7818] as const;
  const HAIFA = [32.794, 34.9896] as const;

  it("splits by a long break", () => {
    const photos = [at(9, 0), at(9, 10), at(9, 25), at(13, 0), at(13, 5)];
    const visits = groupIntoVisits(photos, (p) => p);
    expect(visits.map((v) => v.photos.length)).toEqual([3, 2]);
  });

  it("splits by a change of place even without a break", () => {
    const photos = [at(9, 0, ...TLV), at(9, 5, TLV[0] + 0.001, TLV[1]), at(9, 50, ...HAIFA)];
    const visits = groupIntoVisits(photos, (p) => p);
    expect(visits.map((v) => v.photos.length)).toEqual([2, 1]);
    expect(visits[0].located).toBe(true);
  });

  it("orders by capture time and keeps undated photos apart", () => {
    const late = at(10, 30);
    const early = at(10, 0);
    const undated: PhotoMeta = {};
    const visits = groupIntoVisits([late, undated, early], (p) => p);
    expect(visits).toHaveLength(2);
    expect(visits[0].photos).toEqual([early, late]);
    expect(visits[1].photos).toEqual([undated]);
    expect(visitDate(visits[0])).toBe("2026-11-30");
  });

  it("measures distance", () => {
    expect(distanceMeters({ lat: TLV[0], lon: TLV[1] }, { lat: HAIFA[0], lon: HAIFA[1] })).toBeGreaterThan(80_000);
  });
});

// The field photos on one checklist item.
//
// A photo used to be a single field, and reports in the field still carry it
// that way, so the list lives in two places: `photo` holds the first one and
// `photos` the rest. Reading and writing both go through here, so a report
// written before an element could carry more than one photo still opens with
// its photo in place — and anything that only ever looked at `photo` (the
// report list's thumbnail, an older build still on someone's phone) keeps
// finding it there.

import type { ChecklistItem } from "./types";

export type PhotoFields = Pick<ChecklistItem, "photo" | "photos">;
export type PhotoNoteFields = Pick<ChecklistItem, "photo" | "photos" | "photoNotes" | "photoLarge">;

/** Every field photo on the item, in the order they were added. */
export function itemPhotos(item: PhotoFields): string[] {
  const list: string[] = item.photo ? [item.photo] : [];
  for (const p of item.photos ?? []) if (p && !list.includes(p)) list.push(p);
  return list;
}

/**
 * The patch that stores a photo list back on an item. The same photo is never
 * stored twice: picking one file a second time would otherwise leave a copy
 * behind that the card never shows — and a photo is a data URL, so an unseen
 * copy is real weight in a report that is carried around on a phone.
 */
export function itemPhotosPatch(list: string[]): PhotoFields {
  const clean: string[] = [];
  for (const p of list) if (p && !clean.includes(p)) clean.push(p);
  return { photo: clean[0], photos: clean.length > 1 ? clean.slice(1) : undefined };
}

// ── A note under each photo ─────────────────────────────────────────────────
//
// photoNotes runs alongside the photo list: the note at a place belongs to
// the photo at the same place. So whatever takes a photo out takes its note
// with it (removeItemPhotoPatch), and photos are only ever added at the end,
// where they meet no note yet.

/** The note under every photo of the item, "" where there is none. */
export function itemPhotoNotes(item: PhotoNoteFields): string[] {
  return itemPhotos(item).map((_, i) => item.photoNotes?.[i] ?? "");
}

/** The stored form of a list of notes: nothing at all when every one is empty. */
function notesField(notes: string[]): string[] | undefined {
  const end = notes.reduce((last, n, i) => (n.trim() ? i + 1 : last), 0);
  return end ? notes.slice(0, end) : undefined;
}

/** The patch that sets the note under one photo. */
export function itemPhotoNotePatch(item: PhotoNoteFields, index: number, note: string): Pick<ChecklistItem, "photoNotes"> {
  const notes = itemPhotoNotes(item);
  if (index < 0 || index >= notes.length) return { photoNotes: item.photoNotes };
  notes[index] = note;
  return { photoNotes: notesField(notes) };
}

/** The patch that takes one photo off the item, and its note and size with it. */
export function removeItemPhotoPatch(item: PhotoNoteFields, index: number): PhotoNoteFields {
  const photos = itemPhotos(item);
  const notes = itemPhotoNotes(item);
  const large = itemPhotoLarge(item);
  return {
    ...itemPhotosPatch(photos.filter((_, i) => i !== index)),
    photoNotes: notesField(notes.filter((_, i) => i !== index)),
    photoLarge: largeField(large.filter((_, i) => i !== index)),
  };
}

// ── Enlarged in the report ──────────────────────────────────────────────────
//
// photoLarge runs alongside the photo list the same way photoNotes does: the
// flag at a place belongs to the photo at that place, and goes with it.

/** Whether each photo of the item prints enlarged. */
export function itemPhotoLarge(item: PhotoNoteFields): boolean[] {
  return itemPhotos(item).map((_, i) => !!item.photoLarge?.[i]);
}

/** The stored form: nothing at all when no photo is enlarged. */
function largeField(flags: boolean[]): boolean[] | undefined {
  const end = flags.reduce((last, f, i) => (f ? i + 1 : last), 0);
  return end ? flags.slice(0, end) : undefined;
}

/** The patch that enlarges one photo in the report, or returns it to size. */
export function itemPhotoLargePatch(item: PhotoNoteFields, index: number, large: boolean): Pick<ChecklistItem, "photoLarge"> {
  const flags = itemPhotoLarge(item);
  if (index < 0 || index >= flags.length) return { photoLarge: item.photoLarge };
  flags[index] = large;
  return { photoLarge: largeField(flags) };
}

/**
 * The patch that puts an edited photo in the place of the one it was made
 * from — same place, so its note and its size stay with it.
 */
export function replaceItemPhotoPatch(item: PhotoNoteFields, index: number, dataUrl: string): PhotoNoteFields {
  const photos = itemPhotos(item);
  if (index < 0 || index >= photos.length) return {};
  // An edit that produced a photo already on the item would be dropped by
  // the de-duplication below and shift every note after it; keep the old one.
  if (photos.some((p, i) => p === dataUrl && i !== index)) return {};
  photos[index] = dataUrl;
  return itemPhotosPatch(photos);
}

/**
 * The patch that adds photos at the end of the item, each with its size.
 * Notes need nothing: a photo added at the end meets no note yet.
 */
export function appendItemPhotosPatch(item: PhotoNoteFields, urls: string[], large: boolean[] = []): PhotoNoteFields {
  const before = itemPhotos(item);
  const fresh = urls.filter((u, i) => u && !before.includes(u) && urls.indexOf(u) === i);
  const flags = [...itemPhotoLarge(item), ...fresh.map((u) => !!large[urls.indexOf(u)])];
  return { ...itemPhotosPatch([...before, ...fresh]), photoLarge: largeField(flags) };
}

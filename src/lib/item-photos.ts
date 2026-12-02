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
export type PhotoNoteFields = Pick<ChecklistItem, "photo" | "photos" | "photoNotes">;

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

/** The patch that takes one photo off the item, and its note with it. */
export function removeItemPhotoPatch(item: PhotoNoteFields, index: number): PhotoNoteFields {
  const photos = itemPhotos(item);
  const notes = itemPhotoNotes(item);
  return {
    ...itemPhotosPatch(photos.filter((_, i) => i !== index)),
    photoNotes: notesField(notes.filter((_, i) => i !== index)),
  };
}

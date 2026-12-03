import { describe, expect, it } from "vitest";
import { appendItemPhotosPatch, itemPhotoLarge, itemPhotoLargePatch, itemPhotoNotePatch, itemPhotoNotes, itemPhotos, itemPhotosPatch, removeItemPhotoPatch, replaceItemPhotoPatch } from "./item-photos";

describe("itemPhotos", () => {
  it("reads a report written when an item had one photo", () => {
    expect(itemPhotos({ photo: "a" })).toEqual(["a"]);
  });

  it("reads the first photo and the rest as one list", () => {
    expect(itemPhotos({ photo: "a", photos: ["b", "c"] })).toEqual(["a", "b", "c"]);
  });

  it("reads an item that keeps all of them in photos", () => {
    expect(itemPhotos({ photos: ["a", "b"] })).toEqual(["a", "b"]);
  });

  it("has nothing to show for an item with no photo", () => {
    expect(itemPhotos({})).toEqual([]);
    expect(itemPhotos({ photos: [] })).toEqual([]);
  });

  it("does not show the same photo twice", () => {
    expect(itemPhotos({ photo: "a", photos: ["a", "b"] })).toEqual(["a", "b"]);
  });
});

describe("itemPhotosPatch", () => {
  // The first photo stays in `photo`, so a report saved with several photos
  // still shows one in a build that never heard of the rest.
  it("keeps the first photo where a single photo has always been", () => {
    expect(itemPhotosPatch(["a", "b", "c"])).toEqual({ photo: "a", photos: ["b", "c"] });
  });

  it("leaves no empty list behind for a single photo", () => {
    expect(itemPhotosPatch(["a"])).toEqual({ photo: "a", photos: undefined });
  });

  it("clears both fields when the last photo is removed", () => {
    expect(itemPhotosPatch([])).toEqual({ photo: undefined, photos: undefined });
  });

  it("stores nothing the card would not show", () => {
    // Picking the same file twice — the second one is not a new photo.
    expect(itemPhotosPatch(["a", "b", "a"])).toEqual({ photo: "a", photos: ["b"] });
    expect(itemPhotosPatch(["a", "a"])).toEqual({ photo: "a", photos: undefined });
  });

  it("round-trips whatever was read", () => {
    for (const item of [{ photo: "a" }, { photo: "a", photos: ["b"] }, { photos: ["a", "b", "c"] }, {}]) {
      const list = itemPhotos(item);
      expect(itemPhotos(itemPhotosPatch(list))).toEqual(list);
    }
  });
});

describe("a note under each photo", () => {
  const item = { photo: "a", photos: ["b", "c"] };

  it("reads as empty for a photo nobody wrote about, and for every photo of an older report", () => {
    expect(itemPhotoNotes(item)).toEqual(["", "", ""]);
    expect(itemPhotoNotes({ ...item, photoNotes: ["first"] })).toEqual(["first", "", ""]);
  });

  it("is set under the photo it was written for", () => {
    const withNote = { ...item, ...itemPhotoNotePatch(item, 1, "להנמיך מדרכה") };
    expect(itemPhotoNotes(withNote)).toEqual(["", "להנמיך מדרכה", ""]);
  });

  it("stores nothing when every note is empty", () => {
    const cleared = itemPhotoNotePatch({ ...item, photoNotes: ["", "x"] }, 1, "");
    expect(cleared.photoNotes).toBeUndefined();
  });

  it("ignores a place with no photo", () => {
    expect(itemPhotoNotePatch(item, 5, "x").photoNotes).toBeUndefined();
  });

  it("leaves with its photo, so the others keep their own notes", () => {
    const it0 = { ...item, photoNotes: ["A", "B", "C"] };
    const after = { ...it0, ...removeItemPhotoPatch(it0, 1) };
    expect(itemPhotos(after)).toEqual(["a", "c"]);
    expect(itemPhotoNotes(after)).toEqual(["A", "C"]);
    const first = { ...it0, ...removeItemPhotoPatch(it0, 0) };
    expect(itemPhotos(first)).toEqual(["b", "c"]);
    expect(itemPhotoNotes(first)).toEqual(["B", "C"]);
  });

  it("stays in place when photos are added after it", () => {
    const it0 = { ...item, photoNotes: ["A"] };
    const more = { ...it0, ...itemPhotosPatch([...itemPhotos(it0), "d"]) };
    expect(itemPhotoNotes(more)).toEqual(["A", "", "", ""]);
  });
});

describe("photoLarge — which photos print enlarged", () => {
  it("reads false for every photo when nothing is stored", () => {
    expect(itemPhotoLarge({ photo: "a", photos: ["b"] })).toEqual([false, false]);
  });

  it("sets one photo and stores no trailing falses", () => {
    const item = { photo: "a", photos: ["b", "c"] };
    expect(itemPhotoLargePatch(item, 1, true)).toEqual({ photoLarge: [false, true] });
    expect(itemPhotoLargePatch({ ...item, photoLarge: [false, true] }, 1, false)).toEqual({ photoLarge: undefined });
  });

  it("goes with its photo when an earlier one is removed", () => {
    const item = { photo: "a", photos: ["b", "c"], photoLarge: [false, false, true] };
    expect(removeItemPhotoPatch(item, 0)).toMatchObject({ photo: "b", photos: ["c"], photoLarge: [false, true] });
  });

  it("keeps note and size when an edited photo replaces the original", () => {
    const item = { photo: "a", photos: ["b"], photoNotes: ["", "note"], photoLarge: [false, true] };
    const next = { ...item, ...replaceItemPhotoPatch(item, 1, "b2") };
    expect(itemPhotos(next)).toEqual(["a", "b2"]);
    expect(itemPhotoNotes(next)).toEqual(["", "note"]);
    expect(itemPhotoLarge(next)).toEqual([false, true]);
  });

  it("refuses a replacement that duplicates another photo", () => {
    expect(replaceItemPhotoPatch({ photo: "a", photos: ["b"] }, 1, "a")).toEqual({});
  });

  it("appends photos with their sizes, skipping ones already there", () => {
    const item = { photo: "a", photoLarge: [true] };
    expect(appendItemPhotosPatch(item, ["a", "b", "c"], [false, false, true]))
      .toEqual({ photo: "a", photos: ["b", "c"], photoLarge: [true, false, true] });
  });
});

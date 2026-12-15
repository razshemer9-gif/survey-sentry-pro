import { describe, expect, it } from "vitest";
import { RONIT_BLANK, addRonitElementPhotos, editRonitElementPhoto, removeRonitElementPhoto, ronitConsultant, ronitElementRows, ronitElements, setRonitElementPhotoNote, ronitIdentity, ronitPhotoRows, ronitSegments, ronitText, ronitTopicChecked, ronitTopicPatch, ronitValidity } from "./ronit-farm";
import { DEFAULT_SETTINGS, getSurveyType } from "./types";
import { newReport } from "./storage";
import { reportIdentitySync } from "./report-identity";

describe("קונסטרוקציה- חוות רונית", () => {
  it("is offered under that name and opens on the venue, with nothing in the findings list", () => {
    expect(getSurveyType("construction_ronit_farm").label).toBe("קונסטרוקציה- חוות רונית");
    const r = newReport("construction_ronit_farm");
    expect(r.items).toEqual([]);
    expect(r.placeName).toBe("חוות רונית");
    expect(r.address).toBe("חוות רונית");
  });

  it("prints the form's clauses, with a line where a blank was left", () => {
    const t = ronitText({});
    expect(t.plans).toHaveLength(4);
    expect(t.execution).toHaveLength(3);
    expect(t.topics).toHaveLength(12);
    expect(t.checked).toHaveLength(4);
    expect(t.notes).toHaveLength(6);
    expect(t.closing).toHaveLength(7);
    expect(t.plans[2]).toContain(`שנקבעו ביום ${RONIT_BLANK},`);
    expect(t.topics[0].text).toContain(`${RONIT_BLANK} איש`);
  });

  it("prints the permitted capacity in both places it is asked for", () => {
    const t = ronitText({ ronitCapacity: "350", ronitStageCapacity: "12" });
    expect(t.topics[0].text).toBe("תפוסת קהל – סך הכול כמות מבקרים מותרת 350 איש.");
    expect(t.closing[6]).toBe("תפוסת קהל במקום הינה 350 איש.");
    expect(t.notes[3]).toBe("תפוסת קהל על הבמה הינה 12 איש.");
  });

  it("fills in the dates and the two approval numbers", () => {
    const t = ronitText(
      { ronitElectricianStatus: "number", ronitElectricianApproval: "E-77", ronitGasStatus: "number", ronitGasApproval: "G-9" },
      { visitDate: "14.12.2026", policeDate: "01.12.2026" },
    );
    expect(t.plans[2]).toContain("שנקבעו ביום 01.12.2026,");
    expect(t.execution[0]).toContain("כי ביום 14.12.2026 ביקרתי");
    expect(t.topics[9].text).toContain("שמספרו E-77");
    expect(t.topics[10].text).toContain("שמספרו G-9");
  });

  it("ticks the ten general topics until one is unticked, and ticks it back", () => {
    const general = ronitText({}).topics.filter((_, i) => i !== 9 && i !== 10);
    expect(general.every((t) => t.checked)).toBe(true);
    const off = ronitTopicPatch({}, 6, false);
    expect(off.ronitTopicsOff).toEqual([6]);
    expect(ronitTopicChecked(off, 6)).toBe(false);
    expect(ronitTopicChecked(off, 5)).toBe(true);
    expect(ronitTopicPatch(off, 6, true).ronitTopicsOff).toEqual([]);
  });

  it("starts the electricity and gas approvals as לא רלוונטי, unticked", () => {
    const t = ronitText({});
    expect(t.topics[9]).toEqual({ text: "אישור חשמלאי מוסמך/מהנדס חשמל – לא רלוונטי.", checked: false });
    expect(t.topics[10]).toEqual({ text: "אישור טכנאי גז – לא רלוונטי.", checked: false });
  });

  it("says when an approval has not arrived yet, and ticks it only once it has a number", () => {
    const pending = ronitText({ ronitGasStatus: "pending" });
    expect(pending.topics[10]).toEqual({ text: "אישור טכנאי גז – טרם התקבל אישור.", checked: false });
    const got = ronitText({ ronitGasStatus: "number", ronitGasApproval: "G-9" });
    expect(got.topics[10]).toEqual({ text: "אישור טכנאי גז שמספרו G-9", checked: true });
    // A number left over from before the answer changed is not printed.
    expect(ronitText({ ronitGasStatus: "not_relevant", ronitGasApproval: "G-9" }).topics[10].text).not.toContain("G-9");
  });

  it("prints the business number when there is one, and the form's dash when not", () => {
    expect(ronitText({}).plans[1]).toContain("ואשר מספרו הינו – (להלן תוכניות העסק)");
    expect(ronitText({ ronitBusinessNumber: "4471" }).plans[1]).toContain("ואשר מספרו הינו 4471 (להלן תוכניות העסק)");
  });

  it("words the validity once: the first page always follows the stability report", () => {
    const v = ronitValidity({ ronitValidDates: "14.12.2026 – 15.12.2026", ronitValidUntilHour: "23:00" });
    expect(v.inspection).toBe("תוקף הבדיקה הינו לתאריכים 14.12.2026 – 15.12.2026 ועד לשעה 23:00.");
    expect(v.approval).toBe("14.12.2026 – 15.12.2026 עד השעה 23:00");
    expect(ronitValidity({ ronitValidDates: "14.12.2026" }).approval).toBe("14.12.2026");
    expect(ronitValidity({}).approval).toBe("");
  });

  it("leaves empty rows out of the list of inspected structures", () => {
    expect(ronitElements({ ronitElements: [{ id: "a", text: " במה " }, { id: "b", text: "  " }, { id: "c", text: "גגון" }] }))
      .toEqual(["במה", "גגון"]);
  });
});

describe("an inspected element's description and photographs", () => {
  it("keeps an element that has only a description or a photograph, and drops one with nothing", () => {
    const rows = ronitElementRows({ ronitElements: [
      { id: "a", text: "במה", details: " 8x6 מ' ", photos: ["P1", "P2"], photoNotes: ["מבט מלפנים"] },
      { id: "b", text: "", photos: ["P3"] },
      { id: "c", text: " ", details: " " },
    ] });
    expect(rows).toEqual([
      { text: "במה", details: "8x6 מ'", photos: [{ src: "P1", note: "מבט מלפנים", large: false }, { src: "P2", note: "", large: false }] },
      { text: "", details: "", photos: [{ src: "P3", note: "", large: false }] },
    ]);
  });

  it("adds photographs at the end and never stores one twice", () => {
    const el = addRonitElementPhotos({ id: "a", text: "במה", photos: ["P1"] }, ["P1", "P2", "P2", "P3"]);
    expect(el.photos).toEqual(["P1", "P2", "P3"]);
  });

  it("takes a photograph's note off with it, and leaves the others with theirs", () => {
    const el = { id: "a", text: "במה", photos: ["P1", "P2", "P3"], photoNotes: ["א", "ב", "ג"] };
    const without = removeRonitElementPhoto(el, 1);
    expect(without.photos).toEqual(["P1", "P3"]);
    expect(without.photoNotes).toEqual(["א", "ג"]);
    const none = removeRonitElementPhoto({ id: "a", text: "במה", photos: ["P1"], photoNotes: ["א"] }, 0);
    expect(none.photos).toBeUndefined();
    expect(none.photoNotes).toBeUndefined();
  });

  it("puts an edited photograph back in its place, with its note, and marks it enlarged", () => {
    const el = { id: "a", text: "במה", photos: ["P1", "P2", "P3"], photoNotes: ["א", "ב", "ג"] };
    const edited = editRonitElementPhoto(el, 1, "P2-marked", true);
    expect(edited.photos).toEqual(["P1", "P2-marked", "P3"]);
    expect(edited.photoNotes).toEqual(["א", "ב", "ג"]);
    expect(edited.photoLarge).toEqual([false, true]);
    expect(ronitElementRows({ ronitElements: [edited] })[0].photos.map((p) => p.large)).toEqual([false, true, false]);
    // Back to its usual size: nothing is stored.
    expect(editRonitElementPhoto(edited, 1, "P2-marked", false).photoLarge).toBeUndefined();
    // An edit that lands on a photograph already there keeps the old one.
    expect(editRonitElementPhoto(el, 1, "P1", false).photos).toEqual(["P1", "P2", "P3"]);
  });

  it("takes an enlarged photograph's size off with it", () => {
    const el = { id: "a", text: "במה", photos: ["P1", "P2", "P3"], photoLarge: [false, true] };
    expect(removeRonitElementPhoto(el, 0).photoLarge).toEqual([true]);
    expect(removeRonitElementPhoto(el, 1).photoLarge).toBeUndefined();
  });

  it("sets the note under one photograph", () => {
    const el = setRonitElementPhotoNote({ id: "a", text: "במה", photos: ["P1", "P2"] }, 1, "חיבורים");
    expect(el.photoNotes).toEqual(["", "חיבורים"]);
    expect(setRonitElementPhotoNote(el, 1, "").photoNotes).toBeUndefined();
    expect(setRonitElementPhotoNote(el, 5, "x")).toBe(el);
  });
});

describe("פרטי יועץ בטיחות", () => {
  it("defaults to הנדסאי בניין, registered in פנקס ההנדסאים", () => {
    expect(ronitConsultant(undefined)).toEqual({ profession: "הנדסאי בניין", otherProfession: undefined, registry: "הנדסאים", registered: true });
  });

  it("takes the profession and the register from the type's settings", () => {
    const c = ronitConsultant({ ronitProfession: "מהנדס", ronitRegistry: "מהנדסים ואדריכלים", ronitRegistered: false });
    expect(c).toEqual({ profession: "מהנדס", otherProfession: undefined, registry: "מהנדסים ואדריכלים", registered: false });
  });

  it("treats a profession that is not one of the form's five as אחר", () => {
    expect(ronitConsultant({ ronitProfession: "קונסטרוקטור" }).otherProfession).toBe("קונסטרוקטור");
    expect(ronitConsultant({ ronitProfession: "" }).otherProfession).toBe("");
  });

  it("copies the writer's name, identity number and mobile from their settings", () => {
    const settings = { ...DEFAULT_SETTINGS, consultantName: "ישראל ישראלי", idNumber: "123456782", phone: "050-0000000" };
    expect(ronitIdentity(settings)).toEqual({
      elementInspectorName: "ישראל ישראלי", ronitConsultantId: "123456782", ronitConsultantPhone: "050-0000000",
    });
    // Nothing set, nothing copied — an empty box never wipes the report.
    expect(ronitIdentity(DEFAULT_SETTINGS)).toEqual({});
  });

  it("keeps a report in step with its writer's settings, and nobody else's", () => {
    const settings = { ...DEFAULT_SETTINGS, consultantName: "ישראל ישראלי", idNumber: "123456782" };
    const r = { ...newReport("construction_ronit_farm"), ownerId: "writer" };
    expect(reportIdentitySync(r, settings, "writer")).toEqual({ elementInspectorName: "ישראל ישראלי", ronitConsultantId: "123456782" });
    expect(reportIdentitySync(r, settings, "someone-else")).toBeNull();
  });
});

describe("ronitSegments", () => {
  it("separates what was typed in from the form's wording, and knows a date", () => {
    const t = ronitText({ ronitCapacity: "400", ronitValidDates: "15.12.2026" }, { visitDate: "14.12.2026" }, { mark: true });
    expect(ronitSegments(t.topics[0].text)).toEqual([
      { text: "תפוסת קהל – סך הכול כמות מבקרים מותרת ", entered: false, date: false },
      { text: "400", entered: true, date: false },
      { text: " איש.", entered: false, date: false },
    ]);
    expect(ronitSegments(t.execution[0]).find((s) => s.entered)).toEqual({ text: "14.12.2026", entered: true, date: true });
    // A blank stays a plain line to fill in by hand.
    expect(ronitSegments(t.notes[3]).some((s) => s.entered)).toBe(false);
  });

  it("leaves the text unmarked unless asked", () => {
    const plain = ronitText({ ronitCapacity: "400" });
    const marked = ronitText({ ronitCapacity: "400" }, {}, { mark: true });
    expect(ronitSegments(plain.topics[0].text)).toHaveLength(1);
    expect(ronitSegments(marked.closing[6]).map((s) => s.text).join("")).toBe(plain.closing[6]);
  });
});

describe("ronitPhotoRows", () => {
  const photo = (src: string, large = false) => ({ src, note: "", large });
  const shape = (photos: ReturnType<typeof photo>[]) => ronitPhotoRows(photos).map((r) => `${r.kind}:${r.photos.map((p) => p.src).join("+")}`);

  it("puts regular photographs two to a row, and the odd one on a row of its own", () => {
    expect(shape([photo("a"), photo("b"), photo("c")])).toEqual(["pair:a+b", "single:c"]);
    expect(shape([photo("a")])).toEqual(["single:a"]);
    expect(shape([])).toEqual([]);
  });

  it("gives an enlarged photograph a row of its own", () => {
    expect(shape([photo("a", true), photo("b", true)])).toEqual(["large:a", "large:b"]);
  });

  it("pairs two regular photographs across an enlarged one, rather than leaving each beside an empty half row", () => {
    expect(shape([photo("a"), photo("b", true), photo("c")])).toEqual(["pair:a+c", "large:b"]);
    expect(shape([photo("a", true), photo("b"), photo("c", true), photo("d"), photo("e")])).toEqual(["large:a", "pair:b+d", "large:c", "single:e"]);
  });

  it("remembers each photograph's place in the element", () => {
    expect(ronitPhotoRows([photo("a"), photo("b", true), photo("c")]).flatMap((r) => r.photos.map((p) => p.index))).toEqual([0, 2, 1]);
  });
});

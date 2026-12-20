import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { useEffect, useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { Project } from "@/lib/projects/api";
import type { Photo } from "@/lib/projects/siteMap";
import { kindsOf, type Mark } from "@/lib/projects/siteMarks";
import { reframe } from "@/lib/projects/siteEdit";
import { DrawHint, FitBar, MarkPanel, SiteBoard, SizeAsk } from "./SiteBoard";

const ev = new Map(kindsOf("mass_event").map((k) => [k.id, k]));
const st = new Map(kindsOf("storage").map((k) => [k.id, k]));
const noop = () => undefined;

function panel(mark: Mark, kind = ev.get(mark.kind)!, size = {}, more: Partial<Parameters<typeof MarkPanel>[0]> = {}) {
  const onText = vi.fn();
  const onFlag = vi.fn();
  render(<MarkPanel mark={mark} kind={kind} size={size} onText={onText} onFlag={onFlag} onDelete={noop} onClose={noop} {...more} />);
  return { onText, onFlag };
}

describe("the selected mark: one slim line, a box only where there is something to type", () => {
  it("a contour: its area, fit to photo, and no text box at all", () => {
    const onFit = vi.fn();
    panel({ id: "c", kind: "contour", px: [] }, undefined, { area: 10503.24, length: 420 }, { onFit });
    expect(screen.getByText("קונטור האירוע / גדר")).toBeTruthy();
    expect(screen.getByText('10,503.2 מ"ר')).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByText(/הקיפו/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "התאמה לתצלום" }));
    expect(onFit).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "מחיקה" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "סגירה" })).toBeTruthy();
  });

  it("an exit: one box for its width, on the number keypad, and no line that explains a button", () => {
    const { onText } = panel({ id: "e", kind: "exit", px: [] });
    expect(screen.queryByText(/גוררים/)).toBeNull();
    const box = screen.getByRole("textbox", { name: "רוחב (מ')" });
    expect(box.getAttribute("inputmode")).toBe("decimal");
    expect(box.getAttribute("placeholder")).toBe("רוחב (מ')");
    fireEvent.change(box, { target: { value: "1.8" } });
    expect(onText).toHaveBeenCalledWith("1.8");
    expect(screen.queryByRole("button", { name: "התאמה לתצלום" })).toBeNull();
  });

  // Owner, 20.12.2026: a block's size is typed, not stretched; a tap on it offers the size again, or to remove it.
  it("a stage: its size as text, 'עריכה' and delete; no size boxes, no stretching, no fit to photo", () => {
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    panel({ id: "s", kind: "stage", px: [], block: { c: { x: 0, y: 0 }, w: 12, l: 8, a: 0 } }, undefined, { area: 96 }, { onEdit, onDelete });
    expect(screen.getByText("12 × 8 מ'")).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByText(/מותחים|מסובבים/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "עריכה" }));
    expect(onEdit).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "מחיקה" }));
    expect(onDelete).toHaveBeenCalled();
  });

  it("a stand: what it is shows next to its size; it is typed with the size, not here", () => {
    panel({ id: "s", kind: "structure", px: [], text: "דוכן מזון", block: { c: { x: 0, y: 0 }, w: 3, l: 3, a: 0 } }, undefined, { area: 9 }, { onEdit: noop });
    expect(screen.getByText("3 × 3 מ' · דוכן מזון")).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("a stand drawn by its corners (an older map): what it is, as text", () => {
    panel({ id: "s", kind: "structure", px: [], text: "דוכן מזון" });
    const box = screen.getByRole("textbox", { name: "מה זה" }) as HTMLInputElement;
    expect(box.value).toBe("דוכן מזון");
    expect(box.getAttribute("inputmode")).toBe("text");
  });

  it("a text typed before stays editable, so it can be cleared", () => {
    const { onText } = panel({ id: "c", kind: "contour", px: [], text: "ישן" });
    fireEvent.change(screen.getByRole("textbox", { name: "מלל" }), { target: { value: "" } });
    expect(onText).toHaveBeenCalledWith("");
  });

  it("a storage hydrant: the double-tap tick, no text box", () => {
    const { onFlag } = panel({ id: "h", kind: "hydrant", px: [] }, st.get("hydrant")!);
    expect(screen.queryByRole("textbox")).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: 'ברז כפול 2*3"' }));
    expect(onFlag).toHaveBeenCalledWith("double", true);
  });
});

describe("a block's size is asked before it lands", () => {
  it("empty boxes on the number keypad; nothing is added until both are real numbers", () => {
    const onOk = vi.fn();
    render(<SizeAsk kind={ev.get("stage")!} onOk={onOk} onCancel={noop} />);
    const w = screen.getByRole("textbox", { name: "רוחב (מ')" }) as HTMLInputElement;
    const l = screen.getByRole("textbox", { name: "אורך (מ')" }) as HTMLInputElement;
    expect([w.value, l.value]).toEqual(["", ""]);
    expect(w.getAttribute("inputmode")).toBe("decimal");
    const add = screen.getByRole("button", { name: "הוספה" }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    fireEvent.change(w, { target: { value: "10" } });
    expect(add.disabled).toBe(true);
    fireEvent.change(l, { target: { value: "0" } });
    expect(add.disabled).toBe(true);
    fireEvent.change(l, { target: { value: "6,5" } });
    fireEvent.click(add);
    expect(onOk).toHaveBeenCalledWith(10, 6.5, "");
    expect(screen.queryByRole("textbox", { name: "מה זה" })).toBeNull(); // nothing to type on a stage
  });

  it("a stand also asks what it is; changing a block starts from what it has", () => {
    const onOk = vi.fn();
    const onCancel = vi.fn();
    render(<SizeAsk kind={ev.get("structure")!} block={{ w: 3, l: 4 }} text="דוכן מזון" onOk={onOk} onCancel={onCancel} />);
    expect((screen.getByRole("textbox", { name: "רוחב (מ')" }) as HTMLInputElement).value).toBe("3");
    expect((screen.getByRole("textbox", { name: "מה זה" }) as HTMLInputElement).value).toBe("דוכן מזון");
    fireEvent.change(screen.getByRole("textbox", { name: "אורך (מ')" }), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "עדכון" }));
    expect(onOk).toHaveBeenCalledWith(3, 5, "דוכן מזון");
    fireEvent.click(screen.getByRole("button", { name: "ביטול" }));
    expect(onCancel).toHaveBeenCalled();
  });
});

describe("short lines in the bar", () => {
  it("while drawing the contour: what it is, how many corners, what to go round", () => {
    render(<DrawHint kind={ev.get("contour")} points={3} />);
    expect(screen.getByText("קונטור האירוע / גדר · 3 נקודות")).toBeTruthy();
    expect(screen.getByText("הקיפו את כל שטח האירוע")).toBeTruthy();
    expect(screen.queryByText(/מעבירים אצבע/)).toBeNull();
  });

  it("after fit to photo, the worker says yes or no", () => {
    const yes = vi.fn(), no = vi.fn();
    render(<FitBar moved={1.24} onYes={yes} onNo={no} />);
    expect(screen.getByText("ככה זה נראה נכון?")).toBeTruthy();
    expect(screen.getByText("זז עד 1.2 מ'")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "לא" }));
    fireEvent.click(screen.getByRole("button", { name: /טוב/ }));
    expect(no).toHaveBeenCalledTimes(1);
    expect(yes).toHaveBeenCalledTimes(1);
  });
});

// ── the board itself, on a stand-in canvas (jsdom draws nothing) ──

describe("the board", () => {
  const restore: (() => void)[] = [];
  beforeAll(() => {
    const ctx = new Proxy({}, {
      get: (_t, key) => (key === "getImageData" ? (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) : () => undefined),
      set: () => true,
    });
    const gc = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = (() => ctx) as unknown as typeof gc;
    restore.push(() => { HTMLCanvasElement.prototype.getContext = gc; });
    for (const [key, v] of [["clientWidth", 390], ["clientHeight", 600]] as const) {
      const d = Object.getOwnPropertyDescriptor(HTMLElement.prototype, key);
      Object.defineProperty(HTMLElement.prototype, key, { configurable: true, get: () => v });
      restore.push(() => { if (d) Object.defineProperty(HTMLElement.prototype, key, d); });
    }
    // jsdom has no pointer events and no pointer capture.
    const pe = (globalThis as { PointerEvent?: unknown }).PointerEvent;
    class FakePointerEvent extends MouseEvent {
      pointerId: number;
      constructor(type: string, init: PointerEventInit = {}) { super(type, init); this.pointerId = init.pointerId ?? 0; }
    }
    (globalThis as { PointerEvent?: unknown }).PointerEvent = FakePointerEvent;
    restore.push(() => { (globalThis as { PointerEvent?: unknown }).PointerEvent = pe; });
    const cap = Element.prototype.setPointerCapture;
    Element.prototype.setPointerCapture = noop;
    restore.push(() => { Element.prototype.setPointerCapture = cap; });
    const ro = globalThis.ResizeObserver;
    globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
    restore.push(() => { globalThis.ResizeObserver = ro; });
  });
  afterAll(() => restore.forEach((f) => f()));

  function Board({ seen, onRange, onShift, ranging, moved = 0 }: {
    seen: (m: Mark[]) => void; onRange?: (r: number) => void; onShift?: (d: { x: number; y: number }) => void; ranging?: boolean;
    /** The photo moved this many pixels east, as the map screen does it: the marks come over with the ground. */
    moved?: number;
  }) {
    const [marks, setMarks] = useState<Mark[]>([]);
    seen(marks);
    const canvas = document.createElement("canvas");
    canvas.width = 800; canvas.height = 800;
    const [photo, setPhoto] = useState<Photo>({
      canvas, missing: 0, total: 16,
      frame: { provider: "govmap", layer: "x", z: 19, x0: 312_000 * 2, y0: 212_000 * 2, width: 800, height: 800, mpp: 0.25,
        centre: { lat: 32.08, lon: 34.78, E: 180000, N: 665000 }, locatedBy: "gps" },
    });
    useEffect(() => {
      if (!moved) return;
      setPhoto((ph) => {
        const to = { ...ph.frame, x0: ph.frame.x0 + moved };
        setMarks((ms) => reframe(ms, ph.frame, to));
        return { ...ph, frame: to };
      });
    }, [moved]);
    const project = { id: "p", code: "EV-1", title: "אירוע", type_code: "mass_event", expected_attendance: 3000, details: {} } as unknown as Project;
    return <SiteBoard project={project} photo={photo} marks={marks} setMarks={setMarks} here={null} onBack={noop} onClose={noop} onSave={async () => undefined}
      onRange={onRange} onShift={onShift} ranging={ranging} />;
  }

  /** One finger across the photo, from the middle of the screen (390 × 600 here; the 800 px photo fits its width). */
  function drag(dx: number, dy: number) {
    const cv = document.querySelector("canvas")!;
    fireEvent.pointerDown(cv, { pointerId: 1, clientX: 195, clientY: 300 });
    fireEvent.pointerMove(cv, { pointerId: 1, clientX: 195 + dx / 2, clientY: 300 + dy / 2 });
    fireEvent.pointerMove(cv, { pointerId: 1, clientX: 195 + dx, clientY: 300 + dy });
    fireEvent.pointerUp(cv, { pointerId: 1, clientX: 195 + dx, clientY: 300 + dy });
  }

  // Owner, 20.12.2026: "sometimes it opens not quite on the place, and needs a little adjustment".
  it("the photo dragged past its edge asks for itself moved there; a small drag does not", () => {
    const onShift = vi.fn();
    render(<Board seen={noop} onShift={onShift} />);
    drag(20, 0);
    expect(onShift).not.toHaveBeenCalled();
    drag(100, 0); // 100 screen px more to the right: the ground to the west comes in
    expect(onShift).toHaveBeenCalledTimes(1);
    const d = onShift.mock.calls[0][0];
    expect(d.y).toBe(0);
    expect(d.x).toBeLessThan(-200); // 120 screen px at 390/800 a pixel: about 246 photo px west
    expect(d.x).toBeGreaterThan(-300);
  });

  it("while a photo is on its way, a drag asks for nothing", () => {
    const onShift = vi.fn();
    render(<Board seen={noop} onShift={onShift} ranging />);
    drag(150, 0);
    expect(onShift).not.toHaveBeenCalled();
  });

  it("after the photo moved, undo brings back marks where they were on the ground", () => {
    let marks: Mark[] = [];
    const { rerender } = render(<Board seen={(m) => { marks = m; }} />);
    const row = () => within(screen.getByRole("group", { name: "פריטים" }));
    fireEvent.click(row().getByRole("button", { name: "יציאת חירום" }));
    const first = marks[0].px[0];
    rerender(<Board seen={(m) => { marks = m; }} moved={100} />);
    expect(marks[0].px[0]).toEqual({ x: first.x - 100, y: first.y }); // the same spot on the ground
    const close = () => fireEvent.click(within(screen.getByRole("group", { name: "יציאת חירום" })).getByRole("button", { name: "סגירה" }));
    close();
    fireEvent.click(row().getByRole("button", { name: "יציאת חירום" }));
    expect(marks).toHaveLength(2);
    close();
    fireEvent.click(screen.getByRole("button", { name: "ביטול אחרון" }));
    expect(marks).toHaveLength(1);
    expect(marks[0].px[0]).toEqual({ x: first.x - 100, y: first.y });
    fireEvent.click(screen.getByRole("button", { name: "ביטול אחרון" }));
    expect(marks).toHaveLength(0);
  });

  it("missions on top; nothing explains the buttons", () => {
    render(<Board seen={noop} />);
    const pills = within(screen.getByRole("group", { name: "משימות" })).getAllByRole("button").map((b) => b.textContent!.trim());
    expect(pills.slice(0, 2)).toEqual(["קונטור האירוע / גדר", "יציאת חירום 0/4"]);
    expect(pills[2]).toMatch(/^בדיקות/);
    expect(screen.queryByText(/גוררים פריט/)).toBeNull();
  });

  // Owner, 20.12.2026: "the moment I press the stage it asks its size; on V it opens, and I only move and turn it".
  it("a stage asks its size first, lands with that size, and its size is changed from its own bar", () => {
    let marks: Mark[] = [];
    render(<Board seen={(m) => { marks = m; }} />);
    const row = () => within(screen.getByRole("group", { name: "פריטים" }));
    fireEvent.click(row().getByRole("button", { name: "במה" }));
    expect(marks).toHaveLength(0); // nothing on the photo until the size is given
    const ask = within(screen.getByRole("group", { name: "מידות: במה" }));
    fireEvent.change(ask.getByRole("textbox", { name: "רוחב (מ')" }), { target: { value: "10" } });
    fireEvent.change(ask.getByRole("textbox", { name: "אורך (מ')" }), { target: { value: "6" } });
    fireEvent.click(ask.getByRole("button", { name: "הוספה" }));

    expect(marks).toHaveLength(1);
    expect(marks[0].block).toMatchObject({ w: 10, l: 6, a: 0 });
    const xs = () => marks[0].px.map((p) => p.x), ys = () => marks[0].px.map((p) => p.y);
    expect(Math.round(Math.max(...xs()) - Math.min(...xs()))).toBe(40); // 10 m at 0.25 m a pixel
    expect(Math.round(Math.max(...ys()) - Math.min(...ys()))).toBe(24);
    expect(screen.queryByRole("group", { name: "מידות: במה" })).toBeNull();

    // It is selected: one line with its size, "עריכה" and delete.
    const stage = () => within(screen.getByRole("group", { name: "במה" }));
    expect(stage().getByText("10 × 6 מ'")).toBeTruthy();
    expect(stage().queryByRole("textbox")).toBeNull();
    fireEvent.click(stage().getByRole("button", { name: "עריכה" }));
    const again = within(screen.getByRole("group", { name: "מידות: במה" }));
    expect((again.getByRole("textbox", { name: "רוחב (מ')" }) as HTMLInputElement).value).toBe("10");
    fireEvent.change(again.getByRole("textbox", { name: "רוחב (מ')" }), { target: { value: "20" } });
    fireEvent.click(again.getByRole("button", { name: "עדכון" }));
    expect(marks).toHaveLength(1);
    expect(marks[0].block).toMatchObject({ w: 20, l: 6 });
    expect(Math.round(Math.max(...xs()) - Math.min(...xs()))).toBe(80);

    // Undo takes the new size back; delete takes the stage out.
    fireEvent.click(stage().getByRole("button", { name: "סגירה" }));
    fireEvent.click(screen.getByRole("button", { name: "ביטול אחרון" }));
    expect(marks[0].block!.w).toBe(10);
    fireEvent.click(row().getByRole("button", { name: "במה" }));
    fireEvent.click(within(screen.getByRole("group", { name: "מידות: במה" })).getByRole("button", { name: "ביטול" }));
    expect(marks).toHaveLength(1); // asked and cancelled: nothing added
  });

  it("a stand is asked what it is together with its size", () => {
    let marks: Mark[] = [];
    render(<Board seen={(m) => { marks = m; }} />);
    fireEvent.click(within(screen.getByRole("group", { name: "פריטים" })).getByRole("button", { name: "דוכן / מבנה" }));
    const ask = within(screen.getByRole("group", { name: "מידות: דוכן / מבנה" }));
    fireEvent.change(ask.getByRole("textbox", { name: "רוחב (מ')" }), { target: { value: "3" } });
    fireEvent.change(ask.getByRole("textbox", { name: "אורך (מ')" }), { target: { value: "2.5" } });
    fireEvent.change(ask.getByRole("textbox", { name: "מה זה" }), { target: { value: "דוכן מזון" } });
    fireEvent.click(ask.getByRole("button", { name: "הוספה" }));
    expect(marks[0]).toMatchObject({ kind: "structure", text: "דוכן מזון", block: { w: 3, l: 2.5 } });
    fireEvent.click(within(screen.getByRole("group", { name: "דוכן / מבנה" })).getByRole("button", { name: "מחיקה" }));
    expect(marks).toHaveLength(0);
  });

  it("an exit still drops at once from its mission", () => {
    let marks: Mark[] = [];
    render(<Board seen={(m) => { marks = m; }} />);
    const todo = () => within(screen.getByRole("group", { name: "משימות" }));
    fireEvent.click(todo().getByRole("button", { name: "יציאת חירום 0/4" }));
    expect(marks.filter((m) => m.kind === "exit")).toHaveLength(1);
    expect(todo().getByRole("button", { name: "יציאת חירום 1/4" })).toBeTruthy();
    expect(within(screen.getByRole("group", { name: "יציאת חירום" })).getByRole("textbox", { name: "רוחב (מ')" })).toBeTruthy();
    fireEvent.click(within(screen.getByRole("group", { name: "יציאת חירום" })).getByRole("button", { name: "סגירה" }));
    fireEvent.click(screen.getByRole("button", { name: "ביטול אחרון" }));
    expect(marks).toHaveLength(0);
  });

  // Owner, 20.12.2026: how far round the place the photo reaches is chosen on the photo, not before it.
  it("how far the photo reaches is chosen on the photo itself", () => {
    const onRange = vi.fn();
    render(<Board seen={noop} onRange={onRange} />);
    const open = screen.getByRole("button", { name: /100 מ' מסביב/ }); // 800 px at 0.25 m a pixel
    expect(screen.queryByRole("group", { name: "כמה שטח מסביב" })).toBeNull();
    fireEvent.click(open);
    const list = within(screen.getByRole("group", { name: "כמה שטח מסביב" }));
    expect(list.getAllByRole("button").map((b) => b.textContent)).toEqual(["75 מ'", "100 מ'", "150 מ'", "200 מ'", "300 מ'", "600 מ'"]);
    expect(list.getByRole("button", { name: "100 מ'" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(list.getByRole("button", { name: "300 מ'" }));
    expect(onRange).toHaveBeenCalledWith(300);
    expect(screen.queryByRole("group", { name: "כמה שטח מסביב" })).toBeNull();
    // The one it already has: closes, asks for nothing.
    fireEvent.click(open);
    fireEvent.click(within(screen.getByRole("group", { name: "כמה שטח מסביב" })).getByRole("button", { name: "100 מ'" }));
    expect(onRange).toHaveBeenCalledTimes(1);
  });

  it("while the other photo is on its way the board says so", () => {
    render(<Board seen={noop} onRange={noop} ranging />);
    expect(screen.getByRole("status").textContent).toMatch(/מביא תצלום/);
  });

  it("the checks fold under one pill", () => {
    render(<Board seen={noop} />);
    const pill = screen.getByRole("button", { name: /בדיקות/ });
    expect(pill.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(pill);
    expect(pill.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText(/יציאות: סומנו 0, נדרשות 4/)).toBeTruthy();
  });

  it("the contour starts drawing; the bar says what to go round", () => {
    render(<Board seen={noop} />);
    fireEvent.click(within(screen.getByRole("group", { name: "משימות" })).getByRole("button", { name: "קונטור האירוע / גדר" }));
    expect(screen.getByText("הקיפו את כל שטח האירוע")).toBeTruthy();
    expect(screen.getByRole("button", { name: "סיום" })).toBeTruthy();
  });
});

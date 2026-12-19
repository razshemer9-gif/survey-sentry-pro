import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { Project } from "@/lib/projects/api";
import type { Photo } from "@/lib/projects/siteMap";
import { kindsOf, type Mark } from "@/lib/projects/siteMarks";
import { DrawHint, FitBar, MarkPanel, SiteBoard, ToolHint } from "./SiteBoard";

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
  it("a contour: its area, how to fix it, fit to photo, and no text box at all", () => {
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

  it("an exit: one box for its width, on the number keypad; a pin is dragged", () => {
    const { onText } = panel({ id: "e", kind: "exit", px: [] });
    expect(screen.getByText("גוררים כדי להזיז")).toBeTruthy();
    const box = screen.getByRole("textbox", { name: "רוחב (מ')" });
    expect(box.getAttribute("inputmode")).toBe("decimal");
    expect(box.getAttribute("placeholder")).toBe("רוחב (מ')");
    fireEvent.change(box, { target: { value: "1.8" } });
    expect(onText).toHaveBeenCalledWith("1.8");
    expect(screen.queryByRole("button", { name: "התאמה לתצלום" })).toBeNull();
  });

  it("a stage: a quarter turn and its size in metres", () => {
    const onTurn = vi.fn();
    const onSize = vi.fn();
    panel({ id: "s", kind: "stage", px: [], block: { c: { x: 0, y: 0 }, w: 12, l: 8, a: 0 } }, undefined, { area: 96 }, { onTurn, onSize });
    expect(screen.getByText('96 מ"ר')).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "סיבוב ברבע" }));
    expect(onTurn).toHaveBeenCalled();
    expect((screen.getByRole("textbox", { name: "רוחב (מ')" }) as HTMLInputElement).value).toBe("12");
    fireEvent.change(screen.getByRole("textbox", { name: "אורך (מ')" }), { target: { value: "10" } });
    expect(onSize).toHaveBeenCalledWith(12, 10);
    fireEvent.change(screen.getByRole("textbox", { name: "רוחב (מ')" }), { target: { value: "0" } });
    expect(onSize).toHaveBeenCalledTimes(1); // not a size
  });

  it("a stand: what it is, as text", () => {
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

describe("how to play: short lines in the bar", () => {
  it("while drawing the contour", () => {
    render(<DrawHint kind={ev.get("contour")} points={3} />);
    expect(screen.getByText("קונטור האירוע / גדר · 3 נקודות")).toBeTruthy();
    expect(screen.getByText("הקיפו את כל שטח האירוע. מעבירים אצבע לאורך הקו, או נוגעים בפינות. שתי אצבעות מזיזות את התצלום.")).toBeTruthy();
  });

  it("before anything is selected", () => {
    render(<ToolHint />);
    expect(screen.getByText("גוררים פריט מהשורה אל המקום בתצלום, או נוגעים בו. נגיעה בסימון בוחרת אותו.")).toBeTruthy();
  });

  it("after fit to photo, the worker says yes or no", () => {
    const yes = vi.fn(), no = vi.fn();
    render(<FitBar moved={1.24} onYes={yes} onNo={no} />);
    expect(screen.getByText("ככה זה נראה נכון?")).toBeTruthy();
    expect(screen.getByText("הקו המקווקו · זז עד 1.2 מ'")).toBeTruthy();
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
    const ro = globalThis.ResizeObserver;
    globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
    restore.push(() => { globalThis.ResizeObserver = ro; });
  });
  afterAll(() => restore.forEach((f) => f()));

  function Board({ seen }: { seen: (m: Mark[]) => void }) {
    const [marks, setMarks] = useState<Mark[]>([]);
    seen(marks);
    const canvas = document.createElement("canvas");
    canvas.width = 800; canvas.height = 800;
    const [photo] = useState<Photo>({
      canvas, missing: 0, total: 16,
      frame: { provider: "govmap", layer: "x", z: 19, x0: 312_000 * 2, y0: 212_000 * 2, width: 800, height: 800, mpp: 0.25,
        centre: { lat: 32.08, lon: 34.78, E: 180000, N: 665000 }, locatedBy: "gps" },
    });
    const project = { id: "p", code: "EV-1", title: "אירוע", type_code: "mass_event", expected_attendance: 3000, details: {} } as unknown as Project;
    return <SiteBoard project={project} photo={photo} marks={marks} setMarks={setMarks} here={null} onBack={noop} onClose={noop} onSave={async () => undefined} />;
  }

  it("missions on top; a stage dropped from the row is 12 × 8 m and turns and grows; an exit from its mission", () => {
    let marks: Mark[] = [];
    render(<Board seen={(m) => { marks = m; }} />);
    const todo = () => within(screen.getByRole("group", { name: "משימות" }));
    const pills = todo().getAllByRole("button").map((b) => b.textContent!.trim());
    expect(pills.slice(0, 2)).toEqual(["קונטור האירוע / גדר", "יציאת חירום 0/4"]);
    expect(pills[2]).toMatch(/^בדיקות/);

    fireEvent.click(within(screen.getByRole("group", { name: "פריטים" })).getByRole("button", { name: "במה" }));
    expect(marks).toHaveLength(1);
    expect(marks[0].block).toMatchObject({ w: 12, l: 8, a: 0 });
    expect(marks[0].px).toHaveLength(4);
    const stage = screen.getByRole("group", { name: "במה" });
    fireEvent.click(within(stage).getByRole("button", { name: "סיבוב ברבע" }));
    expect(marks[0].block!.a).toBe(90);
    fireEvent.change(within(stage).getByRole("textbox", { name: "רוחב (מ')" }), { target: { value: "20" } });
    expect(marks[0].block!.w).toBe(20);
    const xs = marks[0].px.map((p) => p.x), ys = marks[0].px.map((p) => p.y);
    expect(Math.round(Math.max(...ys) - Math.min(...ys))).toBe(80); // 20 m, turned, at 0.25 m a pixel
    expect(Math.round(Math.max(...xs) - Math.min(...xs))).toBe(32);
    fireEvent.click(within(stage).getByRole("button", { name: "סגירה" }));

    fireEvent.click(todo().getByRole("button", { name: "יציאת חירום 0/4" }));
    expect(marks.filter((m) => m.kind === "exit")).toHaveLength(1);
    expect(todo().getByRole("button", { name: "יציאת חירום 1/4" })).toBeTruthy();
    expect(within(screen.getByRole("group", { name: "יציאת חירום" })).getByRole("textbox", { name: "רוחב (מ')" })).toBeTruthy();

    // Undo takes the exit back, then the stage's width.
    fireEvent.click(within(screen.getByRole("group", { name: "יציאת חירום" })).getByRole("button", { name: "סגירה" }));
    fireEvent.click(screen.getByRole("button", { name: "ביטול אחרון" }));
    expect(marks.filter((m) => m.kind === "exit")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "ביטול אחרון" }));
    expect(marks[0].block!.w).toBe(12);
  });

  it("the checks fold under one pill", () => {
    render(<Board seen={noop} />);
    const pill = screen.getByRole("button", { name: /בדיקות/ });
    expect(pill.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(pill);
    expect(pill.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText(/יציאות: סומנו 0, נדרשות 4/)).toBeTruthy();
  });

  it("the contour starts drawing; the bar says how", () => {
    render(<Board seen={noop} />);
    fireEvent.click(within(screen.getByRole("group", { name: "משימות" })).getByRole("button", { name: "קונטור האירוע / גדר" }));
    expect(screen.getByText(/מעבירים אצבע לאורך הקו/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "סיום" })).toBeTruthy();
  });
});

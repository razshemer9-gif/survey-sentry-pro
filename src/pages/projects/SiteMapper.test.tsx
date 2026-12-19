import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { kindsOf, type Mark } from "@/lib/projects/siteMarks";
import { DrawHint, MarkPanel, ToolHint } from "./SiteMapper";

const ev = new Map(kindsOf("mass_event").map((k) => [k.id, k]));
const st = new Map(kindsOf("storage").map((k) => [k.id, k]));
const noop = () => undefined;

function panel(mark: Mark, kind = ev.get(mark.kind)!, size = {}) {
  const onText = vi.fn();
  const onFlag = vi.fn();
  render(<MarkPanel mark={mark} kind={kind} size={size} onText={onText} onFlag={onFlag} onDelete={noop} onClose={noop} />);
  return { onText, onFlag };
}

describe("the selected mark: one slim line, a box only where there is something to type", () => {
  it("a contour: its area and how to fix it, and no text box at all", () => {
    panel({ id: "c", kind: "contour", px: [] }, undefined, { area: 10503.24, length: 420 });
    expect(screen.getByText("קונטור האירוע / גדר")).toBeTruthy();
    expect(screen.getByText('10,503.2 מ"ר · גוררים פינה כדי לתקן')).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByText(/הקיפו/)).toBeNull();
    expect(screen.getByRole("button", { name: "מחיקה" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "סגירה" })).toBeTruthy();
  });

  it("an exit: one box for its width, on the number keypad", () => {
    const { onText } = panel({ id: "e", kind: "exit", px: [] });
    const box = screen.getByRole("textbox", { name: "רוחב (מ')" });
    expect(box.getAttribute("inputmode")).toBe("decimal");
    expect(box.getAttribute("placeholder")).toBe("רוחב (מ')");
    fireEvent.change(box, { target: { value: "1.8" } });
    expect(onText).toHaveBeenCalledWith("1.8");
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

describe("how to draw: in the bar, not in a text box", () => {
  it("while drawing the contour", () => {
    render(<DrawHint kind={ev.get("contour")} points={3} />);
    expect(screen.getByText("קונטור האירוע / גדר · 3 נקודות")).toBeTruthy();
    expect(screen.getByText("הקיפו את כל שטח האירוע. כל נגיעה מוסיפה נקודה.")).toBeTruthy();
  });

  it("before touching the photo, for each tool", () => {
    const { rerender } = render(<ToolHint kind={ev.get("contour")} />);
    expect(screen.getByText("קונטור האירוע / גדר: הקיפו את כל שטח האירוע. נגיעה בתצלום מתחילה.")).toBeTruthy();
    rerender(<ToolHint kind={ev.get("contour")} marked />);
    expect(screen.getByText('קונטור האירוע / גדר כבר מסומן. ב"בחירה" נוגעים בו כדי לתקן.')).toBeTruthy();
    rerender(<ToolHint kind={ev.get("exit")} />);
    expect(screen.getByText("יציאת חירום: נוגעים בתצלום במקום.")).toBeTruthy();
    rerender(<ToolHint kind={undefined} />);
    expect(screen.getByText("נוגעים בסימון כדי לבחור, לתקן או למחוק אותו.")).toBeTruthy();
  });
});

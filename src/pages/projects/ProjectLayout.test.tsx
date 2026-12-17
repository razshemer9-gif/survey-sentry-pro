/**
 * The page's tiles (owner, 16.12.2026: "cubes that fold"): one open at a time, a second tap folds it, and a folded
 * tile keeps what was typed in it. Empty fields of a summary wait behind one quiet line.
 */
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { FileText } from "lucide-react";
import { StatusCard, TileGrid, type Tile } from "./ProjectLayout";
import { NotEntered, Rows } from "./SummaryRows";

function Grid() {
  const [open, setOpen] = useState<string | null>(null);
  const tiles: Tile[] = [
    { id: "a", label: "הטופס", icon: FileText, value: 2, note: "חסרים 2", tone: "warn", panel: <input aria-label="שדה א" /> },
    { id: "b", label: "הודעות", icon: FileText, panel: <p>אין הודעות.</p> },
  ];
  return <TileGrid tiles={tiles} open={open} onOpen={setOpen} />;
}

describe("tiles", () => {
  it("opens one tile at a time, folds on a second tap, and keeps a folded tile's content", () => {
    render(<Grid />);
    const a = screen.getByRole("button", { name: /הטופס/ });
    const b = screen.getByRole("button", { name: /הודעות/ });
    const panelA = document.getElementById("tile-a")!;
    const panelB = document.getElementById("tile-b")!;
    expect(panelA.hidden && panelB.hidden).toBe(true);

    fireEvent.click(a);
    expect(a.getAttribute("aria-expanded")).toBe("true");
    expect(panelA.hidden).toBe(false);
    fireEvent.change(screen.getByLabelText("שדה א"), { target: { value: "חצי משפט" } });

    fireEvent.click(b);
    expect(panelA.hidden).toBe(true);
    expect(panelB.hidden).toBe(false);
    expect(a.getAttribute("aria-expanded")).toBe("false");
    // Still mounted while folded: nothing typed is lost.
    expect((screen.getByLabelText("שדה א") as HTMLInputElement).value).toBe("חצי משפט");

    fireEvent.click(b);
    expect(panelB.hidden).toBe(true);
  });

  it("marks the stage the project is at", () => {
    render(<StatusCard chip="התור שלך" tone="attention" title="גרסה ממתינה לבדיקתך" stages={["בקשה", "שרטוט", "בדיקה", "סופי", "נמסר"]} at={2} />);
    expect(screen.getByText("בדיקה").closest("li")!.getAttribute("aria-current")).toBe("step");
    expect(screen.getByText("שרטוט").closest("li")!.getAttribute("aria-current")).toBeNull();
  });
});

describe("summary rows", () => {
  it("shows what was entered and folds the empty fields behind one line", () => {
    render(<Rows rows={[["כתובת", "הרצל 1"], ["שכונה", <NotEntered key="n" />], ["קומה", <NotEntered key="k" />]]} />);
    expect(screen.getByText("הרצל 1")).toBeTruthy();
    expect(screen.queryByText("שכונה")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "עוד 2 שדות ריקים" }));
    expect(screen.getByText("שכונה")).toBeTruthy();
    expect(screen.getAllByText("לא הוזן").length).toBe(2);
    fireEvent.click(screen.getByRole("button", { name: "הסתרת השדות הריקים" }));
    expect(screen.queryByText("קומה")).toBeNull();
  });

  it("a group with nothing empty has no such line", () => {
    render(<Rows rows={[["כתובת", "הרצל 1"]]} />);
    expect(screen.queryByRole("button")).toBeNull();
  });
});

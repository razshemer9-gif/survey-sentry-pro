/**
 * The page's shape (owner, 18.12.2026: "as few screens as possible"): one card with the stage, and rows that each
 * open a screen of their own. A closed screen keeps what was typed in it, and "back" closes it.
 */
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { FileText } from "lucide-react";
import { HubCard, RowList, Sheets, useSheet, type Row } from "./ProjectLayout";
import { NotEntered, Rows } from "./SummaryRows";

function Where() {
  const l = useLocation();
  return <p data-testid="where">{l.search}</p>;
}

function Page() {
  const rows: Row[] = [
    { id: "a", label: "טופס", icon: FileText, detail: "חסרים 2", tone: "warn", panel: <input aria-label="שדה א" /> },
    { id: "b", label: "שאלות והודעות", icon: FileText, badge: 2, panel: <p>אין הודעות.</p> },
  ];
  const sheet = useSheet(rows.map((r) => r.id));
  return (
    <>
      <RowList rows={rows} onOpen={sheet.show} />
      <Sheets rows={rows} open={sheet.open} onClose={sheet.close} />
      <Where />
    </>
  );
}

describe("rows and their screens", () => {
  it("a row opens its own screen, kept in the address; back closes it and keeps what was typed", () => {
    render(<MemoryRouter initialEntries={["/projects/p1"]}><Page /></MemoryRouter>);
    const a = document.getElementById("sheet-a")!;
    const b = document.getElementById("sheet-b")!;
    expect(a.hidden && b.hidden).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: /טופס/ }));
    expect(a.hidden).toBe(false);
    expect(screen.getByTestId("where").textContent).toBe("?s=a");
    fireEvent.change(screen.getByLabelText("שדה א"), { target: { value: "חצי משפט" } });

    fireEvent.click(screen.getByRole("button", { name: "חזרה לפרויקט" }));
    expect(a.hidden).toBe(true);
    expect(screen.getByTestId("where").textContent).toBe("");
    // Still mounted while closed: nothing typed is lost.
    expect((screen.getByLabelText("שדה א") as HTMLInputElement).value).toBe("חצי משפט");

    fireEvent.click(screen.getByRole("button", { name: /שאלות והודעות/ }));
    expect(b.hidden).toBe(false);
    expect(a.hidden).toBe(true);
  });

  it("a link straight to a screen opens the page on it", () => {
    render(<MemoryRouter initialEntries={["/projects/p1?s=b"]}><Page /></MemoryRouter>);
    expect(document.getElementById("sheet-b")!.hidden).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "חזרה לפרויקט" }));
    expect(document.getElementById("sheet-b")!.hidden).toBe(true);
  });

  it("marks the stage the project is at", () => {
    render(<HubCard chip="התור שלך" tone="attention" title="גרסה ממתינה לבדיקתך" stages={["בקשה", "שרטוט", "בדיקה", "סופי", "נמסר"]} at={2} />);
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

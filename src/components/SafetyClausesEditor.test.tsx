import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SafetyClausesEditor } from "./SafetyClausesEditor";
import { canEditClauses } from "@/lib/clause-lock";
import { SAFETY_CLAUSES_DEFAULT } from "@/lib/general-safety";

/**
 * What each role is shown in the notes-and-disclaimers section of a
 * general-safety report: the owner an editor, everybody else the text.
 */
const clauses = [...SAFETY_CLAUSES_DEFAULT];

function show(role: string | null) {
  const onChange = vi.fn();
  const onSaveAsDefault = vi.fn(async () => {});
  render(
    <SafetyClausesEditor
      drafts={clauses}
      canEdit={canEditClauses(role)}
      onChange={onChange}
      onSaveAsDefault={onSaveAsDefault}
    />,
  );
  return { onChange, onSaveAsDefault };
}

describe.each(["employee", "admin", null])("the clauses as %s sees them", (role) => {
  it("shows every clause in full", () => {
    show(role);
    for (const clause of clauses) expect(screen.getByText(clause)).toBeTruthy();
    expect(screen.getByTestId("clauses-readonly").querySelectorAll("li")).toHaveLength(8);
  });

  it("offers nothing to type into and nothing to press", () => {
    show(role);
    expect(screen.queryAllByRole("textbox")).toHaveLength(0);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("says why", () => {
    show(role);
    expect(screen.getByText(/רק בעלים יכול לשנות/)).toBeTruthy();
  });
});

describe("the clauses as the owner sees them", () => {
  it("puts every clause in a box to edit", () => {
    show("owner");
    const boxes = screen.getAllByRole("textbox") as HTMLTextAreaElement[];
    expect(boxes.map((b) => b.value)).toEqual(clauses);
  });

  it("edits a clause", () => {
    const { onChange } = show("owner");
    fireEvent.change(screen.getByLabelText("סעיף 2"), { target: { value: "נוסח חדש" } });
    expect(onChange).toHaveBeenCalledWith([clauses[0], "נוסח חדש", ...clauses.slice(2)]);
  });

  it("deletes a clause", () => {
    const { onChange } = show("owner");
    fireEvent.click(screen.getByLabelText("מחיקת סעיף 1"));
    expect(onChange).toHaveBeenCalledWith(clauses.slice(1));
  });

  it("adds a clause", () => {
    const { onChange } = show("owner");
    fireEvent.click(screen.getByText("הוספת סעיף"));
    expect(onChange).toHaveBeenCalledWith([...clauses, ""]);
  });

  it("moves a clause up and down", () => {
    const { onChange } = show("owner");
    fireEvent.click(screen.getByLabelText("העברת סעיף 2 למעלה"));
    expect(onChange).toHaveBeenLastCalledWith([clauses[1], clauses[0], ...clauses.slice(2)]);
    fireEvent.click(screen.getByLabelText("העברת סעיף 1 למטה"));
    expect(onChange).toHaveBeenLastCalledWith([clauses[1], clauses[0], ...clauses.slice(2)]);
  });

  it("cannot move the first clause up or the last one down", () => {
    show("owner");
    expect((screen.getByLabelText("העברת סעיף 1 למעלה") as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByLabelText("העברת סעיף 8 למטה") as HTMLButtonElement).disabled).toBe(true);
  });

  it("makes the list the default for new reports", async () => {
    const { onSaveAsDefault } = show("owner");
    fireEvent.click(screen.getByText("שמירה כברירת מחדל לדוחות חדשים"));
    expect(onSaveAsDefault).toHaveBeenCalledWith(clauses);
    await waitFor(() => expect(screen.getByText("שמירה כברירת מחדל לדוחות חדשים")).toBeTruthy());
  });
});

/**
 * The title block: ruled cells of label and value, as in the corner of a drawing. Used twice: for what
 * one message wrote into the form, and for the whole form on the project's sheet.
 */
export interface BlockCell {
  key: string;
  label: string;
  value: string | null;
  was?: string;
  missing?: boolean;
  wide?: boolean;
  fresh?: boolean;
}

export function Block({ cells, undone, onAsk, className }: {
  cells: BlockCell[];
  undone?: boolean;
  /** An empty cell is a button: it asks for its own fact in the composer. */
  onAsk?: (label: string) => void;
  className?: string;
}) {
  return (
    <div className={`pc-block${className ? ` ${className}` : ""}`} data-undone={undone || undefined}>
      {cells.map((c) => {
        const body = (
          <>
            <span className="pc-cell-label">{c.label}</span>
            <span className="pc-cell-value">
              {c.value ?? (c.missing ? "חסר" : "לא הוזן")}
              {c.was && <span className="pc-cell-was">במקום {c.was}</span>}
            </span>
          </>
        );
        const data = {
          "data-missing": c.missing || undefined, "data-empty": c.value === null || undefined,
          "data-wide": c.wide || undefined, "data-fresh": c.fresh || undefined,
        };
        return c.value === null && onAsk
          ? <button key={c.key} type="button" className="pc-cell" {...data} onClick={() => onAsk(c.label)} aria-label={`${c.label}: ${c.missing ? "חסר" : "לא הוזן"}. לכתוב עכשיו`}>{body}</button>
          : <div key={c.key} className="pc-cell" {...data}>{body}</div>;
      })}
    </div>
  );
}

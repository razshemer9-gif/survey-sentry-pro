/**
 * The chat's rail: every project, folded by whose move it is, narrowed by kind of work or by a word.
 * The same groups and the same words as the projects list, so nothing here has to be learned again.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Plus, Search, X } from "lucide-react";
import type { Project } from "@/lib/projects/api";
import { OWNER_GROUPS, ownerRowLabel, turnFor, WORKER_GROUPS } from "@/lib/projects/labels";

const KIND_TAB: Record<string, string> = { mass_event: "אירועים", storage: "אגירה", business_license: "רישוי" };
const KIND_SHORT: Record<string, string> = { mass_event: "אירוע", storage: "אגירה", business_license: "רישוי" };

export function Rail({ projects, labels, isOwner, currentId, canCreate, open, full, onClose }: {
  projects: Project[];
  /** A worker's label for each project, from the database. */
  labels: Record<string, string> | undefined;
  isOwner: boolean;
  currentId: string | undefined;
  canCreate: boolean;
  open: boolean;
  /** No project chosen on a phone: the rail is the screen. */
  full: boolean;
  onClose: () => void;
}) {
  const [word, setWord] = useState("");
  const [type, setType] = useState<string | null>(null);
  const [doneOpen, setDoneOpen] = useState(false);

  const types = Object.keys(KIND_TAB).filter((t) => projects.some((p) => p.type_code === t));
  const w = word.trim().toLowerCase();
  const shown = projects.filter((p) => (!type || p.type_code === type)
    && (!w || p.title.toLowerCase().includes(w) || p.code.toLowerCase().includes(w) || (p.site_address ?? "").toLowerCase().includes(w)));
  const groups = (isOwner ? OWNER_GROUPS : WORKER_GROUPS)
    .map((g) => ({ ...g, items: shown.filter((p) => turnFor(p.status, isOwner, labels?.[p.id]) === g.turn) }))
    .filter((g) => g.items.length > 0);

  return (
    <nav className="pc-rail" dir="rtl" aria-label="פרויקטים" data-open={open || full} style={full ? { width: "100vw" } : undefined}>
      <div className="pc-rail-head">
        <Link to="/projects" className="pc-icon" aria-label="חזרה לרשימת הפרויקטים הרגילה" title="חזרה לרשימה הרגילה">
          <ArrowRight className="h-5 w-5" />
        </Link>
        <h1 className="pc-rail-title">פרויקטים</h1>
        {!full && (
          <button type="button" className="pc-icon pc-only-narrow" aria-label="סגירת הרשימה" onClick={onClose}>
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      <label className="pc-search">
        <Search className="h-4 w-4 shrink-0" aria-hidden />
        <input value={word} onChange={(e) => setWord(e.target.value)} placeholder="חיפוש" aria-label="חיפוש פרויקט" enterKeyHint="search" />
      </label>

      {types.length > 1 && (
        <div className="pc-types" role="group" aria-label="סוג עבודה">
          <button type="button" className="pc-type" aria-pressed={type === null} onClick={() => setType(null)}>הכול</button>
          {types.map((t) => (
            <button key={t} type="button" className="pc-type" aria-pressed={type === t} onClick={() => setType(t)}>{KIND_TAB[t]}</button>
          ))}
        </div>
      )}

      <div className="pc-rail-list">
        {groups.length === 0 && <p className="px-2 py-6 text-center text-[13.5px]" style={{ color: "var(--pc-soft)" }}>{projects.length ? "אין פרויקט שמתאים לחיפוש." : "עוד אין פרויקטים."}</p>}
        {groups.map((g) => {
          // What is behind stays folded, unless the open project is there or a search is on.
          const folded = g.turn === "done" && !doneOpen && !w && !g.items.some((p) => p.id === currentId);
          return (
            <section key={g.turn} aria-label={g.title}>
              {g.turn === "done" ? (
                <button type="button" className="pc-group" aria-expanded={!folded} onClick={() => setDoneOpen((v) => !v)}>
                  {g.title} <span>{g.items.length}</span>
                </button>
              ) : (
                <h2 className="pc-group">{g.title} <span>{g.items.length}</span></h2>
              )}
              {!folded && g.items.map((p) => (
                <Link
                  key={p.id} to={`/projects/chat/${p.id}`} className="pc-row" data-turn={g.turn}
                  aria-current={p.id === currentId ? "page" : undefined} onClick={onClose}
                >
                  <span className="pc-dot" data-turn={g.turn} aria-hidden />
                  <span className="min-w-0">
                    <span className="pc-row-title block">{p.title}</span>
                    <span className="pc-row-sub">
                      <span>{isOwner ? ownerRowLabel(p.status, p.current_round) : labels?.[p.id] ?? ""}</span>
                      <span>{KIND_SHORT[p.type_code] ?? ""}</span>
                    </span>
                  </span>
                </Link>
              ))}
            </section>
          );
        })}
      </div>

      {canCreate && (
        <Link to="/projects/new" className="pc-new">
          <Plus className="h-[18px] w-[18px]" /> פרויקט חדש
        </Link>
      )}
    </nav>
  );
}

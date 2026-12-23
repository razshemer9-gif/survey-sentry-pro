/**
 * Which drawing computer has this project (owner, 22.12.2026: "מכונה אוטומטית שתדע להתאים את עצמה למצב";
 * migration 22). The first ready computer claims a project and it stays there; while that computer is silent or does
 * not take work, the project waits for it (no silent move), and the card says so with the time. The owner may move
 * the project to the other computer by hand (set_project_computer: owner only in the database too).
 *
 * 23.12.2026 (QA of the night): while the owner has picked one computer ("משרטט ב: רק ..."), claim_project gives a
 * project to that computer only, so a move to the other one would leave it with nobody: the card does not offer it and
 * says where to change the pick. A project in work whose computer checked in lately is being drawn there: no wait.
 * One rule for "checked in lately" in the whole card: checkedInRecently (5 minutes).
 *
 * 23.12.2026, round 2: a station that draws checks in with "held: drawing <code>" (drawingNow, BridgeSwitch). The project
 * with that code is being drawn there, whatever its status; another project that waits for that computer waits in line,
 * calmly. A project that is being drawn offers no move (the database does not refuse one yet). A move to a computer
 * that is not available now is still offered, and the confirm says that the project will wait for it.
 *
 * 23.12.2026, round 3: "being drawn now" only when a computer's state says it draws this project (a run that died can
 * leave a project in work although nothing draws it, and the owner must still be able to move it). In work on a computer
 * that checked in lately but does not say so: a neutral line, and the move's confirm says to move it only if that
 * computer does not draw it now. Two computers that both say they draw it are both named. Computers that are all busy
 * drawing other projects are not an alarm: the project waits in line.
 *
 * Shown only on the owner's side of a project. Nothing is shown on a database without migration 22 (no "claims").
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Monitor } from "lucide-react";
import { toast } from "sonner";
import {
  bridgeStatus, setProjectComputer, type BridgeClaim, type BridgeComputer, type BridgeStatus, type Project,
} from "@/lib/projects/api";
import { ownerTurn } from "@/lib/projects/labels";
import { cn } from "@/lib/utils";
import { checkedInRecently, computerLabel, drawingNow, RECENT_MS } from "./BridgeSwitch";
import { errorText, QUIET } from "./shared";

const same = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
/** "במחשב המשרד" / "ב-MacBook": the Hebrew prefix joins a Hebrew name, and takes a hyphen before a Latin one. */
const joined = (prefix: string, name: string) => {
  const label = computerLabel(name);
  return /^[֐-׿]/.test(label) ? prefix + label : `${prefix}-${label}`;
};
export const inComputer = (name: string) => joined("ב", name);
export const toComputer = (name: string) => joined("ל", name);
export const fromComputer = (name: string) => joined("מ", name);

/** The one rule of the card: a computer checked in lately = within the last 5 minutes (shared with BridgeSwitch). */
export { checkedInRecently, RECENT_MS };
/** Ready = checked in lately and said "ready". */
export const readyNow = (c: BridgeComputer, now = Date.now()) => c.state === "ready" && checkedInRecently(c, now);

/** "23.12, 21:40": when the project began to wait. */
export function sinceText(iso: string, now = Date.now()): string {
  const d = new Date(iso);
  const sameDay = new Date(now).toDateString() === d.toDateString();
  const time = d.toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" });
  return sameDay ? `היום ${time}` : `${d.toLocaleDateString("he-IL", { day: "2-digit", month: "2-digit" })}, ${time}`;
}

export function claimOf(st: BridgeStatus | undefined, code: string): BridgeClaim | null {
  return st?.claims?.find((c) => c.code === code) ?? null;
}

export interface Waiting {
  /** The computer the project waits for. */
  computer: string;
  /** Since when; null when the database does not say (a computer that holds its work keeps no start time). */
  since: string | null;
  /** Why, in a few words. */
  why: string;
}

/**
 * Whether the project waits for a computer that is not available now: never checked in, silent for more than
 * 5 minutes, or connected but not taking work. Since: a silent computer from the later of its last check-in and the
 * claim; one that never checked in from the claim. A silent computer is said as "no report since": the app cannot
 * know whether it is off or only not reporting.
 */
export function waitingFor(target: string, claimedAt: string | null, computers: BridgeComputer[], now = Date.now()): Waiting | null {
  const c = computers.find((x) => same(x.name, target));
  if (!c) return { computer: target, since: claimedAt, why: "המחשב עוד לא דיווח" };
  if (!checkedInRecently(c, now)) {
    const seen = new Date(c.seen_at).getTime();
    const since = claimedAt && new Date(claimedAt).getTime() > seen ? claimedAt : c.seen_at;
    return { computer: target, since, why: `אין דיווח מהמחשב מאז ${sinceText(c.seen_at, now)}` };
  }
  if (c.state === "ready") return null;
  return { computer: target, since: null, why: c.state?.startsWith("held") ? "לא לוקח עבודות עכשיו" : "מחובר, לא מוכן לעבודה" };
}

/** The wait's time, shown once: not when the reason under it already says the same time ("אין דיווח מהמחשב מאז ..."). */
export function waitSince(w: Waiting, now = Date.now()): string | null {
  if (!w.since) return null;
  const t = sinceText(w.since, now);
  return w.why.endsWith(t) ? null : t;
}

/** What the card says for one project; null = nothing to show. */
export function projectComputerView(st: BridgeStatus | undefined, project: Pick<Project, "code" | "status">, now = Date.now()) {
  if (!st || st.claims === undefined) return null;           // a database without migration 22
  if (["closed", "cancelled"].includes(project.status)) return null;
  const claim = claimOf(st, project.code);
  const office = ownerTurn(project.status) === "office";      // the office has the next move: a wait matters
  const computers = st.computers ?? [];
  /**
   * Being drawn now: only a computer whose state says it draws this very project ("held: drawing <code>", checked in
   * lately), whatever the status. Every such computer, the one that has the project first (two = a double run).
   */
  const drawnBy = computers.filter((c) => drawingNow(c, now) === project.code).map((c) => c.name)
    .sort((a, b) => Number(same(b, claim?.computer)) - Number(same(a, claim?.computer)));
  if (!claim && !office && drawnBy.length === 0) return null;
  const pick = st.computer ?? null;
  const target = claim?.computer ?? pick;
  const own = claim ? computers.find((c) => same(c.name, claim.computer)) ?? null : null;
  const inWork = project.status === "in_work" && !!own;
  const drawing = drawnBy[0] ?? null;
  /** In work, not being drawn, and its computer has not checked in for more than 5 minutes: no report since then. */
  const noReport = inWork && !drawing && !checkedInRecently(own!, now) ? { computer: own!.name, since: own!.seen_at } : null;
  /**
   * In work, its computer checked in lately but does not say it draws this project (nor another one): marked in work
   * there, not "being drawn" (a run that died leaves this too). No wait line: in the first minute of a run, or under a
   * hold set during a run, the state does not say "drawing".
   */
  const inWorkOn = inWork && !drawing && checkedInRecently(own!, now) && !drawingNow(own!, now) ? own!.name : null;
  /** The owner forced one computer, but this project is on the other: no computer takes it until he acts. */
  const conflict = !!claim && !!pick && !same(pick, claim.computer);
  const waits = office && !!target && !drawing && !noReport && !inWorkOn && !conflict;
  const targetComputer = waits ? computers.find((c) => same(c.name, target)) ?? null : null;
  /** The computer it waits for is drawing another project now: it waits in line (a calm line, not a warning). */
  const busyWith = targetComputer ? drawingNow(targetComputer, now) : null;
  /** No computer has it, none is forced, and every computer is drawing another project now: it waits in line, calmly. */
  const allBusy = !claim && !pick && office && !drawing && computers.length > 0 && computers.every((c) => !!drawingNow(c, now));
  const queued = targetComputer && busyWith ? { computer: targetComputer.name, code: busyWith }
    : allBusy && computers.length === 1 ? { computer: computers[0].name, code: drawingNow(computers[0], now)! } : null;
  /**
   * Where the owner can move it: every computer that checked in, except the one that has it. While one computer is
   * picked, claim_project gives the project to that computer only, so only the picked one is offered (to undo a
   * conflict), and only when the project has another computer. Nothing while it is being drawn.
   */
  const moveTo = drawing ? [] : computers.map((c) => c.name)
    .filter((n) => !same(n, claim?.computer))
    .filter((n) => !pick || (!!claim && same(n, pick)));
  return {
    claim,
    pick,
    conflict,
    drawing,
    /** Every computer that says it draws this project (more than one = a double run, all named). */
    drawnBy,
    inWorkOn,
    /** In work on a computer: the move's confirm says to move it only if that computer does not draw it now. */
    markedOn: project.status === "in_work" && claim ? claim.computer : null,
    noReport,
    queued,
    waiting: waits && !queued ? waitingFor(target!, claim?.claimed_at ?? null, computers, now) : null,
    /** Several computers, all drawing other projects now (one computer: the queued line names it). */
    allBusy: allBusy && computers.length > 1,
    /** No computer has it, none is forced, and no computer is ready now for another reason than drawing. */
    noneReady: !claim && !pick && office && !drawing && !allBusy && !computers.some((c) => readyNow(c, now)),
    moveTo,
    /** The move targets that are not available now (silent, held, drawing, not ready): the project would wait there. */
    notReady: moveTo.filter((n) => !computers.some((c) => same(c.name, n) && readyNow(c, now))),
  };
}

const WHERE = '"משרטט ב:" בתחתית רשימת הפרויקטים';

/**
 * The line that says the owner's pick decides, and where to change it. It says only the choice: not that the picked
 * computer draws now (it may be held or silent), and not what the header above it says.
 */
export const pickNote = (pick: string) =>
  `בתחתית רשימת הפרויקטים נבחר לשרטט רק ${inComputer(pick)}. כדי לתת את הפרויקט למחשב השני, קודם משנים שם.`;

/**
 * A project on one computer while the other is picked: no computer takes it (claim_project). What changes that: a move
 * to the picked one (if offered; its button is right below, so the place of "משרטט ב:" is left out) or the pick.
 * While it is being drawn, it says what happens after this run instead (never "it will not advance" beside "being drawn").
 */
export function conflictText(pick: string, canMove: boolean, drawing = false): string {
  const chosen = `נבחר "רק ${computerLabel(pick)}"`;
  if (drawing) return `${chosen}: אחרי השרטוט הזה אף מחשב לא ייקח את הפרויקט. אפשר לשנות את ${WHERE}.`;
  return `${chosen}, לכן אף מחשב לא ייקח את הפרויקט. ` +
    (canMove ? `אפשר להעביר אותו ${toComputer(pick)}, או לשנות את "משרטט ב:".` : `אפשר לשנות את ${WHERE}.`);
}

/** A computer that is not available now: said plainly in the move's confirm. */
const notNow = (name: string) => `כרגע ${computerLabel(name)} לא זמין, והפרויקט ימתין לו.`;

/** A project in work on a computer: move it only if that computer is not drawing it now. */
export const markedText = (on: string) =>
  `הפרויקט מסומן "בעבודה" ${inComputer(on)}. להעביר אותו רק אם ${computerLabel(on)} לא משרטט אותו עכשיו.`;

/** The confirm of a move (the project has a computer) or of a first placement (it has none). */
export function moveAsk(has: string | null, name: string, availableNow: boolean, markedOn: string | null = null): string {
  const wait = availableNow ? "" : `${notNow(name)}\n`;
  const marked = has && markedOn ? `${markedText(markedOn)}\n` : "";
  return has
    ? `להעביר את הפרויקט ${toComputer(name)}?\n\n${marked}${wait}תיקיית העבודה שלו נשארת ${inComputer(has)} עד שהתיקיות יסונכרנו.`
    : `לשרטט את הפרויקט ${inComputer(name)}?\n\n${wait}רק ${computerLabel(name)} ייקח אותו.`;
}

/** While it is being drawn, no move (the other computer could start a second run of it). */
export const NO_MOVE_WHILE_DRAWN = "אי אפשר להעביר את הפרויקט בזמן שהוא משורטט.";

/** "במחשב המשרד" or, for a double run, "גם במחשב המשרד וגם ב-MacBook". */
export const drawnWhere = (names: string[]) =>
  names.length > 1 ? `גם ${names.map(inComputer).join(" וגם ")}` : inComputer(names[0]);

export function ProjectComputer({ project }: { project: Project }) {
  const qc = useQueryClient();
  const open = !["closed", "cancelled"].includes(project.status);
  const st = useQuery({ queryKey: ["projects", "bridge_status"], queryFn: bridgeStatus, refetchInterval: 60000, enabled: open });
  const [busy, setBusy] = useState<string | null>(null);
  const view = st.error ? null : projectComputerView(st.data, project);
  if (!view) return null;
  const { claim, pick, conflict, drawing, drawnBy, inWorkOn, markedOn, noReport, queued, waiting, allBusy, noneReady, moveTo, notReady } = view;
  const since = waiting ? waitSince(waiting) : null;

  async function move(name: string) {
    const ask = moveAsk(claim?.computer ?? null, name, !notReady.some((n) => same(n, name)), markedOn);
    if (!window.confirm(ask)) return;
    setBusy(name);
    try {
      await setProjectComputer(project.code, name);
      // A first placement was on no computer before: it is placed, not moved.
      toast.success(claim ? `הפרויקט הועבר ${toComputer(name)}` : `הפרויקט שובץ ${inComputer(name)}`);
      await qc.invalidateQueries({ queryKey: ["projects", "bridge_status"] });
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-2 rounded-2xl border border-border/70 p-3" role="group" aria-label="מחשב השרטוט">
      <div className="flex items-start gap-2">
        <Monitor aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-bold">
            {claim || drawing ? `הפרויקט ${inComputer(claim?.computer ?? drawing!)}` : pick ? `רק ${computerLabel(pick)} ייקח אותו` : "עוד לא במחשב"}
            {claim?.by_owner && <span className="font-normal text-muted-foreground"> · נקבע ידנית</span>}
          </p>
          {!claim && !pick && !drawing && <p className="text-xs text-muted-foreground">המחשב הפנוי הראשון ייקח אותו.</p>}
          {drawing && <p className="text-xs text-muted-foreground">משורטט עכשיו {drawnWhere(drawnBy)}.</p>}
          {drawing && <p className="text-xs text-muted-foreground">{NO_MOVE_WHILE_DRAWN}</p>}
          {inWorkOn && <p className="text-xs text-muted-foreground">מסומן "בעבודה" {inComputer(inWorkOn)}.</p>}
          {queued && (
            <p className="text-xs text-muted-foreground">
              {computerLabel(queued.computer)} משרטט עכשיו את <bdi dir="ltr">{queued.code}</bdi>. הפרויקט הזה ממתין בתור.
            </p>
          )}
          {allBusy && <p className="text-xs text-muted-foreground">המחשבים משרטטים עכשיו פרויקטים אחרים. הפרויקט הזה ממתין בתור.</p>}
        </div>
      </div>

      {noneReady && (
        <p className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200" role="status">
          אין עכשיו מחשב שרטוט פנוי
        </p>
      )}

      {noReport && (
        <p className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200" role="status">
          אין דיווח {fromComputer(noReport.computer)} מאז {sinceText(noReport.since)}
        </p>
      )}

      {waiting && (
        <p className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200" role="status">
          ממתין {toComputer(waiting.computer)}{since && <> מאז {since}</>}
          <span className="block text-xs font-normal">{waiting.why}</span>
        </p>
      )}

      {conflict && claim && pick && (
        <p className="text-xs font-semibold text-amber-800 dark:text-amber-200" role="status">
          {conflictText(pick, moveTo.some((n) => same(n, pick)), !!drawing)}
        </p>
      )}

      {pick && !conflict && !drawing && <p className="text-xs text-muted-foreground">{pickNote(pick)}</p>}

      {moveTo.length > 0 && (
        <div className={cn("grid gap-2", moveTo.length > 1 ? "grid-cols-2" : "grid-cols-1")}>
          {moveTo.map((n) => (
            <button key={n} type="button" className={cn(QUIET, "h-11 text-[14px]")} disabled={busy !== null} onClick={() => void move(n)}>
              {busy === n && <Loader2 className="h-4 w-4 animate-spin" />}
              {claim ? `העברה ${toComputer(n)}` : `לשרטט ${inComputer(n)}`}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

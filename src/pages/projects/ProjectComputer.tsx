/**
 * Which drawing computer has this project (owner, 22.12.2026: "מכונה אוטומטית שתדע להתאים את עצמה למצב";
 * migration 22). The first ready computer claims a project and it stays there; while that computer is silent or does
 * not take work, the project waits for it (no silent move), and the card says so with the time. The owner may move
 * the project to the other computer by hand (set_project_computer: owner only in the database too).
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
import { computerLabel, computerReady, computerStateText } from "./BridgeSwitch";
import { errorText, QUIET } from "./shared";

const same = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
/** "במחשב המשרד" / "ב-MacBook": the Hebrew prefix joins a Hebrew name, and takes a hyphen before a Latin one. */
const joined = (prefix: string, name: string) => {
  const label = computerLabel(name);
  return /^[֐-׿]/.test(label) ? prefix + label : `${prefix}-${label}`;
};
export const inComputer = (name: string) => joined("ב", name);
export const toComputer = (name: string) => joined("ל", name);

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
 * claim; one that never checked in from the claim.
 */
export function waitingFor(target: string, claimedAt: string | null, computers: BridgeComputer[], now = Date.now()): Waiting | null {
  const c = computers.find((x) => same(x.name, target));
  if (c && computerReady(c, now)) return null;
  if (!c) return { computer: target, since: claimedAt, why: "המחשב עוד לא דיווח" };
  const seen = new Date(c.seen_at).getTime();
  if (now - seen > 5 * 60000) {
    const since = claimedAt && new Date(claimedAt).getTime() > seen ? claimedAt : c.seen_at;
    return { computer: target, since, why: computerStateText(c, now) };
  }
  return { computer: target, since: null, why: c.state?.startsWith("held") ? "לא לוקח עבודות עכשיו" : "מחובר, לא מוכן לעבודה" };
}

/** What the card says for one project; null = nothing to show. */
export function projectComputerView(st: BridgeStatus | undefined, project: Pick<Project, "code" | "status">, now = Date.now()) {
  if (!st || st.claims === undefined) return null;           // a database without migration 22
  if (["closed", "cancelled"].includes(project.status)) return null;
  const claim = claimOf(st, project.code);
  const office = ownerTurn(project.status) === "office";      // the office has the next move: a wait matters
  if (!claim && !office) return null;
  const computers = st.computers ?? [];
  const pick = st.computer ?? null;
  const target = claim?.computer ?? pick;
  return {
    claim,
    pick,
    /** The owner forced one computer, but this project is on the other: it moves nowhere until he acts. */
    conflict: !!claim && !!pick && !same(pick, claim.computer),
    waiting: office && target ? waitingFor(target, claim?.claimed_at ?? null, computers, now) : null,
    /** Where the owner can move it: every computer that checked in, except the one that has it. */
    moveTo: computers.map((c) => c.name).filter((n) => !same(n, claim?.computer)),
  };
}

export function ProjectComputer({ project }: { project: Project }) {
  const qc = useQueryClient();
  const open = !["closed", "cancelled"].includes(project.status);
  const st = useQuery({ queryKey: ["projects", "bridge_status"], queryFn: bridgeStatus, refetchInterval: 60000, enabled: open });
  const [busy, setBusy] = useState<string | null>(null);
  const view = st.error ? null : projectComputerView(st.data, project);
  if (!view) return null;
  const { claim, pick, conflict, waiting, moveTo } = view;

  async function move(name: string) {
    const ask = claim
      ? `להעביר את הפרויקט ${toComputer(name)}?\n\nתיקיית העבודה שלו נשארת ${inComputer(claim.computer)} עד שהתיקיות יסונכרנו.`
      : `לשרטט את הפרויקט ${inComputer(name)}?\n\nרק ${computerLabel(name)} ייקח אותו.`;
    if (!window.confirm(ask)) return;
    setBusy(name);
    try {
      await setProjectComputer(project.code, name);
      toast.success(`הפרויקט הועבר ${toComputer(name)}`);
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
            {claim ? `הפרויקט ${inComputer(claim.computer)}` : pick ? `רק ${computerLabel(pick)} ייקח אותו` : "עוד לא במחשב"}
            {claim?.by_owner && <span className="font-normal text-muted-foreground"> · הועבר ידנית</span>}
          </p>
          {!claim && !pick && <p className="text-xs text-muted-foreground">המחשב הפנוי הראשון ייקח אותו.</p>}
        </div>
      </div>

      {waiting && (
        <p className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200" role="status">
          ממתין {toComputer(waiting.computer)}{waiting.since && <> מאז {sinceText(waiting.since)}</>}
          <span className="block text-xs font-normal">{waiting.why}</span>
        </p>
      )}

      {conflict && claim && pick && (
        <p className="text-xs font-semibold text-amber-800 dark:text-amber-200" role="status">
          נבחר רק {computerLabel(pick)}, והפרויקט {inComputer(claim.computer)}: הוא לא יתקדם עד שתעביר אותו או תחזיר לאוטומטי.
        </p>
      )}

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

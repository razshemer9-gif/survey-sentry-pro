/**
 * Shemer CAD on/off (owner, 15.12.2026: named "Shemer CAD", a plain on/off button; 16.12.2026: one quiet row with a
 * real switch, at the very bottom of the projects list).
 * On: after "אישור התחלת עבודה" the office PC starts drawing by itself. Off: it starts nothing new by itself;
 * the work waits until the switch is on again. Owner only (the database checks it too).
 * 21.12.2026: which computer draws (the office PC or the MacBook): only the picked one starts work, since the same
 * AutoCAD account is used on one computer at a time. Shown once a second computer has checked in.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { bridgeStatus, setBridgeComputer, setBridgeLaunch, type BridgeComputer } from "@/lib/projects/api";
import { cn } from "@/lib/utils";
import { errorText } from "./shared";

/** The computer's name as the owner says it. */
export function computerLabel(name: string): string {
  if (/^mac/i.test(name)) return "MacBook";
  if (/^(pc|office)/i.test(name)) return "מחשב המשרד";
  return name;
}

/** "לפני 3 דק'" style: how long ago the office PC last checked in */
export function seenText(seenAt: string | null, now = Date.now()): string {
  if (!seenAt) return "המחשב במשרד עוד לא דיווח";
  const min = Math.max(0, Math.round((now - new Date(seenAt).getTime()) / 60000));
  if (min <= 2) return "המחשב במשרד מחובר עכשיו";
  if (min < 60) return `המחשב במשרד נראה לאחרונה לפני ${min} דק'`;
  const h = Math.round(min / 60);
  return h < 48 ? `המחשב במשרד נראה לאחרונה לפני ${h} שע'` : `המחשב במשרד נראה לאחרונה לפני ${Math.round(h / 24)} ימים`;
}

/** The one rule for "checked in lately", here and on a project's card: within the last 5 minutes, in raw time. */
export const RECENT_MS = 5 * 60000;
export function checkedInRecently(c: BridgeComputer, now = Date.now()): boolean {
  return now - new Date(c.seen_at).getTime() <= RECENT_MS;
}
/** a computer is ready when it checked in within 5 minutes and said "ready" */
export function computerReady(c: BridgeComputer, now = Date.now()): boolean {
  return c.state === "ready" && checkedInRecently(c, now);
}

/**
 * 23.12.2026: the project a computer is drawing now. While a station draws, it checks in every minute with the state
 * "held: drawing <project code>". Only that exact form counts, and only when it checked in lately; any other "held..."
 * is a hold. The English state text itself is never shown.
 */
const DRAWING = /^held: drawing ([A-Z]{2}-\d{4}-\d{4})$/;
export function drawingNow(c: BridgeComputer, now = Date.now()): string | null {
  const m = c.state ? DRAWING.exec(c.state) : null;
  return m && checkedInRecently(c, now) ? m[1] : null;
}

/** one short line per computer: ready / drawing a project / not ready / last seen (one 5-minute rule) */
export function computerStateText(c: BridgeComputer, now = Date.now()): string {
  if (!checkedInRecently(c, now)) return seenText(c.seen_at, now).replace("המחשב במשרד ", "").replace("נראה לאחרונה", "לא מחובר, נראה לאחרונה");
  const code = drawingNow(c, now);
  if (code) return `משרטט עכשיו את ${code}`;
  if (c.state === "ready") return "מוכן";
  if (c.state?.startsWith("held")) return "לא לוקח עבודות עכשיו";
  return "מחובר";
}

export function BridgeSwitch() {
  const qc = useQueryClient();
  const st = useQuery({ queryKey: ["projects", "bridge_status"], queryFn: bridgeStatus, refetchInterval: 60000 });
  const [busy, setBusy] = useState(false);
  if (st.error || !st.data) return null;
  const on = st.data.on;
  const computers: BridgeComputer[] = st.data.computers ?? [];
  const pick = st.data.computer ?? null;
  const isPick = (n: string) => pick?.toLowerCase() === n.toLowerCase();

  async function choose(name: string | null) {
    if (name === pick) return;
    setBusy(true);
    try {
      await setBridgeComputer(name);
      toast.success(name ? `משרטט ב-${computerLabel(name)}` : "משרטט בכל מחשב פנוי");
      await qc.invalidateQueries({ queryKey: ["projects", "bridge_status"] });
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function flip() {
    if (on && !window.confirm("לכבות את Shemer CAD?\n\nהמחשב במשרד לא יתחיל לשרטט לבד. עבודות יחכו עד שתדליק שוב.")) return;
    setBusy(true);
    try {
      await setBridgeLaunch(!on);
      toast.success(on ? "Shemer CAD כבוי" : "Shemer CAD פועל");
      await qc.invalidateQueries({ queryKey: ["projects", "bridge_status"] });
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2 rounded-2xl border border-border bg-card p-3">
    <div className="flex items-center gap-3">
      <span aria-hidden className={cn("h-2.5 w-2.5 shrink-0 rounded-full", on ? "bg-emerald-500 shadow-[0_0_0_4px_rgb(16_185_129/0.18)]" : "bg-muted-foreground/50")} />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold">Shemer CAD: {on ? "פועל" : "כבוי"}</p>
        <p className="text-xs leading-snug text-muted-foreground">
          {on ? "משרטט לבד אחרי אישור התחלת עבודה." : "לא מתחיל עבודה לבד. העבודות מחכות."}
        </p>
        <p className="text-xs leading-snug text-muted-foreground">{seenText(st.data.seen_at)}</p>
      </div>
      {/* A real switch: its place says the state, the tap flips it (turning off asks first). */}
      <button
        type="button"
        onClick={flip}
        disabled={busy}
        role="switch"
        aria-checked={on}
        aria-label={on ? "כיבוי Shemer CAD" : "הדלקה Shemer CAD"}
        className={cn(
          "relative h-8 w-[3.25rem] shrink-0 rounded-full transition-colors disabled:opacity-60",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
          on ? "bg-emerald-500" : "bg-muted-foreground/40",
        )}
      >
        <span
          className={cn(
            "absolute top-1 grid h-6 w-6 place-items-center rounded-full bg-white shadow transition-[inset-inline-start]",
            on ? "start-[1.5rem]" : "start-1",
          )}
        >
          {busy && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
        </span>
      </button>
    </div>
    {st.data.claims !== undefined && computers.length > 0 && (
      // 22.12.2026: the app picks the computer by itself; a pick here only forces one computer (rarely needed).
      <div className="space-y-1.5">
        <ul className="space-y-1">
          {computers.map((c) => (
            <li key={c.name} className="flex items-center gap-2 text-xs">
              <span aria-hidden className={cn("h-2 w-2 shrink-0 rounded-full", computerReady(c) || drawingNow(c) ? "bg-emerald-500" : "bg-amber-500")} />
              <span className="font-bold">{computerLabel(c.name)}</span>
              <span className="text-muted-foreground">{computerStateText(c)}</span>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="באיזה מחשב משרטטים">
          <span className="text-xs font-bold text-muted-foreground">משרטט ב:</span>
          <button type="button" role="radio" aria-checked={!pick} disabled={busy} onClick={() => choose(null)}
            className={cn("min-h-9 rounded-full border px-3 text-sm font-bold disabled:opacity-60",
              !pick ? "border-primary bg-primary text-primary-foreground" : "border-border")}>
            אוטומטי
          </button>
          {computers.length > 1 && computers.map((c) => (
            <button key={c.name} type="button" role="radio" aria-checked={isPick(c.name)} disabled={busy}
              onClick={() => choose(c.name)}
              className={cn("min-h-9 rounded-full border px-3 text-sm font-bold disabled:opacity-60",
                isPick(c.name) ? "border-primary bg-primary text-primary-foreground" : "border-border")}>
              רק {computerLabel(c.name)}
            </button>
          ))}
        </div>
        {!pick && <p className="text-xs text-muted-foreground">פרויקט חדש הולך למחשב הפנוי. פרויקט שהתחיל נשאר במחשב שלו.</p>}
      </div>
    )}
    {st.data.claims === undefined && computers.length > 1 && (
      <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="באיזה מחשב משרטטים">
        <span className="text-xs font-bold text-muted-foreground">משרטט ב:</span>
        {computers.map((c) => (
          <button key={c.name} type="button" role="radio" aria-checked={isPick(c.name)} disabled={busy}
            onClick={() => choose(c.name)}
            className={cn("min-h-9 rounded-full border px-3 text-sm font-bold disabled:opacity-60",
              isPick(c.name) ? "border-primary bg-primary text-primary-foreground" : "border-border")}>
            {computerLabel(c.name)}
          </button>
        ))}
        {pick && <button type="button" disabled={busy} onClick={() => choose(null)} className="min-h-9 px-2 text-xs text-muted-foreground underline">כל מחשב</button>}
        {pick && <p className="w-full text-xs text-muted-foreground">{seenText(computers.find((c) => isPick(c.name))?.seen_at ?? null).replace("המחשב במשרד", computerLabel(pick))}</p>}
      </div>
    )}
    </div>
  );
}

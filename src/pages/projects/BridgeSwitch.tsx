/**
 * Shemer CAD on/off (owner, 15.12.2026: named "Shemer CAD", a plain on/off button; 16.12.2026: one quiet row with a
 * real switch, at the very bottom of the projects list).
 * On: after "אישור התחלת עבודה" the office PC starts drawing by itself. Off: it starts nothing new by itself;
 * the work waits until the switch is on again. Owner only (the database checks it too).
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { bridgeStatus, setBridgeLaunch } from "@/lib/projects/api";
import { cn } from "@/lib/utils";
import { errorText } from "./shared";

/** "לפני 3 דק'" style: how long ago the office PC last checked in */
export function seenText(seenAt: string | null, now = Date.now()): string {
  if (!seenAt) return "המחשב במשרד עוד לא דיווח";
  const min = Math.max(0, Math.round((now - new Date(seenAt).getTime()) / 60000));
  if (min <= 2) return "המחשב במשרד מחובר עכשיו";
  if (min < 60) return `המחשב במשרד נראה לאחרונה לפני ${min} דק'`;
  const h = Math.round(min / 60);
  return h < 48 ? `המחשב במשרד נראה לאחרונה לפני ${h} שע'` : `המחשב במשרד נראה לאחרונה לפני ${Math.round(h / 24)} ימים`;
}

export function BridgeSwitch() {
  const qc = useQueryClient();
  const st = useQuery({ queryKey: ["projects", "bridge_status"], queryFn: bridgeStatus, refetchInterval: 60000 });
  const [busy, setBusy] = useState(false);
  if (st.error || !st.data) return null;
  const on = st.data.on;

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
    <div className="flex items-center gap-3 rounded-2xl border border-border bg-card p-3">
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
  );
}

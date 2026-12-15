/**
 * The SHEMER Bridge switch (owner, 15.12.2026: "שאראה שזה כפתור שמוריד את השלטר של Shemer bridge").
 * On: after "אישור התחלת עבודה" the office PC starts drawing by itself. Off: it starts nothing new by itself;
 * the work waits until the switch is on again. Owner only (the database checks it too).
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Power } from "lucide-react";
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
    if (on && !window.confirm("להוריד את השלטר של SHEMER Bridge?\n\nהמחשב במשרד לא יתחיל לשרטט לבד. עבודות יחכו עד שתעלה את השלטר שוב.")) return;
    setBusy(true);
    try {
      await setBridgeLaunch(!on);
      toast.success(on ? "השלטר של SHEMER Bridge ירד" : "השלטר של SHEMER Bridge עלה");
      await qc.invalidateQueries({ queryKey: ["projects", "bridge_status"] });
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={cn("flex items-center gap-3 rounded-2xl border p-3", on ? "border-emerald-500/40 bg-emerald-500/10" : "border-red-500/40 bg-red-500/10")}>
      <button
        onClick={flip}
        disabled={busy}
        role="switch"
        aria-checked={on}
        aria-label="השלטר של SHEMER Bridge"
        className={cn("grid h-12 w-12 shrink-0 place-items-center rounded-full text-white", on ? "bg-emerald-600" : "bg-red-600")}
      >
        {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Power className="h-6 w-6" />}
      </button>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold">השלטר של SHEMER Bridge: {on ? "למעלה (פועל)" : "למטה (כבוי)"}</p>
        <p className="text-xs text-muted-foreground">
          {on ? "אחרי אישור התחלת עבודה, המחשב במשרד מתחיל לשרטט לבד." : "המחשב במשרד לא מתחיל עבודה לבד. העבודות מחכות."}
          {" · "}{seenText(st.data.seen_at)}
        </p>
      </div>
    </div>
  );
}

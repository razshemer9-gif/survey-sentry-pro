import { useEffect, useState } from "react";
import { AudioLines, RefreshCw } from "lucide-react";
import { Section, SectionAction } from "@/components/ds";
import { Row } from "@/components/settings/Rows";
import { goStatus, goUsageSummary, type GoUsageSummary } from "@/lib/go/api";
import { cn } from "@/lib/utils";

/**
 * The free plan's daily allowance, as published by Groq for the two models
 * GO uses (console.groq.com/docs/rate-limits). The provider's own figures,
 * when it has sent them, are shown under these.
 */
const FREE = { extractions: 1000, audioSeconds: 28_800, tokens: 200_000 };

const n = (v: number) => Math.round(v).toLocaleString("he-IL");

function Meter({ used, of }: { used: number; of: number }) {
  const pct = Math.min(100, (used / of) * 100);
  return (
    <span className="flex items-center gap-2">
      <span className="tabular-nums text-[15px] font-semibold" dir="ltr">{n(used)} / {n(of)}</span>
      <span className="h-1.5 w-14 overflow-hidden rounded-full bg-muted" aria-hidden>
        <span className={cn("block h-full rounded-full", pct > 85 ? "bg-destructive" : pct > 60 ? "bg-amber-500" : "bg-emerald-500")}
          style={{ width: `${pct}%` }} />
      </span>
    </span>
  );
}

/** Owners and admins: how much of GO's free allowance the last day used, and by whom. */
export function GoUsagePanel() {
  const [data, setData] = useState<GoUsageSummary | null>(null);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function load() {
    setLoading(true);
    setError("");
    try {
      const [summary, status] = await Promise.all([goUsageSummary(24), goStatus()]);
      setData(summary);
      setConfigured(status ? status.configured : null);
    } catch {
      setError("לא ניתן לטעון את נתוני השימוש כרגע.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  return (
    <Section
      title="GO · שימוש ב-AI (24 שעות)"
      icon={AudioLines}
      flush
      actions={<SectionAction onClick={() => void load()} icon={RefreshCw}>{loading ? "טוען…" : "רענן"}</SectionAction>}
    >
      <Row label="מצב">
        <span className={cn("text-[15px] font-semibold", configured === false ? "text-destructive" : configured ? "text-emerald-600" : "text-muted-foreground")}>
          {configured === null ? "לא ידוע" : configured ? "פעיל" : "לא מוגדר — חסר מפתח API"}
        </span>
      </Row>
      {error && <Row label="שגיאה"><span className="text-sm text-destructive">{error}</span></Row>}
      {data && (
        <>
          <Row label="עיבודים"><Meter used={data.extractions} of={FREE.extractions} /></Row>
          <Row label="שניות הקלטה"><Meter used={Number(data.audio_seconds)} of={FREE.audioSeconds} /></Row>
          <Row label="טוקנים"><Meter used={Number(data.tokens)} of={FREE.tokens} /></Row>
          <Row label="חסימות עומס / שגיאות">
            <span className="tabular-nums text-[15px]" dir="ltr">{data.rate_limited} / {data.errors}</span>
          </Row>
          {data.last_extract?.remaining_requests != null && (
            <Row label="נותרו היום לפי Groq">
              <span className="tabular-nums text-[15px]" dir="ltr">
                {n(data.last_extract.remaining_requests)}{data.last_extract.limit_requests ? ` / ${n(data.last_extract.limit_requests)}` : ""}
              </span>
            </Row>
          )}
          {data.avg_extract_ms != null && (
            <Row label="זמן עיבוד ממוצע">
              <span className="tabular-nums text-[15px]" dir="ltr">{(data.avg_extract_ms / 1000).toFixed(1)}s</span>
            </Row>
          )}
          {data.by_user.map((u) => (
            <Row key={u.user_id} label={<span className="text-muted-foreground">{u.name || "משתמש"}</span>}>
              <span className="text-sm tabular-nums text-muted-foreground">
                {u.extractions} עיבודים · {Math.round(Number(u.audio_seconds) / 60)} דק׳
              </span>
            </Row>
          ))}
        </>
      )}
    </Section>
  );
}

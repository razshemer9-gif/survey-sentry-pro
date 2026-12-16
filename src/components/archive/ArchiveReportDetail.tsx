// One report in the owner's archive: what it holds, everything that
// happened to it, every final PDF made of it - and, if it was deleted, the
// way back.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Download, FileText, History, Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PrintableReport } from "@/components/PrintableReport";
import { cn } from "@/lib/utils";
import { DEFAULT_SETTINGS, getSurveyType, type SurveyReport, type SurveyType } from "@/lib/types";
import {
  EVENT_LABELS, archiveGet, formatWhen, archiveRestore, archiveSnapshot, archiveVersionData, archiveVersionLink,
  type ArchiveEvent, type ArchiveReport,
} from "@/lib/archive-api";

function short(v: unknown): string {
  if (v === null || v === undefined || v === "") return "(ריק)";
  if (typeof v === "string") return v.length > 120 ? `${v.slice(0, 120)}…` : v;
  const s = JSON.stringify(v);
  return s.length > 120 ? `${s.slice(0, 120)}…` : s;
}

/** Field names as the person knows them. */
const FIELD_LABELS: Record<string, string> = {
  device_id: "בעלות הדוח", created_at: "מועד יצירה", deleted_at: "מחיקה", identity_locked_at: "נעילת פרטי זיהוי",
  "data.placeName": "שם הדוח", "data.address": "כתובת", "data.city": "יישוב", "data.clientName": "שם הלקוח",
  "data.surveyType": "סוג הדוח", "data.form8BusinessName": "שם העסק", "data.form8EventName": "שם האירוע",
  "data.form8BusinessAddress": "כתובת העסק", "data.form8EventAddress": "כתובת האירוע",
  "data.form8BusinessOwnerName": "שם בעל העסק", "data.busStopsMore": "כתובת תחנה נוספת",
  locked_identity: "פרטי הנעילה",
  placeName: "שם הדוח", address: "כתובת", city: "יישוב", clientName: "שם הלקוח", surveyType: "סוג הדוח",
};
const fieldLabel = (f: string) => FIELD_LABELS[f] ?? f;

/** The changes an event records, as "field: before → after" lines. */
function eventLines(e: ArchiveEvent): string[] {
  const d = (e.details ?? {}) as Record<string, unknown>;
  const lines: string[] = [];
  if (typeof d.field === "string") {
    lines.push(`${fieldLabel(d.field)}: ${short(d.before)} ← ${short(d.after)}${d.while_locked ? " (בעת נעילה)" : ""}`);
  }
  for (const f of (d.fields as { field: string; before: unknown; after: unknown }[] | undefined) ?? []) {
    lines.push(`${f.field}: ${short(f.before)} ← ${short(f.after)}`);
  }
  const added = (d.items_added as unknown[] | undefined)?.length;
  const removed = (d.items_removed as unknown[] | undefined)?.length;
  const changed = (d.items_changed as unknown[] | undefined)?.length;
  if (added) lines.push(`נוספו ${added} ממצאים`);
  if (removed) lines.push(`הוסרו ${removed} ממצאים`);
  if (changed) lines.push(`נערכו ${changed} ממצאים`);
  if (d.items_reordered) lines.push("סדר הממצאים שונה");
  if (typeof d.version_no === "number") lines.push(`גרסה ${d.version_no}${d.watermark_id ? ` · ${d.watermark_id}` : ""}`);
  if (Array.isArray(d.missing)) lines.push(`חסר: ${(d.missing as string[]).join(", ")}`);
  if (typeof d.reason === "string" && e.action !== "pdf_reissued") lines.push(`סיבה: ${d.reason}`);
  if (Array.isArray(d.blocked)) {
    for (const b of d.blocked as { field: string; reason?: string; attempted?: unknown }[]) {
      const why = b.reason === "identity_locked" ? " — הפרטים נעולים אחרי הפקת PDF" : "";
      lines.push(`נחסם שינוי ${fieldLabel(b.field)}${"attempted" in b ? `: ניסיון לקבוע ${short(b.attempted)}` : ""}${why}`);
    }
  }
  if (typeof d.duplicatedFrom === "string") lines.push(`שוכפל מ־${d.duplicatedFrom}`);
  return lines;
}

const EVENT_TONE: Record<string, string> = {
  report_deleted: "text-red-600 dark:text-red-400",
  tamper_attempt: "text-red-600 dark:text-red-400",
  pdf_refused: "text-amber-600 dark:text-amber-400",
  content_wipe_snapshot: "text-amber-600 dark:text-amber-400",
  report_restored: "text-emerald-600 dark:text-emerald-400",
  pdf_generated: "text-sky-600 dark:text-sky-400",
  pdf_regenerated: "text-sky-600 dark:text-sky-400",
};

export function ArchiveReportDetail({ id, onClose, onChanged }: {
  id: string | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [data, setData] = useState<ArchiveReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<SurveyReport | null>(null);
  /** What `snapshot` is: a copy kept before content was emptied, or the data of a PDF version. */
  const [snapshotOf, setSnapshotOf] = useState<{ kind: "copy" } | { kind: "version"; no: number } | null>(null);

  const load = async (reportId: string) => {
    setLoading(true);
    try {
      setData(await archiveGet(reportId));
    } catch (err) {
      console.error("[archive] get", err);
      toast.error("שגיאה בטעינת הדוח");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setData(null);
    setSnapshot(null);
    setSnapshotOf(null);
    if (id) void load(id);
  }, [id]);

  const restore = async () => {
    if (!id) return;
    setRestoring(true);
    try {
      if (await archiveRestore(id)) {
        toast.success("הדוח שוחזר ויופיע שוב אצל העובד");
        await load(id);
        onChanged();
      } else {
        toast.error("השחזור לא בוצע");
      }
    } catch {
      toast.error("השחזור נכשל");
    } finally {
      setRestoring(false);
    }
  };

  const openVersion = async (versionId: string) => {
    setOpening(versionId);
    try {
      window.open(await archiveVersionLink(versionId), "_blank", "noopener");
    } catch {
      toast.error("לא ניתן היה לפתוח את הקובץ");
    } finally {
      setOpening(null);
    }
  };

  const showSnapshot = async (snapshotId: number) => {
    try {
      setSnapshot(await archiveSnapshot(snapshotId));
      setSnapshotOf({ kind: "copy" });
    } catch { toast.error("לא ניתן היה לטעון את העותק"); }
  };

  const showVersionData = async (versionId: string, no: number) => {
    try {
      const d = await archiveVersionData(versionId);
      if (!d) { toast.error("לגרסה זו לא נשמרו נתוני הדוח"); return; }
      setSnapshot(d);
      setSnapshotOf({ kind: "version", no });
      document.getElementById("archive-report-content")?.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch { toast.error("לא ניתן היה לטעון את נתוני הדוח"); }
  };
  const backToCurrent = () => { setSnapshot(null); setSnapshotOf(null); };

  const r = data?.report;
  const shown = snapshot ?? r?.data ?? null;
  const type = (r?.data?.surveyType ?? "accessibility") as SurveyType;

  return (
    <Dialog open={!!id} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[94vh] max-w-[96vw] overflow-y-auto overflow-x-hidden p-3 sm:max-w-4xl [&>*]:min-w-0" dir="rtl">
        <DialogHeader>
          <DialogTitle className={cn(r?.deleted_at && "text-red-700 dark:text-red-400")}>
            {r ? `${r.data?.placeName || "ללא שם"}${r.deleted_at ? " — נמחק" : ""}` : "טוען…"}
          </DialogTitle>
        </DialogHeader>
        {loading || !r ? (
          <div className="grid place-items-center py-10"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
        ) : (
          <div className="space-y-4 text-sm">
            <div className="grid gap-1 rounded-xl bg-muted/40 p-3 sm:grid-cols-2">
              <div>סוג: {getSurveyType(type).label}</div>
              <div>עובד: {r.author_name}</div>
              <div>לקוח: {r.data?.clientName || "—"}</div>
              <div>כתובת: {r.data?.address || "—"}</div>
              <div>נוצר: {formatWhen(r.created_at)}</div>
              <div>נערך לאחרונה: {formatWhen(r.updated_at)}</div>
              {r.deleted_at && (
                <div className="text-red-700 dark:text-red-400 sm:col-span-2">
                  נמחק {formatWhen(r.deleted_at)}{r.deleted_by_name ? ` ע״י ${r.deleted_by_name}` : ""}
                </div>
              )}
              <div className="font-mono text-[11px] text-muted-foreground sm:col-span-2" dir="ltr">{r.id}</div>
            </div>
            {r.deleted_at && (
              <Button onClick={restore} disabled={restoring} className="gap-1.5">
                {restoring ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
                שחזור הדוח
              </Button>
            )}

            <section className="space-y-2">
              <h3 className="font-bold">גרסאות PDF ({data.versions.length})</h3>
              {data.versions.length === 0 ? (
                <p className="text-muted-foreground">לא הופק PDF סופי לדוח זה.</p>
              ) : (
                <div className="divide-y divide-border/60 rounded-xl border border-border">
                  {data.versions.map((v) => (
                    <div key={v.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                      <span className="font-semibold">גרסה {v.version_no}</span>
                      <span>{formatWhen(v.produced_at)}</span>
                      <span>{v.produced_by_name || v.produced_by}</span>
                      <span className="text-muted-foreground">{v.page_count} עמ׳ · {(v.size_bytes / 1e6).toFixed(1)}MB</span>
                      <span className="font-mono text-[11px] text-muted-foreground" dir="ltr">{v.watermark_id}</span>
                      {v.report_data_sha256 && (
                        <Button size="sm" variant="ghost" className="ms-auto gap-1" data-version-data={v.version_no}
                                onClick={() => showVersionData(v.id, v.version_no)}>
                          <FileText className="h-3.5 w-3.5" /> נתוני הדוח בהפקה
                        </Button>
                      )}
                      <Button size="sm" variant="outline" className={cn("gap-1", !v.report_data_sha256 && "ms-auto")} disabled={opening === v.id} onClick={() => openVersion(v.id)}>
                        {opening === v.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />} פתיחה
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="space-y-2">
              <h3 className="flex items-center gap-1.5 font-bold"><History className="h-4 w-4" /> היסטוריית פעולות ({data.events.length})</h3>
              <ol className="max-h-80 space-y-2 overflow-auto rounded-xl border border-border p-3">
                {data.events.map((e) => (
                  <li key={e.id} className="text-xs">
                    <div className="flex flex-wrap gap-x-2">
                      <span className={cn("font-semibold", EVENT_TONE[e.action])}>{EVENT_LABELS[e.action] ?? e.action}</span>
                      <span className="tabular-nums text-muted-foreground">{formatWhen(e.occurred_at)}</span>
                      <span className="text-muted-foreground">{e.actor_name ?? "מערכת"}{e.actor_role ? ` (${e.actor_role})` : ""}</span>
                    </div>
                    {eventLines(e).map((l, i) => <div key={i} className="break-words ps-2 text-muted-foreground">{l}</div>)}
                  </li>
                ))}
              </ol>
            </section>

            {data.snapshots.length > 0 && (
              <section className="space-y-2">
                <h3 className="font-bold">עותקים שנשמרו לפני ריקון תוכן</h3>
                {data.snapshots.map((s) => (
                  <Button key={s.id} size="sm" variant="outline" onClick={() => showSnapshot(s.id)} className="me-2">
                    {formatWhen(s.taken_at)} ({s.units_before} → {s.units_after})
                  </Button>
                ))}
              </section>
            )}

            <section id="archive-report-content" className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-bold" data-content-of={snapshotOf?.kind === "version" ? `version-${snapshotOf.no}` : snapshotOf?.kind ?? "current"}>
                  {snapshotOf?.kind === "version" ? `תוכן הדוח כפי שהיה בהפקת גרסה ${snapshotOf.no}`
                    : snapshot ? "תוכן העותק השמור" : "תוכן הדוח"}
                </h3>
                {snapshot && <Button size="sm" variant="ghost" onClick={backToCurrent}>חזרה לגרסה הנוכחית</Button>}
              </div>
              <p className="text-[11px] text-muted-foreground">
                {snapshotOf?.kind === "version"
                  ? "הנתונים שמהם הופק קובץ ה-PDF של גרסה זו, כפי שנשמרו בשרת ברגע ההפקה. ניתן להשוות לקובץ עצמו (כפתור פתיחה)."
                  : "תצוגת התוכן כפי שהוא שמור כעת (כולל תמונות). המסמך המקורי שנמסר הוא קובץ ה-PDF של הגרסה המתאימה."}
              </p>
              {shown && (
                <FitWidth>
                  <PrintableReport report={shown} settings={{ ...DEFAULT_SETTINGS }} />
                </FitWidth>
              )}
            </section>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

const PAGE_PX = 794; // the A4 page PrintableReport lays out

/** Shows an A4 page shrunk to the width there is, without sideways scrolling. */
function FitWidth({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.4);
  const [height, setHeight] = useState<number>();
  useEffect(() => {
    const measure = () => {
      const w = box.current?.clientWidth ?? 0;
      if (!w) return;
      const k = Math.min(1, w / PAGE_PX);
      setScale(k);
      setHeight((page.current?.scrollHeight ?? 0) * k);
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (box.current) ro.observe(box.current);
    if (page.current) ro.observe(page.current);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={box} className="relative w-full min-w-0 overflow-hidden rounded-lg bg-muted" style={{ height }}>
      <div ref={page} className="absolute right-0 top-0" dir="rtl"
           style={{ width: PAGE_PX, transform: `scale(${scale})`, transformOrigin: "top right" }}>
        {children}
      </div>
    </div>
  );
}

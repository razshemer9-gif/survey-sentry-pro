// ארכיון דוחות - the owner's view of every report, deleted ones included.
//
// A standalone component: it needs nothing from the page around it, so it
// can be moved to another screen as it is (see pages/ReportArchivePage).
// Everything it shows comes from owner-only database functions
// (lib/archive-api); for anyone else they return nothing.
import { useEffect, useMemo, useRef, useState } from "react";
import { FileSearch, Filter, Loader2, RotateCcw, Search, ShieldCheck, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Section } from "@/components/ds";
import { ReportNumberTag } from "@/components/ReportNumberTag";
import { cn } from "@/lib/utils";
import { SURVEY_TYPES, getSurveyType, type SurveyType } from "@/lib/types";
import { listReportAuthors } from "@/lib/storage";
import {
  formatWhen, ARCHIVE_PAGE, STATUS_LABELS, archiveAuditCheck, archiveCheckPdf, archiveList,
  type ArchiveFilters, type ArchiveRow, type PdfCheck,
} from "@/lib/archive-api";
import { ArchiveReportDetail } from "./ArchiveReportDetail";

const ANY = "__any__";


function typeLabel(id: string): string {
  return SURVEY_TYPES.some((t) => t.id === id) ? getSurveyType(id as SurveyType).shortLabel : id;
}

const STATUS_TONE: Record<ArchiveRow["status"], string> = {
  active: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  produced: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  draft: "bg-slate-500/15 text-slate-600 dark:text-slate-300",
  deleted: "bg-red-500/15 text-red-700 dark:text-red-300",
};

export function ReportArchive() {
  const [authors, setAuthors] = useState<Record<string, string>>({});
  const [draft, setDraft] = useState<ArchiveFilters>({ status: "all", hasPdf: null });
  const [filters, setFilters] = useState<ArchiveFilters>({ status: "all", hasPdf: null });
  const [rows, setRows] = useState<ArchiveRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [more, setMore] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [showFilters, setShowFilters] = useState(false);

  useEffect(() => { listReportAuthors().then(setAuthors); }, []);

  // Only the answer to the latest question is shown: a slow full list must
  // not land over the one report just searched for.
  const latest = useRef(0);
  const load = async (f: ArchiveFilters, offset = 0) => {
    const mine = ++latest.current;
    if (offset === 0) setLoading(true); else setMore(true);
    try {
      const page = await archiveList(f, offset);
      if (mine !== latest.current) return;
      setRows((prev) => (offset === 0 ? page : [...prev, ...page]));
      setTotal(page[0]?.total_count ?? (offset === 0 ? 0 : total));
    } catch (err) {
      if (mine !== latest.current) return;
      console.error("[archive]", err);
      toast.error("שגיאה בטעינת הארכיון");
    } finally {
      if (mine === latest.current) { setLoading(false); setMore(false); }
    }
  };

  useEffect(() => { void load(filters); }, [filters]);

  const apply = () => {
    const wm = draft.watermark?.trim().toUpperCase();
    setFilters({ ...draft, watermark: wm && !wm.startsWith("SB") ? `SB${wm}` : wm });
    setShowFilters(false);
  };
  const reset = () => {
    const clean: ArchiveFilters = { status: "all", hasPdf: null };
    setDraft(clean);
    setFilters(clean);
  };
  const set = (patch: Partial<ArchiveFilters>) => setDraft((d) => ({ ...d, ...patch }));
  const authorList = useMemo(() => Object.entries(authors).sort((a, b) => a[1].localeCompare(b[1], "he")), [authors]);

  return (
    <div className="ds-stack" dir="rtl">
      <Section
        title="חיפוש"
        icon={Search}
        actions={
          <Button variant="ghost" size="sm" onClick={() => setShowFilters((v) => !v)} className="gap-1.5">
            <Filter className="h-4 w-4" /> מסננים
          </Button>
        }
      >
        <Input placeholder="מספר דוח: SH-2026-00042, 2026-42 או 42" aria-label="מספר דוח" value={draft.number ?? ""}
               onChange={(e) => set({ number: e.target.value })} onKeyDown={(e) => e.key === "Enter" && apply()} />
        <div className="grid grid-cols-2 gap-2">
          <Input placeholder="לקוח או שם הדוח" value={draft.client ?? ""} onChange={(e) => set({ client: e.target.value })}
                 onKeyDown={(e) => e.key === "Enter" && apply()} />
          <Input placeholder="כתובת האתר" value={draft.address ?? ""} onChange={(e) => set({ address: e.target.value })}
                 onKeyDown={(e) => e.key === "Enter" && apply()} />
        </div>
        <div className={cn("grid grid-cols-2 gap-2", !showFilters && "hidden")}>
          <Select value={draft.author ?? ANY} onValueChange={(v) => set({ author: v === ANY ? undefined : v })}>
            <SelectTrigger><SelectValue placeholder="עובד" /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>כל העובדים</SelectItem>
              {authorList.map(([id, name]) => <SelectItem key={id} value={id}>{name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={draft.type ?? ANY} onValueChange={(v) => set({ type: v === ANY ? undefined : v })}>
            <SelectTrigger><SelectValue placeholder="סוג דוח" /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>כל הסוגים</SelectItem>
              {SURVEY_TYPES.map((t) => <SelectItem key={t.id} value={t.id}>{t.label}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={draft.status ?? "all"} onValueChange={(v) => set({ status: v as ArchiveFilters["status"] })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">כל הסטטוסים</SelectItem>
              <SelectItem value="active">פעילים (לא נמחקו)</SelectItem>
              <SelectItem value="produced">הופק PDF</SelectItem>
              <SelectItem value="draft">טיוטות</SelectItem>
              <SelectItem value="deleted">נמחקו</SelectItem>
            </SelectContent>
          </Select>
          <Select value={draft.hasPdf == null ? ANY : draft.hasPdf ? "yes" : "no"}
                  onValueChange={(v) => set({ hasPdf: v === ANY ? null : v === "yes" })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>עם או בלי PDF</SelectItem>
              <SelectItem value="yes">יש PDF</SelectItem>
              <SelectItem value="no">אין PDF</SelectItem>
            </SelectContent>
          </Select>
          <label className="space-y-1 text-xs text-muted-foreground">
            <span>נוצר מתאריך</span>
            <Input type="date" value={draft.from ?? ""} onChange={(e) => set({ from: e.target.value || undefined })} />
          </label>
          <label className="space-y-1 text-xs text-muted-foreground">
            <span>עד תאריך</span>
            <Input type="date" value={draft.to ?? ""} onChange={(e) => set({ to: e.target.value || undefined })} />
          </label>
          <Input placeholder="מזהה דוח" dir="ltr" value={draft.reportId ?? ""} onChange={(e) => set({ reportId: e.target.value })} />
          <Input placeholder="מזהה סימן מים (SB-…)" dir="ltr" value={draft.watermark ?? ""} onChange={(e) => set({ watermark: e.target.value })} />
        </div>
        <div className="flex gap-2">
          <Button onClick={apply} className="flex-1 gap-1.5"><Search className="h-4 w-4" /> חיפוש</Button>
          <Button variant="outline" onClick={reset} className="gap-1.5"><RotateCcw className="h-4 w-4" /> ניקוי</Button>
        </div>
      </Section>

      <Section title={loading ? "טוען…" : `${total} דוחות`} icon={FileSearch} flush>
        {loading ? (
          <div className="grid place-items-center py-10"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
        ) : rows.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">לא נמצאו דוחות</p>
        ) : (
          <>
            {/* Cards: the app is laid out phone-wide on every screen. */}
            <div className="divide-y divide-border/60">
              {rows.map((r) => (
                <button key={r.id} type="button" onClick={() => setOpenId(r.id)} data-archive-row={r.id} data-deleted={r.deleted_at ? "" : undefined}
                        className={cn("block w-full px-4 py-3 text-right transition-colors hover:bg-muted/40",
                                      r.deleted_at && "border-s-4 border-red-500/70 bg-red-500/[0.06]")}>
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <div className={cn("truncate font-semibold", r.deleted_at && "line-through decoration-red-500/60 text-muted-foreground")}>
                        {r.place_name || "ללא שם"}
                      </div>
                      <ReportNumberTag value={r.report_no} className="text-xs" />
                      <div className="truncate text-xs text-muted-foreground">
                        {[r.client_name, r.address].filter(Boolean).join(" · ") || "—"}
                      </div>
                    </div>
                    <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold", STATUS_TONE[r.status])}>{STATUS_LABELS[r.status]}</span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground tabular-nums">
                    <span>{typeLabel(r.survey_type)}</span>
                    <span>{r.author_name}</span>
                    <span>נוצר {formatWhen(r.created_at)}</span>
                    <span>נערך {formatWhen(r.updated_at)}</span>
                    <span>PDF: {r.pdf_count}{r.last_pdf_at ? ` (אחרון ${formatWhen(r.last_pdf_at)})` : ""}</span>
                    {r.deleted_at && (
                      <span className="text-red-600 dark:text-red-400">
                        נמחק {formatWhen(r.deleted_at)}{r.deleted_by_name ? ` ע״י ${r.deleted_by_name}` : ""}
                      </span>
                    )}
                  </div>
                </button>
              ))}
            </div>
            {rows.length < total && (
              <div className="p-3">
                <Button variant="outline" className="w-full" disabled={more} onClick={() => load(filters, rows.length)}>
                  {more ? <Loader2 className="h-4 w-4 animate-spin" /> : `עוד ${Math.min(ARCHIVE_PAGE, total - rows.length)}`}
                </Button>
              </div>
            )}
          </>
        )}
      </Section>

      <PdfCheckPanel onOpenReport={setOpenId} />
      <AuditCheckPanel />

      <ArchiveReportDetail id={openId} onClose={() => setOpenId(null)} onChanged={() => load(filters)} />
    </div>
  );
}

/** Upload a PDF: is it one of ours, which version, and is it untouched? */
function PdfCheckPanel({ onOpenReport }: { onOpenReport: (id: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<PdfCheck | null>(null);
  const [name, setName] = useState("");

  const check = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setResult(null);
    setName(file.name);
    try {
      setResult(await archiveCheckPdf(file));
    } catch (err) {
      console.error("[archive] check", err);
      toast.error("לא ניתן היה לבדוק את הקובץ");
    } finally {
      setBusy(false);
    }
  };

  const v = result?.exact_match[0] ?? result?.versions[0];
  return (
    <Section title="בדיקת קובץ PDF" icon={ShieldCheck}>
      <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-border px-4 py-5 text-sm text-muted-foreground hover:bg-muted/40">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
        {busy ? "בודק…" : "בחירת קובץ PDF לבדיקה"}
        <input type="file" accept="application/pdf,.pdf" className="hidden" disabled={busy}
               onChange={(e) => { void check(e.target.files?.[0]); e.target.value = ""; }} />
      </label>
      {result && (
        <div className="space-y-2 rounded-xl bg-muted/40 p-3 text-sm">
          <div className="font-semibold">{name}</div>
          {result.identical_to_original ? (
            <p className="text-emerald-700 dark:text-emerald-300">הקובץ זהה בדיוק למקור השמור (טביעת SHA-256 תואמת).</p>
          ) : v && !v.file_sha256 ? (
            <p className="text-amber-700 dark:text-amber-300">נמצא בקובץ מזהה של גרסה שהופקה במערכת. קובץ המקור של גרסה זו עוד לא הגיע מהמכשיר שהפיק אותו, ולכן אי אפשר עדיין להשוות אליו.</p>
          ) : v ? (
            <p className="text-amber-700 dark:text-amber-300">הקובץ אינו זהה למקור השמור, אך נמצא בו מזהה של גרסה שהופקה במערכת — ייתכן שנערך, נדחס או הומר.</p>
          ) : result.codes.length ? (
            <p className="text-amber-700 dark:text-amber-300">נמצא מזהה, אך אין גרסה תואמת במערכת.</p>
          ) : (
            <p className="text-muted-foreground">לא נמצא בקובץ מזהה של המערכת.</p>
          )}
          {result.codes.map((c) => (
            <div key={c.code} className="font-mono text-xs" dir="ltr">
              {c.code} {c.issued_by_this_system ? "✓" : "✗ (not issued by this system)"}
            </div>
          ))}
          {v && (
            <div className="space-y-0.5 text-xs">
              {v.report_no && <div>מספר דוח: <ReportNumberTag value={v.report_no} /></div>}
              <div>דוח: {v.place_name || "—"}{v.client_name ? ` · ${v.client_name}` : ""}</div>
              <div>גרסה {v.version_no} · הופקה ע״י {v.produced_by_name || v.produced_by} · {formatWhen(v.produced_at)}</div>
              {result.signature_valid != null && <div>חתימה דיגיטלית בקובץ: {result.signature_valid ? "תקינה" : "לא תקינה"}</div>}
              <Button variant="link" className="h-auto p-0 text-xs" onClick={() => onOpenReport(v.report_id)}>פתיחת הדוח בארכיון</Button>
            </div>
          )}
          <p className="text-[11px] text-muted-foreground">
            התאמת מזהה מראה מאיזו גרסה במערכת מקורו של הקובץ ומי הפיק אותה. היא לבדה אינה הוכחה לשימוש פרטי או לא מורשה.
          </p>
        </div>
      )}
    </Section>
  );
}

/** The activity log is a hash chain: any change to a past entry breaks it. */
function AuditCheckPanel() {
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<Awaited<ReturnType<typeof archiveAuditCheck>>>(null);
  const run = async () => {
    setBusy(true);
    try { setRes(await archiveAuditCheck()); } catch { toast.error("הבדיקה נכשלה"); } finally { setBusy(false); }
  };
  return (
    <Section title="שלמות יומן הפעולות" icon={ShieldCheck}>
      <Button variant="outline" onClick={run} disabled={busy} className="gap-1.5">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />} בדיקת שלמות
      </Button>
      {res && (
        <p className={cn("text-sm", res.intact ? "text-emerald-700 dark:text-emerald-300" : "text-red-700 dark:text-red-300")}>
          {res.intact
            ? `היומן שלם: ${res.events} רשומות, לא נמצא שינוי ברשומה קודמת.`
            : `נמצאה חריגה ברשומה ${res.bad_event_id}: ${res.problem}`}
        </p>
      )}
    </Section>
  );
}

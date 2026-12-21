import { reportDisplayName } from "@/lib/report-name";
import { startTransition, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Loader2, Search, Share2, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { ReportRow } from "@/components/ReportRow";
import { useResolvedTheme } from "@/hooks/use-theme";
import { useAuth } from "@/contexts/AuthContext";
import { isRestrictedRole } from "@/lib/report-rules";
import { isNumber, parseReportNumber } from "@/lib/report-number";
import { remoteSearchReports } from "@/lib/reports-remote";
import type { ReportListItem } from "@/lib/report-summary";
import { cachedReports, getReport, listReportAuthors, loadUserSettingsResult, pendingReportIds, refreshReports } from "@/lib/storage";
import { importWithReload } from "@/lib/dynamic-import";
import { canShareFiles } from "@/lib/pdf";
import { reportIdentitySync } from "@/lib/report-identity";
import { loadSettingsForReports } from "@/lib/report-author-settings";
import { loadEduSigner, signedByOwner, withEduSigner } from "@/lib/edu-signer";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { useReportActions } from "@/hooks/use-report-actions";
import { ReportListControls } from "@/components/ReportListControls";
import { arrangeReports, SortKey } from "@/lib/report-sort";
import { subscribeSyncStatus } from "@/lib/sync-engine";
import { cn } from "@/lib/utils";
import { ConsultantSettings, DEFAULT_SETTINGS, getSurveyType, SurveyReport, SurveyType } from "@/lib/types";

/** The pause in typing after which the server is asked. */
const SEARCH_PAUSE_MS = 250;
const numberOf = (r: SurveyReport) => (r as ReportListItem).reportNo;

/** How many rows are drawn before the screen first answers; the rest follow. */
const FIRST_ROWS = 20;

/**
 * The full list, used by both "הדוחות שלי" and "דוחות החברה". One screen with
 * two settings rather than two screens that drift apart.
 *
 * It loads the way Home does: the device answers first, the network updates
 * behind it. Nothing here decides who may see what — that is the database's
 * business, and this only narrows what has already been allowed.
 */
export function ReportListScreen({
  title, scope, searchPlaceholder, showAuthor, emptyText,
}: {
  title: string;
  /** "mine" — written by this account. "all" — everything it is allowed to see. */
  scope: "mine" | "all";
  searchPlaceholder: string;
  showAuthor?: boolean;
  emptyText: string;
}) {
  const { user, role } = useAuth();
  const isDark = useResolvedTheme() === "dark";
  const [params, setParams] = useSearchParams();
  const [reports, setReports] = useState<SurveyReport[]>([]);
  const [authors, setAuthors] = useState<Record<string, string>>({});
  const [dirtyIds, setDirtyIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(true);
  const [query, setQuery] = useState(params.get("q") ?? "");
  /** What the server found for a query, among every report the account may see. */
  const [found, setFound] = useState<{ query: string; rows: SurveyReport[] }>({ query: "", rows: [] });
  const [searching, setSearching] = useState(false);
  const [sort, setSort] = useState<SortKey>("updated");
  const [typeFilter, setTypeFilter] = useState<SurveyType | undefined>(undefined);
  const { duplicate, remove, removeMany, duplicatingId, hiddenIds } = useReportActions(setReports);
  // Select mode: "בחר" puts a circle beside every row, and what is picked can
  // be deleted or sent together rather than one at a time.
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  /** While the PDFs are being drawn: how many are done of how many. */
  const [making, setMaking] = useState<{ done: number; total: number } | null>(null);
  /** The PDFs, made and waiting for the tap that sends them. */
  const [readyFiles, setReadyFiles] = useState<File[] | null>(null);
  const [sharing, setSharing] = useState(false);

  useEffect(() => {
    let cancelled = false;
    cachedReports()
      .then((rs) => { if (!cancelled) setReports(rs); })
      .catch((err) => console.warn("[reports] cache read failed", err))
      .finally(() => { if (!cancelled) setLoading(false); });
    refreshReports((rs) => { if (!cancelled) setReports(rs); })
      .catch((err) => console.error("[reports] refresh failed", err))
      .finally(() => { if (!cancelled) setRefreshing(false); });
    if (showAuthor) listReportAuthors().then(setAuthors).catch(() => setAuthors({}));
    return () => { cancelled = true; };
  }, [showAuthor]);

  useEffect(() => {
    let cancelled = false;
    // One small read for the whole list. It used to open every report on the
    // list, photographs and all, to ask each whether it was waiting.
    const refresh = () => {
      pendingReportIds()
        .then((ids) => { if (!cancelled) setDirtyIds(ids); })
        .catch(() => { /* the badge is a hint; the list stands without it */ });
    };
    refresh();
    const unsubscribe = subscribeSyncStatus(refresh);
    return () => { cancelled = true; unsubscribe(); };
  }, [reports]);

  // The loaded list is searched as it is typed; the server is asked too, for
  // what the list does not hold. An answer to an older query is dropped.
  const asked = query.trim();
  useEffect(() => {
    if (!asked) { setSearching(false); return; }
    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(() => {
      remoteSearchReports(asked)
        .then((rows) => { if (!cancelled) setFound({ query: asked, rows }); })
        .catch((err) => console.warn("[reports] server search failed", err))
        .finally(() => { if (!cancelled) setSearching(false); });
    }, SEARCH_PAUSE_MS);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [asked]);

  const authorName = useCallback((r: SurveyReport) => {
    if (!r.ownerId || r.ownerId === user?.id) return "אני";
    return authors[r.ownerId] || "עובד אחר";
  }, [authors, user?.id]);

  /** Everything this screen is about, before any search or filter. */
  const scoped = useMemo(() => {
    const loaded = new Set(reports.map((r) => r.id));
    const extra = found.query === asked ? found.rows.filter((r) => !loaded.has(r.id)) : [];
    const live = [...reports, ...extra].filter((r) => !hiddenIds.has(r.id));
    return scope === "mine"
      ? live.filter((r) => !r.ownerId || r.ownerId === user?.id)
      : live;
  }, [reports, found, asked, hiddenIds, scope, user?.id]);

  const askedNumber = useMemo(() => parseReportNumber(asked), [asked]);
  const visible = useMemo(() => {
    const fromServer = new Set(found.query === asked ? found.rows.map((r) => r.id) : []);
    return arrangeReports(scoped, {
      query, sort, type: typeFilter,
      alsoMatches: (r) => fromServer.has(r.id),
      first: askedNumber ? (r) => isNumber(numberOf(r), askedNumber) : undefined,
    }, (r) => {
      const config = getSurveyType(r.surveyType);
      // The same name the row shows, so searching for what is on screen
      // finds it — a טופס 8 is named for its business, not its placeName.
      const fields = [reportDisplayName(r), r.address, config.label, config.shortLabel, numberOf(r)];
      if (showAuthor) fields.push(authorName(r));
      return fields;
    });
  }, [scoped, found, asked, askedNumber, query, sort, typeFilter, showAuthor, authorName]);

  // A long list is drawn in two steps: the rows that fit on the first screens
  // at once, and the rest straight after as a transition — work that gives
  // way to a tap or a scroll. Drawing two hundred rows in one go kept a phone
  // from answering for seconds, with nothing yet on screen.
  const [drawn, setDrawn] = useState(FIRST_ROWS);
  useEffect(() => {
    if (visible.length > drawn) startTransition(() => setDrawn(visible.length));
  }, [visible.length, drawn]);
  const rows = visible.length > drawn ? visible.slice(0, drawn) : visible;

  /** What is picked and still on this screen — a row deleted meanwhile drops out. */
  const picked = useMemo(() => scoped.filter((r) => selected.has(r.id)), [scoped, selected]);
  const allVisiblePicked = visible.length > 0 && visible.every((r) => selected.has(r.id));

  function startSelecting() {
    setSelected(new Set());
    setSelecting(true);
  }

  function stopSelecting() {
    setSelecting(false);
    setSelected(new Set());
  }

  const toggleSelect = useCallback((id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  /** Everything the search and filters leave on screen — or, if that is all
   *  picked already, none of it. */
  function toggleSelectAll() {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allVisiblePicked) visible.forEach((r) => next.delete(r.id));
      else visible.forEach((r) => next.add(r.id));
      return next;
    });
  }

  function deletePicked() {
    if (picked.length === 0) return;
    removeMany(picked.map((r) => r.id));
    stopSelecting();
  }

  /**
   * Draw each picked report as a PDF, the same one the editor makes.
   *
   * On a phone the files then wait for a second tap that sends them: drawing
   * takes seconds per report, and by then the share sheet will no longer open
   * for the first tap — the editor's own "שלח" is a separate tap for the same
   * reason. A computer simply downloads them.
   */
  async function sendPicked() {
    if (picked.length === 0 || making) return;
    const share = canShareFiles();
    setMaking({ done: 0, total: picked.length });
    try {
      const { makeReportPdfs } = await importWithReload(() => import("@/lib/bulk-pdf"));
      // An account whose הגדרות did not arrive — the server did not answer
      // and this device keeps no copy — has no name and no stamp to print.
      // Its reports are not produced, rather than go out unsigned.
      const unsigned = new Set<string>();
      const loadOr = async (userId: string) => {
        const { settings, source } = await loadUserSettingsResult(userId, 20_000)
          .catch(() => ({ settings: { ...DEFAULT_SETTINGS }, source: "none" as const }));
        if (source === "none") unsigned.add(userId);
        return settings;
      };
      // The list carries no photographs; the report itself does.
      const fetched: SurveyReport[] = [];
      const missing: SurveyReport[] = [];
      for (const r of picked) {
        const report = await getReport(r.id).catch(() => undefined);
        if (report) fetched.push(report); else missing.push(r);
      }
      // Each report with its author's הגדרות, where they can be read — see
      // lib/report-author-settings.
      const settingsOf = user
        ? await loadSettingsForReports(fetched, user.id, role, loadOr)
        : new Map<string, { accountId: string; settings: ConsultantSettings }>();
      // A מוס"ח report prints the owner's name and stamp — see lib/edu-signer.
      const eduSigner = fetched.some(signedByOwner) ? await loadEduSigner(20_000) : null;
      if (fetched.some(signedByOwner) && !eduSigner) {
        toast.error("פרטי החותם של מוס\"ח (יוסי) לא נטענו — בדוק חיבור לאינטרנט ונסה שוב. הדוחות לא הופקו.");
        return;
      }
      const settingsFor = (r: SurveyReport) =>
        withEduSigner(r, settingsOf.get(r.id)?.settings ?? { ...DEFAULT_SETTINGS }, eduSigner);
      const noSettings = fetched.filter((r) => unsigned.has(settingsOf.get(r.id)?.accountId ?? ""));
      if (noSettings.length > 0) {
        toast.error("ההגדרות (שם הבודק והחותמת) לא נטענו — בדוק חיבור לאינטרנט ונסה שוב. הדוחות לא הופקו.");
        return;
      }
      // The signer's details, refreshed from הגדרות as the editor does
      // before it prints.
      const full = fetched.map((report) => {
        const own = settingsOf.get(report.id);
        const patch = user && own ? reportIdentitySync(report, own.settings, user.id, own.accountId) : null;
        return patch ? { ...report, ...patch } : report;
      });
      const { files, failed, refused } = await makeReportPdfs(full, settingsFor, {
        download: !share,
        onProgress: (done, total) => setMaking({ done, total }),
        restricted: isRestrictedRole(role),
        numbers: new Map(picked.flatMap((r) => { const no = numberOf(r); return no ? [[r.id, no]] : []; })),
      });
      for (const { report, reason } of refused) {
        toast.error(`${reportDisplayName(report) || "דוח ללא שם"}: ${reason}`, { duration: 10_000 });
      }
      const notMade = missing.length + failed.length;
      if (files.length === 0) {
        if (refused.length === 0) toast.error("לא הצלחתי להפיק את הדוחות");
        return;
      }
      if (notMade > 0) {
        toast.error(`${notMade} דוחות לא הופקו`, {
          description: [...missing, ...failed].map((r) => reportDisplayName(r) || "דוח ללא שם").join(", "),
        });
      }
      if (share) {
        setReadyFiles(files);
      } else {
        toast.success(files.length === 1 ? "הדוח הופק" : `${files.length} דוחות הופקו`);
        stopSelecting();
      }
    } catch (err) {
      console.error("[bulk send]", err);
      toast.error("שגיאה בהפקת הדוחות");
    } finally {
      setMaking(null);
    }
  }

  async function shareReady() {
    if (!readyFiles) return;
    setSharing(true);
    try {
      await navigator.share({ files: readyFiles });
      setReadyFiles(null);
      stopSelecting();
    } catch (err) {
      if ((err as DOMException)?.name !== "AbortError") {
        console.error("[bulk send] share", err);
        toast.error("שגיאה בשליחת הקבצים", {
          description: readyFiles.length > 1 ? "ייתכן שהם גדולים מדי לשליחה יחד — נסה פחות דוחות." : undefined,
        });
      }
    } finally {
      setSharing(false);
    }
  }

  const narrowed = !!typeFilter || query.trim() !== "";

  function onQuery(next: string) {
    setQuery(next);
    const trimmed = next.trim();
    if (trimmed) params.set("q", trimmed);
    else params.delete("q");
    setParams(params, { replace: true });
  }

  return (
    <AppShell>
      <div className="home-surface px-4 pb-4 safe-top">
        <header className="flex items-center justify-between gap-3 pt-5">
          <span className="flex min-w-0 items-baseline gap-3">
            <h1 className="truncate text-[22px] font-extrabold tracking-[-0.01em]">{title}</h1>
            {!loading && (
              <span className="shrink-0 text-[13px] tabular-nums text-[var(--home-muted)]">
                {selecting
                  ? `${picked.length} נבחרו`
                  : narrowed && visible.length !== scoped.length
                  ? `${visible.length} מתוך ${scoped.length}`
                  : `${visible.length}`}
              </span>
            )}
          </span>
          {!loading && (selecting || visible.length > 0) && (
            selecting ? (
              <span className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={toggleSelectAll}
                  disabled={visible.length === 0}
                  className={selectButtonClass}
                >
                  {allVisiblePicked ? "בטל הכל" : "בחר הכל"}
                </button>
                <button
                  type="button"
                  onClick={stopSelecting}
                  aria-label="סיום בחירה"
                  className="grid h-9 w-9 place-items-center rounded-full bg-[var(--home-field)] text-foreground transition-colors hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--home-cta-top)]"
                >
                  <X className="h-[18px] w-[18px]" />
                </button>
              </span>
            ) : (
              <button type="button" onClick={startSelecting} className={selectButtonClass}>
                בחר
              </button>
            )
          )}
        </header>

        <div className="relative mt-3">
          <Search aria-hidden className="pointer-events-none absolute end-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-[var(--home-muted)]" />
          <input
            type="search"
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            className="h-12 w-full rounded-2xl border border-[var(--home-surface-border)] bg-[var(--home-field)] pe-12 ps-10 text-[15px] placeholder:text-[var(--home-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--home-cta-top)] [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <button
              type="button"
              onClick={() => onQuery("")}
              aria-label="נקה חיפוש"
              className="absolute start-3 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full text-[var(--home-muted)] hover:bg-[var(--home-surface)] hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <ReportListControls
          sort={sort}
          onSort={setSort}
          type={typeFilter}
          onType={setTypeFilter}
        />

        <div className={cn("mt-3", selecting && "pb-24")}>
          {loading ? (
            <p className="flex items-center justify-center gap-2 py-12 text-sm text-[var(--home-muted)]">
              <Loader2 className="h-4 w-4 animate-spin" />
              טוען…
            </p>
          ) : visible.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-[var(--home-surface-border)] px-5 py-10 text-center text-sm text-[var(--home-muted)]">
              {narrowed && searching ? "מחפש…" : narrowed ? "אין דוח שתואם לסינון." : refreshing ? "טוען…" : emptyText}
            </p>
          ) : (
            <ul className="space-y-2.5">
              {rows.map((r) => (
                <ReportRow
                  key={r.id}
                  report={r}
                  isDark={isDark}
                  authorName={showAuthor ? authorName(r) : undefined}
                  detail={isNumber(numberOf(r), askedNumber)
                    ? [r.clientName, r.address].filter(Boolean).join(" · ") || undefined : undefined}
                  pendingSync={dirtyIds.has(r.id)}
                  onDelete={remove}
                  onDuplicate={duplicate}
                  duplicating={duplicatingId === r.id}
                  selecting={selecting}
                  selected={selected.has(r.id)}
                  onToggleSelect={toggleSelect}
                />
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* What can be done with the picked reports, above the bottom
          navigation — the same 5.5rem the editor's action bar keeps. */}
      {selecting && (
        <div
          className="fixed inset-x-0 z-30 mx-auto max-w-lg px-4"
          style={{ bottom: "calc(5.5rem + env(safe-area-inset-bottom, 0px))" }}
        >
          <div className="grid grid-cols-2 gap-2 rounded-2xl border border-border bg-card/95 p-2 shadow-pop backdrop-blur-md">
            <Button
              variant="outline"
              onClick={deletePicked}
              disabled={picked.length === 0 || !!making}
              className="gap-1.5 rounded-xl text-destructive hover:text-destructive"
            >
              <Trash2 className="h-4 w-4" />
              מחיקה{picked.length > 0 ? ` (${picked.length})` : ""}
            </Button>
            <Button
              onClick={sendPicked}
              disabled={picked.length === 0 || !!making}
              className="gap-1.5 rounded-xl"
            >
              {making ? <Loader2 className="h-4 w-4 animate-spin" /> : <Share2 className="h-4 w-4" />}
              {making
                ? `מפיק ${Math.min(making.done + 1, making.total)} מתוך ${making.total}…`
                : `שליחה${picked.length > 0 ? ` (${picked.length})` : ""}`}
            </Button>
          </div>
        </div>
      )}

      <Dialog open={!!readyFiles} onOpenChange={(o) => { if (!o && !sharing) setReadyFiles(null); }}>
        <DialogContent className="w-[92vw] max-w-sm rounded-[28px] p-5 sm:rounded-[28px]" dir="rtl">
          <DialogHeader>
            <DialogTitle className="text-center text-[19px] font-extrabold">
              {readyFiles?.length === 1 ? "הדוח מוכן לשליחה" : `${readyFiles?.length ?? 0} דוחות מוכנים לשליחה`}
            </DialogTitle>
            <DialogDescription className="text-center">
              הקבצים יישלחו יחד, בבת אחת.
            </DialogDescription>
          </DialogHeader>
          <Button onClick={shareReady} disabled={sharing} className="mt-2 h-12 gap-2 rounded-2xl text-[16px] font-bold">
            {sharing ? <Loader2 className="h-5 w-5 animate-spin" /> : <Share2 className="h-5 w-5" />}
            שלח
          </Button>
        </DialogContent>
      </Dialog>
    </AppShell>
  );
}

/** The pill for "בחר" / "בחר הכל", in the app's blue. */
const selectButtonClass =
  "h-9 rounded-full bg-[var(--home-field)] px-4 text-[14px] font-bold text-[var(--home-cta-top)] transition-colors " +
  "hover:brightness-95 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--home-cta-top)]";

import { ronitIdentity } from "@/lib/ronit-farm";
import { playIdentity } from "@/lib/playground";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Plus, Calculator, CalendarDays, ChevronDown, ChevronLeft, Clock, ExternalLink, FolderKanban, UserRound } from "lucide-react";
import { projectsEnabled } from "@/lib/projects/enabled";
import { useModuleAccess } from "@/lib/projects/access";
import { AppShell } from "@/components/AppShell";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { startableTypes, canStartReportOfType } from "@/lib/clause-lock";
import { loadCompanySafetyClauses, loadPublishedDisplayName, loadStartingItems, loadUserSettings, cachedReports, newReport, refreshReports, saveReport } from "@/lib/storage";
import { startSyncEngine } from "@/lib/sync-engine";
import { welfareInspectorPrefill } from "@/lib/welfare-prefill";
import { form8ExpertPrefill, form8IdentityMissing } from "@/lib/form8-prefill";
import { busStopIdentity, busStopStartingItems } from "@/lib/bus-stop";
import { safetyControllerPrefill } from "@/lib/safety-controller";
import { SURVEY_TYPES, SurveyReport, SurveyType, SurveyTypeConfig, getSurveyType } from "@/lib/types";
import { surveyColor } from "@/lib/survey-colors";
import { reportDisplayNameOr } from "@/lib/report-name";
import { REPORT_CATEGORIES, categoryTypes, uncategorizedTypes } from "@/lib/report-categories";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { canUseStaticCalc, STATIC_CALC_URL } from "@/lib/static-calc-access";
import { SCHEDULE_APP_URL } from "@/lib/sibling-apps";
import { useResolvedTheme } from "@/hooks/use-theme";
import { ThemeToggle } from "@/components/ThemeToggle";
import { greeting } from "@/lib/display-name";
import { ConsultantSettings } from "@/lib/types";
import logoDark from "@/assets/logo-shemer-dark.webp";
import logoLight from "@/assets/logo-shemer-light.webp";

/** How many of the latest reports the home screen offers to go back to. */
const RECENT_ON_HOME = 3;

/** The quiet tiles under the main button, and the recent reports' rows. */
const tileStyle = { background: "var(--home-surface)", borderColor: "var(--home-surface-border)" };
const tileClass =
  "flex min-h-[84px] flex-col items-center justify-center gap-2 rounded-[22px] border px-2 py-3 text-center text-[14px] font-bold leading-tight " +
  "transition-[transform,filter] hover:brightness-110 active:scale-[0.98] " +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--home-cta-top)]";

const Index = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  // Asked only when the build carries the projects module; otherwise no request at all.
  const projectsAccess = useModuleAccess();
  const [typeDialogOpen, setTypeDialogOpen] = useState(false);
  const [selectedType, setSelectedType] = useState<SurveyType | null>(null);
  /** The category whose types are showing in the picker; one at a time. */
  const [openCategory, setOpenCategory] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  // Account id -> display name, used to label reports written by someone else.
  // Only populated with other people's names for owners/admins; RLS returns
  // just the current user's profile to everyone else.
  // New design (preview users only): compact header, a search box over the
  // list, dense rows, and survey types that open with a single tap.
  const theme = useResolvedTheme();
  const isDark = theme === "dark";
  const [settings, setSettings] = useState<ConsultantSettings | null>(null);
  /** The name the owner recorded on this account, for the greeting. */
  const [profileName, setProfileName] = useState<string | null>(null);
  /** The consultant's own latest reports, to pick up where they left off. */
  const [recent, setRecent] = useState<SurveyReport[]>([]);
  // True only while the first refresh is still in flight, so an empty cache
  // says "loading" rather than "you have no reports".

  // ProtectedRoute (App.tsx) already gates this page on a logged-in user.
  //
  // The device answers first. The screen is drawn, and the New Report button
  // is usable, from the IndexedDB cache alone — no network in that path at
  // all. The refresh then runs behind it and updates the list twice: once
  // when the names arrive, once when the recent reports have been pulled
  // down in full for offline use. See lib/storage.
  useEffect(() => {
    // Nothing here waits for a report: the screen and its buttons are drawn
    // first, and the short list of recent reports fills in when it is ready.
    // Two things still happen, both out of sight:
    //
    // The sync engine starts, so work written on site with no signal goes up
    // as soon as the app is opened somewhere with one — it must not wait for
    // the consultant to visit a list first.
    //
    // And the reports are pulled down in the background, so that opening
    // הדוחות שלי on the way to a site, or at the site itself, finds them
    // already on the device. Failures are logged, not shown: a message about
    // a list would make no sense on a screen that shows no list, and the
    // list screen reports them where they mean something.
    startSyncEngine();
    // The recent reports under the buttons: from the device at once, and
    // again when the refresh has brought down whatever was written elsewhere.
    let cancelled = false;
    const showRecent = () =>
      cachedReports()
        .then((all) => {
          if (cancelled) return;
          setRecent(all.filter((r) => !r.ownerId || r.ownerId === user?.id).slice(0, RECENT_ON_HOME));
        })
        .catch(() => {});
    showRecent();
    refreshReports()
      .then(showRecent)
      .catch((err) => console.warn("[home] background refresh failed", err));
    return () => { cancelled = true; };
  }, [user?.id]);

  // The greeting's name, from the two places it can come from: what the
  // consultant chose for themselves, and what the owner typed when the
  // account was opened. The second is why a new employee is greeted by name
  // on their first launch without having been to הגדרות at all.
  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    loadUserSettings(user.id)
      .then((s) => { if (!cancelled) setSettings(s); })
      .catch(() => {});
    loadPublishedDisplayName(user.id)
      .then((n) => { if (!cancelled) setProfileName(n); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [user?.id]);

  function openNewDialog() {
    setSelectedType(null);
    setOpenCategory(null);
    setTypeDialogOpen(true);
  }

  // `type` is passed when a survey type is opened with a single tap (new
  // design); otherwise the type chosen in the dialog is used.
  async function createNew(type: SurveyType | null = selectedType) {
    const selectedType = type;
    if (!selectedType || creating) return;
    // A retired type cannot be started, whatever asked for it.
    if (!canStartReportOfType(selectedType)) return;
    setCreating(true);
    try {
      // Form 8 copies the consultant's own details into the report as it is
      // created — see lib/form8-prefill for why they are copied and not read
      // live. Missing details never block creation: the form can still be
      // completed inside the report, as it always could.
      if (selectedType === "accessibility_form_8" || selectedType === "accessibility_form_8_event" || selectedType === "accessibility_form_8b") {
        if (!user) return;
        const settings = await loadUserSettings(user.id);
        const missing = form8IdentityMissing(settings);
        if (missing.length > 0) {
          toast.info(
            `חסרים פרטים בהגדרות שלך: ${missing.join(", ")}. ` +
            "אפשר להמשיך וליצור את הדוח ולהשלים אותם בהגדרות, ואז הם ייכנסו לדוחות הבאים.",
            { duration: 9000 },
          );
        }
        const draft: SurveyReport = {
          ...newReport(selectedType),
          ...form8ExpertPrefill(settings),
          // The event form is an approval: it is filed once both sets of
          // provisions hold, so both boxes start ticked and the consultant
          // unticks one only where it does not apply.
          ...((selectedType === "accessibility_form_8_event" || selectedType === "accessibility_form_8b") && {
            form8BuildingApproved: true,
            form8ServiceApproved: true,
          }),
        };
        const r = await saveReport(draft);
        setTypeDialogOpen(false);
        navigate(`/report/${r.id}`);
        return;
      }

      // A welfare inspection asks for the inspector's own details — name,
      // identity number, qualification, registration number, telephone,
      // e-mail, years of experience — and they are the same on every one.
      // They come from the account; see lib/welfare-prefill for what the
      // retyping had been costing.
      if (selectedType === "welfare_inspection") {
        const settings = user ? await loadUserSettings(user.id) : null;
        const draft = {
          ...newReport(selectedType),
          ...(settings ? welfareInspectorPrefill(settings) : {}),
        };
        const r = await saveReport(draft);
        setTypeDialogOpen(false);
        navigate(`/report/${r.id}`);
        return;
      }

      // A bus stop opens on the requirements as הגדרות words them, so a
      // change made there reaches the next stop surveyed — and only that
      // one: a report keeps the rows it was created with.
      if (selectedType === "bus_stop_accessibility") {
        const settings = user ? await loadUserSettings(user.id) : null;
        const draft = {
          ...newReport(selectedType, busStopStartingItems(settings)),
          ...(settings ? busStopIdentity(settings) : {}),
        };
        const r = await saveReport(draft);
        setTypeDialogOpen(false);
        navigate(`/report/${r.id}`);
        return;
      }

      // בקר בטיחות opens on the form's table, with the inspector's name and
      // the logo set for this type already in it.
      if (selectedType === "safety_controller") {
        const settings = user ? await loadUserSettings(user.id) : null;
        const r = await saveReport({ ...newReport(selectedType), ...safetyControllerPrefill(settings) });
        setTypeDialogOpen(false);
        navigate(`/report/${r.id}`);
        return;
      }

      // חוות רונית's form opens with the consultant's own name, identity
      // number and mobile already on it, from their הגדרות.
      if (selectedType === "construction_ronit_farm") {
        const settings = user ? await loadUserSettings(user.id) : null;
        const r = await saveReport({ ...newReport(selectedType), ...(settings ? ronitIdentity(settings) : {}) });
        setTypeDialogOpen(false);
        navigate(`/report/${r.id}`);
        return;
      }

      // מתקן משחקים opens with the inspector's name already on it.
      if (selectedType === "playground_1498") {
        const settings = user ? await loadUserSettings(user.id) : null;
        const r = await saveReport({ ...newReport(selectedType), ...(settings ? playIdentity(settings) : {}) });
        setTypeDialogOpen(false);
        navigate(`/report/${r.id}`);
        return;
      }

      // education_safety and element_stability start empty (no template
      // needed)
      if (selectedType === "education_safety" || selectedType === "element_stability") {
        const r = await saveReport(newReport(selectedType));
        setTypeDialogOpen(false);
        navigate(`/report/${r.id}`);
        return;
      }

      // The accessibility survey opens on the consultant's own list, with
      // the clause, the proposed correction and the reference drawing
      // already on every finding. An account that has no list of its own
      // opens on the built-in checklist and the report still starts: a new
      // account used to be turned away here and told to go and build one.
      const savedItems = await loadStartingItems(selectedType);
      // The certification scope is not asked here: it is chosen inside the
      // report, and a report with none recorded covers both.
      // A general-safety report is stamped with the company's clauses.
      const companyClauses = selectedType === "general_safety" ? await loadCompanySafetyClauses() : null;
      const r = await saveReport(newReport(selectedType, savedItems ?? undefined, companyClauses ?? undefined));
      setTypeDialogOpen(false);
      navigate(`/report/${r.id}`);
    } catch {
      toast.error("שגיאה ביצירת דוח חדש");
    } finally {
      setCreating(false);
    }
  }

  /** One report type in the picker: tap it and the report opens. */
  const typeRow = (t: SurveyTypeConfig) => (
    <button
      key={t.id}
      disabled={creating}
      onClick={() => {
        setSelectedType(t.id);
        // Every type opens at once. The accessibility survey's
        // certification is chosen inside the report.
        createNew(t.id);
      }}
      className={cn(
        "w-full rounded-[22px] border px-4 py-3.5 text-right transition-colors",
        "disabled:opacity-60",
        // The dot carries the survey's colour; the row stays the
        // same card as every other row, so they read as a list
        // rather than as competing labels.
        selectedType !== t.id && "hover:brightness-110",
      )}
      style={{
        background: selectedType === t.id ? t.color + "14" : "var(--home-surface)",
        borderColor: selectedType === t.id ? t.color : "var(--home-surface-border)",
      }}
    >
      <div className="flex items-center gap-3">
        <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: t.color }} />
        <span className="text-[17px] font-bold" style={{ color: selectedType === t.id ? t.color : undefined }}>
          {t.label}
        </span>
        {creating && selectedType === t.id ? (
          <Loader2 className="ms-auto h-5 w-5 shrink-0 animate-spin" style={{ color: "var(--home-muted)" }} />
        ) : (
          <ChevronLeft className="ms-auto h-5 w-5 shrink-0" style={{ color: "var(--home-muted)" }} />
        )}
      </div>
    </button>
  );

  return (
    <AppShell>
      <div className="home-surface px-4 pb-4 safe-top">
        <header className="flex items-center justify-between gap-3 pt-3">
          {/* Settings is where the consultant's name, stamp and report text
              live, and it was a grey square that read as part of the frame.
              It carries the app's own blue now, so it is found at a glance
              on a bright screen held at arm's length. */}
          <Link
            to="/settings"
            aria-label="הגדרות"
            className="home-cta grid h-11 w-11 place-items-center rounded-2xl text-white shadow-md transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--home-cta-top)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--home-bg-top)]"
          >
            <UserRound className="h-[22px] w-[22px]" />
          </Link>

          <img
            src={isDark ? logoDark : logoLight}
            alt="שמר בטיחות יועצים"
            width={168}
            height={85}
            decoding="async"
            className="h-[62px] w-auto select-none object-contain"
          />

          <ThemeToggle />
        </header>

        <h1 className="mt-4 text-center text-[32px] font-extrabold leading-none tracking-[-0.02em]">
          {greeting(settings, profileName)}
        </h1>

        <button
          type="button"
          onClick={openNewDialog}
          className="home-cta mt-6 flex h-16 w-full items-center justify-center rounded-[28px] text-[21px] font-extrabold text-white transition-[transform,filter] active:scale-[0.99] active:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[var(--home-cta-top)] focus-visible:ring-offset-[hsl(var(--home-bg-top))]"
        >
          <span className="home-cta-row">
            <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/15">
              <Plus className="h-5 w-5" />
            </span>
            <span className="whitespace-nowrap">יצירת דוח חדש</span>
          </span>
        </button>

        {/* The three other places to go, as quiet tiles in one row under the
            button. They were three more copies of the blue button, which left
            the screen with four of them and nothing that read as the one to
            press. The blue is now "יצירת דוח חדש" alone — the hero the
            redesign plan asks for (docs/home-redesign-plan.md).
            This reverses the earlier call for identical buttons; it stands
            on a branch for the owner to look at, and is his to keep or drop.

            The schedule is a separate app kept by the operations manager:
            linked, not framed (lib/sibling-apps), and the note that it opens
            in a new tab is kept for screen readers.
            Projects (SHEMER Bridge, stage 4): only where the build turns the
            module on, and never against the live database (projects/enabled). */}
        <nav aria-label="קיצורי דרך" className="mt-3 grid gap-2.5" style={{ gridTemplateColumns: `repeat(${projectsEnabled() ? 3 : 2}, minmax(0, 1fr))` }}>
          <a href={SCHEDULE_APP_URL} target="_blank" rel="noopener noreferrer" className={tileClass} style={tileStyle}>
            <CalendarDays className="h-6 w-6" style={{ color: "var(--home-cta-top)" }} aria-hidden />
            <span>לוח זמנים</span>
            <span className="sr-only">(נפתח בלשונית חדשה)</span>
          </a>
          <Link to="/hours" className={tileClass} style={tileStyle}>
            <Clock className="h-6 w-6" style={{ color: "var(--home-cta-top)" }} aria-hidden />
            <span>שעות נוספות</span>
          </Link>
          {projectsEnabled() && (
            <Link to="/projects" className={tileClass} style={tileStyle}>
              <FolderKanban className="h-6 w-6" style={{ color: "var(--home-cta-top)" }} aria-hidden />
              <span>פרויקטים</span>
            </Link>
          )}
        </nav>

        {/* The other half of what this screen is for: going back to the
            report worked on yesterday. The newest few of the consultant's own
            reports, from what the device already holds, so they are here with
            no signal too. Nothing is shown when there are none. */}
        {recent.length > 0 && (
          <section aria-labelledby="home-recent" className="mt-7">
            <div className="flex items-baseline justify-between gap-3 px-1">
              <h2 id="home-recent" className="text-[15px] font-bold">המשך מאיפה שעצרת</h2>
              <Link to="/my-reports" className="text-[13px] font-semibold hover:underline" style={{ color: "var(--home-cta-top)" }}>
                כל הדוחות
              </Link>
            </div>
            <ul className="mt-2.5 space-y-2">
              {recent.map((r) => {
                const color = surveyColor(r.surveyType, isDark);
                return (
                  <li key={r.id}>
                    <Link
                      to={`/report/${r.id}`}
                      className="relative flex items-center gap-3 overflow-hidden rounded-2xl border px-4 py-3 transition-colors hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--home-cta-top)]"
                      style={tileStyle}
                    >
                      <span aria-hidden className="absolute inset-y-0 start-0 w-[3px]" style={{ background: color }} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-bold leading-snug">{reportDisplayNameOr(r, "דוח ללא שם")}</span>
                        <span className="mt-0.5 flex items-center gap-2 text-[12px] text-[var(--home-muted)]">
                          <span className="shrink-0 font-semibold" style={{ color }}>{getSurveyType(r.surveyType).shortLabel}</span>
                          <span aria-hidden>·</span>
                          <span className="truncate tabular-nums">עודכן {new Date(r.updatedAt).toLocaleDateString("he-IL", { day: "2-digit", month: "2-digit" })}</span>
                        </span>
                      </span>
                      <ChevronLeft className="h-5 w-5 shrink-0" style={{ color: "var(--home-muted)" }} aria-hidden />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

      </div>

      {/* Survey type selection dialog */}
      <Dialog open={typeDialogOpen} onOpenChange={(o) => { if (!creating) setTypeDialogOpen(o); }}>
        {/* No frame and no instructions. The border drew a box around a list
            that is already a list, and a line explaining that tapping a thing
            opens it is a line nobody needs twice. The radius matches the
            buttons on the screen behind it. */}
        <DialogContent
          className="max-h-[85vh] w-[92vw] max-w-sm overflow-y-auto rounded-[28px] border-0 p-5 sm:rounded-[28px]"
          dir="rtl"
          // The recessed surface, with the rows as cards standing on it. The
          // other way round — rows the same colour as the sheet they sit on —
          // left eight white rectangles on a white sheet, held apart by a
          // hairline, and in the dark they all but vanished.
          style={{ background: "var(--home-field)" }}
        >
          <DialogHeader>
            <DialogTitle className="text-center text-[19px] font-extrabold">בחר סוג דוח</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            {/* Three categories first (owner, 13.12.2026): each is a button
                that opens onto its own types, one at a time. The types that
                belong to none of them follow as rows of their own. */}
            {REPORT_CATEGORIES.map((c) => {
              const open = openCategory === c.id;
              const types = categoryTypes(c, startableTypes(SURVEY_TYPES));
              if (types.length === 0) return null;
              return (
                <div key={c.id} className="space-y-2">
                  <button
                    type="button"
                    disabled={creating}
                    aria-expanded={open}
                    onClick={() => setOpenCategory(open ? null : c.id)}
                    // A heavier outline in the app's blue (owner, 14.12.2026):
                    // with the same hairline as the type rows, a category and
                    // the types under it read as one kind of row.
                    className="flex w-full items-center gap-3 rounded-[22px] border-2 px-4 py-3.5 text-right transition-colors hover:brightness-110 disabled:opacity-60"
                    style={{
                      background: "var(--home-surface)",
                      borderColor: open
                        ? "var(--home-cta-top)"
                        : "color-mix(in srgb, var(--home-cta-top) 55%, var(--home-surface-border))",
                    }}
                  >
                    <span className="text-[18px] font-extrabold">{c.label}</span>
                    <span className="text-[13px] font-semibold" style={{ color: "var(--home-muted)" }}>
                      {types.length}
                    </span>
                    <ChevronDown
                      className={cn("ms-auto h-5 w-5 shrink-0 transition-transform", open && "rotate-180")}
                      style={{ color: "var(--home-muted)" }}
                    />
                  </button>
                  {open && (
                    <div className="space-y-2 pe-3">
                      {types.map(typeRow)}
                    </div>
                  )}
                </div>
              );
            })}

            {/* A line between the two groups (owner, 14.12.2026): categories
                above it, the reports that stand alone below it. Without it an
                open category's types ran straight into the lone reports. */}
            <div
              aria-hidden
              className="!my-4 h-px"
              style={{ background: "var(--home-surface-border)" }}
            />

            {uncategorizedTypes(startableTypes(SURVEY_TYPES)).map(typeRow)}

            {/* Last in the list, and not one of the choices above: it starts
                nothing here but opens our separate static-calculations app,
                in a tab of its own. Linked rather than copied in, so its
                updates arrive on their own — and kept out of an iframe,
                where iOS files its saved calculations under a different site
                and restricts the microphone and sharing that its dictation
                and PDF sending need.

                Only the people who work with that app are offered it; for
                everyone else the list ends at the survey types.

                It is the same row as the survey types now: a dashed outline
                made the one link on the list look like a draft. That it
                leaves the app is said by the icons, not by the border. */}
            {canUseStaticCalc(user?.email) && (
            <a
              href={STATIC_CALC_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-3 flex w-full items-center gap-3 rounded-[22px] border px-4 py-3.5 text-right transition-colors hover:brightness-110"
              style={{
                background: "var(--home-surface)",
                borderColor: "var(--home-surface-border)",
              }}
            >
              <Calculator className="h-[18px] w-[18px] shrink-0" style={{ color: "var(--home-muted)" }} />
              <span className="text-[17px] font-bold">חישובים סטטיים</span>
              <ExternalLink className="ms-auto h-[18px] w-[18px] shrink-0" style={{ color: "var(--home-muted)" }} />
            </a>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </AppShell>
  );
};

export default Index;

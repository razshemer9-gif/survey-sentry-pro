import { ronitIdentity } from "@/lib/ronit-farm";
import { playIdentity } from "@/lib/playground";
import { policeIdentity } from "@/lib/police-annex";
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
import { loadCompanySafetyClauses, loadPublishedDisplayName, loadStartingItems, loadUserSettings, newReport, prefetchRecentReports } from "@/lib/storage";
import { holdDraft } from "@/lib/draft-reports";
import { startSyncEngine } from "@/lib/sync-engine";
import { welfareInspectorPrefill } from "@/lib/welfare-prefill";
import { form8ExpertPrefill, form8IdentityMissing } from "@/lib/form8-prefill";
import { busStopIdentity, busStopStartingItems } from "@/lib/bus-stop";
import { safetyControllerPrefill } from "@/lib/safety-controller";
import { SURVEY_TYPES, SurveyReport, SurveyType, SurveyTypeConfig } from "@/lib/types";
import { REPORT_CATEGORIES, categoryTypes, uncategorizedTypes } from "@/lib/report-categories";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { canUseStaticCalc, STATIC_CALC_URL } from "@/lib/static-calc-access";
import { SCHEDULE_APP_URL } from "@/lib/sibling-apps";
import { useResolvedTheme } from "@/hooks/use-theme";
import { greeting } from "@/lib/display-name";
import { ConsultantSettings } from "@/lib/types";
import logoDark from "@/assets/logo-shemer-dark.webp";
import logoLight from "@/assets/logo-shemer-light.webp";

const Index = () => {
  const navigate = useNavigate();
  const { user, isOwner } = useAuth();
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
    // Nothing on this screen shows a report, so nothing here waits for one.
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
    //
    // Only what the device lacks is downloaded (lib/storage
    // prefetchRecentReports). This used to be the whole refresh: the list of
    // every report, which this screen does not show, and ten reports with
    // their photographs, on every visit here.
    startSyncEngine();
    prefetchRecentReports().catch((err) => console.warn("[home] background prefetch failed", err));
  }, []);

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

  /**
   * A new report is not saved when it is opened: it waits in memory until
   * the first real change (see lib/draft-reports), so opening one and going
   * back leaves nothing behind - no report, no history.
   */
  function holdNew(r: SurveyReport): SurveyReport {
    holdDraft(r);
    return r;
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
        const r = holdNew(draft);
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
        const r = holdNew(draft);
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
        const r = holdNew(draft);
        setTypeDialogOpen(false);
        navigate(`/report/${r.id}`);
        return;
      }

      // בקר בטיחות opens on the form's table, with the inspector's name and
      // the logo set for this type already in it.
      if (selectedType === "safety_controller") {
        const settings = user ? await loadUserSettings(user.id) : null;
        const r = holdNew({ ...newReport(selectedType), ...safetyControllerPrefill(settings) });
        setTypeDialogOpen(false);
        navigate(`/report/${r.id}`);
        return;
      }

      // חוות רונית's form opens with the consultant's own name, identity
      // number and mobile already on it, from their הגדרות.
      if (selectedType === "construction_ronit_farm") {
        const settings = user ? await loadUserSettings(user.id) : null;
        const r = holdNew({ ...newReport(selectedType), ...(settings ? ronitIdentity(settings) : {}) });
        setTypeDialogOpen(false);
        navigate(`/report/${r.id}`);
        return;
      }

      // נספח ב' משטרה opens with the professional's name and identity
      // number already on it; the rest of section ה' is read from הגדרות.
      if (selectedType === "police_annex_a") {
        const settings = user ? await loadUserSettings(user.id) : null;
        const r = holdNew({ ...newReport(selectedType), ...(settings ? policeIdentity(settings) : {}) });
        setTypeDialogOpen(false);
        navigate(`/report/${r.id}`);
        return;
      }

      // מתקן משחקים opens with the inspector's name already on it.
      if (selectedType === "playground_1498") {
        const settings = user ? await loadUserSettings(user.id) : null;
        const r = holdNew({ ...newReport(selectedType), ...(settings ? playIdentity(settings) : {}) });
        setTypeDialogOpen(false);
        navigate(`/report/${r.id}`);
        return;
      }

      // education_safety and element_stability start empty (no template
      // needed)
      if (selectedType === "education_safety" || selectedType === "element_stability") {
        const r = holdNew(newReport(selectedType));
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
      const r = holdNew(newReport(selectedType, savedItems ?? undefined, companyClauses ?? undefined));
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
          {/* Settings is the owner's alone (owner decision 20.12.2026): he
              keeps the employees' details and passwords, so their home screen
              has no settings button. An empty square of the same size keeps
              the logo centred. */}
          {isOwner ? (
            <Link
              to="/settings"
              aria-label="הגדרות"
              className="home-cta grid h-11 w-11 place-items-center rounded-2xl text-white shadow-md transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--home-cta-top)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--home-bg-top)]"
            >
              <UserRound className="h-[22px] w-[22px]" />
            </Link>
          ) : (
            <span aria-hidden className="h-11 w-11 shrink-0" />
          )}

          <img
            src={isDark ? logoDark : logoLight}
            alt="שמר בטיחות יועצים"
            width={168}
            height={85}
            decoding="async"
            className="h-[62px] w-auto select-none object-contain"
          />

          {/* Balances the settings button so the logo stays centred. */}
          <span aria-hidden className="h-11 w-11 shrink-0" />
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

        {/* The schedule, which is a separate app kept by the operations
            manager. The same button as the two around it, because from here
            it is the same kind of thing: somewhere you go to work.
            It carried a small arrow to mark that it leaves the app, and that
            is gone at the owner's call — three identical buttons is the look
            he wants, and the people using this know whose app the schedule
            is. The note for screen readers stays, since it costs nothing on
            screen. See lib/sibling-apps for why it is linked and not
            framed. */}
        <a
          href={SCHEDULE_APP_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="home-cta mt-3 flex h-16 w-full items-center justify-center rounded-[28px] text-[21px] font-extrabold text-white transition-[transform,filter] active:scale-[0.99] active:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[var(--home-cta-top)] focus-visible:ring-offset-[hsl(var(--home-bg-top))]"
        >
          <span className="home-cta-row">
            <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/15">
              <CalendarDays className="h-5 w-5" />
            </span>
            <span className="whitespace-nowrap">לוח זמנים</span>
          </span>
          <span className="sr-only">(נפתח בלשונית חדשה)</span>
        </a>

        {/* Hours, where the bottom bar used to carry it.
            The same button as the one above it, down to the gradient, the
            height and the icon chip — this screen has exactly two things you
            start from, and making the second one quieter only made it look
            like it belonged to a different app. */}
        <Link
          to="/hours"
          className="home-cta mt-3 flex h-16 w-full items-center justify-center rounded-[28px] text-[21px] font-extrabold text-white transition-[transform,filter] active:scale-[0.99] active:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[var(--home-cta-top)] focus-visible:ring-offset-[hsl(var(--home-bg-top))]"
        >
          <span className="home-cta-row">
            <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/15">
              <Clock className="h-5 w-5" />
            </span>
            <span className="whitespace-nowrap">שעות נוספות</span>
          </span>
        </Link>

        {/* Projects (SHEMER Bridge, stage 4): only where the build turns the
            module on, and never against the live database (projects/enabled). */}
        {projectsEnabled() && (
          <Link
            to="/projects"
            className="home-cta mt-3 flex h-16 w-full items-center justify-center rounded-[28px] text-[21px] font-extrabold text-white transition-[transform,filter] active:scale-[0.99] active:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[var(--home-cta-top)] focus-visible:ring-offset-[hsl(var(--home-bg-top))]"
          >
            <span className="home-cta-row">
              <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/15">
                <FolderKanban className="h-5 w-5" />
              </span>
              <span className="whitespace-nowrap">פרויקטים</span>
            </span>
          </Link>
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

import { reportDisplayNameOr } from "@/lib/report-name";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useNavigate, useParams } from "react-router-dom";
import { AlertTriangle, ArrowRight, Camera, Check, ChevronDown, ChevronLeft, Download, RotateCcw, Eye, FileDown, Images, Loader2, Lock, Plus, RotateCw, Save, Search, Share2, Trash2, X } from "lucide-react";
import { v4 as uuid } from "uuid";
import { toast } from "sonner";
import { ReportNumberTag } from "@/components/ReportNumberTag";
import { getCachedReportNo, rememberReportNos } from "@/lib/offline-db";

import { AppShell } from "@/components/AppShell";
import { Check as CheckOption, ChoiceGroup, DateInput, Field, FieldLabel, FieldPair, Hint, Section, SectionAction, SectionHeading } from "@/components/ds";
import { GrowingTextarea } from "@/components/GrowingTextarea";
import { LargePhotoBadge, PhotoPicker } from "@/components/PhotoPicker";
import { PhotoEditor } from "@/components/PhotoEditor";
import { GoAssistant } from "@/components/GoAssistant";
import { PdfPageStack } from "@/components/PdfPageStack";
import { PrintableReport } from "@/components/PrintableReport";
import { PrintMount, PrintMountHandle } from "@/components/PrintMount";
import { useKeyboardOpen } from "@/hooks/use-keyboard-open";
import { isIncluded, usesFindingSelection } from "@/lib/finding-selection";
import { EditorStep, closingStepOf, editorSteps, forgetStep, keepStep, keptStep, openingStep, stepNames } from "@/lib/editor-steps";
import { ReferencePhotoPicker } from "@/components/ReferencePhotoPicker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

import { ChecklistItem, ConsultantSettings, DEFAULT_CHECKLIST, DEFAULT_SETTINGS, getSurveyType, ReferencePhotoEntry, SurveyReport } from "@/lib/types";
import { EDU_INSPECTION_TABLE } from "@/lib/edu-inspection-table";
import { safetyClauseDrafts, safetyFencingNote } from "@/lib/general-safety";
import { SafetyClausesEditor } from "@/components/SafetyClausesEditor";
import { ELEMENT_STABILITY_DEFAULT_TERMS, composeElementIntro, resolveElementValidity, resolveStabilityTermList } from "@/lib/element-stability";
import { FORM8_REQUIREMENTS } from "@/lib/form8-data";
import { PLAY_AGE_GROUPS, PLAY_DEFAULT_KIND, PLAY_PARTS, PLAY_SEVERITIES, PLAY_SEVERITY_LABELS, PLAY_SURFACES, playCertificateNumber, playCompliant, playDefectRows, playPartPatch, playParts, toggled } from "@/lib/playground";
import { RONIT_APPROVAL_STATUS_LABELS, RONIT_ELECTRICIAN_TOPIC, RONIT_GAS_TOPIC, RONIT_VENUE, RonitApprovalStatus, RonitElement, addRonitElementPhotos, editRonitElementPhoto, removeRonitElementPhoto, ronitApproval, setRonitElementPhotoNote, ronitText, ronitTopicPatch, ronitValidity } from "@/lib/ronit-farm";
import { form8HasSeats, withForm8Attendance, withForm8HasSeats, withForm8Requirement } from "@/lib/form8-derived";
import { accessibilityScopeOf, accessibilityScopeLabel, scopeChecks, scopeFromChecks } from "@/lib/accessibility-scope";
import { STANDARDS_DATA } from "@/lib/standards-data";
import { eduFindingLabel } from "@/lib/edu-findings";
import { reportIdentitySync } from "@/lib/report-identity";
import { settingsAccountFor } from "@/lib/report-author-settings";
import { EduSigner, loadEduSigner, signedByOwner, withEduSigner } from "@/lib/edu-signer";
import { getReport, loadCompanySafetyClauses, loadUserSettings, loadUserSettingsResult, saveCompanySafetyClauses, saveReferencePhotos, saveReport } from "@/lib/storage";
import { isDirty } from "@/lib/offline-db";
import { subscribeSyncStatus } from "@/lib/sync-engine";
import { peekDraft, releaseDraft, reportContentDiffers } from "@/lib/draft-reports";
import { FinalPdfRefused, finalPdfBlocker, produceFinalPdf } from "@/lib/final-pdf";
import { isIdentityKey, isRestrictedRole } from "@/lib/report-rules";
import { supabase } from "@/lib/supabase";
import { importWithReload } from "@/lib/dynamic-import";
import { useAuth } from "@/contexts/AuthContext";
import { buildPdfFileName, canShareFiles, isMobileDevice, sanitizeFileNamePart } from "@/lib/pdf";
import { cropImageDataUrl, fileToCompressedDataUrl, formatCurrency, rotateImageDataUrl } from "@/lib/image";
import { appendItemPhotosPatch, itemPhotoLarge, itemPhotoLargePatch, itemPhotoNotePatch, itemPhotoNotes, itemPhotos, removeItemPhotoPatch, replaceItemPhotoPatch } from "@/lib/item-photos";
import { allowPinchZoom } from "@/lib/pinch-zoom";
import { surveyColor } from "@/lib/survey-colors";
import { AutoTextarea } from "@/components/AutoTextarea";
import { BUS_STOP_STATUS, BUS_STOP_TYPES, BusStopPatch, addBusStop, addBusStopRow, busStopExtraItem, busStops, isBusStopTemplateRow, removeBusStop, updateBusStop } from "@/lib/bus-stop";
import { SAFETY_CONTROLLER_SIGNATORIES, SAFETY_CONTROLLER_STATUS, safetyControllerExtraItem, safetyControllerExtras, safetyControllerGroups, safetyControllerStatus } from "@/lib/safety-controller";
import { PhotoStrip } from "@/components/PhotoStrip";
import { canEditClauses, startingSafetyClauses, withoutLockedClauses } from "@/lib/clause-lock";
import { RISK_APPROVALS_DEFAULT, RISK_SURVEY_DEFAULT_FENCING_NOTE, riskApprovals, riskDisclaimerDrafts } from "@/lib/risk-survey";
import { cn } from "@/lib/utils";
import { SignaturePad } from "@/components/SignaturePad";


// A phone that can hand a file to the OS share sheet gets the send step;
// probed once, since the answer cannot change mid-session.
const CAN_SHARE_FILES = canShareFiles();

/** Lower-cased, with Hebrew quote marks and hyphens folded, so "מתו״ס",
 *  "מתו"ס" and "מתוס" — or "ת״י 1918" and "תי 1918" — all find each other. */
function normalizeForSearch(text: string): string {
  return text
    .toLowerCase()
    .replace(/["'״׳`׳״]/g, "")
    .replace(/[-–—_]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function searchTerms(query: string): string[] {
  return normalizeForSearch(query).split(" ").filter(Boolean);
}

/** Every word of the query has to appear somewhere in the finding. */
function findingMatches(item: ChecklistItem, terms: string[]): boolean {
  if (terms.length === 0) return true;
  const haystack = normalizeForSearch(
    [item.title, item.notes, item.fieldNotes, item.suggestedCorrection, item.clause, item.standardPart, item.referenceLabel]
      .filter(Boolean)
      .join(" "),
  );
  return terms.every((t) => haystack.includes(t));
}

/** The standing clauses, folded: how many there are, and the way in. */
function ClausesFold({ count, onOpen }: { count: number; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-expanded={false}
      className="flex min-h-[44px] w-full items-center gap-2 rounded-md border border-border px-3 text-start text-sm transition-colors hover:bg-muted/40"
    >
      <span className="min-w-0 flex-1 text-muted-foreground">{count} סעיפים קבועים, מודפסים בדוח</span>
      <span className="shrink-0 font-semibold text-primary">הצג</span>
      <ChevronDown className="h-4 w-4 shrink-0 text-primary" aria-hidden />
    </button>
  );
}

/**
 * How tall a pinned bar stands, kept in a variable on the page for whatever
 * has to stand clear of it: the steps under the toolbar, a notice, a field
 * the browser brings into view (index.css reads them). Measured, not
 * assumed — a phone set to larger text makes the title taller than any
 * figure written down here would know.
 */
function usePinnedHeight(name: string) {
  const watch = useRef<ResizeObserver | null>(null);
  return useCallback((el: HTMLElement | null) => {
    watch.current?.disconnect();
    watch.current = null;
    const root = document.documentElement;
    if (!el) { root.style.removeProperty(name); return; }
    const set = () => root.style.setProperty(name, `${el.getBoundingClientRect().height}px`);
    set();
    if (typeof ResizeObserver !== "undefined") {
      watch.current = new ResizeObserver(set);
      watch.current.observe(el, { box: "border-box" });
    }
  }, [name]);
}

/**
 * How long the writing must pause before it is saved to the device. Short,
 * because the save is local and what is not yet saved is what a phone that
 * closes the app would lose.
 */
const AUTOSAVE_MS = 1500;

export default function ReportEditor() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user, role } = useAuth();
  // The notes and disclaimers are the owner's to write: see lib/clause-lock.
  const mayEditClauses = canEditClauses(role);
  // The restrictions that slow the work down - the identity lock, refusing
  // an incomplete PDF, the draft mark on the preview - are for Workers only.
  const restricted = isRestrictedRole(role);
  // Small print can be pinched larger here, and only here: see lib/pinch-zoom.
  useEffect(() => allowPinchZoom(), []);
  // The editor has surfaces of its own — page, section, box to type in, each
  // a clear step from the next (index.css, "The report editor's surfaces").
  // The page's background is one of them, so the page itself is marked.
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("editor-surface");
    return () => root.classList.remove("editor-surface");
  }, []);
  const toolbarRef = usePinnedHeight("--editor-toolbar-h");
  const stepsBarRef = usePinnedHeight("--editor-steps-h");
  // The bar at the foot of the screen steps aside while the keyboard is up.
  const keyboardOpen = useKeyboardOpen();
  // The new design (preview users only): a pinned toolbar, and number
  // fields that select their value on focus.
  const selectOnFocus = (e: React.FocusEvent<HTMLInputElement>) => e.currentTarget.select();
  const [report, setReport] = useState<SurveyReport | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [generating, setGenerating] = useState(false);
  const producing = useRef(false);
  const [zipping, setZipping] = useState(false);
  const [settings, setSettings] = useState<ConsultantSettings>({ ...DEFAULT_SETTINGS });
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [signatureOpen, setSignatureOpen] = useState(false);
  /** בקר בטיחות: whose signature is being drawn — a role, or "" for the inspector. */
  const [scSigning, setScSigning] = useState<string | null>(null);
  const [refPickerItemId, setRefPickerItemId] = useState<string | null>(null);
  const [croppedCoverPhoto, setCroppedCoverPhoto] = useState<string | null>(null);
  const [customApprovalInput, setCustomApprovalInput] = useState("");
  const [addingPhotos, setAddingPhotos] = useState(false);
  // The finding photo open in the editor, if any.
  const [photoEdit, setPhotoEdit] = useState<{ itemId: string; index: number } | null>(null);
  // חוות רונית: the photograph of an inspected element open in the editor.
  const [ronitPhotoEdit, setRonitPhotoEdit] = useState<{ elementId: string; index: number; list?: "playFacilities" | "playDefects" } | null>(null);
  // Search over the findings of an accessibility survey, which runs to dozens
  // of them. It only hides cards on screen; the report itself is untouched.
  const [findingQuery, setFindingQuery] = useState("");
  /** The report's standing clauses — the same paragraphs on every report —
   *  stay folded to one line until someone wants to read or change them. */
  const [clausesOpen, setClausesOpen] = useState(false);
  /**
   * The findings standing open. A finding is a row until it is tapped: open,
   * each one fills most of a phone screen, and a report of thirty was thirty
   * screens to scroll through to find one. Held here and not in the report —
   * it is how this screen is being looked at, not something the report says.
   */
  const [openItems, setOpenItems] = useState<ReadonlySet<string>>(() => new Set());
  /**
   * The finding whose solution is being written. A finding not switched on
   * shows its solution box only when there is a solution in it, and the box
   * must not be taken away the moment the consultant deletes the template's
   * wording to write their own.
   */
  const [solutionEdited, setSolutionEdited] = useState<string | null>(null);
  /**
   * The editor shows one step at a time — the details, the findings, the
   * closing part — and not one long page of boxes that all look alike. The
   * step chosen is held with the report it was chosen on, so opening another
   * report starts from that report's own first step.
   */
  const [stepPick, setStepPick] = useState<{ id: string; step: EditorStep } | null>(null);
  const stepDefault = useRef<{ id: string; step: EditorStep } | null>(null);
  // The step on screen is remembered while this page lives, so that a page
  // loaded again mid-work (back from the camera on a phone short of memory)
  // comes back on it. Leaving the editor forgets it — see lib/editor-steps.
  const stepShown = useRef<{ id: string; step: EditorStep } | null>(null);
  const stepKept = useRef("");
  useEffect(() => {
    const now = stepShown.current;
    if (!now || stepKept.current === `${now.id}/${now.step}`) return;
    stepKept.current = `${now.id}/${now.step}`;
    keepStep(now.id, now.step);
  });
  useEffect(() => () => forgetStep(), []);
  // Each step keeps its place: back from a look at the details, the findings
  // are where they were left. `scrollNext` is where the screen goes once the
  // step just chosen is on it.
  const stepScroll = useRef<{ id: string; at: Partial<Record<EditorStep, number>> }>({ id: "", at: {} });
  const scrollNext = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (scrollNext.current === null) return;
    window.scrollTo({ top: scrollNext.current });
    scrollNext.current = null;
  }, [stepPick]);
  const setItemOpen = (id: string, open: boolean) =>
    setOpenItems((prev) => {
      if (prev.has(id) === open) return prev;
      const next = new Set(prev);
      if (open) next.add(id); else next.delete(id);
      return next;
    });
  // The PDF the consultant last produced, kept so it can be sent without
  // rendering it again. Cleared on any edit — once the report changes, the
  // file on hand is not the report any more.
  const [madePdf, setMadePdf] = useState<File | null>(null);
  // The generated pages, shown in the app's own viewer. Reading the report in
  // the phone's PDF viewer instead is what put "blob:https://…" in WhatsApp:
  // the share reached for there is the viewer's, and it shares the page.
  const [pdfPages, setPdfPages] = useState<string[] | null>(null);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [sharing, setSharing] = useState(false);
  /** The report's number, with the report it belongs to. The server's to say; kept out of the report itself. */
  const [numbered, setNumbered] = useState<{ id: string; no: string } | null>(null);
  const reportNo = numbered && numbered.id === id ? numbered.no : null;
  // Which of חלק ד's reference tables (rows 4/5) is open full-screen, if any.
  const [tableZoom, setTableZoom] = useState<{ src: string; label: string } | null>(null);
  // idle=nothing to save · pending=edited, waiting for the debounce (NOT
  // yet safe to exit) · saving=in flight · saved=persisted, safe to exit · error=failed
  const [saveStatus, setSaveStatus] = useState<"idle" | "pending" | "saving" | "saved" | "error">("idle");
  // Whether the report is saved locally but still waiting to reach Supabase
  // (e.g. offline, or the background sync hasn't run yet).
  const [pendingSync, setPendingSync] = useState(false);
  const printRef = useRef<HTMLDivElement>(null);
  const printMount = useRef<PrintMountHandle>(null);
  const reportRef = useRef<SurveyReport | null>(null);
  const autoSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Nothing is saved until somebody really changes something: the report as
  // it was opened (with whatever the app filled in by itself) is the
  // baseline, and the first edit that makes it differ starts the saving.
  // A new report that is never changed is never created - see
  // lib/draft-reports.
  const baselineRef = useRef<SurveyReport | null>(null);
  const changedRef = useRef(false);
  const touchedRef = useRef(false);
  const isNewDraft = useRef(false);
  // Set once the report has produced a final PDF: from then on its name,
  // site and client are fixed for a Worker (the server enforces it too).
  const [identityLocked, setIdentityLocked] = useState(false);
  const identityLock = restricted && identityLocked;
  // Bus stop reports: the added stops whose address is fixed (Workers) -
  // those in the latest final PDF. Stops added since can still be filled in.
  const [lockedStops, setLockedStops] = useState<string[]>([]);
  const isFirstLoad = useRef(true);

  // Accounts whose settings did not arrive at all: the server did not answer
  // and this device keeps no copy. A report is not produced from those — see
  // handleGenerate.
  const settingsMissing = useRef<Record<string, boolean>>({});
  useEffect(() => {
    if (!user) return;
    loadUserSettingsResult(user.id).then(({ settings: s, source }) => {
      settingsMissing.current[user.id] = source === "none";
      setSettings(s); setSettingsLoaded(true);
    });
  }, [user]);

  // The report is printed with its author's הגדרות, not with those of
  // whoever has it open: the owner producing an employee's report must not
  // put his own name and stamp on it. Only the owner can read another
  // account's settings, so for anyone else this is their own, as before —
  // see lib/report-author-settings.
  const reportOwnerId = report?.ownerId;
  const settingsAccount = report && user ? settingsAccountFor({ ownerId: reportOwnerId }, user.id, role) : null;
  const foreignAccount = settingsAccount && settingsAccount !== user?.id ? settingsAccount : null;
  const [foreignSettings, setForeignSettings] = useState<{ id: string; settings: ConsultantSettings } | null>(null);
  useEffect(() => {
    if (!foreignAccount) return;
    let stale = false;
    loadUserSettingsResult(foreignAccount).then(({ settings: s, source }) => {
      if (stale) return;
      settingsMissing.current[foreignAccount] = source === "none";
      setForeignSettings({ id: foreignAccount, settings: s });
    });
    return () => { stale = true; };
  }, [foreignAccount]);
  const foreignReady = !!foreignAccount && foreignSettings?.id === foreignAccount;
  /** The author's settings: what the report prints with and takes its
   *  signer's details from. `settings` stays the viewer's own — the photo
   *  library, and the name under a signature drawn now. Until another
   *  account's have arrived this is the bare defaults, never the viewer's. */
  const reportSettings = useMemo(
    () => (!foreignAccount ? settings : foreignReady ? foreignSettings!.settings : { ...DEFAULT_SETTINGS }),
    [foreignAccount, foreignReady, foreignSettings, settings],
  );
  const reportSettingsReady = foreignAccount ? foreignReady : settingsLoaded;

  // A מוס"ח report prints the owner's name, details and stamp, whoever wrote
  // it — see lib/edu-signer.
  const ownerSigns = !!report && signedByOwner(report);
  const [eduSigner, setEduSigner] = useState<EduSigner | null>(null);
  useEffect(() => {
    if (!ownerSigns || !user) return;
    let stale = false;
    loadEduSigner().then((s) => { if (!stale) setEduSigner(s); });
    return () => { stale = true; };
  }, [ownerSigns, user]);
  const printSettings = useMemo(
    () => (report ? withEduSigner(report, reportSettings, eduSigner) : reportSettings),
    [report, reportSettings, eduSigner],
  );

  // A report carries its own copy of who signed it (טופס 8, מבדק רווחה,
  // תחנות אוטובוס, יציבות אלמנטים), so that it never depends on who has it
  // open. The copy is refreshed here from its author's הגדרות — see
  // lib/report-identity. Without this the details would be frozen at the
  // moment the report was created, with nowhere to correct them now that the
  // editor no longer asks for them.
  //
  // It waits for the settings to have really arrived: run against the blank
  // defaults it finds nothing to change, and used to count that as done.
  const syncedIdentity = useRef<string | null>(null);
  useEffect(() => {
    if (!report || !user || !settingsAccount || !reportSettingsReady) return;
    const key = `${report.id}:${settingsAccount}`;
    if (syncedIdentity.current === key) return;
    const patch = reportIdentitySync(report, reportSettings, user.id, settingsAccount);
    syncedIdentity.current = key;
    if (patch) {
      const next = { ...report, ...patch };
      // Filled in by the app, not by a person: not a change worth saving.
      if (!changedRef.current) baselineRef.current = next;
      setReport(next);
    }
  }, [report, reportSettings, reportSettingsReady, settingsAccount, user]);

  // Keep reportRef in sync so handleGenerate always saves the latest state
  useEffect(() => { reportRef.current = report; }, [report]);

  // Track whether this report still has unsynced local changes, so the
  // header can distinguish "saved on this device" from "saved to the cloud".
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    const refresh = () => {
      isDirty(id).then((dirty) => { if (!cancelled) setPendingSync(dirty); });
    };
    refresh();
    const unsubscribe = subscribeSyncStatus(refresh);
    return () => { cancelled = true; unsubscribe(); };
  }, [id]);

  // Pre-crop cover photo so the off-screen PDF element always has the correct size
  useEffect(() => {
    const src = report?.coverPhoto;
    if (!src) { setCroppedCoverPhoto(null); return; }
    cropImageDataUrl(src, 698, 400).then(setCroppedCoverPhoto);
  }, [report?.coverPhoto]);

  useEffect(() => {
    if (!id) return;
    const draft = peekDraft(id);
    isNewDraft.current = !!draft;
    changedRef.current = false;
    touchedRef.current = false;
    setIdentityLocked(false);
    setLockedStops([]);
    if (!draft) {
      // Its number: from this device at once, then from the server.
      const setNo = (no?: string | null) => { if (no) setNumbered({ id, no }); };
      getCachedReportNo(id).then(setNo, () => {});
      supabase.from("reports").select("report_no").eq("id", id).maybeSingle()
        .then(({ data }) => setNo((data as { report_no?: string | null } | null)?.report_no), () => {});
      type LockRow = { identity_locked_at?: string | null; locked_identity?: { busStops?: Record<string, string> } | null };
      const applyLock = (row: LockRow | null) => {
        setIdentityLocked(!!row?.identity_locked_at);
        const stops = row?.locked_identity?.busStops;
        if (stops) setLockedStops(Object.keys(stops));
        // Locked before the server recorded which stops: all stops with an
        // address are fixed, as the server treats them.
        else if (row?.identity_locked_at) {
          getReport(id).then((r) => setLockedStops((r?.busStopsMore ?? []).filter((s) => s.address?.trim()).map((s) => s.id)),
                             () => {});
        }
      };
      supabase.from("reports").select("identity_locked_at, locked_identity").eq("id", id).maybeSingle()
        .then(({ data, error }) => {
          if (!error) return applyLock(data as LockRow | null);
          // A database without locked_identity yet: the lock itself still applies.
          return supabase.from("reports").select("identity_locked_at").eq("id", id).maybeSingle()
            .then(({ data: d }) => applyLock(d as LockRow | null));
        }, () => { /* offline: the server still enforces it */ });
    }
    (draft ? Promise.resolve(draft) : getReport(id)).then((r) => {
      if (!r) {
        toast.error("דוח לא נמצא");
        navigate("/");
        return;
      }
      // education_safety reports must not carry accessibility items — strip
      // anything with a standards-library signature (id / standard part / clause /
      // suggested correction) AND un-customized accessibility default-checklist
      // items (their titles come from DEFAULT_CHECKLIST and carry no field data).
      // If nothing survives, leave a single empty finding for the editor to name.
      if (r.surveyType === "education_safety") {
        // Accessibility-flavored titles: the default checklist AND every
        // requirement title from the accessibility standards library — these
        // are what old education reports were pre-filled with.
        const ACCESSIBILITY_TITLES = new Set<string>([
          ...DEFAULT_CHECKLIST.map((i) => i.title),
          ...STANDARDS_DATA.map((s) => s.requirementTitle),
        ]);
        const isAccessibilityJunk = (it: ChecklistItem) => {
          // A finding is removed only when it is one of the pre-filled
          // accessibility titles AND the surveyor put nothing in it.
          //
          // It used to be enough for a finding to carry a standards-library
          // signature — a requirement id, a part, a clause, a proposed
          // correction. That is exactly what a finding added from the
          // standards library carries, and what the proposed-solution field
          // writes, so a real finding was deleted, with its photographs, the
          // next time the report was opened, and the deletion was saved to
          // the server. Whether a finding is junk is decided by whether
          // anybody worked on it, never by which fields it has.
          const untouched = !it.fieldNotes && itemPhotos(it).length === 0 && !(it.notes && it.notes.trim());
          return ACCESSIBILITY_TITLES.has(it.title) && untouched;
        };
        let cleanItems = r.items.filter((it) => !isAccessibilityJunk(it));
        if (cleanItems.length === 0) {
          cleanItems = [{ id: uuid(), title: "", status: "non_compliant", notes: "", estimatedCost: 0 }];
        }
        if (cleanItems.length !== r.items.length) {
          const cleaned = { ...r, items: cleanItems, updatedAt: Date.now() };
          baselineRef.current = cleaned;
          setReport(cleaned);
          saveReport(cleaned).catch((err) => {
            console.error("[edu-cleanup] failed to persist cleaned report", err);
            toast.error("שגיאה בשמירת ניקוי הדוח");
          });
          isFirstLoad.current = true;
          return;
        }
      }
      baselineRef.current = r;
      setReport(r);
      isFirstLoad.current = true;
    });
  }, [id, navigate]);

  // What counts as somebody working on the report: typing, choosing,
  // tapping, pasting or dropping a file. Changes made before any of that are
  // the app's own (defaults, prefilled details) and are not saved for that.
  useEffect(() => {
    const touched = () => { touchedRef.current = true; };
    const events = ["input", "change", "click", "keydown", "paste", "drop"] as const;
    events.forEach((e) => document.addEventListener(e, touched, true));
    return () => events.forEach((e) => document.removeEventListener(e, touched, true));
  }, []);

  /** True once the report holds a change a person made, and so must be saved. */
  const hasRealChange = (current: SurveyReport): boolean => {
    if (changedRef.current) return true;
    const base = baselineRef.current;
    if (!touchedRef.current || !base) {
      baselineRef.current = current;
      return false;
    }
    if (!reportContentDiffers(current, base)) return false;
    changedRef.current = true;
    if (isNewDraft.current && id) releaseDraft(id);
    return true;
  };

  // A new report left untouched is dropped from memory when the editor closes.
  useEffect(() => () => { if (id && !changedRef.current) releaseDraft(id); }, [id]);

  // Auto-save: a short pause in the writing, and what was written is on the
  // device. Surfaces its own status (idle/saving/saved/error) so the user has
  // a visible signal of whether it's safe to exit — previously this failed
  // completely silently.
  //
  // The save is to the device, and that is quick. The copy for the server —
  // the whole report, photographs and all — goes when the writing pauses for
  // longer (upload: "soon"), not after every few words.
  //
  // `autoSaveTimer` holds a timer only while a save is still owed. It used to
  // keep the id of a timer that had already fired, so leaving the editor
  // always saved and uploaded the report once more, changed or not.
  useEffect(() => {
    if (!report) return;
    if (isFirstLoad.current) {
      isFirstLoad.current = false;
      return;
    }
    if (!hasRealChange(report)) return;
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
    setSaveStatus("pending");
    autoSaveTimer.current = setTimeout(async () => {
      autoSaveTimer.current = null;
      setSaveStatus("saving");
      try {
        await saveReport(reportRef.current ?? report, { upload: "soon" });
        setSaveStatus("saved");
      } catch (err) {
        console.error("[autosave]", err);
        setSaveStatus("error");
        toast.error("שגיאה בשמירה אוטומטית — אין חיבור לאינטרנט?");
      }
    }, AUTOSAVE_MS);
    return () => { if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current); };
  }, [report]);

  // True-unmount safety net: if the user exits (native back gesture, closing
  // the tab, etc.) before the debounce above fires, flush the latest state
  // immediately instead of silently dropping it. Empty deps ⇒ this cleanup
  // runs only when the component actually unmounts, not on every edit.
  useEffect(() => {
    return () => {
      if (autoSaveTimer.current) {
        clearTimeout(autoSaveTimer.current);
        autoSaveTimer.current = null;
        const latest = reportRef.current;
        if (latest) {
          saveReport(latest).catch((err) => {
            console.error("[unmount-flush] failed to save pending changes", err);
            toast.error("שגיאה בשמירת השינויים האחרונים — בדוק חיבור לאינטרנט");
          });
        }
      }
    };
  }, []);

  // The app being put away: a phone may close it without another word, so
  // whatever is still waiting for the debounce is saved now. Switching to the
  // camera, to WhatsApp or to a call in the middle of a sentence used to be a
  // way to lose that sentence.
  useEffect(() => {
    const saveNow = () => {
      if (!autoSaveTimer.current) return;
      clearTimeout(autoSaveTimer.current);
      autoSaveTimer.current = null;
      const latest = reportRef.current;
      if (!latest) return;
      saveReport(latest)
        .then(() => setSaveStatus("saved"))
        .catch((err) => {
          console.error("[hidden-flush] failed to save pending changes", err);
          setSaveStatus("error");
        });
    };
    const onVisibility = () => { if (document.visibilityState === "hidden") saveNow(); };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", saveNow);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", saveNow);
    };
  }, []);

  if (!report) {
    return (
      <AppShell>
        <div className="grid h-screen place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </div>
      </AppShell>
    );
  }

  /**
   * Every change to the report. A PDF already generated was rendered from the
   * report as it was, so it is dropped here rather than in each of the eight
   * places that change something — one of which used to forget, leaving the
   * send button holding a report that no longer matched the screen.
   */
  const editReport: typeof setReport = (...args) => {
    setMadePdf(null);
    setPdfPages(null);
    setViewerOpen(false);
    setReport(...args);
  };

  const update = (rawPatch: Partial<SurveyReport>) => {
    let patch = withoutLockedClauses(rawPatch, role);
    if (identityLock) {
      // Name, site and client are fixed once a final PDF exists (Workers).
      const allowed = Object.fromEntries(Object.entries(patch).filter(([k]) => !isIdentityKey(k)));
      if (Object.keys(allowed).length !== Object.keys(patch).length) {
        toast.info("שם הדוח, הכתובת ושם הלקוח נעולים לאחר הפקת PDF סופי");
      }
      if (Object.keys(allowed).length === 0) return;
      patch = allowed as Partial<SurveyReport>;
    }
    editReport((r) => (r ? { ...r, ...patch } : r));
  };

  /** An education finding not yet ticked is ticked by whatever is written into it. */
  const filledIn = (r: SurveyReport, it: ChecklistItem): ChecklistItem =>
    r.surveyType === "education_safety" && it.included === false ? { ...it, included: true } : it;

  const updateItem = (itemId: string, patch: Partial<ChecklistItem>) => {
    editReport((r) => {
      if (!r) return r;
      const items = r.items.map((it) => {
        if (it.id !== itemId) return it;
        const updated = { ...it, ...patch };
        // An education finding filled in is a finding in the report: writing
        // in it ticks its box (owner, 18.12.2026). Only the box takes it out.
        return "included" in patch ? updated : filledIn(r, updated);
      });
      return { ...r, items };
    });
  };

  const addItem = () => {
    // A finding just added is the one being written, so it starts open.
    const id = uuid();
    setItemOpen(id, true);
    editReport((r) =>
      r
        ? {
            ...r,
            items: [
              ...r.items,
              r.surveyType === "bus_stop_accessibility" ? busStopExtraItem() : {
                    id, title: r.surveyType === "element_stability" || r.surveyType === "risk_survey" ? "" : "ממצא חדש", status: r.surveyType === "element_stability" ? "compliant" as const : "non_compliant" as const, notes: "", estimatedCost: 0,
                    // A finding added by hand to an accessibility survey is one
                    // the consultant wants in the report, so it starts switched on.
                    ...(usesFindingSelection(r.surveyType) && { included: true }),
                  },
            ],
          }
        : r,
    );
  };

  /**
   * Adds photos to the ones an element already carries. It reads the list off
   * the item inside the update rather than from the render that drew the
   * button, so photos taken one after another each land on top of the last.
   */
  const addItemPhotos = (itemId: string, urls: string[], large?: boolean[]) =>
    editReport((r) => {
      if (!r) return r;
      const items = r.items.map((it) =>
        it.id === itemId ? filledIn(r, { ...it, ...appendItemPhotosPatch(it, urls, large) }) : it,
      );
      return { ...r, items };
    });

  /**
   * An edited photo back in its place — same place, so its note stays with
   * it — and whether it prints enlarged.
   */
  const saveEditedPhoto = (itemId: string, index: number, url: string, large: boolean) =>
    editReport((r) => (r ? {
      ...r,
      items: r.items.map((it) => {
        if (it.id !== itemId) return it;
        const next = { ...it, ...replaceItemPhotoPatch(it, index, url) };
        return { ...next, ...itemPhotoLargePatch(next, index, large) };
      }),
    } : r));

  /** Takes one photo off an element, with the note written under it. */
  const removeItemPhoto = (itemId: string, index: number) =>
    editReport((r) => (r ? { ...r, items: r.items.map((it) => (it.id === itemId ? { ...it, ...removeItemPhotoPatch(it, index) } : it)) } : r));

  /** Sets the note under one photo of an element. */
  const setItemPhotoNote = (itemId: string, index: number, note: string) =>
    editReport((r) => (r ? { ...r, items: r.items.map((it) => (it.id === itemId ? { ...it, ...itemPhotoNotePatch(it, index, note) } : it)) } : r));

  const removeItem = (itemId: string) =>
    editReport((r) => (r ? { ...r, items: r.items.filter((it) => it.id !== itemId) } : r));

  const duplicateItem = (itemId: string) =>
    editReport((r) => {
      if (!r) return r;
      const idx = r.items.findIndex((it) => it.id === itemId);
      if (idx === -1) return r;
      const copy = { ...r.items[idx], id: uuid() };
      const items = [...r.items.slice(0, idx + 1), copy, ...r.items.slice(idx + 1)];
      return { ...r, items };
    });

  const moveItem = (itemId: string, dir: -1 | 1) =>
    editReport((r) => {
      if (!r) return r;
      const idx = r.items.findIndex((it) => it.id === itemId);
      if (idx === -1) return r;
      // A row moves past the next row of its own group: in a bus-stop
      // survey, within its own stop. Every other report has one group.
      let to = idx + dir;
      while (to >= 0 && to < r.items.length && r.items[to].busStopId !== r.items[idx].busStopId) to += dir;
      if (to < 0 || to >= r.items.length) return r;
      const items = [...r.items];
      [items[idx], items[to]] = [items[to], items[idx]];
      return { ...r, items };
    });

  // Risk survey: turn a bulk file selection into one new finding per photo,
  // each with an empty description ready to be filled in.
  const addItemsFromFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setAddingPhotos(true);
    try {
      const dataUrls = await Promise.all(
        Array.from(files).map((f) => fileToCompressedDataUrl(f)),
      );
      editReport((r) =>
        r
          ? {
              ...r,
              items: [
                ...r.items,
                ...dataUrls.map((photo) => ({
                  id: uuid(), title: "", status: "non_compliant" as const, notes: "", estimatedCost: 0, photo,
                })),
              ],
            }
          : r,
      );
    } catch (err) {
      console.error("[risk-survey] failed to add photos", err);
      toast.error("שגיאה בהוספת תמונות");
    } finally {
      setAddingPhotos(false);
    }
  };

  /** A save is being made on purpose, of everything: none is owed any more. */
  const dropPendingAutosave = () => {
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
    autoSaveTimer.current = null;
  };

  const handleSave = async () => {
    const latest = reportRef.current;
    if (!latest) return;
    if (!hasRealChange(latest)) {
      toast.info(isNewDraft.current ? "אין עדיין מה לשמור — הדוח יישמר עם השינוי הראשון" : "אין שינויים לשמירה");
      return;
    }
    dropPendingAutosave();
    setSaveStatus("saving");
    try {
      await saveReport(latest);
      setSaveStatus("saved");
      toast.success("נשמר");
    } catch {
      setSaveStatus("error");
      toast.error("שגיאה בשמירה");
    }
  };

  const handleExit = async () => {
    // Cancel the pending debounce — we're saving explicitly right now instead.
    dropPendingAutosave();
    const latest = reportRef.current;
    try {
      // Only a report somebody changed is saved; opening one and leaving
      // must leave no trace.
      if (latest && hasRealChange(latest)) await saveReport(latest);
    } catch (err) {
      console.error("[exit-save]", err);
      toast.error("שגיאה בשמירה — בדוק חיבור לאינטרנט. השינויים האחרונים עלולים לא להישמר.");
    } finally {
      navigate("/");
    }
  };

  const handleGenerate = async () => {
    const latest = reportRef.current;
    // A second tap before the button is redrawn as busy is not a second PDF.
    if (!latest || producing.current) return;
    if (latest.surveyType === "risk_survey") {
      const missing = latest.items.findIndex((it) => !it.fieldNotes?.trim());
      if (missing !== -1) {
        toast.error(`לתמונה ${missing + 1} חסר תיאור — מומלץ להשלים, אך ניתן להפיק את ה-PDF גם כך`);
      }
    }
    const blocker = finalPdfBlocker(latest, restricted);
    if (blocker) {
      toast.error(blocker.message, { duration: 9000 });
      return;
    }
    producing.current = true;
    setGenerating(true);
    try {
      // The name and the stamp come from הגדרות. If those have not arrived —
      // still on their way, or the server did not answer and nothing is kept
      // on this device — ask once more, patiently, and do not produce a
      // report without them: it would go out unsigned and with no inspector's
      // name, and nothing on screen would say so (owner, 14.12.2026).
      if (user && settingsAccount && (!reportSettingsReady || settingsMissing.current[settingsAccount])) {
        const { settings: fresh, source } = await loadUserSettingsResult(settingsAccount, 20_000);
        if (source === "none") {
          toast.error("ההגדרות (שם הבודק והחותמת) לא נטענו — בדוק חיבור לאינטרנט ונסה שוב. הדוח לא הופק.");
          return;
        }
        settingsMissing.current[settingsAccount] = false;
        flushSync(() => {
          if (settingsAccount === user.id) { setSettings(fresh); setSettingsLoaded(true); }
          else setForeignSettings({ id: settingsAccount, settings: fresh });
        });
      }
      // A מוס"ח report does not go out in anyone's name but the owner's.
      if (signedByOwner(latest) && !eduSigner) {
        const signer = await loadEduSigner(20_000);
        if (!signer) {
          toast.error("פרטי החותם של מוס\"ח (יוסי) לא נטענו — בדוק חיבור לאינטרנט ונסה שוב. הדוח לא הופק.");
          return;
        }
        flushSync(() => setEduSigner(signer));
      }
      // Load the heavy PDF engine on demand (kept out of the initial bundle).
      dropPendingAutosave();
      const { generateReportPdf } = await importWithReload(() => import("@/lib/pdf-generate"));
      // The printed copy follows the editor at a distance (see PrintMount):
      // bring it up to this moment before a PDF is made from it.
      printMount.current?.flush();
      // Two rAF ticks let React commit any pending renders to the print portal DOM
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
      // Every final PDF takes the one road (lib/final-pdf): the report is
      // saved and sent while the pages are drawn, the server keeps and marks
      // the file, and only the file it returns is shown, shared or
      // downloaded. A report that produced a PDF is a saved report.
      changedRef.current = true;
      if (isNewDraft.current && id) releaseDraft(id);
      dropPendingAutosave();
      const { file, pages, reportNo: printedNo } = await produceFinalPdf({
        report: latest,
        reportNo,
        restricted,
        // On a phone the app shows the pages itself and shares the file from
        // its own button, so the browser is not handed the file at all.
        download: !CAN_SHARE_FILES,
        draw: (no) => generateReportPdf(printRef.current, buildPdfFileName(latest, no), { download: false, reportNo: no }),
      });
      if (printedNo) {
        setNumbered({ id: latest.id, no: printedNo });
        rememberReportNos([[latest.id, printedNo]]).catch(() => {});
      }
      setIdentityLocked(true);
      setLockedStops((latest.busStopsMore ?? []).filter((s) => s.address?.trim()).map((s) => s.id));
      setSaveStatus("saved");
      setMadePdf(file);
      if (CAN_SHARE_FILES) {
        setPdfPages(pages);
        setViewerOpen(true);
      } else {
        toast.success("ה-PDF הופק");
      }
    } catch (err) {
      console.error("[PDF]", err);
      if (err instanceof FinalPdfRefused) toast.error(err.message, { duration: 9000 });
      else toast.error("שגיאה ביצירת ה-PDF");
    } finally {
      producing.current = false;
      setGenerating(false);
    }
  };

  // Sending is its own step, started by its own tap: the consultant opens the
  // report, reads it, and only then sends. navigator.share also needs a fresh
  // gesture, which this gives it.
  const handleShare = async () => {
    if (!madePdf) return;
    setSharing(true);
    try {
      await navigator.share({ files: [madePdf] });
    } catch (err) {
      if ((err as DOMException)?.name !== "AbortError") {
        console.error("[PDF] share", err);
        toast.error("שגיאה בשיתוף הקובץ");
      }
    } finally {
      setSharing(false);
    }
  };

  const handleDownloadPhotos = async () => {
    if (!report) return;

    type Entry = { name: string; dataUrl: string };
    const entries: Entry[] = [];

    report.items.forEach((item, idx) => {
      const num = String(idx + 1).padStart(2, "0");
      const photos: string[] = [...itemPhotos(item)];
      if (item.referencePhotos?.length) photos.push(...item.referencePhotos);
      else if (item.referencePhoto) photos.push(item.referencePhoto);

      if (photos.length === 0) return;
      if (photos.length === 1) {
        entries.push({ name: `finding-${num}.jpg`, dataUrl: photos[0] });
      } else {
        photos.forEach((p, i) =>
          entries.push({ name: `finding-${num}-${i + 1}.jpg`, dataUrl: p }),
        );
      }
    });

    if (entries.length === 0) {
      toast.info("אין תמונות לשמירה");
      return;
    }

    setZipping(true);
    try {
      const JSZip = (await importWithReload(() => import("jszip"))).default;
      const zip = new JSZip();
      entries.forEach(({ name, dataUrl }) => {
        const base64 = dataUrl.split(",")[1];
        if (base64) zip.file(name, base64, { base64: true });
      });

      const blob = await zip.generateAsync({ type: "blob" });
      // Same sanitizing as the PDF name — this used to keep the whole Hebrew
      // Unicode block plus \s, so niqqud, gershayim, tabs and non-breaking
      // spaces all reached the file name and came out as "??".
      const date = report.surveyDate || new Date().toISOString().slice(0, 10);
      const fileName = ["תמונות", sanitizeFileNamePart(report.placeName || ""), date].filter(Boolean).join("-") + ".zip";

      const zipFile = new File([blob], fileName, { type: "application/zip" });
      // Files only — a title or text rides along into WhatsApp as a separate
      // message, which is not what "share the photos" means.
      if (isMobileDevice() && navigator.canShare?.({ files: [zipFile] })) {
        await navigator.share({ files: [zipFile] });
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url; a.download = fileName; a.rel = "noopener"; a.style.display = "none";
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 4_000);
      }
      toast.success(`${entries.length} תמונות הורדו`);
    } catch (err) {
      console.error("[ZIP]", err);
      toast.error("שגיאה ביצירת קובץ התמונות");
    } finally {
      setZipping(false);
    }
  };

  const totalCost = report.items
    .filter((i) => i.includeInCost)
    .reduce((s, i) => s + (Number(i.estimatedCost) || 0) * (i.quantity ?? 1), 0);

  // The types whose findings are a standing list, each switched on or off
  // for this report: the accessibility survey and the education survey
  // (lib/finding-selection).
  const isAccessibilityReport = usesFindingSelection(report.surveyType);
  const isEduReport = report.surveyType === "education_safety";
  /** A finding's name in the list. An education finding is named the way the
   *  owner's list words it — "5.21 מגיני אצבעות - דלתות" — since its title
   *  alone is only the area, which several findings share. */
  const findingName = (it: ChecklistItem) =>
    (isEduReport ? eduFindingLabel(it) : it.title) || "ממצא ללא כותרת";
  // Only worked out while the preview is open: it reads the whole report.
  const previewBlocker = previewOpen ? finalPdfBlocker(report, restricted) : null;
  const findingTerms = searchTerms(findingQuery);
  const matchingCount = findingTerms.length
    ? report.items.filter((it) => findingMatches(it, findingTerms)).length
    : report.items.length;

  // The report types whose findings are the folding cards (the generic
  // finding card below). Every finding of theirs folds — in an accessibility
  // survey the ones not switched on as well.
  const usesFoldingFindings = !["bus_stop_accessibility", "risk_survey", "safety_controller"].includes(report.surveyType ?? "");
  /**
   * Whether a finding has anything behind its row. One that is part of the
   * report has its fields. One not switched on in an accessibility survey
   * has what the template gave it — its wording, its solution, its reference
   * photos — and when the template gave it none of them there is nothing to
   * open, and so no arrow that would open onto nothing. (The solution box of
   * one being rewritten from nothing still counts: it must not close under
   * the cursor.)
   */
  const opensTo = (it: ChecklistItem) =>
    !isAccessibilityReport || isIncluded(it) || !!it.notes || !!it.suggestedCorrection
    || (it.referencePhotos?.length ?? 0) > 0 || !!it.referencePhoto || solutionEdited === it.id;
  const foldable = report.items.filter(opensTo);
  const allFoldableOpen = foldable.length > 0 && foldable.every((it) => openItems.has(it.id));

  // ── The steps of this report's type (lib/editor-steps) ──
  const steps = editorSteps(report);
  const stepping = steps.length > 1;
  const hasFindings = stepNames(report.surveyType).findings !== null;
  const closingStep = closingStepOf(report.surveyType);
  // Where a report opens is decided once per report, so typing its name
  // does not move the screen from under the keyboard.
  if (stepDefault.current?.id !== report.id) {
    stepDefault.current = { id: report.id, step: keptStep(report.id) ?? openingStep(steps) };
  }
  const pickedStep = stepPick?.id === report.id ? stepPick.step : stepDefault.current.step;
  const step: EditorStep = steps.some((s) => s.id === pickedStep) ? pickedStep : "details";
  stepShown.current = { id: report.id, step };
  const nextStep = stepping ? steps[steps.findIndex((s) => s.id === step) + 1] : undefined;
  /** Whether a part of the editor is on screen. Only the step being worked
   *  on is rendered at all: a text box measures itself when it appears, and
   *  one that appeared out of sight would come back with its text cut off. */
  const showStep = (s: EditorStep) => !stepping || step === s;
  const goStep = (to: EditorStep, at: "kept" | "top" = "kept") => {
    // The step already on screen: its tab takes the screen back to the top.
    if (to === step) { window.scrollTo({ top: 0, behavior: "smooth" }); return; }
    if (stepScroll.current.id !== report.id) stepScroll.current = { id: report.id, at: {} };
    stepScroll.current.at[step] = window.scrollY;
    scrollNext.current = at === "top" ? 0 : stepScroll.current.at[to] ?? 0;
    setStepPick({ id: report.id, step: to });
  };
  // The line under the title that says whether it is safe to leave. The
  // wording is the owner's and is not to be shortened: "ניתן לצאת בבטחה" is
  // the whole point of it.
  const saveLine: { state: "pending" | "saving" | "saved" | "local" | "error"; text: string } | null =
    saveStatus === "pending" ? { state: "pending", text: "ממתין לשמירה..." }
    : saveStatus === "saving" ? { state: "saving", text: "שומר..." }
    : saveStatus === "saved" ? (pendingSync
      ? { state: "local", text: "נשמר במכשיר — ממתין לסנכרון לענן, ניתן לצאת בבטחה" }
      : { state: "saved", text: "נשמר בענן — ניתן לצאת בבטחה" })
    : saveStatus === "error" ? { state: "error", text: "שגיאה בשמירה — אל תצא עדיין" }
    : null;

  /** GO wrote these findings: they are opened, and brought on screen. */
  const showFindings = (ids: string[]) => {
    setOpenItems((prev) => (ids.every((id) => prev.has(id)) ? prev : new Set([...prev, ...ids])));
    // Not from under a window standing open, though. A photo just taken is
    // being marked up in the step it was taken on, and turning the editor
    // away would take that photo with it. The findings wait in their step.
    if (document.querySelector('[role="dialog"]')) return;
    if (hasFindings && step !== "findings") goStep("findings", "top");
  };

  return (
    <>
    <AppShell hideNav>
      {/* Header */}
      {/* A pinned toolbar: back, save and the save state stay in reach
          while scrolling a long report. */}
      <header ref={toolbarRef} className={cn("brand-gradient editor-toolbar sticky top-0 z-20 text-white", stepping && "editor-toolbar-stepped")}>
        <div className="flex items-center gap-2">
          <button
            onClick={handleExit}
            className="toolbar-action toolbar-action-quiet grid h-10 w-10 shrink-0 place-items-center rounded-full transition-colors"
            aria-label="חזור"
          >
            <ArrowRight className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1">
            {/* Which type of report this is, on every editor. People opened
                the wrong type from the list and only found out pages in. */}
            <p className="editor-type" data-testid="editor-report-type">
              <span className="editor-type-mark" style={{ background: surveyColor(report.surveyType, true) }} aria-hidden />
              <span className="truncate">{getSurveyType(report.surveyType).label}</span>
            </p>
            <h1 className="editor-name truncate">{reportDisplayNameOr(report, "סקר ללא שם")}</h1>
          </div>
          {/* GO: tap and talk — the report fills in while you speak, with
              the guided questions as a fallback. Every type but the
              accessibility survey; it renders nothing for that one. */}
          <GoAssistant report={report} editReport={(fn) => editReport((r) => (r ? fn(r) : r))} onFindings={showFindings} />
          <button
            onClick={handleSave}
            className="toolbar-action toolbar-action-primary grid h-10 w-10 shrink-0 place-items-center rounded-full transition-colors active:scale-95"
            aria-label="שמור"
          >
            <Save className="h-5 w-5" />
          </button>
        </div>
        {/* Whether it is safe to leave, in words, always in this line — which
            keeps its place while there is nothing to say (idle), so the first
            edit does not push the report down under the finger. */}
        <p className="editor-save-state" data-state={saveLine?.state} role="status">
          {saveLine && (
            <>
              {saveLine.state === "pending" && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-white/60" aria-hidden />}
              {saveLine.state === "saving" && <Loader2 className="animate-spin" aria-hidden />}
              {(saveLine.state === "saved" || saveLine.state === "local") && <Check aria-hidden />}
              {saveLine.state === "error" && <AlertTriangle aria-hidden />}
              <span>{saveLine.text}</span>
            </>
          )}
        </p>
      </header>
      {/* The steps: where you are, what is already filled in, and one tap to
          any other part. A bar of its own, pinned under the toolbar — and
          let go of where the screen is short (a phone on its side), so that
          what stays pinned there is no taller than back, save and the save
          state ever were. */}
      {stepping && (
        <div ref={stepsBarRef} className="editor-steps-bar">
          <nav className="editor-steps" aria-label="שלבי הדוח">
            {steps.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => goStep(s.id)}
                aria-current={step === s.id ? "step" : undefined}
                data-testid={`editor-step-${s.id}`}
                className={cn("editor-step", step === s.id && "editor-step-active")}
              >
                <span>{s.label}</span>
                {s.named && <Check className="h-3.5 w-3.5 shrink-0" aria-label="יש שם לדוח" />}
                {s.count !== undefined && <span className="editor-step-count shrink-0">{s.count}</span>}
              </button>
            ))}
          </nav>
        </div>
      )}

      <div className="ds-stack editor-body px-4 pt-4">
        {reportNo && (
          <p className="flex items-center gap-1.5 px-1 text-sm text-muted-foreground" data-testid="editor-report-number">
            מספר דוח: <ReportNumberTag value={reportNo} className="text-foreground" />
          </p>
        )}
        {identityLock && (
          <div className="flex items-center gap-2 rounded-xl border border-border bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
            <Lock className="h-3.5 w-3.5 shrink-0" />
            <span>לאחר הפקת PDF סופי, שם הדוח, הכתובת ושם הלקוח נעולים. שאר הדוח פתוח לעריכה.</span>
          </div>
        )}

        {/* COVER SECTION */}
        {showStep("details") && (
        <div className="ds-stack editor-step-body">
          {(() => {
            const isEdu = report.surveyType === "education_safety";
            const isWelfare = report.surveyType === "welfare_inspection";
            const isElement = report.surveyType === "element_stability";
            const isRonit = report.surveyType === "construction_ronit_farm";
            const isPlay = report.surveyType === "playground_1498";
            const isPolice = report.surveyType === "police_annex_a";
            const isRisk = report.surveyType === "risk_survey";
            const isForm8 = report.surveyType === "accessibility_form_8";
            const isForm8Event = report.surveyType === "accessibility_form_8_event";
            const isForm8b = report.surveyType === "accessibility_form_8b";
            const isBusStop = report.surveyType === "bus_stop_accessibility";
            const isSafetyController = report.surveyType === "safety_controller";
            return (
              <>
                {isSafetyController ? (
                  <Section title="פרטי הבדיקה">
                    <Field label="האתר">
                      <Input readOnly={identityLock} data-locked={identityLock || undefined} value={report.placeName} onChange={(e) => update({ placeName: e.target.value })} placeholder="שם הפרויקט / כתובת" autoComplete="off" />
                    </Field>
                    <FieldPair>
                      <Field label="תאריך הבדיקה">
                        <DateInput value={report.surveyDate} onChange={(v) => update({ surveyDate: v })} />
                      </Field>
                      <Field label="שם הבודק">
                        <Input value={report.safetyControllerInspector || ""} onChange={(e) => update({ safetyControllerInspector: e.target.value })} autoComplete="name" />
                      </Field>
                    </FieldPair>
                    <Field label="שם היזם">
                      <Input readOnly={identityLock} data-locked={identityLock || undefined} value={report.clientName} onChange={(e) => update({ clientName: e.target.value })} autoComplete="organization" />
                    </Field>
                    <FieldPair>
                      <Field label="שם הקבלן">
                        <Input value={report.safetyControllerContractor || ""} onChange={(e) => update({ safetyControllerContractor: e.target.value })} />
                      </Field>
                      <Field label="שם מנהל העבודה">
                        <Input value={report.safetyControllerWorkManager || ""} onChange={(e) => update({ safetyControllerWorkManager: e.target.value })} />
                      </Field>
                    </FieldPair>
                  </Section>
                ) : isBusStop ? (
                  <>
                    {/* What the whole tour shares — its date, who came along,
                        and for whom. Each stop's own number, type and address
                        are asked with that stop's rows, further down. The
                        inspector's details are not asked here: they come from
                        הגדרות. */}
                    <Section title="פרטי הסקר">
                    <Field label="תאריך הסקר">
                      <DateInput value={report.surveyDate} onChange={(v) => update({ surveyDate: v })} />
                    </Field>
                    <Field label="שם המלווים">
                      <Input value={report.busStopEscorts || ""} onChange={(e) => update({ busStopEscorts: e.target.value })} placeholder="מי השתתף בסיור" />
                    </Field>
                    <Field label="המזמין / הרשות (אופציונלי)">
                      <Input readOnly={identityLock} data-locked={identityLock || undefined} value={report.clientName} onChange={(e) => update({ clientName: e.target.value })} autoComplete="organization" />
                    </Field>
                    </Section>
                  </>
                ) : isForm8Event ? (
                  <>
                    {/* The blanks in the state's own template, in its order. */}
                    <Section title="חלק א' — פרטי האירוע">
                    <Field label="שם העיר (רשות הרישוי)">
                      <Input value={report.form8LocalAuthority || ""} onChange={(e) => update({ form8LocalAuthority: e.target.value })} placeholder="לדוגמה: אריאל" />
                    </Field>
                    {/* The event's name is also the report's name, so the
                        list of reports shows it rather than "ללא שם". */}
                    <Field label="שם האירוע">
                      <Input readOnly={identityLock} data-locked={identityLock || undefined} value={report.form8EventName || ""} onChange={(e) => update({ form8EventName: e.target.value, placeName: e.target.value })} placeholder="לדוגמה: מופע פתיחת שנה" />
                    </Field>
                    <Field label="כתובת האירוע">
                      <Textarea readOnly={identityLock} data-locked={identityLock || undefined} value={report.form8EventAddress || ""} onChange={(e) => update({ form8EventAddress: e.target.value })} rows={2} />
                    </Field>
                    <FieldPair>
                      <Field label="תאריך האירוע">
                        <DateInput value={report.form8EventDate || ""} onChange={(v) => update({ form8EventDate: v })} />
                      </Field>
                      <Field label="כמות האנשים">
                        <Input value={report.form8Attendance || ""} onChange={(e) => update({ form8Attendance: e.target.value })} inputMode="numeric" placeholder="לדוגמה: 2,000" />
                      </Field>
                    </FieldPair>
                    <Field label="שם מנהל האירוע">
                      <Input value={report.form8EventManagerName || ""} onChange={(e) => update({ form8EventManagerName: e.target.value })} />
                    </Field>
                    <FieldPair>
                      <Field label="טלפון (אופציונלי)">
                        <Input value={report.form8EventPhone || ""} onChange={(e) => update({ form8EventPhone: e.target.value })} dir="ltr" inputMode="tel" />
                      </Field>
                      <Field label="ח.פ (אופציונלי)">
                        <Input value={report.form8EventCompanyId || ""} onChange={(e) => update({ form8EventCompanyId: e.target.value })} dir="ltr" inputMode="numeric" />
                      </Field>
                    </FieldPair>
                    <Field label="מס' תיק/בקשה לרישיון עסק (אופציונלי)">
                      <Input value={report.form8FileNumber || ""} onChange={(e) => update({ form8FileNumber: e.target.value })} />
                    </Field>

                    </Section>

                    <Section title="חלק ג' — חוות הדעת">
                    <Field label="בחוות דעת זו אני">
                      <ChoiceGroup
                      label="חוות הדעת"
                      value={report.form8Approval ?? "approved"}
                      onChange={(v) => v && update({ form8Approval: v })}
                      options={[
                        { value: "approved", label: "מאשר/ת", tone: "positive" },
                        { value: "not_approved", label: "לא מאשר/ת", tone: "negative" },
                      ] as const}
                    />
                    </Field>
                    <div className="space-y-3">
                      <CheckOption checked={!!report.form8BuildingApproved} onChange={(v) => update({ form8BuildingApproved: v })}>
                        הוראות הנגישות מכוח תקנות הנגישות לבניין קיים/חדש — מקום שאינו בניין.
                      </CheckOption>
                      <CheckOption checked={!!report.form8ServiceApproved} onChange={(v) => update({ form8ServiceApproved: v })}>
                        הוראות הנגישות מכוח תקנות הנגישות לשירות.
                      </CheckOption>
                    </div>
                    <Field label="תאריך הביקור והחתימה">
                      <DateInput value={report.form8OpinionDate || ""} onChange={(v) => update({ form8OpinionDate: v })} />
                    </Field>
                    </Section>

                    {/* The מורשה נגישות details and the stamp stood here, twelve
                        boxes drawn twice over, once for each variant of the form.
                        They are one person's and they are asked for once, in
                        הגדרות; lib/form8-identity carries a change there into the
                        reports that person wrote. */}
                  </>
                ) : isForm8b ? (
                  <>
                    <Section title="חלק א' — פרטי העסק">
                    <Field label="אל: רשות רישוי עסקים">
                      <Input value={report.form8LocalAuthority || ""} onChange={(e) => update({ form8LocalAuthority: e.target.value })} placeholder="שם הרשות המקומית" />
                    </Field>
                    <Field label="מס' תיק/בקשה לרישיון עסק">
                      <Input value={report.form8FileNumber || ""} onChange={(e) => update({ form8FileNumber: e.target.value })} />
                    </Field>
                    <Field label="שם העסק">
                      <Input value={report.form8BusinessName || ""} onChange={(e) => update({ form8BusinessName: e.target.value })} autoComplete="off" />
                    </Field>
                    <Field label="מס' פריט">
                      <Input value={report.form8LicenseItemNumber || ""} onChange={(e) => update({ form8LicenseItemNumber: e.target.value })} />
                    </Field>
                    <Field label="כתובת העסק">
                      <Textarea value={report.form8BusinessAddress || ""} onChange={(e) => update({ form8BusinessAddress: e.target.value })} rows={2} />
                    </Field>
                    <FieldPair>
                      <Field label="בעל/ת העסק">
                        <Input value={report.form8BusinessOwnerName || ""} onChange={(e) => update({ form8BusinessOwnerName: e.target.value })} />
                      </Field>
                      <Field label='ת.ז./ח.פ'>
                        <Input value={report.form8BusinessOwnerId || ""} onChange={(e) => update({ form8BusinessOwnerId: e.target.value })} dir="ltr" inputMode="numeric" />
                      </Field>
                    </FieldPair>
                    </Section>
                    {/* חלק ב' — the מורשה's details — come from הגדרות (טופס 8),
                        as on the other טופס 8 forms; lib/report-identity. */}
                  </>
                ) : isForm8 ? (
                  <>
                    <Section title="חלק א' — פרטי העסק">
                    <Field label="אל: רשות רישוי עסקים">
                      <Input value={report.form8LocalAuthority || ""} onChange={(e) => update({ form8LocalAuthority: e.target.value })} placeholder="שם הרשות המקומית" />
                    </Field>
                    <Field label="מס' תיק/בקשה לרישיון עסק">
                      <Input value={report.form8FileNumber || ""} onChange={(e) => update({ form8FileNumber: e.target.value })} />
                    </Field>
                    <Field label="שם העסק">
                      <Textarea readOnly={identityLock} data-locked={identityLock || undefined} value={report.form8BusinessName || ""} onChange={(e) => update({ form8BusinessName: e.target.value })} rows={2} placeholder="שם העסק, ובמידת הצורך גם תיאור/שם האירוע" />
                    </Field>
                    <FieldPair>
                      <Field label="תאריך האירוע (אם רלוונטי)">
                        <DateInput value={report.form8EventDate || ""} onChange={(v) => update({ form8EventDate: v })} />
                      </Field>
                      <Field label="מספר משתתפים / תפוסה">
                        <Input
                          value={report.form8Attendance || ""}
                          onChange={(e) => {
                            const next = withForm8Attendance(report, e.target.value);
                            update({ form8Attendance: next.form8Attendance, form8Requirements: next.form8Requirements });
                          }}
                          inputMode="numeric"
                        />
                      </Field>
                    </FieldPair>
                    {/* The audience figure fills rows 3–7 of חלק ד' from the
                        form's own tables; a row typed over by hand is kept. */}
                    <CheckOption
                      checked={form8HasSeats(report)}
                      onChange={(v) => {
                        const next = withForm8HasSeats(report, v);
                        update({ form8HasSeats: next.form8HasSeats, form8Requirements: next.form8Requirements });
                      }}
                    >
                      האירוע כולל מושבים
                    </CheckOption>
                    <p className="ds-hint">
                      מספר המשתתפים ממלא אוטומטית בחלק ד' את סעיפים 3–7 (אמצעי הגברת קול, עמדות צפייה, תאים נגישים, מושבים מותאמים וחניות נגישות) לפי הטבלאות. אפשר לתקן כל סעיף ידנית, ותיקון ידני נשמר. באירוע ללא מושבים לא מחושבים מושבים מותאמים.
                    </p>
                    <Field label="מס' פריט רישוי">
                      <Input value={report.form8LicenseItemNumber || ""} onChange={(e) => update({ form8LicenseItemNumber: e.target.value })} />
                    </Field>
                    <Field label="כתובת העסק">
                      <Textarea readOnly={identityLock} data-locked={identityLock || undefined} value={report.form8BusinessAddress || ""} onChange={(e) => update({ form8BusinessAddress: e.target.value })} rows={2} />
                    </Field>
                    <FieldPair>
                      <Field label="בעל/ת העסק">
                        <Input readOnly={identityLock} data-locked={identityLock || undefined} value={report.form8BusinessOwnerName || ""} onChange={(e) => update({ form8BusinessOwnerName: e.target.value })} />
                      </Field>
                      <Field label='ת.ז./ח.פ'>
                        <Input value={report.form8BusinessOwnerId || ""} onChange={(e) => update({ form8BusinessOwnerId: e.target.value })} dir="ltr" inputMode="numeric" />
                      </Field>
                    </FieldPair>
                    <Field label="תאריך הבדיקה">
                      <DateInput value={report.surveyDate} onChange={(v) => update({ surveyDate: v })} />
                    </Field>
                    </Section>

                    {/* The מורשה נגישות details and the stamp stood here, twelve
                        boxes drawn twice over, once for each variant of the form.
                        They are one person's and they are asked for once, in
                        הגדרות; lib/form8-identity carries a change there into the
                        reports that person wrote. */}
                  </>
                ) : isRisk ? (
                  <>
                    <Section title="פרטי הסיור">
                    <Field label="שם האירוע">
                      <Input readOnly={identityLock} data-locked={identityLock || undefined} value={report.placeName} onChange={(e) => update({ placeName: e.target.value })} placeholder="לדוגמה: פארק רמון גבעת שמואל" autoComplete="off" />
                    </Field>
                    <Field label="שם הלקוח / הרשות">
                      <Input readOnly={identityLock} data-locked={identityLock || undefined} value={report.clientName} onChange={(e) => update({ clientName: e.target.value })} autoComplete="organization" />
                    </Field>
                    <Field label="מיקום האירוע">
                      <Input readOnly={identityLock} data-locked={identityLock || undefined} value={report.address} onChange={(e) => update({ address: e.target.value })} autoComplete="street-address" />
                    </Field>
                    <Field label="תאריך הסיור">
                      <DateInput value={report.surveyDate} onChange={(v) => update({ surveyDate: v })} />
                    </Field>
                    </Section>
                    {/* Who inspected is asked for once, in הגדרות;
                        lib/report-identity fills it in. Typed here, one
                        name reached 142 reports in four spellings. */}
                  </>
                ) : isPolice ? (
                  <>
                    <Section title="שם הדוח">
                    <Field label="שם הדוח">
                      <Input readOnly={identityLock} data-locked={identityLock || undefined} value={report.placeName} onChange={(e) => update({ placeName: e.target.value })} placeholder="לדוגמה: שם העסק" autoComplete="off" />
                      <Hint>לרשימת הדוחות ולשם הקובץ בלבד. לא מודפס בנספח.</Hint>
                    </Field>
                    </Section>
                    <Section title="א. פרטי העסק">
                    <Field label="כתובת">
                      <Input readOnly={identityLock} data-locked={identityLock || undefined} value={report.address} onChange={(e) => update({ address: e.target.value })} autoComplete="street-address" />
                    </Field>
                    <FieldPair>
                      <Field label="גוש">
                        <Input value={report.policeGush || ""} onChange={(e) => update({ policeGush: e.target.value })} dir="ltr" inputMode="numeric" />
                      </Field>
                      <Field label="חלקה">
                        <Input value={report.policeHelka || ""} onChange={(e) => update({ policeHelka: e.target.value })} dir="ltr" inputMode="numeric" />
                      </Field>
                    </FieldPair>
                    <Field label="טלפון בעסק">
                      <Input value={report.policeBusinessPhone || ""} onChange={(e) => update({ policeBusinessPhone: e.target.value })} dir="ltr" inputMode="tel" />
                    </Field>
                    </Section>
                    <Section title="ב. פרטי בעל העסק / מנהל העסק">
                    <FieldPair>
                      <Field label="שם בעל העסק">
                        <Input readOnly={identityLock} data-locked={identityLock || undefined} value={report.clientName} onChange={(e) => update({ clientName: e.target.value })} autoComplete="off" />
                      </Field>
                      <Field label="מספר ת.זהות">
                        <Input value={report.policeOwnerId || ""} onChange={(e) => update({ policeOwnerId: e.target.value })} dir="ltr" inputMode="numeric" />
                      </Field>
                    </FieldPair>
                    <Field label="כתובת פרטית (לא חובה)">
                      <Input value={report.policeOwnerAddress || ""} onChange={(e) => update({ policeOwnerAddress: e.target.value })} autoComplete="off" />
                    </Field>
                    <FieldPair>
                      <Field label="טלפון בבית (לא חובה)">
                        <Input value={report.policeOwnerHomePhone || ""} onChange={(e) => update({ policeOwnerHomePhone: e.target.value })} dir="ltr" inputMode="tel" />
                      </Field>
                      <Field label="טלפון סלולארי">
                        <Input value={report.policeOwnerMobile || ""} onChange={(e) => update({ policeOwnerMobile: e.target.value })} dir="ltr" inputMode="tel" />
                      </Field>
                    </FieldPair>
                    <Hint>שדה ריק מודפס כקו ריק למילוי ביד.</Hint>
                    </Section>
                  </>
                ) : isPlay ? (
                  <>
                    <Section title="פרטי ההזמנה">
                    <Field label="שם המזמין">
                      <Input readOnly={identityLock} data-locked={identityLock || undefined} value={report.clientName} onChange={(e) => update({ clientName: e.target.value })} autoComplete="organization" />
                    </Field>
                    <Field label="מענו">
                      <Input readOnly={identityLock} data-locked={identityLock || undefined} value={report.address} onChange={(e) => update({ address: e.target.value })} autoComplete="street-address" />
                    </Field>
                    <FieldPair>
                      <Field label="תאריך הבדיקה">
                        <DateInput value={report.surveyDate} onChange={(v) => update({ surveyDate: v })} />
                      </Field>
                      <Field label="מספר סידורי של התעודה">
                        <Input value={report.playCertificateSerial || ""} onChange={(e) => update({ playCertificateSerial: e.target.value })} placeholder="002" dir="ltr" inputMode="numeric" />
                      </Field>
                    </FieldPair>
                    <Hint>יודפס: תעודת בדיקה מס' {playCertificateNumber(report)}</Hint>
                    <Field label="סוג הבדיקה">
                      <Input value={report.playInspectionKind ?? PLAY_DEFAULT_KIND} onChange={(e) => update({ playInspectionKind: e.target.value })} />
                      <Hint>מודפס בראש כל עמוד מתחת לכותרת, ובפרטי ההזמנה אחרי "במסגרת".</Hint>
                    </Field>
                    </Section>
                    <Section title="מפרט הבדיקה">
                    <Field label="מתקני משחקים לילדים מתוצרת">
                      <Input value={report.playManufacturer || ""} onChange={(e) => update({ playManufacturer: e.target.value })} autoComplete="off" />
                    </Field>
                    <Field label="המותקנים ב…">
                      <Input readOnly={identityLock} data-locked={identityLock || undefined} value={report.placeName} onChange={(e) => update({ placeName: e.target.value })} placeholder="לדוגמה: פעלטון יפו" autoComplete="off" />
                      <Hint>זה גם שם הדוח ברשימת הדוחות.</Hint>
                    </Field>
                    </Section>
                  </>
                ) : isRonit ? (
                  <>
                    <Section title="פרטי הדוח">
                    <Field label="שם הדוח">
                      <Input readOnly={identityLock} data-locked={identityLock || undefined} value={report.placeName} onChange={(e) => update({ placeName: e.target.value })} placeholder={`לדוגמה: ${RONIT_VENUE} – שם האירוע`} autoComplete="off" />
                      <Hint>לרשימת הדוחות ולשם הקובץ בלבד. בדוח עצמו מודפס "{RONIT_VENUE}".</Hint>
                    </Field>
                    <Field label="שם המזמין">
                      <Input readOnly={identityLock} data-locked={identityLock || undefined} value={report.clientName} onChange={(e) => update({ clientName: e.target.value })} autoComplete="organization" />
                    </Field>
                    <Field label="מיקום">
                      <Input readOnly={identityLock} data-locked={identityLock || undefined} value={report.address} onChange={(e) => update({ address: e.target.value })} autoComplete="off" />
                    </Field>
                    <Field label="תאריך הביקור והבדיקה">
                      <DateInput value={report.surveyDate} onChange={(v) => update({ surveyDate: v })} />
                    </Field>
                    {/* The consultant's name, identity number and mobile are
                        asked for once, in הגדרות; lib/report-identity fills
                        them in. */}
                    </Section>
                  </>
                ) : isElement ? (
                  <>
                    <Section title="פרטי הבדיקה">
                    <Field label="שם הסקר">
                      <Input readOnly={identityLock} data-locked={identityLock || undefined} value={report.placeName} onChange={(e) => update({ placeName: e.target.value })} placeholder="לדוגמה: בדיקת יציבות - אתר X" autoComplete="off" />
                    </Field>
                    <Field label="שם המזמין">
                      <Input readOnly={identityLock} data-locked={identityLock || undefined} value={report.clientName} onChange={(e) => update({ clientName: e.target.value })} autoComplete="organization" />
                    </Field>
                    {/* Who inspected is asked for once, in הגדרות;
                        lib/report-identity fills it in. Typed here, one
                        name reached 142 reports in four spellings. */}
                    <Field label="מיקום">
                      <Input readOnly={identityLock} data-locked={identityLock || undefined} value={report.address} onChange={(e) => update({ address: e.target.value })} autoComplete="street-address" />
                    </Field>
                    <Field label="תאריך הבדיקה">
                      <DateInput value={report.surveyDate} onChange={(v) => update({ surveyDate: v })} />
                    </Field>
                    {/* The opening sentence is written under "תוקף הבדיקה"
                        further down, where it fills itself in from these. */}
                    </Section>
                  </>
                ) : isWelfare ? (
                  <>
                    <Section title="פרטי המסגרת">
                    <Field label="שם המסגרת">
                      <Input readOnly={identityLock} data-locked={identityLock || undefined} value={report.placeName} onChange={(e) => update({ placeName: e.target.value })} placeholder="שם המסגרת שנבדקה" autoComplete="organization" />
                    </Field>
                    <Field label="לפרט את סוג המסגרת (לשמש כ...)">
                      <Input value={report.welfareFrameworkPurpose || ""} onChange={(e) => update({ welfareFrameworkPurpose: e.target.value })} placeholder="לדוגמה: פנימייה / מעון" />
                    </Field>
                    <Field label="סמל מסגרת">
                      <Input value={report.welfareFrameworkSymbol || ""} onChange={(e) => update({ welfareFrameworkSymbol: e.target.value })} />
                    </Field>
                    <Field label="שאלה פרטיה">
                      <Input value={report.welfareInquiry || ""} onChange={(e) => update({ welfareInquiry: e.target.value })} />
                    </Field>
                    <Field label="כתובת (עיר, רחוב, מספר)">
                      <Input readOnly={identityLock} data-locked={identityLock || undefined} value={report.address} onChange={(e) => update({ address: e.target.value })} autoComplete="street-address" />
                    </Field>
                    <Field label="בעלות הנכס">
                      <Input value={report.welfarePropertyOwner || ""} onChange={(e) => update({ welfarePropertyOwner: e.target.value })} />
                    </Field>
                    <Field label="ייעוד המסגרת">
                      <ChoiceGroup
                        layout="wrap"
                        clearable
                        label="ייעוד המסגרת"
                        value={report.welfarePurposeType}
                        onChange={(v) => update({ welfarePurposeType: v })}
                        options={[
                          { value: "outside_home", label: "מסגרת חוץ ביתית" },
                          { value: "daily", label: "מסגרת יומית" },
                          { value: "other", label: "אחר" },
                        ] as const}
                      />
                      {report.welfarePurposeType === "other" && (
                        <Input className="mt-2" value={report.welfarePurposeOther || ""} onChange={(e) => update({ welfarePurposeOther: e.target.value })} placeholder="פרט..." />
                      )}
                    </Field>
                    </Section>

                    <Section title="מנהל המסגרת">
                    <FieldPair>
                      <Field label="שם המנהל">
                        <Input value={report.welfareManagerName || ""} onChange={(e) => update({ welfareManagerName: e.target.value })} />
                      </Field>
                      <Field label="נייד המנהל">
                        <Input value={report.welfareManagerPhone || ""} onChange={(e) => update({ welfareManagerPhone: e.target.value })} dir="ltr" />
                      </Field>
                    </FieldPair>
                    </Section>
                    <Section title="המבדק">
                    <Field label="תאריך המבדק">
                      <DateInput value={report.surveyDate} onChange={(v) => update({ surveyDate: v })} />
                    </Field>
                    <Field label="תמונת המסגרת">
                      <PhotoPicker editable compact value={report.coverPhoto} onChange={(u) => update({ coverPhoto: u })} label="צרף תמונה" />
                    </Field>
                    </Section>
                  </>
                ) : isEdu ? (
                  <>
                    <Section title="פרטי המוסד">
                    <Field label="הישוב">
                      <Input readOnly={identityLock} data-locked={identityLock || undefined} value={report.city || ""} onChange={(e) => update({ city: e.target.value })} placeholder="לדוגמה: זכרון יעקב" />
                    </Field>
                    <Field label="הבעלות / הרשות">
                      <Input readOnly={identityLock} data-locked={identityLock || undefined} value={report.clientName} onChange={(e) => update({ clientName: e.target.value })} placeholder="לדוגמה: מועצה מקומית זכרון יעקב" />
                    </Field>
                    <Field label="שם המוסד">
                      <Input readOnly={identityLock} data-locked={identityLock || undefined} value={report.placeName} onChange={(e) => update({ placeName: e.target.value })} placeholder="לדוגמה: בית ספר יסודי א'" autoComplete="organization" />
                    </Field>
                    <Field label="סמל המוסד">
                      <Input value={report.institutionSymbol || ""} onChange={(e) => update({ institutionSymbol: e.target.value })} />
                    </Field>
                    <Field label="מספר תלמידים וכיתות">
                      <Input value={report.studentCount || ""} onChange={(e) => update({ studentCount: e.target.value })} placeholder="לדוגמה: 320 תלמידים, 12 כיתות" />
                    </Field>
                    <Field label="כתובת המוסד">
                      <Input readOnly={identityLock} data-locked={identityLock || undefined} value={report.address} onChange={(e) => update({ address: e.target.value })} autoComplete="street-address" />
                    </Field>
                    <Field label="שנת הקמה">
                      <Input value={report.establishedYear || ""} onChange={(e) => update({ establishedYear: e.target.value })} placeholder="לדוגמה: 1985" />
                    </Field>
                    <Field label="טלפון המוסד">
                      <Input value={report.institutionPhone || ""} onChange={(e) => update({ institutionPhone: e.target.value })} placeholder="04-0000000" dir="ltr" />
                    </Field>
                    </Section>
                    <Section title="משתתפים">
                    <FieldPair>
                      <Field label="שם המנהל/ת">
                        <Input value={report.principalName || ""} onChange={(e) => update({ principalName: e.target.value })} />
                      </Field>
                      <Field label="שם המפקח">
                        <Input value={report.supervisorName || ""} onChange={(e) => update({ supervisorName: e.target.value })} />
                      </Field>
                    </FieldPair>
                    <Field label="משתתפים מטעם המוסד החינוכי">
                      <Input value={report.institutionParticipants || ""} onChange={(e) => update({ institutionParticipants: e.target.value })} />
                    </Field>
                    <Field label="משתתפים מטעם הרשות">
                      <Input value={report.authorityParticipants || ""} onChange={(e) => update({ authorityParticipants: e.target.value })} placeholder='לדוגמה: קב"ט — שם' />
                    </Field>
                    </Section>
                    <Section title="המבדק">
                    <Field label="תאריך המבדק">
                      <DateInput value={report.surveyDate} onChange={(v) => update({ surveyDate: v })} />
                    </Field>
                    {/* A cover photo is no longer added to this report. One
                        that an older report already carries stays, shown here
                        only so that it can be taken off. */}
                    {report.coverPhoto && (
                    <Field label="תמונת המוסד">
                      <PhotoPicker editable compact value={report.coverPhoto} onChange={(u) => update({ coverPhoto: u })} label="צרף תמונה" />
                    </Field>
                    )}
                    <Field label="הערות כלליות (אופציונלי)">
                      <Textarea value={report.generalNotes || ""} onChange={(e) => update({ generalNotes: e.target.value })} rows={3} placeholder="הערות שיופיעו לפני פירוט הממצאים" />
                    </Field>
                    </Section>
                  </>
                ) : (
                  <>
                    <Section title="פרטי הדוח">
                    <Field label="שם המקום / העסק">
                      <Input readOnly={identityLock} data-locked={identityLock || undefined} value={report.placeName} onChange={(e) => update({ placeName: e.target.value })} placeholder="לדוגמה: בית קפה הגליל" autoComplete="organization" />
                    </Field>
                    <Field label="שם הלקוח">
                      <Input readOnly={identityLock} data-locked={identityLock || undefined} value={report.clientName} onChange={(e) => update({ clientName: e.target.value })} autoComplete="name" />
                    </Field>
                    <Field label="כתובת">
                      <Input readOnly={identityLock} data-locked={identityLock || undefined} value={report.address} onChange={(e) => update({ address: e.target.value })} autoComplete="street-address" />
                    </Field>
                    <Field label="תאריך הסקר">
                      <DateInput value={report.surveyDate} onChange={(v) => update({ surveyDate: v })} />
                    </Field>
                    </Section>
                    <Section title="סוג הדוח">
                    <Field label="סוג מסמך">
                      <ChoiceGroup
                        label="סוג מסמך"
                        value={report.reportMode ?? "survey"}
                        onChange={(v) => v && update({ reportMode: v })}
                        options={[{ value: "survey", label: "סקר" }, { value: "approval", label: "אישור" }] as const}
                      />
                    </Field>
                    {(!report.surveyType || report.surveyType === "accessibility") && (() => {
                      // The two certifications the report covers. Chosen only
                      // here (the new-report dialog no longer asks); both by
                      // default, and changeable at any time, since which
                      // consultant goes out can change after the fact.
                      const checks = scopeChecks(accessibilityScopeOf(report));
                      const setScope = (matos: boolean, service: boolean) => {
                        const next = scopeFromChecks(matos, service);
                        if (next) update({ accessibilityScope: next });
                      };
                      return (
                        <Field label="הסמכות הדוח">
                          <div className="space-y-2">
                            <CheckOption variant="tile" checked={checks.matos} onChange={(v) => setScope(v, checks.service)}>מורשה נגישות מתו״ס</CheckOption>
                            <CheckOption variant="tile" checked={checks.service} onChange={(v) => setScope(checks.matos, v)}>מורשה נגישות שירות</CheckOption>
                          </div>
                          <Hint>
                            כותרת הדוח: <strong className="font-semibold text-foreground">{`${(report.reportMode ?? "survey") === "approval" ? "אישור" : "סקר"} ${accessibilityScopeLabel(accessibilityScopeOf(report))}`}</strong>
                          </Hint>
                        </Field>
                      );
                    })()}
                    {report.surveyType !== "general_safety" && (
                    <Field label="סוג הבניין">
                      <Select value={report.buildingType || ""} onValueChange={(v) => update({ buildingType: v as "existing_public" | "new_public" | "other" })}>
                        <SelectTrigger><SelectValue placeholder="בחר סוג בניין" /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="existing_public">בניין ציבורי קיים</SelectItem>
                          <SelectItem value="new_public">בניין ציבורי חדש</SelectItem>
                          <SelectItem value="other">אחר</SelectItem>
                        </SelectContent>
                      </Select>
                      {report.buildingType === "other" && (
                        <Input className="mt-2" value={report.buildingTypeOther || ""} onChange={(e) => update({ buildingTypeOther: e.target.value })} placeholder="פרט סוג בניין..." />
                      )}
                    </Field>
                    )}
                    </Section>

                    <Section title="שער והערות">
                    <Field label="תמונת שער">
                      <PhotoPicker editable compact value={report.coverPhoto} onChange={(u) => update({ coverPhoto: u })} label="צרף תמונת חזית" />
                    </Field>
                    <Field label="הערות כלליות (אופציונלי)">
                      <Textarea value={report.generalNotes || ""} onChange={(e) => update({ generalNotes: e.target.value })} rows={4} placeholder="הערות שיופיעו בעמוד התקציר" />
                    </Field>
                    </Section>
                  </>
                )}
              </>
            );
          })()}
        </div>
        )}

        {/* CHECKLIST SECTION */}
        <div className="ds-stack pb-4">
          {/* The findings. The forms (טופס 8 and its kin, חוות רונית, מתקן
              משחקים) have no such list: their content is the form's own
              parts, further below. Which types those are is said in one
              place — lib/editor-steps. */}
          {hasFindings && showStep("findings") && (
          <div className="ds-stack editor-step-body">
          {report.surveyType !== "bus_stop_accessibility" && report.surveyType !== "safety_controller" && (
          <SectionHeading count={isAccessibilityReport ? report.items.filter(isIncluded).length : report.items.length} className="pt-2">
            {report.surveyType === "element_stability" ? "אלמנטים"
              : report.surveyType === "risk_survey" ? "מפגעים"
              : "ממצאים"}
          </SectionHeading>
          )}

          {/* Risk survey: bulk photo upload — each selected photo becomes its own finding */}
          {report.surveyType === "risk_survey" && (
            <label className={cn(
              "flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-6 cursor-pointer transition-colors",
              addingPhotos ? "opacity-60 pointer-events-none" : "border-[#c2410c]/40 hover:border-[#c2410c] hover:bg-[#c2410c]/5"
            )}>
              {addingPhotos ? <Loader2 className="h-6 w-6 animate-spin text-[#c2410c]" /> : <Images className="h-6 w-6 text-[#c2410c]" />}
              <span className="text-sm font-semibold text-[#c2410c]">
                {addingPhotos ? "מוסיף תמונות..." : "העלה תמונות מפגעים (ניתן לבחור כמה יחד)"}
              </span>
              <input
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                disabled={addingPhotos}
                onChange={(e) => { addItemsFromFiles(e.target.files); e.target.value = ""; }}
              />
            </label>
          )}

          {isAccessibilityReport && (
            <div className="space-y-1.5">
              <div className="relative">
                <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="search"
                  value={findingQuery}
                  onChange={(e) => setFindingQuery(e.target.value)}
                  placeholder="חיפוש ממצא (כותרת, ממצא, פתרון, סעיף...)"
                  className="h-11 rounded-xl pr-9 pl-9 [&::-webkit-search-cancel-button]:hidden"
                  aria-label="חיפוש ממצאים"
                />
                {findingQuery && (
                  <button
                    type="button"
                    onClick={() => setFindingQuery("")}
                    className="absolute left-2 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full text-muted-foreground hover:text-foreground"
                    aria-label="נקה חיפוש"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
              {findingTerms.length > 0 && (
                <p className="ds-hint">
                  {matchingCount === 0 ? "לא נמצאו ממצאים מתאימים" : `מוצגים ${matchingCount} מתוך ${report.items.length} ממצאים`}
                </p>
              )}
            </div>
          )}

          {usesFoldingFindings && foldable.length > 1 && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setOpenItems(allFoldableOpen ? new Set() : new Set(foldable.map((it) => it.id)))}
                className="min-h-[36px] rounded-md px-2 text-xs font-semibold text-primary hover:underline"
              >
                {report.surveyType === "element_stability"
                  ? (allFoldableOpen ? "סגור את כל האלמנטים" : "פתח את כל האלמנטים")
                  : (allFoldableOpen ? "סגור את כל הממצאים" : "פתח את כל הממצאים")}
              </button>
            </div>
          )}

          {(() => {
          // rowCount: how many rows the row's own group has — the report's,
          // or in a bus-stop survey its stop's — for the ▲▼ at either end.
          const renderItem = (item: ChecklistItem, idx: number, rowCount = report.items.length) => {
            // Numbering stays the report's own, so a finding found by search
            // carries the same number it has in the full list and the PDF.
            if (isAccessibilityReport && !findingMatches(item, findingTerms)) return null;
            const refPhotos = item.referencePhotos && item.referencePhotos.length > 0
              ? item.referencePhotos
              : (item.referencePhoto ? [item.referencePhoto] : []);
            // ── Bus stop: one requirement of the template, and what was found ──
            if (report.surveyType === "bus_stop_accessibility") {
              const fixed = isBusStopTemplateRow(item);
              const rowPhotos = itemPhotos(item);
              const rowPhotoNotes = itemPhotoNotes(item);
              const rowPhotoLarge = itemPhotoLarge(item);
              return (
                <div key={item.id} data-item-id={item.id} className="rounded-2xl border border-border border-r-4 border-r-[#a16207] bg-card shadow-soft animate-fade-in overflow-hidden">
                  {/* What the template says: read here, not retyped. A row
                      the inspector added has no template behind it, so its
                      subject and requirement are written in place. */}
                  <div className="px-4 pt-3 pb-3 bg-muted/30 border-b border-border/60 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-muted-foreground">סעיף {idx + 1}</span>
                      <div className="flex items-center gap-1.5">
                        <button onClick={() => moveItem(item.id, -1)} disabled={idx === 0} className="text-muted-foreground hover:text-foreground disabled:opacity-30 text-sm px-1" aria-label="הזז למעלה">▲</button>
                        <button onClick={() => moveItem(item.id, 1)} disabled={idx === rowCount - 1} className="text-muted-foreground hover:text-foreground disabled:opacity-30 text-sm px-1" aria-label="הזז למטה">▼</button>
                        <button onClick={() => removeItem(item.id)} className="text-muted-foreground hover:text-destructive" aria-label="מחק סעיף"><Trash2 className="h-4 w-4" /></button>
                      </div>
                    </div>
                    {fixed ? (
                      <>
                        <p className="font-bold text-sm text-foreground leading-snug">{item.title}</p>
                        {item.checkMethod && (
                          <p className="text-xs leading-relaxed text-muted-foreground">
                            <span className="font-semibold text-foreground/80">הבדיקה: </span>{item.checkMethod}
                          </p>
                        )}
                        {item.notes && (
                          <div className="rounded-lg bg-background/70 px-2.5 py-1.5 text-xs text-foreground/80 leading-relaxed">
                            <span className="font-semibold text-foreground">הדרישה מהחוק: </span>{item.notes}
                          </div>
                        )}
                      </>
                    ) : (
                      <>
                        <Input
                          value={item.title}
                          onChange={(e) => updateItem(item.id, { title: e.target.value })}
                          placeholder="נושא"
                          className="h-9 text-sm font-bold"
                        />
                        <AutoTextarea
                          value={item.notes}
                          onChange={(e) => updateItem(item.id, { notes: e.target.value })}
                          placeholder="הדרישה מהחוק"
                          rows={2}
                          className="text-xs leading-relaxed"
                        />
                      </>
                    )}
                  </div>

                  <div className="px-4 py-3 space-y-3">
                    <div className="ds-field">
                      <FieldLabel>מצב</FieldLabel>
                      <ChoiceGroup
                        clearable
                        label="מצב"
                        value={item.status === "pending" ? undefined : item.status}
                        onChange={(v) => updateItem(item.id, { status: v ?? "pending" })}
                        options={[
                          { value: "compliant", label: BUS_STOP_STATUS.compliant, tone: "positive" },
                          { value: "non_compliant", label: BUS_STOP_STATUS.non_compliant, tone: "negative" },
                          { value: "not_applicable", label: BUS_STOP_STATUS.not_applicable },
                        ] as const}
                      />
                    </div>
                    <div className="ds-field">
                      <FieldLabel>ממצא</FieldLabel>
                      <Textarea
                        value={item.fieldNotes || ""}
                        onChange={(e) => updateItem(item.id, { fieldNotes: e.target.value })}
                        placeholder="מה נמצא בפועל — מידות, מצב, הערות..."
                        rows={2}
                      />
                    </div>
                    <div className="ds-field">
                      <FieldLabel>תמונות</FieldLabel>
                      <div className="space-y-2">
                        {/* Each photo with a note of its own beside it — what
                            it shows, or what should be done about it. Printed
                            under the photo in the PDF. */}
                        {rowPhotos.length > 0 && (
                          <div className="space-y-2">
                            {rowPhotos.map((p, i) => (
                              <div key={i} data-photo-index={i} className="flex items-start gap-2 rounded-xl border border-border bg-muted/20 p-2">
                                <div className="relative shrink-0">
                                  <button type="button" onClick={() => setPhotoEdit({ itemId: item.id, index: i })} aria-label="עריכת התמונה" className="block">
                                    <img
                                      src={p}
                                      alt={`${item.title || "סעיף"} ${i + 1}`}
                                      className="h-24 w-24 rounded-lg border border-border bg-muted object-cover"
                                    />
                                  </button>
                                  {rowPhotoLarge[i] && <LargePhotoBadge />}
                                  <button
                                    type="button"
                                    onClick={() => removeItemPhoto(item.id, i)}
                                    className="absolute top-1 left-1 grid h-7 w-7 place-items-center rounded-full bg-background/90 text-foreground shadow-elev"
                                    aria-label="הסר תמונה"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                                <AutoTextarea
                                  value={rowPhotoNotes[i]}
                                  onChange={(e) => setItemPhotoNote(item.id, i, e.target.value)}
                                  placeholder="הערה / פתרון לתמונה זו"
                                  aria-label={`הערה לתמונה ${i + 1}`}
                                  rows={3}
                                  className="min-h-24 flex-1 text-sm"
                                />
                              </div>
                            ))}
                          </div>
                        )}
                        <PhotoPicker
                          editable
                          allowLarge
                          compact
                          onAdd={(urls, large) => addItemPhotos(item.id, urls, large)}
                          label={rowPhotos.length ? "הוסף עוד תמונה" : "צרף תמונה מהשטח"}
                        />
                      </div>
                    </div>
                    <div className="ds-field">
                      <FieldLabel>פתרון מוצע</FieldLabel>
                      <Textarea
                        value={item.suggestedCorrection || ""}
                        onChange={(e) => updateItem(item.id, { suggestedCorrection: e.target.value || undefined })}
                        placeholder="מה נדרש לתקן, אם בכלל..."
                        rows={2}
                      />
                    </div>
                  </div>
                </div>
              );
            }
            // ── Risk survey: dedicated photo+caption card ──
            if (report.surveyType === "risk_survey") {
              return (
                <div key={item.id} data-item-id={item.id} className="rounded-2xl border border-border border-r-4 border-r-[#c2410c] bg-card shadow-soft animate-fade-in overflow-hidden">
                  <div className="px-4 pt-3 pb-2 bg-muted/30 border-b border-border/60 flex items-center justify-between gap-2">
                    <span className="min-w-0 flex-1"><span className="finding-number"><span className="sr-only">מפגע </span>{idx + 1}</span></span>
                    <div className="flex items-center gap-1.5">
                      <button onClick={() => moveItem(item.id, -1)} disabled={idx === 0} className="text-muted-foreground hover:text-foreground disabled:opacity-30 text-sm px-1" aria-label="הזז למעלה">▲</button>
                      <button onClick={() => moveItem(item.id, 1)} disabled={idx === report.items.length - 1} className="text-muted-foreground hover:text-foreground disabled:opacity-30 text-sm px-1" aria-label="הזז למטה">▼</button>
                      <button onClick={() => removeItem(item.id)} className="text-muted-foreground hover:text-destructive" aria-label="מחק"><Trash2 className="h-4 w-4" /></button>
                    </div>
                  </div>
                  <div className="px-4 py-3 space-y-3">
                    {item.photo ? (
                      <div className="relative">
                        <button type="button" onClick={() => setPhotoEdit({ itemId: item.id, index: 0 })} aria-label="עריכת התמונה" className="block w-full">
                          <img src={item.photo} alt="" className="w-full max-h-64 object-contain rounded-lg border border-border bg-muted" />
                        </button>
                        {itemPhotoLarge(item)[0] && <LargePhotoBadge />}
                        <button
                          type="button"
                          onClick={async () => updateItem(item.id, { photo: await rotateImageDataUrl(item.photo!, 90) })}
                          className="absolute top-2 left-2 grid h-9 w-9 place-items-center rounded-full bg-background/90 text-foreground shadow-elev"
                          aria-label="סובב תמונה"
                        >
                          <RotateCw className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeItemPhoto(item.id, 0)}
                          className="absolute top-2 left-14 grid h-9 w-9 place-items-center rounded-full bg-background/90 text-foreground shadow-elev hover:text-destructive"
                          aria-label="הסר תמונה"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    ) : (
                      /* A hazard can be written down before there is a
                         picture of it — at the gate, in the rain — so the
                         card has to be able to take one afterwards. Without
                         this the "מפגע חדש" button below would add a card
                         that could never hold a photograph. */
                      <div className="ds-field">
                        <FieldLabel>תמונת המפגע</FieldLabel>
                        <PhotoPicker
                          editable
                          allowLarge
                          compact
                          onAdd={(urls, large) => addItemPhotos(item.id, urls.slice(0, 1), large?.slice(0, 1))}
                          label="צרף תמונת המפגע"
                        />
                      </div>
                    )}
                    <div className="ds-field">
                      <FieldLabel>תיאור המפגע</FieldLabel>
                      <Textarea
                        value={item.fieldNotes || ""}
                        onChange={(e) => updateItem(item.id, { fieldNotes: e.target.value })}
                        placeholder='לדוגמה: "אבן גדולה מונחת בשטח המיועד לקהל ומהווה מכשול וסכנת מעידה."'
                        rows={2}
                      />
                    </div>
                  </div>
                </div>
              );
            }
            // ── Element stability: dedicated element card ──
            if (report.surveyType === "element_stability") {
              const elementPhotos = itemPhotos(item);
              const elementLarge = itemPhotoLarge(item);
              // Folds like a finding: a row with what the element is and how
              // it was found, until it is tapped.
              const open = openItems.has(item.id);
              return (
                <div key={item.id} data-item-id={item.id} className="rounded-2xl border border-border border-r-4 border-r-[#0f766e] bg-card shadow-soft animate-fade-in overflow-hidden">
                  <div className={cn("px-4 pt-3 pb-2 bg-muted/30 flex items-center justify-between gap-2", open && "border-b border-border/60")}>
                    <span className="text-xs font-semibold text-muted-foreground">מס׳ סד׳ {idx + 1}</span>
                    <div className="flex items-center gap-1.5">
                      <button onClick={() => moveItem(item.id, -1)} disabled={idx === 0} className="text-muted-foreground hover:text-foreground disabled:opacity-30 text-sm px-1" aria-label="הזז למעלה">▲</button>
                      <button onClick={() => moveItem(item.id, 1)} disabled={idx === report.items.length - 1} className="text-muted-foreground hover:text-foreground disabled:opacity-30 text-sm px-1" aria-label="הזז למטה">▼</button>
                      <button onClick={() => duplicateItem(item.id)} className="text-muted-foreground hover:text-primary text-xs px-1" aria-label="שכפל">⧉</button>
                      <button onClick={() => removeItem(item.id)} className="text-muted-foreground hover:text-destructive" aria-label="מחק"><Trash2 className="h-4 w-4" /></button>
                      <button
                        type="button"
                        onClick={() => setItemOpen(item.id, !open)}
                        aria-expanded={open}
                        aria-label={open ? "סגור אלמנט" : "פתח אלמנט"}
                        className="-me-2 grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted-foreground hover:text-foreground"
                      >
                        <ChevronDown className={cn("h-5 w-5 transition-transform", open && "rotate-180")} />
                      </button>
                    </div>
                  </div>
                  {!open && (
                    <button type="button" onClick={() => setItemOpen(item.id, true)} className="block w-full bg-muted/30 px-4 pb-3 text-start">
                      <span className="line-clamp-2 text-sm font-bold leading-snug text-foreground">{item.title.trim() || "אלמנט ללא תיאור"}</span>
                      <span className="mt-1 flex items-center gap-3 text-xs text-muted-foreground">
                        <span className={cn("shrink-0 font-semibold", item.status === "non_compliant" ? "text-destructive" : "text-emerald-600")}>
                          {item.status === "non_compliant" ? "לא תקין" : "תקין"}
                        </span>
                        {elementPhotos.length > 0 && (
                          <span className="inline-flex shrink-0 items-center gap-1 tabular-nums">
                            <Camera className="h-3.5 w-3.5" aria-hidden />
                            <span className="sr-only">תמונות: </span>{elementPhotos.length}
                          </span>
                        )}
                      </span>
                    </button>
                  )}
                  {open && (
                  <div className="px-4 py-3 space-y-3">
                    <div className="ds-field">
                      <FieldLabel>תיאור האלמנט</FieldLabel>
                      <Textarea value={item.title} onChange={(e) => updateItem(item.id, { title: e.target.value })} placeholder="תיאור האלמנט שנבדק..." rows={2} />
                    </div>
                    <div className="ds-field">
                      <FieldLabel>תמונות האלמנט (אופציונלי)</FieldLabel>
                      <div className="space-y-2">
                        {elementPhotos.length > 0 && (
                          <div className={cn("grid gap-1.5", elementPhotos.length === 1 ? "grid-cols-1" : "grid-cols-2")}>
                            {elementPhotos.map((p, i) => (
                              <div key={i} className="relative">
                                <button type="button" onClick={() => setPhotoEdit({ itemId: item.id, index: i })} aria-label="עריכת התמונה" className="block w-full">
                                  <img
                                    src={p}
                                    alt={`${item.title || "אלמנט"} ${i + 1}`}
                                    className={cn(
                                      "w-full rounded-lg border border-border bg-muted",
                                      elementPhotos.length === 1 ? "max-h-64 object-contain" : "aspect-square object-cover",
                                    )}
                                  />
                                </button>
                                {elementLarge[i] && <LargePhotoBadge />}
                                <button
                                  type="button"
                                  onClick={() => removeItemPhoto(item.id, i)}
                                  className="absolute top-2 left-2 grid h-8 w-8 place-items-center rounded-full bg-background/90 text-foreground shadow-elev"
                                  aria-label="הסר תמונה"
                                >
                                  <X className="h-4 w-4" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                        {/* Append mode: every photo joins the ones already on
                            this element instead of replacing them. */}
                        <PhotoPicker
                          editable
                          allowLarge
                          compact
                          onAdd={(urls, large) => addItemPhotos(item.id, urls, large)}
                          label={elementPhotos.length ? "הוסף עוד תמונה לאלמנט זה" : "צרף תמונת האלמנט"}
                        />
                      </div>
                    </div>
                    <div className="ds-field">
                      <FieldLabel>סטטוס</FieldLabel>
                      <ChoiceGroup
                        label="סטטוס"
                        value={item.status === "compliant" || item.status === "non_compliant" ? item.status : undefined}
                        onChange={(v) => v && updateItem(item.id, { status: v })}
                        options={[
                          { value: "compliant", label: "תקין", tone: "positive" },
                          { value: "non_compliant", label: "לא תקין", tone: "negative" },
                        ] as const}
                      />
                    </div>
                    <div className="ds-field">
                      <FieldLabel>חישוב / מלל טכני (אופציונלי)</FieldLabel>
                      <Textarea value={item.fieldNotes || ""} onChange={(e) => updateItem(item.id, { fieldNotes: e.target.value })} placeholder="נוסחאות, חישובים, יחידות — כל תווי המקלדת נתמכים..." rows={3} dir="rtl" style={{ unicodeBidi: "plaintext" }} />
                    </div>
                  </div>
                  )}
                </div>
              );
            }
            const fieldPhotos = itemPhotos(item);
            const fieldLarge = itemPhotoLarge(item);
            // Accessibility survey: each finding is switched on or off for
            // this report, and only the ones switched on are printed. The
            // number is the one the finding carries in the PDF.
            const selectable = isAccessibilityReport;
            const included = isIncluded(item);
            const printedNumber = selectable
              ? report.items.slice(0, idx + 1).filter(isIncluded).length
              : idx + 1;
            // Every finding folds down to a row and opens when it is tapped.
            // One that is part of the report shows its number, its title and
            // what has been filled in so far. One not switched on in an
            // accessibility survey shows the box that switches it on and its
            // name: the template's wording, its solution and its reference
            // photos are a tap away, so that a template of twenty findings is
            // a list to choose from and not twenty screens to scroll through
            // (owner, 16.12.2026). `inReport` is what decides whether there is
            // anything to fill in; the box beside the name decides that, and
            // nothing else does.
            const inReport = !selectable || included;
            // An education finding opens onto its fields even before its box
            // is ticked — photos and text go straight in, and filling one in
            // ticks it (owner, 18.12.2026). An accessibility finding still
            // waits for its box.
            const fillable = inReport || isEduReport;
            const hasMore = opensTo(item);
            const open = hasMore && openItems.has(item.id);
            const summary = item.fieldNotes?.trim() || (fieldPhotos.length ? "" : "טרם מולא");
            return (
              <div key={item.id} data-item-id={item.id} className={cn(
                "rounded-2xl border border-border border-r-4 bg-card shadow-soft animate-fade-in overflow-hidden",
                selectable && !included ? "border-r-border" : "border-r-destructive",
              )}>

                {/* ── Template data: the finding as the template words it ── */}
                <div className={cn(
                  "px-4 bg-muted/30",
                  // A finding not switched on is a row of a list to choose
                  // from, and is no taller than what it takes to tap it.
                  inReport ? "pt-3 pb-3" : open ? "pt-1.5 pb-3" : "py-1.5",
                  open && inReport && "border-b border-border/60",
                )}>
                  <div className={cn("flex items-center gap-2", inReport && "mb-1")}>
                  {selectable ? (
                    <>
                    {/* The box says one thing only — whether the finding is in
                        the report — and is as wide as itself. The rest of the
                        row opens the finding. */}
                    <label className="-ms-2 flex min-h-[44px] shrink-0 cursor-pointer select-none items-center gap-2.5 ps-2 pe-0.5">
                      <input
                        type="checkbox"
                        checked={included}
                        onChange={(e) => {
                          updateItem(item.id, { included: e.target.checked });
                          // Switched on to be filled in, so it opens.
                          if (e.target.checked) setItemOpen(item.id, true);
                        }}
                        className="h-5 w-5 shrink-0 accent-primary"
                        aria-label={`כלול בדוח: ${findingName(item)}`}
                      />
                      {included && <span className="finding-number"><span className="sr-only">ממצא </span>{printedNumber}</span>}
                    </label>
                    {included ? (
                      // The empty stretch of the row opens the finding too (the
                      // arrow beside it is the control that says so aloud).
                      <button type="button" tabIndex={-1} aria-hidden onClick={() => setItemOpen(item.id, !open)} className="h-11 min-w-0 flex-1 cursor-pointer" />
                    ) : hasMore ? (
                      // Not switched on: the finding's own name beside the
                      // box. "לא נכלל בדוח" on every one of a template's rows
                      // said the same thing the empty box does.
                      <button
                        type="button"
                        onClick={() => setItemOpen(item.id, !open)}
                        className="min-h-[44px] min-w-0 flex-1 py-1 text-start text-sm font-bold leading-snug text-foreground"
                      >
                        {findingName(item)}
                      </button>
                    ) : (
                      <span className="min-w-0 flex-1 py-1 text-sm font-bold leading-snug text-foreground">{findingName(item)}</span>
                    )}
                    </>
                  ) : (
                    <>
                    <span className="min-w-0 flex-1"><span className="finding-number"><span className="sr-only">ממצא </span>{idx + 1}</span></span>
                    <button onClick={() => removeItem(item.id)} className="grid h-9 w-9 shrink-0 place-items-center text-muted-foreground hover:text-destructive" aria-label="מחק">
                      <Trash2 className="h-4 w-4" />
                    </button>
                    </>
                  )}
                  {hasMore && (
                  <button
                    type="button"
                    onClick={() => setItemOpen(item.id, !open)}
                    aria-expanded={open}
                    aria-label={open ? "סגור ממצא" : "פתח ממצא"}
                    className="-me-2 grid h-11 w-11 shrink-0 place-items-center rounded-full text-muted-foreground hover:text-foreground"
                  >
                    <ChevronDown className={cn("h-5 w-5 transition-transform", open && "rotate-180")} />
                  </button>
                  )}
                  </div>
                  {selectable && !included ? null : !open ? (
                    <button type="button" onClick={() => setItemOpen(item.id, true)} className="block w-full text-start">
                      <span className="block font-bold text-sm text-foreground leading-snug">{findingName(item)}</span>
                      {(summary || fieldPhotos.length > 0) && (
                        <span className="mt-1 flex items-center gap-3 text-xs text-muted-foreground">
                          {fieldPhotos.length > 0 && (
                            <span className="inline-flex shrink-0 items-center gap-1 tabular-nums">
                              <Camera className="h-3.5 w-3.5" aria-hidden />
                              <span className="sr-only">תמונות: </span>{fieldPhotos.length}
                            </span>
                          )}
                          {summary && <span className="min-w-0 truncate">{summary}</span>}
                        </span>
                      )}
                    </button>
                  ) : !item.notes ? (
                    <input
                      value={item.title}
                      onChange={(e) => updateItem(item.id, { title: e.target.value })}
                      placeholder="שם הממצא"
                      className="w-full font-bold text-sm text-foreground leading-snug bg-transparent border-b border-dashed border-muted-foreground/40 focus:border-primary focus:outline-none pb-0.5"
                    />
                  ) : (
                    <p className="font-bold text-sm text-foreground leading-snug">{item.title || "ממצא ללא כותרת"}</p>
                  )}
                  {open && item.notes && (
                    <div className="mt-2 rounded-lg bg-background/70 px-2.5 py-1.5 text-xs text-foreground/80 leading-relaxed">
                      <span className="font-semibold text-foreground">{isEduReport ? "הדרישה" : "ממצא"}: </span>{item.notes}
                    </div>
                  )}
                  {/* The solution arrives from the template, but it is what
                      the client reads and acts on, so it is edited here —
                      in place, in the box it is printed in. */}
                  {/* On a finding not switched on, an empty solution box is
                      only a box; one the template filled in is still shown,
                      and stays while it is being rewritten from nothing. */}
                  {open && (fillable || !!item.suggestedCorrection || solutionEdited === item.id) && (
                  <div className="mt-1.5 rounded-lg bg-primary/5 border border-primary/15 px-2.5 py-1.5">
                    <FieldLabel className="mb-0.5 text-primary">פתרון</FieldLabel>
                    <AutoTextarea
                      value={item.suggestedCorrection || ""}
                      onFocus={() => setSolutionEdited(item.id)}
                      onChange={(e) => updateItem(item.id, { suggestedCorrection: e.target.value || undefined })}
                      placeholder="הצעה לתיקון — אפשר לערוך או להוסיף..."
                      rows={2}
                      className="min-h-0 border-0 bg-transparent p-0 text-xs leading-relaxed text-foreground/80 shadow-none focus-visible:ring-0 focus-visible:ring-offset-0"
                    />
                  </div>
                  )}
                  {open && refPhotos.length > 0 && (
                    <div className={cn("mt-2", refPhotos.length > 1 ? "grid grid-cols-2 gap-1.5" : "")}>
                      {refPhotos.map((p, i) => (
                        <img
                          key={i}
                          src={p}
                          alt={item.referenceLabel || `פרט ${i + 1}`}
                          className="w-full max-h-24 object-contain rounded-lg border border-border bg-white"
                        />
                      ))}
                    </div>
                  )}
                </div>

                {/* ── Client-specific (editable) ── */}
                {/* A finding not switched on has nothing to fill in yet. What
                    was already filled in is kept, and shown again once it is
                    switched back on. */}
                {fillable && open && (
                <div className="px-4 py-3 space-y-3">
                  {/* A finding can carry as many photos as the consultant
                      took of it. Append mode: each one joins the others. */}
                  <div className="ds-field">
                    <FieldLabel>תמונות מצב קיים</FieldLabel>
                    <div className="space-y-2">
                      {fieldPhotos.length > 0 && (
                        <div className={cn("grid gap-1.5", fieldPhotos.length === 1 ? "grid-cols-1" : "grid-cols-2")}>
                          {fieldPhotos.map((p, i) => (
                            <div key={i} className="relative">
                              <button type="button" onClick={() => setPhotoEdit({ itemId: item.id, index: i })} aria-label="עריכת התמונה" className="block w-full">
                                <img
                                  src={p}
                                  alt=""
                                  className={cn(
                                    "w-full rounded-lg border border-border bg-muted",
                                    fieldPhotos.length === 1 ? "max-h-64 object-contain" : "aspect-square object-cover",
                                  )}
                                />
                              </button>
                              {fieldLarge[i] && <LargePhotoBadge />}
                              <button
                                type="button"
                                onClick={() => removeItemPhoto(item.id, i)}
                                className="absolute top-2 left-2 grid h-8 w-8 place-items-center rounded-full bg-background/90 text-foreground shadow-elev"
                                aria-label="הסר תמונה"
                              >
                                <X className="h-4 w-4" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                      <PhotoPicker
                        editable
                        allowLarge
                        compact
                        onAdd={(urls, large) => addItemPhotos(item.id, urls, large)}
                        label={fieldPhotos.length ? "הוסף עוד תמונה לממצא זה" : "צרף תמונה מהשטח"}
                      />
                    </div>
                  </div>

                  <div className="ds-field">
                    <FieldLabel>
                      {item.documentation ? "תיאור" : "פירוט מצב קיים"}
                    </FieldLabel>
                    <Textarea
                      value={item.fieldNotes || ""}
                      onChange={(e) => updateItem(item.id, { fieldNotes: e.target.value })}
                      placeholder={item.documentation
                        ? "תאר את המקום או האירוע שבתמונה..."
                        : "תאר את הממצא שנצפה בשטח..."}
                      rows={2}
                    />
                  </div>

                  {/* Not everything photographed on site is a fault. A stage as
                      it was built, the layout of a yard, a door that is in
                      order — they describe what was inspected. Marked this way
                      they print in their own section, with no number, no
                      status and no cost. */}
                  {report.surveyType === "general_safety" && (
                    <CheckOption
                      variant="tile"
                      checked={!!item.documentation}
                      onChange={(v) => updateItem(item.id, {
                        documentation: v ? true : undefined,
                        ...(v ? { includeInCost: false, priority: undefined } : {}),
                      })}
                    >
                      <span className="font-semibold">תיעוד, לא ליקוי</span>
                    </CheckOption>
                  )}

                  {report.surveyType && report.surveyType !== "accessibility" && (
                  <div className="flex items-center gap-2">
                    <FieldLabel className="shrink-0">קדימות</FieldLabel>
                    {([0, 1, 2] as const).map((p) => (
                      <button
                        key={p}
                        onClick={() => updateItem(item.id, { priority: item.priority === p ? undefined : p })}
                        className={cn(
                          "h-8 w-10 rounded-lg text-xs font-bold border-2 transition-colors",
                          p === 0
                            ? item.priority === 0 ? "bg-red-500 text-white border-red-500" : "bg-red-100 text-red-600 border-red-400"
                            : p === 1
                            ? item.priority === 1 ? "bg-orange-400 text-white border-orange-400" : "bg-orange-100 text-orange-600 border-orange-400"
                            : item.priority === 2 ? "bg-yellow-400 text-white border-yellow-400" : "bg-yellow-100 text-yellow-600 border-yellow-400"
                        )}
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                  )}

                  {report.surveyType !== "general_safety" && (
                  <div className="flex flex-wrap items-center gap-2">
                    <FieldLabel className="shrink-0">מחיר יחידה (₪)</FieldLabel>
                    <Input
                      type="number"
                      inputMode="numeric"
                      value={item.estimatedCost || ""}
                      onFocus={selectOnFocus}
                      onChange={(e) => updateItem(item.id, { estimatedCost: Number(e.target.value) || 0 })}
                      className="h-9 w-24 min-w-0"
                      placeholder="0"
                    />
                    <FieldLabel className="shrink-0">כמות</FieldLabel>
                    <Input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      value={item.quantity ?? 1}
                      onFocus={selectOnFocus}
                      onChange={(e) => updateItem(item.id, { quantity: Math.max(1, Number(e.target.value) || 1) })}
                      className="h-9 w-16 min-w-0"
                      placeholder="1"
                    />
                    {(item.quantity ?? 1) > 1 && item.estimatedCost > 0 && (
                      <span className="ds-hint">
                        = ₪{(item.estimatedCost * (item.quantity ?? 1)).toLocaleString()}
                      </span>
                    )}
                    <label className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground cursor-pointer select-none min-h-[44px]">
                      <input
                        type="checkbox"
                        checked={!!item.includeInCost}
                        onChange={(e) => updateItem(item.id, { includeInCost: e.target.checked })}
                        className="h-4 w-4 accent-primary"
                      />
                      כלול באומדן
                    </label>
                  </div>
                  )}
                </div>
                )}

              </div>
            );
          };

          // ── בקר בטיחות: the form's topics, each line with its findings ──
          if (report.surveyType === "safety_controller") {
            const row = (item: ChecklistItem, extra: boolean) => (
              <div key={item.id} data-item-id={item.id} className="space-y-2">
                {extra ? (
                  <div className="flex items-center gap-2">
                    <Input
                      value={item.title}
                      onChange={(e) => updateItem(item.id, { title: e.target.value })}
                      placeholder="נושא"
                      className="h-9 flex-1 text-sm font-semibold"
                    />
                    <button onClick={() => removeItem(item.id)} className="text-muted-foreground hover:text-destructive" aria-label="מחק נושא"><Trash2 className="h-4 w-4" /></button>
                  </div>
                ) : (
                  <p className="text-sm font-semibold leading-snug">{item.title}</p>
                )}
                <ChoiceGroup
                  clearable
                  label="מצב"
                  value={safetyControllerStatus(item)}
                  onChange={(v) => updateItem(item.id, { status: v ?? "pending" })}
                  options={[
                    { value: "compliant", label: SAFETY_CONTROLLER_STATUS.compliant, tone: "positive" },
                    { value: "non_compliant", label: SAFETY_CONTROLLER_STATUS.non_compliant, tone: "negative" },
                  ] as const}
                />
                <AutoTextarea
                  value={item.fieldNotes || ""}
                  onChange={(e) => updateItem(item.id, { fieldNotes: e.target.value })}
                  placeholder="ממצאים"
                  rows={1}
                  // One line until something is written; it grows with the text.
                  className="min-h-10 text-sm"
                />
                <PhotoStrip
                  photos={itemPhotos(item)}
                  large={itemPhotoLarge(item)}
                  alt={item.title || "נושא"}
                  onAdd={(urls) => addItemPhotos(item.id, urls)}
                  onEdit={(i) => setPhotoEdit({ itemId: item.id, index: i })}
                  onRemove={(i) => removeItemPhoto(item.id, i)}
                />
              </div>
            );
            const extras = safetyControllerExtras(report.items);
            return (
              <>
                {safetyControllerGroups(report.items).map((g, gi) => (
                  <Section key={`${gi}-${g.topic}`} title={g.topic} bodyClassName="space-y-5">
                    {g.items.map((it) => row(it, false))}
                  </Section>
                ))}
                <Section title="נושאים נוספים" bodyClassName="space-y-5">
                  {extras.map((it) => row(it, true))}
                  <button
                    type="button"
                    onClick={() => editReport((r) => (r ? { ...r, items: [...r.items, safetyControllerExtraItem()] } : r))}
                    className="w-full rounded-md border border-dashed border-border py-2 text-xs font-semibold text-muted-foreground hover:border-primary/50 hover:text-primary"
                  >
                    + הוסף נושא
                  </button>
                </Section>
              </>
            );
          }

          if (report.surveyType !== "bus_stop_accessibility") return report.items.map((item, idx) => renderItem(item, idx));

          // ── Bus stop: each stop — its details, then its rows ──
          const stops = busStops(report);
          const many = stops.length > 1;
          // After a final PDF (Workers): the first stop's address and those of
          // the stops in the PDF are fixed, and so is the report's name, which
          // is otherwise rebuilt from the stops' numbers and addresses.
          const stopAddressFixed = (stopId: string | undefined) =>
            identityLock && (stopId === undefined || lockedStops.includes(stopId));
          const editStop = (stopId: string | undefined, patch: BusStopPatch) => {
            if (stopAddressFixed(stopId) && "address" in patch) {
              toast.info("כתובות התחנות נעולות לאחר הפקת PDF סופי");
              const { address: _fixed, ...rest } = patch;
              if (Object.keys(rest).length === 0) return;
              patch = rest;
            }
            editReport((r) => {
              if (!r) return r;
              const next = updateBusStop(r, stopId, patch);
              return identityLock ? { ...next, placeName: r.placeName } : next;
            });
          };
          return (
            <>
              {stops.map((stop, si) => {
                const name = `תחנה ${si + 1}`;
                const removeStop = () => {
                  const label = [name, stop.number?.trim() && `(מס׳ ${stop.number.trim()})`].filter(Boolean).join(" ");
                  if (!window.confirm(`למחוק את ${label} וכל הסעיפים והתמונות שלה?`)) return;
                  editReport((r) => (r && stop.id ? removeBusStop(r, stop.id) : r));
                };
                return (
                  <div key={stop.id ?? "first"} data-bus-stop={stop.id ?? "first"} className="ds-stack">
                    <Section
                      title={many ? `${name} — פרטי התחנה` : "פרטי התחנה"}
                      actions={stop.id && !stopAddressFixed(stop.id) ? <SectionAction icon={Trash2} onClick={removeStop}>הסר תחנה</SectionAction> : undefined}
                    >
                      <Field label="מס׳ התחנה">
                        <Input
                          value={stop.number || ""}
                          onChange={(e) => editStop(stop.id, { number: e.target.value })}
                          inputMode="numeric" dir="ltr" autoComplete="off"
                        />
                      </Field>
                      <Field label="סוג התחנה">
                        <ChoiceGroup
                          layout="wrap"
                          clearable
                          label="סוג התחנה"
                          value={stop.type}
                          onChange={(v) => editStop(stop.id, { type: v })}
                          options={(Object.entries(BUS_STOP_TYPES) as [keyof typeof BUS_STOP_TYPES, string][])
                            .map(([value, label]) => ({ value, label }))}
                        />
                        {stop.type === "other" && (
                          <Input className="mt-2" value={stop.typeOther || ""} onChange={(e) => editStop(stop.id, { typeOther: e.target.value })} placeholder="פרט..." />
                        )}
                      </Field>
                      <Field label="כתובת התחנה">
                        <Input
                          readOnly={stopAddressFixed(stop.id)} data-locked={stopAddressFixed(stop.id) || undefined}
                          value={stop.address || ""}
                          onChange={(e) => editStop(stop.id, { address: e.target.value })}
                          placeholder="רחוב, מספר, עיר" autoComplete="street-address"
                        />
                      </Field>
                    </Section>

                    <SectionHeading count={stop.items.length} className="pt-2">
                      {/* The stop's name first, so the count after it is not
                          read as part of the number: "תחנה 1: סעיפי הבדיקה 7". */}
                      {many ? `${name}: סעיפי הבדיקה` : "חוות הדעת — סעיפי הבדיקה"}
                    </SectionHeading>
                    {stop.items.map((item, i) => renderItem(item, i, stop.items.length))}
                    <Button onClick={() => editReport((r) => (r ? addBusStopRow(r, stop.id) : r))} variant="outline" className="w-full gap-2 rounded-md border-primary/60 font-bold text-primary hover:bg-primary/10 hover:text-primary">
                      <Plus className="h-4 w-4" /> {many ? `סעיף נוסף ל${name}` : "סעיף נוסף"}
                    </Button>
                  </div>
                );
              })}

              {/* Another stop of the same tour: its own number, type, address
                  and table, the same requirements as the first, and the
                  tour's date, escorts and inspector. */}
              <Button
                onClick={() => {
                  editReport((r) => (r ? addBusStop(r, reportSettings) : r));
                  // Bring the new stop's details into view, ready to type.
                  setTimeout(() => {
                    const all = document.querySelectorAll<HTMLElement>("[data-bus-stop]");
                    all[all.length - 1]?.scrollIntoView({ behavior: "smooth", block: "start" });
                  }, 50);
                }}
                className="w-full gap-2 rounded-md font-bold"
              >
                <Plus className="h-4 w-4" /> הוסף תחנה
              </Button>
            </>
          );
          })()}

          {/* Risk surveys had no way to add a hazard at all: every one of
              them had to arrive as a photograph, so a hazard noticed without
              a camera to hand could not be written down. */}
          {report.surveyType !== "bus_stop_accessibility" && report.surveyType !== "safety_controller" && (
          <Button onClick={() => { setFindingQuery(""); addItem(); }} variant="outline" className="w-full gap-2 rounded-md border-primary/60 font-bold text-primary hover:bg-primary/10 hover:text-primary">
            <Plus className="h-4 w-4" /> {report.surveyType === "element_stability"
              ? "אלמנט חדש"
              : report.surveyType === "risk_survey" ? "מפגע חדש"
              : "ממצא חדש"}
          </Button>
          )}

          {/* Bus stop: anything the rows above do not say, printed under the table. */}
          {report.surveyType === "bus_stop_accessibility" && (
            <Section title="הערות (אופציונלי)">
              <Textarea
                value={report.generalNotes || ""}
                onChange={(e) => update({ generalNotes: e.target.value })}
                rows={3}
                placeholder="יודפסו מתחת לטבלת חוות הדעת"
              />
            </Section>
          )}

          {report.surveyType !== "element_stability" && report.surveyType !== "risk_survey" && report.surveyType !== "general_safety" && report.surveyType !== "bus_stop_accessibility" && report.surveyType !== "safety_controller" && (
          <div className="editor-total rounded-2xl bg-primary text-primary-foreground p-4 shadow-glow">
            <div className="flex items-center justify-between">
              <span className="text-sm opacity-90">אומדן תיקונים כולל</span>
              <strong className="text-xl">{formatCurrency(totalCost)}</strong>
            </div>
          </div>
          )}
          </div>
          )}

          {/* The closing part of the report — and, for a type with no step
              of its own for it, the foot of its last step. */}
          {showStep(closingStep) && (
          <div className="ds-stack editor-step-body">
          {/* Form 8 — חלק ג' (חוות הדעת), חלק ד' (14 דרישות), חלק ה' (אישור בעל העסק) */}
          {report.surveyType === "accessibility_form_8" && (() => {
            const requirements = report.form8Requirements?.length
              ? report.form8Requirements
              : Array.from({ length: 14 }, (_, i) => ({ id: i + 1, response: "" }));
            // Rows 5, 6 and 7 are counted from the viewing positions, so a new
            // count typed in row 4 rewrites them (lib/form8-derived). The
            // audience figure in חלק א' fills rows 3–7 the same way.
            const setRequirement = (id: number, response: string) =>
              update({ form8Requirements: withForm8Requirement(report, id, response).form8Requirements });
            return (
              <>
                <Section title="חלק ג' — חוות הדעת" bodyClassName="space-y-3">
                  <Field label="בחוות דעת זו אני">
                    <ChoiceGroup
                    label="חוות הדעת"
                    value={report.form8Approval ?? "approved"}
                    onChange={(v) => v && update({ form8Approval: v })}
                    options={[
                      { value: "approved", label: "מאשר/ת", tone: "positive" },
                      { value: "not_approved", label: "לא מאשר/ת", tone: "negative" },
                    ] as const}
                    />
                  </Field>
                  <div className="space-y-3">
                    <CheckOption checked={!!report.form8BuildingApproved} onChange={(v) => update({ form8BuildingApproved: v })}>
                      הוראות הנגישות החלות על העסק מכוח תקנות הנגישות לבניין קיים/חדש מתקיימות.
                    </CheckOption>
                    <CheckOption checked={!!report.form8ServiceApproved} onChange={(v) => update({ form8ServiceApproved: v })}>
                      הוראות הנגישות החלות על העסק מכוח תקנות הנגישות לשירות מתקיימות.
                    </CheckOption>
                  </div>
                  <Field label="יום הכרת הנתונים">
                    <DateInput value={report.form8InspectionDataDate || ""} onChange={(v) => update({ form8InspectionDataDate: v })} />
                  </Field>
                  <Field label="תאריך חוות הדעת (ליד חתימת המורשה)">
                    <DateInput value={report.form8OpinionDate || ""} onChange={(v) => update({ form8OpinionDate: v })} />
                  </Field>
                </Section>

                <Section title="חלק ד' — התאמות נגישות בבניין קיים שאינן באחריות בעל העסק" bodyClassName="space-y-2">
                  <p className="ds-hint">
                    יש למלא רק עבור עסק בבניין ציבורי קיים שהיתר הקמתו הוגש לפני 1.8.2009. יש להזין את התייחסותך לכל סעיף.
                  </p>
                  {requirements.map((req, i) => {
                    // Rows 4 and 5 carry the reference table from the source
                    // DOCX, shown beside the figure calculated from it so the
                    // מורשה can check the row and overrule it.
                    const def = FORM8_REQUIREMENTS[i];
                    return (
                    <div key={req.id} className="rounded-xl border border-border bg-background p-3 space-y-2">
                      <div className="ds-field-label flex items-start gap-2">
                        <span className="shrink-0 text-muted-foreground">{i + 1}.</span>
                        <span>{def?.label}</span>
                      </div>

                      {/* Row 3's scale is the one the consultant has to work
                          from to fix a quantity, and it lives in the row's own
                          standard text — printed in the report but, until now,
                          invisible while filling the report in. Shown here for
                          reading only; the report itself is unchanged. */}
                      {req.id === 3 && def?.staticText?.length ? (
                        <div className="rounded-lg border border-primary/20 bg-primary-soft/40 p-2.5" dir="rtl">
                          <div className="text-[11px] font-bold text-primary">נוסח הסעיף בתקן — לקביעת הכמות</div>
                          <div className="mt-1.5 space-y-0.5 text-xs leading-relaxed text-foreground">
                            {def.staticText.map((line, li) => (
                              <div key={li} style={{ unicodeBidi: "plaintext" }}>{line}</div>
                            ))}
                          </div>
                        </div>
                      ) : null}

                      {def?.image && (
                        <button
                          type="button"
                          onClick={() => setTableZoom({ src: def.image!, label: def.label })}
                          className="block w-full rounded-lg border border-primary/20 bg-primary-soft/40 p-2 text-right"
                          aria-label={`הגדל את טבלת ${def.label}`}
                        >
                          <img src={def.image} alt={`טבלת ${def.label} מתוך התקן`} className="w-full rounded bg-white" />
                          <span className="ds-hint mt-1 block">טבלת התקן — הקש להגדלה</span>
                        </button>
                      )}


                      <Textarea
                        value={req.response}
                        onChange={(e) => setRequirement(req.id, e.target.value)}
                        rows={2}
                        placeholder="הדרישה עבור עסק זה..."
                        className="text-sm"
                      />
                      {req.id === 4 && (
                        <p className="ds-hint">
                          המספר מחושב ממספר המשתתפים שבחלק א', ואפשר לתקן אותו כאן. מספר העמדות שכתוב כאן ממלא את סעיף 5 (תאים נגישים), סעיף 6 (מושבים מותאמים) וסעיף 7 (חניות נגישות). שינוי המספר כאן מעדכן אותם מחדש — עריכה ידנית שלהם נשמרת עד לשינוי הבא.
                        </p>
                      )}
                    </div>
                    );
                  })}
                </Section>

                <Section title="אישור בעל העסק לעניין העברת הרשימה לחייב" bodyClassName="space-y-3">
                  <Field label="שם בעל העסק (החתום)">
                    <Input
                      value={report.form8OwnerDeclarationName ?? report.form8BusinessOwnerName ?? ""}
                      onChange={(e) => update({ form8OwnerDeclarationName: e.target.value })}
                    />
                  </Field>
                  <Field label="חתימת בעל העסק (אופציונלי)">
                    <PhotoPicker value={report.form8OwnerSignature} onChange={(u) => update({ form8OwnerSignature: u })} aspect="video" lineArt label="העלה חתימה" />
                  </Field>
                  <Field label="תאריך חתימת בעל העסק (אופציונלי)">
                    <DateInput value={report.form8OwnerSignatureDate || ""} onChange={(v) => update({ form8OwnerSignatureDate: v })} />
                  </Field>
                </Section>
              </>
            );
          })()}

          {/* טופס 8ב — חלק ג' (חוות הדעת), חלק ד' (התאמות שאינן באחריות בעל
              העסק) and the owner's declaration that follows it. */}
          {report.surveyType === "accessibility_form_8b" && (() => {
            const rows = report.form8bAdjustments ?? [];
            const setRow = (id: string, patch: Partial<{ description: string; clause: string }>) =>
              update({ form8bAdjustments: rows.map((r) => (r.id === id ? { ...r, ...patch } : r)) });
            return (
              <>
                <Section title="חלק ג' — חוות הדעת" bodyClassName="space-y-3">
                  <p className="ds-hint">בחוות דעת זו אני מאשר/ת כי מתקיימות בעסק:</p>
                  <div className="space-y-3">
                    <CheckOption checked={!!report.form8BuildingApproved} onChange={(v) => update({ form8BuildingApproved: v })}>
                      הוראות הנגישות החלות על העסק מכוח תקנות הנגישות לבניין קיים/ תקנות הנגישות לבניין חדש.
                    </CheckOption>
                    <CheckOption checked={!!report.form8ServiceApproved} onChange={(v) => update({ form8ServiceApproved: v })}>
                      הוראות הנגישות החלות על העסק מכוח תקנות הנגישות לשירות.
                    </CheckOption>
                  </div>
                  <FieldPair>
                    <Field label="יום הביקור במקום">
                      <DateInput value={report.surveyDate} onChange={(v) => update({ surveyDate: v })} />
                    </Field>
                    <Field label="תאריך (ליד חתימת המורשה)">
                      <DateInput value={report.form8OpinionDate || report.surveyDate || ""} onChange={(v) => update({ form8OpinionDate: v })} />
                    </Field>
                  </FieldPair>
                </Section>

                <Section title="חלק ד' — התאמות נגישות בבניין קיים שאינן באחריות בעל העסק" bodyClassName="space-y-2">
                  <p className="ds-hint">
                    רק לעסק בבניין ציבורי קיים שבקשה להיתר להקמתו הוגשה לפני 1.8.2009. בלי שורות — הטבלה מודפסת עם "אין הערות".
                  </p>
                  {rows.map((row, i) => (
                    <div key={row.id} className="rounded-xl border border-border bg-background p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="ds-field-label">{i + 1}.</span>
                        <button
                          onClick={() => update({ form8bAdjustments: rows.filter((r) => r.id !== row.id) })}
                          className="text-muted-foreground hover:text-destructive" aria-label="מחק שורה"
                        ><Trash2 className="h-4 w-4" /></button>
                      </div>
                      <Field label="התאמת הנגישות שלא בוצעה">
                        <Textarea value={row.description} onChange={(e) => setRow(row.id, { description: e.target.value })} rows={2} />
                      </Field>
                      <Field label="מס' הסעיף בתקנות">
                        <Input value={row.clause} onChange={(e) => setRow(row.id, { clause: e.target.value })} />
                      </Field>
                    </div>
                  ))}
                  <Button
                    variant="outline" className="w-full"
                    onClick={() => update({ form8bAdjustments: [...rows, { id: uuid(), description: "", clause: "" }] })}
                  >
                    <Plus className="h-4 w-4" /> הוסף התאמה
                  </Button>
                </Section>

                <Section title="אישור בעל העסק לעניין העברת הרשימה לחייב" bodyClassName="space-y-3">
                  <Field label="שם בעל העסק (החתום)">
                    <Input
                      value={report.form8OwnerDeclarationName ?? ""}
                      onChange={(e) => update({ form8OwnerDeclarationName: e.target.value })}
                      placeholder="ריק — יודפס קו למילוי ביד"
                    />
                  </Field>
                  <Field label="חתימת בעל העסק (אופציונלי)">
                    <PhotoPicker value={report.form8OwnerSignature} onChange={(u) => update({ form8OwnerSignature: u })} aspect="video" label="העלה חתימה" />
                  </Field>
                  <Field label="תאריך חתימת בעל העסק (אופציונלי)">
                    <DateInput value={report.form8OwnerSignatureDate || ""} onChange={(v) => update({ form8OwnerSignatureDate: v })} />
                  </Field>
                </Section>
              </>
            );
          })()}

          {/* נספח ב' משטרה — sections ג', ד', ו' and ז' of the form. Section ה'
              and the stamp come from the author's הגדרות; see lib/police-annex. */}
          {report.surveyType === "police_annex_a" && (
            <>
              <Section title="ג. אישור תוכנית">
                <Field label="מספר התכנית">
                  <Input value={report.policePlanNumber || ""} onChange={(e) => update({ policePlanNumber: e.target.value })} dir="ltr" />
                </Field>
              </Section>
              <Section title="ד. אישור ביצוע">
                <Field label="תפוסת קהל מאושרת (אנשים)">
                  <Input value={report.policeCapacity || ""} onChange={(e) => update({ policeCapacity: e.target.value })} dir="ltr" inputMode="numeric" />
                </Field>
              </Section>
              <Section title="ו. תוקף האישור">
                <FieldPair>
                  <Field label="תוקף האישור">
                    <Input value={report.policeValidity || ""} onChange={(e) => update({ policeValidity: e.target.value })} placeholder="לדוגמה: 20.12.2027" />
                  </Field>
                  <Field label="עד השעה (לא חובה)">
                    <Input type="time" value={report.policeValidityHour || ""} onChange={(e) => update({ policeValidityHour: e.target.value || undefined })} dir="ltr" />
                  </Field>
                </FieldPair>
              </Section>
              <Section title="ז. הבדיקה">
                <FieldPair>
                  <Field label="תאריך הבדיקה">
                    <DateInput value={report.surveyDate} onChange={(v) => update({ surveyDate: v })} />
                  </Field>
                  <Field label="שעת הבדיקה">
                    <Input type="time" value={report.policeInspectionTime || ""} onChange={(e) => update({ policeInspectionTime: e.target.value })} dir="ltr" />
                  </Field>
                </FieldPair>
              </Section>
              <Section title="עמוד 2 — תיק שטח">
                <CheckOption checked={!report.policeFieldFileOff} onChange={(v) => update({ policeFieldFileOff: v ? undefined : true })}>
                  לצרף את עמוד "תיק שטח" ריק (ממולא ע"י בעל/מנהל העסק)
                </CheckOption>
              </Section>
              <Hint>פרטי מהנדס / הנדסאי (סעיף ה'), והחותמת, נלקחים מההגדרות של כותב הדוח.</Hint>
            </>
          )}

          {/* קונסטרוקציה- חוות רונית — the blanks of the venue's form, in the
              order the form prints them. The wording itself is fixed; see
              lib/ronit-farm. */}
          {report.surveyType === "construction_ronit_farm" && (() => {
            const text = ronitText(report);
            const validity = ronitValidity(report);
            const rows = report.ronitElements ?? [];
            return (
              <>
                <Section title="אישור תוכניות">
                  <Field label="התנאים של נותן האישור המשטרתי נקבעו ביום">
                    <DateInput value={report.ronitPoliceTermsDate || ""} onChange={(v) => update({ ronitPoliceTermsDate: v })} />
                  </Field>
                  <Field label="מספר העסק (לא חובה)">
                    <Input value={report.ronitBusinessNumber || ""} onChange={(e) => update({ ronitBusinessNumber: e.target.value })} dir="ltr" />
                    <Hint>ריק — יודפס "ואשר מספרו הינו –", כמו בטופס.</Hint>
                  </Field>
                </Section>

                <Section title="אישור ביצוע" bodyClassName="space-y-3">
                  <Field label="תפוסת קהל מותרת (איש)">
                    <Input value={report.ronitCapacity || ""} onChange={(e) => update({ ronitCapacity: e.target.value })} dir="ltr" inputMode="numeric" />
                    <Hint>מודפסת בשני המקומות בדוח: ברשימת הנושאים ובסעיף האחרון.</Hint>
                  </Field>
                  {/* The two approvals: not relevant unless said otherwise. The
                      tick beside each in the report follows the answer. */}
                  {([
                    { which: "electrician", label: "אישור חשמלאי מוסמך / מהנדס חשמל", statusKey: "ronitElectricianStatus", numberKey: "ronitElectricianApproval" },
                    { which: "gas", label: "אישור טכנאי גז", statusKey: "ronitGasStatus", numberKey: "ronitGasApproval" },
                  ] as const).map(({ which, label, statusKey, numberKey }) => {
                    const a = ronitApproval(report, which);
                    return (
                      <Field key={which} label={label}>
                        <ChoiceGroup
                          layout="wrap"
                          label={label}
                          value={a.status}
                          onChange={(v) => v && update({ [statusKey]: v })}
                          options={(Object.keys(RONIT_APPROVAL_STATUS_LABELS) as RonitApprovalStatus[]).map((s) => ({ value: s, label: RONIT_APPROVAL_STATUS_LABELS[s] }))}
                        />
                        {a.status === "number" && (
                          <Input className="mt-2" value={report[numberKey] || ""} onChange={(e) => update({ [numberKey]: e.target.value })} placeholder="מספר האישור" dir="ltr" />
                        )}
                      </Field>
                    );
                  })}
                  <div className="space-y-2">
                    <FieldLabel>הנושאים שהאישור מתייחס אליהם</FieldLabel>
                    {text.topics.map((t, i) => (
                      <CheckOption
                        key={i}
                        checked={t.checked}
                        disabled={i === RONIT_ELECTRICIAN_TOPIC || i === RONIT_GAS_TOPIC}
                        onChange={(v) => update(ronitTopicPatch(report, i, v))}
                      >
                        {i + 1}. {t.text}
                      </CheckOption>
                    ))}
                    <Hint>הסימון בסעיפים 10 ו-11 נקבע לפי מצב האישור שנבחר למעלה.</Hint>
                  </div>
                </Section>

                <Section title="המבנים ההנדסיים והתוספות שנבדקו" bodyClassName="space-y-2">
                  {rows.map((row, i) => {
                    const setRow = (next: RonitElement) => update({ ronitElements: rows.map((r) => (r.id === row.id ? next : r)) });
                    const photos = row.photos ?? [];
                    return (
                    <div key={row.id} className="space-y-2 rounded-xl border border-border bg-background p-3">
                      <div className="flex items-center gap-2">
                        <span className="w-5 shrink-0 text-xs font-bold text-muted-foreground">{i + 1}.</span>
                        <Input
                          value={row.text}
                          onChange={(e) => setRow({ ...row, text: e.target.value })}
                          placeholder="לדוגמה: במה, גגון, טריבונה"
                          className="flex-1"
                        />
                        <button
                          onClick={() => update({ ronitElements: rows.filter((r) => r.id !== row.id) })}
                          className="text-muted-foreground hover:text-destructive" aria-label="מחק אלמנט"
                        ><Trash2 className="h-4 w-4" /></button>
                      </div>
                      <AutoTextarea
                        value={row.details ?? ""}
                        onChange={(e) => setRow({ ...row, details: e.target.value || undefined })}
                        placeholder="פירוט על האלמנט (לא חובה)"
                        rows={2} className="text-sm" dir="rtl" style={{ unicodeBidi: "plaintext" }}
                      />
                      {/* Each photograph with the note that prints under it. */}
                      {photos.map((src, j) => (
                        <div key={j} className="flex items-start gap-2">
                          {/* Tap to mark it up, crop it, or enlarge it in the report. */}
                          <button type="button" onClick={() => setRonitPhotoEdit({ elementId: row.id, index: j })} aria-label="עריכת התמונה" className="relative block shrink-0">
                            <img src={src} alt={`${row.text || "אלמנט"} ${j + 1}`} className="h-20 w-20 rounded-lg border border-border bg-muted object-cover" />
                            {row.photoLarge?.[j] && <LargePhotoBadge />}
                          </button>
                          <AutoTextarea
                            value={row.photoNotes?.[j] ?? ""}
                            onChange={(e) => setRow(setRonitElementPhotoNote(row, j, e.target.value))}
                            placeholder="פירוט על התמונה (לא חובה)"
                            rows={2} className="flex-1 text-sm" dir="rtl" style={{ unicodeBidi: "plaintext" }}
                          />
                          <button
                            type="button"
                            onClick={() => setRow(removeRonitElementPhoto(row, j))}
                            className="pt-1 text-muted-foreground hover:text-destructive" aria-label="הסר תמונה"
                          ><X className="h-4 w-4" /></button>
                        </div>
                      ))}
                      <div className="flex items-center gap-2">
                        <PhotoStrip
                          photos={[]}
                          alt={row.text || "אלמנט"}
                          onAdd={(urls) => setRow(addRonitElementPhotos(row, urls))}
                          onEdit={() => {}}
                          onRemove={() => {}}
                        />
                        <span className="ds-hint">{photos.length ? "הוסף תמונה נוספת" : "צלם או צרף תמונות"}</span>
                      </div>
                    </div>
                    );
                  })}
                  <Button
                    variant="outline" className="w-full"
                    onClick={() => update({ ronitElements: [...rows, { id: uuid(), text: "" }] })}
                  >
                    <Plus className="h-4 w-4" /> הוסף אלמנט
                  </Button>
                  <Hint>אלמנט ריק לגמרי אינו מודפס. התמונות והפירוט מודפסים מתחת לשם האלמנט. לחיצה על תמונה פותחת עריכה והגדלה בדוח.</Hint>
                </Section>

                <Section title="תוקף" bodyClassName="space-y-3">
                  <Field label="תפוסת קהל על הבמה (איש)">
                    <Input value={report.ronitStageCapacity || ""} onChange={(e) => update({ ronitStageCapacity: e.target.value })} dir="ltr" inputMode="numeric" />
                  </Field>
                  <FieldPair>
                    <Field label="תוקף הבדיקה — לתאריכים">
                      <Input value={report.ronitValidDates || ""} onChange={(e) => update({ ronitValidDates: e.target.value })} placeholder="לדוגמה: 14.12.2026 – 15.12.2026" />
                    </Field>
                    <Field label="ועד לשעה">
                      <Input type="time" value={report.ronitValidUntilHour || ""} onChange={(e) => update({ ronitValidUntilHour: e.target.value })} dir="ltr" />
                    </Field>
                  </FieldPair>
                  <Hint>
                    {validity.approval
                      ? `"תוקף האישור" בעמוד הראשון יודפס לפי אותו תוקף: ${validity.approval}.`
                      : `"תוקף האישור" בעמוד הראשון מודפס לפי אותו תוקף.`}
                  </Hint>
                </Section>
                <Hint>פרטי יועץ הבטיחות (שם, ת"ז, נייד), המקצוע והחותמת נלקחים מההגדרות של כותב הדוח.</Hint>
              </>
            );
          })()}

          {/* מתקן משחקים- ת"י 1498 — the blanks of the certificate, in the
              order it prints them. The wording itself is fixed; see
              lib/playground. */}
          {report.surveyType === "playground_1498" && (() => {
            const parts = playParts(report);
            const facilities = report.playFacilities ?? [];
            const defects = report.playDefects ?? [];
            const hasDefects = playDefectRows(report).length > 0;
            type PhotoRow = { id: string; text: string; photos?: string[]; photoNotes?: string[]; photoLarge?: boolean[] };
            // The photographs of a facility or of a defect, each with the
            // note that prints under it.
            const photoRows = <T extends PhotoRow>(row: T, list: "playFacilities" | "playDefects", setRow: (next: T) => void, alt: string) => (
              <>
                {(row.photos ?? []).map((src, j) => (
                  <div key={j} className="flex items-start gap-2">
                    <button type="button" onClick={() => setRonitPhotoEdit({ elementId: row.id, index: j, list })} aria-label="עריכת התמונה" className="relative block shrink-0">
                      <img src={src} alt={`${alt} ${j + 1}`} className="h-20 w-20 rounded-lg border border-border bg-muted object-cover" />
                      {row.photoLarge?.[j] && <LargePhotoBadge />}
                    </button>
                    <AutoTextarea
                      value={row.photoNotes?.[j] ?? ""}
                      onChange={(e) => setRow(setRonitElementPhotoNote(row, j, e.target.value))}
                      placeholder="פירוט על התמונה (לא חובה)"
                      rows={2} className="flex-1 text-sm" dir="rtl" style={{ unicodeBidi: "plaintext" }}
                    />
                    <button
                      type="button"
                      onClick={() => setRow(removeRonitElementPhoto(row, j))}
                      className="pt-1 text-muted-foreground hover:text-destructive" aria-label="הסר תמונה"
                    ><X className="h-4 w-4" /></button>
                  </div>
                ))}
                <div className="flex items-center gap-2">
                  <PhotoStrip
                    photos={[]}
                    alt={alt}
                    onAdd={(urls) => setRow(addRonitElementPhotos(row, urls))}
                    onEdit={() => {}}
                    onRemove={() => {}}
                  />
                  <span className="ds-hint">{row.photos?.length ? "הוסף תמונה נוספת" : "צלם או צרף תמונות"}</span>
                </div>
              </>
            );
            return (
              <>
                <Section title="מהות הבדיקה" bodyClassName="space-y-2">
                  <FieldLabel>חלקי התקן ת"י 1498 שלפיהם נבדקו המתקנים</FieldLabel>
                  {PLAY_PARTS.map((p) => (
                    <CheckOption key={p.part} checked={parts.includes(p.part)} onChange={(v) => update(playPartPatch(report, p.part, v))}>
                      חלק {p.part} – {p.title.replace("מתקני משחקים: ", "")}
                    </CheckOption>
                  ))}
                  <Hint>סמן את החלקים שסוג המתקן שלהם קיים בסניף. רק החלקים שסומנו מודפסים בתעודה.</Hint>
                </Section>

                <Section title="תיאור המתקנים" bodyClassName="space-y-2">
                  {facilities.map((row, i) => {
                    const setRow = (next: typeof row) => update({ playFacilities: facilities.map((r) => (r.id === row.id ? next : r)) });
                    return (
                      <div key={row.id} className="space-y-2 rounded-xl border border-border bg-background p-3">
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-bold">מתקן מס' {i + 1}</span>
                          <button
                            onClick={() => update({ playFacilities: facilities.filter((r) => r.id !== row.id) })}
                            className="text-muted-foreground hover:text-destructive" aria-label="מחק מתקן"
                          ><Trash2 className="h-4 w-4" /></button>
                        </div>
                        <AutoTextarea
                          value={row.text}
                          onChange={(e) => setRow({ ...row, text: e.target.value })}
                          placeholder={"תיאור המתקן. לדוגמה:\nמתקן רב מרחב עשוי ממתכת"}
                          rows={2} className="text-sm" dir="rtl" style={{ unicodeBidi: "plaintext" }}
                        />
                        <AutoTextarea
                          value={row.details ?? ""}
                          onChange={(e) => setRow({ ...row, details: e.target.value || undefined })}
                          placeholder={"מרכיבי המתקן, כל אחד בשורה. לדוגמה:\nקומה ראשונה:\nמגלשות\nקיר טיפוס"}
                          rows={4} className="text-sm" dir="rtl" style={{ unicodeBidi: "plaintext" }}
                        />
                        {photoRows(row, "playFacilities", setRow, `מתקן ${i + 1}`)}
                      </div>
                    );
                  })}
                  <Button
                    variant="outline" className="w-full"
                    onClick={() => update({ playFacilities: [...facilities, { id: uuid(), text: "" }] })}
                  >
                    <Plus className="h-4 w-4" /> הוסף מתקן
                  </Button>
                  <Hint>שורה שמסתיימת בנקודתיים (למשל "קומה ראשונה:") מודפסת ככותרת מודגשת. לחיצה על תמונה פותחת עריכה והגדלה בדוח.</Hint>
                </Section>

                <Section title="טבלת סיווג הפגמים" bodyClassName="space-y-2">
                  {defects.map((row, i) => {
                    const setRow = (next: typeof row) => update({ playDefects: defects.map((r) => (r.id === row.id ? next : r)) });
                    return (
                      <div key={row.id} className="space-y-2 rounded-xl border border-border bg-background p-3">
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-bold">פגם {i + 1}</span>
                          <button
                            onClick={() => update({ playDefects: defects.filter((r) => r.id !== row.id) })}
                            className="text-muted-foreground hover:text-destructive" aria-label="מחק פגם"
                          ><Trash2 className="h-4 w-4" /></button>
                        </div>
                        <AutoTextarea
                          value={row.text}
                          onChange={(e) => setRow({ ...row, text: e.target.value })}
                          placeholder="תיאור הפגם"
                          rows={2} className="text-sm" dir="rtl" style={{ unicodeBidi: "plaintext" }}
                        />
                        <FieldPair>
                          <Field label="במתקן מס'">
                            <Input value={row.facility ?? ""} onChange={(e) => setRow({ ...row, facility: e.target.value || undefined })} dir="ltr" inputMode="numeric" />
                          </Field>
                          <Field label="סעיף בתקן">
                            <Input value={row.clause ?? ""} onChange={(e) => setRow({ ...row, clause: e.target.value || undefined })} dir="ltr" />
                          </Field>
                        </FieldPair>
                        <ChoiceGroup
                          layout="wrap"
                          label="סיווג הפגם"
                          value={row.severity ?? "light"}
                          onChange={(v) => v && setRow({ ...row, severity: v })}
                          options={PLAY_SEVERITIES.map((sv) => ({ value: sv, label: PLAY_SEVERITY_LABELS[sv] }))}
                        />
                        {photoRows(row, "playDefects", setRow, `פגם ${i + 1}`)}
                      </div>
                    );
                  })}
                  <Button
                    variant="outline" className="w-full"
                    onClick={() => update({ playDefects: [...defects, { id: uuid(), text: "", severity: "light", ...(facilities.length === 1 && { facility: "1" }) }] })}
                  >
                    <Plus className="h-4 w-4" /> הוסף פגם
                  </Button>
                  <Hint>בלי פגמים — בתעודה יודפס "לא נמצאו פגמים".</Hint>
                </Section>

                <Section title="סיכום והערות" bodyClassName="space-y-3">
                  <Field label='המתקנים הנ"ל…'>
                    <ChoiceGroup
                      layout="wrap"
                      label="התאמה לדרישות התקן"
                      value={playCompliant(report) ? "compliant" : "non_compliant"}
                      onChange={(v) => v && update({ playCompliance: v })}
                      options={[{ value: "compliant", label: "מתאימים לדרישות התקן" }, { value: "non_compliant", label: "לא מתאימים לדרישות התקן" }]}
                    />
                  </Field>
                  {hasDefects && (
                    <CheckOption checked={!report.playStopNoteOff} onChange={(v) => update({ playStopNoteOff: !v })}>
                      להדפיס: "לפי דרישות סעיף 7.2 חלק 7 בתקן, על בעלי המתקן למנוע הפעלתו עד לתיקונו"
                    </CheckOption>
                  )}
                  <div className="space-y-2">
                    <FieldLabel>המתקנים נבדקו בהתאם לדרישות התקן לילדים</FieldLabel>
                    {PLAY_AGE_GROUPS.map((a) => (
                      <CheckOption key={a} checked={(report.playAgeGroups ?? []).includes(a)} onChange={(v) => update({ playAgeGroups: toggled(PLAY_AGE_GROUPS, report.playAgeGroups, a, v) })}>
                        {a}
                      </CheckOption>
                    ))}
                  </div>
                  <div className="space-y-2">
                    <FieldLabel>כיסוי השטח באתר בוצע באמצעות</FieldLabel>
                    {PLAY_SURFACES.map((sf) => (
                      <CheckOption key={sf} checked={(report.playSurfaces ?? []).includes(sf)} onChange={(v) => update({ playSurfaces: toggled(PLAY_SURFACES, report.playSurfaces, sf, v) })}>
                        {sf}
                      </CheckOption>
                    ))}
                  </div>
                  <Field label="ספק כיסוי השטח">
                    <Input value={report.playSurfaceSupplier || ""} onChange={(e) => update({ playSurfaceSupplier: e.target.value })} autoComplete="off" />
                  </Field>
                </Section>
                <Hint>שם הבודק המוסמך, מספר ה-מ.ר והחותמת נלקחים מההגדרות של כותב הדוח.</Hint>
              </>
            );
          })()}

          {/* Fencing guidance note (once, at the end). In a risk survey it
              is on unless switched off; in general safety, which took it
              over, it is off until somebody ticks the box. */}
          {(report.surveyType === "risk_survey" || report.surveyType === "general_safety") && (() => {
            const fencingOn = report.surveyType === "general_safety"
              ? safetyFencingNote(report, RISK_SURVEY_DEFAULT_FENCING_NOTE).enabled
              : report.riskFencingNoteEnabled !== false;
            return (
            <Section
              title="הנחיה בנושא גידור"
              actions={
                <CheckOption checked={fencingOn} onChange={(v) => update({ riskFencingNoteEnabled: v })} className="text-xs text-muted-foreground">
                  הצג בדוח
                </CheckOption>
              }
            >
              {fencingOn && (
                <Textarea
                  value={report.riskFencingNote ?? RISK_SURVEY_DEFAULT_FENCING_NOTE}
                  onChange={(e) => update({ riskFencingNote: e.target.value })}
                  rows={3}
                />
              )}
            </Section>
            );
          })()}

          {/* Element stability — notes, result, editable terms, valid-until */}
          {report.surveyType === "element_stability" && (() => {
            const settingsDefaults = reportSettings.reportFormats?.element_stability?.stabilityTermsDefault;
            const terms = report.stabilityTerms ?? settingsDefaults ?? [...ELEMENT_STABILITY_DEFAULT_TERMS];
            const setTerms = (next: string[]) => update({ stabilityTerms: next });
            const validity = resolveElementValidity(report);
            const resolved = resolveStabilityTermList(terms, validity, report.elementStabilityStatus);
            const autoIntro = composeElementIntro(report);
            const introOverridden = !!report.elementIntroText?.trim();
            return (
              <div className="ds-stack">
                <Section title="הערות" bodyClassName="space-y-2">
                  <Textarea value={report.elementNotes || ""} onChange={(e) => update({ elementNotes: e.target.value })} rows={4} placeholder="טקסט חופשי — פסקאות, רשימות, סימנים מיוחדים..." dir="rtl" style={{ unicodeBidi: "plaintext" }} />
                </Section>

                <Section title="תוצאת הבדיקה" bodyClassName="space-y-3">
                  <ChoiceGroup
                    label="תוצאת הבדיקה"
                    value={report.elementStabilityStatus}
                    onChange={(v) => v && update({ elementStabilityStatus: v })}
                    options={[
                      { value: "stable", label: "המתקנים נמצאו יציבים", tone: "positive" },
                      { value: "unstable", label: "המתקנים נמצאו לא יציבים", tone: "negative" },
                    ] as const}
                  />
                  {/* Daily, yearly, or until a date (an event). The two
                      ticks are for the inspector only — the report prints the
                      period in words, and the terms below follow it. */}
                  <Field label="תוקף הבדיקה">
                    <div className="space-y-2">
                      <CheckOption
                        checked={report.elementValidityMode === "24h"}
                        onChange={(v) => update({ elementValidityMode: v ? "24h" : (report.elementValidUntil ? "date" : undefined) })}
                      >
                        24 שעות
                      </CheckOption>
                      <CheckOption
                        checked={report.elementValidityMode === "year"}
                        onChange={(v) => update({ elementValidityMode: v ? "year" : (report.elementValidUntil ? "date" : undefined) })}
                      >
                        שנה מעת הבדיקה
                      </CheckOption>
                      {report.elementValidityMode === "24h" || report.elementValidityMode === "year" ? (
                        <Hint>
                          {validity.untilText
                            ? `בתוקף עד ${validity.untilText}, לפי תאריך הבדיקה. לתאריך אחר, הסירו את הסימון.`
                            : "יש למלא את תאריך הבדיקה כדי לחשב את סוף התוקף."}
                        </Hint>
                      ) : (
                        <>
                          <FieldLabel>או עד תאריך ושעה (לאירוע)</FieldLabel>
                          <DateInput
                            type="datetime-local"
                            placeholder="בחירת תאריך ושעה"
                            value={report.elementValidUntil}
                            onChange={(v) => update({ elementValidUntil: v, elementValidityMode: v ? "date" : undefined })}
                          />
                        </>
                      )}
                    </div>
                  </Field>
                  {/* The opening sentence. Date and place come from the report
                      details; the inspector types what was inspected. The
                      whole sentence stays editable, and once it has been
                      typed over it no longer follows the details. */}
                  <Field label="הקדמה: בוצעה בדיקת קונסטרוקציה ב...">
                    <Input
                      value={report.elementIntroDetail || ""}
                      onChange={(e) => update({ elementIntroDetail: e.target.value })}
                      placeholder="מה נבדק ומה נעשה בבדיקה"
                      disabled={introOverridden}
                    />
                  </Field>
                  <Field label="נוסח ההקדמה שיופיע בדוח">
                    <Textarea
                      value={introOverridden ? report.elementIntroText : autoIntro}
                      onChange={(e) => update({ elementIntroText: e.target.value === autoIntro ? undefined : e.target.value })}
                      rows={3}
                      dir="rtl"
                      style={{ unicodeBidi: "plaintext" }}
                    />
                    <Hint>
                      {introOverridden
                        ? "הנוסח נערך ידנית ולכן אינו מתעדכן עוד מפרטי הדוח."
                        : report.elementIntroDetail?.trim()
                          ? "מתעדכן אוטומטית מתאריך הבדיקה, שם הסקר והמיקום. אפשר לערוך את המשפט כולו."
                          : "מתעדכן אוטומטית מתאריך הבדיקה, שם הסקר והמיקום. כדאי להוסיף מה נבדק; אפשר גם לערוך את המשפט כולו."}
                    </Hint>
                    {introOverridden && (
                      <button type="button" onClick={() => update({ elementIntroText: undefined })} className="text-xs font-semibold text-primary hover:underline">
                        חזרה לנוסח האוטומטי
                      </button>
                    )}
                  </Field>
                  <Field label="סוג מסמך">
                    <ChoiceGroup
                        label="סוג מסמך"
                        value={report.reportMode ?? "survey"}
                        onChange={(v) => v && update({ reportMode: v })}
                        options={[{ value: "survey", label: "דוח" }, { value: "approval", label: "אישור" }] as const}
                      />
                  </Field>
                </Section>

                <Section
                  title="רשימת התנאים הקבועה"
                  bodyClassName="space-y-2"
                  actions={<SectionAction icon={RotateCcw} onClick={() => update({ stabilityTerms: undefined })}>שחזר ברירת מחדל</SectionAction>}
                >
                  {!clausesOpen ? (
                    <ClausesFold count={terms.length} onOpen={() => setClausesOpen(true)} />
                  ) : (<>
                  <p className="ds-hint">ניתן לערוך, להוסיף, למחוק ולשנות סדר. הכיתוב "{"{validUntil}"}" יוחלף בתאריך התוקף.{validity.mode ? " סעיפי התוקף מתעדכנים לפי התוקף שנבחר למעלה." : ""}{report.elementStabilityStatus === "unstable" ? " במצב \"לא יציבים\" סעיפים 1, 3, 4, 8 לא יופיעו בדוח." : ""}</p>
                  {terms.map((t, i) => {
                    const r = resolved[i];
                    return (
                    <div key={i} className={cn("flex items-start gap-1.5", r.hidden && "opacity-40")}>
                      <span className="text-xs font-bold text-muted-foreground pt-2 w-4 shrink-0">{i + 1}.</span>
                      <div className="flex-1 min-w-0">
                        <Textarea value={t} onChange={(e) => { const n = [...terms]; n[i] = e.target.value; setTerms(n); }} rows={2} className="w-full" dir="rtl" style={{ unicodeBidi: "plaintext" }} />
                        {r.hiddenReason === "validity" && <Hint>לא יופיע בדוח לפי התוקף שנבחר.</Hint>}
                        {!r.hidden && r.auto && <Hint>בדוח יופיע: {r.text}</Hint>}
                      </div>
                      <div className="flex flex-col gap-0.5 pt-1">
                        <button type="button" onClick={() => { if (i === 0) return; const n = [...terms]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; setTerms(n); }} disabled={i === 0} className="text-muted-foreground hover:text-foreground disabled:opacity-30 text-xs">▲</button>
                        <button type="button" onClick={() => { if (i === terms.length - 1) return; const n = [...terms]; [n[i + 1], n[i]] = [n[i], n[i + 1]]; setTerms(n); }} disabled={i === terms.length - 1} className="text-muted-foreground hover:text-foreground disabled:opacity-30 text-xs">▼</button>
                        <button type="button" onClick={() => setTerms(terms.filter((_, j) => j !== i))} className="text-muted-foreground hover:text-destructive text-base leading-none p-0.5">✕</button>
                      </div>
                    </div>
                    );
                  })}
                  <button type="button" onClick={() => setTerms([...terms, ""])} className="w-full rounded-lg border border-dashed border-border py-2 text-xs font-semibold text-muted-foreground hover:border-primary/50 hover:text-primary">+ הוסף סעיף</button>
                  </>)}
                </Section>
              </div>
            );
          })()}

          {/* Required approvals — general_safety and risk_survey.
              The two differ in more than their list. A general safety
              approval is opt-in: nothing is required until it is ticked. A
              risk survey's are opt-out, all five on from the start, because
              there the danger is the approval nobody remembered to ask for.
              That difference is the whole reason riskApprovals exists
              instead of a second literal here. */}
          {(report.surveyType === "general_safety" || report.surveyType === "risk_survey") && (() => {
            const isRisk = report.surveyType === "risk_survey";
            const PREDEFINED = isRisk
              ? [...RISK_APPROVALS_DEFAULT]
              : ["אישור חשמלאי בודק", "אגרונום", "קונסטרוקטור"];
            const selected = isRisk ? riskApprovals(report) : (report.requiredApprovals ?? []);
            const custom = selected.filter((a) => !PREDEFINED.includes(a));
            return (
              <Section title="אישורים נדרשים" bodyClassName="space-y-3">
                {PREDEFINED.map((approval) => (
                  <CheckOption
                    key={approval}
                    checked={selected.includes(approval)}
                    onChange={(v) => update({ requiredApprovals: v ? [...selected, approval] : selected.filter((a) => a !== approval) })}
                  >
                    {approval}
                  </CheckOption>
                ))}
                {custom.map((approval) => (
                  <div key={approval} className="flex items-start gap-2">
                    <CheckOption checked disabled onChange={() => {}} className="flex-1 !opacity-100">{approval}</CheckOption>
                    <button
                      type="button"
                      onClick={() => update({ requiredApprovals: selected.filter((a) => a !== approval) })}
                      className="text-muted-foreground hover:text-destructive text-xs"
                    >✕</button>
                  </div>
                ))}
                <div className="flex gap-2 pt-1">
                  <input
                    type="text"
                    value={customApprovalInput}
                    onChange={(e) => setCustomApprovalInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && customApprovalInput.trim()) {
                        update({ requiredApprovals: [...selected, customApprovalInput.trim()] });
                        setCustomApprovalInput("");
                      }
                    }}
                    placeholder="הוסף אישור נוסף..."
                    className="h-[var(--control-height)] min-w-0 flex-1 rounded-md border border-input bg-card px-3 text-base md:text-sm"
                  />
                  <button
                    type="button"
                    disabled={!customApprovalInput.trim()}
                    onClick={() => {
                      if (customApprovalInput.trim()) {
                        update({ requiredApprovals: [...selected, customApprovalInput.trim()] });
                        setCustomApprovalInput("");
                      }
                    }}
                    className="h-[var(--control-height)] rounded-md border border-primary bg-primary/10 px-4 text-sm font-semibold text-primary disabled:opacity-40"
                  >
                    הוסף
                  </button>
                </div>
              </Section>
            );
          })()}

          {/* Disclaimers — risk_survey only, printed under the approvals.
              Same editor as the element-stability terms, because it is the
              same job and people should not have to learn it twice: edit in
              place, reorder, remove, add, and put the standard set back. */}
          {report.surveyType === "risk_survey" && (() => {
            const lines = riskDisclaimerDrafts(report);
            const setLines = (next: string[]) => update({ riskDisclaimers: next });
            return (
              <Section
                title="הערות וסייגים"
                bodyClassName="space-y-2"
                actions={mayEditClauses && <SectionAction icon={RotateCcw} onClick={() => update({ riskDisclaimers: undefined })}>שחזר ברירת מחדל</SectionAction>}
              >
                <p className="ds-hint">
                  {mayEditClauses
                    ? "מופיעים בדוח מתחת לאישורים הנדרשים. ניתן לערוך, להוסיף, למחוק ולשנות סדר."
                    : "מופיעים בדוח מתחת לאישורים הנדרשים. לצפייה בלבד: רק בעלים יכול לשנות אותם."}
                </p>
                {!mayEditClauses && (
                  <ol className="space-y-2" data-testid="clauses-readonly">
                    {lines.filter((l) => l.trim()).map((line, i) => (
                      <li key={i} className="flex items-start gap-2 text-sm leading-relaxed">
                        <span className="shrink-0 font-semibold text-muted-foreground">{i + 1}.</span>
                        <span className="flex-1" style={{ unicodeBidi: "plaintext" }}>{line}</span>
                      </li>
                    ))}
                  </ol>
                )}
                {mayEditClauses && lines.map((line, i) => (
                  <div key={i} className="flex items-start gap-1.5">
                    <span className="text-xs font-bold text-muted-foreground pt-2 w-4 shrink-0">{i + 1}.</span>
                    <GrowingTextarea
                      value={line}
                      onChange={(e) => { const n = [...lines]; n[i] = e.target.value; setLines(n); }}
                      rows={3}
                      className="flex-1"
                      dir="rtl"
                      style={{ unicodeBidi: "plaintext" }}
                      aria-label={`סייג ${i + 1}`}
                    />
                    <div className="flex flex-col gap-0.5 pt-1">
                      <button type="button" aria-label={`העבר למעלה סייג ${i + 1}`} onClick={() => { if (i === 0) return; const n = [...lines]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; setLines(n); }} disabled={i === 0} className="text-muted-foreground hover:text-foreground disabled:opacity-30 text-xs">▲</button>
                      <button type="button" aria-label={`העבר למטה סייג ${i + 1}`} onClick={() => { if (i === lines.length - 1) return; const n = [...lines]; [n[i + 1], n[i]] = [n[i], n[i + 1]]; setLines(n); }} disabled={i === lines.length - 1} className="text-muted-foreground hover:text-foreground disabled:opacity-30 text-xs">▼</button>
                      <button type="button" aria-label={`מחק סייג ${i + 1}`} onClick={() => setLines(lines.filter((_, j) => j !== i))} className="text-muted-foreground hover:text-destructive text-base leading-none p-0.5">✕</button>
                    </div>
                  </div>
                ))}
                {mayEditClauses && (
                <button
                  type="button"
                  onClick={() => setLines([...lines, ""])}
                  className="w-full rounded-lg border border-dashed border-border py-2 text-xs font-semibold text-muted-foreground hover:border-primary/50 hover:text-primary"
                >+ הוסף סעיף</button>
                )}
              </Section>
            );
          })()}

          {/* Opinion summary section — accessibility opinion only for accessibility;
              general_safety keeps its own findings summary. Hidden for all others. */}
          {(report.surveyType === "accessibility" || report.surveyType === "general_safety") && (
          <Section title={report.surveyType === "general_safety" ? "סיכום ממצאי הבדיקה" : "סיכום חוות הדעת של מורשה הנגישות"}>
            {report.surveyType === "general_safety" ? (
              <ChoiceGroup
                layout="column"
                clearable
                label="סיכום ממצאי הבדיקה"
                value={report.accessibilityComplianceStatus}
                onChange={(v) => update({ accessibilityComplianceStatus: v })}
                options={[
                  { value: "yes", label: "המקום נמצא בטיחותי - האישור מותנה בהמצאת האישורים הנדרשים", tone: "positive" },
                  { value: "safe", label: "המקום נמצא בטיחותי !", tone: "positive" },
                  { value: "no", label: "לאחר טיפול בליקויים יש לזמן ביקורת נוספת", tone: "negative" },
                ] as const}
              />
            ) : (
              <Field label="האם בוצעו בעסק כל התאמות הנגישות וההוראות החלות עליו לפי התקנות?">
                <ChoiceGroup
                  clearable
                  label="האם בוצעו בעסק כל התאמות הנגישות"
                  value={report.accessibilityComplianceStatus === "yes" || report.accessibilityComplianceStatus === "no" ? report.accessibilityComplianceStatus : undefined}
                  onChange={(v) => update({ accessibilityComplianceStatus: v })}
                  options={[
                    { value: "yes", label: "כן", tone: "positive" },
                    { value: "no", label: "לא", tone: "negative" },
                  ] as const}
                />
              </Field>
            )}
          </Section>
          )}
          {/* How long it holds, and the closing clauses — general_safety only */}
          {report.surveyType === "general_safety" && (
            <>
            <Section title="תוקף האישור">
              <Field hint="אישור לאירוע אחד ניתן לערב אחד. השאר ריק אם האישור אינו מוגבל בזמן." label="בתוקף עד">
                <DateInput
                  type="datetime-local"
                  placeholder="ללא הגבלת זמן"
                  value={report.safetyValidUntil}
                  onChange={(v) => update({ safetyValidUntil: v || undefined })}
                />
              </Field>
            </Section>

            <Section
              title="הערות וסייגים לדוח"
              bodyClassName="space-y-3"
              actions={mayEditClauses && (
                <SectionAction
                  icon={RotateCcw}
                  onClick={async () => {
                    // Back to what a new report starts with today: the
                    // company's list, or the built-in one when there is none.
                    const company = await loadCompanySafetyClauses();
                    update({ safetyClauses: startingSafetyClauses(company ?? undefined), selectedClauses: undefined });
                  }}
                >
                  החזרת ברירת המחדל
                </SectionAction>
              )}
            >
              {!clausesOpen ? (
                <ClausesFold count={safetyClauseDrafts(report).length} onOpen={() => setClausesOpen(true)} />
              ) : (
              <SafetyClausesEditor
                drafts={safetyClauseDrafts(report)}
                canEdit={mayEditClauses}
                onChange={(next) => update({ safetyClauses: next })}
                onSaveAsDefault={async (clauses) => {
                  try {
                    await saveCompanySafetyClauses(clauses);
                    toast.success("הנוסח נשמר כברירת המחדל לדוחות חדשים");
                  } catch (err) {
                    console.error("[clauses] default not saved", err);
                    toast.error("ברירת המחדל לא נשמרה");
                  }
                }}
              />
              )}
            </Section>
            </>
          )}

          {/* Education safety — notes + approval summary (appears above the inspection table in PDF) */}
          {report.surveyType === "education_safety" && (
            <Section title="הערות וסיכום">
              <Hint>* דוח זה מתייחס לליקויים שהתגלו ביום הבדיקה בלבד.</Hint>
              <Field label="הערות">
                <Textarea
                  value={report.eduNotes || ""}
                  onChange={(e) => update({ eduNotes: e.target.value })}
                  rows={4}
                  placeholder="הזן הערות שיופיעו בדוח..."
                />
              </Field>
              <Field label="סיכום">
                <ChoiceGroup
                  layout="column"
                  clearable
                  label="סיכום"
                  value={report.eduApprovalStatus}
                  onChange={(v) => update({ eduApprovalStatus: v })}
                  options={[
                    // Short labels for whoever fills the report in; the printed
                    // report carries the full sentence — see PrintableReport.
                    { value: "approve", tone: "positive", label: "אין מפגעים" },
                    { value: "reject", tone: "negative", label: "יש מפגעים" },
                  ] as const}
                />
              </Field>
            </Section>
          )}

          {/* Education safety inspection table — only rows the user checks appear in PDF */}
          {report.surveyType === "education_safety" && (() => {
            const selected = report.eduInspectionRows ?? [];
            const toggle = (n: number) => {
              const next = selected.includes(n) ? selected.filter((x) => x !== n) : [...selected, n];
              update({ eduInspectionRows: next });
            };
            return (
              <Section title="טבלת בדיקות נוספות — מוסדות חינוך" bodyClassName="space-y-2">
                <Hint>סמן וי בשורות שיופיעו בדוח המודפס.</Hint>
                <div className="-mx-2 space-y-0.5">
                  {EDU_INSPECTION_TABLE.map((row) => {
                    const isChecked = selected.includes(row.num);
                    return (
                      <CheckOption
                        key={row.num}
                        checked={isChecked}
                        onChange={() => toggle(row.num)}
                        className="rounded-md p-2 hover:bg-muted/40"
                        // How often and by whom is what the row prints, so
                        // it is shown on the rows that will print. Twenty
                        // rows with theirs open was four screens of grey text.
                        description={isChecked ? <span className="whitespace-pre-line">{row.frequency}{"\n"}{row.authority}</span> : undefined}
                      >
                        <span className="font-semibold leading-snug"><span className="text-primary">{row.num}.</span> {row.area}</span>
                      </CheckOption>
                    );
                  })}
                </div>
              </Section>
            );
          })()}

          {/* Welfare inspection — approvals table, defects status, summary, inspector details */}
          {report.surveyType === "welfare_inspection" && (() => {
            const approvals = report.welfareApprovals ?? [];
            const getA = (i: number) => approvals[i] ?? {};
            const setA = (i: number, patch: { presented?: "yes" | "no" | "na"; dateGiven?: string; validUntil?: string }) => {
              const next = [...approvals];
              while (next.length <= i) next.push({});
              next[i] = { ...next[i], ...patch };
              update({ welfareApprovals: next });
            };
            const APPROVAL_ROWS = [
              { title: "מוכנות אמצעי כיבוי למניעת דליקות, ואמצעי מילוט", authority: "הרשות לכיבוי אש", refresh: 'ע"פ דרישת רשות כבאות והצלה' },
              { title: "תעודת גמר (טופס 4) של כל המבנים באתר או אישור של הרשות המקומית, בשטחה ממוקמת המסגרת, בדבר התאמת המבנה לייעודה של המסגרת המופעלת בו.", authority: "רשות מקומית", refresh: "חד פעמי" },
              { title: "מתקני משחקים, ספורט וכו' (במידה וקיימים)", authority: "מעבדה מוסמכת להתקנה ותחזוקת המתקנים או בודק שנתי למתקני משחקים בעל רישיון בהתאם לתקן הישראלי 1498", refresh: "12 חודשים" },
              { title: "בדיקת יציבות מבנים", authority: "מהנדס מבנים (קונסטרוקטור) עם רישיון בתוקף", refresh: "60 חודשים" },
            ];
            return (
              <>
                {/* Approvals table (א. אישורים) */}
                <Section title="א. אישורים" bodyClassName="space-y-3">
                  {APPROVAL_ROWS.map((row, i) => {
                    const a = getA(i);
                    return (
                      <div key={i} className="space-y-2.5 rounded-md border border-border bg-muted/30 p-3">
                        <div className="text-sm font-semibold leading-snug text-foreground">{i + 1}. {row.title}</div>
                        <div className="ds-hint">
                          <span className="font-semibold">הגורם המאשר: </span>{row.authority}
                          <br />
                          <span className="font-semibold">יש לחדש כל: </span>{row.refresh}
                        </div>
                        <ChoiceGroup
                          layout="wrap"
                          clearable
                          label="הוצג אישור"
                          value={a.presented}
                          onChange={(v) => setA(i, { presented: v })}
                          options={[
                            { value: "yes", label: "הוצג אישור" },
                            { value: "no", label: "לא הוצג אישור" },
                            { value: "na", label: "לא רלוונטי" },
                          ] as const}
                        />
                        {/* An approval has dates once one was shown. Dates
                            already written stay in view whatever is picked. */}
                        {(a.presented === "yes" || !!a.dateGiven || !!a.validUntil) && (
                        <FieldPair>
                          <div className="ds-field">
                            <FieldLabel>תאריך מתן האישור</FieldLabel>
                            <DateInput value={a.dateGiven || ""} onChange={(v) => setA(i, { dateGiven: v })} />
                          </div>
                          <div className="ds-field">
                            <FieldLabel>בתוקף עד</FieldLabel>
                            <DateInput value={a.validUntil || ""} onChange={(v) => setA(i, { validUntil: v })} />
                          </div>
                        </FieldPair>
                        )}
                      </div>
                    );
                  })}
                </Section>

                {/* ב. פערים */}
                <Section title="ב. פערים" bodyClassName="space-y-3">
                  <ChoiceGroup
                    layout="column"
                    clearable
                    label="פערים"
                    value={report.welfareDefectsStatus}
                    onChange={(v) => update({ welfareDefectsStatus: v })}
                    options={[
                      { value: "none", label: "לא התגלו פערים ביחס לדרישות הבטיחות.", tone: "positive" },
                      { value: "found", label: "התגלו פערים ביחס לדרישות הבטיחות.", tone: "negative" },
                    ] as const}
                  />
                </Section>

                {/* Signatory (מורשה חתימה מטעם המסגרת) */}
                <Section title="שם מורשה החתימה מטעם המסגרת" bodyClassName="space-y-3">
                  <Field label='"אני..."'>
                    <Input value={report.welfareSignatoryName || ""} onChange={(e) => update({ welfareSignatoryName: e.target.value })} placeholder="שם המורשה החתום מטעם המסגרת" />
                  </Field>
                </Section>

                {/* סיכום */}
                <Section title="סיכום" bodyClassName="space-y-3">
                  <ChoiceGroup
                    layout="column"
                    clearable
                    label="סיכום"
                    value={report.welfareSummaryStatus}
                    onChange={(v) => update({ welfareSummaryStatus: v })}
                    options={[
                      {
                        value: "no_impediment",
                        label: "אין מניעה כי המתקן שנבדק ישמש כ...",
                        tone: "positive",
                        detail: <Input value={report.welfareSummaryUsage || ""} onChange={(e) => update({ welfareSummaryUsage: e.target.value })} placeholder="למה ישמש המתקן" />,
                      },
                      {
                        value: "after_repair",
                        label: "ניתן יהיה להמשיך שימוש במתקן לאחר תיקון הליקויים הבאים:",
                        tone: "negative",
                        detail: (
                          <div className="space-y-2">
                            {(["א", "ב", "ג"] as const).map((letter, idx) => (
                              <div key={letter} className="flex items-center gap-2">
                                <span className="text-xs font-bold text-muted-foreground w-4">{letter}.</span>
                                <Input
                                  value={report.welfareRepairList?.[idx] || ""}
                                  onChange={(e) => {
                                    const cur: [string, string, string] = report.welfareRepairList
                                      ? [...report.welfareRepairList] as [string, string, string]
                                      : ["", "", ""];
                                    cur[idx] = e.target.value;
                                    update({ welfareRepairList: cur });
                                  }}
                                />
                              </div>
                            ))}
                          </div>
                        ),
                      },
                    ] as const}
                  />
                </Section>

                {/* פרטי עורך המבדק */}
                <Section title="פרטי עורך המבדק" bodyClassName="space-y-3">
                  {/* Only the qualification is asked here. The name, identity
                      number, telephone, e-mail, registration number and length
                      of service are the inspector's own and come from הגדרות:
                      typed into each report they had produced three identity
                      numbers for one person across 13 filed inspections, and
                      two different lengths of service. */}
                  <Field label="הגדרת הכשירות">
                    <ChoiceGroup
                      layout="column"
                      clearable
                      label="הגדרת הכשירות"
                      value={report.welfareQualification}
                      onChange={(v) => update({ welfareQualification: v })}
                      options={[
                        { value: "safety_engineer", label: "מהנדס בטיחות רשום" },
                        { value: "safety_officer", label: "ממונה על הבטיחות (יש לצרף אישור כשירות בתוקף)" },
                        { value: "school_safety_inspector", label: "עורך מבדקי בטיחות של מוסדות חינוך" },
                      ] as const}
                    />
                  </Field>
                </Section>
              </>
            );
          })()}

          {/* בקר בטיחות: the inspector and the site's people sign here, on
              the phone, at the end of the visit. */}
          {report.surveyType === "safety_controller" && (() => {
            const signatures = report.safetyControllerSignatures ?? {};
            const rows = [
              { key: "", role: "הבודק", name: report.safetyControllerInspector, setName: (v: string) => update({ safetyControllerInspector: v }), image: report.signatureDataUrl },
              ...SAFETY_CONTROLLER_SIGNATORIES.map((s) => ({
                key: s.role,
                role: s.role,
                name: report[s.name],
                setName: (v: string) => update({ [s.name]: v }),
                image: signatures[s.role],
              })),
            ];
            const clear = (key: string) => {
              if (!key) return update({ signatureDataUrl: undefined, signatureDate: undefined, signatureConsultantName: undefined });
              const { [key]: _gone, ...rest } = signatures;
              update({ safetyControllerSignatures: rest });
            };
            return (
              <Section title="חתימות" bodyClassName="space-y-4">
                {rows.map((r) => (
                  <div key={r.role} className="space-y-1.5">
                    <FieldLabel>{r.role}</FieldLabel>
                    <div className="flex items-center gap-2">
                      <Input value={r.name || ""} onChange={(e) => r.setName(e.target.value)} placeholder="שם" className="flex-1" />
                      {r.image ? (
                        <div className="relative shrink-0">
                          <button type="button" onClick={() => setScSigning(r.key)} aria-label={`חתימת ${r.role}`}
                            className="block h-10 w-24 rounded-md border border-border bg-white">
                            <img src={r.image} alt={`חתימת ${r.role}`} className="h-full w-full object-contain" />
                          </button>
                          <button type="button" onClick={() => clear(r.key)} aria-label="מחק חתימה"
                            className="absolute -top-1.5 -left-1.5 grid h-5 w-5 place-items-center rounded-full bg-background text-foreground shadow-elev">
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      ) : (
                        <Button type="button" variant="outline" onClick={() => setScSigning(r.key)} className="h-10 w-24 shrink-0 rounded-md">חתום</Button>
                      )}
                    </div>
                  </div>
                ))}
              </Section>
            );
          })()}

          {/* בקר בטיחות: the logo at the top of this report. It starts as the
              one set for the type in הגדרות; whoever writes the report can
              put their own here. */}
          {report.surveyType === "safety_controller" && (
            <Section title="לוגו" bodyClassName="space-y-2">
              <PhotoPicker
                value={report.safetyControllerLogo}
                onChange={(u) => update({ safetyControllerLogo: u || undefined })}
                aspect="video"
                label="העלה לוגו"
              />
              <Hint>מודפס בראש הדוח.</Hint>
            </Section>
          )}

          <Button
            variant="outline"
            onClick={handleDownloadPhotos}
            disabled={zipping}
            className="w-full gap-2 rounded-2xl text-xs text-muted-foreground"
          >
            {zipping ? <Loader2 className="h-4 w-4 animate-spin" /> : <Images className="h-4 w-4" />}
            {zipping ? "יוצר קובץ..." : "שמור את כל התמונות למכשיר"}
          </Button>
          </div>
          )}

          {/* On to the next step, at the foot of each one but the last. */}
          {nextStep && (
            <Button onClick={() => goStep(nextStep.id, "top")} className="w-full gap-2 rounded-xl font-bold" data-testid="editor-next-step">
              המשך: {nextStep.label}
              <ChevronLeft className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>

      {/* Bottom action bar — at the foot of the screen. The editor shows no
          bottom navigation (AppShell hideNav): the two bars stacked took a
          sixth of a phone screen from the form, and the arrow in the toolbar
          already leads back. The room AppShell keeps at the bottom is what
          stops this bar from covering the end of the form. */}
      {/* While the keyboard is up the bar is put away: pinned to the foot of
          the screen, an iPhone leaves it floating over the middle of the form,
          on the field being typed into. It is back when the keyboard closes. */}
      <div
        className={cn("editor-actionbar fixed inset-x-0 z-30 mx-auto max-w-lg px-4", keyboardOpen && "hidden")}
        style={{ bottom: 'calc(0.75rem + env(safe-area-inset-bottom, 0px))' }}
      >
        <div className={cn(
          "grid gap-2 rounded-2xl bg-card/95 p-2 shadow-pop backdrop-blur-md border border-border",
          CAN_SHARE_FILES && madePdf ? "grid-cols-3" : "grid-cols-2",
        )}>
          <Button variant="outline" onClick={() => setPreviewOpen(true)} className="gap-1.5 rounded-xl text-xs">
            <Eye className="h-4 w-4" /> תצוגה
          </Button>
          {/* Once a report is generated this button brings it back up rather
              than drawing it again: any edit drops it (see editReport), so a
              report that is still here is still the one on screen. */}
          <Button
            onClick={() => (pdfPages ? setViewerOpen(true) : handleGenerate())}
            disabled={generating}
            variant={CAN_SHARE_FILES && madePdf ? "outline" : "default"}
            className="gap-1.5 rounded-xl text-xs"
          >
            {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : pdfPages ? <Eye className="h-4 w-4" /> : <Download className="h-4 w-4" />}
            {pdfPages ? "הצג דוח" : "הפק PDF"}
          </Button>
          {/* Appears only once a PDF exists: the report is read first, then
              sent — and the send is its own tap, which navigator.share needs. */}
          {CAN_SHARE_FILES && madePdf && (
            <Button onClick={handleShare} disabled={sharing} className="gap-1.5 rounded-xl text-xs">
              {sharing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Share2 className="h-4 w-4" />}
              שלח
            </Button>
          )}
        </div>
      </div>

      {/* The report, as it was printed, inside the app.
          It stays in the app on purpose: handing the PDF to the phone opens
          Safari's viewer, and the share button the consultant then reaches
          for is the viewer's — it shares the page address, which is how
          "blob:https://…" kept arriving in WhatsApp beside the report. Here
          the only way out is "שלח", which sends the file and nothing else. */}
      {pdfPages && viewerOpen && (
        <div className="fixed inset-0 z-50 flex flex-col bg-slate-900" dir="rtl">
          <div className="flex items-center justify-between gap-2 px-3 py-2 text-white">
            <button
              type="button"
              onClick={() => setViewerOpen(false)}
              className="toolbar-action grid h-10 w-10 place-items-center rounded-full transition-colors"
              aria-label="סגור"
            >
              <X className="h-5 w-5" />
            </button>
            <span className="flex min-w-0 flex-col items-center text-sm font-semibold">
              {pdfPages.length > 1 ? `הדוח — ${pdfPages.length} עמודים` : "הדוח"}
              <ReportNumberTag value={reportNo} className="text-xs" />
            </span>
            <Button onClick={handleShare} disabled={sharing} className="gap-1.5 rounded-xl text-xs">
              {sharing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Share2 className="h-4 w-4" />}
              שלח
            </Button>
          </div>
          <div className="flex-1 overflow-auto px-3 pb-3">
            <PdfPageStack pages={pdfPages} />
          </div>
        </div>
      )}

      {/* Preview dialog */}
      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="max-h-[92vh] max-w-[95vw] overflow-auto p-2 sm:max-w-2xl" dir="rtl">
          <DialogHeader className="px-2">
            <DialogTitle>תצוגה מקדימה</DialogTitle>
          </DialogHeader>
          <div data-pdf-content="" className="relative overflow-auto rounded-lg bg-muted p-2">
            <div className="pdf-scale-wrapper origin-top-right scale-[0.42] sm:scale-[0.6]" style={{ transformOrigin: "top right" }}>
              <PrintableReport report={report} settings={printSettings} />
            </div>
            {previewBlocker && (
              // A report that may not be produced yet is shown as a draft: the
              // mark repeats down the whole preview, over the content.
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 z-10 select-none overflow-hidden"
                style={{
                  backgroundImage: `url("data:image/svg+xml;utf8,${encodeURIComponent(
                    "<svg xmlns='http://www.w3.org/2000/svg' width='360' height='260'><text x='180' y='140' text-anchor='middle' transform='rotate(-30 180 130)' font-family='Arial, sans-serif' font-size='34' font-weight='700' fill='rgba(200,30,30,0.28)' direction='rtl'>טיוטה – לא לשימוש</text></svg>",
                  )}")`,
                  backgroundRepeat: "repeat",
                }}
              />
            )}
          </div>
          {previewBlocker && (
            <p className="px-2 text-center text-xs text-destructive">{previewBlocker.message}</p>
          )}
          <DialogFooter className="px-2">
            <Button onClick={handleGenerate} disabled={generating || !!previewBlocker} className="w-full gap-2">
              {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}
              הורד PDF
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reference-table zoom (חלק ד' rows 4/5) */}
      <Dialog open={!!tableZoom} onOpenChange={(open) => !open && setTableZoom(null)}>
        <DialogContent className="max-h-[92vh] max-w-[95vw] overflow-auto p-3 sm:max-w-2xl" dir="rtl">
          <DialogHeader>
            <DialogTitle className="text-sm">{tableZoom?.label}</DialogTitle>
          </DialogHeader>
          {tableZoom && (
            <img src={tableZoom.src} alt={`טבלת ${tableZoom.label} מתוך התקן`} className="w-full rounded bg-white" />
          )}
        </DialogContent>
      </Dialog>

      {/* Signature dialog */}
      <Dialog open={signatureOpen} onOpenChange={setSignatureOpen}>
        <DialogContent className="max-w-sm" dir="rtl">
          <DialogHeader>
            <DialogTitle>חתימה דיגיטלית</DialogTitle>
          </DialogHeader>
          {report.signatureDataUrl ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-border bg-white p-3 text-center">
                <img src={report.signatureDataUrl} alt="חתימה" className="mx-auto max-h-24 object-contain" />
                {/* The box stays white because signature ink is black, so the
                    caption needs its own dark colour in either theme. */}
                <p className="mt-1 text-xs text-slate-600">{report.signatureConsultantName} • {report.signatureDate}</p>
              </div>
              <div className="flex gap-2">
                <Button variant="outline" className="flex-1 gap-2 text-destructive hover:bg-destructive/10" onClick={() => update({ signatureDataUrl: undefined, signatureDate: undefined, signatureConsultantName: undefined })}>
                  <X className="h-4 w-4" /> מחק חתימה
                </Button>
                <Button className="flex-1" onClick={() => setSignatureOpen(false)}>סגור</Button>
              </div>
            </div>
          ) : (
            <SignaturePad
              consultantName={settings.consultantName}
              onSave={(dataUrl) => {
                update({
                  signatureDataUrl: dataUrl,
                  signatureDate: new Date().toLocaleDateString("he-IL"),
                  signatureConsultantName: settings.consultantName || "",
                });
                setSignatureOpen(false);
                toast.success("החתימה נשמרה");
              }}
              onCancel={() => setSignatureOpen(false)}
            />
          )}
        </DialogContent>
      </Dialog>

      {/* בקר בטיחות: one signature, drawn on the screen. */}
      <Dialog open={scSigning !== null} onOpenChange={(o) => !o && setScSigning(null)}>
        <DialogContent className="max-w-sm" dir="rtl">
          <DialogHeader>
            <DialogTitle>{scSigning ? `חתימת ${scSigning}` : "חתימת הבודק"}</DialogTitle>
          </DialogHeader>
          {scSigning !== null && (
            <SignaturePad
              consultantName={scSigning
                ? report[SAFETY_CONTROLLER_SIGNATORIES.find((s) => s.role === scSigning)?.name ?? "safetyControllerContractor"]
                : report.safetyControllerInspector}
              onSave={(dataUrl) => {
                if (scSigning) {
                  update({ safetyControllerSignatures: { ...(report.safetyControllerSignatures ?? {}), [scSigning]: dataUrl } });
                } else {
                  update({
                    signatureDataUrl: dataUrl,
                    signatureDate: new Date().toLocaleDateString("he-IL"),
                    signatureConsultantName: report.safetyControllerInspector || "",
                  });
                }
                setScSigning(null);
              }}
              onCancel={() => setScSigning(null)}
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Reference photo picker */}
      <ReferencePhotoPicker
        open={refPickerItemId !== null}
        onClose={() => setRefPickerItemId(null)}
        onSelect={(photo, label) => {
          if (!refPickerItemId) return;
          const current = report?.items.find((it) => it.id === refPickerItemId);
          const existing = current?.referencePhotos && current.referencePhotos.length > 0
            ? current.referencePhotos
            : (current?.referencePhoto ? [current.referencePhoto] : []);
          const next = [...existing, photo];
          updateItem(refPickerItemId, {
            referencePhotos: next,
            referencePhoto: next[0],
            referenceLabel: label,
          });
        }}
        personalPhotos={settings.referencePhotos ?? []}
        onAddPersonal={async (entry) => {
          const newSettings = { ...settings, referencePhotos: [...(settings.referencePhotos ?? []), entry] };
          setSettings(newSettings);
          if (user) await saveReferencePhotos(user.id, newSettings);
        }}
        onDeletePersonal={async (id) => {
          const newSettings = { ...settings, referencePhotos: (settings.referencePhotos ?? []).filter((p) => p.id !== id) };
          setSettings(newSettings);
          if (user) await saveReferencePhotos(user.id, newSettings);
        }}
      />

      {ronitPhotoEdit && (() => {
        const listKey = ronitPhotoEdit.list ?? "ronitElements";
        const rows: { id: string; photos?: string[]; photoLarge?: boolean[] }[] | undefined = report[listKey];
        const el = rows?.find((x) => x.id === ronitPhotoEdit.elementId);
        const src = el?.photos?.[ronitPhotoEdit.index];
        if (!el || !src) return null;
        return (
          <PhotoEditor
            key={`${listKey}:${ronitPhotoEdit.elementId}:${ronitPhotoEdit.index}`}
            src={src}
            large={!!el.photoLarge?.[ronitPhotoEdit.index]}
            allowLarge
            onCancel={() => setRonitPhotoEdit(null)}
            onDone={(url, large) => {
              const { elementId, index } = ronitPhotoEdit;
              editReport((r) => (r ? {
                ...r,
                ...(listKey === "playFacilities"
                  ? { playFacilities: r.playFacilities?.map((x) => (x.id === elementId ? editRonitElementPhoto(x, index, url, large) : x)) }
                  : listKey === "playDefects"
                  ? { playDefects: r.playDefects?.map((x) => (x.id === elementId ? editRonitElementPhoto(x, index, url, large) : x)) }
                  : { ronitElements: r.ronitElements?.map((x) => (x.id === elementId ? editRonitElementPhoto(x, index, url, large) : x)) }),
              } : r));
              setRonitPhotoEdit(null);
            }}
          />
        );
      })()}

      {photoEdit && (() => {
        const it = report.items.find((x) => x.id === photoEdit.itemId);
        const src = it ? itemPhotos(it)[photoEdit.index] : undefined;
        if (!it || !src) return null;
        return (
          <PhotoEditor
            key={`${photoEdit.itemId}:${photoEdit.index}`}
            src={src}
            large={itemPhotoLarge(it)[photoEdit.index]}
            allowLarge
            onCancel={() => setPhotoEdit(null)}
            onDone={(url, large) => {
              saveEditedPhoto(photoEdit.itemId, photoEdit.index, url, large);
              setPhotoEdit(null);
            }}
          />
        );
      })()}
    </AppShell>

    {/* The report as printed, off screen, for the PDF to be made from. It
        follows the editor at a distance rather than being redrawn on every
        letter — see PrintMount. */}
    <PrintMount
      ref={printMount}
      printRef={printRef}
      report={report}
      settings={printSettings}
      coverPhoto={croppedCoverPhoto}
    />
    </>
  );
}


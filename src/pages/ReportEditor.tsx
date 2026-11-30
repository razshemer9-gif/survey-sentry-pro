import { reportDisplayNameOr } from "@/lib/report-name";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate, useParams } from "react-router-dom";
import { AlertTriangle, ArrowRight, Check, Download, Eye, FileDown, Images, Loader2, PenLine, Plus, RotateCw, Save, Share2, Trash2, X } from "lucide-react";
import { v4 as uuid } from "uuid";
import { toast } from "sonner";

import { AppShell } from "@/components/AppShell";
import { Field } from "@/components/Field";
import { GrowingTextarea } from "@/components/GrowingTextarea";
import { PhotoPicker } from "@/components/PhotoPicker";
import { PdfPageStack } from "@/components/PdfPageStack";
import { PrintableReport } from "@/components/PrintableReport";
import { ReferencePhotoPicker } from "@/components/ReferencePhotoPicker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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

import { ChecklistItem, ConsultantSettings, DEFAULT_CHECKLIST, DEFAULT_SETTINGS, ReferencePhotoEntry, SurveyReport } from "@/lib/types";
import { EDU_INSPECTION_TABLE } from "@/lib/edu-inspection-table";
import { safetyClauseDrafts } from "@/lib/general-safety";
import { ELEMENT_STABILITY_DEFAULT_TERMS, ELEMENT_STABILITY_STABLE_ONLY_INDICES } from "@/lib/element-stability";
import { FORM8_REQUIREMENTS } from "@/lib/form8-data";
import { derivedRowText, viewingPositionsFromText } from "@/lib/form8-derived";
import { accessibilityScopeOf, accessibilityScopeLabel, scopeChecks, scopeFromChecks } from "@/lib/accessibility-scope";
import { STANDARDS_DATA } from "@/lib/standards-data";
import { getReport, loadUserSettings, saveReport, saveUserSettings } from "@/lib/storage";
import { isDirty } from "@/lib/offline-db";
import { subscribeSyncStatus } from "@/lib/sync-engine";
import { importWithReload } from "@/lib/dynamic-import";
import { useAuth } from "@/contexts/AuthContext";
import { buildPdfFileName, isMobileDevice, sanitizeFileNamePart } from "@/lib/pdf";
import { cropImageDataUrl, fileToCompressedDataUrl, formatCurrency, rotateImageDataUrl } from "@/lib/image";
import { itemPhotos, itemPhotosPatch } from "@/lib/item-photos";
import { AutoTextarea } from "@/components/AutoTextarea";
import { RISK_APPROVALS_DEFAULT, RISK_SURVEY_DEFAULT_FENCING_NOTE, riskApprovals, riskDisclaimerDrafts } from "@/lib/risk-survey";
import { cn } from "@/lib/utils";
import { SignaturePad } from "@/components/SignaturePad";
import { useEngUi } from "@/hooks/use-eng-ui";


// A phone that can hand a file to the OS share sheet gets the send step;
// probed once, since the answer cannot change mid-session.
const CAN_SHARE_FILES = isMobileDevice()
  && !!navigator.canShare?.({ files: [new File([new Blob([])], "x.pdf", { type: "application/pdf" })] });

export default function ReportEditor() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  // The new design (preview users only): a pinned toolbar, and number
  // fields that select their value on focus.
  const eng = useEngUi();
  const selectOnFocus = eng ? (e: React.FocusEvent<HTMLInputElement>) => e.currentTarget.select() : undefined;
  const [report, setReport] = useState<SurveyReport | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [zipping, setZipping] = useState(false);
  const [settings, setSettings] = useState<ConsultantSettings>({ ...DEFAULT_SETTINGS });
  const [signatureOpen, setSignatureOpen] = useState(false);
  const [refPickerItemId, setRefPickerItemId] = useState<string | null>(null);
  const [croppedCoverPhoto, setCroppedCoverPhoto] = useState<string | null>(null);
  const [customApprovalInput, setCustomApprovalInput] = useState("");
  const [addingPhotos, setAddingPhotos] = useState(false);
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
  // Which of חלק ד's reference tables (rows 4/5) is open full-screen, if any.
  const [tableZoom, setTableZoom] = useState<{ src: string; label: string } | null>(null);
  // idle=nothing to save · pending=edited, waiting for the 3s debounce (NOT
  // yet safe to exit) · saving=in flight · saved=persisted, safe to exit · error=failed
  const [saveStatus, setSaveStatus] = useState<"idle" | "pending" | "saving" | "saved" | "error">("idle");
  // Whether the report is saved locally but still waiting to reach Supabase
  // (e.g. offline, or the background sync hasn't run yet).
  const [pendingSync, setPendingSync] = useState(false);
  const printRef = useRef<HTMLDivElement>(null);
  const reportRef = useRef<SurveyReport | null>(null);
  const autoSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isFirstLoad = useRef(true);

  useEffect(() => {
    if (!user) return;
    loadUserSettings(user.id).then(setSettings);
  }, [user]);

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
    getReport(id).then((r) => {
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
          setReport(cleaned);
          saveReport(cleaned).catch((err) => {
            console.error("[edu-cleanup] failed to persist cleaned report", err);
            toast.error("שגיאה בשמירת ניקוי הדוח");
          });
          isFirstLoad.current = true;
          return;
        }
      }
      setReport(r);
      isFirstLoad.current = true;
    });
  }, [id, navigate]);

  // Auto-save: debounce 3s after every change. Surfaces its own status
  // (idle/saving/saved/error) so the user has a visible signal of whether
  // it's safe to exit — previously this failed completely silently.
  useEffect(() => {
    if (!report) return;
    if (isFirstLoad.current) {
      isFirstLoad.current = false;
      return;
    }
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
    setSaveStatus("pending");
    autoSaveTimer.current = setTimeout(async () => {
      setSaveStatus("saving");
      try {
        await saveReport(reportRef.current ?? report);
        setSaveStatus("saved");
      } catch (err) {
        console.error("[autosave]", err);
        setSaveStatus("error");
        toast.error("שגיאה בשמירה אוטומטית — אין חיבור לאינטרנט?");
      }
    }, 3000);
    return () => { if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current); };
  }, [report]);

  // True-unmount safety net: if the user exits (native back gesture, closing
  // the tab, etc.) before the 3s debounce above fires, flush the latest state
  // immediately instead of silently dropping it. Empty deps ⇒ this cleanup
  // runs only when the component actually unmounts, not on every edit.
  useEffect(() => {
    return () => {
      if (autoSaveTimer.current) {
        clearTimeout(autoSaveTimer.current);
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

  const update = (patch: Partial<SurveyReport>) => {
    editReport((r) => (r ? { ...r, ...patch } : r));
  };

  const updateItem = (itemId: string, patch: Partial<ChecklistItem>) => {
    editReport((r) => {
      if (!r) return r;
      const items = r.items.map((it) => {
        if (it.id !== itemId) return it;
        const updated = { ...it, ...patch };
        return updated;
      });
      return { ...r, items };
    });
  };

  const addItem = () =>
    editReport((r) =>
      r
        ? {
            ...r,
            items: [
              ...r.items,
              { id: uuid(), title: r.surveyType === "element_stability" || r.surveyType === "risk_survey" ? "" : "ממצא חדש", status: "non_compliant", notes: "", estimatedCost: 0 },
            ],
          }
        : r,
    );

  /** Replaces an element's photo list — the first photo stays in `photo`. */
  const setItemPhotos = (itemId: string, list: string[]) =>
    updateItem(itemId, itemPhotosPatch(list));

  /**
   * Adds photos to the ones an element already carries. It reads the list off
   * the item inside the update rather than from the render that drew the
   * button, so photos taken one after another each land on top of the last.
   */
  const addItemPhotos = (itemId: string, urls: string[]) =>
    editReport((r) => {
      if (!r) return r;
      const items = r.items.map((it) =>
        it.id === itemId ? { ...it, ...itemPhotosPatch([...itemPhotos(it), ...urls]) } : it,
      );
      return { ...r, items };
    });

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
      const to = idx + dir;
      if (idx === -1 || to < 0 || to >= r.items.length) return r;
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

  const handleSave = async () => {
    const latest = reportRef.current;
    if (!latest) return;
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
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
    const latest = reportRef.current;
    try {
      if (latest) await saveReport(latest);
    } catch (err) {
      console.error("[exit-save]", err);
      toast.error("שגיאה בשמירה — בדוק חיבור לאינטרנט. השינויים האחרונים עלולים לא להישמר.");
    } finally {
      navigate("/");
    }
  };

  const handleGenerate = async () => {
    const latest = reportRef.current;
    if (!latest) return;
    if (latest.surveyType === "risk_survey") {
      const missing = latest.items.findIndex((it) => !it.fieldNotes?.trim());
      if (missing !== -1) {
        toast.error(`לתמונה ${missing + 1} חסר תיאור — מומלץ להשלים, אך ניתן להפיק את ה-PDF גם כך`);
      }
    }
    setGenerating(true);
    try {
      // Load the heavy PDF engine on demand (kept out of the initial bundle).
      const [{ generateReportPdf }] = await Promise.all([
        importWithReload(() => import("@/lib/pdf-generate")),
        saveReport(latest),
      ]);
      // Two rAF ticks let React commit any pending renders to the print portal DOM
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
      // On a phone the app shows the pages itself and shares the file from
      // its own button, so the browser is not handed the file at all.
      const { file, pages } = await generateReportPdf(printRef.current, buildPdfFileName(latest), {
        download: !CAN_SHARE_FILES,
      });
      setMadePdf(file);
      if (CAN_SHARE_FILES) {
        setPdfPages(pages);
        setViewerOpen(true);
      } else {
        toast.success("ה-PDF הופק");
      }
    } catch (err) {
      console.error("[PDF]", err);
      toast.error("שגיאה ביצירת ה-PDF");
    } finally {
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

  return (
    <>
    <AppShell>
      {/* Header */}
      {/* In the new design this is a pinned toolbar: back, save and the
          save state stay in reach while scrolling a long report. */}
      <header className={cn(
        "brand-gradient text-white px-4 pb-5 pt-4 safe-top shadow-elev",
        eng && "editor-toolbar sticky top-0 z-20 px-3 pb-2.5 pt-2.5",
      )}>
        <div className={cn("flex items-center justify-between", eng && "gap-2")}>
          <button
            onClick={handleExit}
            className="toolbar-action grid h-10 w-10 shrink-0 place-items-center rounded-full transition-colors"
            aria-label="חזור"
          >
            <ArrowRight className="h-5 w-5" />
          </button>
          <div className={cn("flex items-center gap-1.5", eng ? "min-w-0 flex-1" : "text-sm font-semibold opacity-90")}>
            {eng
              ? <h1 className="truncate text-base font-bold">{reportDisplayNameOr(report, "סקר ללא שם")}</h1>
              : "עריכת דוח"}
            {saveStatus === "pending" && <span className="h-1.5 w-1.5 rounded-full bg-white/60" aria-label="ממתין לשמירה" />}
            {saveStatus === "saving" && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-label="שומר..." />}
            {saveStatus === "saved" && !pendingSync && <Check className="h-3.5 w-3.5 text-emerald-300" aria-label="נשמר בענן" />}
            {saveStatus === "saved" && pendingSync && <Check className="h-3.5 w-3.5 text-amber-300" aria-label="נשמר במכשיר — ממתין לסנכרון" />}
            {saveStatus === "error" && <AlertTriangle className="h-3.5 w-3.5 text-red-300" aria-label="שגיאת שמירה" />}
          </div>
          <button
            onClick={handleSave}
            className="toolbar-action toolbar-action-primary grid h-10 w-10 shrink-0 place-items-center rounded-full transition-colors active:scale-95"
            aria-label="שמור"
          >
            <Save className="h-5 w-5" />
          </button>
        </div>
        {!eng && <h1 className="mt-3 truncate text-xl font-bold">{reportDisplayNameOr(report, "סקר ללא שם")}</h1>}
        {saveStatus === "pending" && <p className={cn("mt-0.5 text-xs opacity-70", eng && "mt-1 ps-11 text-[11px]")}>ממתין לשמירה...</p>}
        {saveStatus === "saving" && <p className={cn("mt-0.5 text-xs opacity-80", eng && "mt-1 ps-11 text-[11px]")}>שומר...</p>}
        {saveStatus === "saved" && !pendingSync && <p className={cn("mt-0.5 text-xs opacity-80", eng && "mt-1 ps-11 text-[11px]")}>✓ נשמר בענן — ניתן לצאת בבטחה</p>}
        {saveStatus === "saved" && pendingSync && <p className={cn("mt-0.5 text-xs text-amber-200", eng && "mt-1 ps-11 text-[11px]")}>✓ נשמר במכשיר — ממתין לסנכרון לענן, ניתן לצאת בבטחה</p>}
        {saveStatus === "error" && <p className={cn("mt-0.5 text-xs text-red-200 font-semibold", eng && "mt-1 ps-11 text-[11px]")}>⚠ שגיאה בשמירה — אל תצא עדיין</p>}
      </header>

      <div className="px-4 pt-4 space-y-4">

        {/* COVER SECTION */}
        <div className="space-y-4">
          {(() => {
            const isEdu = report.surveyType === "education_safety";
            const isWelfare = report.surveyType === "welfare_inspection";
            const isElement = report.surveyType === "element_stability";
            const isRisk = report.surveyType === "risk_survey";
            const isForm8 = report.surveyType === "accessibility_form_8";
            const isForm8Event = report.surveyType === "accessibility_form_8_event";
            return (
              <>
                {isForm8Event ? (
                  <>
                    {/* The blanks in the state's own template, in its order. */}
                    <h3 className="px-1 text-xs font-bold text-primary">חלק א' — פרטי האירוע</h3>
                    <Field label="שם העיר (רשות הרישוי)">
                      <Input value={report.form8LocalAuthority || ""} onChange={(e) => update({ form8LocalAuthority: e.target.value })} placeholder="לדוגמה: אריאל" />
                    </Field>
                    {/* The event's name is also the report's name, so the
                        list of reports shows it rather than "ללא שם". */}
                    <Field label="שם האירוע">
                      <Input value={report.form8EventName || ""} onChange={(e) => update({ form8EventName: e.target.value, placeName: e.target.value })} placeholder="לדוגמה: מופע פתיחת שנה" />
                    </Field>
                    <Field label="כתובת האירוע">
                      <Textarea value={report.form8EventAddress || ""} onChange={(e) => update({ form8EventAddress: e.target.value })} rows={2} />
                    </Field>
                    <Field label="תאריך האירוע">
                      <Input type="date" value={report.form8EventDate || ""} onChange={(e) => update({ form8EventDate: e.target.value })} />
                    </Field>
                    <Field label="כמות האנשים">
                      <Input value={report.form8Attendance || ""} onChange={(e) => update({ form8Attendance: e.target.value })} inputMode="numeric" placeholder="לדוגמה: 2,000" />
                    </Field>
                    <Field label="שם מנהל האירוע">
                      <Input value={report.form8EventManagerName || ""} onChange={(e) => update({ form8EventManagerName: e.target.value })} />
                    </Field>
                    <Field label="טלפון (אופציונלי)">
                      <Input value={report.form8EventPhone || ""} onChange={(e) => update({ form8EventPhone: e.target.value })} dir="ltr" inputMode="tel" />
                    </Field>
                    <Field label="ח.פ (אופציונלי)">
                      <Input value={report.form8EventCompanyId || ""} onChange={(e) => update({ form8EventCompanyId: e.target.value })} dir="ltr" inputMode="numeric" />
                    </Field>
                    <Field label="מס' תיק/בקשה לרישיון עסק (אופציונלי)">
                      <Input value={report.form8FileNumber || ""} onChange={(e) => update({ form8FileNumber: e.target.value })} />
                    </Field>

                    <h3 className="mt-2 px-1 text-xs font-bold text-primary">חלק ג' — חוות הדעת</h3>
                    <label className="flex cursor-pointer select-none items-start gap-2.5 px-1">
                      <input
                        type="checkbox"
                        checked={!!report.form8BuildingApproved}
                        onChange={(e) => update({ form8BuildingApproved: e.target.checked })}
                        className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
                      />
                      <span className="text-sm leading-relaxed">הוראות הנגישות מכוח תקנות הנגישות לבניין קיים/חדש — מקום שאינו בניין.</span>
                    </label>
                    <label className="flex cursor-pointer select-none items-start gap-2.5 px-1">
                      <input
                        type="checkbox"
                        checked={!!report.form8ServiceApproved}
                        onChange={(e) => update({ form8ServiceApproved: e.target.checked })}
                        className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
                      />
                      <span className="text-sm leading-relaxed">הוראות הנגישות מכוח תקנות הנגישות לשירות.</span>
                    </label>
                    <Field label="תאריך הביקור והחתימה">
                      <Input type="date" value={report.form8OpinionDate || ""} onChange={(e) => update({ form8OpinionDate: e.target.value })} />
                    </Field>

                    <h3 className="mt-2 px-1 text-xs font-bold text-primary">שם וחתימה</h3>
                    <p className="px-1 text-xs text-muted-foreground">
                      הפרטים נטענו מהגדרות החשבון. עריכה כאן תשפיע רק על הדוח הנוכחי.
                    </p>
                    <Field label='מורשה מתו"ס — שם'>
                      <Input value={report.form8ExpertName || ""} onChange={(e) => update({ form8ExpertName: e.target.value })} />
                    </Field>
                    <Field label='מורשה מתו"ס — ת"ז'>
                      <Input value={report.form8ExpertId || ""} onChange={(e) => update({ form8ExpertId: e.target.value })} dir="ltr" />
                    </Field>
                    <Field label='מורשה מתו"ס — מס׳ רישום'>
                      <Input value={report.form8ExpertRegistrationNumber || ""} onChange={(e) => update({ form8ExpertRegistrationNumber: e.target.value })} dir="ltr" />
                    </Field>
                    <Field label='מורשה מתו"ס — שם הפנקס'>
                      <Input value={report.form8ExpertRegistryName || ""} onChange={(e) => update({ form8ExpertRegistryName: e.target.value })} />
                    </Field>
                    <Field label="מורשה שירות — שם">
                      <Input value={report.form8ServiceExpertName || ""} onChange={(e) => update({ form8ServiceExpertName: e.target.value })} />
                    </Field>
                    <Field label='מורשה שירות — ת"ז'>
                      <Input value={report.form8ServiceExpertId || ""} onChange={(e) => update({ form8ServiceExpertId: e.target.value })} dir="ltr" />
                    </Field>
                    <Field label="מורשה שירות — מס׳ רישום">
                      <Input value={report.form8ServiceRegistrationNumber || ""} onChange={(e) => update({ form8ServiceRegistrationNumber: e.target.value })} dir="ltr" />
                    </Field>
                    <Field label="מורשה שירות — שם הפנקס">
                      <Input value={report.form8ServiceRegistryName || ""} onChange={(e) => update({ form8ServiceRegistryName: e.target.value })} />
                    </Field>
                    <Field label="כתובת">
                      <Input value={report.form8ExpertAddress || ""} onChange={(e) => update({ form8ExpertAddress: e.target.value })} />
                    </Field>
                    <Field label="מספר טלפון">
                      <Input value={report.form8ExpertPhone || ""} onChange={(e) => update({ form8ExpertPhone: e.target.value })} dir="ltr" />
                    </Field>
                    <Field label='כתובת דוא"ל'>
                      <Input value={report.form8ExpertEmail || ""} onChange={(e) => update({ form8ExpertEmail: e.target.value })} dir="ltr" />
                    </Field>
                    <Field label="חותמת וחתימה">
                      <PhotoPicker value={report.form8ExpertSignature} onChange={(u) => update({ form8ExpertSignature: u })} aspect="video" label="עדכן חותמת לדוח זה בלבד" />
                    </Field>
                  </>
                ) : isForm8 ? (
                  <>
                    <h3 className="px-1 text-xs font-bold text-primary">חלק א' — פרטי העסק</h3>
                    <Field label="אל: רשות רישוי עסקים">
                      <Input value={report.form8LocalAuthority || ""} onChange={(e) => update({ form8LocalAuthority: e.target.value })} placeholder="שם הרשות המקומית" />
                    </Field>
                    <Field label="מס' תיק/בקשה לרישיון עסק">
                      <Input value={report.form8FileNumber || ""} onChange={(e) => update({ form8FileNumber: e.target.value })} />
                    </Field>
                    <Field label="שם העסק">
                      <Textarea value={report.form8BusinessName || ""} onChange={(e) => update({ form8BusinessName: e.target.value })} rows={2} placeholder="שם העסק, ובמידת הצורך גם תיאור/שם האירוע" />
                    </Field>
                    <Field label="תאריך האירוע (אם רלוונטי)">
                      <Input type="date" value={report.form8EventDate || ""} onChange={(e) => update({ form8EventDate: e.target.value })} />
                    </Field>
                    <Field label="מספר משתתפים / תפוסה">
                      <Input value={report.form8Attendance || ""} onChange={(e) => update({ form8Attendance: e.target.value })} inputMode="numeric" />
                    </Field>
                    <Field label="מס' פריט רישוי">
                      <Input value={report.form8LicenseItemNumber || ""} onChange={(e) => update({ form8LicenseItemNumber: e.target.value })} />
                    </Field>
                    <Field label="כתובת העסק">
                      <Textarea value={report.form8BusinessAddress || ""} onChange={(e) => update({ form8BusinessAddress: e.target.value })} rows={2} />
                    </Field>
                    <Field label="בעל/ת העסק">
                      <Input value={report.form8BusinessOwnerName || ""} onChange={(e) => update({ form8BusinessOwnerName: e.target.value })} />
                    </Field>
                    <Field label='ת.ז./ח.פ'>
                      <Input value={report.form8BusinessOwnerId || ""} onChange={(e) => update({ form8BusinessOwnerId: e.target.value })} dir="ltr" inputMode="numeric" />
                    </Field>
                    <Field label="תאריך הבדיקה">
                      <Input type="date" value={report.surveyDate} onChange={(e) => update({ surveyDate: e.target.value })} />
                    </Field>

                    <h3 className="mt-2 px-1 text-xs font-bold text-primary">חלק ב' — פרטי מורשה נגישות</h3>
                    <p className="px-1 text-xs text-muted-foreground">
                      הפרטים נטענו מהגדרות החשבון. עריכה כאן תשפיע רק על הדוח הנוכחי.
                    </p>
                    <Field label='מורשה מתו"ס — שם'>
                      <Input value={report.form8ExpertName || ""} onChange={(e) => update({ form8ExpertName: e.target.value })} />
                    </Field>
                    <Field label='מורשה מתו"ס — ת"ז'>
                      <Input value={report.form8ExpertId || ""} onChange={(e) => update({ form8ExpertId: e.target.value })} dir="ltr" />
                    </Field>
                    <Field label='מורשה מתו"ס — מס׳ רישום'>
                      <Input value={report.form8ExpertRegistrationNumber || ""} onChange={(e) => update({ form8ExpertRegistrationNumber: e.target.value })} dir="ltr" />
                    </Field>
                    <Field label='מורשה מתו"ס — שם הפנקס'>
                      <Input value={report.form8ExpertRegistryName || ""} onChange={(e) => update({ form8ExpertRegistryName: e.target.value })} />
                    </Field>
                    <Field label="מורשה שירות — שם">
                      <Input value={report.form8ServiceExpertName || ""} onChange={(e) => update({ form8ServiceExpertName: e.target.value })} />
                    </Field>
                    <Field label='מורשה שירות — ת"ז'>
                      <Input value={report.form8ServiceExpertId || ""} onChange={(e) => update({ form8ServiceExpertId: e.target.value })} dir="ltr" />
                    </Field>
                    <Field label="מורשה שירות — מס׳ רישום">
                      <Input value={report.form8ServiceRegistrationNumber || ""} onChange={(e) => update({ form8ServiceRegistrationNumber: e.target.value })} dir="ltr" />
                    </Field>
                    <Field label="מורשה שירות — שם הפנקס">
                      <Input value={report.form8ServiceRegistryName || ""} onChange={(e) => update({ form8ServiceRegistryName: e.target.value })} />
                    </Field>
                    <Field label="כתובת">
                      <Input value={report.form8ExpertAddress || ""} onChange={(e) => update({ form8ExpertAddress: e.target.value })} />
                    </Field>
                    <Field label="מספר טלפון">
                      <Input value={report.form8ExpertPhone || ""} onChange={(e) => update({ form8ExpertPhone: e.target.value })} dir="ltr" />
                    </Field>
                    <Field label='כתובת דוא"ל'>
                      <Input value={report.form8ExpertEmail || ""} onChange={(e) => update({ form8ExpertEmail: e.target.value })} dir="ltr" />
                    </Field>
                    <Field label="חתימת המורשה">
                      <PhotoPicker value={report.form8ExpertSignature} onChange={(u) => update({ form8ExpertSignature: u })} aspect="video" label="עדכן חתימה לדוח זה בלבד" />
                    </Field>
                  </>
                ) : isRisk ? (
                  <>
                    <Field label="שם האירוע">
                      <Input value={report.placeName} onChange={(e) => update({ placeName: e.target.value })} placeholder="לדוגמה: פארק רמון גבעת שמואל" autoComplete="off" />
                    </Field>
                    <Field label="שם הלקוח / הרשות">
                      <Input value={report.clientName} onChange={(e) => update({ clientName: e.target.value })} autoComplete="organization" />
                    </Field>
                    <Field label="מיקום האירוע">
                      <Input value={report.address} onChange={(e) => update({ address: e.target.value })} autoComplete="street-address" />
                    </Field>
                    <Field label="תאריך הסיור">
                      <Input type="date" value={report.surveyDate} onChange={(e) => update({ surveyDate: e.target.value })} />
                    </Field>
                    <Field label="שם עורך הדו״ח">
                      <Input value={report.riskInspectorName || ""} onChange={(e) => update({ riskInspectorName: e.target.value })} />
                    </Field>
                  </>
                ) : isElement ? (
                  <>
                    <Field label="שם הסקר">
                      <Input value={report.placeName} onChange={(e) => update({ placeName: e.target.value })} placeholder="לדוגמה: בדיקת יציבות - אתר X" autoComplete="off" />
                    </Field>
                    <Field label="שם המזמין">
                      <Input value={report.clientName} onChange={(e) => update({ clientName: e.target.value })} autoComplete="organization" />
                    </Field>
                    <Field label="שם הבודק">
                      <Input value={report.elementInspectorName || ""} onChange={(e) => update({ elementInspectorName: e.target.value })} />
                    </Field>
                    <Field label="מיקום">
                      <Input value={report.address} onChange={(e) => update({ address: e.target.value })} autoComplete="street-address" />
                    </Field>
                    <Field label="תאריך הבדיקה">
                      <Input type="date" value={report.surveyDate} onChange={(e) => update({ surveyDate: e.target.value })} />
                    </Field>
                    <Field label="הקדמה (טקסט חופשי)">
                      <Textarea value={report.elementIntroText || ""} onChange={(e) => update({ elementIntroText: e.target.value })} rows={3} placeholder="פסקת פתיחה חופשית שתופיע מתחת לפרטי הדוח" />
                    </Field>
                  </>
                ) : isWelfare ? (
                  <>
                    <Field label="שם המסגרת">
                      <Input value={report.placeName} onChange={(e) => update({ placeName: e.target.value })} placeholder="שם המסגרת שנבדקה" autoComplete="organization" />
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
                      <Input value={report.address} onChange={(e) => update({ address: e.target.value })} autoComplete="street-address" />
                    </Field>
                    <Field label="בעלות הנכס">
                      <Input value={report.welfarePropertyOwner || ""} onChange={(e) => update({ welfarePropertyOwner: e.target.value })} />
                    </Field>
                    <Field label="שם המנהל">
                      <Input value={report.welfareManagerName || ""} onChange={(e) => update({ welfareManagerName: e.target.value })} />
                    </Field>
                    <Field label="נייד המנהל">
                      <Input value={report.welfareManagerPhone || ""} onChange={(e) => update({ welfareManagerPhone: e.target.value })} dir="ltr" />
                    </Field>
                    <Field label="ייעוד המסגרת">
                      <div className="flex gap-2 flex-wrap">
                        {([
                          { v: "outside_home", label: "מסגרת חוץ ביתית" },
                          { v: "daily", label: "מסגרת יומית" },
                          { v: "other", label: "אחר" },
                        ] as const).map(({ v, label }) => (
                          <button
                            key={v}
                            type="button"
                            onClick={() => update({ welfarePurposeType: report.welfarePurposeType === v ? undefined : v })}
                            className={cn(
                              "rounded-lg border py-2 px-3 text-sm font-semibold transition-colors",
                              report.welfarePurposeType === v
                                ? "bg-primary text-primary-foreground border-primary"
                                : "bg-background text-muted-foreground border-border hover:border-primary/50"
                            )}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                      {report.welfarePurposeType === "other" && (
                        <Input className="mt-2" value={report.welfarePurposeOther || ""} onChange={(e) => update({ welfarePurposeOther: e.target.value })} placeholder="פרט..." />
                      )}
                    </Field>
                    <Field label="תאריך המבדק">
                      <Input type="date" value={report.surveyDate} onChange={(e) => update({ surveyDate: e.target.value })} />
                    </Field>
                    <Field label="תמונת המסגרת">
                      <PhotoPicker value={report.coverPhoto} onChange={(u) => update({ coverPhoto: u })} label="צרף תמונה" />
                    </Field>
                  </>
                ) : isEdu ? (
                  <>
                    <Field label="הישוב">
                      <Input value={report.city || ""} onChange={(e) => update({ city: e.target.value })} placeholder="לדוגמה: זכרון יעקב" />
                    </Field>
                    <Field label="הבעלות / הרשות">
                      <Input value={report.clientName} onChange={(e) => update({ clientName: e.target.value })} placeholder="לדוגמה: מועצה מקומית זכרון יעקב" />
                    </Field>
                    <Field label="שם המוסד">
                      <Input value={report.placeName} onChange={(e) => update({ placeName: e.target.value })} placeholder="לדוגמה: בית ספר יסודי א'" autoComplete="organization" />
                    </Field>
                    <Field label="סמל המוסד">
                      <Input value={report.institutionSymbol || ""} onChange={(e) => update({ institutionSymbol: e.target.value })} />
                    </Field>
                    <Field label="מספר תלמידים וכיתות">
                      <Input value={report.studentCount || ""} onChange={(e) => update({ studentCount: e.target.value })} placeholder="לדוגמה: 320 תלמידים, 12 כיתות" />
                    </Field>
                    <Field label="כתובת המוסד">
                      <Input value={report.address} onChange={(e) => update({ address: e.target.value })} autoComplete="street-address" />
                    </Field>
                    <Field label="שנת הקמה">
                      <Input value={report.establishedYear || ""} onChange={(e) => update({ establishedYear: e.target.value })} placeholder="לדוגמה: 1985" />
                    </Field>
                    <Field label="טלפון המוסד">
                      <Input value={report.institutionPhone || ""} onChange={(e) => update({ institutionPhone: e.target.value })} placeholder="04-0000000" dir="ltr" />
                    </Field>
                    <Field label="שם המנהל/ת">
                      <Input value={report.principalName || ""} onChange={(e) => update({ principalName: e.target.value })} />
                    </Field>
                    <Field label="שם המפקח">
                      <Input value={report.supervisorName || ""} onChange={(e) => update({ supervisorName: e.target.value })} />
                    </Field>
                    <Field label="משתתפים מטעם המוסד החינוכי">
                      <Input value={report.institutionParticipants || ""} onChange={(e) => update({ institutionParticipants: e.target.value })} />
                    </Field>
                    <Field label="משתתפים מטעם הרשות">
                      <Input value={report.authorityParticipants || ""} onChange={(e) => update({ authorityParticipants: e.target.value })} placeholder='לדוגמה: קב"ט — שם' />
                    </Field>
                    <Field label="תאריך המבדק">
                      <Input type="date" value={report.surveyDate} onChange={(e) => update({ surveyDate: e.target.value })} />
                    </Field>
                    <Field label="תמונת המוסד">
                      <PhotoPicker value={report.coverPhoto} onChange={(u) => update({ coverPhoto: u })} label="צרף תמונה" />
                    </Field>
                    <Field label="הערות כלליות (אופציונלי)">
                      <Textarea value={report.generalNotes || ""} onChange={(e) => update({ generalNotes: e.target.value })} rows={3} placeholder="הערות שיופיעו לפני פירוט הממצאים" />
                    </Field>
                  </>
                ) : (
                  <>
                    <Field label="שם המקום / העסק">
                      <Input value={report.placeName} onChange={(e) => update({ placeName: e.target.value })} placeholder="לדוגמה: בית קפה הגליל" autoComplete="organization" />
                    </Field>
                    <Field label="שם הלקוח">
                      <Input value={report.clientName} onChange={(e) => update({ clientName: e.target.value })} autoComplete="name" />
                    </Field>
                    <Field label="כתובת">
                      <Input value={report.address} onChange={(e) => update({ address: e.target.value })} autoComplete="street-address" />
                    </Field>
                    <Field label="תאריך הסקר">
                      <Input type="date" value={report.surveyDate} onChange={(e) => update({ surveyDate: e.target.value })} />
                    </Field>
                    <Field label="סוג מסמך">
                      <div className="flex gap-2">
                        {(["survey", "approval"] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => update({ reportMode: m })}
                            className={cn(
                              "flex-1 rounded-lg border py-2 text-sm font-semibold transition-colors",
                              (report.reportMode ?? "survey") === m
                                ? "bg-primary text-primary-foreground border-primary"
                                : "bg-background text-muted-foreground border-border hover:border-primary/50"
                            )}
                          >
                            {m === "survey" ? "סקר" : "אישור"}
                          </button>
                        ))}
                      </div>
                    </Field>
                    {(!report.surveyType || report.surveyType === "accessibility") && (() => {
                      // The two certifications the report covers. Chosen when
                      // the report is created; changeable here, since which
                      // consultant goes out can change after the fact.
                      const checks = scopeChecks(accessibilityScopeOf(report));
                      const setScope = (matos: boolean, service: boolean) => {
                        const next = scopeFromChecks(matos, service);
                        if (next) update({ accessibilityScope: next });
                      };
                      return (
                        <Field label="הסמכות הדוח">
                          <div className="space-y-2">
                            {([
                              ["matos", 'מורשה נגישות מתו״ס', checks.matos, (v: boolean) => setScope(v, checks.service)] as const,
                              ["service", "מורשה נגישות שירות", checks.service, (v: boolean) => setScope(checks.matos, v)] as const,
                            ]).map(([key, label, checked, set]) => (
                              <label
                                key={key}
                                className={cn(
                                  "flex cursor-pointer select-none items-center gap-3 rounded-xl border-2 px-3 py-3 transition-colors",
                                  checked ? "border-primary bg-primary/10" : "border-border bg-background",
                                )}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(e) => set(e.target.checked)}
                                  className="h-5 w-5 flex-shrink-0 accent-primary"
                                />
                                <span className={cn("text-sm font-semibold", checked && "text-primary")}>{label}</span>
                              </label>
                            ))}
                          </div>
                          <p className="mt-2 text-xs text-muted-foreground">
                            כותרת הדוח: <strong>{`${(report.reportMode ?? "survey") === "approval" ? "אישור" : "סקר"} ${accessibilityScopeLabel(accessibilityScopeOf(report))}`}</strong>
                          </p>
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
                    <Field label="תמונת שער">
                      <PhotoPicker value={report.coverPhoto} onChange={(u) => update({ coverPhoto: u })} label="צרף תמונת חזית" />
                    </Field>
                    <Field label="הערות כלליות (אופציונלי)">
                      <Textarea value={report.generalNotes || ""} onChange={(e) => update({ generalNotes: e.target.value })} rows={4} placeholder="הערות שיופיעו בעמוד התקציר" />
                    </Field>
                  </>
                )}
              </>
            );
          })()}
        </div>

        {/* CHECKLIST SECTION */}
        <div className="space-y-3 pb-20">
          {/* Form 8 doesn't use the generic findings/items list at all — its
              content lives in form8Requirements (Part D), rendered further
              below as its own dedicated section. */}
          {report.surveyType !== "accessibility_form_8" && report.surveyType !== "accessibility_form_8_event" && (
          <>
          <div className="flex items-center gap-3 pt-2">
            <div className="flex-1 h-px bg-border" />
            <span className="text-xs font-semibold text-muted-foreground">
              {report.surveyType === "element_stability" ? "אלמנטים" : report.surveyType === "risk_survey" ? "מפגעים" : "ממצאים"} ({report.items.length})
            </span>
            <div className="flex-1 h-px bg-border" />
          </div>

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

          {report.items.map((item, idx) => {
            const refPhotos = item.referencePhotos && item.referencePhotos.length > 0
              ? item.referencePhotos
              : (item.referencePhoto ? [item.referencePhoto] : []);
            // ── Risk survey: dedicated photo+caption card ──
            if (report.surveyType === "risk_survey") {
              return (
                <div key={item.id} className="rounded-2xl border border-border border-r-4 border-r-[#c2410c] bg-card shadow-soft animate-fade-in overflow-hidden">
                  <div className="px-4 pt-3 pb-2 bg-muted/30 border-b border-border/60 flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-muted-foreground">מפגע {idx + 1}</span>
                    <div className="flex items-center gap-1.5">
                      <button onClick={() => moveItem(item.id, -1)} disabled={idx === 0} className="text-muted-foreground hover:text-foreground disabled:opacity-30 text-sm px-1" aria-label="הזז למעלה">▲</button>
                      <button onClick={() => moveItem(item.id, 1)} disabled={idx === report.items.length - 1} className="text-muted-foreground hover:text-foreground disabled:opacity-30 text-sm px-1" aria-label="הזז למטה">▼</button>
                      <button onClick={() => removeItem(item.id)} className="text-muted-foreground hover:text-destructive" aria-label="מחק"><Trash2 className="h-4 w-4" /></button>
                    </div>
                  </div>
                  <div className="px-4 py-3 space-y-3">
                    {item.photo ? (
                      <div className="relative">
                        <img src={item.photo} alt="" className="w-full max-h-64 object-contain rounded-lg border border-border bg-muted" />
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
                          onClick={() => updateItem(item.id, { photo: undefined })}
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
                      <PhotoPicker
                        value={undefined}
                        onChange={(url) => updateItem(item.id, { photo: url })}
                        label="צרף תמונת המפגע"
                      />
                    )}
                    <div>
                      <Label className="mb-1 block text-xs font-semibold text-foreground">תיאור המפגע</Label>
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
              const isOk = item.status === "compliant";
              const elementPhotos = itemPhotos(item);
              return (
                <div key={item.id} className="rounded-2xl border border-border border-r-4 border-r-[#0f766e] bg-card shadow-soft animate-fade-in overflow-hidden">
                  <div className="px-4 pt-3 pb-2 bg-muted/30 border-b border-border/60 flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-muted-foreground">מס׳ סד׳ {idx + 1}</span>
                    <div className="flex items-center gap-1.5">
                      <button onClick={() => moveItem(item.id, -1)} disabled={idx === 0} className="text-muted-foreground hover:text-foreground disabled:opacity-30 text-sm px-1" aria-label="הזז למעלה">▲</button>
                      <button onClick={() => moveItem(item.id, 1)} disabled={idx === report.items.length - 1} className="text-muted-foreground hover:text-foreground disabled:opacity-30 text-sm px-1" aria-label="הזז למטה">▼</button>
                      <button onClick={() => duplicateItem(item.id)} className="text-muted-foreground hover:text-primary text-xs px-1" aria-label="שכפל">⧉</button>
                      <button onClick={() => removeItem(item.id)} className="text-muted-foreground hover:text-destructive" aria-label="מחק"><Trash2 className="h-4 w-4" /></button>
                    </div>
                  </div>
                  <div className="px-4 py-3 space-y-3">
                    <div>
                      <Label className="mb-1 block text-xs font-semibold text-foreground">תיאור האלמנט</Label>
                      <Textarea value={item.title} onChange={(e) => updateItem(item.id, { title: e.target.value })} placeholder="תיאור האלמנט שנבדק..." rows={2} />
                    </div>
                    <div>
                      <Label className="mb-1 block text-xs font-semibold text-foreground">תמונות האלמנט (אופציונלי)</Label>
                      <div className="space-y-2">
                        {elementPhotos.length > 0 && (
                          <div className={cn("grid gap-1.5", elementPhotos.length === 1 ? "grid-cols-1" : "grid-cols-2")}>
                            {elementPhotos.map((p, i) => (
                              <div key={i} className="relative">
                                <img
                                  src={p}
                                  alt={`${item.title || "אלמנט"} ${i + 1}`}
                                  className={cn(
                                    "w-full rounded-lg border border-border bg-muted",
                                    elementPhotos.length === 1 ? "max-h-64 object-contain" : "aspect-square object-cover",
                                  )}
                                />
                                <button
                                  type="button"
                                  onClick={() => setItemPhotos(item.id, elementPhotos.filter((_, j) => j !== i))}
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
                          onAdd={(urls) => addItemPhotos(item.id, urls)}
                          label={elementPhotos.length ? "הוסף עוד תמונה לאלמנט זה" : "צרף תמונת האלמנט"}
                        />
                      </div>
                    </div>
                    <div>
                      <Label className="mb-1 block text-xs font-semibold text-foreground">סטטוס</Label>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => updateItem(item.id, { status: "compliant" })}
                          className={cn("flex-1 rounded-lg border-2 py-2 text-sm font-bold transition-colors",
                            isOk ? "border-success bg-success/15 text-success ring-2 ring-success/40" : "border-border bg-background text-muted-foreground hover:border-success/50")}
                        >תקין</button>
                        <button
                          type="button"
                          onClick={() => updateItem(item.id, { status: "non_compliant" })}
                          className={cn("flex-1 rounded-lg border-2 py-2 text-sm font-bold transition-colors",
                            item.status === "non_compliant" ? "border-destructive bg-destructive/10 text-destructive ring-2 ring-destructive/30" : "border-border bg-background text-muted-foreground hover:border-destructive/50")}
                        >לא תקין</button>
                      </div>
                    </div>
                    <div>
                      <Label className="mb-1 block text-xs font-semibold text-foreground">חישוב / מלל טכני (אופציונלי)</Label>
                      <Textarea value={item.fieldNotes || ""} onChange={(e) => updateItem(item.id, { fieldNotes: e.target.value })} placeholder="נוסחאות, חישובים, יחידות — כל תווי המקלדת נתמכים..." rows={3} dir="rtl" style={{ unicodeBidi: "plaintext" }} />
                    </div>
                  </div>
                </div>
              );
            }
            const fieldPhotos = itemPhotos(item);
            return (
              <div key={item.id} className="rounded-2xl border border-border border-r-4 border-r-destructive bg-card shadow-soft animate-fade-in overflow-hidden">

                {/* ── Template data: the finding as the template words it ── */}
                <div className="px-4 pt-3 pb-3 bg-muted/30 border-b border-border/60">
                  <div className="flex items-start justify-between gap-2 mb-1">
                    <span className="text-xs font-semibold text-muted-foreground">ממצא {idx + 1}</span>
                    <button onClick={() => removeItem(item.id)} className="text-muted-foreground hover:text-destructive -mt-0.5" aria-label="מחק">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  {!item.notes ? (
                    <input
                      value={item.title}
                      onChange={(e) => updateItem(item.id, { title: e.target.value })}
                      placeholder="שם הממצא"
                      className="w-full font-bold text-sm text-foreground leading-snug bg-transparent border-b border-dashed border-muted-foreground/40 focus:border-primary focus:outline-none pb-0.5"
                    />
                  ) : (
                    <p className="font-bold text-sm text-foreground leading-snug">{item.title || "ממצא ללא כותרת"}</p>
                  )}
                  {item.notes && (
                    <div className="mt-2 rounded-lg bg-background/70 px-2.5 py-1.5 text-xs text-foreground/80 leading-relaxed">
                      <span className="font-semibold text-foreground">ממצא: </span>{item.notes}
                    </div>
                  )}
                  {/* The solution arrives from the template, but it is what
                      the client reads and acts on, so it is edited here —
                      in place, in the box it is printed in. */}
                  <div className="mt-1.5 rounded-lg bg-primary/5 border border-primary/15 px-2.5 py-1.5">
                    <Label className="mb-0.5 block text-xs font-semibold text-primary">פתרון</Label>
                    <AutoTextarea
                      value={item.suggestedCorrection || ""}
                      onChange={(e) => updateItem(item.id, { suggestedCorrection: e.target.value || undefined })}
                      placeholder="הצעה לתיקון — אפשר לערוך או להוסיף..."
                      rows={2}
                      className="min-h-0 border-0 bg-transparent p-0 text-xs leading-relaxed text-foreground/80 shadow-none focus-visible:ring-0 focus-visible:ring-offset-0"
                    />
                  </div>
                  {refPhotos.length > 0 && (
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
                <div className="px-4 py-3 space-y-3">
                  {/* A finding can carry as many photos as the consultant
                      took of it. Append mode: each one joins the others. */}
                  <div>
                    <Label className="mb-1 block text-xs font-semibold text-foreground">תמונות מצב קיים</Label>
                    <div className="space-y-2">
                      {fieldPhotos.length > 0 && (
                        <div className={cn("grid gap-1.5", fieldPhotos.length === 1 ? "grid-cols-1" : "grid-cols-2")}>
                          {fieldPhotos.map((p, i) => (
                            <div key={i} className="relative">
                              <img
                                src={p}
                                alt=""
                                className={cn(
                                  "w-full rounded-lg border border-border bg-muted",
                                  fieldPhotos.length === 1 ? "max-h-64 object-contain" : "aspect-square object-cover",
                                )}
                              />
                              <button
                                type="button"
                                onClick={() => setItemPhotos(item.id, fieldPhotos.filter((_, j) => j !== i))}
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
                        onAdd={(urls) => addItemPhotos(item.id, urls)}
                        label={fieldPhotos.length ? "הוסף עוד תמונה לממצא זה" : "צרף תמונה מהשטח"}
                      />
                    </div>
                  </div>

                  <div>
                    <Label className="mb-1 block text-xs font-semibold text-foreground">
                      {item.documentation ? "תיאור" : "פירוט מצב קיים"}
                    </Label>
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
                    <label className="flex cursor-pointer select-none items-start gap-2.5 rounded-xl border border-border bg-muted/40 px-3 py-2.5">
                      <input
                        type="checkbox"
                        checked={!!item.documentation}
                        onChange={(e) => updateItem(item.id, {
                          documentation: e.target.checked ? true : undefined,
                          ...(e.target.checked ? { includeInCost: false, priority: undefined } : {}),
                        })}
                        className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
                      />
                      <span className="text-xs leading-relaxed">
                        <span className="font-semibold text-foreground">תיעוד, לא ליקוי</span>
                        <span className="block text-muted-foreground">
                          תמונה שמתארת את המקום או האירוע. תודפס בנפרד, בלי מספור ממצא ובלי עלות.
                        </span>
                      </span>
                    </label>
                  )}

                  {report.surveyType && report.surveyType !== "accessibility" && (
                  <div className="flex items-center gap-2">
                    <Label className="shrink-0 text-xs text-muted-foreground">קדימות</Label>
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
                    <Label className="shrink-0 text-xs text-muted-foreground">מחיר יחידה (₪)</Label>
                    <Input
                      type="number"
                      inputMode="numeric"
                      value={item.estimatedCost || ""}
                      onFocus={selectOnFocus}
                      onChange={(e) => updateItem(item.id, { estimatedCost: Number(e.target.value) || 0 })}
                      className="h-9 w-24 min-w-0"
                      placeholder="0"
                    />
                    <Label className="shrink-0 text-xs text-muted-foreground">כמות</Label>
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
                      <span className="text-xs text-muted-foreground">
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

              </div>
            );
          })}

          {/* Risk surveys had no way to add a hazard at all: every one of
              them had to arrive as a photograph, so a hazard noticed without
              a camera to hand could not be written down. */}
          <Button onClick={addItem} variant="outline" className="w-full gap-2 rounded-2xl border-2 border-[#1e3a8a] text-[#1e3a8a] font-bold hover:bg-[#1e3a8a]/10">
            <Plus className="h-4 w-4" /> {report.surveyType === "element_stability"
              ? "אלמנט חדש"
              : report.surveyType === "risk_survey" ? "מפגע חדש" : "ממצא חדש"}
          </Button>

          {report.surveyType !== "element_stability" && report.surveyType !== "risk_survey" && report.surveyType !== "general_safety" && (
          <div className="editor-total rounded-2xl bg-primary text-primary-foreground p-4 shadow-glow">
            <div className="flex items-center justify-between">
              <span className="text-sm opacity-90">אומדן תיקונים כולל</span>
              <strong className="text-xl">{formatCurrency(totalCost)}</strong>
            </div>
          </div>
          )}
          </>
          )}

          {/* Form 8 — חלק ג' (חוות הדעת), חלק ד' (14 דרישות), חלק ה' (אישור בעל העסק) */}
          {report.surveyType === "accessibility_form_8" && (() => {
            const requirements = report.form8Requirements?.length
              ? report.form8Requirements
              : Array.from({ length: 14 }, (_, i) => ({ id: i + 1, response: "" }));
            // Rows 6 and 7 are one per viewing position, so they follow the
            // count the consultant writes in row 4 — the row they fill in
            // anyway, rather than a second field beside it. Changing that
            // count rewrites both rows, by request: they are the same number
            // in nearly every report, and the consultant edits the exception
            // by hand afterwards. An edit therefore holds until the count in
            // row 4 changes again.
            const setRequirement = (id: number, response: string) => {
              const rows = requirements.map((r) => (r.id === id ? { ...r, response } : r));
              if (id !== 4) return update({ form8Requirements: rows });

              const prev = viewingPositionsFromText(requirements.find((r) => r.id === 4)?.response ?? "");
              const next = viewingPositionsFromText(response);
              if (next === null || next === prev) return update({ form8Requirements: rows });

              update({
                form8Requirements: rows.map((r) => {
                  const nextText = derivedRowText(r.id, next);
                  return nextText === null ? r : { ...r, response: nextText };
                }),
              });
            };
            return (
              <>
                <div dir="rtl" className="rounded-2xl border-2 border-primary/20 bg-card p-4 space-y-3">
                  <h3 className="font-bold text-sm text-primary">חלק ג' — חוות הדעת</h3>
                  <label className="flex items-start gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={!!report.form8BuildingApproved}
                      onChange={(e) => update({ form8BuildingApproved: e.target.checked })}
                      className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
                    />
                    <span className="text-sm leading-relaxed">
                      הוראות הנגישות החלות על העסק מכוח תקנות הנגישות לבניין קיים/חדש מתקיימות.
                    </span>
                  </label>
                  <label className="flex items-start gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={!!report.form8ServiceApproved}
                      onChange={(e) => update({ form8ServiceApproved: e.target.checked })}
                      className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
                    />
                    <span className="text-sm leading-relaxed">
                      הוראות הנגישות החלות על העסק מכוח תקנות הנגישות לשירות מתקיימות.
                    </span>
                  </label>
                  <Field label="יום הכרת הנתונים">
                    <Input type="date" value={report.form8InspectionDataDate || ""} onChange={(e) => update({ form8InspectionDataDate: e.target.value })} />
                  </Field>
                  <Field label="תאריך חוות הדעת (ליד חתימת המורשה)">
                    <Input type="date" value={report.form8OpinionDate || ""} onChange={(e) => update({ form8OpinionDate: e.target.value })} />
                  </Field>
                </div>

                <div dir="rtl" className="rounded-2xl border-2 border-primary/20 bg-card p-4 space-y-2">
                  <h3 className="font-bold text-sm text-primary">חלק ד' — התאמות נגישות בבניין קיים שאינן באחריות בעל העסק</h3>
                  <p className="text-xs text-muted-foreground">
                    יש למלא רק עבור עסק בבניין ציבורי קיים שהיתר הקמתו הוגש לפני 1.8.2009. יש להזין את התייחסותך לכל סעיף.
                  </p>
                  {requirements.map((req, i) => {
                    // Rows 4 and 5 carry the reference table from the source
                    // DOCX. The consultant reads the row that applies and
                    // writes the requirement themselves — the app does not
                    // pick a row or compute a number, because the regulations
                    // round in ways that need professional judgment.
                    const def = FORM8_REQUIREMENTS[i];
                    return (
                    <div key={req.id} className="rounded-xl border border-border bg-background p-3 space-y-2">
                      <div className="flex items-start gap-2 text-xs font-semibold text-foreground">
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
                          <span className="mt-1 block text-[10px] text-muted-foreground">טבלת התקן — הקש להגדלה</span>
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
                        <p className="text-[10px] text-muted-foreground">
                          מספר העמדות שתכתוב כאן ממלא את סעיף 6 (מושבים מותאמים) וסעיף 7 (חניות נגישות). שינוי המספר כאן מעדכן אותם מחדש — עריכה ידנית שלהם נשמרת עד לשינוי הבא.
                        </p>
                      )}
                    </div>
                    );
                  })}
                </div>

                <div dir="rtl" className="rounded-2xl border-2 border-primary/20 bg-card p-4 space-y-3">
                  <h3 className="font-bold text-sm text-primary">אישור בעל העסק לעניין העברת הרשימה לחייב</h3>
                  <Field label="שם בעל העסק (החתום)">
                    <Input
                      value={report.form8OwnerDeclarationName ?? report.form8BusinessOwnerName ?? ""}
                      onChange={(e) => update({ form8OwnerDeclarationName: e.target.value })}
                    />
                  </Field>
                  <Field label="חתימת בעל העסק (אופציונלי)">
                    <PhotoPicker value={report.form8OwnerSignature} onChange={(u) => update({ form8OwnerSignature: u })} aspect="video" label="העלה חתימה" />
                  </Field>
                  <Field label="תאריך חתימת בעל העסק (אופציונלי)">
                    <Input type="date" value={report.form8OwnerSignatureDate || ""} onChange={(e) => update({ form8OwnerSignatureDate: e.target.value })} />
                  </Field>
                </div>
              </>
            );
          })()}

          {/* Risk survey — fencing guidance note (once, at the end) */}
          {report.surveyType === "risk_survey" && (
            <div dir="rtl" className="rounded-2xl border-2 border-primary/20 bg-card p-4 space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-sm text-primary">הנחיה בנושא גידור</h3>
                <label className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={report.riskFencingNoteEnabled !== false}
                    onChange={(e) => update({ riskFencingNoteEnabled: e.target.checked })}
                    className="h-4 w-4 accent-primary"
                  />
                  הצג בדוח
                </label>
              </div>
              {report.riskFencingNoteEnabled !== false && (
                <Textarea
                  value={report.riskFencingNote ?? RISK_SURVEY_DEFAULT_FENCING_NOTE}
                  onChange={(e) => update({ riskFencingNote: e.target.value })}
                  rows={3}
                />
              )}
            </div>
          )}

          {/* Element stability — notes, result, editable terms, valid-until */}
          {report.surveyType === "element_stability" && (() => {
            const settingsDefaults = settings.reportFormats?.element_stability?.stabilityTermsDefault;
            const terms = report.stabilityTerms ?? settingsDefaults ?? [...ELEMENT_STABILITY_DEFAULT_TERMS];
            const setTerms = (next: string[]) => update({ stabilityTerms: next });
            return (
              <div className="space-y-4">
                <div dir="rtl" className="rounded-2xl border-2 border-primary/20 bg-card p-4 space-y-2">
                  <h3 className="font-bold text-sm text-primary">הערות</h3>
                  <Textarea value={report.elementNotes || ""} onChange={(e) => update({ elementNotes: e.target.value })} rows={4} placeholder="טקסט חופשי — פסקאות, רשימות, סימנים מיוחדים..." dir="rtl" style={{ unicodeBidi: "plaintext" }} />
                </div>

                <div dir="rtl" className="rounded-2xl border-2 border-primary/20 bg-card p-4 space-y-3">
                  <h3 className="font-bold text-sm text-primary">תוצאת הבדיקה</h3>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => update({ elementStabilityStatus: "stable" })}
                      className={cn("flex-1 rounded-lg border-2 py-2.5 text-sm font-bold transition-colors",
                        report.elementStabilityStatus === "stable" ? "border-success bg-success/15 text-success ring-2 ring-success/40" : "border-border bg-background text-muted-foreground hover:border-success/50")}
                    >המתקנים נמצאו יציבים</button>
                    <button type="button" onClick={() => update({ elementStabilityStatus: "unstable" })}
                      className={cn("flex-1 rounded-lg border-2 py-2.5 text-sm font-bold transition-colors",
                        report.elementStabilityStatus === "unstable" ? "border-destructive bg-destructive/10 text-destructive ring-2 ring-destructive/30" : "border-border bg-background text-muted-foreground hover:border-destructive/50")}
                    >המתקנים נמצאו לא יציבים</button>
                  </div>
                  <Field label="תוקף הבדיקה עד תאריך ושעה (סעיף 8 ברשימה)">
                    <Input type="datetime-local" value={report.elementValidUntil || ""} onChange={(e) => update({ elementValidUntil: e.target.value })} />
                  </Field>
                  <Field label="סוג מסמך">
                    <div className="flex gap-2">
                      {(["survey", "approval"] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => update({ reportMode: m })}
                          className={cn(
                            "flex-1 rounded-lg border py-2 text-sm font-semibold transition-colors",
                            (report.reportMode ?? "survey") === m
                              ? "bg-primary text-primary-foreground border-primary"
                              : "bg-background text-muted-foreground border-border hover:border-primary/50"
                          )}
                        >
                          {m === "survey" ? "דוח" : "אישור"}
                        </button>
                      ))}
                    </div>
                  </Field>
                </div>

                <div dir="rtl" className="rounded-2xl border-2 border-primary/20 bg-card p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="font-bold text-sm text-primary">רשימת התנאים הקבועה</h3>
                    <button type="button" onClick={() => update({ stabilityTerms: undefined })} className="text-sm text-muted-foreground underline hover:text-primary">שחזר ברירת מחדל</button>
                  </div>
                  <p className="text-xs text-muted-foreground">ניתן לערוך, להוסיף, למחוק ולשנות סדר. הכיתוב "{"{validUntil}"}" יוחלף בתאריך התוקף.{report.elementStabilityStatus === "unstable" ? " במצב \"לא יציבים\" סעיפים 1, 3, 4, 8 לא יופיעו בדוח." : ""}</p>
                  {terms.map((t, i) => {
                    const hiddenWhenUnstable = report.elementStabilityStatus === "unstable" && ELEMENT_STABILITY_STABLE_ONLY_INDICES.includes(i);
                    return (
                    <div key={i} className={cn("flex items-start gap-1.5", hiddenWhenUnstable && "opacity-40")}>
                      <span className="text-xs font-bold text-muted-foreground pt-2 w-4 shrink-0">{i + 1}.</span>
                      <Textarea value={t} onChange={(e) => { const n = [...terms]; n[i] = e.target.value; setTerms(n); }} rows={2} className="flex-1" dir="rtl" style={{ unicodeBidi: "plaintext" }} />
                      <div className="flex flex-col gap-0.5 pt-1">
                        <button type="button" onClick={() => { if (i === 0) return; const n = [...terms]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; setTerms(n); }} disabled={i === 0} className="text-muted-foreground hover:text-foreground disabled:opacity-30 text-xs">▲</button>
                        <button type="button" onClick={() => { if (i === terms.length - 1) return; const n = [...terms]; [n[i + 1], n[i]] = [n[i], n[i + 1]]; setTerms(n); }} disabled={i === terms.length - 1} className="text-muted-foreground hover:text-foreground disabled:opacity-30 text-xs">▼</button>
                        <button type="button" onClick={() => setTerms(terms.filter((_, j) => j !== i))} className="text-muted-foreground hover:text-destructive text-base leading-none p-0.5">✕</button>
                      </div>
                    </div>
                    );
                  })}
                  <button type="button" onClick={() => setTerms([...terms, ""])} className="w-full rounded-lg border border-dashed border-border py-2 text-xs font-semibold text-muted-foreground hover:border-primary/50 hover:text-primary">+ הוסף סעיף</button>
                </div>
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
              <div dir="rtl" className="rounded-2xl border-2 border-primary/20 bg-card p-4 space-y-3">
                <h3 className="font-bold text-sm text-primary">אישורים נדרשים</h3>
                {PREDEFINED.map((approval) => (
                  <label key={approval} className="flex items-center gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={selected.includes(approval)}
                      onChange={(e) => {
                        update({
                          requiredApprovals: e.target.checked
                            ? [...selected, approval]
                            : selected.filter((a) => a !== approval),
                        });
                      }}
                      className="h-4 w-4 accent-primary"
                    />
                    <span className="text-sm">{approval}</span>
                  </label>
                ))}
                {custom.map((approval) => (
                  <div key={approval} className="flex items-center gap-2.5">
                    <input type="checkbox" checked readOnly className="h-4 w-4 accent-primary" />
                    <span className="text-sm flex-1">{approval}</span>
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
                    className="flex-1 rounded-lg border border-border bg-background px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/40"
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
                    className="rounded-lg border border-primary bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary disabled:opacity-40"
                  >
                    הוסף
                  </button>
                </div>
              </div>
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
              <div dir="rtl" className="rounded-2xl border-2 border-primary/20 bg-card p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-sm text-primary">הערות וסייגים</h3>
                  <button
                    type="button"
                    onClick={() => update({ riskDisclaimers: undefined })}
                    className="text-sm text-muted-foreground underline hover:text-primary"
                  >שחזר ברירת מחדל</button>
                </div>
                <p className="text-xs text-muted-foreground">
                  מופיעים בדוח מתחת לאישורים הנדרשים. ניתן לערוך, להוסיף, למחוק ולשנות סדר.
                </p>
                {lines.map((line, i) => (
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
                <button
                  type="button"
                  onClick={() => setLines([...lines, ""])}
                  className="w-full rounded-lg border border-dashed border-border py-2 text-xs font-semibold text-muted-foreground hover:border-primary/50 hover:text-primary"
                >+ הוסף סעיף</button>
              </div>
            );
          })()}

          {/* Opinion summary section — accessibility opinion only for accessibility;
              general_safety keeps its own findings summary. Hidden for all others. */}
          {(report.surveyType === "accessibility" || report.surveyType === "general_safety") && (
          <div dir="rtl" className="rounded-2xl border-2 border-primary/30 bg-card p-4 space-y-3">
            {report.surveyType === "general_safety" ? (
              <>
                <h3 className="font-bold text-sm text-primary">סיכום ממצאי הבדיקה:</h3>
                <div className="flex flex-col gap-2">
                  <button
                    onClick={() => update({ accessibilityComplianceStatus: report.accessibilityComplianceStatus === "yes" ? undefined : "yes" })}
                    className={cn(
                      "rounded-xl border-2 py-3 px-4 text-sm font-bold text-right transition-colors",
                      report.accessibilityComplianceStatus === "yes"
                        ? "border-success bg-success/15 text-success ring-2 ring-success/40"
                        : "border-border bg-background text-muted-foreground hover:border-success/50 hover:text-success"
                    )}
                  >
                    המקום נמצא בטיחותי - האישור מותנה בהמצאת האישורים הנדרשים
                  </button>
                  <button
                    onClick={() => update({ accessibilityComplianceStatus: report.accessibilityComplianceStatus === "safe" ? undefined : "safe" })}
                    className={cn(
                      "rounded-xl border-2 py-3 px-4 text-sm font-bold text-right transition-colors",
                      report.accessibilityComplianceStatus === "safe"
                        ? "border-success bg-success/15 text-success ring-2 ring-success/40"
                        : "border-border bg-background text-muted-foreground hover:border-success/50 hover:text-success"
                    )}
                  >
                    המקום נמצא בטיחותי !
                  </button>
                  <button
                    onClick={() => update({ accessibilityComplianceStatus: report.accessibilityComplianceStatus === "no" ? undefined : "no" })}
                    className={cn(
                      "rounded-xl border-2 py-3 px-4 text-sm font-bold text-right transition-colors",
                      report.accessibilityComplianceStatus === "no"
                        ? "border-destructive bg-destructive/10 text-destructive ring-2 ring-destructive/30"
                        : "border-border bg-background text-muted-foreground hover:border-destructive/50 hover:text-destructive"
                    )}
                  >
                    לאחר טיפול בליקויים יש לזמן ביקורת נוספת
                  </button>
                </div>
              </>
            ) : (
              <>
                <h3 className="font-bold text-sm text-primary">סיכום חוות הדעת של מורשה הנגישות:</h3>
                <p className="text-sm text-foreground leading-relaxed">
                  האם בוצעו בעסק כל התאמות הנגישות וההוראות החלות עליו לפי התקנות?
                </p>
                <div className="flex gap-3">
                  <button
                    onClick={() => update({ accessibilityComplianceStatus: report.accessibilityComplianceStatus === "yes" ? undefined : "yes" })}
                    className={cn(
                      "flex-1 rounded-xl border-2 py-3 text-sm font-bold transition-colors",
                      report.accessibilityComplianceStatus === "yes"
                        ? "border-success bg-success/15 text-success ring-2 ring-success/40"
                        : "border-border bg-background text-muted-foreground hover:border-success/50 hover:text-success"
                    )}
                  >
                    כן
                  </button>
                  <button
                    onClick={() => update({ accessibilityComplianceStatus: report.accessibilityComplianceStatus === "no" ? undefined : "no" })}
                    className={cn(
                      "flex-1 rounded-xl border-2 py-3 text-sm font-bold transition-colors",
                      report.accessibilityComplianceStatus === "no"
                        ? "border-destructive bg-destructive/10 text-destructive ring-2 ring-destructive/30"
                        : "border-border bg-background text-muted-foreground hover:border-destructive/50 hover:text-destructive"
                    )}
                  >
                    לא
                  </button>
                </div>
              </>
            )}
          </div>
          )}
          {/* How long it holds, and the closing clauses — general_safety only */}
          {report.surveyType === "general_safety" && (
            <div dir="rtl" className="rounded-2xl border-2 border-primary/20 bg-card p-4 space-y-4">
              <div>
                <Label className="text-sm font-bold text-primary">תוקף האישור</Label>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  אישור לאירוע אחד ניתן לערב אחד. השאר ריק אם האישור אינו מוגבל בזמן.
                </p>
                <Input
                  type="datetime-local"
                  className="mt-2"
                  value={report.safetyValidUntil ?? ""}
                  onChange={(e) => update({ safetyValidUntil: e.target.value || undefined })}
                />
              </div>

              <div className="border-t border-border pt-3">
                <div className="flex items-baseline justify-between">
                  <Label className="text-sm font-bold text-primary">הערות וסייגים לדוח</Label>
                  {report.safetyClauses && (
                    <button
                      type="button"
                      onClick={() => update({ safetyClauses: undefined, selectedClauses: undefined })}
                      className="text-xs font-semibold text-muted-foreground underline-offset-4 hover:underline"
                    >
                      החזרת הנוסח המקורי
                    </button>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  אפשר לערוך כל סעיף, למחוק סעיף או להוסיף אחד משלך.
                </p>

                <ul className="mt-3 space-y-2">
                  {safetyClauseDrafts(report).map((clause, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <span className="mt-2.5 shrink-0 text-sm font-semibold text-muted-foreground">{idx + 1}.</span>
                      <Textarea
                        rows={2}
                        value={clause}
                        onChange={(e) => {
                          const next = safetyClauseDrafts(report).slice();
                          next[idx] = e.target.value;
                          update({ safetyClauses: next });
                        }}
                        className="flex-1 text-sm leading-relaxed"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const next = safetyClauseDrafts(report).filter((_, i) => i !== idx);
                          update({ safetyClauses: next });
                        }}
                        aria-label={`מחיקת סעיף ${idx + 1}`}
                        className="mt-1.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </li>
                  ))}
                </ul>

                <Button
                  type="button"
                  variant="outline"
                  className="mt-2 w-full gap-2 rounded-2xl"
                  onClick={() => update({ safetyClauses: [...safetyClauseDrafts(report), ""] })}
                >
                  <Plus className="h-4 w-4" />
                  הוספת סעיף
                </Button>
              </div>
            </div>
          )}

          {/* Education safety — notes + approval summary (appears above the inspection table in PDF) */}
          {report.surveyType === "education_safety" && (
            <div dir="rtl" className="rounded-2xl border-2 border-primary/20 bg-card p-4 space-y-4">
              <p className="text-xs text-muted-foreground">* דוח זה מתייחס לליקויים שהתגלו ביום הבדיקה בלבד.</p>
              <div>
                <Label className="text-sm font-bold text-primary">הערות:</Label>
                <Textarea
                  value={report.eduNotes || ""}
                  onChange={(e) => update({ eduNotes: e.target.value })}
                  rows={4}
                  placeholder="הזן הערות שיופיעו בדוח..."
                  className="mt-1"
                />
              </div>
              <div>
                <Label className="text-sm font-bold text-primary">סיכום:</Label>
                <div className="mt-2 flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={() => update({ eduApprovalStatus: report.eduApprovalStatus === "approve" ? undefined : "approve" })}
                    className={cn(
                      "rounded-lg border-2 py-2.5 px-3 text-xs font-semibold text-right leading-relaxed transition-colors whitespace-pre-line",
                      report.eduApprovalStatus === "approve"
                        ? "border-success bg-success/15 text-success ring-2 ring-success/40"
                        : "border-border bg-background text-muted-foreground hover:border-success/50"
                    )}
                  >
                    {"ע״פ המבדק והערכת הסיכונים אין במוסד מפגעים בקדימות 0 ו-1 המהווים סכנה ברורה ומיידית לפגיעה באדם במגע מקרי או לא מכוון.\nפערים שנתגלו בקדימות 2, יוסרו באחריות הרשות/בעלות במסגרת תכנית שנתית/רב שנתית."}
                  </button>
                  <button
                    type="button"
                    onClick={() => update({ eduApprovalStatus: report.eduApprovalStatus === "reject" ? undefined : "reject" })}
                    className={cn(
                      "rounded-lg border-2 py-2.5 px-3 text-xs font-semibold text-right leading-relaxed transition-colors whitespace-pre-line",
                      report.eduApprovalStatus === "reject"
                        ? "border-destructive bg-destructive/10 text-destructive ring-2 ring-destructive/30"
                        : "border-border bg-background text-muted-foreground hover:border-destructive/50"
                    )}
                  >
                    {"ע״פ המבדק והערכת הסיכונים יש במוסד מפגעים בקדימות 0 ו-1 המהווים סכנה ברורה ומיידית לפגיעה באדם במגע מקרי או לא מכוון.\nפערים שנתגלו בקדימות 2, יוסרו באחריות הרשות/בעלות במסגרת תכנית שנתית/רב שנתית."}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Education safety inspection table — only rows the user checks appear in PDF */}
          {report.surveyType === "education_safety" && (() => {
            const selected = report.eduInspectionRows ?? [];
            const toggle = (n: number) => {
              const next = selected.includes(n) ? selected.filter((x) => x !== n) : [...selected, n];
              update({ eduInspectionRows: next });
            };
            return (
              <div dir="rtl" className="rounded-2xl border-2 border-primary/20 bg-card p-4 space-y-2">
                <h3 className="font-bold text-sm text-primary">טבלת בדיקות נוספות — מוסדות חינוך</h3>
                <p className="text-xs text-muted-foreground mb-2">סמן וי בשורות שיופיעו בדוח המודפס.</p>
                <div className="space-y-1.5">
                  {EDU_INSPECTION_TABLE.map((row) => {
                    const isChecked = selected.includes(row.num);
                    return (
                      <label key={row.num} className="flex items-start gap-2.5 cursor-pointer select-none p-2 rounded-lg hover:bg-muted/40">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggle(row.num)}
                          className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-baseline gap-1.5">
                            <span className="text-xs font-bold text-primary shrink-0">{row.num}.</span>
                            <span className="text-sm font-semibold leading-snug">{row.area}</span>
                          </div>
                          <div className="text-xs text-muted-foreground mt-0.5 whitespace-pre-line">{row.frequency}</div>
                          <div className="text-xs text-muted-foreground mt-0.5 whitespace-pre-line">{row.authority}</div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>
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
                <div dir="rtl" className="rounded-2xl border-2 border-primary/20 bg-card p-4 space-y-3">
                  <h3 className="font-bold text-sm text-primary">א. אישורים</h3>
                  {APPROVAL_ROWS.map((row, i) => {
                    const a = getA(i);
                    return (
                      <div key={i} className="border border-border rounded-lg p-3 space-y-2 bg-muted/30">
                        <div className="text-sm font-semibold text-foreground">{i + 1}. {row.title}</div>
                        <div className="text-xs text-muted-foreground">
                          <span className="font-semibold">הגורם המאשר: </span>{row.authority}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          <span className="font-semibold">יש לחדש כל: </span>{row.refresh}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {([
                            { v: "yes", label: "הוצג אישור" },
                            { v: "no", label: "לא הוצג אישור" },
                            { v: "na", label: "לא רלוונטי" },
                          ] as const).map(({ v, label }) => (
                            <button
                              key={v}
                              type="button"
                              onClick={() => setA(i, { presented: a.presented === v ? undefined : v })}
                              className={cn(
                                "rounded-lg border py-1.5 px-3 text-xs font-semibold transition-colors",
                                a.presented === v
                                  ? "bg-primary text-primary-foreground border-primary"
                                  : "bg-background text-muted-foreground border-border hover:border-primary/50"
                              )}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <Label className="text-xs text-muted-foreground">תאריך מתן האישור</Label>
                            <Input type="date" value={a.dateGiven || ""} onChange={(e) => setA(i, { dateGiven: e.target.value })} className="h-9" />
                          </div>
                          <div>
                            <Label className="text-xs text-muted-foreground">בתוקף עד</Label>
                            <Input type="date" value={a.validUntil || ""} onChange={(e) => setA(i, { validUntil: e.target.value })} className="h-9" />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* ב. פערים */}
                <div dir="rtl" className="rounded-2xl border-2 border-primary/20 bg-card p-4 space-y-3">
                  <h3 className="font-bold text-sm text-primary">ב. פערים</h3>
                  <div className="flex flex-col gap-2">
                    <button
                      type="button"
                      onClick={() => update({ welfareDefectsStatus: report.welfareDefectsStatus === "none" ? undefined : "none" })}
                      className={cn(
                        "rounded-lg border-2 py-2 px-3 text-sm font-semibold text-right transition-colors",
                        report.welfareDefectsStatus === "none"
                          ? "border-success bg-success/15 text-success ring-2 ring-success/40"
                          : "border-border bg-background text-muted-foreground hover:border-success/50"
                      )}
                    >
                      לא התגלו פערים ביחס לדרישות הבטיחות.
                    </button>
                    <button
                      type="button"
                      onClick={() => update({ welfareDefectsStatus: report.welfareDefectsStatus === "found" ? undefined : "found" })}
                      className={cn(
                        "rounded-lg border-2 py-2 px-3 text-sm font-semibold text-right transition-colors",
                        report.welfareDefectsStatus === "found"
                          ? "border-destructive bg-destructive/10 text-destructive ring-2 ring-destructive/30"
                          : "border-border bg-background text-muted-foreground hover:border-destructive/50"
                      )}
                    >
                      התגלו פערים ביחס לדרישות הבטיחות.
                    </button>
                  </div>
                </div>

                {/* Signatory (מורשה חתימה מטעם המסגרת) */}
                <div dir="rtl" className="rounded-2xl border-2 border-primary/20 bg-card p-4 space-y-3">
                  <h3 className="font-bold text-sm text-primary">שם מורשה החתימה מטעם המסגרת</h3>
                  <Field label='"אני..."'>
                    <Input value={report.welfareSignatoryName || ""} onChange={(e) => update({ welfareSignatoryName: e.target.value })} placeholder="שם המורשה החתום מטעם המסגרת" />
                  </Field>
                </div>

                {/* סיכום */}
                <div dir="rtl" className="rounded-2xl border-2 border-primary/20 bg-card p-4 space-y-3">
                  <h3 className="font-bold text-sm text-primary">סיכום</h3>
                  <div className="space-y-3">
                    <button
                      type="button"
                      onClick={() => update({ welfareSummaryStatus: report.welfareSummaryStatus === "no_impediment" ? undefined : "no_impediment" })}
                      className={cn(
                        "w-full rounded-lg border-2 py-2 px-3 text-sm font-semibold text-right transition-colors",
                        report.welfareSummaryStatus === "no_impediment"
                          ? "border-success bg-success/15 text-success ring-2 ring-success/40"
                          : "border-border bg-background text-muted-foreground hover:border-success/50"
                      )}
                    >
                      אין מניעה כי המתקן שנבדק ישמש כ...
                    </button>
                    {report.welfareSummaryStatus === "no_impediment" && (
                      <Input value={report.welfareSummaryUsage || ""} onChange={(e) => update({ welfareSummaryUsage: e.target.value })} placeholder="למה ישמש המתקן" />
                    )}
                    <button
                      type="button"
                      onClick={() => update({ welfareSummaryStatus: report.welfareSummaryStatus === "after_repair" ? undefined : "after_repair" })}
                      className={cn(
                        "w-full rounded-lg border-2 py-2 px-3 text-sm font-semibold text-right transition-colors",
                        report.welfareSummaryStatus === "after_repair"
                          ? "border-destructive bg-destructive/10 text-destructive ring-2 ring-destructive/30"
                          : "border-border bg-background text-muted-foreground hover:border-destructive/50"
                      )}
                    >
                      ניתן יהיה להמשיך שימוש במתקן לאחר תיקון הליקויים הבאים:
                    </button>
                    {report.welfareSummaryStatus === "after_repair" && (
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
                              className="h-9"
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* פרטי עורך המבדק */}
                <div dir="rtl" className="rounded-2xl border-2 border-primary/20 bg-card p-4 space-y-3">
                  <h3 className="font-bold text-sm text-primary">פרטי עורך המבדק</h3>
                  <div className="grid grid-cols-2 gap-2">
                    <Field label="שם משפחה">
                      <Input value={report.welfareInspectorLastName || ""} onChange={(e) => update({ welfareInspectorLastName: e.target.value })} />
                    </Field>
                    <Field label="שם פרטי">
                      <Input value={report.welfareInspectorFirstName || ""} onChange={(e) => update({ welfareInspectorFirstName: e.target.value })} />
                    </Field>
                  </div>
                  <Field label="מספר תעודת זהות">
                    <Input value={report.welfareInspectorId || ""} onChange={(e) => update({ welfareInspectorId: e.target.value })} dir="ltr" />
                  </Field>
                  <Field label="הגדרת הכשירות">
                    <div className="flex flex-col gap-2">
                      {([
                        { v: "safety_engineer", label: "מהנדס בטיחות רשום" },
                        { v: "safety_officer", label: "ממונה על הבטיחות (יש לצרף אישור כשירות בתוקף)" },
                        { v: "school_safety_inspector", label: "עורך מבדקי בטיחות של מוסדות חינוך" },
                      ] as const).map(({ v, label }) => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => update({ welfareQualification: report.welfareQualification === v ? undefined : v })}
                          className={cn(
                            "rounded-lg border py-2 px-3 text-xs font-semibold text-right transition-colors",
                            report.welfareQualification === v
                              ? "bg-primary text-primary-foreground border-primary"
                              : "bg-background text-muted-foreground border-border hover:border-primary/50"
                          )}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </Field>
                  <Field label="מספר תעודת רישום">
                    <Input value={report.welfareRegistrationNum || ""} onChange={(e) => update({ welfareRegistrationNum: e.target.value })} />
                  </Field>
                  <div className="grid grid-cols-2 gap-2">
                    <Field label="טלפון נייד">
                      <Input value={report.welfareInspectorPhone || ""} onChange={(e) => update({ welfareInspectorPhone: e.target.value })} dir="ltr" />
                    </Field>
                    <Field label="דוא״ל">
                      <Input value={report.welfareInspectorEmail || ""} onChange={(e) => update({ welfareInspectorEmail: e.target.value })} dir="ltr" />
                    </Field>
                  </div>
                  <Field label="שנות ותק">
                    <Input value={report.welfareInspectorYearsExperience || ""} onChange={(e) => update({ welfareInspectorYearsExperience: e.target.value })} placeholder='למשל: 6' />
                  </Field>
                </div>
              </>
            );
          })()}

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
      </div>

      {/* Bottom action bar */}
      <div className="editor-actionbar fixed inset-x-0 z-30 mx-auto max-w-lg px-4" style={{ bottom: 'calc(3.5rem + env(safe-area-inset-bottom, 0px))' }}>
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
            <span className="text-sm font-semibold">
              {pdfPages.length > 1 ? `הדוח — ${pdfPages.length} עמודים` : "הדוח"}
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
          <div data-pdf-content="" className="overflow-auto rounded-lg bg-muted p-2">
            <div className="pdf-scale-wrapper origin-top-right scale-[0.42] sm:scale-[0.6]" style={{ transformOrigin: "top right" }}>
              <PrintableReport report={report} settings={settings} />
            </div>
          </div>
          <DialogFooter className="px-2">
            <Button onClick={handleGenerate} disabled={generating} className="w-full gap-2">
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
          if (user) await saveUserSettings(user.id, newSettings);
        }}
        onDeletePersonal={async (id) => {
          const newSettings = { ...settings, referencePhotos: (settings.referencePhotos ?? []).filter((p) => p.id !== id) };
          setSettings(newSettings);
          if (user) await saveUserSettings(user.id, newSettings);
        }}
      />

    </AppShell>

    {/* Dedicated print mount — id="pdf-print-mount" is the ONLY selector used
        by @media print, so there is no dependency on Radix or any other
        third-party portal attribute. Always rendered, always up-to-date. */}
    {createPortal(
      <div
        id="pdf-print-mount"
        aria-hidden="true"
        style={{ position: "fixed", top: "100vh", left: 0, pointerEvents: "none" }}
      >
        <PrintableReport
          ref={printRef}
          report={croppedCoverPhoto ? { ...report, coverPhoto: croppedCoverPhoto } : report}
          settings={settings}
        />
      </div>,
      document.body
    )}
    </>
  );
}


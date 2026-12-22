import { ConsultantSettings, getSurveyType, SurveyReport, SurveyReportFormat } from "@/lib/types";
import { usesCredentials } from "@/lib/settings-types";
import { formatCurrency, formatHebrewDate } from "@/lib/pdf";
import { accessibilityBanner, accessibilityScopeLabel, accessibilityScopeOf, accessibilityTitle, scopeChecks } from "@/lib/accessibility-scope";
import { EDU_INSPECTION_TABLE } from "@/lib/edu-inspection-table";
import { FORM8_REQUIREMENTS } from "@/lib/form8-data";
import { itemPhotoLarge, itemPhotoNotes, itemPhotos } from "@/lib/item-photos";
import { anySignature, matosSignature, stampsForScope } from "@/lib/report-signature";
import { printedReport } from "@/lib/finding-selection";
import { ISRAEL_STATE_EMBLEM, MOLSA_HEADER_LOGO } from "@/lib/welfare-logos";
import { welfareInspectorPrefill } from "@/lib/welfare-prefill";
import { hasTypeSigner, withTypeSigner } from "@/lib/type-signer";
import {
  ELEMENT_STABILITY_FOOTER,
  ELEMENT_STABILITY_RESULT_STABLE,
  ELEMENT_STABILITY_RESULT_UNSTABLE,
  resolveElementIntro,
  resolveElementValidity,
  resolveStabilityTermList,
} from "@/lib/element-stability";
import { ELEMENT_STABILITY_HEADER_BANNER_APPROVAL, ELEMENT_STABILITY_HEADER_BANNER_SURVEY } from "@/lib/element-stability-banner";
import { PLAYGROUND_HEADER_BANNER } from "@/lib/playground-banner";
import { POLICE_ANNEX_HEADER } from "@/lib/police-annex-banner";
import { POLICE_FIELD_GENERAL, POLICE_FIELD_OWNERS, POLICE_FIELD_PEOPLE_COLUMNS, POLICE_FIELD_PROTECTION_COLUMNS, POLICE_FIELD_PROTECTIONS, POLICE_FIELD_SECURITY_PEOPLE, POLICE_PROFESSIONS, policeIncludesFieldFile, policeProfessional, policeStamp, policeText, policeValidityText } from "@/lib/police-annex";
import { PLAY_BLANK, PLAY_EDITION, PLAY_INSPECTOR_ROLE, PLAY_PARTS, PLAY_SEVERITY_LABELS, PLAY_STANDARD, playCertificateNumber, playDate, playDefectRows, playFacilityRows, playKind, playParts, playSpecification, playText } from "@/lib/playground";
import { RONIT_BLANK, RONIT_PROFESSIONS, RONIT_REGISTRIES, RONIT_STABILITY_TITLE, RONIT_TITLE, RONIT_VENUE, ronitConsultant, ronitElementRows, ronitPhotoRows, ronitSegments, ronitText, ronitValidity } from "@/lib/ronit-farm";
import { GENERAL_SAFETY_HEADER_BANNER_APPROVAL, GENERAL_SAFETY_HEADER_BANNER_SURVEY } from "@/lib/general-safety-banner";
import { formatValidUntil, safetyClauses, safetyFencingNote, splitItems } from "@/lib/general-safety";
import { printableHazards, RISK_SURVEY_DEFAULT_FENCING_NOTE, RISK_SURVEY_SUBTITLE, riskApprovals, riskDisclaimers } from "@/lib/risk-survey";
import { RISK_SURVEY_HEADER_BANNER } from "@/lib/risk-survey-banner";
import { BUS_STOP_DIAGRAM, BUS_STOP_HEADER_BANNER } from "@/lib/bus-stop-assets";
import { BUS_STOP_STATUS, BusStopView, busStopRegulation, busStopTypeLabel, busStops, busStopViewTypeLabel, isBusStopTemplateRow } from "@/lib/bus-stop";
import {
  SAFETY_CONTROLLER_CLOSING_NOTES,
  SAFETY_CONTROLLER_EXTRA_TOPIC,
  SAFETY_CONTROLLER_NOTE,
  SAFETY_CONTROLLER_SIGNATORIES,
  SAFETY_CONTROLLER_STATUS,
  SAFETY_CONTROLLER_SUBTITLE,
  SAFETY_CONTROLLER_TITLE,
  safetyControllerExtras,
  safetyControllerGroups,
  safetyControllerStatus,
} from "@/lib/safety-controller";
import React, { forwardRef } from "react";

interface Props {
  report: SurveyReport;
  settings: ConsultantSettings;
}

function getFormat(settings: ConsultantSettings, report: SurveyReport): SurveyReportFormat {
  return settings.reportFormats?.[report.surveyType ?? "accessibility"] ?? { surveyType: report.surveyType ?? "accessibility" };
}

/**
 * Printable A4 (210mm) layout — RTL Hebrew, blue/white themed.
 * Width is fixed in px to give html2canvas a stable canvas to rasterize.
 */
/**
 * Page-wide header banner, drawn at one fixed height for every report type.
 *
 * The artworks were produced at different times and had different aspect
 * ratios (6.45 accessibility, 5.94 general_safety, 5.65 risk_survey, 6.60
 * element_stability), so this band cropped whatever did not fit — which took
 * the rounded corners off the taller ones and left a white sliver under the
 * shorter one. Every banner but the accessibility one (the reference, left
 * untouched) is now stored at its geometry: 1600x248, 3px white margin, 18px
 * corner radius. They render here at 794x123 with nothing cropped and no
 * upscaling, since 1600px is 2x the width these pages rasterize at.
 *
 * The fixed height stays as the guard that made them uniform in the first
 * place. Implemented with a clipping wrapper rather than object-fit because
 * html2canvas — which rasterizes these pages — renders overflow:hidden
 * reliably and object-fit inconsistently.
 */
const BANNER_H = 123; // 794px page / 6.455

/**
 * A photo the consultant marked "הגדלה בדוח": the full width of its place in
 * the report, at its own shape, and never taller than LARGE_PHOTO_MAX_H — a
 * bit over half an A4 page, so it still sits on a page together with what is
 * written about it. Kept at its own shape by letting it size itself inside
 * those two limits; html2canvas does not draw object-fit.
 */
const LARGE_PHOTO_MAX_H = 600;
/**
 * A photo that was not marked to print enlarged stays well under one that
 * was. Drawn at the full width of its column with no limit, a portrait photo
 * alone on a card came out taller than an enlarged one beside it.
 */
const REGULAR_PHOTO_MAX_H = 340;
const LargePhoto = ({ src, alt, radius = 8, maxHeight = LARGE_PHOTO_MAX_H }: { src: string; alt: string; radius?: number; maxHeight?: number }) => (
  <img
    src={src}
    alt={alt}
    crossOrigin="anonymous"
    style={{ display: "block", maxWidth: "100%", maxHeight, width: "auto", height: "auto", margin: "0 auto", borderRadius: radius, border: "1px solid #e2e8f0", boxSizing: "border-box" }}
  />
);

/**
 * The enlarged photos of one table row, in a row of their own beneath it:
 * from the second column to the last, so the number column still runs down
 * beside them and the photo gets the width of the whole table instead of
 * one narrow cell. Each photo, with its note, is kept whole on a page.
 */
const EnlargedBand = ({
  photos, alt, border, fontSize = 12.5, cellBorder,
}: {
  photos: { src: string; note: string }[];
  alt: string;
  border: string;
  fontSize?: number;
  /** Tables drawn with a border on every cell, rather than rules between them. */
  cellBorder?: boolean;
}) => {
  if (photos.length === 0) return null;
  return (
    <div style={{
      gridColumn: "2 / -1", padding: 10, display: "flex", flexDirection: "column", gap: 10,
      ...(cellBorder ? { border } : { borderTop: border }),
    }}>
      {photos.map((p, j) => (
        <div key={j} data-pdf-no-break="">
          <LargePhoto src={p.src} alt={`${alt} ${j + 1}`} radius={6} />
          {p.note.trim() && (
            <div style={{ marginTop: 4, fontSize, lineHeight: 1.5, color: "#334155", whiteSpace: "pre-wrap", unicodeBidi: "plaintext", textAlign: "center" }}>
              {p.note.trim()}
            </div>
          )}
        </div>
      ))}
    </div>
  );
};

/** Which photos of an item print enlarged, and which in their usual place. */
function splitLarge(item: Parameters<typeof itemPhotos>[0] & { photoLarge?: boolean[] }) {
  const photos = itemPhotos(item);
  const large = itemPhotoLarge(item);
  const notes = itemPhotoNotes(item);
  const all = photos.map((src, i) => ({ src, i, note: notes[i] ?? "", large: large[i] }));
  return { regular: all.filter((p) => !p.large), enlarged: all.filter((p) => p.large) };
}

// data-pdf-page-header: the banner runs across the top of every sheet of the
// PDF, not only the first — see lib/pdf-generate.
const HeaderBanner = ({ src, alt = "" }: { src: string; alt?: string }) => (
  <div data-pdf-page-header="" style={{ width: "100%", height: BANNER_H, overflow: "hidden", display: "flex", alignItems: "center" }}>
    <img src={src} alt={alt} crossOrigin="anonymous" style={{ width: "100%", display: "block" }} />
  </div>
);

/**
 * Where a template prints the report's number (מספר דוח: SH-2026-00001).
 *
 * Not shown until a final PDF is drawn: lib/pdf-generate
 * writes the number in for as long as that takes. It stands in space the
 * template leaves blank and takes no room of its own, so nothing on the
 * page moves for it. The institutional templates have none.
 */
const ReportNumber = ({ color = "#334155", size = 13, style }: { color?: string; size?: number; style: React.CSSProperties }) => (
  <div data-report-number="" dir="rtl" style={{
    display: "none", position: "absolute", whiteSpace: "nowrap", fontSize: size, lineHeight: "16px", fontWeight: 700, color, ...style,
  }} />
);

export const PrintableReport = forwardRef<HTMLDivElement, Props>(({ report: fullReport, settings: accountSettings }, ref) => {
  // מוס"ח, מתקן משחקים and רווחה print the signer kept in their own
  // settings — see lib/type-signer.
  const settings = withTypeSigner(fullReport.surveyType, accountSettings);
  // An accessibility survey prints only the findings switched on for it.
  const report = printedReport(fullReport);
  const surveyConfig = getSurveyType(report.surveyType);
  const fmt = getFormat(settings, report);
  // The stamp this report signs with. A stamp set for this report type, or
  // signed onto this report, wins; otherwise any the consultant has set —
  // settings keep one per report type, and nobody expects to upload the same
  // stamp seven times. See ./lib/report-signature.
  // A type with its own signer prints only its own stamp: never another of the person's (lib/type-signer).
  const settingsSignature = fmt.signatureImage || (hasTypeSigner(report.surveyType) ? undefined : anySignature(settings));
  /**
   * The stamp on a טופס 8.
   *
   * It used to come from a field of its own in settings, separate from the
   * stamp every other report type uses — so a consultant who had set their
   * stamp once still printed a blank טופס 8. There is one stamp now. A form
   * filed before this change keeps the copy stored on it, which is why that
   * comes first.
   */
  const form8Stamp = report.form8ExpertSignature || settingsSignature;
  /** The stamps a טופס 8 prints: the מתו"ס stamp when the building is
   *  ticked, the שירות stamp when the service is, both for both — see
   *  lib/report-signature. Ticked neither, the one stamp prints as before. */
  const form8Stamps = stampsForScope(
    { matos: !!report.form8BuildingApproved, service: !!report.form8ServiceApproved || !report.form8BuildingApproved },
    form8Stamp,
    report.form8MatosSignature || matosSignature(settings, "accessibility_form_8"),
  );
  /** The stamps the closing block of the general layout prints. A סקר
   *  נגישות prints them by the certifications it covers (מתו"ס, שירות or
   *  both); every other report prints its one stamp. */
  const closingStamp = settingsSignature || report.signatureDataUrl;
  const closingStamps = (report.surveyType ?? "accessibility") === "accessibility"
    ? stampsForScope(scopeChecks(accessibilityScopeOf(report)), closingStamp, matosSignature(settings, "accessibility"))
    : closingStamp ? [closingStamp] : [];

  // The closing clauses, as this report prints them — see lib/general-safety.
  const safetyClauseList = safetyClauses(report);
  const safetyFencing = safetyFencingNote(report, RISK_SURVEY_DEFAULT_FENCING_NOTE);
  // Faults on one side, photographs that describe the place on the other.
  const { findings: reportFindings, documentation: reportDocumentation } = splitItems(report);

  const itemTotal = (i: typeof report.items[0]) => (Number(i.estimatedCost) || 0) * (i.quantity ?? 1);
  const totalCost = report.items
    .filter((i) => i.includeInCost)
    .reduce((sum, i) => sum + itemTotal(i), 0);

  const coverLogo = fmt.companyLogo || settings.logo;
  // The company's own templates print neither: the stamp carries the name,
  // the licence number and the certification. See usesCredentials.
  const showCredentials = usesCredentials(report.surveyType);
  const licNum = showCredentials ? fmt.licenseNumber || settings.license : "";
  const roleLine = showCredentials ? fmt.professionalRole : undefined;
  const sigName = fmt.professionalName || report.signatureConsultantName || settings.consultantName;
  const isApproval = report.reportMode === "approval" ||
    (report.surveyType === "general_safety" && report.accessibilityComplianceStatus === "safe");
  // Accessibility ("נגישות מתו"ס ושירות") uses a fixed brand banner instead of
  // the generic per-account logo + title — the banner already has the title
  // text baked in, so it swaps entirely between the survey/approval variants.
  const isAccessibilityType = !report.surveyType || report.surveyType === "accessibility";
  // general_safety ("סקר/אישור בטיחות כללי") also uses a fixed brand banner
  // with the survey/approval title baked in, instead of the generic
  // per-account logo + <h1> title — same treatment as accessibility above.
  const isGeneralSafetyType = report.surveyType === "general_safety";
  const hasHeaderBanner = isAccessibilityType || isGeneralSafetyType;

  const hasPriorities = report.items.some(i => i.priority !== undefined);
  const PRIORITY_GROUPS: { priority: 0 | 1 | 2 | undefined; label: string; color: string; bg: string; border: string }[] = [
    { priority: 0, label: "קדימות 0 — דחוף",  color: "#dc2626", bg: "#fef2f2", border: "#fecaca" },
    { priority: 1, label: "קדימות 1 — גבוה",  color: "#ea580c", bg: "#fff7ed", border: "#fdba74" },
    { priority: 2, label: "קדימות 2 — רגיל",  color: "#d97706", bg: "#fffbeb", border: "#fde68a" },
    { priority: undefined, label: "ממצאים נוספים", color: "#64748b", bg: "#f8fafc", border: "#e2e8f0" },
  ];
  const PRIORITY_BADGE_LABEL = ["דחוף", "גבוה", "רגיל"] as const;

  /**
   * A photograph that documents the place or the event rather than reporting
   * a fault: a stage as it was built, the layout of a yard, a door that is
   * perfectly in order. No number, no status, no cost — those belong to
   * findings, and calling this one would misread the report.
   */
  const renderDocumentation = (item: typeof report.items[0], idx: number) => {
    const photos = itemPhotos(item);
    const large = itemPhotoLarge(item);
    const text = [item.fieldNotes, item.notes].filter((t) => t && t.trim()).join("\n");
    // One photograph gets room to be read; three share the row. An enlarged
    // one takes a row of its own and is not counted among them.
    const perRow = Math.min(photos.filter((_, i) => !large[i]).length, 3) || 1;
    const tileHeight = perRow === 1 ? 280 : perRow === 2 ? 210 : 150;
    return (
      <div
        key={item.id}
        data-pdf-no-break=""
        style={{ border: "1px solid #e2e8f0", borderRadius: 14, overflow: "hidden", background: "#fff", pageBreakInside: "avoid" }}
      >
        <div data-pdf-no-break="" style={{ padding: "14px 20px 12px", background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
          <div style={{ fontSize: 13, color: "#64748b", marginBottom: 3 }}>תיעוד {idx + 1}</div>
          <div style={{ fontSize: 18, fontWeight: 700, color: "#0f172a" }}>{item.title}</div>
          {text && text.split("\n").map((line, li) => (
            <div key={li} data-pdf-no-break="" style={{ marginTop: li === 0 ? 8 : 0, fontSize: 15, color: "#334155", lineHeight: 1.7, whiteSpace: "pre-wrap" }}>
              {line}
            </div>
          ))}
        </div>
        {photos.length > 0 && (
          // Side by side, in equal-height tiles.
          //
          // Laying three photographs out two to a row once left a portrait
          // one beside a landscape one at different heights, with the third
          // hanging alone; stacking them instead gave each a third of a page.
          // So: a row of tiles of one height, each photograph centred inside
          // its own tile at its own shape. Heights line up whatever the
          // orientation, nothing is cropped, and the whole row costs about a
          // sixth of a page instead of three times that. Anyone who wants a
          // closer look zooms, which is what a PDF on a screen is for.
          <div style={{ padding: 14, display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 10 }}>
            {photos.map((src, i) => large[i] ? (
              <div key={i} data-pdf-no-break="" style={{ flex: "0 0 100%" }}>
                <LargePhoto src={src} alt={item.title || `תיעוד ${idx + 1}`} radius={10} />
              </div>
            ) : (
              <div
                key={i}
                data-pdf-no-break=""
                style={{
                  flex: `0 0 calc(${100 / perRow}% - ${((perRow - 1) * 10) / perRow}px)`,
                  height: tileHeight,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <img
                  src={src}
                  alt={item.title || `תיעוד ${idx + 1}`}
                  style={{
                    display: "block",
                    maxWidth: "100%",
                    maxHeight: "100%",
                    width: "auto",
                    height: "auto",
                    borderRadius: 10,
                    border: "1px solid #e2e8f0",
                  }}
                />
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  const renderItem = (item: typeof report.items[0], globalIdx: number) => {
    const refPhotos = item.referencePhotos && item.referencePhotos.length > 0
      ? item.referencePhotos
      : (item.referencePhoto ? [item.referencePhoto] : []);
    const priorityMeta = item.priority !== undefined ? PRIORITY_GROUPS.find(g => g.priority === item.priority) : undefined;
    const fieldPhotos = itemPhotos(item);
    const fieldLarge = itemPhotoLarge(item);
    const anyLarge = fieldLarge.some(Boolean);
    return (
      <div
        key={item.id}
        data-pdf-no-break=""
        style={{ border: "1px solid #e2e8f0", borderRadius: 14, overflow: "hidden", background: "#fff", pageBreakInside: "avoid" }}
      >
        {/* ── Section 1: Template / professional data ── */}
        <div data-pdf-no-break="" style={{ padding: "16px 20px 14px", background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
          <div style={{ fontSize: 13, color: "#64748b", marginBottom: 3, display: "flex", alignItems: "center", gap: 8 }}>
            <span>ממצא {globalIdx + 1}</span>
            {priorityMeta && item.priority !== undefined && (
              <span style={{ background: priorityMeta.bg, color: priorityMeta.color, border: `1px solid ${priorityMeta.border}`, borderRadius: 999, padding: "1px 8px", fontSize: 11, fontWeight: 700 }}>
                {PRIORITY_BADGE_LABEL[item.priority]}
              </span>
            )}
          </div>
          <div style={{ fontSize: 19, fontWeight: 700, color: "#0f172a" }}>{item.title}</div>
          {item.notes && item.notes.split("\n").map((line, li) => (
            <div key={`n${li}`} data-pdf-no-break="" style={{ marginTop: li === 0 ? 10 : 0, fontSize: 15, color: "#334155", lineHeight: 1.7, whiteSpace: "pre-wrap" }}>
              {li === 0 ? <><span style={{ fontWeight: 700 }}>ממצא: </span>{line}</> : line}
            </div>
          ))}
          {item.suggestedCorrection && item.suggestedCorrection.split("\n").map((line, li) => (
            <div key={`c${li}`} data-pdf-no-break="" style={{ marginTop: li === 0 ? 8 : 0, fontSize: 15, color: "#1e40af", lineHeight: 1.7, whiteSpace: "pre-wrap" }}>
              {li === 0 ? <><span style={{ fontWeight: 700 }}>פתרון: </span>{line}</> : line}
            </div>
          ))}
          {refPhotos.length > 0 && (
            <div data-pdf-no-break="" style={{ marginTop: 12, display: "grid", gridTemplateColumns: refPhotos.length > 1 ? "1fr 1fr" : "260px", gap: 10 }}>
              {refPhotos.map((p, i) => (
                <div key={i} data-pdf-no-break="">
                  <img
                    src={p}
                    alt={item.referenceLabel || `פרט ${i + 1}`}
                    style={{ maxWidth: "100%", height: "auto", display: "block", background: "#fff", borderRadius: 8, border: "1px solid #bfdbfe" }}
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        {/* ── Section 2: Client / field data ──
            One photo sits beside the field notes, the way this card has
            always been laid out. Several are laid out two to a row across the
            whole card instead, with the notes underneath: sharing the width
            with the notes column would have left each one too small to show
            what the consultant went back to photograph. */}
        {(fieldPhotos.length > 0 || item.fieldNotes || (item.estimatedCost || 0) > 0) && (
          <div data-pdf-no-break="" style={{ padding: "14px 20px" }}>
            {(fieldPhotos.length > 0 || item.fieldNotes) && (
              <div style={{ display: "grid", gridTemplateColumns: fieldPhotos.length === 1 && item.fieldNotes && !anyLarge ? "1fr 1fr" : "1fr", gap: 14, alignItems: "start" }}>
                {fieldPhotos.length > 0 && (
                  <div data-pdf-no-break="">
                    <div style={{ fontSize: 13, color: "#64748b", marginBottom: 5, fontWeight: 600 }}>
                      {fieldPhotos.length > 1 ? "תמונות מצב קיים" : "מצב קיים"}
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: fieldPhotos.length > 1 ? "1fr 1fr" : "1fr", gap: 10 }}>
                      {fieldPhotos.map((p, i) => fieldLarge[i] ? (
                        // Enlarged: across the whole card, above the notes.
                        <div key={i} style={{ gridColumn: "1 / -1" }}>
                          <LargePhoto src={p} alt="מצב קיים" />
                        </div>
                      ) : (
                        <img
                          key={i}
                          src={p}
                          alt="מצב קיים"
                          style={{ maxWidth: "100%", maxHeight: REGULAR_PHOTO_MAX_H, width: "auto", height: "auto", display: "block", margin: "0 auto", borderRadius: 8, border: "1px solid #e2e8f0", boxSizing: "border-box" }}
                        />
                      ))}
                    </div>
                  </div>
                )}
                {item.fieldNotes && (
                  <div data-pdf-no-break="">
                    <div style={{ fontSize: 13, color: "#64748b", marginBottom: 5, fontWeight: 600 }}>פירוט מצב קיים</div>
                    <div style={{ fontSize: 15, color: "#334155", lineHeight: 1.7, whiteSpace: "pre-wrap", background: "#f8fafc", borderRadius: 8, padding: "12px 14px", border: "1px solid #e2e8f0" }}>
                      {item.fieldNotes}
                    </div>
                  </div>
                )}
              </div>
            )}
            {(item.estimatedCost || 0) > 0 && (
              <div style={{ marginTop: 12, display: "inline-block", background: "#fef2f2", color: "#991b1b", border: "1px solid #fecaca", fontSize: 15, padding: "6px 14px", borderRadius: 999, fontWeight: 600 }}>
                אומדן עלות תיקון: {(item.quantity ?? 1) > 1 ? `${formatCurrency(item.estimatedCost)} × ${item.quantity} = ${formatCurrency(itemTotal(item))}` : formatCurrency(item.estimatedCost)}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  // ── Form 8, mass event: חוות דעת מאושרת לאירוע המוני ──────────────────────
  //
  // A replica of the state's own template (the .docx dated 24.05.2021), not a
  // report in this app's house style: Arial on white, the template's page
  // margins, its type sizes (17pt / 16pt / 14pt headings over 12pt text), its
  // plain ruled tables and the pale blue it fills חלק ב' with. Its wording,
  // the order of its parts and the proportions of its columns ARE the form —
  // all this adds is the values in the blanks. The running header the
  // template carries is deliberately absent: Word suppresses it on the first
  // page, and this form is one page.
  if (report.surveyType === "accessibility_form_8_event") {
    const ink = "#000000";
    const shade = "#DEEAF6";            // the template's own fill on חלק ב'
    const line = `1px solid ${ink}`;
    const date = (v?: string) => (v ? formatHebrewDate(v) : "");
    // One date stands behind both the visit and the signature, as it does in
    // the filled-in example the template was given to us as.
    const opinionDate = date(report.form8OpinionDate || report.surveyDate);

    // 14pt, centred — the template's heading style for its parts.
    const Part = ({ children }: { children: React.ReactNode }) => (
      <div data-pdf-keep-with-next="" style={{ fontSize: 19, textAlign: "center", margin: "26px 0 12px" }}>{children}</div>
    );

    // The template marks its two statements with a bullet, and the מורשה
    // writes a V beside the ones that apply. Drawn the same way here.
    const Mark = ({ checked }: { checked?: boolean }) => (
      <span style={{ display: "inline-flex", alignItems: "baseline", gap: 6, flexShrink: 0, width: 34, justifyContent: "flex-end" }}>
        <span style={{ fontWeight: 700, color: "#1f3fa8", visibility: checked ? "visible" : "hidden" }}>V</span>
        <span>•</span>
      </span>
    );

    // חלק ג' opens with a choice the מורשה makes: מאשר/ת or לא מאשר/ת. Both
    // are printed, the chosen one marked with the same V as the statements.
    const approved = report.form8Approval !== "not_approved";
    const ApprovalChoice = ({ approved }: { approved: boolean }) => (
      <span style={{ whiteSpace: "nowrap" }}>
        <span style={{ fontWeight: 700, color: "#1f3fa8", visibility: approved ? "visible" : "hidden" }}>V</span>
        <span style={{ fontWeight: approved ? 700 : 400 }}>{" מאשר/ת"}</span>
        {" / "}
        <span style={{ fontWeight: 700, color: "#1f3fa8", visibility: approved ? "hidden" : "visible" }}>V</span>
        <span style={{ fontWeight: approved ? 400 : 700 }}>{" לא מאשר/ת"}</span>
      </span>
    );

    // חלק א' — one row about the event, in the template's seven columns and
    // its own column widths; the label sits above the value in each cell.
    const EventCell = ({ label, value, last }: { label: string; value?: string; last?: boolean }) => (
      <div style={{ padding: "6px 7px", borderLeft: last ? "none" : line, fontSize: 13, minHeight: 58, boxSizing: "border-box" }}>
        <div>{label}</div>
        <div style={{ fontWeight: 700, marginTop: 3, whiteSpace: "pre-wrap" }}>{value || ""}</div>
      </div>
    );

    const ExpertCell = ({ text, full }: { text: string; full?: boolean }) => (
      <div style={{
        padding: "10px 9px", borderLeft: full ? "none" : line, borderTop: line, background: shade,
        fontSize: 16, ...(full ? { gridColumn: "1 / -1" } : {}),
      }}>{text}</div>
    );

    return (
      <div ref={ref} dir="rtl" lang="he"
        style={{ width: "794px", background: "#ffffff", color: ink, fontFamily: 'Arial, "Segoe UI", Heebo, sans-serif' }}>
        {/* The template's own page margins: 2.54cm top, 3.17cm at the sides. */}
        <section style={{ position: "relative", padding: "96px 120px 60px", lineHeight: 1.5, fontSize: 16 }}>
          <ReportNumber color={ink} size={14} style={{ top: 52, left: 120 }} />

          <div data-pdf-no-break="" style={{ textAlign: "center" }}>
            <div>אל: רשות רישוי עסקים <strong>{report.form8LocalAuthority || "______________"}</strong></div>
            <div style={{ fontSize: 23, textDecoration: "underline", textUnderlineOffset: "4px", margin: "16px 0 10px", lineHeight: 1.4 }}>
              הנדון: חוות דעת מורשה נגישות – התקיימות הוראות הנגישות בעסק
            </div>
            <div style={{ fontSize: 21, lineHeight: 1.4 }}>{'לפי סעיף 8ב לחוק רישוי עסקים, התשכ"ח- 1968'}</div>
            <div style={{ fontSize: 21, lineHeight: 1.4 }}>לצורך מתן/ חידוש רישיון עסק</div>
          </div>

          {/* ── חלק א' ── */}
          <Part>{"חלק א' - פרטי העסק"}</Part>
          <div data-pdf-no-break="" style={{ fontSize: 15, marginBottom: 12 }}>
            {"מס' תיק/בקשה לרישיון עסק "}
            <span style={{ display: "inline-block", minWidth: 150, borderBottom: line, verticalAlign: "bottom", textAlign: "center" }}>
              {report.form8FileNumber || " "}
            </span>
          </div>
          <div data-pdf-no-break="" style={{
            display: "grid",
            // The template's own column widths, kept in proportion.
            gridTemplateColumns: "1210fr 1176fr 1176fr 1172fr 1310fr 1058fr 1627fr",
            border: line,
          }}>
            <EventCell label="אירוע" value={report.form8EventName} />
            <EventCell label="כתובת" value={report.form8EventAddress} />
            <EventCell label="תאריך" value={date(report.form8EventDate)} />
            <EventCell label="כמות אנשים" value={report.form8Attendance} />
            <EventCell label="מנהל אירוע" value={report.form8EventManagerName} />
            <EventCell label="טלפון" value={report.form8EventPhone} />
            <EventCell label="ח.פ" value={report.form8EventCompanyId} last />
          </div>

          {/* ── חלק ב' ── */}
          <Part>{"חלק ב' - פרטי מורשה נגישות"}</Part>
          <div data-pdf-no-break="" style={{ display: "grid", gridTemplateColumns: "3833fr 4527fr", borderBottom: line, borderRight: line, borderLeft: line }}>
            <ExpertCell text={`שם המורשה מתו"ס: ${report.form8ExpertName || ""}`} />
            <ExpertCell text={`מספר ת"ז: ${report.form8ExpertId || ""}`} />
            <ExpertCell text={`מס' רישום בפנקס הרשם: ${report.form8ExpertRegistrationNumber || ""}`} />
            <ExpertCell text={`שם הפנקס: ${report.form8ExpertRegistryName || ""}`} />
            <ExpertCell text={`כתובת: ${report.form8ExpertAddress || ""}`} full />
            <ExpertCell text={`מספר טלפון: ${report.form8ExpertPhone || ""}`} />
            <ExpertCell text={`כתובת דוא"ל: ${report.form8ExpertEmail || ""}`} />
            <ExpertCell text={`שם המורשה שירות: ${report.form8ServiceExpertName || ""}`} />
            <ExpertCell text={`מספר ת"ז: ${report.form8ServiceExpertId || ""}`} />
            <ExpertCell text={`מס' רישום בפנקס הרשם: ${report.form8ServiceRegistrationNumber || ""}`} />
            <ExpertCell text={`שם הפנקס: ${report.form8ServiceRegistryName || ""}`} />
            <ExpertCell text={`כתובת: ${report.form8ExpertAddress || ""}`} full />
            <ExpertCell text={`מספר טלפון: ${report.form8ExpertPhone || ""}`} />
            <ExpertCell text={`כתובת דוא"ל: ${report.form8ExpertEmail || ""}`} />
          </div>

          {/* ── חלק ג' ── */}
          <Part>{"חלק ג' - חוות הדעת של מורשה הנגישות"}</Part>
          <div data-pdf-no-break="">
            <div style={{ marginBottom: 12 }}>
              {"בחוות דעת זו אני "}
              <ApprovalChoice approved={approved} />
              {" כי מתקיימות בעסק (נא לסמן את המשבצות הרלבנטיות):"}
            </div>
            <div style={{ display: "flex", alignItems: "flex-start", gap: 10, marginBottom: 12 }}>
              <Mark checked={report.form8BuildingApproved} />
              <span>
                הוראות הנגישות החלות על העסק מכוח תקנות הנגישות לבניין קיים/ תקנות הנגישות לבניין חדש
                {" (לפי מועד קבלת ההיתר לבניין שבו ניתן השירות) "}
                <strong>מקום שאינו בנין</strong>.
              </span>
            </div>
            <div style={{ display: "flex", alignItems: "flex-start", gap: 10, marginBottom: 16 }}>
              <Mark checked={report.form8ServiceApproved} />
              <strong>הוראות הנגישות החלות על העסק מכוח תקנות הנגישות לשירות.</strong>
            </div>
            <div>
              אני נותן/ת חוות דעת זו לאחר שביקרתי במקום בו ניתן השירות ביום{" "}
              {opinionDate || "__________"}
              {" ולאחר שווידאתי את התקיימותן של הוראות הנגישות שסומנו לעיל."}
            </div>
            <div style={{ marginTop: 18 }}>
              {approved ? "סיכום: המקום עומד בדרישות הנגישות !" : "סיכום: המקום אינו עומד בדרישות הנגישות."}
            </div>
          </div>

          {/* The stamp is set down ON the signature line, as a stamp is: the
              two share one grid so the image sits in the column the ruled
              line occupies, directly above it, instead of floating in the
              space between the summary and the line. */}
          <div data-pdf-no-break="" style={{
            marginTop: 30, display: "grid", gridTemplateColumns: "auto 1fr auto",
            alignItems: "end", columnGap: 18,
          }}>
            <span />
            <span style={{ justifySelf: "center", lineHeight: 0 }}>
              {form8Stamps.length > 0 && (
                <span style={{ display: "flex", alignItems: "flex-end", gap: 14 }}>
                  {form8Stamps.map((src) => (
                    <img key={src} src={src} alt="חותמת המורשה" data-pdf-crisp="" crossOrigin="anonymous"
                      style={{ maxHeight: 92, maxWidth: form8Stamps.length > 1 ? 200 : 240, height: "auto", display: "block" }} />
                  ))}
                </span>
              )}
            </span>
            <span />
            <span>{"שם + חתימת המורשה"}</span>
            <span style={{ borderBottom: line, minHeight: 20 }} />
            <span>{"תאריך "}{opinionDate}</span>
          </div>

          {/* ── אישור בעל העסק ── */}
          <div data-pdf-no-break="" style={{ marginTop: 30 }}>
            <div style={{ marginBottom: 8 }}>{"אישור בעל העסק לעניין העברת הרשימה לחייב:"}</div>
            <div>
              {'אני הח"מ, '}
              <span style={{ display: "inline-block", minWidth: 150, borderBottom: line, verticalAlign: "bottom" }}>&nbsp;</span>
              {", בעל העסק שפרטיו מופיעים בחלק א' לעיל, מצהיר בזאת שהעברתי לחייב בביצוע נגישות את רשימת התאמות הנגישות הנוספות, המפורטות בטבלה שבסעיף 1 בחלק ד', ודרשתי ממנו לבצען."}
            </div>
            <div style={{ display: "flex", gap: 40, marginTop: 36, paddingRight: 60 }}>
              <div style={{ textAlign: "center" }}>
                <div style={{ width: 150, borderBottom: line }} />
                <div style={{ fontSize: 15, marginTop: 5 }}>חתימה</div>
              </div>
              <div style={{ textAlign: "center" }}>
                <div style={{ width: 100, borderBottom: line }} />
                <div style={{ fontSize: 15, marginTop: 5 }}>תאריך</div>
              </div>
            </div>
          </div>

          {/* The template's own page footer, and the date it was last revised. */}
          <div data-pdf-no-break="" style={{ marginTop: 46 }}>
            <div style={{ textAlign: "center", fontSize: 15 }}>
              {"שם המורשה: "}<strong>{report.form8ExpertName || ""}</strong>{"          חתימת המורשה"}
            </div>
            <div style={{ fontSize: 13, marginTop: 18 }}>עודכן 24.05.2021</div>
          </div>
        </section>
      </div>
    );
  }

  // ── טופס 8ב: אישור נגישות לרישוי עסקים ─────────────────────────────────────
  // The form as the רשות רישוי עסקים issues it (the owner's template,
  // 13.12.2026): four parts, in its order and wording; this adds only the
  // values in the blanks.
  if (report.surveyType === "accessibility_form_8b") {
    const ink = "#000000";
    const shade = "#DEEAF6";
    const line = `1px solid ${ink}`;
    const date = (v?: string) => (v ? formatHebrewDate(v) : "");
    const visitDate = date(report.surveyDate);
    const opinionDate = date(report.form8OpinionDate || report.surveyDate);
    const rows = (report.form8bAdjustments ?? []).filter((r) => r.description.trim() || r.clause.trim());

    const Part = ({ children }: { children: React.ReactNode }) => (
      <div data-pdf-keep-with-next="" style={{ fontSize: 19, fontWeight: 700, textAlign: "center", margin: "20px 0 10px" }}>{children}</div>
    );
    const Mark = ({ checked }: { checked?: boolean }) => (
      <span style={{ display: "inline-block", width: 22, flexShrink: 0, fontWeight: 700, color: "#1f3fa8" }}>
        {checked ? "V" : "☐"}
      </span>
    );
    const Cell = ({ label, value, last }: { label: string; value?: string; last?: boolean }) => (
      <div style={{ padding: "6px 8px", borderLeft: last ? "none" : line, fontSize: 14, minHeight: 58, boxSizing: "border-box" }}>
        <div>{label}</div>
        <div style={{ fontWeight: 700, marginTop: 3, whiteSpace: "pre-wrap" }}>{value || ""}</div>
      </div>
    );
    const ExpertCell = ({ text, full }: { text: string; full?: boolean }) => (
      <div style={{
        padding: "8px 9px", borderLeft: full ? "none" : line, borderTop: line, background: shade,
        fontSize: 15, ...(full ? { gridColumn: "1 / -1" } : {}),
      }}>{text}</div>
    );
    const ExpertBlock = ({ rows: items }: { rows: string[] }) => (
      <div data-pdf-no-break="" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", border: line, borderTop: "none", marginBottom: 14 }}>
        {items.map((t, i) => <ExpertCell key={i} text={t} full={i === 4} />)}
      </div>
    );
    const th: React.CSSProperties = { border: line, padding: "6px 8px", fontWeight: 700, textAlign: "center", verticalAlign: "middle" };
    const td: React.CSSProperties = { border: line, padding: "6px 8px", verticalAlign: "top", whiteSpace: "pre-wrap" };

    return (
      <div ref={ref} dir="rtl" lang="he"
        style={{ width: "794px", background: "#ffffff", color: ink, fontFamily: 'Arial, "Segoe UI", Heebo, sans-serif' }}>
        <section style={{ position: "relative", padding: "64px 96px 48px", lineHeight: 1.5, fontSize: 16 }}>
          <ReportNumber color={ink} size={14} style={{ top: 34, left: 96 }} />
          <div data-pdf-no-break="">
            <div style={{ textAlign: "center" }}>אל: רשות רישוי עסקים <strong>{report.form8LocalAuthority || "______________"}</strong></div>
            <div style={{ textAlign: "center", marginTop: 18 }}>
              <div style={{ fontSize: 19, fontWeight: 700, textDecoration: "underline" }}>
                הנדון: חוות דעת מורשה נגישות – התקיימות הוראות הנגישות בעסק
              </div>
              <div style={{ fontSize: 17, lineHeight: 1.4 }}>{'לפי סעיף 8ב לחוק רישוי עסקים, התשכ"ח- 1968'}</div>
              <div style={{ fontSize: 17, lineHeight: 1.4 }}>לצורך מתן/ חידוש רישיון עסק</div>
            </div>
          </div>

          <Part>{"חלק א' - פרטי העסק"}</Part>
          <div data-pdf-no-break="">
            <div style={{ marginBottom: 8 }}>
              {"מס' תיק/בקשה לרישיון עסק   "}
              <strong style={{ display: "inline-block", minWidth: 140, borderBottom: line, textAlign: "center" }}>{report.form8FileNumber || " "}</strong>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1.4fr 0.8fr 1.4fr 1.2fr 1fr", border: line }}>
              <Cell label="שם העסק:" value={report.form8BusinessName} />
              <Cell label="מס' פריט:" value={report.form8LicenseItemNumber} />
              <Cell label="כתובת העסק:" value={report.form8BusinessAddress} />
              <Cell label="בעל/ת העסק:" value={report.form8BusinessOwnerName} />
              <Cell label="ת.ז./ח.פ:" value={report.form8BusinessOwnerId} last />
            </div>
          </div>

          <Part>{"חלק ב' - פרטי מורשה נגישות"}</Part>
          <ExpertBlock rows={[
            `שם המורשה שירות: ${report.form8ServiceExpertName || ""}`,
            `מספר ת"ז: ${report.form8ServiceExpertId || ""}`,
            `מס' רישום בפנקס הרשם: ${report.form8ServiceRegistrationNumber || ""}`,
            `שם הפנקס: ${report.form8ServiceRegistryName || ""}`,
            `כתובת: ${report.form8ExpertAddress || ""}`,
            `מספר טלפון: ${report.form8ExpertPhone || ""}`,
            `כתובת דוא"ל: ${report.form8ExpertEmail || ""}`,
          ]} />
          <ExpertBlock rows={[
            `שם המורשה מתו"ס: ${report.form8ExpertName || ""}`,
            `מספר ת"ז: ${report.form8ExpertId || ""}`,
            `מס' רישום בפנקס הרשם: ${report.form8ExpertRegistrationNumber || ""}`,
            `שם הפנקס: ${report.form8ExpertRegistryName || ""}`,
            `כתובת: ${report.form8ExpertAddress || ""}`,
            `מספר טלפון: ${report.form8ExpertPhone || ""}`,
            `כתובת דוא"ל: ${report.form8ExpertEmail || ""}`,
          ]} />

          {/* Page 2 opens on חלק ג', so the opinion, its signature and the table
              it leads to stand together, and page 1 ends after the מורשים. */}
          <div data-pdf-page-break="" />
          <Part>{"חלק ג' - חוות הדעת של מורשה הנגישות"}</Part>
          <div data-pdf-no-break="">
            <p style={{ margin: "0 0 10px" }}>בחוות דעת זו אני מאשר/ת כי מתקיימות בעסק (נא לסמן את המשבצות הרלבנטיות):</p>
            <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
              <Mark checked={report.form8BuildingApproved} />
              <span>הוראות הנגישות החלות על העסק מכוח תקנות הנגישות לבניין קיים/ תקנות הנגישות לבניין חדש (לפי מועד קבלת ההיתר לבניין שבו ניתן השירות).</span>
            </div>
            <div style={{ display: "flex", gap: 6, marginBottom: 12 }}>
              <Mark checked={report.form8ServiceApproved} />
              <span>הוראות הנגישות החלות על העסק מכוח תקנות הנגישות לשירות.</span>
            </div>
            <p style={{ margin: 0 }}>
              {"אני נותן/ת חוות דעת זו לאחר שביקרתי במקום בו ניתן השירות ביום "}
              <strong>{visitDate || "__________"}</strong>
            </p>
            <p style={{ margin: 0 }}>ולאחר שווידאתי את התקיימותן של הוראות הנגישות שסומנו לעיל.</p>
          <div style={{ marginTop: 18, display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 24 }}>
            <div>
              <div style={{ display: "flex", alignItems: "flex-end", gap: 12, minHeight: 40 }}>
                <strong>{report.form8ExpertName || report.form8ServiceExpertName || sigName || ""}</strong>
                {form8Stamps.map((src) => (
                  <img key={src} src={src} alt="חותמת המורשה" data-pdf-crisp="" crossOrigin="anonymous"
                    style={{ maxHeight: 86, maxWidth: form8Stamps.length > 1 ? 190 : 240, height: "auto", display: "block" }} />
                ))}
              </div>
              <div style={{ borderTop: line, marginTop: 4, paddingTop: 2, fontSize: 14 }}>שם + חתימת המורשה</div>
            </div>
            <div style={{ textAlign: "center" }}>
              <div style={{ minWidth: 110, borderBottom: line, paddingBottom: 4, fontWeight: 700 }}>{opinionDate}</div>
              <div style={{ fontSize: 14 }}>תאריך</div>
            </div>
          </div>
          </div>

          <Part>{"חלק ד' - התאמות נגישות בבניין קיים שאינן באחריות בעל העסק"}</Part>
          <div data-pdf-no-break="" style={{ fontSize: 14, lineHeight: 1.7, marginBottom: 12 }}>
            <div style={{ fontWeight: 700, textDecoration: "underline" }}>{"הנחיות למילוי חלק ד':"}</div>
            <div>{"חלק ד' ימולא רק עבור עסק הנמצא בבניין ציבורי קיים, שבקשה להיתר להקמתו הוגשה לפני 1.8.2009."}</div>
            <div>הטבלה מפרטת התאמות נגישות הנדרשות להשלמת רצף הנגישות מפתח העסק ועד לפתח הבניין, שאינן באחריות בעל העסק.</div>
            <div>הטבלה תמולא בידי מורשה נגישות.</div>
            <div>{'"התקנות" – תקנות שוויון זכויות לאנשים עם מוגבלות (התאמות נגישות למקום ציבורי שהוא בניין קיים), תשע"ב-2011.'}</div>
          </div>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
            <thead>
              <tr data-pdf-keep-with-next="">
                <th colSpan={3} style={{ ...th, background: shade }}>חוות דעת מורשה נגישות לעניין התאמות נגישות שאינו באחריות בעל העסק</th>
              </tr>
              <tr data-pdf-keep-with-next="">
                <th style={{ ...th, width: 60 }}>{"מס' סידורי"}</th>
                <th style={th}>התאמות נגישות נוספות לפי התקנות, הנדרשות להשלמת רצף הנגישות מפתח העסק ועד לפתח הבניין בו מצוי העסק, אשר לא בוצעו. ההתאמות המפורטות כאן אינן באחריות בעל העסק וביצוען מונע מתן אישור עסק</th>
                <th style={{ ...th, width: 110 }}>{"מס' הסעיף בתקנות"}</th>
              </tr>
            </thead>
            <tbody>
              {rows.length ? rows.map((r, i) => (
                <tr key={r.id} data-pdf-no-break="">
                  <td style={{ ...td, textAlign: "center" }}>{i + 1}</td>
                  <td style={td}>{r.description}</td>
                  <td style={{ ...td, textAlign: "center" }}>{r.clause}</td>
                </tr>
              )) : (
                <tr data-pdf-no-break="">
                  <td style={{ ...td, textAlign: "center" }}>1</td>
                  <td style={td}>אין הערות</td>
                  <td style={td}></td>
                </tr>
              )}
            </tbody>
          </table>

          <div data-pdf-no-break="" style={{ marginTop: 18, fontSize: 15, lineHeight: 1.7 }}>
            <div style={{ fontWeight: 700, textDecoration: "underline" }}>{"אישור בעל העסק לעניין העברת הרשימה לחייב:"}</div>
            <p style={{ margin: 0 }}>
              {'אני הח"מ, '}
              <strong>{report.form8OwnerDeclarationName || "__________________"}</strong>
              {", בעל העסק שפרטיו מופיעים בחלק א' לעיל, מצהיר בזאת שהעברתי לחייב בביצוע נגישות את רשימת התאמות הנגישות הנוספות, המפורטות בטבלה שבסעיף 1 בחלק ד', ודרשתי ממנו לבצען."}
            </p>
            <div style={{ marginTop: 22, display: "flex", justifyContent: "space-between", alignItems: "flex-end" }}>
              <div style={{ textAlign: "center" }}>
                {/* The owner's own signature when one was added; otherwise the
                    מורשה's stamp, as the owner asked (13.12.2026). */}
                {report.form8OwnerSignature
                  ? <img src={report.form8OwnerSignature} alt="חתימה" data-pdf-crisp="" crossOrigin="anonymous" style={{ maxHeight: 90, maxWidth: 260, display: "block" }} />
                  : form8Stamps.length
                  ? (
                    <div style={{ display: "flex", gap: 8, justifyContent: "center" }}>
                      {form8Stamps.map((src) => (
                        <img key={src} src={src} alt="חותמת המורשה" data-pdf-crisp="" crossOrigin="anonymous"
                          style={{ maxHeight: 86, maxWidth: form8Stamps.length > 1 ? 190 : 240, height: "auto", display: "block" }} />
                      ))}
                    </div>
                  )
                  : <div style={{ minWidth: 140, height: 30 }} />}
                <div style={{ borderTop: line, minWidth: 140 }}>חתימה</div>
              </div>
              <div style={{ textAlign: "center" }}>
                <div style={{ minWidth: 140, paddingBottom: 2 }}>{date(report.form8OwnerSignatureDate)}</div>
                <div style={{ borderTop: line }}>תאריך</div>
              </div>
            </div>
          </div>
        </section>
      </div>
    );
  }

  // ── Form 8: חוות דעת מורשה נגישות (טופס 8) ─────────────────────────────────
  if (report.surveyType === "accessibility_form_8") {
    const accent = "#1e3a8a"; // blue accent (matches brand)
    const requirements = report.form8Requirements?.length
      ? report.form8Requirements
      : FORM8_REQUIREMENTS.map((r) => ({ id: r.id, response: "" }));
    const getResponse = (id: number) => requirements.find((r) => r.id === id)?.response || "";
    const showFooter = fmt.showFooter !== false;

    const SectionTitle = ({ children }: { children: React.ReactNode }) => (
      <h2 style={{ fontSize: 16, fontWeight: 800, color: accent, borderBottom: `2px solid ${accent}`, paddingBottom: 6, margin: "22px 0 12px" }}>
        {children}
      </h2>
    );

    // מאשר/ת or לא מאשר/ת, ticked in חלק ג'. Unset is מאשר/ת.
    const approved = report.form8Approval !== "not_approved";

    const Checkbox = ({ checked }: { checked?: boolean }) => (
      <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 16, height: 16, border: "1.5px solid #0f172a", borderRadius: 2, boxSizing: "border-box", flexShrink: 0 }}>
        {checked && (
          <svg width="11" height="9" viewBox="0 0 11 9" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M1 4.5L4 7.5L10 1" stroke="#0f172a" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </span>
    );

    const Cell = ({ label, value, full }: { label: string; value?: string; full?: boolean }) => (
      <div style={{ padding: "8px 10px", border: "1px solid #d1d5db", fontSize: 12, ...(full ? { gridColumn: "1 / -1" } : {}) }}>
        <div style={{ fontWeight: 700, marginBottom: 2 }}>{label}:</div>
        <div style={{ whiteSpace: "pre-wrap" }}>{value || ""}</div>
      </div>
    );

    // Who wrote the opinion — once, at the end of the form.
    //
    // This block used to carry [data-pdf-page-footer], which stamps an element
    // at the bottom of every page and reserves its height on each one. So the
    // same three lines (and, until now, the מורשה's signature with them)
    // repeated throughout the form, each behind a rule of its own, and every
    // page lost a band of content height to make room. The מורשה signs once,
    // in חלק ג'; this is only the identification line that closes the form.
    const Footer = () => (
      <div data-pdf-no-break="" style={{
        direction: "rtl", padding: "20px 48px 28px", boxSizing: "border-box",
        display: "flex", alignItems: "center", justifyContent: "center", gap: 28,
      }}>
        <div style={{ textAlign: "right" }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: "#0f172a" }}>שם המורשה: {report.form8ExpertName || ""}</div>
          <div style={{ fontSize: 12, color: "#334155", marginTop: 3 }}>
            {'מורשה נגישות מתו"ס מ.ר. '}{report.form8ExpertRegistrationNumber || ""}
          </div>
          <div style={{ fontSize: 12, color: "#334155", marginTop: 1 }}>
            {"מורשה נגישות שירות מ.ר. "}{report.form8ServiceRegistrationNumber || ""}
          </div>
        </div>
        {/* Beside the text rather than under it: stacked, the stamp only had the
            leftover strip at the foot of the page and came out unreadably small. */}
        {form8Stamps.map((src) => (
          <img key={src} src={src} alt="חותמת המורשה" data-pdf-crisp="" crossOrigin="anonymous"
            style={{ maxHeight: 86, maxWidth: form8Stamps.length > 1 ? 210 : 260, height: "auto", display: "block", flexShrink: 0 }} />
        ))}
      </div>
    );

    return (
      <div ref={ref} dir="rtl" lang="he"
        style={{ width: "794px", background: "#ffffff", color: "#0f172a", fontFamily: "Heebo, Assistant, sans-serif" }}>
        <section style={{ position: "relative", padding: "32px 48px 4px" }}>
          <ReportNumber color={accent} style={{ top: 22, left: 48 }} />

          {/* Recipient + subject */}
          <div data-pdf-no-break="" style={{ textAlign: "center" }}>
            <div style={{ fontSize: 13 }}>אל: רשות רישוי עסקים <strong style={{ fontWeight: 800 }}>{report.form8LocalAuthority || ""}</strong></div>
            <h1 style={{ fontSize: 19, fontWeight: 800, color: accent, margin: "12px 0 6px", lineHeight: 1.3 }}>
              הנדון: חוות דעת מורשה נגישות – התקיימות הוראות הנגישות בעסק
            </h1>
            <div style={{ fontSize: 13, color: "#334155" }}>{'לפי סעיף 8ב לחוק רישוי עסקים, התשכ"ח- 1968'}</div>
            <div style={{ fontSize: 13, color: "#334155" }}>לצורך מתן/ חידוש רישיון עסק</div>
          </div>

          {/* חלק א' */}
          <SectionTitle>{"חלק א' - פרטי העסק"}</SectionTitle>
          <div data-pdf-no-break="" style={{ fontSize: 13, marginBottom: 10, display: "flex", alignItems: "baseline", gap: 6 }}>
            <span style={{ fontWeight: 700, flexShrink: 0 }}>מס' תיק/בקשה לרישיון עסק:</span>
            <span style={{ flex: 1 }}>{report.form8FileNumber || ""}</span>
          </div>
          <div data-pdf-no-break="" style={{ display: "grid", gridTemplateColumns: "1.6fr 1fr 1.2fr 1fr 1fr" }}>
            <Cell label="שם העסק" value={report.form8BusinessName} />
            <Cell label="מס' פריט רישוי" value={report.form8LicenseItemNumber} />
            <Cell label="כתובת העסק" value={report.form8BusinessAddress} />
            <Cell label="בעל/ת העסק" value={report.form8BusinessOwnerName} />
            <Cell label='ת.ז./ח.פ' value={report.form8BusinessOwnerId} />
          </div>
          {(report.form8EventDate || report.form8Attendance) && (
            <div data-pdf-no-break="" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", marginTop: -1 }}>
              <Cell label="תאריך האירוע" value={report.form8EventDate ? formatHebrewDate(report.form8EventDate) : ""} />
              <Cell label="מספר משתתפים / תפוסה" value={report.form8Attendance} />
            </div>
          )}

          {/* חלק ב' */}
          <SectionTitle>{"חלק ב' - פרטי מורשה נגישות"}</SectionTitle>
          <div data-pdf-no-break="" style={{ display: "grid", gridTemplateColumns: "1fr 1fr" }}>
            <Cell label='שם המורשה מתו"ס' value={report.form8ExpertName} />
            <Cell label='מספר ת"ז' value={report.form8ExpertId} />
            <Cell label="מס' רישום בפנקס הרשם" value={report.form8ExpertRegistrationNumber} />
            <Cell label="שם הפנקס" value={report.form8ExpertRegistryName} />
            <Cell label="כתובת" value={report.form8ExpertAddress} full />
            <Cell label="מספר טלפון" value={report.form8ExpertPhone} />
            <Cell label='כתובת דוא"ל' value={report.form8ExpertEmail} />
            <Cell label="שם המורשה שירות" value={report.form8ServiceExpertName} />
            <Cell label='מספר ת"ז' value={report.form8ServiceExpertId} />
            <Cell label="מס' רישום בפנקס הרשם" value={report.form8ServiceRegistrationNumber} />
            <Cell label="שם הפנקס" value={report.form8ServiceRegistryName} />
            <Cell label="כתובת" value={report.form8ExpertAddress} full />
          </div>

          {/* חלק ג' */}
          {/* marginTop is where the break lands, so it becomes white space at
              the foot of the page before it — without it the page ends on the
              previous block's last pixel and its bottom line reads as cut. */}
          <div data-pdf-page-break="" style={{ marginTop: 18 }} />
          <SectionTitle>{"חלק ג' - חוות הדעת של מורשה הנגישות"}</SectionTitle>
          <div data-pdf-no-break="" style={{ fontSize: 13, lineHeight: 1.8 }}>
            <p style={{ margin: "0 0 10px" }}>
              {"בחוות דעת זו אני "}
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6, verticalAlign: "middle", whiteSpace: "nowrap" }}>
                <Checkbox checked={approved} />
                <strong style={{ fontWeight: approved ? 800 : 400 }}>מאשר/ת</strong>
                <span style={{ width: 6 }} />
                <Checkbox checked={!approved} />
                <strong style={{ fontWeight: approved ? 400 : 800 }}>לא מאשר/ת</strong>
              </span>
              {" כי מתקיימות בעסק (נא לסמן את המשבצות הרלבנטיות):"}
            </p>
            <div style={{ display: "flex", alignItems: "flex-start", gap: 8, marginBottom: 10 }}>
              <Checkbox checked={report.form8BuildingApproved} />
              <span>
                הוראות הנגישות החלות על העסק מכוח תקנות הנגישות לבניין קיים/ תקנות הנגישות לבניין חדש
                {" "}(לפי מועד קבלת ההיתר לבניין שבו ניתן השירות){" "}
                <strong style={{
                  color: "#1e3a8a",
                  // Underline set below the words rather than a border drawn
                  // tight against them, which ran through their descenders.
                  textDecoration: "underline",
                  textDecorationThickness: "2px",
                  textUnderlineOffset: "5px",
                }}>מקום שאינו בנין</strong>.
              </span>
            </div>
            <div style={{ display: "flex", alignItems: "flex-start", gap: 8, marginBottom: 14 }}>
              <Checkbox checked={report.form8ServiceApproved} />
              <span>הוראות הנגישות החלות על העסק מכוח תקנות הנגישות לשירות.</span>
            </div>
            <p style={{ margin: 0 }}>
              אני נותן/ת חוות דעת זו לאחר שהכרתי את הנתונים ביום{" "}
              <strong>{report.form8InspectionDataDate ? formatHebrewDate(report.form8InspectionDataDate) : "__________"}</strong>
              {" "}ולאחר שווידאתי את התקיימותן של הוראות הנגישות שסומנו לעיל.
            </p>
          </div>
          {/* The stamp itself is set down once, where the form closes. Here the
              field stays a ruled line: the same stamp printed twice on one form
              read as a mistake. */}
          <div data-pdf-no-break="" style={{ marginTop: 28, display: "flex", alignItems: "flex-end", gap: 24 }}>
            <div style={{ flex: 1 }}>
              <div style={{ height: 40, borderBottom: "1px solid #94a3b8" }} />
              <div style={{ fontSize: 12, color: "#64748b", marginTop: 4 }}>{"שם + חתימת המורשה — "}{report.form8ExpertName || ""}</div>
            </div>
            <div style={{ textAlign: "center" }}>
              <div style={{ minWidth: 100, borderBottom: "1px solid #94a3b8", paddingBottom: 5 }}>
                {report.form8OpinionDate ? formatHebrewDate(report.form8OpinionDate) : ""}
              </div>
              <div style={{ fontSize: 12, color: "#64748b", marginTop: 4 }}>תאריך</div>
            </div>
          </div>

          {/* חלק ד' */}
          <div data-pdf-page-break="" style={{ marginTop: 18 }} />
          <SectionTitle>{"חלק ד' - התאמות נגישות בבניין קיים שאינן באחריות בעל העסק"}</SectionTitle>
          <div data-pdf-no-break="" style={{ fontSize: 12, lineHeight: 1.8, color: "#334155", marginBottom: 12 }}>
            <div style={{ fontWeight: 700 }}>{"הנחיות למילוי חלק ד':"}</div>
            <div>{"חלק ד' ימולא רק עבור עסק הנמצא בבניין ציבורי קיים, שבקשה להיתר להקמתו הוגשה לפני 1.8.2009."}</div>
            <div>הטבלה מפרטת התאמות נגישות הנדרשות להשלמת רצף הנגישות מפתח העסק ועד לפתח הבניין, שאינן באחריות בעל העסק.</div>
            <div>הטבלה תמולא בידי מורשה נגישות.</div>
            <div>{'"התקנות" – תקנות שוויון זכויות לאנשים עם מוגבלות (התאמות נגישות למקום ציבורי שהוא בניין קיים), תשע"ב-2011.'}</div>
          </div>

          <div style={{ border: `1px solid ${accent}`, direction: "rtl", fontSize: 12 }}>
            <div data-pdf-keep-with-next="" data-pdf-no-break="" style={{ display: "grid", gridTemplateColumns: "44px 2fr 1.3fr", background: "#f0f4ff", fontWeight: 700 }}>
              <div style={{ padding: "8px 6px", textAlign: "center", borderLeft: `1px solid ${accent}` }}>מס'</div>
              <div style={{ padding: "8px 6px", textAlign: "center", borderLeft: `1px solid ${accent}` }}>
                התאמות נגישות נוספות לפי התקנות, הנדרשות להשלמת רצף הנגישות מפתח העסק ועד לפתח הבניין בו מצוי העסק, אשר לא בוצעו
              </div>
              <div style={{ padding: "8px 6px", textAlign: "center" }}>הדרישה</div>
            </div>
            {FORM8_REQUIREMENTS.map((req, i) => (
              <div key={req.id} data-pdf-no-break="" style={{ display: "grid", gridTemplateColumns: "44px 2fr 1.3fr", borderTop: `1px solid ${accent}`, background: i % 2 === 0 ? "#ffffff" : "#f0f4ff" }}>
                <div style={{ padding: "8px 6px", textAlign: "center", fontWeight: 700, borderLeft: `1px solid ${accent}` }}>{req.id}</div>
                <div style={{ padding: "8px 8px", borderLeft: `1px solid ${accent}`, lineHeight: 1.6 }}>
                  {req.staticText.map((line, li) => <div key={li}>{line}</div>)}
                  {req.image && (
                    <img src={req.image} alt="" crossOrigin="anonymous" style={{ maxWidth: "100%", height: "auto", display: "block", marginTop: 6, borderRadius: 4, border: "1px solid #e2e8f0" }} />
                  )}
                </div>
                <div style={{ padding: "8px 8px", whiteSpace: "pre-wrap", lineHeight: 1.6 }}>{getResponse(req.id)}</div>
              </div>
            ))}
          </div>

          {/* אישור בעל העסק */}
          <div data-pdf-no-break="" style={{ marginTop: 24, fontSize: 13, lineHeight: 1.8 }}>
            <div style={{ fontWeight: 800, color: accent, marginBottom: 8 }}>{"אישור בעל העסק לעניין העברת הרשימה לחייב:"}</div>
            <p style={{ margin: 0 }}>
              {'אני הח"מ, '}
              <strong>{report.form8OwnerDeclarationName || report.form8BusinessOwnerName || "__________________"}</strong>
              {", בעל העסק שפרטיו מופיעים בחלק א' לעיל, מצהיר בזאת שהעברתי לחייב בביצוע נגישות את רשימת התאמות הנגישות הנוספות, המפורטות בטבלה שבסעיף 1 בחלק ד', ודרשתי ממנו לבצען."}
            </p>
          </div>
          <div data-pdf-no-break="" style={{ marginTop: 24, display: "flex", alignItems: "flex-end", gap: 24 }}>
            <div style={{ flex: 1 }}>
              {report.form8OwnerSignature ? (
                <img src={report.form8OwnerSignature} alt="חתימה" data-pdf-crisp="" crossOrigin="anonymous" style={{ maxHeight: 112, maxWidth: 360, display: "block" }} />
              ) : (
                <div style={{ height: 40, borderBottom: "1px solid #94a3b8" }} />
              )}
              <div style={{ fontSize: 12, color: "#64748b", marginTop: 4 }}>חתימה</div>
            </div>
            <div style={{ textAlign: "center" }}>
              <div style={{ minWidth: 100, borderBottom: "1px solid #94a3b8", paddingBottom: 5 }}>
                {report.form8OwnerSignatureDate ? formatHebrewDate(report.form8OwnerSignatureDate) : ""}
              </div>
              <div style={{ fontSize: 12, color: "#64748b", marginTop: 4 }}>תאריך</div>
            </div>
          </div>

        </section>
        {showFooter && <Footer />}
      </div>
    );
  }

  // ── Element stability inspection: דוח בדיקת יציבות אלמנטים ─────────────────
  if (report.surveyType === "element_stability") {
    const accent = "#1e3a8a"; // blue accent (matches brand)
    const inspectorName = report.elementInspectorName || sigName;

    // Always the company's own identity — not personalized per consultant
    // account (see ELEMENT_STABILITY_FOOTER).
    const footer = ELEMENT_STABILITY_FOOTER;
    // Marked with data-pdf-page-footer, which pdf-generate stamps at the foot
    // of the last page — a long report that runs onto another page no longer
    // repeats these contact lines partway through.
    // A custom footer image (from settings) takes precedence when provided.
    const footerImg = fmt.footerImage;
    // Explicit top/bottom padding (not margin) so the captured box fully
    // contains the text with breathing room and can never clip the last line.
    const ElementFooter = () => (
      <div data-pdf-page-footer="" style={{ direction: "rtl", padding: "14px 0 12px", boxSizing: "border-box" }}>
        {footerImg ? (
          <img src={footerImg} alt="footer" crossOrigin="anonymous" style={{ width: "100%", height: "auto", display: "block" }} />
        ) : (
          <>
            <div style={{ height: 3, background: "#2f5eb3", borderRadius: 2, marginBottom: 8 }} />
            <div style={{ textAlign: "center", fontSize: 12, color: "#0f172a", lineHeight: 1.9 }}>
              <div style={{ fontWeight: 700 }}>{footer.company}{footer.phone ? `, נייד : ${footer.phone}` : ""}</div>
              <div>
                <span style={{ fontWeight: 700 }}>דוא"ל: </span>
                <span style={{ color: "#1d4ed8", textDecoration: "underline" }}>{footer.email}</span>
                {footer.website ? (
                  <>
                    {"   אתר : "}
                    <span style={{ color: "#1d4ed8", textDecoration: "underline" }}>{footer.website}</span>
                  </>
                ) : null}
              </div>
            </div>
          </>
        )}
      </div>
    );

    // How long the approval holds — 24 hours, a year, or until a date — and
    // the terms that follow from it. See lib/element-stability.
    const validity = resolveElementValidity(report);
    const terms = resolveStabilityTermList(
      report.stabilityTerms ?? fmt.stabilityTermsDefault,
      validity,
      report.elementStabilityStatus,
    ).filter((t) => !t.hidden);
    const introText = resolveElementIntro(report);
    const resultText = report.elementStabilityStatus === "unstable"
      ? (fmt.resultUnstableText || ELEMENT_STABILITY_RESULT_UNSTABLE)
      : (fmt.resultStableText || ELEMENT_STABILITY_RESULT_STABLE);
    const isElementApproval = report.reportMode === "approval";
    const showSig = fmt.showSignature !== false;
    const showFooter = fmt.showFooter !== false;
    const sigImg = showSig ? (report.signatureDataUrl || settingsSignature) : undefined;

    const CoverLine = ({ label, value }: { label: string; value?: string }) => (
      <div style={{ display: "flex", alignItems: "baseline", gap: 6, marginBottom: 10, fontSize: 14, direction: "rtl" }}>
        <span style={{ fontWeight: 700, flexShrink: 0 }}>{label}:</span>
        <span>{value || ""}</span>
      </div>
    );

    return (
      <div ref={ref} dir="rtl" lang="he"
        style={{ width: "794px", background: "#ffffff", color: "#0f172a", fontFamily: "Heebo, Assistant, sans-serif" }}>
        {/* 1. Header banner — full-bleed, exactly as on every other report type.
            It used to sit inside the padded section below, which made it 682px
            wide against the 794px used everywhere else. */}
        {/* The banner says what the document is: a survey in survey mode, an
            approval once the editor is switched to "אישור". One piece of
            artwork each, titles included — see lib/element-stability-banner. */}
        <HeaderBanner
          src={isElementApproval ? ELEMENT_STABILITY_HEADER_BANNER_APPROVAL : ELEMENT_STABILITY_HEADER_BANNER_SURVEY}
          alt={isElementApproval ? "אישור יציבות קונסטרוקציה" : "דו״ח יציבות קונסטרוקציה"}
        />
        <section style={{ padding: "12px 56px 28px", background: "#fff" }}>
          {/* The heading below the banner names the site this document is
              about — the survey's own name, as typed into the editor. It used
              to repeat the document type, which the banner already states. */}
          {report.placeName && (
            <h1 style={{ fontSize: 22, fontWeight: 800, color: accent, textAlign: "center", margin: "0 0 20px" }}>
              {report.placeName}
            </h1>
          )}

          {/* 2. Report details */}
          <div style={{ position: "relative" }}>
            <ReportNumber color={accent} style={{ top: report.placeName ? -18 : -12, left: 0 }} />
          </div>
          <CoverLine label="שם המזמין" value={report.clientName} />
          <CoverLine label="שם הבודק" value={inspectorName} />
          <CoverLine label="מיקום" value={report.address} />
          <CoverLine label="תאריך הבדיקה" value={report.surveyDate ? formatHebrewDate(report.surveyDate) : ""} />
          <CoverLine label={isElementApproval ? "תוקף האישור" : "תוקף הבדיקה"} value={validity.coverText} />

          {introText && (
            <div style={{ marginTop: 14, fontSize: 14, lineHeight: 1.8, whiteSpace: "pre-wrap", direction: "rtl" }}>
              <span style={{ fontWeight: 700 }}>הקדמה: </span>{introText}
            </div>
          )}

          {/* 3. Elements table — container may span pages; individual rows never split.
              Where it runs onto another sheet, pdf-generate closes it at the
              foot of one and opens it at the head of the next. */}
          <div style={{ marginTop: 22, border: `1px solid ${accent}`, direction: "rtl", fontSize: 13 }}>
            <div data-pdf-keep-with-next="" data-pdf-no-break="" style={{ display: "grid", gridTemplateColumns: "60px 1.6fr 1fr", background: "#eff6ff", fontWeight: 800 }}>
              <div style={{ padding: "8px 6px", borderLeft: `1px solid ${accent}`, textAlign: "center" }}>מס׳ סד׳</div>
              <div style={{ padding: "8px 6px", borderLeft: `1px solid ${accent}`, textAlign: "center" }}>תיאור האלמנט / תמונה</div>
              <div style={{ padding: "8px 6px", textAlign: "center" }}>תקין / לא תקין</div>
            </div>
            {report.items.map((item, i) => {
              const ok = item.status === "compliant";
              // One photo fills the column; several are laid out two to a row,
              // which keeps a well-documented element from running down the
              // page as a column of full-width photos.
              const { regular, enlarged } = splitLarge(item);
              const photos = regular.map((p) => p.src);
              return (
                <div key={item.id} data-pdf-no-break={enlarged.length > 1 ? undefined : ""} style={{ display: "grid", gridTemplateColumns: "60px 1.6fr 1fr", borderTop: `1px solid ${accent}` }}>
                  <div style={{ padding: "10px 6px", borderLeft: `1px solid ${accent}`, textAlign: "center", fontWeight: 700, color: accent, gridRow: enlarged.length ? "span 2" : undefined }}>{i + 1}</div>
                  <div style={{ padding: "10px 10px", borderLeft: `1px solid ${accent}` }}>
                    {item.title && (
                      <div style={{ fontSize: 14, lineHeight: 1.7, whiteSpace: "pre-wrap", marginBottom: photos.length ? 8 : 0 }}>{item.title}</div>
                    )}
                    {photos.length > 0 && (
                      <div style={{
                        display: "grid",
                        gridTemplateColumns: photos.length === 1 ? "1fr" : "1fr 1fr",
                        gap: 6,
                      }}>
                        {/* A lone photo is held to a moderate height: at the
                            full width of the column one row took most of a
                            sheet and pushed the next onto another. */}
                        {photos.map((p, j) => (
                          <img key={j} src={p} alt={item.title || `אלמנט ${i + 1}`} crossOrigin="anonymous"
                            style={photos.length === 1
                              ? { maxWidth: "100%", maxHeight: 250, width: "auto", height: "auto", display: "block", justifySelf: "center", borderRadius: 6, border: "1px solid #e2e8f0" }
                              : { width: "100%", height: "auto", display: "block", borderRadius: 6, border: "1px solid #e2e8f0" }} />
                        ))}
                      </div>
                    )}
                  </div>
                  <div style={{ padding: "10px 10px" }}>
                    <div style={{ textAlign: "center", fontWeight: 800, fontSize: 15, color: ok ? accent : "#b91c1c" }}>
                      {ok ? "תקין" : "לא תקין"}
                    </div>
                    {item.fieldNotes && (
                      <div style={{ marginTop: 8, fontSize: 13, lineHeight: 1.7, color: "#0f172a", whiteSpace: "pre-wrap", textAlign: "right", unicodeBidi: "plaintext" }}>
                        {item.fieldNotes}
                      </div>
                    )}
                  </div>
                  <EnlargedBand photos={enlarged} alt={item.title || `אלמנט ${i + 1}`} border={`1px solid ${accent}`} />
                </div>
              );
            })}
          </div>

          {/* 5. Notes */}
          {report.elementNotes && (
            <div data-pdf-no-break="" style={{ marginTop: 20 }}>
              <h3 style={{ fontSize: 16, fontWeight: 800, color: accent, margin: "0 0 6px" }}>הערות:</h3>
              <div style={{ fontSize: 14, lineHeight: 1.8, whiteSpace: "pre-wrap", direction: "rtl", unicodeBidi: "plaintext" }}>{report.elementNotes}</div>
            </div>
          )}

          {/* 6+7. Result + fixed terms — kept together on one page */}
          <div data-pdf-no-break="" style={{ marginTop: 24 }}>
            <h3 style={{ fontSize: 18, fontWeight: 800, color: accent, margin: "0 0 10px" }}>
              {resultText}
            </h3>
            {/* When 'unstable', the stable-only clauses (1,3,4,8) are left out,
                and so is a validity clause the chosen period makes moot; the
                rest are numbered as printed. */}
            <div style={{ direction: "rtl" }}>
              {terms
                .map((t) => t.text)
                .map((t, i) => (
                  <div key={i} style={{ display: "flex", alignItems: "flex-start", gap: 8, marginBottom: 6, fontSize: 13, lineHeight: 1.7 }}>
                    <span style={{ flexShrink: 0, fontWeight: 700, minWidth: 20, textAlign: "right", color: accent }}>{i + 1}.</span>
                    <span style={{ flex: 1, whiteSpace: "pre-wrap", unicodeBidi: "plaintext" }}>{t}</span>
                  </div>
                ))}
            </div>
          </div>

          {/* 9. Signature/stamp — left side of the page, last page only, when present */}
          {sigImg && (
            <div data-pdf-no-break="" style={{ marginTop: 48, display: "flex", justifyContent: "flex-end", direction: "rtl" }}>
              <div style={{ textAlign: "center" }}>
                <img src={sigImg} alt="חתימה" data-pdf-crisp="" crossOrigin="anonymous" style={{ maxHeight: 70, maxWidth: 200, height: "auto", display: "block", margin: "0 auto" }} />
                <div style={{ borderTop: "1px solid #0f172a", marginTop: 4, paddingTop: 4, fontSize: 12, color: "#64748b" }}>
                  חתימת הבודק{inspectorName ? ` — ${inspectorName}` : ""}
                </div>
              </div>
            </div>
          )}

        </section>

        {/* Rendered outside the padded section so the divider line and text
            can span the full page width instead of stopping at the
            section's side padding. */}
        {showFooter && <ElementFooter />}
      </div>
    );
  }

  // ── מתקן משחקים- ת"י 1498 ─────────────────────────────────────────────────
  //
  // The certified inspector's certificate in the house style of the current
  // reports: the company banner across the top of every sheet, with the kind
  // of inspection and the certificate's number under it, framed tables in
  // the house blue, and the company's footer. The order and the words are
  // the certificate's; see lib/playground.
  if (report.surveyType === "playground_1498") {
    const accent = "#1e3a8a";
    const rule = `1px solid ${accent}`;
    const footer = ELEMENT_STABILITY_FOOTER;
    const text = playText(report);
    const chosenParts = playParts(report);
    const facilities = playFacilityRows(report);
    const defects = playDefectRows(report);
    // The name and stamp in this type's settings, whoever signed the
    // report — see lib/type-signer. Never the copy an older report keeps.
    const inspectorName = fmt.professionalName || settings.consultantName;
    const stamp = settingsSignature;
    const certNumber = playCertificateNumber(report);
    const defectCols = "40px 70px 1fr 84px 74px";
    const th: React.CSSProperties = { padding: "8px 4px", textAlign: "center" };
    const td: React.CSSProperties = { padding: "8px 8px", lineHeight: 1.55, whiteSpace: "pre-wrap", unicodeBidi: "plaintext", overflowWrap: "anywhere" };

    const Heading = ({ children }: { children: React.ReactNode }) => (
      <h2 data-pdf-keep-with-next="" style={{ fontSize: 18, fontWeight: 800, color: accent, margin: "13px 0 6px", textAlign: "center" }}>{children}</h2>
    );
    // A framed block of full-width rows, each under the rule of the one before.
    const Frame = ({ children, keep = true }: { children: React.ReactNode; keep?: boolean }) => (
      <div data-pdf-no-break={keep ? "" : undefined} style={{ borderRight: rule, borderLeft: rule, borderBottom: rule }}>{children}</div>
    );
    const Row = ({ children, band, style }: { children: React.ReactNode; band?: boolean; style?: React.CSSProperties }) => (
      <div style={{ padding: "5px 12px", borderTop: rule, fontSize: 13.5, lineHeight: 1.6, ...(band && { background: "#eff6ff", fontWeight: 800 }), ...style }}>{children}</div>
    );
    const Detail = ({ label, value, divider, span }: { label: string; value?: string; divider?: boolean; span?: boolean }) => (
      <div style={{ padding: "5px 12px", borderTop: rule, borderLeft: divider ? rule : undefined, gridColumn: span ? "1 / -1" : undefined, fontSize: 13.5, lineHeight: 1.6 }}>
        <span style={{ fontWeight: 700 }}>{label}: </span>
        <span style={{ unicodeBidi: "plaintext" }}>{value?.trim() || PLAY_BLANK}</span>
      </div>
    );
    const Numbered = ({ items }: { items: string[] }) => (
      <>
        {items.map((t, i) => (
          <Row key={i} style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 13, padding: "3px 12px", ...(i > 0 && { borderTop: "1px solid #cbd5e1" }) }}>
            <span style={{ flexShrink: 0, fontWeight: 700, minWidth: 20, color: accent }}>{i + 1}.</span>
            <span style={{ flex: 1, unicodeBidi: "plaintext" }}>{t}</span>
          </Row>
        ))}
      </>
    );
    const Photos = ({ photos, alt }: { photos: { src: string; note: string; large: boolean }[]; alt: string }) => {
      if (photos.length === 0) return null;
      // A photograph marked "הגדלה בדוח" takes a row of its own; the others
      // share rows two by two, as on the certificate.
      const regular = photos.filter((p) => !p.large).length;
      return (
        <div style={{ display: "grid", gridTemplateColumns: regular === 1 ? "1fr" : "1fr 1fr", gap: 10, marginTop: 10 }}>
          {photos.map((p, j) => (
            <div key={j} data-pdf-no-break="" data-play-photo={p.large ? "large" : "regular"} style={p.large ? { gridColumn: "1 / -1" } : undefined}>
              <LargePhoto src={p.src} alt={`${alt} ${j + 1}`} radius={6} maxHeight={p.large ? undefined : regular === 1 ? 300 : 230} />
              {p.note && (
                <div style={{ marginTop: 4, fontSize: 12.5, lineHeight: 1.5, color: "#334155", whiteSpace: "pre-wrap", unicodeBidi: "plaintext", textAlign: "center" }}>{p.note}</div>
              )}
            </div>
          ))}
        </div>
      );
    };

    return (
      <div ref={ref} dir="rtl" lang="he" data-pdf-page-numbers=""
        style={{ width: "794px", background: "#ffffff", color: "#0f172a", fontFamily: "Heebo, Assistant, sans-serif" }}>
        {/* The banner, and under it the kind of inspection and the
            certificate's number — together across the top of every sheet,
            so a loose page still says which certificate it belongs to. */}
        <div data-pdf-page-header="">
          <div style={{ width: "100%", height: BANNER_H, overflow: "hidden", display: "flex", alignItems: "center" }}>
            <img src={PLAYGROUND_HEADER_BANNER} alt='מתקן משחקים – ת"י 1498' crossOrigin="anonymous" style={{ width: "100%", display: "block" }} />
          </div>
          <div data-play-certificate="" style={{ position: "relative", padding: "8px 48px 0", display: "flex", justifyContent: "space-between", alignItems: "baseline", fontSize: 14.5, fontWeight: 800, color: accent }}>
            <span>{playKind(report)}</span>
            <ReportNumber color={accent} style={{ top: 11, left: 0, right: 0, textAlign: "center" }} />
            <span>תעודת בדיקה מס' <span dir="ltr">{certNumber}</span></span>
          </div>
          <div style={{ margin: "6px 48px 0", height: 2, background: accent, borderRadius: 1 }} />
        </div>
        <section style={{ padding: "0 48px 28px", display: "flow-root" }}>
          <Heading>פרטי ההזמנה</Heading>
          <div data-pdf-no-break="" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", borderRight: rule, borderLeft: rule, borderBottom: rule }}>
            <Detail span label="שם המזמין" value={report.clientName} />
            <Detail label="מענו" value={report.address} divider />
            <Detail label="תאריך הבדיקה" value={playDate(report.surveyDate).replace(/\//g, ".")} />
            <div style={{ gridColumn: "1 / -1", padding: "5px 12px", borderTop: rule, fontSize: 13.5, lineHeight: 1.6 }}>במסגרת {playKind(report)}</div>
          </div>

          <Heading>מפרט הבדיקה</Heading>
          <Frame>
            <Row>{playSpecification(report).map((l, i) => <div key={i} style={{ unicodeBidi: "plaintext" }}>{l}</div>)}</Row>
          </Frame>

          <Heading>מהות הבדיקה</Heading>
          <Frame>
            <Row band>בדיקה בהתאם לדרישות התקן {PLAY_STANDARD} מהדורה {PLAY_EDITION} – בחלקים המפורטים להלן:</Row>
            {/* Only the parts ticked for this site: a part whose kind of
                facility the branch does not have is not on the certificate
                at all (owner, 14.12.2026). */}
            <div style={{ borderTop: rule, padding: "4px 12px" }}>
              {PLAY_PARTS.filter((p) => chosenParts.includes(p.part)).map((p) => (
                <div key={p.part} data-play-part={p.part} style={{ padding: "1px 0", fontSize: 13, lineHeight: 1.5, fontWeight: 700 }}>
                  חלק {p.part} – "{p.title}".
                </div>
              ))}
              {chosenParts.length === 0 && <div style={{ fontSize: 13 }}>{PLAY_BLANK}</div>}
            </div>
          </Frame>
          <div data-pdf-no-break="" style={{ marginTop: 10, padding: "6px 12px", background: "#eff6ff", borderRight: `4px solid ${accent}`, fontSize: 13, lineHeight: 1.55, fontWeight: 700 }}>
            <div>אין להשתמש בתעודה זו אלא במלואה, על כל דפיה הממוספרים.</div>
            <div>תוצאות הבדיקה מתייחסות רק לפריטים שנבדקו!</div>
          </div>

          {/* Two frames, each kept whole: with no defects both stand on
              the first sheet, as on the certificate; with the two notes
              that defects add, the notes open the second. */}
          <Heading>סיכום</Heading>
          <Frame>
            <Numbered items={text.summary} />
          </Frame>
          <Heading>הערות</Heading>
          <Frame>
            <Numbered items={text.notes} />
          </Frame>

          {/* ── The facilities ── */}
          <Heading>תיאור המתקנים</Heading>
          {facilities.length === 0 && <Frame><Row>{PLAY_BLANK}</Row></Frame>}
          {facilities.map((f) => (
            <div key={f.number} data-play-facility="" style={{ marginBottom: 20 }}>
              <div data-pdf-keep-with-next="" data-pdf-no-break="" style={{ border: rule, background: "#eff6ff", padding: "8px 12px", fontSize: 14, lineHeight: 1.55, color: accent, fontWeight: 800 }}>
                <div>מתקן מס' {f.number}</div>
                {f.text && <div style={{ whiteSpace: "pre-wrap", unicodeBidi: "plaintext" }}>{f.text}</div>}
              </div>
              {f.details && (
                <div style={{ padding: "8px 12px 0", fontSize: 13.5, lineHeight: 1.6 }}>
                  {/* A line that ends with a colon heads the lines under it
                      ("קומה ראשונה:"), as the certificate's floors do. */}
                  {f.details.split("\n").map((line, i) => {
                    const heading = /[:：]\s*$/.test(line);
                    return (
                      <div key={i} style={{ minHeight: "1em", unicodeBidi: "plaintext", ...(heading && { fontWeight: 800, color: accent, marginTop: i ? 8 : 0 }) }}>
                        {heading ? line.replace(/[:：]\s*$/, "") : line}
                      </div>
                    );
                  })}
                </div>
              )}
              <Photos photos={f.photos} alt={`מתקן ${f.number}`} />
            </div>
          ))}

          {/* ── The defects, classified ── */}
          {defects.length > 0 && <Heading>טבלת סיווג הפגמים</Heading>}
          {defects.length === 0 ? (
            // The heading and the one line under it, kept on one sheet.
            <div data-pdf-no-break="">
              <Heading>טבלת סיווג הפגמים</Heading>
              <div data-play-no-defects="" style={{ border: rule, padding: "8px 12px", fontSize: 13.5, textAlign: "center", fontWeight: 700 }}>לא נמצאו פגמים.</div>
            </div>
          ) : (
            <div style={{ borderRight: rule, borderLeft: rule, borderBottom: rule, fontSize: 13 }}>
              <div data-pdf-keep-with-next="" data-pdf-no-break="" style={{ display: "grid", gridTemplateColumns: defectCols, background: "#eff6ff", fontWeight: 800, borderTop: rule }}>
                <div style={{ ...th, borderLeft: rule }}>מס'</div>
                <div style={{ ...th, borderLeft: rule }}>מתקן מס'</div>
                <div style={{ ...th, borderLeft: rule }}>תיאור הפגם</div>
                <div style={{ ...th, borderLeft: rule }}>סעיף בתקן</div>
                <div style={th}>סיווג</div>
              </div>
              {defects.map((d, i) => (
                <div key={i} data-play-defect={d.severity} data-pdf-no-break={d.photos.length > 2 ? undefined : ""} style={{ borderTop: rule }}>
                  <div style={{ display: "grid", gridTemplateColumns: defectCols }}>
                    <div style={{ ...td, borderLeft: rule, textAlign: "center", fontWeight: 700, color: accent }}>{i + 1}</div>
                    <div style={{ ...td, borderLeft: rule, textAlign: "center" }}>{d.facility}</div>
                    <div style={{ ...td, borderLeft: rule }}>{d.text}</div>
                    <div style={{ ...td, borderLeft: rule, textAlign: "center" }}>{d.clause}</div>
                    <div style={{ ...td, textAlign: "center", fontWeight: 800, color: d.severity === "light" ? "#0f172a" : "#b91c1c" }}>
                      {PLAY_SEVERITY_LABELS[d.severity]}
                    </div>
                  </div>
                  {d.photos.length > 0 && (
                    <div style={{ padding: "0 10px 10px", borderTop: "1px solid #cbd5e1" }}><Photos photos={d.photos} alt={`פגם ${i + 1}`} /></div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* The certified inspector's stamp, name and registration, and the
              date, closing the certificate. */}
          <div data-pdf-no-break="" style={{ marginTop: 36, display: "flex", justifyContent: "space-between", alignItems: "flex-end", fontSize: 13 }}>
            <div style={{ color: "#334155", paddingBottom: 4 }}>
              <span style={{ fontWeight: 700 }}>תאריך: </span>{playDate(report.surveyDate).replace(/\//g, ".")}
            </div>
            <div style={{ textAlign: "center", minWidth: 200 }}>
              {stamp
                ? <img src={stamp} alt="חתימה וחותמת" data-pdf-crisp="" crossOrigin="anonymous" style={{ maxHeight: 96, maxWidth: 240, height: "auto", display: "block", margin: "0 auto" }} />
                : <div style={{ height: 56 }} />}
              <div data-play-inspector="" style={{ borderTop: "1px solid #0f172a", marginTop: 4, paddingTop: 4, fontSize: 13, lineHeight: 1.5 }}>
                <div style={{ fontWeight: 700 }}>{PLAY_INSPECTOR_ROLE}</div>
                <div>{inspectorName}</div>
                {fmt.licenseNumber && <div>מ.ר <span dir="ltr">{fmt.licenseNumber}</span></div>}
              </div>
            </div>
          </div>
        </section>

        {/* The company's details at the foot of every sheet — the same
            footer as the element-stability report, opening with room for
            the page number (see lib/pdf-generate). */}
        <div data-pdf-page-footer="" style={{ direction: "rtl", padding: "22px 0 12px", boxSizing: "border-box" }}>
          <div style={{ height: 3, background: "#2f5eb3", borderRadius: 2, marginBottom: 8 }} />
          <div style={{ textAlign: "center", fontSize: 12, color: "#0f172a", lineHeight: 1.9 }}>
            <div style={{ fontWeight: 700 }}>{footer.company}{footer.phone ? `, נייד : ${footer.phone}` : ""}</div>
            <div>
              <span style={{ fontWeight: 700 }}>דוא"ל: </span>
              <span style={{ color: "#1d4ed8", textDecoration: "underline" }}>{footer.email}</span>
              {footer.website ? (
                <>
                  {"   אתר : "}
                  <span style={{ color: "#1d4ed8", textDecoration: "underline" }}>{footer.website}</span>
                </>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ── נספח ב' משטרה ────────────────────────────────────────────────────────
  //
  // The police's annex for a new business licence, laid out as the police's
  // PDF lays it out: their banner on every sheet, the professional's approval
  // (נספח ב') on the first, and the field file (נספח ג') on the second —
  // blank, because the business owner writes it. Section ה' and the stamp
  // come from the author's הגדרות. See lib/police-annex.
  if (report.surveyType === "police_annex_a") {
    const pro = policeProfessional(report, settings, fmt);
    const text = policeText(report);
    const stamp = policeStamp(report, settings);
    const dateText = report.surveyDate ? formatHebrewDate(report.surveyDate) : "";
    const ink = "#0f172a";
    const base: React.CSSProperties = { fontSize: 14, lineHeight: 1.55 };
    /** A blank of the form: what was typed, in bold on the line, or the empty line. */
    const Blank = ({ value, width = 150 }: { value?: string; width?: number }) => (
      <span data-police-entered={value?.trim() ? "value" : undefined} style={{ display: "inline-block", minWidth: width, borderBottom: `1px solid ${ink}`, padding: "0 4px", textAlign: "center", fontWeight: 700, lineHeight: 1.35, unicodeBidi: "plaintext" }}>
        {value?.trim() || "\u00a0"}
      </span>
    );
    const Letter = ({ letter, title }: { letter: string; title: string }) => (
      <div data-pdf-keep-with-next="" style={{ ...base, display: "flex", gap: 14, margin: "12px 0 6px", fontWeight: 700 }}>
        <span>{letter}.</span>
        <span style={{ textDecoration: "underline" }}>{title}</span>
      </div>
    );
    const Line = ({ children }: { children: React.ReactNode }) => (
      <div style={{ ...base, paddingRight: 28, marginBottom: 6, display: "flex", flexWrap: "wrap", alignItems: "baseline", columnGap: 6 }}>{children}</div>
    );
    /** One of the form's options, boxed when it is the one chosen — as the form is marked by hand. */
    const Opt = ({ label, on }: { label: string; on: boolean }) => (
      <span data-police-chosen={on ? "" : undefined} style={on ? { border: "1.5px solid #dc2626", padding: "0 3px", fontWeight: 700 } : undefined}>{label}</span>
    );
    const YesNo = ({ v }: { v?: "yes" | "no" }) => (
      <><Opt label="כן" on={v === "yes"} /> / <Opt label="לא" on={v === "no"} /></>
    );
    const cell: React.CSSProperties = { border: `1px solid ${ink}`, padding: "3px 5px", fontSize: 12.5, fontWeight: 700, verticalAlign: "top", textAlign: "right" };
    const empty: React.CSSProperties = { ...cell, height: 34, fontWeight: 400 };
    const PageTitle = ({ children }: { children: React.ReactNode }) => (
      <div style={{ ...base, fontWeight: 700, textDecoration: "underline", marginBottom: 16 }}>{children}</div>
    );

    return (
      <div ref={ref} dir="rtl" lang="he"
        style={{ width: "794px", background: "#ffffff", color: ink, fontFamily: "Arial, Heebo, Assistant, sans-serif" }}>
        <div data-pdf-page-header="" style={{ padding: "18px 40px 0", background: "#fff" }}>
          <img src={POLICE_ANNEX_HEADER} alt="משטרת ישראל — חטיבת אבטחה ורישוי" crossOrigin="anonymous" style={{ width: "100%", display: "block" }} />
          <div style={{ textAlign: "center", fontSize: 12.5, fontWeight: 700, marginTop: -30, marginBottom: 14 }}>- בלמס -</div>
        </div>

        <section style={{ position: "relative", padding: "4px 64px 20px" }}>
          <ReportNumber color={ink} style={{ top: 8, left: 64 }} />
          {/* ── נספח ב': the professional's approval ── */}
          <PageTitle>נספח ב'</PageTitle>
          <div style={{ ...base, textAlign: "center", fontWeight: 700, textDecoration: "underline", marginBottom: 10 }}>
            אישור בעל מקצוע / מורשה בטיחות - אישור סופי
          </div>

          <Letter letter="א" title="פרטי העסק" />
          <Line>כתובת: <Blank value={report.address} width={190} /> גוש: <Blank value={report.policeGush} width={90} /> חלקה <Blank value={report.policeHelka} width={90} /></Line>
          <Line>טלפון בעסק: <Blank value={report.policeBusinessPhone} /></Line>

          <Letter letter="ב" title="פרטי בעל העסק / מנהל העסק" />
          <Line>שם בעל העסק: <Blank value={report.clientName} width={170} /> מספר ת.זהות <Blank value={report.policeOwnerId} width={130} /></Line>
          <Line>כתובת פרטית: <Blank value={report.policeOwnerAddress} width={170} /> טלפון בבית: <Blank value={report.policeOwnerHomePhone} width={130} /></Line>
          <Line>טלפון סלולארי: <Blank value={report.policeOwnerMobile} /></Line>

          <Letter letter="ג" title="אישור תוכנית" />
          <div style={{ ...base, textAlign: "justify" }}>
            {text.plans.before}<span style={{ fontWeight: 700, textDecoration: "underline" }}>{text.plans.plan}</span>{text.plans.after}
          </div>

          <Letter letter="ד" title="אישור ביצוע" />
          <div style={{ ...base, paddingRight: 28, marginBottom: 4 }}>1. {text.execution1}</div>
          <div style={{ ...base, paddingRight: 28 }}>
            2. {text.execution2.before}<Blank value={report.policeCapacity} width={90} />{text.execution2.after}
          </div>

          <div style={{ ...base, fontWeight: 700, textDecoration: "underline", margin: "12px 0 4px" }}>{text.notRisk}</div>

          <div data-pdf-no-break="">
            <Letter letter="ה" title="פרטי מהנדס / אדריכל / הנדסאי / ממונה בטיחות בעבודה" />
            <Line>שם ושם משפחה <Blank value={pro.name} width={170} /> מספר ת.זהות <Blank value={pro.idNumber} width={120} /></Line>
            <Line>כתובת <Blank value={pro.address} width={190} /> טלפון <Blank value={pro.phone} width={130} /></Line>
            <Line>טלפון סלולארי <Blank value={pro.mobile} /></Line>
            <Line>
              <span>מקצוע:</span>
              {POLICE_PROFESSIONS.map((p, i) => (
                <React.Fragment key={p}>{i > 0 && <span>/</span>}<Opt label={p} on={pro.profession === p} /></React.Fragment>
              ))}
            </Line>
            <Line>הכשרה רלבנטית: <Blank value={pro.training} width={260} /></Line>
            <Line>רשום בפנקס: המהנדסים והאדריכלים - <YesNo v={pro.engineers} /> (סמן הנכון)</Line>
            <Line><span style={{ display: "inline-block", width: 76 }} />הנדסאים - <YesNo v={pro.technicians} /> (סמן הנכון)</Line>
            <Line>מס' רישום / רשוי <Blank value={pro.registration} width={130} /></Line>
          </div>

          <div data-pdf-no-break="">
            <Letter letter="ו" title="תוקף האישור" />
            <Line>תוקף האישור: <Blank value={policeValidityText(report)} width={220} /></Line>

            {/* ז': the date, the hour, the signature and the stamp. */}
            <div style={{ display: "flex", gap: 14, alignItems: "flex-end", marginTop: 8 }}>
              <span style={{ ...base, fontWeight: 700, paddingBottom: 26 }}>ז.</span>
              <div style={{ flex: 1, display: "grid", gridTemplateColumns: "1fr 1fr 2fr", columnGap: 18, alignItems: "end" }}>
                {[
                  { label: "תאריך הבדיקה", value: dateText },
                  { label: "שעת הבדיקה", value: report.policeInspectionTime?.trim() },
                ].map((c) => (
                  <div key={c.label} style={{ textAlign: "center" }}>
                    <div data-police-entered={c.value ? "value" : undefined} style={{ ...base, fontWeight: 700, minHeight: 22 }}>{c.value || "\u00a0"}</div>
                    <div style={{ borderTop: `1px solid ${ink}`, paddingTop: 4, ...base }}>{c.label}</div>
                  </div>
                ))}
                <div style={{ textAlign: "center" }}>
                  {stamp
                    ? <img src={stamp} alt="חתימה וחותמת" data-pdf-crisp="" crossOrigin="anonymous" style={{ maxHeight: 92, maxWidth: 250, height: "auto", display: "block", margin: "0 auto" }} />
                    : <div style={{ height: 22 }} />}
                  <div style={{ borderTop: `1px solid ${ink}`, paddingTop: 4, display: "flex", justifyContent: "space-around", ...base }}>
                    <span>חתימה</span><span>חותמת</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* ── נספח ג': the field file, the business owner's to fill ── */}
          {policeIncludesFieldFile(report) && (
            <>
              <div data-pdf-page-break="" />
              <div data-police-field-file="">
                <PageTitle>נספח ג'</PageTitle>
                <div style={{ ...base, textAlign: "center", fontWeight: 700, textDecoration: "underline", margin: "18px 0 26px" }}>
                  תיק שטח - נתונים כלליים של העסק ( יירשם ע"י בעל/מנהל העסק)
                </div>
                <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed" }}>
                  <colgroup>
                    <col style={{ width: "17%" }} /><col style={{ width: "11%" }} /><col style={{ width: "16%" }} />
                    <col style={{ width: "16%" }} /><col style={{ width: "12%" }} /><col style={{ width: "11%" }} /><col style={{ width: "17%" }} />
                  </colgroup>
                  <tbody>
                    <tr><td colSpan={7} style={{ ...cell, textAlign: "center", height: 30 }}>נתונים כלליים של העסק</td></tr>
                    <tr>{POLICE_FIELD_PEOPLE_COLUMNS.map((c) => <td key={c} style={cell}>{c}</td>)}</tr>
                    {POLICE_FIELD_OWNERS.map((r) => (
                      <tr key={r}><td style={{ ...cell, height: 34 }}>{r}</td>{Array.from({ length: 6 }, (_, i) => <td key={i} style={empty} />)}</tr>
                    ))}
                    {POLICE_FIELD_GENERAL.map((r) => (
                      <tr key={r}><td style={{ ...cell, height: 34 }}>{r}</td><td colSpan={6} style={empty} /></tr>
                    ))}
                    <tr><td colSpan={7} style={{ ...cell, textAlign: "center", height: 30 }}>בעלי תפקידים /אבטחה</td></tr>
                    <tr>{POLICE_FIELD_PEOPLE_COLUMNS.map((c, i) => <td key={c} style={cell}>{i === 0 ? "" : c}</td>)}</tr>
                    {POLICE_FIELD_SECURITY_PEOPLE.map((r) => (
                      <tr key={r}><td style={{ ...cell, height: 34 }}>{r}</td>{Array.from({ length: 6 }, (_, i) => <td key={i} style={empty} />)}</tr>
                    ))}
                    <tr><td colSpan={7} style={{ ...cell, textAlign: "center" }}>אבטחה מיגון וטכנולוגיה</td></tr>
                    <tr>
                      {POLICE_FIELD_PROTECTION_COLUMNS.map((c, i) => <td key={c} colSpan={i === 4 ? 3 : 1} style={cell}>{c}</td>)}
                    </tr>
                    {POLICE_FIELD_PROTECTIONS.map((r) => (
                      <tr key={r}>
                        <td style={{ ...cell, height: 34 }}>{r}</td>
                        <td style={empty} /><td style={empty} /><td style={empty} /><td colSpan={3} style={empty} />
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>

        <div data-pdf-page-footer="" style={{ padding: "8px 64px 14px", boxSizing: "border-box" }}>
          <div style={{ height: 3, background: "#7f1d1d", marginBottom: 6 }} />
          <div style={{ fontSize: 13, fontFamily: "Times New Roman, serif" }}>פריט 7.7 א'</div>
        </div>
      </div>
    );
  }

  // ── קונסטרוקציה- חוות רונית ───────────────────────────────────────────────
  //
  // The venue's form in the house style of the stability report: its banner
  // and its footer, the consultant's approval on the first page, and the
  // element stability report — with the consultant's closing clauses and
  // the stamp — from the second. The words are the form's; see
  // lib/ronit-farm.
  if (report.surveyType === "construction_ronit_farm") {
    const accent = "#1e3a8a";
    const footer = ELEMENT_STABILITY_FOOTER;
    const text = ronitText(report, {
      visitDate: report.surveyDate ? formatHebrewDate(report.surveyDate) : undefined,
      policeDate: report.ronitPoliceTermsDate ? formatHebrewDate(report.ronitPoliceTermsDate) : undefined,
    }, { mark: true });
    const validity = ronitValidity(report);
    const consultant = ronitConsultant(fmt);
    const elements = ronitElementRows(report);
    // Whoever wrote the report: the name their הגדרות gave it.
    const inspectorName = report.elementInspectorName || sigName;
    const stamp = report.signatureDataUrl || settingsSignature;
    const dateText = report.surveyDate ? formatHebrewDate(report.surveyDate) : "";

    const Heading = ({ children, first }: { children: React.ReactNode; first?: boolean }) => (
      <h1 style={{ fontSize: 19, fontWeight: 800, color: accent, textAlign: "center", textDecoration: "underline", margin: first ? "0 0 9px" : "0 0 8px" }}>
        {children}
      </h1>
    );
    const SubHeading = ({ children }: { children: React.ReactNode }) => (
      <h3 data-pdf-keep-with-next="" style={{ fontSize: 14.5, fontWeight: 800, color: accent, textDecoration: "underline", margin: "10px 0 4px" }}>
        {children}
      </h3>
    );
    // Whatever was typed into the report prints in bold, so that it stands
    // out from the form's fixed wording; a date is underlined as well
    // (owner, 14.12.2026).
    const enteredStyle: React.CSSProperties = { fontWeight: 800 };
    const dateStyle: React.CSSProperties = { fontWeight: 800, textDecoration: "underline", textUnderlineOffset: 2 };
    const Rich = ({ text: t }: { text: string }) => (
      <>
        {ronitSegments(t).map((s, i) => s.entered
          ? <span key={i} data-ronit-entered={s.date ? "date" : "value"} style={s.date ? dateStyle : enteredStyle}>{s.text}</span>
          : <React.Fragment key={i}>{s.text}</React.Fragment>)}
      </>
    );
    const Line = ({ label, value, date }: { label: string; value?: string; date?: boolean }) => (
      <div style={{ display: "flex", alignItems: "baseline", gap: 6, marginBottom: 2, fontSize: 13.5, lineHeight: 1.5 }}>
        <span style={{ fontWeight: 700, flexShrink: 0 }}>{label}:</span>
        {value?.trim()
          ? <span data-ronit-entered={date ? "date" : "value"} style={{ ...(date ? dateStyle : enteredStyle), unicodeBidi: "plaintext" }}>{value.trim()}</span>
          : <span>{RONIT_BLANK}</span>}
      </div>
    );
    const Clauses = ({ items, from = 1 }: { items: string[]; from?: number }) => (
      <div>
        {items.map((t, i) => (
          <div key={i} data-pdf-no-break="" style={{ display: "flex", alignItems: "flex-start", gap: 8, marginBottom: 2, fontSize: 13, lineHeight: 1.5 }}>
            <span style={{ flexShrink: 0, fontWeight: 700, minWidth: 20, color: accent }}>{from + i}.</span>
            <span style={{ flex: 1, whiteSpace: "pre-wrap", unicodeBidi: "plaintext" }}><Rich text={t} /></span>
          </div>
        ))}
      </div>
    );
    // An enlarged photograph is as wide as the page allows, up to a height
    // that lets two of them, each with its note, share a sheet: at the full
    // 600px every enlarged photograph took a sheet to itself and left a
    // third of it empty.
    const RONIT_LARGE_H = 370;
    /** How many of the closing clauses stay on the stamp's page. */
    const SIGNED = 3;
    const Tick = ({ checked }: { checked: boolean }) => (
      <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 14, height: 14, marginTop: 3, border: "1.5px solid #0f172a", borderRadius: 2, boxSizing: "border-box", flexShrink: 0 }}>
        {checked && (
          <svg width="10" height="8" viewBox="0 0 11 9" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M1 4.5L4 7.5L10 1" stroke="#0f172a" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </span>
    );
    // One of several printed options, the chosen one marked as the form
    // marks it: in bold, and underlined so it survives a photocopy.
    const Options = ({ options, chosen }: { options: readonly string[]; chosen: string }) => (
      <>
        {options.map((o, i) => (
          <React.Fragment key={o}>
            {i > 0 && " / "}
            <span style={o === chosen ? { fontWeight: 800, textDecoration: "underline" } : undefined}>{o}</span>
          </React.Fragment>
        ))}
      </>
    );

    return (
      <div ref={ref} dir="rtl" lang="he"
        style={{ width: "794px", background: "#ffffff", color: "#0f172a", fontFamily: "Heebo, Assistant, sans-serif" }}>
        <HeaderBanner src={ELEMENT_STABILITY_HEADER_BANNER_APPROVAL} alt="אישור יציבות קונסטרוקציה" />
        <section style={{ padding: "10px 56px 28px", background: "#fff" }}>
          {/* ── Page 1: the consultant's approval ── */}
          <Heading first>{RONIT_TITLE}</Heading>
          <div style={{ position: "relative" }}><ReportNumber color={accent} style={{ top: 2, left: 0 }} /></div>
          <Line label="שם בעל העסק" value={RONIT_VENUE} />
          <Line label="כתובת האירוע" value={RONIT_VENUE} />

          <SubHeading>אישור תוכניות</SubHeading>
          <Clauses items={text.plans} />

          <SubHeading>אישור ביצוע</SubHeading>
          <Clauses items={text.execution} />
          {/* One under the other, 1 to 12 in order — not six beside six
              (owner, 14.12.2026). */}
          <div style={{ paddingRight: 28, marginTop: 2 }}>
            {text.topics.map((t, i) => (
              <div key={i} data-pdf-no-break="" data-ronit-topic={t.checked ? "on" : "off"} style={{ display: "flex", alignItems: "flex-start", gap: 7, fontSize: 13, lineHeight: 1.45 }}>
                <Tick checked={t.checked} />
                <span style={{ flexShrink: 0, minWidth: 22, fontWeight: 700 }}>{i + 1}.</span>
                <span style={{ flex: 1, unicodeBidi: "plaintext" }}><Rich text={t.text} /></span>
              </div>
            ))}
          </div>

          <div data-pdf-no-break="">
            <SubHeading>פרטי יועץ בטיחות</SubHeading>
            <Line label="שם ומשפחה" value={inspectorName} />
            <Line label="מספר תעודת זהות" value={report.ronitConsultantId} />
            <Line label="סלולארי" value={report.ronitConsultantPhone} />
            <div style={{ fontSize: 13.5, lineHeight: 1.5, marginBottom: 3 }}>
              <span style={{ fontWeight: 700 }}>מקצוע: </span>
              <Options options={RONIT_PROFESSIONS} chosen={consultant.profession} />
              {" / "}
              <span style={consultant.otherProfession !== undefined ? { fontWeight: 800, textDecoration: "underline" } : undefined}>אחר</span>
              {consultant.otherProfession !== undefined && (consultant.otherProfession
                ? <> <span style={enteredStyle}>{consultant.otherProfession}</span></>
                : ` ${RONIT_BLANK}`)}
            </div>
            <div style={{ fontSize: 13.5, lineHeight: 1.5, marginBottom: 3 }}>
              <span style={{ fontWeight: 700 }}>הכשרה רלוונטית: </span>יועץ בטיחות.{" "}
              <span style={{ fontWeight: 700 }}>רשום בפנקס: </span>
              <Options options={RONIT_REGISTRIES} chosen={consultant.registry} />
              {" : "}
              <Options options={["כן", "לא"]} chosen={consultant.registered ? "כן" : "לא"} />
            </div>
            <Line label="תוקף האישור" value={validity.approval} date />
          </div>

          {/* ── Page 2 onward: the element stability report ──
              It opens a sheet of its own as long as the approval is the one
              sheet it is meant to be. Should what was typed into the approval
              make it run over, the report follows on the sheet the approval
              ends on, rather than leaving a few lines alone on one. */}
          <div data-pdf-page-break="soft" />
          <Heading>{RONIT_STABILITY_TITLE}</Heading>
          <Line label="שם המזמין" value={report.clientName} />
          <Line label="שם הבודק" value={inspectorName} />
          <Line label="מיקום" value={report.address} />
          <Line label="תאריך הבדיקה" value={dateText} date />

          <div data-pdf-keep-with-next="" style={{ fontSize: 13.5, margin: "6px 0 4px" }}>
            נבדקה יציבותם של המבנים ההנדסיים והתוספות ע"פ הפירוט הבא:
          </div>
          {elements.length === 0 && <Clauses items={[RONIT_BLANK + RONIT_BLANK]} />}
          {/* An element, what was written about it, and its photographs two
              to a row, each with its note. A photograph is kept whole on a
              page with its note; the name stays with what follows it. */}
          {elements.map((el, i) => {
            const rows = ronitPhotoRows(el.photos);
            const alone = el.photos.filter((p) => !p.large).length === 1;
            const alt = (n: number) => `${el.text || "אלמנט"} ${n + 1}`;
            const Note = ({ note, column }: { note: string; column?: number }) => (
              <div data-ronit-entered="value" style={{ gridColumn: column, gridRow: column ? 2 : undefined, marginTop: 4, fontSize: 12.5, lineHeight: 1.5, fontWeight: 600, whiteSpace: "pre-wrap", unicodeBidi: "plaintext", textAlign: "center" }}>
                {note}
              </div>
            );
            return (
            <div key={i} data-ronit-element="" style={{ marginBottom: el.details || el.photos.length ? 9 : 2 }}>
              {/* The name stays with what follows it — the description, or
                  the first photographs. The description is not one box: a
                  long one runs over a page between two of its lines. An
                  element without a name opens with its description. */}
              <div data-pdf-no-break={el.text ? "" : undefined} data-pdf-keep-with-next={el.text && (el.details || el.photos.length) ? "" : undefined} style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 13, lineHeight: 1.5 }}>
                <span style={{ flexShrink: 0, fontWeight: 700, minWidth: 20, color: accent }}>{i + 1}.</span>
                {el.text
                  ? <div data-ronit-entered="value" data-ronit-name="" style={{ flex: 1, ...enteredStyle, unicodeBidi: "plaintext" }}>{el.text}</div>
                  : <div data-ronit-entered="value" data-ronit-details="" style={{ flex: 1, whiteSpace: "pre-wrap", unicodeBidi: "plaintext", fontWeight: 600 }}>{el.details}</div>}
              </div>
              {el.text && el.details && (
                <div data-ronit-entered="value" data-ronit-details="" style={{ paddingRight: 28, fontSize: 13, lineHeight: 1.5, whiteSpace: "pre-wrap", unicodeBidi: "plaintext", fontWeight: 600 }}>{el.details}</div>
              )}
              {/* The photographs: an enlarged one on a row of its own, the
                  others two to a row — see ronitPhotoRows. A row is kept
                  whole on a page with its notes; in a pair the pictures stand
                  on one line, so each note sits right under its picture and
                  the two notes start level.
                  The space around a row is the row's own padding, not a
                  margin: a page is cut at the edge of a row, rounded to a
                  pixel, and with a picture right at that edge its border
                  showed as a faint line at the foot of the page before, or
                  lost part of itself at the foot of its own. */}
              {rows.map((row, r) => (
                <div key={r} data-pdf-no-break="" data-ronit-photo-row={row.kind} style={{ paddingTop: r ? 8 : 5, paddingBottom: 2, paddingRight: 28 }}>
                  {row.kind === "pair" ? (
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", columnGap: 10 }}>
                      {row.photos.map((p, c) => (
                        <div key={c} data-ronit-photo="regular" style={{ gridColumn: c + 1, gridRow: 1, alignSelf: "end" }}>
                          <LargePhoto src={p.src} alt={alt(p.index)} radius={6} maxHeight={230} />
                        </div>
                      ))}
                      {row.photos.map((p, c) => p.note && <Note key={c} note={p.note} column={c + 1} />)}
                    </div>
                  ) : (
                    // One picture on the row, centred: enlarged, the only
                    // regular one of the element, or the odd one left over —
                    // which stays the size of the pairs above it.
                    <div data-ronit-photo={row.kind === "large" ? "large" : "regular"} style={row.kind === "single" && !alone ? { width: "calc(50% - 5px)", margin: "0 auto" } : undefined}>
                      <LargePhoto src={row.photos[0].src} alt={alt(row.photos[0].index)} radius={6} maxHeight={row.kind === "large" ? RONIT_LARGE_H : alone ? 300 : 230} />
                      {row.photos[0].note && <Note note={row.photos[0].note} />}
                    </div>
                  )}
                </div>
              ))}
            </div>
            );
          })}

          {/* Four short lines: kept on one page with their heading, rather
              than one at the foot of a page and three on the next. */}
          <div data-pdf-no-break="" data-ronit-checked="">
            <SubHeading>נבדקו:</SubHeading>
            <Clauses items={text.checked} />
          </div>

          <SubHeading>הערות:</SubHeading>
          <Clauses items={text.notes} />

          {/* The consultant's closing clauses and the stamp that signs them
              read best on one sheet, and are kept on one when that leaves
              little room behind. When it would leave a page mostly empty —
              which read as the clauses being missing (14.12.2026) — they
              follow the notes instead and run over; the stamp then keeps the
              last three clauses with it, so it never stands alone on a sheet. */}
          <div data-pdf-no-break="soft" data-ronit-closing="">
          <SubHeading>{RONIT_TITLE}</SubHeading>
          <Clauses items={text.closing.slice(0, -SIGNED)} />
          <div data-pdf-no-break="" data-ronit-signed="">
          <Clauses items={text.closing.slice(-SIGNED)} from={text.closing.length - SIGNED + 1} />

          {/* The stamp of whoever wrote the report, and the date, closing it. */}
          <div style={{ marginTop: 6, display: "flex", justifyContent: "space-between", alignItems: "flex-end", fontSize: 13 }}>
            <div style={{ paddingBottom: 4 }}>
              <span style={{ fontWeight: 700 }}>תאריך: </span><span style={dateStyle}>{dateText}</span>
            </div>
            <div style={{ textAlign: "center", minWidth: 200 }}>
              {stamp
                ? <img src={stamp} alt="חתימה וחותמת" data-pdf-crisp="" crossOrigin="anonymous" style={{ maxHeight: 80, maxWidth: 240, height: "auto", display: "block", margin: "0 auto" }} />
                : <div style={{ height: 56 }} />}
              <div style={{ borderTop: "1px solid #0f172a", marginTop: 4, paddingTop: 4, fontSize: 12, color: "#64748b" }}>
                חתימה וחותמת{inspectorName ? ` — ${inspectorName}` : ""}
              </div>
            </div>
          </div>
          </div>
          </div>
        </section>

        {/* The company's details at the foot of the last page — the same
            footer as the element-stability report. */}
        <div data-pdf-page-footer="" style={{ direction: "rtl", padding: "14px 0 12px", boxSizing: "border-box" }}>
          <div style={{ height: 3, background: "#2f5eb3", borderRadius: 2, marginBottom: 8 }} />
          <div style={{ textAlign: "center", fontSize: 12, color: "#0f172a", lineHeight: 1.9 }}>
            <div style={{ fontWeight: 700 }}>{footer.company}{footer.phone ? `, נייד : ${footer.phone}` : ""}</div>
            <div>
              <span style={{ fontWeight: 700 }}>דוא"ל: </span>
              <span style={{ color: "#1d4ed8", textDecoration: "underline" }}>{footer.email}</span>
              {footer.website ? (
                <>
                  {"   אתר : "}
                  <span style={{ color: "#1d4ed8", textDecoration: "underline" }}>{footer.website}</span>
                </>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ── סקר נגישות תחנות אוטובוס ─────────────────────────────────────────────
  //
  // The office's Word template of this survey, in the house style of the
  // other surveys: the company banner, the regulations, the stop's details
  // and the inspector's, the cross-section of a stop, and on a page of its
  // own the template's table "חוות הדעת של מורשה הנגישות" — סעיף, הדרישה מהחוק
  // (subject, what is checked, what is required), ממצא/תמונה and פתרון מוצע —
  // closed by the stamp and the date. Its words are the template's; see
  // lib/bus-stop.
  if (report.surveyType === "bus_stop_accessibility") {
    const accent = "#1e3a8a";
    const rule = `1px solid ${accent}`;
    const footer = ELEMENT_STABILITY_FOOTER;
    const stamp = report.signatureDataUrl || settingsSignature;
    const expertName = report.busStopExpertName || sigName;
    // סעיף | נושא | בדיקה | דרישה | ממצא/תמונה | פתרון מוצע — 698px between
    // the page margins. The finding gets the most room: it holds the photos.
    // סעיף is wide enough for "13." on one line, and its heading. פתרון
    // מוצע was 144px and stood mostly empty, while the photos beside it had
    // 220px; at 84px it still holds its heading on one line and a few words
    // to a line, and the photos have 280px.
    const cols = "42px 72px 96px 124px 1fr 84px";
    // The list of stops on the first page: תחנה | מס׳ | סוג | כתובת.
    const stopCols = "56px 110px 130px 1fr";
    // The element-stability report's two colours, and a grey for the third.
    const statusStyle: Record<keyof typeof BUS_STOP_STATUS, string> = {
      compliant: accent,
      non_compliant: "#b91c1c",
      not_applicable: "#475569",
    };
    const dateText = report.surveyDate ? formatHebrewDate(report.surveyDate) : "";

    // One cell of the two details tables. The table draws the outer frame;
    // a cell draws only the rule above it and, when it is the right-hand
    // one of a pair, the rule between the pair — so no line is drawn twice.
    const Cell = ({ label, value, span, divider }: { label: string; value?: string; span?: boolean; divider?: boolean }) => (
      <div style={{
        gridColumn: span ? "1 / -1" : undefined,
        padding: "8px 12px",
        borderTop: rule,
        borderLeft: divider ? rule : undefined,
        fontSize: 13.5,
        lineHeight: 1.6,
      }}>
        <span style={{ fontWeight: 700 }}>{label}: </span>
        <span style={{ unicodeBidi: "plaintext" }}>{value || ""}</span>
      </div>
    );
    const Pair = ({ a, b }: { a: [string, string | undefined]; b: [string, string | undefined] }) => (
      <>
        <Cell label={a[0]} value={a[1]} divider />
        <Cell label={b[0]} value={b[1]} />
      </>
    );
    const DetailsTable = ({ children }: { children: React.ReactNode }) => (
      // No top border of its own: the first row's rule is the top of the frame.
      <div data-pdf-no-break="" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", borderRight: rule, borderLeft: rule, borderBottom: rule, direction: "rtl" }}>
        {children}
      </div>
    );
    const Heading = ({ children }: { children: React.ReactNode }) => (
      <h2 data-pdf-no-break="" style={{ fontSize: 18, fontWeight: 800, color: accent, margin: "26px 0 10px", textAlign: "center" }}>{children}</h2>
    );
    const th: React.CSSProperties = { padding: "8px 4px", textAlign: "center" };
    const td: React.CSSProperties = { padding: "8px 6px", lineHeight: 1.55, whiteSpace: "pre-wrap", unicodeBidi: "plaintext", overflowWrap: "anywhere" };

    // "חוות הדעת של מורשה הנגישות" for one stop's rows, numbered from 1.
    const OpinionTable = ({ items }: { items: BusStopView["items"] }) => (
        <div style={{ borderRight: rule, borderLeft: rule, borderBottom: rule, direction: "rtl", fontSize: 12 }}>
          <div data-pdf-keep-with-next="" data-pdf-no-break="" style={{ display: "grid", gridTemplateColumns: cols, background: "#eff6ff", fontWeight: 800, fontSize: 13, borderTop: rule }}>
            <div style={{ ...th, borderLeft: rule, whiteSpace: "nowrap" }}>סעיף</div>
            <div style={{ ...th, gridColumn: "2 / 5", borderLeft: rule }}>הדרישה מהחוק</div>
            <div style={{ ...th, borderLeft: rule }}>ממצא/תמונה</div>
            <div style={th}>פתרון מוצע</div>
          </div>
          {items.map((item, i) => {
            const { regular, enlarged } = splitLarge(item);
            const photos = regular.map((p) => p.src);
            const notes = regular.map((p) => p.note);
            const status = item.status in BUS_STOP_STATUS ? (item.status as keyof typeof BUS_STOP_STATUS) : undefined;
            const st = status && statusStyle[status];
            // A row is kept on one page — unless it holds two photos or
            // more. Stacked one under another, those can run taller than a
            // page, and a row that will not split then overflows its page
            // instead. So such a row may break between two photos, and only
            // there: each photo with its note, and the text of every cell,
            // is kept whole.
            const splittable = photos.length + enlarged.length >= 2;
            const keep = (content: React.ReactNode) =>
              splittable ? <div data-pdf-no-break="">{content}</div> : content;
            return (
              <div key={item.id} data-pdf-no-break={splittable ? undefined : ""} style={{ display: "grid", gridTemplateColumns: cols, borderTop: rule }}>
                <div style={{ ...td, borderLeft: rule, textAlign: "center", fontWeight: 700, color: accent, whiteSpace: "nowrap", gridRow: enlarged.length ? "span 2" : undefined }}>{keep(`${i + 1}.`)}</div>
                <div style={{ ...td, borderLeft: rule, fontWeight: 700 }}>{keep(item.title)}</div>
                {/* A row the inspector added has no check of its own, so its
                    requirement takes both columns rather than leaving one
                    standing empty beside a squeezed one. */}
                {isBusStopTemplateRow(item) && (
                  <div style={{ ...td, borderLeft: rule, color: "#334155" }}>{keep(item.checkMethod)}</div>
                )}
                <div style={{ ...td, borderLeft: rule, gridColumn: isBusStopTemplateRow(item) ? undefined : "3 / 5" }}>{keep(item.notes)}</div>
                <div style={{ ...td, borderLeft: rule }}>
                  {keep(<>
                    {/* The verdict in words, bold and in its colour — as the
                        element-stability report prints תקין / לא תקין. */}
                    {st && (
                      <div style={{ marginBottom: item.fieldNotes || photos.length ? 4 : 0, fontWeight: 800, fontSize: 13, color: st }}>
                        {BUS_STOP_STATUS[status!]}
                      </div>
                    )}
                    {item.fieldNotes && (
                      <div style={{ marginBottom: photos.length ? 8 : 0 }}>{item.fieldNotes}</div>
                    )}
                  </>)}
                  {photos.length > 0 && (
                    // One under another, each as wide as the column — never
                    // two side by side, which held each to half of it — and
                    // under each photo the note written for it, so a photo
                    // and what is said about it are read together. The width
                    // of the cell is the bound, so a photo never reaches past
                    // the table's rules; the height follows the photo's own
                    // shape, capped so one very tall photo cannot stretch its
                    // row down the page.
                    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                      {photos.map((p, j) => (
                        <div key={j} data-pdf-no-break={splittable ? "" : undefined} style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
                          <img src={p} alt={`${item.title || "סעיף"} ${j + 1}`} crossOrigin="anonymous"
                            style={{ maxWidth: "100%", maxHeight: 300, width: "auto", height: "auto", display: "block", borderRadius: 4, border: "1px solid #e2e8f0", boxSizing: "border-box" }} />
                          {notes[j]?.trim() && (
                            <div style={{ alignSelf: "stretch", marginTop: 4, fontSize: 11.5, lineHeight: 1.5, color: "#334155", whiteSpace: "pre-wrap", unicodeBidi: "plaintext", overflowWrap: "anywhere" }}>
                              {notes[j].trim()}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <div style={{ ...td, color: "#1e40af" }}>{keep(item.suggestedCorrection)}</div>
                <EnlargedBand photos={enlarged} alt={item.title || "סעיף"} border={rule} fontSize={11.5} />
              </div>
            );
          })}
        </div>
    );

    const stops = busStops(report);
    const many = stops.length > 1;

    return (
      <div ref={ref} dir="rtl" lang="he"
        style={{ width: "794px", background: "#ffffff", color: "#0f172a", fontFamily: "Heebo, Assistant, sans-serif" }}>
        <HeaderBanner src={BUS_STOP_HEADER_BANNER} alt="סקר נגישות תחנות אוטובוס" />

        <section style={{ position: "relative", padding: "20px 48px 28px" }}>
          <ReportNumber style={{ top: 8, left: 48 }} />
          {/* The regulations, as the template sets them under its title. */}
          <div style={{ textAlign: "center", fontSize: 15, fontWeight: 700, color: "#0f172a", lineHeight: 1.6, whiteSpace: "pre-line" }}>
            {busStopRegulation(fmt)}
          </div>

          {many ? (
            <>
              {/* Several stops: what the tour shares, then every stop in
                  one list, so the first page says what the report covers. */}
              <Heading>פרטי הסקר</Heading>
              <DetailsTable>
                <Pair a={["שם המלווים", report.busStopEscorts]} b={["תאריך הסקר", dateText]} />
                {report.clientName?.trim() && <Cell span label="המזמין" value={report.clientName} />}
              </DetailsTable>

              <Heading>התחנות שנבדקו</Heading>
              <div style={{ borderRight: rule, borderLeft: rule, borderBottom: rule, direction: "rtl", fontSize: 13 }}>
                <div data-pdf-keep-with-next="" data-pdf-no-break="" style={{ display: "grid", gridTemplateColumns: stopCols, background: "#eff6ff", fontWeight: 800, borderTop: rule }}>
                  <div style={{ ...th, borderLeft: rule }}>תחנה</div>
                  <div style={{ ...th, borderLeft: rule }}>מס׳ התחנה</div>
                  <div style={{ ...th, borderLeft: rule }}>סוג התחנה</div>
                  <div style={th}>כתובת התחנה</div>
                </div>
                {stops.map((stop, si) => (
                  <div key={stop.id ?? "first"} data-pdf-no-break="" style={{ display: "grid", gridTemplateColumns: stopCols, borderTop: rule }}>
                    <div style={{ ...td, borderLeft: rule, textAlign: "center", fontWeight: 700, color: accent }}>{si + 1}</div>
                    <div style={{ ...td, borderLeft: rule, textAlign: "center" }}>{stop.number}</div>
                    <div style={{ ...td, borderLeft: rule, textAlign: "center" }}>{busStopViewTypeLabel(stop)}</div>
                    <div style={td}>{stop.address}</div>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <>
              <Heading>פרטי התחנה</Heading>
              <DetailsTable>
                <Pair a={["מס׳ התחנה", report.busStopNumber]} b={["סוג התחנה", busStopTypeLabel(report)]} />
                <Cell span label="כתובת התחנה" value={report.address} />
                <Pair a={["שם המלווים", report.busStopEscorts]} b={["תאריך הסקר", dateText]} />
                {report.clientName?.trim() && <Cell span label="המזמין" value={report.clientName} />}
              </DetailsTable>
            </>
          )}

          <Heading>פרטי מורשה נגישות</Heading>
          <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 6 }}>1. פרטי מורשה הנגישות-מתו״ס</div>
          <DetailsTable>
            {/* The company's own template: no identity number, registration
                number or register name — the stamp carries them. */}
            <Cell span label="שם המורשה" value={expertName} />
            <Cell span label="כתובת" value={report.busStopExpertAddress} />
            <Pair a={["מספר טלפון", report.busStopExpertPhone]} b={["כתובת דואר אלקטרוני", report.busStopExpertEmail]} />
          </DetailsTable>

          {/* What a stop is measured against — the template's own drawing. */}
          <div data-pdf-no-break="" style={{ marginTop: 32, display: "flex", justifyContent: "center" }}>
            <img src={BUS_STOP_DIAGRAM} alt="חתך תחנת אוטובוס" style={{ width: 460, height: "auto", display: "block" }} />
          </div>

          {/* The opinion starts a page of its own, as in the template — and
              with several stops, each stop's does: its details over its
              table, so a page handed on about one stop says which stop. */}
          {many ? stops.map((stop, si) => (
            <React.Fragment key={stop.id ?? "first"}>
              <div data-pdf-page-break="" />
              <Heading>חוות הדעת של מורשה הנגישות — תחנה {si + 1}</Heading>
              <DetailsTable>
                <Pair a={["מס׳ התחנה", stop.number]} b={["סוג התחנה", busStopViewTypeLabel(stop)]} />
                <Cell span label="כתובת התחנה" value={stop.address} />
              </DetailsTable>
              <div style={{ height: 14 }} />
              <OpinionTable items={stop.items} />
            </React.Fragment>
          )) : (
            <>
              <div data-pdf-page-break="" />
              <Heading>חוות הדעת של מורשה הנגישות</Heading>
              <OpinionTable items={report.items} />
            </>
          )}

          {report.generalNotes?.trim() && (
            <div data-pdf-no-break="" style={{ marginTop: 20 }}>
              <h3 style={{ fontSize: 15, fontWeight: 800, color: accent, margin: "0 0 6px" }}>הערות:</h3>
              <div style={{ fontSize: 13.5, lineHeight: 1.8, whiteSpace: "pre-wrap", unicodeBidi: "plaintext" }}>{report.generalNotes}</div>
            </div>
          )}

          {/* Stamp and date, as the template closes. */}
          <div data-pdf-no-break="" style={{ marginTop: 36, display: "flex", justifyContent: "space-between", alignItems: "flex-end", direction: "rtl", fontSize: 13.5 }}>
            <div style={{ textAlign: "center", minWidth: 220 }}>
              {stamp ? (
                <img src={stamp} alt="חתימה" data-pdf-crisp="" crossOrigin="anonymous" style={{ maxHeight: 90, maxWidth: 240, height: "auto", display: "block", margin: "0 auto" }} />
              ) : (
                <div style={{ height: 60 }} />
              )}
              <div style={{ borderTop: "1px solid #0f172a", marginTop: 4, paddingTop: 4, color: "#334155" }}>
                חתימת מורשה הנגישות{expertName ? ` — ${expertName}` : ""}
              </div>
            </div>
            <div style={{ color: "#334155", paddingBottom: 4 }}>
              <span style={{ fontWeight: 700 }}>תאריך: </span>{dateText}
            </div>
          </div>
        </section>

        {/* The company's details, stamped at the foot of the last page — the
            same footer, in the same words, as the element-stability report. */}
        <div data-pdf-page-footer="" style={{ direction: "rtl", padding: "14px 0 12px", boxSizing: "border-box" }}>
          <div style={{ height: 3, background: "#2f5eb3", borderRadius: 2, marginBottom: 8 }} />
          <div style={{ textAlign: "center", fontSize: 12, color: "#0f172a", lineHeight: 1.9 }}>
            <div style={{ fontWeight: 700 }}>{footer.company}{footer.phone ? `, נייד : ${footer.phone}` : ""}</div>
            <div>
              <span style={{ fontWeight: 700 }}>דוא"ל: </span>
              <span style={{ color: "#1d4ed8", textDecoration: "underline" }}>{footer.email}</span>
              {footer.website ? (
                <>
                  {"   אתר : "}
                  <span style={{ color: "#1d4ed8", textDecoration: "underline" }}>{footer.website}</span>
                </>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ── בקר בטיחות: the office's form, plainly — no company banner or footer,
  // since it may be written by contractors who use the app for this alone.
  if (report.surveyType === "safety_controller") {
    const ink = "#0f172a";
    const rule = "1px solid #94a3b8";
    const stamp = report.signatureDataUrl || fmt.signatureImage;
    const dateText = report.surveyDate ? formatHebrewDate(report.surveyDate) : "";
    // תת נושא | מצב | ממצאים ותמונות
    const cols = "220px 78px 1fr";
    const td: React.CSSProperties = { padding: "8px 10px", lineHeight: 1.55, whiteSpace: "pre-wrap", unicodeBidi: "plaintext", overflowWrap: "anywhere" };

    const Detail = ({ label, value }: { label: string; value?: string }) => (
      <div style={{ padding: "7px 12px", borderTop: rule, fontSize: 13.5, lineHeight: 1.6 }}>
        <span style={{ fontWeight: 700 }}>{label}: </span>
        <span style={{ unicodeBidi: "plaintext" }}>{value || ""}</span>
      </div>
    );

    // One line of the table: what is checked, and what was found — the
    // words, then the photos two to a line. A line with photos may break
    // between them; each photo, and the words, stay whole.
    const splittable = (item: typeof report.items[0]) => itemPhotos(item).length >= 3;
    const Line = ({ item }: { item: typeof report.items[0] }) => {
      const { regular, enlarged } = splitLarge(item);
      const status = safetyControllerStatus(item);
      return (
        <div data-pdf-no-break={splittable(item) ? undefined : ""} style={{ display: "grid", gridTemplateColumns: cols, borderTop: rule }}>
          <div style={{ ...td, borderLeft: rule }}>
            <div data-pdf-no-break="">{item.title}</div>
          </div>
          <div style={{ ...td, borderLeft: rule, textAlign: "center", fontWeight: 800, color: status === "non_compliant" ? "#b91c1c" : "#15803d" }}>
            {status && <div data-pdf-no-break="">{SAFETY_CONTROLLER_STATUS[status]}</div>}
          </div>
          <div style={td}>
            {item.fieldNotes?.trim() && (
              <div data-pdf-no-break="" style={{ marginBottom: regular.length ? 8 : 0 }}>{item.fieldNotes.trim()}</div>
            )}
            {regular.length > 0 && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {regular.map((p) => (
                  <div key={p.i} data-pdf-no-break="" style={{ width: regular.length === 1 ? "100%" : "calc(50% - 4px)", display: "flex", flexDirection: "column", alignItems: "center" }}>
                    <img src={p.src} alt={`${item.title} ${p.i + 1}`} crossOrigin="anonymous"
                      style={{ maxWidth: "100%", maxHeight: regular.length === 1 ? 300 : 220, width: "auto", height: "auto", display: "block", borderRadius: 4, border: "1px solid #e2e8f0", boxSizing: "border-box" }} />
                    {p.note.trim() && (
                      <div style={{ alignSelf: "stretch", marginTop: 4, fontSize: 11.5, lineHeight: 1.5, color: "#334155", whiteSpace: "pre-wrap", unicodeBidi: "plaintext" }}>{p.note.trim()}</div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
          <EnlargedBand photos={enlarged} alt={item.title} border={rule} fontSize={11.5} />
        </div>
      );
    };

    // A topic as a shaded line over its lines. The topic and its first line
    // are kept on one page, so a topic never stands alone at a page's foot —
    // unless that line may itself run past a page, and must be free to break.
    const Group = ({ topic, items }: { topic: string; items: typeof report.items }) => {
      const head = <div style={{ padding: "6px 10px", borderTop: rule, background: "#f1f5f9", fontWeight: 800, fontSize: 13.5 }}>{topic}</div>;
      return splittable(items[0]) ? (
        <>
          <div data-pdf-no-break="">{head}</div>
          {items.map((it) => <Line key={it.id} item={it} />)}
        </>
      ) : (
        <>
          <div data-pdf-no-break="">{head}<Line item={items[0]} /></div>
          {items.slice(1).map((it) => <Line key={it.id} item={it} />)}
        </>
      );
    };

    const groups = safetyControllerGroups(report.items);
    const extras = safetyControllerExtras(report.items).filter(
      (it) => it.title.trim() || it.fieldNotes?.trim() || itemPhotos(it).length,
    );
    const signatures = report.safetyControllerSignatures ?? {};

    return (
      <div ref={ref} dir="rtl" lang="he" data-pdf-page-numbers=""
        style={{ width: "794px", background: "#ffffff", color: ink, fontFamily: "Heebo, Assistant, sans-serif" }}>
        {/* The heading, as the form sets it, and the logo beside it. It runs
            across the top of every sheet (data-pdf-page-header — see
            lib/pdf-generate), so it stands outside the padded section and
            carries the page margins itself. */}
        <div data-pdf-page-header="" style={{ position: "relative", padding: "32px 48px 0" }}>
          <ReportNumber color={ink} style={{ top: 14, left: 48 }} />
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 24, paddingBottom: 14, borderBottom: `2px solid ${ink}` }}>
            <div>
              <h1 style={{ margin: 0, fontSize: 30, fontWeight: 800, lineHeight: 1.2 }}>{SAFETY_CONTROLLER_TITLE}</h1>
              <div style={{ marginTop: 8, fontSize: 15, fontWeight: 700, lineHeight: 1.5 }}>{SAFETY_CONTROLLER_SUBTITLE}</div>
              <div style={{ marginTop: 6, fontSize: 12.5, color: "#334155" }}>{SAFETY_CONTROLLER_NOTE}</div>
            </div>
            {report.safetyControllerLogo && (
              <img src={report.safetyControllerLogo} alt="לוגו" crossOrigin="anonymous"
                style={{ maxHeight: 90, maxWidth: 190, width: "auto", height: "auto", display: "block", flexShrink: 0 }} />
            )}
          </div>
        </div>
        {/* flow-root: with the heading above taken out of the flow for the
            PDF, the first box's marginTop would otherwise collapse through
            this section into the root, and every slice of the PDF would be
            drawn 22px too low — the foot of a photo cut off at the end of a
            page and carried over to the top of the next. */}
        <section style={{ padding: "0 48px 36px", display: "flow-root" }}>

          <div data-pdf-no-break="" style={{ marginTop: 22, display: "grid", gridTemplateColumns: "1fr 1fr", border: rule, borderTop: "none" }}>
            <div style={{ gridColumn: "1 / -1" }}><Detail label="האתר" value={report.placeName} /></div>
            <div style={{ borderLeft: rule }}><Detail label="שם הבודק" value={report.safetyControllerInspector} /></div>
            <Detail label="תאריך הבדיקה" value={dateText} />
            <div style={{ borderLeft: rule }}><Detail label="שם היזם" value={report.clientName} /></div>
            <Detail label="שם הקבלן" value={report.safetyControllerContractor} />
            <div style={{ gridColumn: "1 / -1" }}><Detail label="שם מנהל העבודה" value={report.safetyControllerWorkManager} /></div>
          </div>

          <div style={{ marginTop: 22, border: rule, borderTop: "none", fontSize: 12.5 }}>
            <div data-pdf-keep-with-next="" data-pdf-no-break="" style={{ display: "grid", gridTemplateColumns: cols, borderTop: rule, background: ink, color: "#ffffff", fontWeight: 800, fontSize: 13 }}>
              <div style={{ padding: "8px 10px", borderLeft: "1px solid #ffffff55" }}>תת נושא</div>
              <div style={{ padding: "8px 4px", borderLeft: "1px solid #ffffff55", textAlign: "center" }}>מצב</div>
              <div style={{ padding: "8px 10px" }}>ממצאים ותמונות</div>
            </div>
            {groups.map((g, gi) => <Group key={`${gi}-${g.topic}`} topic={g.topic} items={g.items} />)}
            {extras.length > 0 && <Group topic={SAFETY_CONTROLLER_EXTRA_TOPIC} items={extras} />}
          </div>

          <div data-pdf-no-break="" style={{ marginTop: 24, fontSize: 13, lineHeight: 1.7 }}>
            {SAFETY_CONTROLLER_CLOSING_NOTES.map((n, i) => (
              <div key={i} style={{ display: "flex", gap: 8, marginTop: i ? 6 : 0 }}>
                <span style={{ fontWeight: 800 }}>•</span>
                <span>{n}</span>
              </div>
            ))}
          </div>

          {/* The inspector's stamp, then the lines the site's people sign. */}
          <div data-pdf-no-break="" style={{ marginTop: 30, fontSize: 13.5 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginBottom: 26 }}>
              <div style={{ textAlign: "center", minWidth: 220 }}>
                {stamp ? (
                  <img src={stamp} alt="חתימה" data-pdf-crisp="" crossOrigin="anonymous" style={{ maxHeight: 80, maxWidth: 220, height: "auto", display: "block", margin: "0 auto" }} />
                ) : (
                  <div style={{ height: 50 }} />
                )}
                <div style={{ borderTop: `1px solid ${ink}`, marginTop: 4, paddingTop: 4, color: "#334155" }}>
                  חתימת הבודק{report.safetyControllerInspector ? ` — ${report.safetyControllerInspector}` : ""}
                </div>
              </div>
              <div style={{ color: "#334155", paddingBottom: 4 }}>
                <span style={{ fontWeight: 700 }}>תאריך: </span>{dateText}
              </div>
            </div>
            {SAFETY_CONTROLLER_SIGNATORIES.map(({ role, name }) => {
              const who = report[name]?.trim();
              const sig = signatures[role];
              const line: React.CSSProperties = { borderBottom: `1px solid ${ink}`, paddingBottom: 2, minHeight: 20 };
              const hint: React.CSSProperties = { ...line, color: "#94a3b8", fontSize: 11 };
              return (
                <div key={role} style={{ display: "grid", gridTemplateColumns: "130px 1fr 1fr", gap: 16, alignItems: "end", marginTop: 18 }}>
                  <span style={{ fontWeight: 700 }}>{role}</span>
                  {who ? <span style={line}>{who}</span> : <span style={hint}>שם</span>}
                  {sig ? (
                    <span style={{ ...line, display: "flex", justifyContent: "center" }}>
                      <img src={sig} alt={`חתימת ${role}`} crossOrigin="anonymous" style={{ maxHeight: 48, maxWidth: 200, height: "auto", width: "auto", display: "block" }} />
                    </span>
                  ) : <span style={hint}>חתימה</span>}
                </div>
              );
            })}
          </div>
        </section>
      </div>
    );
  }

  // ── Risk survey: תיעוד תמונות מפגעים לפני אירוע ─────────────────────────────
  if (report.surveyType === "risk_survey") {
    const accent = "#1e3a8a";
    const fencingNote = report.riskFencingNote ?? RISK_SURVEY_DEFAULT_FENCING_NOTE;
    const showFencingNote = report.riskFencingNoteEnabled !== false && fencingNote.trim().length > 0;
    const riskHazards = printableHazards(report.items);
    const riskApprovalList = riskApprovals(report);
    const riskDisclaimerList = riskDisclaimers(report);

    return (
      // data-pdf-page-numbers: opt-in digits-only "1 / N" page indicator
      // (see pdf-generate.ts) — this report type is the only one using it.
      <div ref={ref} dir="rtl" lang="he" data-pdf-page-numbers=""
        style={{ width: "794px", background: "#ffffff", color: "#0f172a", fontFamily: "Heebo, Assistant, sans-serif" }}>
        {/* Full-bleed banner — title text is already baked into the image */}
        <HeaderBanner src={RISK_SURVEY_HEADER_BANNER} />

        <section style={{ position: "relative", padding: "24px 48px 44px" }}>
          <ReportNumber color={accent} style={{ top: 5, left: 48 }} />

          {/* Place name + logo, since the banner has no room for the dynamic event name */}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", borderBottom: `3px solid ${accent}`, paddingBottom: 16, marginBottom: 8 }}>
            <div>
              {report.placeName && (
                <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800, color: accent }}>{report.placeName}</h1>
              )}
              <div style={{ marginTop: 6, fontSize: 13, color: "#64748b" }}>{RISK_SURVEY_SUBTITLE}</div>
            </div>
            {coverLogo && (
              <img src={coverLogo} alt="לוגו" crossOrigin="anonymous" style={{ maxHeight: 60, maxWidth: 150, height: "auto", width: "auto", display: "block", objectFit: "contain" }} />
            )}
          </div>

          {/* Compact event details — one slim line, not a form */}
          {(report.clientName || report.address || report.surveyDate || report.riskInspectorName) && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 20px", fontSize: 12.5, color: "#334155", marginBottom: 22 }}>
              {report.clientName && <span><span style={{ fontWeight: 700 }}>לקוח/רשות: </span>{report.clientName}</span>}
              {report.address && <span><span style={{ fontWeight: 700 }}>מיקום: </span>{report.address}</span>}
              {report.surveyDate && <span><span style={{ fontWeight: 700 }}>תאריך סיור: </span>{formatHebrewDate(report.surveyDate)}</span>}
              {report.riskInspectorName && <span><span style={{ fontWeight: 700 }}>עורך הדו״ח: </span>{report.riskInspectorName}</span>}
            </div>
          )}

          {/* The hazards, as a table rather than a grid of cards.
              Cards put a photograph beside a line of text and let the page
              decide how they lined up, so a survey with photographs of
              different shapes came out as a ragged patchwork. A table gives
              every hazard the same three columns in the same order — the
              same shape the element-stability report uses, which is the one
              the office already reads.

              A hazard with no photograph or no words still occupies its row:
              the number column is what makes the list countable, and a gap
              in it would be read as a hazard that went missing. One with
              neither is left out before it gets here, by printableHazards. */}
          {riskHazards.length > 0 ? (
            <div style={{ marginTop: 4, border: `1px solid ${accent}`, direction: "rtl", fontSize: 13 }}>
              <div data-pdf-keep-with-next="" data-pdf-no-break="" style={{ display: "grid", gridTemplateColumns: "56px 1fr 1fr", background: "#eff6ff", fontWeight: 800 }}>
                <div style={{ padding: "8px 6px", borderLeft: `1px solid ${accent}`, textAlign: "center" }}>מס׳</div>
                <div style={{ padding: "8px 6px", borderLeft: `1px solid ${accent}`, textAlign: "center" }}>תמונה</div>
                <div style={{ padding: "8px 6px", textAlign: "center" }}>תיאור המפגע</div>
              </div>
              {riskHazards.map((item, i) => {
                const big = !!item.photo && itemPhotoLarge(item)[0];
                return (
                <div key={item.id} data-pdf-no-break="" style={{ display: "grid", gridTemplateColumns: "56px 1fr 1fr", borderTop: `1px solid ${accent}` }}>
                  <div style={{ padding: "10px 6px", borderLeft: `1px solid ${accent}`, textAlign: "center", fontWeight: 700, color: accent, gridRow: big ? "span 2" : undefined }}>{i + 1}</div>
                  {/* Enlarged, the photo leaves its column for a row of its
                      own under the description, as wide as both. */}
                  {!big && (
                  <div style={{ padding: 10, borderLeft: `1px solid ${accent}` }}>
                    {item.photo && (
                      /* Capped, and keeping its own shape. At the full width
                         of the column a portrait photograph came out some
                         510 points tall — most of a page for one hazard,
                         which is the table turning back into a column of
                         cards. Anyone who wants a closer look zooms. */
                      <img src={item.photo} alt={`מפגע ${i + 1}`} crossOrigin="anonymous"
                        style={{ maxWidth: "100%", maxHeight: 220, width: "auto", height: "auto", display: "block", margin: "0 auto", borderRadius: 6, border: "1px solid #e2e8f0" }} />
                    )}
                  </div>
                  )}
                  <div style={{ padding: 10, fontSize: 13, lineHeight: 1.7, color: "#1e293b", whiteSpace: "pre-wrap", textAlign: "right", unicodeBidi: "plaintext", gridColumn: big ? "2 / -1" : undefined }}>
                    {item.fieldNotes}
                  </div>
                  {big && (
                    <EnlargedBand photos={[{ src: item.photo!, note: "" }]} alt={`מפגע ${i + 1}`} border={`1px solid ${accent}`} />
                  )}
                </div>
                );
              })}
            </div>
          ) : (
            <div style={{ fontSize: 14, color: "#94a3b8", textAlign: "center", padding: "40px 0" }}>לא נוספו מפגעים</div>
          )}

          {/* Fencing note — appears once, at the very end, framed across the page width */}
          {showFencingNote && (
            <div data-pdf-no-break="" style={{ marginTop: 28, border: `2px solid ${accent}`, borderRadius: 12, padding: "16px 20px", background: "#f0f4ff" }}>
              <div style={{ fontWeight: 800, color: accent, fontSize: 14, marginBottom: 6 }}>הנחיה לעניין הגדרות</div>
              <div style={{ fontSize: 13, lineHeight: 1.7, color: "#1e293b", whiteSpace: "pre-wrap" }}>{fencingNote}</div>
            </div>
          )}

          {/* Required approvals.
              Opt-out, so an untouched report prints all five: see
              riskApprovals. A report whose list was deliberately emptied
              prints no table at all rather than an empty one. */}
          {riskApprovalList.length > 0 && (
            <div data-pdf-no-break="" style={{ marginTop: 28, border: `2px solid ${accent}`, borderRadius: 12, padding: "16px 20px", background: "#f0f4ff", pageBreakInside: "avoid" }}>
              <div style={{ fontWeight: 800, color: accent, fontSize: 14, marginBottom: 10 }}>אישורים נדרשים</div>
              <div style={{ direction: "rtl", fontSize: 13, border: `1px solid ${accent}`, borderRadius: 6, overflow: "hidden" }}>
                <div style={{ display: "flex", background: accent, color: "#ffffff", fontWeight: 700 }}>
                  <div style={{ flex: 1, padding: "7px 12px", textAlign: "right" }} />
                  <div style={{ width: 72, padding: "7px 12px", textAlign: "center", borderRight: "1px solid rgba(255,255,255,0.3)" }}>נדרש</div>
                </div>
                {riskApprovalList.map((approval, i) => (
                  <div key={approval} style={{ display: "flex", background: i % 2 === 0 ? "#ffffff" : "#f8fafc", borderTop: "1px solid #cbd5e1" }}>
                    <div style={{ flex: 1, padding: "8px 12px" }}>{approval}</div>
                    <div style={{ width: 72, padding: "8px 12px", textAlign: "center", borderRight: "1px solid #cbd5e1" }}>
                      <span style={{ display: "inline-block", width: 13, height: 13, background: accent, borderRadius: 3 }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Disclaimers — what the survey is, and what it is not.
              Numbered, because they get referred to by number. Each clause
              is marked rather than the block as a whole: nine of them will
              not fit on the tail of a page, and a block that cannot fit
              anywhere would be pushed to a page of its own with the rest of
              the report left short. A clause, though, always fits. */}
          {riskDisclaimerList.length > 0 && (
            <div style={{ marginTop: 28, border: `1px solid ${accent}`, borderRadius: 12, padding: "16px 20px", background: "#f8fafc" }}>
              <div data-pdf-no-break="" style={{ fontWeight: 800, color: accent, fontSize: 14, marginBottom: 10 }}>הערות וסייגים</div>
              <div style={{ direction: "rtl" }}>
                {riskDisclaimerList.map((line, i) => (
                  <div key={i} data-pdf-no-break="" style={{ display: "flex", alignItems: "flex-start", gap: 8, marginBottom: 7 }}>
                    <span style={{ flexShrink: 0, fontWeight: 700, minWidth: 20, textAlign: "right", fontSize: 12.5, color: accent }}>{i + 1}.</span>
                    <span style={{ flex: 1, fontSize: 12.5, lineHeight: 1.75, color: "#1e293b", whiteSpace: "pre-wrap", unicodeBidi: "plaintext" }}>{line}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Signature — bottom of the report */}
          <div data-pdf-no-break="" style={{ marginTop: 32 }}>
            {(settingsSignature || report.signatureDataUrl) ? (
              <img src={settingsSignature || report.signatureDataUrl} alt="חתימה" data-pdf-crisp="" crossOrigin="anonymous"
                style={{ maxHeight: 64, maxWidth: 200, display: "block" }} />
            ) : (
              <div style={{ height: 56, width: 200, borderBottom: "1px solid #94a3b8" }} />
            )}
            <div style={{ fontSize: 12, color: "#64748b", marginTop: 4 }}>
              {/* No role or licence number here: the stamp beside the signature carries them. */}
              {sigName || "חתימת הבודק"}
              {report.signatureDate ? ` • ${report.signatureDate}` : ""}
            </div>
          </div>
        </section>
      </div>
    );
  }

  // ── Welfare inspection: government form layout ────────────────────────────
  if (report.surveyType === "welfare_inspection") {
    // The inspector is whoever this type's settings say (lib/type-signer).
    // Never the copy an older report keeps.
    const inspector = { ...report, ...welfareInspectorPrefill(settings) };
    const headerColor = "#1b75bc"; // Ministry blue, matches the original form
    const inspectorFull = `${inspector.welfareInspectorFirstName ?? ""} ${inspector.welfareInspectorLastName ?? ""}`.trim();

    const APPROVAL_ROWS = [
      { title: "מוכנות אמצעי כיבוי למניעת דליקות, ואמצעי מילוט", authority: "הרשות לכיבוי אש", refresh: 'ע"פ דרישת רשות כבאות והצלה' },
      { title: "תעודת גמר (טופס 4) של כל המבנים באתר או אישור של הרשות המקומית, בשטחה ממוקמת המסגרת, בדבר התאמת המבנה לייעודה של המסגרת המופעלת בו.", authority: "רשות מקומית", refresh: "חד פעמי" },
      { title: "מתקני משחקים, ספורט וכו' * (במידה וקיימים)", authority: "מעבדה מוסמכת להתקנה ותחזוקת המתקנים או בודק שנתי למתקני משחקים בעל רישיון בהתאם לתקן הישראלי 1498", refresh: "12 חודשים" },
      { title: "**בדיקת יציבות מבנים", authority: "מהנדס מבנים (קונסטרוקטור) עם רישיון בתוקף", refresh: "60 חודשים" },
    ];

    const purposeLabel = (() => {
      if (report.welfarePurposeType === "outside_home") return "מסגרת חוץ ביתית";
      if (report.welfarePurposeType === "daily") return "מסגרת יומית";
      if (report.welfarePurposeType === "other") return report.welfarePurposeOther || "אחר";
      return "";
    })();

    const qualLabel = (() => {
      if (report.welfareQualification === "safety_engineer") return "מהנדס בטיחות רשום";
      if (report.welfareQualification === "safety_officer") return "ממונה על הבטיחות";
      if (report.welfareQualification === "school_safety_inspector") return "עורך מבדקי בטיחות של מוסדות חינוך";
      return "";
    })();

    // Renders label exactly as given (colon included only where the original form has one)
    const Line = ({ label, value }: { label: string; value?: string }) => (
      <div style={{ display: "flex", alignItems: "flex-end", gap: 6, marginBottom: 16, fontSize: 13, direction: "rtl" }}>
        <span style={{ fontWeight: 700, flexShrink: 0 }}>{label}</span>
        <span style={{ flex: 1, borderBottom: "1px solid #000000", paddingBottom: 5, minHeight: 21 }}>{value || ""}</span>
      </div>
    );
    const CheckBox = ({ checked }: { checked: boolean }) => (
      <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 14, height: 14, border: "1px solid #0f172a", boxSizing: "border-box", flexShrink: 0, marginTop: 2 }}>
        {checked && (
          <svg width="10" height="8" viewBox="0 0 11 9" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M1 4.5L4 7.5L10 1" stroke="#0f172a" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </span>
    );

    // Original state emblem image from the official form footer
    const GovEmblem = () => (
      <img src={ISRAEL_STATE_EMBLEM} alt="סמל המדינה" style={{ width: 41, height: 50, flexShrink: 0, display: "block" }} />
    );

    // Original ministry header block (logo + name), centered as in the form
    const MinistryHeader = () => (
      <div style={{ display: "flex", justifyContent: "center", marginBottom: 26 }}>
        <img src={MOLSA_HEADER_LOGO} alt="משרד העבודה הרווחה והשירותים החברתיים" style={{ width: 320, height: "auto", display: "block" }} />
      </div>
    );

    const MinistryFooter = ({ marginTop = 24 }: { marginTop?: number }) => (
      <div data-pdf-no-break="" style={{ marginTop, display: "flex", justifyContent: "center", alignItems: "center", gap: 14, direction: "rtl" }}>
        <div style={{ fontSize: 11, color: "#000000", textAlign: "right" }}>
          <div style={{ fontWeight: 800, fontSize: 12 }}>האגף לשירותים חברתיים ואישיים | שירות ילד ונוער</div>
          <div>
            <span style={{ color: "#1b75bc", textDecoration: "underline" }}>www.molsa.gov.il</span>
            {" | "}אתר ממשל זמין - <span style={{ color: "#1b75bc", textDecoration: "underline" }}>www.gov.il</span>
          </div>
          <div>רחוב ירמיהו 39, מגדלי הבירה, ירושלים | טלפון: 02-5085601, פקס: 02-5085947</div>
        </div>
        <GovEmblem />
      </div>
    );

    return (
      <div ref={ref} dir="rtl" lang="he"
        style={{ width: "794px", background: "#ffffff", color: "#0f172a", fontFamily: "Heebo, Assistant, sans-serif" }}>

        {/* Page 1: Header + כללי */}
        <section style={{ padding: "40px 56px", background: "#fff" }}>
          <MinistryHeader />

          <h1 style={{ textAlign: "center", fontSize: 20, fontWeight: 800, margin: "16px 0 26px", color: "#000000" }}>
            נספח בדיקת עמידה בדרישות בטיחות
          </h1>

          <h2 style={{ fontSize: 16, fontWeight: 800, textDecoration: "underline", marginBottom: 12, textAlign: "right" }}>כללי</h2>
          <div style={{ fontSize: 12, lineHeight: 1.7, marginBottom: 18 }}>
            <div style={{ fontWeight: 700, marginBottom: 6 }}>קריטריונים בעלי סמכות לביצוע המבדק</div>
            <div>1. המסמך ימולא ויאושר על-ידי בודק שהוא אחד מאלה:</div>
            <div style={{ paddingRight: 24, margin: "6px 0" }}>
              {[
                'מהנדס בטיחות רשום בפנקס המהנדסים והאדריכלים במדור בטיחות אש ומניעתה או במדור בטיחות כללית.',
                'ממונה על בטיחות המוסמך ע"י משרד הכלכלה עם ותק של 5 שנים לפחות מיום קבלת ההסמכה וביצע לפחות 50 מבדקי בטיחות במסגרות ציבוריות.',
                'עורך מבדקי בטיחות של מוסדות חינוך עם ותק של 5 שנים לפחות מיום קבלת ההסמכה וביצע לפחות 50 מבדקי בטיחות במסגרות ציבוריות.',
              ].map((item, idx) => (
                <div key={idx} style={{ display: "flex", alignItems: "flex-start", gap: 8, marginBottom: 4 }}>
                  <span style={{ flexShrink: 0, fontSize: 14, lineHeight: "18px", fontWeight: 700 }}>•</span>
                  <span style={{ flex: 1 }}>{item}</span>
                </div>
              ))}
            </div>
            <div>2. הנספח ייחתם הן על ידי הבודק עצמו והן על ידי מורשה חתימה מטעם מפעיל המסגרת.</div>
          </div>

          <Line label="בתאריך" value={formatHebrewDate(report.surveyDate)} />
          <Line label="קיימתי מבדק בטיחות במסגרת המיועדת לשמש כ (לפרט את סוג המסגרת)" value={report.welfareFrameworkPurpose} />
          <Line label="סמל מסגרת:" value={report.welfareFrameworkSymbol} />
          <Line label="שאלה פרטיה:" value={report.welfareInquiry} />
          <Line label="כתובת: (עיר, רחוב, מספר)" value={report.address} />
          <Line label="בעלות הנכס:" value={report.welfarePropertyOwner} />
          <div style={{ display: "flex", gap: 12 }}>
            <div style={{ flex: 1 }}><Line label="פרטי המנהל:" value={report.welfareManagerName} /></div>
            <div style={{ width: 200 }}><Line label="נייד:" value={report.welfareManagerPhone} /></div>
          </div>
          <div style={{ marginBottom: 16 }}>
            <div style={{ display: "flex", alignItems: "flex-end", gap: 6, fontSize: 13, direction: "rtl" }}>
              <span style={{ fontWeight: 700, flexShrink: 0 }}>ייעוד המסגרת:</span>
              <span style={{ flex: 1, borderBottom: "1px solid #000000", paddingBottom: 5, minHeight: 21 }}>{purposeLabel}</span>
            </div>
            <div style={{ fontSize: 12, marginTop: 2 }}>(מסגרת חוץ ביתית/מסגרת יומית/אחר)</div>
          </div>
        </section>

        {/* Page 2: ממצאים / א. אישורים */}
        <section data-pdf-page-break="" style={{ padding: "24px 56px", background: "#fff" }}>
          <h2 style={{ fontSize: 16, fontWeight: 800, textDecoration: "underline", marginBottom: 8 }}>ממצאים</h2>
          <div style={{ fontSize: 13, marginBottom: 12 }}>במבדק עלו הממצאים הבאים:</div>

          <h3 style={{ fontSize: 15, fontWeight: 800, textDecoration: "underline", marginTop: 12, marginBottom: 8 }}>א. אישורים</h3>
          <div style={{ fontSize: 12, marginBottom: 10 }}>על הבודק למלא את הטבלה בהתאם לאישורים שהוצגו בפניו:</div>

          <div data-pdf-no-break="" style={{ direction: "rtl", border: "1px solid #000000", fontSize: 11 }}>
            <div data-pdf-keep-with-next="" style={{ display: "grid", gridTemplateColumns: "40px 1.3fr 1.3fr 1fr 80px 95px 115px", background: "#ffffff", fontWeight: 700 }}>
              <div style={{ padding: "6px 4px", borderLeft: "1px solid #000000", textAlign: "center" }}>מספר</div>
              <div style={{ padding: "6px 4px", borderLeft: "1px solid #000000", textAlign: "center" }}>נושא האישור</div>
              <div style={{ padding: "6px 4px", borderLeft: "1px solid #000000", textAlign: "center" }}>הגורם המאשר</div>
              <div style={{ padding: "6px 4px", borderLeft: "1px solid #000000", textAlign: "center" }}>יש לחדש כל -</div>
              <div style={{ padding: "6px 4px", borderLeft: "1px solid #000000", textAlign: "center" }}>הוצג אישור /לא הוצג אישור/לא רלוונטי</div>
              <div style={{ padding: "6px 4px", borderLeft: "1px solid #000000", textAlign: "center" }}>תאריך מתן האישור</div>
              <div style={{ padding: "6px 4px", textAlign: "center" }}>בתוקף עד</div>
            </div>
            {APPROVAL_ROWS.map((row, i) => {
              const a = report.welfareApprovals?.[i] ?? {};
              const presentedLabel = a.presented === "yes" ? "הוצג אישור" : a.presented === "no" ? "לא הוצג אישור" : a.presented === "na" ? "לא רלוונטי" : "";
              return (
                <div key={i} style={{ display: "grid", gridTemplateColumns: "40px 1.3fr 1.3fr 1fr 80px 95px 115px", borderTop: "1px solid #000000" }}>
                  <div style={{ padding: "8px 4px", borderLeft: "1px solid #000000", textAlign: "center", fontWeight: 700 }}>{i + 1}.</div>
                  <div style={{ padding: "8px 4px", borderLeft: "1px solid #000000", fontWeight: 700 }}>{row.title}</div>
                  <div style={{ padding: "8px 4px", borderLeft: "1px solid #000000", textAlign: "center" }}>{row.authority}</div>
                  <div style={{ padding: "8px 4px", borderLeft: "1px solid #000000", textAlign: "center" }}>{row.refresh}</div>
                  <div style={{ padding: "8px 4px", borderLeft: "1px solid #000000", textAlign: "center" }}>{presentedLabel}</div>
                  <div style={{ padding: "8px 4px", borderLeft: "1px solid #000000", textAlign: "center" }}>{a.dateGiven ? formatHebrewDate(a.dateGiven) : "___/___/___"}</div>
                  <div style={{ padding: "8px 4px", textAlign: "center" }}>
                    {/* Row 2 (טופס 4, חד פעמי) has no expiry in the original form */}
                    {i === 1 ? (a.validUntil ? formatHebrewDate(a.validUntil) : "") : (
                      <>
                        {a.validUntil ? formatHebrewDate(a.validUntil) : "___/___/___"}
                        {i === 0 && <div style={{ marginTop: 6 }}>אם הוגבל בתוקף</div>}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Footnotes referencing rows 3 and 4 */}
          <div style={{ marginTop: 14, fontSize: 11, lineHeight: 1.7, direction: "rtl" }}>
            <div style={{ display: "flex", gap: 6 }}>
              <span style={{ fontWeight: 700 }}>*</span>
              <span>לרבות מתקני משחקים, מתקני ספורט, וילונות חלוקה באולמות, מתקני כושר בחצר, מגרשים, חדרים ואולמות.</span>
            </div>
            <div style={{ display: "flex", gap: 6, marginTop: 4 }}>
              <span style={{ fontWeight: 700 }}>**</span>
              <span>כל סוגי המבנים לרבות מבנים יבילים, תקרות תלויות, עמודי תאורה, יחידות מיזוג תלויות, מערכות סולאריות 'סככות הצללה.</span>
            </div>
          </div>

          <MinistryFooter />
        </section>

        {/* Page 3: ב. פערים + ג. דרישות */}
        <section data-pdf-page-break="" style={{ padding: "24px 56px", background: "#fff" }}>
          <h3 style={{ fontSize: 15, fontWeight: 800, textDecoration: "underline", marginBottom: 8 }}>ב. פערים:</h3>
          <div style={{ fontSize: 12, marginBottom: 8 }}>(סמן ב- ✓ את המשבצת המתאימה)</div>
          <div style={{ display: "flex", alignItems: "flex-start", gap: 8, marginBottom: 6, fontSize: 13 }}>
            <CheckBox checked={report.welfareDefectsStatus === "none"} />
            <span>לא התגלו פערים ביחס לדרישות הבטיחות.</span>
          </div>
          <div style={{ display: "flex", alignItems: "flex-start", gap: 8, marginBottom: 16, fontSize: 13 }}>
            <CheckBox checked={report.welfareDefectsStatus === "found"} />
            <span>התגלו פערים (ראה בטבלה להלן) ביחס לדרישות הבטיחות.</span>
          </div>

          <h3 style={{ fontSize: 15, fontWeight: 800, textDecoration: "underline", marginTop: 20, marginBottom: 8 }}>ג. דרישות לביצוע ביחס לפערים שהתגלו</h3>
          <div style={{ fontSize: 12, marginBottom: 10 }}>פירוט הפעולות שיינקטו (להלן-פעולות מתקנות) לתיקון הפערים ביחס לדרישות הבטיחות, שמפעיל המסגרת התחייב ליישמן בלוחות הזמנים המפורטים בטבלה הבאה:</div>

          <div style={{ direction: "rtl", border: "1px solid #000000", fontSize: 11 }}>
            <div data-pdf-keep-with-next="" style={{ display: "grid", gridTemplateColumns: "40px 1fr 1.1fr 1.1fr 150px", background: "#ffffff", fontWeight: 700 }}>
              <div style={{ padding: "6px 4px", borderLeft: "1px solid #000000", textAlign: "center" }}>מספר</div>
              <div style={{ padding: "6px 4px", borderLeft: "1px solid #000000", textAlign: "center" }}>הדרישה</div>
              <div style={{ padding: "6px 4px", borderLeft: "1px solid #000000", textAlign: "center" }}>מהות הפער</div>
              <div style={{ padding: "6px 4px", borderLeft: "1px solid #000000", textAlign: "center" }}>הפעולה המתקנת</div>
              <div style={{ padding: "6px 4px", textAlign: "center" }}>מועדי סיום ליישום פעולות מתקנות על פי התחייבות מפעיל המסגרת</div>
            </div>
            {/* Always render at least 5 rows like the original form */}
            {Array.from({ length: Math.max(report.items.length, 5) }, (_, i) => {
              const item = report.items[i];
              return (
                <div key={item?.id ?? `empty-${i}`} data-pdf-no-break="" style={{ display: "grid", gridTemplateColumns: "40px 1fr 1.1fr 1.1fr 150px", borderTop: "1px solid #000000" }}>
                  <div style={{ padding: "8px 4px", borderLeft: "1px solid #000000", textAlign: "center", fontWeight: 700 }}>{i + 1}.</div>
                  <div style={{ padding: "8px 4px", borderLeft: "1px solid #000000", minHeight: 46 }}>{item?.title || ""}</div>
                  <div style={{ padding: "8px 4px", borderLeft: "1px solid #000000" }}>{item ? (item.notes || item.fieldNotes || "") : ""}</div>
                  <div style={{ padding: "8px 4px", borderLeft: "1px solid #000000" }}>{item?.suggestedCorrection || ""}</div>
                  <div style={{ padding: "8px 4px", textAlign: "center" }}>
                    <div>לא יאוחר מ</div>
                    <div>{item?.clause || "___/___/___"}</div>
                  </div>
                </div>
              );
            })}
          </div>

          <MinistryFooter />
        </section>

        {/* Page 4: הצהרת מורשה חתימה + סיכום + פרטי מבדק */}
        <section data-pdf-page-break="" style={{ padding: "24px 56px", background: "#fff" }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginBottom: 12 }}>
            <span style={{ fontWeight: 700, fontSize: 14 }}>אני</span>
            <span style={{ flex: 1, borderBottom: "1px solid #0f172a", paddingBottom: 5, minHeight: 23, fontSize: 14 }}>{report.welfareSignatoryName || ""}</span>
          </div>
          <div style={{ fontSize: 12, marginBottom: 12 }}>(מורשה חתימה מטעם מפעיל המסגרת), מצהיר ומתחייב בזאת כי:</div>
          <div style={{ paddingRight: 12, fontSize: 12, lineHeight: 1.75, margin: "8px 0" }}>
            {[
              "לא התווספו מבנים או מתקנים מאז קבלת האישור ליציבות מבנים (שורה 4 בטבלת האישורים).",
              "כל האישורים שניתנו על-ידי הרשויות למיניהם (רשות כבאות, רשות מקומית, מעבדה מוסמכת וכו') הינם בתוקף ולא נשללו על-ידי גורם כלשהו.",
              "כל הליקויים שנמצאו במסגרת בדיקת בטיחות זו, יתוקנו במסגרת לוח הזמנים שנקבע דלעיל.",
              "באחריות הספק להזמין את הבודק שביצע את הבדיקה (ככל שניתן) לבצע בדיקה חוזרת לאחר המועד האחרון להשלמת הפערים ולאשר את תיקון הפערים ותקינות / אי תקינות המסגרת.",
              "באחריות הספק להמציא אישור בודק בטיחות לאחר תיקון כל הליקויים שהתגלו במסמך זה.",
              "ידוע לי כי נספח חתום ותקין זה הינו תנאי לחידוש הסכם / חוזה – תנאי לאישור המסגרת על ידי משרד העבודה, הרווחה והשירותים החברתיים.",
            ].map((text, idx) => (
              <div key={idx} style={{ display: "flex", alignItems: "flex-start", gap: 8, marginBottom: 6 }}>
                <span style={{ flexShrink: 0, fontWeight: 700, minWidth: 20, textAlign: "right" }}>{idx + 1}.</span>
                <span style={{ flex: 1 }}>{text}</span>
              </div>
            ))}
          </div>
          <div style={{ marginTop: 30, textAlign: "center", fontSize: 12 }}>שם וחתימת מורשה החתימה מטעם המסגרת</div>
          <div style={{ margin: "6px auto 24px", width: 260, borderBottom: "1px solid #0f172a", height: 30, textAlign: "center", fontSize: 14, paddingTop: 4 }}>{report.welfareSignatoryName || ""}</div>

          <h3 style={{ fontSize: 15, fontWeight: 800, textDecoration: "underline", marginTop: 20, marginBottom: 10 }}>סיכום</h3>
          <div style={{ fontSize: 12, marginBottom: 10 }}>1. לאור ממצאי המבדק, הערכת הסיכונים והתכנית לשיפורי בטיחות, הנני קובע כי מהבחינה הבטיחותית (סמן ✓ במשבצת המתאימה):</div>
          <div style={{ display: "flex", alignItems: "flex-start", gap: 8, marginBottom: 8, fontSize: 13 }}>
            <CheckBox checked={report.welfareSummaryStatus === "no_impediment"} />
            <span style={{ display: "flex", alignItems: "baseline", gap: 6, flex: 1 }}>
              <span>אין מניעה כי המתקן שנבדק ישמש כ</span>
              <span style={{ flex: 1, borderBottom: "1px solid #94a3b8", minHeight: 19, paddingBottom: 5 }}>{report.welfareSummaryUsage || ""}</span>
            </span>
          </div>
          <div style={{ display: "flex", alignItems: "flex-start", gap: 8, marginBottom: 8, fontSize: 13 }}>
            <CheckBox checked={report.welfareSummaryStatus === "after_repair"} />
            <span>ניתן יהיה להמשיך לעשות שימוש במתקן לאחר תיקון הליקויים הבאים:</span>
          </div>
          {(["א", "ב", "ג"] as const).map((letter, idx) => (
            <div key={letter} style={{ display: "flex", alignItems: "baseline", gap: 6, marginBottom: 6, marginRight: 22, fontSize: 12 }}>
              <span style={{ fontWeight: 700 }}>{letter}.</span>
              <span style={{ flex: 1, borderBottom: "1px solid #94a3b8", minHeight: 19, paddingBottom: 5 }}>{report.welfareRepairList?.[idx] || ""}</span>
            </div>
          ))}

          <h3 style={{ fontSize: 15, fontWeight: 800, textDecoration: "underline", marginTop: 24, marginBottom: 10 }}>פרטי עורך המבדק וחתימתו</h3>
          <div style={{ display: "flex", gap: 16, marginBottom: 12 }}>
            <div style={{ flex: 1 }}><Line label="שם משפחה:" value={inspector.welfareInspectorLastName} /></div>
            <div style={{ flex: 1 }}><Line label="שם פרטי:" value={inspector.welfareInspectorFirstName} /></div>
          </div>
          <Line label="מספר תעודת זהות:" value={inspector.welfareInspectorId} />

          {/* Ministry footer with government emblem — end of page 4 */}
          <MinistryFooter />
        </section>

        {/* Page 5: הגדרת הכשירות */}
        <section data-pdf-page-break="" style={{ padding: "40px 56px", background: "#fff" }}>
          <MinistryHeader />

          <h3 style={{ fontSize: 14, fontWeight: 800, marginTop: 8, marginBottom: 10 }}>הגדרת הכשירות (סמן ✓ במשבצת המתאימה וצרף העתק של התעודה):</h3>
          {[
            { v: "safety_engineer", label: "מהנדס בטיחות רשום" },
            { v: "safety_officer", label: "ממונה על הבטיחות (יש לצרף אישור כשירות בתוקף)" },
            { v: "school_safety_inspector", label: "עורך מבדקי בטיחות של מוסדות חינוך" },
          ].map(({ v, label }) => (
            <div key={v} style={{ display: "flex", alignItems: "flex-start", gap: 8, marginBottom: 6, fontSize: 13 }}>
              <CheckBox checked={inspector.welfareQualification === v} />
              <span>{label}</span>
            </div>
          ))}

          <div style={{ marginTop: 20, display: "flex", gap: 16 }}>
            <div style={{ flex: 1 }}><Line label="מספר תעודת הרישום :" value={inspector.welfareRegistrationNum} /></div>
            <div style={{ flex: 1 }}><Line label="טלפון נייד:" value={inspector.welfareInspectorPhone} /></div>
          </div>
          <Line label="כתובת דואר אלקטרוני:" value={inspector.welfareInspectorEmail} />

          <div style={{ marginTop: 20 }}>
            <Line label="אני" value={inspectorFull} />
            <Line label="ת.ז." value={inspector.welfareInspectorId} />
            <Line label="מצהיר בזאת כי הנני בעל/ת וותק של" value={inspector.welfareInspectorYearsExperience} />
            <div style={{ fontSize: 13, lineHeight: 1.7 }}>
              שנים מיום קבלת הסמכה בתחום בטיחות וביצעתי לפחות 50 מבדקי בטיחות במסגרות ציבוריות.
            </div>
          </div>

          {/* One row: signature (right) and date (left), as in the original */}
          <div style={{ display: "flex", gap: 40, marginTop: 40, fontSize: 13, direction: "rtl" }}>
            <div style={{ display: "flex", alignItems: "flex-end", gap: 6, flex: 1.2 }}>
              <span style={{ fontWeight: 700, flexShrink: 0 }}>חתימת עורך המבדק:</span>
              {/* The stamp kept in the account settings, as every other report
                  type takes it. This form used to read the report's own
                  signature and nothing else, so a stamp set in settings never
                  reached it and the line came out blank. Taller than it was,
                  too: at 36px a stamp's registration numbers were a smudge.
                  Only the owner's, never a signature drawn on the report. */}
              {settingsSignature ? (
                // The line is drawn by the wrapper, not the image: the image
                // is laid into the PDF on its own (data-pdf-crisp), and a
                // border of its own would go with it.
                <span style={{ display: "block", borderBottom: "1px solid #000000", flexShrink: 0 }}>
                  <img src={settingsSignature} alt="חתימה" data-pdf-crisp="" crossOrigin="anonymous"
                    style={{ maxHeight: 64, maxWidth: 210, height: "auto", display: "block" }} />
                </span>
              ) : (
                <span style={{ flex: 1, borderBottom: "1px solid #000000", minHeight: 18 }} />
              )}
            </div>
            <div style={{ display: "flex", alignItems: "flex-end", gap: 6, flex: 1 }}>
              <span style={{ fontWeight: 700, flexShrink: 0 }}>תאריך:</span>
              <span style={{ flex: 1, borderBottom: "1px solid #000000", minHeight: 21, textAlign: "center", paddingBottom: 5 }}>{formatHebrewDate(report.surveyDate)}</span>
            </div>
          </div>

          <MinistryFooter marginTop={60} />
        </section>

        {/* Page 6: תמונות מצורפות — appendix, only when photos were attached.
            The official form's pages above must stay an exact replica, so
            neither the facility photo nor per-finding photos are inserted
            into those tables — they get their own page instead. */}
        {(() => {
          const itemsWithPhotos = report.items.filter((i) => itemPhotos(i).length > 0);
          if (!report.coverPhoto && itemsWithPhotos.length === 0) return null;
          return (
            <section data-pdf-page-break="" style={{ padding: "40px 56px", background: "#fff" }}>
              <MinistryHeader />
              <h2 style={{ fontSize: 16, fontWeight: 800, textDecoration: "underline", marginBottom: 20, textAlign: "center" }}>תמונות מצורפות</h2>

              {report.coverPhoto && (
                <div data-pdf-no-break="" style={{ marginBottom: 24 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6, textAlign: "center" }}>תמונת המסגרת</div>
                  <img src={report.coverPhoto} alt="תמונת המסגרת" crossOrigin="anonymous"
                    style={{ maxWidth: "100%", height: "auto", display: "block", margin: "0 auto", borderRadius: 8, border: "1px solid #e2e8f0" }} />
                </div>
              )}

              {itemsWithPhotos.map((item, idx) => {
                const photos = itemPhotos(item);
                const large = itemPhotoLarge(item);
                return (
                  <div key={item.id} data-pdf-no-break="" style={{ marginBottom: 24 }}>
                    <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6, textAlign: "center" }}>{item.title || `ממצא ${idx + 1}`}</div>
                    <div style={{ display: "grid", gridTemplateColumns: photos.length > 1 ? "1fr 1fr" : "1fr", gap: 8 }}>
                      {photos.map((p, i) => large[i] ? (
                        <div key={i} style={{ gridColumn: "1 / -1" }}>
                          <LargePhoto src={p} alt={item.title || ""} />
                        </div>
                      ) : (
                        <img key={i} src={p} alt={item.title || ""} crossOrigin="anonymous"
                          style={{ maxWidth: "100%", maxHeight: REGULAR_PHOTO_MAX_H, width: "auto", height: "auto", display: "block", margin: "0 auto", borderRadius: 8, border: "1px solid #e2e8f0", boxSizing: "border-box" }} />
                      ))}
                    </div>
                  </div>
                );
              })}

              <MinistryFooter />
            </section>
          );
        })()}

      </div>
    );
  }

  // ── Education Safety: bespoke table layout ────────────────────────────────
  if (report.surveyType === "education_safety") {
    const inspectorName = fmt.professionalName || settings.consultantName;
    const inspectorRole = fmt.professionalRole;
    const headerColor = "#1e3a8a"; // blue accent (matches brand)

    const EDU_PRIORITY: { p: 0 | 1 | 2; label: string; desc: string; color: string; bg: string; border: string }[] = [
      { p: 0, label: "קדימות 0", desc: "מפגע בטיחותי — מחייב הסרה מיידית.",              color: "#b91c1c", bg: "#fef2f2", border: "#fca5a5" },
      { p: 1, label: "קדימות 1", desc: "תיקון ליקוי — פער גדול בין הממצא לדרישה.",     color: "#c2410c", bg: "#fff7ed", border: "#fdba74" },
      { p: 2, label: "קדימות 2", desc: "תיקון ליקוי — פער קטן עד בינוני.",             color: "#b45309", bg: "#fffbeb", border: "#fde68a" },
    ];

    const TH: React.CSSProperties = {
      background: headerColor, color: "#fff", fontWeight: 700, fontSize: 12,
      padding: "8px 8px", border: "1px solid #166534", textAlign: "center",
    };
    const TD: React.CSSProperties = {
      padding: "8px 8px", fontSize: 12, border: "1px solid #d1d5db", verticalAlign: "top",
      lineHeight: 1.6,
    };
    const COL = "50px 120px 64px 1fr 1fr";

    const renderTableRow = (item: typeof report.items[0], idx: number) => {
      const { regular, enlarged } = splitLarge(item);
      return (
      <div key={item.id} data-pdf-no-break={enlarged.length > 1 ? undefined : ""} style={{ display: "grid", gridTemplateColumns: COL }}>
        <div style={{ ...TD, textAlign: "center", fontWeight: 700, gridRow: enlarged.length ? "span 2" : undefined }}>{idx + 1}</div>
        <div style={TD}>{item.title || "—"}</div>
        <div style={{ ...TD, textAlign: "center" }}>{item.clause || "—"}</div>
        <div style={TD}>{item.notes || "—"}</div>
        <div style={TD}>
          {item.fieldNotes || (item.suggestedCorrection ? "" : "—")}
          {/* The solution written in the editor's פתרון box. It used to stay
              on screen only and never reach the printed report. */}
          {item.suggestedCorrection?.trim() && (
            <div style={{ marginTop: item.fieldNotes ? 6 : 0 }}>
              <span style={{ fontWeight: 700 }}>פתרון: </span>{item.suggestedCorrection}
            </div>
          )}
          {regular.length > 0 && (
            <div style={{ marginTop: 6, display: "grid", gridTemplateColumns: regular.length > 1 ? "1fr 1fr" : "1fr", gap: 4 }}>
              {regular.map((p) => (
                <img key={p.i} src={p.src} alt="מצב קיים" crossOrigin="anonymous"
                  style={{ width: "100%", height: "auto", display: "block", borderRadius: 4 }} />
              ))}
            </div>
          )}
        </div>
        <EnlargedBand photos={enlarged} alt="מצב קיים" border="1px solid #d1d5db" cellBorder />
      </div>
      );
    };

    const groups0 = report.items.filter(i => i.priority === 0);
    const groups1 = report.items.filter(i => i.priority === 1);
    const groups2 = report.items.filter(i => i.priority === 2);
    const groupsNone = report.items.filter(i => i.priority === undefined);

    return (
      <div ref={ref} dir="rtl" lang="he"
        style={{ width: "794px", background: "#ffffff", color: "#0f172a", fontFamily: "Heebo, Assistant, sans-serif" }}>

        {/* Header — runs across the top of every sheet (data-pdf-page-header,
            see lib/pdf-generate). */}
        <div data-pdf-page-header="" style={{ padding: "32px 48px 20px", textAlign: "center", borderBottom: `3px solid ${headerColor}` }}>
          <h1 style={{ fontSize: 26, fontWeight: 800, color: headerColor, margin: "0 0 8px" }}>
            {fmt.reportTitle || "הבטחת תנאים בטיחותיים במוסדות חינוך"}
          </h1>
          <div style={{ fontSize: 18, fontWeight: 700, letterSpacing: 6, color: "#334155" }}>
            ד ו ח &nbsp; ס י כ ו ם &nbsp; מ ב ד ק
          </div>
        </div>

        {/* General data */}
        <div style={{ padding: "24px 48px 16px" }}>
          <h2 style={{ fontSize: 15, fontWeight: 800, color: headerColor, borderBottom: `2px solid ${headerColor}`, paddingBottom: 6, marginBottom: 14 }}>
            נתונים כלליים
          </h2>
          {(() => {
            const C: React.CSSProperties = { border: "1px solid #374151", padding: "6px 8px", fontSize: 13, verticalAlign: "top" };
            const L: React.CSSProperties = { fontWeight: 700, fontSize: 11, display: "block", marginBottom: 2 };
            const Cell = ({ label, value, colSpan }: { label: string; value?: string; colSpan?: number }) => (
              <td style={{ ...C, ...(colSpan ? { colSpan } : {}) }} colSpan={colSpan}>
                <span style={L}>{label}:</span>{value || ""}
              </td>
            );
            return (
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                <tbody>
                  <tr>
                    <Cell label="הישוב" value={report.city} />
                    <Cell label="הבעלות" value={report.clientName} />
                    <Cell label="שם המוסד" value={report.placeName} />
                    <Cell label="סמל המוסד" value={report.institutionSymbol} />
                    <Cell label="מספר תלמידים וכיתות" value={report.studentCount} />
                  </tr>
                  <tr>
                    <td style={C} colSpan={3}><span style={L}>כתובת המוסד:</span>{report.address || ""}</td>
                    <Cell label="שנת הקמה" value={report.establishedYear} />
                    <Cell label="טלפון המוסד" value={report.institutionPhone} />
                  </tr>
                  <tr>
                    <td style={C} colSpan={2}><span style={L}>שם המנהל/ת:</span>{report.principalName || ""}</td>
                    <Cell label="שם המפקח" value={report.supervisorName} />
                    <Cell label="משתתפים מטעם המוסד החינוכי" value={report.institutionParticipants} />
                    <Cell label="משתתפים מטעם הרשות" value={report.authorityParticipants} />
                  </tr>
                  <tr>
                    <td style={C} colSpan={3}><span style={L}>תאריך המבדק:</span>{formatHebrewDate(report.surveyDate)}</td>
                    <td style={C} colSpan={2}>
                      <span style={L}>פרטי הבודק:</span>
                      {[inspectorName, inspectorRole, licNum ? `מ.ר ${licNum}` : ""].filter(Boolean).join(" — ")}
                    </td>
                  </tr>
                </tbody>
              </table>
            );
          })()}
        </div>

        {/* Priority legend */}
        <div style={{ padding: "0 48px 20px" }}>
          <h2 style={{ fontSize: 15, fontWeight: 800, color: headerColor, borderBottom: `2px solid ${headerColor}`, paddingBottom: 6, marginBottom: 12 }}>
            ממצאים לפי תחומי בדיקה וקדימות טיפול
          </h2>
          {EDU_PRIORITY.map(({ label, desc }) => (
            <div key={label} style={{ fontSize: 13, lineHeight: 1.8 }}>
              <strong>{label}:</strong> {desc}
            </div>
          ))}
          {report.generalNotes && (
            <div style={{ marginTop: 10, fontSize: 13, whiteSpace: "pre-wrap", lineHeight: 1.7, background: "#f8fafc", borderRadius: 8, padding: "10px 14px", border: "1px solid #e2e8f0" }}>
              {report.generalNotes}
            </div>
          )}
        </div>

        {/* Findings table */}
        <div style={{ padding: "0 48px 48px" }}>
          {/* Column headers */}
          <div data-pdf-keep-with-next="" style={{ display: "grid", gridTemplateColumns: COL }}>
            <div style={TH}>מס״ד</div>
            <div style={TH}>תחום הבדיקה</div>
            <div style={TH}>סעיף</div>
            <div style={TH}>הדרישה</div>
            <div style={TH}>מיקום הממצא, תיאור הממצא ומהותו</div>
          </div>

          {EDU_PRIORITY.map(({ p, label, color, bg, border }) => {
            const items = p === 0 ? groups0 : p === 1 ? groups1 : groups2;
            if (!items.length) return null;
            return (
              <div key={p}>
                <div data-pdf-keep-with-next="" style={{ background: bg, color, fontWeight: 800, fontSize: 14, padding: "9px 14px", border: `2px solid ${border}`, marginTop: 8, marginBottom: 2 }}>
                  {label}
                </div>
                {items.map(item => renderTableRow(item, report.items.indexOf(item)))}
              </div>
            );
          })}

          {groupsNone.length > 0 && (
            <div>
              <div data-pdf-keep-with-next="" style={{ background: "#f8fafc", color: "#334155", fontWeight: 800, fontSize: 14, padding: "9px 14px", border: "2px solid #e2e8f0", marginTop: 8, marginBottom: 2 }}>
                ממצאים נוספים
              </div>
              {groupsNone.map(item => renderTableRow(item, report.items.indexOf(item)))}
            </div>
          )}

          <div style={{ marginTop: 14, fontSize: 12, color: "#64748b", fontStyle: "italic" }}>
            * דוח זה מתייחס לליקויים שהתגלו ביום הבדיקה בלבד.
          </div>

          {/* Cost summary if any */}
          {totalCost > 0 && (
            <div style={{ marginTop: 24, background: headerColor, color: "#fff", borderRadius: 12, overflow: "hidden" }}>
              {report.items.filter(i => i.includeInCost && (Number(i.estimatedCost) || 0) > 0).map((item, idx, arr) => (
                // The last line stays with the total under it, so the total never opens a sheet alone.
                <div key={item.id} data-pdf-keep-with-next={idx === arr.length - 1 ? "" : undefined} style={{ display: "flex", justifyContent: "space-between", padding: "8px 16px", borderBottom: idx < arr.length - 1 ? "1px solid rgba(255,255,255,0.2)" : undefined, fontSize: 13 }}>
                  <span style={{ opacity: 0.85, flex: 1 }}>{item.title}</span>
                  {(item.quantity ?? 1) > 1 && <span style={{ opacity: 0.7, fontSize: 12 }}>{formatCurrency(item.estimatedCost)} × {item.quantity}</span>}
                  <span style={{ fontWeight: 600 }}>{formatCurrency(itemTotal(item))}</span>
                </div>
              ))}
              <div style={{ display: "flex", justifyContent: "space-between", padding: "12px 16px", borderTop: "2px solid rgba(255,255,255,0.35)" }}>
                <span>אומדן עלות תיקונים כולל</span>
                <strong style={{ fontSize: 18 }}>{formatCurrency(totalCost)}</strong>
              </div>
            </div>
          )}

        </div>

        {/* Education-safety notes + approval summary — appears above the inspection table */}
        {(report.eduNotes || report.eduApprovalStatus) && (
          <div data-pdf-no-break="" style={{ padding: "0 56px", marginTop: 8, direction: "rtl" }}>
            {report.eduNotes && (
              <div style={{ marginBottom: 16 }}>
                <div style={{ fontSize: 14, fontWeight: 800, color: headerColor, textDecoration: "underline", marginBottom: 6 }}>הערות:</div>
                <div style={{ whiteSpace: "pre-wrap", fontSize: 13, lineHeight: 1.7, color: "#0f172a", borderBottom: "1px solid #94a3b8", paddingBottom: 8 }}>{report.eduNotes}</div>
              </div>
            )}
            {report.eduApprovalStatus && (
              <div style={{ marginBottom: 8 }}>
                <div style={{ fontSize: 14, fontWeight: 800, color: headerColor, textDecoration: "underline", marginBottom: 8 }}>סיכום:</div>
                <div style={{ fontSize: 13, lineHeight: 1.7, color: "#0f172a", whiteSpace: "pre-line" }}>
                  {report.eduApprovalStatus === "approve"
                    ? "ע״פ המבדק והערכת הסיכונים אין במוסד מפגעים בקדימות 0 ו-1 המהווים סכנה ברורה ומיידית לפגיעה באדם במגע מקרי או לא מכוון.\nפערים שנתגלו בקדימות 2, יוסרו באחריות הרשות/בעלות במסגרת תכנית שנתית/רב שנתית."
                    : "ע״פ המבדק והערכת הסיכונים יש במוסד מפגעים בקדימות 0 ו-1 המהווים סכנה ברורה ומיידית לפגיעה באדם במגע מקרי או לא מכוון.\nפערים שנתגלו בקדימות 2, יוסרו באחריות הרשות/בעלות במסגרת תכנית שנתית/רב שנתית."}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Education-safety inspection table — only selected rows appear */}
        {(report.eduInspectionRows?.length ?? 0) > 0 && (
          <div data-pdf-page-break="" style={{ padding: "0 56px", marginTop: 24 }}>
            <h3 style={{ margin: "0 0 12px", fontSize: 20, fontWeight: 800, color: headerColor }}>טבלת בדיקות נוספות</h3>
            <div style={{ border: `1px solid ${headerColor}`, borderRadius: 6, overflow: "hidden", direction: "rtl" }}>
              <div data-pdf-keep-with-next="" style={{ display: "flex", backgroundColor: headerColor, color: "#ffffff", fontWeight: 700, fontSize: 13 }}>
                <div style={{ width: 40, padding: "10px 8px", textAlign: "center", borderLeft: "1px solid rgba(255,255,255,0.3)" }}>מס'</div>
                <div style={{ flex: 2, padding: "10px 10px", textAlign: "right", borderLeft: "1px solid rgba(255,255,255,0.3)" }}>תחום הבדיקה</div>
                <div style={{ flex: 2, padding: "10px 10px", textAlign: "right", borderLeft: "1px solid rgba(255,255,255,0.3)" }}>תדירות</div>
                <div style={{ flex: 2, padding: "10px 10px", textAlign: "right" }}>הגוף המקצועי הבודק והמאשר</div>
              </div>
              {EDU_INSPECTION_TABLE.filter((row) => report.eduInspectionRows?.includes(row.num)).map((row, i) => (
                <div key={row.num} data-pdf-no-break="" style={{ display: "flex", backgroundColor: i % 2 === 0 ? "#ffffff" : "#f8fafc", borderTop: "1px solid #cbd5e1", fontSize: 12, lineHeight: 1.55 }}>
                  <div style={{ width: 40, padding: "10px 8px", textAlign: "center", borderLeft: "1px solid #cbd5e1", fontWeight: 700 }}>{row.num}</div>
                  <div style={{ flex: 2, padding: "10px 10px", borderLeft: "1px solid #cbd5e1", whiteSpace: "pre-line" }}>{row.area}</div>
                  <div style={{ flex: 2, padding: "10px 10px", borderLeft: "1px solid #cbd5e1", whiteSpace: "pre-line" }}>{row.frequency}</div>
                  <div style={{ flex: 2, padding: "10px 10px", whiteSpace: "pre-line" }}>{row.authority}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Signature — bottom of the report, after all findings/tables.
            The caption carries its own rule and the block keeps a margin below
            it: without them the name sat directly on the page footer's border,
            which read as a line struck through the consultant's name. */}
        <div data-pdf-no-break="" style={{ padding: "0 56px", marginTop: 32, marginBottom: 28 }}>
          <div style={{ display: "flex", gap: 48, alignItems: "flex-end" }}>
            <div style={{ textAlign: "center" }}>
              {(settingsSignature || report.signatureDataUrl) ? (
                <img src={settingsSignature || report.signatureDataUrl} alt="חתימה" data-pdf-crisp="" crossOrigin="anonymous"
                  style={{ maxHeight: 78, maxWidth: 240, height: "auto", display: "block", margin: "0 auto" }} />
              ) : (
                <div style={{ height: 68, width: 240 }} />
              )}
              <div style={{ borderTop: "1px solid #0f172a", marginTop: 4, paddingTop: 4, fontSize: 12, color: "#64748b" }}>
                {sigName || "חתימת הבודק"}
                {report.signatureDate ? ` • ${report.signatureDate}` : ""}
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div style={{ marginTop: 36, padding: "16px 48px 12px", borderTop: "1px solid #e2e8f0", display: "flex", justifyContent: "space-between", fontSize: 12, color: "#64748b" }}>
          <span>{settings.companyName}</span>
          <span>הופק בתאריך {formatHebrewDate(new Date().toISOString().slice(0, 10))}</span>
        </div>
      </div>
    );
  }
  // ─────────────────────────────────────────────────────────────────────────

  return (
    <div
      ref={ref}
      className="report-preview"
      dir="rtl"
      lang="he"
      style={{
        width: "794px",
        background: "#ffffff",
        color: "#0f172a",
        fontFamily: "Heebo, Assistant, sans-serif",
      }}
    >
      {/* White band — outside the blue section so html2canvas never composites it against a colored parent.
          Banner-carrying types (accessibility/general_safety) run the banner full-bleed, edge to edge,
          instead of inset in a padded box — the banner is a finished graphic on its own. */}
      <div
        style={{
          backgroundColor: "#ffffff",
          padding: hasHeaderBanner ? 0 : "28px 48px 24px",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          textAlign: "center",
        }}
      >
        {isAccessibilityType ? (
          // The banner's title is part of the artwork, so it is picked to match
          // the certifications this report covers.
          <HeaderBanner
            src={accessibilityBanner(accessibilityScopeOf(report), isApproval)}
            alt={accessibilityTitle(accessibilityScopeOf(report), isApproval)}
          />
        ) : isGeneralSafetyType ? (
          <HeaderBanner
            src={isApproval ? GENERAL_SAFETY_HEADER_BANNER_APPROVAL : GENERAL_SAFETY_HEADER_BANNER_SURVEY}
            alt={isApproval ? "אישור בטיחות כללי" : "סקר בטיחות כללי"}
          />
        ) : coverLogo && (
          <img
            src={coverLogo}
            alt={settings.companyName || "לוגו"}
            style={{ maxHeight: 140, height: "auto", maxWidth: "100%" }}
            crossOrigin="anonymous"
          />
        )}
      </div>

      {/* COVER PAGE */}
      <section
        style={{
          padding: "0",
          position: "relative",
          background: `linear-gradient(160deg,${surveyConfig.color}dd 0%,${surveyConfig.color} 55%,${surveyConfig.color}99 100%)`,
          color: "#ffffff",
          display: "flex",
          flexDirection: "column",
        }}
      >
        {/* Gradient fade from white into blue — only needed when a white band
            precedes this section; banner-carrying types flow the banner's
            own (already dark) bottom edge straight into the color below. */}
        {!hasHeaderBanner && (
          <div style={{ height: 40, background: `linear-gradient(to bottom, #ffffff 0%, ${surveyConfig.color}dd 100%)` }} />
        )}

        {/* The banner-carrying types already state the report's title in the
            banner, and the place name is the first field of the details block
            right below — so a colored band repeating it only pushed the details
            down the page. Types without a banner still need their title here. */}
        {!hasHeaderBanner && (
          <div style={{ padding: "10px 48px 24px" }}>
            <h1 style={{ fontSize: 46, fontWeight: 800, lineHeight: 1.05, margin: 0 }}>
              {(() => {
                // An accessibility report is named for the certifications it
                // covers, which is not always both.
                if (isAccessibilityType && !fmt.reportTitle) {
                  return accessibilityTitle(accessibilityScopeOf(report), isApproval);
                }
                const base = fmt.reportTitle || surveyConfig.pdfTitle;
                return isApproval ? base.replace(/^סקר/, "אישור") : base;
              })()}
            </h1>
          </div>
        )}

        <div
          data-pdf-no-break=""
          style={{
            position: "relative",
            margin: hasHeaderBanner ? 0 : "24px 0 0",
            background: "#ffffff",
            color: "#0f172a",
          }}
        >
          {/* With a cover photo the head of the page is the photo's: a label on its corner. */}
          {report.coverPhoto && (
            <ReportNumber color="#0f172a" size={14} style={{ top: 14, left: 28, zIndex: 1, padding: "6px 12px", background: "#ffffff", borderRadius: 6 }} />
          )}
          {report.coverPhoto && (
            <img
              src={report.coverPhoto}
              alt="cover"
              width={698}
              height={400}
              style={{ width: "100%", height: 400, display: "block" }}
            />
          )}
          <div data-pdf-no-break="" style={{
            position: "relative",
            padding: "24px 28px",
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: "16px 28px",
            fontSize: 15,
            background: "#f1f5f9",
            border: "1px solid #e2e8f0",
          }}>
            {!report.coverPhoto && <ReportNumber color={surveyConfig.color} style={{ top: 5, left: 28 }} />}
            <Field label="שם המקום / העסק" value={report.placeName} />
            <Field label="שם הלקוח" value={report.clientName} />
            {isAccessibilityType && (
              <Field label="הסמכות הדוח" value={accessibilityScopeLabel(accessibilityScopeOf(report))} />
            )}
            <Field label="כתובת" value={report.address} />
            <Field label="תאריך הסקר" value={formatHebrewDate(report.surveyDate)} />
            {report.surveyType === "general_safety" && report.safetyValidUntil && (
              <Field label="תוקף האישור" value={formatValidUntil(report.safetyValidUntil)} />
            )}
            {report.surveyType !== "general_safety" && report.buildingType && (
              <Field
                label="סוג הבניין"
                value={
                  report.buildingType === "existing_public" ? "בניין ציבורי קיים" :
                  report.buildingType === "new_public" ? "בניין ציבורי חדש" :
                  report.buildingTypeOther || "אחר"
                }
              />
            )}
          </div>
        </div>
      </section>

      {/* CONSULTANT PAGE */}
      <section style={{ padding: "48px", background: "#fff" }}>
        {/* Fixed introduction */}
        {fmt.fixedIntroduction && (
          <div style={{ fontSize: 14, lineHeight: 1.8, color: "#334155", whiteSpace: "pre-wrap" }}>
            {fmt.fixedIntroduction}
          </div>
        )}

        <div style={{ marginTop: fmt.fixedIntroduction ? 28 : 0 }}>
          <PageHeader title="פרטי בעל המקצוע" company={settings.companyName} accentColor={surveyConfig.color} />
        </div>

        <div
          data-pdf-no-break=""
          style={{
            marginTop: 24,
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: "18px 28px",
            fontSize: 15,
            background: "#f1f5f9",
            border: "1px solid #e2e8f0",
            borderRadius: 14,
            padding: 24,
          }}
        >
          <Field label="חברה" value={settings.companyName} dark />
          <Field label="שם בעל המקצוע" value={fmt.professionalName || settings.consultantName} dark />
          {roleLine && <Field label="תפקיד / הסמכה" value={roleLine} dark />}

          {licNum && <Field label="מספר רישיון" value={licNum} dark />}
          <Field label="טלפון" value={settings.phone} dark />
          <Field label='דוא"ל' value={settings.email} dark />
          <Field label="כתובת המשרד" value={settings.address} dark />
        </div>


      </section>

      {/* CHECKLIST PAGE(S) */}
      <section style={{ padding: "48px", background: "#fff" }}>
        {/* The heading only when there is something under it.
            A survey whose items are all documentation has no findings, and
            this printed as a title, a rule and then a gap — which to a
            client reads as a section that went missing, not as one that was
            never needed. */}
        {reportFindings.length > 0 && (
        <>
        <PageHeader title="חוות דעת מקצועית" company={settings.companyName} accentColor={surveyConfig.color} />

        <div style={{ marginTop: 24, display: "flex", flexDirection: "column", gap: 14 }}>
          {hasPriorities
            ? PRIORITY_GROUPS.flatMap(({ priority, label, color, bg, border }) => {
                const groupItems = reportFindings.filter(i => i.priority === priority);
                if (groupItems.length === 0) return [];
                return [
                  <div
                    key={`group-${String(priority ?? "none")}`}
                    data-pdf-keep-with-next="" style={{ padding: "10px 18px", background: bg, border: `2px solid ${border}`, borderRadius: 10, display: "flex", alignItems: "center", gap: 10, marginBottom: -4 }}
                  >
                    <div style={{ width: 14, height: 14, borderRadius: "50%", background: color, flexShrink: 0 }} />
                    <span style={{ fontSize: 16, fontWeight: 800, color }}>{label}</span>
                    <span style={{ fontSize: 13, color: "#64748b", marginRight: "auto" }}>({groupItems.length} ממצאים)</span>
                  </div>,
                  ...groupItems.map(item => renderItem(item, reportFindings.indexOf(item))),
                ];
              })
            : reportFindings.map((item, idx) => renderItem(item, idx))
          }
        </div>
        </>
        )}

        {/* What was photographed to describe the place, not to report a fault. */}
        {reportDocumentation.length > 0 && (
          <div style={{ marginTop: 32 }}>
            <PageHeader title="תיעוד המקום" company={settings.companyName} accentColor={surveyConfig.color} />
            <div style={{ marginTop: 20, display: "flex", flexDirection: "column", gap: 14 }}>
              {reportDocumentation.map((item, idx) => renderDocumentation(item, idx))}
            </div>
          </div>
        )}

        {/* Fencing instruction — general_safety, only when its box was
            ticked. Taken over from the risk survey, with its wording. */}
        {report.surveyType === "general_safety" && safetyFencing.enabled && safetyFencing.text.trim().length > 0 && (
          <div data-pdf-no-break="" style={{ marginTop: 32, border: "2px solid #1e3a8a", borderRadius: 14, padding: "20px 24px", backgroundColor: "#f0f4ff", pageBreakInside: "avoid" }}>
            <h3 style={{ margin: "0 0 10px", fontSize: 17, fontWeight: 800, color: "#1e3a8a" }}>הנחיה לעניין הגדרות</h3>
            <div style={{ fontSize: 13, lineHeight: 1.8, color: "#1e293b", whiteSpace: "pre-wrap" }}>{safetyFencing.text}</div>
          </div>
        )}

        {/* Disclaimer clauses — general_safety. Each clause is kept whole
            rather than the block: the eight of them are long, and a block
            that may not be split is one that can be pushed off the page or
            cut. A clause always fits, so every one of them prints in full. */}
        {report.surveyType === "general_safety" && safetyClauseList.length > 0 && (
          <div style={{ marginTop: 32, border: "2px solid #1e3a8a", borderRadius: 14, padding: "20px 24px", backgroundColor: "#f0f4ff" }}>
            <h3 data-pdf-no-break="" style={{ margin: "0 0 14px", fontSize: 17, fontWeight: 800, color: "#1e3a8a" }}>הערות וסייגים</h3>
            <div style={{ direction: "rtl" }}>
              {safetyClauseList.map((clause, idx) => (
                <div key={idx} data-pdf-no-break="" style={{ display: "flex", alignItems: "flex-start", marginBottom: 6, gap: 8 }}>
                  <span style={{ flexShrink: 0, fontWeight: 700, minWidth: 22, textAlign: "right", fontSize: 13, color: "#1e293b" }}>{idx + 1}.</span>
                  <span style={{ flex: 1, fontSize: 13, lineHeight: 1.8, color: "#1e293b" }}>{clause}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Required approvals — general_safety only */}
        {report.surveyType === "general_safety" && (report.requiredApprovals?.length ?? 0) > 0 && (
          <div data-pdf-no-break="" style={{ marginTop: 32, border: "2px solid #1e3a8a", borderRadius: 14, padding: "20px 24px", backgroundColor: "#f0f4ff", pageBreakInside: "avoid" }}>
            <h3 style={{ margin: "0 0 12px", fontSize: 17, fontWeight: 800, color: "#1e3a8a" }}>אישורים נדרשים</h3>
            <div style={{ direction: "rtl", fontSize: 14, border: "1px solid #1e3a8a", borderRadius: 6, overflow: "hidden" }}>
              <div style={{ display: "flex", backgroundColor: "#1e3a8a", color: "#ffffff", fontWeight: 700 }}>
                <div style={{ flex: 1, padding: "8px 12px", textAlign: "right" }}></div>
                <div style={{ width: 80, padding: "8px 12px", textAlign: "center", borderRight: "1px solid rgba(255,255,255,0.3)" }}>נדרש</div>
              </div>
              {(report.requiredApprovals ?? []).map((a, i) => (
                <div key={i} style={{ display: "flex", backgroundColor: i % 2 === 0 ? "#ffffff" : "#f8fafc", borderTop: "1px solid #cbd5e1" }}>
                  <div style={{ flex: 1, padding: "9px 12px" }}>{a}</div>
                  <div style={{ width: 80, padding: "9px 12px", textAlign: "center", borderRight: "1px solid #cbd5e1" }}>
                    <span style={{ display: "inline-block", width: 14, height: 14, backgroundColor: "#1e3a8a", borderRadius: 3 }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Opinion summary */}
        {report.accessibilityComplianceStatus && (
          <div data-pdf-no-break="" style={{ marginTop: 32, border: "2px solid #1e3a8a", borderRadius: 14, padding: "20px 24px", backgroundColor: "#f0f4ff", pageBreakInside: "avoid" }}>
            <h3 style={{ margin: "0 0 12px", fontSize: 17, fontWeight: 800, color: "#1e3a8a" }}>
              {report.surveyType === "general_safety" ? "סיכום ממצאי הבדיקה:" : "סיכום חוות הדעת:"}
            </h3>
            {report.surveyType === "general_safety" ? (
              <div style={{ marginTop: 8 }}>
                {[
                  { value: "yes", label: "המקום נמצא בטיחותי - האישור מותנה בהמצאת האישורים הנדרשים", selectedBg: "#dcfce7", selectedColor: "#15803d", selectedBorder: "#16a34a" },
                  { value: "safe", label: "המקום נמצא בטיחותי !", selectedBg: "#dcfce7", selectedColor: "#15803d", selectedBorder: "#16a34a" },
                  { value: "no", label: "לאחר טיפול בליקויים יש לזמן ביקורת נוספת", selectedBg: "#fee2e2", selectedColor: "#b91c1c", selectedBorder: "#dc2626" },
                ].map(({ value, label, selectedBg, selectedColor, selectedBorder }, idx) => {
                  const selected = report.accessibilityComplianceStatus === value;
                  return (
                    <div key={value} style={{ display: "flex", alignItems: "center", gap: 12, padding: "11px 14px", marginTop: idx > 0 ? 8 : 0, border: `2px solid ${selected ? selectedBorder : "#cbd5e1"}`, backgroundColor: selected ? selectedBg : "#ffffff", borderRadius: 8 }}>
                      <span style={{ display: "inline-block", width: 16, height: 16, borderRadius: "50%", border: `2px solid ${selected ? selectedColor : "#94a3b8"}`, backgroundColor: selected ? selectedColor : "#ffffff", flexShrink: 0 }} />
                      <span style={{ fontSize: 15, fontWeight: 700, color: selected ? selectedColor : "#64748b" }}>{label}</span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <>
                <p style={{ margin: 0, fontSize: 15, color: "#0f172a", lineHeight: 1.7 }}>
                  האם בוצעו כל ההוראות החלות לפי התקנות?
                </p>
                <div style={{ marginTop: 14, display: "flex", gap: 16 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 16, fontWeight: 700, color: report.accessibilityComplianceStatus === "yes" ? "#15803d" : "#6b7280" }}>
                    <span style={{ display: "inline-block", width: 20, height: 20, borderRadius: "50%", border: `2px solid ${report.accessibilityComplianceStatus === "yes" ? "#15803d" : "#d1d5db"}`, backgroundColor: report.accessibilityComplianceStatus === "yes" ? "#15803d" : "transparent", flexShrink: 0 }} />
                    כן
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 16, fontWeight: 700, color: report.accessibilityComplianceStatus === "no" ? "#b91c1c" : "#6b7280" }}>
                    <span style={{ display: "inline-block", width: 20, height: 20, borderRadius: "50%", border: `2px solid ${report.accessibilityComplianceStatus === "no" ? "#b91c1c" : "#d1d5db"}`, backgroundColor: report.accessibilityComplianceStatus === "no" ? "#b91c1c" : "transparent", flexShrink: 0 }} />
                    לא
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* CLOSING: general notes + professional sign-off */}
        {(report.generalNotes || fmt.professionalName || settings.consultantName || closingStamps.length > 0) && (
          <div style={{ marginTop: 40, pageBreakInside: "avoid" }}>
            {report.generalNotes && (
              <>
                <h3 data-pdf-no-break="" style={{ margin: "0 0 8px", fontSize: 18, color: "#1e3a8a" }}>הערות כלליות</h3>
                <div data-pdf-no-break="" style={{ whiteSpace: "pre-wrap", lineHeight: 1.7, background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 12, padding: 16, fontSize: 14, marginBottom: 32 }}>
                  {report.generalNotes}
                </div>
              </>
            )}

            {totalCost > 0 && (
              <div
                style={{
                  marginBottom: 32,
                  background: surveyConfig.color,
                  color: "#fff",
                  borderRadius: 14,
                  overflow: "hidden",
                  fontSize: 16,
                }}
              >
                {report.items.filter((i) => i.includeInCost && (Number(i.estimatedCost) || 0) > 0).map((item, idx, arr) => (
                  <div
                    key={item.id}
                    // The last line stays with the total under it, so the total never opens a sheet alone.
                    data-pdf-keep-with-next={idx === arr.length - 1 ? "" : undefined}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      padding: "10px 20px",
                      borderBottom: idx < arr.length - 1 ? "1px solid rgba(255,255,255,0.2)" : undefined,
                      fontSize: 14,
                      gap: 12,
                    }}
                  >
                    <span style={{ opacity: 0.85, flex: 1 }}>{item.title || `ממצא ${idx + 1}`}</span>
                    {(item.quantity ?? 1) > 1 && (
                      <span style={{ opacity: 0.7, whiteSpace: "nowrap", fontSize: 12 }}>
                        {formatCurrency(item.estimatedCost)} × {item.quantity}
                      </span>
                    )}
                    <span style={{ fontWeight: 600, whiteSpace: "nowrap" }}>{formatCurrency(itemTotal(item))}</span>
                  </div>
                ))}
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    padding: "14px 20px",
                    borderTop: "2px solid rgba(255,255,255,0.35)",
                  }}
                >
                  <span style={{ opacity: 0.9 }}>אומדן עלות תיקונים כולל</span>
                  <strong style={{ fontSize: 22 }}>{formatCurrency(totalCost)}</strong>
                </div>
              </div>
            )}

            {/* The sign-off moves as one: its heading used to be left at the
                foot of a sheet with the name and the stamp on the next. */}
            <div data-pdf-no-break="">
            <h3 style={{ margin: "0 0 12px", fontSize: 18, color: "#1e3a8a" }}>פרטי עורך הדוח</h3>
            <div style={{ fontSize: 14, color: "#334155", lineHeight: 2 }}>
              {(fmt.professionalName || settings.consultantName) && (
                <div><strong>שם:</strong> {fmt.professionalName || settings.consultantName}</div>
              )}
              {roleLine && (
                <div><strong>תפקיד / הסמכה:</strong> {roleLine}</div>
              )}
              {licNum && (
                <div><strong>מספר רישיון:</strong> {licNum}</div>
              )}

            </div>

            <div style={{ marginTop: 28, display: "flex", justifyContent: "flex-start", gap: 48, alignItems: "flex-end" }}>
              <div>
                {closingStamps.length > 0 ? (
                  <div style={{ display: "flex", gap: 16, alignItems: "flex-end" }}>
                    {closingStamps.map((src) => (
                      <img
                        key={src}
                        src={src}
                        alt="חתימה" data-pdf-crisp=""
                        style={{ maxHeight: 64, height: "auto", maxWidth: 200, display: "block" }}
                        crossOrigin="anonymous"
                      />
                    ))}
                  </div>
                ) : (
                  <div style={{ height: 64, width: 200, borderBottom: "1px solid #94a3b8" }} />
                )}
                <div style={{ fontSize: 12, color: "#64748b", marginTop: 4 }}>
                  {sigName || "חתימת בעל המקצוע"}
                  {report.signatureDate ? ` • ${report.signatureDate}` : ""}
                </div>
              </div>
            </div>
            </div>
          </div>
        )}

        <div style={{ marginTop: 36, paddingTop: 16, borderTop: "1px solid #e2e8f0", display: "flex", justifyContent: "space-between", fontSize: 12, color: "#64748b" }}>
          <span>{settings.companyName}</span>
          <span>הופק בתאריך {formatHebrewDate(new Date().toISOString().slice(0, 10))}</span>
        </div>
      </section>
    </div>
  );
});

PrintableReport.displayName = "PrintableReport";

function Field({ label, value, dark }: { label: string; value?: string; dark?: boolean }) {
  return (
    <div>
      <div style={{ fontSize: 11, color: dark ? "#475569" : "#64748b", letterSpacing: 1 }}>{label}</div>
      <div style={{ fontSize: 16, fontWeight: 600, marginTop: 2 }}>{value || "—"}</div>
    </div>
  );
}

/**
 * A section heading in the printed report.
 *
 * data-pdf-no-break, because without it a page boundary could land inside
 * the heading itself: "חוות דעת מקצועית" came out with its top half on one
 * page and its underline on the next.
 */
function PageHeader({ title, company, accentColor }: { title: string; company: string; accentColor?: string }) {
  return (
    <div data-pdf-no-break="" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: `3px solid ${accentColor ?? "#2563eb"}`, paddingBottom: 12 }}>
      <h2 style={{ margin: 0, fontSize: 28, color: "#1e3a8a", fontWeight: 800 }}>{title}</h2>
      <div style={{ fontSize: 13, color: "#64748b" }}>{company}</div>
    </div>
  );
}


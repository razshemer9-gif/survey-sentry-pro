import { useNavigate, useParams } from "react-router-dom";
import { ArrowRight, Save } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { PhotoPicker } from "@/components/PhotoPicker";
import { Group, GroupHeader, Row, RowInput } from "@/components/settings/Rows";
import { useSettings } from "@/hooks/use-settings";
import { LICENSE_TYPES, SETTINGS_TYPES, WELFARE_QUALIFICATIONS, labelForType } from "@/lib/settings-types";
import { ELEMENT_STABILITY_DEFAULT_TERMS } from "@/lib/element-stability";
import { SurveyReportFormat, SurveyType } from "@/lib/types";

/**
 * One survey type's settings.
 *
 * What a type carries is small — a stamp, the capacity it is signed in, the
 * licence number where its report prints one, and for a few of them a handful
 * of particulars (טופס 8's two registrations among them). The report title
 * and fixed introduction that used to sit here were never filled in by
 * anybody and are gone; the printed report falls back to its defaults.
 */
export default function SettingsType() {
  const navigate = useNavigate();
  const { type } = useParams<{ type: string }>();
  const { settings, setSettings, formatFor, patchFormat, save, saving } = useSettings();

  const known = SETTINGS_TYPES.some((t) => t.id === type);
  if (!known) {
    navigate("/settings", { replace: true });
    return null;
  }
  const id = type as SurveyType;
  if (!settings) return null;

  const fmt = formatFor(id);
  const upd = (patch: Partial<SurveyReportFormat>) => patchFormat(id, patch);
  // Values held once on the account rather than per type — the registrations
  // and the years of experience — written from the one type that prints them.
  const setAccount = (patch: Partial<typeof settings>) => setSettings((prev) => prev && { ...prev, ...patch });

  return (
    <AppShell>
      <header className="brand-gradient safe-top px-5 pb-5 pt-4 text-white shadow-elev">
        <button
          onClick={() => navigate("/settings")}
          aria-label="חזרה להגדרות"
          className="toolbar-action toolbar-action-primary grid h-10 w-10 place-items-center rounded-full transition-colors active:scale-95"
        >
          <ArrowRight className="h-5 w-5" />
        </button>
        <h1 className="mt-3 text-2xl font-extrabold">{labelForType(id)}</h1>
      </header>

      <div className="space-y-1 px-4 pb-10 pt-5" dir="rtl">
        {/* The stamp every report of this type is signed with. טופס 8 has no
            block of its own and falls back to the first one set, so this is
            the only setting it has ever needed. */}
        <Group className="p-4">
          <p className="pb-2 text-[15px]">חתימה וחותמת</p>
          <PhotoPicker
            value={fmt.signatureImage}
            onChange={(u) => upd({ signatureImage: u || undefined })}
            aspect="video"
            label="העלה חתימה וחותמת"
          />
          {fmt.signatureImage && (
            <Button
              onClick={() => upd({ signatureImage: undefined })}
              variant="outline" size="sm"
              className="mt-2 w-full text-destructive hover:bg-destructive/10"
            >
              הסר
            </Button>
          )}
        </Group>

        {/* Two registrations, one person. טופס 8 prints both, three times
            over — in the expert's table, beside the signature, and in the
            details table — and no other report prints either. */}
        {id === "accessibility_form_8" && (
          <>
            <GroupHeader>מורשה נגישות — פנקס הרשם</GroupHeader>
            <Group>
              <Row label='מתו"ס'>
                <RowInput value={settings.accessibilityMatosRegistration ?? ""}
                  onChange={(v) => setAccount({ accessibilityMatosRegistration: v || undefined })} dir="ltr" />
              </Row>
              <Row label='שם הפנקס — מתו"ס'>
                <RowInput value={settings.accessibilityMatosRegistry ?? ""}
                  onChange={(v) => setAccount({ accessibilityMatosRegistry: v || undefined })} />
              </Row>
              <Row label="שירות">
                <RowInput value={settings.accessibilityServiceRegistration ?? ""}
                  onChange={(v) => setAccount({ accessibilityServiceRegistration: v || undefined })} dir="ltr" />
              </Row>
              <Row label="שם הפנקס — שירות">
                <RowInput value={settings.accessibilityServiceRegistry ?? ""}
                  onChange={(v) => setAccount({ accessibilityServiceRegistry: v || undefined })} />
              </Row>
            </Group>
          </>
        )}

        {id !== "accessibility_form_8" && (
          <>
            <GroupHeader>בדוח</GroupHeader>
            <Group>
              <Row label="תפקיד / הסמכה">
                <RowInput
                  value={fmt.professionalRole ?? ""}
                  onChange={(v) => upd({ professionalRole: v || undefined })}
                  placeholder='מורשה נגישות מתו"ס'
                />
              </Row>
              {/* Only the layouts that print it. An account that filled the
                  old, shared box still prints that value; it shows here as
                  the placeholder until this type is given its own. */}
              {LICENSE_TYPES.includes(id) && (
                <Row label="מספר רישיון">
                  <RowInput
                    value={fmt.licenseNumber ?? ""}
                    onChange={(v) => upd({ licenseNumber: v || undefined })}
                    placeholder={settings.license || undefined}
                    dir="ltr"
                  />
                </Row>
              )}
            </Group>
          </>
        )}

        {id === "welfare_inspection" && (
          <>
            <GroupHeader>עורך המבדק</GroupHeader>
            <Group>
              <Row label="מספר תעודת רישום">
                <RowInput
                  value={fmt.welfareRegistrationNum ?? ""}
                  onChange={(v) => upd({ welfareRegistrationNum: v || undefined })}
                  dir="ltr"
                />
              </Row>
              {/* One value on the account — only this form asks for it. */}
              <Row label="שנות ותק">
                <RowInput
                  value={settings.yearsExperience ?? ""}
                  onChange={(v) => setAccount({ yearsExperience: v || undefined })}
                  dir="ltr" inputMode="numeric" placeholder="10"
                />
              </Row>
            </Group>
            <GroupHeader>הגדרת הכשירות</GroupHeader>
            <Group className="p-2">
              {(Object.entries(WELFARE_QUALIFICATIONS) as [keyof typeof WELFARE_QUALIFICATIONS, string][]).map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => upd({ welfareQualification: fmt.welfareQualification === v ? undefined : v })}
                  className={[
                    "mb-1 w-full rounded-lg px-3 py-2.5 text-right text-[15px] transition-colors last:mb-0",
                    fmt.welfareQualification === v
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:bg-muted",
                  ].join(" ")}
                >
                  {label}
                </button>
              ))}
            </Group>
          </>
        )}

        {id === "element_stability" && (
          <>
            <GroupHeader>הדוח</GroupHeader>
            <Group>
              {([
                { key: "showFooter", label: "הצג Footer בכל עמוד" },
                { key: "showSignature", label: "הצג חתימה וחותמת בעמוד האחרון" },
              ] as const).map(({ key, label }) => (
                <Row key={key} label={label}>
                  <input
                    type="checkbox"
                    checked={fmt[key] !== false}
                    onChange={(e) => upd({ [key]: e.target.checked } as Partial<SurveyReportFormat>)}
                    className="h-5 w-5 accent-primary"
                  />
                </Row>
              ))}
              <Row label='נוסח "יציבים"'>
                <RowInput
                  value={fmt.resultStableText ?? ""}
                  onChange={(v) => upd({ resultStableText: v || undefined })}
                  placeholder="המתקנים נמצאו יציבים"
                />
              </Row>
              <Row label='נוסח "לא יציבים"'>
                <RowInput
                  value={fmt.resultUnstableText ?? ""}
                  onChange={(v) => upd({ resultUnstableText: v || undefined })}
                  placeholder="המתקנים נמצאו לא יציבים"
                />
              </Row>
            </Group>

            <GroupHeader>תמונת Footer</GroupHeader>
            <Group className="p-4">
              <PhotoPicker value={fmt.footerImage} onChange={(u) => upd({ footerImage: u || undefined })} label="העלה תמונת Footer" />
              {fmt.footerImage && (
                <Button onClick={() => upd({ footerImage: undefined })} variant="outline" size="sm"
                  className="mt-2 w-full text-destructive hover:bg-destructive/10">הסר</Button>
              )}
            </Group>

            <GroupHeader>רשימת התנאים — ברירת מחדל לדוחות חדשים</GroupHeader>
            <Group className="space-y-2 p-3">
              <p className="text-xs text-muted-foreground">התו {"{validUntil}"} יוחלף בתאריך התוקף שיוזן בדוח.</p>
              {(() => {
                const terms = fmt.stabilityTermsDefault ?? [...ELEMENT_STABILITY_DEFAULT_TERMS];
                const setTerms = (n: string[]) => upd({ stabilityTermsDefault: n });
                return (
                  <>
                    {terms.map((t, i) => (
                      <div key={i} className="flex items-start gap-1.5">
                        <span className="w-4 shrink-0 pt-2 text-xs font-bold text-muted-foreground">{i + 1}.</span>
                        <Textarea
                          value={t}
                          onChange={(e) => { const n = [...terms]; n[i] = e.target.value; setTerms(n); }}
                          rows={2} className="flex-1 text-sm" dir="rtl" style={{ unicodeBidi: "plaintext" }}
                        />
                        <div className="flex flex-col gap-0.5 pt-1">
                          <button type="button" aria-label="העבר למעלה" disabled={i === 0}
                            onClick={() => { const n = [...terms]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; setTerms(n); }}
                            className="text-xs text-muted-foreground hover:text-foreground disabled:opacity-30">▲</button>
                          <button type="button" aria-label="העבר למטה" disabled={i === terms.length - 1}
                            onClick={() => { const n = [...terms]; [n[i + 1], n[i]] = [n[i], n[i + 1]]; setTerms(n); }}
                            className="text-xs text-muted-foreground hover:text-foreground disabled:opacity-30">▼</button>
                          <button type="button" aria-label="מחק סעיף"
                            onClick={() => setTerms(terms.filter((_, j) => j !== i))}
                            className="text-xs text-muted-foreground hover:text-destructive">✕</button>
                        </div>
                      </div>
                    ))}
                    <div className="flex gap-2">
                      <button type="button" onClick={() => setTerms([...terms, ""])}
                        className="flex-1 rounded-lg border border-dashed border-border py-2 text-xs font-semibold text-muted-foreground hover:border-primary/50 hover:text-primary">+ הוסף סעיף</button>
                      <button type="button" onClick={() => upd({ stabilityTermsDefault: undefined })}
                        className="rounded-lg px-3 py-2 text-xs text-muted-foreground underline hover:text-primary">שחזר מקורי</button>
                    </div>
                  </>
                );
              })()}
            </Group>
          </>
        )}

        <Button onClick={() => save()} disabled={saving} className="mt-5 h-12 w-full gap-2 rounded-xl text-base font-bold">
          <Save className="h-4 w-4" />
          {saving ? "שומר..." : "שמור"}
        </Button>
      </div>
    </AppShell>
  );
}

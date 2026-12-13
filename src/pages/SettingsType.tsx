import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { RotateCcw, Save } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { AutoTextarea } from "@/components/AutoTextarea";
import { PhotoPicker } from "@/components/PhotoPicker";
import { Row, RowInput } from "@/components/settings/Rows";
import { ChoiceGroup, Hint, PageHeader, Section, SectionAction } from "@/components/ds";
import { useSettings } from "@/hooks/use-settings";
import { hasSettingsScreen, LICENSE_TYPES, SETTINGS_TYPES, labelForType, usesCredentials } from "@/lib/settings-types";
import { ELEMENT_STABILITY_DEFAULT_TERMS } from "@/lib/element-stability";
import { BUS_STOP_DEFAULT_REGULATION, BUS_STOP_DEFAULT_REQUIREMENTS, BusStopRequirement } from "@/lib/bus-stop";
import { SurveyReportFormat, SurveyType } from "@/lib/types";

/**
 * One survey type's settings.
 *
 * What a type carries is small — a stamp, and for the forms that are not the
 * company's own the capacity it is signed in and the licence number where
 * the form prints one, and for a few of them a handful of particulars
 * (טופס 8's two registrations among them). Only the owner reaches this
 * screen, for his own account or for an employee's. The report title
 * and fixed introduction that used to sit here were never filled in by
 * anybody and are gone; the printed report falls back to its defaults.
 */
export default function SettingsType() {
  const navigate = useNavigate();
  // userId: the employee whose settings the owner is editing; none = his own.
  const { type, userId } = useParams<{ type: string; userId?: string }>();
  const { settings, setSettings, formatFor, patchFormat, save, saving, loadFailed } = useSettings(userId);
  const back = userId ? `/admin/users/${userId}/settings` : "/settings";
  // טופס 8: the second stamp's picker, opened by its button before one is set.
  const [addingExtraStamp, setAddingExtraStamp] = useState(false);

  const known = hasSettingsScreen(type);
  if (!known) {
    navigate(back, { replace: true });
    return null;
  }
  const id = type as SurveyType;
  if (loadFailed) {
    return (
      <AppShell>
        <PageHeader title={labelForType(id)} onBack={() => navigate(back)} backLabel="חזרה להגדרות" />
        <p className="px-4 pt-10 text-center text-sm text-muted-foreground" dir="rtl">
          ההגדרות של העובד לא נטענו. בדוק את החיבור ונסה שוב.
        </p>
      </AppShell>
    );
  }
  if (!settings) return null;

  const fmt = formatFor(id);
  const upd = (patch: Partial<SurveyReportFormat>) => patchFormat(id, patch);
  // Values held once on the account rather than per type — the registrations
  // and the years of experience — written from the one type that prints them.
  const setAccount = (patch: Partial<typeof settings>) => setSettings((prev) => prev && { ...prev, ...patch });

  return (
    <AppShell>
      <PageHeader title={labelForType(id)} subtitle={userId ? settings.consultantName || undefined : undefined}
        onBack={() => navigate(back)} backLabel="חזרה להגדרות" />

      <div className="ds-stack px-4 pb-10 pt-4" dir="rtl">
        {/* The stamp every report of this type is signed with. טופס 8 has no
            block of its own and falls back to the first one set, so this is
            the only setting it has ever needed. */}
        <Section title="חתימה וחותמת" bodyClassName="space-y-2">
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
              className="w-full text-destructive hover:bg-destructive/10"
            >
              הסר
            </Button>
          )}
        </Section>

        {/* טופס 8 may be signed with a second stamp, printed beside the first
            on both forms (טופס 8 and its event variant). */}
        {id === "accessibility_form_8" && (fmt.extraSignatureImage || addingExtraStamp ? (
          <Section title="חותמת נוספת" bodyClassName="space-y-2">
            <PhotoPicker
              value={fmt.extraSignatureImage}
              onChange={(u) => upd({ extraSignatureImage: u || undefined })}
              aspect="video"
              label="העלה חותמת נוספת"
            />
            <Button
              onClick={() => { upd({ extraSignatureImage: undefined }); setAddingExtraStamp(false); }}
              variant="outline" size="sm"
              className="w-full text-destructive hover:bg-destructive/10"
            >
              הסר
            </Button>
            <Hint>מודפסת בטופס לצד החותמת הראשונה.</Hint>
          </Section>
        ) : (
          <button type="button" onClick={() => setAddingExtraStamp(true)}
            className="w-full rounded-md border border-dashed border-border py-2.5 text-sm font-semibold text-muted-foreground hover:border-primary/50 hover:text-primary">
            + הוסף חותמת נוספת
          </button>
        ))}

        {/* בקר בטיחות: the logo at the top of the report. Copied into a
            report when it is created, and changeable there at the bottom. */}
        {id === "safety_controller" && (
          <Section title="לוגו" bodyClassName="space-y-2">
            <PhotoPicker
              value={fmt.companyLogo}
              onChange={(u) => upd({ companyLogo: u || undefined })}
              aspect="video"
              label="העלה לוגו"
            />
            {fmt.companyLogo && (
              <Button
                onClick={() => upd({ companyLogo: undefined })}
                variant="outline" size="sm"
                className="w-full text-destructive hover:bg-destructive/10"
              >
                הסר
              </Button>
            )}
            <Hint>מודפס בראש כל דוח חדש. אפשר להחליף אותו גם בתוך הדוח עצמו.</Hint>
          </Section>
        )}

        {/* Two registrations, one person. טופס 8 prints both, three times
            over — in the expert's table, beside the signature, and in the
            details table — and no other report prints either. */}
        {id === "accessibility_form_8" && (
          <>
            <Section title="מורשה נגישות — פנקס הרשם" flush>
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
            </Section>
          </>
        )}

        {/* סקר נגישות תחנות אוטובוס: everything the stops' reports share.
            The inspector's name, telephone and e-mail are the person's own
            and come from הגדרות; only what this survey adds to them is here.
            It is the company's own template, so no registration is asked. */}
        {id === "bus_stop_accessibility" && (() => {
          const reqs: BusStopRequirement[] = fmt.busStopRequirementsDefault ?? BUS_STOP_DEFAULT_REQUIREMENTS.map((r) => ({ ...r }));
          const setReqs = (n: BusStopRequirement[]) => upd({ busStopRequirementsDefault: n });
          const setReq = (i: number, patch: Partial<BusStopRequirement>) =>
            setReqs(reqs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
          const move = (i: number, d: -1 | 1) => {
            const n = [...reqs];
            [n[i], n[i + d]] = [n[i + d], n[i]];
            setReqs(n);
          };
          return (
            <>
              <Hint>
                השם, הטלפון והדוא״ל נלקחים מפרטי העובד בהגדרות, והכתובת מפרטי החברה.
              </Hint>

              <Section
                title="נוסח התקנות (מתחת לכותרת)"
                actions={fmt.busStopRegulation
                  ? <SectionAction icon={RotateCcw} onClick={() => upd({ busStopRegulation: undefined })}>שחזר מקורי</SectionAction>
                  : undefined}
              >
                <Textarea
                  value={fmt.busStopRegulation ?? BUS_STOP_DEFAULT_REGULATION}
                  onChange={(e) => upd({ busStopRegulation: e.target.value })}
                  rows={2} className="text-sm" dir="rtl"
                />
              </Section>

              <Section
                title="סעיפי הבדיקה לדוחות חדשים"
                bodyClassName="space-y-2"
                actions={<SectionAction icon={RotateCcw} onClick={() => upd({ busStopRequirementsDefault: undefined })}>שחזר מקורי</SectionAction>}
              >
                <Hint>כל תחנה נבדקת מול הסעיפים האלה. שינוי כאן חל על דוחות שייפתחו מעכשיו — דוח קיים שומר את הסעיפים שאיתם נפתח.</Hint>
                {reqs.map((r, i) => (
                  <div key={i} className="space-y-1.5 rounded-xl border border-border bg-background p-2.5">
                    <div className="flex items-center gap-1.5">
                      <span className="w-5 shrink-0 text-xs font-bold text-muted-foreground">{i + 1}.</span>
                      <Input
                        value={r.title}
                        onChange={(e) => setReq(i, { title: e.target.value })}
                        placeholder="נושא"
                        className="h-9 flex-1 text-sm font-semibold"
                      />
                      <button type="button" aria-label="העבר למעלה" disabled={i === 0} onClick={() => move(i, -1)}
                        className="px-1 text-xs text-muted-foreground hover:text-foreground disabled:opacity-30">▲</button>
                      <button type="button" aria-label="העבר למטה" disabled={i === reqs.length - 1} onClick={() => move(i, 1)}
                        className="px-1 text-xs text-muted-foreground hover:text-foreground disabled:opacity-30">▼</button>
                      <button type="button" aria-label="מחק סעיף" onClick={() => setReqs(reqs.filter((_, j) => j !== i))}
                        className="px-1 text-xs text-muted-foreground hover:text-destructive">✕</button>
                    </div>
                    <AutoTextarea
                      value={r.check}
                      onChange={(e) => setReq(i, { check: e.target.value })}
                      placeholder="אופן הבדיקה"
                      rows={2} className="text-sm" dir="rtl" style={{ unicodeBidi: "plaintext" }}
                    />
                    <AutoTextarea
                      value={r.requirement}
                      onChange={(e) => setReq(i, { requirement: e.target.value })}
                      placeholder="הדרישה מהחוק"
                      rows={2} className="text-sm" dir="rtl" style={{ unicodeBidi: "plaintext" }}
                    />
                  </div>
                ))}
                <button type="button" onClick={() => setReqs([...reqs, { title: "", check: "", requirement: "" }])}
                  className="w-full rounded-md border border-dashed border-border py-2 text-xs font-semibold text-muted-foreground hover:border-primary/50 hover:text-primary">+ הוסף סעיף</button>
              </Section>
            </>
          );
        })()}

        {/* Only the forms that are not the company's own: on ours the stamp
            carries the role, the certification and the licence number. */}
        {id !== "accessibility_form_8" && usesCredentials(id) && (
          <>
            <Section title="בדוח" flush>
              <Row label="תפקיד / הסמכה">
                <RowInput
                  value={fmt.professionalRole ?? ""}
                  onChange={(v) => upd({ professionalRole: v || undefined })}
                  placeholder={id === "welfare_inspection" ? "עורך מבדקים במוסדות חינוך" : 'מורשה נגישות מתו"ס'}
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
            </Section>
          </>
        )}

        {id === "welfare_inspection" && (
          <>
            <Section title="עורך המבדק" flush>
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
            </Section>
          </>
        )}

        {id === "element_stability" && (
          <>
            <Section title="הדוח" flush>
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
            </Section>

            <Section title="תמונת Footer" bodyClassName="space-y-2">
              <PhotoPicker value={fmt.footerImage} onChange={(u) => upd({ footerImage: u || undefined })} label="העלה תמונת Footer" />
              {fmt.footerImage && (
                <Button onClick={() => upd({ footerImage: undefined })} variant="outline" size="sm"
                  className="w-full text-destructive hover:bg-destructive/10">הסר</Button>
              )}
            </Section>

            <Section
              title="רשימת התנאים לדוחות חדשים"
              bodyClassName="space-y-2"
              actions={<SectionAction icon={RotateCcw} onClick={() => upd({ stabilityTermsDefault: undefined })}>שחזר מקורי</SectionAction>}
            >
              <Hint>התו {"{validUntil}"} יוחלף בתאריך התוקף שיוזן בדוח.</Hint>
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
                    <button type="button" onClick={() => setTerms([...terms, ""])}
                      className="w-full rounded-md border border-dashed border-border py-2 text-xs font-semibold text-muted-foreground hover:border-primary/50 hover:text-primary">+ הוסף סעיף</button>
                  </>
                );
              })()}
            </Section>
          </>
        )}

        <Button onClick={() => save()} disabled={saving} className="h-12 w-full gap-2 rounded-md text-base font-bold">
          <Save className="h-4 w-4" />
          {saving ? "שומר..." : "שמור"}
        </Button>
      </div>
    </AppShell>
  );
}

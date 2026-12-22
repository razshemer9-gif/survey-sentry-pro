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
import { hasSettingsScreen, LICENSE_TYPES, SETTINGS_TYPES, labelForType, settingsSourceType, usesCredentials } from "@/lib/settings-types";
import { ELEMENT_STABILITY_DEFAULT_TERMS } from "@/lib/element-stability";
import { RONIT_PROFESSIONS, RONIT_REGISTRIES, ronitConsultant } from "@/lib/ronit-farm";
import { POLICE_PROFESSIONS } from "@/lib/police-annex";
import { BUS_STOP_DEFAULT_REGULATION, BUS_STOP_DEFAULT_REQUIREMENTS, BusStopRequirement } from "@/lib/bus-stop";
import { SurveyReportFormat, SurveyType } from "@/lib/types";
import { hasTypeSigner } from "@/lib/type-signer";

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

  const known = hasSettingsScreen(type);
  if (!known) {
    navigate(back, { replace: true });
    return null;
  }
  const shown = type as SurveyType;
  // טופס 8ב opens טופס 8's settings — see settingsSourceType.
  const id = settingsSourceType(shown);
  if (loadFailed) {
    return (
      <AppShell>
        <PageHeader title={labelForType(shown)} onBack={() => navigate(back)} backLabel="חזרה להגדרות" />
        <p className="px-4 pt-10 text-center text-sm text-muted-foreground" dir="rtl">
          ההגדרות של העובד לא נטענו. בדוק את החיבור ונסה שוב.
        </p>
      </AppShell>
    );
  }
  if (!settings) return null;

  const fmt = formatFor(id);
  const upd = (patch: Partial<SurveyReportFormat>) => patchFormat(id, patch);
  const hasMatosStamp = id === "accessibility" || id === "accessibility_form_8";
  // Values held once on the account rather than per type — the registrations
  // and the years of experience — written from the one type that prints them.
  const setAccount = (patch: Partial<typeof settings>) => setSettings((prev) => prev && { ...prev, ...patch });

  return (
    <AppShell>
      <PageHeader title={labelForType(shown)} subtitle={userId ? settings.consultantName || undefined : undefined}
        onBack={() => navigate(back)} backLabel="חזרה להגדרות" />

      <div className="ds-stack px-4 pb-10 pt-4" dir="rtl">
        {shown !== id && (
          <Hint>אלה אותן הגדרות של טופס 8 — שינוי כאן משנה גם שם.</Hint>
        )}
        {/* The stamp every report of this type is signed with. טופס 8 has no
            block of its own and falls back to the first one set, so this is
            the only setting it has ever needed. */}
        <Section title={hasMatosStamp ? "חותמת נגישות שירות" : "חתימה וחותמת"} bodyClassName="space-y-2">
          <PhotoPicker
            value={fmt.signatureImage}
            onChange={(u) => upd({ signatureImage: u || undefined })}
            aspect="video"
            lineArt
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

        {/* מוס"ח, מתקן משחקים and רווחה: who signs them, in place of the
            person's own details — see lib/type-signer. */}
        {hasTypeSigner(id) && (
          <>
            <Section title="פרטי החותם בדוח" flush>
              <Row label="שם">
                <RowInput value={fmt.professionalName ?? ""} onChange={(v) => upd({ professionalName: v || undefined })} placeholder={settings.consultantName || undefined} />
              </Row>
              <Row label="חברה">
                <RowInput value={fmt.signerCompanyName ?? ""} onChange={(v) => upd({ signerCompanyName: v || undefined })} placeholder={settings.companyName || undefined} />
              </Row>
              <Row label="ת.ז.">
                <RowInput value={fmt.signerIdNumber ?? ""} onChange={(v) => upd({ signerIdNumber: v || undefined })} placeholder={settings.idNumber || undefined} dir="ltr" inputMode="numeric" />
              </Row>
              <Row label="טלפון">
                <RowInput value={fmt.signerPhone ?? ""} onChange={(v) => upd({ signerPhone: v || undefined })} placeholder={settings.phone || undefined} dir="ltr" inputMode="tel" />
              </Row>
              <Row label="דוא&quot;ל">
                <RowInput value={fmt.signerEmail ?? ""} onChange={(v) => upd({ signerEmail: v || undefined })} placeholder={settings.email || undefined} dir="ltr" inputMode="email" />
              </Row>
              <Row label="כתובת">
                <RowInput value={fmt.signerAddress ?? ""} onChange={(v) => upd({ signerAddress: v || undefined })} placeholder={settings.address || undefined} />
              </Row>
            </Section>
            <Hint>מה שממולא כאן מודפס בדוח הזה במקום הפרטים של העובד. שדה ריק: יודפסו הפרטים של העובד עצמו.</Hint>
          </>
        )}

        {/* נגישות and טופס 8: the מתו"ס stamp. A report that covers מתו"ס
            prints it, one that covers שירות prints the stamp above, one that
            covers both prints both. Set on either screen, both types use it. */}
        {hasMatosStamp && (
          <Section title='חותמת נגישות מתו"ס' bodyClassName="space-y-2">
            <PhotoPicker
              value={fmt.matosSignatureImage}
              onChange={(u) => upd({ matosSignatureImage: u || undefined })}
              aspect="video"
              label='העלה חותמת מתו"ס'
            />
            {fmt.matosSignatureImage && (
              <Button
                onClick={() => upd({ matosSignatureImage: undefined })}
                variant="outline" size="sm"
                className="w-full text-destructive hover:bg-destructive/10"
              >
                הסר
              </Button>
            )}
            <Hint>מתו"ס בלבד — רק חותמת מתו"ס. שירות בלבד — רק חותמת שירות. שניהם — שתי החותמות.</Hint>
          </Section>
        )}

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
              <Row label="שנות ותק">
                <RowInput
                  value={fmt.signerYearsExperience ?? ""}
                  onChange={(v) => upd({ signerYearsExperience: v || undefined })}
                  dir="ltr" inputMode="numeric" placeholder={settings.yearsExperience || "10"}
                />
              </Row>
            </Section>
          </>
        )}

        {/* מתקן משחקים- ת"י 1498: the certified inspector's registration,
            printed under the name at the end of the certificate. */}
        {id === "playground_1498" && (
          <>
            <Section title="בודק מוסמך" flush>
              <Row label="מ.ר (מספר רישום)">
                <RowInput
                  value={fmt.licenseNumber ?? ""}
                  onChange={(v) => upd({ licenseNumber: v || undefined })}
                  dir="ltr" placeholder="630.10.10"
                />
              </Row>
            </Section>
            <Hint>החותמת שלמעלה מודפסת בסוף התעודה, ליד השם וה-מ.ר.</Hint>
          </>
        )}

        {/* נספח ב' משטרה: section ה' of the form, as this person signs it. */}
        {id === "police_annex_a" && (() => {
          const yesNo = [{ value: "yes", label: "כן" }, { value: "no", label: "לא" }, { value: "none", label: "לא לסמן" }] as const;
          return (
            <>
              <Hint>השם ומספר תעודת הזהות נלקחים מפרטי העובד בהגדרות. החותמת שלמעלה מודפסת בסעיף ז' של הנספח.</Hint>
              <Section title="פרטי מהנדס / אדריכל / הנדסאי / ממונה" bodyClassName="space-y-3">
                <ChoiceGroup
                  layout="wrap"
                  label="מקצוע"
                  value={fmt.policeProfession ?? "none"}
                  onChange={(v) => v && upd({ policeProfession: v === "none" ? undefined : v })}
                  options={[...POLICE_PROFESSIONS.map((p) => ({ value: p, label: p })), { value: "none", label: "לא לסמן" }]}
                />
                <Input
                  value={fmt.policeTraining ?? ""}
                  onChange={(e) => upd({ policeTraining: e.target.value || undefined })}
                  placeholder="הכשרה רלבנטית — לדוגמה: הנדסאי בניין - הנדסת מבנים"
                />
                <ChoiceGroup
                  label="רשום בפנקס המהנדסים והאדריכלים"
                  value={fmt.policeEngineersRegistered ?? "none"}
                  onChange={(v) => v && upd({ policeEngineersRegistered: v === "none" ? undefined : v })}
                  options={yesNo}
                />
                <ChoiceGroup
                  label="רשום בפנקס ההנדסאים"
                  value={fmt.policeTechniciansRegistered ?? "none"}
                  onChange={(v) => v && upd({ policeTechniciansRegistered: v === "none" ? undefined : v })}
                  options={yesNo}
                />
              </Section>
              <Section title="כפי שיודפס בנספח" flush>
                <Row label="מס' רישום / רשוי">
                  <RowInput value={fmt.policeRegistration ?? ""} onChange={(v) => upd({ policeRegistration: v || undefined })} dir="ltr" placeholder="47025007" />
                </Row>
                <Row label="כתובת">
                  <RowInput value={fmt.policeAddress ?? ""} onChange={(v) => upd({ policeAddress: v || undefined })} placeholder={settings.address || "הכתובת מפרטי העובד"} />
                </Row>
                <Row label="טלפון">
                  <RowInput value={fmt.policePhone ?? ""} onChange={(v) => upd({ policePhone: v || undefined })} dir="ltr" placeholder={settings.phone || ""} />
                </Row>
                <Row label="טלפון סלולארי">
                  <RowInput value={fmt.policeMobile ?? ""} onChange={(v) => upd({ policeMobile: v || undefined })} dir="ltr" />
                </Row>
              </Section>
              <Hint>כתובת וטלפון ריקים — יודפסו הכתובת והטלפון מפרטי העובד.</Hint>
            </>
          );
        })()}

        {/* קונסטרוקציה- חוות רונית: what "פרטי יועץ בטיחות" asks beyond the
            person's own name, identity number and mobile. */}
        {id === "construction_ronit_farm" && (() => {
          const c = ronitConsultant(fmt);
          return (
            <>
              <Hint>השם, מספר תעודת הזהות והנייד נלקחים מפרטי העובד בהגדרות. החותמת שלמעלה מודפסת בסוף הדוח.</Hint>
              <Section title="פרטי יועץ בטיחות" bodyClassName="space-y-3">
                <ChoiceGroup
                  layout="wrap"
                  label="מקצוע"
                  value={c.otherProfession ? "אחר" : c.profession}
                  onChange={(v) => v && upd({ ronitProfession: v === "אחר" ? (c.otherProfession ?? "") : v })}
                  options={[...RONIT_PROFESSIONS, "אחר"].map((p) => ({ value: p, label: p }))}
                />
                {c.otherProfession !== undefined && (
                  <Input
                    value={fmt.ronitProfession ?? ""}
                    onChange={(e) => upd({ ronitProfession: e.target.value })}
                    placeholder="המקצוע, כפי שיודפס אחרי ״אחר״"
                  />
                )}
                <ChoiceGroup
                  layout="wrap"
                  label="רשום בפנקס"
                  value={c.registry}
                  onChange={(v) => v && upd({ ronitRegistry: v })}
                  options={RONIT_REGISTRIES.map((r) => ({ value: r, label: r }))}
                />
                <ChoiceGroup
                  label="רשום בפנקס — כן / לא"
                  value={c.registered ? "yes" : "no"}
                  onChange={(v) => v && upd({ ronitRegistered: v === "yes" })}
                  options={[{ value: "yes", label: "כן" }, { value: "no", label: "לא" }] as const}
                />
              </Section>
            </>
          );
        })()}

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

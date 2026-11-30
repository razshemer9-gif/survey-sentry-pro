import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { loadUserSettings, saveUserSettings } from "@/lib/storage";
import { TimeoutError } from "@/lib/async";
import { ConsultantSettings, SurveyReportFormat, SurveyType } from "@/lib/types";

/**
 * The account's settings, shared by the three screens they are spread over.
 *
 * They were one screen with seven tabs; they are now a screen of your own
 * details, a list of survey types, and a screen per type. All three read and
 * write the same record, so loading and saving live here rather than three
 * times over.
 */
export function useSettings() {
  const { user } = useAuth();
  const [settings, setSettings] = useState<ConsultantSettings | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!user) return;
    loadUserSettings(user.id).then(setSettings);
  }, [user]);

  /** The format block for a survey type, which may not exist yet. */
  const formatFor = useCallback(
    (type: SurveyType): SurveyReportFormat => settings?.reportFormats?.[type] ?? { surveyType: type },
    [settings],
  );

  const patchFormat = useCallback((type: SurveyType, patch: Partial<SurveyReportFormat>) => {
    setSettings((prev) => prev && {
      ...prev,
      reportFormats: {
        ...prev.reportFormats,
        [type]: { ...(prev.reportFormats?.[type] ?? { surveyType: type }), ...patch },
      },
    });
  }, []);

  const save = useCallback(async () => {
    if (!user || !settings) return;
    setSaving(true);
    try {
      await saveUserSettings(user.id, settings);
      toast.success("ההגדרות נשמרו");
    } catch (err) {
      // Say which kind of failure it was: a save that ran out of time is
      // almost always the connection, and the one thing worth saying is that
      // nothing was lost.
      const timedOut = err instanceof TimeoutError;
      toast.error(timedOut ? "ההגדרות לא נשמרו — השרת לא השיב" : "ההגדרות לא נשמרו", {
        description: timedOut
          ? "מה שמילאת עדיין כאן. נסה לשמור שוב, או מאוחר יותר אם אין חיבור."
          : "מה שמילאת עדיין כאן. אפשר לנסות שוב.",
      });
    } finally {
      setSaving(false);
    }
  }, [user, settings]);

  return { settings, setSettings, formatFor, patchFormat, save, saving };
}

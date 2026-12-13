import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { loadUserSettings, loadUserSettingsForEdit, saveUserSettings } from "@/lib/storage";
import { TimeoutError } from "@/lib/async";
import { ConsultantSettings, SurveyReportFormat, SurveyType } from "@/lib/types";

/**
 * The account's settings, shared by the three screens they are spread over.
 *
 * They were one screen with seven tabs; they are now a screen of your own
 * details, a list of survey types, and a screen per type. All three read and
 * write the same record, so loading and saving live here rather than three
 * times over.
 *
 * Only the owner writes settings — his own, and each employee's (owner
 * decision 13.12.2026; the database refuses anyone else). `forUserId` is the
 * account the owner is editing; without it the record is the viewer's own.
 */
export function useSettings(forUserId?: string) {
  const { user } = useAuth();
  const targetId = forUserId ?? user?.id;
  // Somebody else's record is loaded strictly: see loadUserSettingsForEdit.
  const foreign = !!forUserId && forUserId !== user?.id;
  const [settings, setSettings] = useState<ConsultantSettings | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  // What was last loaded or saved, so a screen can tell whether leaving it
  // would drop something typed.
  const saved = useRef<string | null>(null);

  useEffect(() => {
    if (!user || !targetId) return;
    let stale = false;
    setSettings(null);
    setLoadFailed(false);
    (foreign ? loadUserSettingsForEdit(targetId) : loadUserSettings(targetId)).then(
      (loaded) => {
        if (stale) return;
        saved.current = JSON.stringify(loaded);
        setSettings(loaded);
      },
      () => { if (!stale) setLoadFailed(true); },
    );
    return () => { stale = true; };
  }, [user, targetId, foreign]);

  const dirty = settings !== null && JSON.stringify(settings) !== saved.current;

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

  /** Saves, and says whether it worked. */
  const save = useCallback(async (): Promise<boolean> => {
    if (!user || !targetId || !settings) return false;
    setSaving(true);
    try {
      await saveUserSettings(targetId, settings);
      saved.current = JSON.stringify(settings);
      toast.success("ההגדרות נשמרו");
      return true;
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
      return false;
    } finally {
      setSaving(false);
    }
  }, [user, targetId, settings]);

  return { settings, setSettings, formatFor, patchFormat, save, saving, dirty, loadFailed };
}

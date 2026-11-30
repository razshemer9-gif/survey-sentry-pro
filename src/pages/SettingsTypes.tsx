import { useNavigate } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Group, Row, RowNote } from "@/components/settings/Rows";
import { useSettings } from "@/hooks/use-settings";
import { SETTINGS_TYPES, isTypeConfigured } from "@/lib/settings-types";

/**
 * The survey types, one row each.
 *
 * This list replaces a strip of seven tabs that had to be scrolled sideways
 * to reach the last of them, and behind which five identical panels were
 * hiding. A row says only its name; "לא הוגדר" appears on the types that
 * have nothing set, so what stands out is what still needs attention.
 */
export default function SettingsTypes() {
  const navigate = useNavigate();
  const { settings } = useSettings();

  return (
    <AppShell>
      <header className="brand-gradient safe-top px-5 pb-5 pt-4 text-white shadow-elev">
        <button
          onClick={() => navigate("/settings")}
          aria-label="חזרה להגדרות"
          className="toolbar-action grid h-10 w-10 place-items-center rounded-full transition-colors"
        >
          <ArrowRight className="h-5 w-5" />
        </button>
        <h1 className="mt-3 text-2xl font-extrabold">סוגי דוחות</h1>
      </header>

      <div className="px-4 pb-8 pt-5" dir="rtl">
        <Group>
          {SETTINGS_TYPES.map(({ id, label }) => (
            <Row key={id} label={label} onClick={() => navigate(`/settings/types/${id}`)}>
              {!isTypeConfigured(settings, id) && <RowNote>לא הוגדר</RowNote>}
            </Row>
          ))}
        </Group>
      </div>
    </AppShell>
  );
}

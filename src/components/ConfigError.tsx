/**
 * Shown instead of the app when the Supabase settings are missing or point a
 * development / test build at the live database. Plain markup on purpose: it
 * must render even when nothing else of the app can load.
 */
export function ConfigError({ problem }: { problem: string }) {
  return (
    <div dir="rtl" style={{ fontFamily: "Arial, sans-serif", padding: 24, maxWidth: 560, margin: "40px auto", lineHeight: 1.6 }}>
      <h1 style={{ fontSize: 22, margin: "0 0 12px" }}>שגיאת הגדרות חיבור</h1>
      <p style={{ margin: "0 0 12px" }}>האפליקציה לא הופעלה כי הגדרות החיבור למסד הנתונים חסרות או שגויות.</p>
      <p style={{ margin: "0 0 12px", padding: 12, background: "#fff4f4", border: "1px solid #e5b4b4", borderRadius: 8 }}>{problem}</p>
      <p style={{ margin: 0, color: "#555", fontSize: 14 }}>לא בוצע חיבור לשום מסד נתונים.</p>
    </div>
  );
}

import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("./supabase", () => ({ supabase: {} }));

const { PrintableReport } = await import("@/components/PrintableReport");
const { newReport } = await import("./storage");
import type { ConsultantSettings, SurveyType } from "./types";

/**
 * On the company's own templates the stamp is enough: the report prints
 * neither the role / certification nor the licence number, even where an
 * account still holds values typed before that was decided (owner decision
 * 13.12.2026). The forms that belong to the state or an organisation are
 * left exactly as they were.
 */
const ROLE = "ROLE-MARKER-7391";
const LICENCE = "LIC-MARKER-5527";
const OLD_LICENCE = "OLDLIC-MARKER-8846";

function settingsFor(type: SurveyType): ConsultantSettings {
  return {
    companyName: "חברה", consultantName: "בודק", license: OLD_LICENCE, phone: "", email: "", address: "",
    reportFormats: { [type]: { surveyType: type, professionalRole: ROLE, licenseNumber: LICENCE } },
  };
}

function printed(type: SurveyType): string {
  const report = { ...newReport(type), siteName: "אתר" };
  return renderToStaticMarkup(<PrintableReport report={report} settings={settingsFor(type)} />);
}

describe("role and licence number on the printed report", () => {
  it.each(["accessibility", "general_safety", "risk_survey", "element_stability"] as const)(
    "%s (a company template) prints neither",
    (type) => {
      const html = printed(type);
      expect(html).not.toContain(ROLE);
      expect(html).not.toContain(LICENCE);
      expect(html).not.toContain(OLD_LICENCE);
    },
  );

  it("בטיחות מוסדות חינוך still prints both", () => {
    const html = printed("education_safety");
    expect(html).toContain(ROLE);
    expect(html).toContain(LICENCE);
  });

  it("תחנות אוטובוס (a company template) prints no identity number or registration, even from an old report", () => {
    const report = {
      ...newReport("bus_stop_accessibility"), siteName: "אתר",
      busStopExpertName: "NAME-MARKER-1", busStopExpertId: "ID-MARKER-2",
      busStopExpertRegistration: "REG-MARKER-3", busStopExpertRegistry: "REGISTRY-MARKER-4",
    };
    const html = renderToStaticMarkup(<PrintableReport report={report} settings={settingsFor("bus_stop_accessibility")} />);
    expect(html).toContain("NAME-MARKER-1");
    for (const gone of ["ID-MARKER-2", "REG-MARKER-3", "REGISTRY-MARKER-4", "מספר ת.ז.", "שם הפנקס"]) {
      expect(html).not.toContain(gone);
    }
  });
});

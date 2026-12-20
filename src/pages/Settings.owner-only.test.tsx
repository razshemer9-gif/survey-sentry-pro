import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { ReactNode } from "react";

/**
 * Details and stamps are the owner's to enter and edit (owner decision
 * 13.12.2026). The screen is not the lock — the database refuses the write,
 * see supabase/security/03_employee_data_owner_only.sql — but nobody else
 * should be shown boxes that will not save.
 */
const auth = { role: "employee" as "owner" | "admin" | "employee" };
const asked: (string | undefined)[] = [];

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "me" }, loading: false, role: auth.role,
    isAdmin: auth.role !== "employee", isOwner: auth.role === "owner", refreshRole: async () => {},
  }),
}));
vi.mock("@/hooks/use-settings", () => ({
  useSettings: (forUserId?: string) => {
    asked.push(forUserId);
    return {
      settings: { companyName: "חברה", consultantName: "שם", license: "", phone: "", email: "", address: "", reportFormats: {} },
      setSettings: () => {}, formatFor: (t: string) => ({ surveyType: t }), patchFormat: () => {},
      save: async () => true, saving: false, dirty: false, loadFailed: false,
    };
  },
}));
vi.mock("@/hooks/use-theme", () => ({ useResolvedTheme: () => "light" }));
vi.mock("@/components/AppShell", () => ({ AppShell: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/settings/GoUsage", () => ({ GoUsagePanel: () => <div>GO</div> }));
vi.mock("@/components/settings/OvertimeMail", () => ({ OvertimeMailPanel: () => <div>OVERTIME</div> }));
vi.mock("@/components/PhotoPicker", () => ({ PhotoPicker: ({ label }: { label: string }) => <div>{label}</div> }));
vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { full_name: "דנה", email: "d@x" } }) }) }) }),
  },
}));

const { default: Settings } = await import("./Settings");
const { default: SettingsType } = await import("./SettingsType");

function open(path: string, as: typeof auth.role) {
  auth.role = as;
  asked.length = 0;
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/settings" element={<Settings />} />
        <Route path="/admin/users/:userId/settings" element={<Settings />} />
        <Route path="/settings/types/:type" element={<SettingsType />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("הגדרות, by role", () => {
  it.each(["employee", "admin"] as const)("%s: no details, no stamps, no report types — only the account", (role) => {
    open("/settings", role);
    expect(screen.queryByText("שם מלא")).toBeNull();
    expect(screen.queryByText("תעודת זהות")).toBeNull();
    expect(screen.queryByText("סוגי דוחות")).toBeNull();
    expect(screen.queryByText("החברה")).toBeNull();
    expect(screen.queryByRole("button", { name: "שמור" })).toBeNull();
    expect(screen.getByText("שינוי סיסמה")).toBeTruthy();
    expect(screen.getByText("יציאה מהחשבון")).toBeTruthy();
    // Not told who keeps the rest, and no owner tools either (20.12.2026).
    expect(screen.queryByText(/על ידי הבעלים/)).toBeNull();
    expect(screen.queryByText("משתמשים")).toBeNull();
    expect(screen.queryByText("מאגר ממצאים")).toBeNull();
    expect(screen.queryByText("GO")).toBeNull();
  });

  it("owner: everything, as before", () => {
    open("/settings", "owner");
    expect(screen.getByText("שם מלא")).toBeTruthy();
    expect(screen.getByText("תעודת זהות")).toBeTruthy();
    expect(screen.getByText("סוגי דוחות")).toBeTruthy();
    expect(screen.getByRole("button", { name: "שמור" })).toBeTruthy();
    expect(screen.getByText("שינוי סיסמה")).toBeTruthy();
    expect(screen.getByText("משתמשים")).toBeTruthy();
    expect(screen.getByText("מאגר ממצאים")).toBeTruthy();
    expect(screen.getByText("GO")).toBeTruthy();
    expect(asked[0]).toBeUndefined();
  });

  it("owner on an employee: that employee's record, and not the owner's own password box", async () => {
    open("/admin/users/emp-1/settings", "owner");
    expect(asked[0]).toBe("emp-1");
    expect(screen.getByText("פרטי העובד")).toBeTruthy();
    expect(await screen.findByText("דנה")).toBeTruthy();
    expect(screen.queryByText("שינוי סיסמה")).toBeNull();
    expect(screen.queryByText("יציאה מהחשבון")).toBeNull();
  });
});

describe("a type's screen: role / certification and licence number", () => {
  it.each(["accessibility", "general_safety", "risk_survey", "element_stability"])("%s (ours) asks for neither", (type) => {
    open(`/settings/types/${type}`, "owner");
    expect(screen.getByText(/^(חתימה וחותמת|חותמת נגישות שירות)$/)).toBeTruthy();
    expect(screen.queryByText("תפקיד / הסמכה")).toBeNull();
    expect(screen.queryByText("מספר רישיון")).toBeNull();
  });

  it.each(["accessibility", "accessibility_form_8"])("%s asks for a שירות stamp and a מתו\"ס stamp", (type) => {
    open(`/settings/types/${type}`, "owner");
    expect(screen.getByText("חותמת נגישות שירות")).toBeTruthy();
    expect(screen.getByText('חותמת נגישות מתו"ס')).toBeTruthy();
  });

  it("בטיחות מוסדות חינוך still asks for both, מבדק רווחה for its own", () => {
    const first = open("/settings/types/education_safety", "owner");
    expect(screen.getByText("תפקיד / הסמכה")).toBeTruthy();
    expect(screen.getByText("מספר רישיון")).toBeTruthy();
    first.unmount();
    open("/settings/types/welfare_inspection", "owner");
    expect(screen.getByText("תפקיד / הסמכה")).toBeTruthy();
    expect(screen.getByText("מספר תעודת רישום")).toBeTruthy();
  });
});

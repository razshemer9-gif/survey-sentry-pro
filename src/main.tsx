import { createRoot } from "react-dom/client";
import { applyColdStart } from "./lib/cold-start.ts";
import { startTheme } from "./lib/theme.ts";
import { watchForNewBuild } from "./lib/build-version.ts";
import { configProblem, supabaseConfig } from "./lib/supabase-config.ts";
import { ConfigError } from "./components/ConfigError.tsx";
import "./index.css";

const root = createRoot(document.getElementById("root")!);

if (!supabaseConfig.ok) {
  // Missing or wrong connection settings: say so and stop. The app is not
  // loaded at all, so nothing can reach a database the settings did not name.
  root.render(<ConfigError problem={configProblem(supabaseConfig) ?? ""} />);
} else {
  // Before the router reads the address: a session always starts on the
  // reports list, never on הגדרות. See lib/cold-start.ts.
  applyColdStart();

  // Before the first paint, so the page never flashes the wrong theme: the
  // phone's own setting, unless the consultant has chosen. See lib/theme.ts.
  startTheme();

  // A phone keeps a page added to its Home Screen for a long time, so a
  // consultant can be looking at last week's build while the fix they asked
  // for sits on the server. Ask the server which build is current, at launch
  // and whenever the app is opened again. See lib/build-version.
  watchForNewBuild();

  // Loaded only after the settings were checked: App imports the Supabase client.
  import("./App.tsx").then(({ default: App }) => root.render(<App />));
}

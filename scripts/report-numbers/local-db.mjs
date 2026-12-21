// A local PostgreSQL holding the project's schema, for testing report
// numbers without any Supabase project. Never touches TEST or LIVE: it only
// speaks to 127.0.0.1.
//
//   PG_HOME=<folder with bin/postgres> PG_MODULES=<node_modules holding pg>
//   node scripts/report-numbers/local-db.mjs start|stop <data dir>      (start stays in the foreground)
import { execFileSync, spawn } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, readFileSync, openSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const PORT = Number(process.env.PG_PORT || 55432);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const modules = process.env.PG_MODULES;
if (!modules) throw new Error("PG_MODULES: the node_modules folder that holds 'pg'");
const pg = createRequire(path.join(modules, "x.js"))("pg");
pg.types.setTypeParser(20, Number); // bigint, as PostgREST's JSON gives it

export const connection = (database) => ({ host: "127.0.0.1", port: PORT, user: "postgres", database });
export const pool = (database, max = 10) => new pg.Pool({ ...connection(database), max });

export const LAYERS = [
  "scripts/report-numbers/supabase-shim.sql",
  "supabase/test-baseline/00_reports_baseline_TEST_ONLY.sql",
  "supabase/test-baseline/01_reports_tables_TEST_ONLY.sql",
  "supabase/clauses-lock/01_clauses_owner_lock.sql",
  "supabase/report-protection/01_report_protection.sql",
  "supabase/report-numbers/01_report_numbers.sql",
];
export const sqlOf = (file) => readFileSync(path.join(root, file), "utf8");

/** A fresh database with the layers up to and including `last`. */
export async function freshDatabase(name, last = LAYERS.length) {
  const admin = new pg.Client(connection("postgres"));
  await admin.connect();
  await admin.query(`drop database if exists ${name} with (force)`);
  await admin.query(`create database ${name}`);
  await admin.end();
  const db = new pg.Client(connection(name));
  await db.connect();
  db.on("notice", () => {});
  for (const f of LAYERS.slice(0, last)) {
    try { await db.query(sqlOf(f)); } catch (err) { throw new Error(`${f}: ${err.message} (at ${err.position ?? "?"})`); }
  }
  await db.end();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , what, dir] = process.argv;
  const bin = (n) => path.join(process.env.PG_HOME, "bin", n);
  if (what === "start") {
    if (!existsSync(path.join(dir, "PG_VERSION"))) {
      execFileSync(bin("initdb"), ["-D", dir, "-U", "postgres", "-A", "trust", "-E", "UTF8", "--locale=C"], { stdio: "ignore" });
    }
    const log = openSync(path.join(dir, "server.log"), "a");
    // Not `detached`: on Windows that leaves the server without a console, and
    // each process it starts then opens a window of its own on the desktop.
    spawn(bin("postgres"), ["-D", dir, "-p", String(PORT), "-h", "127.0.0.1", "-c", "max_connections=120"],
          { stdio: ["ignore", log, log], windowsHide: true });
    for (let i = 0; i < 60; i++) {
      try { const c = new pg.Client(connection("postgres")); await c.connect(); await c.end(); console.log("ready on", PORT); break; }
      catch { await new Promise((r) => setTimeout(r, 250)); }
    }
    // Runs for as long as the server does: start it as a background task.
  } else if (what === "stop") {
    execFileSync(bin("pg_ctl"), ["-D", dir, "stop", "-m", "fast"], { stdio: "inherit" });
  }
}

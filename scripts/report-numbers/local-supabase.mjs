// A stand-in for a Supabase project on this computer: the few REST, auth and
// storage calls the app makes, answered from the local test database
// (local-db.mjs) with its real row security, and the real report-pdf
// function. For trying the app end to end without TEST or LIVE.
import { createHmac, randomUUID } from "node:crypto";
import http from "node:http";
import { createRequire } from "node:module";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { pool, sqlOf } from "./local-db.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const KEY = randomUUID();
const b64 = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
export function token(claims) {
  const body = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ aud: "authenticated", exp: Math.floor(Date.now() / 1000) + 86400, ...claims })}`;
  return `${body}.${createHmac("sha256", KEY).update(body).digest("base64url")}`;
}
function claimsOf(req) {
  const jwt = (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
  const [h, b, s] = jwt.split(".");
  if (!s || createHmac("sha256", KEY).update(`${h}.${b}`).digest("base64url") !== s) return { role: "anon" };
  return JSON.parse(Buffer.from(b, "base64url").toString());
}
const id = (n) => { if (!/^[a-z_][a-z0-9_]*$/i.test(n)) throw Object.assign(new Error(`bad name ${n}`), { code: "PGRST100" }); return `"${n}"`; };

export async function serve({ database, port, stats = {}, functions = root }) {
  const db = pool(database, 40);
  // The report-pdf function as deployed, its Deno names pointed at the installed packages.
  const esbuild = createRequire(path.join(root, "package.json"))("esbuild");
  const out = mkdtempSync(path.join(tmpdir(), "report-pdf-"));
  let handler;
  await esbuild.build({
    entryPoints: [path.join(functions, "supabase/functions/report-pdf/index.ts")], outfile: path.join(out, "fn.mjs"),
    bundle: true, format: "esm", platform: "node", logLevel: "error",
    banner: { js: `import { createRequire as __cr } from "node:module"; const require = __cr(${JSON.stringify(path.join(root, "package.json"))});` },
    plugins: [{ name: "deno-names", setup(b) {
      b.onResolve({ filter: /^(jsr|npm):/ }, (a) => {
        if (a.path.includes("functions-js")) return { path: a.path, namespace: "empty" };
        return b.resolve(a.path.replace(/^(jsr|npm):/, "").replace(/(.)@[\d.]+$/, "$1"), { kind: a.kind, resolveDir: root });
      });
      b.onLoad({ filter: /.*/, namespace: "empty" }, () => ({ contents: "" }));
    } }],
  });
  const env = {
    SUPABASE_URL: `http://127.0.0.1:${port}`, SUPABASE_ANON_KEY: token({ role: "anon" }),
    SUPABASE_SERVICE_ROLE_KEY: token({ role: "service_role" }), WATERMARK_SECRET: randomUUID() + randomUUID(), ALLOWED_ORIGINS: "*",
  };
  globalThis.Deno = { env: { get: (k) => env[k] }, serve: (h) => { handler = h; } };
  await import(pathToFileURL(path.join(out, "fn.mjs")));
  rmSync(out, { recursive: true, force: true });

  async function as(claims, work) {
    const c = await db.connect();
    try {
      await c.query("begin");
      await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
      await c.query(`set local role ${claims.role === "service_role" ? "service_role" : claims.role === "authenticated" ? "authenticated" : "anon"}`);
      const r = await work(c);
      await c.query("commit");
      return r;
    } catch (e) { await c.query("rollback"); throw e; } finally { c.release(); }
  }
  const columns = (select) => (select || "*").split(",").map((s) => s.trim()).filter(Boolean).map((s) => {
    if (s === "*") return "t.*";
    const m = /^(?:(\w+):)?(\w+)(?:->>(\w+))?$/.exec(s);
    if (!m) throw new Error(`select ${s}`);
    return `t.${id(m[2])}${m[3] ? `->>'${m[3]}'` : ""} as ${id(m[1] || m[3] || m[2])}`;
  }).join(", ");
  const RESERVED = new Set(["select", "order", "limit", "offset", "on_conflict", "columns"]);
  function where(q, args) {
    const ops = { eq: "=", lte: "<=", gte: ">=", lt: "<", gt: ">", neq: "<>" };
    const all = [...q].filter(([k]) => !RESERVED.has(k)).map(([k, v]) => {
      const [, op, value] = /^(\w+)\.(.*)$/s.exec(v);
      if (op === "is") return `t.${id(k)} is ${value === "null" ? "null" : "not null"}`;
      if (op === "in") { args.push(value.slice(1, -1).split(",").map((x) => x.replace(/^"|"$/g, ""))); return `t.${id(k)}::text = any($${args.length})`; }
      if (!ops[op]) throw new Error(`filter ${v}`);
      args.push(value);
      return `t.${id(k)} ${ops[op]} $${args.length}`;
    });
    return all.length ? ` where ${all.join(" and ")}` : "";
  }
  async function rest(req, url, body) {
    const claims = claimsOf(req), q = url.searchParams, name = decodeURIComponent(url.pathname.slice("/rest/v1/".length));
    return as(claims, async (c) => {
      if (name.startsWith("rpc/")) {
        const fn = name.slice(4), given = JSON.parse(body.toString() || "{}");
        const f = (await c.query(`select proretset set, (select json_object_agg(n, format_type(t, null)) from unnest(proargnames[1:pronargs], proargtypes::oid[]) a(n,t)) args
          from pg_proc where pronamespace = 'public'::regnamespace and proname = $1`, [fn])).rows[0];
        if (!f) return { status: 404, json: { code: "PGRST202", message: `no function ${fn}` } };
        const names = Object.keys(given);
        const from = names.length ? `json_to_record($1::json) as a(${names.map((n) => `${id(n)} ${f.args[n]}`).join(", ")}), lateral ` : "";
        const call = `public.${id(fn)}(${names.map((n) => `${id(n)} => a.${id(n)}`).join(", ")})`;
        const args = names.length ? [JSON.stringify(given)] : [];
        const r = await c.query(f.set ? `select coalesce(json_agg(to_json(f)), '[]') j from ${from}${call} f`
          : `select to_json(f.x) j from ${from}(select ${call} as x) f`, args);
        return { status: 200, json: r.rows[0]?.j ?? null };
      }
      const table = `public.${id(name)}`, prefer = String(req.headers.prefer ?? ""), args = [];
      const cols = q.get("select") ? columns(q.get("select")) : "t.*";
      const back = req.method === "GET" || prefer.includes("return=representation");
      let sql;
      if (req.method === "GET" || req.method === "HEAD") {
        const order = (q.get("order") ?? "").split(",").filter(Boolean).map((o) => { const [k, dir] = o.split("."); return `t.${id(k)} ${dir === "desc" ? "desc" : "asc"}`; });
        sql = `select ${cols} from ${table} t${where(q, args)}${order.length ? ` order by ${order.join(", ")}` : ""}${q.get("limit") ? ` limit ${Number(q.get("limit"))}` : ""}`;
      } else if (req.method === "DELETE") {
        sql = `delete from ${table} t${where(q, args)}${back ? ` returning ${cols}` : ""}`;
      } else {
        const rows = [].concat(JSON.parse(body.toString()));
        const keys = Object.keys(rows[0]).map(id);
        args.push(JSON.stringify(rows));
        if (req.method === "PATCH") {
          sql = `update ${table} t set ${keys.map((k) => `${k} = n.${k}`).join(", ")} from json_populate_recordset(null::${table}, $1::json) n${where(q, args)}${back ? ` returning ${cols}` : ""}`;
        } else {
          let conflict = "";
          if (prefer.includes("resolution=")) {
            const pk = q.get("on_conflict")?.split(",").map(id) ?? (await c.query("select quote_ident(a.attname) n from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey) where i.indrelid = $1::regclass and i.indisprimary", [table])).rows.map((r) => r.n);
            conflict = ` on conflict (${pk.join(", ")}) do update set ${keys.map((k) => `${k} = excluded.${k}`).join(", ")}`;
          }
          sql = `insert into ${table} as t (${keys.join(", ")}) select ${keys.join(", ")} from json_populate_recordset(null::${table}, $1::json)${conflict}${back ? ` returning ${cols}` : ""}`;
        }
      }
      const { rows } = back ? { rows: (await c.query(req.method === "GET" ? `select coalesce(json_agg(x), '[]') j from (${sql}) x` : `with x as (${sql}) select coalesce(json_agg(x), '[]') j from x`, args)).rows[0].j }
        : (await c.query(sql, args), { rows: null });
      if (String(req.headers.accept).includes("vnd.pgrst.object")) {
        return rows?.length === 1 ? { status: 200, json: rows[0] } : { status: 406, json: { code: "PGRST116", message: "not one row", details: `${rows?.length} rows` } };
      }
      return { status: req.method === "POST" ? 201 : back ? 200 : 204, json: rows };
    });
  }
  const userOf = async (sub) => {
    const u = (await db.query("select id, email from auth.users where id = $1", [sub])).rows[0];
    return u && { ...u, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  };
  /** What the app keeps in localStorage for someone signed in. */
  const session = async (sub) => ({
    access_token: token({ role: "authenticated", sub }), refresh_token: `refresh-${sub}`, token_type: "bearer",
    expires_in: 86400, expires_at: Math.floor(Date.now() / 1000) + 86400, user: await userOf(sub),
  });
  async function answer(req, url, body) {
    const p = url.pathname;
    if (p.startsWith("/functions/v1/report-pdf")) {
      const action = url.searchParams.get("action");
      stats[action] = (stats[action] ?? 0) + 1;
      if (stats.failNext === action) { stats.failNext = null; return { status: 500, json: { error: "server_error" } }; }
      const res = await handler(new Request(url, { method: req.method, headers: req.headers, ...(req.method === "POST" && { body }) }));
      return { status: res.status, headers: Object.fromEntries(res.headers), bytes: Buffer.from(await res.arrayBuffer()) };
    }
    if (p.startsWith("/functions/v1/")) return { status: 404, json: { error: "not here" } };
    if (p === "/auth/v1/user") {
      const c = claimsOf(req), user = c.sub && await userOf(c.sub);
      return user ? { status: 200, json: user } : { status: 401, json: { code: 401, error_code: "bad_jwt", msg: "not signed in" } };
    }
    if (p === "/auth/v1/token") {
      const s = await session(JSON.parse(body.toString()).refresh_token.replace("refresh-", ""));
      return { status: 200, json: s };
    }
    if (p.startsWith("/auth/v1/")) return { status: 204 };
    if (p.startsWith("/rest/v1/")) return rest(req, url, body);
    if (p.startsWith("/storage/v1/object/")) {
      let key = decodeURIComponent(p.slice("/storage/v1/object/".length));
      const signed = key.startsWith("sign/");
      if (signed) key = key.slice(5);
      const slash = key.indexOf("/"), bucket = key.slice(0, slash), name = key.slice(slash + 1);
      if (signed && req.method === "POST") return { status: 200, json: { signedURL: `/object/sign/${key}?token=${token({ url: key })}` } };
      const claims = signed ? { role: "service_role" } : claimsOf(req);
      if (req.method === "GET") {
        const r = await as(claims, (c) => c.query("select content from storage.objects where bucket_id=$1 and name=$2", [bucket, name]));
        return r.rows[0] ? { status: 200, headers: { "content-type": "application/pdf" }, bytes: r.rows[0].content } : { status: 404, json: { statusCode: "404", error: "not_found", message: "Object not found" } };
      }
      await as(claims, (c) => c.query("insert into storage.objects (bucket_id, name, content) values ($1,$2,$3)", [bucket, name, body]));
      return { status: 200, json: { Key: key, Id: randomUUID() } };
    }
    return { status: 404, json: { message: "no such path" } };
  }
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": req.headers["access-control-request-headers"] ?? "*", "access-control-allow-methods": "*",
      "access-control-expose-headers": "x-pdf-version, x-pdf-version-no, x-pdf-reused, x-pdf-mode, x-pdf-sha256, x-pdf-tail-sha256" };
    if (req.method === "OPTIONS") { res.writeHead(200, cors).end(); return; }
    let a;
    try { a = await answer(req, new URL(req.url, `http://127.0.0.1:${port}`), Buffer.concat(chunks)); }
    catch (e) {
      const missing = e.code === "42P01";
      a = { status: missing ? 404 : e.code === "42501" ? 403 : e.code === "23505" ? 409 : 400, json: { code: missing ? "PGRST205" : e.code ?? "XX000", message: e.message, details: null, hint: null } };
      if (!e.code) console.error("[stand-in]", req.method, req.url, e);
    }
    stats.problems ??= [];
    if (a.status >= 400) stats.problems.push(`${req.method} ${req.url.slice(0, 90)} ${a.status} ${a.json?.message ?? a.json?.error ?? ""}`);
    res.writeHead(a.status, { ...(a.json !== undefined && a.json !== null && { "content-type": "application/json" }), ...a.headers, ...cors });
    res.end(a.bytes ?? (a.json === undefined || a.status === 204 ? undefined : JSON.stringify(a.json)));
  });
  await new Promise((r) => server.listen(port, "127.0.0.1", r));
  return { db, session, stats, as, close: async () => { server.close(); server.closeAllConnections(); await db.end(); } };
}

/** The company-signer function is a layer of its own; the app asks for it. */
export const signerSql = () => sqlOf("supabase/edu-signer/01_education_safety_signer.sql");

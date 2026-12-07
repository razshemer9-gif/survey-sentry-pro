import base64, json, os, sys
root = sys.argv[1]
types = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".woff2": "font/woff2",
         ".png": "image/png", ".webmanifest": "application/manifest+json"}
files = {}
for d, _, names in os.walk(root):
    for n in names:
        p = os.path.join(d, n)
        rel = "/" + os.path.relpath(p, root).replace(os.sep, "/")
        files[rel] = {"t": types[os.path.splitext(n)[1]], "b": base64.b64encode(open(p, "rb").read()).decode()}
print(f"// The whole bakar-report site, served from this one script.\nconst FILES = {json.dumps(files)};")
print('''
const BODIES = {};
for (const [p, f] of Object.entries(FILES)) BODIES[p] = Uint8Array.from(atob(f.b), (c) => c.charCodeAt(0));
const FRESH = new Set(["/index.html", "/app.js", "/sw.js", "/manifest.webmanifest"]);
export default {
  async fetch(request) {
    let path = new URL(request.url).pathname;
    if (path.endsWith("/")) path += "index.html";
    const f = FILES[path];
    if (!f) return new Response("Not found", { status: 404, headers: { "x-robots-tag": "noindex" } });
    return new Response(BODIES[path], { headers: {
      "content-type": f.t,
      "cache-control": FRESH.has(path) ? "no-cache" : "public, max-age=604800",
      "x-robots-tag": "noindex, nofollow",
      "x-content-type-options": "nosniff",
    } });
  },
};''')

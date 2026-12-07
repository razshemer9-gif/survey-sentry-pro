#!/usr/bin/env bash
# Assembles the colleague's site (bakar-report.pages.dev) from the shared
# source in bakar/ plus the files only a site of its own uses (bakar-site/:
# icons, manifest, service worker), into the folder given as $1.
# The same bakar/ files are published as a Claude artifact without these.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
out="${1:?usage: build-site.sh <output folder>}"
mkdir -p "$out/vendor" "$out/fonts"
cp "$here/bakar/index.html" "$here/bakar/app.js" "$out/"
cp "$here"/bakar/vendor/*.js "$out/vendor/"
cp "$here"/bakar/fonts/*.woff2 "$out/fonts/"
cp "$here"/bakar-site/* "$out/"
python3 - "$out/index.html" <<'PY'
import sys
p = sys.argv[1]
s = open(p, encoding="utf-8").read()
tags = ('<link rel="manifest" href="manifest.webmanifest">\n'
        '<link rel="icon" href="icon-192.png">\n'
        '<link rel="apple-touch-icon" href="apple-touch-icon.png">\n'
        '<meta name="apple-mobile-web-app-capable" content="yes">\n'
        '<meta name="apple-mobile-web-app-title" content="בקר בטיחות">\n')
assert "</title>\n" in s
s = s.replace("</title>\n", "</title>\n" + tags, 1)
open(p, "w", encoding="utf-8").write(s)
PY
echo "built $out"

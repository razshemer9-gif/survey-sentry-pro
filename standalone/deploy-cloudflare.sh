#!/usr/bin/env bash
# Publishes the colleague's site to https://bakar-report.pages.dev.
#
# The site is served by one Pages _worker.js that carries every file in it
# (make-worker.py), uploaded straight to the deployments API. Pages' usual
# asset upload is not used: it authenticates with a short-lived upload token
# in the Authorization header, which the cloud sessions' proxy replaces with
# the saved API token. Needs an API token with Account > Cloudflare Pages >
# Edit, sent by that proxy or as CLOUDFLARE_API_TOKEN.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
account="${CLOUDFLARE_ACCOUNT_ID:-1aa15a794d1c708bf9d800c777b4972a}"
work="$(mktemp -d)"
"$here/build-site.sh" "$work/site" >/dev/null
python3 "$here/make-worker.py" "$work/site" > "$work/_worker.js"
auth=()
[ -n "${CLOUDFLARE_API_TOKEN:-}" ] && auth=(-H "Authorization: Bearer $CLOUDFLARE_API_TOKEN")
curl -sS "${auth[@]}" -X POST \
  "https://api.cloudflare.com/client/v4/accounts/$account/pages/projects/bakar-report/deployments" \
  --form-string 'manifest={}' --form-string 'branch=main' \
  -F "_worker.js=@$work/_worker.js;type=application/javascript+module;filename=_worker.js" \
  | python3 -c "import sys,json; d=json.load(sys.stdin); print('ok' if d['success'] else d['errors'], (d.get('result') or {}).get('url', ''))"

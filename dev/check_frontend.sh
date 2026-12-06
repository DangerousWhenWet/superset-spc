#!/usr/bin/env bash
# Lint, type-check and test the chart plugin inside the running frontend container, with Superset's own toolchain.
# Usage: dev/check_frontend.sh   (needs `dev/compose.sh up -d superset-node-light` and dev/patch_superset.py applied)
#
# The type check uses a throwaway tsconfig without project references, so TypeScript reads Superset's packages from
# source (as webpack does) instead of their never-built lib/*.d.ts, and writes nothing into the read-only plugin mount.
# Only errors in the plugin's own files count: checking Superset's packages outside its full build reports errors
# there (missing global declarations) that have nothing to do with the plugin.
set -euo pipefail

"$(dirname "${BASH_SOURCE[0]}")/compose.sh" exec -T superset-node-light bash -s <<'SCRIPT'
set -uo pipefail
cd /app/superset-frontend
plugin=plugins/plugin-chart-spc
status=0

echo "== oxlint"
npx oxlint --config oxlint.json --deny-warnings "$plugin" || status=1

echo "== tsc"
check_dir=$(mktemp -d)
cat > "$check_dir/tsconfig.json" <<EOF
{
  "extends": "/app/superset-frontend/$plugin/tsconfig.json",
  "compilerOptions": {"composite": false, "incremental": false, "noEmit": true, "rootDir": "/app/superset-frontend"},
  "include": ["/app/superset-frontend/$plugin/src", "/app/superset-frontend/$plugin/types",
              "/app/superset-frontend/$plugin/test"]
}
EOF
NODE_OPTIONS=--max-old-space-size=4096 npx tsc -p "$check_dir/tsconfig.json" --pretty false > "$check_dir/tsc.log"
# keep each error that starts in the plugin, with its indented continuation lines
awk -v prefix="$plugin/" '/^[^ ]/ { keep = (index($0, prefix) == 1) } keep' "$check_dir/tsc.log" > "$check_dir/plugin.log"
if [ -s "$check_dir/plugin.log" ]; then cat "$check_dir/plugin.log"; status=1; else echo "no type errors in the plugin"; fi
rm -rf "$check_dir"

echo "== jest"
npx jest --silent "$plugin" || status=1

exit $status
SCRIPT

#!/usr/bin/env bash
# Lint, type-check and test the chart plugin inside the running frontend container, with Superset's own toolchain.
# Usage: dev/check_frontend.sh   (needs dev/patch_superset.py applied)
#
# With the frontend container running, the checks run in it, next to webpack's dev server. With it stopped
# (`dev/compose.sh stop superset-node-light`), they run in a one-off container of the same image without webpack,
# which needs less memory.
#
# The type check uses a throwaway tsconfig without project references, so TypeScript reads Superset's packages from
# source (as webpack does) instead of their never-built lib/*.d.ts, and writes nothing into the read-only plugin mount.
# Only errors in the plugin's own files count: checking Superset's packages outside its full build reports errors
# there (missing global declarations) that have nothing to do with the plugin.
#
# The type check and Jest need several GB of memory, on top of the webpack dev server in the same container. The
# script refuses to start with less than 6 GiB available (SPC_SKIP_MEMORY_CHECK=1 skips this): running out of memory
# makes Linux thrash, which can freeze the whole desktop.
set -euo pipefail

min_gib=6
available_gib=$(awk '/^MemAvailable:/ {print int($2 / 1048576)}' /proc/meminfo)
if [ "${SPC_SKIP_MEMORY_CHECK:-}" != 1 ] && [ "$available_gib" -lt "$min_gib" ]; then
    echo "Only $available_gib GiB of memory is available, and the checks need $min_gib GiB. Free memory first, for" \
         "example by stopping other containers or applications." >&2
    exit 1
fi

compose="$(dirname "${BASH_SOURCE[0]}")/compose.sh"
if "$compose" ps --services --status running | grep -qx superset-node-light; then
    target=(exec -T superset-node-light)
else
    echo "superset-node-light is not running: checking in a one-off container"
    target=(run --rm --no-deps -T superset-node-light)
fi

"$compose" "${target[@]}" bash -s <<'SCRIPT'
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
# a few workers are enough for the plugin's tests; Jest's default (one per CPU core) uses many GB of memory
npx jest --silent --maxWorkers=2 "$plugin" || status=1

exit $status
SCRIPT

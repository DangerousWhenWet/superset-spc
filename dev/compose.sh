#!/usr/bin/env bash
# docker compose for the local Superset dev environment with superset-spc mounted in.
# Usage: dev/compose.sh up -d superset-light   |   dev/compose.sh logs -f superset-light   |   dev/compose.sh down
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SUPERSET_REF="7.0.0rc3"

if [[ ! -d "$REPO/superset" ]]; then
  echo "Cloning apache/superset at $SUPERSET_REF into $REPO/superset ..." >&2
  git clone --depth 1 --branch "$SUPERSET_REF" https://github.com/apache/superset.git "$REPO/superset"
fi
if [[ ! -d "$REPO/../spc/src/spc_core" ]]; then
  echo "Expected the spc-core checkout at $REPO/../spc (sibling of this repo)." >&2
  exit 1
fi

exec docker compose -p superset-spc \
  -f "$REPO/superset/docker-compose-light.yml" \
  -f "$REPO/dev/compose-spc.yml" \
  "$@"

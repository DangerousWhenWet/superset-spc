#!/usr/bin/env bash
# Build the Superset image with the SPC charts:  deploy/build.sh [extra docker build options, e.g. --no-cache]
#
#   SUPERSET_VERSION  Superset release to build on (default 7.0.0rc3); the official image and the frontend source both
#                     come from it
#   SUPERSET_IMAGE    official image to extend (default apache/superset:$SUPERSET_VERSION; e.g. ...-lean)
#   SPC_CORE_DIR      spc-core checkout (default ../spc, next to this repo)
#   IMAGE             tag of the result (default superset-spc:<superset version>-<superset-spc version>)
#
# The frontend build is memory hungry: Superset allows webpack an 8 GB heap. Stop other heavy containers (e.g. the dev
# environment's superset-node-light) first on a machine with 16 GB or less.
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
SUPERSET_VERSION=${SUPERSET_VERSION:-7.0.0rc3}
SUPERSET_IMAGE=${SUPERSET_IMAGE:-apache/superset:$SUPERSET_VERSION}
SPC_CORE_DIR=${SPC_CORE_DIR:-$ROOT/../spc}
SPC_VERSION=$(sed -n "s/^__version__ = '\(.*\)'/\1/p" "$ROOT/backend/src/superset_spc/__init__.py")
IMAGE=${IMAGE:-superset-spc:$SUPERSET_VERSION-$SPC_VERSION}

if [ ! -f "$SPC_CORE_DIR/pyproject.toml" ]; then
    echo "spc-core checkout not found at $SPC_CORE_DIR (set SPC_CORE_DIR)" >&2
    exit 1
fi

docker buildx build \
    --file "$ROOT/deploy/Dockerfile" \
    --build-context "spc=$SPC_CORE_DIR" \
    --build-arg "SUPERSET_VERSION=$SUPERSET_VERSION" \
    --build-arg "SUPERSET_IMAGE=$SUPERSET_IMAGE" \
    --tag "$IMAGE" \
    --load \
    "$@" \
    "$ROOT"
echo "built $IMAGE"

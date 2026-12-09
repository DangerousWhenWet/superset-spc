#!/usr/bin/env bash
# Build the Superset image with the SPC charts:  deploy/build.sh [extra docker build options, e.g. --no-cache]
#
#   SUPERSET_VERSION     Superset release to build on (default 7.0.0rc3); the official image and the frontend source
#                        both come from it
#   SUPERSET_IMAGE       official image to extend (default apache/superset:$SUPERSET_VERSION; e.g. ...-lean)
#   SUPERSET_SPC_SOURCE  where the backend comes from: `pypi` (superset-spc==<this checkout's version>) or `checkout`
#                        (built from backend/). Default: pypi for a release version (e.g. a v0.1.0 checkout), checkout
#                        for a development version (e.g. 0.1.1.dev0 on main), which is not on PyPI
#   SPC_CORE_DIR         optional spc-core checkout to install instead of spc-core from PyPI, e.g. to try unreleased
#                        spc-core changes
#   IMAGE                tag of the result (default superset-spc:<superset version>-<superset-spc version>)
#   SPC_SKIP_MEMORY_CHECK=1  build even with less than 9 GiB of memory available
#
# The frontend build is memory hungry: Superset allows webpack an 8 GB heap. Stop other heavy containers (e.g. the dev
# environment's superset-node-light) first on a machine with 16 GB or less. The script refuses to start with less than
# 9 GiB available: running out of memory makes Linux thrash, which can freeze the whole desktop.
set -euo pipefail

min_gib=9
available_gib=$(awk '/^MemAvailable:/ {print int($2 / 1048576)}' /proc/meminfo)
if [ "${SPC_SKIP_MEMORY_CHECK:-}" != 1 ] && [ "$available_gib" -lt "$min_gib" ]; then
    echo "Only $available_gib GiB of memory is available, and the frontend build needs $min_gib GiB. Free memory" \
         "first, for example: dev/compose.sh stop superset-node-light" >&2
    exit 1
fi

ROOT=$(cd "$(dirname "$0")/.." && pwd)
SUPERSET_VERSION=${SUPERSET_VERSION:-7.0.0rc3}
SUPERSET_IMAGE=${SUPERSET_IMAGE:-apache/superset:$SUPERSET_VERSION}
SPC_VERSION=$(sed -n "s/^__version__ = '\(.*\)'/\1/p" "$ROOT/backend/src/superset_spc/__init__.py")
IMAGE=${IMAGE:-superset-spc:$SUPERSET_VERSION-$SPC_VERSION}

# a release version is digits and dots only; anything else (0.1.1.dev0, 0.2.0rc1) is not on PyPI as such
if [[ $SPC_VERSION =~ ^[0-9]+(\.[0-9]+)*$ ]]; then default_source=pypi; else default_source=checkout; fi
SUPERSET_SPC_SOURCE=${SUPERSET_SPC_SOURCE:-$default_source}
case $SUPERSET_SPC_SOURCE in
    pypi | checkout) ;;
    *) echo "SUPERSET_SPC_SOURCE must be pypi or checkout, not '$SUPERSET_SPC_SOURCE'" >&2; exit 1 ;;
esac

SPC_CONTEXT=()
if [ -n "${SPC_CORE_DIR:-}" ]; then
    if [ ! -f "$SPC_CORE_DIR/pyproject.toml" ]; then
        echo "no spc-core checkout at SPC_CORE_DIR=$SPC_CORE_DIR" >&2
        exit 1
    fi
    SPC_CONTEXT=(--build-context "spc=$SPC_CORE_DIR")
fi

echo "superset-spc $SPC_VERSION from $SUPERSET_SPC_SOURCE, spc-core from ${SPC_CORE_DIR:-PyPI}"
docker buildx build \
    --file "$ROOT/deploy/Dockerfile" \
    "${SPC_CONTEXT[@]}" \
    --build-arg "SUPERSET_VERSION=$SUPERSET_VERSION" \
    --build-arg "SUPERSET_IMAGE=$SUPERSET_IMAGE" \
    --build-arg "SUPERSET_SPC_SOURCE=$SUPERSET_SPC_SOURCE" \
    --build-arg "SUPERSET_SPC_VERSION=$SPC_VERSION" \
    --tag "$IMAGE" \
    --load \
    "$@" \
    "$ROOT"
echo "built $IMAGE"

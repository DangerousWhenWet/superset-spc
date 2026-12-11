#!/usr/bin/env bash
# Test the built backend distributions (backend/dist/*.whl and *.tar.gz) the way users get them: in a fresh container
# per Python version, install the wheel, unpack the sdist, and run the sdist's test suite against the installed wheel.
# Superset's supported Pythons get Superset 7.0's own pandas/numpy pins; a last run pins the lowest versions
# backend/pyproject.toml declares.
#
# Usage (from the repo root, after building in backend/):  dev/check_dist.sh [dist directory]
#   SPC_CORE_DIST  a directory with an spc-core wheel to install it from, e.g. before spc-core is on PyPI; by default
#                  spc-core comes from PyPI
set -euo pipefail

DIST=$(realpath "${1:-backend/dist}")
# without this, docker would create a missing $DIST as root and the tests would fail on an empty mount
if ! compgen -G "$DIST/*.whl" >/dev/null || ! compgen -G "$DIST/*.tar.gz" >/dev/null; then
    echo "No wheel and sdist in $DIST: build them first (cd backend && python -m build)." >&2
    exit 1
fi
SUPERSET_PINS="pandas==2.3.3 numpy<2.5"                   # Superset 7.0's pyproject.toml
LOWEST="pandas==2.0.0 numpy==1.23.5"                      # keep in step with backend/pyproject.toml
MOUNTS=(-v "$DIST:/dist:ro")
FIND_LINKS=''
if [ -n "${SPC_CORE_DIST:-}" ]; then
    MOUNTS+=(-v "$(realpath "$SPC_CORE_DIST"):/spc-core:ro")
    FIND_LINKS='--find-links /spc-core'
fi

read -r -d '' SCRIPT <<'INNER' || true
set -e
python -m venv /venv && . /venv/bin/activate
pip install -q --disable-pip-version-check $FIND_LINKS "$(ls /dist/*.whl)" pytest $EXTRA
mkdir /work && tar -xzf /dist/*.tar.gz -C /work && cd /work/superset_spc-*
python -c "import sys, superset_spc, spc_core, pandas
assert 'site-packages' in superset_spc.__file__, superset_spc.__file__
print(f'python {sys.version.split()[0]}: superset-spc {superset_spc.__version__}, spc-core {spc_core.__version__}, pandas {pandas.__version__}')"
python -m pytest -q -p no:cacheprovider | tail -1
INNER

run() {  # python version, extra pip requirements
  docker run --rm -e EXTRA="$2" -e FIND_LINKS="$FIND_LINKS" -e PIP_ROOT_USER_ACTION=ignore "${MOUNTS[@]}" \
      "python:$1-slim" bash -c "$SCRIPT"
}
for python in 3.11 3.12; do run "$python" "$SUPERSET_PINS"; done
run 3.11 "$LOWEST"

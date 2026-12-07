# syntax=docker/dockerfile:1
#
# Apache Superset with the SPC charts: the official image, plus superset-spc (and spc-core) installed in its Python
# environment, and its frontend rebuilt from the same Superset release with the chart plugins registered.
#
# Build with deploy/build.sh: it picks the backend source from the checkout's version and tags the image. The repo root
# is the build context (see .dockerignore); the frontend plugin always comes from it. The Python packages come from:
#   SUPERSET_SPC_SOURCE=pypi      superset-spc==SUPERSET_SPC_VERSION from PyPI, spc-core with it: for a release
#                                 checkout (a vX.Y.Z tag), whose frontend matches that backend
#   SUPERSET_SPC_SOURCE=checkout  the backend built from this checkout (e.g. a .dev version on main), spc-core from PyPI
# Either way, an spc-core checkout passed as the named build context `spc` replaces spc-core from PyPI.
# Superset still needs a configuration that registers the operations; see deploy/superset_config.py.

ARG SUPERSET_VERSION=7.0.0rc3
# The official image to extend; e.g. apache/superset:7.0.0rc3-lean for fewer bundled database drivers
ARG SUPERSET_IMAGE=apache/superset:${SUPERSET_VERSION}

######################################################################
# Locally built wheels, if any: the backend (checkout source) and spc-core (an `spc` build context)
######################################################################
# empty unless build.sh passes an spc-core checkout as the `spc` build context, which replaces this stage
FROM scratch AS spc

FROM python:3.11-slim AS wheels
ARG SUPERSET_SPC_SOURCE=pypi
COPY backend/pyproject.toml backend/README.md backend/LICENSE /src/superset-spc/
COPY backend/src /src/superset-spc/src
# the globs let these copies match nothing when `spc` is the empty stage above
COPY --from=spc pyproject.tom[l] README.m[d] LICENS[E] /src/spc/
COPY --from=spc sr[c] /src/spc/src/
RUN --mount=type=cache,target=/root/.cache/pip \
    mkdir /wheels \
    && if [ "$SUPERSET_SPC_SOURCE" = checkout ]; then pip wheel --no-deps --wheel-dir /wheels /src/superset-spc; fi \
    && if [ -f /src/spc/pyproject.toml ]; then pip wheel --no-deps --wheel-dir /wheels /src/spc; fi

######################################################################
# Superset's frontend at the same release, with the chart plugins added (as in Superset's own Dockerfile)
######################################################################
FROM node:24-trixie-slim AS frontend
ARG SUPERSET_VERSION
RUN apt-get update \
    && apt-get install -y --no-install-recommends build-essential python3 zstd ca-certificates \
    && rm -rf /var/lib/apt/lists/*
ENV PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true \
    npm_config_fetch_retries=5 \
    npm_config_fetch_retry_mintimeout=20000 \
    npm_config_fetch_retry_maxtimeout=120000 \
    npm_config_fetch_timeout=600000
ADD --keep-git-dir=false https://github.com/apache/superset.git#${SUPERSET_VERSION} /app
WORKDIR /app/superset-frontend
COPY frontend plugins/plugin-chart-spc
COPY deploy/register_plugins.py /tmp/register_plugins.py
# npm ci only accepts a lockfile that matches package.json, so bring it up to date for the added workspace package
RUN python3 /tmp/register_plugins.py . \
    && npm install --package-lock-only --ignore-scripts --no-audit --no-fund
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
# writes ../superset/static/assets (and the service worker), which is all the final image takes from this stage
RUN npm run build

######################################################################
# The official image with both added
######################################################################
FROM ${SUPERSET_IMAGE}
ARG SUPERSET_SPC_SOURCE=pypi
ARG SUPERSET_SPC_VERSION
USER root
# Superset's own packages (pandas, numpy, ...) already satisfy the requirements and are left as they are
RUN --mount=type=bind,from=wheels,source=/wheels,target=/wheels \
    set -e; \
    if [ "$SUPERSET_SPC_SOURCE" = pypi ]; then \
        [ -n "$SUPERSET_SPC_VERSION" ] || { echo "SUPERSET_SPC_VERSION is required" >&2; exit 1; }; \
        set -- "superset-spc==$SUPERSET_SPC_VERSION"; \
    else \
        set --; \
    fi; \
    for wheel in /wheels/*.whl; do if [ -e "$wheel" ]; then set -- "$@" "$wheel"; fi; done; \
    uv pip install --no-cache --python /app/.venv/bin/python "$@"
RUN rm -rf /app/superset/static/assets
COPY --from=frontend --chown=superset:superset /app/superset/static/assets /app/superset/static/assets
COPY --from=frontend --chown=superset:superset /app/superset/static/service-worker.j[s] /app/superset/static/
USER superset

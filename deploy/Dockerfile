# syntax=docker/dockerfile:1
#
# Apache Superset with the SPC charts: the official image, plus spc-core and superset-spc installed in its Python
# environment, and its frontend rebuilt from the same Superset release with the chart plugins registered.
#
# Build with deploy/build.sh (it passes the build contexts and tags the image). The repo root is the main build
# context (see .dockerignore); the spc-core checkout is the named context `spc`.
# Superset still needs a configuration that registers the operations; see deploy/superset_config.py.

ARG SUPERSET_VERSION=7.0.0rc3
# The official image to extend; e.g. apache/superset:7.0.0rc3-lean for fewer bundled database drivers
ARG SUPERSET_IMAGE=apache/superset:${SUPERSET_VERSION}

######################################################################
# Wheels of spc-core and superset-spc (pure Python), built from the source checkouts
######################################################################
FROM python:3.11-slim AS wheels
COPY --from=spc pyproject.toml README.md LICENSE /src/spc/
COPY --from=spc src /src/spc/src
COPY backend/pyproject.toml backend/README.md /src/superset-spc/
COPY backend/src /src/superset-spc/src
RUN --mount=type=cache,target=/root/.cache/pip \
    pip wheel --no-deps --wheel-dir /wheels /src/spc /src/superset-spc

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
USER root
RUN --mount=type=bind,from=wheels,source=/wheels,target=/wheels \
    uv pip install --no-cache --python /app/.venv/bin/python /wheels/*.whl
RUN rm -rf /app/superset/static/assets
COPY --from=frontend --chown=superset:superset /app/superset/static/assets /app/superset/static/assets
COPY --from=frontend --chown=superset:superset /app/superset/static/service-worker.j[s] /app/superset/static/
USER superset

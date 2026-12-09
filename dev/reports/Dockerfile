# The dev Superset image plus Playwright and a headless Chromium, for the Celery worker of the `reports` profile
# (dev/compose-spc.yml). Superset's own image does the same when it is built with INCLUDE_CHROMIUM=true.
FROM superset-spc-superset-light:latest
USER root
ENV PLAYWRIGHT_BROWSERS_PATH=/usr/local/share/playwright-browsers
RUN apt-get update \
    && apt-get install -y --no-install-recommends libatomic1 \
    && uv pip install "playwright>=1.62.0,<2" \
    && playwright install-deps chromium \
    && playwright install chromium \
    && rm -rf /var/lib/apt/lists/*
USER superset

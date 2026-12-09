# Roadmap

Possible next steps after release 0.1.0. [docs/qol-plan.md](docs/qol-plan.md) has the detailed plan for the usability
features. The list is not a commitment, and the items have no fixed order. Items that need changes to the calculations
also need changes to [spc-core](https://github.com/DangerousWhenWet/spc). Refer to its
[ROADMAP.md](https://github.com/DangerousWhenWet/spc/blob/main/ROADMAP.md).

## Charts

- np, c and u charts. These are the remaining standard attribute charts. Use the p chart as the template:
  `spc_p` in the backend and `src/p/` in the frontend. Each chart needs an operation, a plugin, thumbnails and tests.
- Stages. A stage is a phase of the process, for example before and after a process change. Each stage gets its own
  limits on the same chart. The result format of the operations already has the limits on each row, so the
  frontend can draw limits that change.
- XmR from aggregated data. The XmR chart reads raw values only. An option could read one value for each time period,
  for example a daily average.

## Distribution

- Superset 7.0.0. Superset 7.0.0 is not released (2026-12-06: the latest tag is 7.0.0rc3). When it is released:
  1. Change `7.0.0rc3` to `7.0.0` in all files: `git grep 7.0.0rc3`.
  2. Rebuild the dev environment and the Docker image.
  3. Run the end-to-end tests on both.
  4. Make a release.
- A prebuilt Docker image, for example on GitHub Container Registry or Docker Hub. At this time, users must build the
  image. The frontend build needs up to 8 GB of memory and takes a long time.

## Project

- Continuous integration, for example GitHub Actions. Run the backend tests, the frontend lint, type check and tests,
  and the distribution check on each push.

# Changelog

The version lives in `VERSION`. The dashboard header and `GET /api/health`
show the running version.

## 1.0.1 — 2026-11-25

### Fixed

- **GPU card:** when the server has an NVIDIA driver but the dashboard cannot
  read the GPU, the Status page now shows a GPU card that says why and what to
  do, instead of hiding it:
  - the driver was updated but the old one is still loaded
    ("driver/library version mismatch"): reboot the server, then `make up`;
  - the backend was started without GPU access (Docker restarts it that way
    after a reboot): run `make up`.

- **Starting an app with a broken container:** start now tries every
  container and lists the ones Docker refused (e.g. a leftover whose network
  was deleted), instead of stopping at the first and leaving the website down.

### Added

- **Power button on website tiles** (Websites page) and **Start / Stop /
  Restart** for applications (Services page). Control works for the whole
  Docker app behind a website, after a one-time "Allow control" that puts its
  containers on the Settings allowlist. Stopping asks for confirmation.
- Versioning: `VERSION`, this changelog, and the version in the dashboard
  header and `GET /api/health`.

## 1.0.0

Everything before versioning started: remote desktop through Guacamole,
terminal, status and disk usage, GPU usage, network recorder, websites hub,
applications with start/stop, Steam control, and `make up` / `make up-lite`.

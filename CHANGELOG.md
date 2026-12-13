# Changelog

The version lives in `VERSION`. The dashboard header and `GET /api/health`
show the running version.

## Unreleased — `windows` branch

### Added

- **Run on a Windows PC** with Docker Desktop: `just up`, `just down`,
  `just doctor`, and the other recipes in `justfile` (logic in
  `scripts/windows/ronnyhub.ps1`). `docker-compose.windows.yml` maps the
  Windows drives, runs Moonlight-Web on the Compose network with its WebRTC
  ports published, and sets the time zone and home router from Windows.
  `docker-compose.windows-gpu.yml` adds the NVIDIA GPU when `nvidia-smi` works.
  Guacamole is not started on Windows (Windows Home has no RDP server).

### Fixed

- `.gitattributes` keeps `*.sh` files LF. A Windows checkout with
  `core.autocrlf` turned them CRLF, which broke the terminal container's
  login script and the Steam forced-command tests.

### Changed

- The Caddyfile's `/stream` upstream reads `STREAM_UPSTREAM`; the default is
  unchanged (`host.docker.internal:8091`), so Ubuntu behaves as before.

## 1.2.0 — 2026-12-13

### Changed

- **Remote Desktop page:** the embedded window now shows the Sunshine stream
  through **Moonlight-Web** instead of Guacamole. A **Moonlight | Guacamole**
  switch above it falls back to Guacamole (remembered per browser). The
  "Low-latency stream (beta)" button stays and opens Moonlight in its own
  tab; the Guacamole button is now "Open Guacamole". Guacamole's phone
  keyboard/touchpad overlay only shows in Guacamole mode.
- `make up`, `make refresh`, `restart`, and `logs` now include Moonlight-Web
  (the `stream` profile). `make up-lite` still leaves both viewers off.

### Added

- Remote Desktop status shows **Sunshine** (answering on the host) and the
  **Moonlight-Web** container next to the Guacamole parts; the setup
  checklist and connection text describe the active viewer.

## 1.1.1 — 2026-12-13

### Changed

- **Live Status page:** the CPU, RAM, GPU, temperature, uptime, and network
  cards update by themselves every 2 seconds. Polling pauses while the browser
  tab is hidden and resumes at once when it comes back; the Refresh button
  still works.

## 1.1.0 — 2026-12-13

### Added

- **Temperatures on the Status page:** the CPU card shows the CPU package
  temperature (AMD `Tctl`, Intel `Package id 0`, or an ARM `cpu_thermal`
  sensor) and the GPU card shows the GPU temperature next to the VRAM. A
  server without a known sensor simply shows no temperature.
  `GET /api/system` now returns `cpu_temperature` and `gpus[].temperature`
  (°C, or `null`).

## 1.0.3 — 2026-11-26

### Fixed

- **GPU card vanished after automatic updates:** a systemd `daemon-reload`
  took the running backend's `/dev/nvidia*` access away, so `nvidia-smi`
  failed with "Failed to initialize NVML: Unknown Error" until the backend was
  restarted. `docker-compose.gpu.yml` now hands the GPU over through CDI
  (`nvidia.com/gpu=all`, the spec the NVIDIA Container Toolkit keeps current),
  which a reload keeps. The Makefile adds it when that spec exists;
  `make preflight` prints the `nvidia-ctk cdi generate` command when it
  doesn't. Run `make up` once on the server to switch over.

## 1.0.2 — 2026-11-25

### Fixed

- **GPU card:** also explains the case where the server has an NVIDIA card but
  no NVIDIA driver loaded at all (seen after a reboot into a new kernel whose
  NVIDIA module package was left half installed by automatic updates). It
  gives the commands to finish the update: `sudo dpkg --configure -a`,
  `sudo apt full-upgrade`, reboot, `make up`.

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

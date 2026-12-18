# Changelog

The version lives in `VERSION`. The dashboard header and `GET /api/health`
show the running version.

## 1.7.0 — 2026-12-18

### Added

- **Gameboy mode, touch areas:** **Edit** → add **Touch area** puts a
  rectangle on the pad that only moves the cursor. A touch that starts in it
  never presses a button, also when a button lies under it, so a thumb that
  lands a little off while aiming does not fire anything. Taps and two-finger
  scrolling work in it as on the rest of the pad. It is dragged to move it and
  resized by its corner, upright and sideways separately. While editing,
  buttons under it are drawn dashed, and new buttons are placed outside it.

## 1.6.0 — 2026-12-18

### Added

- **Gameboy mode, joysticks:** **Edit** → add **Joystick** puts a stick on the
  pad, with 2 to 8 keys around its rim (W, D, S, A to start). Push it towards a
  key to hold that key; push it between two keys to hold both, so W and D
  together on the diagonal. The middle holds nothing, and lifting lets go of
  everything. Each key can be changed, the number of keys set, and the whole
  ring turned in steps of 5°. It is moved and resized like a button.

## 1.5.0 — 2026-12-17

### Added

- **Gameboy mode, button opacity:** a slider under **Edit** sets how see-through
  the buttons are, from barely visible to solid. Each profile keeps its own.
  Saved profiles start at about the look they had.

### Changed

- **Gameboy mode, sideways:** the settings bar can be dragged anywhere with its
  **Move** handle, so it no longer blocks the buttons in the top corners. This
  replaces the small up/down button.

## 1.4.0 — 2026-12-17

### Changed

- **Gameboy mode, sideways:** the stream fills the whole screen with
  see-through buttons over it, like Remote Play, and the whole picture is the
  touchpad. Android phones turn sideways by themselves; iPhones show a hint.
  The bar is folded into a small menu button at the top. While that menu is
  open, touches go to Moonlight, so its own side menu works.
- Each button has its own place upright and sideways. Saved layouts carry over:
  until a button is moved sideways, it keeps its distance to the nearest side.
- Upright, the stream stays on top with the pad below it.

### Fixed

- A quick flick on the pad made Chrome ignore the next tap, for example on Save.

## 1.3.0 — 2026-12-17

### Added

- **Gameboy mode** (phones, Remote Desktop page with Moonlight): the stream
  moves to the top of the screen and a pad fills the rest. The pad is a
  touchpad (move, tap to click, two-finger tap for right click, two fingers to
  scroll) with your own buttons on it: letters, numbers, Esc, Tab, Shift, F-keys,
  arrows, symbols, and mouse buttons. A button is held for as long as you touch
  it, also together with others and while the cursor moves.
- **Button profiles:** add, drag, resize, and remove buttons, set the cursor
  speed, and keep several named profiles ("Game" and "Desktop" to start with).
  They are saved on the server, so every phone and address sees the same ones
  (`GET`/`PUT /api/gamepad`).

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

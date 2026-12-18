# Progress

Milestone registry. Full instructions are in `guidelines/milestones/`. Keep the
checkboxes here in sync with each milestone file.

## Milestone 01 — Web terminal (`guidelines/milestones/01-web-terminal.md`)

Status: implemented; waiting for confirmation on the real server.

- [x] Terminal image builds and is served at `/terminal/` through Caddy
- [x] Cross-origin websocket refused; dashboard origin reaches the host SSH password prompt
- [x] Unsafe usernames refused
- [x] Desktop and phone layout without horizontal overflow
- [ ] User logs in and runs commands on the real server
- [ ] User confirms typing works on a real phone

## Milestone 02 — Disk usage explorer (`guidelines/milestones/02-disk-usage-explorer.md`)

Status: implemented; waiting for confirmation on the real server.

- [x] `make test` passes
- [x] `/api/disk-usage` lists folders largest first and marks other mounts
- [x] Unsafe paths refused (400/404)
- [x] Drill-down UI works on desktop and phone
- [ ] Extra drives open from their buttons on the real server

## Milestone 03 — One-command setup and reboot recovery (`guidelines/milestones/03-setup-and-reboot.md`)

Status: implemented; waiting for confirmation on the real server.

- [x] `make help` is accurate and grouped
- [x] `make setup` is safe and produces a working Guacamole schema
- [x] `make preflight` and `make doctor` work
- [ ] `make up` on the real server starts all 8 containers and prints URLs
- [ ] Stack returns after a real reboot without running `make`

## Milestone 04 — GPU usage on the Status page (`guidelines/milestones/04-gpu-status.md`)

Status: implemented; waiting for confirmation on the real server.

- [x] `make test` passes
- [x] Backend reads NVIDIA GPU usage and VRAM when the GPU override is active
- [x] GPU card hidden when no NVIDIA runtime is available
- [x] GPU and CPU temperatures read from nvidia-smi and the host's hwmon sensors (1.1.0)
- [ ] User sees the GPU card on the real server after `make up`
- [ ] GPU card survives `sudo systemctl daemon-reload` on the real server

## Milestone 05 — Terminal UI frontend (`guidelines/milestones/05-tui-frontend.md`)

Status: deprecated (2026-11-02, user decision). Frozen, still runs; no new features. The open item is no longer pursued.

- [x] `make tui` opens the TUI against the running stack
- [x] Every tab loads real data from the running backend
- [x] Headless Textual tests drive every tab and pass (now `make test-tui`)
- [x] Confirmation rules match the browser
- [x] Unsafe SSH usernames refused
- [ ] User confirms the TUI works on the real server

## Milestone 06 — Steam control and Remote Play (`guidelines/milestones/06-steam-control.md`)

Status: implemented; waiting for confirmation on the real server.

- [x] `make test` passes, including the forced command refusing every verb except status/start/stop
- [x] `GET /api/steam` reports `not set up` before setup; stop without confirmation returns 409
- [x] The forced command reports a running Steam and does not start a second copy
- [x] The Steam card fits desktop and phone widths
- [x] Real SSH path: `status` works and other commands are refused
- [x] Big Picture is allowed end to end; tests pass
- [ ] On the real server: Start, Big Picture, and Stop work from the phone
- [ ] User pairs a Steam Link device and streams a game

## Milestone 07 — `make up` sets up everything (`guidelines/milestones/07-guided-make-up.md`)

Status: implemented; waiting for confirmation on the real server.

- [x] `make env` creates `.env` once and never overwrites it
- [x] Without a TTY, host setup only reports the real state
- [x] With answers, it creates a working Guacamole connection and changes the `guacadmin` password
- [x] "n" is remembered; `make setup-host` asks again
- [x] `make test` still passes
- [ ] On the real server, one `make up` finishes setup and the phone reaches the desktop

## Milestone 06 — Experimental Sunshine + Moonlight-Web stream (`guidelines/milestones/06-sunshine-stream-experiment.md`)

Status: in progress (experiment on the `exp` branch).

- [x] Moonlight-Web served at `/stream/`
- [x] `make install-sunshine` installs and starts Sunshine
- [ ] Moonlight-Web pairs with Sunshine
- [ ] Physical screen streams with keyboard, mouse and audio
- [ ] Works from a phone
- [ ] User decides whether to keep it

## Milestone 08 — Network quality recorder (`guidelines/milestones/08-network-monitor.md`)

Status: implemented; waiting for confirmation on the real server.

- [x] `make test` covers parsing, gateway detection, buckets, problem periods, the report, and the TUI tab
- [x] The live backend records the router, 1.1.1.1, and 8.8.8.8 every 30 s
- [x] The page renders on desktop and phone without horizontal overflow
- [ ] User confirms the Copy button and a multi-day graph on the real server

## Milestone 09 — RonnyHub theme and website hub (`guidelines/milestones/09-website-hub.md`)

Status: implemented; waiting for confirmation on the real server.

- [x] `make test` covers discovery, naming, scans, tags, address settings, and the TUI Websites tab
- [x] A throwaway stack on this server finds the real websites and names them
- [x] Browser walkthrough passes at desktop and phone width without horizontal overflow
- [x] Every page uses the orange-and-black theme; the chart palette passes the validator on dark
- [ ] After `make up` on the live stack, the user confirms the hub, including links from a phone
- [ ] A site started later appears by itself within a day

## Milestone 10 — Versioned website themes (`guidelines/milestones/10-themes.md`)

Status: implemented; waiting for confirmation on the real server.

- [x] `make test` covers fallback rules, version bumps, unknown tokens, and raw colors in `app.css`
- [x] RonnyHub renders the same colors as the live site on all nine pages
- [x] No RonnyHub orange or brand text on any page in Neutral and Neutral Light, apart from the Settings picker
- [x] Only the active theme's file is fetched, on first load and after a reload
- [x] A `THEME_VERSION = 2` build with no theme file edited builds, passes its tests, and parks old themes on Neutral
- [x] Desktop and phone width without horizontal overflow or JS errors
- [ ] After deploying to the live stack, the user switches themes on a real desktop and phone

## Milestone 11 — What is using the CPU, RAM, and GPU (`guidelines/milestones/11-usage-breakdown.md`)

Status: implemented; waiting for confirmation on the real server.

- [x] Grouping, pmon parsing, and percentages covered by `backend/tests/test_usage.py`
- [x] Live host sample groups containers, Firefox, GNOME, VS Code, and services correctly
- [x] CPU and RAM popups work at desktop and phone width without overflow or JS errors
- [ ] After a reboot and `make up`, the GPU popup lists the apps using the GPU
- [ ] User confirms the popups on the live stack

## Milestone 12 — Gameboy mode (`guidelines/milestones/12-gameboy-mode.md`)

Status: implemented; waiting for confirmation on the real server.

- [x] `make test` covers profile storage and validation, key and modifier handling, and the touchpad rules
- [x] The pad drives the pinned Moonlight-Web input code: keys, held modifiers, mouse buttons, cursor, scroll
- [x] A stream opened in Gameboy mode stays in the frame
- [x] Buttons can be added, moved, resized, and removed; profiles can be created, renamed, switched, and deleted, and survive a reload
- [x] Portrait and landscape phone layouts fit without overflow
- [x] Sideways, the pad lies over a full-screen stream, and layouts saved upright carry over without overlaps
- [x] Sideways, the settings bar can be dragged off any button, and each profile has its own button opacity
- [x] A joystick holds the key it points at and both keys between two; it can be added, moved, resized, turned, given 2-8 keys, and saved
- [x] A touch area only moves the cursor: a touch that starts in it presses no button, also one under it; it can be added, moved, resized, and saved
- [ ] User plays a game with it on a real phone (1.3.0 and 1.4.0 tried and liked; 1.5.0, the 1.6.0 joystick, and the 1.7.0 touch area still to confirm)

## Backlog (no milestone file yet)

These are described in `handoff.md` under "Known Unfinished Work". Write a
milestone file before starting one.

- Containerized frontend development (`docker-compose.dev.yaml`, no host npm)
- Remote desktop reliability and stronger input capture
- Remote audio through Guacamole/RDP

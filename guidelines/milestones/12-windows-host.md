# Milestone 12 — Run RonnyHub on a Windows PC (`windows` branch)

## Objective

The user can start the whole dashboard on their own Windows 11 Home PC
(Docker Desktop, WSL 2 engine, NVIDIA RTX 5070) with one command, `just up`,
and use it from other devices on the LAN.

User decisions (2026-12-13): the work lives on a `windows` branch, and the
Windows command interface is a `justfile` (the Makefile stays the Ubuntu
interface; `make` is not installed on Windows).

## Dependencies

None. Ubuntu behavior must not change: `docker-compose.yml` is untouched, and
the one shared edit (the Caddyfile `/stream` upstream) defaults to the old
address.

## Existing-state check

Before changing anything, run `just doctor` and `just status`, and check the
criteria below against the running stack.

## Scope

- `justfile`, `scripts/windows/ronnyhub.ps1` (the logic; Windows PowerShell 5.1)
- `docker-compose.windows.yml`, `docker-compose.windows-gpu.yml`
- `proxy/Caddyfile` (`{$STREAM_UPSTREAM}` with the Ubuntu default)
- README, PLAN.md, handoff.md, CHANGELOG.md

Out of scope: rewriting Linux-only backend features for Windows (host
`/proc` process list, Websites port scan, Steam control, host setup steps).

## How it works

- Docker Desktop runs containers in its own Linux VM. Windows drives appear
  there as `/run/desktop/mnt/host/<letter>`.
- The VM root `/` cannot be bind-mounted (Docker refuses `rslave`: "not a
  shared mount", and `rprivate`: "contains the daemon root"), so on Windows
  `/host-root` and `/host-mnt` are the Windows drives.
- Moonlight-Web cannot use host networking (that is the VM's network), so it
  runs on the Compose network, publishes UDP 40000-40010, and announces the
  PC's LAN address with `WEBRTC_NAT_1TO1_HOST`. Caddy reaches it as
  `moonlight-web:8091`.
- The script sets `TZ` (from the Windows time zone), `STREAM_HOST_IP`, and
  `NETMON_GATEWAY` (from the default route) unless `.env` sets them.
- The GPU file is added only when `nvidia-smi` works on Windows.
- Guacamole is not started: Windows 11 Home has no RDP server.

## Accepted limitations

- The Status page's CPU, RAM, uptime, and process popups describe Docker
  Desktop's VM, not all of Windows. CPU temperature is not shown.
- Drive cards include `wsl` and `wslg` (Docker Desktop mounts) next to `c`.
- Scanning all of `C:` in the disk usage explorer goes over Docker Desktop's
  file sharing and hits the 300 s limit; folders below it work.
- The Websites page finds no sites automatically (no host `/proc/net/tcp`);
  adding sites by hand works.
- Steam control and the guided host setup are Ubuntu only.
- RonnyHub returns after a reboot only once someone signs in to Windows and
  Docker Desktop starts (its "Start when you sign in" setting).

## Completion criteria

- [x] `just up` (its script) builds and starts all six containers healthy on the user's PC
- [x] Dashboard, `/api/health`, and `/stream/` answer on port 8080
- [x] GPU card shows the RTX 5070 with temperature
- [x] Drive card for `C:` and the disk usage explorer list Windows folders
- [x] Network page pings the real home router; times are in local time
- [x] `just doctor` reports Docker, start-at-login, OpenSSH Server, Sunshine, and GPU
- [ ] `just` itself runs every recipe (just was not installed during the session)
- [ ] User logs in on the Terminal page after enabling OpenSSH Server
- [ ] User pairs Moonlight-Web with Sunshine and streams the desktop from another device

## Verification

2026-12-13, on the user's PC, by running each recipe's exact command
(`powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "& ./scripts/windows/ronnyhub.ps1 <recipe>"`):

- `up`: all six containers `Healthy`; URLs printed for `192.168.0.214:8080`.
- `GET /api/health` → `version 1.2.0`; `GET /stream/` → 200.
- `GET /api/system` → GPU `NVIDIA GeForce RTX 5070`, 48 °C; drive `/c` 66 %.
- `GET /api/disk-usage?path=/c/Windows/Web` → Wallpaper, Screen, touchkeyboard.
- `GET /api/network` → router `192.168.0.1`; backend `date` shows CET.
- `doctor` → Docker ok, start-at-login warn, sshd fail (Stopped/Manual),
  Sunshine ok, GPU ok.
- `test` → first run: 8 Steam forced-command tests failed because
  `core.autocrlf=true` had checked out every `*.sh` with CRLF (this also broke
  `terminal-login.sh` in the terminal image). Fixed with `.gitattributes`
  (`*.sh text eol=lf`) and a fresh checkout of those files; then 91 backend
  tests OK and 10 frontend tests pass.

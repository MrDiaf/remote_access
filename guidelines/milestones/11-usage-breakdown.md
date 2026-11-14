# Milestone 11 — What is using the CPU, RAM, and GPU

## Objective

Clicking the CPU, RAM, or GPU card on the Status (Home) page opens a popup
listing the applications that use it, largest first, with their biggest
processes.

## Existing-state check

`GET /api/system` reports machine totals only. The backend already mounts the
host filesystem read-only at `/host-root`, which includes the host's `/proc`,
and has the Docker socket.

## Scope

- `backend/app/usage.py`: reads `/host-root/proc` (pid, comm, argv0, CPU
  ticks, RSS, cgroup), samples CPU over about one second, and groups each
  process into one application by its cgroup:
  - `docker-<id>.scope` → the container's Compose project (or container name)
  - the backend's own container (reads as `/` in its cgroup namespace) → its
    project, found through `HOSTNAME`
  - `app.slice` / `background.slice` units → desktop app (`snap.firefox…` →
    firefox, `app-gnome-steam-…` → steam)
  - `session.slice` → "Desktop session (GNOME)"
  - `session-N.scope` (SSH, terminals) → by program; `.vscode-server` → "VS Code"
  - other units → service name; kernel threads → "Linux kernel"
- GPU: `nvidia-smi pmon -c 1 -s um` (columns read from the header), only when
  the GPU override is active.
- `GET /api/system/usage?sort=cpu|memory|gpu`: top 12 apps, top 5 processes
  each, plus a total for the rest. 400 for any other sort.
- `docker_control.container_apps()`: running container id → (project, name).
- `docker-compose.gpu.yml`: `pid: host` so nvidia-smi can see the processes
  using the GPU (in its own PID namespace it lists none). The backend already
  has the Docker socket, so this grants no new control.
- Frontend: CPU/RAM/GPU cards are buttons; `components/UsagePopup.tsx`
  refreshes every 3 s while open; Escape, the X, or the backdrop closes it.

Out of scope: killing or controlling processes, history, AMD/Intel GPUs.

## Accepted limitations

- Memory is RSS per process, so shared memory is counted more than once and
  the sum can exceed the RAM card slightly. The popup says so.
- The GPU popup needs a working NVIDIA driver. On 2026-11-06 the host showed
  "Driver/library version mismatch" after a driver update, so the GPU card
  (and popup) stay hidden until a reboot.

## Completion criteria

- [x] Grouping, pmon parsing, and percentages covered by `backend/tests/test_usage.py`
- [x] Live host sample groups containers, Firefox, GNOME, VS Code, and services correctly
- [x] CPU and RAM popups work at 1280x900 and 390x800 without overflow or JS errors
- [ ] After a reboot and `make up`, the GPU popup lists the apps using the GPU
- [ ] User confirms the popups on the live stack

## Verification

- Backend unit tests in the backend image → 76 tests OK (2 skipped).
- Frontend image builds (`tsc && vite build`); `npm test` → 0 failures.
- `docker compose -f docker-compose.yml -f docker-compose.gpu.yml config -q` → OK.
- Throwaway backend + nginx on a separate network against the real host:
  `sort=cpu` → 200, `sort=bogus` → 400. Headless Chromium (Playwright 1.49)
  opened both popups at desktop and phone width, expanded a row, closed with
  Escape: no horizontal overflow, no console errors. Screenshots reviewed.
- GPU path not run: the host driver is in the mismatched state described above.

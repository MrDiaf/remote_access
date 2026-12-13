# Milestone 04 — GPU usage on the Status page

## Objective

Show GPU utilization and GPU memory (VRAM) next to CPU and RAM on the Status
page.

## Dependencies

None. Extends `GET /api/system` in `backend/app/system_info.py`.

## Scope

- Backend: `GpuStats` model, `gpus` on `SystemInfo`, `nvidia-smi` reader
- `docker-compose.gpu.yml`: grants the backend the NVIDIA GPU. Since
  2026-11-26 through CDI (`devices: [nvidia.com/gpu=all]`, from the spec the
  toolkit's `nvidia-cdi-refresh` service keeps in `/var/run/cdi`), which
  mounts `nvidia-smi` and NVML. The older `driver: nvidia` request lost the
  device access on every systemd `daemon-reload` (automatic updates), leaving
  "Failed to initialize NVML: Unknown Error" until the backend restarted
- `Makefile`: adds the override only when `nvidia-ctk cdi list` shows
  `nvidia.com/gpu=all` **and** `nvidia-smi -L` succeeds on the host (before
  2026-11-26: when `docker info` listed the `nvidia` runtime). Preflight
  prints the `nvidia-ctk cdi generate` command when the runtime exists but the
  spec does not. Since 2026-11-06: a
  driver package update left the old kernel module loaded ("driver/library
  version mismatch"), so the GPU request stopped the backend from starting.
  Now preflight warns and the stack starts without the GPU card until a reboot
- Frontend: one GPU stat card per GPU, API client type
- `backend/tests/test_gpu_stats.py`

Out of scope: AMD/Intel GPUs, per-process GPU usage, history graphs.

## Accepted limitations

- NVIDIA only, and only with the NVIDIA Container Toolkit installed. Without
  it the card is hidden and everything else works. AMD could be added later
  from sysfs (`gpu_busy_percent`, `mem_info_vram_*`) if the server has one.
- Plain `docker compose up` does not include the override; use `make up`.

## Completion criteria

- [x] `make test` passes (nvidia-smi parsing, `[N/A]` values skipped)
- [x] With the override, the backend container reads the RTX 3060 on this machine
- [x] Without the override, `gpus` is empty and the card is hidden
- [x] GPU and CPU temperatures read from nvidia-smi and the host's hwmon sensors (1.1.0)
- [ ] User sees the GPU card on the real server after `make up`
- [ ] GPU card survives `sudo systemctl daemon-reload` on the real server

## Verification

- `make test` → 6 tests OK.
- `docker compose -f docker-compose.yml -f docker-compose.gpu.yml run --rm --no-deps backend python -c '…_gpu_stats()'`
  → `NVIDIA GeForce RTX 3060, 2%, 776 MiB / 12 GiB`; without the override → `[]`.
- Frontend image builds (`tsc && vite build`).
- 2026-11-26 (CDI switch): `make test` → 86 backend tests OK, frontend 10 pass.
  `docker compose -f docker-compose.yml -f docker-compose.gpu.yml --profile remote config`
  OK; backend recreated with it shows `DeviceRequests` driver `cdi`,
  `nvidia.com/gpu=all`, and `nvidia-smi -L` in the container lists the
  RTX 3060. The `daemon-reload` check needs sudo and is left to the user.
- 2026-12-13 (temperatures, 1.1.0): `make test` → 90 backend tests OK,
  frontend 10 pass; frontend image builds. In the backend container
  `get_system_info()` returns `cpu_temperature=53.4` (k10temp `Tctl`) and,
  with the GPU override, `temperature=38.0` for the RTX 3060.
- 2026-12-13 (live refresh, 1.1.1): the Home/Status page polls
  `GET /api/system` every 2 s (one request at a time, paused while the tab is
  hidden). `make test` → 90 backend tests OK, frontend 10 pass; the frontend
  image builds (`tsc && vite build`). Not yet watched in a browser on the live
  stack.

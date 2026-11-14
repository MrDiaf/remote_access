"""Which applications use the CPU, RAM, and GPU (the Status page popups).

Reads the host's processes from the read-only host filesystem mount
(HOST_ROOT/proc), so the backend sees every process on the server, not only
its own container. Each process is put into one application by its cgroup:
Docker containers by Compose project, desktop apps by their app scope,
system services by unit name, and login-session programs by process name.
Read-only; nothing here can signal or change a process.
"""

from __future__ import annotations

import os
import re
import shutil
import subprocess
import time
from dataclasses import dataclass, field
from pathlib import Path

from .models import UsageApp, UsageBreakdown, UsageProcess, UsageTotals

SORT_KEYS = {"cpu": "cpu_percent", "memory": "memory", "gpu": "gpu_percent"}
MAX_APPS = 12
MAX_PROCESSES = 5
SAMPLE_SECONDS = 1.0
PF_KTHREAD = 0x00200000

_DOCKER_SCOPE = re.compile(r"docker-([0-9a-f]{64})\.scope$")
_SESSION_SCOPE = re.compile(r"/session-[^/]+\.scope$")
_UUID_OR_NUMBER = re.compile(r"-(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\d+)$")


def proc_root() -> Path:
    host = Path(os.environ.get("HOST_ROOT", "/host-root")) / "proc"
    return host if (host / "1").is_dir() else Path("/proc")


@dataclass
class _Process:
    pid: int
    name: str
    cgroup: str
    ticks: int
    rss: int
    program: str = ""
    kernel_thread: bool = False
    cpu_percent: float = 0.0
    gpu_percent: float = 0.0
    gpu_memory: int = 0


@dataclass
class _Group:
    id: str
    name: str
    kind: str
    processes: list[_Process] = field(default_factory=list)


def _read_process(root: Path, pid: int, page_size: int) -> _Process | None:
    base = root / str(pid)
    try:
        stat = (base / "stat").read_text()
        statm = (base / "statm").read_text().split()
        cgroup = (base / "cgroup").read_text()
        argv0 = (base / "cmdline").read_bytes().split(b"\0", 1)[0].decode(errors="replace")
    except (OSError, ValueError):
        return None
    # comm is in parentheses and may contain spaces or ")".
    start, end = stat.find("("), stat.rfind(")")
    if start < 0 or end < 0:
        return None
    fields = stat[end + 2 :].split()
    try:
        ticks = int(fields[11]) + int(fields[12])  # utime + stime
        rss = int(statm[1]) * page_size
        kernel_thread = bool(int(fields[6]) & PF_KTHREAD)
    except (IndexError, ValueError):
        return None
    path = "/"
    for line in cgroup.splitlines():
        # cgroup v2 line: "0::/system.slice/docker-<id>.scope"
        if line.startswith("0::"):
            path = line[3:] or "/"
            break
    # Inside the backend's cgroup namespace, other cgroups read as
    # "/../../system.slice/..." and the backend's own container as "/".
    while path.startswith("/.."):
        path = path[3:] or "/"
    return _Process(
        pid=pid,
        name=stat[start + 1 : end],
        cgroup=path,
        ticks=ticks,
        rss=rss,
        program=argv0,
        kernel_thread=kernel_thread,
    )


def _snapshot(root: Path) -> dict[int, _Process]:
    page_size = os.sysconf("SC_PAGE_SIZE")
    processes: dict[int, _Process] = {}
    try:
        entries = list(root.iterdir())
    except OSError:
        return processes
    for entry in entries:
        if entry.name.isdigit():
            process = _read_process(root, int(entry.name), page_size)
            if process:
                processes[process.pid] = process
    return processes


def _unit_name(unit: str) -> str:
    """Readable name for a systemd unit: snap.firefox.firefox-<uuid>.scope ->
    firefox, app-gnome-steam-1234.scope -> steam, postgresql@18-main.service ->
    postgresql."""
    name = re.sub(r"\.(scope|service|slice)$", "", unit)
    name = _UUID_OR_NUMBER.sub("", name)
    if name.startswith("snap."):
        name = name.split(".")[1]
    elif name.startswith("app-"):
        name = name[4:]
        for prefix in ("gnome-", "flatpak-", "dbus-:1.2-", "dbus-"):
            if name.startswith(prefix):
                name = name[len(prefix) :]
                break
        # Reverse-DNS desktop ids: org.mozilla.firefox -> firefox
        if name.count(".") >= 2:
            name = name.rsplit(".", 1)[1]
        name = _UUID_OR_NUMBER.sub("", name)
    name = name.split("@", 1)[0]
    return name or unit


def _own_container(containers: dict[str, tuple[str, str]]) -> str:
    # Docker sets a container's hostname to its short id.
    short_id = os.environ.get("HOSTNAME", "")
    for container_id, (app, _name) in containers.items():
        if short_id and container_id.startswith(short_id):
            return app
    return "server-control-panel"


def _session_program(process_name: str, program: str) -> str:
    if "/.vscode-server/" in program:
        return "VS Code"
    return Path(program).name or process_name


def classify(
    cgroup: str,
    process_name: str,
    containers: dict[str, tuple[str, str]],
    program: str = "",
    kernel_thread: bool = False,
) -> tuple[str, str, str]:
    """Return (id, name, kind) of the application a process belongs to.

    containers maps a full container id to (app name, container name)."""
    if kernel_thread:
        return "system:kernel", "Linux kernel", "system"
    match = _DOCKER_SCOPE.search(cgroup)
    if match:
        app, _container = containers.get(match.group(1), (match.group(1)[:12], match.group(1)[:12]))
        return f"container:{app}", app, "container"
    if cgroup in ("", "/"):
        app = _own_container(containers)
        return f"container:{app}", app, "container"
    if _SESSION_SCOPE.search(cgroup):
        # SSH and terminal logins run anything, so split them by program.
        name = _session_program(process_name, program)
        return f"session:{name}", name, "session"
    parts = cgroup.strip("/").split("/")
    if "session.slice" in parts or (parts[-1] == "init.scope" and "user.slice" in parts):
        return "desktop:gnome", "Desktop session (GNOME)", "desktop"
    if "app.slice" in parts or "background.slice" in parts:
        name = _unit_name(parts[-1])
        return f"desktop:{name}", name, "desktop"
    name = _unit_name(parts[-1])
    return f"service:{name}", name, "service"


def parse_pmon(output: str) -> dict[int, tuple[float, int]]:
    """Parse `nvidia-smi pmon -c 1 -s um` into {pid: (sm %, framebuffer bytes)}.
    The columns differ between driver versions, so they are read from the
    header line."""
    columns: list[str] = []
    usage: dict[int, tuple[float, int]] = {}
    for line in output.splitlines():
        if line.startswith("#"):
            if not columns:
                columns = line.lstrip("#").split()
            continue
        values = line.split()
        if not columns or len(values) < len(columns) - 1:
            continue
        row = dict(zip(columns, values))

        def number(key: str) -> float:
            try:
                return float(row.get(key, "-"))
            except ValueError:
                return 0.0

        try:
            pid = int(row.get("pid", "-"))
        except ValueError:
            continue
        sm, fb = number("sm"), number("fb")
        previous = usage.get(pid, (0.0, 0))  # one row per GPU
        usage[pid] = (previous[0] + sm, previous[1] + int(fb * 1024 * 1024))
    return usage


def _gpu_usage() -> dict[int, tuple[float, int]] | None:
    """None when there is no working NVIDIA GPU. Takes about one second, which
    doubles as the CPU sampling interval."""
    if not shutil.which("nvidia-smi"):
        return None
    try:
        result = subprocess.run(
            ["nvidia-smi", "pmon", "-c", "1", "-s", "um"],
            capture_output=True,
            text=True,
            timeout=5,
            check=True,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    return parse_pmon(result.stdout)


def build_breakdown(
    before: dict[int, _Process],
    after: dict[int, _Process],
    elapsed: float,
    containers: dict[str, tuple[str, str]],
    gpu: dict[int, tuple[float, int]] | None,
    sort: str,
    cpu_count: int,
    ticks_per_second: int,
) -> UsageBreakdown:
    key = SORT_KEYS[sort]
    process_key = "rss" if sort == "memory" else key
    groups: dict[str, _Group] = {}
    budget = max(elapsed, 0.001) * ticks_per_second * max(cpu_count, 1)
    for pid, process in after.items():
        previous = before.get(pid)
        if previous:
            # Percent of the whole machine, like the CPU card.
            process.cpu_percent = max(0, process.ticks - previous.ticks) / budget * 100
        if gpu and pid in gpu:
            process.gpu_percent, process.gpu_memory = gpu[pid]
        group_id, name, kind = classify(
            process.cgroup, process.name, containers, process.program, process.kernel_thread
        )
        groups.setdefault(group_id, _Group(group_id, name, kind)).processes.append(process)

    apps: list[UsageApp] = []
    for group in groups.values():
        processes = sorted(group.processes, key=lambda item: getattr(item, process_key), reverse=True)
        apps.append(
            UsageApp(
                id=group.id,
                name=group.name,
                kind=group.kind,
                cpu_percent=round(sum(item.cpu_percent for item in processes), 1),
                memory=sum(item.rss for item in processes),
                gpu_percent=round(sum(item.gpu_percent for item in processes), 1),
                gpu_memory=sum(item.gpu_memory for item in processes),
                process_count=len(processes),
                processes=[
                    UsageProcess(
                        pid=item.pid,
                        name=item.name,
                        cpu_percent=round(item.cpu_percent, 1),
                        memory=item.rss,
                        gpu_percent=round(item.gpu_percent, 1),
                        gpu_memory=item.gpu_memory,
                    )
                    for item in processes[:MAX_PROCESSES]
                ],
            )
        )
    apps.sort(key=lambda app: (getattr(app, key), app.memory), reverse=True)
    if sort == "gpu":
        apps = [app for app in apps if app.gpu_percent or app.gpu_memory]
    shown, rest = apps[:MAX_APPS], apps[MAX_APPS:]
    return UsageBreakdown(
        sort=sort,
        sampled_seconds=round(elapsed, 2),
        gpu_available=gpu is not None,
        apps=shown,
        other=UsageTotals(
            apps=len(rest),
            cpu_percent=round(sum(app.cpu_percent for app in rest), 1),
            memory=sum(app.memory for app in rest),
            gpu_percent=round(sum(app.gpu_percent for app in rest), 1),
            gpu_memory=sum(app.gpu_memory for app in rest),
        ),
    )


def get_usage(sort: str, containers: dict[str, tuple[str, str]]) -> UsageBreakdown:
    root = proc_root()
    before = _snapshot(root)
    started = time.monotonic()
    gpu = _gpu_usage()
    remaining = SAMPLE_SECONDS - (time.monotonic() - started)
    if remaining > 0:
        time.sleep(remaining)
    after = _snapshot(root)
    elapsed = time.monotonic() - started
    return build_breakdown(
        before,
        after,
        elapsed,
        containers,
        gpu,
        sort,
        os.cpu_count() or 1,
        os.sysconf("SC_CLK_TCK"),
    )

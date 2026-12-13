from __future__ import annotations

import os
import re
import shutil
import socket
import subprocess
import time
from pathlib import Path

import psutil

from .models import DiskStats, GpuStats, MemoryStats, NetworkAddress, NetworkStats, SystemInfo


def _disk_stats(name: str, mount: str, host_path: str | None) -> DiskStats:
    usage = psutil.disk_usage(mount)
    return DiskStats(
        name=name,
        mount=mount,
        host_path=host_path,
        total=usage.total,
        used=usage.used,
        free=usage.free,
        percent=usage.percent,
    )


def _directories(path: Path) -> list[Path]:
    try:
        return sorted(
            (entry for entry in path.iterdir() if entry.is_dir()),
            key=lambda entry: entry.name.casefold(),
        )
    except OSError:
        return []


def _mounted_media_disks(roots: str, host_roots: str) -> list[DiskStats]:
    """Find mounts one or two directories below each container-visible root.

    Ubuntu normally puts removable media at /run/media/<user>/<label>, while
    persistent data disks are commonly mounted at /mnt/<label>. The Compose
    service exposes both parent directories read-only. host_roots lists the
    matching host directories in the same order so the disk usage view can
    open each drive by its host path.
    """
    disks: list[DiskStats] = []
    seen_devices: set[int] = set()
    host_root_list = [value.strip() for value in host_roots.split(os.pathsep)] if host_roots else []

    for index, root in enumerate(value.strip() for value in roots.split(os.pathsep)):
        if not root:
            continue
        host_root = host_root_list[index] if index < len(host_root_list) else ""

        for entry in _directories(Path(root)):
            candidates = [entry]
            try:
                if not entry.is_mount():
                    candidates = _directories(entry)
            except OSError:
                continue

            for candidate in candidates:
                try:
                    if not candidate.is_mount():
                        continue
                    device = candidate.stat().st_dev
                    if device in seen_devices:
                        continue
                    seen_devices.add(device)
                    host_path = None
                    if host_root:
                        host_path = str(Path(host_root) / candidate.relative_to(root))
                    disks.append(_disk_stats(candidate.name, str(candidate), host_path))
                except OSError:
                    continue

    return disks


def _parse_nvidia_smi(output: str) -> list[GpuStats]:
    """Parse `nvidia-smi --query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu
    --format=csv,noheader,nounits`. Memory values are MiB, temperature °C."""
    gpus: list[GpuStats] = []
    for line in output.splitlines():
        parts = [part.strip() for part in line.rsplit(",", 4)]
        if len(parts) != 5:
            continue
        name, utilization, used_mib, total_mib, temperature_c = parts
        try:
            used = int(float(used_mib)) * 1024 * 1024
            total = int(float(total_mib)) * 1024 * 1024
            percent = float(utilization)
        except ValueError:
            # "[N/A]" on GPUs that do not report a value.
            continue
        try:
            temperature: float | None = float(temperature_c)
        except ValueError:
            temperature = None
        gpus.append(
            GpuStats(
                name=name,
                percent=percent,
                memory=MemoryStats(total=total, used=used, percent=round(used / total * 100, 1) if total else 0.0),
                temperature=temperature,
            )
        )
    return gpus


# hwmon driver -> sensor labels that mean "the CPU package", best first.
# k10temp/zenpower: AMD (Tctl is what the fan curve follows); coretemp: Intel;
# cpu_thermal: Raspberry Pi and other ARM boards.
CPU_SENSORS = {
    "k10temp": ("Tctl", "Tdie"),
    "zenpower": ("Tctl", "Tdie"),
    "coretemp": ("Package id 0",),
    "cpu_thermal": ("",),
}


def cpu_temperature_from(sensors: dict) -> float | None:
    """Pick the CPU package temperature from psutil.sensors_temperatures()."""
    for driver, labels in CPU_SENSORS.items():
        readings = sensors.get(driver) or []
        for label in labels:
            for reading in readings:
                if reading.label == label and reading.current > 0:
                    return round(reading.current, 1)
        # A known CPU driver with unexpected labels: its first real reading.
        for reading in readings:
            if reading.current > 0:
                return round(reading.current, 1)
    return None


def _cpu_temperature() -> float | None:
    try:
        return cpu_temperature_from(psutil.sensors_temperatures())
    except (AttributeError, OSError):
        return None


HOST_ROOT = Path(os.environ.get("HOST_ROOT", "/host-root"))
MODULE_VERSION = re.compile(r"Kernel Module.*?\s(\d+\.\d+(?:\.\d+)?)\s")


def gpu_notice_for(
    module_text: str | None, library_names: list[str], have_gpus: bool, nvidia_card: bool = False
) -> str | None:
    """Explain a missing GPU card. module_text is the host's
    /proc/driver/nvidia/version (None when no NVIDIA driver is loaded);
    library_names are the host's libnvidia-ml.so.<version> files; nvidia_card
    says whether the host has an NVIDIA graphics card at all."""
    if have_gpus:
        return None
    if module_text is None:
        if not nvidia_card:
            return None
        return (
            "The NVIDIA card has no driver loaded, often because an update was only half installed. "
            "On the server run: sudo dpkg --configure -a && sudo apt update && sudo apt full-upgrade, "
            "then reboot and run make up."
        )
    match = MODULE_VERSION.search(module_text)
    loaded = match.group(1) if match else None
    installed = sorted(
        (name.removeprefix("libnvidia-ml.so.") for name in library_names if re.fullmatch(r"libnvidia-ml\.so\.\d+\.\d+(\.\d+)?", name)),
        key=lambda version: [int(part) for part in version.split(".")],
    )
    if loaded and installed and installed[-1] != loaded:
        return (
            f"The NVIDIA driver was updated to {installed[-1]}, but {loaded} is still loaded, so nothing can use the GPU. "
            "Reboot the server, then run make up."
        )
    return "The dashboard has no access to the GPU. Run make up on the server and check its warnings."


def gpu_notice(gpus: list[GpuStats]) -> str | None:
    try:
        module_text: str | None = (HOST_ROOT / "proc/driver/nvidia/version").read_text()
    except OSError:
        module_text = None
    libraries = [path.name for path in (HOST_ROOT / "usr/lib/x86_64-linux-gnu").glob("libnvidia-ml.so.*")]
    return gpu_notice_for(module_text, libraries, bool(gpus), _has_nvidia_card())


def _has_nvidia_card() -> bool:
    """An NVIDIA (vendor 0x10de) display controller (class 0x03...) on the host's PCI bus."""
    for device in (HOST_ROOT / "sys/bus/pci/devices").glob("*"):
        try:
            if (device / "vendor").read_text().strip() == "0x10de" and (device / "class").read_text().startswith("0x03"):
                return True
        except OSError:
            continue
    return False


def _gpu_stats() -> list[GpuStats]:
    """NVIDIA GPUs only. nvidia-smi exists in the container only when Compose
    grants the GPU (docker-compose.gpu.yml, added by the Makefile when the
    NVIDIA CDI spec exists). Without it the Status page shows no GPU card."""
    if not shutil.which("nvidia-smi"):
        return []
    try:
        result = subprocess.run(
            [
                "nvidia-smi",
                "--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu",
                "--format=csv,noheader,nounits",
            ],
            capture_output=True,
            text=True,
            timeout=3,
            check=True,
        )
    except (OSError, subprocess.SubprocessError):
        return []
    return _parse_nvidia_smi(result.stdout)


def get_system_info(server_name: str) -> SystemInfo:
    memory = psutil.virtual_memory()
    main_disk = _disk_stats("Main drive", "/", "/")
    media_roots = os.environ.get("HOST_MEDIA_ROOTS", os.environ.get("HOST_MEDIA_ROOT", ""))
    host_media_roots = os.environ.get("HOST_MEDIA_HOST_ROOTS", "")
    disks = [main_disk, *_mounted_media_disks(media_roots, host_media_roots)]
    net = psutil.net_io_counters()

    addresses: list[NetworkAddress] = []
    for interface, values in psutil.net_if_addrs().items():
        for value in values:
            if value.family == socket.AF_INET and not value.address.startswith("127."):
                addresses.append(NetworkAddress(interface=interface, address=value.address))

    try:
        load_average = [round(value, 2) for value in os.getloadavg()]
    except OSError:
        load_average = []

    gpus = _gpu_stats()
    return SystemInfo(
        server_name=server_name,
        online=True,
        cpu_percent=psutil.cpu_percent(interval=0.1),
        memory=MemoryStats(total=memory.total, used=memory.used, percent=memory.percent),
        disk=main_disk,
        disks=disks,
        gpus=gpus,
        gpu_notice=gpu_notice(gpus),
        cpu_temperature=_cpu_temperature(),
        uptime_seconds=int(time.time() - psutil.boot_time()),
        load_average=load_average,
        network=NetworkStats(
            hostname=socket.gethostname(),
            addresses=addresses,
            bytes_sent=net.bytes_sent,
            bytes_recv=net.bytes_recv,
        ),
    )

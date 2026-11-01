from __future__ import annotations

import ipaddress
import os
import re
from copy import deepcopy
from pathlib import Path
from typing import Any

import yaml
from fastapi import HTTPException, status

from .models import DashboardSettings, DashboardSettingsUpdate, HubSettings, LinkConfig, RemoteDesktopConfig, RemoteInputSettings


CONFIG_DIR = Path(os.environ.get("CONFIG_DIR", "config"))
DATA_DIR = Path(os.environ.get("DATA_DIR", "data"))
SETTINGS_OVERRIDE = DATA_DIR / "settings.override.yml"
CONTAINER_NAME_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$")
HOST_NAME_RE = re.compile(r"^[a-zA-Z0-9]([a-zA-Z0-9.-]{0,251}[a-zA-Z0-9])?$")
REMOTE_KEYBOARD_LAYOUTS = {
    "en-us-qwerty",
    "en-gb-qwerty",
    "sv-se-qwerty",
    "da-dk-qwerty",
    "no-no-qwerty",
    "fi-fi-qwerty",
    "de-de-qwertz",
    "de-ch-qwertz",
    "fr-fr-azerty",
    "fr-be-azerty",
    "fr-ch-qwertz",
    "es-es-qwerty",
    "es-latam-qwerty",
    "it-it-qwerty",
    "pt-br-qwerty",
    "hu-hu-qwertz",
    "ja-jp-qwerty",
    "tr-tr-qwerty",
    "failsafe",
}
LOCAL_KEYBOARD_LAYOUTS = (REMOTE_KEYBOARD_LAYOUTS - {"failsafe"}) | {"auto"}
CAPTURE_RELEASE_SHORTCUTS = {"escape", "ctrl-alt", "ctrl-shift", "manual"}


def _read_yaml(primary_name: str, fallback_name: str) -> dict[str, Any]:
    primary = CONFIG_DIR / primary_name
    fallback = CONFIG_DIR / fallback_name
    path = primary if primary.exists() else fallback
    if not path.exists():
        return {}
    with path.open("r", encoding="utf-8") as handle:
        loaded = yaml.safe_load(handle) or {}
    if not isinstance(loaded, dict):
        return {}
    return loaded


def _deep_merge(base: dict[str, Any], override: dict[str, Any]) -> dict[str, Any]:
    merged = deepcopy(base)
    for key, value in override.items():
        if isinstance(value, dict) and isinstance(merged.get(key), dict):
            merged[key] = _deep_merge(merged[key], value)
        else:
            merged[key] = deepcopy(value)
    return merged


def _read_settings_override() -> dict[str, Any]:
    if not SETTINGS_OVERRIDE.exists():
        return {}
    with SETTINGS_OVERRIDE.open("r", encoding="utf-8") as handle:
        loaded = yaml.safe_load(handle) or {}
    return loaded if isinstance(loaded, dict) else {}


def _sanitize_container_names(names: list[str]) -> list[str]:
    clean: list[str] = []
    for name in names:
        trimmed = name.strip()
        if trimmed and CONTAINER_NAME_RE.match(trimmed) and trimmed not in clean:
            clean.append(trimmed)
    return clean


def _sanitize_choice(value: Any, allowed: set[str], fallback: str) -> str:
    candidate = str(value or "").strip().lower()
    return candidate if candidate in allowed else fallback


def _load_remote_input_settings(raw: Any) -> RemoteInputSettings:
    remote = raw.get("remote_desktop", {}) if isinstance(raw, dict) else {}
    input_settings = remote.get("input", {}) if isinstance(remote, dict) else {}
    if not isinstance(input_settings, dict):
        input_settings = {}

    return RemoteInputSettings(
        local_keyboard_layout=_sanitize_choice(input_settings.get("local_keyboard_layout"), LOCAL_KEYBOARD_LAYOUTS, "auto"),
        remote_keyboard_layout=_sanitize_choice(
            input_settings.get("remote_keyboard_layout"), REMOTE_KEYBOARD_LAYOUTS, "en-us-qwerty"
        ),
        capture_release_shortcut=_sanitize_choice(
            input_settings.get("capture_release_shortcut"), CAPTURE_RELEASE_SHORTCUTS, "escape"
        ),
    )


def _sanitize_remote_input_settings(settings: RemoteInputSettings) -> RemoteInputSettings:
    raw = settings.model_dump()
    return RemoteInputSettings(
        local_keyboard_layout=_sanitize_choice(raw.get("local_keyboard_layout"), LOCAL_KEYBOARD_LAYOUTS, "auto"),
        remote_keyboard_layout=_sanitize_choice(raw.get("remote_keyboard_layout"), REMOTE_KEYBOARD_LAYOUTS, "en-us-qwerty"),
        capture_release_shortcut=_sanitize_choice(raw.get("capture_release_shortcut"), CAPTURE_RELEASE_SHORTCUTS, "escape"),
    )


def _valid_ip(value: str) -> bool:
    try:
        ipaddress.ip_address(value)
    except ValueError:
        return False
    return True


def _load_hub_settings(raw: Any) -> HubSettings:
    hub = raw.get("hub", {}) if isinstance(raw, dict) else {}
    if not isinstance(hub, dict):
        hub = {}
    host_name = str(hub.get("host_name") or "").strip()
    host_ip = str(hub.get("host_ip") or "").strip()
    return HubSettings(
        address_mode=_sanitize_choice(hub.get("address_mode"), {"name", "ip"}, "name"),
        host_name=host_name if HOST_NAME_RE.match(host_name) else "",
        host_ip=host_ip if _valid_ip(host_ip) else "",
    )


def load_dashboard_settings() -> DashboardSettings:
    base = _read_yaml("settings.yml", "settings.example.yml")
    merged = _deep_merge(base, _read_settings_override())

    server_name = str(merged.get("server", {}).get("name", "Home Server")).strip() or "Home Server"

    links_raw = merged.get("links", {})
    links: dict[str, LinkConfig] = {}
    if isinstance(links_raw, dict):
        for key, value in links_raw.items():
            if not isinstance(value, dict):
                continue
            label = str(value.get("label", key)).strip() or key
            url = str(value.get("url", "")).strip()
            if url:
                links[str(key)] = LinkConfig(label=label, url=url)

    allowed_raw = merged.get("docker", {}).get("allowed_containers", [])
    allowed = _sanitize_container_names(allowed_raw if isinstance(allowed_raw, list) else [])

    return DashboardSettings(
        server_name=server_name,
        links=links,
        allowed_containers=allowed,
        remote_input=_load_remote_input_settings(merged),
        hub=_load_hub_settings(merged),
    )


def load_remote_desktop_config() -> RemoteDesktopConfig:
    base = _read_yaml("settings.yml", "settings.example.yml")
    merged = _deep_merge(base, _read_settings_override())

    remote = merged.get("remote_desktop", {})
    if not isinstance(remote, dict):
        remote = {}

    links = merged.get("links", {})
    guacamole_link = ""
    if isinstance(links, dict) and isinstance(links.get("guacamole"), dict):
        guacamole_link = str(links["guacamole"].get("url", "")).strip()

    protocol = str(remote.get("protocol", "RDP")).strip().upper() or "RDP"
    guacamole_url = str(remote.get("guacamole_url", guacamole_link or "/guacamole/")).strip() or "/guacamole/"
    rdp_host = str(remote.get("rdp_host", "host.docker.internal")).strip() or "host.docker.internal"
    rdp_port = int(remote.get("rdp_port", 3389))

    vnc_host_raw = remote.get("vnc_host")
    vnc_port_raw = remote.get("vnc_port")

    return RemoteDesktopConfig(
        protocol=protocol,
        guacamole_url=guacamole_url,
        rdp_host=rdp_host,
        rdp_port=rdp_port,
        vnc_host=str(vnc_host_raw).strip() if vnc_host_raw else None,
        vnc_port=int(vnc_port_raw) if vnc_port_raw else None,
    )


def save_dashboard_settings(update: DashboardSettingsUpdate) -> DashboardSettings:
    base = _read_yaml("settings.yml", "settings.example.yml")
    merged = _deep_merge(base, _read_settings_override())
    current = load_dashboard_settings()
    remote_desktop = deepcopy(merged.get("remote_desktop", {}))
    if not isinstance(remote_desktop, dict):
        remote_desktop = {}
    remote_desktop["input"] = current.remote_input.model_dump()

    next_settings = {
        "server": {"name": current.server_name},
        "links": {key: value.model_dump() for key, value in current.links.items()},
        "docker": {"allowed_containers": current.allowed_containers},
        "remote_desktop": remote_desktop,
        "hub": current.hub.model_dump(),
    }

    if update.server_name is not None:
        next_settings["server"]["name"] = update.server_name.strip()

    if update.links is not None:
        next_settings["links"] = {
            key.strip(): value.model_dump()
            for key, value in update.links.items()
            if key.strip() and value.url.strip()
        }

    if update.allowed_containers is not None:
        next_settings["docker"]["allowed_containers"] = _sanitize_container_names(update.allowed_containers)

    if update.remote_input is not None:
        next_settings["remote_desktop"]["input"] = _sanitize_remote_input_settings(update.remote_input).model_dump()

    if update.hub is not None:
        # These end up inside links, so a typing mistake is refused, not dropped.
        if update.hub.host_name.strip() and not HOST_NAME_RE.match(update.hub.host_name.strip()):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="The server name can only use letters, digits, dots, and dashes")
        if update.hub.host_ip.strip() and not _valid_ip(update.hub.host_ip.strip()):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="The server IP address is not valid")
        next_settings["hub"] = _load_hub_settings({"hub": update.hub.model_dump()}).model_dump()

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    with SETTINGS_OVERRIDE.open("w", encoding="utf-8") as handle:
        yaml.safe_dump(next_settings, handle, sort_keys=True)

    return load_dashboard_settings()


def load_services_config() -> list[dict[str, Any]]:
    raw = _read_yaml("services.yml", "services.example.yml")
    services = raw.get("services", [])
    return services if isinstance(services, list) else []


def load_actions_config() -> list[dict[str, Any]]:
    raw = _read_yaml("actions.yml", "actions.example.yml")
    actions = raw.get("actions", [])
    return actions if isinstance(actions, list) else []

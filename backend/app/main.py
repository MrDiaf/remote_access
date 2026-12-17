from __future__ import annotations

import os

from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, status

from .actions import list_actions, run_action
from .config import (
    load_actions_config,
    load_dashboard_settings,
    load_remote_desktop_config,
    load_services_config,
    save_dashboard_settings,
)
from .disk_usage import scan as scan_disk_usage
from .docker_control import container_apps, control_app, control_container, find_app, list_apps, list_containers
from .guacamole_input import apply_guacamole_input_settings
from . import gamepad, hub, network_monitor
from .models import (
    AppStatus,
    ActionRunRequest,
    ActionRunResult,
    ActionSummary,
    DashboardSettings,
    DashboardSettingsUpdate,
    DiskUsageResult,
    DockerContainerInfo,
    GamepadProfiles,
    HealthResponse,
    HubSiteCreate,
    HubSiteUpdate,
    HubState,
    NetworkHistory,
    NetworkReport,
    RemoteInputApplyResult,
    RemoteDesktopStatus,
    ServiceStatus,
    SteamStatus,
    SystemInfo,
    UsageBreakdown,
)
from .remote_status import get_remote_desktop_status
from .services import list_service_status
from .steam_control import control_steam, get_steam_status
from .system_info import get_system_info
from .usage import SORT_KEYS, get_usage


@asynccontextmanager
async def lifespan(_: FastAPI):
    network_monitor.start()
    hub.start()
    yield


APP_VERSION = os.environ.get("APP_VERSION") or "dev"

app = FastAPI(title="RonnyHub API", version=APP_VERSION, lifespan=lifespan)


@app.get("/api/health", response_model=HealthResponse)
def health() -> HealthResponse:
    return HealthResponse(ok=True, service="server-control-panel", auth="none-lan-vpn", version=APP_VERSION)


@app.get("/api/settings", response_model=DashboardSettings)
def get_settings() -> DashboardSettings:
    return load_dashboard_settings()


@app.put("/api/settings", response_model=DashboardSettings)
def update_settings(update: DashboardSettingsUpdate) -> DashboardSettings:
    return save_dashboard_settings(update)


@app.get("/api/system", response_model=SystemInfo)
def system() -> SystemInfo:
    settings = load_dashboard_settings()
    return get_system_info(settings.server_name)


@app.get("/api/system/usage", response_model=UsageBreakdown)
def system_usage(sort: str = "cpu") -> UsageBreakdown:
    """Applications using the CPU, RAM, or GPU (sort: cpu, memory, gpu)."""
    if sort not in SORT_KEYS:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="sort must be cpu, memory, or gpu")
    return get_usage(sort, container_apps())


@app.get("/api/disk-usage", response_model=DiskUsageResult)
def disk_usage(path: str = "/", refresh: bool = False) -> DiskUsageResult:
    return scan_disk_usage(path, refresh)


@app.get("/api/network", response_model=NetworkHistory)
def network_history(hours: int = 24) -> NetworkHistory:
    return network_monitor.history(hours)


@app.get("/api/network/report", response_model=NetworkReport)
def network_report(hours: int = 24) -> NetworkReport:
    return network_monitor.report(hours, load_dashboard_settings().server_name)


@app.get("/api/hub", response_model=HubState)
def hub_state() -> HubState:
    return hub.state(load_dashboard_settings().hub)


@app.post("/api/hub/scan", response_model=HubState)
def hub_scan() -> HubState:
    hub.scan()
    return hub.state(load_dashboard_settings().hub)


@app.post("/api/hub/sites", response_model=HubState)
def hub_add_site(new: HubSiteCreate) -> HubState:
    hub.add_site(new)
    return hub.state(load_dashboard_settings().hub)


@app.put("/api/hub/sites/{site_id}", response_model=HubState)
def hub_update_site(site_id: str, update: HubSiteUpdate) -> HubState:
    hub.update_site(site_id, update)
    return hub.state(load_dashboard_settings().hub)


@app.delete("/api/hub/sites/{site_id}", response_model=HubState)
def hub_delete_site(site_id: str) -> HubState:
    hub.delete_site(site_id)
    return hub.state(load_dashboard_settings().hub)


@app.post("/api/hub/sites/{site_id}/visit", status_code=status.HTTP_204_NO_CONTENT, response_model=None)
def hub_visit(site_id: str) -> None:
    hub.record_visit(site_id)


@app.get("/api/docker/containers", response_model=list[DockerContainerInfo])
def docker_containers() -> list[DockerContainerInfo]:
    settings = load_dashboard_settings()
    return list_containers(settings.allowed_containers)


@app.post("/api/docker/containers/{name}/start", response_model=DockerContainerInfo)
def start_container(name: str) -> DockerContainerInfo:
    settings = load_dashboard_settings()
    return control_container(name, "start", settings.allowed_containers)


@app.post("/api/docker/containers/{name}/stop", response_model=DockerContainerInfo)
def stop_container(name: str) -> DockerContainerInfo:
    settings = load_dashboard_settings()
    return control_container(name, "stop", settings.allowed_containers)


@app.post("/api/docker/containers/{name}/restart", response_model=DockerContainerInfo)
def restart_container(name: str) -> DockerContainerInfo:
    settings = load_dashboard_settings()
    return control_container(name, "restart", settings.allowed_containers)


@app.get("/api/services", response_model=list[ServiceStatus])
def services() -> list[ServiceStatus]:
    return list_service_status(load_services_config())


@app.get("/api/apps", response_model=list[AppStatus])
def apps() -> list[AppStatus]:
    return list_apps(load_dashboard_settings().allowed_containers)


@app.post("/api/apps/{name}/allow", response_model=AppStatus)
def allow_app(name: str) -> AppStatus:
    """Add an application's containers to the allowlist (the same list as Settings)."""
    settings = load_dashboard_settings()
    app_status = find_app(name, settings.allowed_containers)
    allowed = list(dict.fromkeys(settings.allowed_containers + [container.name for container in app_status.containers]))
    save_dashboard_settings(DashboardSettingsUpdate(allowed_containers=allowed))
    return find_app(name, allowed)


@app.post("/api/apps/{name}/{action}", response_model=AppStatus)
def app_action(name: str, action: str) -> AppStatus:
    return control_app(name, action, load_dashboard_settings().allowed_containers)


@app.get("/api/remote/status", response_model=RemoteDesktopStatus)
def remote_status() -> RemoteDesktopStatus:
    return get_remote_desktop_status(load_remote_desktop_config())


@app.post("/api/remote/input/apply", response_model=RemoteInputApplyResult)
def apply_remote_input() -> RemoteInputApplyResult:
    settings = load_dashboard_settings()
    return apply_guacamole_input_settings(settings.remote_input)


@app.get("/api/gamepad", response_model=GamepadProfiles)
def gamepad_profiles() -> GamepadProfiles:
    return gamepad.load()


@app.put("/api/gamepad", response_model=GamepadProfiles)
def save_gamepad_profiles(profiles: GamepadProfiles) -> GamepadProfiles:
    return gamepad.save(profiles)


@app.get("/api/actions", response_model=list[ActionSummary])
def actions() -> list[ActionSummary]:
    return list_actions(load_actions_config())


@app.post("/api/actions/{action_id}/run", response_model=ActionRunResult)
def run_named_action(
    action_id: str,
    request: ActionRunRequest,
) -> ActionRunResult:
    settings = load_dashboard_settings()
    return run_action(action_id, load_actions_config(), settings.allowed_containers, request.confirmed)


@app.get("/api/steam", response_model=SteamStatus)
def steam_status() -> SteamStatus:
    return get_steam_status()


@app.post("/api/steam/start", response_model=SteamStatus)
def start_steam() -> SteamStatus:
    return control_steam("start")


@app.post("/api/steam/bigpicture", response_model=SteamStatus)
def steam_big_picture() -> SteamStatus:
    # Starts Steam in Big Picture, or switches a running Steam to it.
    return control_steam("bigpicture")


@app.post("/api/steam/stop", response_model=SteamStatus)
def stop_steam(request: ActionRunRequest) -> SteamStatus:
    # Quitting Steam can interrupt a running game.
    if not request.confirmed:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Confirmation required")
    return control_steam("stop")

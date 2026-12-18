from __future__ import annotations

from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


class LinkConfig(BaseModel):
    label: str = Field(min_length=1, max_length=80)
    url: str = Field(min_length=1, max_length=500)


class RemoteInputSettings(BaseModel):
    local_keyboard_layout: str = Field(default="auto", min_length=1, max_length=40)
    remote_keyboard_layout: str = Field(default="en-us-qwerty", min_length=1, max_length=40)
    capture_release_shortcut: str = Field(default="escape", min_length=1, max_length=40)


class RemoteInputApplyResult(BaseModel):
    success: bool
    keyboard_layout: str
    updated_connections: int
    message: str


class HubSettings(BaseModel):
    # How links to this server's websites are written.
    address_mode: Literal["name", "ip"] = "name"
    # Blank means the detected hostname / LAN address.
    host_name: str = Field(default="", max_length=253)
    host_ip: str = Field(default="", max_length=45)


class DashboardSettings(BaseModel):
    server_name: str
    links: dict[str, LinkConfig]
    allowed_containers: list[str]
    remote_input: RemoteInputSettings
    hub: HubSettings = HubSettings()


class RemoteDesktopConfig(BaseModel):
    protocol: str
    guacamole_url: str
    rdp_host: str
    rdp_port: int
    vnc_host: str | None = None
    vnc_port: int | None = None


class DashboardSettingsUpdate(BaseModel):
    server_name: str | None = Field(default=None, min_length=1, max_length=80)
    links: dict[str, LinkConfig] | None = None
    allowed_containers: list[str] | None = None
    remote_input: RemoteInputSettings | None = None
    hub: HubSettings | None = None


class HealthResponse(BaseModel):
    ok: bool
    service: str
    auth: str
    version: str = "dev"


class MemoryStats(BaseModel):
    total: int
    used: int
    percent: float


class DiskStats(BaseModel):
    name: str
    mount: str
    host_path: str | None = None
    total: int
    used: int
    free: int
    percent: float


class GpuStats(BaseModel):
    name: str
    percent: float
    memory: MemoryStats
    # Degrees Celsius; None when the GPU does not report it.
    temperature: float | None = None


class UsageProcess(BaseModel):
    pid: int
    name: str
    cpu_percent: float
    memory: int
    gpu_percent: float
    gpu_memory: int


class UsageApp(BaseModel):
    id: str
    name: str
    # container (Compose project), desktop, session, service, or system.
    kind: str
    cpu_percent: float
    memory: int
    gpu_percent: float
    gpu_memory: int
    process_count: int
    processes: list[UsageProcess]


class UsageTotals(BaseModel):
    apps: int
    cpu_percent: float
    memory: int
    gpu_percent: float
    gpu_memory: int


class UsageBreakdown(BaseModel):
    sort: str
    sampled_seconds: float
    gpu_available: bool
    apps: list[UsageApp]
    other: UsageTotals


class DiskUsageEntry(BaseModel):
    name: str
    path: str
    size: int
    is_dir: bool
    is_mount: bool = False


class DiskUsageResult(BaseModel):
    path: str
    parent: str | None
    size: int
    entries: list[DiskUsageEntry]
    hidden_entries: int
    hidden_size: int
    scanned_at: float
    complete: bool


class NetworkAddress(BaseModel):
    interface: str
    address: str


class NetworkStats(BaseModel):
    hostname: str
    addresses: list[NetworkAddress]
    bytes_sent: int
    bytes_recv: int


class SystemInfo(BaseModel):
    server_name: str
    online: bool
    cpu_percent: float
    memory: MemoryStats
    disk: DiskStats
    disks: list[DiskStats]
    gpus: list[GpuStats] = []
    # Why there is no GPU card although the server has an NVIDIA driver.
    gpu_notice: str | None = None
    # CPU package temperature in degrees Celsius; None without a known sensor.
    cpu_temperature: float | None = None
    uptime_seconds: int
    load_average: list[float]
    network: NetworkStats


class DockerContainerInfo(BaseModel):
    name: str
    image: str
    status: str
    state: str
    created: str | None = None
    ports: dict[str, Any]
    can_manage: bool


class ServiceStatus(BaseModel):
    id: str
    name: str
    kind: str
    status: Literal["online", "offline", "unknown"]
    detail: str | None = None
    optional: bool = False


class RemoteDesktopStatus(BaseModel):
    protocol: str
    guacamole_url: str
    rdp_host: str
    rdp_port: int
    rdp_reachable: bool
    rdp_detail: str | None = None
    guacamole_container: str
    guacd_container: str
    database_container: str
    connection_hint: str
    # The default viewer: Moonlight-Web (container) streaming from Sunshine (host).
    stream_container: str = "unknown"
    sunshine_reachable: bool = False
    sunshine_detail: str | None = None


class ActionSummary(BaseModel):
    id: str
    name: str
    description: str | None = None
    type: str
    requires_confirmation: bool
    dangerous: bool = False
    enabled: bool


class ActionRunRequest(BaseModel):
    confirmed: bool = False


class ActionRunResult(BaseModel):
    id: str
    success: bool
    message: str
    exit_code: int | None = None
    output: str | None = None


class SteamStatus(BaseModel):
    configured: bool
    # running, stopped, starting, stopping, not set up, no desktop,
    # not installed, unreachable, or error.
    state: str
    message: str


class NetworkTarget(BaseModel):
    id: str
    label: str
    host: str
    # False for the home router; True for the internet targets.
    internet: bool
    note: str | None = None


class NetworkPoint(BaseModel):
    t: int
    loss: float
    avg_ms: float | None = None
    max_ms: float | None = None
    sent: int


class NetworkTargetSummary(BaseModel):
    id: str
    sent: int
    received: int
    loss: float
    avg_ms: float | None = None
    max_ms: float | None = None


class NetworkEvent(BaseModel):
    start: int
    end: int
    internet_loss: float
    worst_internet_loss: float
    router_loss: float | None = None


class NetworkHistory(BaseModel):
    hours: int
    bucket_seconds: int
    since: int
    now: int
    first_sample: int | None = None
    targets: list[NetworkTarget]
    series: dict[str, list[NetworkPoint]]
    summary: list[NetworkTargetSummary]
    events: list[NetworkEvent]


class NetworkReport(BaseModel):
    hours: int
    text: str


class HubSite(BaseModel):
    id: str
    kind: Literal["server", "internet"]
    # What to show: the user's name, or else the one found automatically.
    name: str
    custom_name: str
    auto_name: str
    url: str
    address: str
    port: int | None = None
    container: str | None = None
    tags: list[str]
    online: bool
    hidden: bool
    # Added by the user, so deleting really removes it.
    manual: bool
    first_seen: int
    last_seen: int
    visits: int


class HubOtherPort(BaseModel):
    port: int
    note: str
    container: str | None = None


class HubState(BaseModel):
    address: str
    address_mode: str
    detected_name: str
    detected_ips: list[str]
    last_scan: int | None = None
    next_scan: int | None = None
    scanning: bool
    sites: list[HubSite]
    other_ports: list[HubOtherPort]


class HubSiteCreate(BaseModel):
    kind: Literal["server", "internet"]
    name: str = ""
    url: str = ""
    port: int | None = None
    scheme: str = "http"
    tags: list[str] = []


class HubSiteUpdate(BaseModel):
    name: str | None = None
    url: str | None = None
    tags: list[str] | None = None
    hidden: bool | None = None


class AppContainer(BaseModel):
    name: str
    service: str
    state: str
    health: str | None = None


class AppPort(BaseModel):
    port: int
    host_ip: str
    container_port: str


class AppStatus(BaseModel):
    id: str
    name: str
    # running (every container), partial (some), or stopped (none).
    status: str
    running: int
    containers: list[AppContainer]
    ports: list[AppPort]
    # Every container is on the allowlist, so the app can be started/stopped.
    can_manage: bool = False
    # Containers an action could not handle, e.g. a stale one whose Docker
    # network was deleted. The rest of the app was still started/stopped.
    problems: list[str] = []


class GamepadPoint(BaseModel):
    # Center of a button, in percent of the pad.
    x: float = Field(ge=0, le=100)
    y: float = Field(ge=0, le=100)


# A KeyboardEvent.code such as KeyQ, or MouseLeft, MouseMiddle, MouseRight.
GamepadKey = Annotated[str, Field(pattern=r"^[A-Za-z0-9]{1,32}$")]


class GamepadControl(GamepadPoint):
    # Its place over the stream with the phone sideways. Without one, the
    # browser works it out from x and y, which are for the upright phone.
    wide: GamepadPoint | None = None
    size: Literal["s", "m", "l"] = "m"


class GamepadButton(GamepadControl):
    # Buttons saved before joysticks existed have no kind.
    kind: Literal["button"] = "button"
    code: GamepadKey


class GamepadJoystick(GamepadControl):
    kind: Literal["joystick"]
    # One key per direction, clockwise from the top. Pointing between two
    # directions presses both.
    codes: list[GamepadKey] = Field(min_length=2, max_length=8)
    # Degrees clockwise that the directions are turned.
    rotation: float = Field(default=0, ge=0, lt=360)


class GamepadArea(GamepadPoint):
    # Width and height, in percent of the pad; x and y are the middle.
    w: float = Field(ge=5, le=100)
    h: float = Field(ge=5, le=100)


class GamepadTouchArea(GamepadArea):
    # A rectangle that only moves the cursor. While playing it lies over the
    # buttons, so a touch that starts on it never presses one.
    kind: Literal["touch"]
    wide: GamepadArea | None = None


class GamepadProfile(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    id: str = Field(pattern=r"^[a-z0-9-]{1,40}$")
    name: str = Field(min_length=1, max_length=40)
    # Server pixels the cursor moves per pixel of finger movement.
    sensitivity: float = Field(default=2.5, ge=0.5, le=8)
    # How solid the buttons are, in percent.
    opacity: int = Field(default=40, ge=10, le=100)
    # Joysticks and touch areas are kept in the same list, so layouts saved
    # before them still load.
    buttons: list[GamepadButton | GamepadJoystick | GamepadTouchArea] = Field(default=[], max_length=60)


class GamepadProfiles(BaseModel):
    profiles: list[GamepadProfile] = Field(min_length=1, max_length=30)

    @field_validator("profiles")
    @classmethod
    def unique_ids(cls, profiles: list[GamepadProfile]) -> list[GamepadProfile]:
        if len({profile.id for profile in profiles}) != len(profiles):
            raise ValueError("Two profiles have the same id")
        return profiles

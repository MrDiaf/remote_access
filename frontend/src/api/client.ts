export type LinkConfig = {
  label: string;
  url: string;
};

export type RemoteInputSettings = {
  local_keyboard_layout: string;
  remote_keyboard_layout: string;
  capture_release_shortcut: string;
};

export type RemoteInputApplyResult = {
  success: boolean;
  keyboard_layout: string;
  updated_connections: number;
  message: string;
};

export type HubSettings = {
  address_mode: 'name' | 'ip';
  host_name: string;
  host_ip: string;
};

export type DashboardSettings = {
  server_name: string;
  links: Record<string, LinkConfig>;
  allowed_containers: string[];
  remote_input: RemoteInputSettings;
  hub: HubSettings;
};

export type DiskStats = {
  name: string;
  mount: string;
  host_path: string | null;
  total: number;
  used: number;
  free: number;
  percent: number;
};

export type GpuStats = {
  name: string;
  percent: number;
  memory: { total: number; used: number; percent: number };
  temperature?: number | null;
};

export type UsageSort = 'cpu' | 'memory' | 'gpu';

export type UsageProcess = {
  pid: number;
  name: string;
  cpu_percent: number;
  memory: number;
  gpu_percent: number;
  gpu_memory: number;
};

export type UsageApp = {
  id: string;
  name: string;
  kind: 'container' | 'desktop' | 'session' | 'service' | 'system';
  cpu_percent: number;
  memory: number;
  gpu_percent: number;
  gpu_memory: number;
  process_count: number;
  processes: UsageProcess[];
};

export type UsageBreakdown = {
  sort: UsageSort;
  sampled_seconds: number;
  gpu_available: boolean;
  apps: UsageApp[];
  other: { apps: number; cpu_percent: number; memory: number; gpu_percent: number; gpu_memory: number };
};

export type SystemInfo = {
  server_name: string;
  online: boolean;
  cpu_percent: number;
  memory: { total: number; used: number; percent: number };
  disk: DiskStats;
  disks: DiskStats[];
  gpus?: GpuStats[];
  gpu_notice?: string | null;
  cpu_temperature?: number | null;
  uptime_seconds: number;
  load_average: number[];
  network: {
    hostname: string;
    addresses: Array<{ interface: string; address: string }>;
    bytes_sent: number;
    bytes_recv: number;
  };
};

export type DiskUsageEntry = {
  name: string;
  path: string;
  size: number;
  is_dir: boolean;
  is_mount: boolean;
};

export type DiskUsageResult = {
  path: string;
  parent: string | null;
  size: number;
  entries: DiskUsageEntry[];
  hidden_entries: number;
  hidden_size: number;
  scanned_at: number;
  complete: boolean;
};

export type DockerContainer = {
  name: string;
  image: string;
  status: string;
  state: string;
  created: string | null;
  ports: Record<string, unknown>;
  can_manage: boolean;
};

export type ServiceStatus = {
  id: string;
  name: string;
  kind: string;
  status: 'online' | 'offline' | 'unknown';
  detail: string | null;
  optional: boolean;
};

export type RemoteDesktopStatus = {
  protocol: string;
  guacamole_url: string;
  rdp_host: string;
  rdp_port: number;
  rdp_reachable: boolean;
  rdp_detail: string | null;
  guacamole_container: string;
  guacd_container: string;
  database_container: string;
  connection_hint: string;
  stream_container?: string;
  sunshine_reachable?: boolean;
  sunshine_detail?: string | null;
};

export type ActionSummary = {
  id: string;
  name: string;
  description: string | null;
  type: string;
  requires_confirmation: boolean;
  dangerous: boolean;
  enabled: boolean;
};

export type ActionRunResult = {
  id: string;
  success: boolean;
  message: string;
  exit_code: number | null;
  output: string | null;
};

export type SteamStatus = {
  configured: boolean;
  state: string;
  message: string;
};

export type NetworkTarget = {
  id: string;
  label: string;
  host: string;
  internet: boolean;
  note: string | null;
};

export type NetworkPoint = {
  t: number;
  loss: number;
  avg_ms: number | null;
  max_ms: number | null;
  sent: number;
};

export type NetworkTargetSummary = {
  id: string;
  sent: number;
  received: number;
  loss: number;
  avg_ms: number | null;
  max_ms: number | null;
};

export type NetworkEvent = {
  start: number;
  end: number;
  internet_loss: number;
  worst_internet_loss: number;
  router_loss: number | null;
};

export type NetworkHistory = {
  hours: number;
  bucket_seconds: number;
  since: number;
  now: number;
  first_sample: number | null;
  targets: NetworkTarget[];
  series: Record<string, NetworkPoint[]>;
  summary: NetworkTargetSummary[];
  events: NetworkEvent[];
};

export type HubSite = {
  id: string;
  kind: 'server' | 'internet';
  name: string;
  custom_name: string;
  auto_name: string;
  url: string;
  address: string;
  port: number | null;
  container: string | null;
  tags: string[];
  online: boolean;
  hidden: boolean;
  manual: boolean;
  first_seen: number;
  last_seen: number;
  visits: number;
};

export type HubOtherPort = {
  port: number;
  note: string;
  container: string | null;
};

export type HubState = {
  address: string;
  address_mode: string;
  detected_name: string;
  detected_ips: string[];
  last_scan: number | null;
  next_scan: number | null;
  scanning: boolean;
  sites: HubSite[];
  other_ports: HubOtherPort[];
};

export type HubSiteDraft = {
  kind: 'server' | 'internet';
  name: string;
  tags: string[];
  url?: string;
  port?: number;
  scheme?: string;
};

export type AppStatus = {
  id: string;
  name: string;
  status: 'running' | 'partial' | 'stopped';
  running: number;
  containers: Array<{ name: string; service: string; state: string; health: string | null }>;
  ports: Array<{ port: number; host_ip: string; container_port: string }>;
  can_manage: boolean;
  problems?: string[];
};

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type GamepadPlaced = {
  x: number;
  y: number;
  size: 's' | 'm' | 'l';
  // Place with the phone sideways; see placeOf in gamepad.ts.
  wide?: { x: number; y: number } | null;
};

export type GamepadButton = GamepadPlaced & {
  // Missing on buttons saved before joysticks existed.
  kind?: 'button';
  code: string;
};

export type GamepadJoystick = GamepadPlaced & {
  kind: 'joystick';
  // One key per direction, clockwise from the top; see stickDirections in gamepad.ts.
  codes: string[];
  // Degrees clockwise, 0-359.
  rotation: number;
};

export type GamepadControl = GamepadButton | GamepadJoystick;

// x and y are the middle; w and h the width and height, all in percent of the pad.
export type GamepadArea = { x: number; y: number; w: number; h: number };

/** Only moves the cursor. While playing it lies over the buttons, so a touch that starts on it never presses one. */
export type GamepadTouchArea = GamepadArea & {
  kind: 'touch';
  // Place and size with the phone sideways; see areaOf in gamepad.ts.
  wide?: GamepadArea | null;
};

export type GamepadItem = GamepadControl | GamepadTouchArea;

export type GamepadProfile = {
  id: string;
  name: string;
  sensitivity: number;
  // How solid the buttons are, 10-100.
  opacity: number;
  buttons: GamepadItem[];
};

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    },
    ...options
  });

  if (!response.ok) {
    let message = response.statusText;
    try {
      const body = (await response.json()) as { detail?: string };
      message = body.detail || message;
    } catch {
      // Keep the HTTP status text.
    }
    throw new ApiError(response.status, message);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export const api = {
  health: () => request<{ ok: boolean; version: string }>('/api/health'),
  settings: () => request<DashboardSettings>('/api/settings'),
  updateSettings: (settings: DashboardSettings) =>
    request<DashboardSettings>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({
        server_name: settings.server_name,
        links: settings.links,
        allowed_containers: settings.allowed_containers,
        remote_input: settings.remote_input,
        hub: settings.hub
      })
    }),
  system: () => request<SystemInfo>('/api/system'),
  usage: (sort: UsageSort) => request<UsageBreakdown>(`/api/system/usage?sort=${sort}`),
  diskUsage: (path: string, refresh = false) =>
    request<DiskUsageResult>(
      `/api/disk-usage?path=${encodeURIComponent(path)}${refresh ? '&refresh=true' : ''}`
    ),
  containers: () => request<DockerContainer[]>('/api/docker/containers'),
  containerAction: (name: string, action: 'start' | 'stop' | 'restart') =>
    request<DockerContainer>(`/api/docker/containers/${encodeURIComponent(name)}/${action}`, {
      method: 'POST'
    }),
  services: () => request<ServiceStatus[]>('/api/services'),
  apps: () => request<AppStatus[]>('/api/apps'),
  appAction: (name: string, action: 'start' | 'stop' | 'restart' | 'allow') =>
    request<AppStatus>(`/api/apps/${encodeURIComponent(name)}/${action}`, { method: 'POST' }),
  remoteStatus: () => request<RemoteDesktopStatus>('/api/remote/status'),
  applyRemoteInput: () =>
    request<RemoteInputApplyResult>('/api/remote/input/apply', {
      method: 'POST'
    }),
  gamepad: () => request<{ profiles: GamepadProfile[] }>('/api/gamepad'),
  saveGamepad: (profiles: GamepadProfile[]) =>
    request<{ profiles: GamepadProfile[] }>('/api/gamepad', { method: 'PUT', body: JSON.stringify({ profiles }) }),
  actions: () => request<ActionSummary[]>('/api/actions'),
  runAction: (id: string, confirmed: boolean) =>
    request<ActionRunResult>(`/api/actions/${encodeURIComponent(id)}/run`, {
      method: 'POST',
      body: JSON.stringify({ confirmed })
    }),
  hub: () => request<HubState>('/api/hub'),
  hubScan: () => request<HubState>('/api/hub/scan', { method: 'POST' }),
  hubAddSite: (draft: HubSiteDraft) =>
    request<HubState>('/api/hub/sites', { method: 'POST', body: JSON.stringify(draft) }),
  hubUpdateSite: (id: string, update: { name?: string; url?: string; tags?: string[]; hidden?: boolean }) =>
    request<HubState>(`/api/hub/sites/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(update) }),
  hubDeleteSite: (id: string) => request<HubState>(`/api/hub/sites/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  hubVisit: (id: string) =>
    request<void>(`/api/hub/sites/${encodeURIComponent(id)}/visit`, { method: 'POST', keepalive: true }),
  network: (hours: number) => request<NetworkHistory>(`/api/network?hours=${hours}`),
  networkReport: (hours: number) => request<{ hours: number; text: string }>(`/api/network/report?hours=${hours}`),
  steam: () => request<SteamStatus>('/api/steam'),
  steamControl: (action: 'start' | 'bigpicture' | 'stop', confirmed = false) =>
    request<SteamStatus>(`/api/steam/${action}`, {
      method: 'POST',
      body: JSON.stringify({ confirmed })
    })
};

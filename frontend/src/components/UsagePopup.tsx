import { Boxes, Cpu, Database, Gpu, Monitor, Server, Terminal, X } from 'lucide-react';
import { useEffect, useState } from 'react';

import { ApiError, api, type UsageApp, type UsageBreakdown, type UsageSort } from '../api/client';

const TITLES: Record<UsageSort, string> = {
  cpu: 'What is using the CPU',
  memory: 'What is using the RAM',
  gpu: 'What is using the GPU'
};

const KIND_LABELS: Record<UsageApp['kind'], string> = {
  container: 'Docker app',
  desktop: 'Desktop',
  session: 'Login session',
  service: 'System service',
  system: 'System'
};

const KIND_ICONS = {
  container: Boxes,
  desktop: Monitor,
  session: Terminal,
  service: Server,
  system: Cpu
};

const REFRESH_MS = 3000;

function formatBytes(value: number) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let size = value;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return `${size.toFixed(size >= 10 || unit === 0 ? 0 : 1)} ${units[unit]}`;
}

function percent(value: number) {
  return `${value < 10 && value > 0 ? value.toFixed(1) : value.toFixed(0)}%`;
}

function mainValue(sort: UsageSort, item: { cpu_percent: number; memory: number; gpu_percent: number; gpu_memory: number }) {
  if (sort === 'cpu') return percent(item.cpu_percent);
  if (sort === 'memory') return formatBytes(item.memory);
  return percent(item.gpu_percent);
}

function sideValue(sort: UsageSort, item: { cpu_percent: number; memory: number; gpu_memory: number }) {
  if (sort === 'cpu') return formatBytes(item.memory);
  if (sort === 'memory') return `${percent(item.cpu_percent)} CPU`;
  return `${formatBytes(item.gpu_memory)} VRAM`;
}

/** Share of the bar: CPU and GPU are already percent of the machine; RAM is
 * scaled to the machine's total memory. */
function barShare(sort: UsageSort, app: UsageApp, totalMemory: number) {
  if (sort === 'memory') return totalMemory ? (app.memory / totalMemory) * 100 : 0;
  return sort === 'cpu' ? app.cpu_percent : app.gpu_percent;
}

export function UsagePopup({
  sort,
  totalMemory,
  onClose
}: {
  sort: UsageSort;
  totalMemory: number;
  onClose: () => void;
}) {
  const [data, setData] = useState<UsageBreakdown | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let timer: number | undefined;
    async function load() {
      try {
        const result = await api.usage(sort);
        if (!active) return;
        setData(result);
        setError(null);
      } catch (err) {
        if (active) setError(err instanceof ApiError ? err.message : 'Unable to load usage');
      }
      if (active) timer = window.setTimeout(load, REFRESH_MS);
    }
    void load();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [sort]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const TitleIcon = sort === 'cpu' ? Cpu : sort === 'memory' ? Database : Gpu;

  return (
    <div className="modalLayer" role="presentation" onClick={onClose}>
      <div
        className="modal usageModal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="usage-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modalHeader">
          <div className="modalTitle">
            <TitleIcon size={20} aria-hidden="true" />
            <h2 id="usage-title">{TITLES[sort]}</h2>
          </div>
          <button className="iconButton" type="button" onClick={onClose} aria-label="Close">
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {error ? <div className="notice error compact">{error}</div> : null}
        {!data && !error ? <p className="empty">Measuring for a second…</p> : null}
        {data && sort === 'gpu' && !data.gpu_available ? (
          <div className="notice compact">The GPU cannot be read right now.</div>
        ) : null}
        {data && data.apps.length === 0 && (sort !== 'gpu' || data.gpu_available) ? (
          <p className="empty">Nothing is using it right now.</p>
        ) : null}

        {data && data.apps.length ? (
          <ol className="usageAppList">
            {data.apps.map((app) => {
              const Icon = KIND_ICONS[app.kind] ?? Server;
              const expanded = open === app.id;
              return (
                <li key={app.id}>
                  <button
                    className="usageAppRow"
                    type="button"
                    onClick={() => setOpen(expanded ? null : app.id)}
                    aria-expanded={expanded}
                  >
                    <span className="usageAppName">
                      <Icon size={16} aria-hidden="true" />
                      <span>
                        <strong>{app.name}</strong>
                        <small className="subtle">
                          {KIND_LABELS[app.kind] ?? app.kind} · {app.process_count}{' '}
                          {app.process_count === 1 ? 'process' : 'processes'}
                        </small>
                      </span>
                    </span>
                    <span className="usageAppValue">
                      <strong>{mainValue(sort, app)}</strong>
                      <small className="subtle">{sideValue(sort, app)}</small>
                    </span>
                    <span className="usageBar" aria-hidden="true">
                      <span style={{ width: `${Math.min(100, barShare(sort, app, totalMemory))}%` }} />
                    </span>
                  </button>
                  {expanded ? (
                    <ul className="usageProcessList">
                      {app.processes.map((process) => (
                        <li key={process.pid}>
                          <span>
                            {process.name} <small className="subtle">pid {process.pid}</small>
                          </span>
                          <span>{mainValue(sort, process)}</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              );
            })}
          </ol>
        ) : null}

        {data ? (
          <p className="usageFooter subtle">
            {data.other.apps > 0
              ? `${data.other.apps} smaller apps use ${mainValue(sort, data.other)} together. `
              : ''}
            {sort === 'memory'
              ? 'Memory counts each process, so shared memory can add up to a little more than the RAM card. '
              : sort === 'cpu'
                ? 'Percent of the whole machine, measured over one second. '
                : ''}
            Tap an app to see its processes. Updates every few seconds.
          </p>
        ) : null}
      </div>
    </div>
  );
}

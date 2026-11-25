import { ExternalLink, Play, RefreshCw, RotateCw, ShieldCheck, Square } from 'lucide-react';
import { useEffect, useState } from 'react';

import { ApiError, api, type AppStatus, type ServiceStatus } from '../api/client';
import { ConfirmModal } from '../components/ConfirmModal';
import { StatusBadge } from '../components/StatusBadge';

type AppAction = 'start' | 'stop' | 'restart' | 'allow';

const CONFIRM: Record<Exclude<AppAction, 'start'>, (app: AppStatus) => string> = {
  stop: (app) => `Stop every container of ${app.name}? Its website goes offline until you start it again.`,
  restart: (app) => `Restart every container of ${app.name}?`,
  allow: (app) =>
    `Let the dashboard start and stop ${app.name}? Its ${app.containers.length} container(s) go on the allowlist in Settings, where you can remove them again.`
};

export function ServicesPage() {
  const [services, setServices] = useState<ServiceStatus[]>([]);
  const [apps, setApps] = useState<AppStatus[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{ app: AppStatus; action: AppAction } | null>(null);
  const [working, setWorking] = useState<string | null>(null);

  async function runAppAction(app: AppStatus, action: AppAction) {
    setWorking(app.name);
    setError(null);
    try {
      const updated = await api.appAction(app.name, action);
      setApps((current) => current.map((item) => (item.name === updated.name ? updated : item)));
      setPending(null);
      if (updated.problems?.length) {
        setError(`${app.name}: some containers could not ${action}. ${updated.problems.join('; ')}`);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : `Unable to ${action} ${app.name}`);
    } finally {
      setWorking(null);
    }
  }

  function ask(app: AppStatus, action: AppAction) {
    if (action === 'start') void runAppAction(app, action);
    else setPending({ app, action });
  }

  async function load() {
    setBusy(true);
    setError(null);
    try {
      const [serviceList, appList] = await Promise.all([api.services(), api.apps()]);
      setServices(serviceList);
      setApps(appList);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load services');
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  return (
    <div className="page">
      <header className="pageHeader">
        <div>
          <h1>Services</h1>
          <p>
            {services.length} configured · {apps.length} applications found
          </p>
        </div>
        <button className="button secondary" type="button" onClick={load} disabled={busy}>
          <RefreshCw size={16} aria-hidden="true" />
          Refresh
        </button>
      </header>

      {error ? <div className="notice error">{error}</div> : null}

      <section className="panel tablePanel">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Kind</th>
              <th>Status</th>
              <th>Detail</th>
            </tr>
          </thead>
          <tbody>
            {services.map((service) => (
              <tr key={service.id}>
                <td>
                  <strong>{service.name}</strong>
                  {service.optional ? <small className="subtle">optional</small> : null}
                </td>
                <td>{service.kind}</td>
                <td>
                  <StatusBadge status={service.status} />
                </td>
                <td>{service.detail || '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="panel tablePanel">
        <div className="panelHeader tableHeading">
          <h2>Applications</h2>
          <p className="subtle">Found automatically: every Docker Compose project and standalone container on the server.</p>
        </div>
        <table>
          <thead>
            <tr>
              <th>Application</th>
              <th>Status</th>
              <th>Containers</th>
              <th>Open</th>
              <th>Control</th>
            </tr>
          </thead>
          <tbody>
            {apps.map((app) => (
              <tr key={app.id}>
                <td>
                  <strong>{app.name}</strong>
                </td>
                <td>
                  <StatusBadge status={app.status} />
                  <small className="subtle">
                    {app.running} of {app.containers.length} running
                  </small>
                </td>
                <td>
                  {app.containers.map((container) => (
                    <small key={container.name} className="appContainer">
                      {container.service}: {container.state}
                      {container.health ? ` (${container.health})` : ''}
                    </small>
                  ))}
                </td>
                <td>
                  {app.ports.filter((port) => !['127.0.0.1', '::1'].includes(port.host_ip)).length === 0 ? '-' : null}
                  {app.ports
                    .filter((port) => !['127.0.0.1', '::1'].includes(port.host_ip))
                    .map((port) => (
                      <a
                        key={port.port}
                        className="appLink"
                        href={`http://${window.location.hostname}:${port.port}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <ExternalLink size={14} aria-hidden="true" />:{port.port}
                      </a>
                    ))}
                </td>
                <td>
                  <div className="rowActions">
                    {!app.can_manage ? (
                      <button className="button secondary" type="button" disabled={working !== null} onClick={() => ask(app, 'allow')}>
                        <ShieldCheck size={16} aria-hidden="true" />
                        Allow control
                      </button>
                    ) : (
                      <>
                        {app.status !== 'running' ? (
                          <button className="button primary" type="button" disabled={working !== null} onClick={() => ask(app, 'start')}>
                            <Play size={16} aria-hidden="true" />
                            {working === app.name ? 'Starting…' : 'Start'}
                          </button>
                        ) : null}
                        {app.status !== 'stopped' ? (
                          <>
                            <button className="button secondary" type="button" disabled={working !== null} onClick={() => ask(app, 'restart')}>
                              <RotateCw size={16} aria-hidden="true" />
                              Restart
                            </button>
                            <button className="button danger" type="button" disabled={working !== null} onClick={() => ask(app, 'stop')}>
                              <Square size={16} aria-hidden="true" />
                              Stop
                            </button>
                          </>
                        ) : null}
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {pending ? (
        <ConfirmModal
          title={`${pending.action === 'allow' ? 'Allow control of' : pending.action[0].toUpperCase() + pending.action.slice(1)} ${pending.app.name}`}
          message={CONFIRM[pending.action as Exclude<AppAction, 'start'>](pending.app)}
          confirmLabel={pending.action === 'allow' ? 'Allow' : pending.action[0].toUpperCase() + pending.action.slice(1)}
          busy={working !== null}
          onCancel={() => setPending(null)}
          onConfirm={() => void runAppAction(pending.app, pending.action)}
        />
      ) : null}
    </div>
  );
}


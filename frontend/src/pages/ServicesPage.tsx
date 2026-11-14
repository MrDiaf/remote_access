import { ExternalLink, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';

import { ApiError, api, type AppStatus, type ServiceStatus } from '../api/client';
import { StatusBadge } from '../components/StatusBadge';

export function ServicesPage() {
  const [services, setServices] = useState<ServiceStatus[]>([]);
  const [apps, setApps] = useState<AppStatus[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}


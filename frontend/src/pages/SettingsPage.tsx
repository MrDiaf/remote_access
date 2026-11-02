import { Save } from 'lucide-react';
import { FormEvent, useEffect, useMemo, useState } from 'react';

import { ApiError, api, type DashboardSettings, type HubSettings, type HubState, type RemoteInputSettings } from '../api/client';
import {
  captureReleaseOptions,
  defaultRemoteInput,
  localKeyboardLayoutOptions,
  remoteKeyboardLayoutOptions
} from '../remoteInputOptions';
import { type Theme, THEME_VERSION, isCurrent, themes } from '../themes/registry';

type SettingsPageProps = {
  settings: DashboardSettings | null;
  onSaved: (settings: DashboardSettings) => void;
  theme: Theme;
  onThemeChange: (theme: Theme) => Promise<void>;
};

function ThemePanel({ theme, onThemeChange }: Pick<SettingsPageProps, 'theme' | 'onThemeChange'>) {
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function choose(next: Theme) {
    setSwitching(true);
    setError(null);
    try {
      await onThemeChange(next);
    } catch {
      setError(`Could not load ${next.name}. Check the connection and try again.`);
    } finally {
      setSwitching(false);
    }
  }

  return (
    <section className="panel formPanel">
      <div className="panelHeader compact">
        <h2>Theme</h2>
        <p className="subtle">Applies right away and is remembered on this browser only.</p>
      </div>
      {error ? <p className="formError">{error}</p> : null}
      <div className="themeGrid">
        {themes.map((item) => {
          const current = isCurrent(item);
          return (
            <button
              key={item.id}
              className={item.id === theme.id ? 'themeCard active' : 'themeCard'}
              type="button"
              aria-pressed={item.id === theme.id}
              disabled={!current || switching}
              onClick={() => void choose(item)}
            >
              <span className="themeSwatch" style={{ background: item.preview.page }} aria-hidden="true">
                <span style={{ background: item.preview.surface }} />
                <span style={{ background: item.preview.primary }} />
              </span>
              <span className="themeTitle">
                <strong>{item.name}</strong>
                {item.sfw ? <span className="statusBadge good">Safe for work</span> : null}
                {current ? null : <span className="statusBadge warn">Needs update</span>}
              </span>
              <span className="themeNote">
                {current
                  ? item.description
                  : `Built for theme version ${item.builtFor}; this dashboard uses version ${THEME_VERSION}. It stays off until its file is updated.`}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

export function SettingsPage({ settings, onSaved, theme, onThemeChange }: SettingsPageProps) {
  const [serverName, setServerName] = useState(settings?.server_name || '');
  const [remoteInput, setRemoteInput] = useState<RemoteInputSettings>(settings?.remote_input || defaultRemoteInput);
  const [hub, setHub] = useState<HubSettings>(settings?.hub || { address_mode: 'name', host_name: '', host_ip: '' });
  const [detected, setDetected] = useState<HubState | null>(null);
  const [linksText, setLinksText] = useState('');
  const [containersText, setContainersText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!settings) return;
    setServerName(settings.server_name);
    setRemoteInput(settings.remote_input || defaultRemoteInput);
    setHub(settings.hub);
    setLinksText(
      Object.entries(settings.links)
        .map(([key, link]) => `${key}|${link.label}|${link.url}`)
        .join('\n')
    );
    setContainersText(settings.allowed_containers.join('\n'));
  }, [settings]);

  useEffect(() => {
    // Only for the hints beside the address fields, so a failure can stay quiet.
    api.hub().then(setDetected).catch(() => undefined);
  }, []);

  const parsedLinks = useMemo(() => {
    const entries = linksText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => line.split('|').map((part) => part.trim()));

    return Object.fromEntries(
      entries
        .filter(([key, label, url]) => key && label && url)
        .map(([key, label, url]) => [key, { label, url }])
    );
  }, [linksText]);

  function updateRemoteInput<K extends keyof RemoteInputSettings>(key: K, value: RemoteInputSettings[K]) {
    setRemoteInput((current) => ({ ...current, [key]: value }));
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setSuccess(null);

    try {
      const next = await api.updateSettings({
        server_name: serverName,
        remote_input: remoteInput,
        hub,
        links: parsedLinks,
        allowed_containers: containersText
          .split('\n')
          .map((name) => name.trim())
          .filter(Boolean)
      });
      onSaved(next);
      try {
        const applied = await api.applyRemoteInput();
        setSuccess(`Saved. ${applied.message}`);
      } catch (applyErr) {
        setSuccess('Saved');
        setError(
          applyErr instanceof ApiError
            ? `Saved, but Guacamole was not updated: ${applyErr.message}`
            : 'Saved, but Guacamole was not updated'
        );
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to save settings');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <header className="pageHeader">
        <div>
          <h1>Settings</h1>
          <p>{settings?.allowed_containers.length || 0} allowed containers</p>
        </div>
      </header>

      {error ? <div className="notice error">{error}</div> : null}
      {success ? <div className="notice success">{success}</div> : null}

      <ThemePanel theme={theme} onThemeChange={onThemeChange} />

      <form className="settingsForm" onSubmit={handleSubmit}>
        <section className="panel formPanel">
          <label>
            <span>Server display name</span>
            <input value={serverName} onChange={(event) => setServerName(event.target.value)} />
          </label>
        </section>

        <section className="panel formPanel">
          <div className="panelHeader compact">
            <h2>Website addresses</h2>
          </div>
          <div className="addressMode">
            <span>Links on the Websites page use the server's</span>
            <div className="segmentedControl" role="group" aria-label="Server address in links">
              {(
                [
                  ['name', 'Name'],
                  ['ip', 'IP address']
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  className={hub.address_mode === mode ? 'segmentedButton active' : 'segmentedButton'}
                  type="button"
                  aria-pressed={hub.address_mode === mode}
                  onClick={() => setHub((current) => ({ ...current, address_mode: mode }))}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="settingsGrid twoColumns">
            <label>
              <span>Name</span>
              <input
                value={hub.host_name}
                maxLength={253}
                placeholder={detected?.detected_name || 'ronny-server'}
                onChange={(event) => setHub((current) => ({ ...current, host_name: event.target.value }))}
              />
              <small className="subtle">Blank uses this name. Type another if a device needs it, such as name.local.</small>
            </label>
            <label>
              <span>IP address</span>
              <input
                value={hub.host_ip}
                maxLength={45}
                placeholder={detected?.detected_ips[0] || '192.168.0.10'}
                onChange={(event) => setHub((current) => ({ ...current, host_ip: event.target.value }))}
              />
              <small className="subtle">
                {detected && detected.detected_ips.length > 1
                  ? `Blank uses the first one found: ${detected.detected_ips.join(', ')}`
                  : 'Blank uses the address found on the home network.'}
              </small>
            </label>
          </div>
        </section>

        <section className="panel formPanel">
          <div className="panelHeader compact">
            <h2>Remote input</h2>
          </div>
          <div className="settingsGrid">
            <label>
              <span>Local keyboard</span>
              <select
                value={remoteInput.local_keyboard_layout}
                onChange={(event) => updateRemoteInput('local_keyboard_layout', event.target.value)}
              >
                {localKeyboardLayoutOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Remote keyboard</span>
              <select
                value={remoteInput.remote_keyboard_layout}
                onChange={(event) => updateRemoteInput('remote_keyboard_layout', event.target.value)}
              >
                {remoteKeyboardLayoutOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Release capture</span>
              <select
                value={remoteInput.capture_release_shortcut}
                onChange={(event) => updateRemoteInput('capture_release_shortcut', event.target.value)}
              >
                {captureReleaseOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </section>

        <section className="panel formPanel">
          <label>
            <span>External links</span>
            <textarea value={linksText} onChange={(event) => setLinksText(event.target.value)} rows={6} />
          </label>
        </section>

        <section className="panel formPanel">
          <label>
            <span>Allowed containers</span>
            <textarea value={containersText} onChange={(event) => setContainersText(event.target.value)} rows={7} />
          </label>
        </section>

        <button className="button primary saveButton" type="submit" disabled={busy}>
          <Save size={16} aria-hidden="true" />
          {busy ? 'Saving' : 'Save'}
        </button>
      </form>
    </div>
  );
}

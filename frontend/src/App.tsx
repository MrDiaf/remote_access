import { useEffect, useState } from 'react';

import { api, type DashboardSettings } from './api/client';
import { Layout, type PageKey } from './components/Layout';
import { ActionsPage } from './pages/ActionsPage';
import { DockerPage } from './pages/DockerPage';
import { HomePage } from './pages/HomePage';
import { HubPage } from './pages/HubPage';
import { NetworkPage } from './pages/NetworkPage';
import { RemoteAccessPage } from './pages/RemoteAccessPage';
import { ServicesPage } from './pages/ServicesPage';
import { SettingsPage } from './pages/SettingsPage';
import { TerminalPage } from './pages/TerminalPage';
import { applyTheme, saveThemeId } from './themes/apply';
import type { Theme } from './themes/registry';

const pages: PageKey[] = ['hub', 'remote', 'terminal', 'services', 'home', 'network', 'docker', 'actions', 'settings'];

function pageFromHash(): PageKey {
  const value = window.location.hash.replace('#', '') as PageKey;
  return pages.includes(value) ? value : 'hub';
}

export default function App({ initialTheme }: { initialTheme: Theme }) {
  const [settings, setSettings] = useState<DashboardSettings | null>(null);
  const [page, setPage] = useState<PageKey>(pageFromHash());
  const [loading, setLoading] = useState(true);
  const [theme, setTheme] = useState(initialTheme);

  async function loadSettings() {
    setSettings(await api.settings());
  }

  async function changeTheme(next: Theme) {
    await applyTheme(next);
    saveThemeId(next.id);
    setTheme(next);
  }

  function navigate(next: PageKey) {
    window.location.hash = next;
    setPage(next);
  }

  useEffect(() => {
    const onHashChange = () => setPage(pageFromHash());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    async function boot() {
      try {
        await loadSettings();
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    }
    void boot();
  }, []);

  if (loading) {
    return <div className="bootScreen">Loading</div>;
  }

  return (
    <Layout
      activePage={page}
      theme={theme}
      serverName={settings?.server_name || 'Home Server'}
      onNavigate={navigate}
    >
      {page === 'hub' ? <HubPage /> : null}
      {page === 'home' ? <HomePage /> : null}
      {page === 'network' ? <NetworkPage /> : null}
      {page === 'docker' ? <DockerPage /> : null}
      {page === 'remote' ? <RemoteAccessPage settings={settings} /> : null}
      {page === 'terminal' ? <TerminalPage /> : null}
      {page === 'services' ? <ServicesPage /> : null}
      {page === 'actions' ? <ActionsPage /> : null}
      {page === 'settings' ? <SettingsPage settings={settings} onSaved={setSettings} theme={theme} onThemeChange={changeTheme} /> : null}
    </Layout>
  );
}

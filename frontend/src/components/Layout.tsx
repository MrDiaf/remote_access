import { type ReactNode, useEffect, useState } from 'react';

import { api } from '../api/client';

import type { Theme } from '../themes/registry';

export type PageKey = 'hub' | 'home' | 'network' | 'docker' | 'remote' | 'terminal' | 'services' | 'actions' | 'settings';

type LayoutProps = {
  activePage: PageKey;
  theme: Theme;
  serverName: string;
  onNavigate: (page: PageKey) => void;
  children: ReactNode;
};

const navItems: Array<{ key: PageKey; label: string }> = [
  { key: 'hub', label: 'Websites' },
  { key: 'remote', label: 'Remote Desktop' },
  { key: 'terminal', label: 'Terminal' },
  { key: 'services', label: 'Services' },
  { key: 'home', label: 'Status' },
  { key: 'network', label: 'Network' },
  { key: 'docker', label: 'Docker' },
  { key: 'actions', label: 'Actions' },
  { key: 'settings', label: 'Settings' }
];

export function Layout({
  activePage,
  theme,
  serverName,
  onNavigate,
  children
}: LayoutProps) {
  const [version, setVersion] = useState<string | null>(null);

  useEffect(() => {
    // Only a label; a failed request just leaves it out.
    api.health().then((health) => setVersion(health.version)).catch(() => undefined);
  }, []);

  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbarRow">
          <a className="logo" href="#hub" aria-label={`${theme.title}, go to Websites`}>
            <span>{theme.brand[0]}</span>
            <span className="logoHub">{theme.brand[1]}</span>
          </a>
          <span className="topbarServer">
            {serverName}
            <span className="topbarAccess"> · LAN/Tailscale access</span>
            {version ? <span className="topbarAccess"> · v{version}</span> : null}
          </span>
        </div>

        <nav className="nav" aria-label="Primary">
          {navItems.map((item) => (
            <button
              key={item.key}
              className={`navButton ${activePage === item.key ? 'active' : ''}`}
              type="button"
              aria-current={activePage === item.key ? 'page' : undefined}
              onClick={() => onNavigate(item.key)}
            >
              {item.label}
            </button>
          ))}
        </nav>
      </header>

      <main className="main">{children}</main>
    </div>
  );
}

import { Check, Copy, EyeOff, Globe, Pencil, Plus, Power, RefreshCw, Search, Server, Trash2, Undo2, X } from 'lucide-react';
import { type CSSProperties, type FormEvent, useEffect, useMemo, useState } from 'react';

import { ApiError, api, type AppStatus, type HubOtherPort, type HubSite, type HubSiteDraft, type HubState } from '../api/client';
import { ConfirmModal } from '../components/ConfirmModal';

type Scope = 'all' | 'server' | 'internet';
type SortKey = 'name' | 'visits' | 'newest' | 'address';

const SORTS: Array<{ key: SortKey; label: string }> = [
  { key: 'name', label: 'Name A–Z' },
  { key: 'visits', label: 'Most visited' },
  { key: 'newest', label: 'Newest' },
  { key: 'address', label: 'Port / address' }
];
const SORT_STORAGE = 'ronnyhub.sort';

function savedSort(): SortKey {
  try {
    const value = window.localStorage.getItem(SORT_STORAGE);
    return SORTS.some((sort) => sort.key === value) ? (value as SortKey) : 'name';
  } catch {
    return 'name';
  }
}

function saveSort(value: SortKey) {
  try {
    window.localStorage.setItem(SORT_STORAGE, value);
  } catch {
    // Remembering the sort order is only a convenience.
  }
}

function compareSites(sort: SortKey) {
  const byName = (a: HubSite, b: HubSite) => a.name.localeCompare(b.name);
  if (sort === 'visits') return (a: HubSite, b: HubSite) => b.visits - a.visits || byName(a, b);
  if (sort === 'newest') return (a: HubSite, b: HubSite) => b.first_seen - a.first_seen || byName(a, b);
  if (sort === 'address') {
    // Server ports in number order, then internet sites by domain.
    return (a: HubSite, b: HubSite) =>
      (a.port ?? 70000) - (b.port ?? 70000) || a.address.localeCompare(b.address);
  }
  return byName;
}

function matches(site: HubSite, query: string) {
  const text = [site.name, site.auto_name, site.address, site.container ?? '', ...site.tags].join(' ').toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => text.includes(word));
}

function formatSpan(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  if (hours >= 1) return `${hours} h`;
  return `${Math.max(1, Math.round(seconds / 60))} min`;
}

function initials(name: string) {
  const words = name.replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
  if (words.length === 0) return '?';
  return (words.length === 1 ? words[0].slice(0, 2) : words[0][0] + words[1][0]).toUpperCase();
}

function thumbHue(name: string) {
  let hash = 0;
  for (const letter of name) hash = (hash * 31 + (letter.codePointAt(0) ?? 0)) % 360;
  return hash;
}

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // The clipboard API needs HTTPS; over plain LAN HTTP fall back to a selection copy.
    const area = document.createElement('textarea');
    area.value = text;
    document.body.appendChild(area);
    area.select();
    document.execCommand('copy');
    area.remove();
  }
}

function Favicon({ url }: { url: string }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <img
      className={loaded ? 'siteFavicon loaded' : 'siteFavicon'}
      src={new URL('/favicon.ico', url).href}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      onLoad={() => setLoaded(true)}
      onError={() => setLoaded(false)}
    />
  );
}

function SiteCard({
  site,
  activeTags,
  onToggleTag,
  onEdit,
  onVisit,
  app,
  powerBusy,
  onPower
}: {
  site: HubSite;
  activeTags: string[];
  onToggleTag: (tag: string) => void;
  onEdit: () => void;
  onVisit: () => void;
  // The Docker app (Compose project) serving this website, when there is one.
  app: AppStatus | null;
  powerBusy: boolean;
  onPower: () => void;
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    await copyText(site.url);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  }

  const link = {
    href: site.url,
    target: '_blank',
    rel: 'noopener noreferrer',
    onClick: onVisit,
    onAuxClick: onVisit
  };

  // A stopped app is shown at once; the website scan only notices it later.
  const stopped = app?.status === 'stopped';
  const online = site.online && !stopped;
  const powerLabel = !app
    ? ''
    : !app.can_manage
      ? `Allow start/stop for ${app.name}`
      : stopped
        ? `Start ${app.name}`
        : `Stop ${app.name}`;

  return (
    <article className={online ? 'siteCard' : 'siteCard offline'}>
      <a className="siteThumb" {...link} tabIndex={-1} aria-hidden="true" style={{ '--thumb-hue': thumbHue(site.name) } as CSSProperties}>
        <Favicon url={site.url} />
        <span className="siteInitials">{initials(site.name)}</span>
        {!online || site.hidden ? (
          <span className="siteState" title={site.hidden || stopped ? undefined : 'Not answering at the last scan'}>
            {site.hidden ? 'Hidden' : stopped ? 'Stopped' : 'Offline'}
          </span>
        ) : null}
        <span className="siteBadge">
          {site.kind === 'server' ? (
            `:${site.port}`
          ) : (
            <>
              <Globe size={12} aria-hidden="true" /> WEB
            </>
          )}
        </span>
      </a>
      <div className="siteBody">
        <a className="siteName" {...link} title={site.name}>
          {site.name}
        </a>
        <div className="siteMeta">
          <span className="siteAddress" title={site.url}>
            {site.address}
          </span>
          {site.visits > 0 ? <span className="siteVisits">{site.visits === 1 ? '1 visit' : `${site.visits} visits`}</span> : null}
        </div>
        {site.tags.length ? (
          <div className="tagRow">
            {site.tags.map((tag) => (
              <button
                key={tag}
                className={activeTags.includes(tag) ? 'tagChip small active' : 'tagChip small'}
                type="button"
                aria-pressed={activeTags.includes(tag)}
                onClick={() => onToggleTag(tag)}
              >
                {tag}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <div className="siteActions">
        {app ? (
          <button
            className={`iconButton power ${app.can_manage ? (stopped ? 'off' : 'on') : ''}`}
            type="button"
            onClick={onPower}
            disabled={powerBusy}
            aria-label={powerLabel}
            title={powerLabel}
          >
            <Power size={16} aria-hidden="true" />
          </button>
        ) : null}
        <button className="iconButton" type="button" onClick={() => void copy()} aria-label={`Copy address of ${site.name}`} title="Copy address">
          {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
        </button>
        <button className="iconButton" type="button" onClick={onEdit} aria-label={`Edit ${site.name}`} title="Name and tags">
          <Pencil size={16} aria-hidden="true" />
        </button>
      </div>
    </article>
  );
}

function TagPicker({
  known,
  value,
  onChange,
  pending,
  onPending
}: {
  known: string[];
  value: string[];
  onChange: (tags: string[]) => void;
  pending: string;
  onPending: (text: string) => void;
}) {
  const choices = Array.from(new Set([...known, ...value])).sort((a, b) => a.localeCompare(b));

  function toggle(tag: string) {
    onChange(value.includes(tag) ? value.filter((item) => item !== tag) : [...value, tag]);
  }

  function create() {
    const text = pending.trim();
    if (text && !value.some((tag) => tag.toLowerCase() === text.toLowerCase())) onChange([...value, text]);
    onPending('');
  }

  return (
    <div className="tagPicker">
      <span>Tags</span>
      {choices.length ? (
        <div className="tagRow">
          {choices.map((tag) => (
            <button
              key={tag}
              className={value.includes(tag) ? 'tagChip active' : 'tagChip'}
              type="button"
              aria-pressed={value.includes(tag)}
              onClick={() => toggle(tag)}
            >
              {tag}
            </button>
          ))}
        </div>
      ) : null}
      <div className="tagCreate">
        <input
          value={pending}
          maxLength={30}
          placeholder="Create a new tag"
          aria-label="Create a new tag"
          onChange={(event) => onPending(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              create();
            }
          }}
        />
        <button className="button secondary" type="button" onClick={create} disabled={!pending.trim()}>
          <Plus size={16} aria-hidden="true" />
          Add
        </button>
      </div>
    </div>
  );
}

function SiteEditor({
  site,
  draftPort,
  knownTags,
  onClose,
  onSaved
}: {
  site: HubSite | null;
  draftPort: number | null;
  knownTags: string[];
  onClose: () => void;
  onSaved: (state: HubState) => void;
}) {
  const [kind, setKind] = useState<'internet' | 'server'>(site?.kind ?? (draftPort ? 'server' : 'internet'));
  const [url, setUrl] = useState(site?.kind === 'internet' ? site.url : '');
  const [port, setPort] = useState(draftPort ? String(draftPort) : '');
  const [scheme, setScheme] = useState('http');
  const [name, setName] = useState(site?.custom_name ?? '');
  const [tags, setTags] = useState<string[]>(site?.tags ?? []);
  const [pendingTag, setPendingTag] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // On the window: a failed save disables the focused button, which moves focus out of the dialog.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      if (confirmDelete) setConfirmDelete(false);
      else onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirmDelete, onClose]);

  async function run(work: () => Promise<HubState>) {
    setBusy(true);
    setError(null);
    try {
      onSaved(await work());
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to save');
      setConfirmDelete(false);
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    // A tag still in the box when saving is what the user meant to add.
    const typed = pendingTag.trim();
    const allTags = typed && !tags.some((tag) => tag.toLowerCase() === typed.toLowerCase()) ? [...tags, typed] : tags;
    if (site) {
      void run(() =>
        api.hubUpdateSite(site.id, {
          name,
          tags: allTags,
          ...(site.kind === 'internet' ? { url } : {})
        })
      );
      return;
    }
    const draft: HubSiteDraft =
      kind === 'internet'
        ? { kind, url, name, tags: allTags }
        : { kind, port: Number(port), scheme, name, tags: allTags };
    void run(() => api.hubAddSite(draft));
  }

  const removes = site ? site.manual || site.kind === 'internet' : false;

  return (
    <div className="modalLayer" role="presentation">
      <form className="modal siteEditor" role="dialog" aria-modal="true" aria-labelledby="site-editor-title" onSubmit={submit}>
        <div className="modalHeader">
          <div className="modalTitle">
            <h2 id="site-editor-title">{site ? `Edit ${site.name}` : 'Add a website'}</h2>
          </div>
          <button className="iconButton" type="button" onClick={onClose} aria-label="Close">
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {!site ? (
          <div className="segmentedControl" role="group" aria-label="Where the website is">
            <button
              className={kind === 'internet' ? 'segmentedButton active' : 'segmentedButton'}
              type="button"
              aria-pressed={kind === 'internet'}
              onClick={() => setKind('internet')}
            >
              From the internet
            </button>
            <button
              className={kind === 'server' ? 'segmentedButton active' : 'segmentedButton'}
              type="button"
              aria-pressed={kind === 'server'}
              onClick={() => setKind('server')}
            >
              Port on this server
            </button>
          </div>
        ) : null}

        {kind === 'internet' ? (
          <label>
            <span>Website address</span>
            <input value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://example.com" required autoFocus={!site} />
          </label>
        ) : null}

        {kind === 'server' && !site ? (
          <div className="editorRow">
            <label>
              <span>Port</span>
              <input type="number" min={1} max={65535} value={port} onChange={(event) => setPort(event.target.value)} required autoFocus />
            </label>
            <label>
              <span>Protocol</span>
              <select value={scheme} onChange={(event) => setScheme(event.target.value)}>
                <option value="http">http</option>
                <option value="https">https</option>
              </select>
            </label>
          </div>
        ) : null}

        {site?.kind === 'server' ? <p className="subtle editorAddress">{site.url}</p> : null}

        <label>
          <span>Name</span>
          <input
            value={name}
            maxLength={80}
            onChange={(event) => setName(event.target.value)}
            placeholder={site?.auto_name || (kind === 'internet' ? 'Blank uses the domain' : 'Blank uses the page title')}
            autoFocus={Boolean(site)}
          />
        </label>

        <TagPicker known={knownTags} value={tags} onChange={setTags} pending={pendingTag} onPending={setPendingTag} />

        {error ? <p className="formError">{error}</p> : null}

        <div className="editorActions">
          {site ? (
            removes ? (
              <button className="button secondary" type="button" onClick={() => setConfirmDelete(true)} disabled={busy}>
                <Trash2 size={16} aria-hidden="true" />
                Delete
              </button>
            ) : site.hidden ? (
              <button className="button secondary" type="button" onClick={() => void run(() => api.hubUpdateSite(site.id, { hidden: false }))} disabled={busy}>
                <Undo2 size={16} aria-hidden="true" />
                Show again
              </button>
            ) : (
              <button className="button secondary" type="button" onClick={() => void run(() => api.hubDeleteSite(site.id))} disabled={busy}>
                <EyeOff size={16} aria-hidden="true" />
                Hide
              </button>
            )
          ) : null}
          <button className="button primary" type="submit" disabled={busy}>
            {busy ? 'Saving' : 'Save'}
          </button>
        </div>
      </form>

      {confirmDelete && site ? (
        <ConfirmModal
          title={`Delete ${site.name}`}
          message="It disappears from the hub with its tags and visit count."
          confirmLabel="Delete"
          busy={busy}
          onCancel={() => setConfirmDelete(false)}
          onConfirm={() => void run(() => api.hubDeleteSite(site.id))}
        />
      ) : null}
    </div>
  );
}

function OtherPorts({ ports, onAdd }: { ports: HubOtherPort[]; onAdd: (port: number) => void }) {
  if (ports.length === 0) return null;
  return (
    <details className="panel otherPorts">
      <summary>Other open ports that are not websites ({ports.length})</summary>
      <ul>
        {ports.map((item) => (
          <li key={item.port}>
            <strong>{item.port}</strong>
            <span className="subtle">
              {item.note}
              {item.container ? ` · ${item.container}` : ''}
            </span>
            <button className="button secondary" type="button" onClick={() => onAdd(item.port)}>
              <Plus size={16} aria-hidden="true" />
              Add anyway
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}

export function HubPage() {
  const [hub, setHub] = useState<HubState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<Scope>('all');
  const [sort, setSort] = useState<SortKey>(savedSort);
  const [activeTags, setActiveTags] = useState<string[]>([]);
  const [showHidden, setShowHidden] = useState(false);
  const [editor, setEditor] = useState<{ site: HubSite | null; port: number | null } | null>(null);
  const [apps, setApps] = useState<AppStatus[]>([]);
  const [power, setPower] = useState<{ app: AppStatus; action: 'start' | 'stop' | 'allow' } | null>(null);
  const [powerBusy, setPowerBusy] = useState<string | null>(null);

  async function loadApps() {
    // Without Docker access the power buttons are simply left out.
    setApps(await api.apps().catch(() => []));
  }

  useEffect(() => {
    void loadApps();
  }, []);

  function appFor(site: HubSite) {
    return site.container ? apps.find((app) => app.containers.some((container) => container.name === site.container)) ?? null : null;
  }

  function pressPower(app: AppStatus) {
    const action = !app.can_manage ? 'allow' : app.status === 'stopped' ? 'start' : 'stop';
    if (action === 'start') void runPower(app, action);
    else setPower({ app, action });
  }

  async function runPower(app: AppStatus, action: 'start' | 'stop' | 'allow') {
    setPowerBusy(app.name);
    setError(null);
    try {
      const updated = await api.appAction(app.name, action);
      setApps((current) => current.map((item) => (item.name === updated.name ? updated : item)));
      setPower(null);
      if (updated.problems?.length) {
        setError(`${app.name}: some containers could not ${action}. ${updated.problems.join('; ')}`);
      }
      // Give a started website a moment to boot, then let the scan mark it online.
      if (action === 'start') window.setTimeout(() => void scanNow(), 5000);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : `Unable to ${action} ${app.name}`);
    } finally {
      setPowerBusy(null);
    }
  }

  async function load() {
    try {
      setHub(await api.hub());
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load websites');
    }
  }

  useEffect(() => {
    void load();
  }, []);

  // The first scan after a start runs in the background; show its result when it ends.
  useEffect(() => {
    if (!hub?.scanning) return undefined;
    const timer = window.setTimeout(() => void load(), 3000);
    return () => window.clearTimeout(timer);
  }, [hub]);

  async function scanNow() {
    setScanning(true);
    setError(null);
    try {
      setHub(await api.hubScan());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to scan');
    } finally {
      setScanning(false);
    }
  }

  function visit(site: HubSite) {
    setHub((current) =>
      current && {
        ...current,
        sites: current.sites.map((item) => (item.id === site.id ? { ...item, visits: item.visits + 1 } : item))
      }
    );
    // Only feeds the "most visited" sort, so a failure is not worth a message.
    api.hubVisit(site.id).catch(() => undefined);
  }

  function toggleTag(tag: string) {
    setActiveTags((current) => (current.includes(tag) ? current.filter((item) => item !== tag) : [...current, tag]));
  }

  const sites = hub?.sites ?? [];
  const inScope = useMemo(
    () => sites.filter((site) => site.hidden === showHidden && (scope === 'all' || site.kind === scope)),
    [sites, scope, showHidden]
  );
  const tagCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const site of inScope) for (const tag of site.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    return Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [inScope]);
  const knownTags = useMemo(() => Array.from(new Set(sites.flatMap((site) => site.tags))), [sites]);
  const visible = useMemo(
    () =>
      inScope
        .filter((site) => activeTags.every((tag) => site.tags.includes(tag)) && matches(site, query))
        .sort(compareSites(sort)),
    [inScope, activeTags, query, sort]
  );
  const hiddenCount = sites.filter((site) => site.hidden).length;
  const serverCount = sites.filter((site) => site.kind === 'server' && !site.hidden).length;
  const internetCount = sites.filter((site) => site.kind === 'internet' && !site.hidden).length;
  const busy = scanning || Boolean(hub?.scanning);
  const now = Date.now() / 1000;
  const filtering = Boolean(query.trim()) || activeTags.length > 0;

  return (
    <div className="page hubPage">
      <header className="pageHeader">
        <div>
          <h1>Websites</h1>
          <p>
            {hub ? `${serverCount} on ${hub.address} · ${internetCount} from the internet` : 'Loading'}
            {hub?.last_scan ? ` · checked ${formatSpan(now - hub.last_scan)} ago` : ''}
            {hub?.next_scan && hub.next_scan > now ? `, next in ${formatSpan(hub.next_scan - now)}` : ''}
          </p>
        </div>
        <div className="rowActions">
          <button className="button secondary" type="button" onClick={() => void scanNow()} disabled={busy}>
            <RefreshCw size={16} aria-hidden="true" className={busy ? 'spin' : undefined} />
            {busy ? 'Looking for websites' : 'Scan now'}
          </button>
          <button className="button primary" type="button" onClick={() => setEditor({ site: null, port: null })}>
            <Plus size={16} aria-hidden="true" />
            Add website
          </button>
        </div>
      </header>

      {error ? <div className="notice error">{error}</div> : null}

      <div className="hubSearch">
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search by name, address, port, or tag"
          aria-label="Search websites"
        />
        <span className="hubSearchIcon" aria-hidden="true">
          <Search size={20} />
        </span>
      </div>

      <div className="hubFilters">
        <div className="segmentedControl" role="group" aria-label="Where the websites are">
          {(
            [
              ['all', 'All', null],
              ['server', 'This server', Server],
              ['internet', 'Internet', Globe]
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              className={scope === key ? 'segmentedButton active' : 'segmentedButton'}
              type="button"
              aria-pressed={scope === key}
              onClick={() => setScope(key)}
            >
              {Icon ? <Icon size={14} aria-hidden="true" /> : null}
              {label}
            </button>
          ))}
        </div>
        <label className="hubSort">
          <span>Sort by</span>
          <select
            value={sort}
            onChange={(event) => {
              const next = event.target.value as SortKey;
              setSort(next);
              saveSort(next);
            }}
          >
            {SORTS.map((option) => (
              <option key={option.key} value={option.key}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {tagCounts.length ? (
        <div className="tagRow hubTags" role="group" aria-label="Filter by tag">
          {tagCounts.map(([tag, count]) => (
            <button
              key={tag}
              className={activeTags.includes(tag) ? 'tagChip active' : 'tagChip'}
              type="button"
              aria-pressed={activeTags.includes(tag)}
              onClick={() => toggleTag(tag)}
            >
              {tag} <span>{count}</span>
            </button>
          ))}
          {activeTags.length ? (
            <button className="tagClear" type="button" onClick={() => setActiveTags([])}>
              Clear tags
            </button>
          ) : null}
        </div>
      ) : null}

      {visible.length ? (
        <div className="siteGrid">
          {visible.map((site) => (
            <SiteCard
              key={site.id}
              site={site}
              activeTags={activeTags}
              onToggleTag={toggleTag}
              onEdit={() => setEditor({ site, port: null })}
              onVisit={() => visit(site)}
              app={appFor(site)}
              powerBusy={powerBusy !== null}
              onPower={() => {
                const app = appFor(site);
                if (app) pressPower(app);
              }}
            />
          ))}
        </div>
      ) : hub ? (
        <div className="notice">
          {filtering
            ? 'Nothing matches. Try another search or clear the tags.'
            : busy
              ? 'Looking through the open ports. This takes a few seconds.'
              : showHidden
                ? 'No hidden websites here.'
                : 'No websites yet. Scan now finds the ones on this server, and Add website adds any other.'}
        </div>
      ) : null}

      {hiddenCount > 0 || showHidden ? (
        <button className="tagClear hubHiddenToggle" type="button" onClick={() => setShowHidden((value) => !value)}>
          {showHidden ? 'Back to the websites' : `Show hidden websites (${hiddenCount})`}
        </button>
      ) : null}

      {hub ? <OtherPorts ports={hub.other_ports} onAdd={(port) => setEditor({ site: null, port })} /> : null}

      {power ? (
        <ConfirmModal
          title={power.action === 'stop' ? `Stop ${power.app.name}` : `Allow start/stop for ${power.app.name}`}
          message={
            power.action === 'stop'
              ? `Every container of ${power.app.name} stops, so its website goes offline until you start it again.`
              : `Its ${power.app.containers.length} container(s) go on the allowlist in Settings (removable there). After that this button starts and stops the website.`
          }
          confirmLabel={power.action === 'stop' ? 'Stop' : 'Allow'}
          busy={powerBusy !== null}
          onCancel={() => setPower(null)}
          onConfirm={() => void runPower(power.app, power.action)}
        />
      ) : null}

      {editor ? (
        <SiteEditor
          site={editor.site}
          draftPort={editor.port}
          knownTags={knownTags}
          onClose={() => setEditor(null)}
          onSaved={setHub}
        />
      ) : null}
    </div>
  );
}

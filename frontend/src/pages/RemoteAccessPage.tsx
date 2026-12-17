import { CheckSquare, ExternalLink, Gamepad2, Keyboard, Maximize2, Minimize2, Monitor, MousePointer2, RefreshCw } from 'lucide-react';
import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';

import { ApiError, api, type DashboardSettings, type RemoteDesktopStatus } from '../api/client';
import { GameboyPad } from '../components/GameboyPad';
import { StatusBadge } from '../components/StatusBadge';
import {
  captureReleaseOptions,
  defaultRemoteInput,
  localKeyboardLayoutOptions,
  optionLabel,
  remoteKeyboardLayoutOptions
} from '../remoteInputOptions';

type RemoteAccessPageProps = {
  settings: DashboardSettings | null;
};

// The embedded window: Moonlight-Web (Sunshine stream) by default, Guacamole
// (RDP) as the fallback. The choice is remembered per browser.
type Viewer = 'moonlight' | 'guacamole';
const VIEWER_KEY = 'scp.remote.viewer';
const STREAM_URL = '/stream/';

function readViewer(): Viewer {
  try {
    return window.localStorage.getItem(VIEWER_KEY) === 'guacamole' ? 'guacamole' : 'moonlight';
  } catch {
    return 'moonlight';
  }
}

type GuacamolePreferences = {
  emulateAbsoluteMouse?: boolean;
  inputMethod?: string;
  [key: string]: unknown;
};

type TouchMouseMode = 'touchpad' | 'touchscreen';

const GUACAMOLE_PREFERENCES_KEY = 'GUAC_PREFERENCES';
const DASHBOARD_TOUCH_MOUSE_MODE_KEY = 'SCP_GUAC_TOUCH_MOUSE_MODE';
const MOBILE_KEYBOARD_PADDING_CHAR = '\u200B';
const MOBILE_KEYBOARD_PADDING = MOBILE_KEYBOARD_PADDING_CHAR.repeat(4);
const GUACAMOLE_TEXT_PADDING = MOBILE_KEYBOARD_PADDING_CHAR.repeat(8);

function containerTone(state: string) {
  return state === 'running' ? 'online' : state || 'unknown';
}

function hasTouchInput() {
  if (typeof window === 'undefined') return false;
  return navigator.maxTouchPoints > 0 || window.matchMedia?.('(pointer: coarse)').matches === true;
}

function readGuacamolePreferences(): GuacamolePreferences {
  try {
    const stored = window.localStorage.getItem(GUACAMOLE_PREFERENCES_KEY);
    return stored ? (JSON.parse(stored) as GuacamolePreferences) : {};
  } catch {
    return {};
  }
}

function writeGuacamolePreferences(mode: TouchMouseMode, useTextInput: boolean) {
  const current = readGuacamolePreferences();
  const next: GuacamolePreferences = {
    ...current,
    emulateAbsoluteMouse: mode === 'touchscreen'
  };

  if (useTextInput) {
    next.inputMethod = 'text';
  }

  window.localStorage.setItem(GUACAMOLE_PREFERENCES_KEY, JSON.stringify(next));
  window.localStorage.setItem(DASHBOARD_TOUCH_MOUSE_MODE_KEY, mode);
}

function readSavedTouchMouseMode(): TouchMouseMode | null {
  try {
    const mode = window.localStorage.getItem(DASHBOARD_TOUCH_MOUSE_MODE_KEY);
    return mode === 'touchpad' || mode === 'touchscreen' ? mode : null;
  } catch {
    return null;
  }
}

function currentGuacamoleTouchMouseMode(): TouchMouseMode {
  return readGuacamolePreferences().emulateAbsoluteMouse === false ? 'touchpad' : 'touchscreen';
}

function initializeGuacamoleTouchPreferences(): TouchMouseMode {
  if (typeof window === 'undefined') return 'touchscreen';

  const savedMode = readSavedTouchMouseMode();
  const touchDevice = hasTouchInput();
  const mode = savedMode || (touchDevice ? 'touchpad' : currentGuacamoleTouchMouseMode());

  if (savedMode || touchDevice) {
    writeGuacamolePreferences(mode, touchDevice);
  }

  return mode;
}

export function RemoteAccessPage({ settings }: RemoteAccessPageProps) {
  const desktopStageRef = useRef<HTMLElement | null>(null);
  const remoteFrameWrapRef = useRef<HTMLDivElement | null>(null);
  const remoteFrameRef = useRef<HTMLIFrameElement | null>(null);
  const mobileKeyboardRef = useRef<HTMLTextAreaElement | null>(null);
  const preferenceReloadTimerRef = useRef<number | null>(null);
  const [status, setStatus] = useState<RemoteDesktopStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [keyboardNotice, setKeyboardNotice] = useState<string | null>(null);
  const [mobileKeyboardActive, setMobileKeyboardActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [touchMouseMode, setTouchMouseMode] = useState<TouchMouseMode>(initializeGuacamoleTouchPreferences);
  const [guacamoleFrameKey, setGuacamoleFrameKey] = useState(0);
  const [guacamoleFrameBlank, setGuacamoleFrameBlank] = useState(false);
  const [viewer, setViewer] = useState<Viewer>(readViewer);
  const [gameboy, setGameboy] = useState(false);

  function chooseViewer(next: Viewer) {
    setViewer(next);
    try {
      window.localStorage.setItem(VIEWER_KEY, next);
    } catch {
      // Only a convenience; the default is used next time.
    }
  }

  const guacamoleUrl = status?.guacamole_url || settings?.links.guacamole?.url || '/guacamole/';
  const guacamoleFrameSrc = guacamoleFrameBlank ? 'about:blank' : guacamoleUrl;
  // The phone keyboard and touchpad overlay drive Guacamole only;
  // Moonlight-Web has its own touch controls.
  const touchInput = hasTouchInput() && viewer === 'guacamole';
  const remoteInput = settings?.remote_input || defaultRemoteInput;
  const rdpTarget = useMemo(
    () => (status ? `${status.rdp_host}:${status.rdp_port}` : 'host.docker.internal:3389'),
    [status]
  );

  async function loadStatus() {
    setBusy(true);
    setError(null);
    try {
      setStatus(await api.remoteStatus());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load remote desktop status');
    } finally {
      setBusy(false);
    }
  }

  function focusRemoteFrame() {
    remoteFrameRef.current?.focus();
  }

  function getGuacamoleFrameDocument() {
    try {
      return remoteFrameRef.current?.contentDocument || remoteFrameRef.current?.contentWindow?.document || null;
    } catch {
      return null;
    }
  }

  function getGuacamoleTextInput() {
    const frameDocument = getGuacamoleFrameDocument();
    return frameDocument?.querySelector<HTMLTextAreaElement>('.text-input textarea.target, textarea.target') || null;
  }

  function dispatchGuacamoleInput(target: HTMLTextAreaElement) {
    target.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
  }

  function sendGuacamoleText(text: string) {
    const target = getGuacamoleTextInput();
    if (!target) return false;

    target.value = `${GUACAMOLE_TEXT_PADDING}${text}`;
    target.setSelectionRange(target.value.length, target.value.length);
    dispatchGuacamoleInput(target);
    return true;
  }

  function sendGuacamoleBackspace(count: number) {
    const target = getGuacamoleTextInput();
    if (!target) return false;

    for (let index = 0; index < count; index += 1) {
      target.value = MOBILE_KEYBOARD_PADDING_CHAR.repeat(7);
      target.setSelectionRange(3, 3);
      dispatchGuacamoleInput(target);
    }

    return true;
  }

  function resetMobileKeyboardSink(target = mobileKeyboardRef.current) {
    if (!target) return;
    target.value = MOBILE_KEYBOARD_PADDING;
    target.setSelectionRange(MOBILE_KEYBOARD_PADDING.length, MOBILE_KEYBOARD_PADDING.length);
  }

  function handleMobileKeyboardInput(event: FormEvent<HTMLTextAreaElement>) {
    const target = event.currentTarget;
    const value = target.value;
    const backspaceCount = Math.max(0, MOBILE_KEYBOARD_PADDING.length - value.length);
    const typedText = value.split(MOBILE_KEYBOARD_PADDING_CHAR).join('');
    const sent =
      backspaceCount > 0
        ? sendGuacamoleBackspace(backspaceCount)
        : typedText
          ? sendGuacamoleText(typedText)
          : true;

    resetMobileKeyboardSink(target);

    if (!sent) {
      reloadGuacamoleFrameWithPreferences(touchMouseMode, true);
      setKeyboardNotice('Keyboard input is being enabled. Tap Keyboard again after the remote desktop reloads.');
    }
  }

  function reloadGuacamoleFrameWithPreferences(mode: TouchMouseMode, useTextInput: boolean) {
    if (preferenceReloadTimerRef.current) {
      window.clearTimeout(preferenceReloadTimerRef.current);
    }

    setGuacamoleFrameBlank(true);
    preferenceReloadTimerRef.current = window.setTimeout(() => {
      writeGuacamolePreferences(mode, useTextInput);
      setGuacamoleFrameKey((current) => current + 1);
      setGuacamoleFrameBlank(false);
      preferenceReloadTimerRef.current = null;
    }, 120);
  }

  async function lockKeyboardWhenAvailable() {
    const keyboard = (navigator as Navigator & { keyboard?: { lock?: () => Promise<void> } }).keyboard;
    if (!keyboard?.lock) return;
    try {
      await keyboard.lock();
    } catch {
      // Keyboard Lock is optional and browser-dependent.
    }
  }

  function unlockKeyboardWhenAvailable() {
    const keyboard = (navigator as Navigator & { keyboard?: { unlock?: () => void } }).keyboard;
    keyboard?.unlock?.();
  }

  async function enterFocusMode() {
    const stage = desktopStageRef.current;
    if (stage?.requestFullscreen && !document.fullscreenElement) {
      try {
        await stage.requestFullscreen();
      } catch {
        // Focus is still useful when fullscreen is denied.
      }
    }
    await lockKeyboardWhenAvailable();
    focusRemoteFrame();
  }

  async function releaseFocusMode() {
    unlockKeyboardWhenAvailable();
    remoteFrameRef.current?.blur();
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    }
  }

  async function enterGameboyMode() {
    setGameboy(true);
    try {
      // Hides the browser's bars where the phone allows it (not on iPhone).
      await desktopStageRef.current?.requestFullscreen?.();
      // Sideways shows the stream on the whole screen. It unlocks with fullscreen.
      const orientation = screen.orientation as ScreenOrientation & { lock?: (to: string) => Promise<void> };
      await orientation.lock?.('landscape');
    } catch {
      // The pad already covers the page, and works upright too.
    }
  }

  function exitGameboyMode() {
    setGameboy(false);
    if (document.fullscreenElement) void document.exitFullscreen();
  }

  function toggleFocusMode() {
    if (focusMode) {
      void releaseFocusMode();
    } else {
      void enterFocusMode();
    }
  }

  function chooseTouchMouseMode(mode: TouchMouseMode) {
    setKeyboardNotice(null);
    setTouchMouseMode(mode);
    reloadGuacamoleFrameWithPreferences(mode, touchInput);
  }

  function openPhoneKeyboard() {
    setKeyboardNotice(null);
    setMobileKeyboardActive(true);
    writeGuacamolePreferences(touchMouseMode, true);
    remoteFrameWrapRef.current?.scrollIntoView({ block: 'start' });
    resetMobileKeyboardSink();

    const target = mobileKeyboardRef.current;
    target?.focus({ preventScroll: true });
    target?.click();

    if (!getGuacamoleTextInput()) {
      reloadGuacamoleFrameWithPreferences(touchMouseMode, true);
      setKeyboardNotice('Keyboard input is being enabled. Tap Keyboard again after the remote desktop reloads.');
    }
  }

  useEffect(() => {
    void loadStatus();
  }, []);

  useEffect(() => {
    if (!touchInput) return undefined;

    const updateRemoteViewportHeight = () => {
      const height = window.visualViewport?.height || window.innerHeight;
      document.documentElement.style.setProperty('--remote-viewport-height', `${Math.round(height)}px`);
    };

    updateRemoteViewportHeight();
    window.visualViewport?.addEventListener('resize', updateRemoteViewportHeight);
    window.visualViewport?.addEventListener('scroll', updateRemoteViewportHeight);
    window.addEventListener('resize', updateRemoteViewportHeight);

    return () => {
      window.visualViewport?.removeEventListener('resize', updateRemoteViewportHeight);
      window.visualViewport?.removeEventListener('scroll', updateRemoteViewportHeight);
      window.removeEventListener('resize', updateRemoteViewportHeight);
    };
  }, [touchInput]);

  useEffect(() => {
    return () => {
      if (preferenceReloadTimerRef.current) {
        window.clearTimeout(preferenceReloadTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const handleFullscreenChange = () => {
      const active = document.fullscreenElement === desktopStageRef.current;
      setFocusMode(active);
      if (active) {
        void lockKeyboardWhenAvailable();
        focusRemoteFrame();
      } else {
        unlockKeyboardWhenAvailable();
      }
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const shortcut = remoteInput.capture_release_shortcut;
      const shouldRelease =
        (shortcut === 'escape' && event.key === 'Escape') ||
        (shortcut === 'ctrl-alt' && event.ctrlKey && event.altKey) ||
        (shortcut === 'ctrl-shift' && event.ctrlKey && event.shiftKey);

      if (shouldRelease) {
        event.preventDefault();
        void releaseFocusMode();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [remoteInput.capture_release_shortcut]);

  return (
    <div className={mobileKeyboardActive ? 'page remotePage mobileKeyboardOpen' : 'page remotePage'}>
      <section className={gameboy ? 'desktopStage gameboy' : 'desktopStage'} ref={desktopStageRef}>
        <div className="desktopStageHeader">
          <div>
            <h1>Remote Desktop</h1>
            <p>
              {viewer === 'moonlight' ? (
                <>Moonlight stream of the server's screen (Sunshine)</>
              ) : (
                <>
                  {status?.protocol || 'RDP'} via Guacamole to <strong>{rdpTarget}</strong> (fallback)
                </>
              )}
            </p>
          </div>
          <div className="desktopStageActions">
            {viewer === 'moonlight' && hasTouchInput() ? (
              <button className="button primary" type="button" onClick={enterGameboyMode}>
                <Gamepad2 size={18} aria-hidden="true" />
                Gameboy mode
              </button>
            ) : null}
            <button className="button secondary" type="button" onClick={loadStatus} disabled={busy}>
              <RefreshCw size={16} aria-hidden="true" />
              Refresh
            </button>
            <button className="button secondary" type="button" onClick={toggleFocusMode}>
              {focusMode ? <Minimize2 size={16} aria-hidden="true" /> : <Maximize2 size={16} aria-hidden="true" />}
              {focusMode ? 'Exit Focus' : 'Focus'}
            </button>
            <div className="segmentedControl" role="group" aria-label="Remote desktop viewer">
              <button
                className={viewer === 'moonlight' ? 'segmentedButton active' : 'segmentedButton'}
                type="button"
                aria-pressed={viewer === 'moonlight'}
                onClick={() => chooseViewer('moonlight')}
              >
                Moonlight
              </button>
              <button
                className={viewer === 'guacamole' ? 'segmentedButton active' : 'segmentedButton'}
                type="button"
                aria-pressed={viewer === 'guacamole'}
                onClick={() => chooseViewer('guacamole')}
              >
                Guacamole
              </button>
            </div>
            <a className="button secondary" href={STREAM_URL} target="_blank" rel="noreferrer">
              <ExternalLink size={16} aria-hidden="true" />
              Low-latency stream (beta)
            </a>
            <a className="button primary remoteLaunch large" href={guacamoleUrl} target="_blank" rel="noreferrer">
              <ExternalLink size={18} aria-hidden="true" />
              Open Guacamole
            </a>
          </div>
        </div>

        {error ? <div className="notice error">{error}</div> : null}
        {keyboardNotice ? <div className="notice compact">{keyboardNotice}</div> : null}

        <div className="remoteFrameWrap" ref={remoteFrameWrapRef} onMouseEnter={focusRemoteFrame}>
          {touchInput ? (
            <div className="remoteFrameToolbar" aria-label="Phone remote controls">
              <button className="button secondary" type="button" onClick={openPhoneKeyboard}>
                <Keyboard size={16} aria-hidden="true" />
                Keyboard
              </button>
              <div className="segmentedControl" role="group" aria-label="Phone mouse mode">
                <button
                  className={touchMouseMode === 'touchpad' ? 'segmentedButton active' : 'segmentedButton'}
                  type="button"
                  aria-pressed={touchMouseMode === 'touchpad'}
                  onClick={() => chooseTouchMouseMode('touchpad')}
                >
                  Touchpad
                </button>
                <button
                  className={touchMouseMode === 'touchscreen' ? 'segmentedButton active' : 'segmentedButton'}
                  type="button"
                  aria-pressed={touchMouseMode === 'touchscreen'}
                  onClick={() => chooseTouchMouseMode('touchscreen')}
                >
                  Touchscreen
                </button>
              </div>
            </div>
          ) : null}
          {touchInput ? (
            <textarea
              ref={mobileKeyboardRef}
              className={mobileKeyboardActive ? 'remoteKeyboardSink active' : 'remoteKeyboardSink'}
              aria-label="Remote keyboard input"
              autoCapitalize="none"
              autoCorrect="off"
              rows={1}
              spellCheck={false}
              onFocus={() => {
                setMobileKeyboardActive(true);
                resetMobileKeyboardSink();
              }}
              onBlur={() => setMobileKeyboardActive(false)}
              onInput={handleMobileKeyboardInput}
            />
          ) : null}
          {viewer === 'moonlight' ? (
            <iframe
              key="moonlight"
              ref={remoteFrameRef}
              className="remoteFrame"
              src={STREAM_URL}
              title="Moonlight Remote Desktop"
              allow="fullscreen; autoplay; gamepad; keyboard-map; clipboard-read; clipboard-write"
            />
          ) : (
            <iframe
              key={`guacamole-${guacamoleFrameKey}`}
              ref={remoteFrameRef}
              className="remoteFrame"
              src={guacamoleFrameSrc}
              title="Guacamole Remote Desktop"
              allow="fullscreen; clipboard-read; clipboard-write"
            />
          )}
        </div>
        {gameboy ? <GameboyPad frameRef={remoteFrameRef} streamUrl={STREAM_URL} onExit={exitGameboyMode} /> : null}
      </section>

      <section className="panel">
        <div className="panelHeader">
          <h2>Input Preferences</h2>
        </div>
        <div className="preferenceGrid">
          <div className="preferenceTile">
            <Keyboard size={20} aria-hidden="true" />
            <span>Local keyboard</span>
            <strong>{optionLabel(localKeyboardLayoutOptions, remoteInput.local_keyboard_layout)}</strong>
          </div>
          <div className="preferenceTile">
            <Keyboard size={20} aria-hidden="true" />
            <span>Remote keyboard</span>
            <strong>{optionLabel(remoteKeyboardLayoutOptions, remoteInput.remote_keyboard_layout)}</strong>
          </div>
          <div className="preferenceTile">
            <MousePointer2 size={20} aria-hidden="true" />
            <span>Release capture</span>
            <strong>{optionLabel(captureReleaseOptions, remoteInput.capture_release_shortcut)}</strong>
          </div>
          {touchInput ? (
            <div className="preferenceTile">
              <MousePointer2 size={20} aria-hidden="true" />
              <span>Phone mouse</span>
              <strong>{touchMouseMode === 'touchpad' ? 'Touchpad' : 'Touchscreen'}</strong>
            </div>
          ) : null}
        </div>
      </section>

      <section className="panel">
        <div className="panelHeader">
          <h2>Remote Desktop Status</h2>
        </div>
        <div className="statusGrid">
          <div className="statusTile">
            <span>Sunshine</span>
            <StatusBadge status={status?.sunshine_reachable ? 'online' : 'offline'} />
            <small>{status?.sunshine_reachable ? 'streaming server on the host' : status?.sunshine_detail || 'not answering'}</small>
          </div>
          <div className="statusTile">
            <span>Moonlight-Web</span>
            <StatusBadge status={containerTone(status?.stream_container || 'unknown')} />
            <small>browser stream client</small>
          </div>
          <div className="statusTile">
            <span>Guacamole</span>
            <StatusBadge status={containerTone(status?.guacamole_container || 'unknown')} />
            <small>web gateway</small>
          </div>
          <div className="statusTile">
            <span>guacd</span>
            <StatusBadge status={containerTone(status?.guacd_container || 'unknown')} />
            <small>protocol daemon</small>
          </div>
          <div className="statusTile">
            <span>Database</span>
            <StatusBadge status={containerTone(status?.database_container || 'unknown')} />
            <small>PostgreSQL</small>
          </div>
          <div className="statusTile">
            <span>RDP Target</span>
            <StatusBadge status={status?.rdp_reachable ? 'online' : 'offline'} />
            <small>{status?.rdp_detail || rdpTarget}</small>
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panelHeader">
          <h2>Setup Checklist</h2>
        </div>
        <div className="checklist">
          {[
            'Sunshine installed and running on the host (make install-sunshine)',
            'Moonlight-Web paired with Sunshine (the first time it shows a PIN to enter in Sunshine)',
            'make up starts Moonlight-Web and the Guacamole fallback',
            'Guacamole RDP connection configured, for the fallback',
            'Access is through LAN, Tailscale, WireGuard, or another VPN'
          ].map((item) => (
            <div key={item}>
              <CheckSquare size={18} aria-hidden="true" />
              <span>{item}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="panel">
        <div className="panelHeader">
          <h2>Connection Method</h2>
        </div>
        <div className="methodSummary">
          <Monitor size={24} aria-hidden="true" />
          <div>
            {viewer === 'moonlight' ? (
              <>
                <strong>Sunshine stream of the physical screen, played by Moonlight-Web</strong>
                <span>Video goes over WebRTC (UDP 40000-40010) on the LAN or Tailscale. If it does not connect, switch to Guacamole above.</span>
              </>
            ) : (
              <>
                <strong>{status?.connection_hint || 'RDP to host.docker.internal:3389'}</strong>
                <span>GNOME Remote Desktop shares the logged-in screen over RDP; Guacamole shows it in the browser.</span>
              </>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

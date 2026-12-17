import { Check, LogOut, Pencil, Plus, Trash2, X } from 'lucide-react';
import { type PointerEvent, type RefObject, useEffect, useMemo, useRef, useState } from 'react';

import { ApiError, api, type GamepadButton, type GamepadProfile } from '../api/client';
import { HeldKeys, type StreamInput, Touchpad, keyGroups, keyLabel } from '../gamepad';

type GameboyPadProps = {
  frameRef: RefObject<HTMLIFrameElement | null>;
  streamUrl: string;
  onExit: () => void;
};

// Moonlight-Web's page; it keeps its viewer in window.app while streaming.
type MoonlightWindow = Window & {
  app?: {
    autoEnterFullscreenOnStart: boolean;
    fullscreenOnNextInteractionArmed: boolean;
    getStream(): { getInput(): StreamInput } | null;
    onUserInteraction(): void;
  };
  scpOpen?: Window['open'];
};

const PROFILE_KEY = 'scp.gamepad.profile';
const SIZES: Record<GamepadButton['size'], { px: number; label: string }> = {
  s: { px: 48, label: 'Small' },
  m: { px: 60, label: 'Medium' },
  l: { px: 80, label: 'Large' }
};

function readProfileId() {
  try {
    return window.localStorage.getItem(PROFILE_KEY) || '';
  } catch {
    return '';
  }
}

// Null while the frame shows a browser error page, which is cross-origin.
function moonlightWindow(frame: HTMLIFrameElement | null): MoonlightWindow | null {
  try {
    return frame?.contentWindow?.location.pathname ? frame.contentWindow : null;
  } catch {
    return null;
  }
}

const clampPercent = (value: number) => Math.round(Math.min(100, Math.max(0, value)) * 10) / 10;

// The first place, row by row from the middle, that is not on another button.
function freeSpot(buttons: GamepadButton[]) {
  for (const y of [40, 25, 60, 10, 75, 90]) {
    for (const x of [50, 30, 70, 10, 90]) {
      if (buttons.every((button) => Math.abs(button.x - x) >= 15 || Math.abs(button.y - y) >= 13)) return { x, y };
    }
  }
  return { x: 50, y: 50 };
}

// crypto.randomUUID needs HTTPS, which this dashboard does not have.
const newId = () => `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

type PadButtonProps = {
  button: GamepadButton;
  editing: boolean;
  selected: boolean;
  onPress: (finger: number) => void;
  onRelease: (finger: number) => void;
  onSelect: () => void;
  onMove: (x: number, y: number) => void;
};

function PadButton({ button, editing, selected, onPress, onRelease, onSelect, onMove }: PadButtonProps) {
  const [pressed, setPressed] = useState(false);
  const dragRef = useRef<{ clientX: number; clientY: number; x: number; y: number } | null>(null);
  const { px } = SIZES[button.size];
  // Full size on a normal phone, smaller when the pad itself is small.
  const size = `min(${px}px, ${px * 0.24}cqh, ${px * 0.27}cqw)`;
  const inside = (percent: number) => `clamp(${size} / 2, ${percent}%, 100% - ${size} / 2)`;

  function handleDown(event: PointerEvent<HTMLButtonElement>) {
    event.stopPropagation();
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    if (editing) {
      dragRef.current = { clientX: event.clientX, clientY: event.clientY, x: button.x, y: button.y };
      onSelect();
    } else {
      setPressed(true);
      onPress(event.pointerId);
    }
  }

  function handleMove(event: PointerEvent<HTMLButtonElement>) {
    event.stopPropagation();
    const drag = dragRef.current;
    const pad = event.currentTarget.parentElement?.getBoundingClientRect();
    if (!drag || !pad) return;
    onMove(
      clampPercent(drag.x + ((event.clientX - drag.clientX) / pad.width) * 100),
      clampPercent(drag.y + ((event.clientY - drag.clientY) / pad.height) * 100)
    );
  }

  // Fires after a lift and after a cancelled touch, wherever the finger is by then.
  function handleEnd(event: PointerEvent<HTMLButtonElement>) {
    event.stopPropagation();
    dragRef.current = null;
    setPressed(false);
    onRelease(event.pointerId);
  }

  return (
    <button
      type="button"
      className={`padButton${pressed ? ' pressed' : ''}${selected ? ' selected' : ''}`}
      style={{
        width: size,
        height: size,
        left: inside(button.x),
        top: inside(button.y)
      }}
      onPointerDown={handleDown}
      onPointerMove={handleMove}
      onPointerUp={(event) => event.stopPropagation()}
      onPointerCancel={(event) => event.stopPropagation()}
      onLostPointerCapture={handleEnd}
    >
      {keyLabel(button.code)}
    </button>
  );
}

/** The lower part of the phone screen in Gameboy mode: a touchpad with buttons on it. */
export function GameboyPad({ frameRef, streamUrl, onExit }: GameboyPadProps) {
  const [profiles, setProfiles] = useState<GamepadProfile[]>([]);
  const [activeId, setActiveId] = useState(readProfileId);
  // A copy while editing, so Cancel can drop it.
  const [draft, setDraft] = useState<GamepadProfile[] | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const editing = draft !== null;
  const list = draft ?? profiles;
  const profile = list.find((item) => item.id === activeId) ?? list[0];
  const selectedButton = selected === null ? undefined : profile?.buttons[selected];

  const { keys, pad } = useMemo(() => {
    const getInput = () => {
      const input = moonlightWindow(frameRef.current)?.app?.getStream()?.getInput();
      return input?.connected ? input : null;
    };
    const heldKeys = new HeldKeys(getInput);
    return { keys: heldKeys, pad: new Touchpad(getInput, heldKeys) };
  }, [frameRef]);
  pad.sensitivity = profile?.sensitivity ?? 2.5;

  async function loadProfiles() {
    setError(null);
    try {
      setProfiles((await api.gamepad()).profiles);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load your button profiles');
    }
  }

  useEffect(() => {
    void loadProfiles();
  }, []);

  // Keep the stream in the frame, and notice when one is open there.
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return undefined;

    const sync = () => {
      const win = moonlightWindow(frame);
      if (!win) {
        setStreaming(false);
        return;
      }
      const onStreamPage = win.location.pathname.endsWith('/stream.html');
      setStreaming(onStreamPage);
      if (win.app) {
        // Its own fullscreen would hide the pad.
        win.app.autoEnterFullscreenOnStart = false;
        win.app.fullscreenOnNextInteractionArmed = false;
      }
      if (win.scpOpen) return;
      win.scpOpen = win.open;
      // Moonlight-Web opens streams in a new tab, away from the pad.
      win.open = (url) => {
        setStreaming(true);
        win.location.href = String(url);
        return null;
      };
      // Its Exit button closes that tab; here it goes back to the list.
      if (onStreamPage) win.close = () => win.location.assign(streamUrl);
    };

    sync();
    frame.addEventListener('load', sync);
    const timer = window.setInterval(sync, 500);
    return () => {
      window.clearInterval(timer);
      frame.removeEventListener('load', sync);
      const win = moonlightWindow(frame);
      if (win?.scpOpen) {
        win.open = win.scpOpen;
        win.scpOpen = undefined;
      }
    };
  }, [frameRef, streamUrl]);

  // Nothing may stay pressed on the server when the pad is no longer in use.
  useEffect(() => {
    const release = () => {
      keys.releaseAll();
      pad.cancel();
    };
    document.addEventListener('visibilitychange', release);
    window.addEventListener('pagehide', release);
    return () => {
      document.removeEventListener('visibilitychange', release);
      window.removeEventListener('pagehide', release);
      release();
    };
  }, [keys, pad, profile?.id, editing]);

  function chooseProfile(id: string) {
    setActiveId(id);
    setSelected(null);
    try {
      window.localStorage.setItem(PROFILE_KEY, id);
    } catch {
      // Only a convenience; the first profile is used next time.
    }
  }

  function changeProfile(change: Partial<GamepadProfile>) {
    setDraft((current) => current && current.map((item) => (item.id === profile.id ? { ...item, ...change } : item)));
  }

  function changeButton(index: number, change: Partial<GamepadButton>) {
    changeProfile({ buttons: profile.buttons.map((item, i) => (i === index ? { ...item, ...change } : item)) });
  }

  function addButton(code: string) {
    changeProfile({ buttons: [...profile.buttons, { code, ...freeSpot(profile.buttons), size: 'm' }] });
    setSelected(profile.buttons.length);
  }

  function addProfile() {
    const id = newId();
    setDraft([...list, { id, name: `Profile ${list.length + 1}`, sensitivity: 2.5, buttons: [] }]);
    chooseProfile(id);
  }

  function deleteProfile() {
    const rest = list.filter((item) => item.id !== profile.id);
    setDraft(rest);
    chooseProfile(rest[0].id);
  }

  function stopEditing() {
    setDraft(null);
    setSelected(null);
    setError(null);
  }

  async function saveDraft() {
    if (!draft) return;
    setSaving(true);
    setError(null);
    try {
      setProfiles((await api.saveGamepad(draft)).profiles);
      stopEditing();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to save your profiles');
    } finally {
      setSaving(false);
    }
  }

  function padDown(event: PointerEvent<HTMLDivElement>) {
    event.preventDefault();
    if (editing) {
      setSelected(null);
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    // Lets Moonlight start the sound, which browsers block until a touch.
    moonlightWindow(frameRef.current)?.app?.onUserInteraction();
    pad.down(event.pointerId, event.clientX, event.clientY, event.timeStamp);
  }

  const nameMissing = draft?.some((item) => !item.name.trim()) ?? false;

  return (
    <>
      {editing ? (
        <div className="padEditor">
          <div className="padEditorRow">
            <input
              aria-label="Profile name"
              maxLength={40}
              value={profile.name}
              onChange={(event) => changeProfile({ name: event.target.value })}
            />
            <button className="button secondary" type="button" onClick={addProfile} disabled={list.length >= 30}>
              <Plus size={16} aria-hidden="true" />
              New
            </button>
            <button
              className="iconButton"
              type="button"
              aria-label="Delete this profile"
              onClick={deleteProfile}
              disabled={list.length < 2}
            >
              <Trash2 size={16} aria-hidden="true" />
            </button>
          </div>
          <select
            aria-label="Add a button"
            value=""
            disabled={profile.buttons.length >= 60}
            onChange={(event) => addButton(event.target.value)}
          >
            <option value="" disabled>
              + Add a button…
            </option>
            {keyGroups.map((group) => (
              <optgroup key={group.name} label={group.name}>
                {group.keys.map(([code, label]) => (
                  <option key={code} value={code}>
                    {label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          {selected !== null && selectedButton ? (
            <div className="padEditorRow">
              <div className="segmentedControl" role="group" aria-label="Button size">
                {(Object.keys(SIZES) as Array<GamepadButton['size']>).map((size) => (
                  <button
                    key={size}
                    className={selectedButton.size === size ? 'segmentedButton active' : 'segmentedButton'}
                    type="button"
                    aria-pressed={selectedButton.size === size}
                    onClick={() => changeButton(selected, { size })}
                  >
                    {SIZES[size].label}
                  </button>
                ))}
              </div>
              <button
                className="button danger"
                type="button"
                aria-label={`Remove ${keyLabel(selectedButton.code)}`}
                onClick={() => {
                  changeProfile({ buttons: profile.buttons.filter((_, i) => i !== selected) });
                  setSelected(null);
                }}
              >
                Remove
              </button>
            </div>
          ) : (
            <small>Drag a button to move it. Tap it to change its size or remove it.</small>
          )}
          <label className="padSpeed">
            Cursor speed
            <input
              type="range"
              min="0.5"
              max="8"
              step="0.5"
              value={profile.sensitivity}
              onChange={(event) => changeProfile({ sensitivity: Number(event.target.value) })}
            />
          </label>
        </div>
      ) : null}

      <div className="padBar">
        {profile ? (
          <select aria-label="Profile" value={profile.id} onChange={(event) => chooseProfile(event.target.value)}>
            {list.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        ) : (
          <button className="button secondary" type="button" onClick={loadProfiles}>
            Load profiles
          </button>
        )}
        {editing ? (
          <>
            <button className="button secondary" type="button" onClick={stopEditing} disabled={saving}>
              <X size={16} aria-hidden="true" />
              Cancel
            </button>
            <button className="button primary" type="button" onClick={saveDraft} disabled={saving || nameMissing}>
              <Check size={16} aria-hidden="true" />
              Save
            </button>
          </>
        ) : (
          <>
            <button className="button secondary" type="button" onClick={() => setDraft(profiles)} disabled={!profile}>
              <Pencil size={16} aria-hidden="true" />
              Edit
            </button>
            <button className="button secondary" type="button" onClick={onExit}>
              <LogOut size={16} aria-hidden="true" />
              Exit
            </button>
          </>
        )}
        {error ? <small className="padNote">{error}</small> : null}
        {!error && !streaming && !editing ? (
          <small className="padNote">Open your desktop above. The pad appears when the stream starts.</small>
        ) : null}
      </div>

      {streaming || editing ? (
        <div
          className={editing ? 'gamePad editing' : 'gamePad'}
          onPointerDown={padDown}
          onPointerMove={(event) => pad.move(event.pointerId, event.clientX, event.clientY, event.timeStamp)}
          onPointerUp={(event) => pad.up(event.pointerId, event.timeStamp)}
          onPointerCancel={() => pad.cancel()}
          onContextMenu={(event) => event.preventDefault()}
        >
          {profile?.buttons.map((button, index) => (
            <PadButton
              key={`${profile.id}-${index}`}
              button={button}
              editing={editing}
              selected={editing && selected === index}
              onPress={(finger) => keys.press(finger, button.code)}
              onRelease={(finger) => keys.release(finger)}
              onSelect={() => setSelected(index)}
              onMove={(x, y) => changeButton(index, { x, y })}
            />
          ))}
        </div>
      ) : null}
    </>
  );
}

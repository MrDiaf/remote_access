import { Check, LogOut, Menu, Move, MoveDiagonal2, Pencil, Plus, Trash2, X } from 'lucide-react';
import { type CSSProperties, type PointerEvent, type RefObject, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import {
  ApiError,
  api,
  type GamepadControl,
  type GamepadItem,
  type GamepadJoystick,
  type GamepadProfile,
  type GamepadTouchArea
} from '../api/client';
import {
  type Area,
  HeldKeys,
  type StreamInput,
  Touchpad,
  areaOf,
  freeSpot,
  holdStick,
  inArea,
  keyGroups,
  keyLabel,
  placeOf,
  stickDirections,
  stickSpot,
  touchAreaSpot
} from '../gamepad';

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
// Pixels across, for a button and for a joystick.
const SIZES: Record<GamepadControl['size'], { px: number; stick: number; label: string }> = {
  s: { px: 48, stick: 110, label: 'Small' },
  m: { px: 60, stick: 140, label: 'Medium' },
  l: { px: 80, stick: 170, label: 'Large' }
};

// The "Add" list's values for a joystick and a touch area. Key codes start with a capital letter.
const ADD_JOYSTICK = 'joystick';
const ADD_TOUCH = 'touch';
// A touch area is not made smaller than this, in percent of the pad.
const MIN_AREA = 10;

const isArea = (item: GamepadItem): item is GamepadTouchArea => item.kind === 'touch';
// A joystick's keys, clockwise from the top. New directions get the first one it does not use yet.
const STICK_KEYS = ['KeyW', 'KeyD', 'KeyS', 'KeyA', 'KeyQ', 'KeyE', 'KeyZ', 'KeyC'];
const STICK_COUNTS = [2, 3, 4, 5, 6, 7, 8];

function withCount(codes: string[], count: number) {
  const next = codes.slice(0, count);
  for (const code of STICK_KEYS) if (next.length < count && !next.includes(code)) next.push(code);
  return next;
}

// Degrees clockwise from the top that a joystick's direction points to.
const stickAngle = (stick: GamepadJoystick, index: number) => stick.rotation + (index * 360) / stick.codes.length;

const keyOptions = keyGroups.map((group) => (
  <optgroup key={group.name} label={group.name}>
    {group.keys.map(([code, label]) => (
      <option key={code} value={code}>
        {label}
      </option>
    ))}
  </optgroup>
));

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
const within = (value: number, low: number, high: number) => clampPercent(Math.min(high, Math.max(low, value)));

const SIDEWAYS = '(orientation: landscape)';

function useSideways() {
  return useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia(SIDEWAYS);
      query.addEventListener('change', onChange);
      return () => query.removeEventListener('change', onChange);
    },
    () => window.matchMedia(SIDEWAYS).matches
  );
}

// Without this, Chrome reads a quick flick as a fling and swallows the next tap,
// for example on Save. React's own touch listeners are passive.
function claimTouches(element: HTMLElement | null) {
  const claim = (event: TouchEvent) => event.preventDefault();
  element?.addEventListener('touchstart', claim, { passive: false });
  return () => element?.removeEventListener('touchstart', claim);
}

// crypto.randomUUID needs HTTPS, which this dashboard does not have.
const newId = () => `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

type PadControlProps = {
  control: GamepadControl;
  place: { x: number; y: number };
  editing: boolean;
  selected: boolean;
  // Under a touch area, so it cannot be pressed while playing.
  covered: boolean;
  keys: HeldKeys;
  onSelect: () => void;
  onMove: (x: number, y: number) => void;
};

/** A button, held for as long as a finger is on it, or a joystick. While editing, either is dragged. */
function PadControl({ control, place, editing, selected, covered, keys, onSelect, onMove }: PadControlProps) {
  const [pressed, setPressed] = useState(false);
  // A joystick's knob, in radii from the middle, and the directions it holds.
  const [stick, setStick] = useState<{ x: number; y: number; directions: number[] } | null>(null);
  // A joystick follows one finger; others on it are ignored.
  const fingerRef = useRef<number | null>(null);
  const dragRef = useRef<{ clientX: number; clientY: number; x: number; y: number } | null>(null);
  const isStick = control.kind === 'joystick';
  const px = isStick ? SIZES[control.size].stick : SIZES[control.size].px;
  // Full size on a normal phone, smaller when the pad itself is small.
  const size = `min(${px}px, ${px * 0.225}cqh, ${px * 0.27}cqw)`;
  const inside = (percent: number) => `clamp(${size} / 2, ${percent}%, 100% - ${size} / 2)`;

  function steer(event: PointerEvent<HTMLButtonElement>) {
    if (control.kind !== 'joystick') return;
    const rect = event.currentTarget.getBoundingClientRect();
    const radius = rect.width / 2;
    const x = (event.clientX - rect.left - radius) / radius;
    const y = (event.clientY - rect.top - radius) / radius;
    const directions = stickDirections(control.codes.length, control.rotation, x, y);
    holdStick(keys, event.pointerId, control.codes, directions);
    // The knob stops at the rim; the finger may go further.
    const reach = Math.max(1, Math.hypot(x, y));
    setStick({ x: x / reach, y: y / reach, directions });
  }

  function handleDown(event: PointerEvent<HTMLButtonElement>) {
    event.stopPropagation();
    event.preventDefault();
    if (isStick && !editing && fingerRef.current !== null) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    if (editing) {
      dragRef.current = { clientX: event.clientX, clientY: event.clientY, x: place.x, y: place.y };
      onSelect();
    } else if (control.kind === 'joystick') {
      fingerRef.current = event.pointerId;
      steer(event);
    } else {
      setPressed(true);
      keys.press(event.pointerId, control.code);
    }
  }

  function handleMove(event: PointerEvent<HTMLButtonElement>) {
    event.stopPropagation();
    if (!editing && event.pointerId === fingerRef.current) {
      steer(event);
      return;
    }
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
    if (control.kind === 'joystick') {
      if (event.pointerId !== fingerRef.current) return;
      fingerRef.current = null;
      holdStick(keys, event.pointerId, control.codes, []);
      setStick(null);
    } else {
      setPressed(false);
      keys.release(event.pointerId);
    }
  }

  return (
    <button
      type="button"
      className={`padButton${isStick ? ' padStick' : ''}${pressed ? ' pressed' : ''}${selected ? ' selected' : ''}${
        covered ? ' covered' : ''
      }`}
      aria-label={control.kind === 'joystick' ? `Joystick: ${control.codes.map(keyLabel).join(', ')}` : undefined}
      style={{
        width: size,
        height: size,
        left: inside(place.x),
        top: inside(place.y)
      }}
      onPointerDown={handleDown}
      onPointerMove={handleMove}
      onPointerUp={(event) => event.stopPropagation()}
      onPointerCancel={(event) => event.stopPropagation()}
      onLostPointerCapture={handleEnd}
    >
      {control.kind === 'joystick' ? (
        <>
          <span
            className={stick?.directions.length ? 'padStickKnob held' : 'padStickKnob'}
            style={{ '--stick-x': stick?.x ?? 0, '--stick-y': stick?.y ?? 0 } as CSSProperties}
          />
          {control.codes.map((code, index) => {
            const angle = (stickAngle(control, index) * Math.PI) / 180;
            return (
              <span
                key={index}
                className={stick?.directions.includes(index) ? 'padStickKey held' : 'padStickKey'}
                style={{ left: `${50 + Math.sin(angle) * 34}%`, top: `${50 - Math.cos(angle) * 34}%` }}
              >
                {keyLabel(code)}
              </span>
            );
          })}
        </>
      ) : (
        keyLabel(control.code)
      )}
    </button>
  );
}

type TouchAreaProps = {
  area: Area;
  editing: boolean;
  selected: boolean;
  onSelect: () => void;
  onChange: (area: Area) => void;
};

/**
 * A rectangle that only moves the cursor. While playing it has no handlers of
 * its own: touches on it go to the pad, and it lies over the buttons, so none
 * is pressed by a touch that starts here. While editing it is dragged, and
 * resized by its corner.
 */
function TouchArea({ area, editing, selected, onSelect, onChange }: TouchAreaProps) {
  const dragRef = useRef<{ clientX: number; clientY: number; from: Area; resize: boolean } | null>(null);
  // Its edges, kept inside the pad.
  const left = Math.min(100 - area.w, Math.max(0, area.x - area.w / 2));
  const top = Math.min(100 - area.h, Math.max(0, area.y - area.h / 2));

  function handleDown(event: PointerEvent<HTMLDivElement>) {
    if (!editing) return;
    event.stopPropagation();
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      clientX: event.clientX,
      clientY: event.clientY,
      from: { x: left + area.w / 2, y: top + area.h / 2, w: area.w, h: area.h },
      resize: event.target instanceof Element && event.target.closest('.padAreaGrip') !== null
    };
    onSelect();
  }

  function handleMove(event: PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    const pad = event.currentTarget.parentElement?.getBoundingClientRect();
    if (!drag || !pad) return;
    event.stopPropagation();
    const dx = ((event.clientX - drag.clientX) / pad.width) * 100;
    const dy = ((event.clientY - drag.clientY) / pad.height) * 100;
    const { from } = drag;
    const fromLeft = from.x - from.w / 2;
    const fromTop = from.y - from.h / 2;
    if (drag.resize) {
      // The top left corner stays put.
      const w = within(from.w + dx, MIN_AREA, 100 - fromLeft);
      const h = within(from.h + dy, MIN_AREA, 100 - fromTop);
      onChange({ x: clampPercent(fromLeft + w / 2), y: clampPercent(fromTop + h / 2), w, h });
    } else {
      onChange({
        x: within(from.x + dx, from.w / 2, 100 - from.w / 2),
        y: within(from.y + dy, from.h / 2, 100 - from.h / 2),
        w: from.w,
        h: from.h
      });
    }
  }

  return (
    <div
      className={`padArea${selected ? ' selected' : ''}`}
      style={{ left: `${left}%`, top: `${top}%`, width: `${area.w}%`, height: `${area.h}%` }}
      onPointerDown={handleDown}
      onPointerMove={handleMove}
      onLostPointerCapture={() => {
        dragRef.current = null;
      }}
    >
      {editing ? (
        <>
          <span className="padAreaLabel">Touch area</span>
          <span className="padAreaGrip" aria-label="Drag to resize the touch area" role="img">
            <MoveDiagonal2 size={16} aria-hidden="true" />
          </span>
        </>
      ) : null}
    </div>
  );
}

type Place = { x: number; y: number };

// The 4px .padControls keeps on each side.
const PANEL_MARGINS = 8;

/** Drags the panel it is in. The place is in percent of the free space around the panel. */
function PanelGrip({ place, onMove }: { place: Place; onMove: (place: Place) => void }) {
  const dragRef = useRef<{ clientX: number; clientY: number; place: Place } | null>(null);

  function handleDown(event: PointerEvent<HTMLButtonElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { clientX: event.clientX, clientY: event.clientY, place };
  }

  function handleMove(event: PointerEvent<HTMLButtonElement>) {
    const drag = dragRef.current;
    const panel = event.currentTarget.closest<HTMLElement>('.padControls');
    const stage = panel?.parentElement;
    if (!drag || !panel || !stage) return;
    const along = (from: number, moved: number, free: number) =>
      free > 0 ? clampPercent(from + (moved / free) * 100) : from;
    onMove({
      x: along(drag.place.x, event.clientX - drag.clientX, stage.clientWidth - panel.offsetWidth - PANEL_MARGINS),
      y: along(drag.place.y, event.clientY - drag.clientY, stage.clientHeight - panel.offsetHeight - PANEL_MARGINS)
    });
  }

  return (
    <button
      ref={claimTouches}
      className="button secondary padGrip"
      type="button"
      aria-label="Drag to move this panel"
      onPointerDown={handleDown}
      onPointerMove={handleMove}
      onLostPointerCapture={() => {
        dragRef.current = null;
      }}
    >
      <Move size={16} aria-hidden="true" />
      Move
    </button>
  );
}

/**
 * Gameboy mode: a touchpad with buttons on it. Sideways it lies over the whole
 * stream; upright it fills the screen below the stream.
 */
export function GameboyPad({ frameRef, streamUrl, onExit }: GameboyPadProps) {
  const [profiles, setProfiles] = useState<GamepadProfile[]>([]);
  const [activeId, setActiveId] = useState(readProfileId);
  // A copy while editing, so Cancel can drop it.
  const [draft, setDraft] = useState<GamepadProfile[] | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [streaming, setStreaming] = useState(false);
  // Sideways only: the controls are folded into a menu button.
  const [menuOpen, setMenuOpen] = useState(false);
  // Sideways the controls lie over the pad, so they can be dragged off a button.
  const [panelPlace, setPanelPlace] = useState<Place>({ x: 50, y: 0 });
  const sideways = useSideways();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const editing = draft !== null;
  const list = draft ?? profiles;
  const profile = list.find((item) => item.id === activeId) ?? list[0];
  const showPad = streaming || editing;
  const folded = sideways && showPad && !editing && !menuOpen;
  // With the menu open, touches go to Moonlight, so its own side menu works.
  const paused = sideways && menuOpen && !editing;
  const selectedControl = selected === null ? undefined : profile?.buttons[selected];
  // The touch areas as they lie now; buttons under one cannot be pressed while playing.
  const areas = (profile?.buttons ?? []).filter(isArea).map((item) => areaOf(item, sideways));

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

  // Moonlight's menu arrow cannot be touched through the pad, so it only shows with our menu.
  const hideArrow = sideways && showPad && !paused;
  useEffect(() => {
    const apply = () => {
      const arrow = moonlightWindow(frameRef.current)?.document.getElementById('sidebar-root');
      if (arrow) arrow.style.display = hideArrow ? 'none' : '';
    };
    apply();
    const timer = window.setInterval(apply, 500);
    return () => {
      window.clearInterval(timer);
      const arrow = moonlightWindow(frameRef.current)?.document.getElementById('sidebar-root');
      if (arrow) arrow.style.display = '';
    };
  }, [frameRef, hideArrow]);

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
  }, [keys, pad, profile?.id, editing, paused, sideways]);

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

  function changeControl(index: number, change: Partial<GamepadJoystick> | Partial<GamepadTouchArea>) {
    changeProfile({
      buttons: profile.buttons.map((item, i) => (i === index ? ({ ...item, ...change } as GamepadItem) : item))
    });
  }

  function addControl(value: string) {
    const stick = value === ADD_JOYSTICK;
    const spot = (wide: boolean) => {
      const controls = profile.buttons.filter((item): item is GamepadControl => !isArea(item));
      const taken = controls.filter((item) => !stick || item.kind === 'joystick').map((item) => placeOf(item, wide));
      const covered = profile.buttons.filter(isArea).map((item) => areaOf(item, wide));
      return stick ? stickSpot(taken, wide) : freeSpot(taken, wide, covered);
    };
    const place = () => ({ ...spot(false), wide: spot(true), size: 'm' as const });
    let item: GamepadItem;
    if (value === ADD_TOUCH) item = { kind: 'touch', ...touchAreaSpot(false), wide: touchAreaSpot(true) };
    else if (stick) item = { kind: 'joystick', codes: withCount([], 4), rotation: 0, ...place() };
    else item = { code: value, ...place() };
    changeProfile({ buttons: [...profile.buttons, item] });
    setSelected(profile.buttons.length);
  }

  function addProfile() {
    const id = newId();
    setDraft([...list, { id, name: `Profile ${list.length + 1}`, sensitivity: 2.5, opacity: 40, buttons: [] }]);
    chooseProfile(id);
  }

  function deleteProfile() {
    const rest = list.filter((item) => item.id !== profile.id);
    setDraft(rest);
    chooseProfile(rest[0].id);
  }

  function stopEditing() {
    setMenuOpen(false);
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
      {folded ? (
        <button className="iconButton padMenu" type="button" aria-label="Open the menu" onClick={() => setMenuOpen(true)}>
          <Menu size={18} aria-hidden="true" />
        </button>
      ) : null}

      {folded ? null : (
        <div
          className="padControls"
          style={{ '--panel-x': panelPlace.x, '--panel-y': panelPlace.y } as CSSProperties}
        >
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
                onChange={(event) => addControl(event.target.value)}
              >
                <option value="" disabled>
                  + Add a button…
                </option>
                <optgroup label="Joystick and touch area">
                  <option value={ADD_JOYSTICK}>Joystick (W A S D)</option>
                  <option value={ADD_TOUCH}>Touch area (only moves the cursor)</option>
                </optgroup>
                {keyOptions}
              </select>
              {selected !== null && selectedControl ? (
                <div className="padEditorRow">
                  {isArea(selectedControl) ? (
                    <small>Drag its corner to resize it. A touch that starts in it only moves the cursor.</small>
                  ) : (
                    <div className="segmentedControl" role="group" aria-label="Size">
                      {(Object.keys(SIZES) as Array<GamepadControl['size']>).map((size) => (
                        <button
                          key={size}
                          className={selectedControl.size === size ? 'segmentedButton active' : 'segmentedButton'}
                          type="button"
                          aria-pressed={selectedControl.size === size}
                          onClick={() => changeControl(selected, { size })}
                        >
                          {SIZES[size].label}
                        </button>
                      ))}
                    </div>
                  )}
                  <button
                    className="button danger"
                    type="button"
                    aria-label={`Remove ${
                      selectedControl.kind === 'joystick'
                        ? 'the joystick'
                        : isArea(selectedControl)
                          ? 'the touch area'
                          : keyLabel(selectedControl.code)
                    }`}
                    onClick={() => {
                      changeProfile({ buttons: profile.buttons.filter((_, i) => i !== selected) });
                      setSelected(null);
                    }}
                  >
                    Remove
                  </button>
                </div>
              ) : (
                <small>Drag a button, joystick, or touch area to move it. Tap it to change or remove it.</small>
              )}
              {selected !== null && selectedControl?.kind === 'joystick' ? (
                <>
                  <div className="padEditorRow">
                    <label className="padSlider">
                      Keys
                      <select
                        aria-label="Number of keys on the joystick"
                        value={selectedControl.codes.length}
                        onChange={(event) =>
                          changeControl(selected, { codes: withCount(selectedControl.codes, Number(event.target.value)) })
                        }
                      >
                        {STICK_COUNTS.map((count) => (
                          <option key={count} value={count}>
                            {count}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="padSlider">
                      <span className="padTurn">Turn {selectedControl.rotation}°</span>
                      <input
                        aria-label="Turn the joystick's keys"
                        type="range"
                        min="0"
                        max="355"
                        step="5"
                        value={selectedControl.rotation}
                        onChange={(event) => changeControl(selected, { rotation: Number(event.target.value) })}
                      />
                    </label>
                  </div>
                  <div className="padStickKeys">
                    {selectedControl.codes.map((code, index) => (
                      <label key={index}>
                        <span
                          className="padStickArrow"
                          style={{ transform: `rotate(${stickAngle(selectedControl, index)}deg)` }}
                          aria-hidden="true"
                        >
                          ↑
                        </span>
                        <select
                          aria-label={`Joystick key ${index + 1}, clockwise from the top`}
                          value={code}
                          onChange={(event) =>
                            changeControl(selected, {
                              codes: selectedControl.codes.map((item, i) => (i === index ? event.target.value : item))
                            })
                          }
                        >
                          {keyOptions}
                        </select>
                      </label>
                    ))}
                  </div>
                </>
              ) : null}
              <div className="padEditorRow">
                <label className="padSlider">
                  Speed
                  <input
                    aria-label="Cursor speed"
                    type="range"
                    min="0.5"
                    max="8"
                    step="0.5"
                    value={profile.sensitivity}
                    onChange={(event) => changeProfile({ sensitivity: Number(event.target.value) })}
                  />
                </label>
                <label className="padSlider">
                  Opacity
                  <input
                    aria-label="Button opacity"
                    type="range"
                    min="10"
                    max="100"
                    step="5"
                    value={profile.opacity}
                    onChange={(event) => changeProfile({ opacity: Number(event.target.value) })}
                  />
                </label>
              </div>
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
            {sideways && showPad ? <PanelGrip place={panelPlace} onMove={setPanelPlace} /> : null}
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
                {paused && showPad ? (
                  <button className="iconButton" type="button" aria-label="Close the menu" onClick={() => setMenuOpen(false)}>
                    <X size={18} aria-hidden="true" />
                  </button>
                ) : null}
              </>
            )}
            {error ? <small className="padNote">{error}</small> : null}
            {!error && !streaming && !editing ? (
              <small className="padNote">Open your desktop above. The pad appears when the stream starts.</small>
            ) : null}
            {!error && streaming && !editing && !sideways ? (
              <small className="padNote">Turn the phone sideways to see the stream on the whole screen.</small>
            ) : null}
          </div>
        </div>
      )}

      {showPad ? (
        <div
          ref={claimTouches}
          className={`gamePad${paused ? ' paused' : ''}${editing ? ' editing' : ''}`}
          style={{ '--pad-opacity': `${profile?.opacity ?? 40}%` } as CSSProperties}
          onPointerDown={padDown}
          onPointerMove={(event) => pad.move(event.pointerId, event.clientX, event.clientY, event.timeStamp)}
          onPointerUp={(event) => pad.up(event.pointerId, event.timeStamp)}
          onPointerCancel={() => pad.cancel()}
          onContextMenu={(event) => event.preventDefault()}
        >
          {/* Touch areas come first, so while editing the buttons are on top of them. */}
          {profile?.buttons.map((item, index) =>
            isArea(item) ? (
              <TouchArea
                key={`${profile.id}-${index}`}
                area={areaOf(item, sideways)}
                editing={editing}
                selected={editing && selected === index}
                onSelect={() => setSelected(index)}
                onChange={(area) => changeControl(index, sideways ? { wide: area } : area)}
              />
            ) : null
          )}
          {profile?.buttons.map((item, index) => {
            if (isArea(item)) return null;
            const place = placeOf(item, sideways);
            return (
              <PadControl
                key={`${profile.id}-${index}`}
                control={item}
                place={place}
                editing={editing}
                selected={editing && selected === index}
                covered={areas.some((area) => inArea(area, place))}
                keys={keys}
                onSelect={() => setSelected(index)}
                onMove={(x, y) => changeControl(index, sideways ? { wide: { x, y } } : { x, y })}
              />
            );
          })}
        </div>
      ) : null}
    </>
  );
}

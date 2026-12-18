// Gameboy mode's input rules, without React, so `make test` can import this file in Node.

/*
 * The part of Moonlight-Web's StreamInput (static/stream/input.js, v2.10.0) the
 * pad uses. It is not a public API: check it again when the image is updated.
 */
export type StreamInput = {
  connected?: boolean;
  onKeyDown(event: KeyLike): void;
  onKeyUp(event: KeyLike): void;
  sendMouseMove(x: number, y: number): void;
  sendMouseButton(isDown: boolean, button: number): void;
  sendAccumulatedScroll(x: number, y: number): void;
  getConfig(): { mouseScrollMode?: string };
};

type KeyLike = { code: string; key: string; shiftKey: boolean; ctrlKey: boolean; altKey: boolean; metaKey: boolean };

type KeyGroup = { name: string; keys: Array<[code: string, label: string]> };

const each = (prefix: string, names: string): Array<[string, string]> =>
  [...names].map((name) => [prefix + name, name]);

// Codes are positions on a US keyboard, so symbols follow the server's layout.
export const keyGroups: KeyGroup[] = [
  { name: 'Mouse', keys: [['MouseLeft', 'Left click'], ['MouseRight', 'Right click'], ['MouseMiddle', 'Middle click']] },
  { name: 'Letters', keys: each('Key', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') },
  { name: 'Numbers', keys: each('Digit', '1234567890') },
  {
    name: 'Special keys',
    keys: [
      ['Escape', 'Esc'], ['Tab', 'Tab'], ['Space', 'Space'], ['Enter', 'Enter'], ['Backspace', '⌫'],
      ['ShiftLeft', 'Shift'], ['ControlLeft', 'Ctrl'], ['AltLeft', 'Alt'], ['AltRight', 'AltGr'], ['MetaLeft', 'Super'],
      ['CapsLock', 'Caps'], ['Delete', 'Del'], ['Insert', 'Ins'], ['Home', 'Home'], ['End', 'End'],
      ['PageUp', 'PgUp'], ['PageDown', 'PgDn'], ['PrintScreen', 'PrtSc']
    ]
  },
  { name: 'Arrows', keys: [['ArrowUp', '↑'], ['ArrowDown', '↓'], ['ArrowLeft', '←'], ['ArrowRight', '→']] },
  { name: 'Function keys', keys: Array.from({ length: 12 }, (_, i): [string, string] => [`F${i + 1}`, `F${i + 1}`]) },
  {
    name: 'Symbols (US positions)',
    keys: [
      ['Backquote', '`'], ['Minus', '-'], ['Equal', '='], ['BracketLeft', '['], ['BracketRight', ']'], ['Backslash', '\\'],
      ['Semicolon', ';'], ['Quote', "'"], ['Comma', ','], ['Period', '.'], ['Slash', '/']
    ]
  }
];

const labels = new Map(keyGroups.flatMap((group) => group.keys));
export const keyLabel = (code: string) => labels.get(code) ?? code;

type Point = { x: number; y: number };

/**
 * Where a button sits, in percent of the pad. Upright and sideways are separate
 * places. Until a button is moved sideways, it keeps its distance to the nearest
 * side: the pad is about twice as wide then, which leaves the middle free to see.
 */
export function placeOf(button: Point & { wide?: Point | null }, sideways: boolean): Point {
  if (!sideways) return { x: button.x, y: button.y };
  if (button.wide) return button.wide;
  return { x: button.x <= 50 ? button.x / 2 : 100 - (100 - button.x) / 2, y: button.y };
}

// A rectangle: x and y are its middle, w and h its width and height, all in percent.
export type Area = Point & { w: number; h: number };

/**
 * Where a touch area sits, in percent of the pad. Until it is placed sideways,
 * its middle keeps its distance to the nearest side like a button's, and it is
 * half as wide, as the pad is about twice as wide then.
 */
export function areaOf(area: Area & { wide?: Area | null }, sideways: boolean): Area {
  if (!sideways) return { x: area.x, y: area.y, w: area.w, h: area.h };
  if (area.wide) return area.wide;
  const w = area.w / 2;
  const { x } = placeOf(area, true);
  return { x: Math.min(100 - w / 2, Math.max(w / 2, x)), y: area.y, w, h: area.h };
}

/** Whether a point lies in the area, with `marginX` and `marginY` added on each side. */
export function inArea(area: Area, point: Point, marginX = 0, marginY = 0): boolean {
  return Math.abs(point.x - area.x) < area.w / 2 + marginX && Math.abs(point.y - area.y) < area.h / 2 + marginY;
}

/**
 * A place for a new button that is not on another one, and not under a touch
 * area, where it could not be pressed.
 */
export function freeSpot(taken: Point[], sideways: boolean, areas: Area[] = []): Point {
  const [rows, columns, gapX, gapY] = sideways
    ? [[50, 30, 70, 88, 12], [30, 70, 20, 80, 40, 60, 10, 90], 9, 18]
    : [[40, 25, 60, 10, 75, 90], [50, 30, 70, 10, 90], 15, 13];
  for (const y of rows) {
    for (const x of columns) {
      if (areas.some((area) => inArea(area, { x, y }, gapX / 2, gapY / 2))) continue;
      if (taken.every((other) => Math.abs(other.x - x) >= gapX || Math.abs(other.y - y) >= gapY)) return { x, y };
    }
  }
  return { x: 50, y: 50 };
}

/** A new touch area: the middle of the screen, clear of the corners where buttons sit. */
export const touchAreaSpot = (sideways: boolean): Area =>
  sideways ? { x: 55, y: 50, w: 40, h: 60 } : { x: 50, y: 30, w: 56, h: 30 };

/**
 * A place for a new joystick: low on the left, where a thumb rests, or on the
 * right when the left already has one. Sideways that is also clear of the
 * middle, where the edit panel is.
 */
export function stickSpot(otherSticks: Point[], sideways: boolean): Point {
  const left = { x: sideways ? 15 : 25, y: 70 };
  return otherSticks.some((other) => other.x < 50) ? { x: 100 - left.x, y: left.y } : left;
}

// Up to this share of the radius from the middle, a joystick presses nothing.
const STICK_DEAD_ZONE = 0.3;

/**
 * Which of a joystick's directions are pressed, by index. `count` directions
 * lie clockwise from the top, turned by `rotation` degrees; `x` and `y` are the
 * finger's offset from the middle in radii, with y pointing down. The circle is
 * cut into twice as many equal slices as there are directions: the slice on a
 * direction presses it alone, the slice between two presses both.
 */
export function stickDirections(count: number, rotation: number, x: number, y: number): number[] {
  if (Math.hypot(x, y) < STICK_DEAD_ZONE) return [];
  const degrees = (Math.atan2(x, -y) * 180) / Math.PI - rotation;
  const steps = (((degrees / 360) * count) % count + count) % count;
  const nearest = Math.round(steps);
  const offset = steps - nearest;
  if (Math.abs(offset) < 0.25) return [nearest % count];
  const next = offset > 0 ? nearest + 1 : nearest - 1;
  return [nearest % count, (next + count) % count].sort((a, b) => a - b);
}

const MOUSE_BUTTONS: Record<string, number> = { MouseLeft: 1, MouseMiddle: 2, MouseRight: 3 };

/** Holds keys and mouse buttons down for as long as a finger is on them. */
export class HeldKeys {
  private held = new Map<string | number, string>();
  private getInput: () => StreamInput | null;

  constructor(getInput: () => StreamInput | null) {
    this.getInput = getInput;
  }

  press(finger: string | number, code: string) {
    const alreadyDown = this.isDown(code);
    this.held.set(finger, code);
    if (!alreadyDown) this.send(true, code);
  }

  release(finger: string | number) {
    const code = this.held.get(finger);
    if (code === undefined) return;
    this.held.delete(finger);
    // Another finger can still be on a second button for the same key.
    if (!this.isDown(code)) this.send(false, code);
  }

  releaseAll() {
    for (const finger of [...this.held.keys()]) this.release(finger);
  }

  private isDown(code: string) {
    return [...this.held.values()].includes(code);
  }

  private send(isDown: boolean, code: string) {
    const input = this.getInput();
    if (!input) return;
    const mouseButton = MOUSE_BUTTONS[code];
    if (mouseButton) {
      input.sendMouseButton(isDown, mouseButton);
      return;
    }
    const down = (name: string) => this.isDown(`${name}Left`) || this.isDown(`${name}Right`);
    const event = {
      code,
      key: '',
      shiftKey: down('Shift'),
      ctrlKey: down('Control'),
      altKey: down('Alt'),
      metaKey: down('Meta')
    };
    if (isDown) input.onKeyDown(event);
    else input.onKeyUp(event);
  }
}

/** Holds down exactly the given directions of the joystick under `finger`, and lets go of the others. */
export function holdStick(keys: HeldKeys, finger: number, codes: string[], directions: number[]) {
  const id = (index: number) => `stick${finger}-${index}`;
  codes.forEach((_, index) => {
    if (!directions.includes(index)) keys.release(id(index));
  });
  for (const index of directions) keys.press(id(index), codes[index]);
}

// Longer or further than this is a movement, not a tap.
const TAP_MS = 200;
const TAP_DISTANCE = 6;
// Games read input once per frame, so a tap has to last longer than one.
const CLICK_MS = 50;
// Same finger-to-wheel ratio as Moonlight-Web's own touch mode.
const HIGH_RES_SCROLL = 10;

/**
 * One finger moves the cursor, a tap clicks left, a two-finger tap clicks
 * right, and two fingers scroll. Moonlight's long-press drag is left out on
 * purpose: in a game a resting thumb that starts moving would fire.
 */
export class Touchpad {
  sensitivity = 2.5;
  private fingers = new Map<number, { x: number; y: number }>();
  private started = 0;
  private maxFingers = 0;
  private moving = false;
  // Cursor movement is sent in whole pixels; the rest is kept, so slow aiming works.
  private restX = 0;
  private restY = 0;
  private getInput: () => StreamInput | null;
  private keys: HeldKeys;

  constructor(getInput: () => StreamInput | null, keys: HeldKeys) {
    this.getInput = getInput;
    this.keys = keys;
  }

  down(finger: number, x: number, y: number, time: number) {
    if (this.fingers.size === 0) {
      this.started = time;
      this.maxFingers = 0;
      this.moving = false;
      this.restX = 0;
      this.restY = 0;
    }
    this.fingers.set(finger, { x, y });
    this.maxFingers = Math.max(this.maxFingers, this.fingers.size);
  }

  move(finger: number, x: number, y: number, time: number) {
    const last = this.fingers.get(finger);
    if (!last) return;
    const dx = x - last.x;
    const dy = y - last.y;
    // Wait while it can still be a tap. `last` is not updated, so nothing is lost.
    if (!this.moving && time - this.started < TAP_MS && Math.hypot(dx, dy) < TAP_DISTANCE) return;
    this.moving = true;
    this.fingers.set(finger, { x, y });

    const input = this.getInput();
    if (!input) return;
    if (this.fingers.size === 1) {
      this.restX += dx * this.sensitivity;
      this.restY += dy * this.sensitivity;
      const wholeX = Math.trunc(this.restX);
      const wholeY = Math.trunc(this.restY);
      this.restX -= wholeX;
      this.restY -= wholeY;
      if (wholeX || wholeY) input.sendMouseMove(wholeX, wholeY);
    } else {
      const speed = input.getConfig().mouseScrollMode === 'normal' ? 1 : HIGH_RES_SCROLL;
      const share = speed / this.fingers.size;
      input.sendAccumulatedScroll(-dx * share, dy * share);
    }
  }

  up(finger: number, time: number) {
    if (!this.fingers.delete(finger) || this.fingers.size > 0) return;
    if (this.moving || time - this.started >= TAP_MS || this.maxFingers > 2) return;
    this.keys.press('tap', this.maxFingers === 2 ? 'MouseRight' : 'MouseLeft');
    setTimeout(() => this.keys.release('tap'), CLICK_MS);
  }

  cancel() {
    this.fingers.clear();
  }
}

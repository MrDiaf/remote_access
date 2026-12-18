import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

import {
  HeldKeys,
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
} from '../src/gamepad.ts';

let sent;
let keys;
let pad;

beforeEach(() => {
  sent = [];
  const modifiers = (event) =>
    ['shiftKey', 'ctrlKey', 'altKey', 'metaKey'].filter((name) => event[name]).join('+');
  const input = {
    onKeyDown: (event) => sent.push(['down', event.code, modifiers(event)]),
    onKeyUp: (event) => sent.push(['up', event.code, modifiers(event)]),
    sendMouseMove: (x, y) => sent.push(['move', x, y]),
    sendMouseButton: (isDown, button) => sent.push(['mouse', isDown, button]),
    sendAccumulatedScroll: (x, y) => sent.push(['scroll', x, y]),
    getConfig: () => ({ mouseScrollMode: 'highres' })
  };
  keys = new HeldKeys(() => input);
  pad = new Touchpad(() => input, keys);
  pad.sensitivity = 2;
});

const afterClick = () => new Promise((resolve) => setTimeout(resolve, 80));

test('a held key stays down until its finger lifts, and modifiers apply to other keys', () => {
  keys.press(1, 'ShiftLeft');
  keys.press(2, 'KeyW');
  keys.release(1);
  keys.release(2);
  assert.deepEqual(sent, [
    ['down', 'ShiftLeft', 'shiftKey'],
    ['down', 'KeyW', 'shiftKey'],
    ['up', 'ShiftLeft', ''],
    ['up', 'KeyW', '']
  ]);
});

test('two buttons for one key send one press and one release', () => {
  keys.press(1, 'KeyQ');
  keys.press(2, 'KeyQ');
  keys.release(1);
  keys.release(2);
  assert.deepEqual(sent.map(([kind]) => kind), ['down', 'up']);
});

test('releaseAll lifts keys and mouse buttons', () => {
  keys.press(1, 'KeyW');
  keys.press(2, 'MouseRight');
  keys.releaseAll();
  assert.deepEqual(sent.slice(2), [['up', 'KeyW', ''], ['mouse', false, 3]]);
});

test('one finger moves the cursor and never clicks afterwards', async () => {
  pad.down(1, 0, 0, 0);
  pad.move(1, 10, -5, 20);
  pad.up(1, 60);
  await afterClick();
  assert.deepEqual(sent, [['move', 20, -10]]);
});

test('slow movement adds up instead of being rounded away', () => {
  pad.sensitivity = 0.5;
  pad.down(1, 0, 0, 0);
  for (let step = 1; step <= 8; step += 1) pad.move(1, step, 0, 300 + step);
  assert.equal(sent.reduce((sum, [, x]) => sum + x, 0), 4);
});

test('resting and then moving moves the cursor without pressing a button', () => {
  pad.down(1, 0, 0, 0);
  pad.move(1, 3, 0, 900);
  assert.deepEqual(sent, [['move', 6, 0]]);
});

test('a tap clicks left and a two-finger tap clicks right', async () => {
  pad.down(1, 0, 0, 0);
  pad.move(1, 2, 2, 20);
  pad.up(1, 80);
  await afterClick();
  pad.down(1, 0, 0, 1000);
  pad.down(2, 50, 0, 1020);
  pad.up(1, 1080);
  pad.up(2, 1090);
  await afterClick();
  assert.deepEqual(sent, [['mouse', true, 1], ['mouse', false, 1], ['mouse', true, 3], ['mouse', false, 3]]);
});

test('a tap does not let go of a held Left click button', async () => {
  keys.press(9, 'MouseLeft');
  pad.down(1, 0, 0, 0);
  pad.up(1, 50);
  await afterClick();
  assert.deepEqual(sent, [['mouse', true, 1]]);
});

test('two fingers scroll in the direction Moonlight does', () => {
  pad.down(1, 0, 0, 0);
  pad.down(2, 50, 0, 10);
  pad.move(1, 0, 10, 30);
  pad.move(2, 50, 10, 30);
  assert.deepEqual(sent.map(([kind, , y]) => [kind, y]), [['scroll', 50], ['scroll', 50]]);
});

test('nothing breaks while no stream is connected', () => {
  const idleKeys = new HeldKeys(() => null);
  const idlePad = new Touchpad(() => null, idleKeys);
  idleKeys.press(1, 'KeyQ');
  idleKeys.release(1);
  idlePad.down(1, 0, 0, 0);
  idlePad.move(1, 30, 0, 20);
  idlePad.up(1, 40);
});

test('sideways, an old layout hugs the sides until a button gets its own place', () => {
  assert.deepEqual(placeOf({ x: 10, y: 73 }, false), { x: 10, y: 73 });
  assert.deepEqual(placeOf({ x: 10, y: 73, wide: null }, true), { x: 5, y: 73 });
  assert.deepEqual(placeOf({ x: 90, y: 8 }, true), { x: 95, y: 8 });
  assert.deepEqual(placeOf({ x: 10, y: 73, wide: { x: 33, y: 44 } }, true), { x: 33, y: 44 });
});

test('new buttons do not land on each other', () => {
  for (const sideways of [false, true]) {
    const taken = [];
    for (let i = 0; i < 12; i += 1) taken.push(freeSpot(taken, sideways));
    assert.equal(new Set(taken.map(({ x, y }) => `${x},${y}`)).size, 12);
  }
});

test('a touch area keeps its own sideways place, or halves its width towards the nearest side', () => {
  const area = { x: 30, y: 40, w: 40, h: 20 };
  assert.deepEqual(areaOf(area, false), area);
  assert.deepEqual(areaOf({ ...area, wide: null }, true), { x: 15, y: 40, w: 20, h: 20 });
  assert.deepEqual(areaOf({ x: 80, y: 40, w: 60, h: 20 }, true), { x: 85, y: 40, w: 30, h: 20 });
  // Still inside the pad.
  assert.deepEqual(areaOf({ x: 10, y: 40, w: 60, h: 20 }, true), { x: 15, y: 40, w: 30, h: 20 });
  const wide = { x: 55, y: 50, w: 40, h: 60 };
  assert.deepEqual(areaOf({ ...area, wide }, true), wide);
});

test('a point is in a touch area up to its edges, plus a margin', () => {
  const area = { x: 50, y: 50, w: 20, h: 10 };
  assert.ok(inArea(area, { x: 59, y: 54 }));
  assert.ok(!inArea(area, { x: 61, y: 50 }));
  assert.ok(!inArea(area, { x: 50, y: 56 }));
  assert.ok(inArea(area, { x: 61, y: 56 }, 2, 2));
});

test('new buttons do not land under a touch area', () => {
  for (const sideways of [false, true]) {
    const area = touchAreaSpot(sideways);
    const taken = [];
    for (let i = 0; i < 10; i += 1) {
      const spot = freeSpot(taken, sideways, [area]);
      assert.ok(!inArea(area, spot), `${JSON.stringify(spot)} is under ${JSON.stringify(area)}`);
      taken.push(spot);
    }
  }
});

test('every offered key is unique and fits what the backend accepts', () => {
  const codes = keyGroups.flatMap((group) => group.keys.map(([code]) => code));
  assert.equal(new Set(codes).size, codes.length);
  assert.ok(codes.every((code) => /^[A-Za-z0-9]{1,32}$/.test(code)));
  assert.equal(keyLabel('KeyQ'), 'Q');
  assert.equal(keyLabel('Escape'), 'Esc');
});

// Up, right, down, and left on a screen, where y points down.
const UP = [0, -1];
const RIGHT = [1, 0];
const DOWN = [0, 1];
const LEFT = [-1, 0];
const at = (degrees) => [Math.sin((degrees * Math.PI) / 180), -Math.cos((degrees * Math.PI) / 180)];

test('a four-key joystick presses one key straight on and two in between', () => {
  const pressed = (point) => stickDirections(4, 0, ...point);
  assert.deepEqual([UP, RIGHT, DOWN, LEFT].map(pressed), [[0], [1], [2], [3]]);
  assert.deepEqual([at(45), at(135), at(225), at(315)].map(pressed), [[0, 1], [1, 2], [2, 3], [0, 3]]);
  // Each key owns 45 degrees alone, and each pair the 45 between them.
  assert.deepEqual([at(20), at(25), at(65), at(70), at(-20), at(-25)].map(pressed), [[0], [0, 1], [0, 1], [1], [0], [0, 3]]);
});

test('the middle of a joystick presses nothing, the edge and beyond do', () => {
  assert.deepEqual(stickDirections(4, 0, 0, 0), []);
  assert.deepEqual(stickDirections(4, 0, 0, -0.2), []);
  assert.deepEqual(stickDirections(4, 0, 0, -0.4), [0]);
  assert.deepEqual(stickDirections(4, 0, 3, 0), [1]);
});

test('turning a joystick turns its directions', () => {
  // Turned by 45 degrees, the first key points up and to the right.
  assert.deepEqual(stickDirections(4, 45, ...at(45)), [0]);
  assert.deepEqual(stickDirections(4, 45, ...UP), [0, 3]);
  assert.deepEqual(stickDirections(4, 90, ...RIGHT), [0]);
  assert.deepEqual(stickDirections(4, 350, ...UP), [0]);
});

test('joysticks with other numbers of keys split the circle evenly', () => {
  assert.deepEqual([UP, RIGHT, DOWN, LEFT].map((point) => stickDirections(2, 90, ...point)), [[0, 1], [0], [0, 1], [1]]);
  for (const count of [2, 3, 5, 6, 7, 8]) {
    for (let key = 0; key < count; key += 1) {
      const step = 360 / count;
      assert.deepEqual(stickDirections(count, 10, ...at(10 + key * step)), [key]);
      assert.deepEqual(stickDirections(count, 10, ...at(10 + (key + 0.5) * step)), [key, (key + 1) % count].sort());
    }
  }
});

test('sliding a joystick from W over the corner to D hands one key to the next', () => {
  const codes = ['KeyW', 'KeyD', 'KeyS', 'KeyA'];
  const steer = (point) => holdStick(keys, 1, codes, stickDirections(4, 0, ...point));
  for (const point of [UP, at(10), at(45), RIGHT, RIGHT]) steer(point);
  holdStick(keys, 1, codes, []);
  assert.deepEqual(sent, [['down', 'KeyW', ''], ['down', 'KeyD', ''], ['up', 'KeyW', ''], ['up', 'KeyD', '']]);
});

test('a joystick and a button for the same key share it', () => {
  keys.press(2, 'KeyW');
  holdStick(keys, 1, ['KeyW', 'KeyS'], [0]);
  holdStick(keys, 1, ['KeyW', 'KeyS'], [1]);
  keys.release(2);
  keys.releaseAll();
  assert.deepEqual(sent, [['down', 'KeyW', ''], ['down', 'KeyS', ''], ['up', 'KeyW', ''], ['up', 'KeyS', '']]);
});

test('a new joystick goes low on the left, then on the right', () => {
  assert.deepEqual(stickSpot([], true), { x: 15, y: 70 });
  assert.deepEqual(stickSpot([], false), { x: 25, y: 70 });
  assert.deepEqual(stickSpot([{ x: 20, y: 40 }], true), { x: 85, y: 70 });
  assert.deepEqual(stickSpot([{ x: 80, y: 40 }], false), { x: 25, y: 70 });
});

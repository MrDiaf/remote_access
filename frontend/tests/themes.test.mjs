import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

import { NEUTRAL_ID, THEME_VERSION, isCurrent, resolveTheme, themes } from '../src/themes/registry.ts';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const themeFile = (id) => new URL(`../src/themes/${id}.css`, import.meta.url);
const tokensIn = (css) => new Set([...css.matchAll(/^\s*(--[\w-]+)\s*:/gm)].map((match) => match[1]));

const appCss = read('../src/styles/app.css');
const rootEnd = appCss.indexOf('\n}\n');
const baseTokens = tokensIn(appCss.slice(0, rootEnd));

const neutral = themes.find((theme) => theme.id === NEUTRAL_ID);
const old = { ...neutral, id: 'old', sfw: false, builtFor: 1 };

// These use their own lists, because a THEME_VERSION bump must not fail tests until every real theme is updated.
test('a saved theme is used while it is current', () => {
  const list = [neutral, { ...old, id: 'saved', builtFor: 5 }];
  assert.equal(resolveTheme('saved', list, 5).id, 'saved');
});

test('a browser with no saved theme gets the default', () => {
  const list = [neutral, { ...old, id: 'ronnyhub', builtFor: 5 }];
  assert.equal(resolveTheme(null, list, 5).id, 'ronnyhub');
});

test('a saved theme that is unknown lands on Neutral', () => {
  assert.equal(resolveTheme('deleted-theme').id, NEUTRAL_ID);
});

test('a version bump parks old themes on Neutral and keeps current ones', () => {
  const current = { ...old, id: 'current', builtFor: 2 };
  const list = [{ ...neutral, builtFor: 2 }, old, current];
  assert.equal(isCurrent(old, 2), false);
  assert.equal(resolveTheme('old', list, 2).id, NEUTRAL_ID);
  assert.equal(resolveTheme('current', list, 2).id, 'current');
});

test('a default that needs an update also lands on Neutral', () => {
  const list = [{ ...neutral, builtFor: 2 }, { ...old, id: 'ronnyhub' }];
  assert.equal(resolveTheme(null, list, 2).id, NEUTRAL_ID);
});

test('the fallback is safe for work and cannot go out of date', () => {
  assert.equal(neutral.sfw, true);
  assert.equal(neutral.builtFor, THEME_VERSION);
  assert.equal(existsSync(themeFile(neutral.id)), false);
});

// An old theme is skipped on purpose: it is not loaded, so it needs no upkeep.
for (const theme of themes.filter((item) => isCurrent(item) && item.id !== NEUTRAL_ID)) {
  test(`${theme.id} only sets tokens that exist, or THEME_VERSION needed a bump`, () => {
    const css = readFileSync(themeFile(theme.id), 'utf8');
    assert.ok(css.includes(`:root[data-theme='${theme.id}']`), 'selector must match the theme id');
    const unknown = [...tokensIn(css)].filter((token) => !baseTokens.has(token));
    assert.deepEqual(unknown, []);
  });
}

test('every token the base uses is defined', () => {
  const used = [...appCss.matchAll(/var\((--[\w-]+)\)/g)].map((match) => match[1]);
  // HubPage sets the first on each card, GameboyPad the others from the user's layout and fingers.
  const inline = new Set(['--thumb-hue', '--pad-opacity', '--panel-x', '--panel-y', '--stick-x', '--stick-y']);
  const missing = used.filter((token) => !baseTokens.has(token) && !inline.has(token));
  assert.deepEqual([...new Set(missing)], []);
});

test('colors outside the base tokens stay out of the stylesheet, so every theme controls them', () => {
  const rules = appCss.slice(rootEnd);
  assert.deepEqual(rules.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g) ?? [], []);
});

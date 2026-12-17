// Colour themes: each one in the Settings list has its colours in app.css,
// readable text on every surface, and different enough from the others.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { THEMES, DEFAULT_THEME, themeId, themeOptions } from '../js/theme.js';

const css = readFileSync(new URL('../css/app.css', import.meta.url), 'utf8');
const BASE = ['paper', 'card', 'ink', 'muted', 'line', 'turf', 'on-turf', 'turf-deep', 'sel', 'on-sel', 'bar', 'bar-ink', 'bar-muted', 'bar-accent',
  'flag', 'flag-ink', 'red', 'on-red', 'blue', 'better', 'warn', 'warn-bg', 'warn-ink', 'alert-bg'];

function block(selector) {
  const i = css.indexOf(`${selector} {`);
  assert.ok(i >= 0, `no CSS block for ${selector}`);
  return css.slice(i, css.indexOf('}', i));
}
const vars = (text) => Object.fromEntries([...text.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
const root = vars(block(':root'));

function palette(id) {
  const p = { ...root, ...(id === DEFAULT_THEME ? {} : vars(block(`:root[data-theme="${id}"]`))) };
  const resolve = (v, seen = 0) => {
    const m = /^var\(--([\w-]+)\)$/.exec(v);
    return m && seen < 5 ? resolve(p[m[1]], seen + 1) : v;
  };
  return Object.fromEntries(Object.entries(p).map(([k, v]) => [k, resolve(v)]));
}
function lum(hex) {
  const n = hex.replace('#', '');
  const c = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

test('up to 10 themes, light and dark, unique ids and names', () => {
  assert.ok(THEMES.length <= 10);
  assert.ok(THEMES.some((t) => t.dark) && THEMES.some((t) => !t.dark));
  assert.equal(new Set(THEMES.map((t) => t.id)).size, THEMES.length);
  assert.equal(new Set(THEMES.map((t) => t.name)).size, THEMES.length);
  assert.equal(THEMES[0].id, DEFAULT_THEME);
  assert.equal(themeId('nope'), DEFAULT_THEME);
  assert.equal(themeId('nord'), 'nord');
});

test('each theme sets every colour, and dark themes say so', () => {
  for (const t of THEMES) {
    const p = palette(t.id);
    for (const k of BASE) assert.match(p[k] ?? '', /^#[0-9a-f]{6}$/i, `${t.id} --${k}`);
    if (t.id !== DEFAULT_THEME) assert.equal(/color-scheme:\s*dark/.test(block(`:root[data-theme="${t.id}"]`)), t.dark, `${t.id} color-scheme`);
    assert.equal(lum(p.paper) < 0.2, t.dark, `${t.id} paper is ${t.dark ? 'dark' : 'light'}`);
  }
});

test('text is readable on every surface', () => {
  const pairs = [
    ['ink', 'paper', 7], ['ink', 'card', 7], ['muted', 'card', 4.5], ['muted', 'paper', 4.5],
    ['on-turf', 'turf', 3.5], ['turf', 'card', 3], ['turf-deep', 'paper', 3], ['on-sel', 'sel', 3.5],
    ['bar-ink', 'bar', 7], ['bar-muted', 'bar', 4.5], ['bar-accent', 'bar', 3], ['flag-ink', 'flag', 4.5],
    ['red', 'card', 3], ['blue', 'card', 3], ['better', 'card', 3], ['warn', 'card', 3], ['on-red', 'red', 3],
    ['warn-ink', 'warn-bg', 4.5], ['ink', 'warn-bg', 4.5],
  ];
  for (const t of THEMES) {
    const p = palette(t.id);
    for (const [fg, bg, min] of pairs) {
      const c = contrast(p[fg], p[bg]);
      assert.ok(c >= min, `${t.id}: --${fg} on --${bg} is ${c.toFixed(2)}, want ${min}`);
    }
    assert.ok(contrast('#ffffff', p['alert-bg']) >= 4.5, `${t.id}: white on --alert-bg`);
  }
});

test('the accent, over par and under par colours can be told apart', () => {
  // Strokes gained bars and trend lines put --turf beside --blue, scores put --red beside --blue.
  const dist = (a, b) => { const h = (x) => [0, 2, 4].map((i) => parseInt(x.slice(1 + i, 3 + i), 16)); const [x, y] = [h(a), h(b)]; return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); };
  for (const t of THEMES) {
    const p = palette(t.id);
    for (const [a, b] of [['turf', 'blue'], ['red', 'blue'], ['better', 'red']]) assert.ok(dist(p[a], p[b]) > 70, `${t.id}: --${a} vs --${b}`);
  }
});

test('no two themes look alike', () => {
  const key = (p) => ['paper', 'turf', 'bar', 'flag'].map((k) => p[k]);
  const dist = (a, b) => { const h = (x) => [0, 2, 4].map((i) => parseInt(x.slice(1 + i, 3 + i), 16)); const [x, y] = [h(a), h(b)]; return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); };
  for (let i = 0; i < THEMES.length; i++) for (let j = i + 1; j < THEMES.length; j++) {
    const [a, b] = [key(palette(THEMES[i].id)), key(palette(THEMES[j].id))];
    const d = a.reduce((s, x, k) => s + dist(x, b[k]), 0);
    assert.ok(d > 200, `${THEMES[i].id} and ${THEMES[j].id} are too alike (${d.toFixed(0)})`);
  }
});

test('the drop-down lists every theme, light then dark, with the current one picked', () => {
  const html = themeOptions('nord');
  for (const t of THEMES) assert.ok(html.includes(`value="${t.id}"`));
  assert.ok(html.indexOf('label="Light"') < html.indexOf('label="Dark"'));
  assert.match(html, /value="nord" selected/);
  assert.equal((html.match(/selected/g) ?? []).length, 1);
});

// Themes: Light (the original Golf Tracker colours) and Dark (dark grey and
// blue). Each has its colours in app.css, readable text on every surface,
// and the ten themes before 0.22.0 land on one of the two.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { THEMES, DEFAULT_THEME, LEGACY_DARK, themeId, themePicker, applyTheme } from '../js/theme.js';

const css = readFileSync(new URL('../css/app.css', import.meta.url), 'utf8');
const rules = css.replace(/\/\*[\s\S]*?\*\//g, '');
const BASE = ['paper', 'card', 'ink', 'muted', 'line', 'turf', 'on-turf', 'turf-deep', 'sel', 'on-sel', 'bar', 'bar-ink', 'bar-muted', 'bar-accent',
  'flag', 'flag-ink', 'red', 'on-red', 'blue', 'better', 'warn', 'warn-bg', 'warn-ink', 'alert-bg'];

// Every rule whose selector list includes `selector` exactly, as one text.
function blocks(selector) {
  const out = [];
  for (const m of rules.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sels = m[1].split(',').map((x) => x.trim());
    if (sels.includes(selector)) out.push(m[2]);
  }
  assert.ok(out.length, `no CSS block for ${selector}`);
  return out.join('\n');
}
const vars = (text) => Object.fromEntries([...text.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
const root = vars(blocks(':root'));

function palette(id) {
  const p = { ...root, ...(id === DEFAULT_THEME ? {} : vars(blocks(`:root[data-theme="${id}"]`))) };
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
const dist = (a, b) => { const h = (x) => [0, 2, 4].map((i) => parseInt(x.slice(1 + i, 3 + i), 16)); const [x, y] = [h(a), h(b)]; return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); };

test('two themes: Light (the original colours) and Dark', () => {
  assert.deepEqual(THEMES.map((t) => [t.id, t.name, t.dark]), [['golf', 'Light', false], ['dark', 'Dark', true]]);
  assert.equal(THEMES[0].id, DEFAULT_THEME);
  // Light is the Golf Tracker palette the app started with.
  const light = palette('golf');
  assert.deepEqual([light.paper, light.ink, light.turf, light['turf-deep'], light.flag, light.red, light.blue],
    ['#f3f6ef', '#0e2116', '#1d6b3b', '#123d25', '#ffc21a', '#b3301c', '#1f5fa8']);
});

test('the ten earlier themes land on Light or Dark', () => {
  for (const id of LEGACY_DARK) assert.equal(themeId(id), 'dark', id);
  for (const id of ['solarized-light', 'github-light', 'catppuccin-latte', 'high-contrast-light', 'golf']) assert.equal(themeId(id), 'golf', id);
  assert.equal(themeId('dark'), 'dark');
  assert.equal(themeId('nope'), DEFAULT_THEME);
  assert.equal(themeId(undefined), DEFAULT_THEME);
  // None of their colours are left in the stylesheet.
  for (const id of [...LEGACY_DARK, 'solarized-light', 'github-light', 'catppuccin-latte', 'high-contrast-light']) assert.ok(!css.includes(`data-theme="${id}"`), id);
});

test('the first paint (theme-boot.js) agrees with theme.js', () => {
  const boot = readFileSync(new URL('../js/theme-boot.js', import.meta.url), 'utf8');
  for (const saved of [null, 'golf', 'dark', ...LEGACY_DARK, 'solarized-light', 'nope', '"><x']) {
    const attrs = {};
    const ctx = {
      localStorage: { getItem: () => saved },
      document: { documentElement: { setAttribute: (k, v) => { attrs[k] = v; } } },
    };
    vm.runInNewContext(boot, ctx);
    assert.equal(attrs['data-theme'] ?? 'golf', themeId(saved ?? undefined), `saved ${saved}`);
  }
});

test('each theme sets every colour, and Dark says so', () => {
  for (const t of THEMES) {
    const p = palette(t.id);
    for (const k of BASE) assert.match(p[k] ?? '', /^#[0-9a-f]{6}$/i, `${t.id} --${k}`);
    if (t.id !== DEFAULT_THEME) assert.equal(/color-scheme:\s*dark/.test(blocks(`:root[data-theme="${t.id}"]`)), t.dark, `${t.id} color-scheme`);
    assert.equal(lum(p.paper) < 0.2, t.dark, `${t.id} paper is ${t.dark ? 'dark' : 'light'}`);
  }
  // Dark is grey (not tinted) with blue accents.
  const d = palette('dark');
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(d.paper.slice(i, i + 2), 16));
  assert.ok(Math.max(r, g, b) - Math.min(r, g, b) <= 10, 'paper is grey');
  for (const k of ['turf', 'sel', 'flag', 'bar']) {
    const [cr, cg, cb] = [1, 3, 5].map((i) => parseInt(d[k].slice(i, i + 2), 16));
    assert.ok(cb > cr && cb >= cg, `--${k} is blue`);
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
  for (const t of THEMES) {
    const p = palette(t.id);
    for (const [a, b] of [['turf', 'blue'], ['red', 'blue'], ['better', 'red']]) assert.ok(dist(p[a], p[b]) > 70, `${t.id}: --${a} vs --${b}`);
  }
});

test('the picker shows both themes, the current one ticked, each drawn in its own colours', () => {
  const html = themePicker('nord');
  assert.ok(html.indexOf('data-theme-pick="golf"') < html.indexOf('data-theme-pick="dark"'));
  assert.match(html, /aria-checked="true" data-theme-pick="dark"/);
  assert.equal((html.match(/aria-checked="true"/g) ?? []).length, 1);
  assert.match(html, /class="tp-phone theme-golf"/);
  assert.match(html, /class="tp-phone theme-dark"/);
  // The drawings get their theme's colours and tints whichever theme is on.
  const pick = (o) => Object.fromEntries(BASE.map((k) => [k, o[k]]));
  assert.deepEqual(pick(vars(blocks('.theme-dark'))), pick(vars(blocks(':root[data-theme="dark"]'))));
  assert.equal(vars(blocks('.theme-golf')).paper, '#f3f6ef');
  for (const sel of ['.theme-golf', '.theme-dark']) assert.match(blocks(sel), /--soft:/);
});

test('applyTheme puts Dark on <html> and leaves Light as the default', () => {
  const attrs = {};
  const doc = {
    documentElement: { setAttribute: (k, v) => { attrs[k] = v; }, removeAttribute: (k) => { delete attrs[k]; } },
    querySelector: () => null,
  };
  assert.equal(applyTheme('gruvbox-dark', doc), 'dark');
  assert.equal(attrs['data-theme'], 'dark');
  assert.equal(applyTheme('golf', doc), 'golf');
  assert.equal(attrs['data-theme'], undefined);
});

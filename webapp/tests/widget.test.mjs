import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyHoleStat, REPEAT } from '../js/stats.js';
import { widgetSnapshot, roundInPlay, toHex, toParText, themeColours, WIDGET_COLOURS } from '../js/widget.js';

const pars = [4, 4, 3, 4, 5, 4, 3, 4, 4];
const course = { id: 'c1', name: 'Ashgrove', holes: pars.map((par, i) => ({ n: i + 1, par })) };
const hs = (score, putts = 2) => ({ ...emptyHoleStat(), score, putts });
const NOW = Date.parse('2026-12-20T04:00:00Z');

test('no round in play: the Start a round face with the home course', () => {
  const s = widgetSnapshot({ homeCourse: course, theme: 'dracula', dark: true, colours: { bg: '#282a36' }, now: NOW });
  assert.equal(s.state, 'idle');
  assert.equal(s.course, 'Ashgrove');
  assert.equal(s.theme, 'dracula');
  assert.equal(s.dark, true);
  assert.deepEqual(s.colours, { bg: '#282a36' });
  assert.equal(s.updatedAt, '2026-12-20T04:00:00.000Z');
  assert.equal(widgetSnapshot({ now: NOW }).course, null);
});

test('a round: score to par, total and each hole in play order', () => {
  const round = { id: 'r1', courseId: 'c1', date: '2026-12-20T02:00:00Z', status: 'active', currentHole: 4,
    holeList: [1, 2, 3, 4, 5, 6, 7, 8, 9], holes: { 1: hs(5), 2: hs(4), 3: hs(2, 1) } };
  const s = widgetSnapshot({ round, course, now: NOW });
  assert.equal(s.state, 'round');
  assert.equal(s.course, 'Ashgrove');
  assert.equal(s.roundId, 'r1');
  assert.equal(s.played, 3);
  assert.equal(s.score, 11);
  assert.equal(s.toPar, 0);
  assert.equal(s.current, '4');
  assert.equal(s.currentN, 4);
  assert.equal(s.holes.length, 9);
  assert.deepEqual(s.holes.slice(0, 4), [
    { n: '1', par: 4, score: 5, toPar: 1 },
    { n: '2', par: 4, score: 4, toPar: 0 },
    { n: '3', par: 3, score: 2, toPar: -1 },
    { n: '4', par: 4, score: null, toPar: null },
  ]);
});

test('a round with nothing scored yet shows no score', () => {
  const round = { id: 'r2', courseId: 'c1', date: '2026-12-20T02:00:00Z', status: 'active', currentHole: 1, holeList: pars.map((_, i) => i + 1), holes: {} };
  const s = widgetSnapshot({ round, course, now: NOW });
  assert.equal(s.state, 'round');
  assert.equal(s.played, 0);
  assert.equal(s.toPar, null);
  assert.equal(s.score, null);
  assert.ok(s.holes.every((h) => h.score == null));
});

test('a nine played twice: the repeat holes keep their course numbers', () => {
  const list = [...pars.map((_, i) => i + 1), ...pars.map((_, i) => i + 1 + REPEAT)];
  const round = { id: 'r3', courseId: 'c1', date: '2026-12-20T02:00:00Z', status: 'active', currentHole: 1 + REPEAT, holeList: list,
    holes: { 1: hs(4), [1 + REPEAT]: hs(6) } };
  const s = widgetSnapshot({ round, course, now: NOW });
  assert.equal(s.holes.length, 18);
  assert.equal(s.holes[9].n, '1');
  assert.equal(s.holes[9].score, 6);
  assert.equal(s.current, '1');
  assert.equal(s.currentN, 1 + REPEAT);
  assert.equal(s.toPar, 2);
  assert.equal(s.score, 10);
});

test('round in play: latest unfinished round from the last 12 hours', () => {
  const r = (id, date, status = 'active') => ({ id, date, status });
  const rounds = [
    r('old', '2026-12-19T10:00:00Z'),                 // 18 h ago: left unfinished
    r('done', '2026-12-20T03:00:00Z', 'done'),
    r('a', '2026-12-20T01:00:00Z'),
    r('b', '2026-12-20T02:00:00Z'),
  ];
  assert.equal(roundInPlay(rounds, NOW).id, 'b');
  assert.equal(roundInPlay([rounds[0], rounds[1]], NOW), null);
});

test('colours: hex from CSS values, theme variables read from the page', () => {
  assert.equal(toHex('#abc'), '#aabbcc');
  assert.equal(toHex(' #1D6B3B '), '#1d6b3b');
  assert.equal(toHex('rgb(255, 0, 16)'), '#ff0010');
  assert.equal(toHex('rgba(1 2 3 / 0.5)'), '#010203');
  assert.equal(toHex('color-mix(in srgb, red 10%, white)'), null);
  assert.equal(toHex(''), null);
  const vars = { '--card': '#282a36', '--ink': ' #f8f8f2', '--red': 'rgb(255, 85, 85)', '--turf': 'var(--x)' };
  const saved = globalThis.getComputedStyle;
  globalThis.getComputedStyle = () => ({ getPropertyValue: (k) => vars[k] ?? '' });
  try {
    assert.deepEqual(themeColours({ documentElement: {} }), { bg: '#282a36', ink: '#f8f8f2', under: '#ff5555' });
  } finally { globalThis.getComputedStyle = saved; }
  assert.deepEqual(themeColours(null), {});
  assert.equal(WIDGET_COLOURS.over, '--blue');
});

test('every theme defines the colours the widget reads', async () => {
  const { readFile } = await import('node:fs/promises');
  const css = await readFile(new URL('../css/app.css', import.meta.url), 'utf8');
  const root = css.match(/:root\s*\{([^}]*)\}/)[1];
  for (const v of Object.values(WIDGET_COLOURS)) assert.match(root, new RegExp(`${v}:`), `${v} in :root`);
});

test('to par text', () => {
  assert.equal(toParText(0), 'E');
  assert.equal(toParText(3), '+3');
  assert.equal(toParText(-2), '−2');
  assert.equal(toParText(null), '–');
});

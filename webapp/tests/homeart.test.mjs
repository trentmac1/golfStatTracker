import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sceneMix, park, span, mix, clamp, ease } from '../js/scrollfx.js';
import {
  HOME_SCENE_IDS, HOME_SCENES, homeStageHtml, holeFrame, sampleHole, camera, clipNear, along, lineLength, standingTrees,
  HZ, TEE_Y, GREEN_Y,
} from '../js/views/homeart.js';
import { bestRounds } from '../js/views/home.js';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`);

// A hole about 300 m long, tee to green north-north-east.
const TEE = { lat: -27.44, lon: 152.98 };
const offset = (p, east, north) => ({ lat: p.lat + north / 111195, lon: p.lon + east / (111195 * Math.cos((p.lat * Math.PI) / 180)) });
const GREEN = offset(TEE, 120, 275);
// Map features are kept as [lat, lon] pairs.
const pair = (east, north) => { const q = offset(TEE, east, north); return [q.lat, q.lon]; };
const FAIRWAY = [pair(20, 120), pair(50, 120), pair(80, 230), pair(50, 230)];
const hole = (extra = {}) => ({ n: 1, par: 4, tee: TEE, green: GREEN, ...extra });

test('home scenes: the camera puts the tee and green where the drawing expects them', () => {
  for (const L of [120, 352, 520]) {
    const cam = camera(L);
    const tee = cam.project([0, 0]), green = cam.project([0, L]);
    near(tee[1], TEE_Y, 1e-6);
    near(green[1], GREEN_Y, 1e-6);
    // Straight down the middle of the board.
    near(tee[0], 300, 1e-9);
    // Further away is higher up, towards the horizon, never past it.
    const far = cam.project([0, L * 20]);
    assert.ok(far[1] > HZ && far[1] < GREEN_Y);
    // Things get smaller with distance; nothing behind the camera projects.
    assert.ok(cam.size(10, 0) > cam.size(10, L));
    assert.equal(cam.project([0, -cam.B]), null);
  }
});

test('home scenes: shapes running behind the camera are cut, not dropped', () => {
  const square = [[-10, -10], [10, -10], [10, 10], [-10, 10]];
  const cut = clipNear(square, 0);
  assert.ok(cut.length >= 4);
  assert.ok(cut.every(([, y]) => y >= 0));
  assert.equal(cut.filter(([, y]) => y === 0).length, 2);
  assert.deepEqual(clipNear(square, -20), square);
  assert.equal(clipNear(square, 20), null);
  // Distances along a line of play.
  const line = [[0, 0], [0, 100], [50, 100]];
  assert.equal(lineLength(line), 150);
  assert.deepEqual(along(line, 50), [0, 50]);
  assert.deepEqual(along(line, 125), [25, 100]);
});

test('home scenes: a mapped hole is turned to run from the tee straight up to the green', () => {
  const f = holeFrame(hole());
  assert.ok(f);
  near(f.L, Math.hypot(120, 275), 2);
  assert.deepEqual(f.line[0], [0, 0]);
  near(f.pin[0], 0, 1e-6);
  near(f.pin[1], f.L, 1e-6);
  // A par 4 with no fairway mapped gets an estimated one; a green of some size.
  assert.equal(f.fairways.length, 1);
  assert.ok(f.green.length >= 3);
  // Only the hole's own map data counts as OpenStreetMap's.
  assert.equal(f.osm, false);
  const mapped = holeFrame(hole({ features: { fairways: [FAIRWAY], trees: [[TEE.lat + 0.001, TEE.lon]] } }));
  assert.equal(mapped.osm, true);
  assert.equal(mapped.trees.length, 1);
  const outline = [pair(115, 270), pair(125, 270), pair(120, 282)];
  assert.equal(holeFrame(hole({ shape: { polygon: outline, source: 'estimate' } })).osm, false);
  assert.equal(holeFrame(hole({ shape: { polygon: outline, source: 'osm' } })).osm, true);
  // Nothing to draw without a line of play, or for a hole too short or long to be one.
  assert.equal(holeFrame(null), null);
  assert.equal(holeFrame({ n: 1, par: 4, tee: TEE }), null);
  assert.equal(holeFrame(hole({ green: offset(TEE, 0, 30) })), null);
  assert.equal(holeFrame(hole({ green: offset(TEE, 0, 1200) })), null);
});

test('home scenes: the made-up hole has woods to stand trees in, farthest drawn first', () => {
  const f = sampleHole();
  assert.equal(f.L, 352);
  assert.equal(f.osm, undefined);
  assert.ok(f.fairways.length && f.woods.length && f.bunkers.length);
  const cam = camera(f.L);
  const trees = standingTrees(f, cam, 120);
  assert.ok(trees.length > 20 && trees.length <= 120);
  for (let i = 1; i < trees.length; i++) assert.ok(trees[i - 1][1] >= trees[i][1], 'far to near');
  // The same trees every time.
  assert.deepEqual(standingTrees(f, cam, 120), trees);
});

test('home scenes: the stage has every scene, escapes the course name and credits the map', () => {
  const data = {
    name: 'Ashgrove <b>&</b>',
    hole: holeFrame(hole({ features: { fairways: [FAIRWAY] } })),
    board: [{ date: '13 Aug 2026', score: 74, toPar: 4, holes: 18 }, { date: '2 Sept 2026', score: 38, toPar: 3, holes: 9 }],
    book: [
      { which: 'best', n: 18, par: 5, metres: 466, avg: 0.1, score: 3, toPar: -2, frame: null },
      { which: 'worst', n: 8, par: 4, metres: 389, avg: 1.2, score: 6, toPar: 2, frame: null },
    ],
    last: 18,
  };
  const html = homeStageHtml(data);
  for (const id of HOME_SCENE_IDS) {
    assert.match(html, new RegExp(`data-scene="${id}"`));
    assert.equal(typeof HOME_SCENES[id].update, 'function');
  }
  assert.doesNotMatch(html, /<b>/);
  assert.match(html, /&lt;B&gt;&amp;&lt;\/B&gt;/);
  assert.match(html, /BEST ROUNDS/);
  assert.match(html, />74</);
  assert.match(html, /2 SEPT 2026 · 9/);
  assert.match(html, />BEST</);
  assert.match(html, />WORST</);
  assert.match(html, /© OpenStreetMap contributors \(ODbL\)/);
  // Gradient and clip ids are unique across the stage.
  const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  // No map, no rounds: a made-up hole and an empty board, and no credit.
  const bare = homeStageHtml({ hole: null, board: [], book: [] });
  assert.match(bare, /YOUR FIRST FULL ROUND/);
  assert.doesNotMatch(bare, /OpenStreetMap/);
  // The opening hole flies on as the board covers it, rather than sinking back.
  assert.equal(HOME_SCENES.course.sinks, false);
});

// A stand-in for the page: every query finds an element that takes styles,
// classes and attributes, so the scenes' updates can run without a browser.
function fakeEl() {
  const el = {
    style: {}, dataset: { o: '0.3' }, attrs: {}, classes: new Set(),
    classList: { toggle: (c, on) => (on ? el.classes.add(c) : el.classes.delete(c)), add: (c) => el.classes.add(c), remove: (c) => el.classes.delete(c) },
    setAttribute: (k, v) => { el.attrs[k] = v; },
    querySelector: (sel) => (el.kids[sel] ??= fakeEl()),
    querySelectorAll: (sel) => (el.lists[sel] ??= [fakeEl(), fakeEl(), fakeEl()]),
    getTotalLength: () => 100,
    getPointAtLength: (d) => ({ x: d, y: 0 }),
    kids: {}, lists: {},
  };
  return el;
}
const fx = {
  put: (el, prop, v) => { el.style[prop] = v; },
  putVar: (el, name, v) => { el.style[name] = v; },
  mix, span, clamp, ease,
  draw: (path, f) => { if (path) path.style.strokeDashoffset = String(100 * (1 - clamp(f))); },
  attr: (el, name, v) => el?.setAttribute(name, v),
  point: () => ({ x: 0, y: 0 }),
  follow: () => null,
  parkT: (p, rate) => `translate3d(0, ${(-park(p, rate) * 812).toFixed(1)}px, 0)`,
};
const info = (p, extra = {}) => ({ p, q: clamp(0.4 + p), scroll: p + 1, intro: 1, since: 5000, arrive: 1, leave: 0, lite: false, mark: () => p, ...extra });

test('home scenes: every scene can be drawn anywhere on the page and when still', () => {
  for (const id of HOME_SCENE_IDS) {
    const el = fakeEl();
    for (const p of [-1, -0.5, -0.2, 0, 0.05, 0.2, 0.6, 1.5]) HOME_SCENES[id].update(el, fx, info(p));
    HOME_SCENES[id].update(fakeEl(), fx, { p: 0.2, q: 0.62, scroll: 0.3, intro: 1, since: 1e9, arrive: 1, leave: 0, still: true, mark: () => 0 });
  }
});

test('home scenes: the moments happen while each scene is in the open', () => {
  // The opening hole flies most of the way to the green within the first
  // third of a screen, while it's still in full view.
  const course = fakeEl();
  HOME_SCENES.course.update(course, fx, info(0, { scroll: 0 }));
  assert.match(course.kids['.l-hole'].style.transform, /scale\(1\.0000\)/);
  HOME_SCENES.course.update(course, fx, info(0, { scroll: 0.35 }));
  const s = Number(course.kids['.l-hole'].style.transform.match(/scale\(([\d.]+)\)/)[1]);
  assert.ok(s > 1.6, `flown in to ${s}`);
  // The yardage book has turned to your worst hole by a fifth of a screen
  // past its heading; still, it shows the best.
  const book = fakeEl();
  HOME_SCENES.holes.update(book, fx, info(0.2));
  assert.match(book.kids['.yb-top'].style.transform, /rotateX\(178(\.0)?deg\)/);
  const still = fakeEl();
  HOME_SCENES.holes.update(still, fx, { p: 0.2, q: 0.62, scroll: 0.3, since: 1e9, still: true, mark: () => 0 });
  assert.match(still.kids['.yb-top'].style.transform, /rotateX\(0(\.0)?deg\)/);
  // The putt has dropped by the time the section settles (p a little past 0).
  const cup = fakeEl();
  HOME_SCENES.highlights.update(cup, fx, info(0.07));
  assert.ok(cup.kids['.cu-sparks'].classes.has('in'));
  HOME_SCENES.highlights.update(cup, fx, info(-0.1));
  assert.ok(!cup.kids['.cu-sparks'].classes.has('in'));
});

test('home scenes: the honour board lists full rounds, best first, 18s before 9s', () => {
  const item = (id, date, holes, played, score, toPar) => ({ round: { id, date }, r: { holes: Array.from({ length: holes }), holesPlayed: played, score, toPar } });
  const items = [
    item('a', '2026-08-13', 18, 18, 74, 4),
    item('b', '2026-09-02', 18, 18, 80, 10),
    item('c', '2026-10-01', 9, 9, 38, 3),
    item('d', '2026-11-20', 18, 12, 50, -1), // not finished: left off
    item('e', '2026-12-01', 18, 18, 74, 4), // same as a, newer first
    item('f', '2026-07-01', 18, 18, 73, 4), // same to par, lower score first
  ];
  const rows = bestRounds(items);
  assert.deepEqual(rows.map((r) => [r.score, r.toPar, r.holes]), [[73, 4, 18], [74, 4, 18], [74, 4, 18], [80, 10, 18], [38, 3, 9]]);
  assert.ok(rows[1].date !== rows[2].date);
  assert.equal(bestRounds(items, 2).length, 2);
  assert.deepEqual(bestRounds([]), []);
});

test('scrollfx: a page can hold its opening scene before the next comes in', () => {
  const vh = 800, tops = [0, 800, 2000];
  // As the Stats page: the second scene starts in at 90% of the screen…
  assert.ok(sceneMix(tops, 100, vh)[1].in > 0);
  // …held: not until its section's top is 62% of the way down.
  assert.equal(sceneMix(tops, 100, vh, 0.9, 0.35, 0.62)[1].in, 0);
  assert.equal(sceneMix(tops, 800 - 0.62 * vh, vh, 0.9, 0.35, 0.62)[1].in, 0);
  assert.equal(sceneMix(tops, 800 - 0.35 * vh, vh, 0.9, 0.35, 0.62)[1].in, 1);
  // The later scenes are unchanged.
  assert.deepEqual(sceneMix(tops, 1500, vh, 0.9, 0.35, 0.62)[2], sceneMix(tops, 1500, vh)[2]);
});

test('home scenes: the service worker caches the home motion files', () => {
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  for (const f of ['./js/scrollfx.js', './js/homefx.js', './js/views/homeart.js', './js/statsfx.js', './js/views/statsart.js']) {
    assert.match(sw, new RegExp(`'${f.replace(/[.]/g, '\\.').replace(/\//g, '\\/')}'`));
  }
});

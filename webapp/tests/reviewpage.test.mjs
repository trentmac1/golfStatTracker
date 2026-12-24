// The hole review (0.27.0): the hole drawn as a model with the shots replayed
// up it, the dive onto the green and the putts on it (views/reviewart.js), the
// page's motion settings (reviewfx.js), the engine's hold and settles
// (scrollfx.js), and everything loading without a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { span, mix, clamp, ease, park, mountScrollFx } from '../js/scrollfx.js';
import { deriveRound } from '../js/stats.js';
import { trayView } from '../js/views/putttray.js';
import { previewRing } from '../js/holemap.js';
import { wrapTrees, treeLayer } from '../js/views/holeart.js';
import {
  PHI0, PHI1, YAW, HOLE_FRAME, GREEN_FRAME, HOLE_PARK, GREEN_PARK, REPLAY, PUTTS_AT,
  holeAxes, fitHole, camera, flight, loft, airEase, rollEase, replayPlan, tagWidth, tagLayout,
  dive, groundBox, groundSvg, puttWord, puttPlan, reviewStage,
} from '../js/views/reviewart.js';
import { mountReviewFx, reviewOpening } from '../js/reviewfx.js';
import { reviewView, holeThumb, holeGrid } from '../js/views/review.js';

const finite = (s) => !/NaN|Infinity|undefined/.test(s);
const near = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;

// ---------- a small course: a par 4 running north, a par 3 beside it ----------
const O = { lat: -27.45, lon: 152.97 };
const at = (east, north) => ({ lat: O.lat + north / 111195, lon: O.lon + east / (111195 * Math.cos((O.lat * Math.PI) / 180)) });
const pair = (east, north) => { const p = at(east, north); return [p.lat, p.lon]; };
const blob = (e, n, rx, ry, k = 16) => Array.from({ length: k }, (_, i) => { const a = (i / k) * 2 * Math.PI; return pair(e + Math.cos(a) * rx, n + Math.sin(a) * ry); });
function course() {
  const h1 = {
    n: 1, par: 4, si: 5, metres: 360, tee: at(0, 0), green: at(12, 360),
    features: {
      line: [pair(0, 0), pair(4, 220), pair(12, 360)],
      fairways: [[pair(-14, 90), pair(14, 90), pair(22, 330), pair(2, 330)]],
      tees: [blob(0, 0, 6, 9)], bunkers: [blob(32, 350, 7, 4), blob(-20, 230, 9, 5)], water: [blob(-40, 160, 20, 12)],
      woods: [[pair(-60, 20), pair(-48, 20), pair(-48, 380), pair(-60, 380)]], trees: [pair(40, 120), pair(44, 200)],
    },
    shape: { polygon: blob(12, 360, 13, 16, 24), source: 'osm' },
  };
  const h2 = { n: 2, par: 3, si: 17, metres: 150, tee: at(40, 380), green: at(60, 525), shape: { polygon: blob(60, 525, 11, 13, 20), source: 'osm' }, features: { tees: [blob(40, 380, 5, 7)], bunkers: [blob(72, 520, 6, 4)] } };
  return { id: 'c1', name: 'Test Course', holes: [h1, h2] };
}
const shot = (hole, seq, p, club) => ({ id: `s${hole}-${seq}`, roundId: 'r1', hole, seq, lat: p.lat, lon: p.lon, accuracy: 4, time: 1e12 + seq * 6e5, club, source: 'manual', confidence: null, penalty: false, lie: seq === 1 ? 'tee' : null, mishit: false, target: null });
function round({ putts = 2, greenPos = at(10, 352) } = {}) {
  return {
    id: 'r1', courseId: 'c1', date: '2026-12-20T22:30:00Z', status: 'done', holeList: [1, 2], currentHole: 2,
    holes: { 1: { putts, chips: 0, bunker: 0, penalties: 0, fairway: 'hit', score: 2 + putts, greenPos }, 2: { putts: 2, score: 3, greenPos: at(58, 520) } },
  };
}
const SHOTS = [shot(1, 1, at(0, 0), 'Dr'), shot(1, 2, at(6, 232), '8i'), shot(2, 3, at(40, 380), '7i')];
function hole1(opts) {
  const c = course(), r = round(opts);
  const d = deriveRound(c, r, SHOTS);
  const dh = d.holes.find((h) => h.hole === 1), ch = c.holes[0], hs = r.holes[1];
  return { c, r, d, dh, ch, hs, from: trayView(ch, dh.shots)?.p ?? null };
}

// ---------- a stand-in DOM for the scenes' markup ----------
// Enough of one for the scenes: elements parsed from their markup, found by
// tag and class (with ' ' and '>'), with style, attributes, innerHTML and text.
const VOID = new Set(['img', 'br', 'input', 'meta', 'link', 'hr']);
class Node {
  constructor(tag, attrs = {}, parent = null) {
    this.tagName = tag; this.attrs = attrs; this.parentNode = parent; this.children = []; this.text = '';
    const style = {};
    Object.defineProperty(style, 'setProperty', { value: (k, v) => { style[k] = v; } });
    this.style = style;
  }
  get dataset() { return Object.fromEntries(Object.entries(this.attrs).filter(([k]) => k.startsWith('data-')).map(([k, v]) => [k.slice(5).replace(/-(\w)/g, (_, c) => c.toUpperCase()), v])); }
  getBoundingClientRect() { return { top: (this.box?.top ?? 0) - globalThis.scrollY, left: 0, height: this.box?.h ?? 0, width: 375 }; }
  animate() { return {}; }
  get classList() {
    const self = this, list = () => (self.attrs.class ?? '').split(/\s+/).filter(Boolean);
    return {
      contains: (c) => list().includes(c),
      add: (c) => { if (!list().includes(c)) self.attrs.class = [...list(), c].join(' '); },
      remove: (c) => { self.attrs.class = list().filter((x) => x !== c).join(' '); },
      toggle: (c, on) => { const v = on ?? !list().includes(c); if (v) this.classList.add(c); else this.classList.remove(c); return v; },
    };
  }
  setAttribute(n, v) { this.attrs[n] = String(v); }
  getAttribute(n) { return this.attrs[n] ?? null; }
  get textContent() { return this.text + this.children.map((c) => c.textContent).join(''); }
  set textContent(v) { this.children = []; this.text = String(v); }
  set innerHTML(html) { this.children = []; this.text = ''; parseInto(this, html); }
  all() { return this.children.flatMap((c) => [c, ...c.all()]); }
  matches(sel) { return matchCompound(this, sel); }
  querySelectorAll(sel) { return this.all().filter((n) => matchSelector(n, sel, this)); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }
}
function parseInto(root, html) {
  let cur = root;
  for (const m of html.matchAll(/<(\/?)([a-zA-Z][\w:-]*)((?:\s+[\w:-]+(?:="[^"]*")?)*)\s*(\/?)>|([^<]+)/g)) {
    if (m[5] != null) { if (m[5].trim()) (cur.children.length ? cur.children.at(-1) : cur).text += ''; cur.text += cur.children.length ? '' : m[5]; continue; }
    const [, close, tag, rest, self] = m;
    if (close) { cur = cur.parentNode ?? root; continue; }
    const attrs = {};
    for (const a of rest.matchAll(/([\w:-]+)(?:="([^"]*)")?/g)) attrs[a[1]] = a[2] ?? '';
    const n = new Node(tag, attrs, cur);
    cur.children.push(n);
    if (!self && !VOID.has(tag.toLowerCase())) cur = n;
  }
}
const parse = (html) => { const r = new Node('root'); parseInto(r, html); return r; };
function matchCompound(n, sel) {
  const m = sel.match(/^([a-zA-Z][\w-]*)?((?:[.#][\w-]+|\[[\w-]+(?:="[^"]*")?\])*)$/);
  if (!m) throw new Error(`selector ${sel}`);
  if (m[1] && n.tagName !== m[1]) return false;
  for (const p of m[2].match(/[.#][\w-]+|\[[^\]]+\]/g) ?? []) {
    if (p[0] === '.' && !n.classList.contains(p.slice(1))) return false;
    if (p[0] === '#' && n.attrs.id !== p.slice(1)) return false;
    if (p[0] === '[') {
      const [, k, v] = p.match(/^\[([\w-]+)(?:="([^"]*)")?\]$/);
      if (!(k in n.attrs) || (v != null && n.attrs[k] !== v)) return false;
    }
  }
  return true;
}
function matchSelector(n, sel, scope) {
  const parts = sel.trim().split(/\s*(>)\s*|\s+/).filter(Boolean);
  // Right to left: the last compound is this node.
  const go = (node, i) => {
    if (!matchCompound(node, parts[i])) return false;
    if (i === 0) return true;
    if (parts[i - 1] === '>') { const p = node.parentNode; return !!p && p !== scope.parentNode && i - 2 >= 0 && go(p, i - 2); }
    for (let p = node.parentNode; p && p !== scope.parentNode; p = p.parentNode) if (go(p, i - 1)) return true;
    return false;
  };
  return go(n, parts.length - 1);
}

const fxFor = () => {
  const holds = [];
  return {
    holds,
    put: (el, prop, v) => { if (!el) throw new Error(`put ${prop} on nothing`); el.style[prop] = v; },
    putVar: (el, k, v) => { if (el) el.style[k] = v; },
    attr: (el, n, v) => { if (el) el.setAttribute(n, v); },
    span, mix, clamp, ease, park,
    hold: (ms) => holds.push(ms),
  };
};
const num = (s, re) => Number(String(s).match(re)?.[1] ?? NaN);

// ---------- the hole's frame and the camera ----------
test('axes: the green at the middle, play running up the board, turned by the yaw; nothing to go by gives none', () => {
  const { dh, ch } = hole1();
  const ax = holeAxes(ch, dh);
  assert.ok(ax);
  assert.deepEqual(ax.S(ax.O).map((v) => Math.round(v * 1e6) / 1e6 + 0), [0, 0]);
  // Straight up the board with no yaw: the tee straight below the green.
  const flat = holeAxes(ch, dh, { yaw: 0 });
  const tee0 = flat.S(dh.shots[0].start);
  assert.ok(near(tee0[0], 0, 0.5), `across ${tee0[0]}`);
  assert.ok(tee0[1] > 340 && tee0[1] < 380, `down ${tee0[1]}`);
  // Turned: the same distance away, off to one side, still below.
  const tee = ax.S(dh.shots[0].start);
  assert.ok(near(Math.hypot(...tee), Math.hypot(...tee0), 1e-6));
  assert.ok(near(Math.atan2(Math.abs(tee[0]), tee[1]), YAW, 1e-6), 'by the yaw');
  assert.ok(tee[1] > 0);
  // The map turns as a whole (lengths kept).
  const a = ax.S(at(-40, 160)), b = ax.S(at(32, 350)), a0 = flat.S(at(-40, 160)), b0 = flat.S(at(32, 350));
  assert.ok(near(Math.hypot(a[0] - b[0], a[1] - b[1]), Math.hypot(a0[0] - b0[0], a0[1] - b0[1]), 1e-6));
  // A green but no tee or shots: still drawn; nothing at all: none.
  assert.ok(holeAxes({ n: 9, par: 3, green: at(0, 0) }, { shots: [] }));
  assert.equal(holeAxes({ n: 9, par: 3 }, { shots: [] }), null);
  assert.equal(holeAxes(null, null), null);
});

test('fit and camera: the hole fills its frame at the opening tilt, heights stand up the board, towards overhead the far end stretches up', () => {
  const { dh, ch } = hole1();
  const ax = holeAxes(ch, dh);
  const pts = [ax.S(ch.tee), ax.S(ch.green), ...dh.shots.map((s) => ax.S(s.start))];
  const fit = fitHole(pts, HOLE_FRAME, { phi: PHI0 });
  const C = camera(fit, PHI0);
  for (const p of pts) {
    const [x, y] = C.at(...p);
    assert.ok(x >= HOLE_FRAME.x - 0.5 && x <= HOLE_FRAME.x + HOLE_FRAME.w + 0.5, `x ${x}`);
    assert.ok(y >= HOLE_FRAME.y - 0.5 && y <= HOLE_FRAME.y + HOLE_FRAME.h + 0.5, `y ${y}`);
  }
  // It fills the frame one way or the other.
  const xs = pts.map((p) => C.at(...p)[0]), ys = pts.map((p) => C.at(...p)[1]);
  assert.ok(Math.max(...ys) - Math.min(...ys) > HOLE_FRAME.h * 0.7 || Math.max(...xs) - Math.min(...xs) > HOLE_FRAME.w * 0.7);
  // Up in the air is up the board; the ground point under it doesn't move.
  const g = C.at(0, 0), up = C.at(0, 0, 10);
  assert.equal(up[0], g[0]);
  assert.ok(up[1] < g[1]);
  // The nearest row stays put as the view tilts; the far end comes down.
  const C1 = camera(fit, PHI1);
  const tee = ax.S(ch.tee);
  assert.ok(near(C1.at(...tee)[1], C.at(...tee)[1], 1e-6) || ax.S(ch.tee)[1] < fit.vT);
  assert.ok(C1.at(0, 0)[1] < C.at(0, 0)[1], 'the green further up, nearer overhead');
  // Scale limits; nothing to fit gives nothing.
  assert.equal(fitHole([[0, 0], [1, 1]], HOLE_FRAME, { kMax: 2 }).k, 2);
  assert.equal(fitHole([[0, 0], [5000, 5000]], HOLE_FRAME, { kMin: 0.3 }).k, 0.3);
  assert.equal(fitHole([null, [NaN, 1]], HOLE_FRAME), null);
});

test('ground box: the ground drawn covers the board box at its tilt', () => {
  const { dh, ch } = hole1();
  const ax = holeAxes(ch, dh);
  const fit = fitHole([ax.S(ch.tee), [0, 0]], HOLE_FRAME, { phi: PHI0 });
  const C = camera(fit, PHI0);
  const b = { x0: -40, x1: 640, top: -180, bottom: 1100 };
  const g = groundBox(fit, b, PHI0);
  assert.ok(near(C.at(g.u0, g.v0)[0], b.x0, 1e-6) && near(C.at(g.u1, g.v1)[0], b.x1, 1e-6));
  assert.ok(near(C.at(g.u0, g.v0)[1], b.top, 1e-6) && near(C.at(g.u1, g.v1)[1], b.bottom, 1e-6));
  // Tilted further back, the same box takes in more of the hole.
  const g1 = groundBox(fit, b, PHI1);
  assert.ok(g.v1 - g.v0 > g1.v1 - g1.v0);
  assert.ok(near(g.u1 - g.u0, g1.u1 - g1.u0), 'and the same across');
});

// ---------- the shots in the air ----------
test('flight: a ball peaks late and lands at the end of its carry; drives fly higher than wedges, chips stay low and run', () => {
  assert.equal(loft(0), 0); assert.equal(loft(1), 0);
  assert.ok(near(loft(0.6), 1, 1e-4), 'peaks at 1, 60% of the way');
  assert.ok(loft(0.5) < 1 && loft(0.7) < 1);
  assert.ok(loft(0.9) < loft(0.3), 'falls more steeply than it climbs');
  assert.ok(flight(230).H > flight(120).H && flight(120).H > flight(40).H && flight(40).H > flight(8).H);
  assert.ok(flight(400).H <= 42);
  assert.ok(flight(15).carry < flight(60).carry && flight(60).carry < flight(200).carry);
  for (const f of [airEase, rollEase]) { assert.equal(f(0), 0); assert.equal(f(1), 1); assert.ok(f(0.5) > 0.5); }
});

test('replay: the shots in order, each flying when the last has stopped, then the roll into the cup; a long hole is squeezed to the cap', () => {
  const { dh, ch } = hole1();
  const ax = holeAxes(ch, dh);
  const pin = ax.S(ch.green);
  const plan = replayPlan(dh, ax, { pin });
  assert.equal(plan.shots.length, 2);
  assert.deepEqual(plan.shots.map((s) => s.club), ['Dr', '8i']);
  let last = -1;
  for (const s of plan.shots) {
    assert.ok(s.ts > last && s.ts < s.tl && s.tl <= s.te, `${s.ts} ${s.tl} ${s.te}`);
    last = s.te;
    // Lands on the line from its start to where it stopped.
    const cross = (s.gL[0] - s.g0[0]) * (s.g1[1] - s.g0[1]) - (s.gL[1] - s.g0[1]) * (s.g1[0] - s.g0[0]);
    assert.ok(Math.abs(cross) < 1e-6);
  }
  assert.ok(plan.shots[0].H > plan.shots[1].H, 'the drive flies higher');
  assert.ok(plan.shots[0].fly > plan.shots[1].fly, 'and longer');
  assert.ok(plan.cup && plan.cup.ts > last && plan.cup.putts === 2);
  assert.ok(plan.total > plan.cup.te && plan.total <= REPLAY.max);
  // No pin, or a hole not finished: no roll into the cup.
  assert.equal(replayPlan(dh, ax).cup, null);
  assert.equal(replayPlan({ ...dh, complete: false }, ax, { pin }).cup, null);
  // Eight long shots still fit the cap, in order.
  const many = { ...dh, shots: Array.from({ length: 8 }, (_, i) => ({ index: i, club: 'Dr', start: at(0, i * 40), end: at(0, i * 40 + 230) })) };
  const p8 = replayPlan(many, ax, { pin });
  assert.ok(p8.total <= REPLAY.max + 1e-6);
  assert.ok(p8.shots.every((s, i) => i === 0 || s.ts >= p8.shots[i - 1].te));
  // No shots: nothing to play.
  assert.deepEqual(replayPlan({ shots: [] }, ax, { pin }), { shots: [], cup: null, total: 0 });
});

test('tags: none on another, on the flag or off the phone; the putts can drop under the cup; a crowded one is left out', () => {
  const items = [
    { x: 300, y: 400, text: 'Dr · 231 m', pref: 1 },
    { x: 300, y: 405, text: '8i · 120 m', pref: 1 },  // on the first one's right: goes left
    { x: 300, y: 402, text: '9i · 110 m', pref: 1 },  // both sides taken
    null,
    { x: 120, y: 600, text: 'LW · 25 m', pref: -1 },  // would run off the left: goes right
  ];
  const lay = tagLayout(items);
  assert.equal(lay.length, 5);
  assert.equal(lay[0].show && lay[0].side, 1);
  assert.equal(lay[1].show && lay[1].side, -1);
  assert.equal(lay[2].show, false);
  assert.equal(lay[3].show, false);
  assert.equal(lay[4].show && lay[4].side, 1);
  const shown = lay.map((l, i) => (l.show ? [l.x0, items[i].y + l.dy - 10, l.x0 + l.w, items[i].y + l.dy + 10] : null)).filter(Boolean);
  for (const [a, b] of shown.flatMap((x, i) => shown.slice(i + 1).map((y) => [x, y]))) assert.ok(a[2] < b[0] || b[2] < a[0] || a[3] < b[1] || b[3] < a[1], 'no overlap');
  for (const b of shown) assert.ok(b[0] >= 104 && b[2] <= 496);
  for (const [l, it] of lay.map((l, i) => [l, items[i]]).filter(([l]) => l.show)) assert.ok(near(l.w, tagWidth(it.text)));
  // Kept off the flag; the putts' tag tries lower down when its sides are taken.
  const flag = [300, 330, 340, 360];
  assert.equal(tagLayout([{ x: 296, y: 345, text: 'Holed', pref: 1 }], { avoid: [flag] })[0].side, -1);
  const putts = tagLayout([{ x: 300, y: 400, text: 'Dr · 231 m', pref: 1 }, { x: 300, y: 400, text: 'Dr · 231 m', pref: -1 }, { x: 300, y: 400, text: '2 putts', pref: 1, dys: [0, 24, 48] }]);
  assert.equal(putts[2].show, true);
  assert.equal(putts[2].dy, 24);
  assert.equal(puttWord(1), '1 putt'); assert.equal(puttWord(3), '3 putts'); assert.equal(puttWord(0), 'Holed');
});

test('dive: the two greens sit on each other all the way, at the same size; it starts as the hole and ends as the green', () => {
  const link = { aX: 330, aY: 210, bX: 296, bY: 505, z: 6.2 };
  for (const e of [0, 0.1, 0.35, 0.5, 0.8, 1]) {
    const { a, b } = dive(link, e);
    assert.ok(near(link.aX + a.dx, link.bX + b.dx, 1e-9) && near(link.aY + a.dy, link.bY + b.dy, 1e-9), `green apart at ${e}`);
    assert.ok(near(a.s / b.s, link.z, 1e-9), 'same size');
  }
  const same = (m, want) => assert.ok(Object.keys(want).every((k) => near(m[k], want[k], 1e-12)), JSON.stringify(m));
  same(dive(link, 0).a, { dx: 0, dy: 0, s: 1 });
  same(dive(link, 0).b, { dx: link.aX - link.bX, dy: link.aY - link.bY, s: 1 / link.z });
  same(dive(link, 1).a, { dx: link.bX - link.aX, dy: link.bY - link.aY, s: link.z });
  same(dive(link, 1).b, { dx: 0, dy: 0, s: 1 });
  // Before the hole has been placed: nothing moves.
  assert.deepEqual(dive({ aX: null, bX: 1, z: 3 }, 0.5).a.dx, 0);
});

// ---------- the putts ----------
test('putts: each from its spot to the next and the last into the cup, longer ones rolling longer, the approach dropping in first', () => {
  const { dh, ch, hs, from } = hole1();
  const ax = holeAxes(ch, dh);
  const P = puttPlan({ hs, ch, dh, axes: ax, from });
  assert.equal(P.count, 2);
  assert.equal(P.putts.length, 2);
  assert.deepEqual(P.putts.map((p) => p.n), [1, 2]);
  assert.deepEqual(P.putts[0].b, P.putts[1].a);
  assert.deepEqual(P.putts[1].b, P.pin);
  assert.ok(P.putts[1].last && !P.putts[0].last);
  assert.ok(P.drop && P.drop.te <= P.putts[0].ts);
  assert.ok(P.putts[0].te <= P.putts[1].ts);
  assert.ok(P.holed && P.sink === P.putts[1].te && P.total > P.sink);
  // A longer putt takes longer.
  const len = (p) => Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]);
  const [p1, p2] = P.putts;
  assert.equal(len(p1) > len(p2), p1.te - p1.ts > p2.te - p2.ts);
  // Three putts saved in the tray: three, numbered.
  const line = { pin: ch.green, pinSource: 'player', putts: [{ ...at(4, 348), source: 'tracker' }, { ...at(13, 362), source: 'tracker' }, { lat: null, lon: null, source: 'estimate' }] };
  const P3 = puttPlan({ hs: { ...hs, putts: 3, puttLine: line }, ch, dh, axes: ax, from });
  assert.equal(P3.putts.length, 3);
  assert.ok(P3.putts.every((p, i) => i === 0 || p.ts >= P3.putts[i - 1].te));
  // No putts on the green yet: nothing rolls, nothing is holed.
  const P0 = puttPlan({ hs: { putts: null }, ch, dh: { ...dh, putts: null, complete: false }, axes: ax, from });
  assert.equal(P0.putts.length, 0);
  assert.equal(P0.holed, false);
});

// ---------- the stage ----------
test('stage: both scenes and the haze; the hole and the green each fit their frames; credits for what shows; nothing to draw gives a blank stage', () => {
  const { c, dh, ch, hs, from } = hole1();
  const st = reviewStage({ course: c, ch, dh, hs, from });
  assert.equal(st.blank, false);
  assert.deepEqual([...st.html.matchAll(/data-scene="(\w+)"/g)].map((m) => m[1]), ['hole', 'green']);
  assert.match(st.html, /class="rw-sky"/);
  assert.ok(finite(st.html));
  assert.equal(st.shots, 2);
  assert.ok(st.replayMs > REPLAY.start && st.replayMs <= REPLAY.start + REPLAY.max);
  assert.equal(st.osm, true);
  assert.equal(st.qld, false, 'no heights saved');
  // The green close up: more board units a metre than the hole, its outline
  // in its frame at its tilt.
  assert.ok(st.fits.green.k > st.fits.hole.k * 3);
  const ax = holeAxes(ch, dh), Cg = camera(st.fits.green, PHI1);
  for (const q of previewRing(ch.shape.polygon)) {
    const [x, y] = Cg.at(...ax.S(q));
    assert.ok(x >= GREEN_FRAME.x - 0.5 && x <= GREEN_FRAME.x + GREEN_FRAME.w + 0.5 && y >= GREEN_FRAME.y - 0.5 && y <= GREEN_FRAME.y + GREEN_FRAME.h + 0.5, `${x} ${y}`);
  }
  assert.ok(near(st.link.z, st.fits.green.k / st.fits.hole.k));
  // The other hole's green is drawn too, as a neighbour.
  assert.match(st.html, /rw-green2/);
  // Two shot arcs, two dots; this green, its fringe and mowing; the flag twice (one each).
  const root = parse(st.html);
  assert.equal(root.querySelectorAll('.rw-sh').length, 2);
  assert.equal(root.querySelectorAll('.rw-dot').length, 2);
  assert.equal(root.querySelectorAll('.rw-green').length >= 2, true);
  assert.equal(root.querySelectorAll('i.rw-flag').length, 2);
  // Nothing to place the hole by: two empty scenes, no credits.
  const blank = reviewStage({ course: { holes: [] }, ch: { n: 1, par: 4 }, dh: { hole: 1, par: 4, shots: [] } });
  assert.equal(blank.blank, true);
  assert.deepEqual([...blank.html.matchAll(/data-scene="(\w+)"/g)].map((m) => m[1]), ['hole', 'green']);
  assert.equal(blank.osm || blank.qld, false);
  blank.replay(); blank.setPutts({});
  // A hole with a green but no shots: the hole drawn, nothing to replay.
  const noShots = reviewStage({ course: c, ch, dh: { ...dh, shots: [] }, hs });
  assert.equal(noShots.blank, false);
  assert.equal(noShots.shots, 0);
  assert.equal(noShots.replayMs, 0);
});

test('hole scene: the replay flies each shot in turn and holds frames while it plays; the view tilts as you read; the dive grows it about its green', () => {
  const { c, dh, ch, hs, from } = hole1();
  const st = reviewStage({ course: c, ch, dh, hs, from });
  const el = parse(st.html).children.find((n) => n.attrs['data-scene'] === 'hole');
  const fx = fxFor();
  const plan = st.plan;
  const upd = (info) => st.scenes.hole.update(el, fx, { p: HOLE_PARK.still, intro: 1, leave: 0, ...info });
  // Before the replay: the ball waits on the tee.
  assert.equal(upd({ since: 200 }), true);
  const ball = el.querySelector('.rw-ball');
  assert.equal(ball.style.opacity, '1');
  const teeX = Number(ball.attrs.cx);
  // Mid-flight of the drive: up off the ground, its arc part drawn.
  upd({ since: REPLAY.start + plan.shots[0].ts + plan.shots[0].fly * 0.6 });
  const arc = el.querySelectorAll('.rw-sh')[0].querySelector('.rw-arc');
  const L = num(arc.style.strokeDasharray, /^([\d.]+)/);
  const off = Number(arc.style.strokeDashoffset);
  assert.ok(off > 0 && off < L, `part drawn ${off} of ${L}`);
  assert.notEqual(Number(ball.attrs.cx), teeX);
  // All played: every arc whole, both dots up, the ball gone into the cup, nothing to hold for.
  assert.equal(upd({ since: REPLAY.start + plan.total + 800 }), false);
  // (The dash runs 2 past the arc's end, so its round cap is never cut.)
  const whole = (sh) => Number(sh.querySelector('.rw-arc').style.strokeDashoffset) <= 2.05;
  for (const sh of el.querySelectorAll('.rw-sh')) assert.ok(whole(sh));
  for (const d of el.querySelectorAll('.rw-dot')) assert.doesNotMatch(d.attrs.transform, /scale/);
  assert.equal(ball.style.opacity, '0');
  // Reading down: the ground flattens towards PHI1.
  upd({ p: 0.4, since: 1e6 });
  const s0 = num(el.querySelector('.rw-ground').style.transform, /scaleY\(([\d.]+)\)/);
  upd({ p: 2, since: 1e6 });
  const s1 = num(el.querySelector('.rw-ground').style.transform, /scaleY\(([\d.]+)\)/);
  assert.ok(near(s0, Math.cos(PHI0), 1e-3) && near(s1, Math.cos(PHI1), 1e-3));
  // The dive: grows by z about its green, its shots and tags faded out.
  upd({ p: 2, since: 1e6, leave: 1 });
  const cam = el.querySelector('.rw-cam');
  assert.ok(near(num(cam.style.transform, /scale\(([\d.]+)\)/), st.link.z, 1e-3));
  assert.equal(el.querySelector('.rw-air').style.opacity, '0.000');
  // Replay again: holds frames for it.
  st.replay();
  assert.equal(upd({ since: 2e6 }), true);
  assert.ok(fx.holds.at(-1) >= plan.total);
  // Reduce Motion: everything drawn where the page opens, nothing playing.
  const still = parse(st.html).children.find((n) => n.attrs['data-scene'] === 'hole');
  assert.equal(st.scenes.hole.update(still, fx, { p: 0.2, still: true, since: 1e9, leave: 0 }), false);
  for (const sh of still.querySelectorAll('.rw-sh')) assert.ok(whole(sh));
  assert.ok(near(num(still.querySelector('.rw-ground').style.transform, /scaleY\(([\d.]+)\)/), Math.cos(PHI0), 1e-3));
});

test('green scene: comes in shrunk onto the hole\'s green, the putts roll once its section is in and stop holding frames when done; edits redraw it, even before it shows', () => {
  const { c, dh, ch, hs, from } = hole1();
  const st = reviewStage({ course: c, ch, dh, hs, from });
  const els = parse(st.html).children;
  const A = els.find((n) => n.attrs['data-scene'] === 'hole'), B = els.find((n) => n.attrs['data-scene'] === 'green');
  const fx = fxFor();
  // The hole places its green for the dive, then the green comes in.
  st.scenes.hole.update(A, fx, { p: 1.2, since: 1e6, leave: 0.4 });
  st.scenes.green.update(B, fx, { p: -0.3, since: 1e6, arrive: 0.4 });
  const cam = B.querySelector('.rw-cam');
  assert.ok(near(num(cam.style.transform, /scale\(([\d.]+)\)/), st.link.z ** -0.6, 1e-3), cam.style.transform);
  assert.ok(Number(B.querySelector('.rw-air').style.opacity) < 0.05, 'its putts come in at the end');
  // In: full size, putts not started until the section is in.
  assert.equal(st.scenes.green.update(B, fx, { p: -0.01, since: 2e6, arrive: 1 }), false);
  assert.doesNotMatch(cam.style.transform, /scale/);
  // Section in: they start, and hold frames while they play.
  assert.equal(st.scenes.green.update(B, fx, { p: PUTTS_AT, since: 3e6, arrive: 1 }), true);
  assert.ok(fx.holds.at(-1) >= st.puttPlan().total);
  const P = st.puttPlan();
  assert.equal(st.scenes.green.update(B, fx, { p: 0.1, since: 3e6 + P.putts[0].ts + 200, arrive: 1 }), true);
  const ball = B.querySelector('.rw-ball');
  assert.equal(ball.style.opacity, '1');
  // Done: holed, the ball gone, both lines whole.
  assert.equal(st.scenes.green.update(B, fx, { p: 0.1, since: 3e6 + P.total + 10, arrive: 1 }), false);
  assert.equal(ball.style.opacity, '0');
  for (const l of B.querySelectorAll('.rw-pl')) assert.doesNotMatch(l.style.strokeDasharray, /^0(\.0)? /);
  // A third putt added in the tray before the green has ever been drawn: no
  // error, and three putts once it is.
  const st2 = reviewStage({ course: c, ch, dh, hs, from });
  const B2 = parse(st2.html).children.find((n) => n.attrs['data-scene'] === 'green');
  const A2 = parse(st2.html).children.find((n) => n.attrs['data-scene'] === 'hole');
  st2.scenes.hole.update(A2, fx, { p: 0.35, since: 1e6 });
  st2.setPutts({ ...hs, putts: 3 });
  assert.doesNotThrow(() => st2.scenes.green.update(B2, fx, { p: 0.1, since: 4e6, arrive: 1 }));
  assert.equal(B2.querySelectorAll('.rw-pl').length, 3);
  // The hole's tag at the cup says so too.
  const tag = A2.querySelector('.rw-tag.putts');
  assert.ok(tag);
  assert.equal(tag.querySelector('text').textContent, '3 putts');
  assert.ok(near(Number(tag.querySelector('rect').attrs.width), tagWidth('3 putts')));
  // And again once it is showing.
  st2.setPutts({ ...hs, putts: 1 });
  st2.scenes.green.update(B2, fx, { p: 0.1, since: 4e6 + 10, arrive: 1 });
  assert.equal(B2.querySelectorAll('.rw-pl').length, 1);
  // Reduce Motion: the putts drawn, sitting where they'd play.
  const B3 = parse(st.html).children.find((n) => n.attrs['data-scene'] === 'green');
  assert.equal(st.scenes.green.update(B3, fx, { p: 0.2, still: true, since: 1e9, arrive: 1 }), false);
  const lift = num(B3.querySelector('.rw-cam').style.transform, /translate3d\([-\d.]+%, ([-\d.]+)%/);
  assert.ok(near(lift, (-park(GREEN_PARK.still - GREEN_PARK.lead, GREEN_PARK.rate) * 100), 0.15), `${lift}`);
});

test('ground: the course round the hole in the box, this green mown and fringed, an estimated fairway where none is mapped, edges feathered when asked', () => {
  const { c, dh, ch } = hole1();
  const ax = holeAxes(ch, dh);
  const fit = fitHole([ax.S(ch.tee), [0, 0]], HOLE_FRAME, { phi: PHI0 });
  const box = groundBox(fit, { x0: -40, x1: 640, top: -180, bottom: 1100 }, PHI0);
  const g = groundSvg({ course: c, ch, axes: ax, fit, id: 't', box });
  assert.ok(finite(g.svg));
  assert.equal(g.osm, true);
  for (const k of ['rw-fw', 'rw-sand', 'rw-water', 'rw-fringe', 'rw-green', 'rw-mow']) assert.match(g.svg, new RegExp(`class="[^"]*${k}`), k);
  assert.doesNotMatch(g.svg, /<mask/);
  const bare = { ...ch, features: { line: ch.features.line } };
  const est = groundSvg({ course: { holes: [bare] }, ch: bare, axes: ax, fit, id: 't', box });
  assert.match(est.svg, /rw-fw[^"]*est/);
  const fe = groundSvg({ course: c, ch, axes: ax, fit, id: 't', box, feather: 40 });
  assert.match(fe.svg, /<mask/);
});

test('woods: a treetop that runs over the pattern\'s edge comes back in at the other side, so a big wood has no seams', () => {
  const W = 28, H = 32;
  const out = wrapTrees([[3, 4, 3.2], [15, 10, 3.3], [26, 4, 2.9], [25, 30, 3.3]], W, H);
  const at = (x, y) => out.filter((t) => t[0] === x && t[1] === y).length;
  assert.equal(at(15, 10), 1, 'inside: once');
  assert.equal(at(31, 4), 1, 'over the left edge: again past the right');
  assert.equal(at(-2, 4), 1, 'over the right edge: again before the left');
  assert.equal(at(-3, -2) + at(25, -2) + at(-3, 30), 3, 'over a corner: three more');
  // Every part of every treetop inside the patch is drawn by one of them.
  for (const [x, y, r] of out) assert.ok(x + r * 1.35 > 0 && x - r < W && y + r * 1.35 > 0 && y - r < H, 'each copy reaches into the patch');
});

test('woods: the holes\' woods are drawn as one, so where one hole\'s box cut a wood no line runs through the next hole\'s trees', () => {
  const { c, dh, ch } = hole1();
  // Hole 2 keeps the same wood, cut to its own box and wound the other way;
  // hole 1's has a clearing, wound the same way as its wood.
  c.holes[1].features.woods = [[pair(-60, 300), pair(-60, 520), pair(-48, 520), pair(-48, 300)]];
  ch.features.clearings = [[pair(-57, 100), pair(-51, 100), pair(-51, 140), pair(-57, 140)]];
  const ax = holeAxes(ch, dh);
  const fit = fitHole([ax.S(ch.tee), [0, 0]], HOLE_FRAME, { phi: PHI0 });
  const box = groundBox(fit, { x0: -40, x1: 640, top: -180, bottom: 1100 }, PHI0);
  const { svg } = groundSvg({ course: c, ch, axes: ax, fit, id: 't', box });
  const count = (re) => (svg.match(re) ?? []).length;
  assert.equal(count(/class="ht-wood"/g), 1, 'one fill');
  assert.equal(count(/class="ht-wood-edge[^"]*"/g), 1, 'one edge');
  // The edge goes under the fill, which hides it inside the woods.
  assert.ok(svg.indexOf('ht-edge-under') < svg.indexOf('class="ht-wood"'));
  assert.doesNotMatch(svg, /ht-wood[^>]*evenodd/);
  // Woods wind one way and the clearing the other (filled nonzero).
  const d = svg.match(/<path d="([^"]*)" class="ht-wood"/)[1];
  const wind = d.split('M').filter(Boolean).map((sub) => {
    const p = [...sub.matchAll(/Q(-?[\d.]+),(-?[\d.]+)/g)].map((m) => [+m[1], +m[2]]);
    let a = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += (p[j][0] - p[i][0]) * (p[j][1] + p[i][1]);
    return Math.sign(a);
  });
  assert.equal(wind.length, 3, 'both woods and the clearing');
  assert.equal(wind[0], wind[1]);
  assert.equal(wind[2], -wind[0]);
  // One hole on its own (the hole tiles) is drawn as before.
  const one = treeLayer({ woods: ch.features.woods }, ax.S);
  assert.match(one, /class="ht-wood" fill-rule="evenodd"/);
  assert.ok(one.lastIndexOf('ht-wood-edge') > one.lastIndexOf('url(#'), 'edge on top');
});

// ---------- the page ----------
test('page: the review and its motion load without a browser, keep the scorecard\'s hole tiles, and the service worker keeps their files', () => {
  for (const f of [reviewView, holeThumb, holeGrid, mountReviewFx, reviewOpening]) assert.equal(typeof f, 'function');
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  for (const f of ['./js/reviewfx.js', './js/views/reviewart.js', './js/views/review.js']) assert.ok(sw.includes(`'${f}'`), `${f} is cached`);
  const config = readFileSync(new URL('../js/config.js', import.meta.url), 'utf8');
  assert.equal(sw.match(/VERSION = 'v([\d.]+)'/)[1], config.match(/APP_VERSION = '([\d.]+)'/)[1]);
  const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  assert.match(app, /review\\\/\(\\d\+\)/);
  // The scorecard still draws its hole tiles from here.
  const { c, d } = hole1();
  assert.match(holeGrid('r1', d, c), /class="hole-grid"/);
});

test('engine: a scene that asks to hold keeps frames coming past the first 20 seconds; one that doesn\'t settle comes in at its own size', () => {
  const keys = ['innerHeight', 'scrollY', 'requestAnimationFrame', 'cancelAnimationFrame', 'addEventListener', 'removeEventListener', 'document', 'Element'];
  const saved = Object.fromEntries(keys.map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  const queue = [], warned = [];
  const warn = console.warn;
  console.warn = (...a) => warned.push(a.join(' '));
  for (const [k, v] of Object.entries({
    innerHeight: 800, scrollY: 0,
    requestAnimationFrame: (f) => { queue.push(f); return queue.length; }, cancelAnimationFrame: () => {},
    addEventListener: () => {}, removeEventListener: () => {},
    document: { addEventListener() {}, removeEventListener() {}, hidden: false },
    Element: class { animate() { return {}; } },
  })) Object.defineProperty(globalThis, k, { value: v, writable: true, configurable: true });
  let fx = null;
  try {
    const root = new Node('div');
    root.innerHTML = '<div class="fx-stage"><div class="scn" data-scene="a"></div><div class="scn" data-scene="b"></div></div><section class="pg"><div data-grp="a"></div><div data-grp="b"></div></section>';
    const [ga, gb] = root.querySelectorAll('[data-grp]');
    ga.box = { top: 0, h: 1800 }; gb.box = { top: 1800, h: 1500 };
    let want = 0;
    const scenes = {
      a: { sinks: false, update(el, k) { if (want) { k.hold(want); want = 0; } return true; } },
      b: { sinks: false, settles: false, update() { return false; } },
    };
    fx = mountScrollFx(root, { page: '.pg', scenes, head: null, nav: null });
    const t0 = performance.now();
    const step = (t) => { const f = queue.shift(); assert.ok(f, 'a frame was asked for'); f(t); };
    // Playing by itself: frames keep coming for the first 20 seconds...
    step(t0 + 2000);
    assert.equal(queue.length, 1);
    // ...but not after.
    step(t0 + 25000);
    assert.equal(queue.length, 0);
    // Asked to hold (a replay later on): they keep coming.
    want = 30000;
    fx.refresh();
    step(t0 + 25000);
    assert.equal(queue.length, 1, 'held');
    // The green's scene comes in over the hole's at its own size (it does its own move).
    const [sa, sb] = root.querySelectorAll('.scn');
    globalThis.scrollY = 1300;
    fx.refresh();
    assert.equal(sb.style.visibility, 'visible');
    assert.ok(Number(sb.style.opacity) > 0 && Number(sb.style.opacity) < 1);
    assert.match(sb.style.transform, /scale\(1\.0000\)/);
    // Others still settle from a little closer.
    scenes.b.settles = true;
    fx.refresh();
    assert.ok(num(sb.style.transform, /scale\(([\d.]+)\)/) > 1.001, sb.style.transform);
    // Neither sinks back as the next covers it.
    assert.match(sa.style.transform, /translate3d\(0, 0\.00%, 0\)/);
    assert.deepEqual(warned, []);
  } finally {
    fx?.destroy();
    console.warn = warn;
    for (const k of keys) { if (saved[k]) Object.defineProperty(globalThis, k, saved[k]); else delete globalThis[k]; }
  }
});

// ---------- styles ----------
test('styles: the review\'s classes are its own, not ones other pages style bare', () => {
  const css = readFileSync(new URL('../css/app.css', import.meta.url), 'utf8');
  const start = css.indexOf('the hole review: the hole as a model');
  assert.ok(start > 0);
  const block = css.slice(start), before = css.slice(0, start);
  assert.ok(block.length > 2000);
  // Class names in the page's and the scenes' markup.
  const src = ['../js/views/review.js', '../js/views/reviewart.js'].map((f) => readFileSync(new URL(f, import.meta.url), 'utf8')).join('\n');
  const used = new Set();
  for (const m of src.matchAll(/class="([^"]*)"/g)) for (const t of m[1].replace(/\$\{[^}]*\}/g, ' ').split(/\s+/)) if (/^[a-z][\w-]*$/.test(t)) used.add(t);
  for (const m of src.matchAll(/\? '\s([a-z][\w-]*)'/g)) used.add(m[1]);
  // Shared on purpose: the scene board, the engine's, the hero titles, the
  // score shapes, the back pill, the map, the icons, the empty note.
  const shared = new Set(['scn', 'scn-art', 'ly', 'mv', 'flag', 'fx-stage', 'fx-cap', 'fx-slide', 'fx-body', 'grp-hero', 'grp-title', 'grp-tag', 'sc-mark', 'pr-back', 'map', 'map-off', 'ic', 'empty', 'page', 'hole-grid']);
  const own = [...used].filter((t) => !/^(rv|rw|rvs|ht)-?/.test(t) && !shared.has(t));
  for (const t of own) {
    // A rule elsewhere that starts with this class alone would style it here.
    assert.doesNotMatch(before, new RegExp(`(^|[},]\\s*)\\.${t}(?![\\w.-])`, 'm'), `.${t} is styled bare elsewhere`);
  }
  // And the block itself styles none of the other pages' classes bare.
  for (const bare of ['cp-[\\w-]+', 'tr-[\\w-]+', 'shaft', 'blade', 'map', 'flag', 'pt', 'ring', 'tile', 'meter', 'cup', 'dot', 'ic']) {
    assert.doesNotMatch(block, new RegExp(`(^|[},]\\s*)\\.${bare}\\s*[{,:]`, 'm'), `.${bare} reused`);
  }
});

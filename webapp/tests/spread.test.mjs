// Each club's shot spread (0.33.0): which shots count, the line each was hit
// along, left/right and long/short, wild shots and the 4-in-5 oval.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fromLocal } from '../js/geo.js';
import { deriveRound } from '../js/stats.js';
import {
  spreadPoints, clubSpread, bagSpread, ovalFor, inOval, fences, straightest, clubFamily, outOfReach, landed, MIN_OVAL,
} from '../js/spread.js';

const O = { lat: -27.4433, lon: 152.9615 };
const at = (x, y) => fromLocal(O, { x, y }); // x east, y north, metres
const near = (a, b, tol = 0.6) => Math.abs(a - b) <= tol;

// A straight par 4 north, a par 3 north, and a par 5 that turns right.
const COURSE = {
  id: 'c', name: 'Test', holes: [
    { n: 1, par: 4, tee: at(0, 0), green: at(0, 360) },
    { n: 2, par: 3, tee: at(200, 0), green: at(200, 150) },
    { n: 3, par: 5, tee: at(400, 0), green: at(650, 250),
      features: { line: [[at(400, 0).lat, at(400, 0).lon], [at(400, 250).lat, at(400, 250).lon], [at(650, 250).lat, at(650, 250).lon]] } },
  ],
};

let seq = 0;
// shots: [[x, y, club, extra?]] for one hole.
const holeShots = (hole, list) => list.map(([x, y, club, extra = {}]) => ({ id: `s${++seq}`, hole, seq, ...at(x, y), club, ...extra }));
function item(holes, shots, i = 0) {
  const round = { id: `r${i}`, courseId: 'c', date: `2026-10-${String(i + 1).padStart(2, '0')}`, holeList: [1, 2, 3], holes };
  return { round, course: COURSE, r: deriveRound(COURSE, round, shots) };
}

test('a drive with nothing aimed at goes by the line of play: right is positive', () => {
  const shots = [
    ...holeShots(1, [[8, 0, 'Dr'], [8, 230, '8i']]),
  ];
  // The 8i finished on the green (marked), so the drive's finish is real.
  const pts = spreadPoints([item({ 1: { putts: 2, greenPos: at(3, 352) } }, shots)]);
  const dr = pts.find((p) => p.club === 'Dr');
  assert.equal(dr.kind, 'line');
  // Teed up 8 m right of the line and hit straight: 8 m right of the middle.
  assert.ok(near(dr.x, 8), `right of the line: ${dr.x}`);
  assert.equal(dr.aimed, false);
  const left = spreadPoints([item({ 1: { putts: 2, greenPos: at(3, 352) } }, holeShots(1, [[0, 0, 'Dr'], [-15, 225, '8i']]))]).find((p) => p.club === 'Dr');
  assert.ok(near(left.x, -15, 1), `15 m left: ${left.x}`);
});

test('long and short: against the target in reach, else against the club\'s usual distance', () => {
  // Three 7i approaches at the par 3's green from 150 m (in reach), and
  // three 7i layups on the par 5 (nothing aimed at: against the usual).
  const items = [0, 1, 2].map((i) => {
    const s = [
      ...holeShots(2, [[200, 0, '7i'], [200 + [4, -6, 0][i], 150 + [-10, 5, -3][i], 'SW']]),
      ...holeShots(3, [[400, 0, 'Dr'], [400, 220, '7i'], [400 + [2, 5, -4][i], 220 + [140, 130, 135][i], 'PW']]),
    ];
    return item({ 2: { putts: 2, greenPos: at(200, 151) }, 3: { putts: 2, greenPos: at(651, 249) } }, s, i);
  });
  const pts = spreadPoints(items).filter((p) => p.club === '7i');
  const at3 = pts.filter((p) => p.hole === 2), lay = pts.filter((p) => p.hole === 3);
  assert.equal(at3.length, 3);
  for (const [k, p] of at3.entries()) {
    assert.equal(p.kind, 'green');
    assert.equal(p.aimed, true);
    assert.ok(near(p.y, [-10, 5, -3][k], 0.7), `short or long of the green: ${p.y}`);
    assert.ok(near(p.x, [4, -6, 0][k], 0.7), `left or right: ${p.x}`);
  }
  // The layups went 140, 130 and 135 (near enough, a little sideways); the
  // usual of all six 7i shots is the middle of 150, 145, 147, 140, 130, 135.
  for (const p of lay) {
    assert.equal(p.kind, 'line');
    assert.equal(p.aimed, false);
    assert.ok(near(p.y, p.flat - p.usual, 1e-9));
  }
  assert.ok(near(lay[0].usual, 141, 2), `usual ${lay[0].usual}`);
});

test('the flag when the pin was placed or pressed, else the green\'s middle', () => {
  const shots = holeShots(2, [[200, 0, '8i'], [200, 160, 'SW']]);
  const pin = at(195, 140);
  const byPress = spreadPoints([item({ 2: { putts: 1, greenPos: at(200, 150), pinMark: { ...pin, time: 1 } } }, shots)]).find((p) => p.club === '8i');
  assert.equal(byPress.kind, 'flag');
  // Finished 20 m past the flag and 5 m right of the line to it (near enough).
  assert.ok(near(byPress.y, 20, 1), `past the flag: ${byPress.y}`);
  assert.ok(byPress.x > 3, `right of the flag: ${byPress.x}`);
  const placed = spreadPoints([item({ 2: { putts: 1, puttLine: { pin, pinSource: 'player', putts: [{ ...at(200, 150), source: 'player' }], edited: true } } }, shots)]).find((p) => p.club === '8i');
  assert.equal(placed.kind, 'flag');
  const guessed = spreadPoints([item({ 2: { putts: 1, puttLine: { pin, pinSource: 'default', putts: [{ ...at(200, 150), source: 'player' }], edited: true } } }, shots)]).find((p) => p.club === '8i');
  assert.equal(guessed.kind, 'green', 'a pin left where it was guessed is not the flag');
  assert.ok(near(guessed.y, 10, 0.7));
});

test('a tapped target and the aim circle give the line, and the depth when it was for that club', () => {
  const tapped = holeShots(1, [[0, 0, 'Dr', { target: at(10, 240) }], [0, 250, '9i']]);
  const t = spreadPoints([item({ 1: { putts: 2, greenPos: at(0, 358) } }, tapped)]).find((p) => p.club === 'Dr');
  assert.equal(t.kind, 'tapped');
  assert.equal(t.aimed, true);
  assert.ok(t.x < -9, `left of the tapped line: ${t.x}`);
  assert.ok(near(t.y, 9.8, 1), `past the tapped spot: ${t.y}`);

  const time = Date.parse('2026-10-01T22:00:00Z');
  const shots = holeShots(1, [[0, 0, 'Dr', { time }], [12, 225, '9i', { time: time + 300000 }]]);
  const aim = (club) => ({ 1: { putts: 2, greenPos: at(0, 358), aims: [{ from: at(0, 1), spot: at(-10, 230), club, r: 20, time: time - 30000, by: 'auto' }] } });
  const same = spreadPoints([item(aim('Dr'), shots)]).find((p) => p.club === 'Dr');
  assert.equal(same.kind, 'aim');
  assert.equal(same.aimed, true);
  assert.ok(same.x > 20, `well right of the aim: ${same.x}`);
  assert.ok(near(same.y, -5, 1.5), `a little short of the aim's spot: ${same.y}`);
  const other = spreadPoints([item(aim('3W'), shots)]).find((p) => p.club === 'Dr');
  assert.equal(other.kind, 'aim');
  assert.equal(other.aimed, false, 'planned for another club: depth against the usual');
});

test('a target out of the club\'s reach goes against its usual distance', () => {
  assert.equal(outOfReach(150, 136), false);
  assert.equal(outOfReach(170, 136), true);
  // 9i (usual 115) at a green 200 m away: a layup in all but name.
  const items = [0, 1, 2, 3, 4].map((i) => item({ 2: { putts: 2, greenPos: at(200, 152) } },
    holeShots(2, [[200, -50, '9i'], [200 + i, 64 + i * 2, 'GW']]), i));
  const p = spreadPoints(items).filter((q) => q.club === '9i');
  assert.ok(p.every((q) => q.kind === 'green' && !q.aimed));
  assert.ok(near(p[2].y, 0, 0.6), 'the middle one went the usual distance');
});

test('only full shots count: no putter, mishit, penalty, left out, chip or guessed finish', () => {
  const shots = holeShots(1, [
    [0, 0, 'Dr'], [0, 220, '7i', { mishit: true }], [0, 260, '7i', { penalty: true }], [0, 280, 'PW', { noDist: true }],
    [0, 300, 'SW', { shortGame: 'chip' }], [0, 330, 'LW'], [0, 345, 'Putter'],
  ]);
  const pts = spreadPoints([item({ 1: { putts: 1, greenPos: at(0, 350) } }, shots)]);
  // The LW from 30 m out is a short-game shot; the putter never counts.
  assert.deepEqual(pts.map((p) => p.club), ['Dr']);
  // The last shot with no finish marked (it would be the green's middle) is left out.
  const last = spreadPoints([item({ 2: { putts: 2 } }, holeShots(2, [[200, 0, '8i']]))]);
  assert.equal(last.length, 0);
});

test('where it finished: green, fairway, off it, or not known', () => {
  assert.equal(landed({ onGreen: true }, { par: 4 }), 'safe');
  assert.equal(landed({ targetKind: 'green', endLie: 'fairway' }, { par: 4 }), 'off');
  assert.equal(landed({ isTee: true, endLie: 'fairway' }, { par: 4, fairway: 'left' }), 'off', 'the player\'s tap wins');
  assert.equal(landed({ isTee: true }, { par: 4, fairway: 'hit' }), 'safe');
  assert.equal(landed({ endLie: 'bunker' }, { par: 5 }), 'off');
  assert.equal(landed({ endLie: 'fairway' }, { par: 5 }), 'safe');
  assert.equal(landed({}, { par: 5 }), 'unknown');
});

// Points from a known spread: n shots, x ~ sx, y ~ sy, correlated by rho.
function cloud(n, sx, sy, rho = 0, seed = 7) {
  let s = seed >>> 0;
  const rnd = () => { // mulberry32
    s = (s + 0x6D2B79F5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd());
  return Array.from({ length: n }, () => {
    const a = gauss(), b = gauss();
    return { x: sx * a, y: sy * (rho * a + Math.sqrt(1 - rho * rho) * b) };
  });
}

test('the oval holds about 4 in 5 of the shots it was drawn from', () => {
  const pts = cloud(60, 12, 8);
  const o = ovalFor(pts);
  const inside = pts.filter((p) => inOval(o, p)).length;
  assert.ok(inside >= 46 && inside <= 50, `inside ${inside} of 60`);
  assert.ok(o.halfW > o.halfH, 'wider than deep');
  assert.ok(near(o.halfW * 2, 2 * 12 * 1.79, 9), `width ${o.halfW * 2}`);
});

test('a lean shows as a tilt: up and right is positive, up and left negative', () => {
  const up = ovalFor(cloud(80, 10, 10, 0.8));
  assert.ok(up.angle > 30 && up.angle < 60, `angle ${up.angle}`);
  const down = ovalFor(cloud(80, 10, 10, -0.8));
  assert.ok(down.angle < -30 && down.angle > -60, `angle ${down.angle}`);
  // halfW and halfH reach the tilted oval's sides and ends.
  const t = (up.angle * Math.PI) / 180;
  let maxX = 0, maxY = 0;
  for (let k = 0; k < 3600; k++) {
    const f = (k / 3600) * 2 * Math.PI, u = up.a * Math.cos(f), v = up.b * Math.sin(f);
    maxX = Math.max(maxX, u * Math.cos(t) - v * Math.sin(t));
    maxY = Math.max(maxY, u * Math.sin(t) + v * Math.cos(t));
  }
  assert.ok(near(maxX, up.halfW, 0.01) && near(maxY, up.halfH, 0.01), `${maxX} ${up.halfW} ${maxY} ${up.halfH}`);
  // Its long axis runs through points up and to the right.
  assert.ok(inOval(up, { x: up.cx + up.a * 0.9 * Math.cos(t), y: up.cy + up.a * 0.9 * Math.sin(t) }));
  assert.ok(!inOval(up, { x: up.cx + up.a * 0.9 * Math.cos(t), y: up.cy - up.a * 0.9 * Math.sin(t) }));
});

test('wild shots are drawn but left out of the oval; a club needs 5 shots for one', () => {
  const pts = cloud(9, 6, 6).map((p) => ({ ...p, aimed: true, usual: 140, i: 0 }));
  pts.push({ x: 60, y: 0, aimed: true, usual: 140, i: 1 }); // a shank
  const c = clubSpread(pts);
  assert.equal(c.wildN, 1);
  assert.equal(c.wild.at(-1), true);
  assert.ok(c.oval.halfW < 20, `the shank doesn't stretch it: ${c.oval.halfW}`);
  assert.equal(c.n, 10);
  assert.equal(c.right + c.left, 10);
  assert.equal(c.rounds, 2);
  assert.equal(clubSpread(pts.slice(0, MIN_OVAL - 1)).oval, null);
  assert.ok(clubSpread(pts.slice(0, MIN_OVAL)).oval);
  assert.deepEqual(fences([1, 2, 3, 4]), null);
});

test('the bag: longest first, families, and the straightest and widest for their length', () => {
  const mk = (club, usual, sx) => cloud(12, sx, 6, 0, usual).map((p) => ({ ...p, club, usual, i: 0 }));
  const bag = bagSpread([...mk('7i', 136, 6), ...mk('Dr', 212, 18), ...mk('PW', 103, 3)], ['Dr', '7i', 'PW']);
  assert.deepEqual(bag.map((c) => c.club), ['Dr', '7i', 'PW']);
  assert.deepEqual(bag.map((c) => c.family), ['wood', 'iron', 'wedge']);
  const s = straightest(bag);
  assert.equal(s.straight.club, 'PW');
  assert.equal(s.wide.club, 'Dr');
  assert.equal(straightest(bag.slice(0, 1)), null);
  assert.equal(clubFamily('4H'), 'hybrid');
  assert.equal(clubFamily('Chipper'), 'other');
});

// ---------- the drawings (views/spreadart.js) ----------
import { rangeSvg, clubPlot, stackLabels, edgeToward, shotCaption, sideways } from '../js/views/spreadart.js';

test('names stack down a side without overlapping, inside the limits', () => {
  const ys = stackLabels([100, 105, 108, 300, 30], 20, 20, 310);
  const sorted = [...ys].sort((a, b) => a - b);
  for (let i = 1; i < sorted.length; i++) assert.ok(sorted[i] - sorted[i - 1] >= 20 - 1e-9, `${sorted}`);
  assert.ok(sorted[0] >= 20 && sorted.at(-1) <= 310);
  assert.equal(ys[3], 300, 'one with room stays put');
  // Pushed against the bottom, they move up instead.
  const low = stackLabels([300, 302, 305], 20, 0, 310);
  assert.deepEqual([...low].sort((a, b) => a - b), [270, 290, 310]);
});

test('a leader line starts on the oval\'s edge', () => {
  const o = { x: 100, y: 100, rx: 30, ry: 10, rot: 0 };
  const [x, y] = edgeToward(o, 200, 100);
  assert.ok(near(x, 130, 1e-6) && near(y, 100, 1e-6));
  const t = { ...o, rot: 90 }; // turned upright: 10 wide
  const [x2] = edgeToward(t, 200, 100);
  assert.ok(near(x2, 110, 1e-6), `${x2}`);
});

test('the range: every club\'s oval and name, names clear of each other and inside the card', () => {
  const mk = (club, usual, sx, sy, n = 12) => ({ club, usual, n, oval: ovalFor(cloud(40, sx, sy, 0, usual)) });
  const clubs = [mk('Dr', 212, 16, 12), mk('3W', 192, 14, 11), mk('5W', 180, 13, 10, 7), mk('7i', 136, 7, 8), mk('8i', 126, 6, 7), mk('PW', 101, 4, 5), mk('SW', 76, 4, 4)];
  const svg = rangeSvg(clubs);
  for (const c of clubs) assert.match(svg, new RegExp(`data-club="${c.club}"`));
  assert.match(svg, /class="spr-club thin" data-club="5W"/, 'under 10 shots: dashed');
  const tags = [...svg.matchAll(/<rect x="([\d.-]+)" y="([\d.-]+)" width="([\d.]+)" height="19"/g)].map((r) => r.slice(1).map(Number));
  assert.equal(tags.length, clubs.length);
  for (const [x, y, w] of tags) assert.ok(x >= 0 && x + w <= 340 && y >= 0 && y + 19 <= 440, `${x} ${y} ${w}`);
  for (let i = 0; i < tags.length; i++) for (let j = i + 1; j < tags.length; j++) {
    const [ax, ay, aw] = tags[i], [bx, by, bw] = tags[j];
    const overlap = ax < bx + bw && bx < ax + aw && ay < by + 19 && by < ay + 19;
    assert.ok(!overlap, `tags ${i} and ${j} overlap`);
  }
  assert.match(svg, /<ul class="sr-only"><li>Dr: usually 212 m/);
  assert.equal(rangeSvg([]), '');
});

test('a club\'s plot: every shot a dot, far ones pinned to the edge, counts round it', () => {
  const pts = cloud(12, 6, 8).map((p, i) => ({ ...p, club: '7i', i, aimed: true, kind: 'flag', usual: 136, dist: 136 + p.y, landed: i % 3 ? 'safe' : 'off', lie: null,
    shot: { isTee: false }, item: { round: { date: '2026-10-04' } }, hole: 3 }));
  pts.push({ ...pts[0], x: 90, y: -5 }); // a shank, off the drawing
  const sp = clubSpread(pts);
  const svg = clubPlot(pts, sp);
  assert.equal((svg.match(/class="spr-pt[ "]/g) ?? []).length, pts.length);
  assert.equal((svg.match(/ far"/g) ?? []).length, 1);
  assert.match(svg, /class="spr-pt wild"/);
  assert.match(svg, new RegExp(`Right <tspan class="spr-n">${sp.right}</tspan>`));
  assert.match(svg, /<ellipse class="spr-oval"/);
});

test('a dot\'s words', () => {
  const base = { x: 6.4, y: -9.2, aimed: true, kind: 'flag', dist: 151.6, lie: 'rough', landed: 'off', shot: { isTee: false }, item: { round: { date: '2026-10-12T08:00:00' } }, hole: 4 };
  assert.equal(shotCaption(base), '12 Oct · hole 4 · 152 m · 6 m right, 9 m short of the flag · rough');
  assert.equal(shotCaption({ ...base, aimed: false, y: 12, kind: 'line', lie: null, landed: 'safe', shot: { isTee: true } }, true),
    '12 Oct · hole 4 · 152 m · 6 m right, 12 m longer than usual · fairway · wild, left out of the oval');
  assert.equal(sideways(-0.3), 'on line');
  assert.equal(sideways(-7.6), '8 m left');
});

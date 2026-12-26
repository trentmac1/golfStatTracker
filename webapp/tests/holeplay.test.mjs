import test from 'node:test';
import assert from 'node:assert/strict';
import { planPlay, trackerEvidence, settle, teeScore, teeDist, playScore, holeShapes, holeFixed, heldByHand, HOLD_MS, EITHER, ADVANCE } from '../js/holeplay.js';
import { fromLocal, distance } from '../js/geo.js';

// A made-up six-hole loop where every next tee is 15-20 m off the green
// before it, as on most courses: a ball that misses a green can finish by
// the next tee. Local metres, x east and y north.
const O = { lat: -27.45, lon: 152.98 };
const at = (x, y) => fromLocal(O, { x, y });
const ring = (list) => list.map((p) => [p.lat, p.lon]);
const box = (cx, cy, w, h) => ring([at(cx - w / 2, cy - h / 2), at(cx + w / 2, cy - h / 2), at(cx + w / 2, cy + h / 2), at(cx - w / 2, cy + h / 2)]);
const circle = (cx, cy, r) => ring(Array.from({ length: 16 }, (_, i) => at(cx + r * Math.cos((i * Math.PI) / 8), cy + r * Math.sin((i * Math.PI) / 8))));
//          n  par  tee        box      green        a full shot on the way (par 4s)
const HOLES = [
  [1, 4, [0, 0], [10, 6], [0, 340], [[6, 210]]],
  [2, 4, [30, 356], [10, 6], [330, 356], [[180, 350]]],
  [3, 3, [352, 336], [6, 10], [352, 176], []],
  [4, 4, [330, 156], [6, 10], [330, -200], [[325, -20]]],
  [5, 4, [300, -220], [10, 6], [20, -220], [[140, -215]]],
  [6, 3, [-10, -196], [6, 10], [-40, -50], []],
];
const H = (n) => HOLES[n - 1];
function mkCourse({ boxes = true, outlines = true, mapped = true } = {}) {
  return {
    id: 'c1',
    holes: HOLES.map(([n, par, [tx, ty], [w, h], [gx, gy]]) => (mapped ? {
      n, par, tee: at(tx, ty), green: at(gx, gy),
      ...(outlines ? { shape: { polygon: circle(gx, gy, 14) } } : {}),
      ...(boxes ? { features: { tees: [box(tx, ty, w, h)] } } : {}),
    } : { n, par })),
  };
}
const course = mkCourse();

const T0 = Date.parse('2026-12-20T22:00:00Z');
const mkRound = (extra = {}) => ({ id: 'r1', date: new Date(T0).toISOString(), courseId: 'c1', holeList: [1, 2, 3, 4, 5, 6], holes: {},
  tracker: true, holeLog: [{ hole: 1, at: T0, by: 'start' }], ...extra });

// A player walking the course: the tracker's track (a fix every 8 s), its
// swings (shots) and putting strokes, and the phone's fixes while asked.
class Golfer {
  constructor(x = 0, y = -30) {
    this.t = T0; this.p = at(x, y); this.next = T0;
    this.track = []; this.shots = []; this.strokes = []; this.presses = []; this.phone = [];
    this.phoneOn = false;
  }
  go(ms, to) {
    const from = this.p, t1 = this.t + ms;
    const pos = (t) => { const k = ms > 0 ? (t - this.t) / ms : 1; return { lat: from.lat + (to.lat - from.lat) * k, lon: from.lon + (to.lon - from.lon) * k }; };
    for (; this.next <= t1; this.next += 8000) this.track.push({ time: this.next / 1000, pos: pos(this.next), hdop: 1 });
    if (this.phoneOn) for (let t = Math.ceil(this.t / 1000) * 1000; t <= t1; t += 1000) this.phone.push({ time: t, ...pos(t), accuracy: 5 });
    this.t = t1; this.p = to;
    return this;
  }
  walk(x, y, speed = 1.3) { const to = at(x, y); return this.go((distance(this.p, to) / speed) * 1000, to); }
  wait(s) { return this.go(s * 1000, this.p); }
  hit(id, extra = {}) {
    this.shots.push({ id, time: this.t, lat: this.p.lat, lon: this.p.lon, source: 'tracker', hole: null, ...extra });
    return this.wait(15);
  }
  putt(n = 2) {
    for (let i = 0; i < n; i++) {
      this.strokes.push({ time: Math.round(this.t / 1000), pos: { ...this.p }, peak: 40, area: 20, pre: 2, durMs: 600, other: 4, neg: 0, high: 4, deviceMs: this.t - T0, logId: 7, seq: 1000 + this.strokes.length });
      this.wait(25);
    }
    return this;
  }
  // A whole hole: wait on the tee, tee off, the shots on the way, onto the
  // green, putt, walk off. Shot ids are `h<n>-<shot>`.
  hole(n, { shots = H(n)[5], putts = 2, teeWait = 40 } = {}) {
    const [, , [tx, ty], , [gx, gy]] = H(n);
    this.walk(tx, ty).wait(teeWait).hit(`h${n}-1`);
    shots.forEach(([x, y], i) => this.walk(x, y).wait(20).hit(`h${n}-${i + 2}`));
    this.walk(gx + 4, gy - 3).wait(20);
    if (putts) this.putt(putts); else this.wait(50);
    return this.walk(gx, gy + 2);
  }
  now() { return { time: this.t, lat: this.p.lat, lon: this.p.lon }; }
}

const run = (g, { round = mkRound(), track = true, strokes = true, phone = false, now = false, c = course, shots = g.shots } = {}) => planPlay({
  course: c, round, shots,
  evidence: trackerEvidence(c, { strokes: strokes ? g.strokes : [], presses: g.presses, track: track ? g.track : [] }),
  phone: Array.isArray(phone) ? phone : phone ? g.phone : [], now: now ? g.now() : null,
});
// Every shot on the hole its id says (h<n>-…), none on two holes.
function allRight(plan, shots, label = '') {
  for (const s of shots) {
    const r = plan.shot(s.id);
    const want = Number(s.id.match(/^h(\d+)/)[1]);
    assert.equal(r?.hole, want, `${label} ${s.id}: on hole ${r?.hole}, lead ${r?.lead?.toFixed(2)}`);
    assert.equal(r.maybeHole, null, `${label} ${s.id}: could be ${r.maybeHole} (lead ${r.lead.toFixed(2)})`);
  }
}

test('the scores: a tee shot by its tee box, a later shot by the line of play or the green', () => {
  assert.equal(teeScore(0), 2.5);
  assert.ok(Math.abs(teeScore(25) + 0.56) < 1e-9);
  assert.equal(teeScore(80), -3);
  assert.ok(teeScore(400) >= -6);
  const [S1] = holeShapes(course, [1]);
  assert.equal(playScore(at(4, 150), S1), 1.5);            // on the line
  assert.equal(playScore(at(-30, 335), S1), 1.5);          // by the green
  assert.ok(playScore(at(70, 150), S1) < -1);              // 70 m off the line
});

test('a round played normally: every shot on its hole, sure of each, with the tracker\'s track and putts', () => {
  const g = new Golfer();
  for (let n = 1; n <= 6; n++) g.hole(n);
  const plan = run(g);
  allRight(plan, g.shots);
  assert.equal(plan.current.hole, 6);
  // And with only the track (no putts felt), or only the putts (no track).
  allRight(run(g, { strokes: false }), g.shots, 'track only:');
  allRight(run(g, { track: false }), g.shots, 'putts only:');
});

test('with nothing but the shots, a tee shot could be a chip on the hole before until the next shot settles it', () => {
  const g = new Golfer();
  g.hole(1, { putts: 0 }).hole(2, { putts: 0 });
  const twoShots = g.shots.length;
  const partial = run(g, { track: false, strokes: false, shots: g.shots.slice(0, 3) });   // up to 2's tee shot
  assert.deepEqual([partial.shot('h2-1').hole, partial.shot('h2-1').maybeHole], [2, 1]);
  const full = run(g, { track: false, strokes: false });
  allRight(full, g.shots.slice(0, twoShots - 1));
  // A finished round ends on a played last hole: its tee shot is settled.
  const g2 = new Golfer();
  for (let n = 1; n <= 6; n++) g2.hole(n, { putts: 0 });
  const done = run(g2, { track: false, strokes: false, round: mkRound({ finishedAt: new Date(g2.t + 60000).toISOString() }) });
  allRight(done, g2.shots);
});

test('the approach finishes by the next tee; chip; two putts; tee off: the chip is the hole\'s, the tee shot the next', () => {
  const g = new Golfer();
  // Hole 1: tee shot, second, then the approach runs through to beside the 2nd tee box.
  g.walk(0, 0).wait(40).hit('h1-1').walk(6, 210).wait(20).hit('h1-2');
  g.walk(27, 352).wait(25).hit('h1-3');              // 1-2 m from the 2nd tee box
  g.walk(4, 337).wait(20).putt(2).walk(10, 350);
  g.walk(30, 356).wait(50).hit('h2-1').walk(180, 350).wait(20).hit('h2-2');
  for (const opts of [{}, { track: false }, { strokes: false }]) allRight(run(g, opts), g.shots, JSON.stringify(opts));
});

test('the same with no putts or track: the chip is on both holes until the real tee shot comes', () => {
  const g = new Golfer();
  g.walk(0, 0).wait(40).hit('h1-1').walk(6, 210).wait(20).hit('h1-2');
  g.walk(27, 352).wait(25).hit('h1-3');
  const chipOnly = run(g, { track: false, strokes: false });
  const r = chipOnly.shot('h1-3');
  assert.equal(r.hole, 1, 'counted on hole 1');
  assert.equal(r.maybeHole, 2, `could be hole 2 (lead ${r.lead.toFixed(2)})`);
  // Putts nobody recorded; two minutes later the tee shot from the 2nd tee.
  g.walk(4, 337).wait(90).walk(30, 356).wait(50).hit('h2-1');
  const after = run(g, { track: false, strokes: false });
  assert.equal(after.shot('h1-3').hole, 1);
  assert.equal(after.shot('h1-3').maybeHole, null, `chip settled (lead ${after.shot('h1-3').lead.toFixed(2)})`);
  assert.equal(after.shot('h2-1').hole, 2);
});

test('putts not recorded, tee off on the next hole five minutes later: both holes until its second shot', () => {
  const g = new Golfer();
  g.walk(0, 0).wait(40).hit('h1-1').walk(6, 210).wait(20).hit('h1-2');
  g.walk(4, 337).wait(180).walk(30, 356).wait(60).hit('h2-1');
  const before = run(g, { track: false, strokes: false });
  assert.deepEqual([before.shot('h2-1').hole, before.shot('h2-1').maybeHole], [2, 1]);
  g.walk(180, 350).wait(20).hit('h2-2');
  allRight(run(g, { track: false, strokes: false }), g.shots);
});

test('a tee shot that comes too soon after the approach to have putted out is a chip', () => {
  const g = new Golfer();
  g.walk(0, 0).wait(40).hit('h1-1').walk(6, 210).wait(20).hit('h1-2');
  g.walk(27, 352).wait(10).hit('h1-3');              // the ball by the 2nd tee, chipped at once
  g.walk(4, 337).putt(2).walk(30, 356).wait(40).hit('h2-1');
  allRight(run(g), g.shots);
  // With the track but no putts felt (the tracker would have seen the green).
  allRight(run(g, { strokes: false }), g.shots, 'no putts:');
});

test('a par 3 tee shot long, beside the next tee: stays on the par 3 (too soon to have finished it)', () => {
  const g = new Golfer();
  g.hole(1).hole(2);
  const [, , [tx, ty]] = H(3);
  g.walk(tx, ty).wait(40).hit('h3-1');
  g.walk(331, 162).wait(15).hit('h3-2');             // past the green, 1 m from the 4th tee box
  g.walk(352, 180).wait(10).putt(1).walk(330, 156).wait(40).hit('h4-1').walk(325, -20).wait(20).hit('h4-2');
  allRight(run(g), g.shots);
});

test('a re-tee after a ball out of bounds stays on the hole', () => {
  const g = new Golfer();
  g.hole(1);
  g.walk(30, 356).wait(40).hit('h2-1').wait(60).hit('h2-2').walk(180, 350).wait(20).hit('h2-3').walk(334, 353).putt(2);
  allRight(run(g), g.shots);
});

test('a skipped hole: shots go to the hole after it once that\'s clear', () => {
  const g = new Golfer();
  g.hole(1).hole(2).hole(4).hole(5);
  allRight(run(g), g.shots);
});

test('a nine played twice: the second time round is 101-106', () => {
  const g = new Golfer();
  for (let n = 1; n <= 6; n++) g.hole(n);
  const first = g.shots.length;
  for (let n = 1; n <= 6; n++) g.hole(n);
  g.shots.slice(first).forEach((s) => { s.id = s.id.replace(/^h(\d+)/, (_, n) => `h${100 + Number(n)}`); });
  const plan = run(g, { round: mkRound({ holeList: [1, 2, 3, 4, 5, 6, 101, 102, 103, 104, 105, 106] }) });
  allRight(plan, g.shots);
  assert.equal(plan.current.hole, 106);
});

test('a course with nothing mapped: shots follow the hole on screen, never on both', () => {
  const c = mkCourse({ mapped: false });
  const g = new Golfer();
  const log = [{ hole: 1, at: T0, by: 'start' }];
  for (let n = 1; n <= 3; n++) {
    g.hole(n);
    if (n < 3) log.push({ hole: n + 1, at: g.t + 30000 });   // moved on by hand on the way to the next tee
  }
  const plan = run(g, { c, round: mkRound({ holeLog: log }) });
  allRight(plan, g.shots);
});

test('with only tee points (no tee boxes or green outlines) the rules still work', () => {
  const c = mkCourse({ boxes: false, outlines: false });
  const g = new Golfer();
  for (let n = 1; n <= 6; n++) g.hole(n);
  allRight(run(g, { c }), g.shots);
});

test('a shot fixed by hand decides its hole, and one marked on an earlier hole later on is left out of the timing', () => {
  const g = new Golfer();
  g.hole(1).hole(2);
  // The tee shot on 2 put on hole 1 by hand: the rules don't move it, and
  // everything after it still sorts itself out.
  const shots = g.shots.map((s) => (s.id === 'h2-1' ? { ...s, hole: 1, holeByHand: true } : s));
  const plan = run(g, { shots });
  assert.equal(plan.shot('h2-1'), null);
  assert.equal(plan.shot('h2-2').hole, 2);
  // A shot marked on hole 1 by hand while on hole 2.
  const late = { id: 'late', time: shots.find((s) => s.id === 'h2-2').time + 1000, ...at(181, 350), source: 'manual', hole: 1 };
  const plan2 = run(g, { shots: [...g.shots, late] });
  allRight(plan2, g.shots);
  assert.equal(holeFixed(late), true);
  assert.equal(holeFixed({ ...late, holeAuto: true }), false);
});

test('a hole chosen by hand and kept: the shots after it lean to it', () => {
  const c = mkCourse({ mapped: false });
  const g = new Golfer();
  g.hole(1);
  const moved = g.t;
  g.hole(2);
  const plan = run(g, { c, round: mkRound({ holeLog: [{ hole: 1, at: T0, by: 'start' }, { hole: 2, at: moved }] }) });
  assert.equal(plan.holeAt(moved + 1000), 2);
  allRight(plan, g.shots);
  // A look ahead and back within three minutes isn't a move.
  const peek = mkRound({ holeLog: [{ hole: 1, at: T0, by: 'start' }, { hole: 2, at: T0 + 60000 }, { hole: 1, at: T0 + 150000 }] });
  assert.equal(run(g, { c, round: peek, shots: g.shots.slice(0, 1) }).current.hole, 1);
});

test('moving on: after putting, standing on the next tee with the phone moves play on; walking past it does not', () => {
  const g = new Golfer();
  g.hole(1, { putts: 2 });
  g.phoneOn = true;
  g.walk(30, 356);
  // Just arrived: not yet.
  let plan = run(g, { phone: true, now: true });
  assert.ok(!(plan.beyond(1)?.lead >= ADVANCE), `arrived: ${plan.beyond(1)?.lead}`);
  g.wait(12);
  plan = run(g, { phone: true, now: true });
  assert.equal(plan.beyond(1).hole, 2);
  assert.ok(plan.beyond(1).lead >= ADVANCE, `stood on the tee: lead ${plan.beyond(1).lead}`);
});

test('moving on: parking the bag by the next tee before putting does not; after putting it does', () => {
  const g = new Golfer();
  g.walk(0, 0).wait(40).hit('h1-1').walk(6, 210).wait(20).hit('h1-2');
  g.phoneOn = true;
  g.walk(28, 352).wait(40);                          // bag by the 2nd tee, ball on the green
  let plan = run(g, { phone: true, now: true });
  assert.ok(!(plan.beyond(1)?.lead >= ADVANCE), `bag parked: ${plan.beyond(1)?.lead}`);
  g.walk(4, 337).putt(2);
  const off = g.t;
  g.walk(30, 356).wait(15);
  plan = run(g, { phone: true, now: true });
  assert.ok(plan.beyond(1).lead >= ADVANCE, `after putting: ${plan.beyond(1).lead}`);
  // With no putts felt, no track, and the phone away on the green, the hole
  // isn't known to be finished: waiting on the tee alone doesn't move play on.
  const teeOnly = g.phone.filter((f) => f.time >= off);
  plan = run(g, { phone: teeOnly, now: true, track: false, strokes: false });
  assert.ok(!(plan.beyond(1)?.lead >= ADVANCE), `no putts: ${plan.beyond(1)?.lead}`);
  // Putts entered by hand do.
  const round = mkRound({ holes: { 1: { putts: 2, doneAt: off } } });
  plan = run(g, { phone: teeOnly, now: true, track: false, strokes: false, round });
  assert.ok(plan.beyond(1).lead >= ADVANCE, `putts entered: ${plan.beyond(1).lead}`);
});

test('moving on: a tee shot on the next hole after putting moves play on at once', () => {
  const g = new Golfer();
  g.hole(1).walk(30, 356).wait(30).hit('h2-1');
  const plan = run(g);
  assert.equal(plan.current.hole, 2);
  assert.ok(plan.beyond(1).lead >= ADVANCE, `${plan.beyond(1).lead}`);
});

test('moving on: going back straight after the app moved on counts as the player\'s hole; going back later does not', () => {
  const g = new Golfer();
  g.hole(1, { putts: 2 });
  g.phoneOn = true;
  g.walk(30, 356).wait(12);
  const auto = g.t;
  g.wait(20);
  const back = g.t;
  g.wait(60);
  const log = (backAt) => mkRound({ holeLog: [{ hole: 1, at: T0, by: 'start' }, { hole: 2, at: auto, by: 'auto' }, { hole: 1, at: backAt, by: 'hand' }] });
  const screens = (plan) => plan.events.filter((e) => e.kind === 'screen').map((e) => [e.k, e.t]);
  assert.deepEqual(screens(run(g, { phone: true, now: true, round: log(back) })), [[0, back]]);
  // Back ten minutes later is a look at the hole before, not a correction.
  g.wait(600);
  assert.deepEqual(screens(run(g, { phone: true, now: true, round: log(auto + 600000) })), []);
  // A look back that doesn't stay (under 45 s) isn't either.
  const peek = mkRound({ holeLog: [{ hole: 1, at: T0, by: 'start' }, { hole: 2, at: auto, by: 'auto' }, { hole: 1, at: back, by: 'hand' }, { hole: 2, at: back + 20000, by: 'hand' }] });
  assert.deepEqual(screens(run(g, { phone: true, now: true, round: peek })).filter(([k]) => k === 0), []);
});

test('moving on after a hole chosen by hand: not for a minute, then only for something new', () => {
  // 26 Dec at Wantima: standing on the 6th tee after putting out on 5, the
  // screen moved on to 6 and Trent went back to 5 five times in half a minute.
  const t = Date.parse('2026-12-26T05:21:19Z');
  const log = [{ hole: 5, at: t - 500000, by: 'hand' }, { hole: 6, at: t - 1000, by: 'auto' }, { hole: 5, at: t, by: 'hand' }];
  const round = { holeLog: log };
  const tee6 = { kind: 'tee', base: 6, t: t - 21000, end: t + 50000 };
  const events = [{ kind: 'putt', base: 5, t: t - 180000, end: t - 90000 }, { kind: 'done', k: 4, t: t - 16000 }, tee6];
  assert.equal(heldByHand({ holeLog: [] }, events, t), false);
  assert.equal(heldByHand({ holeLog: log.slice(0, 2) }, events, t), false);   // chosen by hand long ago: something new since
  // Within a minute of going back, nothing moves it on, not even a shot.
  assert.equal(heldByHand(round, [...events, { kind: 'shot', t: t + 20000 }], t + 30000), true);
  assert.equal(HOLD_MS, 60000);
  // After that: still on the same tee (its visit started over after a gap) isn't new.
  assert.equal(heldByHand(round, [...events, { kind: 'tee', base: 6, t: t + 40000, end: t + 90000 }], t + 90000), true);
  // A shot since is; so is time on another tee or green, or putts entered.
  assert.equal(heldByHand(round, [...events, { kind: 'shot', t: t + 70000 }], t + 90000), false);
  assert.equal(heldByHand(round, [...events, { kind: 'tee', base: 7, t: t + 40000, end: t + 90000 }], t + 90000), false);
  assert.equal(heldByHand(round, [...events, { kind: 'done', k: 4, t: t + 50000 }], t + 90000), false);
  // The screen's own moves don't count as the player's.
  assert.equal(heldByHand({ holeLog: [...log, { hole: 6, at: t + 5000, by: 'auto' }] }, events, t + 90000), true);
});

test('holeAt: the hole being played at a time', () => {
  const g = new Golfer();
  g.hole(1);
  const between = g.t;
  g.hole(2);
  const plan = run(g);
  assert.equal(plan.holeAt(T0 + 1000), 1);
  assert.equal(plan.holeAt(between - 5000), 1);
  assert.equal(plan.holeAt(g.t), 2);
});

test('settle: a shot moves once its hole is clear, and stays put while it isn\'t', () => {
  assert.deepEqual(settle({ hole: 5 }, { hole: 6, other: 5, lead: 3 }), { hole: 6, maybeHole: null });
  assert.deepEqual(settle({ hole: 5 }, { hole: 6, other: 5, lead: 0.3 }), { hole: 5, maybeHole: 6 });   // stays, could be 6
  assert.deepEqual(settle({ hole: 5 }, { hole: 6, other: 5, lead: 1 }), { hole: 6, maybeHole: 5 });
  assert.deepEqual(settle({ hole: null }, { hole: 6, other: 5, lead: 1 }), { hole: 6, maybeHole: 5 });
  // Already on both: clears at 2.5, not 2.
  assert.deepEqual(settle({ hole: 6, maybeHole: 5 }, { hole: 6, other: 5, lead: 2.2 }), { hole: 6, maybeHole: 5 });
  assert.deepEqual(settle({ hole: 6, maybeHole: 5 }, { hole: 6, other: 5, lead: 2.6 }), { hole: 6, maybeHole: null });
  assert.ok(EITHER < 2.5);
});

// ---------- on a real course: Keperra from OpenStreetMap ----------
// Holes 1-9 have tee boxes and green outlines; 10-27 only their hole lines
// (as in the 6 Dec fixture). The next tee is 20-40 m from most greens.
const { holesFromOsm, buildCourseGreens } = await import('../js/greens.js');
const { holeLine } = await import('../js/holemap.js');
const { toLocal } = await import('../js/geo.js');
const fs = await import('node:fs');
const osm = JSON.parse(fs.readFileSync(new URL('./fixtures/keperra-osm.json', import.meta.url)));
const kep = { id: 'kep', name: 'Keperra', centre: { lat: -27.4066, lon: 152.9487 }, source: 'osm',
  holes: holesFromOsm(osm).map((h) => ({ n: h.n, par: h.par, tee: h.tee, green: h.green ? { ...h.green, estimated: true, fromHoleLine: true } : null })) };
await buildCourseGreens(kep, { osmData: osm, fetchFn: async () => { throw new Error('offline'); } });

// The point `frac` of the way along hole n's line, `side` metres to its right.
function along(n, frac, side = 0) {
  const line = holeLine(kep.holes[n - 1]);
  const segs = line.slice(1).map((p, i) => distance(line[i], p));
  let d = frac * segs.reduce((a, b) => a + b, 0);
  let i = 0;
  while (i < segs.length - 1 && d > segs[i]) d -= segs[i++];
  const a = line[i], b = line[i + 1], v = toLocal(a, b), L = Math.hypot(v.x, v.y) || 1;
  const k = d / L;
  return fromLocal(a, { x: v.x * k + (v.y / L) * side, y: v.y * k - (v.x / L) * side });
}
const local = (p) => toLocal(O, p);
// Walks to a lat/lon point.
Golfer.prototype.to = function (p, speed) { const q = local(p); return this.walk(q.x, q.y, speed); };
// A hole at Keperra: tee shot, a shot every ~200 m along the line, putts.
Golfer.prototype.kepHole = function (n, { approach = null, putts = 2 } = {}) {
  const h = kep.holes[n - 1];
  this.to(h.tee).wait(40).hit(`h${n}-1`);
  const line = holeLine(h);
  const len = line.slice(1).reduce((a, p, i) => a + distance(line[i], p), 0);
  const stops = Math.max(0, Math.round(len / 200) - (h.par === 3 ? 1 : 0));
  for (let i = 1; i <= stops; i++) this.to(along(n, Math.min(0.92, (i * 200) / len), i % 2 ? 8 : -10)).wait(20).hit(`h${n}-${i + 1}`);
  if (approach) this.to(approach).wait(20).hit(`h${n}-${stops + 2}`);
  this.to(fromLocal(h.green, { x: 3, y: -3 })).wait(20);
  if (putts) this.putt(putts); else this.wait(50);
  return this.to(fromLocal(h.green, { x: -2, y: 4 }));
};
const kepRound = (extra = {}) => mkRound({ courseId: 'kep', holeList: Array.from({ length: 18 }, (_, i) => i + 1), ...extra });

test('Keperra: a normal 18, every shot on its hole and sure of it', () => {
  const g = new Golfer();
  g.p = kep.holes[0].tee;
  for (let n = 1; n <= 18; n++) g.kepHole(n);
  const plan = run(g, { c: kep, round: kepRound() });
  allRight(plan, g.shots);
  assert.equal(plan.current.hole, 18);
});

test('Keperra: on every hole whose next tee is near its green, a ball by the next tee chipped back is the hole\'s', () => {
  const S = holeShapes(kep, kep.holes.map((h) => h.n));
  let tried = 0;
  for (let n = 1; n < 18; n++) {
    const next = kep.holes[n];
    if (!(next.tee && distance(next.tee, kep.holes[n - 1].green) < 45)) continue;
    tried++;
    const g = new Golfer();
    g.p = kep.holes[0].tee;
    for (let m = 1; m < n; m++) g.kepHole(m);
    // The approach finishes 3 m from the next tee, towards this green.
    const v = toLocal(next.tee, kep.holes[n - 1].green), L = Math.hypot(v.x, v.y);
    const by = fromLocal(next.tee, { x: (v.x / L) * 3, y: (v.y / L) * 3 });
    assert.ok(teeScore(teeDist(by, S[n])) === 2.5, `hole ${n}: the spot is on the ${n + 1}th tee`);
    g.kepHole(n, { approach: by });
    g.kepHole(n + 1);
    allRight(run(g, { c: kep, round: kepRound() }), g.shots, `hole ${n}:`);
  }
  assert.ok(tried >= 5, `${tried} holes tried`);
});

test('a chip the beta felt by the next tee (a stroke, not a swing) is played on the hole being finished', () => {
  const g = new Golfer();
  g.walk(0, 0).wait(40).hit('h1-1').walk(6, 210).wait(20).hit('h1-2');
  g.walk(27, 352).wait(25);
  g.strokes.push({ time: Math.round(g.t / 1000), pos: { ...g.p }, peak: 70, area: 30, pre: 2, durMs: 700, other: 6, neg: 0, high: 14, deviceMs: g.t - T0, logId: 7, seq: 999 });
  const chipAt = g.t;
  g.wait(15).walk(4, 337).wait(20).putt(2).walk(30, 356).wait(40).hit('h2-1');
  const plan = run(g);
  assert.equal(plan.holeAt(chipAt), 1);
  allRight(plan, g.shots);
});

test('fast enough to run every few seconds: a full 18 with the track and putts', () => {
  const g = new Golfer();
  g.p = kep.holes[0].tee;
  g.phoneOn = true;
  for (let n = 1; n <= 18; n++) g.kepHole(n);
  const ev = trackerEvidence(kep, { strokes: g.strokes, track: g.track });
  const t = performance.now();
  for (let i = 0; i < 5; i++) planPlay({ course: kep, round: kepRound(), shots: g.shots, evidence: ev, phone: g.phone.slice(-900), now: g.now() });
  const ms = (performance.now() - t) / 5;
  assert.ok(ms < 150, `${ms.toFixed(0)} ms a run`);
});

test('the app: the hole rules are cached, and the screens use them', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
  const sw = read('../sw.js'), config = read('../js/config.js');
  for (const f of ['./js/holeplay.js', './js/trail.js']) assert.ok(sw.includes(`'${f}'`), `${f} is cached`);
  assert.equal(sw.match(/VERSION = 'v([\d.]+)'/)[1], config.match(/APP_VERSION = '([\d.]+)'/)[1]);
  // The hole screen moves on by itself (with the way back) and shows a shot
  // that could be either hole on both.
  const hole = read('../js/views/hole.js');
  assert.match(hole, /beyond\(n\)/);
  assert.match(hole, /data-a="advback"/);
  assert.match(hole, /data-a="either"/);
  assert.match(hole, /round\.autoAdvance !== false/);
  // Held after a hole chosen by hand, from the round's own log (0.34.0).
  assert.match(hole, /heldByHand\(round, play\.events\)/);
  assert.doesNotMatch(hole, /let hold\b/);
  // Mark ball puts the shot on the hole on screen, and nothing moves it
  // (Trent, 26 Dec): no asking the rules, no holeAuto, no moving on after.
  const mark = hole.slice(hole.indexOf('async function markBall()'), hole.indexOf('function openShot('));
  assert.match(mark, /hole: n, seq/);
  assert.doesNotMatch(mark, /rules\(|holeAuto|maybeHole|moveOn\(/);
  assert.equal(holeFixed({ id: 'm', source: 'manual', hole: 5, time: 0 }), true);
  // The start sheet's switch, and every round starts with its first hole logged.
  const home = read('../js/views/home.js');
  assert.match(home, /lay-next/);
  assert.match(home, /holeLog: \[\{ hole: [^}]*by: 'start' \}\]/);
  // The scorecard lists them and checks a finished tracker round.
  const card = read('../js/views/card.js');
  assert.match(card, /eitherNote\(round, shots\)/);
  assert.match(card, /data-a="recheck"/);
  // The session keeps the phone's trail for the rules.
  assert.match(read('../js/roundsession.js'), /phone: trail\(/);
});

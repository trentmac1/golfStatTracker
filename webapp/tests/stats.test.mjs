// Run with: node --test webapp/tests
import test from 'node:test';
import assert from 'node:assert/strict';
import { distance, fromLocal, miss, missLabel, median, quantile } from '../js/geo.js';
import { deriveHole, deriveRound, clubDistances, greenEdge, approachSpot } from '../js/stats.js';

const O = { lat: -27.4433, lon: 152.9615 };
const at = (x, y) => fromLocal(O, { x, y }); // x east, y north, metres

test('distance matches local projection', () => {
  assert.ok(Math.abs(distance(at(0, 0), at(300, 400)) - 500) < 0.5);
});

test('miss maths: short-right and long-left', () => {
  const S = at(0, 0), T = at(0, 150);
  const m1 = miss(S, T, at(8, 140)); // 10 short, 8 right
  assert.ok(Math.abs(m1.long + 10) < 0.3);
  assert.ok(Math.abs(m1.right - 8) < 0.3);
  assert.equal(missLabel(m1), 'Short-right 13 m');
  const m2 = miss(S, T, at(-5, 162));
  assert.equal(missLabel(m2), 'Long-left 13 m');
  // target pointing east: north of the line is left
  const m3 = miss(S, at(150, 0), at(150, 10));
  assert.ok(m3.right < 0);
  assert.equal(missLabel(miss(S, T, at(1, 151))), 'On target');
  assert.equal(missLabel(miss(S, T, at(2, 130))), 'Short 20 m');
});

test('median and quantiles', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 2, 3]), 2.5);
  assert.equal(quantile([0, 10, 20, 30, 40], 0.25), 10);
});

const par4 = { n: 1, par: 4, green: at(0, 340), front: null, back: null };

test('par 4: drive, approach finishing short-left, chip, two putts', () => {
  const shots = [
    { id: 'a', seq: 1, lat: at(0, 0).lat, lon: at(0, 0).lon, club: 'Dr' },
    { id: 'b', seq: 2, lat: at(10, 230).lat, lon: at(10, 230).lon, club: '8i' },
    { id: 'c', seq: 3, lat: at(-6, 315).lat, lon: at(-6, 315).lon, club: 'SW' },
  ];
  const hs = { putts: 2, chips: 1, greenPos: at(1, 337), fairway: 'hit' };
  const h = deriveHole(par4, hs, shots);
  assert.equal(h.score, 5);
  assert.equal(h.toPar, 1);
  assert.equal(h.gir, false);
  assert.equal(h.scramble, false);
  assert.equal(h.fairway, 'hit');
  assert.ok(Math.abs(h.shots[0].dist - Math.hypot(10, 230)) < 0.5);
  // approach aimed at green, ended 25 m short, ~6 m left => miss reported
  const ap = h.shots[1];
  assert.equal(ap.approach, true);
  assert.equal(ap.onGreen, false);
  assert.match(ap.result, /^Short/);
  // chip ends at ball-on-green => hit
  assert.equal(h.shots[2].result, 'Green');
  assert.equal(h.proximity, null); // no first putt length entered
  assert.equal(deriveHole(par4, { ...hs, firstPutt: 3 }, shots).proximity, 3); // counted after a chip too
  assert.equal(h.shots[0].result, 'Fairway');
});

test('GIR, 3-putt and score override', () => {
  const shots = [
    { id: 'a', seq: 1, ...at(0, 0) },
    { id: 'b', seq: 2, ...at(0, 200) },
  ];
  const h = deriveHole(par4, { putts: 3, greenPos: at(0, 345) }, shots);
  assert.equal(h.score, 5);
  assert.equal(h.gir, true);
  assert.equal(h.threePutt, true);
  assert.equal(h.scramble, null);
  const o = deriveHole(par4, { putts: 3, score: 6, greenPos: at(0, 345) }, shots);
  assert.equal(o.score, 6);
  assert.equal(o.gir, false);
});

test('penalties count toward score; incomplete hole has no GIR', () => {
  const shots = [{ id: 'a', seq: 1, ...at(0, 0) }];
  const h = deriveHole(par4, { penalties: 1 }, shots);
  assert.equal(h.complete, false);
  assert.equal(h.gir, null);
  const done = deriveHole(par4, { penalties: 1, putts: 1, greenPos: at(0, 340) }, shots);
  assert.equal(done.score, 3);
});

test('layup is not treated as an approach', () => {
  const par5 = { n: 2, par: 5, green: at(0, 480) };
  const shots = [
    { id: 'a', seq: 1, ...at(0, 0) },
    { id: 'b', seq: 2, ...at(0, 240) },
    { id: 'c', seq: 3, ...at(0, 380) },
  ];
  const h = deriveHole(par5, { putts: 2, greenPos: at(0, 478) }, shots);
  assert.equal(h.shots[1].approach, false);
  assert.equal(h.shots[1].result, '');
  assert.equal(h.shots[2].approach, true);
  assert.equal(h.gir, true);
});

test('tapped tee target infers fairway', () => {
  const shots = [
    { id: 'a', seq: 1, ...at(0, 0), target: at(0, 220) },
    { id: 'b', seq: 2, ...at(25, 215) },
  ];
  const h = deriveHole(par4, {}, shots);
  assert.equal(h.fairway, 'right');
  assert.equal(h.fairwayAuto, true);
});

test('round totals and club distances', () => {
  const course = { holes: [par4, { n: 2, par: 3, green: at(500, 340) }] };
  const round = {
    holes: { 1: { putts: 2, fairway: 'left', greenPos: at(0, 336) }, 2: { putts: 1, bunker: 1, greenPos: at(500, 342) } },
  };
  const shots = [
    { id: 'a', hole: 1, seq: 1, ...at(0, 0), club: 'Dr' },
    { id: 'b', hole: 1, seq: 2, ...at(-20, 240), club: '9i' },
    { id: 'c', hole: 2, seq: 3, ...at(500, 190), club: '7i' },
    { id: 'd', hole: 2, seq: 4, ...at(510, 330), club: 'SW' },
  ];
  const r = deriveRound(course, round, shots);
  assert.equal(r.holesPlayed, 2);
  assert.equal(r.score, 4 + 3);
  assert.equal(r.toPar, 0);
  assert.equal(r.fairwayChances, 1);
  assert.equal(r.fairwaysHit, 0);
  assert.equal(r.gir, 1);
  assert.equal(r.sandSaves, 1);
  assert.equal(r.sandChances, 1);
  assert.equal(r.scrambles, 1);
  const clubs = clubDistances(r.holes);
  const dr = clubs.find((c) => c.club === 'Dr');
  assert.ok(Math.abs(dr.median - Math.hypot(20, 240)) < 0.5);
});

test('approach proximity is the first putt length of each putted hole', () => {
  const shots = [
    { id: 'a', seq: 1, lat: at(0, 0).lat, lon: at(0, 0).lon, club: 'Dr' },
    { id: 'b', seq: 2, lat: at(10, 230).lat, lon: at(10, 230).lon, club: '8i' },
  ];
  const hs = { putts: 2, firstPutt: 5, greenPos: at(4, 330) };
  assert.equal(deriveHole(par4, hs, shots).proximity, 5);
  assert.equal(deriveHole(par4, { ...hs, firstPutt: null }, shots).proximity, null); // not entered
  assert.equal(deriveHole(par4, { ...hs, bunker: 1 }, shots).proximity, 5);
  // Scorecard only, too.
  assert.equal(deriveHole(par4, { putts: 2, score: 4, firstPutt: 8 }, []).proximity, 8);
  assert.equal(deriveHole(par4, { putts: 1, score: 4, firstPutt: 8 }, []).proximity, 8);
  assert.equal(deriveHole(par4, { putts: 0, score: 4, firstPutt: 8 }, []).proximity, null); // holed from off the green
});

// ---------- where approaches finished, for the drawn green ----------
const ll = (p) => [p.lat, p.lon];

test('greenEdge: from the outline in the shot direction, else the round green', () => {
  // A 20 m deep, 10 m wide box round the green, played from the south.
  const g = at(0, 200);
  const hole = { n: 1, par: 4, green: g, shape: { polygon: [at(-5, 190), at(5, 190), at(5, 210), at(-5, 210)].map(ll) } };
  const S = at(0, 50);
  assert.ok(Math.abs(greenEdge(hole, S, { right: 0, long: 1 }) - 10) < 0.2);   // back edge
  assert.ok(Math.abs(greenEdge(hole, S, { right: 0, long: -1 }) - 10) < 0.2);  // front edge
  assert.ok(Math.abs(greenEdge(hole, S, { right: 1, long: 0 }) - 5) < 0.2);    // right side
  // Played from the east the same box is wide: long is now west.
  assert.ok(Math.abs(greenEdge(hole, at(150, 200), { right: 0, long: 1 }) - 5) < 0.2);
  // No outline: the radius the stats use (12 m, or half front to back).
  assert.equal(greenEdge({ green: g }, S, { right: 1, long: 0 }), 12);
});

test('approachSpot: right and long of the centre, with the edge that way', () => {
  const g = at(0, 200);
  const hole = { n: 1, par: 4, green: g, shape: { polygon: [at(-5, 190), at(5, 190), at(5, 210), at(-5, 210)].map(ll) } };
  const sp = approachSpot(hole, at(0, 50), at(8, 200)); // 8 m right: 3 m off the right edge
  assert.ok(Math.abs(sp.right - 8) < 0.3 && Math.abs(sp.long) < 0.3);
  assert.ok(Math.abs(sp.off - sp.edge - 3) < 0.3);
  assert.equal(approachSpot({ n: 1 }, at(0, 50), at(8, 200)), null);
});

test('deriveRound: approach spots for misses and greens hit, from the ball, the next shot or the first putt', () => {
  const g = at(0, 340);
  const course = { holes: [
    { n: 1, par: 4, green: g },
    { n: 2, par: 4, green: g },
    { n: 3, par: 4, green: g },
    { n: 4, par: 4, green: g },
  ] };
  const s = (hole, seq, x, y) => ({ id: `${hole}-${seq}`, hole, seq, ...at(x, y) });
  const shots = [
    s(1, 1, 0, 0), s(1, 2, 0, 200), s(1, 3, 20, 335),   // hole 1: approach missed right, then a chip
    s(2, 1, 0, 0), s(2, 2, 0, 200),                      // hole 2: on the green, ball marked
    s(3, 1, 0, 0), s(3, 2, 0, 200),                      // hole 3: on the green, first putt placed
    s(4, 1, 0, 0), s(4, 2, 0, 200),                      // hole 4: on the green, nothing marked
  ];
  const round = { holes: {
    1: { putts: 1 },
    2: { putts: 2, greenPos: at(-4, 343) },
    3: { putts: 2, puttLine: { pin: null, putts: [{ ...at(3, 336), source: 'tracker' }, { lat: null, lon: null, source: 'estimate' }] } },
    4: { putts: 2 },
  } };
  const r = deriveRound(course, round, shots);
  const miss1 = r.approachSpots.find((x) => x.hole === 1 && !x.onGreen);
  assert.equal(miss1.bucket, 'right');
  assert.ok(miss1.off > miss1.edge);
  const hits = r.approachSpots.filter((x) => x.onGreen).map((x) => x.hole);
  // Hole 1's chip finished on the green with nothing marked; hole 4 neither: not drawn.
  assert.deepEqual(hits.sort(), [2, 3]);
  assert.ok(r.approachSpots.find((x) => x.hole === 2).right < 0);
  assert.ok(r.approachSpots.find((x) => x.hole === 3).right > 0);
  assert.equal(r.approachHits, 4);
});

test('reordering shots: the moved shot takes the new number and the others shift', async () => {
  const { sortShots, reorderShots } = await import('../js/stats.js');
  const mk = (id, seq, time) => ({ id, seq, time, hole: 1 });
  // Marked by hand: tee shot, then the third, then the forgotten second one.
  const shots = [mk('a', 1, 100), mk('b', 2, 300), mk('c', 3, 500)];
  assert.deepEqual(sortShots(shots).map((s) => s.id), ['a', 'b', 'c']);
  const changed = reorderShots(shots, 'c', 1);
  assert.deepEqual(sortShots(shots).map((s) => s.id), ['a', 'c', 'b']);
  assert.deepEqual(changed.map((s) => s.id).sort(), ['a', 'b', 'c']);
  // Moving back to the end and to the front.
  reorderShots(shots, 'a', 2);
  assert.deepEqual(sortShots(shots).map((s) => s.id), ['c', 'b', 'a']);
  reorderShots(shots, 'a', 0);
  assert.deepEqual(sortShots(shots).map((s) => s.id), ['a', 'c', 'b']);
  // Out-of-range targets clamp; an unknown id changes nothing.
  reorderShots(shots, 'a', 99);
  assert.deepEqual(sortShots(shots).map((s) => s.id), ['c', 'b', 'a']);
  assert.deepEqual(reorderShots(shots, 'zz', 0), []);
});

test('reordering shots: shots added later go after the last ordered shot hit before them', async () => {
  const { sortShots, reorderShots } = await import('../js/stats.js');
  const mk = (id, seq, time) => ({ id, seq, time, hole: 1 });
  const shots = [mk('a', 1, 100), mk('b', 2, 300), mk('c', 3, 500)];
  reorderShots(shots, 'c', 1);                  // a, c(500), b(300)
  shots.push(mk('d', 4, 700));                  // marked by hand afterwards
  shots.push(mk('t', 5, 200));                  // tracker shot synced later, hit after a
  assert.deepEqual(sortShots(shots).map((s) => s.id), ['a', 't', 'c', 'b', 'd']);
  // A deleted shot just closes the gap.
  assert.deepEqual(sortShots(shots.filter((s) => s.id !== 'c')).map((s) => s.id), ['a', 't', 'b', 'd']);
});

test('reordering shots: the hole stats follow the new order', async () => {
  const { deriveHole, reorderShots } = await import('../js/stats.js');
  const shots = [
    { id: 'a', seq: 1, time: 1, lat: -27.4, lon: 153.0 },
    { id: 'b', seq: 2, time: 2, lat: -27.398, lon: 153.0 },
    { id: 'c', seq: 3, time: 3, lat: -27.399, lon: 153.0 },
  ];
  reorderShots(shots, 'c', 1);
  const d = deriveHole({ par: 4, green: { lat: -27.397, lon: 153.0 } }, {}, shots);
  assert.deepEqual(d.shots.map((s) => [s.id, s.index]), [['a', 0], ['c', 1], ['b', 2]]);
});

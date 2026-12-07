import test from 'node:test';
import assert from 'node:assert/strict';
import { fromLocal } from '../js/geo.js';
import { deriveRound, extraStats, rate } from '../js/stats.js';
import { METRICS, seriesFor } from '../js/trends.js';

const O = { lat: -27.4433, lon: 152.9615 };
const at = (x, y) => fromLocal(O, { x, y }); // x east, y north, metres

// Four holes: par 4, 3, 5, 4. Green 400 m north for the par 4s.
const course = { id: 'c', name: 'C', holes: [
  { n: 1, par: 4, green: at(0, 400) }, { n: 2, par: 3, green: at(0, 150) },
  { n: 3, par: 5, green: at(0, 500) }, { n: 4, par: 4, green: at(0, 400) },
] };

test('score mix, bounce back, putting and short game', () => {
  const round = { id: 'r', holes: {
    1: { score: 6, putts: 2, fairway: 'left', chips: 1 },   // double, missed GIR
    2: { score: 3, putts: 2 },                              // par after a double: bounce back
    3: { score: 4, putts: 1, fairway: 'hit' },              // birdie, GIR from fairway
    4: { score: 5, putts: 1, fairway: 'hit', chips: 1 },    // bogey, missed GIR, chip and one-putt
  } };
  const r = deriveRound(course, round, []);
  const e = extraStats([r.holes]);
  assert.deepEqual(e.mix, { eagle: 0, birdie: 1, par: 1, bogey: 1, double: 1 });
  assert.deepEqual(e.bounce, { made: 1, of: 1 }); // bogey on the last hole has no next hole
  assert.equal(e.onePutts, 2);
  assert.equal(e.puttHoles, 4);
  assert.deepEqual(e.girByPar[3], { hit: 1, of: 1 });
  assert.deepEqual(e.girFromFairway, { hit: 1, of: 2 });
  assert.deepEqual(e.girFromMiss, { hit: 0, of: 1 });
  assert.equal(e.girPutts / e.girHoles, 1.5);
  assert.equal(e.chipsMissed / e.missedGreens, 1);
  assert.deepEqual(e.chipOnePutt, { made: 1, of: 2 });
  assert.equal(rate(e.bounce), 100);
  // Rounds are kept apart: a bogey ending one round doesn't bounce into the next.
  assert.equal(extraStats([r.holes, r.holes]).bounce.of, 2);
  const x = { round, course, r };
  assert.equal(METRICS.bounceBack.value(x), 100);
  assert.equal(METRICS.onePutts.value(x), 9);
  assert.deepEqual(seriesFor(METRICS.scoreMix, [x]).map((s) => s.points[0].v), [4.5, 4.5, 4.5, 4.5]);
});

test('longest drive and approaches by distance', () => {
  const shots = [
    { id: 'a', hole: 1, seq: 1, ...at(0, 0) }, { id: 'b', hole: 1, seq: 2, ...at(0, 250) },  // drive 250, approach from 150
    { id: 'c', hole: 2, seq: 1, ...at(0, 0) },                                               // par 3 tee shot from 150, last shot
    { id: 'd', hole: 4, seq: 1, ...at(0, 0) }, { id: 'e', hole: 4, seq: 2, ...at(0, 200), penalty: true }, // drive 200
    { id: 'f', hole: 4, seq: 3, ...at(0, 300) }, { id: 'g', hole: 4, seq: 4, ...at(5, 380) },             // approach from 100 misses, chip from 20
  ];
  const round = { id: 'r', holes: { 1: { score: 4, putts: 2, firstPutt: 6 }, 2: { score: 3, putts: 2, firstPutt: 9 }, 4: { score: 6, putts: 2 } } };
  const r = deriveRound(course, round, shots);
  const e = extraStats([r.holes]);
  assert.equal(Math.round(e.longestDrive), 250);
  const band = (label) => e.approach.find((b) => b.label === label);
  assert.equal(band('120–160 m').shots, 2);
  assert.equal(band('120–160 m').green, 2);
  assert.deepEqual(band('120–160 m').prox, [6, 9]);
  assert.equal(band('80–120 m').shots, 1);
  assert.equal(band('80–120 m').green, 0);
  assert.equal(band('40–80 m').shots, 0); // the chip from 20 m is short game
});

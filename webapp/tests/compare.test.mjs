import test from 'node:test';
import assert from 'node:assert/strict';
import { baselineItems, compareRound, compareStat, COMPARE_STATS, verdict } from '../js/compare.js';

let id = 0;
const R = (date, o) => ({
  round: { id: `r${++id}`, date, holes: {} },
  r: { holes: [], holesPlayed: 18, toPar: 18, putts: 36, puttHoles: 18, threePutts: 2, fairwaysHit: 7, fairwayChances: 14,
    gir: 4, girChances: 18, scrambles: 3, scrambleChances: 14, sandSaves: 0, sandChances: 0, penalties: 1, chips: 8,
    drivingDistance: 200, proximity: 10, ...o },
});

test('baseline: other rounds with a finished hole, most recent N by date', () => {
  const items = [R('2026-10-05', {}), R('2026-10-01', {}), R('2026-10-09', { holesPlayed: 0 }), R('2026-10-03', {}), R('2026-10-07', {})];
  const me = items[3];
  assert.deepEqual(baselineItems(items, me.round.id, 'all').map((x) => x.round.date), ['2026-10-01', '2026-10-05', '2026-10-07']);
  assert.deepEqual(baselineItems(items, me.round.id, '2').map((x) => x.round.date), ['2026-10-05', '2026-10-07']);
});

test('verdict respects direction and the precision shown', () => {
  assert.equal(verdict(30, 32, 'down', 1), 'better');
  assert.equal(verdict(30, 32, 'up', 1), 'worse');
  assert.equal(verdict(50.4, 49.6, 'up', 0), 'same');
  assert.equal(verdict(17, 16.96, 'down', 1), 'same');
});

test('percentages pool the other rounds; counts scale to this round\'s holes', () => {
  const others = [R('2026-10-01', { fairwaysHit: 4, fairwayChances: 14 }), R('2026-10-02', { fairwaysHit: 10, fairwayChances: 14 })];
  const nine = R('2026-10-03', { holesPlayed: 9, puttHoles: 9, putts: 16, fairwaysHit: 5, fairwayChances: 7, toPar: 10 });
  const c = compareRound(nine, others);
  assert.equal(c.fairways.avg, 50);
  assert.equal(Math.round(c.fairways.value), 71);
  assert.equal(c.fairways.verdict, 'better');
  assert.equal(c.putts.avg, 18);         // 36 per 18 -> 18 over 9 holes
  assert.equal(c.putts.verdict, 'better');
  assert.equal(c.toPar.avg, 9);
  assert.equal(c.toPar.verdict, 'worse');
  assert.equal(c.penalties.avg, 0.5);
  assert.equal(c.driving.verdict, 'same');
  assert.equal(c.proximity.verdict, 'same');
});

test('nothing to compare gives null', () => {
  const me = R('2026-10-03', { sandChances: 0, drivingDistance: null });
  const c = compareRound(me, [R('2026-10-01', { sandSaves: 1, sandChances: 2 })]);
  assert.equal(c.sand, null);
  assert.equal(c.driving, null);
  assert.equal(compareStat(COMPARE_STATS.sand, R('2026-10-04', { sandSaves: 1, sandChances: 1 }), [R('2026-10-01', {})]), null);
  assert.equal(compareRound(me, []).putts, null);
});

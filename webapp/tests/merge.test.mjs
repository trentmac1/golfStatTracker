// Architecture review C1 (saves merge onto the latest copy) and C3 (backup import).
import test from 'node:test';
import assert from 'node:assert/strict';
import { merge3, assignInPlace, planImport, countText, same } from '../js/merge.js';

const clone = (v) => structuredClone(v);

test('merge3: a background save keeps a green marked meanwhile', () => {
  const base = { id: 'c', name: 'Ashgrove', holes: [{ n: 1, green: null, shape: null }, { n: 2, green: null }] };
  // Update courses: only sharing fields change on its (old) copy.
  const mine = clone(base); mine.sharedVersion = 7; mine.sharedAt = 'now';
  // Meanwhile the hole screen saved a green on hole 2.
  const latest = clone(base); latest.holes[1].green = { lat: 1, lon: 2 };
  const out = merge3(base, mine, latest);
  assert.deepEqual(out.holes[1].green, { lat: 1, lon: 2 });
  assert.equal(out.sharedVersion, 7);
});

test('merge3: tracker clear on an old round copy keeps putts and the hole log saved since', () => {
  const base = { id: 'r', holes: { 1: { putts: null } }, holeLog: [{ hole: 1, at: 1 }] };
  const mine = clone(base); mine.trackerCleared = true;
  const latest = clone(base); latest.holes[1].putts = 2; latest.holeLog.push({ hole: 2, at: 2 }); latest.holes[2] = { putts: null };
  const out = merge3(base, mine, latest);
  assert.equal(out.trackerCleared, true);
  assert.equal(out.holes[1].putts, 2);
  assert.equal(out.holeLog.length, 2);
  assert.ok(out.holes[2]);
});

test('merge3: deletions, both-changed (this save wins), arrays of new length', () => {
  const base = { a: 1, b: { x: 1 }, list: [1, 2], gone: true };
  const mine = { a: 2, b: { x: 1 }, list: [1, 2, 3] };          // deleted `gone`, changed a, grew list
  const latest = { a: 3, b: { x: 9 }, list: [1, 2], gone: true, extra: 'kept' };
  assert.deepEqual(merge3(base, mine, latest), { a: 2, b: { x: 9 }, list: [1, 2, 3], extra: 'kept' });
  assert.equal(merge3(base, base, latest), latest);
});

test('assignInPlace keeps nested objects a screen holds', () => {
  const round = { holes: { 1: { putts: 1 } }, old: 1 };
  const held = round.holes[1];
  assignInPlace(round, { holes: { 1: { putts: 2, chips: 1 }, 2: {} } });
  assert.equal(held.putts, 2);
  assert.equal(held.chips, 1);
  assert.ok(!('old' in round));
  assert.ok(round.holes[2]);
});

const STORES = ['courses', 'rounds', 'shots', 'settings'];
const haveOf = (o) => Object.fromEntries(STORES.map((s) => [s, new Map((o[s] ?? []).map((r) => [r.id ?? r.key, r]))]));

test('planImport: newer copies win, finished beats in progress, undated differences are asked about', () => {
  const phone = haveOf({
    rounds: [
      { id: 'done', status: 'done', holes: { 1: { putts: 2 } } },                 // finished on the phone, no date
      { id: 'dated', status: 'done', updatedAt: '2026-12-10T00:00:00Z', note: 'phone' },
      { id: 'undated', status: 'active', note: 'phone' },
    ],
    shots: [{ id: 's1', roundId: 'done', lat: 1 }],
  });
  const file = { app: 'golftracker', rounds: [
    { id: 'done', status: 'active', holes: {} },                                // older in-progress copy
    { id: 'dated', status: 'done', updatedAt: '2026-12-01T00:00:00Z', note: 'file' },
    { id: 'undated', status: 'active', note: 'file' },
    { id: 'new', status: 'done' },
  ], shots: [{ id: 's1', roundId: 'done', lat: 1 }], settings: [{ key: 'bag', value: ['Dr'] }] };
  const p = planImport(file, STORES, phone);
  assert.deepEqual(p.kept.map((i) => i.id).sort(), ['dated', 'done']);
  assert.deepEqual(p.undated.map((i) => i.id), ['undated']);
  assert.deepEqual(p.added.map((i) => i.id).sort(), ['bag', 'new']);
  assert.deepEqual(p.unchanged.map((i) => i.id), ['s1']);
  assert.equal(countText(p.added), '1 round, 1 setting');
});

test('planImport: a damaged file is refused before anything is planned', () => {
  assert.throws(() => planImport({ app: 'nope' }, STORES, haveOf({})), /not a Golf Tracker backup/);
  assert.throws(() => planImport({ app: 'golftracker', rounds: [{ id: 'a' }, { name: 'no id' }] }, STORES, haveOf({})), /record 2 has no id.*Nothing was imported/);
  assert.throws(() => planImport({ app: 'golftracker', shots: {} }, STORES, haveOf({})), /isn't a list/);
});

test('same() ignores undefined keys', () => {
  assert.ok(same({ a: 1, b: undefined }, { a: 1 }));
  assert.ok(!same([1], [1, 2]));
});

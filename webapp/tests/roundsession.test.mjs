import test from 'node:test';
import assert from 'node:assert/strict';
import { strandedRound } from '../js/roundsession.js';

// A round finished while the tracker was away leaves the tracker in its
// locked round: it keeps recording and can't sleep. Ended when it connects.
test('a locked tracker round with no round in play is ended', async () => {
  const now = Date.parse('2026-12-18T10:00:00Z');
  const t = { state: 'connected', capture: { session: true, locked: true } };
  const done = [{ id: 'a', tracker: true, status: 'done', date: '2026-12-18T05:00:00Z' }];
  assert.equal(await strandedRound(t, null, now, done), true);
  // A tracker round still in play keeps it.
  assert.equal(await strandedRound(t, null, now, [...done, { id: 'b', tracker: true, status: 'active', date: '2026-12-18T08:00:00Z' }]), false);
  assert.equal(await strandedRound(t, 'b', now, done), false);
  // An old unfinished round (over 12 hours) doesn't.
  assert.equal(await strandedRound(t, null, now, [{ id: 'c', tracker: true, status: 'active', date: '2026-12-16T08:00:00Z' }]), true);
  // A practice recording or a round started on the Tracker screen isn't locked.
  assert.equal(await strandedRound({ ...t, capture: { session: true, locked: false } }, null, now, done), false);
  assert.equal(await strandedRound({ ...t, capture: { session: false, locked: true } }, null, now, done), false);
  assert.equal(await strandedRound({ ...t, state: 'lost' }, null, now, done), false);
});

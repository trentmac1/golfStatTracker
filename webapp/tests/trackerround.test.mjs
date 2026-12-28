import test from 'node:test';
import assert from 'node:assert/strict';
import { planTrackerShots, roundTrackerData, shotId } from '../js/trackerround.js';
import { encodeLogStart, encodeSession, encodeSwing, encodeLabel, decodeRecord } from '../js/capturelog.js';
import { fromLocal } from '../js/geo.js';
import { sortShots } from '../js/stats.js';
import { strokeId } from '../js/shortgame.js';

// Two holes side by side: hole 1 runs north 350 m, hole 2 comes back south
// 300 m, 60 m to the east. Hole 2's tee is next to hole 1's green.
const O = { lat: -27.23, lon: 152.97 };
const at = (x, y) => fromLocal(O, { x, y });
const course = {
  holes: [
    { n: 1, par: 4, tee: at(0, 0), green: at(0, 350), shape: { polygon: [at(-12, 338), at(12, 338), at(12, 362), at(-12, 362)].map((p) => [p.lat, p.lon]) } },
    { n: 2, par: 4, tee: at(40, 360), green: at(60, 60) },
    { n: 3, par: 3, tee: at(80, 40), green: at(200, 40) },
  ],
};
const t0 = Date.parse('2026-10-25T00:00:00Z');
const round = { id: 'r1', date: new Date(t0).toISOString(), holeList: [1, 2, 3], holes: {}, tracker: true, holeLog: [{ hole: 1, at: t0 }], trackerDismissed: [] };

test('nothing on a green is a shot or a possible shot', async () => {
  const { onGreen } = await import('../js/trackerround.js');
  const { REJECT } = await import('../js/capturelog.js');
  assert.equal(onGreen(course, at(3, 355)), true);
  assert.equal(onGreen(course, at(0, 330)), false);           // chip 8 m short of the green
  assert.equal(onGreen(course, at(60, 60)), false);           // hole 2 has no outline
  const swings = [swing(7, 2, 60000, at(0, 2)), swing(7, 3, 700000, at(3, 355))];   // tee shot, then a putt
  const rejects = [swing(7, 4, 760000, at(-4, 350), { reasons: REJECT.noImpact, impactLevel: 600, lowImpact: 2000, buildup: 160 })];
  const plan = planTrackerShots({ round, course, shots: [], swings, presses: [], rejects });
  assert.deepEqual(plan.add.map((s) => s.tracker.seq), [2]);
  assert.equal(plan.possible.length, 0);
});

// The hole rules themselves are tested in holeplay.test.mjs; these check
// the planner uses them.
const putt = (seq, ms, p) => ({ logId: 7, seq, time: Math.floor((t0 + ms) / 1000), deviceMs: ms, pos: p, hdop: 1, peak: 40, area: 20, pre: 2, durMs: 600, other: 4, neg: 0, high: 4 });

test('planning: each shot goes on the hole the whole round says, wherever it was hit from', () => {
  const swings = [
    swing(7, 2, 60000, at(0, 2)),           // tee shot on 1
    swing(7, 3, 300000, at(58, 200)),       // sliced onto 2's fairway: still hole 1
    swing(7, 4, 600000, at(25, 345)),       // chip from beside 1's green, 15 m from 2's tee: hole 1
    swing(7, 5, 1000000, at(41, 358)),      // off 2's tee after putting out on 1, the app still on 1
    swing(7, 6, 1300000, at(5, 150)),       // hooked back onto 1's fairway: hole 2
  ];
  const strokes = [putt(20, 700000, at(3, 348)), putt(21, 730000, at(1, 350))];
  const plan = planTrackerShots({ round, course, shots: [], swings, presses: [], strokes });
  assert.deepEqual(plan.add.map((s) => [s.tracker.seq, s.hole, s.maybeHole ?? null]), [[2, 1, null], [3, 1, null], [4, 1, null], [5, 2, null], [6, 2, null]]);
  assert.deepEqual(plan.add.map((s) => s.lie), ['tee', null, null, 'tee', null]);
  assert.equal(plan.play.current.hole, 2);
});

test('planning: a tracker shot moves to its hole as the round goes on, and one the player chose stays', () => {
  const swings = [swing(7, 2, 60000, at(0, 2)), swing(7, 3, 300000, at(2, 210)), swing(7, 4, 600000, at(25, 352))];
  // Before 0.32.0 the third swing (by the 2nd tee) went on hole 2 as its tee shot.
  const old = (seq, hole, extra = {}) => { const w = swings.find((x) => x.seq === seq); return { id: shotId(7, seq), roundId: 'r1', hole, seq, lat: w.pos.lat, lon: w.pos.lon, time: w.time * 1000, source: 'tracker', lie: seq === 2 || hole === 2 ? 'tee' : null, ...extra }; };
  const shots = [old(2, 1), old(3, 1), old(4, 2)];
  const strokes = [putt(20, 700000, at(3, 348)), putt(21, 730000, at(1, 350))];
  const plan = planTrackerShots({ round, course, shots, swings, presses: [], strokes });
  assert.deepEqual(plan.remove, []);
  assert.equal(plan.moved, 1);
  assert.deepEqual(plan.update.map((s) => [s.id, s.hole, s.lie]), [[shotId(7, 4), 1, null]]);
  // What moved, for the scorecard's "Check shots are on the right holes".
  assert.deepEqual(plan.moves, [{ id: shotId(7, 4), from: 2, to: 1, time: shots[2].time }]);
  // Chosen by hand on hole 2: left there.
  const mine = [old(2, 1), old(3, 1), old(4, 2, { holeByHand: true })];
  const plan2 = planTrackerShots({ round, course, shots: mine, swings, presses: [], strokes });
  assert.equal(plan2.moved, 0);
  assert.equal(mine[2].hole, 2);
});

test('planning: a shot that could be either hole is on both until later shots settle it', () => {
  // No putts or track: the swing by the 2nd tee could be a chip on 1 or the tee shot on 2.
  const swings = [swing(7, 2, 60000, at(0, 2)), swing(7, 3, 300000, at(2, 210)), swing(7, 4, 480000, at(36, 357))];
  const plan = planTrackerShots({ round, course, shots: [], swings, presses: [] });
  const s4 = plan.add.find((s) => s.tracker.seq === 4);
  assert.ok(s4.maybeHole != null, `on ${s4.hole} only`);
  assert.deepEqual([s4.hole, s4.maybeHole].sort(), [1, 2]);
  // The next swing is down 2's fairway: the one by the tee was 2's tee shot.
  const later = [...swings, swing(7, 5, 700000, at(52, 200))];
  const shots = plan.add;
  const plan2 = planTrackerShots({ round, course, shots, swings: later, presses: [] });
  const moved = shots.find((s) => s.tracker.seq === 4);
  assert.equal(moved.hole, 2);
  assert.equal(moved.maybeHole, undefined);
  assert.equal(plan2.add[0].hole, 2);
});

test('the CSV gives a shot that could be either hole its other hole', async () => {
  const { roundCsv } = await import('../js/export.js');
  const swings = [swing(7, 2, 60000, at(0, 2)), swing(7, 3, 300000, at(2, 210)), swing(7, 4, 480000, at(36, 357))];
  const plan = planTrackerShots({ round, course, shots: [], swings, presses: [] });
  const csv = roundCsv(course, round, plan.add).split('\n');
  const head = csv.findIndex((l) => l.startsWith('date,course,round_id,hole,shot'));
  const cols = csv[head].split(',');
  assert.equal(cols.at(-1), 'maybe_hole');
  const rows = csv.slice(head + 1).map((l) => l.split(','));
  const s4 = plan.add.find((s) => s.tracker.seq === 4);
  assert.equal(rows.length, 3);
  // One row names the other hole; it's on the hole it counts on.
  const either = rows.filter((r) => r.at(-1) !== '');
  assert.equal(either.length, 1);
  assert.deepEqual([either[0][3], either[0].at(-1)], [String(s4.hole), String(s4.maybeHole)]);
});

test('planning: in a finished round, the last hole\'s tee shot by the green before stays on it (its score was entered)', () => {
  // Hole 3's tee is 28 m from hole 2's green. No putts or track: the scores
  // entered by hand say hole 3 was played, so its one shot is its tee shot.
  const swings = [swing(7, 2, 60000, at(0, 2)), swing(7, 3, 300000, at(2, 210)), swing(7, 5, 840000, at(40, 362)),
    swing(7, 6, 1080000, at(52, 150)), swing(7, 7, 1680000, at(80, 40))];
  const hole = (putts, score) => ({ putts, score, chips: 0, bunker: 0, penalties: 0, fairway: null, greenPos: null });
  const done = { ...round, status: 'done', finishedAt: new Date(t0 + 2280000).toISOString(), holes: { 1: hole(2, 5), 2: hole(2, 4), 3: hole(1, 3) } };
  const plan = planTrackerShots({ round: done, course, shots: [], swings, presses: [] });
  const s7 = plan.add.find((s) => s.tracker.seq === 7);
  assert.equal(s7.hole, 3);
  assert.equal(s7.maybeHole, undefined);
});

test('planning: a shot from the next fairway stays on the hole in play', () => {
  const swings = [swing(7, 2, 60000, at(0, 2)), swing(7, 3, 300000, at(60, 220)), swing(7, 4, 600000, at(20, 320))];
  const plan = planTrackerShots({ round, course, shots: [], swings, presses: [] });
  assert.deepEqual(plan.add.map((s) => s.hole), [1, 1, 1]);
  assert.deepEqual(plan.add.map((s) => s.lie), ['tee', null, null]);
});

const swing = (logId, seq, ms, p, extra = {}) => ({ logId, seq, time: Math.floor((t0 + ms) / 1000), pos: p, hdop: 1, peakGyro: 700, impactLevel: 9000, ...extra });

test('planning: adds new swings, skips deleted ones and ones already marked by hand', () => {
  const swings = [swing(7, 2, 60000, at(0, 2)), swing(7, 3, 300000, at(3, 200)), swing(7, 4, 600000, at(1, 300))];
  const manual = { id: 'm1', roundId: 'r1', hole: 1, seq: 1, lat: at(2, 198).lat, lon: at(2, 198).lon, time: t0 + 290000, source: 'manual' };
  const r = { ...round, trackerDismissed: [shotId(7, 4)] };
  const plan = planTrackerShots({ round: r, course, shots: [manual], swings, presses: [] });
  assert.deepEqual(plan.add.map((s) => s.id), [shotId(7, 2)]);
  assert.equal(plan.add[0].source, 'tracker');
  assert.equal(plan.add[0].hole, 1);
  assert.equal(plan.add[0].lie, 'tee');
  assert.equal(plan.remove.length, 0);
  // In play order with the shot marked by hand.
  const order = sortShots([manual, ...plan.add]).map((s) => s.id);
  assert.deepEqual(order, [shotId(7, 2), 'm1']);
});

test('planning: an untouched tracker shot that no longer counts is removed; an edited one stays', () => {
  const old = (seq, extra = {}) => ({ id: shotId(7, seq), roundId: 'r1', hole: 1, seq, lat: O.lat, lon: O.lon, time: t0, source: 'tracker', ...extra });
  const plan = planTrackerShots({ round, course, shots: [old(2), old(3, { club: '7i' })], swings: [], presses: [] });
  assert.deepEqual(plan.remove, [shotId(7, 2)]);
});

test('from capture records: swings in the round become shots, presses are counted per hole, same-spot practice swings are left out', () => {
  const logId = 0x51;
  const ctx = (ms, p) => ({ time: Math.floor((t0 + ms) / 1000), deviceMs: 100000 + ms, pos: p, hdop: 1, sats: 9 });
  const bytes = [
    encodeLogStart(0, logId),
    encodeSession(1, true, ctx(0, at(0, 0)), 250, 1000),
    encodeSwing(2, ctx(50000, at(0, 1))),             // practice swing on the tee
    encodeSwing(3, ctx(80000, at(1, 1))),             // tee shot, 30 s later, same spot
    encodeSwing(4, ctx(400000, at(2, 210))),          // second shot
    encodeLabel(5, ctx(700000, at(0, 340))),          // a chip, by button
    encodeLabel(6, ctx(760000, at(0, 350))),          // a putt
    encodeSwing(7, ctx(-3600000, at(0, 0))),          // an hour before the round: not this round
  ];
  const rows = bytes.map((b) => ({ ...decodeRecord(b), bytes: b, logId }));
  const { swings, presses } = roundTrackerData(round, rows, t0 + 3600000);
  assert.equal(presses.length, 2);
  assert.equal(swings.length, 2);                      // one of the tee pair, and the second shot
  assert.ok(!swings.some((w) => w.seq === 7));
  const plan = planTrackerShots({ round, course, shots: [], swings, presses });
  assert.equal(plan.add.length, 2);
  assert.ok(plan.add.every((s) => s.hole === 1));
  assert.deepEqual(plan.presses, { 1: 2 });
});

test('possible shots: hidden swings and near-miss rejects, not next to a shot, not dismissed', async () => {
  const { nearMiss } = await import('../js/trackerround.js');
  const { REJECT } = await import('../js/capturelog.js');
  const w = (seq, ms, p, extra = {}) => ({ logId: 7, seq, time: Math.floor((t0 + ms) / 1000), pos: p, hdop: 1, peakGyro: 600, impactLevel: 2000, ...extra });
  const swings = [w(2, 60000, at(0, 2))];                                     // the tee shot
  const hidden = [
    { ...w(3, 70000, at(1, 3)), why: 'same spot' },                           // practice swing next to it: not shown
    { ...w(4, 400000, at(2, 315)), why: 'thud' },                             // approach short of the green, hidden as a thud: shown
  ];
  const rejects = [
    w(5, 700000, at(0, 330), { reasons: REJECT.noImpact, impactLevel: 600, lowImpact: 1700, buildup: 160 }),  // chip with a quiet strike: shown
    w(6, 800000, at(0, 340), { reasons: REJECT.noImpact | REJECT.moving, impactLevel: 600 }),   // two rules: not shown
    w(7, 900000, at(0, 345), { reasons: REJECT.moving, still: 300 }),           // walking about: not shown
    w(8, 950000, at(0, 348), { reasons: REJECT.noBuildup, buildup: 90, peakGyro: 200 }),   // too small: not shown
  ];
  assert.equal(nearMiss(rejects[0]), 'no strike heard');
  assert.equal(nearMiss(rejects[1]), null);
  // 31 Oct tuning: a quiet strike needs a real build-up and a low-band thump;
  // moving just before needs a loud strike.
  assert.equal(nearMiss({ ...rejects[0], lowImpact: 900 }), null);
  assert.equal(nearMiss({ ...rejects[0], buildup: 120 }), null);
  assert.equal(nearMiss(w(9, 0, at(0, 0), { reasons: REJECT.moving, still: 116, impactLevel: 3243 })), 'you were moving just before');
  assert.equal(nearMiss(w(9, 0, at(0, 0), { reasons: REJECT.moving, still: 116, impactLevel: 1500 })), null);
  assert.equal(nearMiss(w(9, 0, at(0, 0), { reasons: REJECT.moving, still: 130, impactLevel: 4000 })), null);
  const plan = planTrackerShots({ round, course, shots: [], swings, presses: [], hidden, rejects });
  assert.deepEqual(plan.possible.map((p) => p.seq), [4, 5]);
  assert.ok(plan.possible.every((p) => p.hole === 1));
  assert.match(plan.possible[0].why, /thud/);
  const r2 = { ...round, trackerDismissed: [shotId(7, 4)] };
  assert.deepEqual(planTrackerShots({ round: r2, course, shots: [], swings, presses: [], hidden, rejects }).possible.map((p) => p.seq), [5]);
  // An accepted possible is a touched tracker shot: never removed by sync.
  const accepted = { id: shotId(7, 4), roundId: 'r1', hole: 1, seq: 9, lat: at(2, 315).lat, lon: at(2, 315).lon, time: t0 + 400000, source: 'tracker', accepted: true };
  const plan3 = planTrackerShots({ round, course, shots: [accepted], swings, presses: [], hidden, rejects });
  assert.equal(plan3.remove.length, 0);
  assert.deepEqual(plan3.possible.map((p) => p.seq), [5]);
});

test('possible shots: rehearsals up to 3 minutes after a shot and near a louder possible shot stay hidden', async () => {
  const w = (seq, ms, p, extra = {}) => ({ logId: 7, seq, time: Math.floor((t0 + ms) / 1000), pos: p, hdop: 1, peakGyro: 600, impactLevel: 2000, ...extra });
  const swings = [w(2, 60000, at(0, 2))];                                      // the tee shot
  const hidden = [
    { ...w(3, 200000, at(8, 6)), why: 'thud' },                                // rehearsal 140 s later, 9 m away: not shown
    { ...w(4, 300000, at(1, 200), { impactLevel: 1500 }), why: 'thud' },       // second shot
    { ...w(5, 420000, at(9, 205), { impactLevel: 1200 }), why: 'thud' },       // 2 min later, 10 m away, quieter: not shown
    { ...w(6, 500000, at(0, 2)), why: 'thud' },                                // back on the tee 7 min later: shown
  ];
  const bare = { holes: course.holes.map(({ shape, ...h }) => h) };   // no green outlines: distance from the green unknown
  const plan = planTrackerShots({ round, course: bare, shots: [], swings, presses: [], hidden, rejects: [] });
  assert.deepEqual(plan.possible.map((p) => p.seq), [4, 6]);
});

test('possible shots: hidden swings more than 40 m from every green are left out, rejects are not', async () => {
  const { metresFromGreen, HIDDEN_GREEN_M } = await import('../js/trackerround.js');
  const { REJECT } = await import('../js/capturelog.js');
  assert.equal(metresFromGreen(course, at(0, 350)), 0);
  assert.ok(Math.abs(metresFromGreen(course, at(0, 318)) - 20) < 0.5);
  assert.equal(metresFromGreen({ holes: [{ n: 1 }] }, at(0, 0)), null);
  assert.equal(HIDDEN_GREEN_M, 40);
  const w = (seq, ms, p, extra = {}) => ({ logId: 7, seq, time: Math.floor((t0 + ms) / 1000), pos: p, hdop: 1, peakGyro: 600, impactLevel: 2000, ...extra });
  const hidden = [
    { ...w(3, 100000, at(0, 150)), why: 'thud' },     // 188 m out: not shown
    { ...w(4, 400000, at(0, 305)), why: 'thud' },     // 33 m short: shown
  ];
  const rejects = [w(5, 200000, at(0, 200), { reasons: REJECT.noImpact, impactLevel: 600, lowImpact: 1700, buildup: 160 })];  // far out, but a reject: shown
  const plan = planTrackerShots({ round, course, shots: [], swings: [], presses: [], hidden, rejects });
  assert.deepEqual(plan.possible.map((p) => p.seq), [5, 4]);
});

test('a new round copies the tracker to the phone, then clears it, once', async () => {
  const { clearTrackerForRound, cursor } = await import('../js/trackerround.js');
  const { tracker, OP } = await import('../js/transport.js');
  await tracker.connect('fake', { tick: 10 });
  for (let t = 0; !tracker.capture && t < 2000; t += 10) await new Promise((r) => setTimeout(r, 10));
  // Leave a round's worth of records on the tracker.
  await tracker.send(OP.startRound);
  await new Promise((r) => setTimeout(r, 300));
  await tracker.send(OP.endRound);
  await new Promise((r) => setTimeout(r, 30));
  const oldLog = tracker.capture.logId;
  assert.ok(tracker.capture.nextSeq > 1);

  const phone = [];
  const sync = () => tracker.syncLog(cursor(phone.filter((r) => r.logId === oldLog)), (b) => { phone.push({ logId: oldLog, seq: b[4] | (b[5] << 8) }); });
  const have = async (id) => cursor(phone.filter((r) => r.logId === id));
  let saved = 0;
  const r = { id: 'r9', tracker: true };

  // A copy that never completes: nothing is cleared.
  await assert.rejects(clearTrackerForRound(r, { sync: async () => {}, have, save: () => saved++, note: async () => {} }), /wasn't cleared/);
  assert.equal(tracker.capture.logId, oldLog);
  assert.equal(r.trackerCleared, undefined);

  const res = await clearTrackerForRound(r, { sync, have, save: () => { saved++; r.trackerCleared = true; }, note: async () => {} });
  assert.deepEqual(res, { cleared: true });
  assert.notEqual(tracker.capture.logId, oldLog);
  assert.ok(phone.length >= 3 && (await have(oldLog)) >= 3);
  assert.equal(r.trackerCleared, true);
  assert.equal(saved, 1);
  // Reconnecting mid-round doesn't clear again.
  const now = tracker.capture.logId;
  assert.equal(await clearTrackerForRound(r, { sync, have, save: () => { saved++; r.trackerCleared = true; }, note: async () => {} }), null);
  assert.equal(tracker.capture.logId, now);
  await tracker.disconnect();
});

// Architecture review C4: a record that never arrives whole is given up on
// after two syncs, so the rest of the log can sync and be cleared.
test('damaged records: placeholder after two missed syncs, only for gaps below what arrived', async () => {
  const { damagedPlaceholders, cursor, checkedErase } = await import('../js/trackerround.js');
  const misses = {};
  // Records 0-4 and 6-9 on the phone; 5 keeps failing its checksum.
  const seqs = [0, 1, 2, 3, 4, 6, 7, 8, 9];
  assert.deepEqual(damagedPlaceholders(77, seqs, 9, misses), []);
  assert.equal(misses['77-5'], 1);
  const out = damagedPlaceholders(77, seqs, 9, misses);
  assert.deepEqual(out.map((r) => [r.id, r.seq, r.damaged]), [['77-5', 5, true]]);
  assert.equal(cursor([...seqs, 5]), 10);
  // A gap above the last record received isn't counted (it may still come).
  const m2 = {};
  damagedPlaceholders(1, [0, 1, 2], 2, m2);
  assert.deepEqual(m2, {});
  assert.ok(checkedErase('0.8.0') && checkedErase('1.0.0') && !checkedErase('0.7.1') && !checkedErase(undefined));
});

test('erase with the expected next seq (M5): encoded as 7 bytes; older form unchanged', async () => {
  const { encodeControl, OP } = await import('../js/transport.js');
  assert.deepEqual([...encodeControl(OP.eraseLog, { logId: 0x01020304, nextSeq: 0x0506 })], [OP.eraseLog, 4, 3, 2, 1, 6, 5]);
  assert.deepEqual([...encodeControl(OP.eraseLog, 0x01020304)], [OP.eraseLog, 4, 3, 2, 1]);
});

// A clear the tracker refuses (firmware 0.8.0: it saved a record after the
// phone checked) is synced and tried again, not left until a reconnect.
test('a refused clear is synced and tried again', async () => {
  const { clearTrackerForRound, cursor } = await import('../js/trackerround.js');
  const { tracker, OP } = await import('../js/transport.js');
  const { encodeLabel } = await import('../js/capturelog.js');
  await tracker.connect('fake', { tick: 10 });
  for (let t = 0; !tracker.capture && t < 2000; t += 10) await new Promise((r) => setTimeout(r, 10));
  await tracker.send(OP.startRound);
  await new Promise((r) => setTimeout(r, 300));
  await tracker.send(OP.endRound);   // no more pretend swings: only the one below
  await new Promise((r) => setTimeout(r, 30));
  const ft = tracker.transport;
  const oldLog = tracker.capture.logId;
  const phone = [];
  const sync = () => tracker.syncLog(cursor(phone.filter((r) => r.logId === oldLog)), (b) => { phone.push({ logId: oldLog, seq: b[4] | (b[5] << 8) }); });
  const have = async (id) => cursor(phone.filter((r) => r.logId === id));
  let first = true, erases = 0, late = null;
  // The status the phone checks against is a moment old the first time: a
  // record lands between the check and the erase.
  const fresh = async () => {
    const c = { ...tracker.capture };
    if (first) { first = false; late = ft.append((q) => encodeLabel(q, ft.ctx(), null, null)); ft.capture.nextSeq = ft.log.length; }
    return c;
  };
  const send = tracker.send.bind(tracker);
  tracker.send = (op, arg) => { if (op === OP.eraseLog) erases++; return send(op, arg); };
  const r = { id: 'r10', tracker: true };
  try {
    const res = await clearTrackerForRound(r, { sync, have, fresh, firmware: () => '0.8.0', waitMs: 300, save: () => {}, note: async () => {} });
    assert.deepEqual(res, { cleared: true });
    assert.equal(erases, 2);
    assert.notEqual(tracker.capture.logId, oldLog);
    assert.equal(r.trackerCleared, true);
    // Every record of the old log reached the phone, the late one included.
    assert.ok(late != null && phone.some((p) => p.seq === late));
  } finally {
    tracker.send = send;
    await tracker.disconnect();
  }
});

test('storage filling up mid-round is cleared only with the checked erase', async () => {
  const { storageNearlyFull } = await import('../js/trackerround.js');
  assert.equal(storageNearlyFull({ usedKb: 1500, totalKb: 2048 }, '0.8.0'), true);
  assert.equal(storageNearlyFull({ usedKb: 900, totalKb: 2048 }, '0.8.0'), false);
  assert.equal(storageNearlyFull({ usedKb: 100, totalKb: 2048, full: true }, '0.8.1'), true);
  assert.equal(storageNearlyFull({ usedKb: 1900, totalKb: 2048 }, '0.7.1'), false);
  assert.equal(storageNearlyFull(null, '0.8.0'), false);
});

// ---------- a round in a cart (0.34.0) ----------
const STAND = [-0.17, 0.98, -0.07].map((v) => v / Math.hypot(-0.17, 0.98, -0.07));
const SIT = [0.2, 0.15, 0.97].map((v) => v / Math.hypot(0.2, 0.15, 0.97));

test('from capture records in a cart: nothing from sitting in it or getting in or out is a shot, a possible shot or a putt', async () => {
  const { encodeTrack, encodeStroke, KIND, REJECT } = await import('../js/capturelog.js');
  const logId = 0x52;
  const ctx = (ms, p) => ({ time: Math.floor((t0 + ms) / 1000), deviceMs: 100000 + ms, pos: p, hdop: 1, sats: 9 });
  const golf = (seq, ms, p) => encodeSwing(seq, ctx(ms, p), { turn: 1, still: 5, up: STAND });
  // Tee shot, a 30 s ride up hole 1 (sitting, 120 m), second shot, a pitch, putts.
  const rideFrom = 100000, rideTo = 130000;
  const secs = [];
  for (let ms = 60000; ms < 200000; ms += 1000) secs.push({ ms, gravity: ms >= rideFrom && ms < rideTo ? SIT : STAND });
  const tracks = [];
  for (let i = 0; i < secs.length; i += 8) {
    const ms = secs[i].ms, y = ms < rideFrom ? 2 : ms >= rideTo ? 122 : 2 + ((ms - rideFrom) / 30000) * 120;
    tracks.push(encodeTrack(200 + i / 8, ctx(ms, at(0, y)), secs.slice(i, i + 8), ms >= rideFrom && ms < rideTo ? 4.5 : 0.3));
  }
  const reject = (seq, ms, p, turn) => ({ ...ctx(ms, p), kind: KIND.reject, type: 'reject', seq, crcOk: true, peakGyro: 600, impactLevel: 900, lowImpact: 2500, buildup: 170, still: 40, jolt: 1, impactMs: 10, reasons: REJECT.noImpact, trigger: 250, turn });
  const bytes = [
    encodeLogStart(0, logId), encodeSession(1, true, ctx(0, at(0, 0)), 250, 1000),
    golf(2, 60000, at(0, 2)),                                                   // tee shot
    encodeSwing(3, ctx(rideTo + 2000, at(0, 122)), { up: STAND }),              // getting out of the cart: a knock
    encodeSwing(4, ctx(rideFrom + 10000, at(0, 42)), { up: SIT }),              // a bump while riding, sitting
    golf(5, 160000, at(1, 124)),                                                // second shot
    golf(6, 400000, at(2, 320)),                                                // pitch 30 m short
    golf(7, 700000, at(80, 40)),                                                // hole 3's tee shot (the axis needs three)
    encodeStroke(30, ctx(rideFrom + 5000, at(0, 22))),                          // rattling about in the cart
    encodeStroke(31, ctx(420000, at(2, 330)), { gravity: SIT }),                // crouched: picking up a ball marker
    encodeStroke(32, ctx(500000, at(1, 348)), { gravity: STAND }),              // a putt
    ...tracks,
  ];
  const rows = [...bytes.map((b) => ({ ...decodeRecord(b), bytes: b, logId })), { ...reject(40, rideTo + 4000, at(0, 122), 30), logId }, { ...reject(41, 300000, at(1, 250), 30), logId },
    { ...reject(42, 550000, at(30, 250), 5), logId }];
  const data = roundTrackerData(round, rows, t0 + 3600000);
  assert.deepEqual(data.swings.map((w) => w.seq), [2, 5, 6, 7]);
  assert.deepEqual(data.hidden.map((w) => [w.seq, w.why]), [[4, 'cart'], [3, 'cart']]);
  assert.deepEqual(data.rejects.map((j) => [j.seq, j.maybe]), [[41, true], [42, false]]);
  assert.deepEqual(data.strokes.map((c) => c.seq), [32]);
  // Hidden in a cart: never offered as a possible shot, even by a green.
  const near = data.hidden.map((w) => ({ ...w, pos: at(3, 330) }));
  const plan = planTrackerShots({ round, course, shots: [], ...data, hidden: near });
  assert.ok(!plan.possible.some((p) => p.kind === 'hidden'));
  assert.deepEqual(plan.possible.map((p) => p.seq), [41]);   // 42 never turned like a golf swing: no pin (0.35.0)
});

test('planning: another swing from a spot the player already answered for is not added', () => {
  const pick = swing(7, 5, 400000, at(1, 201));                  // the swing the rules choose now
  const other = { ...swing(7, 4, 380000, at(2, 200)), why: 'same spot' };   // the one they chose before
  const old = (extra = {}) => ({ id: shotId(7, 4), roundId: 'r1', hole: 1, seq: 1, lat: other.pos.lat, lon: other.pos.lon, time: other.time * 1000, source: 'tracker', ...extra });
  // Deleted there: the other swing doesn't come back in its place.
  const gone = planTrackerShots({ round: { ...round, trackerDismissed: [shotId(7, 4)] }, course, shots: [], swings: [pick], presses: [], hidden: [other] });
  assert.equal(gone.add.length, 0);
  // Kept and changed (a club): it stays the shot there, with no twin.
  const mine = planTrackerShots({ round, course, shots: [old({ club: '7i' })], swings: [pick], presses: [], hidden: [other] });
  assert.deepEqual([mine.add.length, mine.remove.length], [0, 0]);
  // Untouched: the better swing takes its place.
  const swap = planTrackerShots({ round, course, shots: [old()], swings: [pick], presses: [], hidden: [other] });
  assert.deepEqual(swap.remove, [shotId(7, 4)]);
  assert.deepEqual(swap.add.map((s) => s.id), [shotId(7, 5)]);
  // A cart swing deleted nearby doesn't stop a real shot from there.
  const cart = planTrackerShots({ round: { ...round, trackerDismissed: [shotId(7, 4)] }, course, shots: [], swings: [pick], presses: [], hidden: [{ ...other, why: 'cart' }] });
  assert.deepEqual(cart.add.map((s) => s.id), [shotId(7, 5)]);
});

// ---------- quiet swings, ? pins, marks made late, finished rounds (0.35.0) ----------
const golfRound = async (extra) => {
  const { KIND, REJECT } = await import('../js/capturelog.js');
  const logId = 0x53;
  const ctx = (ms, p) => ({ time: Math.floor((t0 + ms) / 1000), deviceMs: 100000 + ms, pos: p, hdop: 1, sats: 9 });
  const golf = (seq, ms, p, o = {}) => encodeSwing(seq, ctx(ms, p), { turn: 1, still: 5, ...o });
  const reject = (seq, ms, p, o = {}) => ({ ...ctx(ms, p), kind: KIND.reject, type: 'reject', seq, crcOk: true, logId, peakGyro: 700, impactLevel: 620, lowImpact: 300,
    buildup: 260, still: 9, jolt: 1, impactMs: 10, reasons: REJECT.noImpact, trigger: 250, turn: 58, ...o });
  // Hole 1's tee shot, a shot up the hole and two on hole 3: the session knows its up.
  const bytes = [encodeLogStart(0, logId), encodeSession(1, true, ctx(0, at(0, 0)), 250, 1000),
    golf(2, 60000, at(0, 2)), golf(3, 200000, at(2, 150)), golf(4, 1500000, at(80, 40)), golf(5, 1700000, at(190, 40))];
  const rows = [...bytes, ...(extra.bytes?.(golf, ctx) ?? [])].map((b) => ({ ...decodeRecord(b), bytes: b, logId }));
  return { logId, data: roundTrackerData(round, [...rows, ...(extra.rejects?.(reject, REJECT) ?? [])], t0 + 3600000) };
};
const seqs = (plan) => plan.add.map((s) => s.tracker.seq).sort((a, b) => a - b);

test('quiet swings: one the tracker dropped for its sound, but that turned like a golf swing, is a shot', async () => {
  const { data } = await golfRound({
    bytes: (golf, ctx) => [encodeSwing(12, ctx(420000, at(4, 262)), {})],             // a loud knock by the ball, no turn
    rejects: (reject, REJECT) => [
      reject(11, 400000, at(4, 260)),                                                 // the approach, struck quietly
      reject(13, 900000, at(30, 200), { impactLevel: 410 }),                          // a practice swing in the air
      reject(14, 950000, at(34, 260), { reasons: REJECT.noImpact | REJECT.moving }),
    ],
  });
  assert.deepEqual(data.swings.map((w) => w.seq), [2, 3, 11, 4, 5]);
  assert.deepEqual(data.hidden.map((w) => [w.seq, w.why]), [[12, 'no turn']]);
  assert.deepEqual(data.rejects.map((j) => j.seq), [13, 14]);
  const plan = planTrackerShots({ round, course, shots: [], ...data });
  assert.deepEqual(seqs(plan), [2, 3, 4, 5, 11]);
  assert.equal(plan.add.find((s) => s.tracker.seq === 11).id, shotId(0x53, 11));
  assert.equal(plan.possible.some((p) => p.seq === 12), false);                       // beside the shot
});

test('? pins: only what turned something like a golf swing, none by a green that has been putted', async () => {
  const strokes = [putt(20, 500000, at(3, 348)), putt(21, 530000, at(1, 350))];
  const { data } = await golfRound({
    rejects: (reject) => [
      reject(11, 380000, at(20, 290), { turn: 30, lowImpact: 2000 }),                 // some of a turn, before the putts
      reject(12, 640000, at(16, 352), { turn: 30, lowImpact: 2000 }),                 // the club going back in the bag, 4 m off the green
      reject(13, 900000, at(30, 200), { turn: 12, lowImpact: 2000 }),                 // walking
    ],
  });
  assert.deepEqual(data.rejects.map((j) => [j.seq, j.maybe]), [[11, true], [12, true], [13, false]]);
  const plan = planTrackerShots({ round, course, shots: [], ...data, strokes });
  assert.deepEqual(plan.possible.map((p) => p.seq), [11]);
  // With no putts felt there, the one by the green is asked about.
  assert.deepEqual(planTrackerShots({ round, course, shots: [], ...data }).possible.map((p) => p.seq), [11, 12]);
});

test('? pins: a clear golf swing dropped for another 10-15 m away is asked about', async () => {
  const { data } = await golfRound({
    bytes: (golf) => [golf(10, 380000, at(2, 230), { lowImpact: 60000 }), golf(11, 440000, at(2, 243)), golf(12, 460000, at(2, 247))],
  });
  assert.deepEqual(data.hidden.map((w) => [w.seq, w.why, w.clear]).sort((a, b) => a[0] - b[0]).map((x) => x[2]), [true, true]);
  const plan = planTrackerShots({ round, course, shots: [], ...data });
  assert.equal(plan.add.filter((s) => s.hole === 1).length, 3);
  assert.deepEqual(plan.possible.map((p) => [p.seq, p.why]), [[10, 'another swing from near here was saved']]);
});

test('planning: a shot marked by hand before the tracker\'s came over is that shot; one already on the map stays', () => {
  const swings = [swing(7, 2, 60000, at(0, 2)), swing(7, 3, 300000, at(2, 210)), swing(7, 4, 700000, at(58, 330))];
  const hand = { id: 'm1', roundId: 'r1', hole: 1, seq: 1, ...at(12, 215), time: t0 + 740000, source: 'manual' };   // dragged to where he hit it, 7 minutes on
  const late = planTrackerShots({ round, course, shots: [hand], swings, presses: [] });
  assert.deepEqual(late.add.map((s) => s.tracker.seq), [2, 4]);
  // Already found: marking another shot near it takes nothing away.
  const w = swings[1];
  const found = { id: shotId(7, 3), roundId: 'r1', hole: 1, seq: 2, lat: w.pos.lat, lon: w.pos.lon, time: w.time * 1000, source: 'tracker' };
  const both = planTrackerShots({ round, course, shots: [hand, found], swings, presses: [] });
  assert.deepEqual([both.add.map((s) => s.tracker.seq), both.remove], [[2, 4], []]);
});

test('checking a finished round only moves shots between holes: none come or go', () => {
  const swings = [swing(7, 2, 60000, at(0, 2)), swing(7, 3, 300000, at(2, 210)), swing(7, 4, 600000, at(25, 352))];
  const strokes = [putt(20, 700000, at(3, 348)), putt(21, 730000, at(1, 350)), { ...putt(22, 640000, at(3, 325)), peak: 160, area: 50, pre: 12, durMs: 400, other: 40, neg: 20, post: 30, high: 15 }];
  // As saved: the third shot was put on hole 2, a shot the rules no longer
  // find is there, and the second swing isn't (deleted or never found then).
  const old = (seq, hole, p, ms) => ({ id: shotId(7, seq), roundId: 'r1', hole, seq, ...p, time: t0 + ms, source: 'tracker', lie: null });
  const shots = () => [old(2, 1, at(0, 2), 60000), old(4, 2, at(25, 352), 600000), old(9, 1, at(4, 120), 200000)];
  const beta = { ...round, shortGame: true };
  const live = planTrackerShots({ round: beta, course, shots: shots(), swings, presses: [], strokes });
  assert.deepEqual([live.add.length, live.remove], [2, [shotId(7, 9)]]);                  // the second swing, the chip
  const done = planTrackerShots({ round: beta, course, shots: shots(), swings, presses: [], strokes, settled: true });
  assert.deepEqual([done.add, done.remove], [[], []]);
  assert.deepEqual(done.moves.map((x) => [x.id, x.from, x.to]), [[shotId(7, 4), 2, 1]]);
  // Finished, then opened again to play on: the same up to the finish, and
  // what's played after it is found as usual.
  const on = [...swings, swing(7, 5, 960000, at(63, 360))];
  const again = planTrackerShots({ round: { ...beta, settledTo: t0 + 800000 }, course, shots: shots(), swings: on, presses: [], strokes });
  assert.deepEqual([again.add.map((s) => s.id), again.remove], [[shotId(7, 5)], []]);
  // The ones it would have found before that are ? pins, to add with a tap.
  const why = 'the round was already finished';
  assert.deepEqual(again.possible.map((p) => [p.id, p.hole, p.why]), [[shotId(7, 3), 1, why], [strokeId(7, 22), 1, why]]);
});

test('chips: one the player has changed isn\'t added a second time when the real stroke turns up beside it', () => {
  const beta = { ...round, shortGame: true };
  const swings = [swing(7, 2, 60000, at(0, 2)), swing(7, 3, 300000, at(2, 210))];
  const chip = (seq, ms, p, o = {}) => ({ ...putt(seq, ms, p), peak: 160, area: 50, pre: 12, durMs: 400, other: 40, neg: 20, post: 30, high: 15, ...o });
  // The practice swing came over first and was shown as the chip.
  const practice = chip(21, 600000, at(3, 325), { neg: 100, post: 64 }), real = chip(22, 612000, at(6, 327));
  const shown = (o) => ({ id: strokeId(7, 21), roundId: 'r1', hole: 1, seq: 3, ...at(3, 325), time: t0 + 600000, source: 'tracker', shortGame: 'chip', lie: null, ...o });
  const run = (o) => planTrackerShots({ round: beta, course, shots: [shown(o)], swings, presses: [], strokes: [practice, real] });
  const left = run({ club: null }), changed = run({ club: '58' });
  assert.deepEqual([left.add.filter((s) => s.shortGame).map((s) => s.id), left.remove], [[strokeId(7, 22)], [strokeId(7, 21)]]);
  assert.deepEqual([changed.add.filter((s) => s.shortGame), changed.remove], [[], []]);
});

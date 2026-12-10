import test from 'node:test';
import assert from 'node:assert/strict';
import { fromLocal, toLocal, distance } from '../js/geo.js';
import {
  trayFor, defaultPin, displaySpots, puttLengths, firstPuttLength, firstPuttLeave, applyTrayEdit, keepTrayInStep, syncPuttLine,
  movePutt, movePin, removePutt, addPutt, addEstimate, mergeImportedRound, PIN_STEP_M,
} from '../js/puttline.js';
import { planTrackerShots, applyShortGame } from '../js/trackerround.js';
import { strokeId } from '../js/shortgame.js';
import { deriveHole } from '../js/stats.js';

// Hole 1: a 24 m square green round (0, 350). Hole 2: a green point only (Virginia).
const O = { lat: -27.23, lon: 152.97 };
const at = (x, y) => fromLocal(O, { x, y });
const xy = (p) => toLocal(O, p);
const near = (a, b, m = 0.05) => distance(a, b) <= m;
const course = {
  holes: [
    { n: 1, par: 4, tee: at(0, 0), green: at(0, 350), shape: { polygon: [at(-12, 338), at(12, 338), at(12, 362), at(-12, 362)].map((p) => [p.lat, p.lon]) } },
    { n: 2, par: 4, tee: at(40, 360), green: at(60, 60) },
  ],
};
const [h1, h2] = course.holes;

test('pin default: last putt plus a short step towards the centre, or the centre', () => {
  assert.ok(near(defaultPin([], h1), h1.green));
  const pin = defaultPin([{ ...at(0, 344), source: 'tracker' }], h1);
  assert.ok(Math.abs(xy(pin).y - (344 + PIN_STEP_M)) < 0.02 && Math.abs(xy(pin).x) < 0.02);
  // Putts with no position don't count: the last placed one does.
  const pin2 = defaultPin([{ ...at(5, 350), source: 'tracker' }, { lat: null, lon: null, source: 'estimate' }], h1);
  assert.ok(Math.abs(xy(pin2).x - (5 - PIN_STEP_M)) < 0.02);
  // A putt closer than the step: the pin is the centre, not past it.
  assert.ok(near(defaultPin([{ ...at(0, 349.5), source: 'tracker' }], h1), h1.green));
  // No outline: the green point is the centre.
  assert.ok(near(defaultPin([], h2), h2.green));
});

test('tray from the tracker spots (sync), with the holing tap-in added near the pin', () => {
  const hs = { putts: 2, puttsAuto: true };
  const spots = [{ ...at(0, 342), id: 'stk-7-4' }];
  assert.equal(syncPuttLine(hs, spots), true);
  assert.deepEqual(hs.puttLine.putts.map((p) => p.source), ['tracker', 'estimate']);
  assert.equal(hs.puttLine.putts[0].id, 'stk-7-4');
  assert.equal(hs.puttLine.putts[1].lat, null);
  assert.equal(hs.puttLine.edited, false);
  assert.equal(syncPuttLine(hs, spots), false);            // nothing new
  const t = trayFor(hs, h1);
  assert.ok(Math.abs(xy(t.pin).y - 343) < 0.02);            // a step past the felt putt
  const s = displaySpots(t);
  assert.equal(s[1].placed, false);
  assert.ok(Math.abs(distance(s[1], t.pin) - 1.2) < 0.05);   // the tap-in sits by the pin...
  assert.ok(distance(s[1], s[0]) > 1);                       // ...off to the side, clear of the felt putt
  // Nothing felt: nothing saved, the tray is built from the ball and the count.
  const none = { putts: 1, puttsAuto: true, greenPos: at(0, 344) };
  assert.equal(syncPuttLine(none, []), false);
  assert.equal(none.puttLine, undefined);
  assert.equal(trayFor(none, h1).putts[0].source, 'player');
  // A saved tracker tray goes again if its spots do.
  assert.equal(syncPuttLine(hs, []), true);
  assert.equal(hs.puttLine, undefined);
});

test('tray from the ball on the green and the count, extra putts spread to the pin', () => {
  const t = trayFor({ putts: 3, greenPos: at(0, 341) }, h1);
  assert.equal(t.saved, false);
  assert.ok(near(t.pin, h1.green));
  assert.deepEqual(t.putts.map((p) => p.source), ['player', 'estimate', 'estimate']);
  assert.ok(near(t.putts[0], at(0, 341)));
  assert.ok(near(t.putts[1], at(0, 344)) && near(t.putts[2], at(0, 347)));
  const L = puttLengths(t);
  assert.ok(L.every((l) => Math.abs(l.m - 3) < 0.05 && !l.approx));
  assert.equal(firstPuttLength(t), 9);
  // No ball marked: putts with no position, by the pin. No putts: an empty tray.
  const t2 = trayFor({ putts: 2 }, h2);
  assert.ok(t2.putts.every((p) => p.lat == null));
  assert.ok(displaySpots(t2, at(60, 0)).every((s) => s && distance(s, h2.green) < 2.5));
  assert.equal(firstPuttLength(t2), null);
  assert.equal(trayFor({ putts: null }, h1).putts.length, 0);
  assert.equal(trayFor({ putts: 0 }, h1).putts.length, 0);
});

test('editing sets the putt count and first putt length, and they become the player\'s', () => {
  const hs = { putts: 2, puttsAuto: true };
  syncPuttLine(hs, [{ ...at(0, 342), id: 'a' }]);
  let t = trayFor(hs, h1);
  t = movePin(t, at(0, 348));                               // the pin was 6 m past the felt putt
  applyTrayEdit(hs, t);
  assert.equal(hs.putts, 2);
  assert.equal(hs.puttsAuto, undefined);
  assert.equal(hs.firstPutt, 6);
  assert.equal(hs.puttLine.edited, true);
  assert.ok(near(hs.puttLine.pin, at(0, 348)));
  // Add a putt where the green was tapped: it goes in the shortest order.
  t = addPutt(trayFor(hs, h1), at(0, 339));
  assert.deepEqual(t.putts.map((p) => p.source), ['player', 'tracker', 'estimate']);
  applyTrayEdit(hs, t);
  assert.equal(hs.putts, 3);
  assert.equal(hs.firstPutt, 9);
  // Remove the first: back to two, first putt from the tracker's spot.
  applyTrayEdit(hs, removePutt(trayFor(hs, h1), 0));
  assert.equal(hs.putts, 2);
  assert.equal(hs.firstPutt, 6);
  // Drag the positionless tap-in: it becomes the player's, with a position.
  t = movePutt(trayFor(hs, h1), 1, at(0, 347));
  assert.equal(t.putts[1].source, 'player');
  applyTrayEdit(hs, t);
  assert.equal(hs.puttLine.putts[1].lat != null, true);
  assert.equal(puttLengths(trayFor(hs, h1))[1].approx, false);
  // Remove every putt: no putts, no first putt.
  let e = trayFor(hs, h1);
  e = removePutt(removePutt(e, 0), 0);
  applyTrayEdit(hs, e);
  assert.equal(hs.putts, 0);
  assert.equal(hs.firstPutt, null);
  // The stats pick it up.
  const hs2 = { putts: 1 };
  applyTrayEdit(hs2, movePin(trayFor({ putts: 1, greenPos: at(0, 340) }, h1), at(0, 352)));
  assert.equal(hs2.firstPutt, 12);
  assert.equal(deriveHole(h1, hs2, []).proximity, 12);
  // A tray built from greenPos edited without a move: the pin is frozen where it was drawn.
  const hs3 = { putts: 2, greenPos: at(0, 341) };
  applyTrayEdit(hs3, addEstimate(trayFor(hs3, h1)));
  assert.equal(hs3.putts, 3);
  assert.ok(near(hs3.puttLine.pin, h1.green));
});

test('the count stepper keeps a saved tray in step', () => {
  const hs = { putts: 2 };
  applyTrayEdit(hs, trayFor({ putts: 2, greenPos: at(0, 341) }, h1));
  hs.putts = 3;
  assert.equal(keepTrayInStep(hs), true);
  assert.equal(hs.puttLine.putts.length, 3);
  assert.equal(hs.puttLine.putts[2].lat, null);             // added with no position, drawn by the pin
  assert.equal(hs.puttLine.putts[2].source, 'estimate');
  hs.putts = 1;
  keepTrayInStep(hs);
  assert.deepEqual(hs.puttLine.putts.map((p) => p.source), ['player']);   // the last ones came off
  hs.putts = null;
  keepTrayInStep(hs);
  assert.equal(hs.puttLine.putts.length, 0);
  assert.equal(keepTrayInStep({ putts: 2 }), false);        // no saved tray: built from the count anyway
});

// The same round and candidates as shortgame.test.mjs: a chip then putts on hole 1.
const t0 = Date.parse('2026-11-28T00:00:00Z');
const mkRound = (extra = {}) => ({ id: 'r1', date: new Date(t0).toISOString(), holeList: [1, 2], holes: {}, tracker: true, shortGame: true,
  holeLog: [{ hole: 1, at: t0 }], trackerDismissed: [], ...extra });
const swing = (seq, ms, p) => ({ logId: 7, seq, time: Math.floor((t0 + ms) / 1000), deviceMs: ms, pos: p, hdop: 1, peakGyro: 900, impactLevel: 9000 });
const putt = (seq, ms, p, x = {}) => ({ logId: 7, seq, time: Math.floor((t0 + ms) / 1000), deviceMs: ms, pos: p, hdop: 1,
  peak: 35, area: 18, durMs: 600, pre: 4, post: 10, high: 6, low: 5, ...x });

test('sync copies the felt putts into the tray, and never overwrites an edited one', () => {
  const round = mkRound();
  const swings = [swing(1, 60000, at(0, 2)), swing(2, 300000, at(0, 200))];
  const strokes = [putt(3, 600000, at(-4, 343)), putt(4, 640000, at(-1, 348))];
  const plan = planTrackerShots({ round, course, shots: [], swings, presses: [], strokes });
  applyShortGame(round, plan.shortGame, [1, 2], [1]);
  const hs = round.holes[1];
  assert.equal(hs.putts, 2);
  assert.deepEqual(hs.puttLine.putts.map((p) => [p.source, p.id]), [['tracker', strokeId(7, 3)], ['tracker', strokeId(7, 4)]]);
  assert.ok(near(hs.puttLine.putts[0], at(-4, 343), 0.01));
  // Only one felt next time (the other turned out to be practice): the tray follows, with the tap-in.
  const one = { ...plan.shortGame, putts: { 1: 1 }, puttSpots: { 1: [plan.shortGame.puttSpots[1][1]] } };
  applyShortGame(round, one, [1, 2], [1]);
  assert.deepEqual(hs.puttLine.putts.map((p) => p.source), ['tracker', 'estimate']);
  // The player edits it: sync leaves the tray, the count and the first putt alone.
  applyTrayEdit(hs, movePin(trayFor(hs, h1), at(0, 350)));
  const mine = JSON.stringify(hs);
  assert.equal(applyShortGame(round, plan.shortGame, [1, 2], [1]), false);
  assert.equal(JSON.stringify(hs), mine);
  // A count the player set (without touching the tray) still shapes an unedited tray.
  const r2 = mkRound();
  applyShortGame(r2, plan.shortGame, [1, 2], [1]);
  r2.holes[1].putts = 3; delete r2.holes[1].puttsAuto; keepTrayInStep(r2.holes[1]);
  applyShortGame(r2, plan.shortGame, [1, 2], [1]);
  assert.equal(r2.holes[1].putts, 3);
  assert.deepEqual(r2.holes[1].puttLine.putts.map((p) => p.source), ['tracker', 'tracker', 'estimate']);
});

test('backup round trip carries the tray; older backups load and never lose it', () => {
  const round = mkRound({ holes: { 1: { putts: 2, chips: 0, bunker: 0, penalties: 0, fairway: null, score: null, greenPos: null } } });
  applyTrayEdit(round.holes[1], movePin(trayFor({ putts: 2, greenPos: at(0, 341) }, h1), at(2, 350)));
  const back = JSON.parse(JSON.stringify({ app: 'golftracker', rounds: [round] })).rounds[0];
  assert.deepEqual(back.holes[1].puttLine, round.holes[1].puttLine);
  assert.deepEqual(trayFor(back.holes[1], h1), trayFor(round.holes[1], h1));
  assert.equal(back.holes[1].firstPutt, round.holes[1].firstPutt);
  // Import onto a phone with no copy: as in the file.
  assert.deepEqual(mergeImportedRound(undefined, back), back);
  // An older backup (no tray) over the phone's edited round: the tray and its first putt stay.
  const old = JSON.parse(JSON.stringify(round));
  delete old.holes[1].puttLine; delete old.holes[1].firstPutt;
  const merged = mergeImportedRound(round, old);
  assert.deepEqual(merged.holes[1].puttLine, round.holes[1].puttLine);
  assert.equal(merged.holes[1].firstPutt, round.holes[1].firstPutt);
  // ...unless the file's count differs (then the tray wouldn't match it).
  const other = JSON.parse(JSON.stringify(old)); other.holes[1].putts = 3;
  assert.equal(mergeImportedRound(round, other).holes[1].puttLine, undefined);
  // A backup from before trays: the tray is built from the count.
  assert.equal(trayFor(old.holes[1], h1).putts.length, 2);
});

test('how close the first putt finished: from the second putt to the pin', () => {
  // Two putts: first from 9 m, finished 1.5 m away.
  let t = trayFor({ putts: 2, greenPos: at(0, 341) }, h1);
  t = movePin(movePutt(t, 1, at(0, 348.5)), at(0, 350));
  assert.equal(firstPuttLeave(t), 1.5);
  const hs = {};
  applyTrayEdit(hs, t);
  assert.equal(hs.firstPutt, 9);
  assert.equal(hs.firstPuttLeave, 1.5);
  assert.equal(deriveHole(h1, hs, []).puttLeave, 1.5);
  // One-putt: holed. No putts: nothing.
  assert.equal(firstPuttLeave(removePutt(t, 1)), 0);
  assert.equal(firstPuttLeave(removePutt(removePutt(t, 1), 0)), null);
  // The second putt with no position (the tap-in the tracker can't feel): unknown until it's placed.
  const hs2 = { putts: 2, puttsAuto: true };
  syncPuttLine(hs2, [{ ...at(0, 342) }]);
  assert.equal(firstPuttLeave(trayFor(hs2, h1)), null);
  // The count stepper keeps it in step on an edited tray.
  hs.putts = 1; keepTrayInStep(hs);
  assert.equal(hs.firstPuttLeave, 0);
  hs.putts = 2; keepTrayInStep(hs);
  assert.equal(hs.firstPuttLeave, null);
});

test('putting stats: first putt left and putting by first putt length', async () => {
  const { puttingByDistance, deriveRound } = await import('../js/stats.js');
  const { METRICS } = await import('../js/trends.js');
  const H = (putts, firstPutt, firstPuttLeave) => deriveHole(h1, { putts, firstPutt, firstPuttLeave }, []);
  const holes = [
    H(2, 9, 1.5), H(2, 10, 0.5), H(3, 14, 3),     // missed first putts: left 1.5, 0.5, 3
    H(1, 3, 0), H(2, 3, null),                    // a one-putt; a two-putt with putt 2 unplaced
    H(2, null, 1),                                // a leave without a first putt length (an old bucket-less hole)
    H(null, null, null),                          // not finished
  ];
  const p = puttingByDistance(holes);
  assert.equal(p.leaveHoles, 4);
  assert.equal(p.leave, (1.5 + 0.5 + 3 + 1) / 4);
  assert.equal(p.leaveInside1, 25);
  assert.equal(p.leaveOutside2, 25);
  assert.equal(p.total.holes, 5);                 // only holes with a first putt length
  const band = (label) => p.bands.find((b) => b.label === label);
  assert.deepEqual([band('2–4 m').holes, band('2–4 m').onePuttPct, band('2–4 m').leave], [2, 50, null]);
  assert.deepEqual([band('7–12 m').holes, band('7–12 m').puttsPerHole, band('7–12 m').leave], [2, 2, 1]);
  assert.deepEqual([band('12 m+').threePuttPct, band('12 m+').leave], [100, 3]);
  assert.equal(band('Under 2 m').holes, 0);
  // Per round, for the trend on the Stats page.
  const c = { holes: [h1, h2] };
  const r = deriveRound(c, { holeList: [1, 2], holes: { 1: { putts: 2, firstPutt: 8, firstPuttLeave: 1.2 }, 2: { putts: 3, firstPutt: 12, firstPuttLeave: 2.4 } } }, []);
  assert.ok(Math.abs(r.puttLeave - 1.8) < 1e-9);
  assert.equal(r.puttLeaveHoles, 2);
  assert.ok(Math.abs(METRICS.puttLeave.value({ r }) - 1.8) < 1e-9);
});

test('a double press of the button marks the pin', async () => {
  const { encodeLogStart, encodeSession, encodeSwing, encodeLabel, decodeRecord, sessions } = await import('../js/capturelog.js');
  const { roundTrackerData, pinMarks, pinId, applyPins } = await import('../js/trackerround.js');
  const { applyPinMark } = await import('../js/puttline.js');
  const logId = 0x52;
  const ctx = (ms, p, x = {}) => ({ time: Math.floor((t0 + ms) / 1000), deviceMs: 100000 + ms, pos: p, hdop: 1, sats: 9, ...x });
  const bytes = [
    encodeLogStart(0, logId),
    encodeSession(1, true, ctx(0, at(0, 0)), 250, 1000),
    encodeSwing(2, ctx(60000, at(0, 1))),                         // tee shot
    encodeSwing(3, ctx(400000, at(2, 210))),                      // approach
    encodeLabel(4, ctx(700000, at(0, 340))),                      // a single press (a chip, "Enter them")
    encodeSwing(5, ctx(895000, at(1, 349))),                      // a bend for the ball, saved as a swing
    encodeLabel(6, ctx(900000, at(1.5, 349.5), { double: true })), // holed out: double press 5 s after it
    encodeLabel(7, ctx(1300000, at(57, 62), { double: true })),   // hole 2, pressed after the app moved to hole 3
    encodeLabel(8, ctx(1400000, at(0, 200), { double: true })),   // in the middle of a fairway: no green near
  ];
  const r = mkRound({ holeList: [1, 2], shortGame: false,
    holeLog: [{ hole: 1, at: t0 }, { hole: 2, at: t0 + 1000000 }, { hole: 2, at: t0 + 1000001 }] });
  const course3 = { holes: [...course.holes, { n: 3, par: 3, tee: at(80, 40), green: at(200, 40) }] };
  const r3 = { ...r, holeList: [1, 2, 3], holeLog: [{ hole: 1, at: t0 }, { hole: 2, at: t0 + 1000000 }, { hole: 3, at: t0 + 1250000 }] };
  const rows = bytes.map((b) => ({ ...decodeRecord(b), bytes: b, logId }));
  const data = roundTrackerData(r3, rows, t0 + 3600000);
  // The double press doesn't label the bend as a real shot, and isn't a chip or putt press.
  const ses = sessions(rows.filter((x) => x.kind !== undefined))[0];
  assert.equal(ses.labelledSeqs.has(5), false);
  assert.equal(ses.missed, 1);                                  // only the single press
  assert.equal(data.presses.filter((p) => p.double).length, 3);
  const plan = planTrackerShots({ round: r3, course: course3, shots: [], ...data });
  assert.deepEqual(plan.presses, { 1: 1 });
  assert.deepEqual(Object.keys(plan.pins).map(Number), [1, 2]);
  assert.ok(near(plan.pins[1], at(1.5, 349.5), 0.01));
  assert.equal(plan.pins[1].id, pinId(logId, 6));
  assert.ok(near(plan.pins[2], at(57, 62), 0.01));               // went to the hole before, by its green
  // Onto the round: an unedited tray's pin is the mark.
  r3.holes = { 1: { putts: 2, greenPos: at(-3, 342) } };
  assert.equal(applyPins(r3, plan.pins), true);
  assert.equal(applyPins(r3, plan.pins), false);
  let t = trayFor(r3.holes[1], h1);
  assert.equal(t.pinSource, 'tracker');
  assert.ok(near(t.pin, at(1.5, 349.5), 0.01));
  assert.ok(near(t.putts[1], fromLocal(at(-3, 342), { x: 4.5 / 2, y: 7.5 / 2 }), 0.05));   // spread towards the mark
  // Edited with the default pin before the press synced: the press replaces it, first putt follows.
  const hs = { putts: 1 };
  applyTrayEdit(hs, addPutt(trayFor({ putts: 0 }, h1), at(0, 344)));
  assert.equal(hs.puttLine.pinSource, 'default');
  assert.equal(hs.firstPutt, 6);
  assert.equal(applyPinMark(hs, { ...at(0, 346), id: 'p1', time: 1 }), true);
  assert.equal(hs.puttLine.pinSource, 'tracker');
  assert.equal(hs.firstPutt, 2);
  assert.equal(hs.firstPuttLeave, 0);
  // The player drags the pin: a later press doesn't move it.
  applyTrayEdit(hs, movePin(trayFor(hs, h1), at(0, 347)));
  assert.equal(hs.puttLine.pinSource, 'player');
  applyPinMark(hs, { ...at(0, 349), id: 'p2', time: 2 });
  assert.ok(near(hs.puttLine.pin, at(0, 347)));
  assert.equal(hs.firstPutt, 3);
  // Trays edited before 0.12.2 (no pinSource) are the player's.
  const old = { putts: 1, puttLine: { pin: at(0, 348), putts: [{ ...at(0, 344), source: 'player' }], edited: true } };
  applyPinMark(old, { ...at(0, 349), id: 'p3' });
  assert.ok(near(trayFor(old, h1).pin, at(0, 348)));
  assert.deepEqual(pinMarks(course3, r3, [], []), {});
});

test('first putts short or long', async () => {
  const { firstPuttLong } = await import('../js/puttline.js');
  const { shortLong, puttingByDistance } = await import('../js/stats.js');
  // From 9 m out, straight at the pin: stopped 1.5 m short, or ran 1 m past (and a bit right).
  const pin = at(0, 350);
  const short = { pin, putts: [{ ...at(0, 341), source: 'player' }, { ...at(0, 348.5), source: 'player' }] };
  const long = { pin, putts: [{ ...at(0, 341), source: 'player' }, { ...at(0.4, 351), source: 'player' }] };
  assert.equal(firstPuttLong(short), -1.5);
  assert.equal(firstPuttLong(long), 1);
  assert.equal(firstPuttLong({ pin, putts: [short.putts[0]] }), null);                       // one-putt
  assert.equal(firstPuttLong({ pin, putts: [short.putts[0], { lat: null, lon: null, source: 'estimate' }] }), null);
  // Saved with the edit, kept in step, undone with the count.
  const hs = {};
  applyTrayEdit(hs, short);
  assert.equal(hs.firstPuttLong, -1.5);
  hs.putts = 1; keepTrayInStep(hs);
  assert.equal(hs.firstPuttLong, null);
  // The stats.
  const H = (putts, firstPutt, firstPuttLong) => deriveHole(h1, { putts, firstPutt, firstPuttLeave: Math.abs(firstPuttLong ?? 0), firstPuttLong }, []);
  const holes = [H(2, 9, -1.5), H(2, 4, -0.5), H(3, 14, 2), H(1, 3, null), H(2, 6, null)];
  const sl = shortLong(holes);
  assert.deepEqual([sl.puttMisses, sl.puttShort, sl.puttLongN, sl.puttShortPct, sl.puttLongPct], [3, 2, 1, 67, 33]);
  assert.equal(sl.puttShortBy, 1);
  assert.equal(sl.puttLongBy, 2);
  const p = puttingByDistance(holes);
  assert.equal(p.puttShortPct, 67);
  assert.equal(p.bands.find((b) => b.label === '12 m+').shortPct, 0);
  assert.equal(p.bands.find((b) => b.label === '7–12 m').shortPct, 100);
  const { deriveRound } = await import('../js/stats.js');
  const { METRICS } = await import('../js/trends.js');
  const r = deriveRound({ holes: [h1, h2] }, { holeList: [1, 2], holes: { 1: { putts: 2, firstPuttLong: -1 }, 2: { putts: 2, firstPuttLong: 0.5 } } }, []);
  assert.equal(METRICS.puttShort.value({ r }), 50);
});

test('trays edited before short/long was saved still count', () => {
  // A hole edited in 0.11.0: tray saved, no firstPuttLeave or firstPuttLong.
  const pin = at(0, 350);
  const hs = { putts: 2, firstPutt: 9, puttLine: { pin, putts: [{ ...at(0, 341), source: 'player' }, { ...at(0, 348.5), source: 'player' }], edited: true } };
  const d = deriveHole(h1, hs, []);
  assert.equal(d.puttLeave, 1.5);
  assert.equal(d.puttLong, -1.5);
  // Not from an unedited tray (the pin's a guess), nor a tray out of step with the count.
  assert.equal(deriveHole(h1, { ...hs, puttLine: { ...hs.puttLine, edited: false } }, []).puttLong, null);
  assert.equal(deriveHole(h1, { ...hs, putts: 3 }, []).puttLong, null);
  // A saved figure wins.
  assert.equal(deriveHole(h1, { ...hs, firstPuttLong: 0.4 }, []).puttLong, 0.4);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bendFinder, foundPins } from '../js/pinfind.js';
import { trayFor, applyFoundPin, applyPinMark, applyTrayEdit, addPutt, movePin, movePutt } from '../js/puttline.js';
import { roundTrackerData, planTrackerShots, applyFound, applyPins, applyShortGame } from '../js/trackerround.js';
import { encodeLogStart, encodeSession, encodeSwing, encodeTrack, encodeStroke, encodeLabel, decodeRecord } from '../js/capturelog.js';
import { shotTarget } from '../js/spread.js';
import { pinNote } from '../js/views/putttray.js';
import { fromLocal, distance } from '../js/geo.js';

// Hole 1: a 24 m square green round (0, 350). Hole 2: a green point only.
const O = { lat: -27.23, lon: 152.97 };
const at = (x, y) => fromLocal(O, { x, y });
const near = (a, b, m = 0.05) => !!a && !!b && distance(a, b) <= m;   // distance() of nothing is null, and null <= m
const course = {
  holes: [
    { n: 1, par: 4, tee: at(0, 0), green: at(0, 350), shape: { polygon: [at(-12, 338), at(12, 338), at(12, 362), at(-12, 362)].map((p) => [p.lat, p.lon]) } },
    { n: 2, par: 4, tee: at(40, 360), green: at(60, 60) },
    { n: 3, par: 3, tee: at(80, 40), green: at(200, 40) },
  ],
};
const [h1] = course.holes;
const t0 = Date.parse('2026-12-28T00:00:00Z');

// ---------- the bends ----------
// The thigh that many degrees over from up (y on the tracker's axes).
const UP = [0, 1, 0], ADDRESS = 4;
const leaning = (deg) => [Math.sin((deg * Math.PI) / 180), Math.cos((deg * Math.PI) / 180), 0];
// A putt at second s of the log: over the ball ADDRESS degrees over.
const stroke = (s, x = {}) => ({ logId: 9, seq: 100 + s, time: t0 / 1000 + s, deviceMs: 5000 + s * 1000, gravity: leaning(ADDRESS), ...x });
const PUTT = stroke(20);
// A session's track to second `to`: a record every 8 s with where the GPS had
// him at its start (where(s)) and how far over he was each second (tilt(s)).
const track = (tilt, where, to) => Array.from({ length: to / 8 }, (_, r) => r * 8).map((s) => ({
  time: t0 / 1000 + s, deviceMs: 5000 + s * 1000, pos: where(s),
  seconds: Array.from({ length: 8 }, (_, i) => ({ deviceMs: 5000 + (s + i) * 1000, gravity: leaning(tilt(s + i)) })),
}));
// Walking 0.25 m a second up hole 1's green from (0, 340).
const session = (tilt, { where = (s) => at(0, 340 + s / 4), to = 64, strokes = [], ...extra } = {}) => ({ logId: 9, rides: [], tracks: track(tilt, where, to), strokes: [PUTT, ...strokes], ...extra });
const after = (s, c = PUTT) => bendFinder([s])(c).map((b) => b.after / 1000);
const once = (deg, usual = ADDRESS) => (s) => (s === 30 ? deg : usual);

test('a bend: a lean from how he stood over the ball that stands out from the seconds around it, where the GPS has him 3 s later', () => {
  const s = session((x) => (x === 30 || x === 31 ? 14 : 4));
  const bends = bendFinder([s])(PUTT);
  assert.deepEqual(bends.map((b) => [b.after, b.time]), [[10000, t0 + 30000], [11000, t0 + 31000]]);
  assert.ok(bends.every((b) => Math.abs(b.lean - 10) < 0.01));
  assert.ok(near(bends[0], at(0, 348.25)) && near(bends[1], at(0, 348.5)));   // 33 s and 34 s up the green
  // What counts is how much further over than the seconds around it, not how far over.
  assert.deepEqual(after(session(once(26, 16))), [10]);
  assert.deepEqual(after(session(once(9))), []);
  assert.deepEqual(after(session(() => 14)), []);
  // Only after the putt, and not for long.
  const from = (x) => after(session(once(14), { strokes: [stroke(x)] }), stroke(x));
  assert.deepEqual([from(31), from(29), from(5), from(4)], [[], [1], [25], []]);
  // A putt or a knock between two track records has a position too.
  const p = bendFinder([session(once(14), { rejects: [{ deviceMs: 5000 + 33000, pos: at(5, 347) }] })])(PUTT);
  assert.ok(near(p[0], at(5, 347)));
});

test('the lean is from the putt itself, whichever way round the tracker is in the pocket', () => {
  // Every reading turned the same way (upside down, or on its side): the same bends, with no idea which way is up.
  for (const turn of [(v) => v.map((x) => -x), ([x, y, z]) => [z, x, y]]) {
    const s = session(once(14)), c = { ...PUTT, gravity: turn(PUTT.gravity) };
    for (const k of s.tracks) for (const x of k.seconds) x.gravity = turn(x.gravity);
    assert.deepEqual(after({ ...s, up: null, strokes: [c] }, c), [10]);
  }
  // Readings a little off 1 g are the same way up (0.96 g alone would read as 16 degrees over).
  const s = session(once(14));
  for (const k of s.tracks) for (const x of k.seconds) x.gravity = x.gravity.map((v) => v * 0.98);
  const [b] = bendFinder([s])({ ...PUTT, gravity: PUTT.gravity.map((v) => v * 0.96) });
  assert.ok(Math.abs(b.lean - 10) < 0.01);
  // The tracker restarted during the round: its clock starts again, so each putt goes by its own stretch.
  const first = session((x) => (x === 26 ? 14 : 4)), then = { ...session((x) => (x === 36 ? 14 : 4)), strokes: [stroke(20, { seq: 7 })] };
  assert.deepEqual(bendFinder([first, then])(PUTT).map((x) => x.after), [6000]);
  assert.deepEqual(bendFinder([first, then])(stroke(20, { seq: 7 })).map((x) => x.after), [16000]);
  assert.deepEqual(bendFinder([first, { ...then, logId: 8, strokes: [{ ...PUTT, logId: 8 }] }])({ ...PUTT, logId: 8 }).map((x) => x.after), [16000]);   // another log
});

test('not a bend: crouching to read a putt, getting in a cart, the end of the log, no position', () => {
  // Down on his haunches for 4 s, leaning over on the way down and up.
  const crouch = (x) => ({ 24: 20, 25: 55, 26: 60, 27: 60, 28: 58, 29: 18 }[x] ?? 4);
  assert.deepEqual(after(session(crouch)), []);
  assert.deepEqual(after(session((x) => (x === 38 ? 15 : crouch(x)))), [18]);   // then he bends for the ball
  // A ride that starts 3 s later (CART.beforeMs), and one a while later.
  assert.deepEqual(after(session(once(16), { rides: [{ from: 5000 + 33000, to: 5000 + 60000 }] })), []);
  assert.deepEqual(after(session(once(16), { rides: [{ from: 5000 + 50000, to: 5000 + 60000 }] })), [10]);
  // The log ends 2 s after it: that waits for the seconds after (it could be the start of a crouch).
  assert.deepEqual(after(session(once(16), { to: 32, strokes: [stroke(33.5, { pos: at(0, 350) })] })), []);
  assert.deepEqual(after(session(once(16), { to: 40, strokes: [stroke(39, { pos: at(0, 350) })] })), [10]);
  // No fix for a while after it, no posture recorded, a putt that isn't in these logs.
  assert.deepEqual(after(session(once(16), { where: (s) => (s > 24 ? null : at(0, 345)) })), []);
  assert.deepEqual(after(session(once(16), { where: (s) => (s > 24 && s < 56 ? null : at(0, 345)) })), []);
  assert.deepEqual(after({ logId: 9, strokes: [PUTT] }), []);
  assert.deepEqual(after(session(once(16)), stroke(21)), []);
});

// ---------- the pin from them ----------
const S = (s) => t0 + s * 1000;
// A putt (or a chip) at second s with the bends after it: [s after it, where, degrees].
const felt = (s, ...list) => ({ time: S(s), c: { logId: 9, bends: list.map(([x, p, lean = 12]) => ({ time: S(s + x), after: x * 1000, lean, ...p })) } });
const bends = (c) => c.bends;
const pinOf = (...putts) => foundPins(course, { putts: { 1: putts } }, bends)[1] ?? null;

test('the pin is the first clear bend after the last putt that has one, on the green', () => {
  const hole = at(1, 351), other = at(-4, 343);
  assert.deepEqual(pinOf(felt(0, [20, other]), felt(40, [6, hole], [12, other])), { ...hole, time: S(46), logId: 9 });
  // Stepping off at once after a first putt isn't it; after a later one, a tap-in, it can be a second later.
  assert.equal(pinOf(felt(0, [2.5, hole])), null);
  assert.ok(near(pinOf(felt(0, [3, hole])), hole));
  assert.ok(near(pinOf(felt(0), felt(40, [1, hole])), hole));
  assert.equal(pinOf(felt(0), felt(40, [0.4, hole])), null);
  // A slight lean only when no clear one follows.
  assert.ok(near(pinOf(felt(0, [5, other, 7], [9, hole, 8.5])), hole));
  assert.ok(near(pinOf(felt(0, [5, other, 7])), other));
  // A stroke felt on the way off, with no bend after it: the one before it had the ball out.
  assert.ok(near(pinOf(felt(0, [8, hole]), felt(30)), hole));
  // Once the next putt is hit, what follows is that putt's.
  assert.equal(pinOf(felt(0, [12, hole]), felt(10)), null);
  // Too long after it: a first putt has the longer walk.
  assert.ok(near(pinOf(felt(0, [24, hole])), hole));
  assert.equal(pinOf(felt(0, [26, hole])), null);
  assert.ok(near(pinOf(felt(0), felt(40, [15, hole])), hole));
  assert.equal(pinOf(felt(0), felt(40, [16, hole])), null);
  // Off the green (3 m allows for the GPS).
  assert.equal(pinOf(felt(0, [8, at(0, 366)])), null);
  assert.ok(near(pinOf(felt(0, [8, at(0, 364.5)])), at(0, 364.5)));
  assert.equal(pinOf(felt(0)), null);
});

test('no putt felt: a chip holed or left close gives the pin, by a clear bend on the green only', () => {
  const chip = (...list) => ({ hole: 1, ...felt(0, ...list) }), hole = at(1, 351);
  const from = (chips, putts = {}) => foundPins(course, { chips, putts }, bends);
  assert.ok(near(from([chip([9, hole, 10])])[1], hole));
  assert.deepEqual(from([chip([18, hole, 7])]), {});
  assert.deepEqual(from([chip([9, at(0, 363)])]), {});          // at the edge, on the way to the ball
  assert.deepEqual(from([chip([9, at(0, 363)], [15, hole])])[1].time, S(15));
  // Once a putt is felt the chip's bends don't count (putting the wedge down).
  assert.deepEqual(from([chip([9, hole])], { 1: [felt(60)] }), {});
  // Each hole its own; a green with no outline is a circle round its point; nothing felt, nothing found.
  const two = from([chip([9, hole])], { 2: [felt(600, [7, at(63, 58)])] });
  assert.deepEqual(Object.keys(two), ['1', '2']);
  assert.ok(near(two[2], at(63, 58)));
  assert.deepEqual(from([]), {});
});

test('on the tray: a drag wins, then the press, then the bend, then the guess', () => {
  const felt = { pin: null, putts: [{ ...at(0, 344), source: 'tracker', id: 'stk-9-4' }, { lat: null, lon: null, source: 'estimate' }], edited: false };
  const hs = { putts: 2, puttsAuto: true, puttLine: structuredClone(felt) };
  const found = { ...at(2, 353), time: S(10), logId: 9 };
  assert.equal(trayFor(hs, h1).pinSource, 'default');
  assert.equal(applyFoundPin(hs, found), true);
  assert.equal(applyFoundPin(hs, found), false);                       // nothing new
  assert.deepEqual(hs.pinFound, found);
  assert.equal(hs.puttLine.pin, null);                                 // worked out when drawn
  assert.equal(trayFor(hs, h1).pinSource, 'bend');
  assert.ok(near(trayFor(hs, h1).pin, found));
  // A hole with no saved tray (the ball marked, no putt felt) has it too.
  const plain = trayFor({ putts: 2, greenPos: at(0, 341), pinFound: found }, h1);
  assert.equal(plain.pinSource, 'bend');
  assert.ok(near(plain.putts[1], at(1, 347)));                         // spread towards it
  // Pressed: the press, and a later find changes nothing.
  const pressed = structuredClone(hs);
  applyPinMark(pressed, { ...at(2.5, 352), id: 'pin-9-7', time: S(12) });
  applyFoundPin(pressed, { ...found, ...at(3, 354) });
  assert.equal(trayFor(pressed, h1).pinSource, 'tracker');
  assert.ok(near(trayFor(pressed, h1).pin, at(2.5, 352)));
  // Dragged: his, whatever is felt later.
  const dragged = structuredClone(hs);
  applyTrayEdit(dragged, movePin(trayFor(dragged, h1), at(1, 352)));
  applyFoundPin(dragged, { ...found, ...at(3, 354) });
  assert.equal(dragged.puttLine.pinSource, 'player');
  assert.ok(near(dragged.puttLine.pin, at(1, 352)));
  assert.equal(dragged.firstPutt, 8.1);
});

test('an edited tray: the bend takes the place of a guess, follows a better find, and gives way to a press', () => {
  const hs = { putts: 0 };
  applyTrayEdit(hs, addPutt(trayFor(hs, h1), at(0, 344)));
  assert.deepEqual([hs.puttLine.pinSource, hs.firstPutt], ['default', 6]);
  assert.equal(applyFoundPin(hs, { ...at(0, 352), time: S(10), logId: 9 }), true);
  assert.deepEqual([hs.puttLine.pinSource, hs.firstPutt, hs.firstPuttLeave], ['bend', 8, 0]);   // the figures follow
  applyFoundPin(hs, { ...at(0, 353), time: S(12), logId: 9 });
  assert.equal(hs.firstPutt, 9);
  // Moving a putt keeps where the pin came from.
  applyTrayEdit(hs, movePutt(trayFor(hs, h1), 0, at(0, 345)));
  assert.deepEqual([hs.puttLine.pinSource, hs.firstPutt], ['bend', 8]);
  // No longer found: the tray he saved keeps its pin.
  assert.equal(applyFoundPin(hs, null), true);
  assert.equal(hs.pinFound, undefined);
  assert.ok(near(trayFor(hs, h1).pin, at(0, 353)));
  assert.equal(applyFoundPin(hs, null), false);
  applyPinMark(hs, { ...at(0, 350), id: 'pin-9-8', time: S(14) });
  assert.deepEqual([hs.puttLine.pinSource, hs.firstPutt], ['tracker', 5]);
});

test('onto the round: worked out afresh each sync, and a round already finished keeps its edited trays', () => {
  const tray = () => ({ putts: 1, puttLine: { pin: at(0, 351), pinSource: 'default', putts: [{ ...at(0, 344), source: 'player' }], edited: true } });
  const found = { 1: { ...at(2, 353), time: S(10), logId: 9 }, 3: { ...at(200, 42), time: S(900), logId: 9 } };
  const r = { holes: { 1: { putts: 1 }, 2: { putts: 2 } } };
  assert.equal(applyFound(r, found), 2);
  assert.equal(applyFound(r, found), 0);
  assert.deepEqual(Object.keys(r.holes), ['1', '2', '3']);
  assert.equal(r.holes[2].pinFound, undefined);
  // Gone once it's not found any more, but not because its log was deleted from the phone.
  assert.equal(applyFound(r, { 1: found[1] }, { present: new Set([4]) }), 0);
  assert.equal(applyFound(r, { 1: found[1] }, { present: new Set([4, 9]) }), 1);
  assert.equal(r.holes[3].pinFound, undefined);
  // Check shots on a finished round: the guess he left on an edited tray is his now; an unedited one shows the find.
  const done = { holes: { 1: tray(), 3: { putts: 2 } } };
  assert.equal(applyFound(done, found, { settled: true }), 2);
  assert.equal(done.holes[1].puttLine.pinSource, 'default');
  assert.equal(trayFor(done.holes[3], course.holes[2]).pinSource, 'bend');
  // Opened again: the same for what was found before it was finished.
  const again = { settledTo: S(500), holes: { 1: tray(), 3: tray() } };
  applyFound(again, found);
  assert.deepEqual([again.holes[1].puttLine.pinSource, again.holes[3].puttLine.pinSource], ['default', 'bend']);
});

// ---------- a hole from the tracker's records ----------
const logId = 0x9;
const ctx = (s, p, x = {}) => ({ time: t0 / 1000 + s, deviceMs: 100000 + s * 1000, pos: p, hdop: 1, sats: 9, ...x });
// Hole 1 to a ball at (2, 290) at 400 s, what's felt round the green, and the
// track from 472 to 568 s: where he was and how far over his thigh was.
const recorded = (where, tilt, ...more) => {
  const golf = (seq, s, p) => encodeSwing(seq, ctx(s, p), { turn: 1, still: 5, up: UP });
  const tracks = Array.from({ length: 12 }, (_, r) => 472 + r * 8)
    .map((s, r) => encodeTrack(40 + r, ctx(s, where(s)), Array.from({ length: 8 }, (_, i) => ({ gravity: leaning(tilt(s + i)) })), 0.4));
  return [encodeLogStart(0, logId), encodeSession(1, true, ctx(0, at(0, 0)), 250, 1000),
    golf(2, 60, at(0, 2)), golf(3, 300, at(1, 180)), golf(4, 400, at(2, 290)), ...more, ...tracks].map((b) => ({ ...decodeRecord(b), bytes: b, logId }));
};
const newRound = (x = {}) => ({ id: 'r1', date: new Date(t0).toISOString(), holeList: [1, 2, 3], holes: {}, tracker: true, shortGame: true, holeLog: [{ hole: 1, at: t0 }], trackerDismissed: [], ...x });
const run = (round, rows, extra = {}) => planTrackerShots({ round, course, shots: [], ...roundTrackerData(round, rows, t0 + 3600000), ...extra });

test('from capture records: the pin is where he bent after the last putt, and nothing else goes by it', () => {
  // Putts from (4, 342) at 500 s, over the ball at (1, 350) by 507 s, taps in at 530 s and has the ball out at (1, 351) at 533 s.
  const where = (s) => (s < 502 ? at(4, 342) : s < 512 ? at(4 - (3 * (s - 502)) / 10, 342 + (8 * (s - 502)) / 10) : s < 540 ? at(1, 351) : at(1, 351 + (s - 540)));
  const tilt = (s) => (s === 508 || s === 533 || s === 534 ? 15 : 3);
  const rows = (...more) => recorded(where, tilt, encodeStroke(20, ctx(500, at(4, 342)), { gravity: UP }), encodeStroke(21, ctx(530, at(1, 350)), { gravity: UP }), ...more);
  const round = newRound(), plan = run(round, rows());
  assert.deepEqual(plan.pins, {});
  assert.deepEqual(Object.keys(plan.found), ['1']);
  assert.ok(near(plan.found[1], at(1, 351), 0.2));
  assert.equal(plan.found[1].time, t0 + 533000);
  assert.equal(plan.found[1].logId, logId);
  // He bent after the first putt too, and the hole went on: a find never ends it, as a press does.
  assert.equal(plan.shortGame.putts[1], 2);
  const without = run(round, rows(), { bends: () => [] });
  assert.deepEqual(without.found, {});
  for (const k of ['add', 'remove', 'update', 'possible', 'shortGame', 'pins', 'evidence']) assert.deepEqual(plan[k], without[k], k);
  assert.equal(plan.play.current.hole, without.play.current.hole);
  const press = run(round, rows(encodeLabel(60, ctx(510, at(1, 350.5), { double: true }))));
  assert.equal(press.shortGame.putts[1], 1);
  assert.ok(near(press.pins[1], at(1, 350.5)));
  // Onto the round, as a sync does it: the putts, the press if any, then the find.
  applyShortGame(round, plan.shortGame, [1], []);
  applyPins(round, plan.pins);
  applyFound(round, plan.found, { present: new Set([logId]) });
  const t = trayFor(round.holes[1], h1);
  assert.deepEqual([t.pinSource, t.putts.length, t.edited], ['bend', 2, false]);
  assert.ok(near(t.pin, at(1, 351), 0.2));
  // Only in rounds with the beta: without its putts there's nothing to go by.
  assert.deepEqual(run(newRound({ shortGame: false }), rows()).found, {});
});

test('from capture records: a chip holed, with no putt felt', () => {
  // A chip from (0, 331), 7 m short of the green, at 500 s; at the hole, (1, 351), by 516 s, and the ball out at 519 s.
  const where = (s) => (s < 504 ? at(0, 331) : s < 516 ? at((s - 504) / 12, 331 + (20 * (s - 504)) / 12) : s < 530 ? at(1, 351) : at(1, 351 + (s - 530)));
  const rows = recorded(where, (s) => (s === 519 || s === 520 ? 16 : 3), encodeStroke(20, ctx(500, at(0, 331)), { peak: 90, area: 35, durMs: 500, pre: 10, post: 20, high: 20, other: 10, neg: 10, gravity: UP }));
  const plan = run(newRound(), rows);
  assert.deepEqual(plan.add.filter((s) => s.shortGame === 'chip').map((s) => s.hole), [1]);
  assert.deepEqual(plan.shortGame.puttSpots, {});
  assert.ok(near(plan.found[1], at(1, 351), 0.2));
  assert.equal(plan.found[1].time, t0 + 519000);
});

test('the find where it shows: the note under the tray, the club spread, and offline', () => {
  const beta = { tracker: true, shortGame: true };
  assert.match(pinNote({ pinSource: 'bend' }, beta), /where the tracker felt you bend down for the ball\. Drag it if it's off/);
  assert.match(pinNote({ pinSource: 'tracker' }, beta), /double press/);
  assert.match(pinNote({ pinSource: 'player' }, beta), /placed by you/);
  assert.match(pinNote({ pinSource: 'default' }, beta), /is a guess: drag it to the hole\. On most holes the tracker marks it/);
  assert.match(pinNote({ pinSource: 'default' }, { tracker: true }), /Next time, double press/);
  assert.equal(pinNote({ pinSource: 'default' }, {}), '<b>Pin</b> is a guess: drag it to the hole.');
  // An approach is measured from the flag he found, not the middle of the green.
  const shot = { start: at(0, 200), time: S(0), targetKind: 'green', club: '8i' };
  const to = (hs) => shotTarget(shot, { courseHole: h1, holeStat: hs, green: h1.green, tray: () => trayFor(hs, h1) });
  assert.equal(to({ putts: 1, pinFound: { ...at(5, 356), time: S(10), logId: 9 } }).kind, 'flag');
  assert.ok(near(to({ putts: 1, pinFound: { ...at(5, 356), time: S(10), logId: 9 } }).spot, at(5, 356)));
  assert.equal(to({ putts: 1 }).kind, 'green');
  assert.match(readFileSync(new URL('../sw.js', import.meta.url), 'utf8'), /'\.\/js\/pinfind\.js'/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { fromLocal } from '../js/geo.js';
import { deriveRound, emptyHoleStat } from '../js/stats.js';
import { courseStats, highlights, pickHomeCourse, byDistance, courseCentre } from '../js/coursestats.js';

const O = { lat: -27.4433, lon: 152.9615 };
const at = (x, y) => fromLocal(O, { x, y });

// 18 holes, par 4 except 3, 7, 12, 16 (par 3) and 5, 14 (par 5). Every green 300 m north of its tee.
const pars = [4, 4, 3, 4, 5, 4, 3, 4, 4, 4, 4, 3, 4, 5, 4, 3, 4, 4];
const course = {
  id: 'c1', name: 'Test GC', centre: O,
  holes: pars.map((par, i) => ({ n: i + 1, par, green: at(i * 50, 300), tee: at(i * 50, 0) })),
};

let rid = 0;
// A finished round from scores (and optional putts / first putts) per hole n.
function round(scores, { date = '2026-11-01', putts = {}, firstPutt = {}, holeList = null } = {}) {
  const holes = {};
  for (const [n, score] of Object.entries(scores)) holes[n] = { ...emptyHoleStat(), score, putts: putts[n] ?? 2, firstPutt: firstPutt[n] ?? null };
  return { id: `r${++rid}`, courseId: 'c1', date: `${date}T02:00:00Z`, status: 'done', holes, holeList };
}
const allPar = (delta = {}) => Object.fromEntries(pars.map((p, i) => [i + 1, p + (delta[i + 1] ?? 0)]));
const item = (rd, shots = []) => ({ round: rd, r: deriveRound(course, rd, shots) });

test('nine averages, lowest rounds, best and worst holes', () => {
  const items = [
    item(round(allPar({ 1: 1, 2: 2, 4: -1, 10: 1 }), { date: '2026-10-01' })), // +3: front +2, back +1
    item(round(allPar({ 1: 1, 2: 1, 4: -1 }), { date: '2026-10-08' })),        // +1
    item(round(allPar({ 2: 3, 4: 0, 11: 1 }), { date: '2026-10-15' })),        // +4
    // 9 holes only: the back nine, 2 over
    item(round(Object.fromEntries(pars.slice(9).map((p, i) => [i + 10, p + (i === 0 ? 2 : 0)])), { holeList: [10, 11, 12, 13, 14, 15, 16, 17, 18] })),
  ];
  const st = courseStats(course, items);
  assert.equal(st.rounds, 4);
  assert.equal(st.nines.length, 2);
  assert.equal(st.nines[0].rounds, 3);
  assert.equal(st.nines[0].par, 35);
  assert.ok(Math.abs(st.nines[0].avgToPar - (2 + 1 + 3) / 3) < 1e-9);
  assert.equal(st.nines[1].rounds, 4);
  assert.ok(Math.abs(st.nines[1].avgToPar - (1 + 0 + 1 + 2) / 4) < 1e-9);
  assert.equal(st.lowest18.toPar, 1);
  assert.equal(st.lowest18.count, 3);
  assert.equal(st.lowest9.toPar, 2);
  // Hole 2 averages +2, hole 4 averages -2/3.
  assert.equal(st.worstHole.n, 2);
  assert.ok(Math.abs(st.worstHole.avgToPar - 2) < 1e-9);
  assert.equal(st.worstHole.play.toPar, 3);
  assert.equal(st.bestHole.n, 4);
  assert.equal(st.bestHole.play.toPar, -1);
  assert.equal(st.bestHole.play.date.slice(0, 10), '2026-10-08'); // most recent of the two birdies
  assert.equal(st.scoreDist.birdie, 2);
  assert.equal(st.holeStats.length, 18);
});

test('the same nine twice in one round counts twice', () => {
  const back = pars.slice(9);
  const holes = {};
  back.forEach((p, i) => { holes[i + 10] = p; holes[i + 110] = p + 1; });
  const rd = round(holes, { holeList: [...back.map((_, i) => i + 10), ...back.map((_, i) => i + 110)] });
  const st = courseStats(course, [item(rd)]);
  assert.equal(st.nines[1].rounds, 2);
  assert.ok(Math.abs(st.nines[1].avgToPar - 4.5) < 1e-9);
  assert.equal(st.nines[0].rounds, 0);
  assert.equal(st.holeStats[9].plays, 2);
  assert.equal(st.lowest18.toPar, 9);
});

test('a hole played once is not best when others are played three times', () => {
  const front = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  const fr = (k) => Object.fromEntries(front.map((n) => [n, pars[n - 1] + (n === 1 && k === 1 ? -1 : 0)]));
  const items = [1, 2, 3].map((k) => item(round(fr(k), { date: `2026-10-0${k}`, holeList: front })));
  items.push(item(round({ 10: 2 }, { holeList: [10] }))); // an eagle on 10, played once
  const st = courseStats(course, items);
  assert.equal(st.holeStats[9].plays, 1);
  assert.equal(st.bestHole.n, 1);
  // With fewer plays everywhere, a single play counts.
  const st2 = courseStats(course, [items[1], items[3]]);
  assert.equal(st2.bestHole.n, 10);
});

test('no rounds: empty stats', () => {
  const st = courseStats(course, []);
  assert.equal(st.rounds, 0);
  assert.equal(st.bestHole, null);
  assert.equal(st.lowest18, null);
  assert.deepEqual(st.highlights, []);
});

test('highlights: long green, long putt, hole-out, birdie, drive', () => {
  const pt = (x, y, extra = {}) => ({ ...at(x, y), ...extra });
  // Hole 1 (tee at 0,0, green at 0,300): drive 220 m, approach 80 m onto the green, one putt from 10-15 m: birdie.
  // Hole 2 (tee 50,0, green 50,300): drive, then holed out from 40 m (no putts).
  const shots = [
    { id: 'a', roundId: 'x', hole: 1, seq: 1, ...pt(0, 0), club: 'Dr' },
    { id: 'b', roundId: 'x', hole: 1, seq: 2, ...pt(0, 220), club: '9i' },
    { id: 'c', roundId: 'x', hole: 2, seq: 1, ...pt(50, 0), club: 'Dr' },
    { id: 'd', roundId: 'x', hole: 2, seq: 2, ...pt(50, 200), club: '7i' },
    { id: 'e', roundId: 'x', hole: 2, seq: 3, ...pt(50, 260), club: 'SW' },
  ];
  const rd = round({ 1: 3, 2: 3 }, { putts: { 1: 1, 2: 0 }, firstPutt: { 1: 12 } });
  rd.holes[1].greenPos = at(0, 300);
  const hl = highlights([item(rd, shots)]);
  const by = Object.fromEntries(hl.map((h) => [h.kind, h]));
  assert.equal(by.longGreen.value, 80);
  assert.equal(by.longGreen.club, '9i');
  assert.equal(by.longPutt.value, 12);
  assert.equal(by.holeOut.value, 40);
  assert.equal(by.holeOut.hole, 2);
  assert.equal(by.lowScore.value, 1);
  assert.equal(by.longDrive.value, 220);
  assert.equal(hl[0].kind, 'lowScore');
});

test('home course: set one, else nearest, else most played', () => {
  const far = { id: 'far', name: 'Far', centre: fromLocal(O, { x: 20000, y: 0 }), holes: [] };
  const near = { id: 'near', name: 'Near', centre: fromLocal(O, { x: 1500, y: 0 }), holes: [] };
  const noLoc = { id: 'nl', name: 'A No location', holes: [] };
  const cs = [far, near, noLoc];
  assert.equal(pickHomeCourse(cs, { homeId: 'far', pos: O }).course.id, 'far');
  const p = pickHomeCourse(cs, { homeId: 'gone', pos: O });
  assert.equal(p.course.id, 'near');
  assert.equal(p.why, 'nearest');
  assert.ok(Math.abs(p.km - 1.5) < 0.01);
  assert.equal(pickHomeCourse(cs, { rounds: [{ courseId: 'far' }, { courseId: 'far' }, { courseId: 'near' }] }).course.id, 'far');
  assert.equal(pickHomeCourse(cs, {}).course.id, 'nl'); // alphabetical when nothing else
  assert.equal(pickHomeCourse([], {}).course, null);
  assert.deepEqual(byDistance(cs, O).map((x) => x.course.id), ['near', 'far', 'nl']);
  // Centre from greens and tees when the course has none.
  const c = courseCentre({ holes: [{ green: at(0, 100), tee: at(0, 0) }] });
  assert.ok(Math.abs(c.lat - at(0, 50).lat) < 1e-6);
});

// The round's finish (0.29.0): personal bests and the verdict (bests.js),
// what to practise (practice.js), the signature (signature.js), the card,
// stamp and scenes (views/finishart.js), the ceremony's plan (finishfx.js),
// and the page's wiring and styles.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deriveRound } from '../js/stats.js';
import { personalBests, verdict, nth, placeName, parRun, MILESTONES, MAX_BESTS } from '../js/bests.js';
import { practicePlan, roundParts, sumParts, DRILLS, PARTS, MIN_USUAL } from '../js/practice.js';
import { packSignature, validSignature, simplify, fitBox, strokePath, replayPlan, strokeAt, sigBounds } from '../js/signature.js';
import { C, cardLayout, cardHtml, stampSvg, stampHtml, fitArc, medalHtml, MEDAL_ICONS, finishStageHtml, FINISH_SCENES, PRACTICE_SCENE, sigPaths, seedOf, toParWord } from '../js/views/finishart.js';
import { T0, buildTimeline, pencilAt, scribble } from '../js/finishfx.js';
import { roundLength, finishView } from '../js/views/finish.js';
import { takeFresh, finishRound } from '../js/roundend.js';

const finite = (s) => !/NaN|Infinity|undefined/.test(s);

// ---------- a course and rounds ----------
// Eighteen holes in two rows; shots hit up the middle of each.
const O = { lat: -27.45, lon: 152.97 };
const at = (east, north) => ({ lat: O.lat + north / 111195, lon: O.lon + east / (111195 * Math.cos((O.lat * Math.PI) / 180)) });
const PARS = [4, 4, 3, 4, 5, 4, 3, 4, 4, 4, 4, 3, 4, 5, 4, 3, 4, 4];
const LEN = [362, 341, 148, 385, 471, 330, 162, 402, 356, 371, 344, 139, 395, 488, 352, 171, 318, 379];
const spot = (i) => (i < 9 ? { x: i * 70, y0: 0, dir: 1 } : { x: (17 - i) * 70 + 35, y0: -120, dir: -1 });
const COURSE = {
  id: 'c1', name: 'Test Golf Club',
  holes: PARS.map((par, i) => { const p = spot(i); return { n: i + 1, par, metres: LEN[i], tee: at(p.x, p.y0), green: at(p.x, p.y0 + p.dir * LEN[i]) }; }),
};
let sid = 0;
// holes: per hole [score, putts, first putt m, drive m]
function makeRound(id, date, holes, { n = holes.length } = {}) {
  const rh = {}, shots = [];
  let time = Date.parse(date);
  holes.slice(0, n).forEach(([score, putts, first, drive], i) => {
    const h = i + 1, L = LEN[i], p = spot(i), k = score - putts;
    const ys = [];
    if (k >= 1) ys.push(0);
    if (k >= 2) ys.push(drive ?? (PARS[i] === 3 ? L - 25 : 225));
    for (let j = 2; j < k; j++) { const last = ys.at(-1); ys.push(j === k - 1 ? L - 12 : last + (L - last) * 0.6); }
    ys.forEach((y, j) => { time += 240000; shots.push({ id: `${id}-${++sid}`, roundId: id, hole: h, seq: j + 1, ...at(p.x, p.y0 + p.dir * y), time, club: j ? '8i' : 'Dr', source: 'manual', penalty: false }); });
    rh[h] = { putts, chips: 0, bunker: 0, penalties: 0, fairway: PARS[i] >= 4 ? 'hit' : null, score: null, greenPos: null, firstPutt: putts ? first : null };
  });
  const round = { id, courseId: 'c1', date, status: 'done', holes: rh, ...(n < 18 ? { holeList: Array.from({ length: n }, (_, i) => i + 1) } : {}) };
  return { round, r: deriveRound(COURSE, round, shots), course: COURSE };
}
// A round from scores to par and putts per hole.
const fromPar = (tps, putts, firsts = {}, drives = {}) => tps.map((tp, i) => [PARS[i] + tp, putts[i], firsts[i] ?? (putts[i] === 1 ? 1.5 : putts[i] === 2 ? 6 : 9), drives[i] ?? null]);
const even = (over, putts = 2) => {
  const tps = Array(18).fill(0);
  for (let i = 0; i < over; i++) tps[(i * 7) % 18] += 1;
  return fromPar(tps, Array(18).fill(putts));
};
const day = (k) => new Date(Date.parse('2026-09-01T22:00:00Z') + k * 7 * 86400000).toISOString();
// Ten earlier rounds, 90 to 99, one 1-putt from 3.4 m in each.
const history = (n = 10, lo = 90) => Array.from({ length: n }, (_, k) => {
  const h = even(lo + (k % 10) - 70);
  h[0] = [h[0][0], 1, 3.4, null];
  h[0][0] = Math.max(h[0][0], 2);
  return makeRound(`h${k}`, day(k), h);
});

// ---------- bests ----------
test('words: ordinals, a course\'s short name, the longest run at par or better', () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 101].map(nth), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '101st']);
  assert.equal(placeName('Pine Rivers Golf Club'), 'Pine Rivers');
  assert.equal(placeName('Virginia Golf Course'), 'Virginia');
  assert.equal(placeName('Golf Club'), 'Golf Club');
  assert.equal(placeName('Royal Queensland Golf and Country Club'), 'Royal Queensland');
  const h = (tp) => ({ complete: true, toPar: tp, hole: 1 });
  assert.equal(parRun([h(0), h(-1), h(1), h(0), h(0), h(0)].map((x, i) => ({ ...x, hole: i + 1 }))).len, 3);
});

test('bests: the first round under a mark leads, with the best before it; only earlier rounds count', () => {
  const hist = history();
  // 86: an eagle on the 5th, a 9.4 m putt holed on the 11th, 28 putts.
  const tps = [0, 1, 1, 1, -2, 1, 1, 1, 2, 1, 0, 2, 1, 1, 1, 0, 2, 2];
  const putts = [2, 2, 1, 2, 1, 2, 2, 1, 2, 2, 1, 2, 1, 2, 2, 2, 2, 1];
  const today = makeRound('t', '2026-12-24T22:00:00Z', fromPar(tps, putts, { 10: 9.4 }));
  assert.equal(today.r.score, 86);
  const b = personalBests(today, hist);
  assert.ok(b.length >= 3 && b.length <= MAX_BESTS);
  assert.equal(b[0].kind, 'milestone');
  assert.equal(b[0].title, 'First round under 90');
  assert.match(b[0].detail, /Your best before was 90/);
  assert.match(b[0].detail, /best round yet/);
  assert.equal(b[0].glyph, '90');
  for (let i = 1; i < b.length; i++) assert.ok(b[i - 1].rank >= b[i].rank, 'sorted by rank');
  const kinds = b.map((x) => x.kind);
  assert.ok(kinds.includes('eagle') && b.find((x) => x.kind === 'eagle').title === 'Your first eagle');
  assert.ok(kinds.includes('putt'), 'longest putt holed');
  assert.match(b.find((x) => x.kind === 'putt').detail, /beating 3\.4 m/);
  for (const x of b) for (const k of ['title', 'detail', 'short']) assert.ok(x[k] && finite(x[k]), `${x.kind} ${k}`);
  // A lower round played after this one doesn't take its record away.
  const later = makeRound('l', '2026-12-30T22:00:00Z', even(8));
  assert.equal(personalBests(today, [...hist, later])[0].title, 'First round under 90');
  // And this round isn't compared with itself.
  assert.equal(personalBests(today, [...hist, today])[0].kind, 'milestone');
  // Marks for both lengths, from high to low.
  for (const k of [18, 9]) assert.deepEqual([...MILESTONES[k]].sort((a, b) => b - a), MILESTONES[k]);
});

test('bests: too few rounds before for a record; an eagle shows anyway, as silver', () => {
  const hist = history(1);
  const tps = Array(18).fill(1); tps[4] = -2;
  const today = makeRound('t', '2026-12-24T22:00:00Z', fromPar(tps, Array(18).fill(2)));
  const b = personalBests(today, hist);
  assert.ok(!b.some((x) => ['milestone', 'best', 'par', 'course'].includes(x.kind)));
  const eagle = b.find((x) => x.kind === 'eagle');
  assert.ok(eagle);
  assert.equal(eagle.tier, 'silver');
  assert.equal(eagle.title, 'Eagle on the 5th');
  assert.deepEqual(personalBests({ ...today, r: { ...today.r, holesPlayed: 0 } }, hist), []);
  // With plenty of rounds before, the eagle is also the best ever on the 5th:
  // it shows once, as the eagle.
  const once = personalBests(makeRound('o', '2026-12-24T22:00:00Z', fromPar(tps.map((tp) => (tp > 0 ? 2 : tp)), Array(18).fill(2))), history());
  assert.deepEqual(once.map((x) => [x.kind, x.hole]), [['eagle', 5]]);
});

test('verdict: a record round says so; otherwise against your last 10 rounds\' average; too few rounds says nothing', () => {
  // Rounds 20, 22, 24 and 26 over: an average of 23 over.
  const hist = [20, 22, 24, 26].map((o, k) => makeRound(`v${k}`, day(k), even(o)));
  const avg = 23;
  const worse = makeRound('w', '2026-12-24T22:00:00Z', even(Math.round(avg) + 5));
  assert.deepEqual([verdict(worse, hist).kind, verdict(worse, hist).text], ['worse', '5 shots worse than your average']);
  const better = makeRound('b', '2026-12-24T22:00:00Z', even(Math.round(avg) - 1));
  const vb = verdict(better, hist, []);
  assert.equal(vb.kind, 'better');
  assert.equal(vb.text, '1 shot better than your average');
  const same = makeRound('s', '2026-12-24T22:00:00Z', even(Math.round(avg)));
  assert.equal(verdict(same, hist, []).text, 'Right on your average');
  assert.equal(verdict(same, hist.slice(0, 2), []), null);
  // A record that isn't about the score (a long drive) doesn't take the line.
  const drive = { kind: 'drive', tier: 'gold', rank: 60, title: 'Longest drive: 262 m' };
  assert.equal(verdict(worse, hist, [drive]).kind, 'worse');
  assert.equal(verdict(worse, hist.slice(0, 2), [drive]).text, 'Longest drive: 262 m');
  const ms = { kind: 'milestone', tier: 'gold', rank: 90, title: 'First round under 90' };
  assert.deepEqual(verdict(worse, hist, [ms]), { kind: 'best', text: 'First round under 90' });
});

// ---------- practice ----------
test('practice: putts from 2 to 4 m that cost you lead, with their drill, against your usual', () => {
  const hist = history();
  const putts = [2, 3, 2, 3, 2, 2, 2, 3, 2, 2, 3, 2, 2, 2, 3, 2, 2, 2];
  const tps = putts.map((p) => (p === 3 ? 1 : 0));
  const firsts = { 1: 3.1, 3: 2.6, 7: 3.4, 10: 2.8, 14: 3.0 };
  const today = makeRound('t', '2026-12-24T22:00:00Z', fromPar(tps, putts, firsts));
  const plan = practicePlan(today, hist);
  assert.equal(plan.mode, 'usual');
  assert.equal(plan.rounds, 10);
  assert.equal(plan.focus.k, 'p2');
  assert.equal(plan.focus.drill, DRILLS.p2);
  assert.equal(plan.lines[0].kind, 'lost');
  assert.match(plan.lines[0].text, /^Your putts from 2 to 4 m cost you \d+\.\d shots more than usual: you holed 0 of 5\.$/);
  assert.match(plan.focus.basis, /From 5 putts today and \d+ in your last 10 rounds\./);
  assert.deepEqual(plan.bars.map((b) => b.k), ['tee', 'approach', 'around', 'putting']);
  assert.ok(plan.bars.find((b) => b.k === 'putting').v < 0);
  // A bar is the sum of its parts, each against what that part usually does
  // (not the whole part of the game's rate, which a different mix of putt
  // lengths than usual would skew).
  const now = roundParts(today), usual = sumParts(hist.map(roundParts));
  const inPutting = PARTS.filter((p) => p.cat === 'putting' && now.parts[p.k].n);
  assert.deepEqual(inPutting.map((p) => p.k), ['p2', 'p4']);
  const sum = inPutting.reduce((t, p) => {
    const b = usual.parts[p.k];
    assert.ok(b.n >= MIN_USUAL.part);
    return t + now.parts[p.k].sg - now.parts[p.k].n * (b.sg / b.n);
  }, 0);
  assert.ok(Math.abs(plan.bars.find((b) => b.k === 'putting').v - sum) < 1e-9);
  // Every part has a drill, and every part's scene is one the Stats page has.
  for (const p of PARTS) { assert.ok(DRILLS[p.k]?.name && DRILLS[p.k]?.text); assert.ok(PRACTICE_SCENE[p.k]); }
});

test('practice: against a tour pro until there are rounds to go by; the plain counts with no shots; nothing with no rounds', () => {
  const today = makeRound('t', '2026-12-24T22:00:00Z', even(18));
  const tour = practicePlan(today, []);
  assert.equal(tour.mode, 'tour');
  assert.ok(tour.lines.every((l) => /tour pro/.test(l.text) || l.kind === 'gained'));
  if (tour.focus) assert.match(tour.focus.basis, /against a tour pro/);
  // Scores typed in afterwards: no shots, no putt lengths.
  const typed = (id, date, over, putts) => {
    const holes = Object.fromEntries(PARS.map((par, i) => [i + 1, { putts, score: par + (i < over ? 1 : 0) }]));
    const round = { id, courseId: 'c1', date, status: 'done', holes };
    return { round, r: deriveRound(COURSE, round, []), course: COURSE };
  };
  assert.equal(roundParts(typed('x', day(1), 10, 2)).any, false);
  const hist = Array.from({ length: 6 }, (_, k) => typed(`y${k}`, day(k), 15, 2));
  const counts = practicePlan(typed('z', '2026-12-24T22:00:00Z', 15, 3), hist);
  assert.equal(counts.mode, 'counts');
  assert.ok(counts.bars.every((b) => b.v == null));
  assert.equal(counts.lines[0].kind, 'lost');
  assert.ok(counts.focus && DRILLS[counts.focus.k]);
  assert.equal(practicePlan(typed('z', '2026-12-24T22:00:00Z', 15, 2), hist.slice(0, 1)).mode, 'none');
});

// ---------- the signature ----------
const SIG = { v: 1, w: 600, h: 200, strokes: [[[40, 150, 0], [120, 40, 120], [200, 150, 260], [320, 90, 420]], [[60, 175, 700], [500, 160, 900]]] };
test('signature: packed from the pad (times from the first touch, a tap kept as a dot), checked, and fitted to the card', () => {
  const sig = packSignature([[[10, 20, 1000], [700, 30, 1100]], [[50, 50, 1300]], []]);
  assert.equal(sig.strokes.length, 2);
  assert.deepEqual(sig.strokes[0][0], [10, 20, 0]);
  assert.equal(sig.strokes[0][1][0], 600, 'kept on the pad');
  assert.equal(sig.strokes[1].length, 2, 'a tap becomes a dot');
  assert.ok(validSignature(sig));
  assert.equal(packSignature([]), null);
  for (const bad of [null, {}, { ...SIG, v: 2 }, { ...SIG, strokes: [] }, { ...SIG, strokes: [[[1, 2]]] }, { ...SIG, strokes: [[[1, 2, 3], [1, NaN, 4]]] }]) assert.equal(validSignature(bad), false);
  // Simplified: the same ends, fewer points on a straight run.
  const line = Array.from({ length: 50 }, (_, i) => [i * 4, 100, i * 10]);
  const s = simplify(line);
  assert.deepEqual([s[0], s.at(-1)], [line[0], line.at(-1)]);
  assert.ok(s.length < 5);
  // Fitted inside the card's signature box, its shape kept.
  const box = { x: 22, y: 300, w: 160, h: 40 };
  const fit = fitBox(SIG, box);
  const b = sigBounds(SIG);
  const [x0, y0, x1, y1] = [fit.dx + fit.s * b.x0, fit.dy + fit.s * b.y0, fit.dx + fit.s * b.x1, fit.dy + fit.s * b.y1];
  assert.ok(x0 >= box.x - 0.01 && x1 <= box.x + box.w + 0.01 && y0 >= box.y - 0.01 && y1 <= box.y + box.h + 0.01);
  assert.ok(Math.abs(x0 - box.x) < 0.01, 'from the box\'s left');
  const d = strokePath(SIG.strokes[0], fit);
  assert.match(d, /^M[\d.]+ [\d.]+(C[\d. ]+)+$/);
  assert.ok(finite(d));
});

test('signature: written back at its own pace, fitted between the shortest and longest, strokes in order', () => {
  const plan = replayPlan(SIG);
  assert.ok(plan.total >= 700 && plan.total <= 1500);
  const [a, b] = plan.strokes;
  assert.ok(a.start === 0 && a.end > a.start && b.start > a.end && b.end <= plan.total + 1e-6);
  assert.equal(strokeAt(plan, 0, -5), 0);
  assert.equal(strokeAt(plan, 0, a.end + 1), 1);
  assert.equal(strokeAt(plan, 1, a.end + 1), 0, 'the second waits for the first');
  let last = 0;
  for (let t = 0; t <= plan.total; t += 25) { const f = strokeAt(plan, 0, t); assert.ok(f >= last - 1e-9); last = f; }
  // A slow signature is sped up, a quick one slowed down.
  const slow = replayPlan({ ...SIG, strokes: SIG.strokes.map((s) => s.map(([x, y, t]) => [x, y, t * 10])) });
  assert.ok(Math.abs(slow.total - 1500) < 1e-6);
  const quick = replayPlan({ ...SIG, strokes: [SIG.strokes[0].map(([x, y, t]) => [x, y, t / 10])] });
  assert.ok(Math.abs(quick.total - 700) < 1e-6);
});

// ---------- the card ----------
test('card: two nines with OUT and IN for 18 holes, one with TOT for nine; putts kept or not; the footer inside the card', () => {
  const r18 = history(1)[0].r;
  const L = cardLayout(r18);
  assert.equal(L.blocks.length, 2);
  assert.deepEqual(L.blocks.map((b) => b.label), ['OUT', 'IN']);
  assert.ok(L.putts);
  assert.equal(L.blocks[0].score + L.blocks[1].score, r18.score);
  assert.equal(L.blocks[0].cells.length, 9);
  assert.ok(L.blocks[1].y > L.blocks[0].rows.end);
  for (const box of [L.sigBox, L.total.box]) assert.ok(box.y + box.h <= L.H && box.x + box.w <= C.W);
  assert.ok(L.stamp.y + L.stamp.r <= L.H && L.stamp.x - L.stamp.r > L.sigBox.x + L.sigBox.w - 10 && L.stamp.x + L.stamp.r < L.total.box.x);
  const nine = makeRound('n', day(3), even(4).slice(0, 9), { n: 9 });
  const L9 = cardLayout(nine.r);
  assert.equal(L9.blocks.length, 1);
  assert.equal(L9.blocks[0].label, 'TOT');
  assert.ok(L9.one && L9.H < L.H);
  // No putts kept: no putts row.
  const typed = { ...nine.r, puttHoles: 0, holes: nine.r.holes.map((h) => ({ ...h, putts: null })) };
  assert.equal(cardLayout(typed).putts, false);
  assert.ok(cardLayout(typed).H < L9.H);
  // Twelve holes: nine, then three.
  const twelve = makeRound('tw', day(4), even(6).slice(0, 12), { n: 12 });
  assert.deepEqual(cardLayout(twelve.r).blocks.map((b) => b.holes.length), [9, 3]);
});

test('card: each score written, ringed under par and boxed over (twice for two or more), totals and to par, nothing undefined', () => {
  const tps = [0, 1, -1, 2, -2, 0, 0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const it = makeRound('ink', day(2), fromPar(tps, Array(18).fill(2)));
  const L = cardLayout(it.r);
  const html = cardHtml({ L, course: COURSE, round: it.round, r: it.r, sig: SIG, when: '18 HOLES' });
  assert.ok(finite(html));
  assert.equal((html.match(/class="fin-sc"/g) ?? []).length, 18);
  assert.equal((html.match(/fin-mk under/g) ?? []).length, 1 + 2, 'one ring for the birdie, two for the eagle');
  assert.equal((html.match(/fin-mk over/g) ?? []).length, 1 + 2 + 2, 'one box for the bogey, two each for a double and a triple');
  assert.match(html, new RegExp(`data-v="${it.r.score}"`));
  assert.match(html, /class="fin-tp fin-c over"[^>]*>3 OVER</);
  assert.match(html, /TEST GOLF CLUB/);
  assert.equal((html.match(/class="fin-ul"/g) ?? []).length, 2);
  assert.equal((html.match(/<path pathLength="1" d="M/g) ?? []).length, SIG.strokes.length, 'the signature, a path a stroke');
  assert.equal(sigPaths(L, null), '');
  assert.deepEqual([0, -2, 5].map(toParWord), ['LEVEL PAR', '2 UNDER', '5 OVER']);
  assert.equal(seedOf('abc'), seedOf('abc'));
  assert.notEqual(seedOf('abc'), seedOf('abd'));
});

test('stamp: the club round the top in a size that fits, ROUND COMPLETE or PERSONAL BEST round the foot, the day in the middle', () => {
  const short = fitArc('PINE RIVERS', 92), long = fitArc('THE LONGEST NAME FOR A GOLF CLUB', 92);
  assert.ok(long.fs < short.fs && long.fs >= 5.6);
  // A name too long for the ring loses its "Golf Club", then its end.
  assert.match(stampSvg({ club: 'The Royal Queensland Golf and Country Club', date: '2026-12-24', seed: 1 }), />THE ROYAL QUEENSLAND</);
  assert.match(stampSvg({ club: 'Ashgrove Golf Club Incorporated Social Members Association', date: '2026-12-24', seed: 1 }), /…</);
  const s = stampSvg({ club: 'Ashgrove Golf Club', date: '2026-12-24T22:00:00Z', seed: 7 });
  assert.ok(finite(s));
  assert.match(s, /ASHGROVE GOLF CLUB/);
  assert.match(s, /ROUND COMPLETE/);
  assert.match(s, /id="fin-st7-m"/);
  assert.match(stampSvg({ club: 'X', date: '2026-12-24T22:00:00Z', best: true, seed: 7 }), /PERSONAL BEST/);
  const L = cardLayout(history(1)[0].r);
  assert.match(stampHtml(L, { club: 'X', date: '2026-12-24', best: true, seed: 3 }), /class="fin-stamp best"/);
  assert.match(stampHtml(L, { club: 'X', date: '2026-12-24', best: false, seed: 3 }), /--turn:-?[\d.]+deg/);
});

test('medals and scenes: a medal for each best, the honour board and the Stats scene for what to practise', () => {
  const m = medalHtml({ kind: 'milestone', tier: 'gold', title: 'First round under 90', detail: '86.', glyph: '90' });
  assert.match(m, /fin-best gold/);
  assert.match(m, /<b class="fin-glyph">90<\/b>/);
  assert.match(medalHtml({ kind: 'drive', tier: 'silver', title: 'a', detail: 'b', icon: 'drive' }), /fin-best silver[\s\S]*fin-mic/);
  assert.match(medalHtml({ kind: 'x', title: 'a', detail: 'b', icon: 'nothing' }), new RegExp(MEDAL_ICONS.milestone.slice(0, 40).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  const bests = [{ kind: 'milestone', short: 'UNDER 90', value: '86' }, { kind: 'putt', short: 'LONGEST PUTT', value: '9.4 M' }];
  const stage = finishStageHtml({ season: 'summer', round: { date: '2026-12-24T22:00:00Z' }, bests, club: 'Test Golf Club', practice: 'p2' });
  assert.ok(finite(stage));
  assert.match(stage, /data-scene="day"/);
  assert.match(stage, /data-scene="bests"/);
  assert.equal((stage.match(/class="hb-row"/g) ?? []).length, 2);
  assert.match(stage, /data-scene="practice" data-kind="putting"/);
  const plain = finishStageHtml({ season: 'winter', round: {}, bests: [], practice: null });
  assert.doesNotMatch(plain, /data-scene="bests"|data-scene="practice"/);
  for (const k of ['day', 'bests', 'practice']) assert.equal(typeof FINISH_SCENES[k].update, 'function');
});

// ---------- the ceremony ----------
const line = (x0, y0, x1, y1) => ({ at: (f) => ({ x: x0 + (x1 - x0) * f, y: y0 + (y1 - y0) * f }) });
const GEO = {
  cells: Array.from({ length: 18 }, (_, i) => ({ i })),
  nines: [{ k: 0, x: 326, y: 100, w: 17 }, { k: 1, x: 326, y: 200, w: 17 }],
  total: { x: 314, y: 300, w: 30 },
  uls: [line(292, 314, 338, 313), line(292, 317, 338, 316)],
  sigs: [line(30, 290, 120, 280), line(40, 300, 170, 296)],
  sigBox: { x: 22, y: 268, w: 160, h: 40 },
};
test('ceremony: scores in hole by hole, then the nines, the total and its lines, the signature, the pencil away and the stamp', () => {
  const plan = replayPlan(SIG);
  const tl = buildTimeline(GEO, plan, { H: 340 });
  for (let i = 1; i < 18; i++) assert.ok(tl.ink.get(i) > tl.ink.get(i - 1));
  assert.ok(tl.ink.get(9) - tl.ink.get(8) > T0.step, 'a beat between the nines');
  for (let i = 1; i < tl.segs.length; i++) assert.ok(Math.abs(tl.segs[i].t0 - tl.segs[i - 1].t1) < 1e-6, 'one move after another');
  assert.ok(tl.nines[0].t1 <= tl.nines[1].t0 && tl.nines[1].t1 <= tl.total.t0);
  assert.ok(tl.uls[1].t1 <= tl.sign.t0 && Math.abs(tl.sign.t1 - tl.sign.t0 - plan.total) < 1e-6);
  assert.ok(tl.sign.t1 <= tl.leave.t0 && tl.leave.t0 < tl.stamp0 && tl.stamp0 < tl.impact && tl.impact < tl.end);
  assert.equal(tl.wait, null);
  // The pencil: away before it comes in and once it's gone; on the card writing.
  assert.equal(pencilAt(tl, 0), null);
  assert.equal(pencilAt(tl, tl.end), null);
  const mid = pencilAt(tl, (tl.total.t0 + tl.total.t1) / 2);
  assert.ok(Math.abs(mid.x - 314) < 20 && Math.abs(mid.y - 300) < 12 && mid.lift === 0);
  for (let t = T0.penIn; t < tl.leave.t1; t += 40) { const p = pencilAt(tl, t, t); assert.ok(p && [p.x, p.y, p.a, p.lift, p.op].every(Number.isFinite)); }
  // Writing a number: along it, left to right.
  const f = scribble(100, 50, 20, 14);
  assert.ok(f(0).x < f(1).x);
  // With no signature yet, it waits at the line; declined, it goes.
  const ask = buildTimeline(GEO, null, { ask: true, H: 340 });
  assert.ok(ask.wait != null && ask.sign == null && ask.wait < ask.leave.t0);
  const wp = pencilAt(ask, ask.wait + 0.5, 1000);
  assert.ok(wp.x >= GEO.sigBox.x && wp.x <= GEO.sigBox.x + GEO.sigBox.w);
  const none = buildTimeline(GEO, null, { H: 340 });
  assert.ok(none.wait == null && none.sign == null && none.leave.t0 === none.uls[1].t1);
  // A nine-hole card: no nines to total, the total straight away.
  const nine = buildTimeline({ ...GEO, cells: GEO.cells.slice(0, 9), nines: [] }, plan, { H: 260 });
  assert.deepEqual(nine.nines, {});
  assert.ok(nine.total.t0 < tl.total.t0);
});

// ---------- the page ----------
test('page: loads without a browser; the round\'s length in words; the route, the scorecard\'s and last hole\'s ways in, and the service worker\'s files', () => {
  for (const f of [finishView, finishRound, takeFresh]) assert.equal(typeof f, 'function');
  assert.equal(takeFresh('nothing'), false);
  assert.equal(roundLength({ date: '2026-12-24T22:00:00Z', finishedAt: '2026-12-25T02:12:00Z' }), '4 h 12 min');
  assert.equal(roundLength({ date: '2026-12-24T22:00:00Z', finishedAt: '2026-12-24T23:00:00Z' }), '1 h');
  assert.equal(roundLength({ date: '2026-12-24T22:00:00Z', finishedAt: '2026-12-24T22:10:00Z' }), '');
  assert.equal(roundLength({ date: '2026-12-24T22:00:00Z', finishedAt: '2026-12-25T02:12:00Z', entered: true }), '');
  assert.equal(roundLength({ date: '2026-12-24T22:00:00Z' }), '');
  const read = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
  const sw = read('../sw.js'), config = read('../js/config.js');
  for (const f of ['./js/bests.js', './js/practice.js', './js/signature.js', './js/roundend.js', './js/finishfx.js', './js/views/finish.js', './js/views/finishart.js']) assert.ok(sw.includes(`'${f}'`), `${f} is cached`);
  assert.equal(sw.match(/VERSION = 'v([\d.]+)'/)[1], config.match(/APP_VERSION = '([\d.]+)'/)[1]);
  assert.match(read('../js/app.js'), /\\\/finish\$\/, finishView/);
  assert.match(read('../js/views/card.js'), /href="#\/round\/\$\{roundId\}\/finish"/);
  assert.match(read('../js/views/card.js'), /finishRound\(roundId/);
  assert.match(read('../js/views/hole.js'), /data-a="finish">Finish round</);
});

test('styles: the finish\'s classes are its own, not ones other pages style bare', () => {
  const css = readFileSync(new URL('../css/app.css', import.meta.url), 'utf8');
  const start = css.indexOf('the round\'s finish: the card signed and stamped');
  assert.ok(start > 0);
  // The finish's block runs to the next page's (the share sheet's, 0.30.0,
  // which tests/sharepicture.test.mjs checks the same way).
  const next = css.indexOf('---------- share a round as a picture', start);
  const block = css.slice(start, next > start ? next : undefined), before = css.slice(0, start);
  assert.ok(block.length > 4000);
  const src = ['../js/views/finish.js', '../js/views/finishart.js'].map((f) => readFileSync(new URL(f, import.meta.url), 'utf8')).join('\n');
  const used = new Set();
  for (const m of src.matchAll(/class="([^"]*)"/g)) for (const t of m[1].replace(/\$\{[^}]*\}/g, ' ').split(/\s+/)) if (/^[a-z][\w-]*[a-z0-9]$/.test(t)) used.add(t);
  // Shared on purpose: the scene board and the honour board, the engine's,
  // the hero titles, the back pill, season dots, buttons and sheets.
  const shared = /^(scn|scn-art|ly|mv|orb|o[123]|hscn-scoring|l-board|hb(-[\w-]+)?|cut|club|title|stage-grain|fx-[\w-]+|grp-[\w-]+|pr-back|sdot|page|empty|sr-only|btn|btn-col|primary|ghost|sheet-[\w-]+|chev)$/;
  const own = [...used].filter((t) => !shared.test(t));
  assert.ok(own.length > 30);
  for (const t of own) {
    // Names of their own carry the page's prefix; a one-word modifier
    // (.under, .gold) is used only with one of those.
    if (t.includes('-')) assert.match(t, /^(fin|sig|fscn)-/, `.${t} has the page's prefix`);
    else assert.match(block, new RegExp(`\\.(fin|sig)-[\\w-]+(\\.[\\w-]+)*\\.${t}\\b|:is\\([^)]*\\.${t}\\b`), `.${t} is styled only as a modifier`);
    assert.doesNotMatch(before, new RegExp(`(^|[},]\\s*)\\.${t}(?![\\w.-])`, 'm'), `.${t} is styled bare elsewhere`);
  }
  // Names that would collide: keyframes, and classes other pages style bare.
  for (const k of block.matchAll(/@keyframes ([\w-]+)/g)) assert.match(k[1], /^fin-/);
  for (const bare of ['cp-[\\w-]+', 'tr-[\\w-]+', 'fc-[\\w-]+', 'shaft', 'blade', 'map', 'flag', 'pt', 'ring', 'tile', 'meter', 'cup', 'dot', 'ic', 'hb']) {
    assert.doesNotMatch(block, new RegExp(`(^|[},]\\s*)\\.${bare}\\s*[{,:]`, 'm'), `.${bare} reused`);
  }
});

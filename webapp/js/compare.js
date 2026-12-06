// One round against the player's average over their other rounds (all, last
// 10 or last 5), for the round screen. Pure functions, no DOM or storage.
// An item is { round, r } where r is deriveRound output.
import { sgSummary, CATEGORIES } from './sg.js';

// [setting value, button text]. 'off' shows the round on its own.
export const COMPARE_RANGES = [['off', 'This round'], ['all', 'vs All'], ['10', 'vs Last 10'], ['5', 'vs Last 5']];

// The rounds to average: every other round with a finished hole, oldest
// first, then the most recent `range` of them ('all' keeps every one).
export function baselineItems(items, roundId, range) {
  const others = items.filter((x) => x.round.id !== roundId && x.r.holesPlayed)
    .sort((a, b) => a.round.date.localeCompare(b.round.date));
  const n = Number(range);
  return n > 0 ? others.slice(-n) : others;
}

const sgOf = new WeakMap();
const sgRound = (x) => {
  if (!sgOf.has(x)) sgOf.set(x, sgSummary(x.r.holes.map((dh) => [dh, x.round.holes?.[dh.hole]])));
  return sgOf.get(x);
};

// How each stat is compared. better: 'up' or 'down'. dp: decimals shown, and
// what counts as the same (both rounded to this before comparing).
//  rate:  scale × num / den for the round, scale × Σnum / Σden for the average.
//  count: the round's count, against the average rate per den scaled to this
//         round's den (so a 9-hole round is held to 9 holes' worth).
//  mean:  the round's value against the mean of the other rounds' values.
const pctOf = (num, den) => ({ kind: 'rate', scale: 100, dp: 0, better: 'up', num, den });
const countOf = (num, den, better = 'down') => ({ kind: 'count', dp: 1, better, num, den });
export const COMPARE_STATS = {
  toPar: countOf((x) => x.r.toPar, (x) => x.r.holesPlayed),
  fairways: pctOf((x) => x.r.fairwaysHit, (x) => x.r.fairwayChances),
  gir: pctOf((x) => x.r.gir, (x) => x.r.girChances),
  putts: countOf((x) => x.r.putts, (x) => x.r.puttHoles),
  threePutts: countOf((x) => x.r.threePutts, (x) => x.r.puttHoles),
  scrambling: pctOf((x) => x.r.scrambles, (x) => x.r.scrambleChances),
  sand: pctOf((x) => x.r.sandSaves, (x) => x.r.sandChances),
  penalties: countOf((x) => x.r.penalties, (x) => x.r.holesPlayed),
  chips: countOf((x) => x.r.chips, (x) => x.r.holesPlayed),
  driving: { kind: 'mean', dp: 0, better: 'up', value: (x) => x.r.drivingDistance ?? null },
  proximity: { kind: 'mean', dp: 0, better: 'down', value: (x) => x.r.proximity ?? null },
  ...Object.fromEntries(CATEGORIES.map(([k]) => [`sg-${k}`,
    countOf((x) => sgRound(x).by[k], (x) => sgRound(x).holes, 'up')])),
};

const round = (v, dp) => Math.round(v * 10 ** dp) / 10 ** dp;

// 'better', 'worse' or 'same', judged at the precision shown.
export function verdict(value, avg, better, dp) {
  const a = round(value, dp), b = round(avg, dp);
  if (a === b) return 'same';
  return (better === 'up' ? a > b : a < b) ? 'better' : 'worse';
}

// { value, avg, verdict, dp, rounds } for one stat, or null when the round
// or the average has nothing to compare (no fairways, no other rounds…).
export function compareStat(stat, item, others) {
  let value, avg, rounds;
  if (stat.kind === 'mean') {
    value = stat.value(item);
    const vs = others.map(stat.value).filter((v) => v != null && Number.isFinite(v));
    rounds = vs.length;
    avg = rounds ? vs.reduce((a, b) => a + b, 0) / rounds : null;
  } else {
    const den = stat.den(item);
    if (!den) return null;
    const used = others.filter((x) => stat.den(x));
    rounds = used.length;
    const sNum = used.reduce((a, x) => a + (stat.num(x) ?? 0), 0);
    const sDen = used.reduce((a, x) => a + stat.den(x), 0);
    if (!sDen) return null;
    const num = stat.num(item) ?? 0;
    if (stat.kind === 'rate') { value = (stat.scale * num) / den; avg = (stat.scale * sNum) / sDen; }
    else { value = num; avg = (sNum / sDen) * den; }
  }
  if (value == null || avg == null || !Number.isFinite(value) || !Number.isFinite(avg)) return null;
  return { value, avg, verdict: verdict(value, avg, stat.better, stat.dp), dp: stat.dp, rounds };
}

// Every stat for the round: key -> compareStat result (or null).
export function compareRound(item, others) {
  return Object.fromEntries(Object.entries(COMPARE_STATS).map(([k, s]) => [k, compareStat(s, item, others)]));
}

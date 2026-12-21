// Hole, round and multi-round statistics. Pure functions, no DOM or storage,
// so they can be unit tested in Node.
import { distance, miss, missLabel, missBucket, median, quantile, toLocal } from './geo.js';
import { pointInPolygon } from './greens.js';
import { lieAt } from './holemap.js';
import { firstPuttLeave, firstPuttLong } from './puttline.js';
import { elevationAdjust, heightFn } from './terrain.js';

export const DEFAULT_GREEN_RADIUS = 12; // m, used until front/back are known
export const FAIRWAY_HALF_WIDTH = 15;   // m, for auto fairway result from a tee target
export const APPROACH_RANGE = 50;       // m, a shot ending this close to the green was aimed at it

export function greenRadius(courseHole) {
  if (courseHole?.front && courseHole?.back) {
    return Math.max(6, distance(courseHole.front, courseHole.back) / 2);
  }
  return DEFAULT_GREEN_RADIUS;
}

// ---------- which holes a round plays ----------
// Courses are split into nines: 1-9, 10-18, 19-27. A round lists the course
// hole numbers it plays, in order (old rounds without a list play them all).
export const ninesOf = (course) => Array.from({ length: Math.ceil(course.holes.length / 9) }, (_, i) =>
  course.holes.slice(i * 9, i * 9 + 9).map((h) => h.n));
export const nineLabel = (nine) => `${nine[0]}–${nine[nine.length - 1]}`;

// Playing the same nine twice (say the back nine, then the back nine again):
// the second time round, each hole gets its own number in the round, the
// course hole plus 100 (10 -> 110), so its score and shots stay apart from
// the first time. It still shows as hole 10 and uses hole 10's map and par.
export const REPEAT = 100;
export const baseHoleN = (n) => (n > REPEAT ? ((n - 1) % REPEAT) + 1 : n);
export const holeLabel = (n) => String(baseHoleN(n));
export const isRepeat = (n) => n > REPEAT;

// The course hole for a hole number in a round. For a repeat it's a stand-in
// that reads (and writes) the course hole but answers to the round's number.
const repeats = new WeakMap();
export function holeFor(course, n) {
  const base = course?.holes?.[baseHoleN(n) - 1];
  if (!base || !isRepeat(n)) return base;
  let byN = repeats.get(base);
  if (!byN) { byN = new Map(); repeats.set(base, byN); }
  if (!byN.has(n)) {
    byN.set(n, new Proxy(base, {
      get: (t, k) => (k === 'n' ? n : k === 'repeatOf' ? t.n : t[k]),
      has: (t, k) => k === 'repeatOf' || k in t,
    }));
  }
  return byN.get(n);
}

export function playOrder(course, round) {
  const valid = new Set(course.holes.map((h) => h.n));
  const list = (round?.holeList ?? []).filter((n) => valid.has(baseHoleN(n)));
  return list.length ? list : course.holes.map((h) => h.n);
}

// "Holes 10–27", "Front 9 (1–9)" and so on.
export function layoutLabel(course, round) {
  const order = playOrder(course, round);
  const nines = ninesOf(course);
  const parts = [];
  for (let i = 0; i < order.length; i += 9) {
    const nine = nines.find((nn) => nn[0] === baseHoleN(order[i]));
    parts.push(nine ? nineLabel(nine) : `${holeLabel(order[i])}–${holeLabel(order[Math.min(order.length, i + 9) - 1])}`);
  }
  if (parts.length === 2 && parts[0] === parts[1]) return `${order.length} holes: ${parts[0]} twice`;
  if (order.length === course.holes.length && order[0] === 1) return `${order.length} holes`;
  if (order.length <= 9 && course.holes.length === 18) return `${order[0] === 1 ? 'Front' : 'Back'} 9 (${parts[0]})`;
  return `${order.length} holes: ${parts.join(', then ')}`;
}

export function emptyHoleStat() {
  return { putts: null, chips: 0, bunker: 0, penalties: 0, fairway: null, score: null, greenPos: null };
}

// In the order they were hit: by time when both have one (shots from the
// tracker arrive after the fact, between ones marked by hand), else by number.
const byPlay = (a, b) => (a.time != null && b.time != null && a.time !== b.time ? a.time - b.time : 0)
  || (a.seq ?? 0) - (b.seq ?? 0) || (a.time ?? 0) - (b.time ?? 0);

// Shots the player put in order by hand (`order`, set by reorderShots) keep
// that order. A shot without one, such as a tracker shot synced later or one
// marked after the reorder, goes after the last ordered shot hit before it.
export function sortShots(shots) {
  const fixed = shots.filter((s) => s.order != null).sort((a, b) => a.order - b.order || byPlay(a, b));
  const loose = shots.filter((s) => s.order == null).sort(byPlay);
  if (!fixed.length) return loose;
  const after = new Map(); // index in fixed (-1 = before all) -> loose shots
  for (const s of loose) {
    let k = -1;
    fixed.forEach((f, i) => { if (byPlay(f, s) <= 0) k = i; });
    after.set(k, [...(after.get(k) ?? []), s]);
  }
  const out = [...(after.get(-1) ?? [])];
  fixed.forEach((f, i) => out.push(f, ...(after.get(i) ?? [])));
  return out;
}

// Moves one shot of a hole to a new place (0 = the first shot) and numbers
// every shot of the hole in the new order, so the others shift up or down.
// Changes the shots in place and returns the ones whose `order` changed.
export function reorderShots(holeShots, id, to) {
  const list = sortShots(holeShots);
  const from = list.findIndex((s) => s.id === id);
  if (from < 0) return [];
  const [s] = list.splice(from, 1);
  list.splice(Math.max(0, Math.min(list.length, to)), 0, s);
  const changed = [];
  list.forEach((x, i) => { if (x.order !== i + 1) { x.order = i + 1; changed.push(x); } });
  return changed;
}

// ---------- where approaches finished, relative to the green ----------
// How far it is from the green centre to the edge of the green, going in the
// direction (right, long) of the shot's frame (long: along the line from
// `start` to the centre). From the green's outline when the hole has one,
// otherwise the round green the stats use (greenRadius).
export function greenEdge(courseHole, start, dir) {
  const c = courseHole?.green;
  const poly = courseHole?.shape?.polygon;
  const len = Math.hypot(dir.right, dir.long);
  if (c && start && poly?.length > 2 && len > 0) {
    const v = toLocal(c, start);
    const vl = Math.hypot(v.x, v.y);
    if (vl > 0) {
      const u = { x: -v.x / vl, y: -v.y / vl }; // direction of play
      const pts = poly.map(([lat, lon]) => { const q = toLocal(c, { lat, lon }); return { r: q.x * u.y - q.y * u.x, l: q.x * u.x + q.y * u.y }; });
      const d = { r: dir.right / len, l: dir.long / len };
      let best = -Infinity;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        const er = b.r - a.r, el = b.l - a.l;
        const den = d.r * el - d.l * er;
        if (Math.abs(den) < 1e-9) continue;
        const t = (a.r * el - a.l * er) / den;
        const k = (a.r * d.l - a.l * d.r) / den;
        if (k >= 0 && k <= 1 && t > 0) best = Math.max(best, t);
      }
      if (Number.isFinite(best)) return best;
    }
  }
  return greenRadius(courseHole);
}

// Where an approach finished, relative to the green: metres right and long of
// the green centre as seen from where it was hit, and how far the edge of the
// green is in that direction (so the stats page can draw every green the
// same size). null without a green or a finish point.
export function approachSpot(courseHole, start, end) {
  const m = miss(start, courseHole?.green, end);
  if (!m) return null;
  const dir = m.off > 0.01 ? m : { right: 0, long: 1 };
  return { right: m.right, long: m.long, off: m.off, edge: greenEdge(courseHole, start, dir) };
}

// Everything the UI and the round totals need for one hole.
// `height` (p -> ground height, terrain.js) gives each shot its rise or drop
// and the distance it would have gone on the flat (`flatDist`).
export function deriveHole(courseHole, holeStat = {}, holeShots = [], { height = null } = {}) {
  const hs = { ...emptyHoleStat(), ...holeStat };
  const par = courseHole?.par ?? 4;
  const green = courseHole?.green ?? null;
  const radius = greenRadius(courseHole);
  const shots = sortShots(holeShots);
  const n = shots.length;

  const out = shots.map((s, i) => {
    const start = { lat: s.lat, lon: s.lon };
    let end = null;
    let endKind = null; // 'shot' | 'ball-on-green' | 'green-centre'
    if (i < n - 1) { end = shots[i + 1]; endKind = 'shot'; }
    else if (hs.greenPos) { end = hs.greenPos; endKind = 'ball-on-green'; }
    else if (green) { end = green; endKind = 'green-centre'; }

    const dist = end ? distance(start, end) : null;
    // Uphill shots would have gone further on the flat, downhill ones less
    // (club distances use this). Only with a real finish and heights for both ends.
    let rise = null, flatDist = null;
    if (dist && height && (endKind === 'shot' || endKind === 'ball-on-green')) {
      const h0 = height(start), h1 = height(end);
      if (h0 != null && h1 != null) { rise = Math.round((h1 - h0) * 10) / 10; flatDist = Math.max(0, dist + elevationAdjust(h1 - h0)); }
    }
    const isTee = i === 0;
    const isLast = i === n - 1;
    const onGreen =
      endKind === 'ball-on-green' ||
      (endKind === 'green-centre' && (hs.putts ?? 0) > 0) ||
      (endKind === 'shot' && green && (courseHole?.shape?.polygon
        ? pointInPolygon(end, courseHole.shape.polygon.map(([lat, lon]) => ({ lat, lon })))
        : distance(end, green) <= radius));

    // Which point was this shot aimed at?
    let target = s.target ?? null;
    let targetKind = target ? 'tapped' : null;
    if (!target && green && !(isTee && par >= 4)) {
      const nearGreen = end && distance(end, green) <= APPROACH_RANGE;
      if (isLast || nearGreen || (isTee && par === 3)) { target = green; targetKind = 'green'; }
    }

    // Miss only when the finish point is real (not the green-centre fallback).
    let m = null;
    let result = '';
    if (target && end && endKind !== 'green-centre') {
      m = miss(start, target, end);
      if (targetKind === 'green' && onGreen) result = 'Green';
      else result = missLabel(m);
    } else if (targetKind === 'green' && onGreen) {
      result = 'Green';
    }
    if (isTee && par >= 4 && hs.fairway) {
      result = { hit: 'Fairway', left: 'Left of fairway', right: 'Right of fairway', short: 'Short of fairway' }[hs.fairway];
    }
    // Lies from the hole map (null when the hole has no map). A lie the
    // player set on the shot wins for where it was played from.
    const startLie = s.lie ?? (isTee ? 'tee' : lieAt(start, courseHole));
    const endLie = endKind === 'ball-on-green' ? 'green' : endKind === 'shot' ? lieAt(end, courseHole) : null;
    // Where an approach finished: the next shot or the ball marked on the
    // green; for a green hit with neither, where the first putt was played
    // from (the putt tray). None when only the green-centre fallback is known.
    let spot = null;
    if (targetKind === 'green') {
      let at = endKind === 'shot' || endKind === 'ball-on-green' ? end : null;
      if (!at && onGreen && isLast) {
        const p = hs.puttLine?.putts?.[0];
        if (p?.lat != null && p?.lon != null) at = { lat: p.lat, lon: p.lon };
      }
      if (at) spot = approachSpot(courseHole, start, at);
    }
    return {
      ...s, index: i, start, end, endKind, dist, rise, flatDist, isTee, isLast, onGreen, startLie, endLie,
      target, targetKind, miss: m, result,
      approach: targetKind === 'green', spot,
    };
  });

  // Fairway: the user's tap wins; then where the drive finished on the hole
  // map; otherwise infer from a tapped tee target.
  let fairway = hs.fairway;
  let fairwayAuto = false;
  const drive = out[0];
  if (par >= 4 && !fairway && drive?.endKind === 'shot' && drive.endLie && drive.endLie !== 'green' && green) {
    if (drive.endLie === 'fairway') fairway = 'hit';
    else fairway = miss(drive.start, green, drive.end).right < 0 ? 'left' : 'right';
    fairwayAuto = true;
  }
  if (par >= 4 && !fairway && out[0]?.targetKind === 'tapped' && out[0].miss) {
    const r = out[0].miss.right;
    fairway = Math.abs(r) <= FAIRWAY_HALF_WIDTH ? 'hit' : r < 0 ? 'left' : 'right';
    fairwayAuto = true;
  }

  const putts = hs.putts;
  const strokesTaken = n + (putts ?? 0) + (hs.penalties ?? 0);
  const started = n > 0 || putts != null || hs.score != null;
  const complete = putts != null || hs.score != null;
  const score = hs.score ?? (started ? strokesTaken : null);

  let gir = null, scramble = null, sandSave = null, threePutt = null, upDownChance = false;
  // A score with no putts and no shots (a scorecard typed in afterwards)
  // can't say whether the green was hit, so those stats stay unknown.
  const girKnown = putts != null || n > 0;
  if (complete && score != null && girKnown) {
    gir = score - (putts ?? 0) <= par - 2;
    upDownChance = !gir;
    scramble = !gir ? score <= par : null;
    // Approximation until lies are recorded per shot: a hole with a bunker
    // shot that finished with one putt or fewer counts as a sand save.
    sandSave = hs.bunker > 0 ? (putts ?? 0) <= 1 : null;
    threePutt = (putts ?? 0) >= 3;
  }

  // Approach proximity: the hole's first putt length (from the putt tray, or
  // a length entered before 0.11.1), whenever the hole was putted (whatever came before it).
  const proximity = hs.firstPutt && (putts ?? 0) > 0 ? hs.firstPutt : null;
  // How close the first putt finished (from the putt tray): 0 when holed.
  // Trays edited before these figures were saved (leave 0.11.1, short/long
  // 0.12.3) have them worked out from the saved tray instead.
  const line = hs.puttLine?.edited && hs.puttLine.pin && (hs.puttLine.putts?.length ?? 0) === putts ? { pin: hs.puttLine.pin, putts: hs.puttLine.putts } : null;
  const leaveV = hs.firstPuttLeave ?? (line ? firstPuttLeave(line) : null);
  const longV = hs.firstPuttLong ?? (line ? firstPuttLong(line) : null);
  const puttLeave = (putts ?? 0) > 0 && leaveV != null ? leaveV : null;
  // ...and whether short (negative, metres) or past the hole: missed first putts only.
  const puttLong = (putts ?? 0) >= 2 && longV != null ? longV : null;

  return {
    hole: courseHole?.n, par, green, radius, shots: out, putts, score, started, complete,
    toPar: score != null ? score - par : null,
    fairway, fairwayAuto, gir, scramble, upDownChance, sandSave, threePutt,
    chips: hs.chips ?? 0, bunker: hs.bunker ?? 0, penalties: hs.penalties ?? 0,
    proximity, puttLeave, puttLong, greenPos: hs.greenPos,
  };
}

const pct = (a, b) => (b ? Math.round((100 * a) / b) : null);

// Totals for one round. `course` has holes[], `round.holes` maps n -> holeStat.
export function deriveRound(course, round, shots) {
  const height = heightFn(course);
  const byHole = new Map();
  for (const s of shots) {
    if (!byHole.has(s.hole)) byHole.set(s.hole, []);
    byHole.get(s.hole).push(s);
  }
  const holes = playOrder(course, round).map((n) => holeFor(course, n))
    .map((h) => deriveHole(h, round.holes?.[h.n], byHole.get(h.n) ?? [], { height }));
  const played = holes.filter((h) => h.complete);
  const sum = (arr, f) => arr.reduce((a, h) => a + (f(h) ?? 0), 0);

  const fwHoles = played.filter((h) => h.par >= 4 && h.fairway);
  const scrambleChances = played.filter((h) => h.scramble !== null);
  const sandChances = played.filter((h) => h.sandSave !== null);
  const byPar = {};
  for (const p of [3, 4, 5]) {
    const hp = played.filter((h) => h.par === p);
    byPar[p] = hp.length ? sum(hp, (h) => h.score) / hp.length : null;
  }
  const missCounts = {};
  let approachHits = 0;
  // Each approach's finish, for the drawn green: { right, long, off, edge, onGreen, hole }.
  const approachSpots = [];
  for (const h of played) for (const s of h.shots) {
    if (s.approach && s.onGreen) {
      approachHits += 1;
      if (s.spot) approachSpots.push({ ...s.spot, onGreen: true, hole: h.hole });
    }
    if (!s.approach || s.onGreen || !s.miss) continue;
    const b = missBucket(s.miss);
    if (b) {
      missCounts[b] = (missCounts[b] ?? 0) + 1;
      if (s.spot) approachSpots.push({ ...s.spot, onGreen: false, bucket: b, hole: h.hole });
    }
  }
  const drives = played.flatMap((h) => h.shots.filter((s) => s.isTee && h.par >= 4 && s.dist && !s.penalty && !s.mishit && !s.noDist));
  const driverOnly = drives.filter((s) => s.club === 'Dr');
  const driveSet = driverOnly.length ? driverOnly : drives;
  const prox = played.map((h) => h.proximity).filter((v) => v != null);
  const leaves = missedFirstPutts(played);

  return {
    holes,
    holesPlayed: played.length,
    score: sum(played, (h) => h.score),
    par: sum(played, (h) => h.par),
    toPar: sum(played, (h) => h.toPar),
    putts: sum(played, (h) => h.putts),
    puttHoles: played.filter((h) => h.putts != null).length,
    puttsPerGir: (() => {
      const g = played.filter((h) => h.gir);
      return g.length ? sum(g, (h) => h.putts) / g.length : null;
    })(),
    fairwaysHit: fwHoles.filter((h) => h.fairway === 'hit').length,
    fairwayChances: fwHoles.length,
    fairwayPct: pct(fwHoles.filter((h) => h.fairway === 'hit').length, fwHoles.length),
    fairwayMisses: {
      left: fwHoles.filter((h) => h.fairway === 'left').length,
      right: fwHoles.filter((h) => h.fairway === 'right').length,
      short: fwHoles.filter((h) => h.fairway === 'short').length,
    },
    gir: played.filter((h) => h.gir).length,
    girChances: played.filter((h) => h.gir != null).length,
    girPct: pct(played.filter((h) => h.gir).length, played.filter((h) => h.gir != null).length),
    scrambles: scrambleChances.filter((h) => h.scramble).length,
    scrambleChances: scrambleChances.length,
    sandSaves: sandChances.filter((h) => h.sandSave).length,
    sandChances: sandChances.length,
    threePutts: played.filter((h) => h.threePutt).length,
    penalties: sum(played, (h) => h.penalties),
    chips: sum(played, (h) => h.chips),
    bunker: sum(played, (h) => h.bunker),
    avgByPar: byPar,
    drivingDistance: driveSet.length ? driveSet.reduce((a, s) => a + s.dist, 0) / driveSet.length : null,
    drivingUsesDriverOnly: driverOnly.length > 0,
    proximity: prox.length ? prox.reduce((a, b) => a + b, 0) / prox.length : null,
    puttLeave: leaves.length ? leaves.reduce((a, h) => a + h.puttLeave, 0) / leaves.length : null,
    puttLeaveHoles: leaves.length,
    ...shortLong(played),
    missCounts,
    approachHits,
    approachSpots,
    commonMiss: Object.entries(missCounts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
  };
}

// ---------- putting ----------
// Holes where the first putt missed and we know how close it finished (from
// the putt tray): two or more putts and a leave recorded.
export const missedFirstPutts = (holes) => holes.filter((h) => (h.putts ?? 0) >= 2 && h.puttLeave != null);

// Missed first putts short of the hole or past it (from the putt tray):
// how many of each, the share short and long, and how far on average.
export function shortLong(holes) {
  const m = holes.filter((h) => (h.putts ?? 0) >= 2 && h.puttLong != null);
  const sh = m.filter((h) => h.puttLong < 0), lg = m.filter((h) => h.puttLong >= 0);
  const avg = (a) => (a.length ? a.reduce((x, h) => x + Math.abs(h.puttLong), 0) / a.length : null);
  return { puttMisses: m.length, puttShort: sh.length, puttLongN: lg.length, puttShortPct: pct(sh.length, m.length), puttLongPct: pct(lg.length, m.length),
    puttShortBy: avg(sh), puttLongBy: avg(lg) };
}

// First putt length bands, in metres.
export const PUTT_BANDS = [[0, 2, 'Under 2 m'], [2, 4, '2–4 m'], [4, 7, '4–7 m'], [7, 12, '7–12 m'], [12, Infinity, '12 m+']];

// Putting by first putt length, over derived holes: for each band, holes,
// putts per hole, one-putt and 3-putt rates, and how close the first putt
// finished when it missed (leave). Only holes with a first putt length
// (proximity). Also the totals over every such hole.
export function puttingByDistance(holes) {
  const putted = holes.filter((h) => h.complete && (h.putts ?? 0) > 0 && h.proximity != null);
  const row = (hs, label, lo = null, hi = null) => {
    const missed = missedFirstPutts(hs);
    return {
      label, lo, hi, holes: hs.length,
      puttsPerHole: hs.length ? hs.reduce((a, h) => a + h.putts, 0) / hs.length : null,
      onePuttPct: pct(hs.filter((h) => h.putts === 1).length, hs.length),
      threePuttPct: pct(hs.filter((h) => h.putts >= 3).length, hs.length),
      leave: missed.length ? missed.reduce((a, h) => a + h.puttLeave, 0) / missed.length : null,
      leaveHoles: missed.length,
      shortPct: shortLong(hs).puttShortPct,
    };
  };
  const bands = PUTT_BANDS.map(([lo, hi, label]) => row(putted.filter((h) => h.proximity >= lo && h.proximity < hi), label, lo, hi));
  // Leave over every hole that has one, including those without a first putt length.
  const allMissed = missedFirstPutts(holes.filter((h) => h.complete));
  return {
    bands, total: row(putted, 'All'),
    leave: allMissed.length ? allMissed.reduce((a, h) => a + h.puttLeave, 0) / allMissed.length : null,
    leaveHoles: allMissed.length,
    // Share of missed first putts left inside 1 m (a tap-in) and outside 2 m.
    leaveInside1: pct(allMissed.filter((h) => h.puttLeave < 1).length, allMissed.length),
    leaveOutside2: pct(allMissed.filter((h) => h.puttLeave > 2).length, allMissed.length),
    ...shortLong(holes.filter((h) => h.complete)),
  };
}

// ---------- more stats for the Stats page ----------
// Approach shot distance bands (metres from the green when hit). Inside 40 m
// counts as short game.
export const APPROACH_BANDS = [[40, 80, '40–80 m'], [80, 120, '80–120 m'], [120, 160, '120–160 m'], [160, Infinity, '160 m+']];
export const SHORT_GAME_RANGE = 40;

// Pooled stats over rounds. `rounds` is an array of each round's derived holes
// (deriveRound(...).holes, in play order), kept apart so bounce-backs don't
// run from one round into the next. Counts come with what they're out of, so
// the page can show rates and the trend sheets can work one round at a time.
export function extraStats(rounds) {
  const played = rounds.flatMap((hs) => hs.filter((h) => h.complete));
  const out = {
    holes: played.length,
    mix: { eagle: 0, birdie: 0, par: 0, bogey: 0, double: 0 },
    bounce: { made: 0, of: 0 },
    onePutts: 0, puttHoles: 0,
    girPutts: 0, girHoles: 0,
    girByPar: { 3: { hit: 0, of: 0 }, 4: { hit: 0, of: 0 }, 5: { hit: 0, of: 0 } },
    girFromFairway: { hit: 0, of: 0 }, girFromMiss: { hit: 0, of: 0 },
    longestDrive: null,
    chipsMissed: 0, missedGreens: 0,
    chipOnePutt: { made: 0, of: 0 },
    approach: APPROACH_BANDS.map(([lo, hi, label]) => ({ lo, hi, label, shots: 0, green: 0, prox: [] })),
  };
  for (const hs of rounds) {
    hs.forEach((h, i) => {
      if (!h.complete) return;
      const tp = h.toPar;
      if (tp != null) out.mix[tp <= -2 ? 'eagle' : tp === -1 ? 'birdie' : tp === 0 ? 'par' : tp === 1 ? 'bogey' : 'double'] += 1;
      // Bounce back: a bogey or worse, then par or better on the next hole.
      const next = hs[i + 1];
      if (tp != null && tp >= 1 && next?.complete && next.toPar != null) {
        out.bounce.of += 1;
        if (next.toPar <= 0) out.bounce.made += 1;
      }
    });
  }
  for (const h of played) {
    if (h.putts != null) { out.puttHoles += 1; if (h.putts === 1) out.onePutts += 1; }
    if (h.gir) { out.girHoles += 1; out.girPutts += h.putts ?? 0; }
    if (h.gir != null && out.girByPar[h.par]) {
      out.girByPar[h.par].of += 1;
      if (h.gir) out.girByPar[h.par].hit += 1;
    }
    if (h.par >= 4 && h.fairway && h.gir != null) {
      const g = h.fairway === 'hit' ? out.girFromFairway : out.girFromMiss;
      g.of += 1;
      if (h.gir) g.hit += 1;
    }
    if (h.gir === false) { out.missedGreens += 1; out.chipsMissed += h.chips ?? 0; }
    // Chipped (or pitched) on and holed in one putt or fewer.
    if ((h.chips ?? 0) > 0 && h.putts != null) {
      out.chipOnePutt.of += 1;
      if (h.putts <= 1) out.chipOnePutt.made += 1;
    }
    for (const s of h.shots) {
      if (s.isTee && h.par >= 4 && s.dist && s.endKind === 'shot' && !s.penalty && !s.mishit && !s.noDist) {
        out.longestDrive = Math.max(out.longestDrive ?? 0, s.dist);
      }
      // Approaches: aimed at the green from 40 m or more out.
      if (s.targetKind !== 'green' || !h.green) continue;
      const from = distance(s.start, h.green);
      const band = out.approach.find((b) => from >= b.lo && from < b.hi);
      if (!band) continue;
      band.shots += 1;
      if (s.onGreen) {
        band.green += 1;
        if (s.isLast && h.proximity != null) band.prox.push(h.proximity);
      }
    }
  }
  return out;
}

export const rate = (c) => (c.of ? (100 * (c.hit ?? c.made)) / c.of : null);

// Club distances across many derived holes: median and IQR, mishits and left-out shots excluded.
// Shots with a club and a real measured distance (putts and green-centre guesses aren't).
export const hasClubDistance = (s) => !!(s.club && s.dist && s.club !== 'Putter' && s.endKind !== 'green-centre');
// …and that count towards club distances: not a mishit, a penalty, or left out by hand.
export const countsForDistance = (s) => hasClubDistance(s) && !s.mishit && !s.penalty && !s.noDist;
// The distance a shot counts for in club distances: on the flat when the
// course has heights (an uphill 150 m counts as 160), else as measured.
export const clubDist = (s) => s.flatDist ?? s.dist;

export function clubDistances(derivedHoles) {
  const by = {};
  for (const h of derivedHoles) for (const s of h.shots) {
    if (!countsForDistance(s)) continue;
    (by[s.club] ??= []).push(clubDist(s));
  }
  return Object.entries(by).map(([club, d]) => ({
    club, count: d.length, mean: d.reduce((a, b) => a + b, 0) / d.length, median: median(d),
    q1: quantile(d, 0.25), q3: quantile(d, 0.75), min: Math.min(...d), max: Math.max(...d),
  }));
}

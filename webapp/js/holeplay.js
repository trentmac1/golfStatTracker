// Which hole the round is on (app 0.32.0). Each shot is put on a hole from
// the whole round so far, not from where it was hit alone: where every shot
// was hit, the putts and time on each green, where the tracker walked, the
// time between shots, and the holes chosen by hand. A shot the rules can't
// place shows on both holes (maybeHole), and the hole screen moves on by
// itself once play is on the next hole. Design and every weight:
// docs/plan/hole-tracking.md. Pure functions, no DOM or storage, so they can
// be tested in Node.
//
// How: the round is a line of holes in play order. Every way of playing it
// in order (stay on a hole or move on; skipping one costs a lot) is scored
// against the timeline of evidence, as log-odds, and the best is kept
// (dynamic programming). The state is the hole, whether it has a shot yet
// and whether it's been putted on. A forward and a backward pass give, for
// each shot, the best score with it on each hole: how sure its hole is.
import { distance, toLocal } from './geo.js';
import { pointInPolygon } from './greens.js';
import { holeLine } from './holemap.js';
import { holeFor, greenRadius, baseHoleN, playOrder } from './stats.js';
import { isStroke, isTapIn, isChip } from './shortgame.js';

// How sure is sure. A shot whose best hole leads the hole either side by
// less than EITHER shows on both; one already on both stays so until its
// hole leads by EITHER_KEEP (so it doesn't flicker). The hole screen moves
// on when play is on a later hole by ADVANCE or more.
export const EITHER = 2, EITHER_KEEP = 2.5, ADVANCE = 2.5;

// Weights (log-odds), as the table in docs/plan/hole-tracking.md.
export const W = {
  tee: 2.5, missedTee: -2.5,            // a hole's first shot: from its tee, or the tracker missed the tee shot
  play: 1.5, stall: -1.5,               // a later shot: on the hole; no closer to the green than the last
  afterPutt: -4, afterDwell: -2,        // a full shot after putting (or time on the green) on the same hole
  putt: 2, putts: 3, dwell: 2.5, dwellPoint: 1.5, pin: 3, chip: 1,
  teeWait: 1, lateWait: -1.5,           // waiting on this hole's tee; still on the last hole after putting it
  nowGreen: 0.5, nowPlay: 0.3,          // where the phone is now
  unfinishedSeen: -2.5, unfinished: -0.7, empty: -3,
  emptyDone: -1.5,                      // a hole with its score or putts entered, but no shot on it
  slow: -1.5, tooFast: -3,              // the next tee shot sooner than you could walk (or drive) there
  skip: -3,
  screenNear: -2, screenFar: -4, screenBias: 0.2,
  fixed: -12, doneLater: -2, finish: -3,
};
// Distances (m) and times (s).
export const M = {
  teeIn: 8, teeMid: 25, teeFar: 80, teePointR: 8, teeRun: 70, teeRunR: 6,
  greenNear: 35, lineNear: 25, lineMid: 60, lineFar: 150, stall: 8,
  greenZone: 4, pointZone: 2, teeZone: 8, puttBand: 3, chipBand: 40, pinNear: 8,
  dwellGreen: 24, dwellTee: 20, dwellGap: 20, puttGap: 240,
  screenStay: 45, screenPeek: 180, walk: 1.6, cart: 4, puttTime: 60, cover: 120, putted: 900,
  hdop: 4, phoneAcc: 20, phoneStep: 3, nowTee: 10,
};

// ---------- geometry ----------
const pts = (r) => r.map(([lat, lon]) => ({ lat, lon }));
const centroid = (poly) => ({ lat: poly.reduce((s, p) => s + p.lat, 0) / poly.length, lon: poly.reduce((s, p) => s + p.lon, 0) / poly.length });

// Metres from p to a line of points (closed: back to its start).
function lineDist(p, line, closed = false) {
  if (line.length === 1) return distance(p, line[0]);
  let best = Infinity;
  const n = line.length;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = toLocal(p, line[i]), b = toLocal(p, line[(i + 1) % n]);
    const ex = b.x - a.x, ey = b.y - a.y, L2 = ex * ex + ey * ey;
    const t = L2 ? Math.max(0, Math.min(1, -(a.x * ex + a.y * ey) / L2)) : 0;
    best = Math.min(best, Math.hypot(a.x + t * ex, a.y + t * ey));
  }
  return best;
}
// Metres from p to a polygon, 0 inside.
export const polyDist = (p, poly) => (pointInPolygon(p, poly) ? 0 : lineDist(p, poly, true));

// The first `m` metres of a line.
function lineStart(line, m) {
  const out = [line[0]];
  let run = 0;
  for (let i = 1; i < line.length; i++) {
    const d = distance(line[i - 1], line[i]);
    if (run + d >= m) {
      const k = (m - run) / (d || 1);
      out.push({ lat: line[i - 1].lat + (line[i].lat - line[i - 1].lat) * k, lon: line[i - 1].lon + (line[i].lon - line[i - 1].lon) * k });
      return out;
    }
    run += d;
    out.push(line[i]);
  }
  return out;
}

// What the rules measure a course hole by: its tee boxes (or its tee point,
// and with no box mapped the start of its line of play, where forward tees
// are), its green (outline, else point and radius) and its line of play.
function shapeOf(course, base) {
  const h = holeFor(course, base);
  const tees = (h?.features?.tees ?? []).filter((r) => r?.length > 2).map(pts);
  const poly = h?.shape?.polygon?.length > 2 ? pts(h.shape.polygon) : null;
  const line = holeLine(h);
  const green = h?.green ? { lat: h.green.lat, lon: h.green.lon } : poly ? centroid(poly) : null;
  const tee = h?.tee ?? (h?.features?.line?.length ? line[0] : null);
  return {
    base, tees, tee, poly, green, line, radius: h ? greenRadius(h) : 12,
    teeRun: !tees.length && line && tee ? lineStart(line, M.teeRun) : null,
    near: tee ?? (tees[0] ? centroid(tees[0]) : null),
    known: !!(green || tee || tees.length),
  };
}

// Each hole of the round's order (a hole played twice shares its shape).
export function holeShapes(course, order) {
  const byBase = new Map();
  return order.map((n) => {
    const base = baseHoleN(n);
    if (!byBase.has(base)) byBase.set(base, shapeOf(course, base));
    return { n, ...byBase.get(base) };
  });
}
const courseShapes = (course) => (course?.holes ?? []).map((h) => shapeOf(course, h.n));

// Metres to a hole's tee (0 on a box), or null when it has none.
export function teeDist(p, S) {
  let d = Infinity;
  for (const r of S.tees) d = Math.min(d, polyDist(p, r));
  if (S.tee) d = Math.min(d, Math.max(0, distance(p, S.tee) - M.teePointR));
  if (S.teeRun) d = Math.min(d, Math.max(0, lineDist(p, S.teeRun) - M.teeRunR));
  return d === Infinity ? null : d;
}
// Metres to a hole's green (0 on it), or null when it has none.
export function greenDist(p, S) {
  if (S.poly) return polyDist(p, S.poly);
  if (S.green) return Math.max(0, distance(p, S.green) - S.radius);
  return null;
}
// Within m metres of q (a cheap check first).
const near = (p, q, m) => !!q && Math.abs(p.lat - q.lat) * 111e3 < m && distance(p, q) < m;

// ---------- scores ----------
// A hole's first shot from d metres off its tee.
export function teeScore(d) {
  if (d == null) return 0;
  if (d <= M.teeIn) return W.tee;
  const mid = -0.56;
  if (d <= M.teeMid) return W.tee + ((d - M.teeIn) * (mid - W.tee)) / (M.teeMid - M.teeIn);
  if (d <= M.teeFar) return mid + ((d - M.teeMid) * (-3 - mid)) / (M.teeFar - M.teeMid);
  return Math.max(-6, -3 - (d - M.teeFar) / 60);
}
// A later shot from p: around the green, or near the line of play.
export function playScore(p, S) {
  const gd = greenDist(p, S);
  if (gd != null && gd <= M.greenNear) return W.play;
  const cd = S.line ? lineDist(p, S.line) : null;
  if (cd == null) return 0;
  if (cd <= M.lineNear) return W.play;
  if (cd <= M.lineMid) return W.play + ((cd - M.lineNear) * (-1 - W.play)) / (M.lineMid - M.lineNear);
  if (cd <= M.lineFar) return -1 + ((cd - M.lineMid) * -3) / (M.lineFar - M.lineMid);
  return Math.max(-6, -4 - (cd - M.lineFar) / 50);
}

// ---------- evidence ----------
// Which green or tee p is on: { green: base } within a few metres of a green,
// else { tee: base } on (or by) a tee, else null.
function zoneAt(p, shapes) {
  for (const S of shapes) {
    if (!near(p, S.green, 90)) continue;
    const d = greenDist(p, S);
    if (d != null && d <= (S.poly ? M.greenZone : M.pointZone)) return { green: S.base, point: !S.poly };
  }
  for (const S of shapes) {
    if (!near(p, S.near, 160)) continue;
    const d = teeDist(p, S);
    if (d != null && d <= M.teeZone) return { tee: S.base };
  }
  return null;
}
const zoneKey = (z) => (z.green != null ? `g${z.green}` : `t${z.tee}`);

// Where the player stood long enough to count, from fixes ({ t: ms, p })
// in time order: 24 s or more on a green (putting), 20 s or more on a tee
// (about to tee off). A fix off the zone (GPS) doesn't end a visit; a gap
// of more than 20 s does.
export function trailVisits(fixes, shapes, src = 'track') {
  const out = [];
  let run = null;
  const close = () => {
    if (run) {
      const green = run.z.green != null;
      if ((run.end - run.t) / 1000 >= (green ? M.dwellGreen : M.dwellTee)) {
        out.push(green ? { kind: 'dwell', t: run.t, end: run.end, base: run.z.green, point: run.z.point, src }
          : { kind: 'tee', t: run.t, end: run.end, base: run.z.tee, src });
      }
    }
    run = null;
  };
  let last = null;
  for (const f of fixes) {
    if (run && f.t - (last ?? f.t) > M.dwellGap * 1000) close();
    last = f.t;
    const z = zoneAt(f.p, shapes);
    if (!z) { if (run && f.t - run.end > M.dwellGap * 1000) close(); continue; }
    if (run && zoneKey(z) !== run.key) close();
    if (!run) run = { z, key: zoneKey(z), t: f.t, end: f.t };
    else run.end = f.t;
  }
  close();
  return out;
}

// The green a point is on or near: the nearest within `m` metres (with no
// outline, the circle round its point counts as on it).
function greenNear(p, shapes, m) {
  let best = null;
  for (const S of shapes) {
    if (!near(p, S.green, m + 60)) continue;
    const d = greenDist(p, S);
    if (d != null && d <= m && (!best || d < best.d)) best = { S, d };
  }
  return best;
}

// Putting and chipping from the tracker's stroke candidates (decoded
// records, time in s) that pass the beta's rules: on (or within 3 m of) a
// green, one putting visit per green while they keep coming; within 40 m,
// a chip (that hole is being played).
export function strokeVisits(strokes, shapes) {
  const on = [], chips = [];
  for (const c of strokes ?? []) {
    if (!c.pos || !c.time) continue;
    const putt = isStroke(c) || isTapIn(c), chip = isChip(c);
    if (!putt && !chip) continue;
    const g = greenNear(c.pos, shapes, M.chipBand);
    if (!g) continue;
    const band = g.S.poly ? M.puttBand : 0;
    if (putt && g.d <= band) on.push({ t: c.time * 1000, base: g.S.base });
    else if (chip) chips.push({ kind: 'chip', t: c.time * 1000, base: g.S.base });
  }
  on.sort((a, b) => a.t - b.t);
  const putts = [];
  for (const x of on) {
    const last = putts.at(-1);
    if (last && last.base === x.base && x.t - last.end <= M.puttGap * 1000) { last.end = x.t; last.n++; }
    else putts.push({ kind: 'putt', t: x.t, end: x.t, base: x.base, n: 1 });
  }
  return [...putts, ...chips];
}

// A double press of the button on (or within 8 m of) a green: holed out.
export function pinVisits(presses, shapes) {
  const out = [];
  for (const p of presses ?? []) {
    if (!p.double || !p.pos || !p.time) continue;
    const g = greenNear(p.pos, shapes, M.pinNear);
    if (g) out.push({ kind: 'pin', t: p.time * 1000, base: g.S.base });
  }
  return out;
}

// What the tracker's records say, by course hole (the same for any order of
// play, so the round session works it out once a sync): putting, chips,
// pins, time on greens and tees, and when its track ran (whether it would
// have seen you on a green). strokes, presses, track: decoded records of
// the round.
export function trackerEvidence(course, { strokes = [], presses = [], track = [] } = {}) {
  const shapes = courseShapes(course);
  const fixes = track.filter((r) => r.pos && r.time && (r.hdop == null || r.hdop <= M.hdop))
    .map((r) => ({ t: r.time * 1000, p: r.pos })).sort((a, b) => a.t - b.t);
  const played = strokeVisits(strokes, shapes), pins = pinVisits(presses, shapes);
  // Nobody chips at a green they've putted: those are practice swings, often
  // on the next tee, and said the hole before was still being played (28 Dec,
  // holes 4 and 12).
  const done = [...played.filter((e) => e.kind === 'putt'), ...pins];
  const late = (e) => e.kind === 'chip' && done.some((d) => d.base === e.base && e.t > d.t && e.t - (d.end ?? d.t) <= M.putted * 1000);
  return {
    events: [...played.filter((e) => !late(e)), ...pins, ...trailVisits(fixes, shapes, 'track')],
    trackTimes: fixes.map((f) => f.t),
  };
}

// The phone's own fixes ({ time ms, lat, lon, accuracy }): good ones, one
// every few seconds.
export function phoneFixes(phone) {
  const out = [];
  for (const f of [...(phone ?? [])].sort((a, b) => a.time - b.time)) {
    if (f.lat == null || (f.accuracy ?? 0) > M.phoneAcc) continue;
    if (out.length && f.time - out.at(-1).t < M.phoneStep * 1000) continue;
    out.push({ t: f.time, p: { lat: f.lat, lon: f.lon } });
  }
  return out;
}

// A shot's hole is the player's (the rules leave it) once they've chosen it
// (holeByHand), moved the shot on the map, accepted it as a shot or put the
// hole's shots in order, and for a shot marked by hand: Mark ball puts it on
// the hole on screen (0.34.0). Only marks from 0.32.0-0.33.0 can have
// holeAuto, when the rules placed them, and stay theirs to move.
export const holeFixed = (s) => !!(s.holeByHand || s.edited || s.accepted || s.order != null || (s.source !== 'tracker' && !s.holeAuto));

// The player has put the hole's putts or score in (not the beta's own count).
export const entered = (hs) => !!hs && (hs.score != null || (hs.putts != null && !hs.puttsAuto));

// The longest run of fixed shots in hole order (by time); the rest (a shot
// marked on an earlier hole after moving on) say nothing about when.
function inOrder(fixed) {
  const tails = [], prev = new Array(fixed.length).fill(-1);
  fixed.forEach((f, i) => {
    let lo = 0, hi = tails.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (fixed[tails[mid]].k <= f.k) lo = mid + 1; else hi = mid; }
    if (lo > 0) prev[i] = tails[lo - 1];
    tails[lo] = i;
  });
  const keep = new Set();
  for (let i = tails.length ? tails[tails.length - 1] : -1; i >= 0; i = prev[i]) keep.add(fixed[i].id);
  return keep;
}

// ---------- the rules ----------
// Everything recorded in a round, and the rules' answer.
//   shots     full shots ({ id, time ms, lat, lon, hole, source, ... }); the
//             beta's chips are left out unless their hole is fixed (their
//             strokes count anyway, as chipping)
//   evidence  trackerEvidence() of the round's records (or strokes, presses
//             and track, to work it out here)
//   phone     the phone's fixes while the hole screen was open
//             ({ time, lat, lon, accuracy })
//   now       the phone's position now ({ time, lat, lon }): where play is at
//             this moment, for moving on by itself
// Returns { order, shot(id), holeAt(ms), current, beyond(n) }:
//   shot(id)   { hole, maybeHole, other, lead } for a shot the rules place
//              (null for one whose hole is fixed)
//   holeAt(ms) the hole being played then
//   current    { hole, lead }: where play is at the end (now, with `now`)
//   beyond(n)  { hole, lead }: the likeliest hole after n and how far it
//              leads n and every hole before, or null
export function planPlay({ course, round, shots = [], evidence = null, strokes, presses, track, phone = [], now = null }) {
  const order = playOrder(course, round);
  const K = order.length;
  const shapes = holeShapes(course, order);
  const all = courseShapes(course);
  const kOf = (n) => { const i = order.indexOf(n); return i < 0 ? null : i; };
  const ev = evidence ?? trackerEvidence(course, { strokes, presses, track });

  // The hole on screen when each shot was hit, while the player chose it
  // (an entry the app made itself says nothing of theirs).
  const log = [...(round.holeLog ?? [])].sort((a, b) => a.at - b.at);
  const screenAt = (t) => { let k = null; for (const e of log) { if (e.at > t) break; k = e.by === 'auto' ? null : kOf(e.hole); } return k; };

  const events = [];
  // Full shots. A fixed shot out of order (marked on an earlier hole later)
  // is left out.
  const fixedList = shots.filter((s) => s.time != null && holeFixed(s) && kOf(s.hole) != null)
    .map((s) => ({ id: s.id, t: s.time, k: kOf(s.hole) })).sort((a, b) => a.t - b.t);
  const fixedKeep = inOrder(fixedList);
  for (const s of shots) {
    if (s.time == null) continue;
    const fixed = holeFixed(s);
    if (fixed && !fixedKeep.has(s.id)) continue;
    const p = s.lat != null && s.lon != null ? { lat: s.lat, lon: s.lon } : null;
    events.push({ kind: 'shot', t: s.time, id: s.id, p, fixed: fixed ? kOf(s.hole) : null,
      tee: shapes.map((S) => (p ? teeScore(teeDist(p, S)) : 0)),
      play: shapes.map((S) => (p ? playScore(p, S) : 0)),
      rem: shapes.map((S) => (p && S.green ? distance(p, S.green) : null)),
      screen: screenAt(s.time) });
  }
  const shotTimes = events.map((e) => e.t).sort((a, b) => a - b);
  // The tracker's putting, chips, pins and visits, and the phone's visits
  // where the tracker didn't see one already. Time on a green counts from
  // the last shot played from there (a chip or bunker shot beside it).
  const visits = [...(ev.events ?? [])];
  for (const v of trailVisits(phoneFixes(phone), all, 'phone')) {
    if (!visits.some((e) => e.kind === v.kind && e.base === v.base && e.t <= v.end && e.end >= v.t)) visits.push(v);
  }
  for (const v of visits) {
    if (v.kind !== 'dwell') { events.push({ ...v }); continue; }
    const lastIn = shotTimes.filter((t) => t >= v.t && t <= v.end).at(-1);
    const t = lastIn != null ? lastIn + 1 : v.t;
    if ((v.end - t) / 1000 >= M.dwellGreen) events.push({ ...v, t });
  }
  // Holes chosen by hand: moving on and staying (not a look ahead), or
  // going back (and staying) straight after the app moved on by itself,
  // which says it moved too soon.
  for (let i = 1; i < log.length; i++) {
    const e = log[i], k = kOf(e.hole), prev = log[i - 1], was = kOf(prev.hole), next = log[i + 1];
    if (e.by === 'auto' || e.by === 'start' || k == null || was == null || k === was) continue;
    if (k < was && !(prev.by === 'auto' && e.at - prev.at < M.screenPeek * 1000)) continue;
    const until = next?.at ?? (now?.time ?? Date.now());
    if (until - e.at < M.screenStay * 1000) continue;
    if (k > was && next && next.by !== 'auto' && kOf(next.hole) != null && kOf(next.hole) < k && next.at - e.at < M.screenPeek * 1000) continue;
    events.push({ kind: 'screen', t: e.at, k });
  }
  // Putts or a score entered by hand: the hole was finished (and, from
  // 0.32.0, when).
  const complete = new Set();
  for (const [n, hs] of Object.entries(round.holes ?? {})) {
    const k = kOf(Number(n));
    if (k == null || !hs) continue;
    if (entered(hs)) complete.add(k);
    if (hs.doneAt) events.push({ kind: 'done', t: hs.doneAt, k });
  }
  // A finished round ended on its last hole, played (unless it was cut short).
  if (round.finishedAt) events.push({ kind: 'finish', t: Date.parse(round.finishedAt) });
  events.sort((a, b) => a.t - b.t || (a.kind === 'shot') - (b.kind === 'shot'));
  // Where the phone is now: the last word.
  if (now?.lat != null) {
    const p = { lat: now.lat, lon: now.lon };
    const nowT = Math.max(now.time ?? Date.now(), events.at(-1)?.t ?? 0);
    const z = zoneAt(p, all);
    // On a tee only after standing there a little (not walking past).
    const recent = phoneFixes(phone).filter((f) => nowT - f.t <= M.nowTee * 1500);
    const held = z?.tee != null && recent.length >= 2 && nowT - recent[0].t >= M.nowTee * 900
      && recent.every((f) => zoneAt(f.p, all)?.tee === z.tee);
    events.push({ kind: 'now', t: nowT, teeBase: held ? z.tee : null, greenBase: z?.green ?? null,
      play: shapes.map((S) => playScore(p, S)) });
  }
  const N = events.length;

  // For each event: the latest shot before it, the greens putted on since
  // that shot, and whether the tracker's track ran from that shot to here.
  const lastShot = new Array(N).fill(null), puttSince = new Array(N), covered = new Array(N).fill(false);
  {
    let ls = null, since = new Set();
    for (let i = 0; i < N; i++) {
      lastShot[i] = ls;
      puttSince[i] = since;
      const e = events[i];
      if (e.kind === 'shot') { ls = i; since = new Set(); }
      else if (e.kind === 'putt' || e.kind === 'dwell' || e.kind === 'pin') since = new Set([...since, e.base]);
    }
    const tt = ev.trackTimes ?? [];
    for (let i = 0; i < N && tt.length; i++) {
      if (lastShot[i] == null) continue;
      const t1 = events[lastShot[i]].t, t2 = events[i].t;
      if (t2 - t1 < 60000) continue;
      let lo = 0, hi = tt.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (tt[mid] < t1) lo = mid + 1; else hi = mid; }
      let prev = t1, ok = true;
      for (let j = lo; j < tt.length && tt[j] <= t2; j++) { if (tt[j] - prev > M.cover * 1000) { ok = false; break; } prev = tt[j]; }
      covered[i] = ok && t2 - prev <= M.cover * 1000;
    }
  }

  // A later shot no closer to the green than the one before.
  const progress = (i, k) => {
    const j = lastShot[i];
    if (j == null) return 0;
    const rp = events[j].rem[k], rq = events[i].rem[k];
    if (rp == null || rq == null || rq <= rp - M.stall) return 0;
    if (rq < rp + M.stall) return W.stall;
    return Math.max(-4, W.stall - (rq - rp - M.stall) / 40);
  };
  // A hole's first shot: could the player have finished the hole before
  // (walked to its green, putted, walked here) in the time since?
  const timing = (i, k) => {
    const j = lastShot[i], e = events[i];
    if (j == null || k === 0 || !e.p) return 0;
    const P = shapes[k - 1];
    if (puttSince[i].has(P.base) || !P.green) return 0;
    const before = events[j].rem[k - 1];
    if (before == null) return 0;
    const d = before + distance(P.green, e.p);
    const dt = (e.t - events[j].t) / 1000;
    if (dt < d / M.cart + 10) return W.tooFast;
    if (dt < d / M.walk + M.puttTime) return W.slow;
    return 0;
  };
  // State: hole k, f (a shot on it yet), g (0, 1 time on its green, 2 putted).
  const NS = K * 6, sid = (k, f, g) => k * 6 + f * 3 + g;
  const kS = (s) => (s / 6) | 0, fS = (s) => ((s % 6) / 3) | 0, gS = (s) => s % 3;
  const emit = (i, k, f, g) => {
    const e = events[i], S = shapes[k];
    switch (e.kind) {
      case 'shot': {
        let v = e.fixed != null && e.fixed !== k ? W.fixed : 0;
        v += f ? e.play[k] + progress(i, k) : Math.max(e.tee[k], W.missedTee + e.play[k]) + timing(i, k);
        if (g === 2) v += W.afterPutt; else if (g === 1) v += W.afterDwell;
        if (e.screen === k) v += W.screenBias;
        return v;
      }
      case 'putt': return S.base === e.base ? (e.n > 1 ? W.putts : W.putt) : 0;
      case 'dwell': return S.base === e.base ? (e.point ? W.dwellPoint : W.dwell) : 0;
      case 'pin': return S.base === e.base ? W.pin : 0;
      case 'chip': return S.base === e.base ? W.chip : 0;
      case 'tee': return S.base === e.base ? (f ? 0 : W.teeWait) : g && shapes[k + 1]?.base === e.base ? W.lateWait : 0;
      case 'screen': return e.k === k ? 0 : Math.abs(e.k - k) === 1 ? W.screenNear : W.screenFar;
      case 'done': return e.k > k ? W.doneLater : 0;
      case 'finish': return k !== K - 1 ? W.finish : f || g ? 0 : complete.has(k) ? W.emptyDone : W.empty;
      case 'now': {
        if (e.teeBase != null) return S.base === e.teeBase ? (f ? 0 : W.teeWait) : g && shapes[k + 1]?.base === e.teeBase ? W.lateWait : 0;
        if (e.greenBase != null) return S.base === e.greenBase ? W.nowGreen : 0;
        return f || g ? W.nowPlay * Math.max(-2, Math.min(1, e.play[k])) : 0;
      }
      default: return 0;
    }
  };
  // The state after the event.
  const after = (i, k, f, g) => {
    const e = events[i];
    if (e.kind === 'shot') return sid(k, 1, g);
    if (shapes[k].base === e.base && (e.kind === 'putt' || e.kind === 'pin')) return sid(k, f, 2);
    if (shapes[k].base === e.base && e.kind === 'dwell') return sid(k, f, Math.max(g, 1));
    if (e.kind === 'done' && e.k === k) return sid(k, f, 2);
    return sid(k, f, g);
  };
  // Leaving hole k just before event i.
  const leave = (i, k, f, g) => {
    if (!f && !g && complete.has(k)) return W.emptyDone;
    if (g || complete.has(k)) return 0;
    if (!f) return W.empty;
    return covered[i] && shapes[k].green ? W.unfinishedSeen : W.unfinished;
  };
  // Each way into event i from state s (after event i-1), with its cost:
  // stay, or move on one, two or three holes.
  const moves = (i, s, fn) => {
    const k = kS(s);
    fn(s, 0);
    const out = leave(i, k, fS(s), gS(s));
    for (let j = 1; j <= 3 && k + j < K; j++) fn(sid(k + j, 0, 0), out + (j - 1) * W.skip);
  };
  const step = (i, mid) => {
    const k = kS(mid), f = fS(mid), g = gS(mid);
    return [emit(i, k, f, g), after(i, k, f, g)];
  };

  const NEG = -Infinity;
  const start = new Float64Array(NS).fill(NEG);
  for (let j = 0; j < 3 && j < K; j++) start[sid(j, 0, 0)] = j * W.skip;
  // Forward: alpha[i][s], the best score of events 0..i ending in s.
  const alpha = [], back = [];
  let prev = start;
  for (let i = 0; i < N; i++) {
    const a = new Float64Array(NS).fill(NEG), bp = new Int32Array(NS).fill(-1);
    for (let s = 0; s < NS; s++) {
      if (prev[s] === NEG) continue;
      moves(i, s, (mid, cost) => {
        const [v, to] = step(i, mid);
        const x = prev[s] + cost + v;
        if (x > a[to]) { a[to] = x; bp[to] = s; }
      });
    }
    alpha.push(a); back.push(bp);
    prev = a;
  }
  // Backward: beta[i][s], the best score of events i+1.. from s after event i.
  const beta = new Array(N);
  if (N) {
    beta[N - 1] = new Float64Array(NS).fill(0);
    for (let i = N - 2; i >= 0; i--) {
      const b = new Float64Array(NS).fill(NEG), nb = beta[i + 1];
      for (let s = 0; s < NS; s++) {
        let best = NEG;
        moves(i + 1, s, (mid, cost) => {
          const [v, to] = step(i + 1, mid);
          if (nb[to] === NEG) return;
          const x = cost + v + nb[to];
          if (x > best) best = x;
        });
        b[s] = best;
      }
      beta[i] = b;
    }
  }
  // The best way through, event by event.
  const path = new Array(N);
  if (N) {
    let s = 0;
    for (let x = 1; x < NS; x++) if (alpha[N - 1][x] > alpha[N - 1][s]) s = x;
    for (let i = N - 1; i >= 0; i--) { path[i] = s; s = back[i][s]; }
  }

  // Each shot the rules place: its best hole, and the hole either side when
  // that's close (and both holes are mapped enough to judge).
  const byId = new Map();
  for (let i = 0; i < N; i++) {
    const e = events[i];
    if (e.kind !== 'shot' || e.fixed != null) continue;
    const mm = new Array(K).fill(NEG);
    for (let s = 0; s < NS; s++) { const x = alpha[i][s] + beta[i][s]; if (x > mm[kS(s)]) mm[kS(s)] = x; }
    let k = kS(path[i]);
    for (let x = 0; x < K; x++) if (mm[x] > mm[k]) k = x;
    const side = [k - 1, k + 1].filter((x) => x >= 0 && x < K && mm[x] > NEG).sort((a, b) => mm[b] - mm[a])[0];
    const judged = side != null && shapes[k].known && shapes[side].known;
    byId.set(e.id, { hole: order[k], other: judged ? order[side] : null, lead: judged ? mm[k] - mm[side] : Infinity });
  }
  // Where play is at the end.
  const end = new Array(K).fill(NEG);
  if (N) for (let s = 0; s < NS; s++) { if (alpha[N - 1][s] > end[kS(s)]) end[kS(s)] = alpha[N - 1][s]; }
  else end[0] = 0;
  let ck = N ? kS(path[N - 1]) : 0;
  for (let x = 0; x < K; x++) if (end[x] > end[ck]) ck = x;
  const others = end.filter((_, x) => x !== ck);
  return {
    order, events,
    current: { hole: order[ck], lead: others.length ? end[ck] - Math.max(...others) : Infinity },
    beyond(n) {
      const kn = kOf(n);
      if (kn == null || kn >= K - 1) return null;
      let bk = kn + 1;
      for (let x = kn + 2; x < K; x++) if (end[x] > end[bk]) bk = x;
      if (end[bk] === NEG) return null;
      return { hole: order[bk], lead: end[bk] - Math.max(...end.slice(0, kn + 1)) };
    },
    shot(id) {
      const r = byId.get(id);
      return r ? { hole: r.hole, other: r.other, lead: r.lead, maybeHole: r.lead < EITHER ? r.other : null } : null;
    },
    // The hole being played at time t (ms): the hole of the latest event then.
    holeAt(t) {
      if (!N) return order[0];
      let k = kS(path[0]);
      for (let i = 0; i < N && events[i].t <= t; i++) k = kS(path[i]);
      return order[k];
    },
  };
}

// Where a shot the rules place should go, from where it is now: its best
// hole once that's clear (EITHER, or EITHER_KEEP for one already on both);
// while it isn't, it stays on its hole if that's one of the two (unless the
// other is likelier by half a point or more), with the other as maybeHole.
// r: planPlay's shot(id). Returns { hole, maybeHole }.
export function settle(shot, r) {
  if (!r) return { hole: shot.hole, maybeHole: shot.maybeHole ?? null };
  const sure = r.other == null || r.lead >= (shot.maybeHole != null ? EITHER_KEEP : EITHER);
  if (sure) return { hole: r.hole, maybeHole: null };
  if (shot.hole === r.other && r.lead < 0.5) return { hole: r.other, maybeHole: r.hole };
  return { hole: r.hole, maybeHole: r.other };
}

// ---------- moving on by itself ----------
// Once the player chooses a hole by hand, the hole screen doesn't move on by
// itself again until something new has happened since: a shot, putts felt, a
// pin, a chip or time on a green or tee of a later hole, or this hole's putts
// entered. From 0.34.0, after the 26 Dec round at Wantima, where the screen
// went from hole 5 to 6 by itself five times in half a minute while Trent
// kept going back to 5:
// - never within HOLD_MS of the choice, whatever comes in;
// - time on the same tee or green as when they chose (within HOLD_MS before)
//   isn't new: a visit there starts again after a gap in fixes or a fix off
//   the tee;
// - nor is anything on the hole on screen itself (0.35.0): it only says that
//   hole is still being played;
// - the choice is the latest 'hand' entry of round.holeLog, so it holds after
//   the app reopens too (it was only in memory).
// play: planPlay's; n: the hole on screen. Returns true while it should stay.
export const HOLD_MS = 60000;
export const NEW_EVIDENCE = new Set(['shot', 'putt', 'dwell', 'pin', 'tee', 'done', 'chip']);
export function heldByHand(round, play, n, now = Date.now()) {
  let hand = null;
  for (const e of round?.holeLog ?? []) if (e.by === 'hand' && (!hand || e.at >= hand.at)) hand = e;
  if (!hand) return false;
  if (now - hand.at < HOLD_MS) return true;
  const { order, events } = play, at = order.indexOf(n);
  const ahead = new Set(order.slice(at + 1).map(baseHoleN));
  ahead.delete(baseHoleN(n));
  const visit = (e) => e.kind === 'tee' || e.kind === 'dwell';
  const was = events.filter((e) => visit(e) && e.t <= hand.at && (e.end ?? e.t) >= hand.at - HOLD_MS);
  const again = (e) => visit(e) && was.some((v) => v.kind === e.kind && v.base === e.base);
  const onward = (e) => {
    if (e.kind === 'done') return e.k >= at;
    if (e.kind === 'shot') return (e.fixed ?? order.indexOf(play.shot(e.id)?.hole)) > at;
    return ahead.has(e.base);
  };
  return !events.some((e) => e.t > hand.at && NEW_EVIDENCE.has(e.kind) && onward(e) && !again(e));
}

// Whether the hole screen, on hole n, moves on by itself now, and where to
// (0.35.0). On 28 Dec eight of its ten moves came just as Trent opened the
// phone to put the hole's putts in, and were undone within two seconds. So,
// with play on a later hole by ADVANCE or more and no hold (above):
// - only once the hole is finished with (finishedWith);
// - not within QUIET_MS of a touch, nor within LOOK_MS of the hole coming on
//   screen or the app being opened, so never under a finger or while the hole
//   is being tidied up. A hole whose putts went in before the app was opened
//   is the exception: it goes straight on;
// - looking back two or more holes, only once the app has been put away and
//   opened again;
// - from a hole that's been entered, to the first later hole with shots on it
//   that hasn't, up to the one being played (28 Dec: 13 was still on screen
//   after 14 was holed out). Otherwise to the hole being played.
// shots: the round's; touchedAt, openedAt: when the screen was last touched
// and the app last came to the front (ms). Returns { hole } to move to,
// { wait: ms } to look again then, or null to leave it.
export const QUIET_MS = 30000, LOOK_MS = 15000;
const savedOn = (shots, hole) => shots.some((s) => s.hole === hole && s.maybeHole == null);
// Its putts or score are in, or a shot is already saved on a later hole.
export function finishedWith(round, order, n, shots) {
  const at = order.indexOf(n);
  return at >= 0 && (entered(round.holes?.[n]) || order.some((h, k) => k > at && savedOn(shots, h)));
}
export function moveOnFrom({ round, play, n, shots = [], touchedAt = 0, openedAt = 0, now = Date.now() }) {
  const { order } = play, at = order.indexOf(n), b = play.beyond(n);
  if (at < 0 || !b || b.lead < ADVANCE || !finishedWith(round, order, n, shots) || heldByHand(round, play, n, now)) return null;
  const hs = round.holes?.[n], done = entered(hs), to = order.indexOf(b.hole);
  const log = round.holeLog ?? [], last = log.at(-1), prev = log.at(-2);
  const lookingBack = last?.by === 'hand' && last.hole === n && prev != null && order.indexOf(prev.hole) > at && to - at > 1;
  if (lookingBack && !(openedAt > Math.max(touchedAt, last.at))) return null;
  const shown = last?.hole === n ? last.at : 0;
  const ready = Math.max(touchedAt + QUIET_MS, shown + LOOK_MS, done && hs.doneAt < openedAt ? 0 : openedAt + LOOK_MS);
  if (now < ready) return { wait: ready - now };
  if (done) for (let k = at + 1; k < to; k++) if (savedOn(shots, order[k]) && !entered(round.holes?.[order[k]])) return { hole: order[k] };
  return { hole: b.hole };
}

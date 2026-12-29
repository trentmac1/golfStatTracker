// Chips and putts from the tracker (beta, app 0.9.0, firmware 0.7.0+).
//
// The tracker writes a candidate for every turn of the hips that could be a
// stroke (firmware/src/stroke.cpp). These rules pick the strokes and the
// course says what they were. First tuned on the 26 Nov practice recording
// (26 putts, 12 chips, indoors; analysis/shortgame/strokes.py), then on
// rounds. App 0.35.0 (28 Dec 2026) retuned them on the 29 chips and pitches
// and 50 holes of putts of 18, 26 and 28 Dec: docs/plan/detection-tuning.md.
import { distance, toLocal } from './geo.js';
import { pointInPolygon } from './greens.js';
import { greenRadius, holeFor as roundHole, sortShots } from './stats.js';

export const STROKE = {
  // A putt: turn size, stillness before, length. Putts on a course ran
  // 500-960 ms; bends, steps and twitches on the green, mostly under 300
  // (0.35.0; the lower limit was 250). A long one can turn as fast as a
  // pitch (213 deg/s, 28 Dec, hole 7), but always from standing dead still.
  peak: 18, area: 10, pre: 8, durLo: 300, durHi: 1200, peakMax: 250,
  // Rotation not about the vertical (bending, stepping off): 20 deg/s, or
  // this share of a bigger stroke's peak (0.35.0: long lag putts had 23-24).
  maxOther: 20, otherShare: 0.28,
  // A tap-in: a small, clean stroke on the green (the putts missed on 27 Nov and in the 26 Nov recording).
  // tapBack: the turn back, as a share of the peak. Without it, and at 150 ms,
  // 20 of the 24 counted on 18, 26 and 28 Dec were waggles and steps.
  tapPeak: 12, tapArea: 4, tapDurLo: 300, tapOther: 12, tapBack: 0.4,
  // A chip or pitch (0.35.0). On a course they turn far more than indoors
  // (68-286 deg/s, 33-87 deg), from a waggle rather than dead still, and
  // everything about them grows with the swing: so the other rotation and
  // the turn back are shares of the peak. The stillness before, the turn back
  // and the movement after tell a chip from its practice swings: it's played
  // from a settled address and held at the finish while the ball rolls out,
  // and a practice swing follows another and goes straight back for the next.
  chip: { peak: 45, area: 16, pre: 18.5, durLo: 150, durHi: 900, other: 0.35, back: 0.4, post: 57 },
  maybe: { peak: 45, area: 25, pre: 18.5, durLo: 250, durHi: 900, other: 0.4, back: 0.7 },
  gapMs: 3000,                                         // one stroke per 3 s (full-size, then cleanest)
  chipSound: 12, chipPeak: 50,                         // near the edge, a chip by its strike (or, with no sound, its size)
  nearGreenM: 40,                                      // chips: within 40 m of the green
  edgeM: 3.5,                                          // this close to the edge, GPS can't tell: by its type
  circleEdgeM: 6,                                      // the same for a green with no outline (only a circle round its point)
  practiceM: 3, practiceMs: 30000,                     // the same putt again from the same spot: the earlier was practice
  chipSpotM: 5, chipSpotMs: 90000,                     // the same for chips: one from each spot
  afterPuttM: 15,                                      // after a putt, a stroke this close to the green is a putt
  shotM: 10, shotMs: 60000,                            // a shot already there (marked or tracker) is this stroke
  againM: 5,                                           // ...unless it was played after a tracker shot, from this far on
  afterFullMs: 8000,                                   // nothing straight after a full swing (its follow-through)
  // Going to take the ball out of the hole: a sharp turn back and still moving
  // after it. Most twist too much to be a stroke (maxOther), not all. 18 and
  // 26 Dec: the one 4-8 s before four of the five double presses turned back
  // 110-155 deg/s and kept moving (still_after 55-64); on 26 Dec one of them,
  // and another on hole 5, were counted as putts. Every other putt felt on
  // those rounds turned back 50 or less. (29 Dec: on three rounds 21 of 27
  // came 1-5 s after the putt, so it's mostly stepping off towards the hole.
  // The bend itself shows in the posture: pinfind.js.)
  pickBack: 60, pickPost: 50,
};

// Putts on a finished hole from the putts the tracker felt. A putt of a
// metre or so barely turns the hips, so the holing putt is often missed:
// over three rounds (27 Nov, 1 and 4 Dec), with one putt felt the hole was a
// two-putt 15 times in 24, and with none felt it was a one-putt every time.
// Two or more felt is usually right as it is.
export const puttEstimate = (seen) => (seen === 0 ? 1 : seen === 1 ? 2 : seen);

export const strokeId = (logId, seq) => `stk-${(logId >>> 0).toString(16)}-${seq}`;

// A shot marked by hand a while after it was played, because the tracker had
// missed it or hadn't sent it yet, is the stroke played there and not
// another. Each mark is one stroke: the nearest within LATE_M played from
// LATE_FROM_MS to LATE_TO_MS before it (28 Dec: marks 7-13 m off, 2.5-7.5
// minutes later). Only for strokes not on the map yet, so marking one the
// tracker missed never takes away one it found. marks: [{ id, lat, lon, time
// }]; strokes: [{ id, lat, lon, time }]. Returns Map stroke id -> mark id.
export const LATE_M = 15, LATE_FROM_MS = 60000, LATE_TO_MS = 900000;
export function lateMarks(marks, strokes) {
  const taken = new Map();
  for (const m of [...marks].sort((a, b) => a.time - b.time)) {
    const near = strokes.map((s) => ({ s, d: distance(m, s), ms: m.time - s.time }))
      .filter(({ s, d, ms }) => !taken.has(s.id) && d <= LATE_M && ms >= LATE_FROM_MS && ms <= LATE_TO_MS).sort((a, b) => a.d - b.d)[0];
    if (near) taken.set(near.s.id, m.id);
  }
  return taken;
}

// A full-size putt. `other` is missing on candidates from before it was used
// (treated as clean).
export function isStroke(c, R = STROKE) {
  return c.peak >= R.peak && c.area >= R.area && c.pre <= R.pre && c.durMs >= R.durLo && c.durMs <= R.durHi && c.peak <= R.peakMax
    && (c.other ?? 0) <= Math.max(R.maxOther, R.otherShare * c.peak);
}

// Small enough to be a tap-in, and clean: only counted on the green.
export function isTapIn(c, R = STROKE) {
  return !isStroke(c, R) && c.peak >= R.tapPeak && c.area >= R.tapArea && c.pre <= R.pre && c.durMs >= R.tapDurLo && c.durMs <= R.durHi
    && (c.other ?? 0) <= R.tapOther && (c.neg ?? 0) <= R.tapBack * c.peak;
}

// Off to take the ball out of the hole (pickBack, pickPost): never a putt.
export function isPickUp(c, R = STROKE) {
  return (c.neg ?? 0) > R.pickBack && (c.post ?? 0) >= R.pickPost;
}

// A chip or pitch by its shape (STROKE.chip).
export function isChip(c, R = STROKE) {
  const C = R.chip;
  return c.peak >= C.peak && c.area >= C.area && c.pre <= C.pre && c.durMs >= C.durLo && c.durMs <= C.durHi
    && (c.other ?? 0) <= C.other * c.peak && (c.neg ?? 0) <= C.back * c.peak && (c.post ?? 0) <= C.post;
}

// Nearly one: chip-sized, but it turned back or kept moving more. By a green
// with no chip found and no putt yet it's worth a ? pin (18 Dec, hole 6: a
// putt from 4 m off the green, walked after at once). The only one of its
// kind on 18, 26 and 28 Dec.
export function maybeChip(c, R = STROKE) {
  const C = R.maybe;
  return !isChip(c, R) && c.peak >= C.peak && c.area >= C.area && c.pre <= C.pre && c.durMs >= C.durLo && c.durMs <= C.durHi
    && (c.other ?? 0) <= C.other * c.peak && (c.neg ?? 0) <= C.back * c.peak;
}

// What it sounded and felt like, for when the green can't say.
export function strokeType(c, R = STROKE) {
  if (c.high > 0) return c.high >= R.chipSound ? 'chip' : 'putt';
  return c.peak >= R.chipPeak ? 'chip' : 'putt';
}

// What a candidate is by its shape and where it was played from (greenPlace),
// or null for neither a chip nor a putt.
// - on the green: a putt. Just inside a traced edge (edgeM), one that isn't a
//   putt (not dead still before it) and struck like a chip is a chip: GPS is
//   2-3 m out (28 Dec, hole 7). A loud long putt there is a putt (1 and 4 Dec).
// - near the edge: a chip if it struck like one. A circle is only a guess at
//   the green, so its band is wider (27 Nov: putts typed as chips 5-6 m out).
// - further out, up to nearGreenM: a chip, whatever the club.
export function strokeAt(c, place, R = STROKE) {
  if (!place || (!place.inside && place.edge > R.nearGreenM)) return null;
  const putt = isStroke(c, R) || isTapIn(c, R), chip = isChip(c, R);
  const byEdge = place.edge <= (place.outline ? R.edgeM : R.circleEdgeM);
  if (!byEdge) return place.inside ? (putt ? 'putt' : null) : chip ? 'chip' : null;
  if (place.inside && place.outline) return putt ? 'putt' : chip && c.high >= R.chipSound ? 'chip' : null;
  if (chip && strokeType(c, R) === 'chip') return 'chip';
  return putt ? 'putt' : null;
}

// Where p is against a hole's green: { inside, edge } (edge: metres to the
// outline either way), or null if the hole has no green. Without an outline,
// a circle of the green's radius round its centre.
export function greenPlace(courseHole, p) {
  const poly = courseHole?.shape?.polygon;
  if (poly?.length > 2) {
    const pts = poly.map(([lat, lon]) => ({ lat, lon }));
    let edge = Infinity;
    for (let i = 0; i < pts.length; i++) {
      const a = toLocal(p, pts[i]), b = toLocal(p, pts[(i + 1) % pts.length]);
      const ex = b.x - a.x, ey = b.y - a.y, L2 = ex * ex + ey * ey;
      const t = L2 ? Math.max(0, Math.min(1, -(a.x * ex + a.y * ey) / L2)) : 0;
      edge = Math.min(edge, Math.hypot(a.x + t * ex, a.y + t * ey));
    }
    return { inside: pointInPolygon(p, pts), edge, outline: true };
  }
  if (!courseHole?.green) return null;
  const d = distance(p, courseHole.green), r = greenRadius(courseHole);
  return { inside: d <= r, edge: Math.abs(d - r), outline: false };
}

// Chips and putts for a round. strokes: candidate records (decoded, with
// logId); shots: the round's shots (full ones count; chips found earlier are
// left out); holeAt(p, tMs): the hole in play; pins: { hole: { time } }, when
// the ball came out of the hole (pinMarks); onMap: the ids of every shot on
// the map; spoken: those marked by hand that are a full swing's. Returns
// { chips: [{ id, hole, lat, lon, time, hdop, c }], putts: { hole: [{ lat, lon, time }] },
//   unsure: [{ id, hole, c }] }, those that could be chips (maybeChip).
export function planShortGame({ round, course, strokes, shots, holeAt, pins = {}, onMap = new Set(), spoken = new Set(), R = STROKE }) {
  const dismissed = new Set(round.trackerDismissed ?? []);
  const full = shots.filter((s) => s.shortGame !== 'chip' && s.time != null);
  // What each could be, on the hole being played then.
  const cands = [], maybe = [];
  for (const c of strokes) {
    if (!c.pos || !c.time) continue;
    const t = c.time * 1000, hole = holeAt(c.pos, t);
    const place = greenPlace(roundHole(course, hole), c.pos), kind = strokeAt(c, place, R);
    if (kind) cands.push({ c, t, hole, place, kind, tap: kind === 'putt' && !isStroke(c, R), pick: kind === 'putt' && isPickUp(c, R) });
    else if (place && !place.inside && place.edge > (place.outline ? R.edgeM : R.circleEdgeM) && place.edge <= R.nearGreenM && maybeChip(c, R)) maybe.push({ c, t, hole });
  }
  // One per 3 s: a full-size stroke before a tap-in, then the cleanest (least
  // twist back), then the biggest. Picking the biggest kept the bend or step
  // just after a putt and dropped the putt (27 Nov). A pick-up comes last, so
  // it can't crowd out a tap-in just before it.
  cands.sort((a, b) => (a.pick - b.pick) || (a.tap - b.tap) || ((a.c.neg ?? 0) - (b.c.neg ?? 0)) || (b.c.peak - a.c.peak));
  const kept = [];
  for (const x of cands) if (!kept.some((k) => Math.abs(k.c.deviceMs - x.c.deviceMs) <= R.gapMs && k.c.logId === x.c.logId)) kept.push(x);

  // The hole's approach: its last shot from more than nearGreenM out. Chips
  // and late ? shots near the green don't count (27 Nov: a ? accepted after
  // the putts hid them all).
  const approach = (hole) => {
    const ch = roundHole(course, hole);
    const far = full.filter((s) => s.hole === hole && s.lat != null && (() => { const g = greenPlace(ch, s); return !g || (!g.inside && g.edge > R.nearGreenM); })());
    return Math.max(-Infinity, ...far.map((s) => s.time));
  };
  // The hole's first shot (Infinity before there is one).
  const t0 = (hole) => Math.min(Infinity, ...full.filter((s) => s.hole === hole).map((s) => s.time));
  // A shot already on the map (marked, or one of the tracker's) is this chip.
  // Only chips: a putt just after a chip is a putt (27 Nov: this dropped
  // them). After a tracker shot, one from further on is the next: on 26 Dec's
  // hole 5 a duffed pitch went 6 m and the chip came 12 s later.
  const claimed = new Set(spoken);
  const already = (c, t) => {
    const it = shots.find((s) => {
      if (s.lat == null || s.shortGame === 'chip' || Math.abs(s.time - t) > R.shotMs) return false;
      const d = distance(s, c.pos);
      return d <= R.shotM && !(s.source === 'tracker' && t > s.time && d >= R.againM);
    });
    if (it) claimed.add(it.id);
    return !!it;
  };
  let found = [];
  for (const { c, t, hole, place, kind: by, tap, pick } of kept.sort((a, b) => a.c.time - b.c.time)) {
    let kind = by;
    // After a putt on this hole nobody chips: near the green it's a putt (the
    // edge is within GPS error; 27 Nov, hole 20), further off it's a practice
    // swing on the way to the next tee (28 Dec, holes 4 and 12).
    if (kind === 'chip' && found.some((f) => f.hole === hole && f.kind === 'putt' && !f.tap)) {
      if (place.edge > R.afterPuttM || !isStroke(c, R)) continue;
      kind = 'putt';
    }
    if (kind === 'putt' && pick) continue;                               // the ball coming out of the hole
    if (pins[hole] && t > pins[hole].time) continue;                     // holed out
    if (t < approach(hole)) continue;                                    // before the approach: not on this green yet
    if (full.some((s) => t - s.time >= 0 && t - s.time < R.afterFullMs)) continue;
    if (kind === 'chip' && already(c, t)) continue;
    // A small stroke by the green before the chip was no tap-in.
    if (kind === 'chip') found = found.filter((f) => f.hole !== hole || !f.tap);
    found.push({ c, t, hole, kind, tap });
  }
  // Practice strokes: the same stroke again from the same spot. Of a chip and
  // its practice swings, the last that struck something (28 Dec).
  found.sort((a, b) => a.t - b.t);
  const near = (f, g) => (f.kind === 'chip' ? g.t - f.t <= R.chipSpotMs && distance(g.c.pos, f.c.pos) <= R.chipSpotM
    : g.t - f.t <= R.practiceMs && distance(g.c.pos, f.c.pos) <= R.practiceM);
  const struck = (f) => strokeType(f.c, R) === 'chip';
  const drop = new Set();
  found.forEach((f, i) => {
    for (const g of found.slice(i + 1)) {
      if (drop.has(f) || g.hole !== f.hole || g.kind !== f.kind || !near(f, g)) continue;
      drop.add(f.kind === 'chip' && struck(f) && !struck(g) ? g : f);
    }
  });

  const chips = [], putts = {};
  for (const f of found) {
    if (drop.has(f)) continue;
    if (f.kind === 'chip') {
      const id = strokeId(f.c.logId, f.c.seq);
      if (!dismissed.has(id)) chips.push({ id, hole: f.hole, lat: f.c.pos.lat, lon: f.c.pos.lon, time: f.t, hdop: f.c.hdop, c: f.c });
    } else (putts[f.hole] ??= []).push({ lat: f.c.pos.lat, lon: f.c.pos.lon, time: f.t, c: f.c });
  }
  // Marked by hand since (lateMarks).
  const marks = shots.filter((s) => s.source !== 'tracker' && s.lat != null && s.time != null && !claimed.has(s.id));
  const taken = lateMarks(marks, chips.filter((c) => !onMap.has(c.id)));
  // Between the approach and the first putt.
  const unsure = maybe.filter((m) => t0(m.hole) < m.t && m.t > approach(m.hole) && !(pins[m.hole] && m.t > pins[m.hole].time)
    && !(putts[m.hole]?.[0].time < m.t) && !full.some((s) => m.t - s.time >= 0 && m.t - s.time < R.afterFullMs))
    .map((m) => ({ id: strokeId(m.c.logId, m.c.seq), hole: m.hole, c: m.c }));
  return { chips: chips.filter((c) => !taken.has(c.id)), putts, unsure };
}

// Chips on a hole: shots after the first that were played from off the
// green but within nearGreenM of it, whatever found them (the swing
// detector, a ? accepted, the beta, or Mark ball).
export function countChips(course, hole, shots, R = STROKE) {
  const ch = roundHole(course, hole);
  const mine = sortShots(shots.filter((s) => s.hole === hole && s.lat != null)).slice(1);
  return mine.filter((s) => { const g = greenPlace(ch, s); return g && !g.inside && g.edge <= R.nearGreenM; }).length;
}

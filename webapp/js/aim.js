// Club and aim recommendation for the hole map: which club, where to aim,
// and a circle as big as the player's usual miss with that club.
//
// - Club distances and misses come from the player's own shots (all rounds
//   on the phone), outliers removed (Tukey fences: 1.5 × the interquartile
//   range beyond the quartiles). Clubs with few shots lean on typical
//   amateur distances, scaled to how far the player hits the clubs they do
//   have data for.
// - The circle's radius covers 80% of the remaining misses, left/right or
//   long/short, whichever is bigger. It shrinks for a part shot (a club hit
//   shorter than its full distance) and grows a little in strong wind.
// - Wind (wind.js) changes how far a shot plays (into the wind: +2.2% per
//   m/s, downwind: −1.1% per m/s) and pushes it sideways (1.3% of the
//   distance per m/s of crosswind), so the aim point sits upwind of the circle.
// - Uphill and downhill (ground heights from terrain.js): a shot to a spot
//   higher than the player plays 1 m longer per metre of rise; one to a
//   lower spot plays 0.8 m shorter per metre of drop (the ball lands at a
//   shallower angle, so it gains a little less than it loses uphill).
// - With no spot chosen, every club in the bag is tried at its full
//   distance in a fan of directions, plus going for the green when it's in
//   reach; each is scored by the expected strokes to hole out from 19 points
//   spread over its circle (Broadie's baseline, sg.js), with bunkers, water,
//   trees and rough from the hole map. The lowest wins, so on long holes the
//   circle goes to wide parts of the fairway, and stops short of a hazard
//   the player can't carry.
// Drawing and the hole screen are in views/hole.js; this file is pure.
import { distance, toLocal, fromLocal, bearing, miss, median, quantile } from './geo.js';
import { deriveHole, playOrder, holeFor, countsForDistance, greenRadius } from './stats.js';
import { smoothed, inside, holeLine } from './holemap.js';
import { expected } from './sg.js';

// Typical full-shot distances (total, metres) for a mid-handicap male golfer.
export const DEFAULT_DIST = {
  Dr: 210, Driver: 210, '1W': 210, '2W': 200, '3W': 190, '4W': 184, '5W': 178, '7W': 168, '9W': 160,
  '2H': 180, '3H': 172, '4H': 164, '5H': 156, '6H': 148,
  '2i': 175, '3i': 166, '4i': 158, '5i': 150, '6i': 142, '7i': 133, '8i': 124, '9i': 114,
  PW: 103, AW: 92, GW: 92, GAP: 92, SW: 80, LW: 66,
  '46°': 105, '48°': 100, '50°': 94, '52°': 88, '54°': 82, '56°': 76, '58°': 69, '60°': 63,
};
const isDriver = (club) => /^(dr|driver|1w)$/i.test(club);

// How far a club goes from each lie, as a share of its full distance.
export const LIE_REACH = { tee: 1, fairway: 1, rough: 0.93, bunker: 0.85, recovery: 0.8 };

// Wind rules of thumb (per m/s of 10 m wind).
export const HEAD_PER_MS = 0.022;   // into the wind plays 2.2% longer per m/s
export const TAIL_PER_MS = 0.011;   // downwind plays 1.1% shorter per m/s
export const DRIFT_PER_MS = 0.013;  // crosswind moves the ball 1.3% of the distance per m/s

// Elevation rules of thumb (TrackMan's "1 to 1": a yard per yard of rise or
// drop; a little less going down).
export const UP_PER_M = 1.0;    // plays 1 m longer per metre the target is above you
export const DOWN_PER_M = 0.8;  // plays 0.8 m shorter per metre it's below you
export const MAX_RISE_M = 40;   // anything bigger is bad data

const MISS_Q = 0.8;  // the circle covers this share of the (non-outlier) misses
const PRIOR_N = 4;   // shots' worth of weight on the typical miss for a club

// ---------- small maths ----------
const rad = (d) => (d * Math.PI) / 180;

// Drop outliers outside the Tukey fences. Fewer than 5 values are kept as they are.
export function trimOutliers(values) {
  const v = values.filter(Number.isFinite);
  if (v.length < 5) return v;
  const q1 = quantile(v, 0.25), q3 = quantile(v, 0.75), k = 1.5 * (q3 - q1);
  return v.filter((x) => x >= q1 - k && x <= q3 + k);
}

// The point `d` metres from p on compass bearing `deg`.
export function dest(p, deg, d) {
  return fromLocal(p, { x: d * Math.sin(rad(deg)), y: d * Math.cos(rad(deg)) });
}

// Move p sideways by `right` metres (negative = left) relative to bearing `deg`.
function sideways(p, deg, right) {
  return fromLocal(p, { x: right * Math.cos(rad(deg)), y: -right * Math.sin(rad(deg)) });
}

// The point `d` metres along a polyline from its start (or its end, if shorter).
export function pointAlong(line, d) {
  if (!line?.length) return null;
  let run = 0;
  for (let i = 0; i < line.length - 1; i++) {
    const L = distance(line[i], line[i + 1]);
    if (run + L >= d) return dest(line[i], bearing(line[i], line[i + 1]), d - run);
    run += L;
  }
  return line.at(-1);
}

// Shortest distance in metres from p to a polyline.
function offLine(p, line) {
  let best = Infinity;
  for (let i = 0; i < line.length - 1; i++) {
    const a = toLocal(p, line[i]), b = toLocal(p, line[i + 1]);
    const ex = b.x - a.x, ey = b.y - a.y, L2 = ex * ex + ey * ey;
    const t = L2 ? Math.max(0, Math.min(1, -(a.x * ex + a.y * ey) / L2)) : 0;
    best = Math.min(best, Math.hypot(a.x + ex * t, a.y + ey * t));
  }
  return best;
}

// ---------- the player's shots ----------
// The aim the player had up when they hit from `start`: the latest aim saved
// on the hole from within 15 m, up to a minute after the shot's time.
export function aimFor(start, time, aims) {
  let best = null;
  for (const a of aims ?? []) {
    if (!a?.from || !a?.spot) continue;
    if (distance(a.from, start) > 15) continue;
    if (time != null && (a.time > time + 60000 || time - a.time > 15 * 60000)) continue;
    if (!best || a.time > best.time) best = a;
  }
  return best;
}

// Every shot that counts for club distances, with its sideways miss where
// we know what it was aimed at: the aim circle (saved on the hole), a
// target tapped on the map, the green for an approach, or for a par 4/5
// tee shot the hole's line of play at the shot's distance.
export function clubShots(courses, rounds, shots) {
  const byCourse = new Map(courses.map((c) => [c.id, c]));
  const byRound = new Map();
  for (const s of shots) {
    if (!byRound.has(s.roundId)) byRound.set(s.roundId, []);
    byRound.get(s.roundId).push(s);
  }
  const out = [];
  for (const r of rounds) {
    const course = byCourse.get(r.courseId);
    const rs = byRound.get(r.id);
    if (!course || !rs?.length) continue;
    for (const n of playOrder(course, r)) {
      const hShots = rs.filter((s) => s.hole === n);
      if (!hShots.length) continue;
      const ch = holeFor(course, n);
      const hs = r.holes?.[n] ?? {};
      const dh = deriveHole(ch, hs, hShots);
      for (const s of dh.shots) {
        if (!countsForDistance(s)) continue;
        const e = { club: s.club, dist: s.dist, lateral: null };
        const realEnd = s.endKind === 'shot' || s.endKind === 'ball-on-green';
        if (realEnd) {
          const aim = aimFor(s.start, s.time, hs.aims);
          let target = aim?.spot ?? (s.targetKind ? s.target : null);
          if (!target && s.isTee && dh.par >= 4) target = pointAlong(holeLine(ch), s.dist);
          const m = target ? miss(s.start, target, s.end) : null;
          if (m) e.lateral = m.right;
        }
        out.push(e);
      }
    }
  }
  return out;
}

// Each club's distance and miss radius, longest first.
// [{ club, dist, radius, lateral, depth, n, nLat, own }]
export function clubModel(shots, bag) {
  const clubs = (bag ?? []).filter((c) => c && c !== 'Putter');
  const data = {};
  for (const s of shots) {
    if (!clubs.includes(s.club)) continue;
    (data[s.club] ??= { dist: [], lat: [] }).dist.push(s.dist);
    if (Number.isFinite(s.lateral)) data[s.club].lat.push(s.lateral);
  }
  const own = {};
  for (const c of clubs) {
    const d = trimOutliers(data[c]?.dist ?? []);
    if (d.length) own[c] = { d, med: median(d) };
  }
  // Scale the typical distances to the player, from clubs with 3+ good shots.
  const ratios = clubs.filter((c) => own[c]?.d.length >= 3 && DEFAULT_DIST[c]).map((c) => own[c].med / DEFAULT_DIST[c]);
  const scale = ratios.length ? Math.min(1.3, Math.max(0.6, median(ratios))) : 1;
  const model = [];
  for (const c of clubs) {
    const o = own[c];
    const prior = DEFAULT_DIST[c] ? DEFAULT_DIST[c] * scale : null;
    const n = o?.d.length ?? 0;
    if (prior == null && n < 3) continue; // an unknown club name with too few shots
    const dist = prior == null ? o.med : n ? (n * o.med + 2 * prior) / (n + 2) : prior;
    // Misses: sideways from aimed shots, long/short from the club's own spread.
    const lat = trimOutliers(data[c]?.lat ?? []).map(Math.abs);
    const depth = n >= 3 ? o.d.map((x) => Math.abs(x - o.med)) : [];
    const lat0 = 0.07 * dist + 3, depth0 = 0.05 * dist + 3;
    const latR = (lat.length * (quantile(lat, MISS_Q) ?? 0) + PRIOR_N * lat0) / (lat.length + PRIOR_N);
    const depthR = (depth.length * (quantile(depth, MISS_Q) ?? 0) + PRIOR_N * depth0) / (depth.length + PRIOR_N);
    model.push({
      club: c, dist: Math.round(dist), radius: Math.max(4, Math.max(latR, depthR)),
      lateral: latR, depth: depthR, n, nLat: lat.length, own: n >= 3,
    });
  }
  return model.sort((a, b) => b.dist - a.dist);
}

// ---------- wind ----------
// How the wind acts on a shot played on compass bearing `deg` over `dist` m:
// along (+ downwind), cross (+ pushes right), factor (plays-like ÷ actual
// distance) and drift (metres right, negative left).
export function windEffect(deg, wind, dist) {
  const none = { along: 0, cross: 0, factor: 1, drift: 0, speed: 0 };
  if (!wind || !(wind.speed > 0)) return none;
  // Gusts count for a little: the ball spends a few seconds in the air.
  const speed = wind.speed + 0.3 * Math.max(0, (wind.gust ?? wind.speed) - wind.speed);
  if (wind.from == null) return { ...none, speed };
  const rel = rad(wind.from + 180 - deg);
  const along = speed * Math.cos(rel);
  const cross = speed * Math.sin(rel);
  const factor = along < 0 ? 1 + HEAD_PER_MS * -along : Math.max(0.6, 1 - TAIL_PER_MS * along);
  return { along, cross, factor, drift: DRIFT_PER_MS * cross * dist, speed };
}

// ---------- uphill and downhill ----------
// Metres to add to a shot's distance for a rise (target above the player,
// positive) or a drop (negative).
export function elevationAdjust(rise) {
  if (!Number.isFinite(rise)) return 0;
  const r = Math.max(-MAX_RISE_M, Math.min(MAX_RISE_M, rise));
  return r >= 0 ? UP_PER_M * r : DOWN_PER_M * r;
}

// How far a shot from `origin` to `spot` plays, with the ground heights from
// `height` (p -> metres or null, from terrain.js) and the wind. Lie is not
// included: it changes the club, not the distance.
// { dist, rise (m, null when unknown), elev (m added), wind, playsLike }
export function playsLikeTo({ origin, spot, wind = null, height = null }) {
  const dist = distance(origin, spot);
  const h0 = height?.(origin), h1 = height?.(spot);
  const rise = h0 != null && h1 != null ? h1 - h0 : null;
  const elev = elevationAdjust(rise);
  const w = windEffect(bearing(origin, spot), wind, dist);
  return { dist, rise, elev, wind: w, playsLike: Math.max(0, dist + elev) * w.factor };
}

// ---------- choosing ----------
const allowed = (model, lie) => model.filter((c) => lie === 'tee' || !isDriver(c.club));

// The club for a shot that plays `playsLike` metres: the shortest that gets
// there (within 3 m), else the longest allowed from this lie.
export function clubFor(model, playsLike, lie = 'fairway') {
  const list = allowed(model, lie);
  if (!list.length) return null;
  const up = [...list].sort((a, b) => a.dist - b.dist);
  return up.find((c) => c.dist >= playsLike - 3) ?? up.at(-1);
}

// The circle for a club hit `playsLike` metres: smaller for a part shot,
// a little bigger in wind.
export function radiusFor(c, playsLike, windSpeed = 0) {
  const part = playsLike >= c.dist ? 1 : Math.max(0.55, playsLike / c.dist);
  return Math.max(3, c.radius * part * (1 + Math.min(0.4, 0.025 * windSpeed)));
}

// The plan for a ball finishing at `spot`: club, plays-like distance,
// circle and where to aim. `club` forces a club (picked by hand). `height`
// (p -> ground height in metres, or null) brings in uphill and downhill.
export function planTo({ origin, spot, model, wind = null, lie = 'fairway', club = null, height = null }) {
  if (!origin || !spot || !model?.length) return null;
  const deg = bearing(origin, spot);
  const { dist, rise, elev, wind: w, playsLike: pl } = playsLikeTo({ origin, spot, wind, height });
  const reach = LIE_REACH[lie] ?? 1;
  const playsLike = pl / reach;
  const c = (club && model.find((x) => x.club === club)) || clubFor(model, playsLike, lie);
  if (!c) return null;
  return {
    origin, spot, aim: sideways(spot, deg, -w.drift), club: c.club, clubDist: c.dist,
    dist, playsLike, bearing: deg, radius: radiusFor(c, playsLike, w.speed), wind: w, rise, elev,
    part: playsLike < c.dist * 0.88, long: playsLike > c.dist + 5, lie,
  };
}

// Where to finish a club hit at full distance on bearing `deg` (wind, lie
// and, with `height`, the slope allowed for). Uphill and downhill depend on
// where the ball lands, so it's found in a few steps.
export function fullSpot(origin, c, deg, wind, lie = 'fairway', height = null) {
  const f = windEffect(deg, wind, c.dist).factor;
  const flat = (c.dist * (LIE_REACH[lie] ?? 1)) / f;
  let spot = dest(origin, deg, flat);
  const h0 = height?.(origin);
  if (h0 == null) return spot;
  for (let k = 0; k < 4; k++) {
    const h1 = height(spot);
    if (h1 == null) break;
    const d = Math.max(flat * 0.5, flat - elevationAdjust(h1 - h0));
    const next = dest(origin, deg, d);
    const moved = distance(next, spot);
    spot = next;
    if (moved < 0.5) break;
  }
  return spot;
}

// What a ball at p is lying in, from the hole map, for the cost of a plan.
export function surfaces(courseHole, origin) {
  const f = courseHole?.features ?? null;
  const sh = courseHole?.shape ?? null;
  const rings = (list) => (list ?? []).map(smoothed).filter((r) => r.length >= 3);
  const green = sh?.polygon ? smoothed(sh.polygon) : null;
  const bunkers = [...rings(f?.bunkers), ...rings(sh?.bunkers)];
  const water = rings(f?.water), woods = rings(f?.woods), clearings = rings(f?.clearings);
  const fairways = rings(f?.fairways), tees = rings(f?.tees);
  const line = holeLine(courseHole) ?? (origin && courseHole?.green ? [origin, courseHole.green] : null);
  const g = courseHole?.green;
  const gR = greenRadius(courseHole);
  const any = (rs, p) => rs.some((r) => inside(p, r));
  const mapped = fairways.length > 0;
  return {
    green: g,
    lie(p) {
      if (green ? inside(p, green) : g && distance(p, g) <= gR) return 'green';
      if (any(bunkers, p)) return 'bunker';
      if (any(water, p)) return 'water';
      if (any(woods, p) && !any(clearings, p)) return 'recovery';
      if (any(fairways, p)) return 'fairway';
      if (any(tees, p)) return 'fairway';
      const off = line ? offLine(p, line) : 0;
      if (mapped || courseHole?.par === 3) return off > 40 ? 'recovery' : 'rough';
      // No fairway on the map: a 30 m strip along the line of play.
      return off <= 15 ? 'fairway' : off <= 40 ? 'rough' : 'recovery';
    },
  };
}

// Expected strokes to hole out from p (a penalty and a drop for water).
export function costAt(p, surf) {
  const d = distance(p, surf.green);
  const lie = surf.lie(p);
  if (lie === 'water') return 1 + expected('rough', d);
  return expected(lie, d);
}

// The circle's average: its centre, 6 points half way out, 12 near the edge.
export function circleCost(spot, radius, surf) {
  let sum = costAt(spot, surf) * 0.2;
  for (let k = 0; k < 6; k++) sum += (costAt(dest(spot, k * 60 + 30, radius * 0.5), surf) * 0.4) / 6;
  for (let k = 0; k < 12; k++) sum += (costAt(dest(spot, k * 30, radius * 0.95), surf) * 0.4) / 12;
  return sum;
}

// The recommended plan from `origin`, or null when there's nothing to aim at.
// Each plan comes back with `cost` (expected strokes to hole out after it)
// and `goingFor` ('green' or 'layup').
export function autoPlan({ origin, courseHole, model, wind = null, lie = 'fairway', height = null }) {
  const g = courseHole?.green;
  if (!origin || !g || !model?.length) return null;
  const surf = surfaces(courseHole, origin);
  const D = distance(origin, g);
  const base = bearing(origin, g);
  const clubs = allowed(model, lie);
  if (!clubs.length) return null;
  const plans = [];
  const toGreen = planTo({ origin, spot: g, model, wind, lie, height });
  const longest = Math.max(...clubs.map((c) => c.dist));
  if (toGreen && toGreen.playsLike <= longest + 5) plans.push({ ...toGreen, goingFor: 'green', turn: 0 });
  for (const c of clubs) {
    for (let a = -36; a <= 36; a += 4) {
      const spot = fullSpot(origin, c, base + a, wind, lie, height);
      if (distance(origin, spot) > D - 10) continue; // at or past the green: the green plan covers it
      const p = planTo({ origin, spot, model, wind, lie, club: c.club, height });
      if (p) plans.push({ ...p, goingFor: 'layup', turn: Math.abs(a) });
    }
  }
  if (!plans.length && toGreen) plans.push({ ...toGreen, goingFor: 'green', turn: 0 });
  let best = null;
  for (const p of plans) {
    // A whisker for straighter lines, so equal spots don't swing about.
    p.cost = circleCost(p.spot, p.radius, surf) + 0.0015 * p.turn;
    if (!best || p.cost < best.cost) best = p;
  }
  return best;
}

// Save the aim the player has up, so a shot hit from there can be measured
// against it later. Replaces the last aim when it was from the same spot.
export function recordAim(holeStat, plan, time = Date.now(), by = 'auto') {
  if (!plan) return false;
  const e = {
    from: { lat: +plan.origin.lat.toFixed(7), lon: +plan.origin.lon.toFixed(7) },
    spot: { lat: +plan.spot.lat.toFixed(7), lon: +plan.spot.lon.toFixed(7) },
    club: plan.club, r: Math.round(plan.radius), time, by,
  };
  const aims = [...(holeStat.aims ?? [])];
  const last = aims.at(-1);
  if (last && distance(last.from, e.from) < 10 && time - last.time < 10 * 60000) {
    if (distance(last.spot, e.spot) < 2 && last.club === e.club && last.by === by) return false;
    aims[aims.length - 1] = e;
  } else aims.push(e);
  holeStat.aims = aims.slice(-12);
  return true;
}

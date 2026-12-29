// Each club's shot spread (app 0.33.0): where its shots finish around where
// they were meant to go, for the Stats page's Clubs. Pure functions, no DOM
// or storage, so they can be tested in Node.
//
// - The line a shot was hit along: the aim circle that was up when it was
//   hit (saved on the hole as `aims`, aim.js), a target tapped on the map,
//   the flag for a shot at the green (the putt tray's pin when it was placed,
//   pressed on the tracker or found where the player bent for the ball, else
//   the green's middle), otherwise the hole's line of play the shot's distance
//   on from where it was hit (tee shots on par 4s and 5s, and layups), as the
//   aim circle's own miss sizes do.
// - Left and right (x): metres right of that line where the ball finished
//   (negative: left).
// - Long and short (y): past or short of the target when the shot was meant
//   to finish there (the aim circle's spot for that club, a tapped target,
//   the flag in reach); otherwise against the club's usual distance (the
//   middle of its shots on the flat), so a full shot's long and short is how
//   far it went against how far the club usually goes.
// - The shots: those that count for club distances (no putter, mishit,
//   penalty, shot left out or finish only guessed at the green's middle),
//   hit from 40 m or more from the green: chips and pitches have their own
//   stats, and a 20 m chip isn't the club's spread.
// - The oval: the shape of the club's usual shots (wild ones, outside Tukey's
//   fences on either axis, are drawn but left out of it), tilted when it
//   leans (pushes going long, say), drawn big enough to hold 4 in 5 of them.
//   From 5 shots.
import { distance, miss, median, quantile, toLocal } from './geo.js';
import { holeFor, countsForDistance, clubDist, SHORT_GAME_RANGE } from './stats.js';
import { aimFor, pointAlong } from './aim.js';
import { holeLine } from './holemap.js';
import { trayFor } from './puttline.js';

export const SPREAD_Q = 0.8;        // the oval holds this share of a club's usual shots
export const MIN_OVAL = 5;          // shots a club needs before it gets an oval
export const OFF_LINE_M = 40;       // further than this off the line of play, the line isn't the shot's
export const MIN_AXIS_M = 2.5;      // no oval thinner than GPS can tell apart
// A target further than this from where the club usually goes was out of
// reach: the shot was hit as far as it would go, so its long and short is
// against the club's usual distance, not the target.
export const outOfReach = (target, usual) => target > usual * 1.12 + 10;

// How far along a polyline the point nearest p is, and how far p is from it.
function project(line, p) {
  let best = { off: Infinity, along: 0 };
  let run = 0;
  for (let i = 0; i < line.length - 1; i++) {
    const a = toLocal(p, line[i]), b = toLocal(p, line[i + 1]);
    const ex = b.x - a.x, ey = b.y - a.y, L2 = ex * ex + ey * ey, L = Math.sqrt(L2);
    const t = L2 ? Math.max(0, Math.min(1, -(a.x * ex + a.y * ey) / L2)) : 0;
    const off = Math.hypot(a.x + ex * t, a.y + ey * t);
    if (off < best.off) best = { off, along: run + t * L };
    run += L;
  }
  return best;
}

// The spot a shot was hit at and whether it was meant to finish there:
// { spot, kind, depth }, kind 'aim' | 'tapped' | 'flag' | 'green' | 'line'.
// null when nothing says which way it went (no map, or well off the line).
export function shotTarget(s, { courseHole = null, holeStat = {}, green = null, tray = null } = {}) {
  const aim = aimFor(s.start, s.time, holeStat.aims);
  // The aim circle gives the line; its spot is where the ball was meant to
  // finish only when the shot was hit with the club it was planned for.
  if (aim) return { spot: aim.spot, kind: 'aim', depth: aim.club === s.club };
  if (s.targetKind === 'tapped' && s.target) return { spot: s.target, kind: 'tapped', depth: true };
  if (s.targetKind === 'green') {
    const t = tray?.();
    if (t?.pin && t.pinSource !== 'default') return { spot: t.pin, kind: 'flag', depth: true };
    const g = s.target ?? green;
    return g ? { spot: g, kind: 'green', depth: true } : null;
  }
  const line = holeLine(courseHole);
  if (!line || !s.dist) return null;
  const at = project(line, s.start);
  if (at.off > OFF_LINE_M) return null;
  return { spot: pointAlong(line, at.along + s.dist), kind: 'line', depth: false };
}

// Shots that go in a club's spread (see the top of the file).
export function inSpread(s, green = null) {
  if (!countsForDistance(s)) return false;
  if (s.endKind !== 'shot' && s.endKind !== 'ball-on-green') return false;
  if (s.shortGame) return false;
  return green ? distance(s.start, green) >= SHORT_GAME_RANGE : s.dist >= SHORT_GAME_RANGE;
}

// Where it finished, for the dot: on the green, or on the fairway when it
// wasn't going for the green ('safe'); anywhere else ('off'); or not known,
// on a hole without a map ('unknown'). A tee shot goes by the hole's
// fairway (the player's tap, else the map), as the fairway stats do.
export function landed(s, dh) {
  if (s.onGreen || s.endLie === 'green') return 'safe';
  if (s.targetKind === 'green') return 'off';
  if (s.isTee && dh.par >= 4 && dh.fairway) return dh.fairway === 'hit' ? 'safe' : 'off';
  if (s.endLie) return s.endLie === 'fairway' ? 'safe' : 'off';
  return 'unknown';
}

// Every shot in a club's spread over `items` (the Stats page's rounds:
// [{ round, course, r }], r from deriveRound), each as a point:
// { club, x, y, aimed, kind, dist, flat, target, landed, lie, shot, i, item, hole }.
// x and y in metres (right and long positive); aimed: y is against the
// target (else against the club's usual distance); i: the round's index.
export function spreadPoints(items) {
  const raw = [];
  items.forEach((item, i) => {
    for (const dh of item.r.holes) {
      if (!dh.shots?.length) continue;
      const courseHole = holeFor(item.course, dh.hole);
      const holeStat = item.round.holes?.[dh.hole] ?? {};
      let tray;
      const trayOnce = () => (tray ??= trayFor(holeStat, courseHole));
      for (const s of dh.shots) {
        if (!inSpread(s, dh.green)) continue;
        const t = shotTarget(s, { courseHole, holeStat, green: dh.green, tray: trayOnce });
        if (!t) continue;
        const m = miss(s.start, t.spot, s.end);
        if (!m) continue;
        const target = distance(s.start, t.spot);
        // How far it went along the line, on the flat (an uphill shot would
        // have gone further: club distances count it the same way).
        const flat = m.long + target + (s.flatDist != null ? s.flatDist - s.dist : 0);
        raw.push({ club: s.club, x: m.right, long: m.long, depth: t.depth, kind: t.kind, target, dist: clubDist(s), flat,
          landed: landed(s, dh), lie: s.endLie ?? null, shot: s, i, item, hole: dh.hole });
      }
    }
  });
  const usual = usualDistances(raw);
  return raw.map(({ long, depth, ...p }) => {
    const aimed = depth && !outOfReach(p.target, usual[p.club]);
    return { ...p, y: aimed ? long : p.flat - usual[p.club], aimed, usual: usual[p.club] };
  });
}

// Each club's usual distance in the spread: the middle of its shots, on the
// flat (as club distances count them).
export function usualDistances(points) {
  const by = {};
  for (const p of points) (by[p.club] ??= []).push(p.dist);
  return Object.fromEntries(Object.entries(by).map(([c, d]) => [c, median(d)]));
}

// Tukey's fences, [low, high], but never nearer the middle than `floor`
// metres: with a handful of close shots the fences sit so tight that an
// ordinary miss would look wild. null with under 5 values (too few to call
// any of them wild).
export function fences(values, floor = 0) {
  if (values.length < 5) return null;
  const q1 = quantile(values, 0.25), q3 = quantile(values, 0.75), k = 1.5 * (q3 - q1), mid = median(values);
  return [Math.min(q1 - k, mid - floor), Math.max(q3 + k, mid + floor)];
}
// How far from the middle a shot must be, at least, to be wild: about a
// seventh of the club's distance (a drive 37 m off line, a 7i 25 m, a pitching
// wedge 20 m).
export const wildFloor = (usual) => (usual > 0 ? 0.15 * usual + 5 : 10);

// The oval for a set of points [{x, y}]: centre, half-axes a ≥ b, the long
// axis's angle (degrees, anticlockwise from right with long up), and how far
// it reaches left and right (halfW) and long and short (halfH) of its centre.
// Scaled to hold SPREAD_Q of the points. null with under 3 points.
export function ovalFor(points, q = SPREAD_Q) {
  const n = points.length;
  if (n < 3) return null;
  const cx = points.reduce((s, p) => s + p.x, 0) / n, cy = points.reduce((s, p) => s + p.y, 0) / n;
  let sxx = 0, syy = 0, sxy = 0;
  for (const p of points) { const dx = p.x - cx, dy = p.y - cy; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
  sxx /= n - 1; syy /= n - 1; sxy /= n - 1;
  // A little floor on each axis, so points in a line still give an oval.
  const f2 = (MIN_AXIS_M / 2) ** 2;
  sxx += f2; syy += f2;
  const tr = (sxx + syy) / 2, det = Math.sqrt(((sxx - syy) / 2) ** 2 + sxy * sxy);
  const l1 = tr + det, l2 = Math.max(1e-9, tr - det);
  const th = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const c = Math.cos(th), s = Math.sin(th);
  // Each point's distance from the centre in the oval's own units.
  const d = points.map((p) => {
    const dx = p.x - cx, dy = p.y - cy;
    const u = dx * c + dy * s, v = -dx * s + dy * c;
    return Math.sqrt((u * u) / l1 + (v * v) / l2);
  });
  const k = Math.min(3, Math.max(0.8, quantile(d, q)));
  const a = Math.max(MIN_AXIS_M, k * Math.sqrt(l1)), b = Math.max(MIN_AXIS_M, k * Math.sqrt(l2));
  return {
    cx, cy, a, b, angle: (th * 180) / Math.PI,
    halfW: Math.sqrt((a * c) ** 2 + (b * s) ** 2), halfH: Math.sqrt((a * s) ** 2 + (b * c) ** 2),
  };
}

// Whether a point is inside an oval.
export function inOval(o, p) {
  if (!o) return false;
  const t = (o.angle * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
  const dx = p.x - o.cx, dy = p.y - o.cy;
  const u = dx * c + dy * s, v = -dx * s + dy * c;
  return (u * u) / (o.a * o.a) + (v * v) / (o.b * o.b) <= 1 + 1e-9;
}

// One club's spread from its points: the oval (null under MIN_OVAL shots),
// which points are wild, and the counts the page shows.
export function clubSpread(points) {
  const n = points.length;
  const floor = wildFloor(points[0]?.usual);
  const fx = fences(points.map((p) => p.x), floor), fy = fences(points.map((p) => p.y), floor);
  const wild = points.map((p) => !!((fx && (p.x < fx[0] || p.x > fx[1])) || (fy && (p.y < fy[0] || p.y > fy[1]))));
  const usual = points.filter((_, j) => !wild[j]);
  const oval = n >= MIN_OVAL && usual.length >= 4 ? ovalFor(usual) : null;
  const aimedPts = points.filter((p) => p.aimed);
  return {
    n, oval, wild, wildN: wild.filter(Boolean).length,
    inside: oval ? points.filter((p) => inOval(oval, p)).length : 0,
    right: points.filter((p) => p.x > 0).length, left: points.filter((p) => p.x < 0).length,
    long: points.filter((p) => p.y > 0).length, short: points.filter((p) => p.y < 0).length,
    aimed: aimedPts.length,
    aimedLong: aimedPts.filter((p) => p.y > 0).length, aimedShort: aimedPts.filter((p) => p.y < 0).length,
    usual: points[0]?.usual ?? null,
    rounds: new Set(points.map((p) => p.i)).size,
  };
}

// Golf's families of club, for the drawing: driver and woods, hybrids,
// irons, wedges (and anything else).
export function clubFamily(club) {
  if (/^(dr|driver|1w|\d+w)$/i.test(club)) return 'wood';
  if (/^\d+h$/i.test(club)) return 'hybrid';
  if (/^\d+i$/i.test(club)) return 'iron';
  if (/^(pw|gw|aw|sw|lw|gap|\d\d°)$/i.test(club)) return 'wedge';
  return 'other';
}

// Every club in the spread, longest first: [{ club, family, points, ...clubSpread }].
// `bag` (the bag setting) breaks ties between clubs that go the same distance.
export function bagSpread(points, bag = []) {
  const by = new Map();
  for (const p of points) {
    if (!by.has(p.club)) by.set(p.club, []);
    by.get(p.club).push(p);
  }
  const rank = (c) => { const k = bag.indexOf(c); return k < 0 ? 99 : k; };
  return [...by].map(([club, pts]) => ({ club, family: clubFamily(club), points: pts, ...clubSpread(pts) }))
    .sort((a, b) => b.usual - a.usual || rank(a.club) - rank(b.club));
}

// The straightest and widest clubs for their length (half the oval's width
// over the club's usual distance), from clubs with an oval: { straight, wide },
// or null with fewer than two.
export function straightest(clubs) {
  const list = clubs.filter((c) => c.oval && c.usual > 0).map((c) => ({ c, k: c.oval.halfW / c.usual }));
  if (list.length < 2) return null;
  list.sort((a, b) => a.k - b.k);
  return { straight: list[0].c, wide: list.at(-1).c };
}

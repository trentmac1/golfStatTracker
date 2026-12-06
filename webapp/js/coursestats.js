// Stats for one course across every round played there, for the home
// screen: nine averages, best and worst holes, lowest rounds and highlight
// shots. Pure functions over derived rounds (deriveRound), so they can be
// tested in Node.
import { ninesOf, nineLabel, baseHoleN, isRepeat } from './stats.js';
import { distance } from './geo.js';

const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const pct = (a, b) => (b ? Math.round((100 * a) / b) : null);

// Where a course is: its centre, else the middle of its greens and tees.
export function courseCentre(course) {
  if (course?.centre?.lat != null) return course.centre;
  const pts = (course?.holes ?? []).flatMap((h) => [h.green, h.tee]).filter((p) => p?.lat != null);
  if (!pts.length) return null;
  return { lat: avg(pts.map((p) => p.lat)), lon: avg(pts.map((p) => p.lon)) };
}

// Courses nearest first, each with km away (null when it has no location).
export function byDistance(courses, pos) {
  return courses.map((c) => {
    const ctr = pos ? courseCentre(c) : null;
    return { course: c, km: ctr ? distance(pos, ctr) / 1000 : null };
  }).sort((a, b) => (a.km ?? 1e9) - (b.km ?? 1e9) || a.course.name.localeCompare(b.course.name));
}

// The course for the home screen: the home course if one is set, else the
// nearest one with a location, else the course played most, else the first.
export function pickHomeCourse(courses, { homeId = null, pos = null, rounds = [] } = {}) {
  if (!courses.length) return { course: null, why: 'none' };
  const home = homeId && courses.find((c) => c.id === homeId);
  if (home) return { course: home, why: 'home' };
  if (pos) {
    const near = byDistance(courses, pos)[0];
    if (near.km != null) return { course: near.course, why: 'nearest', km: near.km };
  }
  const plays = new Map();
  for (const r of rounds) plays.set(r.courseId, (plays.get(r.courseId) ?? 0) + 1);
  const most = [...courses].sort((a, b) => (plays.get(b.id) ?? 0) - (plays.get(a.id) ?? 0) || a.name.localeCompare(b.name))[0];
  return { course: most, why: plays.get(most.id) ? 'most-played' : 'first' };
}

// `items` are { round, r } for rounds at this course (r from deriveRound).
export function courseStats(course, items) {
  const played = items.filter((x) => x.r.holesPlayed > 0);
  const nines = ninesOf(course);
  const nineOf = new Map(nines.flatMap((nine, i) => nine.map((n) => [n, i])));

  // ---- each nine: rounds where all nine holes were finished ----
  // A nine played twice in one round counts twice.
  const nineSamples = nines.map(() => []);
  for (const { round, r } of played) {
    const passes = new Map();
    for (const dh of r.holes) {
      const i = nineOf.get(baseHoleN(dh.hole));
      if (i == null) continue;
      const key = `${i}${isRepeat(dh.hole) ? 'r' : ''}`;
      if (!passes.has(key)) passes.set(key, { i, holes: [] });
      passes.get(key).holes.push(dh);
    }
    for (const { i, holes } of passes.values()) {
      if (holes.length !== nines[i].length || !holes.every((h) => h.complete)) continue;
      const score = holes.reduce((a, h) => a + h.score, 0);
      const par = holes.reduce((a, h) => a + h.par, 0);
      nineSamples[i].push({ score, toPar: score - par, round });
    }
  }
  const nineStats = nines.map((nine, i) => {
    const s = nineSamples[i];
    const best = [...s].sort((a, b) => a.score - b.score)[0] ?? null;
    return {
      label: nineLabel(nine), holes: nine, rounds: s.length,
      par: nine.reduce((a, n) => a + (course.holes[n - 1]?.par ?? 0), 0),
      avgScore: avg(s.map((x) => x.score)), avgToPar: avg(s.map((x) => x.toPar)),
      best: best && { score: best.score, toPar: best.toPar, roundId: best.round.id, date: best.round.date },
    };
  });

  // ---- each hole: average to par ----
  const plays = new Map(); // base hole n -> [{ round, dh }]
  for (const { round, r } of played) for (const dh of r.holes) {
    if (!dh.complete || dh.score == null) continue;
    const n = baseHoleN(dh.hole);
    if (!plays.has(n)) plays.set(n, []);
    plays.get(n).push({ round, dh });
  }
  const holeStats = course.holes.map((h) => {
    const p = plays.get(h.n) ?? [];
    return { n: h.n, par: h.par, plays: p.length, avgScore: avg(p.map((x) => x.dh.score)), avgToPar: avg(p.map((x) => x.dh.toPar)), list: p };
  });
  // Holes played only once don't count for best and worst once others have
  // been played three times or more: one lucky birdie isn't a best hole.
  const most = Math.max(0, ...holeStats.map((h) => h.plays));
  const minPlays = most >= 3 ? 2 : 1;
  const ranked = holeStats.filter((h) => h.plays >= minPlays);
  const recent = (a, b) => b.round.date.localeCompare(a.round.date);
  const pickPlay = (list, better) => [...list].sort((a, b) =>
    (b.dh.shots.length > 0) - (a.dh.shots.length > 0) || better(a.dh.toPar, b.dh.toPar) || recent(a, b))[0];
  const holeSummary = (h, which) => {
    if (!h) return null;
    const play = pickPlay(h.list, which === 'best' ? (a, b) => a - b : (a, b) => b - a);
    return { n: h.n, par: h.par, plays: h.plays, avgScore: h.avgScore, avgToPar: h.avgToPar,
      play: play && { roundId: play.round.id, date: play.round.date, hole: play.dh.hole, score: play.dh.score, toPar: play.dh.toPar, shots: play.dh.shots.length } };
  };
  const bestHole = [...ranked].sort((a, b) => a.avgToPar - b.avgToPar || b.plays - a.plays || a.n - b.n)[0];
  const worstHole = [...ranked].sort((a, b) => b.avgToPar - a.avgToPar || b.plays - a.plays || a.n - b.n)[0];
  const sameHole = bestHole && worstHole && bestHole.n === worstHole.n;

  // ---- whole rounds ----
  const full = played.filter((x) => x.r.holesPlayed === x.r.holes.length);
  const lowest = (len) => {
    const list = full.filter((x) => x.r.holes.length === len).sort((a, b) => a.r.toPar - b.r.toPar || a.r.score - b.r.score || recent(a, b));
    const x = list[0];
    return x ? { score: x.r.score, toPar: x.r.toPar, roundId: x.round.id, date: x.round.date, count: list.length,
      avgScore: avg(list.map((y) => y.r.score)), avgToPar: avg(list.map((y) => y.r.toPar)) } : null;
  };

  // ---- totals over every finished hole ----
  const sumR = (f) => played.reduce((a, x) => a + (f(x.r) ?? 0), 0);
  const allHoles = played.flatMap((x) => x.r.holes.filter((h) => h.complete && h.score != null));
  const dist = { eagle: 0, birdie: 0, par: 0, bogey: 0, double: 0 };
  for (const h of allHoles) {
    dist[h.toPar <= -2 ? 'eagle' : h.toPar === -1 ? 'birdie' : h.toPar === 0 ? 'par' : h.toPar === 1 ? 'bogey' : 'double'] += 1;
  }
  const parAvg = (p) => avg(allHoles.filter((h) => h.par === p).map((h) => h.score));
  const puttHoles = sumR((r) => r.puttHoles);
  const drives = played.map((x) => x.r.drivingDistance).filter((v) => v != null);

  return {
    rounds: played.length,
    holes: allHoles.length,
    nines: nineStats,
    holeStats: holeStats.map(({ list, ...h }) => h),
    bestHole: holeSummary(bestHole, 'best'),
    worstHole: sameHole ? null : holeSummary(worstHole, 'worst'),
    lowest18: lowest(18),
    lowest9: lowest(9),
    avgToParPerHole: avg(allHoles.map((h) => h.toPar)),
    scoreDist: dist,
    avgByPar: { 3: parAvg(3), 4: parAvg(4), 5: parAvg(5) },
    fairwayPct: pct(sumR((r) => r.fairwaysHit), sumR((r) => r.fairwayChances)),
    girPct: pct(sumR((r) => r.gir), sumR((r) => r.girChances)),
    scramblePct: pct(sumR((r) => r.scrambles), sumR((r) => r.scrambleChances)),
    puttsPerHole: puttHoles ? sumR((r) => r.putts) / puttHoles : null,
    threePutts: sumR((r) => r.threePutts),
    drivingDistance: avg(drives),
    highlights: highlights(played),
  };
}

export const LONG_GREEN = 60; // m: a green hit from at least this far is a highlight
export const LONG_PUTT = 3;   // m (first-putt buttons: 2–4 m and longer)

// The best moments at the course, each pointing at the round and hole it
// happened on so the screen can draw it. Empty when there's nothing to show.
export function highlights(items) {
  const best = new Map();
  const offer = (kind, value, x, dh, extra = {}) => {
    const cur = best.get(kind);
    if (cur && (cur.value > value || (cur.value === value && cur.date >= x.round.date))) return;
    best.set(kind, { kind, value, roundId: x.round.id, date: x.round.date, hole: dh.hole, par: dh.par, score: dh.score, toPar: dh.toPar, ...extra });
  };
  for (const x of items) for (const dh of x.r.holes) {
    if (!dh.complete) continue;
    // Longest shot that finished on the green (a measured finish, not the green-centre guess).
    for (const s of dh.shots) {
      if (s.approach && s.onGreen && s.dist >= LONG_GREEN && s.endKind !== 'green-centre' && !s.penalty) {
        offer('longGreen', Math.round(s.dist), x, dh, { club: s.club ?? null });
      }
    }
    // Longest putt holed: the first putt on a one-putt hole.
    if (dh.putts === 1 && dh.proximity >= LONG_PUTT) offer('longPutt', Math.round(dh.proximity * 10) / 10, x, dh);
    // Holed from off the green: no putts after a shot.
    if (dh.putts === 0 && dh.shots.length && dh.score != null) {
      const last = dh.shots.at(-1);
      offer('holeOut', last.dist ? Math.round(last.dist) : 0, x, dh, { club: last.club ?? null });
    }
    // Lowest score against par on a hole (birdie or better).
    if (dh.toPar != null && dh.toPar <= -1) offer('lowScore', -dh.toPar, x, dh);
    // Longest drive that counts for driving distance.
    const d = dh.shots[0];
    if (d?.isTee && dh.par >= 4 && d.dist && d.endKind === 'shot' && !d.penalty && !d.mishit && !d.noDist) {
      offer('longDrive', Math.round(d.dist), x, dh, { club: d.club ?? null });
    }
  }
  return ['lowScore', 'holeOut', 'longGreen', 'longPutt', 'longDrive'].map((k) => best.get(k)).filter(Boolean);
}

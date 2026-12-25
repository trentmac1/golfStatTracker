// Personal bests for a round (0.29.0): what a round did better than every
// round before it on the phone, for the round's finish (views/finish.js).
// Pure: no DOM or storage.
//
// An item is { round, r, course } (r: deriveRound). Only rounds dated before
// this one count, so opening an old round's finish later shows what it was
// at the time. Most bests need a few earlier rounds to compare with (one
// lucky round isn't a record); a hole in one, an eagle or a chip-in shows
// whatever came before.
import { baseHoleN } from './stats.js';
import { distance } from './geo.js';

// Scores to break in a whole round, by its length (the lowest one broken for
// the first time is the milestone).
export const MILESTONES = { 18: [120, 110, 100, 90, 80, 70], 9: [60, 55, 50, 45, 40, 35] };
// Earlier rounds needed before a best counts.
export const MIN_EARLIER = 3;
// The most shown.
export const MAX_BESTS = 5;

const full = (x) => x.r.holesPlayed > 0 && x.r.holesPlayed === x.r.holes.length;
const done = (x) => x.r.holes.filter((h) => h.complete && h.score != null);
const lenOf = (x) => x.r.holes.length;

// "1st", "2nd", "3rd", "11th", "22nd".
export function nth(n) {
  const v = Math.abs(n) % 100;
  const s = v >= 11 && v <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[v % 10] ?? 'th');
  return `${n}${s}`;
}
// A course's name without "Golf Club" and the like, for "at Pine Rivers".
export function placeName(name) {
  const s = String(name ?? '').trim();
  const t = s.replace(/\s+(golf\s+(and|&)\s+country\s+club|golf\s+(club|course|links|resort)|country\s+club|g\.?c\.?)$/i, '').trim();
  return t || s;
}
// "12 Nov", with the year when it isn't the year of `ref`.
export function shortDate(iso, ref = null) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const r = ref ? new Date(ref) : null;
  const year = r && !Number.isNaN(r.getTime()) && r.getFullYear() !== d.getFullYear();
  return d.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) });
}
const toParText = (v) => (v === 0 ? 'level par' : `${Math.abs(v)} ${v < 0 ? 'under' : 'over'} par`);
const toParShort = (v) => (v === 0 ? 'E' : v > 0 ? `+${v}` : `−${-v}`);
const SCORE_WORD = { '-3': 'an albatross', '-2': 'an eagle', '-1': 'a birdie', 0: 'a par', 1: 'a bogey', 2: 'a double bogey' };
const scoreWord = (tp) => SCORE_WORD[String(tp)] ?? (tp < -3 ? 'a condor' : `${tp} over par`);
const metres = (v, dp = 0) => `${v.toFixed(dp)} m`;

// Where an earlier round was, for a "beating …" line: "at Pine Rivers, 12 Nov"
// or "here on 12 Nov" when it was at the same course.
function where(x, item) {
  const when = shortDate(x.round.date, item.round.date);
  if (x.round.courseId === item.round.courseId) return `here on ${when}`;
  const place = placeName(x.course?.name);
  return place ? `at ${place}, ${when}` : `on ${when}`;
}

// ---------- what a round holds ----------
// The longest drive that counts for driving distance (as on the Stats page).
function drives(x) {
  const out = [];
  for (const dh of x.r.holes) {
    if (!dh.complete) continue;
    const d = dh.shots[0];
    if (d?.isTee && dh.par >= 4 && d.dist && d.endKind === 'shot' && !d.penalty && !d.mishit && !d.noDist) out.push({ dist: d.dist, hole: dh.hole, club: d.club ?? null });
  }
  return out;
}
// Putts holed with one stroke, with the putt's length (the putt tray's first putt).
const holedPutts = (x) => done(x).filter((h) => h.putts === 1 && h.proximity != null).map((h) => ({ len: h.proximity, hole: h.hole }));
// Holed from off the green: no putts after a shot (not a hole in one).
function holeOuts(x) {
  return done(x).filter((h) => h.putts === 0 && h.shots.length && h.score > 1).map((h) => {
    const last = h.shots.at(-1);
    const from = h.green && last?.start ? distance(last.start, h.green) : last?.dist ?? null;
    return { hole: h.hole, from, club: last?.club ?? null };
  });
}
// The longest run of holes at par or better, in the order played: { len, from, to }.
export function parRun(holes) {
  let best = { len: 0, from: null, to: null }, len = 0, from = null;
  for (const h of holes) {
    if (h.complete && h.toPar != null && h.toPar <= 0) {
      if (!len) from = h.hole;
      len += 1;
      if (len > best.len) best = { len, from, to: h.hole };
    } else len = 0;
  }
  return best;
}
// Nines played whole, in the order played: { key, label, score, par }.
export function ninesOf(x) {
  const out = [];
  const hs = x.r.holes;
  for (let i = 0; i + 9 <= hs.length; i += 9) {
    const nine = hs.slice(i, i + 9);
    if (!nine.every((h) => h.complete && h.score != null)) continue;
    const ns = nine.map((h) => baseHoleN(h.hole));
    const a = Math.min(...ns), b = Math.max(...ns);
    const label = a === 1 && b === 9 ? 'front nine' : a === 10 && b === 18 ? 'back nine' : `nine, holes ${a} to ${b}`;
    out.push({ key: `${x.round.courseId}|${ns.join(',')}`, label, score: nine.reduce((s, h) => s + h.score, 0), par: nine.reduce((s, h) => s + h.par, 0) });
  }
  return out;
}
const layoutKey = (x) => `${x.round.courseId}|${x.r.holes.map((h) => baseHoleN(h.hole)).join(',')}`;
const birdies = (x) => done(x).filter((h) => h.toPar <= -1).length;
const minBy = (list, f) => list.reduce((b, x) => (b == null || f(x) < f(b) ? x : b), null);
const maxBy = (list, f) => list.reduce((b, x) => (b == null || f(x) > f(b) ? x : b), null);

// ---------- the bests ----------
// Each: { kind, tier ('gold' a record, 'silver' worth a mention), rank,
// title, detail, short and value (the honour board's line), icon, glyph (a
// number or word on the medal, if any), hole }.
export function personalBests(item, others = []) {
  const { round, r } = item;
  if (!r?.holesPlayed) return [];
  const earlier = others.filter((x) => x.round.id !== round.id && x.r?.holesPlayed && String(x.round.date) < String(round.date));
  const out = [];
  const add = (b) => out.push({ tier: 'gold', glyph: null, hole: null, ...b });
  const len = lenOf(item);
  const isFull = full(item);
  const sameLen = earlier.filter((x) => full(x) && lenOf(x) === len);
  const course = item.course ?? {};
  const holeInfo = (n) => course.holes?.find((h) => h.n === baseHoleN(n)) ?? null;

  // ---- holes ----
  for (const h of done(item)) {
    if (h.score === 1) {
      const m = holeInfo(h.hole)?.metres;
      add({ kind: 'ace', rank: 100, title: 'Hole in one', detail: `On the ${nth(baseHoleN(h.hole))}, a par ${h.par}${m ? ` of ${Math.round(m)} m` : ''}.`, short: 'HOLE IN ONE', value: nth(baseHoleN(h.hole)).toUpperCase(), icon: 'ace', hole: h.hole });
    }
  }
  const eagles = done(item).filter((h) => h.toPar <= -2 && h.score > 1);
  if (eagles.length) {
    const h = minBy(eagles, (x) => x.toPar);
    const before = earlier.some((x) => done(x).some((y) => y.toPar <= -2 && y.score > 1));
    const first = !before && earlier.length >= MIN_EARLIER;
    const word = h.toPar <= -3 ? 'Albatross' : 'Eagle';
    add({ kind: 'eagle', rank: first ? 66 : 52, tier: first ? 'gold' : 'silver', title: first ? `Your first ${word.toLowerCase()}` : `${word} on the ${nth(baseHoleN(h.hole))}`,
      detail: `${first ? `On the ${nth(baseHoleN(h.hole))}: ` : ''}a ${h.score} on the par ${h.par}${eagles.length > 1 ? `, and ${eagles.length - 1} more` : ''}.`,
      short: word.toUpperCase(), value: nth(baseHoleN(h.hole)).toUpperCase(), icon: 'eagle', glyph: toParShort(h.toPar), hole: h.hole });
  }
  const outs = holeOuts(item);
  if (outs.length) {
    const h = maxBy(outs, (x) => x.from ?? 0);
    const before = earlier.some((x) => holeOuts(x).length);
    const first = !before && earlier.length >= MIN_EARLIER;
    const chip = h.from == null || h.from <= 45;
    const what = chip ? 'Chipped in' : `Holed out from ${Math.round(h.from)} m`;
    add({ kind: 'holeout', rank: first ? 54 : 44, tier: first ? 'gold' : 'silver', title: `${what} on the ${nth(baseHoleN(h.hole))}`,
      detail: `${first ? 'Your first from off the green' : 'From off the green'}${h.from != null && chip ? `, ${Math.round(h.from)} m out` : ''}${h.club ? ` with the ${h.club}` : ''}.`,
      short: chip ? 'CHIP-IN' : 'HOLED OUT', value: nth(baseHoleN(h.hole)).toUpperCase(), icon: 'holeout', hole: h.hole });
  }

  // ---- the round's score: the first under a milestone, the best to par,
  // the lowest here; only the strongest one shows, the rest go in its line ----
  if (isFull && MILESTONES[len]) {
    const low = minBy(sameLen, (x) => x.r.score);
    const notes = [];
    const bestTp = minBy(sameLen, (x) => x.r.toPar);
    const isBest = sameLen.length >= MIN_EARLIER - 1 && bestTp && r.toPar < bestTp.r.toPar;
    const here = sameLen.filter((x) => layoutKey(x) === layoutKey(item));
    const hereLow = minBy(here, (x) => x.r.score);
    const isLowHere = here.length >= MIN_EARLIER - 1 && r.score < hereLow.r.score;
    // A milestone: the lowest mark broken for the first time.
    const mark = sameLen.length >= MIN_EARLIER
      ? [...MILESTONES[len]].reverse().find((t) => r.score < t && !sameLen.some((x) => x.r.score < t)) : null;
    const parFirst = sameLen.length >= MIN_EARLIER && r.toPar <= 0 && !sameLen.some((x) => x.r.toPar <= 0);
    if (mark) {
      if (isBest) notes.push('your best round yet');
      else if (isLowHere) notes.push(`your lowest at ${placeName(course.name) || 'this course'}`);
      add({ kind: 'milestone', rank: 90, title: `First round under ${mark}`, detail: `${r.score}${low ? `. Your best before was ${low.r.score}, ${where(low, item)}` : ''}${notes.length ? `. Also ${notes.join(' and ')}` : ''}.`,
        short: `UNDER ${mark}`, value: String(r.score), icon: 'milestone', glyph: String(mark) });
    } else if (parFirst) {
      add({ kind: 'par', rank: 88, title: 'First round at par or better', detail: `${r.score}, ${toParText(r.toPar)}.`, short: 'PAR OR BETTER', value: toParShort(r.toPar), icon: 'milestone', glyph: 'E' });
    } else if (isBest) {
      if (isLowHere) notes.push(`your lowest at ${placeName(course.name) || 'this course'}`);
      add({ kind: 'best', rank: 80, title: 'Your best round', detail: `${toParText(r.toPar)}, beating ${toParShort(bestTp.r.toPar)} ${where(bestTp, item)}${notes.length ? `. Also ${notes.join(' and ')}` : ''}.`,
        short: 'BEST ROUND', value: toParShort(r.toPar), icon: 'trophy' });
    } else if (isLowHere) {
      const name = placeName(course.name);
      add({ kind: 'course', rank: 70, title: name ? `Your lowest at ${name}` : 'Your lowest here', detail: `${r.score}, beating ${hereLow.r.score} on ${shortDate(hereLow.round.date, round.date)}${here.length > 1 ? ` (${here.length} rounds before)` : ''}.`,
        short: 'LOWEST HERE', value: String(r.score), icon: 'flag', glyph: String(r.score) });
    } else if (sameLen.length >= MIN_EARLIER && bestTp && r.toPar === bestTp.r.toPar) {
      add({ kind: 'equal', rank: 20, tier: 'silver', title: 'Equals your best round', detail: `${toParText(r.toPar)}, as ${where(bestTp, item)}.`, short: 'EQUAL BEST', value: toParShort(r.toPar), icon: 'trophy' });
    }
  }
  // The best nine here (when the round itself isn't a record).
  if (!out.some((b) => ['milestone', 'par', 'best', 'course'].includes(b.kind))) {
    const nines = ninesOf(item);
    let pick = null;
    for (const n of nines) {
      const prev = earlier.flatMap((x) => ninesOf(x).filter((y) => y.key === n.key));
      if (prev.length < MIN_EARLIER - 1) continue;
      const low = Math.min(...prev.map((y) => y.score));
      if (n.score < low && (!pick || n.score - n.par < pick.n.score - pick.n.par)) pick = { n, low, count: prev.length };
    }
    if (pick) {
      add({ kind: 'nine', rank: 42, title: `Your best ${pick.n.label}`, detail: `${pick.n.score} at ${placeName(course.name) || 'this course'}, beating ${pick.low} (${pick.count} played before).`,
        short: pick.n.label.startsWith('front') ? 'FRONT NINE' : pick.n.label.startsWith('back') ? 'BACK NINE' : 'BEST NINE', value: String(pick.n.score), icon: 'nine', glyph: '9' });
    }
  }

  // ---- shots ----
  const myDrive = maxBy(drives(item), (d) => d.dist);
  const oldDrives = earlier.flatMap(drives);
  if (myDrive && oldDrives.length >= 10) {
    const prev = Math.max(...oldDrives.map((d) => d.dist));
    if (Math.round(myDrive.dist) > Math.round(prev)) {
      add({ kind: 'drive', rank: 60, title: `Longest drive: ${metres(myDrive.dist)}`, detail: `On the ${nth(baseHoleN(myDrive.hole))}${myDrive.club ? ` with the ${myDrive.club}` : ''}, beating ${metres(prev)}.`,
        short: 'LONGEST DRIVE', value: `${Math.round(myDrive.dist)} M`, icon: 'drive', glyph: String(Math.round(myDrive.dist)), hole: myDrive.hole });
    }
  }
  const myPutt = maxBy(holedPutts(item), (p) => p.len);
  const oldPutts = earlier.flatMap(holedPutts);
  if (myPutt && myPutt.len >= 4 && oldPutts.length >= 5) {
    const prev = Math.max(...oldPutts.map((p) => p.len));
    if (Math.round(myPutt.len * 10) > Math.round(prev * 10)) {
      add({ kind: 'putt', rank: 56, title: `Longest putt holed: ${metres(myPutt.len, 1)}`, detail: `On the ${nth(baseHoleN(myPutt.hole))}, beating ${metres(prev, 1)}.`,
        short: 'LONGEST PUTT', value: `${myPutt.len.toFixed(1)} M`, icon: 'putt', glyph: myPutt.len.toFixed(1), hole: myPutt.hole });
    }
  }

  // ---- whole-round counts (full rounds of the same length) ----
  if (isFull) {
    const putted = (x) => x.r.puttHoles === x.r.holesPlayed;
    const withPutts = sameLen.filter(putted);
    if (putted(item) && withPutts.length >= MIN_EARLIER) {
      const fewest = minBy(withPutts, (x) => x.r.putts);
      if (r.putts < fewest.r.putts) add({ kind: 'putts', rank: 50, title: `Fewest putts: ${r.putts}`, detail: `Beating ${fewest.r.putts}, ${where(fewest, item)}.`, short: 'FEWEST PUTTS', value: String(r.putts), icon: 'putter', glyph: String(r.putts) });
      if (len === 18 && r.threePutts === 0 && withPutts.every((x) => x.r.threePutts > 0)) {
        add({ kind: 'nothree', rank: 28, title: 'No three-putts', detail: `Your first ${len}-hole round without one.`, short: 'NO 3-PUTTS', value: '0', icon: 'putter', glyph: '0' });
      }
    }
    if (sameLen.length >= MIN_EARLIER) {
      const b = birdies(item), most = Math.max(...sameLen.map(birdies));
      if (b >= 2 && b > most) add({ kind: 'birdies', rank: 46, title: `Most birdies: ${b}`, detail: `In one round, beating ${most}.`, short: 'BIRDIES', value: String(b), icon: 'bird', glyph: String(b) });
      const gir = sameLen.filter((x) => x.r.girChances >= x.r.holesPlayed - 1);
      if (r.girChances >= r.holesPlayed - 1 && gir.length >= MIN_EARLIER) {
        const g = Math.max(...gir.map((x) => x.r.gir));
        if (r.gir > g && r.gir >= 3) add({ kind: 'gir', rank: 34, title: `Most greens in regulation: ${r.gir}`, detail: `Of ${r.girChances}, beating ${g}.`, short: 'GREENS', value: String(r.gir), icon: 'green', glyph: String(r.gir) });
      }
      const fw = sameLen.filter((x) => x.r.fairwayChances >= 3);
      if (r.fairwayChances >= 3 && fw.length >= MIN_EARLIER) {
        const f = Math.max(...fw.map((x) => x.r.fairwaysHit));
        if (r.fairwaysHit > f) add({ kind: 'fairways', rank: 32, title: `Most fairways: ${r.fairwaysHit}`, detail: `Of ${r.fairwayChances}, beating ${f}.`, short: 'FAIRWAYS', value: String(r.fairwaysHit), icon: 'fairway', glyph: String(r.fairwaysHit) });
      }
    }
  }
  if (earlier.length >= MIN_EARLIER) {
    const run = parRun(item.r.holes);
    const prev = Math.max(0, ...earlier.map((x) => parRun(x.r.holes).len));
    if (run.len >= 4 && run.len > prev) {
      add({ kind: 'run', rank: 30, title: `${run.len} holes in a row at par or better`, detail: `The ${nth(baseHoleN(run.from))} to the ${nth(baseHoleN(run.to))}, your longest run, beating ${prev}.`, short: 'PAR RUN', value: String(run.len), icon: 'run', glyph: String(run.len) });
    }
  }
  // Your best on a hole you've played often here (not one already above
  // for an eagle or a hole-out).
  let hb = null;
  const shown = new Set(out.map((b) => b.hole).filter((n) => n != null));
  for (const h of done(item)) {
    if (h.score <= 1 || shown.has(h.hole)) continue;
    const n = baseHoleN(h.hole);
    const prev = earlier.filter((x) => x.round.courseId === round.courseId)
      .flatMap((x) => done(x).filter((y) => baseHoleN(y.hole) === n));
    if (prev.length < 4) continue;
    const low = Math.min(...prev.map((y) => y.score));
    if (h.score < low && (!hb || prev.length > hb.count || (prev.length === hb.count && h.toPar < hb.h.toPar))) hb = { h, count: prev.length, low };
  }
  if (hb) {
    const { h } = hb, tp = h.toPar;
    const first = tp <= 0 ? `Your first ${scoreWord(tp).replace(/^an? /, '')} there` : 'Your best there';
    add({ kind: 'hole', rank: 38, title: `Best ever on the ${nth(baseHoleN(h.hole))}`, detail: `${scoreWord(tp)[0].toUpperCase()}${scoreWord(tp).slice(1)} (${h.score}). ${first} in ${hb.count + 1} plays.`,
      short: `${nth(baseHoleN(h.hole)).toUpperCase()} HOLE`, value: String(h.score), icon: 'flag', glyph: String(baseHoleN(h.hole)), hole: h.hole });
  }

  return out.sort((a, b) => b.rank - a.rank).slice(0, MAX_BESTS);
}

// ---------- the round against your usual ----------
// One line on how the round went, for under the card: a record score (or a
// hole in one), or the score to par against the average of your last 10
// whole rounds of the same length (3 or more needed), or the best of the
// bests, or nothing.
// The bests that say how the round went (the rest go in the bests list only).
const ROUND_BESTS = ['ace', 'milestone', 'par', 'best', 'course'];
export function verdict(item, others = [], bests = null) {
  const top = (bests ?? personalBests(item, others))[0];
  if (top && top.tier === 'gold' && ROUND_BESTS.includes(top.kind)) return { kind: 'best', text: top.title };
  if (!full(item)) return null;
  const len = lenOf(item);
  const prev = others.filter((x) => x.round.id !== item.round.id && full(x) && lenOf(x) === len && String(x.round.date) < String(item.round.date))
    .sort((a, b) => String(a.round.date).localeCompare(String(b.round.date))).slice(-10);
  if (prev.length < MIN_EARLIER) return top ? { kind: 'best', text: top.title } : null;
  const avg = prev.reduce((s, x) => s + x.r.toPar, 0) / prev.length;
  const d = item.r.toPar - avg;
  const n = Math.round(Math.abs(d));
  const text = n === 0 ? 'Right on your average' : d < 0 ? `${n} ${n === 1 ? 'shot' : 'shots'} better than your average` : `${n} ${n === 1 ? 'shot' : 'shots'} worse than your average`;
  return { kind: n === 0 ? 'same' : d < 0 ? 'better' : 'worse', text, avg, rounds: prev.length };
}

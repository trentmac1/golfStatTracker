// What to practise after a round (0.29.0): where the round's shots went
// against your usual game, in plain words, and one thing to practise with a
// drill, for the round's finish (views/finish.js). Pure: no DOM or storage.
//
// Shots are scored with strokes gained (sg.js: the tour baseline) and split
// into parts of the game: tee shots, approaches by distance, bunker shots,
// chips and pitches, and putts by first putt length (putts only where the
// putt tray gave the length). "Your usual" is what each part gains or loses
// per shot over your last 20 rounds before this one, so the round is held
// against your own game, not a tour pro's: a part that lost 2.4 shots more
// than usual is what cost you today. With too few rounds to know your usual,
// the round is held against a tour pro instead; with no shots marked, the
// plain counts (putts, three-putts, greens, fairways, penalties) against
// your average.
import { holeSG, expected } from './sg.js';
import { COMPARE_STATS, compareStat } from './compare.js';

// The four parts of the game the bars show.
export const CATS = [['tee', 'Off the tee'], ['approach', 'Approach'], ['around', 'Around the green'], ['putting', 'Putting']];

// Each part: its category, a name for the card, what it is in a sentence
// ("Your … cost you"), and which shots or putts it holds.
export const PARTS = [
  { k: 'tee', cat: 'tee', label: 'Tee shots', say: 'tee shots' },
  { k: 'a45', cat: 'approach', label: 'Approaches from 45 to 100 m', say: 'approaches from 45 to 100 m', lo: 0, hi: 100 },
  { k: 'a100', cat: 'approach', label: 'Approaches from 100 to 150 m', say: 'approaches from 100 to 150 m', lo: 100, hi: 150 },
  { k: 'a150', cat: 'approach', label: 'Approaches from 150 m', say: 'approaches from 150 m and more', lo: 150, hi: Infinity },
  { k: 'sand', cat: 'around', label: 'Bunker shots', say: 'bunker shots' },
  { k: 'chip', cat: 'around', label: 'Chips and pitches', say: 'chips and pitches' },
  { k: 'p0', cat: 'putting', label: 'Putts under 2 m', say: 'putts under 2 m', lo: 0, hi: 2 },
  { k: 'p2', cat: 'putting', label: 'Putts from 2 to 4 m', say: 'putts from 2 to 4 m', lo: 2, hi: 4 },
  { k: 'p4', cat: 'putting', label: 'Putts from 4 to 7 m', say: 'putts from 4 to 7 m', lo: 4, hi: 7 },
  { k: 'p7', cat: 'putting', label: 'Long putts, 7 m and more', say: 'putts from 7 m and more', lo: 7, hi: Infinity },
];
export const PART = Object.fromEntries(PARTS.map((p) => [p.k, p]));
// When only a whole part of the game is known, the drill for it.
const CAT_PART = { tee: 'tee', approach: 'a100', around: 'chip', putting: 'p4' };

// A drill for each part: a name and what to do, short enough to remember
// on the practice ground.
export const DRILLS = {
  tee: { name: 'Fairway finder', text: 'On the range, pick two flags about 30 m apart as the edges of a fairway. Hit 10 drives and count how many finish between them.' },
  a45: { name: 'Three wedges', text: 'Hit 5 balls each to 50, 70 and 90 m. Note how far short or long each one finishes, and find the swing for each distance.' },
  a100: { name: 'Ten at the flag', text: 'Hit 10 balls at a flag 120 to 140 m away with the club you would use. Count how many finish within 10 m of it.' },
  a150: { name: 'Middle of the green', text: 'Aim at the middle of a big target 150 m or more away. Hit 10 and count how many finish within 15 m of it.' },
  sand: { name: 'Line in the sand', text: 'Draw a line in the sand and hit 10 shots, taking the sand from the line each time. Then put a ball just ahead of the line and do the same.' },
  chip: { name: 'Up and down', text: 'Drop 10 balls round a practice green, on different lies. Chip and putt each one out and count how many take two or fewer.' },
  p0: { name: 'Circle of balls', text: 'Put 8 balls in a circle 1 m from a hole and hole them all. Once you can, move out to 1.5 m.' },
  p2: { name: 'Clock drill', text: 'Put 6 balls round a hole at 3 m. Hole them all in a row, and start again after a miss.' },
  p4: { name: 'Ladder', text: 'Putt from 4, 5, 6 and 7 m. Try to hole each one, and never finish more than half a metre past.' },
  p7: { name: 'Lag to a circle', text: 'From 10, 15 and 20 m, try to finish every putt inside a circle 1 m round the hole.' },
  safe: { name: 'Play it safe', text: 'Before each tee shot with trouble in reach, pick the target that keeps the ball in play, even if it leaves a longer shot in.' },
};

// How many rounds make "your usual", and how many shots a part needs there
// (and today) before it's compared. Smaller swings than LINE shots aren't
// worth a sentence.
export const USUAL_ROUNDS = 20;
export const MIN_USUAL = { part: 8, cat: 12 };
export const MIN_ROUNDS = 3;
export const LINE = 0.8;

const zero = () => ({ sg: 0, n: 0, hit: 0, of: 0 });
const partOf = (s) => {
  if (s.category === 'tee') return 'tee';
  if (s.category === 'around') return s.lie === 'sand' || s.lie === 'bunker' ? 'sand' : 'chip';
  return s.from < 100 ? 'a45' : s.from < 150 ? 'a100' : 'a150';
};
const puttPart = (len) => (len < 2 ? 'p0' : len < 4 ? 'p2' : len < 7 ? 'p4' : 'p7');

// What one round holds: strokes gained and counts for each part and each
// part of the game. hit/of: fairways for tee shots, greens for approaches
// and bunker shots, one-putts for putts.
export function roundParts({ round, r }) {
  const parts = Object.fromEntries(PARTS.map((p) => [p.k, zero()]));
  const cats = Object.fromEntries(CATS.map(([k]) => [k, zero()]));
  let shots = 0, penalties = 0;
  for (const dh of r?.holes ?? []) {
    if (!dh.complete) continue;
    const hs = round?.holes?.[dh.hole] ?? {};
    const sg = holeSG(dh, hs);
    if (sg) {
      for (const s of sg.shots) {
        const k = partOf(s), p = parts[k], c = cats[s.category];
        p.sg += s.sg; p.n += 1; c.sg += s.sg; c.n += 1;
        shots += 1;
        penalties += s.penalty ?? 0;
        if (k === 'tee') { if (dh.fairway) { p.of += 1; if (dh.fairway === 'hit') p.hit += 1; } }
        else if (k !== 'chip') { p.of += 1; if (s.onGreen) p.hit += 1; }
      }
    }
    // Putts, where the putt tray gave the first putt's length.
    const len = hs.firstPutt;
    if ((dh.putts ?? 0) > 0 && Number.isFinite(len) && len > 0) {
      const v = expected('green', len) - dh.putts;
      const p = parts[puttPart(len)];
      p.sg += v; p.n += 1; p.of += 1; if (dh.putts === 1) p.hit += 1;
      cats.putting.sg += v; cats.putting.n += 1;
    }
  }
  return { parts, cats, shots, penalties, any: shots > 0 || cats.putting.n > 0 };
}

// Your usual: the parts summed over rounds (each roundParts output).
export function sumParts(list) {
  const parts = Object.fromEntries(PARTS.map((p) => [p.k, zero()]));
  const cats = Object.fromEntries(CATS.map(([k]) => [k, zero()]));
  for (const x of list) {
    for (const k in parts) for (const f of ['sg', 'n', 'hit', 'of']) parts[k][f] += x.parts[k][f];
    for (const k in cats) for (const f of ['sg', 'n']) cats[k][f] += x.cats[k][f];
  }
  return { parts, cats, rounds: list.length };
}

const r1 = (v) => Math.round(v * 10) / 10;
const shotsWord = (v) => `${Math.abs(r1(v)).toFixed(1)} ${Math.abs(r1(v)) === 1 ? 'shot' : 'shots'}`;
const cap = (s) => s[0].toUpperCase() + s.slice(1);

// What a part's counts say, for after its sentence: "you holed 1 of 6".
function countLine(k, c) {
  if (!c.of) return '';
  if (k === 'tee') return `${c.hit} of ${c.of} found the fairway`;
  if (k.startsWith('p')) return `you holed ${c.hit} of ${c.of}`;
  if (k === 'chip') return '';
  return `${c.hit} of ${c.of} found the green`;
}

// The plan: { mode, bars, lines, focus }.
//   mode   'usual' (against your last rounds), 'tour' (against a tour pro:
//          too few rounds yet), 'counts' (no shots marked: the plain counts
//          against your average) or 'none'
//   bars   for each part of the game: { k, label, v (shots gained, + or −,
//          against your usual or the tour), n } (v null: nothing to show)
//   lines  sentences in plain words: [{ kind: 'lost'|'gained'|'note', text }]
//   focus  what to practise: { k, label, drill: { name, text }, basis }, or null
export function practicePlan(item, others = []) {
  const now = roundParts(item);
  const earlier = others.filter((x) => x.round.id !== item.round.id && String(x.round.date) < String(item.round.date))
    .sort((a, b) => String(a.round.date).localeCompare(String(b.round.date)));
  const history = earlier.map((x) => ({ x, p: roundParts(x) })).filter((y) => y.p.any).slice(-USUAL_ROUNDS);
  if (!now.any) return countsPlan(item, earlier);

  const usual = sumParts(history.map((y) => y.p));
  const lines = [];
  const mode = history.length >= MIN_ROUNDS ? 'usual' : 'tour';
  // Against your usual: what this many shots would usually gain or lose.
  const delta = (cur, base, min) => {
    if (!cur.n) return null;
    if (mode === 'tour') return cur.sg;
    if (base.n < min) return null;
    return cur.sg - (base.sg / base.n) * cur.n;
  };
  // A part of the game against your usual: each of its parts held to what
  // that part usually does (the whole part of the game's rate where a part
  // has too few shots to know), so a bar is the sum of its parts, and a day
  // of long putts isn't held to what your short ones usually do.
  const catDelta = (k) => {
    const cur = now.cats[k], base = usual.cats[k];
    if (!cur.n) return null;
    if (mode === 'tour') return cur.sg;
    if (base.n < MIN_USUAL.cat) return null;
    const rate = base.sg / base.n;
    let exp = 0;
    for (const p of PARTS) {
      if (p.cat !== k) continue;
      const c = now.parts[p.k], b = usual.parts[p.k];
      if (c.n) exp += c.n * (b.n >= MIN_USUAL.part ? b.sg / b.n : rate);
    }
    return cur.sg - exp;
  };
  const bars = CATS.map(([k, label]) => ({ k, label, v: catDelta(k), n: now.cats[k].n }));
  const parts = PARTS.map((p) => ({ ...p, v: delta(now.parts[p.k], usual.parts[p.k], MIN_USUAL.part), c: now.parts[p.k] }))
    .filter((p) => p.v != null && p.c.n >= (mode === 'tour' ? 1 : 2));
  const worst = parts.reduce((b, p) => (b == null || p.v < b.v ? p : b), null);
  const best = parts.reduce((b, p) => (b == null || p.v > b.v ? p : b), null);
  const n = history.length;
  const basis = (k) => {
    const today = now.parts[k].n;
    const what = k.startsWith('p') ? 'putts' : 'shots';
    return mode === 'usual'
      ? `From ${today} ${today === 1 ? what.slice(0, -1) : what} today and ${usual.parts[k].n} in your last ${n} ${n === 1 ? 'round' : 'rounds'}.`
      : `From ${today} ${today === 1 ? what.slice(0, -1) : what} today, against a tour pro. After a few more rounds this is against your own game.`;
  };
  const focusOf = (k, why) => ({ k, label: PART[k].label, drill: DRILLS[k], basis: why ?? basis(k) });

  let focus = null;
  if (mode === 'tour') {
    if (worst && worst.v < 0) {
      const cl = countLine(worst.k, worst.c);
      lines.push({ kind: 'lost', text: `Against a tour pro, your ${worst.say} cost you the most: ${shotsWord(worst.v)}${cl ? `, and ${cl}` : ''}.` });
      focus = focusOf(worst.k);
    }
    if (best && best !== worst && best.v > -0.3) lines.push({ kind: 'gained', text: `Your ${best.say} came closest to a tour pro's${best.v > 0 ? `, ${shotsWord(best.v)} better` : ''}.` });
    return { mode, bars, lines, focus, rounds: n };
  }

  if (worst && worst.v <= -LINE) {
    const cl = countLine(worst.k, worst.c);
    lines.push({ kind: 'lost', text: `Your ${worst.say} cost you ${shotsWord(worst.v)} more than usual${cl ? `: ${cl}` : ''}.` });
    focus = focusOf(worst.k);
  } else {
    // No one part: a whole part of the game, if one lost that much.
    const cat = bars.filter((b) => b.v != null && b.v <= -LINE).sort((a, b) => a.v - b.v)[0];
    if (cat) {
      lines.push({ kind: 'lost', text: `${cat.label} cost you ${shotsWord(cat.v)} more than usual.` });
      // Its part that loses you most, usually.
      const inCat = PARTS.filter((p) => p.cat === cat.k && usual.parts[p.k].n >= MIN_USUAL.part)
        .sort((a, b) => usual.parts[a.k].sg / n - usual.parts[b.k].sg / n)[0];
      const k = inCat?.k ?? CAT_PART[cat.k];
      focus = focusOf(k, `${cat.label} cost you most today; ${PART[k].say} are where it usually goes. From your last ${n} ${n === 1 ? 'round' : 'rounds'}.`);
    }
  }
  if (best && best.v >= LINE && best.k !== worst?.k) {
    lines.push({ kind: 'gained', text: `Your ${best.say} gained ${shotsWord(best.v)} on your usual.` });
  }
  if (!focus) {
    // Nothing cost much more than usual: the part that costs you most
    // against a tour pro, over your last rounds.
    lines.unshift({ kind: 'note', text: 'Nothing cost you much more than usual today.' });
    const k = PARTS.filter((p) => usual.parts[p.k].n >= MIN_USUAL.part)
      .sort((a, b) => usual.parts[a.k].sg - usual.parts[b.k].sg)[0]?.k;
    if (k) {
      const per = Math.abs(usual.parts[k].sg / n);
      focus = focusOf(k, `Over your last ${n} ${n === 1 ? 'round' : 'rounds'}, ${PART[k].say} cost you the most: ${per.toFixed(1)} ${r1(per) === 1 ? 'shot' : 'shots'} a round against a tour pro.`);
    }
  }
  return { mode, bars, lines, focus, rounds: n };
}

// No shots marked and no putt lengths: the plain counts against your average
// over your last 10 rounds, as facts.
const COUNT_FOCUS = { threePutts: 'p7', putts: 'p2', gir: 'a100', fairways: 'tee', scrambling: 'chip', sand: 'sand', penalties: 'safe' };
function countsPlan(item, earlier) {
  const others = earlier.filter((x) => x.r?.holesPlayed).slice(-10);
  const bars = CATS.map(([k, label]) => ({ k, label, v: null, n: 0 }));
  if (others.length < 2 || !item.r?.holesPlayed) return { mode: 'none', bars, lines: [], focus: null, rounds: others.length };
  const { r } = item;
  const rows = [];
  const one = (key, f) => {
    const c = compareStat(COMPARE_STATS[key], item, others);
    if (c && c.verdict === 'worse') rows.push({ key, c, cost: f(c) });
  };
  // A rough cost in shots, only to choose which to say.
  one('penalties', (c) => c.value - c.avg);
  one('threePutts', (c) => c.value - c.avg);
  one('putts', (c) => (c.value - c.avg) * 0.8);
  one('scrambling', (c) => ((c.avg - c.value) / 100) * (r.scrambleChances ?? 0));
  one('gir', (c) => ((c.avg - c.value) / 100) * (r.girChances ?? 0) * 0.5);
  one('fairways', (c) => ((c.avg - c.value) / 100) * (r.fairwayChances ?? 0) * 0.25);
  one('sand', (c) => ((c.avg - c.value) / 100) * (r.sandChances ?? 0));
  const top = rows.sort((a, b) => b.cost - a.cost)[0];
  if (!top || top.cost < 0.5) {
    return { mode: 'counts', bars, lines: [{ kind: 'note', text: 'Nothing stood out against your average today.' }], focus: null, rounds: others.length };
  }
  const { key, c } = top;
  const avg = c.dp ? c.avg.toFixed(1) : Math.round(c.avg);
  const text = {
    penalties: `${r.penalties} penalty ${r.penalties === 1 ? 'shot' : 'shots'}, against ${avg} in a usual round.`,
    threePutts: `${r.threePutts} three-putts, against ${avg} in a usual round.`,
    putts: `${r.putts} putts, against ${avg} in a usual round.`,
    scrambling: `${r.scrambles} of ${r.scrambleChances} saves after missing the green, against ${Math.round(c.avg)}% usually.`,
    gir: `${r.gir} of ${r.girChances} greens in regulation, against ${Math.round(c.avg)}% usually.`,
    fairways: `${r.fairwaysHit} of ${r.fairwayChances} fairways, against ${Math.round(c.avg)}% usually.`,
    sand: `${r.sandSaves} of ${r.sandChances} sand saves, against ${Math.round(c.avg)}% usually.`,
  }[key];
  const k = COUNT_FOCUS[key];
  const label = k === 'safe' ? 'Keeping it in play' : PART[k].label;
  return {
    mode: 'counts', bars, rounds: others.length,
    lines: [{ kind: 'lost', text: cap(text) }],
    focus: { k, label, drill: DRILLS[k], basis: `Against your average over your last ${others.length} rounds. Mark your shots and use the putt tray, and this can say which shots cost you.` },
  };
}

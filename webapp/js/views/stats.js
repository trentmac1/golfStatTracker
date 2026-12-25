// Stats across rounds: trends, averages, club distances and miss pattern.
import * as db from '../db.js';
import { deriveRound, clubDistances, countsForDistance, clubDist, holeFor, holeLabel, puttingByDistance, extraStats, rate } from '../stats.js';
import { DEFAULT_BAG } from '../config.js';
import { roundRating } from './pastround.js';
import { sgSummary, clubReport, CATEGORIES } from '../sg.js';
import { estimate, differential } from '../handicap.js';
import { quantile } from '../geo.js';
import { esc, m, one, signed, fmtDate, sheet, info, titled } from '../ui.js';
import { METRICS, APPROACH, seriesFor, trendNote, approachSplit, clubMetric, clubShots } from '../trends.js';
import { mountStatsFx } from '../statsfx.js';
import { reducedMotion } from '../motion.js';
import { stageHtml, SCENES } from './statsart.js';
import { spreadPoints, clubSpread, bagSpread, straightest } from '../spread.js';
import { rangeSvg, clubPlot, sideways } from './spreadart.js';

// Approach misses, drawn as one green seen from where each shot was hit:
// long is up the page, left is left. Every hole's green is scaled to the drawn
// one, so a ball on the green sits where it was on that green (its centre,
// edge or between), and a miss sits that many metres off the edge.
const MG = { w: 340, h: 380, cx: 170, cy: 190, rx: 58, ry: 64, k: 3.6, x0: 22, y0: 22, x1: 318, y1: 358, inset: 6 };
// Counts round the drawing, by miss bucket: [bucket, x, y, text-anchor, turn].
// Left and right run up the sides so far misses never land on them.
const MG_LABELS = [
  ['long-left', 22, 15, 'start'], ['long', 170, 15, 'middle'], ['long-right', 318, 15, 'end'],
  ['left', 15, 190, 'middle', -90], ['right', 325, 190, 'middle', 90],
  ['short-left', 22, 375, 'start'], ['short', 170, 375, 'middle'], ['short-right', 318, 375, 'end'],
];
const MG_RINGS = [10, 20];

// Where a spot ({ right, long, off, edge }) goes on the drawing, and whether
// it was pulled in from beyond the drawing's edge.
function missPoint(sp) {
  const { cx, cy, rx, ry, k, x0, y0, x1, y1, inset } = MG;
  const dx = sp.off > 0.01 ? sp.right / sp.off : 0;
  const dy = sp.off > 0.01 ? sp.long / sp.off : 0;
  const edge = Math.max(1, sp.edge);
  let x, y;
  if (sp.onGreen) {
    // On the green: the same share of the way out to its edge (kept just inside).
    const f = Math.min(sp.off / edge, 0.9);
    x = cx + rx * f * dx; y = cy - ry * f * dy;
  } else {
    // Off it: the drawn edge, then metres beyond the edge at k pixels a metre
    // (at least a little way out, so it never sits on the green).
    const out = Math.max(1.5, sp.off - edge) * k;
    x = cx + (rx + out) * dx; y = cy - (ry + out) * dy;
  }
  const cx2 = Math.min(x1 - inset, Math.max(x0 + inset, x)), cy2 = Math.min(y1 - inset, Math.max(y0 + inset, y));
  return { x: cx2, y: cy2, far: cx2 !== x || cy2 !== y };
}

function missPlot(spots, missCounts) {
  const { w, h, cx, cy, rx, ry, k, x0, y0, x1, y1 } = MG;
  const rings = MG_RINGS.map((d) => `<ellipse class="mp-ring" cx="${cx}" cy="${cy}" rx="${rx + d * k}" ry="${ry + d * k}"/>
    <text class="mp-ring-t" x="${cx + 4}" y="${cy - ry - d * k + 12}">${d} m</text>`).join('');
  const labels = MG_LABELS.map(([b, x, y, a, turn]) => {
    const c = missCounts[b] ?? 0;
    return `<text class="mp-lab${c ? '' : ' zero'}" x="${x}" y="${y}" text-anchor="${a}" dominant-baseline="middle"${turn ? ` transform="rotate(${turn} ${x} ${y})"` : ''}>${cap(b)} <tspan class="mp-n">${c}</tspan></text>`;
  }).join('');
  // Misses on top of the greens hit; within each, older rounds first so the latest sit on top.
  const dots = [...spots].sort((a, b) => (a.onGreen === b.onGreen ? 0 : a.onGreen ? -1 : 1)).map((sp) => {
    const p = missPoint(sp);
    const what = sp.onGreen ? 'On the green' : `${cap(sp.bucket)}, ${Math.round(sp.off - sp.edge)} m off the green`;
    return `<circle class="mp-dot ${sp.onGreen ? 'hit' : 'miss'}${p.far ? ' far' : ''}" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4.5"><title>Hole ${holeLabel(sp.hole)}: ${what}</title></circle>`;
  }).join('');
  return `<svg class="miss-plot" viewBox="0 0 ${w} ${h}" aria-hidden="true">
    <rect class="mp-bg" x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" rx="12"/>
    ${rings}
    <ellipse class="mp-fringe" cx="${cx}" cy="${cy}" rx="${rx + 4}" ry="${ry + 4}"/>
    <ellipse class="mp-green" cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}"/>
    <line class="mp-pin" x1="${cx}" y1="${cy}" x2="${cx}" y2="${cy - 22}"/><path class="mp-flag" d="M${cx} ${cy - 22} l12 4 l-12 4 z"/>
    ${dots}
    ${labels}
  </svg>`;
}
const cap = (t) => t[0].toUpperCase() + t.slice(1);

// The page's categories, in order: [id, name, line under the name]. Each is a
// section with its own background scene (statsart.js) that the nav jumps to.
const GROUPS = [
  ['scoring', 'Scoring', 'Handicap, scores and where the strokes go'],
  ['tee', 'Off the tee', 'Fairways, distance and what follows'],
  ['approach', 'Approach', 'Greens hit and where the misses finish'],
  ['short', 'Short game', 'Getting up and down'],
  ['putting', 'Putting', 'Putts, pace and what\'s left'],
  ['clubs', 'Clubs', 'How far and how straight each club goes'],
];
// A category's opening: its number, its name (letters that rise in one by
// one; screen readers get the plain name) and a short line.
const letters = (t) => `<span class="sr-only">${esc(t)}</span><span class="ltrs" aria-hidden="true">${[...t].map((c) => `<span class="ltr">${esc(c)}</span>`).join('')}</span>`;
function groupHead(id, info = null) {
  const i = GROUPS.findIndex((g) => g[0] === id);
  const [, name, tag] = GROUPS[i];
  const title = info ? titled('h2', letters(name), info.key, info.html, 'class="grp-title"') : `<h2 class="grp-title">${letters(name)}</h2>`;
  return `<span class="grp-anchor" id="grp-${id}"></span><header class="grp-hero"><div class="grp-hero-in">
    <span class="grp-num">${String(i + 1).padStart(2, '0')}<i class="grp-rule" aria-hidden="true"></i></span>
    ${title}<p class="grp-tag">${tag}</p></div></header>`;
}
const shortDay = (iso) => new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });

// What the backgrounds draw from your rounds: the latest card's first nine,
// average drive, and club distances.
function stageData(items, clubs, drive) {
  const latest = [...items].reverse().find((x) => x.r.holes.filter((h) => h.complete).length >= 9);
  const card = latest ? {
    course: latest.course.name, date: shortDay(latest.round.date),
    holes: latest.r.holes.filter((h) => h.complete).slice(0, 9).map((h) => [Number(holeLabel(h.hole)), h.par, h.score, h.putts]),
  } : null;
  return { card, drive, clubs: clubs.map((c) => [c.club, c.mean]) };
}
// A stat tile that opens its trend (metric: a METRICS key).
const tile = (metric, value, label, sub = '') => `<button class="tile${String(value).includes(' · ') ? ' multi' : ''}" data-metric="${metric}"><b>${value}</b><span>${label}</span>${sub ? `<small>${sub}</small>` : ''}</button>`;

export async function statsView(root) {
  const [rounds, courses, bag] = await Promise.all([db.all('rounds'), db.all('courses'), db.getSetting('bag', DEFAULT_BAG)]);
  const courseById = new Map(courses.map((c) => [c.id, c]));
  const all = [];
  for (const round of rounds.sort((a, b) => a.date.localeCompare(b.date))) {
    const course = courseById.get(round.courseId);
    if (!course) continue;
    const shots = await db.shotsForRound(round.id);
    const r = deriveRound(course, round, shots);
    if (r.holesPlayed) all.push({ round, course, shots, r });
  }
  let range = Number(await db.getSetting('statsRange', 10));
  // The page floats over a stage of moving backgrounds (statsfx.js, statsart.js).
  root.innerHTML = '<div class="fx-stage fx-lean" aria-hidden="true"></div><div class="fx-cap" aria-hidden="true"></div><div class="stats-body"></div>';
  const stage = root.querySelector('.fx-stage'), content = root.querySelector('.stats-body');
  let fx = null, stageKey = '';

  function draw() {
    fx?.before();
    paint();
    if (!content.querySelector('.stats-page')) return;
    if (fx) fx.refresh();
    else fx = mountStatsFx(root, { scenes: SCENES });
  }

  function paint() {
    const items = range ? all.slice(-range) : all;
    if (!items.length) {
      stage.innerHTML = '';
      content.innerHTML = `<section class="page"><header class="page-head"><h1>Stats</h1></header>
        <p class="empty">Stats appear once you've finished a hole. Start a round from the home screen.</p></section>`;
      return;
    }
    const sum = (f) => items.reduce((a, x) => a + (f(x.r) ?? 0), 0);
    const holes = sum((r) => r.holesPlayed);
    const per18 = (v) => (holes ? (v / holes) * 18 : null);
    const ratio = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : '–');
    // Putting stats only over holes with putts entered (typed-in scorecards may have none).
    const puttHoles = sum((r) => r.puttHoles);
    const perPuttHole = (v) => (puttHoles ? (v / puttHoles) * 18 : null);
    const avgOf = (f) => { const v = items.map((x) => f(x.r)).filter((n) => n != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
    const parAvg = (p) => {
      const hs = items.flatMap((x) => x.r.holes.filter((h) => h.complete && h.par === p));
      return hs.length ? hs.reduce((a, h) => a + h.score, 0) / hs.length : null;
    };
    // Putting by first putt length, pooled over the holes of these rounds.
    const putting = puttingByDistance(items.flatMap((x) => x.r.holes));
    const m1 = (v) => (v == null ? '–' : `${v.toFixed(1)} m`);
    const pc = (v) => (v == null ? '–' : `${v}%`);
    const missCounts = {};
    for (const x of items) for (const [k, v] of Object.entries(x.r.missCounts)) missCounts[k] = (missCounts[k] ?? 0) + v;
    const hits = sum((r) => r.approachHits);
    const fw = { left: sum((r) => r.fairwayMisses.left), right: sum((r) => r.fairwayMisses.right), short: sum((r) => r.fairwayMisses.short) };
    const clubs = clubDistances(items.flatMap((x) => x.r.holes))
      .sort((a, b) => (bag.indexOf(a.club) + 1 || 99) - (bag.indexOf(b.club) + 1 || 99));

    // Trend: to-par per 18 holes, so 9-hole rounds compare fairly.
    const trend = items.map((x) => ({ v: (x.r.toPar / x.r.holesPlayed) * 18, x }));
    // The axis runs from a few strokes below the lowest round to just above the
    // highest, taking in par only when the rounds come near it. Bars grow from
    // par when it's on the chart, otherwise from the bottom.
    const vals = trend.map((t) => t.v);
    let lo = Math.floor(Math.min(...vals)) - 3;
    let hi = Math.max(Math.ceil(Math.max(...vals)) + 1, lo + 6);
    if (hi < 0) hi = 0;
    const W = 320, H = 120, bw = Math.min(W / Math.max(trend.length, 1), 32);
    const top = 16, bottom = H - 18; // room above and below the bars for the axis numbers
    const y = (v) => top + ((hi - v) / (hi - lo)) * (bottom - top);
    const base = Math.min(hi, Math.max(lo, 0));
    const bars = trend.map((t, i) => {
      const y1 = y(Math.max(t.v, base)), y2 = y(Math.min(t.v, base));
      return `<rect x="${i * bw + bw * 0.18}" y="${y1}" width="${bw * 0.64}" height="${Math.max(y2 - y1, 1)}" class="${t.v > 0 ? 'over' : 'under'} ${t.v >= base ? 'up' : 'dn'}"><title>${fmtDate(t.x.round.date)}: ${signed(Math.round(t.v))} per 18</title></rect>`;
    }).join('');
    const axisText = (v) => signed(v).replace('-', '−');

    const misses = Object.values(missCounts).reduce((a, b) => a + b, 0);
    const approaches = misses + hits;
    const topMiss = Object.entries(missCounts).sort((a, b) => b[1] - a[1])[0];
    const spots = items.flatMap((x) => x.r.approachSpots ?? []);
    const unplaced = approaches - spots.length;
    const missGrid = missPlot(spots, missCounts);
    // ---------- handicap estimate ----------
    // Rounds the player removed from the handicap estimate (round screen) don't count.
    const hcItems = items.filter((x) => !x.round.noHandicap);
    const hcRounds = hcItems.map((x) => ({
      ...roundRating(x.round, x.course),
      holes: x.r.holes.map((h) => ({ par: h.par, si: holeFor(x.course, h.hole)?.si ?? null, score: h.complete ? h.score : null })),
    }));
    const hc = estimate(hcRounds);
    const noRating = [...new Set(hcItems.filter((x) => { const t = roundRating(x.round, x.course); return !t.rating || !t.slope; }).map((x) => x.course))];
    const hcNote = hc.index != null
      ? `Best ${hc.used} of ${hc.of} score differentials${hc.of < hcItems.length ? ' (most recent 20)' : ''}.`
      : hc.usable ? `Needs 3 rated rounds: ${3 - hc.usable} more to go.`
      : 'Needs rounds of 14 or more holes on a course with its rating and slope entered.';
    const nineHole = hcItems.filter((x) => x.r.holes.length <= 13).length;
    const removed = items.length - hcItems.length;
    const hcRemoved = removed ? `<p>${removed} round${removed === 1 ? ' is' : 's are'} left out because ${removed === 1 ? 'it was' : 'they were'} removed from the handicap estimate on the round screen.</p>` : '';
    const hcNine = nineHole ? `<p>${nineHole} 9-hole round${nineHole === 1 ? ' isn\'t' : 's aren\'t'} counted in the handicap estimate yet.</p>` : '';
    const hcInfo = `<p>The handicap estimate is the average of your best score differentials from your most recent 20 rated rounds, World Handicap System method. It's an estimate, not an official Golf Australia handicap. A differential is what a round would count as towards a handicap.</p>
      <p>Rounds count when they have 14 or more holes on a course with its rating and slope entered.</p>${hcNine}${hcRemoved}`;
    const hcMissing = noRating.length
      ? `<p class="note warn-note">Add the rating and slope for ${noRating.map((c) => `<a href="#/course/${c.id}">${esc(c.name)}</a>`).join(', ')} (on the scorecard) so ${noRating.length === 1 ? 'its rounds count' : 'their rounds count'}.</p>` : '';

    // ---------- strokes gained ----------
    const sg = sgSummary(items.flatMap((x) => x.r.holes.map((dh) => [dh, x.round.holes?.[dh.hole]])));
    const sgPer18 = (v) => (sg.holes ? (v / sg.holes) * 18 : 0);
    const sgRows = CATEGORIES.map(([k, label]) => ({ k, label, v: sgPer18(sg.by[k]) }));
    const sgMax = Math.max(1, ...sgRows.map((r) => Math.abs(r.v)));
    const worst = [...sgRows].sort((a, b) => a.v - b.v)[0];
    const best = [...sgRows].sort((a, b) => b.v - a.v)[0];
    // Zero sits in the middle only when there are both gains and losses.
    const anyGain = sgRows.some((r) => r.v > 0.05);
    const anyLoss = sgRows.some((r) => r.v < -0.05);
    const zero = anyGain && anyLoss ? 50 : anyGain ? 0 : 100;
    const sgBars = sgRows.map((r) => {
      const room = r.v < 0 ? zero : 100 - zero;
      const w = (Math.abs(r.v) / sgMax) * room;
      return `<button class="sg-row" data-metric="sg-${r.k}" title="${r.label}: ${r.v.toFixed(1)} strokes per round">
        <span class="sg-label">${r.label}</span>
        <span class="sg-track" style="--zero:${zero}%"><i class="sg-bar ${r.v < 0 ? 'loss' : 'gain'}" style="${r.v < 0 ? `right:${100 - zero}%;width:${w}%` : `left:${zero}%;width:${w}%`}"></i></span>
        <b class="sg-val">${r.v > 0 ? '+' : r.v < 0 ? '−' : ''}${Math.abs(r.v).toFixed(1)}</b></button>`;
    }).join('');

    // ---------- clubs to work on ----------
    const clubsSg = clubReport(sg.shots).filter((c) => c.enough);
    const avgPerShot = sg.shots.length ? sg.shots.reduce((a, x) => a + x.sg, 0) / sg.shots.length : 0;
    const workOn = clubsSg.filter((c) => c.perShot < avgPerShot).slice(0, 3);
    const strongest = [...clubsSg].reverse().find((c) => c.perShot >= avgPerShot);
    const why = (c) => [
      `${Math.abs(c.perShot).toFixed(2)} strokes lost per shot`,
      c.mishitPct >= 25 ? `${c.mishitPct}% mishit` : '',
      c.penalties ? `${c.penalties} penalt${c.penalties === 1 ? 'y' : 'ies'}` : '',
      c.topMiss ? `misses ${c.topMiss}` : '',
    ].filter(Boolean).join(' · ');


    // ---------- more stats ----------
    const ex = extraStats(items.map((x) => x.r.holes));
    const rateText = (c) => (c.of ? `${Math.round(rate(c))}%` : '–');
    // Several rates in one tile: "75 · 82 · 79%", with – for any that has none.
    const rates = (cs) => (cs.some((c) => c.of) ? `${cs.map((c) => (c.of ? Math.round(rate(c)) : '–')).join(' · ')}%` : '–');
    const perPutt18 = (v) => (ex.puttHoles ? (v / ex.puttHoles) * 18 : null);
    const mix18 = (k) => (ex.holes ? ((ex.mix[k] + (k === 'birdie' ? ex.mix.eagle : 0)) / ex.holes) * 18 : null);
    const full = items.filter((x) => x.r.holes.length >= 18 && x.r.holesPlayed >= 18);
    // Best 18: closest to par (lowest to par), so courses with different pars compare
    // fairly; a tie goes to the lower score, then the more recent round.
    const bestRound = full.length ? full.reduce((a, x) => (x.r.toPar < a.r.toPar || (x.r.toPar === a.r.toPar && x.r.score <= a.r.score) ? x : a)) : null;
    const parTo = (p) => { const v = parAvg(p); return v == null ? '' : `${signed(Math.round((v - p) * 10) / 10)}`.replace('-', '−'); };
    const sgVal = (k) => (sg.holes ? sgPer18(sg.by[k]) : null);
    const sgText = (v) => (v == null ? '–' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}`);
    const sgTile = (k) => tile(`sg-${k}`, sgText(sgVal(k)), 'Strokes gained', 'per 18, against a tour pro');
    const approachRows = ex.approach.map((b) => ({ ...b, pct: b.shots ? Math.round((100 * b.green) / b.shots) : null,
      prox: b.prox.length ? b.prox.reduce((x, y) => x + y, 0) / b.prox.length : null }));
    const approachShots = approachRows.reduce((x, b) => x + b.shots, 0);

    const tapInfo = info('stats-tap', 'Tap a stat to see how it has changed over these rounds.');
    const data = stageData(items, clubs, avgOf((r) => r.drivingDistance));
    const key = JSON.stringify(data);
    if (key !== stageKey) { stageKey = key; stage.innerHTML = stageHtml(data); }
    content.innerHTML = `
    <section class="page stats-page">
      <header class="page-head"><h1>Stats</h1>
        <div class="seg small" role="group" aria-label="Rounds included">
          ${[[5, 'Last 5'], [10, 'Last 10'], [0, 'All']].map(([v, t]) => `<button data-range="${v}" class="${range === v ? 'on' : ''}">${t}</button>`).join('')}
        </div>
        <p class="sub">${items.length} ${items.length === 1 ? 'round' : 'rounds'}, ${holes} holes${tapInfo.btn}</p>
      </header>
      ${tapInfo.body}
      <nav class="stat-nav" aria-label="Stat categories">
        <span class="nav-pill" aria-hidden="true"></span>
        ${GROUPS.map(([id, label]) => `<button data-jump="${id}">${label}</button>`).join('')}
      </nav>

      <section class="grp" data-grp="scoring">
      ${groupHead('scoring', { key: 'stats-hc', html: hcInfo })}
      <button class="hc-card" data-metric="hcDiff">
        <div class="hc-num">${hc.index != null ? `<b>${hc.index.toFixed(1)}</b><span>Handicap estimate</span>`
          : hc.usable ? `<b>${hc.diffs.at(-1).toFixed(1)}</b><span>Latest differential</span>` : '<b class="none">–</b><span>Handicap estimate</span>'}</div>
        <p>${hcNote}</p>
      </button>
      ${hcMissing}

      <h3>Score to par, per 18</h3>
      <svg class="trend tappable" data-metric="toPar" viewBox="0 0 ${W} ${H}" role="img" aria-label="Score to par by round">
        <line x1="0" x2="${W}" y1="${y(base)}" y2="${y(base)}" class="axis"/>${bars}
        <text x="${W - 3}" y="12" class="axis-t end">${axisText(hi)}</text><text x="${W - 3}" y="${H - 4}" class="axis-t end">${axisText(lo)}</text>
      </svg>
      <div class="tiles">
        ${tile('toPar', signed(Math.round(per18(sum((r) => r.toPar)))), 'Avg to par', 'per 18 holes')}
        ${tile('scoreAvg', one(per18(sum((r) => r.score))), 'Scoring average', 'strokes per 18 holes')}
        ${bestRound ? `<a class="tile" href="#/round/${bestRound.round.id}/card"><b>${signed(bestRound.r.toPar).replace('-', '−')}</b><span>Best 18</span><small>${bestRound.r.score} · ${esc(bestRound.course.name)} · ${fmtDate(bestRound.round.date)}</small></a>`
          : '<div class="tile"><b>–</b><span>Best 18</span><small>needs a full 18-hole round</small></div>'}
        ${tile('parAvg', `${one(parAvg(3))} · ${one(parAvg(4))} · ${one(parAvg(5))}`, 'Par 3 · 4 · 5', [3, 4, 5].map(parTo).filter(Boolean).length ? `average score, to par ${[3, 4, 5].map((p) => parTo(p) || '–').join(' · ')}` : 'average score')}
        ${tile('bounceBack', rateText(ex.bounce), 'Bounce back', ex.bounce.of ? `par or better after a bogey+, ${ex.bounce.made} of ${ex.bounce.of}` : 'par or better after a bogey+')}
        ${tile('penalties', one(per18(sum((r) => r.penalties))), 'Penalties', 'per 18')}
      </div>
      <h3>Score mix, per 18</h3>
      <button class="score-mix tappable" data-metric="scoreMix">${[['birdie', 'Birdie+'], ['par', 'Par'], ['bogey', 'Bogey'], ['double', 'Double+']]
        .map(([k, label]) => `<span class="${k}"><b>${one(mix18(k))}</b>${label}</span>`).join('')}</button>

      ${titled('h3', 'Where you gain and lose strokes', 'stats-sg', 'Per round, against a PGA Tour player from the same spots (Broadie baseline), so every area will show a loss. Compare the areas with each other: the biggest bar is where you give away the most. Putting uses your first putt length from the putt tray, otherwise an estimate from where your ball sat on the green.')}
      ${sg.holes ? `
      <div class="sg-chart" role="table" aria-label="Strokes gained per round by area against a tour pro">${sgBars}
        <div class="sg-axis"><span></span><span class="sg-axis-mid">${zero === 100 ? '<i>← Strokes lost</i><i>0</i>' : zero === 0 ? '<i>0</i><i>Strokes gained →</i>' : '<i>Lost</i><i>0</i><i>Gained</i>'}</span><span></span></div>
      </div>
      ${worst ? `<p class="note">Biggest gap: <b>${worst.label}</b> (${Math.abs(worst.v).toFixed(1)} per round). Closest to tour: <b>${best.label}</b>.</p>` : ''}`
        : '<p class="empty">Strokes gained needs finished holes with a green set and every shot marked.</p>'}
      </section>

      <section class="grp" data-grp="tee">
      ${groupHead('tee')}
      <div class="tiles">
        ${tile('fairways', ratio(sum((r) => r.fairwaysHit), sum((r) => r.fairwayChances)), 'Fairways', `L ${fw.left} · R ${fw.right} · Short ${fw.short}`)}
        ${tile('driving', avgOf((r) => r.drivingDistance) ? `${m(avgOf((r) => r.drivingDistance))} m` : '–', 'Driving distance', 'average, par 4s and 5s')}
        ${tile('longestDrive', ex.longestDrive ? `${m(ex.longestDrive)} m` : '–', 'Longest drive')}
        ${tile('girAfterTee', rates([ex.girFromFairway, ex.girFromMiss]), 'GIR after the tee shot', 'fairway hit · fairway missed')}
        ${sgTile('tee')}
      </div>
      </section>

      <section class="grp" data-grp="approach">
      ${groupHead('approach')}
      <div class="tiles">
        ${tile('gir', ratio(sum((r) => r.gir), sum((r) => r.girChances)), 'Greens in reg.')}
        ${tile('girByPar', rates([3, 4, 5].map((p) => ex.girByPar[p])), 'GIR, par 3 · 4 · 5')}
        ${tile('proximity', avgOf((r) => r.proximity) != null ? `${m(avgOf((r) => r.proximity))} m` : '–', 'Approach proximity', 'first putt length')}
        ${tile('approachGreen', approaches ? `${Math.round((100 * hits) / approaches)}%` : '–', 'Approaches on the green', approaches ? `${hits} of ${approaches}` : '')}
        ${sgTile('approach')}
      </div>
      ${titled('h3', 'By distance', 'stats-appdist', 'Shots aimed at the green from 40 m or more, by how far from the green they were hit. <b>First putt</b> is the average first putt length after greens hit from that distance.')}
      ${approachShots ? `
      <table class="putt-table">
        <thead><tr><th>Hit from</th><th>Shots</th><th>On green</th><th>First putt</th></tr></thead>
        <tbody>${approachRows.map((b) => `
          <tr${b.shots ? '' : ' class="none"'}><th>${b.label}</th><td>${b.shots}</td><td>${b.pct == null ? '–' : `${b.pct}%`}</td><td>${b.prox == null ? '–' : `${b.prox.toFixed(1)} m`}</td></tr>`).join('')}
        </tbody>
      </table>`
        : '<p class="empty">Needs shots marked with a green set on the hole.</p>'}
      ${titled('h3', 'Approach misses', 'stats-miss', `Shots aimed at the green, seen from where each was hit, so long is past the flag and left is left of your line. Each green is drawn the same size: a ball on the green sits where it finished on that hole's green, and a miss sits as far off the edge as it finished (rings every 10 m).${unplaced ? ` ${unplaced} approach${unplaced === 1 ? '' : 'es'} with no spot marked (a green hit with no ball or first putt placed) ${unplaced === 1 ? 'is' : 'are'} counted but not drawn.` : ''} Tap the green to see the trend.`)}
      ${approaches ? `
      <div class="miss-grid tappable" data-metric="approach" role="img" aria-label="Where approach shots finished: ${hits} on the green, ${misses} missed${topMiss ? `, most often ${topMiss[0]}` : ''}">${missGrid}
        <p class="mp-key"><span><i class="mp-dot-k hit"></i>On the green ${hits} · ${Math.round((100 * hits) / approaches)}%</span><span><i class="mp-dot-k miss"></i>Missed ${misses}</span>${spots.some((sp) => missPoint(sp).far) ? '<span><i class="mp-dot-k far"></i>Further out</span>' : ''}<span>↑ Line of play</span></p></div>
      <p class="miss-note">${topMiss ? `Most common miss: <b>${cap(topMiss[0])}</b>, ${topMiss[1]} of ${approaches} approaches.` : 'Every approach found the green.'}</p>`
        : '<p class="empty">No approaches recorded yet. Where each one finished comes from the next shot you mark, or the first putt you place in <b>Putts on the green</b>.</p>'}
      </section>

      <section class="grp" data-grp="short">
      ${groupHead('short')}
      <div class="tiles">
        ${tile('scrambling', ratio(sum((r) => r.scrambles), sum((r) => r.scrambleChances)), 'Scrambling', 'par or better after missing the green')}
        ${tile('sand', ratio(sum((r) => r.sandSaves), sum((r) => r.sandChances)), 'Sand saves')}
        ${tile('chipOnePutt', rateText(ex.chipOnePutt), 'Chip and one-putt', ex.chipOnePutt.of ? `${ex.chipOnePutt.made} of ${ex.chipOnePutt.of} holes with a chip` : 'holes with a chip')}
        ${tile('chips', one(per18(sum((r) => r.chips))), 'Chips & pitches', 'per 18')}
        ${tile('chipsPerMiss', ex.missedGreens ? (ex.chipsMissed / ex.missedGreens).toFixed(2) : '–', 'Chips per missed green')}
        ${sgTile('around')}
      </div>
      </section>

      <section class="grp" data-grp="putting">
      ${groupHead('putting')}
      <div class="tiles">
        ${tile('putts', one(perPuttHole(sum((r) => r.putts))), 'Putts', 'per 18')}
        ${tile('puttsPerGir', ex.girHoles ? (ex.girPutts / ex.girHoles).toFixed(2) : '–', 'Putts per GIR')}
        ${tile('onePutts', one(perPutt18(ex.onePutts)), '1-putts', 'per 18')}
        ${tile('threePutts', one(perPuttHole(sum((r) => r.threePutts))), '3-putts', 'per 18')}
        ${tile('puttLeave', m1(putting.leave), 'First putt left', putting.leaveHoles ? `from the hole, ${putting.leaveHoles} missed first putt${putting.leaveHoles === 1 ? '' : 's'}` : 'set putts on the green')}
        ${tile('puttShort', putting.puttMisses ? `${putting.puttShortPct}% short` : '–', 'First putts short or long', putting.puttMisses ? `${putting.puttLongPct}% long · of ${putting.puttMisses} missed` : 'set putts on the green')}
        ${sgTile('putting')}
      </div>
      ${titled('h3', 'By first putt length', 'stats-putt', 'By how far your first putt was from the hole. <b>Left</b> is how close the first putt finished when it missed (from where you hit the second putt); <b>Short</b> is the share of those misses that stopped short of the hole rather than going past, measured along the line from the first putt to the pin. Both come from <b>Putts on the green</b> on the hole screen; drag the pin to the hole and the second putt to where it was played. GPS is good to about 2–3 m, so short distances are rough.')}
      ${putting.total.holes ? `
      <div class="putt-sum">
        <span><b>${m1(putting.leave)}</b>First putt left from the hole</span>
        <span><b>${pc(putting.leaveInside1)}</b>Left inside 1 m</span>
        <span><b>${pc(putting.leaveOutside2)}</b>Left outside 2 m</span>
      </div>
      ${putting.puttMisses ? `
      <div class="sl-wrap tappable" data-metric="puttShort" role="img" aria-label="Missed first putts: ${putting.puttShortPct}% short, ${putting.puttLongPct}% long">
        <div class="sl-bar">${putting.puttShort ? `<i class="s" style="flex:${putting.puttShort}">${putting.puttShortPct}%</i>` : ''}${putting.puttLongN ? `<i class="l" style="flex:${putting.puttLongN}">${putting.puttLongPct}%</i>` : ''}</div>
        <div class="sl-key"><span><b>Short</b> ${putting.puttShort}${putting.puttShortBy != null ? ` · by ${m1(putting.puttShortBy)} on average` : ''}</span><span><b>Long</b> ${putting.puttLongN}${putting.puttLongBy != null ? ` · by ${m1(putting.puttLongBy)} on average` : ''}</span></div>
      </div>` : ''}
      <table class="putt-table">
        <thead><tr><th>First putt</th><th>Holes</th><th>Putts</th><th>1-putt</th><th>3-putt</th><th>Left</th><th>Short</th></tr></thead>
        <tbody>${putting.bands.map((b) => `
          <tr${b.holes ? '' : ' class="none"'}><th>${b.label}</th><td>${b.holes}</td><td>${b.holes ? b.puttsPerHole.toFixed(2) : '–'}</td><td>${pc(b.onePuttPct)}</td><td>${pc(b.threePuttPct)}</td><td>${m1(b.leave)}</td><td>${pc(b.shortPct)}</td></tr>`).join('')}
        </tbody>
        <tfoot><tr><th>All</th><td>${putting.total.holes}</td><td>${putting.total.puttsPerHole.toFixed(2)}</td><td>${pc(putting.total.onePuttPct)}</td><td>${pc(putting.total.threePuttPct)}</td><td>${m1(putting.total.leave)}</td><td>${pc(putting.total.shortPct)}</td></tr></tfoot>
      </table>`
        : `<p class="empty">Putting by distance needs first putt lengths. Open <b>Putts on the green</b> on the hole screen, put the pin where the hole was and check your putts.</p>`}
      </section>

      <section class="grp" data-grp="clubs">
      ${groupHead('clubs')}
      ${titled('h3', 'Shot spread', 'stats-spread', SPREAD_INFO)}
      ${spreadCard(bagSpread(spreadPoints(items), bag))}

      ${titled('h3', 'Clubs to work on', 'stats-workon', `Ranked by strokes lost per shot against the same tour baseline, for clubs with 3 or more shots.${sg.shots.length ? ` Your average across all clubs is ${Math.abs(avgPerShot).toFixed(2)} lost per shot.` : ''}`)}
      ${workOn.length ? `
      <ol class="work-list">${workOn.map((c) => `<li><b>${esc(c.club)}</b><span>${why(c)}</span><small>${c.count} shots</small></li>`).join('')}</ol>
      ${strongest ? `<p class="note">Strongest club: <b>${esc(strongest.club)}</b>, ${strongest.perShot >= 0 ? 'gaining' : 'losing only'} ${Math.abs(strongest.perShot).toFixed(2)} per shot.</p>` : ''}`
        : `<p class="empty">${sg.shots.some((x) => x.club) ? 'Not enough shots per club yet. Clubs need 3 or more tagged shots.' : 'Tag the club on your shots (tap a shot on the hole screen) to see which clubs cost you the most.'}</p>`}

      ${titled('h3', 'Club distances', 'stats-dist', 'Tap a club for its distances over time and to leave shots out (a layup or punch-out, say). Mishits and penalty shots are always left out. Set a shot\'s club by tapping it on the hole screen.<br><br>On courses with heights (Queensland, from the hole maps), each shot counts as it would have gone on the flat: one hit 150 m up a 10 m rise counts as 160 m, one hit 170 m down a 10 m drop as 162 m (1 m per metre up, 0.8 m per metre down). The shot list shows both. The aim circle uses the same distances.')}
      ${clubs.length ? `<p class="club-key"><span><i class="ck-box"></i>middle half of shots</span><span><i class="ck-avg"></i>average</span><span>lowest and highest shots at each end</span></p>
        <ul class="club-list">${clubs.map(clubRow).join('')}</ul>`
        : '<p class="empty">Tap a shot on the hole screen and pick its club to build these.</p>'}
      </section>

    </section>`;
  }

  // Score differential per rated round, using the index the current rounds give.
  function hcMetric(items) {
    const rated = (x) => ({ ...roundRating(x.round, x.course), holes: x.r.holes.map((h) => ({ par: h.par, si: holeFor(x.course, h.hole)?.si ?? null, score: h.complete ? h.score : null })) });
    const idx = estimate(items.filter((x) => !x.round.noHandicap).map(rated)).index;
    return { label: 'Score differential', sub: 'what each round counts as towards a handicap', better: 'down', fmt: (v) => (v == null ? '–' : v.toFixed(1)),
      value: (x) => (x.round.noHandicap ? null : differential(rated(x), idx)?.diff ?? null),
      empty: 'Differentials need rounds of 14 or more holes on a course with its rating and slope entered.' };
  }

  // key: a METRICS key, 'hcDiff', 'approach', or 'club:<club>'.
  function openTrend(key) {
    const body = (d) => {
      const items = range ? all.slice(-range) : all;
      const list = d.querySelector('.trend-rounds');
      const scroll = list?.scrollTop ?? 0;
      d.querySelector('.trend-body').innerHTML = key === 'approach' ? approachBody(items, range)
        : key.startsWith('club:') ? clubBody(key.slice(5), items, range)
        : trendBody(key === 'hcDiff' ? hcMetric(items) : METRICS[key], items, range);
      const after = d.querySelector('.trend-rounds');
      if (after) after.scrollTop = scroll;
    };
    sheet('<div class="trend-body"></div>', (d) => {
      d.classList.add('fx-sheet');
      body(d);
      landSpread(d);
      d.addEventListener('click', async (e) => {
        const dot = e.target.closest('.spr-pt');
        if (dot) { pickShot(d, dot); return; }
        const t = e.target.closest('[data-nodist]');
        if (t) { await toggleNoDist(t.dataset.nodist); draw(); body(d); return; }
        const b = e.target.closest('[data-range]');
        if (!b) return;
        range = Number(b.dataset.range);
        await db.setSetting('statsRange', range);
        draw();
        body(d);
        landSpread(d);
      });
    });
  }

  // Leave a shot out of club distances, or put it back, then re-work that round.
  async function toggleNoDist(id) {
    const x = all.find((it) => it.shots.some((sh) => sh.id === id));
    if (!x) return;
    const raw = x.shots.find((sh) => sh.id === id);
    raw.noDist = !raw.noDist;
    await db.put('shots', raw);
    x.r = deriveRound(x.course, x.round, x.shots);
  }

  root.addEventListener('click', async (e) => {
    const j = e.target.closest('[data-jump]');
    if (j) { root.querySelector(`#grp-${j.dataset.jump}`)?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' }); return; }
    const t = e.target.closest('[data-metric]');
    if (t) { openTrend(t.dataset.metric); return; }
    const c = e.target.closest('[data-club]');
    if (c) { openTrend(`club:${c.dataset.club}`); return; }
    const b = e.target.closest('[data-range]');
    if (!b) return;
    range = Number(b.dataset.range);
    await db.setSetting('statsRange', range);
    draw();
  });
  draw();
  return { destroy() { fx?.destroy(); } };
}

// One club in Club distances: average up top, then its spread from the lowest to
// the highest shot, with the middle half shaded and the average marked.
function clubRow(c) {
  const span = c.max - c.min;
  const at = (v) => (span ? ((v - c.min) / span) * 100 : 50);
  return `<li><button class="club-row" data-club="${esc(c.club)}">
    <span class="cr-top"><b class="cr-club">${esc(c.club)}</b><span class="cr-avg"><b>${m(c.mean)} m</b><small>average · ${c.count} ${c.count === 1 ? 'shot' : 'shots'}</small></span><i class="chev" aria-hidden="true">›</i></span>
    <span class="cr-range">
      <span class="cr-end" title="Lowest">${m(c.min)}</span>
      <span class="cr-bar"><span class="cr-line"></span><span class="cr-iqr" style="left:${at(c.q1)}%;width:${Math.max(2, at(c.q3) - at(c.q1))}%"></span><span class="cr-mean" style="left:${at(c.mean)}%"></span></span>
      <span class="cr-end" title="Highest">${m(c.max)}</span>
    </span>
    <span class="cr-labels"><small>lowest</small><small>${m(c.q1)}–${m(c.q3)} m</small><small>highest</small></span>
  </button></li>`;
}

// ---------- shot spread (0.33.0) ----------
const SPREAD_INFO = 'Where each club\'s full shots finish, seen from above with you on the tee. Each oval sits at the club\'s usual distance and holds 4 in 5 of its shots: as wide as they spread left to right and as deep as they spread long to short, drawn to scale. It leans when the misses do (slices that also come up short, say). Dashed: fewer than 10 shots so far.'
  + '<br><br>Left and right are from the line each shot was hit along: the aim circle if it was up, a target you tapped, the flag for a shot at the green (where you put the pin or pressed the tracker, else the middle of the green), otherwise down the middle of the hole. Long and short are from where it was meant to finish when the club could get there, otherwise from how far the club usually goes.'
  + '<br><br>Counted: the shots that count for club distances, hit from 40 m or more out (chips and putts have their own stats). Wild ones, well away from the rest (a shank or a top), show in the club\'s own sheet but are left out of its oval. A club needs 5 shots for an oval. Tap an oval, or a club under Club distances, for its shots.';
const SHEET_SPREAD_INFO = 'Each dot is a shot, drawn from the spot it was meant to finish (the cross): the aim circle\'s spot, a target you tapped, the flag, or with nothing to aim at, the club\'s usual distance down the middle of the hole. Long is up the page, right is right. The rings are every few metres round the cross.'
  + '<br><br>The oval holds 4 in 5 of the club\'s shots; wild ones (faded) are left out of it. Wide and deep are its size, and on average is where its middle is. Short of the target counts the shots that had a spot to finish at (the aim circle\'s for this club, a target you tapped, or the flag) and could reach it.';
const OVAL_MIN_RANK = 8; // shots a club needs before it's called the straightest or widest

// The straightest and widest clubs for their length, from three or more
// clubs with 8 shots or more; null otherwise.
function rankClubs(clubs) {
  const ok = clubs.filter((c) => c.oval && c.n >= OVAL_MIN_RANK);
  return ok.length >= 3 ? straightest(ok) : null;
}

// Stats › Clubs: every club's oval on a range seen from above.
function spreadCard(clubs) {
  const drawn = clubs.filter((c) => c.oval);
  const few = clubs.filter((c) => !c.oval);
  const fewList = few.map((c) => `${esc(c.club)} (${c.n})`).join(', ');
  if (!drawn.length) {
    return `<p class="empty">${clubs.length ? `A club needs 5 full shots for its spread. So far: ${fewList}.` : 'Shot spread needs full shots with their club set, and where each finished: the next shot, or the ball marked on the green. Tap a shot on the hole screen to set its club.'}</p>`;
  }
  const rank = rankClubs(drawn);
  const thin = drawn.some((c) => c.n < 10);
  const wide = (c) => `${m(2 * c.oval.halfW)} m wide at ${m(c.usual)} m`;
  // Everything about it stays on the glass: words straight on the scene
  // would have the bag's shafts running through them.
  return `<figure class="spr-card"><div class="spr-panel">${rangeSvg(drawn)}</div>
      <figcaption class="spr-cap">Each oval holds 4 in 5 of the club's full shots, to scale${thin ? '; dashed under 10 shots' : ''}. Tap one for its shots.${
  rank ? `<span class="spr-best">Straightest for its length: <b>${esc(rank.straight.club)}</b>, ${wide(rank.straight)}. Widest: <b>${esc(rank.wide.club)}</b>, ${wide(rank.wide)}.</span>` : ''}${
  few.length ? `<span class="spr-few">Not drawn yet (a club needs 5 full shots): ${fewList}.</span>` : ''}</figcaption></figure>`;
}

// A club's sheet: its shots round the spot each was meant to finish, the
// oval's size, and which way it leans. mine: the club's spread points; all:
// every club's (for straightest and widest).
function spreadBlock(club, mine, all) {
  if (!mine.length) return '<p class="empty">No full shots with this club in these rounds: hit from 40 m or more out, with where each finished (the next shot, or the ball marked on the green).</p>';
  const sp = clubSpread(mine);
  const o = sp.oval;
  const chips = [];
  if (o) {
    chips.push(`<span><b>${m(2 * o.halfW)} m</b><small>wide</small></span>`, `<span><b>${m(2 * o.halfH)} m</b><small>deep</small></span>`,
      Math.abs(o.cx) < 0.5 ? '<span><b>On line</b><small>on average</small></span>' : `<span><b>${m(Math.abs(o.cx))} m</b><small>${o.cx > 0 ? 'right' : 'left'} on average</small></span>`);
  }
  if (sp.aimed >= 3) {
    const short = sp.aimedShort >= sp.aimedLong;
    chips.push(`<span><b>${short ? sp.aimedShort : sp.aimedLong} of ${sp.aimed}</b><small>${short ? 'short of' : 'past'} the target</small></span>`);
  }
  const say = [];
  const rank = o && sp.n >= OVAL_MIN_RANK ? rankClubs(bagSpread(all)) : null;
  if (rank?.straight.club === club) say.push('Your straightest club for its length.');
  else if (rank?.wide.club === club) say.push('Your widest club for its length.');
  if (o && sp.n >= OVAL_MIN_RANK && o.a / o.b >= 1.4 && Math.abs(o.angle) > 15 && Math.abs(o.angle) < 75) {
    say.push(o.angle > 0 ? 'It leans: misses right go longer and misses left come up shorter.' : 'It leans: misses left go longer and misses right come up shorter.');
  }
  if (!o) say.push(`An oval needs 5 full shots (${sp.n} so far).`);
  const key = [['safe', 'Fairway or green'], ['off', 'Missed it']];
  if (mine.some((p) => p.landed === 'unknown')) key.push(['unknown', 'No map to tell']);
  if (sp.wildN) key.push(['wild', 'Wild, left out']);
  if (o) key.push(['oval', '4 in 5 shots']);
  return `<div class="spr-panel">${clubPlot(mine, sp)}
      <p class="spr-pick" aria-live="polite">Tap a dot for the shot.</p>
      <p class="spr-key">${key.map(([k, t]) => `<span><i class="spr-k ${k}"></i>${t}</span>`).join('')}</p></div>
    ${chips.length ? `<div class="spr-stats">${chips.join('')}</div>` : ''}
    ${say.length ? `<p class="spr-say">${say.join(' ')}</p>` : ''}`;
}

// A tapped dot: ringed, brought to the top, and what it was said under the
// drawing. Tapped again, it lets go.
function pickShot(d, dot) {
  const was = dot.classList.contains('on');
  d.querySelectorAll('.spr-pt.on').forEach((n) => n.classList.remove('on'));
  const cap = d.querySelector('.spr-pick');
  if (was) { if (cap) cap.textContent = 'Tap a dot for the shot.'; return; }
  dot.classList.add('on');
  dot.parentNode.appendChild(dot);
  if (cap) cap.textContent = dot.dataset.cap;
}

// The sheet's spread as it opens or its rounds change: the oval grows and
// the shots land, oldest first.
function landSpread(d) {
  if (reducedMotion() || !Element.prototype.animate) return;
  const OUT = 'cubic-bezier(.16, 1, .3, 1)';
  d.querySelectorAll('.spr-plot .spr-ov').forEach((n) => n.animate([{ opacity: 0, transform: 'scale(.35)' }, { opacity: 1, transform: 'none' }], { duration: 900, delay: 180, easing: OUT, fill: 'backwards' }));
  const dots = [...d.querySelectorAll('.spr-plot .spr-pt:not(.wild) .spr-dot'), ...d.querySelectorAll('.spr-plot .spr-pt.wild .spr-dot')];
  const step = Math.min(24, 700 / Math.max(1, dots.length));
  dots.forEach((n, j) => n.animate([{ transform: 'scale(0)' }, { transform: 'none' }], { duration: 520, delay: 300 + j * step, easing: 'cubic-bezier(.3, 1.5, .5, 1)', fill: 'backwards' }));
}

const rangeSeg = (range) => `<div class="seg small" role="group" aria-label="Rounds included">
  ${[[5, 'Last 5'], [10, 'Last 10'], [0, 'All']].map(([v, t]) => `<button data-range="${v}" class="${range === v ? 'on' : ''}">${t}</button>`).join('')}</div>`;

const sheetHead = (label, sub, range) => `<h2 class="sheet-title">${esc(label)}</h2>
  ${sub ? `<p class="sheet-sub">${esc(sub)}</p>` : ''}${rangeSeg(range)}`;
const roundName = (x) => `${fmtDate(x.round.date)}<small>${esc(x.course.name)}${x.r.holesPlayed < 18 ? ` · ${x.r.holesPlayed} holes` : ''}</small>`;

// Chart, average key and trend notes for a metric, or null when no round has it.
function chartBlock(metric, items, series = seriesFor(metric, items)) {
  if (!series.some((s) => s.points.length)) return null;
  const isMulti = series.length > 1;
  const notes = series.filter((s) => s.points.length).map((s) => {
    const n = trendNote(metric, s.points);
    return n ? `<p class="sheet-note">${isMulti ? `<b>${esc(s.name)}.</b> ` : ''}${esc(n)}</p>` : '';
  }).join('');
  return `${lineChart(metric, series, items)}${notes}`;
}

// Sheet contents for one stat: title, range selector, line chart, note, and the values by round.
export function trendBody(metric, items, range) {
  const series = seriesFor(metric, items);
  const isMulti = series.length > 1;
  const head = sheetHead(metric.label, metric.sub, range);
  const chart = chartBlock(metric, items, series);
  if (!chart) return `${head}<p class="empty">${esc(metric.empty ?? 'None of these rounds have this stat yet.')}</p>`;
  const rows = [...items.keys()].reverse().map((i) => {
    const vals = series.map((s) => s.points.find((p) => p.i === i)?.v ?? null);
    if (vals.every((v) => v == null)) return '';
    return `<li><span>${roundName(items[i])}</span><b>${vals.map((v) => metric.fmt(v)).join(' · ')}</b></li>`;
  }).join('');
  return `${head}${chart}
    <ul class="trend-rounds">${isMulti ? `<li class="trend-rounds-head"><span>Round</span><b>${series.map((s) => esc(s.name)).join(' · ')}</b></li>` : ''}${rows}</ul>`;
}

// Approach misses: how often the green was hit, and the short/long and left/right
// misses, as shares of each round's approaches.
export function approachBody(items, range) {
  const head = sheetHead('Approach misses', 'Share of each round\'s approaches: shots aimed at the green.', range);
  const charts = Object.values(APPROACH).map((metric) => {
    const c = chartBlock(metric, items);
    return c ? `<h3 class="trend-h">${esc(metric.label)}</h3>${c}` : '';
  }).join('');
  if (!charts) return `${head}<p class="empty">None of these rounds have approaches recorded. Where each one finished comes from the next shot you mark, or the first putt you place in <b>Putts on the green</b>.</p>`;
  const pc = (v) => `${Math.round(v)}%`;
  const rows = [...items.keys()].reverse().map((i) => {
    const a = approachSplit(items[i].r);
    if (!a) return '';
    return `<li><span>${roundName(items[i])}<small>Short ${pc(a.short)} · Long ${pc(a.long)} · Left ${pc(a.left)} · Right ${pc(a.right)}</small></span>
      <b>${pc(a.green)}<small>of ${a.n}</small></b></li>`;
  }).join('');
  return `${head}${charts}
    ${titled('h3', 'By round', 'trend-corners', 'Short and long include the corners (short-left and so on), as do left and right, so a short-left miss counts in both.', 'class="trend-h"')}
    <ul class="trend-rounds"><li class="trend-rounds-head"><span>Round</span><b>On the green</b></li>${rows}</ul>`;
}

// One club: average distance per round, every shot as a dot, and each shot listed
// with a switch to leave it out of club distances.
export function clubBody(club, items, range) {
  const metric = clubMetric(club);
  const head = sheetHead(club, null, range);
  const shots = clubShots(items, club);
  if (!shots.length) return `${head}<p class="empty">${esc(metric.empty)}</p>`;
  const all = spreadPoints(items);
  const mine = all.filter((p) => p.club === club);
  const lateral = new Map(mine.map((p) => [p.shot.id, p.x]));
  const counted = shots.filter((c) => countsForDistance(c.shot)).map((c) => clubDist(c.shot)).sort((a, b) => a - b);
  const q = (p) => quantile(counted, p); // same as the Club distances list
  const summary = counted.length
    ? `<p class="club-sum"><b>${m(counted.reduce((a, b) => a + b, 0) / counted.length)} m</b> average · middle half ${m(q(0.25))}–${m(q(0.75))} m · lowest ${m(counted[0])}, highest ${m(counted.at(-1))} m · ${counted.length} of ${shots.length} shots counted</p>`
    : `<p class="club-sum">All ${shots.length} shots are left out.</p>`;
  const chart = chartBlock(metric, items) ?? '';
  const rows = [...shots].reverse().map(({ x, shot }) => {
    const fixed = shot.mishit ? 'Mishit' : shot.penalty ? 'Penalty' : null;
    const out = !countsForDistance(shot);
    // Uphill or downhill by 1 m or more: what it counts as on the flat.
    const slope = shot.rise != null && Math.abs(shot.rise) >= 1 && shot.flatDist != null
      ? ` · ${shot.rise > 0 ? '↑' : '↓'}${m(Math.abs(shot.rise))} m, ${m(shot.flatDist)} m on the flat` : '';
    // Left or right of its line, unless the result already says which way.
    const side = lateral.has(shot.id) && !/left|right/i.test(shot.result ?? '') ? ` · ${sideways(lateral.get(shot.id))}` : '';
    return `<li class="${out ? 'left-out' : ''}"><span><i class="d">${m(shot.dist)} m</i><small>${shortDate(x.round.date)} · hole ${holeLabel(shot.hole)} · shot ${shot.index + 1}${shot.result ? ` · ${esc(shot.result)}` : ''}${side}${slope}</small></span>
      ${fixed ? `<em class="pill fixed" title="${fixed} shots are always left out">${fixed}</em>`
        : `<button class="pill ${out ? 'off' : 'on'}" data-nodist="${esc(shot.id)}" aria-pressed="${out ? 'false' : 'true'}">${out ? 'Left out' : 'Counted'}</button>`}</li>`;
  }).join('');
  return `${head}
    ${titled('h3', 'Shot spread', 'trend-spread', SHEET_SPREAD_INFO, 'class="trend-h"')}
    ${spreadBlock(club, mine, all)}
    <h3 class="trend-h">Distance</h3><p class="sheet-sub">${esc(metric.sub)}</p>
    ${summary}${chart}
    ${titled('h3', 'Shots', 'trend-counted', 'Tap <b>Counted</b> to leave a shot out of club distances and driving distance (a layup, punch-out or knock-down), and tap again to put it back.', 'class="trend-h"')}
    <ul class="trend-rounds club-shots">${rows}</ul>`;
}

// Line chart: one point per round (oldest left), a dashed line at the average of
// the rounds shown, and the first and last dates on the x axis.
function lineChart(metric, series, items) {
  const W = 340, H = 190, L = 38, R = multiOr(series, 42, 10), T = 12, B = 24;
  const scatter = metric.scatter?.(items) ?? [];
  const vals = [...series.flatMap((s) => s.points.map((p) => p.v)), ...scatter.map((p) => p.v)];
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (metric.zero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
  // Keep a sensible minimum height so flat lines don't get labels like 20% · 20% · 20%.
  const minSpan = metric.minSpan ?? (metric.max === 100 || metric.unit === ' m' ? 10 : 1);
  if (hi - lo < minSpan) { const mid = (hi + lo) / 2; lo = mid - minSpan / 2; hi = mid + minSpan / 2; }
  const span = hi - lo;
  lo -= span * 0.12; hi += span * 0.12;
  if (metric.min != null && lo < metric.min) { hi += metric.min - lo; lo = metric.min; }
  if (metric.max != null && hi > metric.max) { lo = Math.max(metric.min ?? -Infinity, lo - (hi - metric.max)); hi = metric.max; }
  const n = items.length;
  const xAt = (i) => (n === 1 ? L + (W - L - R) / 2 : L + (i / (n - 1)) * (W - L - R));
  const yAt = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const ticks = [lo, (lo + hi) / 2, hi];
  const grid = ticks.map((v) => `<line x1="${L}" x2="${W - R}" y1="${yAt(v)}" y2="${yAt(v)}" class="grid"/>
    <text x="${L - 5}" y="${yAt(v) + 4}" class="axis-t end">${esc(metric.fmt(v))}</text>`).join('');
  const zeroLine = metric.zero && lo < 0 && hi > 0 ? `<line x1="${L}" x2="${W - R}" y1="${yAt(0)}" y2="${yAt(0)}" class="zero"/>` : '';
  const lines = series.map((s, si) => {
    if (!s.points.length) return '';
    const cls = `s${si}`;
    const path = s.points.map((p, j) => `${j ? 'L' : 'M'}${xAt(p.i).toFixed(1)},${yAt(p.v).toFixed(1)}`).join('');
    const avg = s.points.reduce((a, p) => a + p.v, 0) / s.points.length;
    const avgLine = multi(series) ? '' : `<line x1="${L}" x2="${W - R}" y1="${yAt(avg)}" y2="${yAt(avg)}" class="avg"/>`;
    const dots = s.points.map((p) => `<circle cx="${xAt(p.i)}" cy="${yAt(p.v)}" r="${n > 30 ? 2.5 : 4}" class="${cls}"><title>${fmtDate(items[p.i].round.date)}: ${esc(metric.fmt(p.v))}</title></circle>`).join('');
    return `${avgLine}<path d="${path}" class="line ${cls}"/>${dots}`;
  }).join('');
  // Series names beside each line's last point, nudged apart so they don't overlap.
  const tags = multi(series) ? series.map((s, si) => ({ s, si, last: s.points.at(-1) })).filter((t) => t.last)
    .map((t) => ({ ...t, y: yAt(t.last.v) + 4 })).sort((a, b) => a.y - b.y)
    .map((t, k, arr) => { if (k && t.y - arr[k - 1].y < 13) t.y = arr[k - 1].y + 13; return t; })
    .map((t) => `<text x="${xAt(t.last.i) + 7}" y="${t.y}" class="axis-t s-tag s${t.si}">${esc(t.s.name)}</text>`).join('') : '';
  const dates = n > 1
    ? `<text x="${L}" y="${H - 6}" class="axis-t">${shortDate(items[0].round.date)}</text><text x="${W - R}" y="${H - 6}" class="axis-t end">${shortDate(items[n - 1].round.date)}</text>`
    : `<text x="${xAt(0)}" y="${H - 6}" class="axis-t mid">${shortDate(items[0].round.date)}</text>`;
  return `<svg class="tchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(metric.label)} by round">${grid}${zeroLine}${scatter.map((p) => `<circle cx="${xAt(p.i)}" cy="${yAt(p.v)}" r="3" class="scat"/>`).join('')}${lines}${tags}${dates}</svg>${multi(series) ? '' : (() => {
    const pts = series[0].points;
    if (!pts.length) return '';
    return `<p class="tchart-key"><i></i>Average of these rounds: <b>${esc(metric.fmt(pts.reduce((a, p) => a + p.v, 0) / pts.length))}</b></p>`;
  })()}`;
}
const multi = (series) => series.length > 1;
const multiOr = (series, a, b) => (multi(series) ? a : b);
const shortDate = (iso) => new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: '2-digit' });

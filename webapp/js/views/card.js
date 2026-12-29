// A round's own page (0.24.0): its score, conditions, scorecard, holes and
// stats as frosted glass over two scenes (views/cardart.js). At the top, the
// course on the day: the season it was played, and its weather and wind,
// which change in the scene as you set them. Further down, the course from
// above with the round drawn across it hole by hole as you scroll, and
// evening coming on as you read down to the notes. The score counts up, the
// scorecard's scores are written in and ringed one by one, the hole tiles
// trace their shots, and the stats count up (and move to the new values when
// you compare with your average). Motion is cardfx.js; Reduce Motion leaves
// the finished page.
import * as db from '../db.js';
import { deriveRound, layoutLabel, holeLabel, holeFor } from '../stats.js';
import { roundCsv } from '../export.js';
import { sgSummary, CATEGORIES } from '../sg.js';
import { holeGrid } from './review.js';
import { CONDITIONS, setCondition, autoWind } from '../conditions.js';
import { COMPARE_RANGES, baselineItems, compareRound } from '../compare.js';
import { esc, m, one, signed, pctText, toast, confirmSheet, saveFile, scoreClass, info, titled, sheet } from '../ui.js';
import { finishRound } from '../roundend.js';
import { reconcileTrackerShots } from '../trackerround.js';
import { trayFor } from '../puttline.js';
import { seasonOf, courseLat, SEASON_NAMES } from '../roundlist.js';
import { reducedMotion } from '../motion.js';
import { bloom } from './roundsart.js';
import { ICON } from './pagebits.js';
import { cardStageHtml, setWeather, CARD_SCENES } from './cardart.js';
import { mountCardFx, cardOpening } from '../cardfx.js';
import { hasGame, scoreGame } from '../games.js';
import { cardGameHtml, cardGameRows } from './gameui.js';

const signedOne = (v) => { const t = Math.abs(v).toFixed(1); return t === '0.0' ? '0.0' : `${v > 0 ? '+' : '−'}${t}`; };
const VERDICT = { better: 'better', worse: 'worse', same: 'same' };
// A title in letters that rise one by one (whole words kept on a line).
const letters = (t) => `<span class="sr-only">${esc(t)}</span><span class="ltrs" aria-hidden="true">${String(t).split(/(\s+)/).map((w) => (/^\s+$/.test(w) ? ' '
  : `<span class="wd">${[...w].map((c) => `<span class="ltr">${esc(c)}</span>`).join('')}</span>`)).join('')}</span>`;
const tpClass = (v) => (v == null ? '' : v < 0 ? 'under' : v === 0 ? 'even' : 'over');
const MIX = [['u2', 'Eagle+', (v) => v <= -2], ['u', 'Birdie', (v) => v === -1], ['e', 'Par', (v) => v === 0], ['o', 'Bogey', (v) => v === 1], ['o2', 'Double+', (v) => v >= 2]];

// The "vs average" line for a tile: avg text plus better/worse/same.
function cmpLine(c, avgText, own = '') {
  return `${own ? `${own} · ` : ''}avg ${avgText} · <em>${VERDICT[c.verdict]}</em>`;
}
const cmpClass = (c) => (c ? ` cmp cmp-${c.verdict}` : '');

// cmp: compareRound() output when comparing with the average, else null.
export function statTiles(r, cmp = null) {
  const tile = (v, label, sub = '', c = null, avgSub = null) => {
    const line = cmp ? (c ? avgSub(c) : 'nothing to compare') : sub;
    return `<div class="tile${cmp ? cmpClass(c) : ''}"><b>${v}</b><span>${label}</span>${line ? `<small>${line}</small>` : ''}</div>`;
  };
  const pct = (c) => cmpLine(c, `${Math.round(c.avg)}%`, `${Math.round(c.value)}%`);
  const count = (c) => cmpLine(c, c.avg.toFixed(1));
  const metres = (c) => cmpLine(c, `${m(c.avg)} m`);
  const k = (key) => cmp?.[key] ?? null;
  return `
    ${tile(r.fairwayChances ? `${r.fairwaysHit}/${r.fairwayChances}` : '–', 'Fairways', r.fairwayChances ? `L ${r.fairwayMisses.left} · R ${r.fairwayMisses.right} · Short ${r.fairwayMisses.short}` : '', k('fairways'), pct)}
    ${tile(r.girChances ? `${r.gir}/${r.girChances}` : '–', 'Greens in reg.', pctText(r.girPct), k('gir'), pct)}
    ${tile(r.putts || '–', 'Putts', r.puttsPerGir != null ? `${one(r.puttsPerGir)} per GIR` : '', k('putts'), count)}
    ${tile(r.threePutts, '3-putts', '', k('threePutts'), count)}
    ${tile(r.scrambleChances ? `${r.scrambles}/${r.scrambleChances}` : '–', 'Scrambling', '', k('scrambling'), pct)}
    ${tile(r.sandChances ? `${r.sandSaves}/${r.sandChances}` : '–', 'Sand saves', '', k('sand'), pct)}
    ${tile(r.penalties, 'Penalties', '', k('penalties'), count)}
    ${tile(r.chips, 'Chips & pitches', '', k('chips'), count)}
    ${tile(r.drivingDistance != null ? `${m(r.drivingDistance)} m` : '–', 'Driving', r.drivingDistance ? (r.drivingUsesDriverOnly ? 'driver only' : 'all tee shots, par 4–5') : '', k('driving'), metres)}
    ${tile(r.proximity != null ? `${m(r.proximity)} m` : '–', 'Approach proximity', 'first putt length', k('proximity'), metres)}`;
}

function sgBlock(r, round, cmp = null) {
  const sg = sgSummary(r.holes.map((dh) => [dh, round.holes?.[dh.hole]]));
  if (!sg.holes) return '';
  const rows = CATEGORIES.map(([k, label]) => {
    const c = cmp?.[`sg-${k}`] ?? null;
    const line = cmp ? (c ? cmpLine(c, signedOne(c.avg)) : 'nothing to compare') : '';
    return `<div class="tile${cmp ? cmpClass(c) : ''}"><b>${sg.by[k] > 0 ? '+' : sg.by[k] < 0 ? '−' : ''}${Math.abs(sg.by[k]).toFixed(1)}</b><span>${label}</span>${line ? `<small>${line}</small>` : ''}</div>`;
  }).join('');
  return `${titled('h3', 'Strokes gained vs tour', 'card-sg', `Counts holes that are finished, with a green set and shots marked.${cmp ? ' Averages are scaled to the holes counted here.' : ''}`, 'class="cd-h3"')}<div class="tiles">${rows}</div>
    <p class="note">Total ${sg.total.toFixed(1)} over ${sg.holes} of ${r.holesPlayed} holes.</p>`;
}

// Weather, wind and green speed for the round. Tap an option again to clear it.
function conditionsPicker(round) {
  const c = round.conditions ?? {};
  return CONDITIONS.map((g) => `<div class="cond-row"><span>${g.label}</span>
    <div class="seg cond" role="group" aria-label="${g.label}">${g.options.map(([v, t]) => `<button data-cond="${g.key}" data-v="${v}" class="${c[g.key] === v ? 'on' : ''}" aria-pressed="${c[g.key] === v}">${t}</button>`).join('')}</div></div>${g.key === 'wind' && c.windAuto ? `<p class="note cond-auto">From the live wind: ${c.windKmh} km/h average.</p>` : ''}`).join('');
}

// The round at a glance: its score and to par, a bar for each hole (up for
// over par, down for under), how many of each score, and the nines' totals.
function scoreCard(r, round, active, nines) {
  const played = r.holesPlayed;
  const full = played === r.holes.length;
  const done = r.holes.filter((h) => h.complete);
  const wave = r.holes.map((h, i) => {
    const v = h.complete ? Math.max(-3, Math.min(3, h.toPar)) : null;
    const cls = v == null ? 'none' : v < 0 ? 'u' : v === 0 ? 'e' : v === 1 ? 'o' : 'o2';
    return `<i class="w-${cls}${i === 8 && r.holes.length > 9 ? ' turn' : ''}" style="--v:${v == null ? 0 : Math.abs(v)}"><b></b></i>`;
  }).join('');
  const mix = MIX.map(([k, label, f]) => [k, label, done.filter((h) => f(h.toPar)).length]).filter(([, , n]) => n > 0);
  const putts = done.reduce((a, h) => a + (h.putts ?? 0), 0);
  const meta = [
    ...nines.filter((x) => x.sc).map((x) => `${x.label} <b class="cnt">${x.sc}</b>`),
    putts ? `<b class="cnt">${putts}</b> putts` : '',
  ].filter(Boolean);
  const said = played ? `${r.score}, ${r.toPar === 0 ? 'level par' : `${Math.abs(r.toPar)} ${r.toPar < 0 ? 'under' : 'over'} par`}, ${full ? `${played} holes` : `thru ${played}`}` : 'No holes finished yet';
  return `<div class="cd-score" data-fx-id="score" role="group" aria-label="Score: ${esc(said)}">
      <div class="cs-row" aria-hidden="true">
        <div class="cs-main"><small>${active ? 'Score so far' : 'Score'}</small><b class="cs-num cnt">${played ? r.score : '–'}</b></div>
        <div class="cs-side">${played ? `<span class="tp ${tpClass(r.toPar)}">${signed(r.toPar)}</span>` : ''}<small>${played ? (full ? `${played} holes` : `thru ${played}`) : 'No holes finished yet'}</small></div>
      </div>
      ${played ? `<div class="cs-wave${r.holes.length > 18 ? ' long' : ''}" aria-hidden="true">${wave}</div>` : ''}
      ${mix.length ? `<div class="cs-mix">${mix.map(([k, label, n]) => `<span class="m-${k}"><i aria-hidden="true"></i><b>${n}</b> ${label}</span>`).join('')}</div>` : ''}
      ${meta.length ? `<p class="cs-meta">${meta.join('<span aria-hidden="true"> · </span>')}</p>` : ''}
      <p id="totalCmp" class="total-cmp" hidden></p>
      ${round.noHandicap ? '<p class="note hc-out">Removed from the handicap estimate.</p>' : ''}
    </div>`;
}

// Shots the app couldn't place (0.32.0, holeplay.js): each counts once, on
// the likelier hole, and opens on it to choose.
function eitherNote(round, shots) {
  const list = shots.filter((s) => s.maybeHole != null).sort((a, b) => a.time - b.time);
  if (!list.length) return '';
  const at = (t) => new Date(t).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' });
  return `<div class="note cd-note either-note"><p><b>${list.length === 1 ? 'A shot' : `${list.length} shots`} could be either hole.</b> ${list.length === 1 ? 'It counts' : 'Each counts'} once, on the likelier hole. Tap to choose.</p>
    ${list.map((s) => `<a class="either-link" href="#/round/${round.id}/hole/${s.hole}">Hole ${holeLabel(s.hole)} or ${holeLabel(s.maybeHole)}<small>${esc(at(s.time))}</small><i class="chev" aria-hidden="true"></i></a>`).join('')}</div>`;
}

// A finished tracker round through the hole rules again (0.32.0), for
// rounds played before them: each tracker shot goes on the hole the whole
// round points to. Shots put on a hole by hand stay, and none are added or
// taken away (0.35.0): you've already put the round right. What moved is
// listed, with a way to put it all back (those shots then stay where they were).
// Pins on trays you haven't edited go where you bent for the ball (0.36.0).
async function recheck(round, course) {
  if (!(await confirmSheet(`Check that each tracker shot in this round is on the right hole? Shots you put on a hole yourself stay where they are, and none are added or taken away.${round.shortGame ? ' On greens you haven\'t edited, the pin is marked where you bent down for the ball.' : ''}`, 'Check shots', false))) return;
  const bends = () => Object.entries(round.holes ?? {}).filter(([n, hs]) => trayFor(hs, holeFor(course, Number(n))).pinSource === 'bend').length;
  const hadPins = bends();
  const before = new Map((await db.shotsForRound(round.id)).map((s) => [s.id, { hole: s.hole, lie: s.lie ?? null }]));
  const res = await reconcileTrackerShots(round, course, { settled: true });
  const moves = res.moves ?? [];
  const now = new Map((await db.shotsForRound(round.id)).map((s) => [s.id, s]));
  const either = res.either ?? 0, pins = bends() - hadPins;
  const at = (t) => new Date(t).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' });
  const head = moves.length ? `${moves.length} shot${moves.length === 1 ? '' : 's'} moved to another hole.` : 'Every shot was already on the right hole.';
  const eitherText = either ? `<p class="sheet-sub">${either === 1 ? 'One shot' : `${either} shots`} could be either hole. ${either === 1 ? 'It counts' : 'Each counts'} once, on the likelier hole, and ${either === 1 ? 'is' : 'they\'re'} listed at the top of the round to choose.</p>` : '';
  let undone = false;
  await new Promise((resolve) => {
    sheet(`
      <h3 class="sheet-title">Shots checked</h3>
      <p class="sheet-msg">${head}</p>
      ${moves.length ? `<ul class="moved-list">${moves.sort((a, b) => a.time - b.time).map((x) => `<li><b>Hole ${holeLabel(x.from)}</b><i class="chev" aria-hidden="true"></i><b>${holeLabel(x.to)}</b><small>${esc(at(x.time))}${now.get(x.id)?.maybeHole != null ? ' · could be either' : ''}</small></li>`).join('')}</ul>` : ''}
      ${eitherText}
      ${pins > 0 ? `<p class="sheet-sub">The pin is now marked on ${pins === 1 ? 'a hole' : `${pins} holes`}, where you bent down for the ball.</p>` : ''}
      <div class="sheet-row">${moves.length ? '<button class="btn ghost" data-a="undo">Put them back</button>' : ''}<button class="btn primary" data-a="ok">Done</button></div>`,
    (el, close) => {
      el.addEventListener('click', async (e) => {
        const a = e.target.closest('[data-a]')?.dataset.a;
        if (!a) return;
        if (a === 'undo') { undone = true; await putBack(round, before, moves); }
        close();
      });
      el.addEventListener('close', resolve);
    });
  });
  if (undone) toast(moves.length === 1 ? 'Shot put back' : 'Shots put back');
  // The card, tiles and stats as they are now.
  if (moves.length || res.added || res.removed || res.changed || res.holesChanged) window.dispatchEvent(new HashChangeEvent('hashchange'));
}

// Undoes the check's moves: each moved shot goes back to its hole and stays
// there (as if put there by hand), and tee lies go back as they were.
async function putBack(round, before, moves) {
  const ids = new Set(moves.map((x) => x.id));
  for (const s of await db.shotsForRound(round.id)) {
    const b = before.get(s.id);
    if (!b || (!ids.has(s.id) && (s.lie ?? null) === b.lie)) continue;
    await db.update('shots', s.id, (x) => {
      if (ids.has(s.id)) { x.hole = b.hole; x.holeByHand = true; delete x.maybeHole; delete x.holeAuto; }
      if (b.lie == null) delete x.lie; else x.lie = b.lie;
    });
  }
}

export async function cardView(root, { roundId }) {
  const round = await db.get('rounds', roundId);
  if (!round) { root.innerHTML = `<p class="empty">That round isn't on this phone.</p>`; return {}; }
  const course = await db.get('courses', round.courseId);
  const shots = await db.shotsForRound(roundId);
  const r = deriveRound(course, round, shots);
  // The Wind fills itself in from the round's live readings (also for rounds
  // played before it did), unless you've chosen it.
  if (autoWind(round)) await db.put('rounds', round);
  // The game and the other players (0.37.0), scored apart from your own score.
  const game = hasGame(round) ? round.game : null;
  const g = game ? scoreGame(game, course, r.holes.map((d) => d.hole), Object.fromEntries(r.holes.map((d) => [d.hole, d.complete ? d.score : null]))) : null;

  // One table per nine (or one for a 9-hole round). Each score is written in
  // and ringed in turn as the card arrives (--i: its place on the card).
  let cell = 0;
  const half = (from, to, label) => {
    const hs = r.holes.slice(from, to);
    const par = hs.reduce((a, h) => a + h.par, 0);
    const sc = hs.filter((h) => h.complete).reduce((a, h) => a + h.score, 0);
    const pt = hs.filter((h) => h.complete).reduce((a, h) => a + (h.putts ?? 0), 0);
    return {
      label, sc,
      html: `
      <table class="card-table">
        <thead><tr><th>Hole</th>${hs.map((h) => `<th><a href="#/round/${roundId}/hole/${h.hole}">${holeLabel(h.hole)}</a></th>`).join('')}<th>${label}</th></tr></thead>
        <tbody>
          <tr class="par"><th>Par</th>${hs.map((h) => `<td>${h.par}</td>`).join('')}<td class="tot">${par}</td></tr>
          <tr class="sc"><th>Score</th>${hs.map((h) => `<td><span class="sc-mark ${h.complete ? scoreClass(h.toPar) : ''}" style="--i:${cell++}">${h.complete ? h.score : h.started ? '·' : ''}</span></td>`).join('')}<td class="tot">${sc || ''}</td></tr>
          ${game ? cardGameRows(game, g, hs) : ''}
          <tr class="row-putts"><th>Putts</th>${hs.map((h) => `<td>${h.putts ?? ''}</td>`).join('')}<td class="tot">${pt || ''}</td></tr>
          <tr class="row-fw"><th>FW</th>${hs.map((h) => `<td>${h.par < 4 ? '' : { hit: '●', left: '←', right: '→', short: '↓' }[h.fairway] ?? ''}</td>`).join('')}<td></td></tr>
          <tr class="row-gir"><th>GIR</th>${hs.map((h) => `<td>${h.gir ? '●' : h.gir === false ? '○' : ''}</td>`).join('')}<td></td></tr>
        </tbody>
      </table>`,
    };
  };
  const nines = r.holes.length > 9 ? [half(0, 9, 'Out'), half(9, r.holes.length, 'In')] : [half(0, r.holes.length, 'Total')];

  // Compare with the average of other rounds: 'off', 'all', '10' or '5'.
  let cmpRange = String(await db.getSetting('roundCompare', 'off'));
  if (!COMPARE_RANGES.some(([v]) => v === cmpRange)) cmpRange = 'off';
  let allItems = null; // every round on the phone, worked out the first time it's needed
  const loadItems = async () => {
    if (allItems) return allItems;
    const [rounds, courses] = await Promise.all([db.all('rounds'), db.all('courses')]);
    const byId = new Map(courses.map((c) => [c.id, c]));
    allItems = [];
    for (const rd of rounds) {
      if (rd.id === roundId) continue;
      const c = byId.get(rd.courseId);
      if (!c) continue;
      allItems.push({ round: rd, r: deriveRound(c, rd, await db.shotsForRound(rd.id)) });
    }
    return allItems;
  };
  let fx = null;
  const drawStats = async () => {
    const box = root.querySelector('#roundStats');
    const totalCmp = root.querySelector('#totalCmp');
    let html;
    let cmpText = null;
    if (cmpRange === 'off') html = `<div class="tiles">${statTiles(r)}</div>${sgBlock(r, round)}`;
    else {
      const others = baselineItems(await loadItems(), roundId, cmpRange);
      if (!others.length) html = `<p class="empty">No other rounds to compare with yet.</p><div class="tiles">${statTiles(r)}</div>${sgBlock(r, round)}`;
      else {
        const cmp = compareRound({ round, r }, others);
        const tp = cmp.toPar;
        if (tp) cmpText = { cls: `total-cmp cmp-${tp.verdict}`, html: `Your average: ${signedOne(tp.avg)} over ${r.holesPlayed} holes · <em>${tp.verdict}</em>` };
        const which = cmpRange === 'all' ? `all ${others.length} of your other rounds` : `your last ${others.length} other round${others.length === 1 ? '' : 's'}`;
        const key = info('card-cmp', '<span class="cmp-better">Green</span> is better than average, <span class="cmp-worse">red</span> worse, <span class="cmp-same">blue</span> the same. Counts are scaled to this round\'s holes.', 'note cmp-key');
        html = `<p class="note">Against your average over ${which}.${key.btn}</p>${key.body}
          <div class="tiles">${statTiles(r, cmp)}</div>${sgBlock(r, round, cmp)}`;
      }
    }
    // The tiles on screen keep their place; their numbers move to the new values.
    fx?.before();
    box.innerHTML = html;
    totalCmp.hidden = !cmpText;
    if (cmpText) { totalCmp.className = cmpText.cls; totalCmp.innerHTML = cmpText.html; }
    fx?.refresh();
  };

  const active = round.status !== 'done';
  const season = seasonOf(round.date, courseLat(course));
  const when = new Date(round.date).toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const holesInfo = info('card-holes', `${round.entered ? 'Each hole from the course map. No shots were marked in this round.' : 'Tap a hole to see your shots on the map.'} Behind the tiles, the round is drawn across the course as you scroll.`);
  root.innerHTML = `<div class="fx-stage" aria-hidden="true">${cardStageHtml({ season, round, course, r })}</div><div class="fx-cap" aria-hidden="true"></div>
    <section class="page card-page">
      <div class="cd-grp" data-grp="day">
        <header class="cd-head">
          <div class="cd-top">
            <a class="pr-back cd-back" href="${active ? `#/round/${roundId}/hole/${round.currentHole ?? 1}` : '#/rounds'}"><i class="chev" aria-hidden="true"></i>${active ? `Hole ${holeLabel(round.currentHole ?? 1)}` : 'Rounds'}</a>
            ${active ? '' : `<button class="cd-share" type="button" data-a="share" aria-label="Share a picture of this round">${ICON.up}<span>Share</span></button>`}
          </div>
          <p class="cd-kicker"><i class="sdot s-${season}" aria-hidden="true"></i>${esc(when)}<span class="cd-season"> · ${SEASON_NAMES[season] ?? season}</span></p>
          <h1 class="cd-title">${letters(course.name)}</h1>
          <p class="cd-sub">${esc(layoutLabel(course, round))}${round.tee?.name ? ` · ${esc(round.tee.name)} tees` : ''}${active ? ' · <b class="cd-live"><i aria-hidden="true"></i>in progress</b>' : ''}</p>
          ${round.syncPending ? '<p class="note warn-note">Some of this round\'s shots may still be on the tracker. They\'re added the next time it connects to the app.</p>' : ''}
          ${eitherNote(round, shots)}
          ${round.entered ? `<p class="note cd-note">Added from a scorecard${round.tee?.rating && round.tee?.slope ? `, rating ${round.tee.rating} and slope ${round.tee.slope}` : ''}.</p>` : ''}
        </header>
        <div class="cd-gap" aria-hidden="true"></div>
        ${scoreCard(r, round, active, nines)}
        ${game ? cardGameHtml(game, g) : ''}
        <div class="cd-cond" data-fx-id="cond">
          <h2 class="cd-cap">Conditions</h2>
          <div class="conditions">${conditionsPicker(round)}</div>
        </div>
        <div class="cd-card" data-fx-id="card">
          <h2 class="cd-cap">Scorecard</h2>
          <div class="card-scroll">${nines.map((x) => x.html).join('')}</div>
          <p class="legend"><span class="sc-mark birdie">3</span> birdie or better <span class="sc-mark bogey">5</span> bogey <span class="sc-mark double">6</span> double+ · tap a hole number to open it</p>
          ${active ? '' : `<a class="cd-sum" href="#/round/${roundId}/finish"><i class="cd-sum-st" aria-hidden="true"><svg viewBox="-50 -50 100 100"><circle r="44" stroke-width="5"/><circle r="36" stroke-width="2"/><path d="M-4 18V-20l20 7-20 7"/></svg></i><span><b>Round summary</b><small>The signed card, personal bests and what to practise</small></span><i class="chev" aria-hidden="true"></i></a>`}
        </div>
      </div>
      <div class="cd-grp" data-grp="course">
        <div class="grp-hero cd-sec">
          <h2 class="grp-title" id="holeGrid">${letters('Hole by hole')}${holesInfo.btn}</h2>
          <p class="grp-tag">${active ? 'The round so far, across the course' : 'Your round, across the course'}</p>
          ${holesInfo.body}
        </div>
        ${holeGrid(roundId, r, course)}
        <h2 class="cd-h">This round</h2>
        <div class="seg small cmp-seg" role="group" aria-label="Compare with your average">
          ${COMPARE_RANGES.map(([v, t]) => `<button data-cmp="${v}" class="${cmpRange === v ? 'on' : ''}" aria-pressed="${cmpRange === v}">${t}</button>`).join('')}
        </div>
        <div id="roundStats"></div>
        <div class="cd-notes" data-fx-id="notes">
          <h2 class="cd-cap"><label for="roundNotes">Notes</label></h2>
          <textarea class="round-notes" id="roundNotes" rows="4" placeholder="How it went, what to work on, anything about the course…">${esc(round.notes ?? '')}</textarea>
          <p class="note notes-state" id="notesState" aria-live="polite"></p>
        </div>
        <div class="btn-col cd-actions">
          <button class="btn ghost" data-a="hc">${round.noHandicap ? 'Add back to handicap estimate' : 'Remove from handicap estimate'}</button>
          ${active ? `<button class="btn primary" data-a="finish">Finish round</button>` : round.entered ? '' : `<button class="btn ghost" data-a="reopen">Reopen round</button>`}
          ${round.tracker && !active ? '<button class="btn ghost" data-a="recheck">Check shots are on the right holes</button>' : ''}
          <button class="btn ghost" data-a="csv">Export round (CSV)</button>
          <button class="btn ghost danger-text" data-a="delete">Delete round</button>
        </div>
      </div>
    </section>`;

  const stage = root.querySelector('.fx-stage');
  document.body.classList.add('fx-body');
  await drawStats();
  fx = mountCardFx(root, { scenes: CARD_SCENES });
  cardOpening(root.querySelector('.card-page'));
  // The season's blossom comes out once the page has opened.
  const bloomTimer = setTimeout(() => bloom(stage), reducedMotion() ? 0 : 650);

  // Notes save as you type (after a short pause) and when you leave the box.
  const notesEl = root.querySelector('#roundNotes');
  let notesTimer = null;
  const saveNotes = async () => {
    clearTimeout(notesTimer);
    const v = notesEl.value.trim();
    if ((round.notes ?? '') === v) return;
    if (v) round.notes = v; else delete round.notes;
    await db.put('rounds', round);
    root.querySelector('#notesState').textContent = 'Notes saved';
  };
  notesEl.addEventListener('input', () => {
    root.querySelector('#notesState').textContent = '';
    clearTimeout(notesTimer);
    notesTimer = setTimeout(saveNotes, 800);
  });
  notesEl.addEventListener('blur', saveNotes);

  root.addEventListener('click', async (e) => {
    const cb = e.target.closest('[data-cond]');
    if (cb) {
      setCondition(round, cb.dataset.cond, cb.dataset.v);
      await db.put('rounds', round);
      root.querySelector('.conditions').innerHTML = conditionsPicker(round);
      // The scene turns to the new weather (rain, glare, haze, the wind in the trees).
      setWeather(stage, round);
      fx?.refresh();
      return;
    }
    const cmpBtn = e.target.closest('[data-cmp]');
    if (cmpBtn) {
      cmpRange = cmpBtn.dataset.cmp;
      root.querySelectorAll('[data-cmp]').forEach((b) => { b.classList.toggle('on', b === cmpBtn); b.setAttribute('aria-pressed', b === cmpBtn); });
      await db.setSetting('roundCompare', cmpRange);
      await drawStats();
      return;
    }
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (!a) return;
    if (a === 'share') {
      // The round as a picture for Messages or Instagram (views/sharesheet.js).
      const { openShareSheet } = await import('./sharesheet.js');
      openShareSheet(roundId);
    } else if (a === 'finish') {
      // Notes typed just now go with it; then the card is totalled, signed
      // and stamped (views/finish.js).
      await saveNotes();
      await finishRound(roundId, e.target.closest('[data-a]'));
    } else if (a === 'reopen') {
      // You put it right before finishing: a sync leaves the shots up to then
      // as they are (planTrackerShots). Not if its last ones never came over.
      if (round.finishedAt && !round.syncPending) round.settledTo = Date.parse(round.finishedAt);
      round.status = 'active';
      await db.put('rounds', round);
      location.hash = `#/round/${roundId}/hole/${round.currentHole ?? 1}`;
    } else if (a === 'hc') {
      round.noHandicap = !round.noHandicap;
      if (!round.noHandicap) delete round.noHandicap;
      await db.put('rounds', round);
      toast(round.noHandicap ? 'Removed from the handicap estimate' : 'Added back to the handicap estimate');
      e.target.closest('[data-a]').textContent = round.noHandicap ? 'Add back to handicap estimate' : 'Remove from handicap estimate';
      const head = root.querySelector('.hc-out');
      if (round.noHandicap && !head) root.querySelector('#totalCmp').insertAdjacentHTML('afterend', '<p class="note hc-out">Removed from the handicap estimate.</p>');
      if (!round.noHandicap) head?.remove();
    } else if (a === 'recheck') {
      await recheck(round, course);
    } else if (a === 'csv') {
      await saveFile(`round-${round.date.slice(0, 10)}.csv`, roundCsv(course, round, shots), 'text/csv');
    } else if (a === 'delete') {
      if (await confirmSheet('Delete this round and all its shots? Export a backup first if you might want it.', 'Delete round')) {
        await db.deleteRound(roundId);
        toast('Round deleted');
        location.hash = '#/rounds';
      }
    }
  });
  return {
    destroy() {
      clearTimeout(bloomTimer);
      // Notes typed just before leaving are saved now (nothing if unchanged).
      saveNotes();
      fx?.destroy();
      document.body.classList.remove('fx-body');
    },
  };
}

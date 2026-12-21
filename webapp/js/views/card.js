// Round summary: scorecard and totals.
import * as db from '../db.js';
import { deriveRound, layoutLabel, holeLabel } from '../stats.js';
import { roundCsv } from '../export.js';
import { sgSummary, CATEGORIES } from '../sg.js';
import { holeGrid } from './review.js';
import { CONDITIONS, setCondition, autoWind } from '../conditions.js';
import { COMPARE_RANGES, baselineItems, compareRound } from '../compare.js';
import { esc, m, one, signed, pctText, fmtDate, toast, confirmSheet, saveFile, scoreClass, info, titled } from '../ui.js';
import { syncCaptures, reconcileTrackerShots, endTrackerRound } from '../trackerround.js';
import { tracker } from '../transport.js';
import { session } from '../roundsession.js';

const signedOne = (v) => { const t = Math.abs(v).toFixed(1); return t === '0.0' ? '0.0' : `${v > 0 ? '+' : '−'}${t}`; };
const VERDICT = { better: 'better', worse: 'worse', same: 'same' };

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
  return `${titled('h2', 'Strokes gained vs tour', 'card-sg', `Counts holes that are finished, with a green set and shots marked.${cmp ? ' Averages are scaled to the holes counted here.' : ''}`)}<div class="tiles">${rows}</div>
    <p class="note">Total ${sg.total.toFixed(1)} over ${sg.holes} of ${r.holesPlayed} holes.</p>`;
}

// Weather, wind and green speed for the round. Tap an option again to clear it.
function conditionsPicker(round) {
  const c = round.conditions ?? {};
  return CONDITIONS.map((g) => `<div class="cond-row"><span>${g.label}</span>
    <div class="seg cond" role="group" aria-label="${g.label}">${g.options.map(([v, t]) => `<button data-cond="${g.key}" data-v="${v}" class="${c[g.key] === v ? 'on' : ''}" aria-pressed="${c[g.key] === v}">${t}</button>`).join('')}</div></div>${g.key === 'wind' && c.windAuto ? `<p class="note cond-auto">From the live wind: ${c.windKmh} km/h average.</p>` : ''}`).join('');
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

  const half = (from, to, label) => {
    const hs = r.holes.slice(from, to);
    const par = hs.reduce((a, h) => a + h.par, 0);
    const sc = hs.filter((h) => h.complete).reduce((a, h) => a + h.score, 0);
    const pt = hs.filter((h) => h.complete).reduce((a, h) => a + (h.putts ?? 0), 0);
    return `
      <table class="card-table">
        <thead><tr><th>Hole</th>${hs.map((h) => `<th><a href="#/round/${roundId}/hole/${h.hole}">${holeLabel(h.hole)}</a></th>`).join('')}<th>${label}</th></tr></thead>
        <tbody>
          <tr class="par"><th>Par</th>${hs.map((h) => `<td>${h.par}</td>`).join('')}<td>${par}</td></tr>
          <tr class="sc"><th>Score</th>${hs.map((h) => `<td><span class="sc-mark ${h.complete ? scoreClass(h.toPar) : ''}">${h.complete ? h.score : h.started ? '·' : ''}</span></td>`).join('')}<td>${sc || ''}</td></tr>
          <tr><th>Putts</th>${hs.map((h) => `<td>${h.putts ?? ''}</td>`).join('')}<td>${pt || ''}</td></tr>
          <tr><th>FW</th>${hs.map((h) => `<td>${h.par < 4 ? '' : { hit: '●', left: '←', right: '→', short: '↓' }[h.fairway] ?? ''}</td>`).join('')}<td></td></tr>
          <tr><th>GIR</th>${hs.map((h) => `<td>${h.gir ? '●' : h.gir === false ? '○' : ''}</td>`).join('')}<td></td></tr>
        </tbody>
      </table>`;
  };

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
  const drawStats = async () => {
    const box = root.querySelector('#roundStats');
    const totalCmp = root.querySelector('#totalCmp');
    if (cmpRange === 'off') {
      box.innerHTML = `<div class="tiles">${statTiles(r)}</div>${sgBlock(r, round)}`;
      totalCmp.hidden = true;
      return;
    }
    const others = baselineItems(await loadItems(), roundId, cmpRange);
    if (!others.length) {
      box.innerHTML = `<p class="empty">No other rounds to compare with yet.</p><div class="tiles">${statTiles(r)}</div>${sgBlock(r, round)}`;
      totalCmp.hidden = true;
      return;
    }
    const cmp = compareRound({ round, r }, others);
    const tp = cmp.toPar;
    totalCmp.hidden = !tp;
    if (tp) {
      totalCmp.className = `total-cmp cmp-${tp.verdict}`;
      totalCmp.innerHTML = `Your average: ${signedOne(tp.avg)} over ${r.holesPlayed} holes · <em>${tp.verdict}</em>`;
    }
    const which = cmpRange === 'all' ? `all ${others.length} of your other rounds` : `your last ${others.length} other round${others.length === 1 ? '' : 's'}`;
    const key = info('card-cmp', '<span class="cmp-better">Green</span> is better than average, <span class="cmp-worse">red</span> worse, <span class="cmp-same">blue</span> the same. Counts are scaled to this round\'s holes.', 'note cmp-key');
    box.innerHTML = `<p class="note">Against your average over ${which}.${key.btn}</p>${key.body}
      <div class="tiles">${statTiles(r, cmp)}</div>${sgBlock(r, round, cmp)}`;
  };

  const active = round.status !== 'done';
  root.innerHTML = `
    <section class="page">
      <header class="page-head">
        <a class="back" href="${active ? `#/round/${roundId}/hole/${round.currentHole ?? 1}` : '#/rounds'}">‹ ${active ? `Hole ${holeLabel(round.currentHole ?? 1)}` : 'Rounds'}</a>
        <h1>${esc(course.name)}</h1>
        <p class="sub">${fmtDate(round.date)} · ${esc(layoutLabel(course, round))}${round.tee?.name ? ` · ${esc(round.tee.name)} tees` : ''}${active ? ' · in progress' : ''}</p>
        ${round.syncPending ? '<p class="note warn-note">Some of this round\'s shots may still be on the tracker. They\'re added the next time it connects to the app.</p>' : ''}
        ${round.entered ? `<p class="note">Added from a scorecard${round.tee?.rating && round.tee?.slope ? `, rating ${round.tee.rating} and slope ${round.tee.slope}` : ''}.</p>` : ''}
      </header>
      <div class="total">
        <b>${r.holesPlayed ? r.score : '–'}</b>
        <span>${r.holesPlayed ? `${signed(r.toPar)} · ${r.holesPlayed} ${r.holesPlayed === 1 ? 'hole' : 'holes'}` : 'No holes finished yet'}</span>
      </div>
      <p id="totalCmp" class="total-cmp" hidden></p>
      ${round.noHandicap ? '<p class="note hc-out">Removed from the handicap estimate.</p>' : ''}
      <h2>Conditions</h2>
      <div class="conditions">${conditionsPicker(round)}</div>
      <div class="card-scroll">${r.holes.length > 9 ? `${half(0, 9, 'Out')}${half(9, r.holes.length, 'In')}` : half(0, r.holes.length, 'Total')}</div>
      <p class="legend"><span class="sc-mark birdie">3</span> birdie or better <span class="sc-mark bogey">5</span> bogey <span class="sc-mark double">6</span> double+ · tap a hole number to open it</p>
      ${titled('h2', 'Hole by hole', 'card-holes', round.entered ? 'Each hole from the course map. No shots were marked in this round.' : 'Tap a hole to see your shots on the map.', 'id="holeGrid"')}
      ${holeGrid(roundId, r, course)}
      <h2>This round</h2>
      <div class="seg small cmp-seg" role="group" aria-label="Compare with your average">
        ${COMPARE_RANGES.map(([v, t]) => `<button data-cmp="${v}" class="${cmpRange === v ? 'on' : ''}" aria-pressed="${cmpRange === v}">${t}</button>`).join('')}
      </div>
      <div id="roundStats"></div>
      <h2>Notes</h2>
      <textarea class="round-notes" id="roundNotes" rows="4" placeholder="How it went, what to work on, anything about the course…">${esc(round.notes ?? '')}</textarea>
      <p class="note notes-state" id="notesState" aria-live="polite"></p>
      <div class="btn-col">
        <button class="btn ghost" data-a="hc">${round.noHandicap ? 'Add back to handicap estimate' : 'Remove from handicap estimate'}</button>
        ${active ? `<button class="btn primary" data-a="finish">Finish round</button>` : round.entered ? '' : `<button class="btn ghost" data-a="reopen">Reopen round</button>`}
        <button class="btn ghost" data-a="csv">Export round (CSV)</button>
        <button class="btn ghost danger-text" data-a="delete">Delete round</button>
      </div>
    </section>`;

  await drawStats();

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
    if (a === 'finish') {
      const unfinished = r.holes.filter((h) => !h.complete).length;
      if (unfinished && !(await confirmSheet(`${unfinished} ${unfinished === 1 ? 'hole has' : 'holes have'} no putts or score. Finish anyway?`, 'Finish round', false))) return;
      let pending = false;
      if (round.tracker) {
        // Last swings from the tracker, then close its round. If they can't be
        // fetched now, the round says so and they're added after the next
        // sync (roundsession.js finishPending, review M4).
        if (session.roundId === round.id) session.stop();
        try {
          if (tracker.state !== 'connected' || !tracker.hasCapture) throw new Error('Tracker not connected');
          await syncCaptures();
          round.finishedAt = new Date().toISOString();
          await reconcileTrackerShots(round, course);
        } catch { pending = true; }
        await endTrackerRound();
      }
      round.status = 'done';
      round.finishedAt = new Date().toISOString();
      if (pending) round.syncPending = true; else delete round.syncPending;
      await db.put('rounds', round);
      toast(pending ? "Round finished. Its last shots are still on the tracker; they're added the next time it connects." : 'Round finished', pending ? 'warn' : '');
      location.hash = '#/rounds';
    } else if (a === 'reopen') {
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
  return {};
}

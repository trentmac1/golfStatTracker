// Add a round played earlier from its scorecard: course, date, holes, tees,
// then a score (and putts, if you have them) for each hole. Saved as a
// finished round with no shots, so it counts in scoring stats and the
// handicap estimate. Since 0.23.0 it's glass over the Rounds page's scene,
// which shows the season of the date you pick; scores are marked as you
// type them (circles under par, squares over) and the cursor moves on to the
// next hole.
import * as db from '../db.js';
import { emptyHoleStat, ninesOf, nineLabel, holeFor, holeLabel, REPEAT } from '../stats.js';
import { $, esc, toast, titled, scoreClass, signed } from '../ui.js';
import { reducedMotion } from '../motion.js';
import { seasonOf, courseLat, SEASON_NAMES } from '../roundlist.js';
import { roundsStageHtml, ROUNDS_SCENES, setSeason, bloom } from './roundsart.js';
import { mountRoundsFx } from '../roundsfx.js';

// Tees known for a course: the ones saved with past rounds, plus the
// course's own tees (from its scorecard), newest first, one per name.
export function teeOptions(course) {
  const list = [...(course.teeSets ?? [])];
  if (course.tee || course.rating || course.slope) list.push({ name: course.tee || 'Course tees', rating: course.rating ?? null, slope: course.slope ?? null });
  const seen = new Set();
  return list.filter((t) => { const k = (t.name ?? '').toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
}

// Rating and slope for a round: its own tees if set, else the course's.
export const roundRating = (round, course) => ({
  rating: round.tee?.rating ?? course.rating ?? null,
  slope: round.tee?.slope ?? course.slope ?? null,
});

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const num = (v) => { const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };

export async function pastRoundView(root) {
  const [allCourses, rounds] = await Promise.all([db.all('courses'), db.all('rounds')]);
  // Courses you've played most recently first, then the rest by name.
  const played = new Map();
  for (const r of rounds) {
    const e = played.get(r.courseId) ?? { n: 0, last: '' };
    e.n += 1;
    if (r.date > e.last) e.last = r.date;
    played.set(r.courseId, e);
  }
  const courses = allCourses.sort((a, b) => (played.get(b.id)?.last ?? '').localeCompare(played.get(a.id)?.last ?? '') || a.name.localeCompare(b.name));
  const st = {
    courseId: null, date: today(), len: 18, first: 0, second: 1,
    tee: null,            // index into teeOptions, or 'new'
    newTee: { name: '', rating: '', slope: '' },
    scores: {}, putts: {},
  };
  const course = () => courses.find((c) => c.id === st.courseId);
  const seasonFor = () => seasonOf(`${st.date}T12:00:00`, courseLat(course()));

  function order() {
    const c = course();
    const nines = ninesOf(c);
    if (st.len === 9) return nines[Math.min(st.first, nines.length - 1)];
    // The same nine twice gets its own hole numbers the second time (10 -> 110).
    return [...nines[st.first], ...(st.second === st.first ? nines[st.first].map((n) => n + REPEAT) : nines[st.second])];
  }

  function pickCourse(id) {
    st.courseId = id;
    const c = course();
    const nines = ninesOf(c);
    const full = nines.filter((nn) => nn.length === 9);
    st.len = full.length >= 2 ? 18 : 9;
    st.first = 0; st.second = nines.length > 1 ? 1 : 0;
    st.tee = teeOptions(c).length ? 0 : 'new';
    st.scores = {}; st.putts = {};
  }

  // The page floats over the Rounds scene, in the season of the date played.
  root.innerHTML = `<div class="fx-stage" aria-hidden="true">${roundsStageHtml(seasonFor())}</div><div class="fx-cap" aria-hidden="true"></div>
    <section class="page past-round rounds-page" data-grp="rounds"></section>`;
  const stage = root.querySelector('.fx-stage');
  const page = root.querySelector('.past-round');
  document.body.classList.add('fx-body');
  let fx = null;

  const head = (sub) => `<header class="pr-head">
      <a class="pr-back" href="#/rounds"><i class="chev" aria-hidden="true"></i>Rounds</a>
      <h1 class="pr-title">Add a past round</h1>
      <p class="pr-sub">${sub}</p>
    </header>`;
  const seasonChip = () => { const s = seasonFor(); return `<span class="pr-season s-${s}"><i class="sdot" aria-hidden="true"></i>${SEASON_NAMES[s]}</span>`; };

  function draw() {
    fx?.before();
    const c = course();
    if (!c) {
      page.innerHTML = `${head('Type in a scorecard from a round you\'ve already played.')}
        <div class="rounds-gap pr-gap" aria-hidden="true"></div>
        <p class="pr-step">Which course?</p>
        ${courses.length ? `<ul class="pr-courses">${courses.map((x) => {
          const p = played.get(x.id);
          const last = p ? new Date(p.last).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }) : null;
          return `<li><button type="button" class="pr-course" data-course="${x.id}">
            <span><b>${esc(x.name)}</b><small>${x.holes.length} holes · par ${x.holes.reduce((a, h) => a + h.par, 0)}${p ? ` · played ${p.n === 1 ? 'once' : `${p.n} times`}, last ${last}` : ''}</small></span>
            <i class="chev" aria-hidden="true"></i></button></li>`;
        }).join('')}</ul>`
          : '<div class="pr-card pr-none"><b>No courses yet</b><p>Add the course under Courses first.</p><a class="btn primary" href="#/courses">Find or add a course</a></div>'}`;
      fx?.refresh();
      return;
    }
    const nines = ninesOf(c);
    const full = nines.filter((nn) => nn.length === 9);
    const tees = teeOptions(c);
    const holes = order().map((n) => holeFor(c, n));
    const par = holes.reduce((a, h) => a + h.par, 0);
    const seg = (key, chosen) => nines.map((nn, i) => `<button type="button" data-${key}="${i}" class="${i === chosen ? 'on' : ''}">${nineLabel(nn)}${key === 'second' && i === st.first ? ' again' : ''}</button>`).join('');
    const t = st.tee === 'new' ? null : tees[st.tee];
    const row = (h) => `
          <tr><th>${holeLabel(h.n)}</th><td class="pc-par">${h.par}${h.si ? `<small>SI ${h.si}</small>` : ''}</td>
            <td><input class="si-input pc-score ${scoreClass(st.scores[h.n] != null ? st.scores[h.n] - h.par : null)}" data-score="${h.n}" data-par="${h.par}" inputmode="numeric" enterkeyhint="next" value="${st.scores[h.n] ?? ''}" aria-label="Score, hole ${holeLabel(h.n)}"></td>
            <td><input class="si-input pc-putts" data-putts="${h.n}" inputmode="numeric" enterkeyhint="next" value="${st.putts[h.n] ?? ''}" aria-label="Putts, hole ${holeLabel(h.n)}"></td></tr>`;
    const sub = (label, part, id) => `<tr class="pc-sub"><th>${label}</th><td>${part.reduce((a, h) => a + h.par, 0)}</td><td id="${id}"></td><td id="${id}-p"></td></tr>`;
    const split = holes.length === 18;

    page.innerHTML = `${head(`${esc(c.name)} · par ${par} for these holes`)}
      <div class="rounds-gap pr-gap" aria-hidden="true"></div>
      <div class="pr-card pr-setup">
        <div class="pr-course-row">
          <span><small>Course</small><b>${esc(c.name)}</b></span>
          <button type="button" class="pr-change" data-a="change">Change</button>
        </div>
        <label class="field pr-date">Date played<span class="pr-date-in"><input type="date" id="pdate" value="${st.date}" max="${today()}">${seasonChip()}</span></label>

        ${full.length >= 1 ? `<p class="sheet-label">Holes</p>
        <div class="seg small">${[18, 9].map((v) => `<button type="button" data-len="${v}" class="${st.len === v ? 'on' : ''}">${v} holes</button>`).join('')}</div>` : ''}
        ${nines.length > 1 ? `
          <p class="sheet-label">${st.len === 18 ? 'First nine' : 'Which nine'}</p>
          <div class="seg small">${seg('first', st.first)}</div>
          ${st.len === 18 ? `<p class="sheet-label">Second nine</p><div class="seg small">${seg('second', st.second)}</div>` : ''}` : ''}

        ${titled('p', 'Tees', 'past-tees', 'Rating and slope are on the scorecard (scratch or course rating). They let the round count towards your handicap estimate. Tees you enter here are saved with the course for next time.', 'class="sheet-label"')}
        <div class="chips tees">
          ${tees.map((x, i) => `<button type="button" data-tee="${i}" class="${st.tee === i ? 'on' : ''}">${esc(x.name)}</button>`).join('')}
          <button type="button" data-tee="new" class="${st.tee === 'new' ? 'on' : ''}">${tees.length ? 'Other tees' : 'Enter tees'}</button>
        </div>
        ${st.tee === 'new' ? `
          <div class="rating-row">
            <label>Tees<input id="tname" value="${esc(st.newTee.name)}" placeholder="e.g. Blue" autocomplete="off"></label>
            <label>Rating<input id="trating" inputmode="decimal" value="${esc(st.newTee.rating)}" placeholder="e.g. 68.8"></label>
            <label>Slope<input id="tslope" inputmode="numeric" value="${esc(st.newTee.slope)}" placeholder="e.g. 125"></label>
          </div>`
        : t ? `<p class="note">${t.rating && t.slope ? `Rating ${t.rating}, slope ${t.slope}.` : 'No rating or slope for these tees, so the round won\'t count towards the handicap estimate. Choose Other tees to enter them.'}</p>` : ''}
      </div>

      <h2 class="pr-h">Scorecard</h2>
      <div class="pr-card pr-score">
        <table class="par-table past-card">
          <thead><tr><th>Hole</th><th>Par</th><th>Score</th><th>Putts <small>optional</small></th></tr></thead>
          <tbody>${split ? `${holes.slice(0, 9).map(row).join('')}${sub('Out', holes.slice(0, 9), 'pout')}${holes.slice(9).map(row).join('')}${sub('In', holes.slice(9), 'pin')}` : holes.map(row).join('')}
          </tbody>
          <tfoot><tr><th>Total</th><td>${par}</td><td id="ptotal"></td><td id="pputts"></td></tr></tfoot>
        </table>
      </div>
      <p class="note pr-msg" id="pmsg"></p>
      <div class="pr-bar"><div class="pr-bar-in">
        <span class="pr-run" aria-live="polite"><b id="prun">–</b><span id="prun-tp" class="tp"></span><small id="prun-n"></small></span>
        <button type="button" class="btn primary pr-save" data-a="save">Save round</button>
      </div></div>`;
    totals();
    fx?.refresh();
  }

  function totals() {
    const c = course();
    if (!c) return;
    const holes = order();
    const sum = (list) => {
      const done = list.filter((n) => st.scores[n] != null);
      const sc = done.reduce((a, n) => a + st.scores[n], 0);
      const pr = done.reduce((a, n) => a + holeFor(c, n).par, 0);
      const pt = list.filter((n) => st.putts[n] != null);
      return { done, sc, tp: sc - pr, putts: pt.length ? pt.reduce((a, n) => a + st.putts[n], 0) : null };
    };
    const all = sum(holes);
    const text = (x) => (x.done.length ? `${x.sc} (${signed(x.tp)})` : '');
    $('#ptotal', root).textContent = text(all);
    $('#pputts', root).textContent = all.putts != null ? String(all.putts) : '';
    for (const [id, part] of [['pout', holes.slice(0, 9)], ['pin', holes.slice(9)]]) {
      const el = $(`#${id}`, root);
      if (!el) continue;
      const x = sum(part);
      el.textContent = x.done.length ? String(x.sc) : '';
      $(`#${id}-p`, root).textContent = x.putts != null ? String(x.putts) : '';
    }
    $('#pmsg', root).textContent = all.done.length && all.done.length < holes.length ? `${holes.length - all.done.length} hole${holes.length - all.done.length === 1 ? '' : 's'} without a score. Leave a hole blank if you didn't finish it.` : '';
    // The bar at the foot: the score so far, to par, and how many holes.
    $('#prun', root).textContent = all.done.length ? String(all.sc) : '–';
    const tp = $('#prun-tp', root);
    tp.textContent = all.done.length ? signed(all.tp) : '';
    tp.className = `tp ${!all.done.length ? '' : all.tp < 0 ? 'under' : all.tp === 0 ? 'even' : 'over'}`;
    $('#prun-n', root).textContent = `${all.done.length} of ${holes.length} holes`;
  }

  async function save() {
    const c = course();
    const holes = order();
    const done = holes.filter((n) => st.scores[n] != null);
    if (!done.length) { toast('Enter a score for at least one hole', 'warn'); return; }
    const badPutts = done.find((n) => st.putts[n] != null && st.putts[n] >= st.scores[n]);
    if (badPutts) { toast(`Hole ${holeLabel(badPutts)}: putts must be fewer than the score`, 'warn'); return; }
    let tee = null;
    if (st.tee === 'new') {
      const name = st.newTee.name.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 30);
      const rating = num(st.newTee.rating), slope = num(st.newTee.slope);
      if (st.newTee.rating !== '' && (rating == null || rating < 50 || rating > 85)) { toast('Rating should be between 50 and 85', 'warn'); return; }
      if (st.newTee.slope !== '' && (slope == null || slope < 55 || slope > 155)) { toast('Slope should be between 55 and 155', 'warn'); return; }
      if (name || rating || slope) {
        tee = { name: name || 'Tees', rating: rating != null ? Math.round(rating * 10) / 10 : null, slope: slope != null ? Math.round(slope) : null };
        // Remember these tees on the course (replacing an older entry with the same name).
        c.teeSets = [tee, ...(c.teeSets ?? []).filter((x) => (x.name ?? '').toLowerCase() !== tee.name.toLowerCase())].slice(0, 8);
        await db.put('courses', c);
      }
    } else if (st.tee != null) {
      tee = teeOptions(c)[st.tee] ?? null;
    }
    const [y, mo, d] = st.date.split('-').map(Number);
    const date = new Date(y, mo - 1, d, 12).toISOString(); // midday local, so it lands on the right day
    const round = {
      id: db.uid(), courseId: c.id, date, status: 'done', finishedAt: new Date().toISOString(),
      holeList: holes, currentHole: holes[0], entered: true, tee,
      holes: Object.fromEntries(done.map((n) => [n, { ...emptyHoleStat(), score: st.scores[n], putts: st.putts[n] ?? null }])),
    };
    await db.put('rounds', round);
    toast('Round added');
    location.hash = `#/round/${round.id}/card`;
  }

  draw();
  fx = mountRoundsFx(root, { page: '.past-round', head: '.pr-head', nav: null, scenes: ROUNDS_SCENES });
  const bloomTimer = setTimeout(() => bloom(stage), reducedMotion() ? 0 : 650);

  root.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.course) { pickCourse(b.dataset.course); draw(); setSeason(stage, seasonFor()); window.scrollTo(0, 0); return; }
    if (b.dataset.a === 'change') { st.courseId = null; draw(); window.scrollTo(0, 0); return; }
    if (b.dataset.a === 'save') { save(); return; }
    if (b.dataset.len) st.len = Number(b.dataset.len);
    else if (b.dataset.first) { const same = st.second === st.first; st.first = Number(b.dataset.first); if (same) st.second = st.first; }
    else if (b.dataset.second) st.second = Number(b.dataset.second);
    else if (b.dataset.tee) st.tee = b.dataset.tee === 'new' ? 'new' : Number(b.dataset.tee);
    else return;
    draw();
  });

  // Typing a score marks it (circle under par, square over) and moves on to
  // the next hole once it can't be a longer number (a 1 waits for a 10).
  const fields = (kind) => [...root.querySelectorAll(`[data-${kind}]`)];
  root.addEventListener('input', (e) => {
    const t = e.target;
    if (t.id === 'pdate') {
      st.date = t.value || today();
      setSeason(stage, seasonFor());
      const chip = root.querySelector('.pr-season');
      if (chip) chip.outerHTML = seasonChip();
      return;
    }
    if (t.id === 'tname') { st.newTee.name = t.value; return; }
    if (t.id === 'trating') { st.newTee.rating = t.value; return; }
    if (t.id === 'tslope') { st.newTee.slope = t.value; return; }
    const n = Number(t.dataset.score ?? t.dataset.putts);
    if (!n) return;
    const v = parseInt(t.value, 10);
    const isScore = t.dataset.score != null;
    const ok = Number.isFinite(v) && v >= (isScore ? 1 : 0) && v <= 20;
    const into = isScore ? st.scores : st.putts;
    if (ok) into[n] = v; else delete into[n];
    if (isScore) {
      t.classList.remove('eagle', 'birdie', 'par', 'bogey', 'double');
      const cls = ok ? scoreClass(v - Number(t.dataset.par)) : '';
      if (cls) t.classList.add(cls);
    }
    totals();
    const done = ok && (isScore ? v >= 2 || t.value.length >= 2 : true);
    if (done) {
      const list = fields(isScore ? 'score' : 'putts');
      const next = list[list.indexOf(t) + 1];
      if (next) { next.focus({ preventScroll: false }); next.select?.(); }
      else t.blur();
    }
  });
  // Tapping into a filled box selects it, so typing replaces it.
  root.addEventListener('focusin', (e) => { if (e.target.matches?.('.si-input')) e.target.select?.(); });
  return {
    destroy() {
      clearTimeout(bloomTimer);
      fx?.destroy();
      document.body.classList.remove('fx-body');
    },
  };
}

// The Rounds page (0.23.0): every round on the phone as a glass card over a
// scene of a Brisbane fairway through the seasons (roundsart.js), which
// turns to the season of the round you're reading. A bar that sticks under
// the top of the screen holds the number of holes (all, 18 or 9), the sort
// (newest, oldest, lowest or highest score, best or worst to par, fewest
// putts) and the filters (course, year, season, how it was recorded); the
// choice is kept for next time. Sorting and filtering glides each card to
// its new place; the summary's numbers move to the new values.
import { gameTag } from '../games.js';
import * as db from '../db.js';
import { deriveRound, layoutLabel } from '../stats.js';
import { conditionParts } from '../conditions.js';
import { esc, signed, sheet } from '../ui.js';
import { reducedMotion } from '../motion.js';
import {
  SORTS, KINDS, SEASON_NAMES, roundEntry, filterRounds, groupRounds, roundsSummary, filterOptions,
  cleanView, viewChips, filterCount, facetCounts, isDateSort, seasonOf, courseLat,
} from '../roundlist.js';
import { roundsStageHtml, ROUNDS_SCENES, setSeason, bloom } from './roundsart.js';
import { mountRoundsFx, roundsOpening, snapshot, ghosts, flip } from '../roundsfx.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const letters = (t) => `<span class="sr-only">${esc(t)}</span><span class="ltrs" aria-hidden="true">${[...t].map((c) => `<span class="ltr">${esc(c)}</span>`).join('')}</span>`;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const monthYear = (iso) => { const d = new Date(iso); return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`; };
const tpClass = (v) => (v == null ? '' : v < 0 ? 'under' : v === 0 ? 'even' : 'over');
const cellClass = (v) => (v == null ? '' : v < 0 ? 'u' : v === 0 ? 'e' : v === 1 ? 'o' : 'o2');
const ICON = {
  sort: '<svg class="ic" viewBox="0 0 20 20" aria-hidden="true"><path d="M6 3v13M2.5 12.5 6 16l3.5-3.5M14 17V4M10.5 7.5 14 4l3.5 3.5"/></svg>',
  filter: '<svg class="ic" viewBox="0 0 20 20" aria-hidden="true"><path d="M3 5h14M5.5 10h9M8 15h4"/></svg>',
  plus: '<svg class="ic" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12"/></svg>',
  x: '<svg class="ic" viewBox="0 0 20 20" aria-hidden="true"><path d="M5.5 5.5l9 9M14.5 5.5l-9 9"/></svg>',
};

// Where the list was when a round was opened from it, so coming back lands
// on the same card (until another tab is opened).
let back = null;
if (typeof addEventListener !== 'undefined') {
  addEventListener('hashchange', () => {
    if (back && !location.hash.startsWith('#/round/') && location.hash !== '#/rounds') back = null;
  });
}

// One round's card: its date (tinted for its season), course, layout and
// tees, a strip of its holes coloured by score, and its score to par.
function cardHtml(x, sort) {
  const { round, course } = x;
  const own = round.holeList && (round.holeList.length !== course.holes.length || round.holeList[0] !== 1);
  const meta = [own ? layoutLabel(course, round) : `${x.holes} holes`, round.tee?.name ? `${round.tee.name} tees` : null].filter(Boolean).join(' · ');
  const tags = [
    x.kind === 'tracker' ? 'Tracker' : x.kind === 'card' ? 'Scorecard' : null,
    gameTag(round, course, x.r),
    ...conditionParts(round),
    round.noHandicap ? 'Not in handicap' : null,
    round.syncPending ? 'Shots still on tracker' : null,
  ].filter(Boolean);
  const thru = x.full ? '' : x.played ? `thru ${x.played}` : 'no scores';
  const when = new Date(x.date).toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const said = [when, x.courseName, meta, x.score != null ? `${x.score}, ${x.toPar === 0 ? 'level par' : `${Math.abs(x.toPar)} ${x.toPar < 0 ? 'under' : 'over'} par`}${thru ? `, ${thru}` : ''}` : 'no scores yet', x.rank ? `ranked ${x.rank}` : null].filter(Boolean).join(', ');
  return `<a class="round-card${x.rank ? ` ranked${x.rank <= 3 ? ` r${x.rank}` : ''}` : ''}" href="#/round/${esc(x.id)}/card" data-fx-id="r:${esc(x.id)}" data-season="${x.season}" aria-label="${esc(said)}">
    <span class="rc-date s-${x.season}" aria-hidden="true"><b>${x.day}</b><small>${x.monthName}</small><em>${isDateSort(sort) ? x.dayName : x.year}</em></span>
    <span class="rc-main" aria-hidden="true">
      <span class="rc-course">${esc(x.courseName)}</span>
      <span class="rc-meta">${esc(meta)}</span>
      <span class="rc-strip${x.holes > 18 ? ' long' : ''}">${x.cells.map((c) => `<i class="${cellClass(c)}"></i>`).join('')}</span>
      ${tags.length ? `<span class="rc-tags">${tags.map((t) => `<i>${esc(t)}</i>`).join('')}</span>` : ''}
    </span>
    <span class="rc-score" aria-hidden="true"><b>${x.score ?? '–'}</b>${x.toPar != null ? `<span class="tp ${tpClass(x.toPar)}">${signed(x.toPar)}</span>` : ''}${thru ? `<small>${thru}</small>` : ''}</span>
    ${x.rank ? `<i class="rc-rank" aria-hidden="true">${x.rank}</i>` : ''}
  </a>`;
}

// The headline numbers for what's showing: the best round (a link to it),
// the average, how many rounds, and a line of scores to par.
function sumHtml(sum) {
  const len = sum.len ?? 18;
  const best = sum.best;
  const trend = sum.trend;
  let line = '';
  if (trend.length >= 2) {
    const lo = Math.min(...trend), hi = Math.max(...trend), w = 300, h = 44, pad = 6;
    const X = (i) => (i / (trend.length - 1)) * w;
    const Y = (v) => (hi === lo ? h / 2 : pad + (1 - (v - lo) / (hi - lo)) * (h - pad * 2));
    const pts = trend.map((v, i) => [X(i), Y(v)]);
    const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');
    const bi = trend.indexOf(lo);
    line = `<svg class="rsum-trend" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient id="rsum-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="currentColor" stop-opacity=".22"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>
      <path class="rsum-area" d="${d}L${w} ${h}L0 ${h}Z"/>
      <path class="rsum-line" d="${d}" pathLength="1"/>
    </svg>
    <i class="rsum-dot best" style="left:${(X(bi) / w * 100).toFixed(2)}%;top:${(Y(lo) / h * 100).toFixed(2)}%"></i>
    <i class="rsum-dot last" style="left:100%;top:${(Y(trend.at(-1)) / h * 100).toFixed(2)}%"></i>`;
  }
  const bestDate = best ? `${new Date(best.date).getDate()} ${MONTHS[new Date(best.date).getMonth()]} ${new Date(best.date).getFullYear()}` : '';
  return `<div class="rounds-sum" data-fx-id="sum">
    <${best ? `a href="#/round/${esc(best.id)}/card" aria-label="Best ${len} holes: ${best.score}, ${esc(signed(best.toPar))}, ${esc(best.courseName)}, ${bestDate}"` : 'div'} class="rsum-best">
      <small>Best ${len}</small>
      <span class="rsum-big"><b class="cnt">${best ? best.score : '–'}</b>${best ? `<span class="tp ${tpClass(best.toPar)}">${signed(best.toPar)}</span>` : ''}</span>
      <em>${best ? esc(best.courseName) : `No full ${len}s yet`}</em>${best ? `<em class="rsum-when">${bestDate}</em>` : ''}
    </${best ? 'a' : 'div'}>
    <div class="rsum-cell"><small>Average</small><b class="cnt">${sum.avg != null ? sum.avg.toFixed(1) : '–'}</b><em>${sum.avgToPar != null ? `${sum.avgToPar > 0 ? '+' : sum.avgToPar < 0 ? '−' : ''}${Math.abs(sum.avgToPar).toFixed(1)} to par` : '&nbsp;'}</em></div>
    <div class="rsum-cell"><small>Rounds</small><b class="cnt">${sum.count}</b><em>${plural(sum.courses, 'course')}</em></div>
    ${line ? `<div class="rsum-line-wrap"><small>Score to par · last ${trend.length} ${len}-hole rounds</small><div class="rsum-plot">${line}</div></div>` : ''}
  </div>`;
}

export async function roundsView(root) {
  const [rounds, courses, saved] = await Promise.all([db.all('rounds'), db.all('courses'), db.getSetting('roundsView', null)]);
  const courseById = new Map(courses.map((c) => [c.id, c]));
  const entries = [];
  for (const round of rounds) {
    const course = courseById.get(round.courseId);
    if (!course) continue;
    entries.push(roundEntry(round, course, deriveRound(course, round, await db.shotsForRound(round.id))));
  }
  const active = entries.filter((x) => x.active).sort((a, b) => b.date.localeCompare(a.date));
  const list = entries.filter((x) => !x.active);
  let view = cleanView(saved, list);
  // The season now, where you play (your latest round's course, else Brisbane).
  const latest = [...entries].sort((a, b) => b.date.localeCompare(a.date))[0];
  const today = seasonOf(new Date().toISOString(), latest ? courseLat(latest.course) : undefined);
  const first = list.length ? list.reduce((a, x) => (x.date < a ? x.date : a), list[0].date) : null;
  const nCourses = new Set(list.map((x) => x.courseId)).size;

  const resume = active.map((x) => `<a class="rh-resume" href="#/round/${esc(x.id)}/hole/${x.round.currentHole ?? 1}" data-fx-id="a:${esc(x.id)}">
      <i class="live" aria-hidden="true"></i>
      <span><b>Round in progress</b><small>${esc(x.courseName)} · hole ${x.round.currentHole ?? 1}${x.played ? ` · ${signed(x.toPar)} thru ${x.played}` : ''}</small></span>
      <i class="chev" aria-hidden="true"></i></a>`).join('');

  root.innerHTML = `<div class="fx-stage" aria-hidden="true">${roundsStageHtml(today)}</div><div class="fx-cap" aria-hidden="true"></div>
    <section class="page rounds-page" data-grp="rounds">
      <header class="rounds-hero">
        ${first ? `<p class="rh-kicker">Since ${monthYear(first)}</p>` : ''}
        <h1 class="rh-title">${letters('Rounds')}</h1>
        <p class="rh-sub">${list.length ? `${plural(list.length, 'round')} at ${plural(nCourses, 'course')}` : active.length ? 'Your first round is under way' : 'No rounds yet'}</p>
        ${list.length ? `<div class="rh-actions"><a class="rh-add" href="#/rounds/add">${ICON.plus}<span>Add a past round</span></a></div>` : ''}
        ${resume}
      </header>
      <div class="rounds-gap" aria-hidden="true"></div>
      ${list.length ? `<div class="rl-sum-slot"></div>
      <div class="rl-anchor" aria-hidden="true"></div>
      <div class="rl-bar" role="toolbar" aria-label="Sort and filter rounds">
        <div class="rl-bar-in">
          <div class="seg rl-holes" role="group" aria-label="Holes">${[['all', 'All'], ['18', '18'], ['9', '9']].map(([id, label]) => `<button type="button" data-holes="${id}" aria-label="${id === 'all' ? 'All rounds' : `${id}-hole rounds`}">${label}</button>`).join('')}</div>
          <button type="button" class="rl-btn rl-sort" data-a="sort" aria-haspopup="dialog">${ICON.sort}<span></span></button>
          <button type="button" class="rl-btn rl-filter" data-a="filter" aria-haspopup="dialog">${ICON.filter}<span>Filter</span><b class="rl-badge"></b></button>
        </div>
        <div class="rl-chips"></div>
      </div>
      <p class="sr-only rl-status" aria-live="polite"></p>
      <div class="rl-list"></div>` : `<div class="rounds-empty" data-fx-id="empty">
        <b>Your rounds will live here</b>
        <p>${active.length ? 'Finish the round you\'re playing, or type in a scorecard from one you\'ve already played.' : 'Start a round from Home, or type in a scorecard from one you\'ve already played.'}</p>
        <div class="re-actions">${active.length ? '' : '<a class="btn primary" href="#/">Start a round</a>'}<a class="btn ${active.length ? 'primary' : 'ghost'}" href="#/rounds/add">Add a past round</a></div>
      </div>`}
    </section>`;

  const stage = root.querySelector('.fx-stage');
  const page = root.querySelector('.rounds-page');
  document.body.classList.add('fx-body');

  // The list, the summary and the bar for the view as it is now.
  function draw(animate = false) {
    if (!list.length) return;
    const items = filterRounds(list, view);
    const groups = groupRounds(items, view.sort);
    const firstSeen = animate ? snapshot(page) : null;
    const keep = new Set(['sum', ...groups.map((g) => `g:${g.key}`), ...items.map((x) => `r:${x.id}`)]);
    const gone = animate ? ghosts(page, firstSeen, keep) : [];
    // If the bar has stuck under the top of the screen, the new list starts just under it.
    const bar = page.querySelector('.rl-bar');
    const stick = parseFloat(getComputedStyle(bar).top) || 0;
    const barY = page.querySelector('.rl-anchor').getBoundingClientRect().top + scrollY - stick;
    const stuck = animate && scrollY > barY + 1;
    fx?.before();
    page.querySelector('.rl-sum-slot').innerHTML = sumHtml(roundsSummary(items));
    page.querySelectorAll('.rl-holes button').forEach((b) => {
      const on = b.dataset.holes === view.holes;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    const sortName = SORTS.find(([id]) => id === view.sort);
    page.querySelector('.rl-sort span').textContent = sortName[2];
    page.querySelector('.rl-sort').setAttribute('aria-label', `Sort: ${sortName[1]}`);
    const nf = filterCount(view);
    const badge = page.querySelector('.rl-badge');
    badge.textContent = nf ? String(nf) : '';
    badge.hidden = !nf;
    page.querySelector('.rl-filter').setAttribute('aria-label', nf ? `Filter, ${nf} on` : 'Filter');
    const chips = viewChips(view, list);
    page.querySelector('.rl-chips').innerHTML = chips.length ? `${chips.map((c) => `<button type="button" class="rl-chip" data-clear="${c.key}" aria-label="Remove filter: ${esc(c.label)}"><span>${esc(c.label)}</span>${ICON.x}</button>`).join('')}${chips.length > 1 ? '<button type="button" class="rl-chip-clear" data-a="clear">Clear all</button>' : ''}` : '';
    page.querySelector('.rl-chips').classList.toggle('on', chips.length > 0);
    page.querySelector('.rl-list').innerHTML = groups.length ? groups.map((g) => `
      <section class="rl-group">
        <h3 class="rl-head" data-fx-id="g:${esc(g.key)}">${isDateSort(view.sort) ? `<i class="sdot s-${g.items[0].season}" aria-hidden="true"></i>` : ''}<span>${esc(g.title)}</span><small>${esc(g.note)}</small></h3>
        ${g.items.map((x) => cardHtml(x, view.sort)).join('')}
      </section>`).join('') + (items.length < list.length ? `<p class="rl-foot">${items.length} of ${plural(list.length, 'round')}</p>` : '')
      : `<div class="rounds-empty none" data-fx-id="none"><b>No rounds match</b><p>Nothing here for ${esc([view.holes !== 'all' ? `${view.holes} holes` : null, ...chips.map((c) => c.label)].filter(Boolean).join(', ') || 'these filters')}.</p><div class="re-actions"><button type="button" class="btn ghost" data-a="clear">Show all rounds</button></div></div>`;
    page.querySelector('.rl-status').textContent = `Showing ${plural(items.length, 'round')}, ${sortName[1].toLowerCase()}`;
    if (stuck) scrollTo(0, barY);
    if (fx) fx.refresh();
    if (animate) {
      flip(page, firstSeen, gone);
      if (!reducedMotion()) page.querySelector('.rsum-plot')?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 420, easing: 'ease-out' });
    }
  }

  async function setView(patch, animate = true) {
    const next = cleanView({ ...view, ...patch }, list);
    if (JSON.stringify(next) === JSON.stringify(view)) return;
    view = next;
    draw(animate);
    await db.setSetting('roundsView', view);
  }

  // The scene shows the season of the round at the middle of the screen
  // (with a date sort; otherwise, and above the list, the season now).
  // A change waits a moment, so a quick fling past a season doesn't flicker.
  let tops = [], shown = today, pending = null, seasonTimer = 0;
  const onMeasure = ({ page: p, sy }) => {
    tops = isDateSort(view.sort) ? [...p.querySelectorAll('.round-card[data-season]')].map((el) => [el.getBoundingClientRect().top + sy, el.dataset.season]) : [];
  };
  const onFrame = ({ raw, vh }) => {
    const focus = raw + vh * 0.55;
    let lo = 0, hi = tops.length - 1, at = -1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (tops[mid][0] <= focus) { at = mid; lo = mid + 1; } else hi = mid - 1; }
    const want = at >= 0 ? tops[at][1] : today;
    if (want === (pending ?? shown)) return;
    clearTimeout(seasonTimer);
    if (want === shown) { pending = null; return; }
    pending = want;
    seasonTimer = setTimeout(() => { shown = pending; pending = null; setSeason(stage, shown); }, 260);
  };

  let fx = null;
  draw(false);
  fx = mountRoundsFx(root, { scenes: ROUNDS_SCENES, onMeasure, onFrame });
  roundsOpening(page);
  // The blossom comes out once the page has opened.
  const bloomTimer = setTimeout(() => bloom(stage), reducedMotion() ? 0 : 650);
  // Back from a round: the list where it was.
  if (back && list.length) {
    const y = back.y;
    back = null;
    requestAnimationFrame(() => { scrollTo(0, y); fx?.refresh(); });
  }

  // ---- the sort and filter sheets ----
  function sortSheet() {
    const groups = [['Date', ['new', 'old']], ['Score', ['low', 'high']], ['To par', ['best', 'worst']], ['Putts', ['putts']]];
    sheet(`<h3 class="sheet-title">Sort rounds</h3>
      <div class="rl-opts" role="radiogroup" aria-label="Sort rounds">${groups.map(([label, ids]) => `<p class="sheet-label">${label}</p>${ids.map((id) => {
        const [, name] = SORTS.find(([k]) => k === id);
        return `<button type="button" role="radio" data-sort="${id}" aria-checked="${id === view.sort}" class="${id === view.sort ? 'on' : ''}"><span>${name}</span><i class="tick" aria-hidden="true"></i></button>`;
      }).join('')}`).join('')}</div>
      <p class="sheet-note">Scores and putts rank 18s and 9s separately, so a 9 is never ranked against an 18.</p>`,
    (d, close) => {
      d.classList.add('fx-sheet', 'rl-sheet');
      d.addEventListener('click', (e) => {
        const b = e.target.closest('[data-sort]');
        if (!b) return;
        d.querySelectorAll('[data-sort]').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', String(x === b)); });
        setTimeout(close, reducedMotion() ? 0 : 160);
        setView({ sort: b.dataset.sort });
      });
    });
  }

  function filterSheet() {
    const o = filterOptions(list);
    const row = (key, label, opts, all) => (opts.length > 1 || view[key] !== 'all' ? `<p class="sheet-label">${label}</p>
      <div class="chips rl-fchips" data-key="${key}">
        <button type="button" data-v="all">${all}</button>
        ${opts.map((x) => `<button type="button" data-v="${esc(x.id)}">${key === 'season' ? `<i class="sdot s-${x.id}" aria-hidden="true"></i>` : ''}${esc(x.label)} <small>${x.n}</small></button>`).join('')}
      </div>` : '');
    const body = [
      row('course', 'Course', o.courses, 'All courses'),
      row('year', 'Year', o.years, 'Any year'),
      row('season', 'Season', o.seasons, 'Any season'),
      row('kind', 'Recorded', o.kinds, 'Any way'),
    ].join('');
    sheet(`<h3 class="sheet-title">Filter rounds</h3>
      ${body || '<p class="sheet-note">All your rounds are at one course, in one year and season, recorded the same way, so there\'s nothing to filter by yet.</p>'}
      <div class="sheet-row rl-sheet-foot"><button type="button" class="btn ghost" data-a="reset">Reset</button><button type="button" class="btn primary" data-a="done"></button></div>`,
    (d, close) => {
      d.classList.add('fx-sheet', 'rl-sheet');
      // Each choice's count is what it would show with the other filters, so
      // a choice that would show nothing is greyed out.
      const sync = () => {
        const counts = facetCounts(list, view);
        d.querySelectorAll('.rl-fchips').forEach((g) => g.querySelectorAll('button').forEach((b) => {
          const on = b.dataset.v === String(view[g.dataset.key]);
          b.classList.toggle('on', on);
          b.setAttribute('aria-pressed', String(on));
          if (b.dataset.v === 'all') return;
          const n = counts[g.dataset.key][b.dataset.v] ?? 0;
          b.querySelector('small').textContent = n;
          b.disabled = !n && !on;
        }));
        const n = filterRounds(list, view).length;
        d.querySelector('[data-a="done"]').textContent = n ? `Show ${plural(n, 'round')}` : 'No rounds match';
        d.querySelector('[data-a="reset"]').disabled = !filterCount(view);
      };
      sync();
      d.addEventListener('click', async (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.dataset.a === 'done') { close(); return; }
        if (b.dataset.a === 'reset') { await setView({ course: 'all', year: 'all', season: 'all', kind: 'all' }); sync(); return; }
        const g = b.closest('.rl-fchips');
        if (!g) return;
        await setView({ [g.dataset.key]: b.dataset.v });
        sync();
      });
    });
  }

  root.addEventListener('click', (e) => {
    const card = e.target.closest('.round-card, .rsum-best');
    if (card) { back = { y: scrollY }; return; }
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.holes) setView({ holes: b.dataset.holes });
    else if (b.dataset.a === 'sort') sortSheet();
    else if (b.dataset.a === 'filter') filterSheet();
    else if (b.dataset.a === 'clear') setView({ course: 'all', year: 'all', season: 'all', kind: 'all', holes: 'all' });
    else if (b.dataset.clear) setView({ [b.dataset.clear]: 'all' });
  });

  return {
    destroy() {
      clearTimeout(bloomTimer);
      clearTimeout(seasonTimer);
      fx?.destroy();
      document.body.classList.remove('fx-body');
    },
  };
}

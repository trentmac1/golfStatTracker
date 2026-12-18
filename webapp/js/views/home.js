// Home: the home course (or the nearest one) with a Start round button and
// how you play it: nine averages, best and worst holes, lowest rounds and
// highlight shots, drawn on the hole with the shots you played. Also the
// sheet for picking 9 or 18 holes when starting a round.
import * as db from '../db.js';
import { deriveRound, ninesOf, nineLabel, holeFor, holeLabel, REPEAT } from '../stats.js';
import { courseStats, pickHomeCourse, byDistance } from '../coursestats.js';
import { holePreview } from './holeart.js';
import { holeThumb } from './review.js';
import { scoreClass } from '../ui.js';
import * as gps from '../gps.js';
import { esc, signed, one, fmtDate, confirmSheet, sheet, titled } from '../ui.js';

export async function startRound(courseId, holeList, useTracker = false, shortGame = false) {
  const round = {
    id: db.uid(), courseId, date: new Date().toISOString(), status: 'active', holes: {}, holeList, currentHole: holeList[0],
    ...(useTracker ? { tracker: true, trackerLogs: [], holeLog: [{ hole: holeList[0], at: Date.now() }], trackerDismissed: [] } : {}),
    ...(useTracker && shortGame ? { shortGame: true } : {}),
  };
  await db.put('rounds', round);
  location.hash = `#/round/${round.id}/hole/${holeList[0]}`;
}

// Pick 18 or 9 holes and which nines. Remembers the last choice per course.
export function chooseLayout(course, trackerDefault = false, shortGameDefault = false) {
  return new Promise((resolve) => {
    let useTracker = trackerDefault;
    let shortGame = shortGameDefault;   // chips and putts from the tracker (beta, firmware 0.7.0+)
    const nines = ninesOf(course);
    const full = nines.filter((nn) => nn.length === 9);
    const last = course.lastLayout ?? {};
    // 18 holes is possible with two nines, or one nine played twice.
    let len = full.length ? (last.len ?? (full.length >= 2 ? 18 : 9)) : 9;
    let first = Math.min(last.first ?? 0, nines.length - 1);
    // The second nine can be the same as the first (the back nine twice, say).
    let second = Math.min(last.second ?? (nines.length > 1 ? (first + 1) % nines.length : first), nines.length - 1);
    let picked = false;
    const par = (nine) => nine.reduce((a, n) => a + course.holes[n - 1].par, 0);
    const seg = (key, chosen) => nines.map((nn, i) => `<button data-${key}="${i}" class="${i === chosen ? 'on' : ''}">${nineLabel(nn)}${key === 'second' && i === first ? ' again' : ''}<small>Par ${par(nn)}</small></button>`).join('');
    const draw = (el) => {
      el.querySelector('#lay').innerHTML = `
        ${full.length >= 1 ? `<p class="sheet-label">Length</p>
        <div class="seg lay-len">${[18, 9].map((v) => `<button data-len="${v}" class="${len === v ? 'on' : ''}">${v} holes</button>`).join('')}</div>` : ''}
        ${nines.length > 1 ? `
        <p class="sheet-label">${len === 18 ? 'First nine' : 'Which nine'}</p>
        <div class="seg lay-nine">${seg('first', first)}</div>
        ${len === 18 ? `<p class="sheet-label">Second nine</p><div class="seg lay-nine">${seg('second', second)}</div>` : ''}` : ''}
        <p class="sheet-note">${esc(summary())}</p>
        ${titled('p', 'Shots', 'lay-shots', !useTracker ? 'Tap Mark ball at your ball before each shot.'
          : shortGame ? 'Full shots come from the tracker and appear on the map. Chips are added as shots and putts are counted from the tracker (tracker firmware 0.7.0 or later). It\'s a beta: check each hole and correct anything wrong. Connect it in Bluefy on the first hole.'
          : 'Full shots come from the tracker and appear on the map. Enter chips and putts after each hole. Connect it in Bluefy on the first hole.', 'class="sheet-label"')}
        <div class="seg lay-trk">${[[false, 'Mark by hand'], [true, 'Shot tracker']].map(([v, t]) => `<button data-trk="${v}" class="${useTracker === v ? 'on' : ''}">${t}</button>`).join('')}</div>
        ${useTracker ? `<p class="sheet-label">Chips and putts</p>
        <div class="seg lay-sg">${[[false, 'Enter them'], [true, 'From the tracker (beta)']].map(([v, t]) => `<button data-sg="${v}" class="${shortGame === v ? 'on' : ''}">${t}</button>`).join('')}</div>` : ''}`;
    };
    // A nine played a second time gets its own hole numbers in the round
    // (10 -> 110), so the two scores on each hole stay apart.
    const order = () => len === 18
      ? [...nines[first], ...(second === first ? nines[first].map((n) => n + REPEAT) : nines[second])]
      : nines[first];
    const summary = () => {
      const o = order();
      const label = len === 18 ? `${nineLabel(nines[first])}, then ${nineLabel(nines[second])}${second === first ? ' again' : ''}` : nineLabel(nines[first]);
      return `Holes ${label} · par ${o.reduce((a, n) => a + course.holes[(n > REPEAT ? n - REPEAT : n) - 1].par, 0)}`;
    };
    sheet(`
      <h3 class="sheet-title">${esc(course.name)}</h3>
      <div id="lay"></div>
      <div class="sheet-row"><button class="btn ghost" data-l="cancel">Cancel</button><button class="btn primary" data-l="go">Tee off</button></div>`,
    (el, close) => {
      draw(el);
      el.addEventListener('click', async (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.dataset.trk) useTracker = b.dataset.trk === 'true';
        else if (b.dataset.sg) shortGame = b.dataset.sg === 'true';
        else if (b.dataset.len) len = Number(b.dataset.len);
        else if (b.dataset.first) {
          // Keep "same nine twice" if that was chosen; otherwise move the second nine off the first.
          const same = second === first;
          first = Number(b.dataset.first);
          if (same) second = first;
        }
        else if (b.dataset.second) second = Number(b.dataset.second);
        else if (b.dataset.l === 'cancel') { close(); return; }
        else if (b.dataset.l === 'go') {
          picked = true;
          course.lastLayout = { len, first, second };
          await db.put('courses', course);
          resolve({ holes: order(), useTracker, shortGame: useTracker && shortGame }); close(); return;
        }
        draw(el);
      });
      el.addEventListener('close', () => { if (!picked) resolve(null); });
    });
  });
}


// ---------- home screen ----------

const PUTT_LABEL = { 0.6: 'under 1 m', 1.5: '1–2 m', 3: '2–4 m', 5: '4–6 m', 8: '6–10 m', 12: '10–15 m', 18: 'over 15 m' };
const SCORE_NAME = { '-4': 'Condor', '-3': 'Albatross', '-2': 'Eagle', '-1': 'Birdie', 0: 'Par', 1: 'Bogey', 2: 'Double bogey', 3: 'Triple bogey' };
const scoreName = (toPar) => SCORE_NAME[toPar] ?? signed(toPar);
const avgSigned = (v) => (v == null ? '–' : Math.abs(v) < 0.05 ? 'E' : `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}`);
const shortDate = (iso) => new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });

// Last known position: the live GPS, else the one saved on the last visit.
async function knownPosition() {
  const fix = gps.latest();
  if (fix) return fix;
  return db.getSetting('lastPos', null);
}

// Ask for the phone's position once (only when it won't nag: location
// already allowed, or nothing saved yet). Resolves null on any failure.
async function freshPosition(haveOne) {
  if (!gps.supported()) return null;
  let state = 'unknown';
  try { state = (await navigator.permissions?.query({ name: 'geolocation' }))?.state ?? 'unknown'; } catch { /* Safari before 16 */ }
  if (state === 'denied' || (haveOne && state !== 'granted')) return null;
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy, time: p.timestamp }),
      () => resolve(null),
      { enableHighAccuracy: false, maximumAge: 15 * 60 * 1000, timeout: 10000 },
    );
  });
}

// A hole tile: the hole drawn from its map, or with the shots of one play.
function tile(svg, label, { href = null, score = null, toPar = null, sub = '' } = {}) {
  const inner = `${svg || '<div class="ht-empty">No map yet</div>'}
    ${label ? `<span class="ht-n">${esc(label)}</span>` : ''}
    ${score != null ? `<span class="ht-score sc-mark ${scoreClass(toPar)}">${score}</span>` : ''}
    ${sub ? `<span class="ht-par">${esc(sub)}</span>` : ''}`;
  return href ? `<a class="ht" href="${href}">${inner}</a>` : `<div class="ht">${inner}</div>`;
}

function holeCard(title, h, course, playOf) {
  if (!h) return '';
  const ch = course.holes[h.n - 1];
  const prev = holePreview(ch);
  const dh = h.play && playOf(h.play.roundId, h.play.hole);
  const playHref = h.play ? `#/round/${h.play.roundId}/review/${h.play.hole}?home=home-holes` : null;
  const tiles = [tile(prev.svg, String(h.n), { sub: `Par ${h.par}${ch?.metres ?? prev.length ? ` · ${ch?.metres ?? prev.length} m` : ''}` })];
  if (dh && h.play.shots) tiles.push(tile(holeThumb(dh, holeFor(course, dh.hole)), '', { href: playHref, score: dh.score, toPar: dh.toPar, sub: shortDate(h.play.date) }));
  return `
    <div class="hm-card">
      <div class="hm-tiles${tiles.length > 1 ? ' two' : ''}">${tiles.join('')}</div>
      <div class="hm-text">
        <span class="hm-kicker">${esc(title)}</span>
        <b>Hole ${h.n}</b>
        <span class="hm-big">${avgSigned(h.avgToPar)}<small> avg to par</small></span>
        <small>Averages ${one(h.avgScore)} on a par ${h.par} over ${h.plays} ${h.plays === 1 ? 'play' : 'plays'}.</small>
        ${h.play ? `<a href="${playHref}">${title === 'Best hole' ? 'Best' : 'Worst'} there: ${h.play.score} (${esc(scoreName(h.play.toPar).toLowerCase())}), ${shortDate(h.play.date)}</a>` : ''}
      </div>
    </div>`;
}

function highlightCard(hl, course, playOf) {
  const dh = playOf(hl.roundId, hl.hole);
  const ch = holeFor(course, hl.hole);
  const n = holeLabel(hl.hole);
  const club = hl.club ? ` with the ${esc(hl.club)}` : '';
  const text = {
    lowScore: [`${scoreName(hl.toPar)} on hole ${n}`, `${hl.score} on the par ${hl.par}.`],
    holeOut: [hl.value ? `Holed out from ${hl.value} m` : `Holed out on hole ${n}`, `No putts needed${club}: ${hl.score} on the par ${hl.par}, hole ${n}.`],
    longGreen: [`Green from ${hl.value} m`, `Onto the green${club} on hole ${n}.`],
    longPutt: [`Holed a putt from ${PUTT_LABEL[hl.value] ?? `${hl.value} m`}`, `One putt on hole ${n} for ${hl.score} (${scoreName(hl.toPar).toLowerCase()}).`],
    longDrive: [`Longest drive: ${hl.value} m`, `Off the tee${club} on hole ${n}.`],
  }[hl.kind];
  const href = `#/round/${hl.roundId}/review/${hl.hole}?home=home-highlights`;
  const svg = dh?.shots.length ? holeThumb(dh, ch) : holePreview(ch).svg;
  return `
    <a class="hm-card hl" href="${href}">
      <div class="hm-tiles">${tile(svg, n, { score: hl.score, toPar: hl.toPar })}</div>
      <div class="hm-text"><b>${esc(text[0])}</b><small>${text[1]}</small><small class="hm-date">${fmtDate(hl.date)}</small></div>
    </a>`;
}

// Average to par on every hole, as a strip of small coloured cells.
function holeStrip(st) {
  const rows = [];
  for (let i = 0; i < st.holeStats.length; i += 9) rows.push(st.holeStats.slice(i, i + 9));
  const cls = (v) => (v == null ? 'none' : v <= -0.25 ? 'under' : v < 0.5 ? 'even' : v < 1.25 ? 'over' : 'over2');
  return `<div class="hole-strip">${rows.map((row) => `<div class="hs-row">${row.map((h) => `
    <span class="hs-cell ${cls(h.avgToPar)}" title="Hole ${h.n}: ${h.plays} plays"><i>${h.n}</i><b>${h.avgToPar == null ? '·' : avgSigned(h.avgToPar)}</b></span>`).join('')}</div>`).join('')}</div>`;
}

function statsHtml(course, st, playOf) {
  if (!st.rounds) {
    return `<p class="note home-empty">Your stats for ${esc(course.name)} show here once you've finished a hole on it. Rounds typed in from a scorecard count too.</p>`;
  }
  const t = (big, label, sub = '', href = null) => `<${href ? `a href="${href}"` : 'div'} class="tile">
    <b>${big}</b><span>${label}</span>${sub ? `<small>${sub}</small>` : ''}</${href ? 'a' : 'div'}>`;
  const low = (x, len) => x && t(`${x.score} <small class="tp">${signed(x.toPar)}</small>`, `Lowest ${len}`, shortDate(x.date), `#/round/${x.roundId}/card`);
  const d = st.scoreDist;
  const mix = [['eagle', 'Eagles+'], ['birdie', 'Birdies'], ['par', 'Pars'], ['bogey', 'Bogeys'], ['double', 'Double+']];
  return `
    <h2>Scoring</h2>
    <div class="tiles">
      ${low(st.lowest18, 18) ?? ''}
      ${st.lowest18 ? t(`${one(st.lowest18.avgScore)} <small class="tp">${avgSigned(st.lowest18.avgToPar)}</small>`, 'Average 18', `${st.lowest18.count} full ${st.lowest18.count === 1 ? 'round' : 'rounds'}`) : ''}
      ${low(st.lowest9, 9) ?? ''}
      ${t(st.rounds, st.rounds === 1 ? 'Round' : 'Rounds', `${st.holes} holes finished`)}
    </div>

    <h2>Each nine</h2>
    <div class="tiles">${st.nines.map((n) => t(
      n.avgScore == null ? '–' : `${one(n.avgScore)} <small class="tp">${avgSigned(n.avgToPar)}</small>`,
      `Holes ${n.label}`,
      n.rounds ? `Par ${n.par} · ${n.rounds} ${n.rounds === 1 ? 'time' : 'times'}${n.best ? ` · best ${n.best.score}` : ''}` : `Par ${n.par} · not played in full yet`,
    )).join('')}</div>

    ${st.bestHole || st.worstHole ? `<h2 id="home-holes">Best and worst holes</h2>
    ${holeCard('Best hole', st.bestHole, course, playOf)}
    ${holeCard('Worst hole', st.worstHole, course, playOf)}` : ''}
    ${titled('h2', 'Hole by hole', 'home-strip', 'Average score to par on each hole. Red is under par, blue over.')}
    ${holeStrip(st)}

    ${st.highlights.length ? `<h2 id="home-highlights">Highlights</h2>${st.highlights.map((h) => highlightCard(h, course, playOf)).join('')}` : ''}

    <h2>More stats</h2>
    <div class="tiles">
      ${t(st.fairwayPct == null ? '–' : `${st.fairwayPct}%`, 'Fairways hit')}
      ${t(st.girPct == null ? '–' : `${st.girPct}%`, 'Greens in regulation')}
      ${t(st.puttsPerHole == null ? '–' : one(st.puttsPerHole * 18), 'Putts per 18', st.threePutts ? `${st.threePutts} three-putt${st.threePutts === 1 ? '' : 's'}` : '')}
      ${t(st.scramblePct == null ? '–' : `${st.scramblePct}%`, 'Scrambling', 'Par or better after missing the green')}
      ${t([3, 4, 5].map((p) => one(st.avgByPar[p])).join(' / '), 'Par 3 / 4 / 5', 'Average score')}
      ${st.drivingDistance != null ? t(`${Math.round(st.drivingDistance)} m`, 'Driving distance', 'Average') : ''}
    </div>
    <div class="score-mix">${mix.map(([k, label]) => `<span class="${k}"><b>${d[k]}</b>${label}</span>`).join('')}</div>`;
}

export async function homeView(root) {
  const [rounds, courses, lastBackup, homeId] = await Promise.all([
    db.all('rounds'), db.all('courses'), db.getSetting('lastBackup', null), db.getSetting('homeCourse', null)]);
  const courseById = new Map(courses.map((c) => [c.id, c]));
  const active = rounds.filter((r) => r.status !== 'done').sort((a, b) => b.date.localeCompare(a.date))[0];
  let activeLine = '';
  if (active && courseById.get(active.courseId)) {
    const course = courseById.get(active.courseId);
    const r = deriveRound(course, active, await db.shotsForRound(active.id));
    activeLine = `${esc(course.name)} · hole ${holeLabel(active.currentHole ?? 1)}${r.holesPlayed ? ` · ${signed(r.toPar)} thru ${r.holesPlayed}` : ''}`;
  }
  const unsaved = rounds.filter((r) => !lastBackup || (r.finishedAt ?? r.date) > lastBackup).length;
  let pos = await knownPosition();
  let pick = pickHomeCourse(courses, { homeId, pos, rounds });
  const derived = new Map(); // course id -> [{ round, r }]

  async function itemsFor(course) {
    if (!derived.has(course.id)) {
      const list = [];
      // The round in progress counts once it's finished.
      for (const round of rounds.filter((r) => r.courseId === course.id && r !== active)) {
        list.push({ round, r: deriveRound(course, round, await db.shotsForRound(round.id)) });
      }
      derived.set(course.id, list);
    }
    return derived.get(course.id);
  }

  async function draw() {
    const course = pick.course;
    const items = course ? await itemsFor(course) : [];
    const st = course ? courseStats(course, items) : null;
    const playOf = (roundId, hole) => items.find((x) => x.round.id === roundId)?.r.holes.find((h) => h.hole === hole);
    const kicker = { home: 'Home course', nearest: `Nearest course${pick.km != null ? ` · ${pick.km < 10 ? pick.km.toFixed(1) : Math.round(pick.km)} km` : ''}`, 'most-played': 'Your most played course' }[pick.why] ?? 'Choose a home course in Courses';
    const par = course ? course.holes.reduce((a, h) => a + h.par, 0) : 0;
    root.innerHTML = `
    <section class="page home">
      <header class="brand"><h1>Golf Tracker</h1></header>
      ${active && activeLine ? `
        <a class="resume" href="#/round/${active.id}/hole/${active.currentHole ?? 1}">
          <span>Continue round</span><small>${activeLine}</small></a>` : ''}
      ${course ? `
      <div class="home-course">
        <span class="hm-eyebrow">${esc(kicker)}</span>
        <h2>${esc(course.name)}</h2>
        <p>${course.holes.length} holes · par ${par}${st.rounds ? ` · ${st.rounds} ${st.rounds === 1 ? 'round' : 'rounds'} played` : ''}</p>
        <button class="btn primary wide" data-start="${course.id}">${active ? 'Start a new round' : 'Start round'}</button>
        ${pick.why !== 'home' ? `<button class="link-btn" data-a="home">Make this my home course</button>` : ''}
      </div>
      <button class="btn ghost wide" data-a="other">Start a round at another course</button>
      ${statsHtml(course, st, playOf)}`
      : `<p class="empty">No courses yet. <a href="#/courses">Add your course</a> to start a round.</p>`}
      ${unsaved ? `<a class="backup-nag" href="#/settings">${unsaved} ${unsaved === 1 ? 'round isn\'t' : 'rounds aren\'t'} in a backup yet. Export one.</a>` : ''}
    </section>`;
  }

  await draw();

  // No home course: find the nearest course from where the phone is now.
  let gone = false;
  if (!homeId && courses.length) {
    freshPosition(!!pos).then(async (p) => {
      if (!p || gone) return;
      await db.setSetting('lastPos', { lat: p.lat, lon: p.lon, time: p.time });
      const next = pickHomeCourse(courses, { homeId, pos: p, rounds });
      pos = p;
      if (next.course?.id !== pick.course?.id || Math.abs((next.km ?? 0) - (pick.km ?? 0)) > 0.2) {
        pick = next;
        if (!gone) await draw();
      }
    });
  }

  async function start(course) {
    if (active && !(await confirmSheet('A round is already in progress. Start another one? The current round stays saved.', 'Start new round', false))) return;
    const picked = await chooseLayout(course, await db.getSetting('roundTracker', false), await db.getSetting('roundShortGame', false));
    if (!picked) return;
    await db.setSetting('roundTracker', picked.useTracker);
    if (picked.useTracker) await db.setSetting('roundShortGame', picked.shortGame);
    startRound(course.id, picked.holes, picked.useTracker, picked.shortGame);
  }

  // Every other course, nearest first when the phone's position is known.
  function otherCourse() {
    const list = byDistance(courses.filter((c) => c.id !== pick.course?.id), pos);
    sheet(`
      <h3 class="sheet-title">Start a round at</h3>
      ${list.length ? `<ul class="course-list sheet-list">${list.map(({ course: c, km }) => `
        <li><button data-pick="${c.id}"><span>${esc(c.name)}<small>${c.holes.length} holes · par ${c.holes.reduce((a, h) => a + h.par, 0)}${km != null ? ` · ${km < 10 ? km.toFixed(1) : Math.round(km)} km` : ''}</small></span><i>Tee off</i></button></li>`).join('')}</ul>`
        : '<p class="sheet-note">No other courses on this phone yet.</p>'}
      <a class="btn ghost wide" href="#/courses">Find or add a course</a>`,
    (el, close) => {
      el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-pick]');
        if (b) { close(); start(courseById.get(b.dataset.pick)); return; }
        if (e.target.closest('a')) close();
      });
    });
  }

  root.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.start) start(courseById.get(b.dataset.start));
    else if (b.dataset.a === 'other') otherCourse();
    else if (b.dataset.a === 'home') {
      await db.setSetting('homeCourse', pick.course.id);
      pick = { course: pick.course, why: 'home' };
      draw();
    }
  });
  return { destroy() { gone = true; } };
}

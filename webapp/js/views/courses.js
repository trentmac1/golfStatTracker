// Courses: list, edit pars, and place greens/tees on the satellite map.
import * as db from '../db.js';
import { newCourse, DEFAULT_CENTRE } from '../config.js';
import { distance } from '../geo.js';
import { createMap, pin, circle, fit, ll, hasMap } from '../map.js';
import { greenRadius, baseHoleN } from '../stats.js';
import * as gps from '../gps.js';
import { $, esc, toast, confirmSheet, info, titled } from '../ui.js';
import { downloadGreens, getHeights } from './green.js';
import { terrainStatus } from '../terrain.js';
import { holePreview } from './holeart.js';
import { searchCourses, nearbyCourses, loadCourseOsm, holesFromOsm, mergeCourseResults, nameScore, osmEditUrl } from '../greens.js';
import { searchScorecards, getScorecard, applyScorecard } from '../scorecards.js';
import { sheet } from '../ui.js';
import { markEdited } from '../coursemerge.js';
import * as share from '../share.js';

// Every hole drawn from its map, tee at the bottom. Tapping one opens it on
// the map editor.
function previewGrid(course, courseId) {
  const tiles = course.holes.map((h) => ({ h, p: holePreview(h) }));
  if (!tiles.some((t) => t.p.svg)) return '';
  const est = tiles.filter((t) => t.p.estimated).map((t) => t.h.n);
  const fairways = course.holes.filter((h) => h.features?.fairways?.length).length;
  const notes = `${est.length
    ? `<p>Lighter, outlined fairways are estimates (hole${est.length === 1 ? '' : 's'} ${est.join(', ')}). Trace them in OpenStreetMap, then tap Refresh hole maps above to replace them.</p>`
    : fairways ? '<p>Fairways, tees, bunkers, water and trees from OpenStreetMap.</p>' : ''}
    ${course.holes.some((h) => h.shape || h.features) ? '' : '<p>Tap Get hole maps above for fairways and green outlines.</p>'}
    ${course.osmIssues?.length ? `<p>To fix in OpenStreetMap, then tap Refresh hole maps:</p>
    <ul class="osm-issues">${course.osmIssues.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}`;
  return `
        ${titled('h2', 'Hole previews', 'course-previews', notes)}
        <div class="hole-grid course-holes">${tiles.map(({ h, p }) => `
          <a class="ht" href="#/course/${courseId}/map/${h.n}" aria-label="Hole ${h.n}, par ${h.par}${p.length ? `, ${p.length} metres` : ''}">
            ${p.svg || '<div class="ht-empty">No tee or green yet</div>'}
            <span class="ht-n">${h.n}</span>
            <span class="ht-par">Par ${h.par}${p.length ? ` · ${h.metres ?? p.length} m` : ''}</span>
          </a>`).join('')}</div>`;
}

const SOURCE_LABEL = { osm: 'OpenStreetMap', shared: 'Added by players', gca: 'GolfCourseAPI · not on the map yet' };

// Where to centre a search: you, or the middle of your other courses.
function searchCentre(courses) {
  const fix = gps.latest();
  if (fix) return { lat: fix.lat, lon: fix.lon };
  const centres = courses.map((c) => c.centre).filter(Boolean);
  return centres.length ? { lat: centres.reduce((a, c) => a + c.lat, 0) / centres.length, lon: centres.reduce((a, c) => a + c.lon, 0) / centres.length } : null;
}

// GolfCourseAPI search, keeping results whose name matches (or all of them
// if none does: its own search already matched something).
async function searchGca(q, key, near) {
  const list = (await searchScorecards(q, { key, near })).map((r) => ({ ...r, source: 'gca', gca: r }));
  const named = list.filter((r) => nameScore(q, r.name) > 0 || nameScore(q, r.club ?? '') > 0);
  return named.length ? named : list;
}

export async function coursesView(root) {
  const courses = (await db.all('courses')).sort((a, b) => a.name.localeCompare(b.name));
  const homeId = await db.getSetting('homeCourse', null);
  root.innerHTML = `
    <section class="page">
      <header class="page-head"><a class="back" href="#/">‹ Home</a>${titled('h1', 'Courses', 'courses-home', homeId && courses.some((c) => c.id === homeId) ? 'Your home course shows on the home screen with its stats. Open another course to change it.' : 'Open a course and tap Make this my home course to show it on the home screen. Until then the home screen shows the course nearest you.')}</header>
      <ul class="course-list">${courses.map((c) => {
        const set = c.holes.filter((h) => h.green).length;
        return `<li><a href="#/course/${c.id}"><span>${esc(c.name)}${c.id === homeId ? ' <em class="home-tag">Home course</em>' : ''}<small>Par ${c.holes.reduce((a, h) => a + h.par, 0)} · ${set}/${c.holes.length} greens set</small></span><i>›</i></a></li>`;
      }).join('')}</ul>
      ${titled('h2', 'Add a course', 'courses-find', 'Searches OpenStreetMap (holes, pars, tees and green outlines filled in where it has them), courses other players have added, then GolfCourseAPI if you\'ve set a key.')}
      <form class="find-form" id="findForm">
        <input id="findQ" type="search" placeholder="Course name" autocomplete="off" enterkeyhint="search" aria-label="Course name">
        <button class="btn primary" type="submit">Search</button>
      </form>
      <button class="btn ghost wide" data-a="near">Courses near me</button>
      <ul class="course-list find-results" id="found"></ul>
      <p class="note" id="findMsg"></p>
      <div id="findMore"></div>
      <a class="btn ghost wide" id="addOwn" href="#/courses/add">Not listed? Add it yourself</a>
    </section>`;

  let results = [], lastQ = '', lastNear = null;
  const showResults = (list, empty) => {
    results = list;
    $('#found', root).innerHTML = list.map((r, i) => `
      <li><button data-pick="${i}"><span>${esc(r.name)}<small>${esc([SOURCE_LABEL[r.source], r.where && r.where !== SOURCE_LABEL[r.source] ? r.where : '', r.km != null ? `${r.km.toFixed(1)} km away` : ''].filter(Boolean).join(' · '))}</small></span><i>Add</i></button></li>`).join('');
    $('#findMsg', root).textContent = list.length ? 'Tap a course to add it.' : empty;
  };
  const busy = (msg) => { $('#findMsg', root).textContent = msg; };
  // Offer GolfCourseAPI when it wasn't searched (it costs one daily lookup).
  const offerGca = (show) => {
    $('#findMore', root).innerHTML = show ? '<button class="btn ghost wide" data-a="gca">Not here? Search GolfCourseAPI too (1 lookup)</button>' : '';
  };

  $('#findForm', root).addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = $('#findQ', root).value.trim();
    $('#addOwn', root).href = `#/courses/add?q=${encodeURIComponent(q)}`;
    if (q.length < 3) { busy('Type at least 3 letters of the course name.'); return; }
    busy('Searching…');
    offerGca(false);
    lastQ = q; lastNear = searchCentre(courses);
    const near = lastNear;
    // OpenStreetMap and the course server together; GolfCourseAPI only if
    // neither has it.
    const [osm, shared] = await Promise.allSettled([searchCourses(q, { near }), share.searchShared(q, { near })]);
    let list = mergeCourseResults([osm.value, shared.value]);
    const key = await db.getSetting('gcaKey', '');
    let gcaSearched = false, gcaErr = '';
    if (!list.length && key) {
      busy('Not on the map. Trying GolfCourseAPI…');
      try { list = await searchGca(q, key, near); gcaSearched = true; }
      catch (err) { if (osm.status === 'rejected') { busy(err.message); return; } gcaErr = ` (${err.message})`; }
    }
    if (!list.length && osm.status === 'rejected' && !gcaSearched) { busy(osm.reason.message); return; }
    showResults(list, `No course matching "${q}" on OpenStreetMap${key ? ', from other players or in GolfCourseAPI' : ' or from other players'}. Check the spelling, or add it yourself below so other players can find it too.${gcaErr}`);
    offerGca(!!key && !gcaSearched && list.length > 0);
  });

  root.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.a === 'gca') {
      const key = await db.getSetting('gcaKey', '');
      offerGca(false);
      busy('Searching GolfCourseAPI…');
      try {
        const more = await searchGca(lastQ, key, lastNear);
        showResults(mergeCourseResults([results, more]), 'GolfCourseAPI has nothing matching either.');
      } catch (err) { busy(err.message); }
    } else if (b.dataset.a === 'near') {
      busy('Finding where you are…');
      offerGca(false);
      try {
        const pos = await gps.sample({ maxMs: 6000, want: 1, goodAcc: 100 });
        busy('Looking for courses nearby…');
        const [osm, shared] = await Promise.allSettled([nearbyCourses(pos), share.nearbyShared(pos)]);
        if (osm.status === 'rejected' && !shared.value?.length) throw osm.reason;
        showResults(mergeCourseResults([osm.value, shared.value]).sort((x, y) => (x.km ?? 1e9) - (y.km ?? 1e9)), 'No golf courses mapped within 25 km. Add yours with Not listed? below.');
      } catch (err) { busy(err.message); }
    } else if (b.dataset.pick) {
      const place = results[Number(b.dataset.pick)];
      const existing = courses.find((c) => c.name.toLowerCase() === place.name.toLowerCase());
      if (existing && !(await confirmSheet(`You already have ${existing.name}. Add another copy?`, 'Add copy', false))) {
        location.hash = `#/course/${existing.id}`; return;
      }
      root.querySelectorAll('[data-pick]').forEach((x) => { x.disabled = true; });
      const done = (course) => {
        if (course) location.hash = `#/course/${course.id}`;
        else root.querySelectorAll('[data-pick]').forEach((x) => { x.disabled = false; });
      };
      if (place.source === 'shared') done(await addCourseFromShared(place, busy));
      else if (place.source === 'gca') await addCourseFromGca(place, busy, done);
      else done(await addCourseFromMap(place, busy));
    }
  });
  return {};
}

// A course other players added (not on OpenStreetMap, or not found there):
// its name, place, holes and everything they've shared on it.
export async function addCourseFromShared(place, say = () => {}) {
  try {
    say(`Getting ${place.name} from other players…`);
    const course = newCourse(db.uid(), place.name, Array(place.holeCount || 18).fill(4), place.centre);
    course.holes.forEach((h) => { h.parEstimated = true; });
    course.source = 'shared';
    const r = await share.pullByKey(course, place.sharedKey);
    await db.put('courses', course);
    toast(`${course.name} added${r.text ? `, with ${r.text} from other players` : ''}. Tap Get hole maps on its screen in case OpenStreetMap has its greens.`);
    return course;
  } catch (err) {
    say(err.message); toast(err.message, 'warn');
    return null;
  }
}

// A course from GolfCourseAPI: its name, place and hole count, then pick the
// tees to fill in the card. The card and the place stay on this phone (its
// terms), so the course is only shared once a player places a green or tee.
export async function addCourseFromGca(place, say, done) {
  try {
    const key = await db.getSetting('gcaKey', '');
    let picked = place.gca;
    if (!picked.tees.length && picked.teeCount) {
      say('Getting the scorecard…');
      picked = { ...picked, ...(await getScorecard(picked.id, { key })) };
    }
    const holeCount = Math.max(0, ...picked.tees.map((t) => t.holes.length)) || 18;
    const course = newCourse(db.uid(), picked.name, Array(holeCount).fill(4), picked.centre);
    course.holes.forEach((h) => { h.parEstimated = true; });
    course.source = 'gca';
    if (picked.centre) course.centreFrom = 'GolfCourseAPI';
    // Someone may have shared greens for it under another name.
    if (picked.centre) {
      const twin = (await share.searchShared(picked.course || picked.club || picked.name, { near: picked.centre })).find((c) => c.km < 2.5);
      if (twin) { try { await share.pullByKey(course, twin.sharedKey); } catch { /* fine */ } }
    }
    await db.put('courses', course);
    if (!picked.tees.length) {
      toast(`${course.name} added. GolfCourseAPI has no hole-by-hole card for it, so set the pars yourself.`, 'warn');
      done(course); return;
    }
    say('Pick the tees you play.');
    lookupSheet(course, key, null, { place: picked, onClose: () => done(course) });
  } catch (err) {
    say(err.message); toast(err.message, 'warn');
    done(null);
  }
}

// "Not listed? Add it yourself": name it, put the cross on the course and
// add it. The name and spot go to the course server so other players'
// searches find it; greens come later (map editor, or Mark green on the hole map).
export async function addCourseView(root, { q = '' } = {}) {
  const courses = await db.all('courses');
  const start = searchCentre(courses) ?? DEFAULT_CENTRE;
  let holeCount = 18;
  root.innerHTML = `
    <section class="page add-course">
      <header class="page-head"><a class="back" href="#/courses">‹ Courses</a>${titled('h1', 'Add a course', 'add-course', `<p>The name and spot are shared with other players, so their searches find it too. Pars start as guesses: fill them in from the card or with Look up scorecard.</p>
        <p>Hole maps and green outlines come from OpenStreetMap. If the course isn't there, you can <a id="acOsm" href="${osmEditUrl(start, 16)}" target="_blank" rel="noopener">draw it in OpenStreetMap</a>: its boundary tagged <code>leisure=golf_course</code> with the name, then greens and fairways when you have time.</p>`)}</header>
      <label class="field">Course name<input id="acName" value="${esc(q)}" placeholder="e.g. Minnippi Golf & Range" autocomplete="off" autocapitalize="words"></label>
      <p class="field">Holes</p>
      <div class="seg small holes-count" role="group" aria-label="Number of holes">
        ${[9, 18, 27, 36].map((v) => `<button data-count="${v}" class="${v === holeCount ? 'on' : ''}">${v}</button>`).join('')}
      </div>
      <div class="map-wrap tall"><div id="map" class="map"></div><div class="crosshair" aria-hidden="true"></div></div>
      <p class="hint">Move the map until the cross sits on the course (the clubhouse is fine).</p>
      <div class="drop-grid">
        <button class="btn ghost" data-a="here">Where I am</button>
        <button class="btn primary" data-a="add">Add it here</button>
      </div>
    </section>`;

  let map = null;
  const spot = () => (map ? { lat: map.getCenter().lat, lon: map.getCenter().lng } : gps.latest() && { lat: gps.latest().lat, lon: gps.latest().lon });
  if (hasMap()) {
    map = createMap($('#map', root), start, gps.latest() ? 16 : 13);
    map.on('moveend', () => { const a = $('#acOsm', root); if (a) a.href = osmEditUrl(spot(), 16); });
  } else {
    $('#map', root).innerHTML = '<p class="map-off">The map needs signal. You can still add the course where you\'re standing.</p>';
    $('[data-a="add"]', root).textContent = 'Add course where I am';
  }

  root.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.count) {
      holeCount = Number(b.dataset.count);
      root.querySelectorAll('[data-count]').forEach((x) => x.classList.toggle('on', x === b));
    } else if (b.dataset.a === 'here') {
      b.disabled = true;
      try {
        const f = await gps.sample({ maxMs: 6000, want: 1, goodAcc: 100 });
        if (map) map.setView(ll(f), 16);
      } catch (err) { toast(err.message, 'warn'); }
      finally { b.disabled = false; }
    } else if (b.dataset.a === 'add') {
      const name = $('#acName', root).value.trim().replace(/\s+/g, ' ');
      if (name.length < 3) { toast('Give the course a name first.', 'warn'); $('#acName', root).focus(); return; }
      let centre = spot();
      if (!centre) {
        try { const f = await gps.sample({ maxMs: 6000, want: 1, goodAcc: 100 }); centre = { lat: f.lat, lon: f.lon }; }
        catch (err) { toast(err.message, 'warn'); return; }
      }
      b.disabled = true;
      const course = newCourse(db.uid(), name, Array(holeCount).fill(4), centre);
      course.holes.forEach((h) => { h.parEstimated = true; });
      course.source = 'manual';
      await db.put('courses', course);
      // Share it now; if someone already added it, bring in what they've set.
      let from = '';
      if (await share.publishNew(course)) {
        try { const r = await share.pullCourse(course); if (r.text) from = `, with ${r.text} from other players`; } catch { /* fine */ }
      }
      toast(`${course.name} added${from}. Place greens on the map, or tap Mark green on the hole map as you play.`);
      location.hash = `#/course/${course.id}`;
    }
  });
  return { destroy() { map?.remove(); } };
}

// Build a course from OpenStreetMap: holes, pars, tees, greens, slopes.
export async function addCourseFromMap(place, say = () => {}) {
  try {
    say(`Getting ${place.name} from OpenStreetMap…`);
    const osm = await loadCourseOsm(place);
    const holes = holesFromOsm(osm);
    const course = newCourse(db.uid(), place.name, holes ? holes.map((h) => h.par) : Array(18).fill(4), place.centre, holes ? holes.map((h) => h.si) : []);
    if (holes) holes.forEach((h, i) => {
      course.holes[i].tee = h.tee ? { ...h.tee, fromMap: true } : null;
      if (h.parEstimated) course.holes[i].parEstimated = true;
      if (h.green) course.holes[i].green = { ...h.green, estimated: true, fromHoleLine: true };
    });
    course.source = 'osm';
    // Greens and tees other players have placed on this course.
    const fromOthers = await share.pullForNewCourse(course);
    await db.put('courses', course);
    if (!holes && !fromOthers?.text) {
      toast(`${place.name} added. Its holes aren't numbered on the map, so set pars and greens yourself.`, 'warn');
      return course;
    }
    await downloadGreens(course, say, { osm });
    if (fromOthers?.text) {
      toast(`${course.name} added, with ${fromOthers.text} from other players.`);
      course.importNotes = [];
      await db.put('courses', course);
      return course;
    }
    if (!holes) return course;
    // Tell the player what the map didn't have.
    const notes = [];
    const missing = holes.filter((h) => !h.mapped).length;
    if (missing) notes.push(`${missing} hole${missing === 1 ? ' is' : 's are'} missing from the map`);
    const est = holes.filter((h) => h.parEstimated).length;
    if (est) notes.push(`${est === holes.length ? 'pars are' : `${est} pars are`} estimated from hole lengths (marked est.): check them against the card`);
    else if (holes.some((h) => h.mapped && !h.parMapped)) notes.push('some pars aren\'t on the map, so set them from the card');
    const approx = course.holes.filter((h) => h.green?.estimated).length;
    if (approx) notes.push(`${approx} green${approx === 1 ? ' is' : 's are'} approximate (from the hole lines): drag the flag on the hole map to fix`);
    course.importNotes = notes;
    await db.put('courses', course);
    if (notes.length) toast(`${course.name} added. ${notes[0][0].toUpperCase()}${notes[0].slice(1)}.`, 'warn');
    return course;
  } catch (err) {
    say(err.message); toast(err.message, 'warn');
    return null;
  }
}

export async function courseEditView(root, { courseId }) {
  const course = await db.get('courses', courseId);
  if (!course) { root.innerHTML = '<p class="empty">Course not found.</p>'; return {}; }
  const rounds = await db.byIndex('rounds', 'courseId', courseId);
  let isHome = (await db.getSetting('homeCourse', null)) === courseId;

  function draw() {
    const total = course.holes.reduce((a, h) => a + h.par, 0);
    const courseInfo = info('course-help', `<p>Tap a par in the table below to change it. Greens and tees can be placed on the map from anywhere.</p>
      <p><b>Update greens, tees and card</b> brings in the greens, tees, pars, stroke indexes, rating and slope other players have uploaded.</p>
      <p><b>Hole maps and green slopes</b> come from OpenStreetMap (greens, fairways, tees, bunkers and water) and Queensland LiDAR heights (green slopes, and uphill and downhill distances on the hole map). Needs signal once.</p>`);
    root.innerHTML = `
      <section class="page">
        <header class="page-head"><a class="back" href="#/courses">‹ Courses</a>
          <input class="title-input" id="cname" value="${esc(course.name)}" aria-label="Course name" autocomplete="off"></header>
        <p class="sub">Par ${total}${courseInfo.btn}</p>${courseInfo.body}
        <button class="btn ${isHome ? 'ghost' : 'primary'} wide home-toggle" data-a="home">${isHome ? '★ Your home course · tap to unset' : 'Make this my home course'}</button>
        ${course.importNotes?.length ? `<div class="note warn-note">From OpenStreetMap, with gaps: ${course.importNotes.map(esc).join('; ')}.</div>` : ''}
        <a class="btn primary wide" href="#/course/${courseId}/map/1">Place greens on the map</a>
        <button class="btn ghost wide" data-a="share">Update greens, tees and card</button>
        <p class="note" id="sprog">${course.sharedAt ? `Last updated from other players ${new Date(course.sharedAt).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })}.` : ''}</p>
        ${course.source && course.source !== 'osm' && !course.holes.some((h) => h.shape || h.features) && (course.centre ?? course.holes.find((h) => h.green)?.green)
          ? `<div class="note warn-note">Not on OpenStreetMap yet, so there are no hole maps or green outlines. <a href="${osmEditUrl(course.centre ?? course.holes.find((h) => h.green).green, 16)}" target="_blank" rel="noopener">Draw it in OpenStreetMap</a> (the boundary tagged <code>leisure=golf_course</code>, then greens and fairways), then tap Get hole maps below.</div>` : ''}
        <button class="btn ghost wide" data-a="greens"><span class="btn-label">${course.holes.some((h) => h.shape || h.features) ? 'Refresh' : 'Get'} hole maps and green slopes</span></button>
        <p class="note" id="gprog">${course.holes.filter((h) => h.shape).length ? `${course.holes.filter((h) => h.shape).length} of ${course.holes.length} greens have shape and slope data, ${course.holes.filter((h) => h.features?.fairways?.length).length} holes have fairways.` : ''}</p>
        ${terrainStatus(course) ? `<div class="heights-row"><p class="note" id="hprog">${esc(terrainStatus(course))}</p>${course.terrain?.z && !course.terrain.partial ? '' : '<button class="btn ghost small" data-a="heights"><span class="btn-label">Get heights</span></button>'}</div>` : ''}
        ${previewGrid(course, courseId)}
        ${titled('h2', 'Holes', 'course-count', 'Courses with more than 18 holes are split into nines (1–9, 10–18, 19–27…). You pick which ones when you tee off.')}
        <div class="seg small holes-count" role="group" aria-label="Number of holes">
          ${[9, 18, 27, 36].map((v) => `<button data-count="${v}" class="${course.holes.length === v ? 'on' : ''}">${v}</button>`).join('')}
        </div>
        ${titled('h2', 'Scorecard', 'course-gca', 'Look up scorecard fills in pars, hole lengths, rating and slope from GolfCourseAPI (needs your key in Backup & settings). Stroke indexes aren\'t in its data, so type those in the table below. Values from a lookup stay on this phone and aren\'t shared.')}
        <button class="btn ghost wide" data-a="lookup">Look up scorecard</button>
        ${course.scorecard ? `<p class="note">From GolfCourseAPI: ${esc(course.scorecard.name)}, ${esc(course.scorecard.tee)} tees${course.scorecard.from > 1 ? `, on holes ${course.scorecard.from} onward` : ''}.</p>` : ''}
        ${titled('h2', 'Rating for handicap', 'course-rating', 'From the scorecard, for the tees you play. Golf Australia cards list them as scratch (or course) rating and slope.')}
        <div class="rating-row">
          <label>Tees<input id="ctee" value="${esc(course.tee ?? '')}" placeholder="e.g. White" autocomplete="off"></label>
          <label>Rating<input id="crating" inputmode="decimal" value="${course.rating ?? ''}" placeholder="e.g. 68.8"></label>
          <label>Slope<input id="cslope" inputmode="numeric" value="${course.slope ?? ''}" placeholder="e.g. 125"></label>
        </div>
        <table class="par-table">
          <thead><tr><th>Hole</th><th>Par</th><th>Index</th><th>Green</th></tr></thead>
          <tbody>${course.holes.map((h) => `
            <tr><th>${h.n}</th>
              <td><div class="seg tiny ${h.parEstimated ? 'est' : ''}">${[3, 4, 5].map((p) => `<button data-hole="${h.n}" data-par="${p}" class="${h.par === p ? 'on' : ''}">${p}</button>`).join('')}</div>${h.parEstimated ? '<small class="est-tag">est.</small>' : ''}</td>
              <td><input class="si-input" data-si="${h.n}" inputmode="numeric" value="${h.si ?? ''}" aria-label="Stroke index, hole ${h.n}"></td>
              <td><a href="#/course/${courseId}/map/${h.n}" class="green-state ${h.green ? (h.green.estimated ? 'approx' : 'set') : ''}">${h.green ? (h.green.estimated ? 'Approx.' : 'Set') : 'Not set'}</a></td></tr>`).join('')}
          </tbody></table>
        <button class="btn ghost danger-text wide" data-a="delete">Delete course</button>
      </section>`;
  }
  draw();

  // Turn a button into a progress bar: a fill that grows with the work, the
  // step on it, and moving stripes while a step has no count.
  function progressButton(b, { short = null } = {}) {
    const label = b.querySelector('.btn-label');
    const was = label?.textContent ?? '';
    b.disabled = true;
    b.classList.add('progress');
    b.setAttribute('role', 'progressbar');
    b.setAttribute('aria-valuemin', '0');
    b.setAttribute('aria-valuemax', '100');
    let last = 0;
    const set = (msg, f) => {
      if (f != null && Number.isFinite(f)) last = Math.max(last, Math.min(1, f));
      b.style.setProperty('--p', `${Math.round(last * 100)}%`);
      b.setAttribute('aria-valuenow', String(Math.round(last * 100)));
      if (label && short) label.textContent = `${short} ${Math.round(last * 100)}%`;
      else if (label && msg) label.textContent = msg.length > 48 ? `${msg.slice(0, 46)}…` : msg;
    };
    set(null, 0);
    return {
      set,
      done() {
        b.classList.remove('progress');
        ['role', 'aria-valuemin', 'aria-valuemax', 'aria-valuenow'].forEach((a) => b.removeAttribute(a));
        b.style.removeProperty('--p');
        if (label) label.textContent = was;
        b.disabled = false;
      },
    };
  }

  root.addEventListener('change', async (e) => {
    const t = e.target;
    if (t.id === 'cname') {
      course.name = t.value.trim() || 'Untitled course';
      await db.put('courses', course);
      toast('Name saved');
    } else if (t.id === 'ctee') {
      course.tee = t.value.trim();
      markEdited(course, 'tee');
      await db.put('courses', course);
      toast('Tees saved');
    } else if (t.id === 'crating' || t.id === 'cslope') {
      const v = parseFloat(t.value.replace(',', '.'));
      const [key, lo, hi] = t.id === 'crating' ? ['rating', 50, 85] : ['slope', 55, 155];
      if (t.value.trim() === '') course[key] = null;
      else if (!Number.isFinite(v) || v < lo || v > hi) { toast(`${key === 'rating' ? 'Rating' : 'Slope'} should be between ${lo} and ${hi}`, 'warn'); t.value = course[key] ?? ''; return; }
      else course[key] = key === 'slope' ? Math.round(v) : Math.round(v * 10) / 10;
      markEdited(course, key);
      await db.put('courses', course);
      toast(`${key === 'rating' ? 'Rating' : 'Slope'} saved`);
    } else if (t.dataset.si) {
      const v = parseInt(t.value, 10);
      const h = course.holes[Number(t.dataset.si) - 1];
      h.si = Number.isFinite(v) && v >= 1 && v <= course.holes.length ? v : null;
      t.value = h.si ?? '';
      markEdited(h, 'si');
      await db.put('courses', course);
    }
  });
  root.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.a === 'home') {
      isHome = !isHome;
      await db.setSetting('homeCourse', isHome ? courseId : null);
      toast(isHome ? `${course.name} is your home course` : 'No home course: the home screen shows the nearest course');
      draw();
      return;
    }
    if (b.dataset.par) {
      const hh = course.holes[Number(b.dataset.hole) - 1];
      hh.par = Number(b.dataset.par);
      delete hh.parEstimated;
      markEdited(hh, 'par');
      await db.put('courses', course);
      draw();
    } else if (b.dataset.a === 'lookup') {
      const key = await db.getSetting('gcaKey', '');
      if (!key) { toast('Add your GolfCourseAPI key in Backup & settings first.', 'warn'); return; }
      lookupSheet(course, key, () => draw());
    } else if (b.dataset.count) {
      const want = Number(b.dataset.count);
      const have = course.holes.length;
      if (want === have) return;
      if (want < have) {
        const usedHoles = new Set(rounds.flatMap((r) => [...(r.holeList ?? []), ...Object.keys(r.holes ?? {}).map(Number)]).map(baseHoleN));
        const lost = course.holes.slice(want).filter((h) => usedHoles.has(h.n)).map((h) => h.n);
        if (lost.length) { toast(`Rounds use holes ${lost[0]}–${lost.at(-1)}, so they can't be removed.`, 'warn'); return; }
        if (!(await confirmSheet(`Remove holes ${want + 1}–${have} and anything set on them?`, 'Remove holes'))) return;
        course.holes = course.holes.slice(0, want);
      } else {
        for (let n = have + 1; n <= want; n++) course.holes.push({ n, par: 4, parEstimated: true, si: null, green: null, front: null, back: null, tee: null });
      }
      delete course.lastLayout;
      markEdited(course, 'holes');
      await db.put('courses', course);
      toast(`${course.name} now has ${want} holes`);
      draw();
    } else if (b.dataset.a === 'share') {
      const el = $('#sprog', root);
      b.disabled = true;
      if (el) el.textContent = 'Updating…';
      try {
        const r = await share.pullCourse(course);
        if (!r.found) {
          toast("Nobody has uploaded this course yet. Use Update courses in Backup to share yours.", 'warn');
          if (el) el.textContent = 'Not on the course server yet.';
          return;
        }
        toast(`${r.text ? `Updated ${r.text}` : 'Already up to date'}. ${r.counts}.`);
        if (r.summary.holesAdded) delete course.lastLayout;
        if (r.summary.moved.length) {
          if (el) el.textContent = 'Getting the outlines for moved greens…';
          await downloadGreens(course, (m) => { const e2 = $('#sprog', root); if (e2) e2.textContent = m; });
        }
        draw();
      } catch (err) {
        toast(err.message, 'warn');
        if (el) el.textContent = err.message;
      } finally { b.disabled = false; }
    } else if (b.dataset.a === 'greens' || b.dataset.a === 'heights') {
      // The button becomes a progress bar while it runs.
      const bar = progressButton(b, { short: b.dataset.a === 'heights' ? 'Getting' : null });
      let last = '';
      const say = (msg, f) => { if (msg) last = msg; bar.set(msg, f); };
      if (b.dataset.a === 'greens') await downloadGreens(course, say);
      else await getHeights(course, say);
      bar.done();
      draw();
      // The outcome stays under the button.
      const after = $(b.dataset.a === 'greens' ? '#gprog' : '#hprog', root);
      if (after && last) after.textContent = last;
    } else if (b.dataset.a === 'delete') {
      if (rounds.length) { toast(`This course has ${rounds.length} rounds. Delete them first.`, 'warn'); return; }
      if (await confirmSheet(`Delete ${course.name}?`, 'Delete course')) {
        await db.del('courses', courseId);
        location.hash = '#/courses';
      }
    }
  });
  return {};
}

// Map editor: pan the crosshair onto a spot and tap a button to drop a point.
export async function courseMapView(root, { courseId, hole }) {
  const course = await db.get('courses', courseId);
  if (!course) { root.innerHTML = '<p class="empty">Course not found.</p>'; return {}; }
  const n = Math.min(Math.max(1, hole), course.holes.length);
  const h = course.holes[n - 1];

  root.innerHTML = `
    <section class="map-editor">
      <header class="hole-head">
        <a class="nav-btn" href="#/course/${courseId}/map/${n - 1}" ${n === 1 ? 'aria-disabled="true" tabindex="-1"' : ''} aria-label="Previous hole">‹</a>
        <div class="hole-title"><span class="hole-no">${n}</span><span class="hole-meta"><b>Par ${h.par}</b><span>${esc(course.name)}</span></span></div>
        <a class="nav-btn" href="${n === course.holes.length ? `#/course/${courseId}` : `#/course/${courseId}/map/${n + 1}`}" aria-label="Next hole">›</a>
      </header>
      <div class="map-wrap tall">
        <div id="map" class="map"></div>
        <div class="crosshair" aria-hidden="true"></div>
        <div class="yardage" id="len"></div>
      </div>
      <p class="hint">Move the map until the cross sits on the spot, then tap what it is.</p>
      <div class="drop-grid">
        <button class="btn primary" data-p="green">Green centre</button>
        <button class="btn ghost" data-p="tee">Tee</button>
        <button class="btn ghost" data-p="front">Green front</button>
        <button class="btn ghost" data-p="back">Green back</button>
      </div>
      <div class="drop-grid">
        <button class="btn ghost" data-a="here">Use my position for green centre</button>
        <button class="btn ghost danger-text" data-a="clear">Clear this hole</button>
      </div>
      <a class="btn ghost wide" href="#/course/${courseId}">Done</a>
    </section>`;

  if (!hasMap()) { $('#map', root).innerHTML = '<p class="map-off">The map needs signal the first time.</p>'; return {}; }
  const prev = course.holes[n - 2];
  const map = createMap($('#map', root), h.green ?? h.tee ?? prev?.green ?? course.centre ?? DEFAULT_CENTRE, 17);
  const layer = window.L.layerGroup().addTo(map);
  if (!fit(map, [h.tee, h.green, h.front, h.back], 19) && prev?.green) map.setView(ll(prev.green), 17);

  function draw() {
    layer.clearLayers();
    if (h.green) {
      circle(h.green, greenRadius(h), 'green-ring').addTo(layer);
      pin(h.green, 'flag', '<span></span>').addTo(layer);
    }
    if (h.front) pin(h.front, 'edge', '').addTo(layer);
    if (h.back) pin(h.back, 'edge', '').addTo(layer);
    if (h.tee) pin(h.tee, 'tee', 'T').addTo(layer);
    $('#len', root).innerHTML = h.tee && h.green
      ? `<div class="yd"><span>${Math.round(distance(h.tee, h.green))}</span><i>Tee to centre</i></div>`
      : `<div class="yd-note">${h.green ? 'Add the tee to see the hole length.' : 'No green yet.'}</div>`;
  }
  draw();

  root.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.p) {
      const c = map.getCenter();
      h[b.dataset.p] = { lat: c.lat, lon: c.lng, ...(b.dataset.p === 'green' ? { estimated: false } : {}) };
      markEdited(h, b.dataset.p);
      await db.put('courses', course);
      draw();
      toast(`${b.textContent} saved`);
    } else if (b.dataset.a === 'here') {
      let f;
      try { b.disabled = true; f = await gps.sample({ maxMs: 5000 }); }
      catch (err) { toast(err.message, 'warn'); return; }
      finally { b.disabled = false; }
      h.green = { lat: f.lat, lon: f.lon, estimated: false };
      markEdited(h, 'green');
      map.setView(ll(f), 19);
      await db.put('courses', course);
      draw();
      toast('Green centre saved');
    } else if (b.dataset.a === 'clear') {
      if (await confirmSheet(`Clear the green and tee for hole ${n}?`, 'Clear hole')) {
        h.green = h.front = h.back = h.tee = null;
        delete h.shape;
        markEdited(h, 'green', 'front', 'back', 'tee');
        await db.put('courses', course);
        draw();
      }
    }
  });
  return { destroy() { map.remove(); } };
}

// Search GolfCourseAPI, pick the course and tee, apply the card. With
// `place` (a course already picked), it opens at the tees.
function lookupSheet(course, key, onDone, { place = null, onClose = null } = {}) {
  const near = course.centre ?? course.holes.find((h) => h.green)?.green ?? null;
  let results = [], picked = null;
  sheet(`
    <h3 class="sheet-title">Look up scorecard</h3>
    <form class="find-form" id="lkForm">
      <input id="lkQ" type="search" value="${esc(course.name.replace(/\b(golf|country|club|course|inc\.?)\b/gi, '').replace(/\s+/g, ' ').trim())}" aria-label="Course name" enterkeyhint="search">
      <button class="btn primary" type="submit">Search</button>
    </form>
    <div id="lkBody"><p class="sheet-note">Each search uses one of your daily lookups.</p></div>`,
  (el, close) => {
    const body = el.querySelector('#lkBody');
    const say = (t) => { body.innerHTML = `<p class="sheet-note">${esc(t)}</p>`; };
    const showCourses = () => {
      body.innerHTML = results.length ? `<ul class="course-list find-results">${results.map((r, i) => `
        <li><button data-lk="${i}"><span>${esc(r.name)}<small>${esc([r.where, r.km != null ? `${r.km.toFixed(1)} km away` : '', `${r.teeCount} tee${r.teeCount === 1 ? '' : 's'}`].filter(Boolean).join(' · '))}</small></span><i>Pick</i></button></li>`).join('')}</ul>`
        : '<p class="sheet-note">No match. Try the club name only, or the suburb.</p>';
    };
    const showTees = () => {
      const N = course.holes.length;
      const starts = [1, 10, 19, 28].filter((s) => s + Math.min(...picked.tees.map((t) => t.holes.length)) - 1 <= N);
      body.innerHTML = `
        <p class="sheet-label">${esc(picked.name)}: which tees?</p>
        <ul class="course-list find-results">${picked.tees.map((t, i) => `
          <li><button data-tee="${i}"><span>${esc(t.name)} <small>${t.gender === 'female' ? 'women' : 'men'} · ${t.holes.length} holes · par ${t.par}${t.metres ? ` · ${t.metres.toLocaleString()} m` : ''}${t.rating ? ` · rating ${t.rating}` : ''}${t.slope ? ` / slope ${t.slope}` : ''}</small></span><i>Use</i></button></li>`).join('')}</ul>
        ${starts.length > 1 ? `<p class="sheet-label">Fill from hole</p><div class="seg small" id="lkFrom">${starts.map((s, i) => `<button data-from="${s}" class="${i === 0 ? 'on' : ''}">${s}</button>`).join('')}</div>` : ''}`;
    };
    if (onClose) el.addEventListener('close', () => onClose());
    if (place) { picked = place; showTees(); }
    el.querySelector('#lkForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const q = el.querySelector('#lkQ').value.trim();
      if (q.length < 3) { say('Type at least 3 letters.'); return; }
      say('Searching…');
      try { results = (await searchScorecards(q, { key, near })); showCourses(); } catch (err) { say(err.message); }
    });
    el.addEventListener('click', async (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.lk) {
        picked = results[Number(b.dataset.lk)];
        if (!picked.tees.length) {
          say('Getting the full scorecard…');
          try { picked = { ...picked, ...(await getScorecard(picked.id, { key })) }; } catch (err) { say(err.message); return; }
          if (!picked.tees.length) { say("GolfCourseAPI has no hole-by-hole card for this course."); return; }
        }
        showTees();
      } else if (b.dataset.from) {
        el.querySelectorAll('[data-from]').forEach((x) => x.classList.toggle('on', x === b));
      } else if (b.dataset.tee) {
        const tee = picked.tees[Number(b.dataset.tee)];
        const from = Number(el.querySelector('[data-from].on')?.dataset.from ?? 1);
        const n = applyScorecard(course, picked, tee, from);
        await db.put('courses', course);
        toast(`Filled ${n} holes from the ${tee.name} card${tee.rating && tee.slope ? ', with rating and slope' : ''}${tee.holes.some((h) => h.si) ? '' : '. Add stroke indexes from the card'}`);
        close(); onDone?.();
      }
    });
  });
}

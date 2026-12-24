// Courses (0.25.0): your courses as glass cards over an atlas of their plates
// (the course from above, its ground in relief, the plate of the card in the
// middle of the screen), finding and adding a course over a compass chart, a
// course's own screen over its plate, Add it yourself, and the map editor for
// placing greens and tees. Scenes in views/coursesart.js, motion in
// coursesfx.js; design in docs/plan/courses-page.md.
import * as db from '../db.js';
import { newCourse, DEFAULT_CENTRE } from '../config.js';
import { distance } from '../geo.js';
import { createMap, pin, circle, fit, ll, hasMap } from '../map.js';
import { greenRadius, baseHoleN } from '../stats.js';
import * as gps from '../gps.js';
import { $, esc, toast, confirmSheet, info, titled, sheet } from '../ui.js';
import { downloadGreens, getHeights } from './green.js';
import { terrainStatus } from '../terrain.js';
import { holePreview } from './holeart.js';
import { searchCourses, nearbyCourses, loadCourseOsm, holesFromOsm, mergeCourseResults, nameScore, osmEditUrl } from '../greens.js';
import { searchScorecards, getScorecard, applyScorecard } from '../scorecards.js';
import { markEdited } from '../coursemerge.js';
import * as share from '../share.js';
import { courseCentre } from '../coursestats.js';
import { reducedMotion } from '../motion.js';
import {
  coursesStageHtml, courseStageHtml, addStageHtml, chartLayout, redrawChart, COURSES_SCENES, showPlate, setCredit, addGround, CHART_MINI,
  lightHoles, thumbSvg, courseFacts, setSearch, showFinds, COURSE_FRAME, LIST_FRAME,
} from './coursesart.js';
import { mountCoursesFx, coursesOpening, courseOpening, addOpening, titleIn } from '../coursesfx.js';

// A title, letter by letter (the words kept whole), for the opening.
const letters = (t) => `<span class="sr-only">${esc(t)}</span><span class="ltrs" aria-hidden="true">${String(t).split(/(\s+)/).map((w) => (/^\s+$/.test(w) ? ' '
  : `<span class="wd">${[...w].map((c) => `<span class="ltr">${esc(c)}</span>`).join('')}</span>`)).join('')}</span>`;
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const shortDate = (iso) => new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: new Date(iso).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
// Where a scene times itself: the top and the foot of the open stretch under a title.
const MARKS = '<i data-fx-mark="gap-top"></i><i class="end" data-fx-mark="gap-end"></i>';

const svgIc = (d) => `<svg class="ic" viewBox="0 0 20 20" aria-hidden="true">${d}</svg>`;
const ICON = {
  plus: svgIc('<path d="M10 4v12M4 10h12"/>'),
  search: svgIc('<circle cx="8.6" cy="8.6" r="5.3"/><path d="M12.5 12.5 17 17"/>'),
  locate: svgIc('<path d="M16.8 3.2 3.4 9.1l5.7 1.8 1.8 5.7z"/>'),
  pencil: svgIc('<path d="M12.6 4.4l3 3-8.8 8.8-3.7.7.7-3.7z"/><path d="M11 6l3 3"/>'),
  layers: svgIc('<path d="M10 3.2 2.8 7 10 10.8 17.2 7z"/><path d="M2.8 10.4 10 14.2l7.2-3.8"/><path d="M2.8 13.8 10 17.6l7.2-3.8"/>'),
  contours: svgIc('<path d="M2.6 15.5c2.2-1.6 3.6-5.2 7.4-5.2s5.2 3.6 7.4 5.2"/><path d="M5.6 15.5c1.3-1 2.2-2.8 4.4-2.8s3.1 1.8 4.4 2.8"/><path d="M4 11.2C5.6 7.8 7.4 4.4 10 4.4s4.4 3.4 6 6.8"/>'),
  people: svgIc('<circle cx="7.4" cy="7" r="2.7"/><path d="M2.6 16.4c.6-2.9 2.5-4.4 4.8-4.4s4.2 1.5 4.8 4.4"/><circle cx="13.9" cy="7.7" r="2.1"/><path d="M14.2 11.8c1.8.2 2.8 1.6 3.2 3.6"/>'),
  flag: svgIc('<path d="M6 17.4V2.8"/><path d="M6 3.4l8.8 3-8.8 3.1"/><path d="M3.6 17.4h5"/>'),
  star: svgIc('<path d="m10 2.8 2.2 4.6 5 .7-3.6 3.5.9 5L10 14.2l-4.5 2.4.9-5-3.6-3.5 5-.7z"/>'),
  card: svgIc('<rect x="2.6" y="4" width="14.8" height="12" rx="2.2"/><path d="M2.6 8.2h14.8M7.4 8.2V16"/>'),
  trash: svgIc('<path d="M3.4 5.6h13.2M8 5.6V3.8h4v1.8M5 5.6l.8 10.8h8.4l.8-10.8"/>'),
  check: svgIc('<path d="M4.6 10.4 8.3 14l7.1-7.6"/>'),
  pin: svgIc('<path d="M10 17.6s-5.4-5.2-5.4-9.2a5.4 5.4 0 0 1 10.8 0c0 4-5.4 9.2-5.4 9.2z"/><circle cx="10" cy="8.4" r="1.9"/>'),
  holes: svgIc('<path d="M5.4 16.8V3.4"/><path d="M5.4 3.8l6.6 2.3-6.6 2.3"/><ellipse cx="10.6" cy="16.6" rx="6" ry="1.6"/>'),
  gauge: svgIc('<path d="M3.4 14.2a6.6 6.6 0 1 1 13.2 0"/><path d="M10 14.2l3.2-4.4"/>'),
};

// Where an element sits on the page by layout, so a card still sliding in
// (its reveal) is measured where it will settle.
const pageTop = (el) => { let y = 0; for (let n = el; n; n = n.offsetParent) y += n.offsetTop; return y; };

const SOURCE_LABEL = { osm: 'OpenStreetMap', shared: 'Added by players', gca: 'GolfCourseAPI · not on the map yet' };
const KICKER_SOURCE = { osm: 'From OpenStreetMap', shared: 'From other players', gca: 'From GolfCourseAPI', manual: 'Added by you' };

// Where the list was when a course was opened from it (and which plate it
// showed), so coming back lands on the same card (until another tab opens).
let back = null;
if (typeof addEventListener !== 'undefined') {
  addEventListener('hashchange', () => {
    if (back && !location.hash.startsWith('#/course/') && location.hash !== '#/courses') back = null;
  });
}

// Where to centre a search: you, or the middle of your other courses.
function searchCentre(courses) {
  const fix = gps.latest();
  if (fix) return { lat: fix.lat, lon: fix.lon };
  const centres = courses.map((c) => c.centre).filter(Boolean);
  return centres.length ? { lat: centres.reduce((a, c) => a + c.lat, 0) / centres.length, lon: centres.reduce((a, c) => a + c.lon, 0) / centres.length } : null;
}

// A position from the last half hour, else nothing.
function freshFix() {
  const f = gps.latest();
  return f && (!f.time || Date.now() - f.time < 30 * 60e3) ? f : null;
}

// Where the chart centres: you (if the phone knows), else your home course,
// else the middle of your courses, else Brisbane.
function chartCentre(courses, homeId) {
  const fix = freshFix();
  if (fix) return { centre: { lat: fix.lat, lon: fix.lon }, you: true };
  const home = courses.find((c) => c.id === homeId);
  const hc = home && courseCentre(home);
  if (hc) return { centre: hc, you: false };
  const cs = courses.map(courseCentre).filter(Boolean);
  if (cs.length) return { centre: { lat: cs.reduce((a, c) => a + c.lat, 0) / cs.length, lon: cs.reduce((a, c) => a + c.lon, 0) / cs.length }, you: false };
  return { centre: DEFAULT_CENTRE, you: false };
}

// GolfCourseAPI search, keeping results whose name matches (or all of them
// if none does: its own search already matched something).
async function searchGca(q, key, near) {
  const list = (await searchScorecards(q, { key, near })).map((r) => ({ ...r, source: 'gca', gca: r }));
  const named = list.filter((r) => nameScore(q, r.name) > 0 || nameScore(q, r.club ?? '') > 0);
  return named.length ? named : list;
}

// The ground under a plate (relief and contours) is worked out when the
// phone has a moment, so the plate itself draws in straight away.
function groundJobs(stage, byId) {
  let job = null, dead = false;
  const cancel = () => {
    if (!job) return;
    if (job.idle) cancelIdleCallback(job.id); else clearTimeout(job.id);
    job = null;
  };
  return {
    soon() {
      if (job || dead || !stage?.querySelector('.cp-plate[data-ground="later"]')) return;
      const run = () => { job = null; if (!dead && addGround(stage, byId)) setCredit(stage); };
      job = typeof requestIdleCallback === 'function' ? { idle: true, id: requestIdleCallback(run, { timeout: 900 }) } : { idle: false, id: setTimeout(run, 380) };
    },
    stop() { dead = true; cancel(); },
  };
}

// ---------- your courses ----------
// One course's card: the course from above, its name, holes, par and
// length, what's on the map, and how many rounds you've played there.
function cardHtml(c, f, isHome) {
  const meta = [plural(f.holes, 'hole'), `Par ${f.par}`, f.metres ? `${f.metres.toLocaleString('en-AU')} m` : null].filter(Boolean).join(' · ');
  const tags = [];
  if (f.mapped) tags.push(['t-map', f.mapped >= f.holes ? 'Hole maps' : `Hole maps ${f.mapped}/${f.holes}`]);
  else if (!f.greens) tags.push(['t-warn', 'Not on the map yet']);
  if (f.greens) tags.push([f.greens >= f.holes ? 't-ok' : 't-part', `Greens ${f.greens}/${f.holes}`]);
  if (f.heights) tags.push(['t-ok', 'Heights']);
  const said = [c.name, isHome ? 'your home course' : null, meta, plural(f.rounds, 'round')].filter(Boolean).join(', ');
  return `<a class="course-card${isHome ? ' home' : ''}" href="#/course/${esc(c.id)}" data-cid="${esc(c.id)}" data-fx-id="c:${esc(c.id)}" aria-label="${esc(said)}">
      <span class="cc-map" aria-hidden="true">${thumbSvg(c)}${isHome ? `<i class="cc-star">${ICON.star}</i>` : ''}</span>
      <span class="cc-main" aria-hidden="true">
        <span class="cc-name">${esc(c.name)}</span>
        <span class="cc-meta">${isHome ? '<b>Home</b> · ' : ''}${esc(meta)}</span>
        ${tags.length ? `<span class="cc-tags">${tags.map(([k, t]) => `<i class="${k}">${esc(t)}</i>`).join('')}</span>` : ''}
      </span>
      <span class="cc-side${f.rounds ? '' : ' none'}" aria-hidden="true"><b class="cnt">${f.rounds}</b><small>${f.rounds === 1 ? 'round' : 'rounds'}</small></span>
    </a>`;
}

// The search: a name, or the courses near you; results numbered like their pins on the chart.
const FIND_HTML = `
      <div class="find-card" data-fx-id="find">
        <form class="find-form" id="findForm" role="search">
          <label class="ff-field">${ICON.search}<input id="findQ" type="search" placeholder="Course name" autocomplete="off" enterkeyhint="search" aria-label="Course name"></label>
          <button class="ff-go" type="submit">Search</button>
        </form>
        <button class="ff-near" type="button" data-a="near">${ICON.locate}<span>Courses near me</span></button>
      </div>
      <p class="find-msg" id="findMsg" aria-live="polite"></p>
      <ul class="find-list" id="found"></ul>
      <div id="findMore"></div>
      <a class="find-own" id="addOwn" href="#/courses/add" data-fx-id="own">
        <i class="fo-ic" aria-hidden="true">${ICON.pin}</i>
        <span><b>Not listed? Add it yourself</b><small>Name it and put it on the map</small></span>
        <i class="chev" aria-hidden="true"></i>
      </a>`;

function hitHtml(r, i, no) {
  const where = [SOURCE_LABEL[r.source], r.where && r.where !== SOURCE_LABEL[r.source] ? r.where : '', r.km != null ? `${r.km.toFixed(1)} km away` : ''].filter(Boolean).join(' · ');
  return `<li><button type="button" class="find-hit" data-pick="${i}" data-fx-id="f:${no}:${i}" aria-label="${esc(`Add ${r.name}. ${where}`)}">
      <i class="fh-n${r.centre ? '' : ' off'}" aria-hidden="true">${i + 1}</i>
      <span class="fh-main" aria-hidden="true"><b>${esc(r.name)}</b><small>${esc(where)}</small></span>
      <span class="fh-add" aria-hidden="true">${ICON.plus}Add</span>
    </button></li>`;
}

export async function coursesView(root) {
  const [all, savedHome, rounds] = await Promise.all([db.all('courses'), db.getSetting('homeCourse', null), db.all('rounds')]);
  const homeId = all.some((c) => c.id === savedHome) ? savedHome : null;
  // Home first, then by name.
  const courses = [...all].sort((a, b) => (b.id === homeId) - (a.id === homeId) || a.name.localeCompare(b.name));
  const byId = new Map(courses.map((c) => [c.id, c]));
  const roundsOf = new Map();
  for (const r of rounds) { if (!roundsOf.has(r.courseId)) roundsOf.set(r.courseId, []); roundsOf.get(r.courseId).push(r); }
  const facts = new Map(courses.map((c) => [c.id, courseFacts(c, roundsOf.get(c.id) ?? [])]));
  const home = byId.get(homeId) ?? null;
  const holeCount = courses.reduce((a, c) => a + c.holes.length, 0);
  const at = chartCentre(courses, homeId);
  // Back from a course: the list where it was, on the same plate.
  const was = back;
  back = null;
  const first = (was && byId.get(was.cid)) || courses[0] || null;

  const homeInfo = info('courses-home', home ? 'Your home course shows on the home screen with its stats. Open another course to change it.' : 'Open a course and turn on Home course to show it on the home screen. Until then the home screen shows the course nearest you.');
  const findInfo = info('courses-find', 'Searches OpenStreetMap (holes, pars, tees and green outlines filled in where it has them), courses other players have added, then GolfCourseAPI if you\'ve set a key. What it finds drops onto the chart as numbered pins.');
  const find = courses.length ? `
    <div class="cl-grp cl-find" data-grp="find">
      <div class="grp-hero cl-sec" id="findHead">
        <h2 class="grp-title">${letters('Add a course')}${findInfo.btn}</h2>
        <p class="grp-tag">From OpenStreetMap and other players</p>
        ${findInfo.body}
      </div>
      <div class="cl-gap find-gap" aria-hidden="true">${MARKS}</div>
      ${FIND_HTML}
    </div>` : `
    <div class="cl-grp cl-find" data-grp="find">
      <header class="cl-hero">
        <p class="cl-kicker">Start here</p>
        <h1 class="cl-title">${letters('Courses')}</h1>
        <p class="cl-sub">Find your course and it's ready to play${findInfo.btn}</p>${findInfo.body}
      </header>
      <div class="cl-gap find-gap" aria-hidden="true">${MARKS}</div>
      ${FIND_HTML}
    </div>`;
  root.innerHTML = `<div class="fx-stage" aria-hidden="true">${coursesStageHtml({ first, chart: chartLayout({ ...at, courses, homeId }) })}</div><div class="fx-cap" aria-hidden="true"></div>
    <section class="page courses-page">
      ${courses.length ? `<div class="cl-grp" data-grp="atlas">
        <header class="cl-hero">
          <p class="cl-kicker">${plural(courses.length, 'course')} · ${plural(holeCount, 'hole')}</p>
          <h1 class="cl-title">${letters('Courses')}</h1>
          <p class="cl-sub">${home ? `<i class="cl-star" aria-hidden="true">${ICON.star}</i><span>Home: ${esc(home.name)}</span>` : '<span>No home course yet</span>'}${homeInfo.btn}</p>${homeInfo.body}
          <div class="cl-actions"><button type="button" class="cl-add" data-a="find">${ICON.plus}<span>Add a course</span></button></div>
        </header>
        <div class="cl-gap" aria-hidden="true">${MARKS}</div>
        <div class="cl-list">${courses.map((c) => cardHtml(c, facts.get(c.id), c.id === homeId)).join('')}</div>
      </div>` : ''}
      ${find}
    </section>`;

  const stage = root.querySelector('.fx-stage');
  const page = root.querySelector('.courses-page');
  document.body.classList.add('fx-body');
  const ground = groundJobs(stage, (id) => byId.get(id));
  setCredit(stage);

  // The atlas shows the plate of the course whose card is in the middle of
  // the screen. A change waits a moment, so a fling past a card doesn't flicker.
  let tops = [], shown = first?.id ?? null, pending = null, plateTimer = 0;
  const onMeasure = ({ page: p }) => {
    tops = [...p.querySelectorAll('.course-card')].map((el) => [pageTop(el), el.dataset.cid]);
  };
  const onFrame = ({ raw, vh }) => {
    if (!tops.length) return;
    const focus = raw + vh * 0.55;
    let i = 0;
    for (let j = 0; j < tops.length; j++) if (tops[j][0] <= focus) i = j;
    const want = tops[i][1];
    if (want === (pending ?? shown)) return;
    clearTimeout(plateTimer);
    if (want === shown) { pending = null; return; }
    pending = want;
    plateTimer = setTimeout(() => {
      shown = pending;
      pending = null;
      if (showPlate(stage, byId.get(shown), LIST_FRAME)) { setCredit(stage); ground.soon(); }
    }, 260);
  };

  const fx = mountCoursesFx(root, { scenes: COURSES_SCENES, onMeasure, onFrame });
  coursesOpening(page);
  ground.soon();
  if (was && courses.length) {
    const y = was.y;
    requestAnimationFrame(() => { scrollTo(0, y); fx.refresh(); });
  }

  // ---- finding a course ----
  let results = [], lastQ = '', lastNear = null, searchNo = 0;
  const msg = (text) => { $('#findMsg', root).textContent = text; };
  const showResults = (list, empty) => {
    results = list;
    searchNo += 1;
    fx.before();
    $('#found', root).innerHTML = list.map((r, i) => hitHtml(r, i, searchNo)).join('');
    msg(list.length ? `${plural(list.length, 'course')} found. Tap one to add it.` : empty);
    setSearch(stage, 'idle');
    showFinds(stage, list);
    fx.refresh();
  };
  const fail = (text) => { msg(text); setSearch(stage, 'idle'); };
  // Offer GolfCourseAPI when it wasn't searched (it costs one daily lookup).
  const offerGca = (show) => {
    fx.before();
    $('#findMore', root).innerHTML = show ? `<button type="button" class="find-gca" data-a="gca" data-fx-id="gca:${searchNo}">${ICON.search}<span>Not here? Search GolfCourseAPI too <small>1 lookup</small></span></button>` : '';
    fx.refresh();
  };
  // The chart centres on you once the phone knows where you are.
  const centreOn = (pos) => {
    const art = stage.querySelector('.chart .scn-art');
    const wrap = art?.querySelector('.ch-wrap');
    if (!art || (wrap?.dataset.lat && distance({ lat: Number(wrap.dataset.lat), lon: Number(wrap.dataset.lon) }, pos) < 400 && art.querySelector('.ch-you'))) return;
    redrawChart(stage, chartLayout({ centre: { lat: pos.lat, lon: pos.lon }, courses, homeId, you: true }));
    fx.refresh();
  };

  $('#findForm', root).addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = $('#findQ', root);
    const q = input.value.trim();
    $('#addOwn', root).href = `#/courses/add?q=${encodeURIComponent(q)}`;
    if (q.length < 3) { msg('Type at least 3 letters of the course name.'); return; }
    // Put the keyboard away so the results and the chart show.
    input.blur();
    msg('Searching…');
    setSearch(stage, 'search');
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
      msg('Not on the map. Trying GolfCourseAPI…');
      try { list = await searchGca(q, key, near); gcaSearched = true; }
      catch (err) { if (osm.status === 'rejected') { fail(err.message); return; } gcaErr = ` (${err.message})`; }
    }
    if (!list.length && osm.status === 'rejected' && !gcaSearched) { fail(osm.reason.message); return; }
    showResults(list, `No course matching "${q}" on OpenStreetMap${key ? ', from other players or in GolfCourseAPI' : ' or from other players'}. Check the spelling, or add it yourself below so other players can find it too.${gcaErr}`);
    offerGca(!!key && !gcaSearched && list.length > 0);
  });

  root.addEventListener('click', async (e) => {
    const card = e.target.closest('.course-card');
    if (card) { back = { y: scrollY, cid: shown ?? card.dataset.cid }; return; }
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.a === 'find') {
      // To the search, without the keyboard (tap the box to type).
      $('#findHead', root)?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
    } else if (b.dataset.a === 'gca') {
      const key = await db.getSetting('gcaKey', '');
      offerGca(false);
      msg('Searching GolfCourseAPI…');
      setSearch(stage, 'search');
      try {
        const more = await searchGca(lastQ, key, lastNear);
        showResults(mergeCourseResults([results, more]), 'GolfCourseAPI has nothing matching either.');
      } catch (err) { fail(err.message); }
    } else if (b.dataset.a === 'near') {
      msg('Finding where you are…');
      setSearch(stage, 'locate');
      offerGca(false);
      try {
        const pos = await gps.sample({ maxMs: 6000, want: 1, goodAcc: 100 });
        centreOn(pos);
        msg('Looking for courses nearby…');
        setSearch(stage, 'search');
        const [osm, shared] = await Promise.allSettled([nearbyCourses(pos), share.nearbyShared(pos)]);
        if (osm.status === 'rejected' && !shared.value?.length) throw osm.reason;
        showResults(mergeCourseResults([osm.value, shared.value]).sort((x, y) => (x.km ?? 1e9) - (y.km ?? 1e9)), 'No golf courses mapped within 25 km. Add yours with Not listed? below.');
      } catch (err) { fail(err.message); }
    } else if (b.dataset.pick) {
      const place = results[Number(b.dataset.pick)];
      const existing = courses.find((c) => c.name.toLowerCase() === place.name.toLowerCase());
      if (existing && !(await confirmSheet(`You already have ${existing.name}. Add another copy?`, 'Add copy', false))) {
        location.hash = `#/course/${existing.id}`; return;
      }
      root.querySelectorAll('[data-pick]').forEach((x) => { x.disabled = true; });
      b.classList.add('adding');
      setSearch(stage, 'search');
      const done = (course) => {
        setSearch(stage, 'idle');
        if (course) location.hash = `#/course/${course.id}`;
        else { b.classList.remove('adding'); root.querySelectorAll('[data-pick]').forEach((x) => { x.disabled = false; }); }
      };
      if (place.source === 'shared') done(await addCourseFromShared(place, msg));
      else if (place.source === 'gca') await addCourseFromGca(place, msg, done);
      else done(await addCourseFromMap(place, msg));
    }
  });

  return {
    destroy() {
      clearTimeout(plateTimer);
      ground.stop();
      fx.destroy();
      document.body.classList.remove('fx-body');
    },
  };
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
    toast(`${course.name} added${r.text ? `, with ${r.text} from other players` : ''}. Tap Get on Hole maps on its screen in case OpenStreetMap has its greens.`);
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
  const [courses, homeId] = await Promise.all([db.all('courses'), db.getSetting('homeCourse', null)]);
  const start = searchCentre(courses) ?? DEFAULT_CENTRE;
  const fix = freshFix();
  let holeCount = 18;
  const addInfo = info('add-course', `<p>The name and spot are shared with other players, so their searches find it too. Pars start as guesses: fill them in from the card or with Look up scorecard.</p>
    <p>Hole maps and green outlines come from OpenStreetMap. If the course isn't there, you can <a id="acOsm" href="${osmEditUrl(start, 16)}" target="_blank" rel="noopener">draw it in OpenStreetMap</a>: its boundary tagged <code>leisure=golf_course</code> with the name, then greens and fairways when you have time.</p>`);
  const chart = chartLayout({ centre: start, courses, homeId, you: !!(fix && fix.lat === start.lat && fix.lon === start.lon), geo: CHART_MINI });
  root.innerHTML = `<div class="fx-stage" aria-hidden="true">${addStageHtml(chart)}</div><div class="fx-cap" aria-hidden="true"></div>
    <section class="page add-page" data-grp="find">
      <header class="ad-head">
        <a class="pr-back ad-back" href="#/courses"><i class="chev" aria-hidden="true"></i>Courses</a>
        <p class="ad-kicker">Not listed?</p>
        <h1 class="ad-title">${letters('Add it yourself')}</h1>
        <p class="ad-sub">Name it, put the cross on it, and it's added${addInfo.btn}</p>${addInfo.body}
      </header>
      <div class="cl-gap ad-gap" aria-hidden="true">${MARKS}</div>
      <div class="ad-card" data-fx-id="name">
        <label class="ad-field"><span>Course name</span><input id="acName" value="${esc(q)}" placeholder="e.g. Minnippi Golf & Range" autocomplete="off" autocapitalize="words"></label>
        <p class="ad-label" id="acHoles">Holes</p>
        <div class="seg holes-count" role="group" aria-labelledby="acHoles">
          ${[9, 18, 27, 36].map((v) => `<button type="button" data-count="${v}" class="${v === holeCount ? 'on' : ''}" aria-pressed="${v === holeCount}">${v}</button>`).join('')}
        </div>
      </div>
      <div class="ad-map" data-fx-id="map">
        <div class="map-wrap ad-mapwrap"><div id="map" class="map"></div><div class="xh ad-cross" aria-hidden="true"><i></i></div></div>
        <p class="ad-hint">Move the map until the cross sits on the course (the clubhouse is fine).</p>
      </div>
      <div class="ad-actions" data-fx-id="acts">
        <button type="button" class="ad-here" data-a="here">${ICON.locate}<span>Where I am</span></button>
        <button type="button" class="ad-add" data-a="add">${ICON.plus}<span>Add it here</span></button>
      </div>
    </section>`;

  document.body.classList.add('fx-body');
  const page = root.querySelector('.add-page');
  let map = null;
  const spot = () => (map ? { lat: map.getCenter().lat, lon: map.getCenter().lng } : gps.latest() && { lat: gps.latest().lat, lon: gps.latest().lon });
  if (hasMap()) {
    map = createMap($('#map', root), start, gps.latest() ? 16 : 13);
    map.on('moveend', () => { const a = $('#acOsm', root); if (a) a.href = osmEditUrl(spot(), 16); });
  } else {
    $('#map', root).innerHTML = '<p class="map-off">The map needs signal. You can still add the course where you\'re standing.</p>';
    $('[data-a="add"] span', root).textContent = 'Add course where I am';
  }
  const fx = mountCoursesFx(root, { page: '.add-page', head: '.ad-head', scenes: COURSES_SCENES });
  addOpening(page);

  root.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.count) {
      holeCount = Number(b.dataset.count);
      root.querySelectorAll('[data-count]').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); });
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
  return {
    destroy() {
      map?.remove();
      fx.destroy();
      document.body.classList.remove('fx-body');
    },
  };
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

// ---------- a course's own screen ----------
// Every hole drawn from its map, tee at the bottom. Tapping one opens it on
// the map editor. Notes on estimates and things to fix go behind the ⓘ.
function holeTiles(course, courseId) {
  const tiles = course.holes.map((h) => ({ h, p: holePreview(h) }));
  if (!tiles.some((t) => t.p.svg)) return '';
  const est = tiles.filter((t) => t.p.estimated).map((t) => t.h.n);
  const fairways = course.holes.filter((h) => h.features?.fairways?.length).length;
  const notes = `${est.length
    ? `<p>Lighter, outlined fairways are estimates (hole${est.length === 1 ? '' : 's'} ${est.join(', ')}). Trace them in OpenStreetMap, then tap Refresh on Hole maps above to replace them.</p>`
    : fairways ? '<p>Fairways, tees, bunkers, water and trees from OpenStreetMap.</p>' : ''}
    ${course.holes.some((h) => h.shape || h.features) ? '' : '<p>Tap Get on Hole maps above for fairways and green outlines.</p>'}
    <p>Tap a hole to place its green and tee on the map. Behind the page, the holes you're reading light up on the course.</p>
    ${course.osmIssues?.length ? `<p>To fix in OpenStreetMap, then tap Refresh on Hole maps:</p>
    <ul class="osm-issues">${course.osmIssues.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}`;
  const osm = course.holes.some((h) => h.features || h.shape?.source === 'osm');
  return `
        ${titled('h2', 'Hole by hole', 'course-previews', notes, 'class="ce-h"')}
        <div class="hole-grid ce-holes">${tiles.map(({ h, p }) => `
          <a class="ht" href="#/course/${esc(courseId)}/map/${h.n}" data-n="${h.n}" data-fx-id="h:${h.n}" aria-label="Hole ${h.n}, par ${h.par}${p.length ? `, ${h.metres ?? p.length} metres` : ''}">
            ${p.svg || '<div class="ht-empty">No tee or green yet</div>'}
            <span class="ht-n">${h.n}</span>
            <span class="ht-par">Par ${h.par}${p.length ? ` · ${h.metres ?? p.length} m` : ''}</span>
          </a>`).join('')}</div>
        ${osm ? '<p class="ce-cred">© OpenStreetMap contributors (ODbL)</p>' : ''}`;
}

// A row in Maps and data: an icon, what it is, how it stands, and its button.
function toolRow({ key, icon, title, status, action, done = false }) {
  return `<div class="tl-row" data-row="${key}">
      <i class="tl-ic tl-${key}" aria-hidden="true">${icon}</i>
      <span class="tl-txt"><b>${title}</b><small id="${key[0]}prog">${status}</small></span>
      ${done ? `<i class="tl-done" aria-label="Done">${ICON.check}</i>` : action ? `<button type="button" class="tl-go" data-a="${key}">${action}</button>` : ''}
      <i class="tl-bar" aria-hidden="true"></i>
    </div>`;
}

function heightsStatus(course) {
  const t = course.terrain;
  if (t?.z) return t.partial ? 'Only part of the course came through' : `Saved${t.fetchedAt ? ` ${shortDate(t.fetchedAt)}` : ''} · Queensland LiDAR`;
  return 'For uphill and downhill, from Queensland LiDAR';
}

export async function courseEditView(root, { courseId }) {
  const course = await db.get('courses', courseId);
  if (!course) { root.innerHTML = '<p class="empty">Course not found.</p>'; return {}; }
  const rounds = await db.byIndex('rounds', 'courseId', courseId);
  let isHome = (await db.getSetting('homeCourse', null)) === courseId;

  const kicker = () => `${isHome ? '★ Home course' : KICKER_SOURCE[course.source] ?? 'Your course'} · ${plural(course.holes.length, 'hole')}`;
  // Par, length, rating and slope, counting up as they arrive.
  const factsRow = (f) => `<div class="cf-row">
          <div class="cf-cell"><small>Par</small><b class="cnt" id="cfPar">${f.par}</b></div>
          <div class="cf-cell"><small>Metres</small>${f.metres ? `<b class="cnt">${f.metres.toLocaleString('en-AU')}</b>` : '<b class="cf-none">–</b>'}</div>
          <div class="cf-cell"><small>Rating</small>${f.rating != null ? `<b class="cnt">${f.rating.toFixed(1)}</b>` : '<b class="cf-none">–</b>'}</div>
          <div class="cf-cell"><small>Slope</small>${f.slope ? `<b class="cnt">${f.slope}</b>` : '<b class="cf-none">–</b>'}</div>
        </div>`;
  function bodyHtml() {
    const f = courseFacts(course, rounds);
    const n = f.holes;
    const shapes = course.holes.filter((h) => h.shape).length;
    const placed = course.holes.filter((h) => h.green && !h.green.estimated).length;
    const approx = course.holes.filter((h) => h.green?.estimated).length;
    const offMap = course.source && course.source !== 'osm' && !course.holes.some((h) => h.shape || h.features) && (course.centre ?? course.holes.find((h) => h.green)?.green);
    const heights = terrainStatus(course);
    return `
      <div class="ce-facts" data-fx-id="facts">
        ${factsRow(f)}
        <button type="button" class="cf-home${isHome ? ' on' : ''}" data-a="home" role="switch" aria-checked="${isHome}">
          <i class="cf-star" aria-hidden="true">${ICON.star}</i>
          <span class="cf-txt"><b>Home course</b><small>${isHome ? 'Shown on the home screen' : 'Show it on the home screen'}</small></span>
          <i class="cf-sw" aria-hidden="true"></i>
        </button>
      </div>
      ${course.importNotes?.length ? `<div class="ce-warn" data-fx-id="w1"><b>From OpenStreetMap, with gaps</b>${esc(course.importNotes.join('; '))}.</div>` : ''}
      ${offMap ? `<div class="ce-warn" data-fx-id="w2"><b>Not on OpenStreetMap yet</b>So there are no hole maps or green outlines. <a href="${osmEditUrl(course.centre ?? course.holes.find((h) => h.green).green, 16)}" target="_blank" rel="noopener">Draw it in OpenStreetMap</a> (the boundary tagged <code>leisure=golf_course</code>, then greens and fairways), then tap Get on Hole maps below.</div>` : ''}
      <h2 class="ce-h">Maps and data</h2>
      <div class="ce-tools" data-fx-id="tools">
        ${toolRow({ key: 'greens', icon: ICON.layers, title: 'Hole maps and green slopes', action: f.mapped ? 'Refresh' : 'Get',
    status: shapes ? `${shapes}/${n} greens · ${f.fairways} fairways${f.slopes ? ` · ${f.slopes} slopes` : ''}` : 'Fairways, greens and hazards from OpenStreetMap' })}
        ${heights ? toolRow({ key: 'heights', icon: ICON.contours, title: 'Heights', status: esc(heightsStatus(course)), action: course.terrain?.partial ? 'Retry' : 'Get', done: !!(course.terrain?.z && !course.terrain.partial) }) : ''}
        ${toolRow({ key: 'share', icon: ICON.people, title: 'From other players', action: course.sharedAt ? 'Update' : 'Get',
    status: course.sharedAt ? `Updated ${shortDate(course.sharedAt)}` : 'Greens, tees and the card they share' })}
        <a class="tl-row tl-link" href="#/course/${esc(courseId)}/map/1">
          <i class="tl-ic tl-place" aria-hidden="true">${ICON.flag}</i>
          <span class="tl-txt"><b>Place greens on the map</b><small>${placed} of ${n} placed${approx ? ` · ${approx} approximate` : ''}</small></span>
          <i class="chev" aria-hidden="true"></i>
        </a>
      </div>
      ${holeTiles(course, courseId)}
      <div class="ce-card" data-fx-id="count" data-fx-mark="veil">
        ${titled('h2', 'Holes on the course', 'course-count', 'Courses with more than 18 holes are split into nines (1–9, 10–18, 19–27…). You pick which ones when you tee off.', 'class="ce-cap"')}
        <div class="seg holes-count" role="group" aria-label="Number of holes">
          ${[9, 18, 27, 36].map((v) => `<button type="button" data-count="${v}" class="${n === v ? 'on' : ''}" aria-pressed="${n === v}">${v}</button>`).join('')}
        </div>
      </div>
      <div class="ce-card" data-fx-id="card">
        ${titled('h2', 'Scorecard', 'course-gca', 'Look up scorecard fills in pars, hole lengths, rating and slope from GolfCourseAPI (needs your key in Backup & settings). Stroke indexes aren\'t in its data, so type those in the table below. Values from a lookup stay on this phone and aren\'t shared.', 'class="ce-cap"')}
        <button type="button" class="ce-btn" data-a="lookup">${ICON.card}<span>Look up scorecard</span></button>
        ${course.scorecard ? `<p class="ce-note">From GolfCourseAPI: ${esc(course.scorecard.name)}, ${esc(course.scorecard.tee)} tees${course.scorecard.from > 1 ? `, on holes ${course.scorecard.from} onward` : ''}.</p>` : ''}
      </div>
      <div class="ce-card" data-fx-id="rating">
        ${titled('h2', 'Rating for handicap', 'course-rating', 'From the scorecard, for the tees you play. Golf Australia cards list them as scratch (or course) rating and slope.', 'class="ce-cap"')}
        <div class="rating-row">
          <label>Tees<input id="ctee" value="${esc(course.tee ?? '')}" placeholder="e.g. White" autocomplete="off"></label>
          <label>Rating<input id="crating" inputmode="decimal" value="${course.rating ?? ''}" placeholder="e.g. 68.8"></label>
          <label>Slope<input id="cslope" inputmode="numeric" value="${course.slope ?? ''}" placeholder="e.g. 125"></label>
        </div>
      </div>
      <div class="ce-card ce-table" data-fx-id="pars">
        <h2 class="ce-cap">Pars and stroke index</h2>
        <table class="par-table">
          <thead><tr><th>Hole</th><th>Par</th><th>Index</th><th>Green</th></tr></thead>
          <tbody>${course.holes.map((h) => `
            <tr data-n="${h.n}"><th>${h.n}</th>
              <td><div class="seg tiny ${h.parEstimated ? 'est' : ''}" role="group" aria-label="Par, hole ${h.n}">${[3, 4, 5].map((p) => `<button type="button" data-hole="${h.n}" data-par="${p}" class="${h.par === p ? 'on' : ''}">${p}</button>`).join('')}</div>${h.parEstimated ? '<small class="est-tag">est.</small>' : ''}</td>
              <td><input class="si-input" data-si="${h.n}" inputmode="numeric" value="${h.si ?? ''}" aria-label="Stroke index, hole ${h.n}"></td>
              <td><a href="#/course/${esc(courseId)}/map/${h.n}" class="green-state ${h.green ? (h.green.estimated ? 'approx' : 'set') : ''}">${h.green ? (h.green.estimated ? 'Approx.' : 'Set') : 'Not set'}</a></td></tr>`).join('')}
          </tbody></table>
      </div>
      <button type="button" class="ce-delete" data-a="delete" data-fx-id="del">${ICON.trash}<span>Delete course</span></button>`;
  }

  const f0 = courseFacts(course, rounds);
  const courseInfo = info('course-help', `<p>Tap a par in the table below to change it. Greens and tees can be placed on the map from anywhere.</p>
      <p><b>From other players</b> brings in the greens, tees, pars, stroke indexes, rating and slope other players have uploaded.</p>
      <p><b>Hole maps and green slopes</b> come from OpenStreetMap (greens, fairways, tees, bunkers and water) and Queensland LiDAR heights (green slopes, and uphill and downhill distances on the hole map). Needs signal once.</p>
      <p>Behind the page, the course is drawn from above, with its ground in contours once its heights are saved.</p>`);
  root.innerHTML = `<div class="fx-stage" aria-hidden="true">${courseStageHtml(course)}</div><div class="fx-cap" aria-hidden="true"></div>
    <section class="page course-page" data-grp="plate">
      <header class="ce-head">
        <a class="pr-back ce-back" href="#/courses"><i class="chev" aria-hidden="true"></i>Courses</a>
        <p class="ce-kicker">${esc(kicker())}</p>
        <h1 class="ce-title"><span class="ce-name">${letters(course.name)}</span><button type="button" class="ce-rename" data-a="rename" aria-label="Rename course">${ICON.pencil}</button></h1>
        <p class="ce-sub">${f0.rounds ? `${plural(f0.rounds, 'round')} here · last ${shortDate(f0.lastPlayed)}` : 'No rounds here yet'}${courseInfo.btn}</p>${courseInfo.body}
      </header>
      <div class="cl-gap ce-gap" aria-hidden="true">${MARKS}</div>
      <div class="ce-body">${bodyHtml()}</div>
    </section>`;

  const stage = root.querySelector('.fx-stage');
  const page = root.querySelector('.course-page');
  const body = root.querySelector('.ce-body');
  document.body.classList.add('fx-body');
  const ground = groundJobs(stage, (id) => (id === course.id ? course : null));
  setCredit(stage);

  // The holes whose tiles are in the middle of the screen light up on the plate.
  let rows = [], lit = '';
  const onMeasure = ({ page: p }) => {
    const by = new Map();
    for (const t of p.querySelectorAll('.ce-holes .ht')) {
      const top = Math.round(pageTop(t));
      if (!by.has(top)) by.set(top, { top, bottom: top + t.offsetHeight, ns: [] });
      by.get(top).ns.push(t.dataset.n);
    }
    rows = [...by.values()].sort((a, b) => a.top - b.top);
  };
  const onFrame = ({ raw, vh }) => {
    const focus = raw + vh * 0.5;
    const row = rows.find((r, i) => r.top <= focus && focus < (rows[i + 1]?.top ?? r.bottom));
    const key = row ? row.ns.join(',') : '';
    if (key === lit) return;
    lit = key;
    lightHoles(stage, row ? row.ns : []);
    stage.querySelector('.cplate')?.classList.toggle('spot', !!row);
  };
  const fx = mountCoursesFx(root, { page: '.course-page', head: '.ce-head', scenes: COURSES_SCENES, onMeasure, onFrame });
  courseOpening(page);
  ground.soon();

  // Redrawn after a change to the course's make-up: what was on screen stays
  // (its numbers move to the new values); the plate redraws if its map changed.
  function redraw({ plate = false } = {}) {
    fx.before();
    body.innerHTML = bodyHtml();
    root.querySelector('.ce-kicker').textContent = kicker();
    fx.refresh();
    if (plate && showPlate(stage, course, COURSE_FRAME, { glows: true })) {
      lit = '';
      stage.querySelector('.cplate')?.classList.remove('spot');
      setCredit(stage);
      ground.soon();
      fx.refresh();
    }
  }

  // A row in Maps and data becomes a progress bar while its job runs: a fill
  // that grows with the work, the step written under its title.
  function progressRow(row) {
    const btn = row.querySelector('.tl-go'), small = row.querySelector('small'), bar = row.querySelector('.tl-bar');
    if (btn) btn.disabled = true;
    row.classList.add('busy');
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', '100');
    bar.setAttribute('aria-label', row.querySelector('b').textContent);
    let last = 0;
    const set = (text, f) => {
      if (f != null && Number.isFinite(f)) last = Math.max(last, Math.min(1, f));
      row.style.setProperty('--p', last.toFixed(3));
      bar.setAttribute('aria-valuenow', String(Math.round(last * 100)));
      if (text) small.textContent = text;
    };
    set(null, 0);
    return {
      set,
      done() {
        row.classList.remove('busy');
        if (btn) btn.disabled = false;
        bar.removeAttribute('role');
      },
    };
  }

  // Changes typed in: names, tees, rating, slope and stroke indexes.
  root.addEventListener('change', async (e) => {
    const t = e.target;
    if (t.id === 'ctee') {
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
      // The facts up top move to the new values.
      fx.before();
      root.querySelector('.ce-facts .cf-row').outerHTML = factsRow(courseFacts(course, rounds));
      fx.refresh();
    } else if (t.dataset.si) {
      const v = parseInt(t.value, 10);
      const h = course.holes[Number(t.dataset.si) - 1];
      h.si = Number.isFinite(v) && v >= 1 && v <= course.holes.length ? v : null;
      t.value = h.si ?? '';
      markEdited(h, 'si');
      await db.put('courses', course);
    }
  });

  function renameSheet() {
    sheet(`<h3 class="sheet-title">Rename course</h3>
      <form class="ce-rn" id="rnForm">
        <input id="rnName" value="${esc(course.name)}" autocomplete="off" autocapitalize="words" enterkeyhint="done" aria-label="Course name">
        <div class="sheet-row"><button type="button" class="btn ghost" data-a="cancel">Cancel</button><button class="btn primary" type="submit">Save</button></div>
      </form>`, (d, close) => {
      d.classList.add('ce-sheet');
      const input = d.querySelector('#rnName');
      try { input.focus({ preventScroll: true }); input.select(); } catch { /* fine */ }
      d.querySelector('[data-a="cancel"]').addEventListener('click', () => close());
      d.querySelector('#rnForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = input.value.trim().replace(/\s+/g, ' ') || 'Untitled course';
        close();
        if (name === course.name) return;
        course.name = name;
        await db.put('courses', course);
        const el = root.querySelector('.ce-name');
        el.innerHTML = letters(name);
        titleIn(el);
        fx.refresh();
        toast('Name saved');
      });
    });
  }

  root.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.a === 'rename') { renameSheet(); return; }
    if (b.dataset.a === 'home') {
      isHome = !isHome;
      await db.setSetting('homeCourse', isHome ? courseId : null);
      toast(isHome ? `${course.name} is your home course` : 'No home course: the home screen shows the nearest course');
      b.classList.toggle('on', isHome);
      b.setAttribute('aria-checked', String(isHome));
      b.querySelector('small').textContent = isHome ? 'Shown on the home screen' : 'Show it on the home screen';
      root.querySelector('.ce-kicker').textContent = kicker();
      return;
    }
    if (b.dataset.par) {
      const hh = course.holes[Number(b.dataset.hole) - 1];
      hh.par = Number(b.dataset.par);
      delete hh.parEstimated;
      markEdited(hh, 'par');
      await db.put('courses', course);
      // In place: the row, the hole's tile and the total.
      const seg = b.parentElement;
      seg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
      seg.classList.remove('est');
      seg.parentElement.querySelector('.est-tag')?.remove();
      const tile = root.querySelector(`.ht[data-n="${hh.n}"] .ht-par`);
      if (tile) tile.textContent = tile.textContent.replace(/^Par \d+/, `Par ${hh.par}`);
      fx.before();
      root.querySelector('#cfPar').textContent = String(course.holes.reduce((a, h) => a + h.par, 0));
      fx.refresh();
    } else if (b.dataset.a === 'lookup') {
      const key = await db.getSetting('gcaKey', '');
      if (!key) { toast('Add your GolfCourseAPI key in Backup & settings first.', 'warn'); return; }
      lookupSheet(course, key, () => redraw());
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
      redraw({ plate: true });
    } else if (b.dataset.a === 'share') {
      const row = b.closest('.tl-row');
      const bar = progressRow(row);
      const say = (text) => { const el = root.querySelector('#sprog'); if (el && text) el.textContent = text; };
      say('Updating…');
      row.classList.add('waiting');
      try {
        const r = await share.pullCourse(course);
        if (!r.found) {
          toast('Nobody has uploaded this course yet. Use Update courses in Backup to share yours.', 'warn');
          say('Not on the course server yet');
          return;
        }
        toast(`${r.text ? `Updated ${r.text}` : 'Already up to date'}. ${r.counts}.`);
        if (r.summary.holesAdded) delete course.lastLayout;
        if (r.summary.moved.length) {
          row.classList.remove('waiting');
          say('Getting the outlines for moved greens…');
          await downloadGreens(course, (m, f) => bar.set(m, f));
        }
        bar.done();
        redraw({ plate: true });
      } catch (err) {
        toast(err.message, 'warn');
        say(err.message);
      } finally { bar.done(); row.classList.remove('waiting'); }
    } else if (b.dataset.a === 'greens' || b.dataset.a === 'heights') {
      // The row becomes a progress bar while it runs; the outcome stays under its title.
      const kind = b.dataset.a;
      const bar = progressRow(b.closest('.tl-row'));
      let last = '';
      const say = (text, f) => { if (text) last = text; bar.set(text, f); };
      if (kind === 'greens') await downloadGreens(course, say);
      else await getHeights(course, say);
      bar.done();
      redraw({ plate: true });
      const after = root.querySelector(kind === 'greens' ? '#gprog' : '#hprog');
      if (after && last) after.textContent = last;
    } else if (b.dataset.a === 'delete') {
      if (rounds.length) { toast(`This course has ${rounds.length} rounds. Delete them first.`, 'warn'); return; }
      if (await confirmSheet(`Delete ${course.name}?`, 'Delete course')) {
        await db.del('courses', courseId);
        location.hash = '#/courses';
      }
    }
  });
  return {
    destroy() {
      ground.stop();
      fx.destroy();
      document.body.classList.remove('fx-body');
    },
  };
}

// ---------- the map editor ----------
// Pan the cross onto a spot and tap what it is. The map fills the screen
// under a glass header and a glass tray; the cross sits in the middle of
// what shows between them, and the spot is read from under it.
export async function courseMapView(root, { courseId, hole }) {
  const course = await db.get('courses', courseId);
  if (!course) { root.innerHTML = '<p class="empty">Course not found.</p>'; return {}; }
  const n = Math.min(Math.max(1, hole), course.holes.length);
  const h = course.holes[n - 1];

  root.innerHTML = `
    <section class="map-editor mx">
      <header class="hole-head mx-head">
        <div class="hh-row">
          <a class="nav-btn" href="#/course/${esc(courseId)}/map/${n - 1}" ${n === 1 ? 'aria-disabled="true" tabindex="-1"' : ''} aria-label="Previous hole">‹</a>
          <div class="hole-title"><span class="hole-no">${n}</span><span class="hole-meta"><b>Par ${h.par}</b><span>${esc(course.name)}</span></span></div>
          <a class="nav-btn" href="${n === course.holes.length ? `#/course/${esc(courseId)}` : `#/course/${esc(courseId)}/map/${n + 1}`}" aria-label="${n === course.holes.length ? 'Done' : 'Next hole'}">›</a>
        </div>
      </header>
      <div class="map-wrap mx-map">
        <div id="map" class="map"></div>
        <div class="xh mx-cross" aria-hidden="true"><i></i></div>
        <div class="yardage mx-len" id="len"></div>
      </div>
      <div class="mx-tray">
        <p class="mx-hint">Move the map until the cross sits on the spot, then tap what it is.</p>
        <div class="mx-drops">
          <button type="button" class="mx-drop main" data-p="green"><i class="mx-ic green" aria-hidden="true"></i><span>Green centre</span></button>
          <button type="button" class="mx-drop" data-p="tee"><i class="mx-ic tee" aria-hidden="true">T</i><span>Tee</span></button>
          <button type="button" class="mx-drop" data-p="front"><i class="mx-ic edge" aria-hidden="true"></i><span>Green front</span></button>
          <button type="button" class="mx-drop" data-p="back"><i class="mx-ic edge" aria-hidden="true"></i><span>Green back</span></button>
        </div>
        <div class="mx-more">
          <button type="button" data-a="here" aria-label="Use my position for the green centre">${ICON.locate}<span class="mx-two"><b>Use my position</b><small>for the green centre</small></span></button>
          <button type="button" class="danger" data-a="clear">${ICON.trash}<span>Clear hole</span></button>
        </div>
        <a class="mx-done" href="#/course/${esc(courseId)}">Done</a>
      </div>
    </section>`;

  const ed = root.querySelector('.mx');
  const tray = root.querySelector('.mx-tray'), head = root.querySelector('.mx-head');
  // How much of the map the header and the tray cover, for the cross and the framing.
  const cover = () => ({ top: head.offsetHeight, bottom: tray.offsetHeight });
  const setCover = () => {
    const c = cover();
    ed.style.setProperty('--mx-top', `${c.top}px`);
    ed.style.setProperty('--mx-bot', `${c.bottom}px`);
  };
  setCover();
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(setCover) : null;
  ro?.observe(tray); ro?.observe(head);

  if (!hasMap()) { $('#map', root).innerHTML = '<p class="map-off">The map needs signal the first time.</p>'; return { destroy() { ro?.disconnect(); } }; }
  const prev = course.holes[n - 2];
  const map = createMap($('#map', root), h.green ?? h.tee ?? prev?.green ?? course.centre ?? DEFAULT_CENTRE, 17);
  const layer = window.L.layerGroup().addTo(map);
  // The point under the cross, and a view that puts a point under it.
  const crossPoint = () => {
    const c = cover(), s = map.getSize();
    return window.L.point(s.x / 2, c.top + (s.y - c.top - c.bottom) / 2);
  };
  const offset = () => crossPoint().subtract(map.getSize().divideBy(2));
  const spot = () => map.containerPointToLatLng(crossPoint());
  const viewAt = (latlng, zoom) => {
    const z = zoom ?? map.getZoom();
    map.setView(map.unproject(map.project(latlng, z).subtract(offset()), z), z);
  };
  // The hole between the header and the tray; one point, under the cross;
  // none yet, the last hole's green.
  const pts = [h.tee, h.green, h.front, h.back].filter(Boolean);
  const c0 = cover();
  if (pts.length > 1) fit(map, pts, 19, { top: c0.top, bottom: c0.bottom });
  else viewAt(ll(pts[0] ?? prev?.green ?? course.centre ?? DEFAULT_CENTRE), pts.length ? 18 : 17);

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
  // The cross answers a drop with a ring.
  const ping = () => {
    const x = root.querySelector('.mx-cross');
    x.classList.remove('ping');
    void x.offsetWidth;
    x.classList.add('ping');
  };

  root.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.p) {
      const c = spot();
      h[b.dataset.p] = { lat: c.lat, lon: c.lng, ...(b.dataset.p === 'green' ? { estimated: false } : {}) };
      markEdited(h, b.dataset.p);
      await db.put('courses', course);
      draw();
      ping();
      toast(`${b.textContent.trim()} saved`);
    } else if (b.dataset.a === 'here') {
      let f;
      try { b.disabled = true; f = await gps.sample({ maxMs: 5000 }); }
      catch (err) { toast(err.message, 'warn'); return; }
      finally { b.disabled = false; }
      h.green = { lat: f.lat, lon: f.lon, estimated: false };
      markEdited(h, 'green');
      viewAt(ll(f), 19);
      await db.put('courses', course);
      draw();
      ping();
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
  return { destroy() { ro?.disconnect(); map.remove(); } };
}

// Search GolfCourseAPI, pick the course and tee, apply the card. With
// `place` (a course already picked), it opens at the tees.
function lookupSheet(course, key, onDone, { place = null, onClose = null } = {}) {
  const near = course.centre ?? course.holes.find((h) => h.green)?.green ?? null;
  let results = [], picked = null;
  sheet(`
    <h3 class="sheet-title">Look up scorecard</h3>
    <form class="find-form lk-form" id="lkForm">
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

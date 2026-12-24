// App shell: router, home, rounds list and settings.
import * as db from './db.js';
import { deriveRound, layoutLabel } from './stats.js';
import { allCsv } from './export.js';
import { APP_VERSION, BUILT_IN_COURSES, DEFAULT_BAG, newCourse } from './config.js';
import { holeView } from './views/hole.js';
import { homeView } from './views/home.js';
import { cardView } from './views/card.js';
import { reviewView } from './views/review.js';
import { pastRoundView, roundRating } from './views/pastround.js';
import { trackerView } from './views/tracker.js';
import { captureView } from './views/capture.js';
import * as share from './share.js';
import { session, resumeLatest, watchPending } from './roundsession.js';
import { COURSE_SERVER } from './config.js';
import { statsView } from './views/stats.js';
import { conditionParts } from './conditions.js';
import { coursesView, courseEditView, courseMapView, addCourseView } from './views/courses.js';
import { $, esc, signed, fmtDate, toast, saveFile, pickFile, sheet, titled, initInfoButtons, closeAllInfo } from './ui.js';
import { countText } from './merge.js';
import { enterView, placeTabInk } from './motion.js';
import { applyTheme, switchTheme, themeId, themePicker, DEFAULT_THEME, THEME_KEY } from './theme.js';

const ALL_CLUBS = ['Dr', '2W', '3W', '4W', '5W', '7W', '2H', '3H', '4H', '5H', '6H', '2i', '3i', '4i', '5i', '6i', '7i', '8i', '9i', 'PW', 'AW', 'GW', 'SW', 'LW', '50°', '52°', '54°', '56°', '58°', '60°'];

async function seed() {
  let courses = await db.all('courses');
  const seeded = new Set(await db.getSetting('seededCourses', []));
  const rounds = await db.all('rounds');
  const used = new Set(rounds.map((r) => r.courseId));
  for (const c of BUILT_IN_COURSES) {
    const matches = () => courses.filter((x) => x.seedKey === c.key || x.name === c.name);
    if (!seeded.has(c.key)) {
      const existing = matches()[0];
      if (existing) {
        if (!existing.seedKey) { existing.seedKey = c.key; await db.put('courses', existing); }
      } else {
        await db.put('courses', { ...newCourse(db.uid(), c.name, c.pars, c.centre, c.si), seedKey: c.key });
      }
      seeded.add(c.key);
      courses = await db.all('courses');
    }
    // Restoring a backup onto a fresh install leaves an untouched copy of a
    // built-in course next to the restored one: drop copies with no rounds
    // and no greens placed.
    const copies = matches();
    if (copies.length > 1) {
      let keep = copies.filter((x) => used.has(x.id) || x.holes.some((h) => h.green));
      if (!keep.length) keep = [copies[0]]; // all empty: one is enough
      for (const x of copies) if (!keep.includes(x)) await db.del('courses', x.id);
      courses = await db.all('courses');
    }
    // Fill in stroke indexes added in later versions, never overwriting edits.
    for (const x of matches()) {
      if (!c.si || !x.holes.some((h) => h.si == null)) continue;
      x.holes.forEach((h, i) => { if (h.si == null) h.si = c.si[i] ?? null; });
      await db.put('courses', x);
    }
    courses = await db.all('courses');
  }
  await db.setSetting('seededCourses', [...seeded]);
}

const conditionTags = (round) => {
  const parts = conditionParts(round);
  if (round.noHandicap) parts.push('Not in handicap');
  return parts.length ? `<span class="cond-tags">${parts.map((p) => `<i>${esc(p)}</i>`).join('')}</span>` : '';
};

// What a backup import would do, with Import / Cancel. Where the backup and
// the phone have different copies of a record and neither says which is
// newer (older backups), the player picks. Resolves 'mine' (keep the phone's
// copies), 'theirs' (use the backup's) or null (cancelled).
function importSheet(plan) {
  const line = (label, items) => (items.length ? `<li>${label}: ${esc(countText(items))}</li>` : '');
  const nothing = !plan.added.length && !plan.updated.length && !plan.undated.length;
  return new Promise((resolve) => {
    let answered = false;
    sheet(`<h2>Import backup</h2>
      ${nothing ? '<p class="sheet-msg">Everything in this backup is already on this phone.</p>' : `<ul class="import-plan">
        ${line('New', plan.added)}
        ${line('Newer in the backup, will replace', plan.updated)}
        ${line('Newer on this phone, kept', plan.kept)}
        ${line('Already the same', plan.unchanged)}
      </ul>`}
      ${plan.undated.length ? `<p class="sheet-msg">${esc(countText(plan.undated))} in the backup ${plan.undated.length === 1 ? 'differs' : 'differ'} from this phone's copy, and the backup is too old to say which is newer.</p>` : ''}
      <p class="note">Nothing on this phone is deleted.</p>
      <div class="sheet-row">
        <button class="btn ghost" data-a="no">Cancel</button>
        ${nothing ? '' : plan.undated.length
          ? '<button class="btn ghost" data-a="theirs">Use the backup\'s</button><button class="btn primary" data-a="mine">Keep this phone\'s</button>'
          : '<button class="btn primary" data-a="mine">Import</button>'}
      </div>`, (d, close) => {
      d.addEventListener('click', (e) => {
        const a = e.target.closest('[data-a]')?.dataset.a;
        if (!a) return;
        answered = true; resolve(a === 'no' ? null : a); close();
      });
      d.addEventListener('close', () => { if (!answered) resolve(null); });
    });
  });
}

async function roundsView(root) {
  const [rounds, courses] = await Promise.all([db.all('rounds'), db.all('courses')]);
  const courseById = new Map(courses.map((c) => [c.id, c]));
  const rows = [];
  for (const round of rounds.sort((a, b) => b.date.localeCompare(a.date))) {
    const course = courseById.get(round.courseId);
    if (!course) continue;
    const r = deriveRound(course, round, await db.shotsForRound(round.id));
    rows.push(`<li><a href="#/round/${round.id}/card"><span>${fmtDate(round.date)}<small>${esc(course.name)}${round.holeList && (round.holeList.length !== 18 || round.holeList[0] !== 1) ? ` · ${esc(layoutLabel(course, round))}` : ''}${round.status !== 'done' ? ' · in progress' : ''}${round.syncPending ? ' · shots still on tracker' : ''}${round.entered ? ' · scorecard' : ''}</small>${conditionTags(round)}</span>
      <b>${r.holesPlayed ? r.score : '–'}</b><em>${r.holesPlayed ? signed(r.toPar) : ''}${r.holesPlayed && r.holesPlayed < 18 ? ` · ${r.holesPlayed} holes` : ''}</em></a></li>`);
  }
  root.innerHTML = `<section class="page"><header class="page-head"><h1>Rounds</h1></header>
    <a class="btn ghost wide add-past" href="#/rounds/add">Add a past round</a>
    ${rows.length ? `<ul class="round-list">${rows.join('')}</ul>` : '<p class="empty">No rounds yet. Start one from Home, or add one you\'ve already played.</p>'}</section>`;
  return {};
}

async function settingsView(root) {
  let [bag, lastBackup, gcaKey, shareServer, lastShare, theme] = await Promise.all([db.getSetting('bag', DEFAULT_BAG), db.getSetting('lastBackup', null), db.getSetting('gcaKey', ''), db.getSetting('shareServer', ''), db.getSetting('lastShare', null), db.getSetting('theme', DEFAULT_THEME)]);
  theme = themeId(theme);
  const persisted = await navigator.storage?.persisted?.();
  let clubs = [...bag];
  const draw = () => {
    root.innerHTML = `
    <section class="page">
      <header class="page-head"><h1>Backup & settings</h1></header>
      ${titled('h2', 'Appearance', 'set-theme', 'Light is the original Golf Tracker colours; Dark is dark grey and blue. Course maps and drawings keep their real colours in both.')}
      ${themePicker(theme)}
      ${titled('h2', 'Backup', 'set-backup', 'Rounds live only on this phone. Export a backup after each round and keep it in Files or iCloud Drive. Importing adds what\'s new and keeps the newer copy of anything already here; nothing is deleted.')}
      <div class="btn-col">
        <button class="btn primary" data-a="export">Export backup (JSON)</button>
        <button class="btn ghost" data-a="import">Import backup</button>
        <button class="btn ghost" data-a="csv">Export all rounds (CSV)</button>
      </div>
      <p class="note">${lastBackup ? `Last backup: ${fmtDate(lastBackup)}.` : 'No backup yet.'} ${persisted ? 'Storage is protected from automatic clearing.' : 'Add this app to your Home Screen so Safari keeps its data.'}</p>
      ${titled('h2', 'Shared courses', 'set-share', 'Update courses uploads every course on this phone: greens, tees, pars, stroke indexes, number of holes, tees played, rating and slope. Other players bring them in with Update greens, tees and card on a course. Values filled in by a GolfCourseAPI lookup stay on this phone (its terms don\'t allow sharing them) unless you type them in yourself.')}
      <div class="btn-col"><button class="btn primary" data-a="share">Update courses</button></div>
      <p class="note" id="shareMsg">${lastShare ? `Last updated ${fmtDate(lastShare)}.` : ''}${!COURSE_SERVER && !shareServer ? ' The course server isn\'t set up yet.' : ''}</p>
      <details class="quick-card">
        <summary>Course server</summary>
        <label>Address<input id="shareServer" type="url" inputmode="url" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="${esc(COURSE_SERVER || 'https://…')}" value="${esc(shareServer)}"></label>
        <button class="btn ghost" data-a="saveserver">Save</button>
        <p class="note">Leave empty to use the app's own server${COURSE_SERVER ? ` (${esc(COURSE_SERVER)})` : ''}.</p>
      </details>
      ${titled('h2', 'Tracker', 'set-tracker', 'Connect the shot tracker over Bluetooth (in Bluefy on iPhone) to check its battery, GPS and sensors, and to sync and export its training data.')}
      <div class="btn-col"><a class="btn ghost" href="#/tracker">Open tracker</a><a class="btn ghost" href="#/capture">Training data</a></div>
      ${titled('h2', 'Scorecard lookup', 'set-gca', 'Paste your GolfCourseAPI key to look up pars, hole lengths, rating and slope on a course\'s screen (35 free lookups a day). The key stays on this phone and isn\'t included in backups.')}
      <div class="find-form">
        <input id="gcaKey" type="password" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="GolfCourseAPI key" value="${esc(gcaKey)}" aria-label="GolfCourseAPI key">
        <button class="btn primary" data-a="savekey">Save</button>
      </div>
      ${titled('h2', 'Clubs in your bag', 'set-bag', 'These show when you tag a shot. Tap to add or remove.')}
      <div class="chips clubs">${ALL_CLUBS.map((c) => `<button data-club="${esc(c)}" class="${clubs.includes(c) ? 'on' : ''}">${esc(c)}</button>`).join('')}</div>
      ${titled('h2', 'About', 'set-about', 'Manual marking works everywhere; the tracker connects in Bluefy.')}
      <p class="note">Golf Tracker ${APP_VERSION}. Distances in metres. Satellite imagery © Esri.</p>
    </section>`;
  };
  draw();
  root.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.themePick) {
      if (themeId(b.dataset.themePick) === theme) return;
      for (const c of root.querySelectorAll('[data-theme-pick]')) {
        const on = c === b;
        c.classList.toggle('on', on);
        c.setAttribute('aria-checked', String(on));
      }
      theme = await switchTheme(b.dataset.themePick);
      await db.setSetting('theme', theme);
    } else if (b.dataset.club) {
      const c = b.dataset.club;
      clubs = clubs.includes(c) ? clubs.filter((x) => x !== c) : ALL_CLUBS.filter((x) => clubs.includes(x) || x === c);
      await db.setSetting('bag', clubs);
      b.classList.toggle('on', clubs.includes(c));
    } else if (b.dataset.a === 'share') {
      const msg = $('#shareMsg', root);
      b.disabled = true;
      try {
        const results = await share.uploadAll((t) => { msg.textContent = t; });
        const done = results.filter((x) => x.counts), failed = results.filter((x) => x.error);
        const lines = [
          ...done.map((x) => `${x.course.name}: ${x.counts.greens}/${x.counts.holes} greens, ${x.counts.tees}/${x.counts.holes} tees, ${x.counts.pars}/${x.counts.holes} pars${x.counts.rating ? `, rating ${x.counts.rating}` : ''}${x.counts.slope ? ` / slope ${x.counts.slope}` : ''} on the server.`),
          ...failed.map((x) => `${x.course.name}: ${x.error}`),
        ];
        msg.innerHTML = lines.length ? lines.map((l) => `<span class="share-line">${esc(l)}</span>`).join('') : 'No greens or tees placed on any course yet.';
        await db.setSetting('lastShare', new Date().toISOString());
      } catch (err) {
        msg.textContent = err.message;
      } finally { b.disabled = false; }
    } else if (b.dataset.a === 'saveserver') {
      const v = $('#shareServer', root).value.trim().replace(/\/+$/, '');
      if (v && !/^https:\/\//.test(v) && !/^http:\/\/(localhost|127\.)/.test(v)) { toast('The address must start with https://', 'warn'); return; }
      await db.setSetting('shareServer', v);
      toast(v ? 'Course server saved' : 'Using the app\'s own server');
    } else if (b.dataset.a === 'savekey') {
      const v = $('#gcaKey', root).value.trim();
      await db.setSetting('gcaKey', v);
      toast(v ? 'Key saved on this phone' : 'Key removed');
    } else if (b.dataset.a === 'export') {
      const data = await db.exportAll();
      await saveFile(`golf-tracker-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data), 'application/json');
      await db.setSetting('lastBackup', new Date().toISOString());
      draw();
    } else if (b.dataset.a === 'import') {
      const f = await pickFile('application/json,.json');
      if (!f) return;
      try {
        // Check the whole file and say what it would do before saving anything.
        const plan = await db.prepareImport(JSON.parse(await f.text()));
        const choice = await importSheet(plan);
        if (!choice) return;
        const done = await db.applyImport(plan, { undated: choice });
        toast(done.length ? `Imported ${countText(done)}` : 'Nothing new in that backup');
      } catch (err) {
        toast(err instanceof SyntaxError ? 'That file isn\'t valid JSON.' : err.message, 'warn');
      }
    } else if (b.dataset.a === 'csv') {
      const [rounds, courses] = await Promise.all([db.all('rounds'), db.all('courses')]);
      const byId = new Map(courses.map((c) => [c.id, c]));
      const items = [];
      for (const round of rounds) if (byId.get(round.courseId)) items.push({ round, course: byId.get(round.courseId), shots: await db.shotsForRound(round.id) });
      const { holes, shots } = allCsv(items);
      await saveFile(`golf-tracker-${new Date().toISOString().slice(0, 10)}.csv`, `${holes}\n\n${shots}`, 'text/csv');
    }
  });
  return {};
}

// ---------- router ----------
const routes = [
  [/^#?\/?$/, homeView, () => ({}), 'home'],
  [/^#\/round\/([^/]+)\/hole\/(\d+)$/, holeView, (m) => ({ roundId: m[1], hole: Number(m[2]) }), null],
  [/^#\/round\/([^/]+)\/card$/, cardView, (m) => ({ roundId: m[1] }), 'rounds'],
  [/^#\/round\/([^/]+)\/review\/(\d+)(?:\?home=([\w-]*))?$/, reviewView, (m) => ({ roundId: m[1], hole: Number(m[2]), home: m[3] }), null],
  [/^#\/rounds$/, roundsView, () => ({}), 'rounds'],
  [/^#\/rounds\/add$/, pastRoundView, () => ({}), 'rounds'],
  [/^#\/stats$/, statsView, () => ({}), 'stats'],
  [/^#\/courses$/, coursesView, () => ({}), 'courses'],
  [/^#\/courses\/add(?:\?q=(.*))?$/, addCourseView, (m) => { try { return { q: decodeURIComponent(m[1] ?? '') }; } catch { return { q: '' }; } }, 'courses'],
  [/^#\/course\/([^/]+)$/, courseEditView, (m) => ({ courseId: m[1] }), 'courses'],
  [/^#\/course\/([^/]+)\/map\/(\d+)$/, courseMapView, (m) => ({ courseId: m[1], hole: Number(m[2]) }), null],
  [/^#\/settings$/, settingsView, () => ({}), 'settings'],
  [/^#\/tracker$/, trackerView, () => ({}), 'settings'],
  [/^#\/capture$/, captureView, () => ({}), 'settings'],
];

let current = null;
async function route() {
  const hash = location.hash || '#/';
  const match = routes.find(([re]) => re.test(hash));
  const [re, view, params, tab] = match ?? routes[0];
  try { current?.destroy?.(); } catch { /* ignore */ }
  closeAllInfo();
  const el = document.createElement('div');
  el.className = 'view';
  $('#main').replaceChildren(el);
  document.body.dataset.view = tab ?? 'full';
  for (const a of document.querySelectorAll('.tabbar a')) a.classList.toggle('on', a.dataset.tab === tab);
  placeTabInk(tab);
  try {
    current = await view(el, params(hash.match(re) ?? []));
  } catch (err) {
    console.error(err);
    el.innerHTML = `<p class="empty">Something went wrong: ${esc(err.message)}. Your data is safe. Go back <a href="#/">home</a>.</p>`;
  }
  let target = null;
  window.scrollTo(0, 0);
  try { enterView(el, hash, tab); } catch { /* decoration only */ }
  try { target = sessionStorage.getItem('scrollTo'); sessionStorage.removeItem('scrollTo'); } catch { /* fine */ }
  const el2 = target && document.getElementById(target);
  if (el2) el2.scrollIntoView({ block: 'start' });
  else window.scrollTo(0, 0);
}

window.addEventListener('hashchange', route);
initInfoButtons();

// A save that failed even after reopening the database (db.js): say so, as
// the screen may already show the change (architecture review C2).
function showNotSaved() {
  if (document.getElementById('notSaved')) return;
  const b = document.createElement('div');
  b.id = 'notSaved';
  b.className = 'not-saved';
  b.setAttribute('role', 'alert');
  b.innerHTML = '<span><b>Not saved.</b> The phone stopped letting the app save. Reload to carry on; your last change may need doing again.</span><button class="btn primary" type="button">Reload</button>';
  b.querySelector('button').addEventListener('click', () => location.reload());
  document.body.appendChild(b);
}
db.onSaveFailed((err) => { console.error('Not saved', err); showNotSaved(); });

// ---------- app updates (architecture review M2) ----------
// A new version installs in the background and waits. It's applied (and the
// page reloaded) only when no round is in play, since reloading drops the
// tracker's Bluetooth connection: straight away at launch, otherwise when
// the player taps Update on the "Update ready" banner, which shows only
// between rounds.
async function roundInPlay() {
  if (session.roundId) return true;
  const now = Date.now();
  return (await db.all('rounds')).some((r) => r.status !== 'done' && !r.entered && now - Date.parse(r.date) < 12 * 3600e3);
}

function applyUpdate(reg) {
  if (!reg.waiting) return;
  sessionStorage.setItem('updating', '1');
  reg.waiting.postMessage('SKIP_WAITING');
}

async function offerUpdate(reg, { atLaunch = false } = {}) {
  if (!reg.waiting) return;
  if (await roundInPlay()) { document.getElementById('updateReady')?.remove(); return; }
  if (atLaunch) { applyUpdate(reg); return; }
  if (document.getElementById('updateReady')) return;
  const b = document.createElement('div');
  b.id = 'updateReady';
  b.className = 'update-ready';
  b.innerHTML = '<span><b>Update ready.</b> A new version of the app is downloaded.</span><button class="btn ghost small" type="button" data-a="later">Later</button><button class="btn primary small" type="button" data-a="go">Update</button>';
  b.addEventListener('click', (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'go') applyUpdate(reg);
    if (a) b.remove();
  });
  document.body.appendChild(b);
}

async function setupUpdates() {
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // Only reload for an update this page asked for (or the one-off switch
    // from a version before 0.13.0, when there's no round in play).
    if (reloaded) return;
    if (sessionStorage.getItem('updating')) { sessionStorage.removeItem('updating'); reloaded = true; location.reload(); return; }
    roundInPlay().then((busy) => { if (!busy && !reloaded) { reloaded = true; location.reload(); } });
  });
  let reg;
  try { reg = await navigator.serviceWorker.register('./sw.js'); } catch (e) { console.warn('SW', e); return; }
  const watch = (w) => w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offerUpdate(reg); });
  if (reg.waiting) offerUpdate(reg, { atLaunch: true });
  watch(reg.installing);
  reg.addEventListener('updatefound', () => watch(reg.installing));
  // Check again when the app comes back to the front, and after each screen
  // change, so a finished round gets the banner.
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  window.addEventListener('hashchange', () => offerUpdate(reg));
}

(async function boot() {
  // The saved setting wins (it comes with a restored backup); the copy in
  // localStorage only gets the first paint right.
  let saved = null;
  try { saved = localStorage.getItem(THEME_KEY); } catch { /* fine */ }
  const chosen = await db.getSetting('theme', saved ?? DEFAULT_THEME);
  const theme = applyTheme(chosen);
  // One of the ten themes before 0.22.0: keep the Light or Dark it became.
  if (chosen !== theme) await db.setSetting('theme', theme);
  await seed();
  db.requestPersistence();
  route();
  // A tracker round in play keeps syncing whichever screen is open (M3), and
  // rounds finished before their last sync catch up when the tracker connects (M4).
  resumeLatest().catch((e) => console.warn('round session', e));
  watchPending();
  if ('serviceWorker' in navigator && location.protocol === 'https:') setupUpdates();
})();

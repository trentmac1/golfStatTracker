// App shell: router, updates and start-up (the pages are in views/).
import * as db from './db.js';
import { BUILT_IN_COURSES, newCourse } from './config.js';
import { holeView } from './views/hole.js';
import { homeView } from './views/home.js';
import { cardView } from './views/card.js';
import { finishView } from './views/finish.js';
import { reviewView } from './views/review.js';
import { pastRoundView, roundRating } from './views/pastround.js';
import { roundsView } from './views/rounds.js';
import { trackerView } from './views/tracker.js';
import { captureView } from './views/capture.js';
import { backupView } from './views/backup.js';
import { session, resumeLatest, watchPending } from './roundsession.js';
import { statsView } from './views/stats.js';
import { coursesView, courseEditView, courseMapView, addCourseView } from './views/courses.js';
import { $, esc, initInfoButtons, closeAllInfo } from './ui.js';
import { enterView, placeTabInk } from './motion.js';
import { applyTheme, DEFAULT_THEME, THEME_KEY } from './theme.js';
import { initHaptics, followLink } from './haptics.js';
import { endLaunch } from './launch.js';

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

// ---------- router ----------
const routes = [
  [/^#?\/?$/, homeView, () => ({}), 'home'],
  [/^#\/round\/([^/]+)\/hole\/(\d+)$/, holeView, (m) => ({ roundId: m[1], hole: Number(m[2]) }), null],
  [/^#\/round\/([^/]+)\/card$/, cardView, (m) => ({ roundId: m[1] }), 'rounds'],
  [/^#\/round\/([^/]+)\/finish$/, finishView, (m) => ({ roundId: m[1] }), null],
  [/^#\/round\/([^/]+)\/review\/(\d+)(?:\?home=([\w-]*))?$/, reviewView, (m) => ({ roundId: m[1], hole: Number(m[2]), home: m[3] }), null],
  [/^#\/rounds$/, roundsView, () => ({}), 'rounds'],
  [/^#\/rounds\/add$/, pastRoundView, () => ({}), 'rounds'],
  [/^#\/stats$/, statsView, () => ({}), 'stats'],
  [/^#\/courses$/, coursesView, () => ({}), 'courses'],
  [/^#\/courses\/add(?:\?q=(.*))?$/, addCourseView, (m) => { try { return { q: decodeURIComponent(m[1] ?? '') }; } catch { return { q: '' }; } }, 'courses'],
  [/^#\/course\/([^/]+)$/, courseEditView, (m) => ({ courseId: m[1] }), 'courses'],
  [/^#\/course\/([^/]+)\/map\/(\d+)$/, courseMapView, (m) => ({ courseId: m[1], hole: Number(m[2]) }), null],
  [/^#\/settings$/, backupView, () => ({}), 'settings'],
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
  for (const a of document.querySelectorAll('.tabbar a')) {
    a.classList.toggle('on', a.dataset.tab === tab);
    if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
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
// A light tap you can feel on the tab bar, choices and the main buttons
// (haptics.js). Its label over a link takes the tap first, so links with one
// (the tabs, the hole review's arrows) are followed here.
initHaptics();
document.addEventListener('click', (e) => followLink(e));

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
  try {
    const chosen = await db.getSetting('theme', saved ?? DEFAULT_THEME);
    const theme = applyTheme(chosen);
    // One of the ten themes before 0.22.0: keep the Light or Dark it became.
    if (chosen !== theme) await db.setSetting('theme', theme);
    await seed();
  } catch (e) { console.error('boot', e); }
  db.requestPersistence();
  // The launch screen clears once the first screen has drawn (launch.js).
  route().finally(() => endLaunch());
  // A tracker round in play keeps syncing whichever screen is open (M3), and
  // rounds finished before their last sync catch up when the tracker connects (M4).
  resumeLatest().catch((e) => console.warn('round session', e));
  watchPending();
  if ('serviceWorker' in navigator && location.protocol === 'https:') setupUpdates();
})();

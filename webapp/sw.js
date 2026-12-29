// Service worker: the app works with no signal once it has loaded once.
// Bump VERSION when you deploy so phones pick up the new files.
//
// Each version serves its files only from its own cache, so patchy signal
// can't leave a mix of old and new modules (architecture review M2). A new
// version installs in the background and waits; the app shows "Update ready"
// and applies it (SKIP_WAITING) when no round is in play.
const VERSION = 'v0.37.1';
const SHELL = `shell-${VERSION}`;
const OLD_FONTS = 'runtime-v1';  // Google Fonts, kept by versions before 0.31.0 (fonts now come with the app)
const DATA = 'data-v1';
const PROTOCOL = 'sw-asks-before-update';   // marks a phone that has had 0.13.0+         // course data files (data/osm), newest copy
const TILES = 'tiles-v1';       // satellite imagery you've looked at
const MAX_TILES = 4000;         // roughly 60–100 MB of imagery

const LOCAL = [
  './', './index.html', './manifest.webmanifest', './css/app.css',
  './js/app.js', './js/db.js', './js/geo.js', './js/gps.js', './js/map.js', './js/stats.js',
  './js/ui.js', './js/config.js', './js/green3d.js', './js/export.js', './js/sg.js', './js/handicap.js', './js/greens.js', './js/scorecards.js', './js/transport.js', './js/share.js', './js/coursemerge.js', './js/holemap.js', './js/capturelog.js', './js/trackerround.js', './js/shortgame.js', './js/trends.js', './js/conditions.js', './js/coursestats.js', './js/compare.js', './js/puttline.js', './js/merge.js', './js/roundsession.js', './js/theme.js', './js/theme-boot.js', './js/motion.js', './js/scrollfx.js', './js/statsfx.js', './js/homefx.js', './js/roundlist.js', './js/roundsfx.js', './js/cardfx.js', './js/holefx.js', './js/coursesfx.js', './js/backupfx.js', './js/reviewfx.js', './js/training.js', './js/aim.js', './js/wind.js', './js/terrain.js', './js/bests.js', './js/practice.js', './js/signature.js', './js/roundend.js', './js/finishfx.js', './js/haptics.js', './js/launch.js', './js/roundshare.js', './js/sharefx.js', './js/holeplay.js', './js/trail.js', './js/spread.js', './js/pinfind.js', './js/games.js',
  './js/views/hole.js', './js/views/card.js', './js/views/stats.js', './js/views/courses.js', './js/views/green.js', './js/views/review.js', './js/views/tracker.js', './js/views/holeart.js', './js/views/capture.js', './js/views/pastround.js', './js/views/home.js', './js/views/putttray.js', './js/views/statsart.js', './js/views/homeart.js', './js/views/rounds.js', './js/views/roundsart.js', './js/views/cardart.js', './js/views/coursemap.js', './js/views/coursesart.js', './js/views/backup.js', './js/views/backupart.js', './js/views/trackerart.js', './js/views/reviewart.js', './js/views/pagebits.js', './js/views/finish.js', './js/views/finishart.js', './js/views/sharesheet.js', './js/views/shareart.js', './js/views/sharetext.js', './js/views/sharefont.js', './js/views/spreadart.js', './js/views/gameui.js',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png',
  './fonts/barlow-400.woff2', './fonts/barlow-500.woff2', './fonts/barlow-600.woff2',
  './fonts/barlow-condensed-500.woff2', './fonts/barlow-condensed-600.woff2', './fonts/barlow-condensed-700.woff2',
  './vendor/leaflet/leaflet.js', './vendor/leaflet/leaflet.css', './vendor/leaflet/leaflet-rotate.js',
  './vendor/leaflet/images/layers.png', './vendor/leaflet/images/layers-2x.png', './vendor/leaflet/images/marker-icon.png',
  './vendor/leaflet/images/marker-icon-2x.png', './vendor/leaflet/images/marker-shadow.png',
];
self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    // All or nothing: addAll fails if any file doesn't arrive, and the old
    // version carries on until the next try.
    const shell = await caches.open(SHELL);
    await shell.addAll(LOCAL.map((u) => new Request(u, { cache: 'reload' })));
    // The first install has nothing to wait for. Versions before 0.13.0 never
    // ask for the update, so taking over from one of those happens straight
    // away, once (the old behaviour).
    const keys = await caches.keys();
    if (!self.registration.active || !keys.includes(PROTOCOL)) {
      await caches.open(PROTOCOL);
      await self.skipWaiting();
    }
  })());
});

self.addEventListener('message', (e) => {
  if (e.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if ((k.startsWith('shell-') && k !== SHELL) || k === OLD_FONTS) await caches.delete(k);
    await self.clients.claim();
  })());
});

let tilePuts = 0;
async function trimTiles() {
  if (++tilePuts % 200) return;
  const c = await caches.open(TILES);
  const keys = await c.keys();
  for (let i = 0; i < keys.length - MAX_TILES; i++) await c.delete(keys[i]);
}

async function cacheFirst(req, cacheName) {
  const c = await caches.open(cacheName);
  const hit = await c.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok || res.type === 'opaque') c.put(req, res.clone());
  return res;
}

// The app's own files: this version's cache only. Anything not in it (a
// course data file) comes from the network, with the last copy kept for
// offline use.
const LOCAL_PATHS = new Set(LOCAL.map((u) => new URL(u, self.location).pathname));
async function local(req) {
  const url = new URL(req.url);
  const shell = await caches.open(SHELL);
  if (LOCAL_PATHS.has(url.pathname) || req.mode === 'navigate') {
    const hit = await shell.match(req, { ignoreSearch: true }) ?? (req.mode === 'navigate' ? await shell.match('./index.html') : null);
    if (hit) return hit;
  }
  const data = await caches.open(DATA);
  try {
    const res = await fetch(req);
    if (res.ok && url.pathname.includes('/data/')) data.put(req, res.clone());
    return res;
  } catch (e) {
    const hit = await data.match(req, { ignoreSearch: true });
    if (hit) return hit;
    throw e;
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    e.respondWith(local(req));
  } else if (url.hostname === 'server.arcgisonline.com') {
    e.respondWith(cacheFirst(req, TILES).then((r) => { trimTiles(); return r; }).catch(() => new Response('', { status: 504 })));
  }
});

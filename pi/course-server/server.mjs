// Golf Tracker course server: shares green, tee and card edits between
// players. Runs on the Raspberry Pi with plain Node (18+), no packages.
//
//   node pi/course-server/server.mjs            (from a clone of the repo)
//
// Settings (environment):
//   PORT=8787                 where it listens (localhost only by default)
//   HOST=127.0.0.1            put a tunnel (Tailscale Funnel / Cloudflare) in front for HTTPS
//   DATA_DIR=~/golf-courses   where course files and history are kept
//   ALLOW_ORIGINS=https://trentmac1.github.io   comma-separated; who may call it
//   WRITES_PER_HOUR=120       per address
//   ALL_WRITES_PER_HOUR=1000  from everyone together
//   MAX_COURSES=2000          new courses are refused past this
//   MAX_VERSIONS=300          history versions kept per course (oldest dropped)
//   MAX_DATA_MB=500           writes are refused once DATA_DIR holds this much
//   ADMIN_PORT=8788           restore route, on 127.0.0.1 only (never put it behind the tunnel)
//
// API (JSON):
//   GET  /api/health
//   GET  /api/courses?lat=&lon=&km=      shared courses near a point
//   GET  /api/courses?q=name&lat&lon&km  same, longer list for the app's name search
//   GET  /api/courses/:key               one course
//   POST /api/courses                    find-or-create: { name, centre, holeCount } -> course
//   POST /api/courses/:key/edits         { name?, centre?, holeCount?, holes: [{ n, fields: { green: { v, ts } } }] }
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { mergeShared, validPoint, MAX_HOLES } from '../../webapp/js/coursemerge.js';

const PORT = Number(process.env.PORT ?? 8787);
const HOST = process.env.HOST ?? '127.0.0.1';
const DATA = process.env.DATA_DIR ?? path.join(os.homedir(), 'golf-courses');
const ORIGINS = (process.env.ALLOW_ORIGINS ?? 'https://trentmac1.github.io').split(',').map((s) => s.trim()).filter(Boolean);
const WRITES_PER_HOUR = Number(process.env.WRITES_PER_HOUR ?? 120);
const ALL_WRITES_PER_HOUR = Number(process.env.ALL_WRITES_PER_HOUR ?? 1000);
const MAX_COURSES = Number(process.env.MAX_COURSES ?? 2000);
const MAX_VERSIONS = Number(process.env.MAX_VERSIONS ?? 300);
const MAX_DATA = Number(process.env.MAX_DATA_MB ?? 500) * 1024 * 1024;
const ADMIN_PORT = Number(process.env.ADMIN_PORT ?? 8788);
const MAX_BODY = 128 * 1024;
const KEY_RE = /^[a-z0-9][a-z0-9-]{1,62}$/;

const COURSES = path.join(DATA, 'courses');
const HISTORY = path.join(DATA, 'history');

// ---------- storage ----------
const cache = new Map();          // key -> course
const locks = new Map();          // key -> promise chain, so writes to one course run in turn

let dataBytes = 0;                // what DATA_DIR holds, kept up to date as files are written

async function dirBytes(dir) {
  let n = 0;
  for (const e of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const p = path.join(dir, e.name);
    n += e.isDirectory() ? await dirBytes(p) : (await fs.stat(p).catch(() => ({ size: 0 }))).size;
  }
  return n;
}

// History version numbers kept for a course, oldest first.
async function versions(key) {
  return (await fs.readdir(path.join(HISTORY, key)).catch(() => []))
    .map((f) => /^v(\d+)\.json$/.exec(f)?.[1]).filter(Boolean).map(Number).sort((a, b) => a - b);
}

// The newest history version that reads cleanly, or null.
async function latestGood(key) {
  for (const v of (await versions(key)).reverse()) {
    try { return JSON.parse(await fs.readFile(path.join(HISTORY, key, `v${v}.json`), 'utf8')); } catch { /* try the one before */ }
  }
  return null;
}

async function loadAll() {
  await fs.mkdir(COURSES, { recursive: true });
  await fs.mkdir(HISTORY, { recursive: true });
  for (const f of await fs.readdir(COURSES)) {
    if (!f.endsWith('.json')) continue;
    try { const c = JSON.parse(await fs.readFile(path.join(COURSES, f), 'utf8')); cache.set(c.key, c); }
    catch (e) {
      // A damaged file: carry on from its newest good history version, so the
      // next upload doesn't start the course again at version 1 (review M6).
      const key = f.slice(0, -5);
      const c = KEY_RE.test(key) ? await latestGood(key) : null;
      if (c) { cache.set(c.key, c); console.error(`${f} is damaged (${e.message}); using history v${c.version}`); }
      else console.error(`Skipping ${f}: ${e.message}`);
    }
  }
  // Courses with history but no course file (deleted by mistake).
  for (const key of await fs.readdir(HISTORY).catch(() => [])) {
    if (!KEY_RE.test(key) || cache.has(key)) continue;
    const c = await latestGood(key);
    if (c) { cache.set(c.key, c); console.error(`${key}: no course file; using history v${c.version}`); }
  }
  dataBytes = await dirBytes(DATA);
}

// The next version number: above the course's own and above every history
// file, so a history file is never overwritten.
async function nextVersion(course) {
  const vs = await versions(course.key);
  return Math.max(course.version ?? 0, vs.at(-1) ?? 0) + 1;
}

async function save(course, entry) {
  const file = path.join(COURSES, `${course.key}.json`);
  const tmp = `${file}.${process.pid}.tmp`;
  const text = JSON.stringify(course);
  const dir = path.join(HISTORY, course.key);
  await fs.mkdir(dir, { recursive: true });
  // History first, never over an existing file ('wx').
  await fs.writeFile(path.join(dir, `v${course.version}.json`), text, { flag: 'wx' });
  await fs.writeFile(tmp, text);
  await fs.rename(tmp, file);
  cache.set(course.key, course);
  // History lets a bad edit be undone (pi/course-server/README.md): a copy of
  // every version (the newest MAX_VERSIONS), plus a log of what changed.
  const line = `${JSON.stringify({ at: new Date().toISOString(), v: course.version, ...entry })}\n`;
  await fs.appendFile(path.join(HISTORY, `${course.key}.jsonl`), line);
  dataBytes += text.length * 2 + line.length;
  const vs = await versions(course.key);
  for (const v of vs.slice(0, Math.max(0, vs.length - MAX_VERSIONS))) {
    const p = path.join(dir, `v${v}.json`);
    const size = (await fs.stat(p).catch(() => ({ size: 0 }))).size;
    await fs.rm(p, { force: true });
    dataBytes -= size;
  }
}

function roomLeft() {
  if (dataBytes > MAX_DATA) throw Object.assign(new Error('The course server is full. Tell the person who runs it.'), { status: 507 });
}

function withLock(key, fn) {
  const prev = locks.get(key) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  locks.set(key, next.catch(() => {}));
  return next;
}

// ---------- helpers ----------
function metres(a, b) {
  const R = 6371008.8, rad = Math.PI / 180;
  const s = Math.sin((b.lat - a.lat) * rad / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lon - a.lon) * rad / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}
const COMMON = new Set(['golf', 'club', 'course', 'country', 'links', 'the', 'and', 'resort', 'inc',
  'range', 'driving', 'public', 'centre', 'center', 'complex', 'ltd', 'association', 'assoc']);
const words = (t) => String(t).toLowerCase().normalize('NFD').replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length >= 3 && !COMMON.has(w));
function similarName(a, b) {
  const wa = words(a), wb = new Set(words(b));
  if (!wa.length || !wb.size) return String(a).toLowerCase().trim() === String(b).toLowerCase().trim();
  return wa.filter((w) => wb.has(w)).length >= Math.min(wa.length, wb.size) / 2;
}
const cleanName = (n) => String(n ?? '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);
const slug = (n) => words(n).join('-').slice(0, 40) || 'course';

function summary(c) {
  return { key: c.key, name: c.name, centre: c.centre, holeCount: c.holeCount, updatedAt: c.updatedAt, version: c.version };
}

// Write budgets: per address, and for everyone together.
const writes = new Map();
let allWrites = [];
function allowWrite(ip) {
  const now = Date.now();
  allWrites = allWrites.filter((t) => now - t < 3600e3);
  if (allWrites.length >= ALL_WRITES_PER_HOUR) return false;
  const list = (writes.get(ip) ?? []).filter((t) => now - t < 3600e3);
  if (list.length >= WRITES_PER_HOUR) { writes.set(ip, list); return false; }
  list.push(now); writes.set(ip, list); allWrites.push(now);
  if (writes.size > 10000) for (const [k, v] of writes) if (!v.some((t) => now - t < 3600e3)) writes.delete(k);
  return true;
}
const who = (req) => crypto.createHash('sha256').update(String(clientIp(req))).digest('hex').slice(0, 12);
const isLoopback = (a) => a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
// The caller's address. Headers a caller can set itself (cf-connecting-ip,
// the left of X-Forwarded-For) are ignored (review C5): only the entry the
// tunnel on this machine added, the last one, counts, and only when the
// connection comes from this machine.
export function clientIp(req) {
  const sock = req.socket?.remoteAddress ?? '';
  if (!isLoopback(sock)) return sock;
  const last = String(req.headers['x-forwarded-for'] ?? '').split(',').map((x) => x.trim()).filter(Boolean).at(-1);
  return last || sock;
}

async function readBody(req) {
  let size = 0; const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > MAX_BODY) throw Object.assign(new Error('Too much data'), { status: 413 });
    chunks.push(c);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); }
  catch { throw Object.assign(new Error('Not JSON'), { status: 400 }); }
}

function send(res, status, body, origin) {
  const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', Vary: 'Origin' };
  if (origin) Object.assign(headers, { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' });
  res.writeHead(status, headers);
  res.end(status === 204 ? undefined : JSON.stringify(body));
}

// ---------- handlers ----------
async function createOrFind(body, req) {
  const name = cleanName(body.name);
  const centre = body.centre;
  if (!name || !validPoint(centre)) throw Object.assign(new Error('A course needs a name and a centre'), { status: 400 });
  // Someone may already have shared it under a slightly different name.
  const near = [...cache.values()].filter((c) => metres(c.centre, centre) < 2500 && similarName(c.name, name))
    .sort((a, b) => metres(a.centre, centre) - metres(b.centre, centre));
  if (near[0]) return near[0];
  if (body.key && KEY_RE.test(body.key) && !cache.has(body.key)) return createCourse(body.key, name, centre, body.holeCount, req);
  let key = slug(name);
  while (cache.has(key)) key = `${slug(name)}-${crypto.randomBytes(2).toString('hex')}`;
  return createCourse(key, name, centre, body.holeCount, req);
}

function tooMany() {
  if (cache.size >= MAX_COURSES) throw Object.assign(new Error('The course server has as many courses as it can take.'), { status: 507 });
}

function createCourse(key, name, centre, holeCount, req) {
  return withLock(key, async () => {
    if (cache.has(key)) return cache.get(key);
    tooMany(); roomLeft();
    const now = new Date().toISOString();
    const c = { key, name, centre: { lat: centre.lat, lon: centre.lon }, holeCount: Number.isInteger(holeCount) && holeCount >= 1 && holeCount <= MAX_HOLES ? holeCount : 18, holes: [], createdAt: now, updatedAt: now, version: 0 };
    c.version = await nextVersion(c);
    await save(c, { by: who(req), created: true, name });
    return c;
  });
}

// Hole numbers whose shared fields differ between two versions.
function diffHoles(a, b) {
  const by = (c) => new Map((c.holes ?? []).map((h) => [h.n, JSON.stringify(h.fields ?? {})]));
  const ma = by(a), mb = by(b);
  return [...new Set([...ma.keys(), ...mb.keys()])].filter((n) => ma.get(n) !== mb.get(n)).sort((x, y) => x - y);
}

async function addEdits(key, body, req) {
  return withLock(key, async () => {
    let c = cache.get(key);
    if (!c) {
      // A built-in course (key fixed in the app) is created on its first edit.
      if (!validPoint(body.centre) || !cleanName(body.name)) throw Object.assign(new Error('No such course'), { status: 404 });
      tooMany();
      const now = new Date().toISOString();
      c = { key, name: cleanName(body.name), centre: { lat: body.centre.lat, lon: body.centre.lon }, holeCount: 18, holes: [], createdAt: now, updatedAt: now, version: 0 };
    }
    if (!Array.isArray(body.holes) || body.holes.length > MAX_HOLES) throw Object.assign(new Error('Edits need a list of holes'), { status: 400 });
    const { course, changed } = mergeShared(c, body);
    if (changed || !cache.has(key)) {
      roomLeft();
      course.updatedAt = new Date().toISOString();
      course.version = await nextVersion(course);
      // The log says which holes changed, not the raw request (review C5).
      const holes = diffHoles(c, course);
      await save(course, { by: who(req), changed, holes: holes.map((n) => ({ n })) });
    }
    return { course, changed };
  });
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const origin = req.headers.origin && ORIGINS.includes(req.headers.origin) ? req.headers.origin : null;
  if (req.headers.origin && !origin) return send(res, 403, { error: 'This address may not use the course server' });
  if (req.method === 'OPTIONS') return send(res, 204, null, origin);
  // Writes come from the app in a browser, which always sends its Origin
  // (review C5: requests without one were accepted).
  if (req.method === 'POST' && !origin) return send(res, 403, { error: 'Updates are only accepted from the app' });
  const parts = url.pathname.replace(/\/+$/, '').split('/').filter(Boolean);   // ['api', 'courses', key, 'edits']
  if (parts[0] !== 'api') return send(res, 404, { error: 'Not found' }, origin);

  if (req.method === 'GET' && parts[1] === 'health') return send(res, 200, { ok: true, courses: cache.size }, origin);

  if (parts[1] === 'courses' && parts.length === 2) {
    if (req.method === 'GET') {
      const lat = Number(url.searchParams.get('lat')), lon = Number(url.searchParams.get('lon'));
      const km = Math.min(Number(url.searchParams.get('km') ?? 30) || 30, 200);
      let list = [...cache.values()];
      if (Number.isFinite(lat) && Number.isFinite(lon) && url.searchParams.has('lat')) {
        list = list.map((c) => ({ c, d: metres(c.centre, { lat, lon }) })).filter((x) => x.d <= km * 1000).sort((a, b) => a.d - b.d).map((x) => x.c);
      }
      // A name search (?q=) gets a longer list; the app matches the name.
      return send(res, 200, { courses: list.slice(0, url.searchParams.has('q') ? 500 : 100).map(summary) }, origin);
    }
    if (req.method === 'POST') {
      if (!allowWrite(clientIp(req))) return send(res, 429, { error: 'Too many updates from here. Try again in an hour.' }, origin);
      return send(res, 200, { course: await createOrFind(await readBody(req), req) }, origin);
    }
  }

  if (parts[1] === 'courses' && parts[2]) {
    const key = parts[2];
    if (!KEY_RE.test(key)) return send(res, 400, { error: 'Bad course key' }, origin);
    if (req.method === 'GET' && parts.length === 3) {
      const c = cache.get(key);
      return c ? send(res, 200, { course: c }, origin) : send(res, 404, { error: 'No such course' }, origin);
    }
    if (req.method === 'POST' && parts[3] === 'edits' && parts.length === 4) {
      if (!allowWrite(clientIp(req))) return send(res, 429, { error: 'Too many updates from here. Try again in an hour.' }, origin);
      const out = await addEdits(key, await readBody(req), req);
      return send(res, 200, out, origin);
    }
  }
  return send(res, 404, { error: 'Not found' }, origin);
}

// Puts a course back to an earlier version, as a new version (review M6):
// through the server, so an edit arriving at the same time can't overwrite it
// and no restart is needed. Edit times on every field and the scorecard are
// set to now, so phones take the restored values.
export async function restore(key, ver) {
  return withLock(key, async () => {
    const cur = cache.get(key);
    if (!cur) throw Object.assign(new Error('No such course'), { status: 404 });
    let old;
    try { old = JSON.parse(await fs.readFile(path.join(HISTORY, key, `v${Number(ver)}.json`), 'utf8')); }
    catch { throw Object.assign(new Error(`No version ${ver} of ${key}`), { status: 404 }); }
    const now = Date.now();
    for (const h of old.holes ?? []) for (const f of Object.values(h.fields ?? {})) f.ts = now;
    for (const f of Object.values(old.card ?? {})) if (f && typeof f === 'object') f.ts = now;
    const next = { ...old, key, version: 0, updatedAt: new Date(now).toISOString() };
    next.version = await nextVersion({ ...cur, version: Math.max(cur.version, next.version) });
    await save(next, { restoredFrom: Number(ver) });
    return next;
  });
}

// Admin routes, on 127.0.0.1:ADMIN_PORT only (restore.mjs uses them).
async function admin(req, res) {
  const url = new URL(req.url, 'http://x');
  const parts = url.pathname.split('/').filter(Boolean);   // ['admin', 'restore', key, ver]
  if (req.method === 'POST' && parts[0] === 'admin' && parts[1] === 'restore' && KEY_RE.test(parts[2] ?? '') && /^\d+$/.test(parts[3] ?? '')) {
    const c = await restore(parts[2], parts[3]);
    return send(res, 200, { course: summary(c) });
  }
  return send(res, 404, { error: 'Not found' });
}

export async function start({ port = PORT, host = HOST, adminPort = ADMIN_PORT } = {}) {
  await loadAll();
  if (adminPort != null && adminPort >= 0) {
    const adm = http.createServer((req, res) => {
      if (!isLoopback(req.socket.remoteAddress) || req.headers['x-forwarded-for']) return send(res, 403, { error: 'Local only' });
      admin(req, res).catch((e) => send(res, e.status ?? 500, { error: e.message }));
    });
    adm.on('error', (e) => console.error(`Admin port ${adminPort}: ${e.message}`));
    adm.listen(adminPort, '127.0.0.1');
  }
  const server = http.createServer((req, res) => {
    handle(req, res).catch((e) => {
      if (!e.status) console.error(e);
      if (!res.headersSent) send(res, e.status ?? 500, { error: e.status ? e.message : 'Server error' }, req.headers.origin && ORIGINS.includes(req.headers.origin) ? req.headers.origin : null);
    });
  });
  await new Promise((r) => server.listen(port, host, r));
  console.log(`Course server on http://${host}:${server.address().port}, data in ${DATA}, ${cache.size} courses`);
  return server;
}

if (import.meta.url === `file://${process.argv[1]}`) start();

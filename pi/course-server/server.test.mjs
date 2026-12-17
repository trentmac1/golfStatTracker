import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'courses-'));
process.env.DATA_DIR = dir;
process.env.ALLOW_ORIGINS = 'https://trentmac1.github.io';
const { start } = await import('./server.mjs');

test('course server: create, find, edit, CORS, history', async () => {
  const server = await start({ port: 0, host: '127.0.0.1', adminPort: -1 });
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const O = { Origin: 'https://trentmac1.github.io', 'Content-Type': 'application/json' };
  const post = (p, body, h = O) => fetch(base + p, { method: 'POST', headers: h, body: JSON.stringify(body) });
  try {
    let r = await post('/courses', { name: 'Keperra Country Golf Club', centre: { lat: -27.41, lon: 152.95 }, holeCount: 27 });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('access-control-allow-origin'), 'https://trentmac1.github.io');
    const { course } = await r.json();
    assert.equal(course.key, 'keperra');
    // Same course under another name, a little way off: found, not duplicated.
    r = await post('/courses', { name: 'Keperra Golf', centre: { lat: -27.412, lon: 152.951 } });
    assert.equal((await r.json()).course.key, 'keperra');
    r = await post('/courses/keperra/edits', { holes: [{ n: 5, fields: { green: { v: { lat: -27.411, lon: 152.952 }, ts: Date.now() - 1000 } } }] });
    const out = await r.json();
    assert.equal(out.changed, 1); assert.equal(out.course.version, 2);
    // A built-in course is created on its first edit.
    r = await post('/courses/ashgrove/edits', { name: 'Ashgrove Golf Club', centre: { lat: -27.44, lon: 152.98 }, holes: [{ n: 1, fields: { tee: { v: { lat: -27.441, lon: 152.981 }, ts: 1 } } }] });
    assert.equal((await r.json()).course.key, 'ashgrove');
    r = await fetch(`${base}/courses?lat=-27.41&lon=152.95&km=3`, { headers: { Origin: O.Origin } });
    assert.deepEqual((await r.json()).courses.map((c) => c.key), ['keperra']);
    // A name search returns the list for the app to match (old servers ignore q).
    r = await fetch(`${base}/courses?q=keperra&lat=-27.41&lon=152.95&km=200`, { headers: { Origin: O.Origin } });
    assert.deepEqual((await r.json()).courses.map((c) => c.key).sort(), ['ashgrove', 'keperra']);
    // "Golf & Range" and "Golf Course" are the same course when close together.
    r = await post('/courses', { name: 'Minnippi Golf Course', centre: { lat: -27.4705, lon: 153.1025 } });
    const minnippi = (await r.json()).course.key;
    r = await post('/courses', { name: 'Minnippi Golf & Range', centre: { lat: -27.471, lon: 153.103 } });
    assert.equal((await r.json()).course.key, minnippi);
    r = await fetch(`${base}/courses/keperra`, { method: 'OPTIONS', headers: { Origin: O.Origin } });
    assert.equal(r.status, 204);
    r = await fetch(`${base}/courses`, { headers: { Origin: 'https://evil.example' } });
    assert.equal(r.status, 403);
    r = await post('/courses/keperra/edits', 'nope');
    assert.equal(r.status, 400);
    r = await fetch(`${base}/courses/nothere`);
    assert.equal(r.status, 404);
    const hist = (await fs.readFile(path.join(dir, 'history', 'keperra.jsonl'), 'utf8')).trim().split('\n');
    assert.equal(hist.length, 2);
  } finally { server.close(); }
  // Restart: data is still there.
  const s2 = await start({ port: 0, host: '127.0.0.1', adminPort: -1 });
  try {
    const r = await fetch(`http://127.0.0.1:${s2.address().port}/api/courses/keperra`);
    assert.equal((await r.json()).course.holes[0].fields.green.v.lat, -27.411);
  } finally { s2.close(); }
});

// Architecture review C5 and M6.
test('course server: writes need the app, spoofed addresses share one budget, history is never overwritten', async () => {
  const d2 = await fs.mkdtemp(path.join(os.tmpdir(), 'courses-'));
  process.env.DATA_DIR = d2;
  process.env.WRITES_PER_HOUR = '5';
  const mod = await import(`./server.mjs?limits`);
  const server = await mod.start({ port: 0, host: '127.0.0.1', adminPort: -1 });
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const O = { Origin: 'https://trentmac1.github.io', 'Content-Type': 'application/json' };
  const edit = (n, h = O) => fetch(`${base}/courses/ashgrove/edits`, { method: 'POST', headers: h, body: JSON.stringify({ name: 'Ashgrove Golf Club', centre: { lat: -27.44, lon: 152.98 }, holes: [{ n, fields: { par: { v: 4, ts: Date.now() + n } } }] }) });
  try {
    // No Origin header: refused.
    let r = await edit(1, { 'Content-Type': 'application/json' });
    assert.equal(r.status, 403);
    // A different cf-connecting-ip or left-hand X-Forwarded-For each time
    // doesn't get past the per-address limit.
    let ok = 0;
    for (let i = 0; i < 8; i++) {
      r = await edit(1 + (i % 3), { ...O, 'cf-connecting-ip': `10.0.0.${i}`, 'x-forwarded-for': `10.1.0.${i}, 203.0.113.9` });
      if (r.status === 200) ok++;
      else assert.equal(r.status, 429);
    }
    assert.equal(ok, 5);
    // The log holds hole numbers, not the request.
    const log = (await fs.readFile(path.join(d2, 'history', 'ashgrove.jsonl'), 'utf8')).trim().split('\n').map((l) => JSON.parse(l));
    assert.ok(log.every((e) => (e.holes ?? []).every((h) => Object.keys(h).join() === 'n')));
  } finally { server.close(); }
  const vBefore = JSON.parse(await fs.readFile(path.join(d2, 'courses', 'ashgrove.json'), 'utf8')).version;
  const v1 = await fs.readFile(path.join(d2, 'history', 'ashgrove', 'v1.json'), 'utf8');
  // A damaged course file: the server carries on from history, and the next
  // edit gets a new version number instead of overwriting v1.
  await fs.writeFile(path.join(d2, 'courses', 'ashgrove.json'), '{"key":"ash');
  process.env.WRITES_PER_HOUR = '120';
  const mod2 = await import(`./server.mjs?damaged`);
  const s2 = await mod2.start({ port: 0, host: '127.0.0.1', adminPort: -1 });
  try {
    const b2 = `http://127.0.0.1:${s2.address().port}/api`;
    let r = await fetch(`${b2}/courses/ashgrove`);
    assert.equal((await r.json()).course.version, vBefore);
    r = await fetch(`${b2}/courses/ashgrove/edits`, { method: 'POST', headers: O, body: JSON.stringify({ holes: [{ n: 9, fields: { par: { v: 5, ts: Date.now() + 99 } } }] }) });
    assert.equal((await r.json()).course.version, vBefore + 1);
    assert.equal(await fs.readFile(path.join(d2, 'history', 'ashgrove', 'v1.json'), 'utf8'), v1);
    // Restore through the server: a new version, edit times now.
    const back = await mod2.restore('ashgrove', 1);
    assert.equal(back.version, vBefore + 2);
    assert.ok(back.holes.every((h) => Object.values(h.fields).every((f) => f.ts > Date.now() - 5000)));
  } finally { s2.close(); }
});

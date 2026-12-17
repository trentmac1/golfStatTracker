// Put a shared course back to an earlier version, e.g. after a bad edit.
//   node pi/course-server/restore.mjs                 list courses
//   node pi/course-server/restore.mjs keperra         list its versions
//   node pi/course-server/restore.mjs keperra 4       make version 4 current again
// With the server running, the restore goes through it (its admin port on
// 127.0.0.1), so an edit arriving at the same moment can't undo it and no
// restart is needed. With the server stopped, the files are changed directly.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

const DATA = process.env.DATA_DIR ?? path.join(os.homedir(), 'golf-courses');
const ADMIN_PORT = Number(process.env.ADMIN_PORT ?? 8788);
const [key, ver] = process.argv.slice(2);

if (!key) {
  for (const f of (await fs.readdir(path.join(DATA, 'courses'))).filter((f) => f.endsWith('.json'))) {
    const c = JSON.parse(await fs.readFile(path.join(DATA, 'courses', f), 'utf8'));
    console.log(`${c.key.padEnd(30)} v${c.version}  ${c.updatedAt}  ${c.name}`);
  }
} else if (!ver) {
  const log = (await fs.readFile(path.join(DATA, 'history', `${key}.jsonl`), 'utf8')).trim().split('\n').map((l) => JSON.parse(l));
  let v = 0;
  for (const e of log) {
    v = e.v ?? v + 1;
    const what = e.created ? 'created' : (e.restoredFrom ? `restored from v${e.restoredFrom}` : `${e.changed} change(s) on hole${e.holes?.length === 1 ? '' : 's'} ${(e.holes ?? []).map((h) => h.n).join(', ')}`);
    console.log(`v${v}  ${e.at}  by ${e.by ?? '-'}  ${what}`);
  }
  const vs = (await fs.readdir(path.join(DATA, 'history', key))).map((f) => Number(f.slice(1, -5))).sort((a, b) => a - b);
  console.log(`versions kept: ${vs.join(', ')}`);
} else {
  let viaServer = null;
  try {
    const r = await fetch(`http://127.0.0.1:${ADMIN_PORT}/admin/restore/${key}/${Number(ver)}`, { method: 'POST' });
    viaServer = await r.json();
    if (!r.ok) { console.error(viaServer.error); process.exit(1); }
  } catch { /* server not running (or older): change the files */ }
  if (viaServer) {
    console.log(`${key}: version ${ver} is now current (v${viaServer.course.version}). Phones pick it up at their next update.`);
  } else {
    const old = JSON.parse(await fs.readFile(path.join(DATA, 'history', key, `v${ver}.json`), 'utf8'));
    const cur = JSON.parse(await fs.readFile(path.join(DATA, 'courses', `${key}.json`), 'utf8').catch(() => '{"version":0}'));
    // A new version number above every history file, so phones see it as
    // newer and no history file is overwritten, and edit times (scorecard
    // too) bumped so the restored values win over what phones already have.
    const now = Date.now();
    for (const h of old.holes ?? []) for (const f of Object.values(h.fields ?? {})) f.ts = now;
    for (const f of Object.values(old.card ?? {})) if (f && typeof f === 'object') f.ts = now;
    const vs = (await fs.readdir(path.join(DATA, 'history', key))).map((f) => Number(/^v(\d+)\.json$/.exec(f)?.[1] ?? 0));
    const next = { ...old, version: Math.max(cur.version ?? 0, ...vs) + 1, updatedAt: new Date(now).toISOString() };
    await fs.writeFile(path.join(DATA, 'history', key, `v${next.version}.json`), JSON.stringify(next), { flag: 'wx' });
    await fs.writeFile(path.join(DATA, 'courses', `${key}.json`), JSON.stringify(next));
    await fs.appendFile(path.join(DATA, 'history', `${key}.jsonl`), `${JSON.stringify({ at: next.updatedAt, v: next.version, restoredFrom: Number(ver) })}\n`);
    console.log(`${key}: version ${ver} is now current (v${next.version}). Start the server again: sudo systemctl restart golf-courses`);
  }
}

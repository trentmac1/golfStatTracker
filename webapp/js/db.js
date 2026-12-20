// IndexedDB storage. Everything stays on the phone.
import { mergeImportedRound } from './puttline.js';
import { same, merge3, assignInPlace, planImport, KEY_OF } from './merge.js';
const DB_NAME = 'golftracker';
const DB_VERSION = 2;
// Stores in a backup. The tracker's capture log (training data, a few MB) has
// its own export on the Training data screen instead.
export const STORES = ['courses', 'rounds', 'shots', 'settings'];

let dbp = null;

// The open connection is kept, but dropped (and opened again on the next
// call) when Safari closes it: iOS 17.4+ can drop a site's IndexedDB
// connection without warning (WebKit bug 273827). Architecture review C2.
function open() {
  if (dbp) return dbp;
  const p = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('courses')) db.createObjectStore('courses', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('rounds')) {
        const s = db.createObjectStore('rounds', { keyPath: 'id' });
        s.createIndex('courseId', 'courseId');
      }
      if (!db.objectStoreNames.contains('shots')) {
        const s = db.createObjectStore('shots', { keyPath: 'id' });
        s.createIndex('roundId', 'roundId');
      }
      if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('captures')) {
        const s = db.createObjectStore('captures', { keyPath: 'id' });   // `${logId}-${seq}`
        s.createIndex('logId', 'logId');
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      const forget = () => { if (dbp === p) dbp = null; };
      // Let a newer version of the app (another tab) upgrade the database.
      db.onversionchange = () => { db.close(); forget(); };
      db.onclose = forget;   // closed by the browser, not by us
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => console.warn('Database upgrade waiting for another tab to close');
  });
  dbp = p;
  p.catch(() => { if (dbp === p) dbp = null; });
  return p;
}

// Errors that mean the connection has gone, so opening it again may help.
const lostConnection = (e) => e?.name === 'InvalidStateError' || e?.name === 'UnknownError'
  || /connection.*lost|database.*closed|closing/i.test(e?.message ?? '');

// Told when a save fails even after reopening the database (app.js shows a
// "Not saved" banner).
let saveFailed = (err) => console.error('Not saved', err);
export function onSaveFailed(fn) { saveFailed = fn; }

function runTx(store, mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    let result;
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error ?? new DOMException('Not saved', 'AbortError'));
    let out;
    // If fn throws part way, nothing it queued is kept.
    try { out = fn(t); } catch (err) { try { t.abort(); } catch { /* already finished */ } reject(err); return; }
    Promise.resolve(out).then((r) => { result = r; }, (err) => { try { t.abort(); } catch { /* finished */ } reject(err); });
  }));
}

// Saves are keyed by id, so trying a transaction again after reopening is safe
// (an aborted transaction keeps none of its changes).
async function tx(store, mode, fn) {
  try {
    return await runTx(store, mode, fn);
  } catch (err) {
    if (lostConnection(err)) {
      dbp = null;
      try { return await runTx(store, mode, fn); } catch (err2) { if (mode === 'readwrite') saveFailed(err2); throw err2; }
    }
    if (mode === 'readwrite' && err?.name !== 'AbortError') saveFailed(err);
    throw err;
  }
}

const req2p = (req) => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

// ---------- saving without overwriting newer changes (review C1) ----------
// Rounds, courses and shots remember how they looked when they were loaded.
// Saving one merges its changes onto whatever is in the database now
// (merge3), inside one transaction, and brings the in-memory copy up to date,
// so a background job (Get hole maps, Update courses, tracker sync) or another
// screen saving the same record in between isn't overwritten.
const MERGED = new Set(['rounds', 'courses', 'shots']);
const loadedAs = new WeakMap();
const clone = (v) => (typeof structuredClone === 'function' ? structuredClone(v) : JSON.parse(JSON.stringify(v)));
function remember(store, v) {
  if (MERGED.has(store) && v && typeof v === 'object') loadedAs.set(v, clone(v));
  return v;
}

function putMerged(store, value) {
  const base = loadedAs.get(value);
  value.updatedAt = new Date().toISOString();
  let saved = value;
  return tx(store, 'readwrite', (t) => new Promise((resolve, reject) => {
    const os = t.objectStore(store);
    if (!base) { saved = value; os.put(value); resolve(value.id); return; }
    const g = os.get(value.id);
    g.onerror = () => reject(g.error);
    g.onsuccess = () => {
      const latest = g.result;
      // Deleted since it was loaded (Delete round): don't bring it back.
      if (latest === undefined) { saved = null; resolve(value.id); return; }
      saved = same(latest, base) ? value : merge3(base, value, latest);
      os.put(saved);
      resolve(value.id);
    };
  })).then((id) => {
    if (saved && saved !== value) assignInPlace(value, saved);
    if (saved) remember(store, value);
    return id;
  });
}

export const uid = () =>
  (crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);

export const get = (store, id) => tx(store, 'readonly', (t) => req2p(t.objectStore(store).get(id))).then((v) => remember(store, v));
export const all = (store) => tx(store, 'readonly', (t) => req2p(t.objectStore(store).getAll())).then((list) => { list.forEach((v) => remember(store, v)); return list; });
export const put = (store, value) => (MERGED.has(store) && value?.id != null
  ? putMerged(store, value)
  : tx(store, 'readwrite', (t) => req2p(t.objectStore(store).put(value)))).then((v) => changed(store, v));
export const del = (store, id) => tx(store, 'readwrite', (t) => req2p(t.objectStore(store).delete(id))).then((v) => changed(store, v));

// Told after a record is saved or deleted (the home screen widget listens
// for rounds). A listener's error never affects the save.
const listeners = new Set();
export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function changed(store, v) {
  for (const fn of listeners) { try { fn(store); } catch { /* not the save's problem */ } }
  return v;
}
export const byIndex = (store, index, key) =>
  tx(store, 'readonly', (t) => req2p(t.objectStore(store).index(index).getAll(key))).then((list) => { list.forEach((v) => remember(store, v)); return list; });
export const keysByIndex = (store, index, key) =>
  tx(store, 'readonly', (t) => req2p(t.objectStore(store).index(index).getAllKeys(key)));

// Brings an in-memory record up to date with the database, in place (nested
// objects kept), e.g. after a background job changed it.
export async function reload(store, value) {
  const latest = await tx(store, 'readonly', (t) => req2p(t.objectStore(store).get(value[KEY_OF[store] ?? 'id'])));
  if (latest) { assignInPlace(value, latest); remember(store, value); }
  return value;
}

// Reads the latest copy, lets fn change it, and saves it, all in one
// transaction. fn may change the record in place or return a new one; a
// falsy return from fn with no record leaves things as they are. Returns the
// saved record (or undefined if there was none).
export function update(store, id, fn) {
  let saved;
  return tx(store, 'readwrite', (t) => new Promise((resolve, reject) => {
    const os = t.objectStore(store);
    const g = os.get(id);
    g.onerror = () => reject(g.error);
    g.onsuccess = () => {
      const latest = g.result;
      if (latest === undefined) { resolve(); return; }
      try { saved = fn(latest) ?? latest; } catch (err) { reject(err); return; }
      if (MERGED.has(store)) saved.updatedAt = new Date().toISOString();
      os.put(saved);
      resolve();
    };
  })).then(() => changed(store, saved ? remember(store, saved) : saved));
}

export const shotsForRound = (roundId) => byIndex('shots', 'roundId', roundId);
export const capturesForLog = (logId) => byIndex('captures', 'logId', logId);

// Deletes a whole capture log from the phone (Training data screen).
export async function deleteCaptureLog(logId) {
  const keys = await keysByIndex('captures', 'logId', logId);
  await tx('captures', 'readwrite', (t) => { for (const k of keys) t.objectStore('captures').delete(k); });
  return keys.length;
}

export async function deleteRound(roundId) {
  const shots = await shotsForRound(roundId);
  await tx(['rounds', 'shots'], 'readwrite', (t) => {
    t.objectStore('rounds').delete(roundId);
    for (const s of shots) t.objectStore('shots').delete(s.id);
  });
}

export async function getSetting(key, fallback) {
  const r = await get('settings', key);
  return r ? r.value : fallback;
}
export const setSetting = (key, value) => put('settings', { key, value });

// Full backup as one JSON object.
export async function exportAll() {
  const out = { app: 'golftracker', version: 1, exportedAt: new Date().toISOString() };
  for (const s of STORES) out[s] = await all(s);
  out.settings = out.settings.filter((r) => r.key !== 'gcaKey'); // API keys stay on the phone
  return out;
}

// Import never deletes anything, and never replaces a newer record with an
// older one (architecture review C3):
//   prepareImport(data) checks the whole file and works out what it would do
//   (merge.js planImport: added / updated / kept / unchanged / undated), and
//   applyImport(plan, { undated }) writes it in one transaction, so either all
//   of it is saved or none of it. undated: 'theirs' takes the file's copy where
//   neither copy is dated, 'mine' keeps the phone's.
// A round's putt trays on the phone are kept when the file's copy has none
// (mergeImportedRound).
export async function prepareImport(data) {
  const have = {};
  for (const s of STORES) have[s] = new Map((await all(s)).map((r) => [r[KEY_OF[s]], r]));
  return planImport(data, STORES, have);
}

export async function applyImport(plan, { undated = 'mine' } = {}) {
  const items = [...plan.added, ...plan.updated, ...(undated === 'theirs' ? plan.undated : [])];
  await tx(STORES, 'readwrite', (t) => {
    for (const { store, theirs, mine } of items) {
      t.objectStore(store).put(store === 'rounds' ? mergeImportedRound(mine, theirs) : theirs);
    }
  });
  return items;
}

// Imports everything that's new or newer, keeping the phone's copy where it
// can't tell. Returns the plan.
export async function importAll(data, opts) {
  const plan = await prepareImport(data);
  await applyImport(plan, opts);
  return plan;
}

// Ask Safari not to evict our data under storage pressure.
export async function requestPersistence() {
  try { return await navigator.storage?.persist?.(); } catch { return false; }
}

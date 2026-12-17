// Three-way merge for saved records, so one screen or background job can't
// wipe out a newer change another one saved (architecture review C1).
//
// base:   the record as this copy was loaded (or last saved)
// mine:   this copy, with its changes
// latest: what's in the database now
//
// Whatever this copy changed since it was loaded goes onto the latest record;
// everything else keeps the latest value. When both changed the same value,
// this copy wins (it's the save happening now). Arrays merge item by item when
// all three are the same length; otherwise a changed array replaces it whole.

export const isPlain = (v) => v != null && typeof v === 'object' && !Array.isArray(v);

export function same(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a == null || b == null || typeof a !== 'object') {
    return typeof a === 'number' && typeof b === 'number' && Number.isNaN(a) && Number.isNaN(b);
  }
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((v, i) => same(v, b[i]));
  const ka = Object.keys(a).filter((k) => a[k] !== undefined), kb = Object.keys(b).filter((k) => b[k] !== undefined);
  return ka.length === kb.length && ka.every((k) => same(a[k], b[k]));
}

export function merge3(base, mine, latest) {
  if (same(mine, base)) return latest;      // this copy didn't change it
  if (same(latest, base)) return mine;      // nobody else did
  if (isPlain(base) && isPlain(mine) && isPlain(latest)) {
    const out = {};
    for (const k of new Set([...Object.keys(latest), ...Object.keys(mine), ...Object.keys(base)])) {
      const v = merge3(base[k], mine[k], latest[k]);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  if (Array.isArray(base) && Array.isArray(mine) && Array.isArray(latest)
      && base.length === mine.length && mine.length === latest.length) {
    return mine.map((v, i) => merge3(base[i], v, latest[i]));
  }
  return mine;
}

// Makes `target` equal to `src` without replacing nested objects and arrays
// that exist in both, so a screen holding `round.holes[3]` still sees the
// merged values.
export function assignInPlace(target, src) {
  if (Array.isArray(target)) {
    target.length = src.length;
    for (let i = 0; i < src.length; i++) target[i] = fill(target[i], src[i]);
    return target;
  }
  for (const k of Object.keys(target)) if (!(k in src)) delete target[k];
  for (const k of Object.keys(src)) target[k] = fill(target[k], src[k]);
  return target;
}
function fill(t, s) {
  if ((isPlain(t) && isPlain(s)) || (Array.isArray(t) && Array.isArray(s))) return assignInPlace(t, s);
  return s;
}

// ---------- backup import (architecture review C3) ----------
// Works out what importing `data` would do, without writing anything.
// `have` maps each store to a Map of id -> record on the phone.
// Each record in the file is:
//   added      not on the phone
//   unchanged  the same as the phone's
//   updated    the file's copy is newer (by updatedAt), so it replaces the phone's
//   kept       the phone's copy is newer, so it stays
//   undated    they differ and neither copy says which is newer (backups and
//              records from before app 0.13.0); the caller asks the player
// Throws on a file that isn't a backup or has a broken record, before
// anything is written.
export const KEY_OF = { courses: 'id', rounds: 'id', shots: 'id', settings: 'key' };

export function checkBackup(data, stores) {
  if (!isPlain(data) || data.app !== 'golftracker') throw new Error('This file is not a Golf Tracker backup.');
  for (const s of stores) {
    if (data[s] == null) continue;
    if (!Array.isArray(data[s])) throw new Error(`This backup is damaged: "${s}" isn't a list. Nothing was imported.`);
    data[s].forEach((r, i) => {
      const k = r?.[KEY_OF[s]];
      if (!isPlain(r) || !((typeof k === 'string' && k) || Number.isFinite(k))) {
        throw new Error(`This backup is damaged (${s} record ${i + 1} has no id). Nothing was imported.`);
      }
    });
  }
}

const newer = (a, b) => {
  const ta = Date.parse(a ?? ''), tb = Date.parse(b ?? '');
  return Number.isFinite(ta) && Number.isFinite(tb) ? Math.sign(ta - tb) : null;
};

export function planImport(data, stores, have) {
  checkBackup(data, stores);
  const plan = { added: [], updated: [], kept: [], unchanged: [], undated: [] };
  for (const s of stores) {
    for (const r of data[s] ?? []) {
      const id = r[KEY_OF[s]];
      const e = have[s]?.get(id);
      const item = { store: s, id, theirs: r, mine: e };
      if (!e) plan.added.push(item);
      else if (same(e, r)) plan.unchanged.push(item);
      else if (s === 'settings') plan.updated.push(item);   // settings have no dates: the file's win, as before
      else {
        const n = newer(r.updatedAt, e.updatedAt);
        if (n != null) (n > 0 ? plan.updated : plan.kept).push(item);
        else if (r.updatedAt && !e.updatedAt) plan.updated.push(item);   // the phone's copy is from before dates were kept
        else if (e.updatedAt && !r.updatedAt) plan.kept.push(item);
        // A finished round is newer than an in-progress copy of it.
        else if (s === 'rounds' && (e.status === 'done') !== (r.status === 'done')) (r.status === 'done' ? plan.updated : plan.kept).push(item);
        else plan.undated.push(item);
      }
    }
  }
  return plan;
}

// "3 rounds, 40 shots" from a list of plan items.
export function countText(items) {
  const n = { rounds: 0, shots: 0, courses: 0, settings: 0 };
  for (const i of items) n[i.store]++;
  const words = { rounds: 'round', shots: 'shot', courses: 'course', settings: 'setting' };
  return Object.entries(n).filter(([, v]) => v).map(([k, v]) => `${v} ${words[k]}${v === 1 ? '' : 's'}`).join(', ');
}

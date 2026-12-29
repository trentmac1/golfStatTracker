// Rounds played with the shot tracker: keep the tracker in round mode, sync
// its capture log during the round, and turn the swings it saves into shots
// on the map. Chips and putts are entered by hand, unless the round has the
// beta turned on (round.shortGame, shortgame.js): then chips become tracker
// shots and putts fill in each hole's count, both correctable.
import * as db from './db.js';
import { tracker, OP } from './transport.js';
import { decodeRecord, sessions, notShots, quietSwing, shapeOf, clearSwing, maybeGolf, REJECT, CART, tiltDeg, inRide, SAME_SPOT_M, SAME_SPOT_MS } from './capturelog.js';
import { distance, toLocal } from './geo.js';
import { applyAutoLie } from './holemap.js';
import { playOrder, holeFor as roundHole, sortShots } from './stats.js';
import { pointInPolygon } from './greens.js';
import { STROKE, planShortGame, countChips, puttEstimate, strokeId, greenPlace, lateMarks } from './shortgame.js';
import { syncPuttLine, applyPinMark, applyFoundPin } from './puttline.js';
import { planPlay, trackerEvidence, settle, holeFixed } from './holeplay.js';
import { bendFinder, foundPins } from './pinfind.js';

export const ROUND_TRIGGER = 250, ROUND_GATE = 1000;   // as the Training data screen's Round mode
// Firmware 0.8.0 checks the erase against the next seq the phone saw (M5).
export function checkedErase(firmware) {
  const [a, b] = String(firmware ?? '').split('.').map(Number);
  return a > 0 || (a === 0 && b >= 8);
}

export const shotId = (logId, seq) => `trk-${(logId >>> 0).toString(16)}-${seq}`;

// ---------- capture log sync ----------
// Smallest seq of a log not yet on the phone: where the next sync starts.
// Takes rows ({ seq }) or bare seqs.
export function cursor(rows) {
  const have = new Set(rows.map((r) => (typeof r === 'number' ? r : r.seq)));
  let s = 0;
  while (have.has(s)) s++;
  return s;
}

// The seqs of a log on the phone, from the keys alone (`${logId}-${seq}`),
// so working out the sync point doesn't load every record (review M1).
export async function seqsOnPhone(logId) {
  return (await db.keysByIndex('captures', 'logId', logId)).map((k) => Number(String(k).split('-').pop()));
}

// A record that keeps arriving damaged (or not at all) would hold the sync
// point back for good: every sync would resend everything after it and the
// tracker could never be cleared (review C4). After it's been missed by two
// syncs that got records beyond it, a "damaged" placeholder stands in for it,
// so the rest of the log can be synced and cleared. Only that record is lost.
export const DAMAGED_AFTER = 2;
export function damagedPlaceholders(logId, seqs, receivedUpTo, misses) {
  const out = [];
  const have = new Set(seqs);
  for (let q = cursor(seqs); q < receivedUpTo; q++) {
    if (have.has(q)) continue;
    const key = `${logId}-${q}`;
    misses[key] = (misses[key] ?? 0) + 1;
    if (misses[key] >= DAMAGED_AFTER) {
      out.push({ id: key, logId, seq: q, damaged: true, syncedAt: new Date().toISOString() });
      delete misses[key];
    }
  }
  return out;
}

// Pulls whatever the tracker has that the phone doesn't. Returns
// { stored, bad, damaged }: records saved, records that arrived with a bad
// checksum, placeholders written for records given up on. Stored is 0 if
// there was nothing new (or no capture log).
export async function syncCaptures() {
  const none = { stored: 0, bad: 0, damaged: 0 };
  const c = tracker.capture;
  if (!c || !tracker.hasCapture || tracker.state !== 'connected' || tracker.sync) return none;
  const logId = c.logId;
  const seqs = await seqsOnPhone(logId);
  const from = cursor(seqs);
  if (c.nextSeq <= from) return none;
  let stored = 0, bad = 0, top = -1;
  await tracker.syncLog(from, async (bytes) => {
    const r = decodeRecord(bytes);
    if (!r.crcOk) { bad++; return; }
    await db.put('captures', { ...r, id: `${logId}-${r.seq}`, logId, bytes, syncedAt: new Date().toISOString() });
    seqs.push(r.seq);
    top = Math.max(top, r.seq);
    stored++;
  });
  let damaged = 0;
  if (top >= 0) {
    const misses = await db.getSetting('captureMisses', {});
    const holders = damagedPlaceholders(logId, seqs, top, misses);
    for (const h of holders) await db.put('captures', h);
    damaged = holders.length;
    await db.setSetting('captureMisses', misses);
  }
  await db.setSetting('captureLastSync', new Date().toISOString());
  await db.setSetting('trackerLogId', logId);   // kept by Delete exported data while it's on the tracker
  return { stored, bad, damaged };
}

// Capture rows that hold a record (not a damaged placeholder).
export const realRows = (rows) => rows.filter((r) => !r.damaged);

// The tracker logs a round's swings are in. Kept on the round (trackerLogs)
// so a sync loads only those logs instead of every capture ever stored
// (review M1). A round from before app 0.13.0 has none yet: they're found
// once from every log with a record in the round's time.
export async function roundLogs(round) {
  if (Array.isArray(round.trackerLogs)) return round.trackerLogs;
  const rows = realRows(await db.all('captures'));
  const { from, to } = roundWindow(round);
  const logs = [...new Set(rows.filter((r) => r.time && r.time * 1000 >= from && r.time * 1000 <= to).map((r) => r.logId))];
  return logs;
}

// Adds the tracker's current log to the round's list (saved), e.g. when it
// connects during the round or before its log is cleared.
export async function noteRoundLog(round, logId) {
  if (logId == null) return;
  const logs = await roundLogs(round);
  if (Array.isArray(round.trackerLogs) && logs.includes(logId)) return;
  const next = [...new Set([...logs, logId])];
  round.trackerLogs = next;
  await db.update('rounds', round.id, (r) => { r.trackerLogs = [...new Set([...(r.trackerLogs ?? []), ...next])]; });
}

// ---------- a clear tracker for every round ----------
// Once per round, when the tracker first connects to it: copy everything on
// the tracker to the phone, check every record arrived, then clear the
// tracker's storage so a long round (or a practice recording left on it)
// can't fill it mid-round. Nothing is cleared unless the phone has every
// record; the phone keeps its copy (the Training data screen exports it).
// Returns { cleared } once done for this round, or null if it can't be done
// yet (no tracker); throws if the copy didn't complete. The round session
// tries again after its next syncs (roundsession.js), not only on reconnect.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let clearing = null;
export function clearTrackerForRound(round, deps) {
  if (!round || round.trackerCleared) return Promise.resolve(null);
  clearing ??= copyAndClear(round, deps).then(async (res) => {
    if (!res) return null;
    round.trackerCleared = true;
    await (deps?.save ?? saveCleared)(round);
    return res;
  }).finally(() => { clearing = null; });
  return clearing;
}
const saveCleared = (r) => db.update('rounds', r.id, (x) => { x.trackerCleared = true; x.trackerLogs = [...new Set([...(x.trackerLogs ?? []), ...(r.trackerLogs ?? [])])]; });

// Mid-round safety net: storage this full during a round means the clear at
// the start didn't happen (or the round is very long). Copied and cleared
// then, so the tracker never runs out of room. Firmware 0.8.0+ only, where
// the erase is refused if a swing lands between the check and the erase.
export const CLEAR_AT = 0.7;
export function storageNearlyFull(capture, firmware) {
  if (!capture?.totalKb || !checkedErase(firmware)) return false;
  return capture.full || capture.usedKb / capture.totalKb >= CLEAR_AT;
}
export function clearTrackerNow(round, deps) {
  clearing ??= copyAndClear(round, deps).finally(() => { clearing = null; });
  return clearing;
}
// The same copy-and-clear with no round (before a practice recording, so it
// has the tracker's whole storage): nothing is cleared unless the phone has
// every record. Resolves { cleared } or null with no tracker.
export function clearTrackerAlone(deps) {
  clearing ??= copyAndClear({ id: null }, { note: async () => {}, ...deps }).finally(() => { clearing = null; });
  return clearing;
}

// The next capture status from the tracker (it sends one a second), so the
// erase is checked against where its log is now, not a second ago.
function freshCapture(ms = 2500) {
  const was = tracker.capture;
  return new Promise((resolve) => {
    const done = () => { off(); clearTimeout(timer); resolve(tracker.capture); };
    const off = tracker.on((t) => { if (t.capture !== was) done(); });
    const timer = setTimeout(done, ms);
  });
}

// Copies the tracker's log to the phone and clears it. A clear the tracker
// refuses (firmware 0.8.0+: it saved a record after the phone checked) is
// tried again after syncing that record, up to three times.
async function copyAndClear(round, {
  sync = syncCaptures,
  have = async (logId) => cursor(await seqsOnPhone(logId)),
  note = noteRoundLog,
  firmware = () => tracker.status?.firmware,
  fresh = freshCapture,
  waitMs = 5000,
} = {}) {
  if (!round) return null;
  if (tracker.state !== 'connected' || !tracker.hasCapture || !tracker.capture) return null;
  const logId = tracker.capture.logId;
  const used = tracker.capture.nextSeq > 1;   // seq 0 is the log-start record
  if (!used) return { cleared: false };
  let copied = false;
  for (let i = 0; i < 3; i++) {
    for (let t = 0; tracker.sync && t < 120000; t += 200) await sleep(200);   // a sync already running
    if (tracker.state !== 'connected') break;
    await sync();
    const c = await fresh();
    if (c?.logId !== logId) return { cleared: true };   // cleared some other way
    const checkedSeq = c.nextSeq;
    copied = (await have(logId)) >= checkedSeq;
    if (!copied) continue;
    // Its swings may belong to this round (the tracker connected late).
    await note(round, logId);
    // Firmware 0.8.0+ only erases if nothing new was saved since the phone
    // checked (review M5); older firmware takes the log id alone.
    await tracker.send(OP.eraseLog, checkedErase(firmware()) ? { logId, nextSeq: checkedSeq } : logId);
    for (let t = 0; tracker.capture?.logId === logId && t < waitMs; t += 100) await sleep(100);
    if (tracker.capture?.logId !== logId) return { cleared: true };
  }
  if (!copied) throw new Error("Couldn't copy everything off the tracker, so its storage wasn't cleared yet. It tries again after the next sync.");
  throw new Error("The tracker didn't confirm its storage was cleared. It tries again after the next sync.");
}

// Round mode on the tracker (trigger 250, impact needed) and a session open,
// after clearing its storage for a new round (clearTrackerForRound).
// A gate the player has already tuned is kept. Returns what the clear did.
export async function prepareTracker(round) {
  if (tracker.state !== 'connected' || !tracker.hasCapture) return null;
  let cleared = null, clearError = null;
  try { cleared = await clearTrackerForRound(round); } catch (err) { clearError = err; }
  const c = tracker.capture;
  if (!c) return null;
  if (!c.enabled) await tracker.send(OP.setCapture, true);
  if (c.soundGate != null && !c.soundGate) await tracker.send(OP.setSoundGate, ROUND_GATE);
  if (c.trigger !== ROUND_TRIGGER) await tracker.send(OP.setTrigger, ROUND_TRIGGER);
  if (!c.session) await tracker.send(OP.startRound);
  // Firmware 0.4.0+: the app owns the round, so the button can't end it.
  if (c.locked === false) await tracker.send(OP.lockRound, true);
  if (clearError) throw clearError;
  return cleared;
}

export async function endTrackerRound() {
  if (tracker.state === 'connected' && tracker.capture?.session) await tracker.send(OP.endRound).catch(() => {});
}

// ---------- greens ----------
// Metres from p to a polygon of {lat, lon} points (0 inside it).
function metresFromPolygon(p, pts) {
  if (pointInPolygon(p, pts)) return 0;
  let best = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const a = toLocal(p, pts[i]), b = toLocal(p, pts[(i + 1) % pts.length]);
    const ex = b.x - a.x, ey = b.y - a.y, L2 = ex * ex + ey * ey;
    const t = L2 ? Math.max(0, Math.min(1, -(a.x * ex + a.y * ey) / L2)) : 0;
    best = Math.min(best, Math.hypot(a.x + t * ex, a.y + t * ey));
  }
  return best;
}

// Which hole each shot is on, from the whole round: holeplay.js (app
// 0.32.0). Until then a swing went on the hole on screen, or on the next
// hole from a swing by its tee box, which put chips from beside the next tee
// (and the putts after them) on the wrong hole.

// On a green (inside any hole's mapped green outline): putting, picking the
// ball up, walking off. Not a full shot. On 31 Oct, 5 saved swings and 227
// rejects were on greens and none of the 27 shots; the closest chip was 5.7 m
// off the edge. Holes with no outline never count.
export function onGreen(course, p) {
  if (!p || !course?.holes) return false;
  return course.holes.some((h) => h?.shape?.polygon?.length > 2
    && pointInPolygon(p, h.shape.polygon.map(([lat, lon]) => ({ lat, lon }))));
}

// Metres from p to the nearest mapped green outline (0 on one), or null if
// the course has none mapped.
export function metresFromGreen(course, p) {
  let best = null;
  for (const h of course?.holes ?? []) {
    const poly = h?.shape?.polygon;
    if (!(poly?.length > 2)) continue;
    const d = metresFromPolygon(p, poly.map(([lat, lon]) => ({ lat, lon })));
    if (best == null || d < best) best = d;
  }
  return best;
}

// ---------- turning swings into shots ----------
// Swings and short-game presses saved during the round, from capture rows
// (any logs). Swings the app marks as not shots (in a cart, thud, knock,
// same spot) come back separately as `hidden`, and the tracker's reject
// records (firmware 0.4.0) as `rejects`: both can be shown as possible
// shots. The button's own jolt is left out altogether, and so are rejects
// and chip or putt candidates around a cart ride, and candidates made
// sitting down (capturelog.js, 0.34.0). `bends` gives the times the player
// bent down after one of the strokes (pinfind.js, 0.36.0).
export function roundWindow(round, now = Date.now()) {
  return {
    from: Date.parse(round.date) - 2 * 60000,
    to: round.finishedAt ? Date.parse(round.finishedAt) + 60000 : now + 60000,
  };
}
export function roundTrackerData(round, rows, now = Date.now()) {
  const { from, to } = roundWindow(round, now);
  const byLog = new Map();
  for (const r of rows) {
    if (r.damaged) continue;
    if (!byLog.has(r.logId)) byLog.set(r.logId, []);
    byLog.get(r.logId).push(r);
  }
  const swings = [], presses = [], hidden = [], rejects = [], strokes = [], tracks = [], played = [];
  const inRound = (r) => r.time && r.time * 1000 >= from && r.time * 1000 <= to;
  for (const [logId, list] of byLog) {
    if (!list.some(inRound)) continue;
    for (const s of sessions(list)) {
      played.push(s);
      const quiet = (s.rejects ?? []).filter((j) => inRound(j) && quietSwing(j));
      const mine = [...s.swings.filter((w) => inRound(w) && !s.pressSeqs.has(w.seq)), ...quiet];
      const not = notShots(mine, s.labelledSeqs, { up: s.up, rides: s.rides });
      // For the ? pins: clear, a clear golf swing; maybe, some of a golf turn
      // (only once the session has its up).
      const golf = (w) => { const sh = shapeOf(w); return sh ? { clear: clearSwing(sh), ...(s.up && { maybe: maybeGolf(sh) }) } : {}; };
      for (const w of mine) {
        if (!not.has(w.seq)) swings.push({ ...w, logId });
        else hidden.push({ ...w, logId, why: not.get(w.seq), ...golf(w) });
      }
      const riding = (r) => inRide(r.deviceMs, s.rides);
      const seated = (c) => (tiltDeg(c.gravity, s.up) ?? 0) >= CART.seated;
      for (const l of s.labels) if (inRound(l) && l.swingSeq == null && !l.inRide) presses.push({ ...l, logId });
      for (const j of s.rejects ?? []) if (inRound(j) && !riding(j) && !quiet.includes(j)) rejects.push({ ...j, logId, ...golf(j) });
      for (const c of s.strokes ?? []) if (inRound(c) && !riding(c) && !seated(c)) strokes.push({ ...c, logId });
      for (const k of s.tracks ?? []) if (inRound(k) && k.pos) tracks.push({ time: k.time, pos: k.pos, hdop: k.hdop });
    }
  }
  const byTime = (a, b) => a.time - b.time || a.seq - b.seq;
  return { swings: swings.sort(byTime), presses: presses.sort(byTime), hidden: hidden.sort(byTime), rejects: rejects.sort(byTime), strokes: strokes.sort(byTime),
    tracks: tracks.sort((a, b) => a.time - b.time), bends: bendFinder(played) };
}

// A reject worth showing as a possible shot: a real-sized swing that failed
// only one of the tracker's rules, and not by much. Walking and handling
// fail more than one, or by a lot, and stay out of the way. Tuned on the
// 31 Oct round (27 shots; the old rules showed 69 empty ? pins):
// - no strike heard: the 2 chips found this way had low band 1649 and 2439
//   and build-up 167 and 182; walking rarely has both.
// - moving just before: the 2 shots (still 116 and 119) had strikes of 3243
//   and 4835; walking past something noisy is much quieter.
export const NEAR_MISS = { peak: 300, impact: 300, low: 1400, build: 140, buildFast: 80, still: 120, movingImpact: 2500 };
export function nearMiss(j) {
  const N = NEAR_MISS;
  if (!j.pos || j.peakGyro < N.peak) return null;
  if (j.reasons === REJECT.noImpact && j.impactLevel >= N.impact && (j.lowImpact ?? 0) >= N.low && j.buildup >= N.build) return 'no strike heard';
  if (j.reasons === REJECT.noBuildup && j.buildup >= N.buildFast) return 'too sudden for a swing';
  if (j.reasons === REJECT.moving && j.still <= N.still && j.impactLevel >= N.movingImpact) return 'you were moving just before';
  return null;
}
// Why a hidden swing wasn't counted, on its ? pin. Swings from a cart get no
// pin (planTrackerShots), so they have no line here.
export const HIDDEN_WHY = { thud: 'it sounded like a thud', jolt: 'the tracker jumped like a knock', 'no turn': 'your hips hardly turned', 'same spot': 'another swing from near here was saved' };

const SETTLED_WHY = 'the round was already finished';

// Possible shots are one per spot and stay clear of shots: none within
// POSSIBLE_M and POSSIBLE_MS of a shot or of a louder possible shot. Was 15 m
// and 90 s from shots, 10 m and 60 s between them; 3 minutes (7 Nov 2026)
// drops the practice swings and rehearsals made while partners play: about
// 1 in 5 of the empty ? pins on 31 Oct-6 Nov, with no shot lost.
export const POSSIBLE_M = 15, POSSIBLE_MS = 180000, APART_M = 10;
// Nor any this close to a green, this soon after its putts.
export const OVER_M = 15, OVER_MS = 600000;

// A hidden swing (a thud or knock that didn't turn like a downswing) more
// than HIDDEN_GREEN_M from every green isn't a ?: too far out for a chip,
// and a full shot from there turns. 8 Nov 2026, five rounds: 0 of 47 real ?
// shots, about 1 in 10 empty pins.
export const HIDDEN_GREEN_M = 40;

// A shot is the player's once they've changed it: then sync leaves it alone.
const touched = (s) => s.edited || s.accepted || s.club || s.lieByHand || s.target || s.penalty || s.mishit;

// The tee shot is each hole's first shot: after shots come or go or change
// hole, the first on each of `holes` gets the tee as its lie and the others
// the map's (a lie the player chose stays). Changes shots in place and
// returns the ones that changed.
export function teeLies(course, shots, holes) {
  const changed = new Set();
  for (const h of new Set(holes)) {
    const ch = roundHole(course, h);
    const list = sortShots(shots.filter((s) => s.hole === h));
    list.forEach((s, i) => {
      // A tee the app gave a shot that's no longer the first goes; the map says.
      if (i > 0 && s.lie === 'tee' && !s.lieByHand) { s.lie = null; delete s.lieAuto; changed.add(s); }
      if (applyAutoLie(s, ch, i === 0)) changed.add(s);
    });
  }
  return [...changed];
}

// What to change so the round's tracker shots match the synced swings: add
// new ones, drop untouched ones the checks no longer count (a better swing
// from the same spot arrived later), and never bring back one the player
// deleted, nor another swing from its spot. Nothing on a green counts
// (onGreen). A swing within 10 m and 3 minutes of a shot marked by hand is
// already that shot, and so is a new one from where a shot was marked later
// (lateMarks). Then every shot whose hole isn't the player's goes on
// the hole the whole round says (holeplay.js), on two holes while that's
// unclear (maybeHole). Also lists possible shots: swings the checks hid
// (not in a cart) and near-miss rejects, not deleted, not next to a shot
// already there, one per spot (the loudest).
// Returns { add: [shot], remove: [id], update: [shot] (changed in place:
// hole, maybeHole, lie), moved: n, moves: [{ id, from, to, time }], presses: {hole: n},
// possible: [{ id, hole, lat, lon, time, why, ... }], pins, found, play, evidence }.
//
// With round.shortGame (beta), stroke candidates become chips (tracker shots
// with shortGame: 'chip', ids from strokeId) and putts per hole:
// { chips: {hole: n}, putts: {hole: n} } in `shortGame`.
//
// tracks: the tracker's positions (roundTrackerData); phone: the phone's
// fixes while the hole screen was open; present: logs on the phone (a
// tracker shot from a log that isn't, such as deleted training data, stays).
// settled: a finished round, already put right by the player: shots only
// change hole, and none come or go, however the rules for finding them have
// changed since it was played. A round reopened after it was finished is
// settled up to then (round.settledTo, ms). A shot they'd add there is a ?
// pin instead.
export function planTrackerShots({ round, course, shots, swings, presses, hidden = [], rejects = [], strokes = [], tracks = [], bends = () => [], phone = [], present = null, settled = false }) {
  const dismissed = new Set(round.trackerDismissed ?? []);
  const isChip = (s) => s.shortGame === 'chip';
  const have = new Set(shots.map((s) => s.id));
  const settledAt = (ms) => settled || ms <= (round.settledTo ?? -Infinity);
  // The player has already answered for a spot (SAME_SPOT_M and _MS): they
  // deleted the swing the app chose there (it's now hidden as the same spot
  // as another), or kept and changed a tracker shot there. A different swing
  // from that spot isn't added: the rules for choosing one change (0.34.0),
  // and it would bring back a shot they deleted, or be the same shot twice.
  const spotTaken = (w, id) => {
    const t = w.time * 1000;
    const near = (p, ms) => p != null && p.lat != null && Math.abs(ms - t) <= SAME_SPOT_MS && distance(p, w.pos) <= SAME_SPOT_M;
    return hidden.some((h) => h.why === 'same spot' && dismissed.has(shotId(h.logId, h.seq)) && near(h.pos, h.time * 1000))
      || shots.some((s) => s.source === 'tracker' && !isChip(s) && s.id !== id && touched(s) && near(s, s.time));
  };
  // Shots marked by hand: a swing there up to 3 minutes after the mark (Mark
  // ball, then the shot) or a minute before it is that shot. So is one from
  // longer before, if it isn't on the map yet (lateMarks).
  const usable = new Map(swings.map((w) => [shotId(w.logId, w.seq), w]).filter(([id, w]) => !dismissed.has(id) && w.pos && !onGreen(course, w.pos)));
  const byHand = shots.filter((s) => s.source !== 'tracker' && s.lat != null && s.time != null);
  const isMark = (s, w) => { const ms = w.time * 1000 - s.time; return ms >= -60000 && ms < 180000 && distance(s, w.pos) < 10; };
  const spoken = new Set(byHand.filter((s) => [...usable.values()].some((w) => isMark(s, w))).map((s) => s.id));
  const isNew = [...usable].filter(([id, w]) => !have.has(id) && !settledAt(w.time * 1000) && !byHand.some((s) => isMark(s, w)))
    .map(([id, w]) => ({ id, lat: w.pos.lat, lon: w.pos.lon, time: w.time * 1000 }));
  const late = lateMarks(byHand.filter((s) => !spoken.has(s.id)), isNew);
  for (const id of late.values()) spoken.add(id);   // not a chip's too
  const want = new Map(), after = [];   // after: found once the round was settled
  for (const [id, w] of usable) {
    if (late.has(id) || byHand.some((s) => isMark(s, w)) || (!have.has(id) && spotTaken(w, id))) continue;
    if (!have.has(id) && settledAt(w.time * 1000)) after.push({ w, why: SETTLED_WHY, kind: 'hidden' });
    else want.set(id, w);
  }
  const gone = (s) => present && s.tracker?.logId != null && !present.has(s.tracker.logId);
  const remove = shots.filter((s) => s.source === 'tracker' && !isChip(s) && !want.has(s.id) && !touched(s) && !gone(s) && !settledAt(s.time)).map((s) => s.id);
  const kept = shots.filter((s) => !remove.includes(s.id));
  let seq = shots.reduce((a, s) => Math.max(a, s.seq ?? 0), 0);
  const add = [];
  for (const [id, w] of want) {
    if (have.has(id)) continue;
    add.push({
      id, roundId: round.id, hole: null, seq: ++seq, lat: w.pos.lat, lon: w.pos.lon,
      accuracy: w.hdop != null ? Math.max(2.5, w.hdop * 2.5) : 5, time: w.time * 1000,
      club: null, source: 'tracker', confidence: null, penalty: false, lie: null, mishit: false, target: null,
      tracker: { logId: w.logId, seq: w.seq, peakGyro: w.peakGyro ?? null, impact: w.impactLevel ?? null },
    });
  }

  // Which hole: the whole round's evidence (beta chips are left to their
  // strokes unless the player fixed their hole).
  const evidence = trackerEvidence(course, { strokes, presses, track: tracks });
  const full = [...kept.filter((s) => !isChip(s) || holeFixed(s)), ...add];
  const play = planPlay({ course, round, shots: full, evidence, phone });
  const affected = [];
  const moved = new Set(), update = new Set(), moves = [];
  for (const s of add) {
    const r = play.shot(s.id);
    const to = r ? settle(s, r) : { hole: play.holeAt(s.time), maybeHole: null };
    s.hole = to.hole;
    if (to.maybeHole != null) s.maybeHole = to.maybeHole;
    affected.push(s.hole);
  }
  for (const s of kept) {
    if (isChip(s) || holeFixed(s)) continue;
    const r = play.shot(s.id);
    if (!r) continue;
    const to = settle(s, r);
    if (to.hole === s.hole && (to.maybeHole ?? null) === (s.maybeHole ?? null)) continue;
    if (to.hole !== s.hole) { affected.push(s.hole, to.hole); moved.add(s.id); moves.push({ id: s.id, from: s.hole, to: to.hole, time: s.time }); s.hole = to.hole; }
    if (to.maybeHole != null) s.maybeHole = to.maybeHole; else delete s.maybeHole;
    update.add(s);
  }

  // Double presses: holed out, the pin.
  const pins = pinMarks(course, round, presses, play.holeAt);

  // Chips and putts (beta), and the pin where the player bent for the ball
  // after them. A find is only a likely spot, so nothing else goes by it: it
  // doesn't say a hole is over, as a double press does.
  let shortGame = null, unsure = [], found = {};
  if (round.shortGame) {
    const fullNow = [...kept, ...add].filter((s) => !isChip(s));
    const sg = planShortGame({ round, course, strokes, shots: fullNow, holeAt: (p, t) => play.holeAt(t), pins, onMap: have, spoken });
    unsure = sg.unsure;
    found = foundPins(course, sg, bends);
    const wantChip = new Map(sg.chips.map((c) => [c.id, c]));
    for (const s of shots) if (isChip(s) && !wantChip.has(s.id) && !touched(s) && !settledAt(s.time)) remove.push(s.id);
    // A chip the player has changed that the rules now take for a practice
    // swing: one from the same spot just before or after it is that chip.
    const same = shots.filter((s) => isChip(s) && !wantChip.has(s.id) && touched(s));
    const answered = (c) => same.some((s) => Math.abs(s.time - c.time) <= STROKE.chipSpotMs && distance(s, c) <= SAME_SPOT_M);
    for (const c of sg.chips) {
      const old = kept.find((s) => s.id === c.id);
      if (old) {
        // A chip found before, now on another hole (play's hole at its time changed).
        if (old.hole !== c.hole && !holeFixed(old) && !touched(old)) {
          affected.push(old.hole, c.hole); moved.add(old.id); moves.push({ id: old.id, from: old.hole, to: c.hole, time: old.time });
          old.hole = c.hole; delete old.maybeHole; update.add(old);
        }
        continue;
      }
      if (have.has(c.id) || answered(c)) continue;
      if (settledAt(c.time)) { after.push({ w: { ...c.c, peakGyro: Math.round(c.c.peak) }, why: SETTLED_WHY, kind: 'chip' }); continue; }
      add.push({
        id: c.id, roundId: round.id, hole: c.hole, seq: ++seq, lat: c.lat, lon: c.lon,
        accuracy: c.hdop != null ? Math.max(2.5, c.hdop * 2.5) : 5, time: c.time,
        club: null, source: 'tracker', shortGame: 'chip', confidence: null, penalty: false, lie: null, mishit: false, target: null,
        tracker: { logId: c.c.logId, seq: c.c.seq, peak: c.c.peak, turn: c.c.area, sound: c.c.high },
      });
      affected.push(c.hole);
    }
    const chipCount = {}, puttCount = {};
    const now = [...shots, ...add].filter((s) => !remove.includes(s.id));
    for (const h of new Set(now.map((s) => s.hole))) { const n = countChips(course, h, now); if (n) chipCount[h] = n; }
    for (const [h, list] of Object.entries(sg.putts)) puttCount[h] = list.length;
    const withShots = [...new Set(now.filter((s) => s.lat != null).map((s) => s.hole))];
    shortGame = { chips: chipCount, putts: puttCount, puttSpots: sg.putts, played: withShots };
  }
  for (let i = kept.length - 1; i >= 0; i--) if (remove.includes(kept[i].id)) kept.splice(i, 1);
  // Holes that lost a shot to `remove` need their tee shot checked too.
  for (const id of remove) { const s = shots.find((x) => x.id === id); if (s) affected.push(s.hole); }
  const final = [...kept, ...add];
  const addIds = new Set(add.map((s) => s.id));
  for (const s of teeLies(course, final, affected.filter((h) => h != null))) if (!addIds.has(s.id)) update.add(s);

  // Possible shots.
  const near = (a, b, m, ms) => distance(a, b) <= m && Math.abs(a.time - b.time) <= ms;
  // A clear golf swing dropped for another nearby, but from this far off it,
  // may be a shot of its own (a mishit and the next one: 28 Dec, hole 6).
  const apart = new Set(hidden.filter((w) => w.why === 'same spot' && w.clear).map((w) => shotId(w.logId, w.seq)));
  // By a green that's been putted or holed out: picking the ball up, putting
  // the clubs away, a practice swing on the way.
  const putted = evidence.events.filter((e) => e.kind === 'putt' || e.kind === 'pin');
  const greenOf = new Map(putted.map((e) => [e.base, roundHole(course, e.base)]));
  const over = (w) => putted.some((e) => {
    const t = w.time * 1000 - (e.end ?? e.t), g = t > 0 && t <= OVER_MS ? greenPlace(greenOf.get(e.base), w.pos) : null;
    return g && (g.inside || g.edge <= OVER_M);
  });
  const cands = [
    ...hidden.filter((w) => w.why !== 'cart').map((w) => ({ w, why: HIDDEN_WHY[w.why] ?? w.why, kind: 'hidden' })),
    ...rejects.map((j) => ({ w: j, why: nearMiss(j), kind: 'reject' })).filter((c) => c.why),
  ].filter(({ w, kind }) => (w.maybe ?? (kind !== 'hidden' || !w.pos || !(metresFromGreen(course, w.pos) > HIDDEN_GREEN_M))) && w.pos && !over(w))
    .concat(unsure.map(({ c }) => ({ w: { ...c, peakGyro: Math.round(c.peak) }, why: 'it moved more like a practice chip', kind: 'chip' })), after)
    .map(({ w, why, kind }) => ({ id: (kind === 'chip' ? strokeId : shotId)(w.logId, w.seq), lat: w.pos.lat, lon: w.pos.lon, time: w.time * 1000, why, kind,
      peakGyro: w.peakGyro ?? null, impact: w.impactLevel ?? null, logId: w.logId, seq: w.seq, hdop: w.hdop }))
    .filter((c) => !onGreen(course, c) && !dismissed.has(c.id) && !have.has(c.id))
    .filter((c) => !final.some((s) => s.lat != null && near(c, s, apart.has(c.id) ? APART_M : POSSIBLE_M, POSSIBLE_MS)))
    .sort((a, b) => (b.impact ?? 0) - (a.impact ?? 0));
  const possible = [];
  for (const c of cands) if (!possible.some((p) => near(c, p, POSSIBLE_M, POSSIBLE_MS))) possible.push(c);
  for (const p of possible) p.hole = play.holeAt(p.time);
  possible.sort((a, b) => a.time - b.time);

  // Single presses: chips and putts ("Enter them" rounds show the count).
  const pressHoles = {};
  for (const p of presses) {
    if (p.double) continue;
    const h = play.holeAt(p.time * 1000);
    pressHoles[h] = (pressHoles[h] ?? 0) + 1;
  }
  return { add, remove, update: [...update], moved: moved.size, moves, presses: pressHoles, possible, shortGame,
    pins, found, play, evidence };
}

// A double press of the button when taking the ball out of the hole marks the
// pin (app 0.12.2; the tracker has written double presses since firmware
// 0.4.0). It's the pin of the hole in play then (holeAt(ms), from the round's
// play; the first hole without it), or the hole before, whichever green it
// was pressed on or within PIN_NEAR_M of (GPS is 2-3 m; a circle round a
// green point is only a guess). The last one on a hole counts.
// Returns { hole: { lat, lon, time, id } }.
export const PIN_NEAR_M = 8;
export const pinId = (logId, seq) => `pin-${(logId >>> 0).toString(16)}-${seq}`;
export function pinMarks(course, round, presses, holeAt = null) {
  const order = playOrder(course, round);
  const out = {};
  for (const p of presses) {
    if (!p.double || !p.pos) continue;
    const t = p.time * 1000;
    const h = holeAt ? holeAt(t) : order[0];
    const i = order.indexOf(h);
    const hole = [h, order[i - 1]].filter((x) => x != null).find((x) => {
      const g = greenPlace(roundHole(course, x), p.pos);
      return g && (g.inside || g.edge <= PIN_NEAR_M);
    });
    if (hole == null) continue;
    if (!out[hole] || out[hole].time <= t) out[hole] = { lat: p.pos.lat, lon: p.pos.lon, time: t, id: pinId(p.logId, p.seq) };
  }
  return out;
}

// Pin marks onto the round's holes. Returns true if anything changed.
export function applyPins(round, pins) {
  let changed = false;
  for (const [h, mark] of Object.entries(pins ?? {})) {
    const hs = (round.holes[h] ??= { putts: null, chips: 0, bunker: 0, penalties: 0, fairway: null, score: null, greenPos: null });
    if (applyPinMark(hs, mark)) changed = true;
  }
  return changed;
}

// The pins found where the player bent for the ball (foundPins), onto the
// round's holes: { hole: { lat, lon, time, logId } }. All of them each time,
// so one no longer found goes, unless its log isn't on the phone any more
// (present: the logs that are). A tray edited in a round already finished
// (settled, or up to round.settledTo) keeps its pin. Returns how many holes
// changed.
export function applyFound(round, found, { present = null, settled = false } = {}) {
  let changed = 0;
  for (const h of new Set([...Object.keys(found ?? {}), ...Object.keys(round.holes)])) {
    const pin = found?.[h] ?? null, was = round.holes[h]?.pinFound;
    if (!pin && (!was || (present && was.logId != null && !present.has(was.logId)))) continue;
    const hs = (round.holes[h] ??= { putts: null, chips: 0, bunker: 0, penalties: 0, fairway: null, score: null, greenPos: null });
    if (applyFoundPin(hs, pin, { tray: !settled && !(pin?.time <= round.settledTo) })) changed++;
  }
  return changed;
}

// The beta's counts into the round's hole stats. A count the player set
// (no puttsAuto / chipsAuto flag) is theirs and stays. Holes are only filled
// once play has reached them; once a hole is finished (`finished`), its putts
// are puttEstimate() of the putts felt, as the holing tap-in is often missed.
// The putts' positions go into the hole's putt tray (puttLine) until the
// player edits it. Returns true if anything changed.
export function applyShortGame(round, shortGame, holes, finished = []) {
  if (!shortGame) return false;
  let changed = false;
  const done = new Set(finished.map(Number)), played = new Set((shortGame.played ?? []).map(Number));
  for (const h of holes) {
    const hs = (round.holes[h] ??= { putts: null, chips: 0, bunker: 0, penalties: 0, fairway: null, score: null, greenPos: null });
    const seen = shortGame.putts[h] ?? 0, chips = shortGame.chips[h] ?? 0;
    const putts = done.has(Number(h)) && played.has(Number(h)) ? puttEstimate(seen) : seen;
    if (hs.putts == null || hs.puttsAuto) {
      const v = putts > 0 ? putts : null;
      if (hs.putts !== v || !!hs.puttsAuto !== (v != null)) {
        hs.putts = v;
        if (v != null) hs.puttsAuto = true; else delete hs.puttsAuto;
        changed = true;
      }
    }
    // Where the putts were (the putt tray), while the player hasn't edited it.
    const spots = (shortGame.puttSpots?.[h] ?? []).map((p) => ({ lat: p.lat, lon: p.lon, ...(p.c ? { id: strokeId(p.c.logId, p.c.seq) } : {}) }));
    if (syncPuttLine(hs, spots)) changed = true;
    if (!hs.chips || hs.chipsAuto) {
      if ((hs.chips ?? 0) !== chips || !!hs.chipsAuto !== chips > 0) {
        hs.chips = chips;
        if (chips > 0) hs.chipsAuto = true; else delete hs.chipsAuto;
        changed = true;
      }
    }
  }
  return changed;
}

// Syncs a round's shots with the tracker's records on the phone (see
// planTrackerShots) and saves the changes. phone: the phone's fixes while
// the hole screen was open (roundsession.js keeps them). Returns what
// changed, and the evidence and current hole for the hole screen's own runs
// of the rules. settled (Check shots on a finished round): shots only change
// hole, and putts and chips are counted again only on holes that gained or
// lost one. So it is for a reopened round up to when it was finished.
export async function reconcileTrackerShots(round, course, { phone = [], settled = false } = {}) {
  const logs = await roundLogs(round);
  if (!Array.isArray(round.trackerLogs)) {
    round.trackerLogs = logs;
    await db.update('rounds', round.id, (r) => { r.trackerLogs = [...new Set([...(r.trackerLogs ?? []), ...logs])]; });
  }
  const rows = [];
  for (const logId of logs) rows.push(...await db.capturesForLog(logId));
  const data = roundTrackerData(round, rows);
  const shots = await db.shotsForRound(round.id);
  // A tracker shot whose log isn't on the phone (training data deleted) stays.
  const present = new Set(rows.filter((r) => !r.damaged).map((r) => r.logId));
  const plan = planTrackerShots({ round, course, shots, ...data, phone, present, settled });
  for (const id of plan.remove) await db.del('shots', id);
  for (const s of plan.add) await db.put('shots', s);
  for (const s of plan.update) await db.put('shots', s);
  let holesChanged = false;
  // Holes play has reached: the one being played (by the rules, or on
  // screen if that's further on) and every one before it in the round.
  const order = playOrder(course, round);
  const screen = (round.holeLog ?? []).at(-1)?.hole ?? order[0];
  const reached = order.slice(0, Math.max(order.indexOf(screen), order.indexOf(plan.play.current.hole), 0) + 1);
  if (plan.shortGame) {
    const finished = round.finishedAt ? reached : reached.slice(0, -1);
    const since = settled ? Infinity : round.settledTo;
    const other = new Set([...plan.moves.flatMap((m) => [m.from, m.to]), ...plan.add.map((s) => s.hole),
      ...plan.remove.map((id) => shots.find((s) => s.id === id)?.hole)]);
    const recount = since == null ? reached : reached.filter((h) => other.has(h) || plan.shortGame.puttSpots[h]?.some((p) => p.time > since));
    holesChanged = applyShortGame(round, plan.shortGame, recount, finished);
  }
  if (applyPins(round, plan.pins)) holesChanged = true;
  if (plan.shortGame && applyFound(round, plan.found, { present, settled })) holesChanged = true;
  if (holesChanged) await db.put('rounds', round);
  const all = [...shots.filter((s) => !plan.remove.includes(s.id)), ...plan.add];
  return { added: plan.add.length, removed: plan.remove.length, moved: plan.moved, moves: plan.moves, changed: plan.update.length, presses: plan.presses, possible: plan.possible,
    shortGame: plan.shortGame, holesChanged, evidence: plan.evidence, current: plan.play.current.hole,
    either: all.filter((s) => s.maybeHole != null).length };
}

// A possible shot the player confirms: a tracker shot that sync keeps.
// Accepted and dismissed ids are kept on the round as labels for tuning.
export async function acceptPossible(round, course, p, shots) {
  const shot = {
    id: p.id, roundId: round.id, hole: p.hole, seq: shots.reduce((a, s) => Math.max(a, s.seq ?? 0), 0) + 1,
    lat: p.lat, lon: p.lon, accuracy: p.hdop != null ? Math.max(2.5, p.hdop * 2.5) : 5, time: p.time,
    club: null, source: 'tracker', confidence: null, penalty: false, lie: null, mishit: false, target: null,
    accepted: true, tracker: { logId: p.logId, seq: p.seq, peakGyro: p.peakGyro, impact: p.impact, was: p.why },
  };
  // The tee shot, if it's the hole's first (and the one that was isn't).
  const others = teeLies(course, [...shots, shot], [p.hole]).filter((s) => s !== shot);
  await db.put('shots', shot);
  for (const s of others) await db.put('shots', s);
  round.trackerAccepted = [...new Set([...(round.trackerAccepted ?? []), p.id])];
  await db.put('rounds', round);
  return shot;
}

export async function dismissPossible(round, p) {
  round.trackerDismissed = [...new Set([...(round.trackerDismissed ?? []), p.id])];
  await db.put('rounds', round);
}

// Called when a tracker shot is deleted, so the next sync doesn't add it back.
export async function dismissTrackerShot(round, shot) {
  if (shot.source !== 'tracker') return;
  round.trackerDismissed = [...new Set([...(round.trackerDismissed ?? []), shot.id])];
  await db.put('rounds', round);
}

// Remembers which hole was on screen when, and who chose it (by: 'hand',
// 'auto' when the screen moved on by itself, 'start'), for the hole rules.
export function logHole(round, hole, by = 'hand') {
  const log = (round.holeLog ??= []);
  if (log.at(-1)?.hole !== hole) log.push({ hole, at: Date.now(), by });
}

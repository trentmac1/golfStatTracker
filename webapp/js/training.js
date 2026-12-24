// Training sessions run by hand on the Training data screen (0.26.0). Rounds
// set the tracker up by themselves (trackerround.js prepareTracker): capture
// on, round mode, the tracker's storage copied and cleared, synced every
// minute. What's left to run by hand is practice:
//
//   practice  the practice green: the tracker records all its motion and
//             sound (firmware 0.6.0+), one press after a putt, two after a
//             chip. Starting copies the tracker's storage to the phone and
//             clears it first, so there's room for about 45 minutes; stopping
//             syncs it to the phone.
//   range     a range session: every full swing saved (no impact needed).
//             Stopping puts the impact check back as it was for rounds.
//
// These replace the old steps (sync, export and clear first; pick Range or
// Round; set the trigger and impact by hand; hold the button for 2 s). Only
// transport.js talks to the tracker; this uses its shared `tracker`.
import * as db from './db.js';
import { tracker, OP, canRecord, RECORDING_KB_PER_MIN } from './transport.js';
import { syncCaptures, clearTrackerAlone, ROUND_TRIGGER, ROUND_GATE } from './trackerround.js';

const KEY = 'trainingSession';   // { kind, gate, startedAt } while one runs

// What the tracker is doing now:
//   'round'    a round the app started (locked), or one started on the button
//   'practice' a practice recording
//   'range'    a range session started here (or a round with no impact check)
//   null       nothing (or not connected)
export function trackerActivity(capture, saved = null) {
  if (!capture?.session) return null;
  if (capture.recording) return 'practice';
  if (capture.locked) return 'round';
  if (saved?.kind === 'range' || capture.soundGate === 0) return 'range';
  return 'round';
}

// Minutes of practice recording the tracker has room for.
export const roomMinutes = (capture) => (capture?.totalKb ? Math.max(0, Math.floor((capture.totalKb - capture.usedKb) / RECORDING_KB_PER_MIN)) : 0);

// Whether a session can start, and if not, why (the button's note).
export function startBlock({ capture, status, roundInPlay = false, kind }) {
  if (!capture) return 'Connect the tracker first.';
  if (roundInPlay) return 'A round is in play. Finish it first.';
  if (capture.session) return 'The tracker is already in a session.';
  if (!capture.flashOk) return 'The tracker can\'t save to its storage.';
  if (kind === 'practice' && !canRecord(status)) return 'Practice recordings need firmware 0.6.0 or later.';
  return null;
}

// What these work with; tests pass their own.
const using = (deps) => ({
  t: tracker, store: db, clear: clearTrackerAlone, sync: syncCaptures,
  pause: (ms) => new Promise((r) => setTimeout(r, ms)), now: () => new Date(), ...deps,
});
const need = (t) => {
  if (t.state !== 'connected' || !t.capture) throw new Error('Connect the tracker first.');
  return t.capture;
};

// The practice green: storage copied and cleared, then recording.
export async function startPractice(deps = {}) {
  const { t, store, clear, now } = using(deps);
  need(t);
  const cleared = await clear();
  const c = need(t);
  if (!c.enabled) await t.send(OP.setCapture, true);
  await t.send(OP.setRecording, 1);
  await t.send(OP.startRound);
  await store.setSetting(KEY, { kind: 'practice', startedAt: now().toISOString() });
  return { cleared: !!cleared?.cleared };
}

// A range session: every full swing saved. The impact level rounds use is
// remembered and put back when it ends.
export async function startRange(deps = {}) {
  const { t, store, now } = using(deps);
  const c = need(t);
  if (!c.enabled) await t.send(OP.setCapture, true);
  const gate = c.soundGate || ROUND_GATE;
  if (c.soundGate != null) await t.send(OP.setSoundGate, 0);
  if (c.trigger !== ROUND_TRIGGER) await t.send(OP.setTrigger, ROUND_TRIGGER);
  await t.send(OP.startRound);
  await store.setSetting(KEY, { kind: 'range', gate, startedAt: now().toISOString() });
}

// Ends whichever session is running, puts the tracker back how rounds want
// it, and brings what it saved over to the phone. Resolves the sync's counts.
export async function stopSession(deps = {}) {
  const { t, store, sync, pause } = using(deps);
  const c = need(t);
  const saved = await store.getSetting(KEY, null);
  if (c.session) await t.send(OP.endRound);
  if (c.recording || saved?.kind === 'practice') await t.send(OP.setRecording, 0);
  if (c.soundGate != null && !c.soundGate) await t.send(OP.setSoundGate, saved?.gate || ROUND_GATE);
  await store.setSetting(KEY, null);
  // A moment for the tracker to write the session's end before copying it.
  await pause(600);
  return sync();
}

export const savedSession = (store = db) => store.getSetting(KEY, null);

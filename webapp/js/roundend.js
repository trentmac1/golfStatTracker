// Finishing a round (0.29.0), from the scorecard's Finish round or the last
// hole's Finish: asks about holes with no score, fetches the tracker's last
// swings and closes its round, marks the round done, then opens the round's
// finish (views/finish.js), where the card is totalled, signed and stamped.
import * as db from './db.js';
import { deriveRound } from './stats.js';
import { confirmSheet, toast } from './ui.js';
import { syncCaptures, reconcileTrackerShots, endTrackerRound } from './trackerround.js';
import { tracker } from './transport.js';
import { session } from './roundsession.js';

// The round just finished on this phone: its finish plays the whole
// ceremony once; opened again later, the card is already signed.
let fresh = null;
export function takeFresh(roundId) {
  const yes = fresh != null && fresh === roundId;
  if (yes) fresh = null;
  return yes;
}

let busy = false;
// btn: the button pressed (it says "Finishing…" while the tracker syncs).
// Resolves true once the round is finished and the finish is opening.
export async function finishRound(roundId, btn = null) {
  if (busy) return false;
  const round = await db.get('rounds', roundId);
  if (!round) return false;
  const course = await db.get('courses', round.courseId);
  const r = deriveRound(course, round, await db.shotsForRound(roundId));
  const unfinished = r.holes.filter((h) => !h.complete).length;
  if (unfinished && !(await confirmSheet(`${unfinished} ${unfinished === 1 ? 'hole has' : 'holes have'} no putts or score. Finish anyway?`, 'Finish round', false))) return false;
  busy = true;
  const label = btn?.textContent;
  if (btn) { btn.disabled = true; btn.textContent = 'Finishing…'; }
  try {
    let pending = false;
    if (round.tracker) {
      // Last swings from the tracker, then close its round. If they can't be
      // fetched now, the round says so and they're added after the next
      // sync (roundsession.js finishPending, review M4).
      if (session.roundId === round.id) session.stop();
      try {
        if (tracker.state !== 'connected' || !tracker.hasCapture) throw new Error('Tracker not connected');
        await syncCaptures();
        round.finishedAt = new Date().toISOString();
        await reconcileTrackerShots(round, course);
      } catch { pending = true; }
      await endTrackerRound();
    }
    round.status = 'done';
    round.finishedAt = new Date().toISOString();
    if (pending) round.syncPending = true; else delete round.syncPending;
    await db.put('rounds', round);
    if (pending) toast("Round finished. Its last shots are still on the tracker; they're added the next time it connects.", 'warn');
    fresh = roundId;
    location.hash = `#/round/${roundId}/finish`;
    return true;
  } finally {
    busy = false;
    if (btn?.isConnected) { btn.disabled = false; btn.textContent = label; }
  }
}

// The round being played with the shot tracker, kept going whichever screen
// is open (architecture review M3). It owns what the hole screen used to do
// on its own: keep the tracker in round mode, reconnect when the connection
// drops, sync the tracker's records as they're saved and turn them into
// shots. Screens subscribe for what changed (session.on).
//
// Also finishes rounds whose last sync failed (round.syncPending, review M4):
// after the next good sync their shots are added and the flag cleared.
import * as db from './db.js';
import { tracker, canRecord } from './transport.js';
import { syncCaptures, prepareTracker, reconcileTrackerShots, noteRoundLog } from './trackerround.js';
import { toast, vibrate } from './ui.js';

const RECONNECT_MS = 20000;

export const session = {
  roundId: null,
  // What screens show: possible shots and presses per hole from the last
  // sync, sync state and the last error.
  possible: [], presses: {}, shortGame: null, busy: false, lastSync: null, error: null,
  listeners: new Set(),
  _again: false, _quiet: true, _prepared: false, _seen: null, _off: null, _retry: null,

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); },
  emit(change = {}) { for (const fn of this.listeners) { try { fn(change, this); } catch (e) { console.error(e); } } },

  // Starts (or keeps) the session for a round. Does nothing for a round
  // without the tracker.
  async start(roundId) {
    if (this.roundId === roundId) return;
    const round = await db.get('rounds', roundId);
    if (!round?.tracker || round.status === 'done') return;
    this.stop();
    this.roundId = roundId;
    this.possible = []; this.presses = {}; this.shortGame = null; this.error = null; this.lastSync = null;
    this._prepared = false; this._seen = null;
    this._off = tracker.on((t) => this._onTracker(t));
    // A dropped connection comes back by itself (the phone remembers the tracker).
    this._retry = setInterval(() => {
      if (tracker.state === 'lost' && tracker.kind === 'ble') tracker.connect('ble').catch(() => {});
    }, RECONNECT_MS);
    this.refresh({ quiet: true });
  },

  stop() {
    this._off?.(); this._off = null;
    clearInterval(this._retry); this._retry = null;
    this.roundId = null;
  },

  async _onTracker(t) {
    const now = t.state === 'connected';
    // Once per connection, when the tracker has said what state it's in:
    // round mode on and its round started, then catch up on its swings.
    if (now && t.capture && !this._prepared && this.roundId) {
      this._prepared = true;
      const round = await db.get('rounds', this.roundId);
      if (round) {
        await prepareTracker(round).then((r) => {
          if (r?.cleared) toast('Tracker storage copied to this phone and cleared for the round');
        }, (err) => toast(err.message, 'warn'));
      }
      this.refresh();
    }
    if (!now) this._prepared = false;
    // A new record on the tracker: fetch it (and turn it into a shot).
    // Firmware 0.6.0 also writes a motion-track record every 8 s: those wait
    // for the next swing, press or rejected swing (or the end of the round).
    const c = t.capture;
    const mark = !c ? null : canRecord(t.status) ? `${c.logId}-${c.swings}-${c.labels}-${c.rejects}` : c.nextSeq;
    if (now && c && mark !== this._seen && !t.sync) {
      const first = this._seen == null;
      this._seen = mark;
      if (!first) this.refresh();
    }
    this.emit({ tracker: true });
  },

  // Syncs and reconciles the active round. Calls made while one is running
  // are folded into one more pass. Resolves when done.
  async refresh({ quiet = false } = {}) {
    if (!this.roundId) return;
    if (this.busy) { this._again = true; this._quiet &&= quiet; return; }
    this.busy = true; this._quiet = quiet;
    this.emit({ tracker: true });
    try {
      do {
        this._again = false;
        const roundId = this.roundId;
        let synced = false;
        if (tracker.state === 'connected' && tracker.hasCapture) {
          await syncCaptures();
          synced = true;
          this.lastSync = Date.now();
        }
        const round = await db.get('rounds', roundId);
        if (!round || this.roundId !== roundId) break;
        const course = await db.get('courses', round.courseId);
        if (synced) await noteRoundLog(round, tracker.capture?.logId);
        const res = await reconcileTrackerShots(round, course);
        this.presses = res.presses;
        this.possible = res.possible ?? [];
        this.shortGame = res.shortGame ?? null;
        this.error = null;
        if (!this._quiet && res.added) { vibrate(); toast(res.added === 1 ? 'Shot added from the tracker' : `${res.added} shots added from the tracker`); }
        this.emit({ roundId, added: res.added, removed: res.removed, holesChanged: res.holesChanged, possible: true });
        if (synced) await finishPending();
      } while (this._again);
    } catch (e) {
      this.error = e.message || String(e);
    } finally {
      this.busy = false;
      this.emit({ tracker: true });
    }
  },
};

// Rounds finished while their last shots were still on the tracker. Called
// after a good sync: every record the tracker had is now on the phone.
export async function finishPending() {
  const rounds = (await db.all('rounds')).filter((r) => r.syncPending);
  for (const round of rounds) {
    const course = await db.get('courses', round.courseId);
    if (!course) continue;
    await reconcileTrackerShots(round, course);
    await db.update('rounds', round.id, (r) => { delete r.syncPending; });
  }
  return rounds.length;
}

// The tracker round to keep going when the app opens: the latest one still in
// play, started in the last 12 hours.
export async function resumeLatest(now = Date.now()) {
  const rounds = (await db.all('rounds')).filter((r) => r.tracker && r.status !== 'done' && now - Date.parse(r.date) < 12 * 3600e3);
  rounds.sort((a, b) => b.date.localeCompare(a.date));
  if (rounds[0]) await session.start(rounds[0].id);
}

// Syncs pending rounds whenever the tracker connects with no round in play.
let pendingWatch = null;
export function watchPending() {
  if (pendingWatch) return;
  let was = false;
  pendingWatch = tracker.on(async (t) => {
    const now = t.state === 'connected' && !!t.capture;
    const rising = now && !was;
    was = now;
    if (rising && !session.roundId) {
      try {
        if ((await db.all('rounds')).some((r) => r.syncPending)) { await syncCaptures(); const n = await finishPending(); if (n) toast(`Last shots from the tracker added to ${n === 1 ? 'a finished round' : `${n} finished rounds`}`); }
      } catch (e) { console.warn('pending sync', e); }
    }
  });
}

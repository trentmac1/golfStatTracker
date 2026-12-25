// Where the phone has been during a round (app 0.32.0): its GPS fixes while
// the hole screen is open, one every few seconds for the last hour, so the
// hole rules (holeplay.js) can see time on a green or a tee when the tracker
// isn't there to. Kept in memory only: it starts again if the app restarts.
const KEEP_MS = 60 * 60000, STEP_MS = 3000;
const trails = new Map();   // roundId -> [{ time, lat, lon, accuracy }]

export function noteFix(roundId, fix) {
  if (!roundId || fix?.lat == null) return;
  const t = fix.time ?? Date.now();
  let list = trails.get(roundId);
  if (!list) { list = []; trails.set(roundId, list); }
  const last = list.at(-1);
  if (last && t - last.time < STEP_MS) return;
  list.push({ time: t, lat: fix.lat, lon: fix.lon, accuracy: fix.accuracy ?? null });
  while (list.length && t - list[0].time > KEEP_MS) list.shift();
}

export const trail = (roundId) => trails.get(roundId) ?? [];

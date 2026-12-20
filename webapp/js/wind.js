// Live wind for the aim circle, from Open-Meteo (free, no key, allows
// requests from any web page). Asked for the course's centre, not the
// player's position: the wind is the same across a course and the phone's
// exact spot stays on the phone. Readings are kept on the round
// (round.windLog), so a round's wind travels in backups and a reading taken
// earlier is reused when there's no signal.
//
// A reading is { speed, gust, from, temp, time, source }: speeds in m/s at
// 10 m, `from` the compass direction the wind blows from (degrees), `time`
// the reading's time (ms). source 'live' or 'conditions' (the round's Wind
// choice when no live reading: strength only, no direction).

const URL_BASE = 'https://api.open-meteo.com/v1/forecast';
export const REFRESH_MS = 10 * 60 * 1000; // a new reading every 10 minutes at most
export const STALE_MS = 90 * 60 * 1000;   // older readings aren't used for aiming
const LOG_MAX = 60;

// Typical speeds for the round's Wind choice (m/s), used with no live reading.
export const CONDITION_SPEED = { calm: 0, light: 3, breezy: 6, strong: 10 };

export function windUrl(p) {
  const q = new URLSearchParams({
    latitude: p.lat.toFixed(3),
    longitude: p.lon.toFixed(3),
    current: 'wind_speed_10m,wind_direction_10m,wind_gusts_10m,temperature_2m',
    wind_speed_unit: 'ms',
    timeformat: 'unixtime',
  });
  return `${URL_BASE}?${q}`;
}

// Open-Meteo's answer → a reading, or null when it doesn't hold one.
export function parseWind(json, now = Date.now()) {
  const c = json?.current;
  const speed = Number(c?.wind_speed_10m);
  const from = Number(c?.wind_direction_10m);
  if (!Number.isFinite(speed) || !Number.isFinite(from)) return null;
  const gust = Number(c.wind_gusts_10m);
  const temp = Number(c.temperature_2m);
  const t = Number(c.time);
  return {
    speed: Math.max(0, speed),
    gust: Number.isFinite(gust) ? Math.max(speed, gust) : speed,
    from: ((from % 360) + 360) % 360,
    temp: Number.isFinite(temp) ? temp : null,
    time: Number.isFinite(t) && t > 1e9 ? t * 1000 : now,
    fetchedAt: now,
    source: 'live',
  };
}

export async function fetchWind(p, { timeoutMs = 8000, fetchFn = globalThis.fetch } = {}) {
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctl && setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetchFn(windUrl(p), { signal: ctl?.signal, cache: 'no-store' });
    if (!res.ok) throw new Error(`Wind: ${res.status}`);
    const w = parseWind(await res.json());
    if (!w) throw new Error('Wind: no reading');
    return w;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// The wind to aim with: the round's latest live reading if it's recent,
// else the round's Wind choice (strength only), else none.
export function windForRound(round, now = Date.now()) {
  const last = round?.windLog?.at(-1);
  if (last && now - (last.fetchedAt ?? last.time) < STALE_MS) return last;
  const c = round?.conditions?.wind;
  if (c && c in CONDITION_SPEED) return { speed: CONDITION_SPEED[c], gust: CONDITION_SPEED[c], from: null, time: now, source: 'conditions' };
  return null;
}

export const needsRefresh = (round, now = Date.now()) => {
  const last = round?.windLog?.at(-1);
  return !last || now - (last.fetchedAt ?? last.time) >= REFRESH_MS;
};

// Add a reading to the round's log (kept short).
export function logWind(round, w) {
  const log = [...(round.windLog ?? []), w];
  round.windLog = log.slice(-LOG_MAX);
  return round;
}

const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
export const compass = (deg) => COMPASS[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];
export const kmh = (ms) => Math.round(ms * 3.6);

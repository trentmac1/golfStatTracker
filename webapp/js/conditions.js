// Round conditions: weather, wind and green speed, saved on the round as
// round.conditions = { weather, wind, greens }. Each is optional.
export const CONDITIONS = [
  { key: 'weather', label: 'Weather', options: [['hot', 'Hot'], ['normal', 'Normal'], ['cold', 'Cold'], ['rain', 'Raining']] },
  { key: 'wind', label: 'Wind', options: [['calm', 'Calm'], ['light', 'Light'], ['breezy', 'Breezy'], ['strong', 'Strong']] },
  { key: 'greens', label: 'Greens', options: [['slow', 'Slow'], ['medium', 'Medium'], ['fast', 'Fast']] },
];

const label = (key, v) => CONDITIONS.find((c) => c.key === key)?.options.find(([k]) => k === v)?.[1] ?? null;

// Short text parts for a round, in a fixed order: ['Hot', 'Breezy', 'Fast greens'].
export function conditionParts(round) {
  const c = round?.conditions ?? {};
  const out = [];
  if (label('weather', c.weather)) out.push(label('weather', c.weather));
  if (label('wind', c.wind)) out.push(c.wind === 'calm' || c.wind === 'breezy' ? label('wind', c.wind) : `${label('wind', c.wind)} wind`);
  if (label('greens', c.greens)) out.push(`${label('greens', c.greens)} greens`);
  return out;
}

// Set one condition, or clear it when the same option is chosen again.
// Choosing the Wind by hand (or clearing it) stops it being filled in from
// the live readings.
export function setCondition(round, key, value) {
  const c = { ...(round.conditions ?? {}) };
  if (c[key] === value) delete c[key]; else c[key] = value;
  if (key === 'wind') { delete c.windAuto; delete c.windKmh; c.windByPlayer = true; }
  round.conditions = c;
  return round;
}

// Wind strength from a speed in m/s (10 m wind, gusts counted a little):
// under 1.5 calm, under 4 light, under 8 breezy, else strong (about the
// Beaufort scale's calm, light/gentle, moderate/fresh, and strong).
export const WIND_LEVELS = [['calm', 1.5], ['light', 4], ['breezy', 8], ['strong', Infinity]];
export const windLevel = (ms) => WIND_LEVELS.find(([, top]) => ms < top)[0];

// Fill in the round's Wind from its live readings (round.windLog, wind.js):
// the average over the round, gusts counting 30% as in the aim circle. Left
// alone once the player has chosen it. Returns true when it changed.
export function autoWind(round) {
  const c = round?.conditions ?? {};
  if (c.windByPlayer) return false;
  const live = (round?.windLog ?? []).filter((w) => w?.source === 'live' && Number.isFinite(w.speed));
  if (!live.length) return false;
  const avg = live.reduce((a, w) => a + w.speed + 0.3 * Math.max(0, (w.gust ?? w.speed) - w.speed), 0) / live.length;
  const wind = windLevel(avg);
  const windKmh = Math.round(avg * 3.6);
  if (c.wind === wind && c.windAuto && c.windKmh === windKmh) return false;
  round.conditions = { ...c, wind, windAuto: true, windKmh };
  return true;
}

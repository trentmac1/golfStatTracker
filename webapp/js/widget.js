// The home screen widget's data. iPhone only lets native apps have widgets, so
// the widget lives in the native wrapper (ios/, Phase 7); this file works out
// what it shows and hands it over. In Safari and Bluefy there is no one to
// hand it to and nothing happens.
//
// Shown: "Start a round" (with the home course) when no round is in play, or
// the round's score to par, the total beside it and each hole's score so far.
// Colours follow the theme picked in Settings.
import * as db from './db.js';
import { deriveRound, holeLabel } from './stats.js';
import { pickHomeCourse } from './coursestats.js';

export const WIDGET_VERSION = 1;
// A round left unfinished longer than this isn't "in play" any more (matches
// the round session's 12 hours).
export const IN_PLAY_HOURS = 12;

// Theme colours the widget uses, read from the page's CSS variables.
export const WIDGET_COLOURS = {
  bg: '--card', ink: '--ink', muted: '--muted', line: '--line',
  accent: '--turf', onAccent: '--on-turf', bar: '--bar', barInk: '--bar-ink',
  under: '--red', over: '--blue', flag: '--flag',
};

// '#abc', '#aabbcc' or 'rgb(r, g, b)' -> '#aabbcc'; anything else -> null
// (the widget falls back to its own colour).
export function toHex(v) {
  const s = String(v ?? '').trim().toLowerCase();
  let m = s.match(/^#([0-9a-f]{3})$/);
  if (m) return `#${[...m[1]].map((c) => c + c).join('')}`;
  if (/^#[0-9a-f]{6}$/.test(s)) return s;
  m = s.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/);
  if (m) return `#${m.slice(1, 4).map((n) => Math.min(255, +n).toString(16).padStart(2, '0')).join('')}`;
  return null;
}

export function themeColours(doc = globalThis.document) {
  const css = doc && globalThis.getComputedStyle?.(doc.documentElement);
  const out = {};
  if (!css) return out;
  for (const [k, v] of Object.entries(WIDGET_COLOURS)) {
    const hex = toHex(css.getPropertyValue(v));
    if (hex) out[k] = hex;
  }
  return out;
}

// The round in play: the latest unfinished one started in the last 12 hours.
export function roundInPlay(rounds, now = Date.now()) {
  return rounds
    .filter((r) => r.status !== 'done' && now - Date.parse(r.date) < IN_PLAY_HOURS * 3600e3)
    .sort((a, b) => b.date.localeCompare(a.date))[0] ?? null;
}

// What the widget shows. `round` null -> the "Start a round" face.
export function widgetSnapshot({ round = null, course = null, shots = [], homeCourse = null, theme = 'golf', dark = false, colours = {}, now = Date.now() }) {
  const base = { v: WIDGET_VERSION, updatedAt: new Date(now).toISOString(), theme, dark, colours };
  if (!round || !course) return { ...base, state: 'idle', course: homeCourse?.name ?? null };
  const d = deriveRound(course, round, shots);
  const holes = d.holes.map((h, i) => ({
    n: holeLabel(round.holeList?.[i] ?? h.hole),
    par: h.par,
    score: h.complete ? h.score : null,
    toPar: h.complete ? h.toPar : null,
  }));
  return {
    ...base,
    state: 'round',
    course: course.name ?? null,
    roundId: round.id,
    current: round.currentHole != null ? holeLabel(round.currentHole) : null,
    currentN: round.currentHole ?? null,   // for the link back into the hole
    played: d.holesPlayed,
    toPar: d.holesPlayed ? d.toPar : null,
    score: d.holesPlayed ? d.score : null,
    holes,
  };
}

// "E", "+3", "−2" as the widget writes it.
export const toParText = (v) => (v == null ? '–' : v === 0 ? 'E' : v > 0 ? `+${v}` : `−${-v}`);

// ---- handing it to the native wrapper ----

const handler = () => globalThis.webkit?.messageHandlers?.golfWidget;
export const hasWidget = () => !!handler();

export async function currentSnapshot(now = Date.now()) {
  const { THEMES, themeId, DEFAULT_THEME } = await import('./theme.js');
  const [rounds, themeSetting, homeId, pos] = await Promise.all([db.all('rounds'), db.getSetting('theme', DEFAULT_THEME), db.getSetting('homeCourse', null), db.getSetting('lastPos', null)]);
  const theme = themeId(themeSetting);
  const dark = !!THEMES.find((t) => t.id === theme)?.dark;
  const round = roundInPlay(rounds, now);
  const course = round ? await db.get('courses', round.courseId) : null;
  const shots = round ? await db.shotsForRound(round.id) : [];
  // Same course as the Home screen: home course, else nearest, else most played.
  const homeCourse = round ? null : pickHomeCourse(await db.all('courses'), { homeId, pos, rounds }).course;
  return widgetSnapshot({ round, course, shots, homeCourse, theme, dark, colours: themeColours(), now });
}

let timer = null;
let lastSent = '';
// Sends a fresh snapshot soon (saves come in bursts). No-op outside the wrapper.
export function refreshWidget(delay = 400) {
  if (!hasWidget()) return;
  clearTimeout(timer);
  timer = setTimeout(async () => {
    try {
      const snap = await currentSnapshot();
      const { updatedAt, ...same } = snap;
      const key = JSON.stringify(same);
      if (key === lastSent) return;
      lastSent = key;
      handler().postMessage(JSON.stringify(snap));
    } catch (e) { console.warn('widget', e); }
  }, delay);
}

// Called once at launch: refresh after rounds, shots, courses or settings
// (the theme) change, and when the app goes to the background.
export function startWidget() {
  if (!hasWidget()) return;
  db.onChange((store) => { if (store !== 'captures') refreshWidget(); });
  globalThis.document?.addEventListener('visibilitychange', () => refreshWidget(0));
  refreshWidget(0);
}

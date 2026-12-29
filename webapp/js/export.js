// Exports: the CSV of rounds, and the files the Backup page saves (the JSON
// backup, the CSV and the tracker's training data). Backup and restore of the
// database itself live in db.js.
import { deriveRound, holeLabel } from './stats.js';
import { hasGame, gameRows, GAME_COLS, formatOf } from './games.js';

const cell = (v) => {
  if (v == null) return '';
  const s = typeof v === 'number' ? String(Math.round(v * 100) / 100) : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const row = (arr) => arr.map(cell).join(',');

const HOLE_COLS = ['date', 'course', 'round_id', 'hole', 'par', 'score', 'to_par', 'putts', 'chips', 'bunker', 'penalties', 'fairway', 'gir', 'scramble', 'sand_save', 'proximity_m', 'first_putt_left_m', 'first_putt_long_m'];
// maybe_hole (0.32.0): the other hole a shot could be on, while the app can't tell.
const SHOT_COLS = ['date', 'course', 'round_id', 'hole', 'shot', 'club', 'lie', 'distance_m', 'result', 'long_m', 'right_m', 'penalty', 'mishit', 'source', 'lat', 'lon', 'accuracy_m', 'time', 'rise_m', 'flat_distance_m', 'maybe_hole'];

function roundRows(course, round, shots) {
  const r = deriveRound(course, round, shots);
  const date = round.date.slice(0, 10);
  const holes = r.holes.filter((h) => h.started).map((h) => row([
    date, course.name, round.id, holeLabel(h.hole), h.par, h.score, h.toPar, h.putts, h.chips, h.bunker, h.penalties,
    h.par >= 4 ? h.fairway : '', h.gir, h.scramble, h.sandSave, h.proximity, h.puttLeave, h.puttLong,
  ]));
  const shotRows = r.holes.flatMap((h) => h.shots.map((s) => row([
    date, course.name, round.id, holeLabel(h.hole), s.index + 1, s.club, s.lie, s.dist, s.result, s.miss?.long, s.miss?.right,
    s.penalty, s.mishit, s.source, s.lat, s.lon, s.accuracy, new Date(s.time).toISOString(),
    s.rise, s.flatDist != null ? Math.round(s.flatDist * 10) / 10 : '', s.maybeHole != null ? holeLabel(s.maybeHole) : '',
  ])));
  return { holes, shotRows };
}

// One file with two tables, which Numbers and Excel both open fine.
export function roundCsv(course, round, shots) {
  const { holes, shotRows } = roundRows(course, round, shots);
  return [row(HOLE_COLS), ...holes, '', row(SHOT_COLS), ...shotRows, ...gameTable(course, round, shots)].join('\n');
}

// A round's game and the other players (0.37.0) as a third table: one row per
// player (or Ambrose team) per hole. game_value is Stableford points, the Par
// result (1, 0, -1), the team's score in Ambrose, else the net score.
function gameTable(course, round, shots) {
  if (!hasGame(round)) return [];
  const r = deriveRound(course, round, shots);
  const mine = Object.fromEntries(r.holes.map((d) => [d.hole, d.complete ? d.score : null]));
  const rows = gameRows(round.game, course, r.holes.map((d) => d.hole), mine);
  return ['', row([`game: ${formatOf(round.game.format).long}${round.game.pairs ? ' (pairs)' : ''}`]), row(GAME_COLS),
    ...rows.map(([n, ...rest]) => row([holeLabel(n), ...rest]))];
}

export function allCsv(items) {
  const H = [row(HOLE_COLS)];
  const S = [row(SHOT_COLS)];
  for (const { course, round, shots } of items) {
    const { holes, shotRows } = roundRows(course, round, shots);
    H.push(...holes);
    S.push(...shotRows);
  }
  return { holes: H.join('\n'), shots: S.join('\n') };
}

// ---------- the Backup page's files ----------
// File names as they've always been, so older exports sort with new ones.
export const fileDay = (now = new Date()) => now.toISOString().slice(0, 10);
export const FILES = {
  backup: (day) => ({ name: `golf-tracker-backup-${day}.json`, type: 'application/json' }),
  csv: (day) => ({ name: `golf-tracker-${day}.csv`, type: 'text/csv' }),
  capture: (day) => ({ name: `golf-tracker-capture-${day}.json`, type: 'application/json' }),
};

// Rounds started or finished since the last backup: what a backup would add
// (Home's reminder and the Backup page). lastBackup: ISO time or null.
export const roundsSinceBackup = (rounds, lastBackup) =>
  rounds.filter((r) => !lastBackup || (r.finishedAt ?? r.date) > lastBackup);

// The CSV of every round: { holes, shots } tables in one file.
export function csvText(items) {
  const { holes, shots } = allCsv(items);
  return `${holes}\n\n${shots}`;
}

// The files for Claude after a round: the backup, the CSV and, when the phone
// has any, the tracker's training data. parts: { backup, csv, capture }
// (text; capture null without training data). Each file: { key, name, type, text }.
export function claudeFiles(parts, day = fileDay()) {
  return ['backup', 'csv', 'capture'].filter((k) => parts[k] != null)
    .map((k) => ({ key: k, ...FILES[k](day), text: parts[k] }));
}

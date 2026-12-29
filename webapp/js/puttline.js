// The putt tray: where each putt on a green was played from, and the pin.
// Pure functions, no DOM or storage, so they can be tested in Node.
//
// Saved on the round per hole as holes[n].puttLine:
//   { pin: {lat, lon} | null, pinSource?, putts: [{ lat, lon, source, id? }], edited }
// - source: 'tracker' (felt by the beta), 'player' (placed or moved by the
//   player, or the ball marked with On green before 0.24.0), 'estimate' (worked out: the
//   holing tap-in the pocket can't feel, a putt added with the count, or
//   the extra putts spread towards the pin). An estimate can have no
//   position (lat/lon null): it's drawn near the pin.
// - pin null: the tracker's pin mark (hs.pinMark: a double press of the
//   button when taking the ball out, app 0.12.2), else where it felt the
//   player bend for the ball (hs.pinFound, app 0.36.0, pinfind.js), else the
//   default (defaultPin), worked out when drawn. pinSource says where a saved
//   pin came from: 'player' (dragged), 'tracker' (the press), 'bend' (the
//   bend) or 'default' (the default, fixed when the tray was edited). Trays
//   saved before 0.12.2 have none: taken as the player's.
// - edited: the player changed the tray. From then on the hole's putts and
//   firstPutt are theirs and sync never touches the tray, except that a pin
//   left as the guess still takes a press or a bend.
// Holes without a saved tray (rounds without the beta, or before any putt was
// felt) get one built from the ball on the green and the putt count (trayFor).
import { distance, toLocal, fromLocal, miss } from './geo.js';

export const PIN_STEP_M = 1;     // pin: this far past the last putt, towards the green centre
export const NEAR_PIN_M = 1.2;   // putts with no position sit this far apart, short of the pin
const SIDE_COS = Math.cos(Math.PI / 3), SIDE_SIN = Math.sin(Math.PI / 3);

const placed = (p) => p && p.lat != null && p.lon != null;
const ll = (p) => ({ lat: p.lat, lon: p.lon });
const round1 = (m) => Math.round(m * 10) / 10;

// Middle of the green: its point, else the middle of its outline.
export function greenCentre(courseHole) {
  if (courseHole?.green) return ll(courseHole.green);
  const poly = courseHole?.shape?.polygon;
  if (poly?.length > 2) return { lat: poly.reduce((s, p) => s + p[0], 0) / poly.length, lon: poly.reduce((s, p) => s + p[1], 0) / poly.length };
  return null;
}

// p moved m metres towards q (no further than q).
function towards(p, q, m) {
  const v = toLocal(p, q), d = Math.hypot(v.x, v.y);
  if (d < 0.01) return ll(p);
  const k = Math.min(1, m / d);
  return fromLocal(p, { x: v.x * k, y: v.y * k });
}

// The pin when the player hasn't placed it: the last putt's spot plus a short
// step towards the green centre, or the green centre with no putts placed.
export function defaultPin(putts, courseHole) {
  const c = greenCentre(courseHole);
  const last = [...(putts ?? [])].reverse().find(placed);
  if (!last) return c;
  return c ? towards(last, c, PIN_STEP_M) : ll(last);
}

const estimate = () => ({ lat: null, lon: null, source: 'estimate' });

// Putts fitted to a count: extras off the end, missing ones added as
// estimates with no position (drawn near the pin).
export function fitPutts(putts, count) {
  const out = putts.map((p) => ({ ...p }));
  if (count == null) return out;
  while (out.length > count) out.pop();
  while (out.length < count) out.push(estimate());
  return out;
}

// The tray to draw for a hole. hs: round.holes[n]; courseHole: the course hole.
// A saved tray as it is (pin defaulted if unset); otherwise one built from the
// ball on the green (greenPos) and the putt count: the first putt from the
// ball, the rest spread along the line to the green centre.
export function trayFor(hs, courseHole) {
  const line = hs?.puttLine;
  // The tracker's pin: a press, else where the player bent for the ball.
  const [mark, by] = placed(hs?.pinMark) ? [ll(hs.pinMark), 'tracker'] : placed(hs?.pinFound) ? [ll(hs.pinFound), 'bend'] : [null, 'default'];
  if (line) {
    const putts = (line.putts ?? []).map((p) => ({ ...p }));
    const [pin, pinSource] = line.pin ? [ll(line.pin), line.pinSource ?? 'player'] : [mark ?? defaultPin(putts, courseHole), by];
    return { pin, pinSource, putts, edited: !!line.edited, saved: true };
  }
  const n = hs?.putts ?? 0;
  const pin = mark ?? greenCentre(courseHole);
  const pinSource = by;
  const putts = [];
  if (n > 0 && placed(hs.greenPos) && pin) {
    putts.push({ ...ll(hs.greenPos), source: 'player' });
    const v = toLocal(hs.greenPos, pin);
    for (let i = 1; i < n; i++) putts.push({ ...fromLocal(hs.greenPos, { x: v.x * i / n, y: v.y * i / n }), source: 'estimate' });
  } else for (let i = 0; i < n; i++) putts.push(estimate());
  return { pin, pinSource, putts, edited: false, saved: false };
}

// Where to draw each putt: its own spot, or for putts with no position, near
// the next placed point (the next putt or the pin). Between two putts they go
// on the line between them. Before the pin they sit NEAR_PIN_M apart, off to
// one side of the line back to the previous putt, so they don't hide it when
// the pin is only a step past it; with nothing before them they line up
// towards `from` (where the hole was played from), else south.
export function displaySpots(tray, from = null) {
  const out = tray.putts.map((p) => (placed(p) ? { ...ll(p), placed: true } : null));
  const n = out.length;
  for (let i = 0; i < n; i++) {
    if (out[i]) continue;
    let j = i;
    while (j < n && !out[j]) j++;
    const B = j < n ? out[j] : tray.pin;
    const A = i > 0 ? out[i - 1] : null;
    const m = j - i;
    if (!B) { for (let k = i; k < j; k++) out[k] = null; i = j; continue; }
    let dir, room = Infinity;
    const toPin = j >= n;
    if (A) {
      const v = toLocal(B, A);
      if (toPin) dir = { x: v.x * SIDE_COS - v.y * SIDE_SIN, y: v.x * SIDE_SIN + v.y * SIDE_COS };   // turned 60 degrees
      else { room = Math.hypot(v.x, v.y); dir = v; }
    } else if (from) dir = toLocal(B, from);
    else dir = { x: 0, y: -1 };
    const dl = Math.hypot(dir.x, dir.y) || 1;
    const step = Math.min(NEAR_PIN_M, room / (m + 1));
    for (let k = i; k < j; k++) {
      const d = (j - k) * step;
      out[k] = { ...fromLocal(B, { x: dir.x / dl * d, y: dir.y / dl * d }), placed: false };
    }
    i = j;
  }
  return out;
}

// Each putt's length: to the next putt, the last one to the pin. approx when
// either end has no position of its own.
export function puttLengths(tray, spots = displaySpots(tray)) {
  return spots.map((s, i) => {
    const next = i + 1 < spots.length ? spots[i + 1] : tray.pin ? { ...tray.pin, placed: true } : null;
    if (!s || !next) return null;
    return { m: distance(s, next), approx: !s.placed || !next.placed };
  });
}

// First putt length for the stats: from the first putt to the pin, which is
// what the stats mean by it (proximity, strokes gained). For a one-putt
// that's its length. null if the first putt has no position.
export function firstPuttLength(tray) {
  const p = tray.putts[0];
  if (!placed(p) || !tray.pin) return null;
  return round1(distance(p, tray.pin));
}

// How close the first putt finished to the hole: from where the second putt
// was played to the pin. 0 for a one-putt (holed); null with no putts, or
// when the second putt has no position (drag it to where it was played).
export function firstPuttLeave(tray) {
  if (!tray.putts.length) return null;
  if (tray.putts.length === 1) return 0;
  const p = tray.putts[1];
  if (!placed(p) || !tray.pin) return null;
  return round1(distance(p, tray.pin));
}

// Whether a missed first putt finished short of the hole or past it: metres
// along the line from the first putt to the pin, negative short, positive
// long (the plan's miss formula, as for approaches). null for a one-putt, or
// when either putt has no position.
export function firstPuttLong(tray) {
  if (tray.putts.length < 2) return null;
  const [a, b] = tray.putts;
  if (!placed(a) || !placed(b) || !tray.pin) return null;
  const m = miss(a, tray.pin, b);
  return m ? round1(m.long) : null;
}

// The hole's putting figures from a tray: first putt length (left alone if
// unknown), how close it finished and whether short or long.
function setFigures(hs, tray) {
  if (!tray.putts.length) hs.firstPutt = null;
  else { const fp = firstPuttLength(tray); if (fp != null) hs.firstPutt = fp; }
  hs.firstPuttLeave = firstPuttLeave(tray);
  hs.firstPuttLong = firstPuttLong(tray);
}

// ---------- edits (each returns a new tray) ----------
const copy = (t) => ({ ...t, pin: t.pin ? ll(t.pin) : null, putts: t.putts.map((p) => ({ ...p })) });

export function movePutt(tray, i, p) {
  const t = copy(tray);
  const { id } = t.putts[i];
  t.putts[i] = { ...ll(p), source: 'player', ...(id ? { id } : {}) };
  return t;
}

export function movePin(tray, p) {
  const t = copy(tray);
  t.pin = ll(p);
  t.pinSource = 'player';
  return t;
}

export function removePutt(tray, i) {
  const t = copy(tray);
  t.putts.splice(i, 1);
  return t;
}

// A putt added where the green was tapped, in the order that makes the
// shortest path from the first putt to the pin.
export function addPutt(tray, p, from = null) {
  const t = copy(tray);
  const spots = displaySpots(t, from);
  let best = 0, cost = Infinity;
  for (let i = 0; i <= spots.length; i++) {
    const a = i > 0 ? spots[i - 1] : null, b = i < spots.length ? spots[i] : t.pin;
    const c = (a ? distance(a, p) : 0) + (b ? distance(p, b) : 0) - (a && b ? distance(a, b) : 0);
    if (c < cost - 1e-9) { cost = c; best = i; }
  }
  t.putts.splice(best, 0, { ...ll(p), source: 'player' });
  return t;
}

// Adds a putt with no position (the Add a putt button): drawn near the pin.
export function addEstimate(tray) {
  const t = copy(tray);
  t.putts.push(estimate());
  return t;
}

// ---------- the round ----------
const saveable = (p) => ({ lat: placed(p) ? p.lat : null, lon: placed(p) ? p.lon : null, source: p.source ?? 'estimate', ...(p.id ? { id: p.id } : {}) });

// An edited tray onto the hole: it's saved (pin fixed where it is), the putt
// count is the tray's, and the first putt length and how close it finished
// (firstPuttLeave) come from it. From now on
// both are the player's: puttsAuto goes and sync leaves them alone.
export function applyTrayEdit(hs, tray) {
  hs.puttLine = { pin: tray.pin ? ll(tray.pin) : null, pinSource: tray.pinSource ?? 'player', putts: tray.putts.map(saveable), edited: true };
  hs.putts = tray.putts.length;
  delete hs.puttsAuto;
  setFigures(hs, tray);
  return hs;
}

// The putt count changed on the hole screen: a saved tray follows it, adding
// a putt with no position near the pin or taking off the last one.
export function keepTrayInStep(hs) {
  if (!hs?.puttLine) return false;
  const want = hs.putts ?? 0;
  const before = hs.puttLine.putts.length;
  if (before === want) return false;
  hs.puttLine = { ...hs.puttLine, putts: fitPutts(hs.puttLine.putts, want).map(saveable) };
  // An edited tray's pin is saved, so its leave still adds up.
  if (hs.puttLine.edited) {
    const t = { pin: hs.puttLine.pin, putts: hs.puttLine.putts };
    hs.firstPuttLeave = firstPuttLeave(t);
    hs.firstPuttLong = firstPuttLong(t);
  }
  return true;
}

// The tracker's putt spots onto a hole (sync, beta), while the player hasn't
// edited the tray: the felt putts, fitted to the hole's count (which allows
// for the tap-in once the hole is left). spots: [{ lat, lon, id? }].
// Returns true if the tray changed.
export function syncPuttLine(hs, spots = []) {
  if (hs.puttLine?.edited) return false;
  // Nothing felt: no saved tray, so it's built from the ball on the green
  // and the count like any other round's.
  const count = hs.putts ?? (spots.length || null);
  let next = null;
  if (spots.length) {
    const felt = spots.map((s) => ({ lat: s.lat, lon: s.lon, source: 'tracker', ...(s.id ? { id: s.id } : {}) }));
    next = { pin: null, putts: fitPutts(felt, count).map(saveable), edited: false };
  }
  if (JSON.stringify(next) === JSON.stringify(hs.puttLine ?? null)) return false;
  if (next) hs.puttLine = next; else delete hs.puttLine;
  return true;
}

// The tracker's pin mark onto a hole (sync): mark = { lat, lon, time, id },
// the hole's last double press near its green. Kept as hs.pinMark, which an
// unedited tray uses as its pin. An edited tray takes it too unless the
// player placed the pin (dragging it is how a wrong press is overruled); its
// first putt length and leave follow. Returns true if anything changed.
export function applyPinMark(hs, mark) {
  if (!placed(mark)) return false;
  const next = { lat: mark.lat, lon: mark.lon, ...(mark.time != null ? { time: mark.time } : {}), ...(mark.id ? { id: mark.id } : {}) };
  let changed = false;
  if (JSON.stringify(next) !== JSON.stringify(hs.pinMark ?? null)) { hs.pinMark = next; changed = true; }
  const line = hs.puttLine;
  if (line?.edited && line.pinSource && line.pinSource !== 'player') {
    if (!line.pin || line.pin.lat !== next.lat || line.pin.lon !== next.lon || line.pinSource !== 'tracker') {
      line.pin = { lat: next.lat, lon: next.lon };
      line.pinSource = 'tracker';
      setFigures(hs, { pin: line.pin, putts: line.putts });
      changed = true;
    }
  }
  return changed;
}

// Where the player bent for the ball onto a hole (sync, beta): pin = { lat,
// lon, time, logId } (pinfind.js foundPins), or null when there's none any
// more. Kept as hs.pinFound beside any press, which goes before it. An edited
// tray takes it in place of a guess or an earlier find, unless tray is false
// (a round already put right); a pin the player dragged or pressed stays, and
// so does its pin when the find goes. Returns true if anything changed.
export function applyFoundPin(hs, pin, { tray = true } = {}) {
  if (!placed(pin)) {
    if (!hs.pinFound) return false;
    delete hs.pinFound;
    return true;
  }
  const next = { lat: pin.lat, lon: pin.lon, ...(pin.time != null ? { time: pin.time } : {}), ...(pin.logId != null ? { logId: pin.logId } : {}) };
  let changed = false;
  if (JSON.stringify(next) !== JSON.stringify(hs.pinFound ?? null)) { hs.pinFound = next; changed = true; }
  const line = hs.puttLine;
  if (tray && line?.edited && !placed(hs.pinMark) && (line.pinSource === 'default' || line.pinSource === 'bend')
    && (line.pinSource !== 'bend' || line.pin?.lat !== next.lat || line.pin?.lon !== next.lon)) {
    line.pin = ll(next);
    line.pinSource = 'bend';
    setFigures(hs, { pin: line.pin, putts: line.putts });
    changed = true;
  }
  return changed;
}

// Importing a backup replaces a round with the file's copy. A putt tray on
// the phone is kept when the file's hole has none and the same putt count
// (an older backup from before the tray was edited), so import never loses it.
export function mergeImportedRound(have, incoming) {
  if (!have?.holes || !incoming?.holes) return incoming;
  const out = { ...incoming, holes: { ...incoming.holes } };
  for (const [n, hs] of Object.entries(have.holes)) {
    const inc = out.holes[n];
    if (!hs?.puttLine || !inc || inc.puttLine) continue;
    if ((inc.putts ?? null) !== (hs.putts ?? null)) continue;
    out.holes[n] = { ...inc, puttLine: hs.puttLine,
      ...(hs.puttLine.edited && hs.firstPutt != null && inc.firstPutt == null ? { firstPutt: hs.firstPutt } : {}),
      ...(hs.puttLine.edited && hs.firstPuttLeave != null && inc.firstPuttLeave == null ? { firstPuttLeave: hs.firstPuttLeave } : {}),
      ...(hs.puttLine.edited && hs.firstPuttLong != null && inc.firstPuttLong == null ? { firstPuttLong: hs.firstPuttLong } : {}) };
    if (hs.puttLine.edited) delete out.holes[n].puttsAuto;
  }
  return out;
}

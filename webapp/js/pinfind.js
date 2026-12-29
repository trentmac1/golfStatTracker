// The pin without a press: where the player bent down to take the ball out
// of the hole (app 0.36.0, 29 Dec 2026; docs/plan/pin-finding.md). A double
// press there still marks it for certain, and a drag in the putt tray wins
// over both (puttline.js).
//
// The tracker writes which way up the thigh was every second. Bending for the
// ball leans it 6 to 24 degrees further from how it stood over the putt, for
// a second or two, mostly 4 to 11 s after the hole's last putt. Alone that
// says little: one 7 s window in six on a green has a lean as big. After the
// last putt, on the green, the first clear one is the ball.
//
// The numbers are from the 11 pins Trent pressed on 18, 26 and 28 Dec, and
// the pins he placed by hand.
import { tiltDeg, inRide, CART } from './capturelog.js';
import { greenPlace } from './shortgame.js';
import { holeFor as roundHole } from './stats.js';

export const BEND = {
  // Degrees further over than the seconds around it: enough to be a bend, and
  // a clear one, which goes before a slighter one that came earlier.
  lean: 6, clear: 8,
  // The seconds around it: this far off either side, and how many it takes.
  nearMs: 1500, farMs: 6500, around: 5,
  // Reading a putt or marking the ball is a crouch, the thigh near level.
  // Nothing this close to one is a bend: going down and getting up lean too.
  crouchMs: 3000,
  // The GPS trails him by a second or three while he walks, and he stays by
  // the hole about this long: where it has him this much later is the cup.
  // Between two positions, neither further off than gapMs.
  lagMs: 3000, gapMs: 12000,
  // How long after the hole's first putt (or a chip), and after a later one.
  // It takes a while to walk after a first putt; later ones are short, and a
  // lean long after one is something else (a wedge left by the green).
  first: [3000, 25000], later: [500, 15000],
  edgeM: 3,   // on the green, or no further off it than this
};

// The index of the first of them (in order) later than ms on the tracker's clock.
function firstAfter(list, ms) {
  let lo = 0, hi = list.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (list[m].deviceMs <= ms) lo = m + 1; else hi = m; }
  return lo;
}

// The bends after a chip or putt. sessions: the round's (capturelog.js
// sessions()). Returns a function that takes one of their stroke records
// (with its logId) and gives [{ time, after, lean, lat, lon }] in order: ms,
// ms after the stroke, degrees, and where the tracker had the player. Asked
// only about the strokes that count: a round has up to 2,500 candidates.
//
// The lean is from how the thigh was over the ball (the record's gravity), so
// it doesn't matter how the tracker sits in the pocket that day, nor whether
// it has moved since. The last few seconds of the log wait for the ones after.
export function bendFinder(sessions, R = BEND) {
  const longest = Math.max(R.first[1], R.later[1]);
  const byTime = (a, b) => a.deviceMs - b.deviceMs;
  const ready = new Map();   // session -> its seconds and its fixes, in order
  const read = (s) => {
    if (!ready.has(s)) {
      ready.set(s, { secs: (s.tracks ?? []).flatMap((k) => k.seconds ?? []).sort(byTime),
        fixes: [...s.tracks ?? [], ...s.strokes ?? [], ...s.rejects ?? [], ...s.swings ?? [], ...s.labels ?? []].filter((r) => r.pos && r.deviceMs != null).sort(byTime) });
    }
    return ready.get(s);
  };
  const place = (fixes, ms) => {
    const i = firstAfter(fixes, ms), a = fixes[i - 1], b = fixes[i];
    if (!a || !b || ms - a.deviceMs > R.gapMs || b.deviceMs - ms > R.gapMs) return null;
    const k = (ms - a.deviceMs) / (b.deviceMs - a.deviceMs);
    return { lat: a.pos.lat + k * (b.pos.lat - a.pos.lat), lon: a.pos.lon + k * (b.pos.lon - a.pos.lon) };
  };
  return (c) => {
    const s = sessions.find((z) => z.logId === c.logId && (z.strokes ?? []).some((k) => k.seq === c.seq));
    if (!s) return [];
    const { secs, fixes } = read(s), end = secs.at(-1)?.deviceMs;
    const near = [];   // the seconds round it, each with how far over he was
    for (let i = firstAfter(secs, c.deviceMs - R.farMs); i < secs.length && secs[i].deviceMs <= c.deviceMs + longest + R.farMs; i++) {
      const tilt = tiltDeg(secs[i].gravity, c.gravity);
      if (tilt != null) near.push({ ms: secs[i].deviceMs, tilt });
    }
    const out = [];
    for (const x of near) {
      const after = x.ms - c.deviceMs, off = (y) => Math.abs(y.ms - x.ms);
      if (after <= 0 || after > longest || end - x.ms < R.farMs || inRide(x.ms, s.rides)) continue;
      if (near.some((y) => y.tilt >= CART.seated && off(y) <= R.crouchMs)) continue;
      const around = near.filter((y) => off(y) > R.nearMs && off(y) <= R.farMs).map((y) => y.tilt).sort((a, b) => a - b);
      const lean = around.length >= R.around ? x.tilt - around[(around.length - 1) >> 1] : 0;
      const at = lean >= R.lean ? place(fixes, x.ms + R.lagMs) : null;
      if (at) out.push({ time: c.time * 1000 + after, after, lean, ...at });
    }
    return out;
  };
}

// The pin on each hole. putts: { hole: [{ time, c }] } felt there, in order;
// chips: [{ hole, time, c }]; c: its stroke record; bends(c): the bends after
// it (bendFinder). A hole's last putt with a bend after it gives the pin: what
// was felt after that wasn't the ball going in (28 Dec, hole 9: a stroke on
// the way off the green). With no putt felt, a chip left close does, but only
// by a clear bend on the green itself (26 Dec, hole 6: a lean at its edge on
// the way to the ball).
// Returns { hole: { lat, lon, time, logId } }.
export function foundPins(course, { putts = {}, chips = [] }, bends, R = BEND) {
  const out = {}, chipsOn = {};
  for (const c of chips) (chipsOn[c.hole] ??= []).push(c);
  for (const hole of new Set([...Object.keys(putts), ...Object.keys(chipsOn)])) {
    const felt = putts[hole] ?? [], from = felt.length ? felt : chipsOn[hole] ?? [];
    const ch = roundHole(course, Number(hole));
    from.forEach((p, i) => {
      const [least, most] = felt.length && i > 0 ? R.later : R.first, next = from[i + 1]?.time ?? Infinity;
      const here = bends(p.c).filter((b) => {
        if (b.after < least || b.after > most || b.time > next) return false;
        const g = greenPlace(ch, b);
        return g && (g.inside || (felt.length && g.edge <= R.edgeM));
      });
      const b = here.find((x) => x.lean >= R.clear) ?? (felt.length ? here[0] : null);
      if (b) out[hole] = { lat: b.lat, lon: b.lon, time: b.time, ...(p.c.logId != null ? { logId: p.c.logId } : {}) };
    });
  }
  return out;
}

// The tracker's capture log (Phase 3 training data): record format, chunk
// reassembly for sync, grouping into sessions, and the JSON export.
// Format: docs/ble-protocol.md, "Capture log" and "Sync".

export const KIND = { logStart: 1, sessionStart: 2, sessionEnd: 3, swing: 4, label: 5, reject: 6, stream: 7, track: 8, stroke: 9, pad: 0xfe };
export const KIND_NAME = { 1: 'log-start', 2: 'session-start', 3: 'session-end', 4: 'swing', 5: 'label', 6: 'reject', 7: 'stream', 8: 'track', 9: 'stroke' };
// Reject reasons (firmware 0.4.0).
export const REJECT = { noImpact: 1, noBuildup: 2, moving: 4 };
export const GYRO_DPS_PER_LSB = 0.07;
export const ACC_G_PER_LSB = 0.000488;
const HEADER = 8, CTX = 20;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
// A vector scaled to length 1, or null if it's too short to say (under 0.3).
const unit = (v) => { const l = v ? Math.hypot(...v) : 0; return l >= 0.3 ? v.map((x) => x / l) : null; };

export function crc16(bytes, start = 0, end = bytes.length, crc = 0xffff) {
  for (let i = start; i < end; i++) {
    crc ^= bytes[i] << 8;
    for (let k = 0; k < 8; k++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}

function context(dv, o) {
  const fix = !!(dv.getUint8(o + 19) & 1);
  const lat = dv.getInt32(o + 8, true) / 1e7, lon = dv.getInt32(o + 12, true) / 1e7;
  const hdop = dv.getUint16(o + 16, true);
  const flags = dv.getUint8(o + 19);
  return {
    time: dv.getUint32(o, true) || null,          // Unix seconds
    deviceMs: dv.getUint32(o + 4, true),
    pos: fix && (lat || lon) ? { lat, lon } : null,
    hdop: hdop === 0xffff ? null : hdop / 100,
    sats: dv.getUint8(o + 18),
    gpsTime: !!(flags & 2),
    lowBattery: !!(flags & 4),
    double: !!(flags & 16),                       // labels: a double press (firmware 0.4.0)
  };
}

// One record (Uint8Array, header included) -> object. `full` also decodes the
// swing's IMU and envelope arrays.
export function decodeRecord(bytes, { full = false } = {}) {
  if (bytes.length < HEADER) throw new Error('Record too short');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const kind = dv.getUint8(0), len = dv.getUint16(2, true), seq = dv.getUint16(4, true);
  if (len !== bytes.length) throw new Error(`Record ${seq} is ${bytes.length} bytes, header says ${len}`);
  const r = { kind, type: KIND_NAME[kind] ?? `kind-${kind}`, version: dv.getUint8(1), seq, len,
    crcOk: crc16(bytes, HEADER) === dv.getUint16(6, true) };
  if (!r.crcOk) return r;
  const b = HEADER;
  if (kind === KIND.logStart) {
    r.logId = dv.getUint32(b, true);
    r.created = dv.getUint32(b + 4, true) || null;
    r.firmware = `${dv.getUint8(b + 8)}.${dv.getUint8(b + 9)}.${dv.getUint8(b + 10)}`;
    r.protocol = dv.getUint8(b + 11);
    return r;
  }
  Object.assign(r, context(dv, b));
  const x = b + CTX;
  if (kind === KIND.sessionStart || kind === KIND.sessionEnd) {
    r.trigger = dv.getUint16(x, true);
    r.soundGate = dv.getUint16(x + 2, true);       // 0 = off (and before firmware 0.3.0)
  } else if (kind === KIND.label) {
    const ref = dv.getUint16(x, true), gap = dv.getUint16(x + 2, true);
    r.refSeq = ref === 0xffff ? null : ref;
    r.gapMs = gap === 0xffff ? null : gap;
  } else if (kind === KIND.reject) {
    r.peakGyro = dv.getUint16(x, true);
    r.impactLevel = dv.getUint16(x + 2, true);
    r.lowImpact = dv.getUint16(x + 4, true);
    r.audioPeak = dv.getUint16(x + 6, true);
    r.buildup = dv.getUint16(x + 8, true);
    r.still = dv.getUint16(x + 10, true);
    r.jolt = dv.getUint16(x + 12, true) / 100;
    r.impactMs = dv.getInt16(x + 14, true);
    r.reasons = dv.getUint8(x + 16);
    r.trigger = dv.getUint16(x + 18, true);
    // Firmware 0.4.2: the downswing turn (turnDeg), degrees × 10; 0x8000 = unknown.
    if (len >= HEADER + CTX + 22) { const t = dv.getInt16(x + 20, true); r.turn = t === -32768 ? null : t / 10; }
  } else if (kind === KIND.stream) {
    // Firmware 0.6.0, a practice recording: about a second of the IMU at a
    // quarter rate (each sample the mean of `decim` in a row) and the sound
    // levels (√ of the peak of each bin, high band then low band).
    r.firstIndex = dv.getUint32(x, true);
    r.imuRateHz = dv.getUint16(x + 4, true) / 100;         // the IMU's own rate
    r.decim = dv.getUint8(x + 6);
    r.imuCount = dv.getUint8(x + 7);
    r.bins = dv.getUint8(x + 8);
    const f = dv.getUint8(x + 9);
    r.flags = { imuOverrun: !!(f & 1), audioMissing: !!(f & 2) };
    r.dropped = dv.getUint16(x + 10, true);                // seconds lost since start-up
    r.durationMs = (r.imuCount * r.decim * 1000) / r.imuRateHz;
    if (full) {
      const at = x + 12;
      r.imu = [];
      for (let i = 0; i < r.imuCount; i++) {
        const o = at + i * 12;
        r.imu.push([0, 2, 4, 6, 8, 10].map((k) => dv.getInt16(o + k, true)));
      }
      const s0 = at + r.imuCount * 12;
      r.high = Array.from(bytes.subarray(s0, s0 + r.bins));
      r.low = Array.from(bytes.subarray(s0 + r.bins, s0 + 2 * r.bins));
    }
  } else if (kind === KIND.stroke) {
    // Firmware 0.7.0: a chip or putt candidate (firmware/src/stroke.h). The
    // context's time and position are at the turn's peak.
    r.peak = dv.getUint16(x, true) / 10;                   // deg/s, turn about the vertical
    r.area = dv.getInt16(x + 2, true) / 10;                // degrees turned over half the peak
    r.durMs = dv.getUint16(x + 4, true);
    r.pre = dv.getUint8(x + 6) / 4;                        // deg/s, median |gyro| before (stillness)
    r.post = dv.getUint8(x + 7) / 4;
    r.high = dv.getUint8(x + 8);                           // √ of the loudest sound, high band
    r.low = dv.getUint8(x + 9);
    r.gravity = [dv.getInt8(x + 10) / 100, dv.getInt8(x + 11) / 100, dv.getInt8(x + 12) / 100];
    r.other = dv.getUint8(x + 13);
    r.neg = dv.getUint8(x + 14);
    r.inRecording = !!(dv.getUint8(x + 15) & 1);
  } else if (kind === KIND.track) {
    // Firmware 0.6.0, every round: a summary of each second (see TRACK_COLUMNS).
    const speed = dv.getUint16(x, true);
    r.speed = speed === 0xffff ? null : speed / 100;       // m/s when the record was started
    r.entries = dv.getUint8(x + 2);
    const size = dv.getUint8(x + 3);
    r.secondMs = dv.getUint16(x + 4, true);
    r.seconds = [];
    for (let i = 0; i < r.entries; i++) {
      const o = x + 8 + i * size;
      r.seconds.push({
        deviceMs: r.deviceMs + i * r.secondMs,
        gyroPeak: dv.getUint16(o, true),                   // deg/s
        gyroMean: dv.getUint16(o + 2, true) / 4,           // deg/s
        accelSd: dv.getUint8(o + 4) / 100,                 // g, spread of |acceleration|
        jolts: dv.getUint8(o + 5),                         // times |acceleration| left 1 g by over 0.25 g
        gravity: [dv.getInt8(o + 6) / 100, dv.getInt8(o + 7) / 100, dv.getInt8(o + 8) / 100],   // g, which way up
        turn: dv.getInt8(o + 9),                           // degrees about the vertical
        high: dv.getUint8(o + 10) ** 2, low: dv.getUint8(o + 11) ** 2,   // loudest level, each band
      });
    }
  } else if (kind === KIND.swing) {
    r.peakGyro = dv.getUint16(x, true);
    r.trigger = dv.getUint16(x + 2, true);
    r.imuCount = dv.getUint16(x + 4, true);
    r.imuPeakIndex = dv.getUint16(x + 6, true);
    r.imuRateHz = dv.getUint16(x + 8, true) / 100;
    r.envCount = dv.getUint16(x + 10, true);
    r.envStartMs = dv.getInt16(x + 12, true);
    r.envRateHz = dv.getUint16(x + 14, true) / 10;
    const f = dv.getUint8(x + 16);
    r.flags = { imuOverrun: !!(f & 1), audioMissing: !!(f & 2), imuMissing: !!(f & 4), buttonNear: !!(f & 8) };
    r.audioPeak = dv.getUint16(x + 18, true);
    const imp = dv.getUint8(x + 17);               // firmware 0.3.0+: √ of the loudest level near the peak
    r.impactLevel = imp ? imp * imp : null;
    const imuAt = x + 20, envAt = imuAt + r.imuCount * 12;
    if (envAt + r.envCount > bytes.length) { r.crcOk = false; r.error = 'Swing record is cut short'; return r; }
    if (full) {
      r.imu = [];
      for (let i = 0; i < r.imuCount; i++) {
        const row = [];
        for (let k = 0; k < 6; k++) row.push(dv.getInt16(imuAt + i * 12 + k * 2, true));
        r.imu.push(row);
      }
      r.env = Array.from(bytes.subarray(envAt, envAt + r.envCount));
    }
    // Low band (firmware 0.3.3): count, start, rate, impact, then √ values.
    const lowAt = envAt + r.envCount;
    if (lowAt + 8 <= bytes.length) {
      const n = dv.getUint16(lowAt, true);
      if (n && lowAt + 8 + n <= bytes.length) {
        r.lowCount = n;
        r.lowStartMs = dv.getInt16(lowAt + 2, true);
        r.lowRateHz = dv.getUint16(lowAt + 4, true) / 10;
        r.lowImpact = dv.getUint16(lowAt + 6, true);
        if (full) r.low = Array.from(bytes.subarray(lowAt + 8, lowAt + 8 + n));
      }
    }
  }
  return r;
}

// Gyro magnitude (deg/s) and envelope (0–65535) for drawing a swing.
export function swingTraces(bytes) {
  const r = decodeRecord(bytes, { full: true });
  if (!r.imu) return null;
  const gyro = r.imu.map(([x, y, z]) => Math.hypot(x, y, z) * GYRO_DPS_PER_LSB);
  const env = r.env.map((v) => v * v);
  return { gyro, env, record: r };
}

// Impact timing for a quick look on the phone: the loudest envelope moment
// relative to the peak rotation. The real detector comes from Phase 4.
export function impactOffsetMs(bytes) {
  const t = swingTraces(bytes);
  if (!t || !t.env.length) return null;
  let best = 0;
  for (let i = 1; i < t.env.length; i++) if (t.env[i] > t.env[best]) best = i;
  if (t.env[best] < 400) return null;     // nothing much heard
  return Math.round(t.record.envStartMs + (best * 1000) / t.record.envRateHz);
}

// Rebuilds records from Data notifications: [seq u16][offset u16][bytes].
// A single 0xFF byte ends the sync.
export class Reassembler {
  constructor(onRecord) { this.onRecord = onRecord; this.cur = null; this.done = false; this.errors = 0; }

  push(dv) {
    if (dv.byteLength === 1 && dv.getUint8(0) === 0xff) { this.done = true; this.cur = null; return 'end'; }
    if (dv.byteLength < 5) { this.errors++; return 'bad'; }
    const seq = dv.getUint16(0, true), off = dv.getUint16(2, true);
    const data = new Uint8Array(dv.buffer, dv.byteOffset + 4, dv.byteLength - 4);
    if (off === 0) {
      if (data.length < HEADER) { this.errors++; return 'bad'; }
      const len = data[2] | (data[3] << 8);
      if (len < HEADER) { this.errors++; return 'bad'; }
      this.cur = { seq, len, bytes: new Uint8Array(len), got: 0 };
    } else if (!this.cur || this.cur.seq !== seq || this.cur.got !== off) {
      this.errors++; this.cur = null; return 'bad';     // lost a chunk: this record comes again next sync
    }
    const c = this.cur;
    const n = Math.min(data.length, c.len - off);
    c.bytes.set(data.subarray(0, n), off);
    c.got = off + n;
    if (c.got >= c.len) { this.cur = null; this.onRecord(c.bytes); return 'record'; }
    return 'chunk';
  }
}

// Splits a record into Data notifications (used by the pretend tracker and tests).
export function chunkRecord(bytes, seq, payload = 182) {
  const per = (payload - 4) & ~3;
  const out = [];
  for (let off = 0; off < bytes.length; off += per) {
    const n = Math.min(per, bytes.length - off);
    const dv = new DataView(new ArrayBuffer(4 + n));
    dv.setUint16(0, seq, true); dv.setUint16(2, off, true);
    new Uint8Array(dv.buffer, 4).set(bytes.subarray(off, off + n));
    out.push(dv);
  }
  return out;
}

// ---------- building records (pretend tracker, tests) ----------
function finish(kind, seq, body) {
  const len = (HEADER + body.length + 3) & ~3;
  const out = new Uint8Array(len).fill(0xff);
  out.set(body, HEADER);
  const dv = new DataView(out.buffer);
  dv.setUint8(0, kind); dv.setUint8(1, 1); dv.setUint16(2, len, true); dv.setUint16(4, seq, true);
  dv.setUint16(6, crc16(out, HEADER), true);
  return out;
}

function ctxBytes(c) {
  const b = new Uint8Array(CTX), dv = new DataView(b.buffer);
  dv.setUint32(0, c.time ?? 0, true); dv.setUint32(4, c.deviceMs ?? 0, true);
  dv.setInt32(8, c.pos ? Math.round(c.pos.lat * 1e7) : 0, true);
  dv.setInt32(12, c.pos ? Math.round(c.pos.lon * 1e7) : 0, true);
  dv.setUint16(16, c.hdop == null ? 0xffff : Math.round(c.hdop * 100), true);
  dv.setUint8(18, c.sats ?? 0);
  dv.setUint8(19, (c.pos ? 1 : 0) | (c.time ? 2 : 0) | 8 | (c.double ? 16 : 0));
  return b;
}

export function encodeLogStart(seq, logId, created = 0) {
  const b = new Uint8Array(12), dv = new DataView(b.buffer);
  dv.setUint32(0, logId, true); dv.setUint32(4, created, true);
  b.set([0, 2, 0, 1], 8);
  return finish(KIND.logStart, seq, b);
}

export function encodeSession(seq, start, ctx, trigger = 150, soundGate = 0) {
  const b = new Uint8Array(CTX + 4);
  b.set(ctxBytes(ctx));
  new DataView(b.buffer).setUint16(CTX, trigger, true);
  new DataView(b.buffer).setUint16(CTX + 2, soundGate, true);
  return finish(start ? KIND.sessionStart : KIND.sessionEnd, seq, b);
}

export function encodeLabel(seq, ctx, refSeq = null, gapMs = null) {
  const b = new Uint8Array(CTX + 4), dv = new DataView(b.buffer);
  b.set(ctxBytes(ctx));
  dv.setUint16(CTX, refSeq ?? 0xffff, true); dv.setUint16(CTX + 2, gapMs ?? 0xffff, true);
  return finish(KIND.label, seq, b);
}

// A made-up swing: rotation peaking at sample 312, a click `impactMs` after it.
// `turn`: the rotation is about the vertical (+1 a right-hander's downswing,
// −1 the other way) instead of across it. `lowImpact`: adds a low band whose
// level at the strike is that (a thud when it's over the click's 40000).
// `still`: the rotation before it (deg/s; 20 is not quite still). `up`:
// which way gravity is on the tracker's axes (a unit vector, z by default;
// another way is the tracker sitting differently, as when seated).
export function encodeSwing(seq, ctx, { peak = 900, trigger = 150, impactMs = 20, loud = true, turn = 0, lowImpact = null, still = 20, up = [0, 0, 1] } = {}) {
  const count = 416, envCount = 2000, lowCount = lowImpact == null ? 0 : 500;
  const b = new Uint8Array(CTX + 20 + count * 12 + envCount + (lowCount ? 8 + lowCount : 0)), dv = new DataView(b.buffer);
  b.set(ctxBytes(ctx));
  const x = CTX;
  dv.setUint16(x, peak, true); dv.setUint16(x + 2, trigger, true);
  dv.setUint16(x + 4, count, true); dv.setUint16(x + 6, 312, true);
  dv.setUint16(x + 8, 20800, true); dv.setUint16(x + 10, envCount, true);
  dv.setInt16(x + 12, -1500, true); dv.setUint16(x + 14, 10000, true);
  // A turn about the vertical is about `up`; otherwise across it (x when up is z).
  const ref = Math.abs(up[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const k = ref[0] * up[0] + ref[1] * up[1] + ref[2] * up[2];
  const across = unit(ref.map((v, c) => v - k * up[c]));
  for (let i = 0; i < count; i++) {
    const d = (i - 312) / 12;
    const g = still + (peak - still) * Math.exp(-d * d);
    const o = x + 20 + i * 12;
    for (let c = 0; c < 3; c++) {
      const w = Math.round(((turn ? turn * up[c] : across[c]) * g) / GYRO_DPS_PER_LSB);
      if (w) dv.setInt16(o + c * 2, w, true);
      const a = Math.round(up[c] / ACC_G_PER_LSB);
      if (a) dv.setInt16(o + 6 + c * 2, a, true);
    }
  }
  const e0 = x + 20 + count * 12;
  let audioPeak = 0;
  for (let j = 0; j < envCount; j++) {
    const t = -1500 + j;
    const v = loud && Math.abs(t - impactMs) < 2 ? 40000 : 90 + Math.round(Math.random() * 40);
    audioPeak = Math.max(audioPeak, v);
    b[e0 + j] = Math.min(255, Math.floor(Math.sqrt(v)));
  }
  dv.setUint16(x + 18, audioPeak, true);
  dv.setUint8(x + 17, loud ? 200 : 11);
  if (lowCount) {
    const l0 = e0 + envCount;
    dv.setUint16(l0, lowCount, true); dv.setInt16(l0 + 2, -1500, true);
    dv.setUint16(l0 + 4, 2500, true); dv.setUint16(l0 + 6, lowImpact, true);
    b.fill(10, l0 + 8, l0 + 8 + lowCount);
  }
  return finish(KIND.swing, seq, b);
}

// A made-up round track record (firmware 0.6.0): one summary a second from
// ctx.deviceMs, each { gravity: [gx, gy, gz] g, ... }; speed in m/s.
export function encodeTrack(seq, ctx, seconds, speed = null) {
  const size = 12;
  const b = new Uint8Array(CTX + 8 + seconds.length * size), dv = new DataView(b.buffer);
  b.set(ctxBytes(ctx));
  const x = CTX;
  dv.setUint16(x, speed == null ? 0xffff : Math.round(speed * 100), true);
  dv.setUint8(x + 2, seconds.length); dv.setUint8(x + 3, size); dv.setUint16(x + 4, 1000, true);
  seconds.forEach((e, i) => {
    const o = x + 8 + i * size;
    dv.setUint16(o, e.gyroPeak ?? 30, true); dv.setUint16(o + 2, Math.round((e.gyroMean ?? 8) * 4), true);
    dv.setUint8(o + 4, Math.round((e.accelSd ?? 0.05) * 100)); dv.setUint8(o + 5, e.jolts ?? 0);
    (e.gravity ?? [0, 0, 1]).forEach((g, c) => dv.setInt8(o + 6 + c, Math.round(g * 100)));
    dv.setInt8(o + 9, e.turn ?? 0); dv.setUint8(o + 10, e.high ?? 0); dv.setUint8(o + 11, e.low ?? 0);
  });
  return finish(KIND.track, seq, b);
}

// A made-up chip or putt candidate (firmware 0.7.0), as decodeRecord gives it.
export function encodeStroke(seq, ctx, { peak = 40, area = 20, durMs = 600, pre = 2, post = 2, high = 4, low = 2, gravity = [0, 0, 1], other = 4, neg = 0 } = {}) {
  const b = new Uint8Array(CTX + 16), dv = new DataView(b.buffer);
  b.set(ctxBytes(ctx));
  const x = CTX;
  dv.setUint16(x, Math.round(peak * 10), true); dv.setInt16(x + 2, Math.round(area * 10), true); dv.setUint16(x + 4, durMs, true);
  dv.setUint8(x + 6, Math.round(pre * 4)); dv.setUint8(x + 7, Math.round(post * 4));
  dv.setUint8(x + 8, high); dv.setUint8(x + 9, low);
  gravity.forEach((g, c) => dv.setInt8(x + 10 + c, Math.round(g * 100)));
  dv.setUint8(x + 13, other); dv.setUint8(x + 14, neg); dv.setUint8(x + 15, 0);
  return finish(KIND.stroke, seq, b);
}

// ---------- sessions ----------
// Matching button presses to swings, on the tracker's clock (device_ms; it
// only goes back if the tracker restarted, and then nothing from before
// qualifies).
//
// Reaching into the pocket for the button nearly always saves a snippet of
// its own: a sharp jolt and the button's click, peaking 0.1–0.15 s before the
// press. In the 15 and 16 Oct sessions every real shot was 2.0–4.5 s before
// its press. So a press labels the latest swing whose peak was 1.5–8 s before
// it, and a swing whose peak is under 0.6 s before a press is the press itself
// (`button`), never a shot. A press with nothing in that window is a shot the
// trigger missed. The tracker's own ref_seq (the latest snippet) is kept in
// the export but not used.
export const LABEL_MIN_MS = 1500, LABEL_MAX_MS = 8000, PRESS_SNIPPET_MS = 600;
export function labelTarget(label, swings) {
  let best = null;
  for (const w of swings) {
    if (w.seq > label.seq) continue;
    const gap = label.deviceMs - w.deviceMs;
    if (gap >= LABEL_MIN_MS && gap <= LABEL_MAX_MS && (!best || w.seq > best.seq)) best = w;
  }
  return best ? best.seq : null;
}
export function isPressSnippet(swing, labels) {
  return labels.some((l) => l.seq > swing.seq && l.deviceMs - swing.deviceMs >= 0 && l.deviceMs - swing.deviceMs < PRESS_SNIPPET_MS);
}

// ---------- round mode: which saved swings aren't shots ----------
// The tracker already drops most non-swings (no impact, no build-up, moving
// before, button jolt). These checks run in the app instead, so nothing is
// lost and they can be retuned on data already synced. Only in Round-mode
// sessions. From the 17 Oct round at Pine Rivers (46 saved, 25 shots marked):
// - thud: the low band (firmware 0.3.3) at least as loud as the click at the
//   strike. Shots matched to marked shots: 0.11-0.78; the knock-like ones
//   (sharp jolt, quiet click) 1.0-2.1.
// - jolt: the tracker jumped by at least JOLT_G per sample at the moment of
//   the sound: the knock is the sound. Shots in all sessions: at most 3.7;
//   knocks up to 17.
// - same spot: practice swings that brush the grass sound like a strike, and
//   come seconds to a minute before the shot from the same place. Within
//   SAME_SPOT_MS and SAME_SPOT_M only one is kept: a labelled one, else the
//   loudest strike. (At the range, real shots are this close: use Range mode
//   there.)
//
// Updated 7 Nov 2026 (app 0.8.4), from the 31 Oct, 1 Nov (two nines) and
// 6 Nov tracker rounds, 122 shots:
// - turn: how far the hips turned towards the target through the downswing
//   (turnDeg). A thud with a real golf turn (TURN_SHOT or more) is a shot:
//   drivers and woods often sound like a thud from the pocket (1.0-3.1) and
//   were hidden. Of 29 thud swings that were shots, 21 turned 40° or more.
// - same spot: practice swings before a shot and rehearsals after it come
//   up to about 3 minutes from the same place, so the window is 3 minutes
//   and 15 m (was 60 s and 10 m). A clean strike beats a thud, then the
//   louder wins. Two real shots that close came up once in 122.
//
// Updated 28 Dec 2026 (app 0.35.0), from every shot played on 18, 26 and
// 28 Dec, timed from the raw data (docs/plan/detection-tuning.md):
// - a shot needs a golf turn (golfTurn). The turn is measured round the
//   fastest moment, and on some drives and long irons that comes after the
//   ball has gone, so swungDeg looks for the best 0.27 s up to then too:
//   every full shot turned SWUNG or TURN_SHOT, 75° and up on the shots the
//   fixed window missed, and nothing else saved got past 60°. Walking,
//   handling, a waggle and the club going back in the bag don't turn. Only
//   checked once the session has its up (three clear swings), so a
//   left-hander, or a pocket the turn can't be read from, loses nothing.
// - quiet swings (quietSwing): the tracker drops a swing with too little
//   sound or too sudden a start, but its reject record says how it turned.
export const THUD_RATIO = 1.0, JOLT_G = 8, SAME_SPOT_MS = 180000, SAME_SPOT_M = 15, TURN_SHOT = 40;
export const SWUNG = 68, LOUD_IMPACT = 1000, QUIET_IMPACT = 430, HARD_BUILD = 400;

// Which way gravity pointed at address (g, the tracker's own axes): the mean
// acceleration from 1.4 to 0.7 s before the peak rotation, or the record's
// first quarter second if that's no good. imu: rows of raw
// [gx, gy, gz, ax, ay, az] counts.
export function addressGravity(imu, peakIndex) {
  if (!imu?.length || peakIndex == null) return null;
  const mean = (a, b) => {
    const s = [0, 0, 0];
    let n = 0;
    for (let i = Math.max(0, a); i < Math.min(imu.length, b); i++) { s[0] += imu[i][3]; s[1] += imu[i][4]; s[2] += imu[i][5]; n++; }
    return n ? s.map((v) => (v / n) * ACC_G_PER_LSB) : [0, 0, 0];
  };
  let g = mean(peakIndex - 300, Math.max(1, peakIndex - 150));
  if (Math.hypot(...g) < 0.3) g = mean(0, 50);
  return Math.hypot(...g) < 0.3 ? null : g;
}

// Degrees the tracker turned about the vertical through the downswing (from
// 0.2 s before the peak rotation to 0.07 s after), with gravity taken at
// address (addressGravity). The dot product doesn't depend on how the
// tracker sits in the pocket. Positive is a right-hander's downswing (hips
// turning towards the target): real shots 44-115°, walking and handling
// around 0. A left-hander's would be negative.
export function turnDeg(imu, peakIndex, rateHz = 208) {
  const g = addressGravity(imu, peakIndex);
  if (!g) return null;
  const len = Math.hypot(...g);
  const u = g.map((v) => v / len);
  let sum = 0;
  for (let i = Math.max(0, peakIndex - 40); i < Math.min(imu.length, peakIndex + 15); i++) {
    sum += (imu[i][0] * u[0] + imu[i][1] * u[1] + imu[i][2] * u[2]) * GYRO_DPS_PER_LSB;
  }
  return sum / rateHz;
}

// The most it turned about the vertical in any window that long ending from
// 0.55 s before the peak rotation to 0.07 s after it (app 0.35.0). In a hard
// swing the leg can turn fastest in the follow-through, and then turnDeg's
// window starts after the downswing (18 Dec: seven full shots turned 11-34°
// by it, 75-112° here).
export function swungDeg(imu, peakIndex, rateHz = 208) {
  const g = addressGravity(imu, peakIndex);
  if (!g) return null;
  const len = Math.hypot(...g), u = g.map((v) => v / len);
  const sum = [0];
  for (const r of imu) sum.push(sum[sum.length - 1] + (r[0] * u[0] + r[1] * u[1] + r[2] * u[2]) * GYRO_DPS_PER_LSB);
  let best = null;
  for (let end = Math.max(55, peakIndex - 115); end <= Math.min(imu.length, peakIndex + 15); end++) {
    const t = sum[end] - sum[end - 55];
    if (best == null || t > best) best = t;
  }
  return best == null ? null : best / rateHz;
}
const shapes = new WeakMap();
export function swingShape(bytes) {
  if (shapes.has(bytes)) return shapes.get(bytes);
  const r = decodeRecord(bytes, { full: true });
  const hz = r.imuRateHz || 208;
  const g = (r.imu ?? []).map(([x, y, z]) => Math.hypot(x, y, z) * GYRO_DPS_PER_LSB);
  const pk = r.imuPeakIndex ?? 0;
  const mean = (a, b) => { const v = g.slice(Math.max(0, a), Math.max(0, b)); return v.length ? v.reduce((t, x) => t + x, 0) / v.length : 0; };
  // Loudest moment near the peak, and how hard the tracker jumped then.
  let jolt = null, loudMs = null;
  if (r.env && r.imu) {
    let best = -1, bi = -1;
    r.env.forEach((v, j) => {
      const t = r.envStartMs + (j * 1000) / r.envRateHz;
      if (t >= -400 && t <= 250 && v > best) { best = v; bi = j; }
    });
    if (bi >= 0) {
      loudMs = r.envStartMs + (bi * 1000) / r.envRateHz;
      const si = pk + Math.round((loudMs * hz) / 1000);
      jolt = 0;
      for (let k = Math.max(1, si - 3); k <= Math.min(r.imu.length - 1, si + 3); k++) {
        const d = [3, 4, 5].map((c) => (r.imu[k][c] - r.imu[k - 1][c]) * ACC_G_PER_LSB);
        jolt = Math.max(jolt, Math.hypot(...d));
      }
    }
  }
  const thud = r.impactLevel && r.lowImpact != null ? r.lowImpact / r.impactLevel : null;
  const out = { still: mean(pk - 312, pk - 208), build: mean(pk - 62, pk), jolt, thud, impact: r.impactLevel ?? r.audioPeak ?? 0,
    turn: turnDeg(r.imu, pk, hz), swung: swungDeg(r.imu, pk, hz), gravity: addressGravity(r.imu, pk) };
  shapes.set(bytes, out);
  return out;
}
function metres(a, b) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
// ---------- round mode: sitting in a cart ----------
// Added 26 Dec 2026 (app 0.34.0), from the 26 Dec round at Wantima in a cart
// (and the 18 Dec round at Keperra, walked, to check against). The tracker
// lies along the thigh in the front trouser pocket, so which way gravity
// pulls on it says how the thigh lies: about vertical standing, walking or
// over a putt; about level sitting down. In a cart nearly every false shot
// was sitting in it, or getting in or out. Details: docs/plan/cart-rounds.md.
// - up: the tracker's own "up" in the pocket, from the session's clear golf
//   swings (a downswing turn of TURN_SHOT or more after standing still at
//   address): the way gravity pointed at address. Needs CART.clear of them.
// - tilt: how far the thigh leaned from up. Every shot kept on 26 and 18 Dec
//   was addressed at 28° or less (a bunker shot); swings saved while sitting
//   in the cart, 47-83°.
// - rides: sitting (CART.seated or more) for CART.minMs or longer while the
//   cart moved (CART.rideM between fixes, or a speed of CART.rideSpeed).
//   Every false swing next to a ride came within CART.beforeMs before sitting
//   down or CART.afterMs after getting up (0-6 s); the closest real shot was
//   14 s. Crouching to read a putt or pick up a ball (6-24 s, 0-12 m, under
//   1.5 m/s) isn't a ride.
export const CART = { seated: 45, clear: 3, clearStill: 20, agree: 30, minMs: 6000, gapMs: 3000, rideM: 15, rideSpeed: 2.5, fixMs: 4000, beforeMs: 4000, afterMs: 8000 };

// Degrees between gravity g and the axis `up` (either way along it: the
// tracker can be upside down in the pocket), or null. Neither has to be
// exactly 1 long: a record's gravity is 0.98-1.02 g, and that alone would read
// as 11 degrees.
export function tiltDeg(g, up) {
  const n = unit(g), u = unit(up);
  if (!n || !u) return null;
  return (Math.acos(Math.min(1, Math.abs(dot(n, u)))) * 180) / Math.PI;
}

// A clear golf swing: a downswing turn after standing still at address.
// Practice swings look the same; bumps, knocks and handling don't.
export function clearSwing(sh) {
  return sh.turn != null && sh.turn >= TURN_SHOT && sh.still <= CART.clearStill;
}
// The hips turned as they do in a golf shot. A reject record has no motion to
// look through, so there a long hard build-up stands in for a turn its window
// missed: 419 and 434 deg/s on two drives of 18 Dec, 381 at most on anything
// else that started still.
export function golfTurn(sh) {
  return (sh.turn != null && sh.turn >= TURN_SHOT) || (sh.swung !== undefined ? (sh.swung ?? 0) >= SWUNG : sh.build >= HARD_BUILD);
}

// Some of a golf turn (or, with no motion to look through, nearly as hard a
// build-up): worth asking about, on a ? pin, when it isn't counted as a shot.
export const MAYBE = { turn: 25, swung: 45, build: 300 };
export function maybeGolf(sh) {
  return (sh.turn ?? 0) >= MAYBE.turn || (sh.swung !== undefined ? (sh.swung ?? 0) >= MAYBE.swung : sh.build >= MAYBE.build);
}

// A reject record's shape, as swingShape() gives a swing's (no motion, so
// nothing about how the tracker sat).
export function rejectShape(j) {
  return { still: j.still, build: j.buildup, jolt: j.jolt, thud: j.impactLevel ? (j.lowImpact ?? 0) / j.impactLevel : null,
    impact: j.impactLevel ?? 0, turn: j.turn ?? null, gravity: null };
}
// A golf swing the tracker dropped: one that failed only the sound gate, with
// some strike heard (QUIET_IMPACT), or only the build-up rule, and that was a
// clear golf swing or a very hard one. On 18, 26 and 28 Dec all but one of
// these were shots (or a practice swing beside one); practice swings alone
// were 416 or quieter, real ones 444 and up.
export function quietSwing(j) {
  if (j.reasons === REJECT.noImpact ? !(j.impactLevel >= QUIET_IMPACT) : j.reasons !== REJECT.noBuildup) return false;
  const sh = rejectShape(j);
  return clearSwing(sh) || sh.build >= HARD_BUILD;
}
// The shape of a saved swing or a reject record, or null.
export const shapeOf = (w) => (w.bytes ? swingShape(w.bytes) : w.kind === KIND.reject ? rejectShape(w) : null);

// The tracker's "up" in the pocket (a unit vector on its own axes) from
// swings (decoded records with bytes), or null with fewer than CART.clear
// clear swings that agree. The main axis of their address gravity, so a
// tracker turned over in the pocket halfway through still counts, then
// again without any more than CART.agree degrees off it.
export function uprightAxis(swings) {
  const gs = [];
  for (const w of swings) {
    if (!w.bytes) continue;
    const sh = swingShape(w.bytes);
    const n = clearSwing(sh) ? unit(sh.gravity) : null;
    if (n) gs.push(n);
  }
  const axis = (list) => {
    if (list.length < CART.clear) return null;
    const m = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (const n of list) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) m[i][j] += n[i] * n[j];
    let k = 0;
    for (let i = 1; i < 3; i++) if (m[i][i] > m[k][k]) k = i;
    let v = [m[0][k], m[1][k], m[2][k]];
    for (let it = 0; it < 40; it++) {
      const next = unit(m.map((row) => dot(row, v)));
      if (!next) return null;
      v = next;
    }
    // Pointing the way most of them did (for reading the export).
    return list.reduce((t, n) => t + dot(n, v), 0) < 0 ? v.map((x) => -x) : v;
  };
  const first = axis(gs);
  return first && axis(gs.filter((n) => tiltDeg(n, first) <= CART.agree));
}

// Rides in a cart from the session's track records (decoded, one a second
// of summaries, a fix every 8 s): [{ from, to, moved, speed }], device ms.
export function cartRides(tracks, up) {
  if (!up || !tracks?.length) return [];
  const spans = [];
  let cur = null;
  for (const k of tracks) {
    for (const e of k.seconds ?? []) {
      const t = tiltDeg(e.gravity, up);
      if (t == null || t < CART.seated) continue;
      if (cur && e.deviceMs - cur.to <= CART.gapMs) cur.to = e.deviceMs + 1000;
      else spans.push((cur = { from: e.deviceMs, to: e.deviceMs + 1000 }));
    }
  }
  const fixes = tracks.filter((k) => k.pos).sort((a, b) => a.deviceMs - b.deviceMs);
  const out = [];
  for (const x of spans) {
    if (x.to - x.from < CART.minMs) continue;
    const near = fixes.filter((k) => k.deviceMs >= x.from - CART.fixMs && k.deviceMs <= x.to + CART.fixMs);
    const speed = Math.max(0, ...near.map((k) => k.speed ?? 0));
    const moved = near.length > 1 ? metres(near[0].pos, near.at(-1).pos) : 0;
    if (moved >= CART.rideM || speed >= CART.rideSpeed) out.push({ from: x.from, to: x.to, moved: Math.round(moved), speed });
  }
  return out;
}

// Around a ride (getting in, riding, getting out), on the session's clock.
export const inRide = (deviceMs, rides) => !!rides?.some((r) => deviceMs >= r.from - CART.beforeMs && deviceMs <= r.to + CART.afterMs);

// Sitting (or crouching) when the swing started: no golf shot is played so.
export const seatedSwing = (sh, up) => !!up && (tiltDeg(sh.gravity, up) ?? 0) >= CART.seated;

// Map seq -> reason ('cart' | 'thud' | 'jolt' | 'no turn' | 'same spot') for
// swings that aren't shots. swings: saved swings, and rejects that were golf
// swings (quietSwing). up, rides: the session's (sessions()); without them
// the cart and turn checks are off.
//
// Same spot, from 26 Dec 2026: a clear golf swing beats one without a golf
// turn (a waggle, a knock, the club going back in the bag), after a
// labelled one. At 7 of the 33 shots kept on 26 Dec (5 of 35 on 18 Dec) the
// swing chosen had no golf turn, and the real one beside it was quieter or
// sounded like a thud. From 28 Dec, then one loud enough for the tracker's
// sound gate beats a quiet one (a practice swing that brushed the grass),
// before a clean strike beats a thud.
export function notShots(swings, labelled = new Map(), { up = null, rides = [] } = {}) {
  const out = new Map();
  for (const w of swings) {
    const sh = shapeOf(w);
    if (labelled.has(w.seq) || !sh) continue;
    const thud = sh.thud != null && sh.thud >= THUD_RATIO, turned = golfTurn(sh);
    if (seatedSwing(sh, up) || inRide(w.deviceMs, rides)) out.set(w.seq, 'cart');
    else if (thud && !turned) out.set(w.seq, 'thud');
    else if (sh.jolt != null && sh.jolt >= JOLT_G) out.set(w.seq, 'jolt');
    else if (up && !turned) out.set(w.seq, 'no turn');
  }
  const list = swings.filter((w) => !out.has(w.seq)).sort((a, b) => a.seq - b.seq);
  const rank = (w) => {   // most likely the shot first
    const sh = shapeOf(w);
    return [labelled.has(w.seq), ...(sh ? [clearSwing(sh), sh.impact >= LOUD_IMPACT, sh.thud == null || sh.thud < THUD_RATIO] : [])];
  };
  const better = (a, b) => {   // is a more likely the shot than b?
    const ra = rank(a), rb = rank(b);
    if (ra[0] !== rb[0]) return ra[0];
    if (ra.length === 1 || rb.length === 1) return a.seq > b.seq;
    for (let i = 1; i < ra.length; i++) if (ra[i] !== rb[i]) return ra[i];
    return shapeOf(a).impact > shapeOf(b).impact;
  };
  const close = (a, b) => b.deviceMs - a.deviceMs <= SAME_SPOT_MS && b.deviceMs >= a.deviceMs
    && (!a.pos || !b.pos || metres(a.pos, b.pos) <= SAME_SPOT_M);
  let group = [];
  const flush = () => {
    if (group.length > 1) {
      let best = group[0];
      for (const w of group) if (better(w, best)) best = w;
      for (const w of group) if (w !== best) out.set(w.seq, 'same spot');
    }
    group = [];
  };
  for (const w of list) {
    if (group.length && !close(group[group.length - 1], w)) flush();
    group.push(w);
  }
  flush();
  return out;
}
export const NOT_SHOT_TEXT = { cart: 'in or getting out of a cart', thud: 'a thud, not a strike', jolt: 'a knock', 'no turn': 'the hips didn\'t turn as in a golf shot', 'same spot': 'same spot as another swing' };

// rows: stored captures for one log (any order). Returns sessions, each with
// its swings (labelled or not), labels, and missed shots (labels with no swing).
export function sessions(rows) {
  const sorted = [...rows].sort((a, b) => a.seq - b.seq);
  const out = [];
  let cur = null;
  const open = (r) => {
    cur = { logId: r.logId, startSeq: r.seq, start: r.time ?? null, end: null, trigger: r.trigger ?? null, soundGate: r.soundGate ?? 0,
      swings: [], labels: [], rejects: [], streams: [], tracks: [], strokes: [], ended: false };
    out.push(cur);
  };
  for (const r of sorted) {
    if (r.kind === KIND.sessionStart) { open(r); continue; }
    if (r.kind === KIND.logStart) continue;
    if (!cur) open({ ...r, kind: KIND.sessionStart, time: r.time });
    if (r.kind === KIND.sessionEnd) { cur.end = r.time ?? null; cur.ended = true; cur = null; continue; }
    if (r.kind === KIND.swing) cur.swings.push(r);
    if (r.kind === KIND.label) cur.labels.push(r);
    if (r.kind === KIND.reject) cur.rejects.push(r);
    if (r.kind === KIND.stream) cur.streams.push(r);
    if (r.kind === KIND.track) cur.tracks.push(r);
    if (r.kind === KIND.stroke) cur.strokes.push(r);
  }
  for (const s of out) {
    const labelled = new Map();
    for (const l of s.labels) {
      // A double press marks holing out (the pin), not a shot (app 0.12.2).
      l.swingSeq = l.double ? null : labelTarget(l, s.swings);
      if (l.swingSeq != null && !labelled.has(l.swingSeq)) labelled.set(l.swingSeq, l.deviceMs - s.swings.find((w) => w.seq === l.swingSeq).deviceMs);
    }
    s.labelledSeqs = labelled;
    s.pressSeqs = new Set(s.swings.filter((w) => !labelled.has(w.seq) && isPressSnippet(w, s.labels)).map((w) => w.seq));
    s.up = uprightAxis(s.swings.filter((w) => !s.pressSeqs.has(w.seq)));
  }
  // A session with too few clear swings to say (a restart mid-round) takes
  // its log's, the same tracker in the same pocket, once one of its own
  // clear swings agrees (not a session with the tracker on a table).
  const logUp = out.some((s) => !s.up) ? uprightAxis(out.flatMap((s) => s.swings.filter((w) => !s.pressSeqs.has(w.seq)))) : null;
  const agrees = (w) => {
    if (!w.bytes) return false;
    const sh = swingShape(w.bytes);
    return clearSwing(sh) && (tiltDeg(sh.gravity, logUp) ?? 90) <= CART.agree;
  };
  for (const s of out) {
    const labelled = s.labelledSeqs;
    if (!s.up && logUp && s.swings.some((w) => !s.pressSeqs.has(w.seq) && agrees(w))) s.up = logUp;
    s.rides = cartRides(s.tracks, s.up);
    // Sitting in a cart squeezes the pocket: three of the five single presses
    // on 28 Dec were made in one. They label nothing (a double press still
    // marks the pin: the firmware wants its two within 0.7 s).
    for (const l of s.labels) {
      l.inRide = !l.double && inRide(l.deviceMs, s.rides);
      if (l.inRide && l.swingSeq != null) { labelled.delete(l.swingSeq); l.swingSeq = null; }
    }
    s.notShot = s.soundGate ? notShots(s.swings.filter((w) => !s.pressSeqs.has(w.seq)), labelled, { up: s.up, rides: s.rides }) : new Map();
    s.real = s.swings.filter((w) => labelled.has(w.seq)).length;
    s.missed = s.labels.filter((l) => l.swingSeq == null && !l.double && !l.inRide).length;
    s.start ??= s.swings[0]?.time ?? s.labels[0]?.time ?? null;
    // A practice recording: one press after a putt, a double press after a chip.
    s.practice = s.streams.length > 0;
    s.recordedMs = s.streams.reduce((t, b) => t + (b.durationMs ?? 0), 0);
  }
  return out;
}

// A practice recording as columns. Each block is about a second; `imu.raw`
// runs on from block to block (a gap shows as a jump in first_index).
function exportRecording(streams) {
  const blocks = [], raw = [], high = [], low = [];
  let rate = null, decim = null;
  for (const b of streams) {
    const d = decodeRecord(b.bytes, { full: true });
    rate ??= d.imuRateHz; decim ??= d.decim;
    blocks.push({ seq: b.seq, time: b.time ? new Date(b.time * 1000).toISOString() : null, device_ms: b.deviceMs, first_index: d.firstIndex,
      samples: d.imuCount, bins: d.bins, lat: b.pos?.lat ?? null, lon: b.pos?.lon ?? null, hdop: b.hdop,
      imu_overrun: d.flags.imuOverrun, audio_missing: d.flags.audioMissing });
    raw.push(...d.imu); high.push(...d.high); low.push(...d.low);
  }
  return {
    labels: 'one press after a putt, a double press after a chip; everything unlabelled is not a stroke',
    imu: { rate_hz: rate != null ? rate / decim : null, source_rate_hz: rate, averaged: decim,
      scale: { gyro_dps: GYRO_DPS_PER_LSB, accel_g: ACC_G_PER_LSB }, columns: ['gx', 'gy', 'gz', 'ax', 'ay', 'az'], raw },
    sound: { bins_per_block: streams.length ? blocks[0].bins : null, note: 'sqrt of the peak level in each bin (level = value squared, 0-65535)', high, low },
    blocks,
  };
}

// A round's track as columns, one row a second.
export const TRACK_COLUMNS = ['device_ms', 'gyro_peak_dps', 'gyro_mean_dps', 'accel_sd_g', 'jolts', 'gx', 'gy', 'gz', 'turn_deg', 'sound_high', 'sound_low'];
function exportTrack(tracks) {
  const rows = [], fixes = [];
  for (const t of tracks) {
    fixes.push({ seq: t.seq, time: t.time ? new Date(t.time * 1000).toISOString() : null, device_ms: t.deviceMs,
      lat: t.pos?.lat ?? null, lon: t.pos?.lon ?? null, hdop: t.hdop, speed_ms: t.speed, seconds: t.entries });
    for (const e of t.seconds) rows.push([e.deviceMs, e.gyroPeak, e.gyroMean, e.accelSd, e.jolts, ...e.gravity, e.turn, e.high, e.low]);
  }
  return { note: 'one row a second while a round is on; gx/gy/gz is the mean acceleration (g), i.e. which way up the tracker was; a position every 8 seconds in fixes',
    columns: TRACK_COLUMNS, rows, fixes };
}

// The wall-clock time (ISO) of a moment on a session's clock (device ms),
// from its nearest record with a time.
function wallTime(s, deviceMs) {
  let best = null;
  for (const r of [...s.tracks, ...s.swings]) {
    if (r.time && (!best || Math.abs(r.deviceMs - deviceMs) < Math.abs(best.deviceMs - deviceMs))) best = r;
  }
  return best ? new Date(best.time * 1000 + (deviceMs - best.deviceMs)).toISOString() : null;
}
const tiltOrNull = (g, up) => { const t = tiltDeg(g, up); return t == null ? null : Math.round(t); };

// ---------- export ----------
// One JSON file for the Phase 4 notebook. IMU values are raw sensor counts:
// multiply by `scale` (gyro deg/s, accel g). Envelope values are √ of the
// level, so `level = value²` (0–65535).
export function exportJson(rows, { appVersion } = {}) {
  const byLog = new Map();
  for (const r of rows) {
    if (!byLog.has(r.logId)) byLog.set(r.logId, []);
    byLog.get(r.logId).push(r);
  }
  const logs = [];
  for (const [logId, list] of byLog) {
    const ss = sessions(list);
    logs.push({
      logId: logId.toString(16).padStart(8, '0'),
      sessions: ss.map((s) => ({
        start: s.start ? new Date(s.start * 1000).toISOString() : null,
        end: s.end ? new Date(s.end * 1000).toISOString() : null,
        trigger_dps: s.trigger,
        sound_gate: s.soundGate || null,
        upright_axis: s.up ? s.up.map((v) => Math.round(v * 1000) / 1000) : null,
        cart_rides: s.rides.map((r) => ({ start: wallTime(s, r.from), end: wallTime(s, r.to), from_device_ms: r.from, to_device_ms: r.to,
          moved_m: r.moved, speed_ms: r.speed })),
        swings: s.swings.map((w) => {
          const d = decodeRecord(w.bytes, { full: true });
          const g = swingShape(w.bytes).gravity, tilt = tiltDeg(g, s.up), swung = swingShape(w.bytes).swung;
          return {
            seq: w.seq, time: w.time ? new Date(w.time * 1000).toISOString() : null, device_ms: w.deviceMs,
            lat: w.pos?.lat ?? null, lon: w.pos?.lon ?? null, hdop: w.hdop, sats: w.sats,
            labelled: s.labelledSeqs.has(w.seq), label_gap_ms: s.labelledSeqs.get(w.seq) ?? null,
            button_press: s.pressSeqs.has(w.seq),
            peak_gyro_dps: d.peakGyro, trigger_dps: d.trigger, flags: d.flags, audio_peak: d.audioPeak, impact_level: d.impactLevel,
            imu: { rate_hz: d.imuRateHz, peak_index: d.imuPeakIndex, scale: { gyro_dps: GYRO_DPS_PER_LSB, accel_g: ACC_G_PER_LSB },
              columns: ['gx', 'gy', 'gz', 'ax', 'ay', 'az'], raw: d.imu },
            envelope: { rate_hz: d.envRateHz, start_ms: d.envStartMs, sqrt_level: d.env },
            low_band: d.low ? { rate_hz: d.lowRateHz, start_ms: d.lowStartMs, impact_level: d.lowImpact, sqrt_level: d.low } : null,
            not_shot: s.notShot.get(w.seq) ?? null,
            still_dps: Math.round(swingShape(w.bytes).still), buildup_dps: Math.round(swingShape(w.bytes).build),
            jolt_g: swingShape(w.bytes).jolt, thud_ratio: swingShape(w.bytes).thud, turn_deg: swingShape(w.bytes).turn,
            swung_deg: swung == null ? null : Math.round(swung * 10) / 10,
            address_gravity_g: g ? g.map((v) => Math.round(v * 1000) / 1000) : null, address_tilt_deg: tilt == null ? null : Math.round(tilt),
          };
        }),
        labels: s.labels.map((l) => ({ seq: l.seq, time: l.time ? new Date(l.time * 1000).toISOString() : null,
          device_ms: l.deviceMs, swing_seq: l.swingSeq ?? null, tracker_ref_seq: l.refSeq, tracker_gap_ms: l.gapMs, double: l.double,
          in_cart_ride: !!l.inRide, stroke: s.practice ? (l.double ? 'chip' : 'putt') : null, lat: l.pos?.lat ?? null, lon: l.pos?.lon ?? null })),
        recording: s.practice ? exportRecording(s.streams) : null,
        track: s.tracks.length ? exportTrack(s.tracks) : null,
        strokes: s.strokes.map((c) => ({ seq: c.seq, time: c.time ? new Date(c.time * 1000).toISOString() : null, device_ms: c.deviceMs,
          lat: c.pos?.lat ?? null, lon: c.pos?.lon ?? null, hdop: c.hdop, peak_dps: c.peak, turn_deg: c.area, dur_ms: c.durMs,
          still_before_dps: c.pre, still_after_dps: c.post, sound_high: c.high, sound_low: c.low, gravity: c.gravity,
          other_dps: c.other, back_dps: c.neg, tilt_deg: tiltOrNull(c.gravity, s.up), in_cart_ride: inRide(c.deviceMs, s.rides) })),
        rejects: (s.rejects ?? []).map((j) => ({ seq: j.seq, time: j.time ? new Date(j.time * 1000).toISOString() : null, device_ms: j.deviceMs,
          lat: j.pos?.lat ?? null, lon: j.pos?.lon ?? null, peak_gyro_dps: j.peakGyro, impact_level: j.impactLevel, low_impact: j.lowImpact,
          audio_peak: j.audioPeak, buildup_dps: j.buildup, still_dps: j.still, jolt_g: j.jolt, impact_ms: j.impactMs, turn_deg: j.turn ?? null,
          reasons: Object.entries(REJECT).filter(([, v]) => j.reasons & v).map(([k]) => k), golf_swing: quietSwing(j), in_cart_ride: inRide(j.deviceMs, s.rides) })),
      })),
    });
  }
  return { app: 'golftracker-capture', version: 11, appVersion: appVersion ?? null, exportedAt: new Date().toISOString(),
    format: 'docs/ble-protocol.md, Capture log',
    label_rule: `a press labels the latest swing whose peak was ${LABEL_MIN_MS}-${LABEL_MAX_MS} ms before it (swing_seq); a swing peaking under ${PRESS_SNIPPET_MS} ms before a press is the press itself (button_press)`, logs };
}

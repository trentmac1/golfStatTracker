import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  decodeRecord, crc16, Reassembler, chunkRecord, sessions, exportJson, encodeSwing, encodeLabel,
  encodeSession, encodeLogStart, impactOffsetMs, KIND, REJECT,
} from '../js/capturelog.js';
import { decodeCapture, encodeCapture, encodeControl, OP, tracker } from '../js/transport.js';

// Written by the firmware's own code (firmware/test/host/test_capture.cpp,
// store.cpp + capture.cpp against simulated sensors): log start, session
// start, a swing peaking at device_ms 6000 with a click 20 ms later, a label
// 2 s after it, a label with no swing, session end.
const fixture = new Uint8Array(readFileSync(new URL('./fixtures/capture-log.bin', import.meta.url)));

function split(bytes) {
  const out = [];
  for (let a = 0; a < bytes.length;) {
    const len = bytes[a + 2] | (bytes[a + 3] << 8);
    out.push(bytes.slice(a, a + len));
    a += len;
  }
  return out;
}

test('decodes records written by the firmware', () => {
  const recs = split(fixture).map((b) => decodeRecord(b, { full: true }));
  assert.deepEqual(recs.map((r) => r.kind), [1, 2, 4, 5, 5, 3]);
  assert.ok(recs.every((r) => r.crcOk));
  // Increasing, with gaps where the track records (firmware 0.6.0) were left out of this fixture.
  assert.equal(recs[0].seq, 0);
  assert.ok(recs.every((r, i) => i === 0 || r.seq > recs[i - 1].seq));
  const [start, , swing, label, missed] = recs;
  assert.equal(start.firmware, '0.2.0');
  assert.equal(swing.len, 7548);
  assert.equal(swing.lowCount, 500); assert.equal(swing.low.length, 500); assert.equal(swing.lowImpact, 3000);
  assert.ok(Math.abs(swing.lowRateHz - 252) < 0.5 && Math.abs(swing.lowStartMs + 1500) < 3);
  assert.equal(swing.deviceMs, 6000);
  assert.ok(Math.abs(swing.pos.lat + 27.39284) < 1e-6 && Math.abs(swing.pos.lon - 152.947079) < 1e-6);
  assert.equal(swing.sats, 12); assert.equal(swing.hdop, 1.1);
  assert.equal(swing.imuCount, 416); assert.equal(swing.imuPeakIndex, 312);
  assert.equal(swing.imu.length, 416); assert.equal(swing.env.length, 2000);
  assert.ok(swing.peakGyro > 880);
  // The sample at the peak index is the biggest rotation.
  const g = swing.imu.map(([x, y, z]) => Math.hypot(x, y, z));
  assert.equal(g.indexOf(Math.max(...g)), 312);
  assert.deepEqual(swing.flags, { imuOverrun: false, audioMissing: false, imuMissing: false, buttonNear: false });
  const off = impactOffsetMs(split(fixture)[2]);
  assert.ok(Math.abs(off - 20) <= 3, `impact at ${off} ms`);
  assert.equal(label.refSeq, 2); assert.equal(label.gapMs, 2000);
  assert.equal(missed.refSeq, null); assert.equal(missed.gapMs, null);
});

test('swing shape: thud ratio and jolt from a firmware-written swing', async () => {
  const { swingShape } = await import('../js/capturelog.js');
  const sh = swingShape(split(fixture)[2]);
  assert.ok(Math.abs(sh.thud - 3000 / 40000) < 0.01, `thud ${sh.thud}`);
  assert.ok(sh.jolt != null && sh.jolt < 1, `jolt ${sh.jolt}`);   // simulated swing: steady 1 g
  assert.ok(sh.build > 110 && sh.still < 70);
});

test('reject records, the button flag and double presses from firmware 0.4.1', () => {
  const full = new Uint8Array(readFileSync(new URL('./fixtures/capture-log-full.bin', import.meta.url)));
  const recs = split(full).map((b) => decodeRecord(b));
  assert.ok(recs.every((r) => r.crcOk));
  const rejects = recs.filter((r) => r.kind === KIND.reject);
  assert.equal(rejects.length, 5);                                    // 4 one-rule fails in the gate test, 1 backswing
  assert.ok(rejects[0].reasons & REJECT.noImpact);
  assert.ok(rejects[2].reasons & REJECT.noBuildup);
  assert.equal(rejects[3].reasons, REJECT.moving);
  assert.equal(rejects[3].impactLevel, 40000);
  assert.ok(rejects[3].still > 80 && rejects[3].buildup > 110 && rejects[3].peakGyro > 800);
  assert.ok(recs.some((r) => r.kind === KIND.swing && r.flags.buttonNear));
  const labels = recs.filter((r) => r.kind === KIND.label);
  assert.equal(labels.filter((l) => l.double).length, 1);
  const out = exportJson(recs.map((r, i) => ({ ...r, bytes: split(full)[i], logId: 9 })));
  const rj = out.logs[0].sessions.flatMap((s) => s.rejects);
  assert.equal(rj.length, 5);
  assert.deepEqual(rj[3].reasons, ['moving']);
});

test('a damaged record fails its CRC', () => {
  const swing = split(fixture)[2];
  swing[100] ^= 0x40;
  assert.equal(decodeRecord(swing).crcOk, false);
  assert.equal(crc16(new TextEncoder().encode('123456789')), 0x29b1);   // CRC-16/CCITT-FALSE check value
});

test('reassembles chunks and drops a record with a lost chunk', () => {
  const recs = split(fixture);
  const got = [];
  const re = new Reassembler((b) => got.push(b));
  for (const r of recs) for (const c of chunkRecord(r, r[4] | (r[5] << 8), 182)) re.push(c);
  assert.equal(re.push(new DataView(new Uint8Array([0xff]).buffer)), 'end');
  assert.equal(got.length, recs.length);
  assert.deepEqual(got[2], recs[2]);

  const got2 = [];
  const re2 = new Reassembler((b) => got2.push(b));
  const chunks = chunkRecord(recs[2], 2, 247);
  chunks.splice(5, 1);
  for (const c of chunks) re2.push(c);
  for (const c of chunkRecord(recs[3], 3, 247)) re2.push(c);
  assert.equal(got2.length, 1);
  assert.equal(decodeRecord(got2[0]).seq, 3);
  assert.ok(re2.errors > 0);
});

test('sessions and the JSON export', () => {
  const ctx = (t) => ({ time: 1790000000 + t, deviceMs: t * 1000, pos: { lat: -27.4, lon: 152.9 }, hdop: 1, sats: 9 });
  const bytes = [
    encodeLogStart(0, 0xabc), encodeSession(1, true, ctx(0)), encodeSwing(2, ctx(10)), encodeSwing(3, ctx(20), { loud: false }),
    encodeLabel(4, ctx(25), 3, 5000), encodeLabel(5, ctx(60)), encodeSession(6, false, ctx(70)),
    encodeSession(7, true, ctx(100)), encodeSwing(8, ctx(110)),
  ];
  const rows = bytes.map((b) => ({ ...decodeRecord(b), bytes: b, logId: 0xabc, id: `abc-${b[4]}` }));
  const ss = sessions(rows);
  assert.equal(ss.length, 2);
  assert.equal(ss[0].swings.length, 2); assert.equal(ss[0].real, 1); assert.equal(ss[0].missed, 1); assert.equal(ss[0].ended, true);
  assert.equal(ss[1].swings.length, 1); assert.equal(ss[1].ended, false);
  const out = exportJson(rows, { appVersion: 'test' });
  assert.equal(out.app, 'golftracker-capture');
  assert.equal(out.logs[0].logId, '00000abc');
  const s0 = out.logs[0].sessions[0];
  assert.deepEqual(s0.swings.map((w) => w.labelled), [false, true]);
  assert.equal(s0.swings[1].label_gap_ms, 5000);
  assert.equal(s0.swings[0].imu.raw.length, 416);
  assert.equal(s0.swings[0].envelope.sqrt_level.length, 2000);
  assert.equal(s0.labels[1].swing_seq, null);
  assert.equal(s0.labels[0].swing_seq, 3);
  assert.ok(JSON.stringify(out).length < 40000 * 3);
});

test('a press that makes its own snippet labels the shot before it', () => {
  // As in Trent's 15 Oct session: shot peaks at 0 s, reaching for the button
  // makes a snippet peaking 1.9 s later, the press follows 0.1 s after that.
  const ctx = (ms) => ({ time: 1790000000 + Math.floor(ms / 1000), deviceMs: 100000 + ms });
  const bytes = [
    encodeSession(1, true, ctx(0)), encodeSwing(2, ctx(0)), encodeSwing(3, ctx(1900)), encodeLabel(4, ctx(2000), 3, 100),
    encodeSwing(5, ctx(30000)), encodeLabel(6, ctx(33000), 5, 3000),
  ];
  const rows = bytes.map((b) => ({ ...decodeRecord(b), bytes: b, logId: 1 }));
  const [s] = sessions(rows);
  assert.deepEqual([...s.labelledSeqs.keys()], [2, 5]);
  assert.equal(s.labelledSeqs.get(2), 2000);
  assert.equal(s.real, 2); assert.equal(s.missed, 0);
  assert.deepEqual([...s.pressSeqs], [3]);
});

test('round mode: swings close together at the same spot keep only the most likely shot', () => {
  const pos = { lat: -27.39, lon: 152.94 };
  const ctx = (ms, p = pos) => ({ time: 1790000000 + Math.floor(ms / 1000), deviceMs: 100000 + ms, pos: p, hdop: 1, sats: 9 });
  const bytes = [
    encodeSession(1, true, ctx(0), 250, 1000),
    encodeSwing(2, ctx(1000)),                                   // real shot
    encodeSwing(3, ctx(40000)),                                  // practice swing 39 s later, same spot
    encodeSwing(4, ctx(250000)),                                 // next shot from here 3.5 min later
    encodeSwing(5, ctx(254000, { lat: -27.391, lon: 152.94 })),  // 4 s later but 110 m away: kept
  ];
  const rows = bytes.map((b) => ({ ...decodeRecord(b), bytes: b, logId: 1 }));
  const [s] = sessions(rows);
  assert.equal(s.soundGate, 1000);
  assert.equal(s.notShot.size, 1);
  assert.ok(s.notShot.get(2) === 'same spot' || s.notShot.get(3) === 'same spot');
  // Range mode: no same-spot marking.
  bytes[0] = encodeSession(1, true, ctx(0), 250, 0);
  const [r] = sessions(bytes.map((b) => ({ ...decodeRecord(b), bytes: b, logId: 1 })));
  assert.equal(r.notShot.size, 0);
  const out = exportJson(rows);
  assert.equal(out.logs[0].sessions[0].swings.filter((w) => w.not_shot).length, 1);
});

test('turn: a downswing about the vertical, whichever way up the tracker is', async () => {
  const { turnDeg, swingShape } = await import('../js/capturelog.js');
  const ctx = { time: 1790000000, deviceMs: 1000, pos: { lat: -27.39, lon: 152.94 } };
  const right = swingShape(encodeSwing(2, ctx, { turn: 1 })).turn;
  assert.ok(right > 80 && right < 100, `turn ${right}`);
  assert.ok(swingShape(encodeSwing(3, ctx, { turn: -1 })).turn < -80);
  assert.ok(Math.abs(swingShape(encodeSwing(4, ctx)).turn) < 1);           // rotation across the vertical
  // Upside down: gravity and the vertical rotation both flip, the turn doesn't.
  const d = decodeRecord(encodeSwing(5, ctx, { turn: 1 }), { full: true });
  const flipped = d.imu.map(([gx, gy, gz, ax, ay, az]) => [gx, gy, -gz, ax, ay, -az]);
  assert.ok(Math.abs(turnDeg(flipped, 312, 208) - right) < 0.5);
  assert.equal(turnDeg([], 0), null);
});

test('round mode: a thud with a full turn is a shot, and a clean strike beats a thud at the same spot', () => {
  const ctx = (ms, lat = -27.39) => ({ time: 1790000000 + Math.floor(ms / 1000), deviceMs: 100000 + ms, pos: { lat, lon: 152.94 }, hdop: 1, sats: 9 });
  const bytes = [
    encodeSession(1, true, ctx(0), 250, 1000),
    encodeSwing(2, ctx(1000), { turn: 1, lowImpact: 60000 }),            // driver: a thud, but a full turn
    encodeSwing(3, ctx(400000, -27.392), { lowImpact: 60000 }),          // a thud with no turn: hidden
    encodeSwing(4, ctx(800000, -27.394), { turn: 1, lowImpact: 60000 }), // rehearsal before the shot (thud)
    encodeSwing(5, ctx(900000, -27.394), { turn: 1, lowImpact: 20000 }), // the shot, a clean strike
    encodeSwing(6, ctx(1000000, -27.394), { turn: 1, lowImpact: 60000 }), // rehearsal 100 s after
  ];
  const [s] = sessions(bytes.map((b) => ({ ...decodeRecord(b), bytes: b, logId: 1 })));
  assert.equal(s.notShot.get(2), undefined);
  assert.equal(s.notShot.get(3), 'thud');
  assert.equal(s.notShot.get(4), 'same spot');
  assert.equal(s.notShot.get(5), undefined);
  assert.equal(s.notShot.get(6), 'same spot');
});

test('reject records from firmware 0.4.2 carry the turn', () => {
  const full = new Uint8Array(readFileSync(new URL('./fixtures/capture-log-full.bin', import.meta.url)));
  const rejects = split(full).map((b) => decodeRecord(b)).filter((r) => r.kind === KIND.reject);
  assert.ok(rejects.every((r) => r.len === 52));
  assert.ok(rejects[3].turn > 80 && rejects[3].turn < 105, `turn ${rejects[3].turn}`);   // the swing after moving about turns like a downswing
  assert.ok(Math.abs(rejects[0].turn) < 3);
  // A 0.4.1 record (48 bytes) has no turn.
  const old = new Uint8Array(48); old.set(split(full).find((b) => b[0] === KIND.reject).subarray(0, 48));
  old[2] = 48; old[3] = 0;
  const dv = new DataView(old.buffer); dv.setUint16(6, crc16(old, 8), true);
  assert.equal(decodeRecord(old).turn, undefined);
});

test('capture packet and the new control ops', () => {
  const c = { enabled: true, recording: false, session: true, full: false, syncing: true, flashOk: true, trigger: 150, logId: 0xdeadbeef,
    nextSeq: 42, swings: 30, labels: 10, usedKb: 210, totalKb: 2048, imuOverruns: 0 };
  assert.deepEqual(decodeCapture(encodeCapture(c)), { version: 1, ...c, soundGate: null, gatedOut: 0, locked: null, ignoredPresses: 0, rejects: 0 });   // 20-byte (0.2.x) packet
  const c3 = { ...c, soundGate: 1000, gatedOut: 7 };
  assert.equal(encodeCapture(c3).byteLength, 24);
  assert.deepEqual(decodeCapture(encodeCapture(c3)), { version: 1, ...c3, locked: null, ignoredPresses: 0, rejects: 0 });
  const c4 = { ...c3, locked: true, ignoredPresses: 1300, rejects: 42 };
  assert.equal(encodeCapture(c4).byteLength, 28);
  assert.deepEqual(decodeCapture(encodeCapture(c4)), { version: 1, ...c4 });
  assert.deepEqual([...encodeControl(OP.lockRound, true)], [0x06, 1]);
  assert.deepEqual([...encodeControl(OP.setSoundGate, 1000)], [0x21, 0xe8, 0x03]);
  // Hand-built as the firmware's CapturePacket (link.h).
  const b = new Uint8Array([1, 0b10011, 150, 0, 0xef, 0xbe, 0xad, 0xde, 42, 0, 30, 0, 10, 0, 210, 0, 0, 8, 3, 0]);
  const d = decodeCapture(new DataView(b.buffer));
  assert.equal(d.logId, 0xdeadbeef); assert.equal(d.session, true); assert.equal(d.full, false); assert.equal(d.flashOk, true);
  assert.equal(d.totalKb, 2048); assert.equal(d.imuOverruns, 3);
  assert.deepEqual([...encodeControl(OP.syncFrom, 0x0102)], [0x10, 2, 1]);
  assert.deepEqual([...encodeControl(OP.eraseLog, 0xdeadbeef)], [0x11, 0xef, 0xbe, 0xad, 0xde]);
  assert.deepEqual([...encodeControl(OP.setTrigger, 180)], [0x20, 180, 0]);
  assert.deepEqual([...encodeControl(OP.setCapture, true)], [0x05, 1]);
  assert.deepEqual([...encodeControl(OP.stopSync)], [0x12]);
});

test('pretend tracker: capture a round, sync it, clear it', async () => {
  await tracker.connect('fake', { tick: 10 });
  assert.equal(tracker.hasCapture, true);
  await tracker.send(OP.setSoundGate, 1000);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(tracker.capture.soundGate, 1000);
  await tracker.send(OP.setSoundGate, 0);
  await tracker.send(OP.startRound);
  await new Promise((r) => setTimeout(r, 400));     // ~40 ticks: 3 swings, 2-3 labels
  await tracker.send(OP.endRound);
  await new Promise((r) => setTimeout(r, 30));
  const c = tracker.capture;
  assert.ok(c.swings >= 2, `${c.swings} swings`);
  const got = [];
  const res = await tracker.syncLog(0, async (b) => { got.push(decodeRecord(b)); });
  assert.equal(res.records, c.nextSeq);
  assert.ok(got.every((r) => r.crcOk));
  assert.equal(got[0].kind, KIND.logStart);
  assert.equal(got.filter((r) => r.kind === KIND.swing).length, c.swings);
  // From the middle: only newer records.
  const later = [];
  await tracker.syncLog(3, async (b) => { later.push(decodeRecord(b).seq); });
  assert.equal(later[0], 3);
  const oldId = c.logId;
  await tracker.send(OP.eraseLog, oldId + 1);          // wrong id: ignored
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(tracker.capture.logId, oldId);
  await tracker.send(OP.eraseLog, oldId);
  await new Promise((r) => setTimeout(r, 30));
  assert.notEqual(tracker.capture.logId, oldId);
  assert.equal(tracker.capture.swings, 0);
  await tracker.disconnect();
});

test('motion records from firmware 0.6.0: a practice recording and a round track', async () => {
  const { exportJson } = await import('../js/capturelog.js');
  const bin = new Uint8Array(readFileSync(new URL('./fixtures/capture-log-motion.bin', import.meta.url)));
  const recs = split(bin).map((b) => ({ ...decodeRecord(b), bytes: b }));
  assert.ok(recs.every((r) => r.crcOk));
  const streams = recs.filter((r) => r.kind === KIND.stream), tracks = recs.filter((r) => r.kind === KIND.track);
  assert.ok(streams.length >= 11 && tracks.length >= 1);
  const d = decodeRecord(streams[0].bytes, { full: true });
  assert.equal(d.imuRateHz, 207.3); assert.equal(d.decim, 4); assert.equal(d.imuCount, 52); assert.equal(d.bins, 50);
  assert.ok(Math.abs(d.durationMs - 1003.4) < 0.1);
  assert.equal(d.imu.length, 52); assert.equal(d.imu[0][0], 285); assert.equal(d.imu[0][5], 2049);
  assert.equal(d.high.length, 50); assert.equal(d.high[0], 10); assert.equal(d.low[0], 7);
  assert.equal(streams[1].firstIndex, streams[0].firstIndex + 208);
  // The click 2.5 s in: √40000 in one bin of the third block.
  assert.equal(decodeRecord(streams[2].bytes, { full: true }).high.filter((v) => v === 200).length, 1);

  const t = tracks[0];
  assert.equal(t.speed, 1.23); assert.equal(t.entries, 8); assert.equal(t.seconds.length, 8);
  assert.ok(t.secondMs > 990 && t.secondMs < 1015);
  const e = t.seconds[1];
  assert.deepEqual(e.gravity, [0, 0, 1]); assert.equal(e.jolts, 0); assert.equal(e.high, 100); assert.equal(e.low, 49);
  assert.ok(e.gyroMean > 19 && e.gyroMean < 28 && e.gyroPeak < 30);
  assert.equal(e.deviceMs, t.deviceMs + t.secondMs);

  // Sessions and export: the recording's labels are strokes (one press a putt, two a chip).
  const rows = recs.map((r) => ({ ...r, logId: 9 }));
  const ss = sessions(rows);
  const practice = ss.find((s) => s.practice);
  assert.ok(practice && Math.abs(practice.recordedMs - streams.length * 1003.4) < 5);
  const out = exportJson(rows);
  assert.equal(out.version, 11);
  const xs = out.logs[0].sessions.find((s) => s.recording);
  assert.deepEqual(xs.labels.map((l) => l.stroke), ['putt', 'chip']);
  assert.equal(xs.recording.imu.raw.length, streams.length * 52);
  assert.equal(xs.recording.sound.high.length, streams.length * 50);
  assert.ok(Math.abs(xs.recording.imu.rate_hz - 51.825) < 0.001);
  assert.equal(xs.recording.blocks.length, streams.length);
  const xt = out.logs[0].sessions.find((s) => s.track);
  assert.equal(xt.track.rows[0].length, xt.track.columns.length);
  assert.equal(xt.track.rows.length, xt.track.fixes.reduce((n, f) => n + f.seconds, 0));
});

// ---------- sitting in a cart (0.34.0) ----------
// The tracker lies along the thigh: standing, gravity is along its y axis
// (as Trent's, 26 Dec); sitting, the thigh is level and gravity is across it.
const STAND = [-0.17, 0.98, -0.07].map((v) => v / Math.hypot(-0.17, 0.98, -0.07));
const SIT = [0.2, 0.15, 0.97].map((v) => v / Math.hypot(0.2, 0.15, 0.97));
const cartCtx = (ms, p = { lat: -27.33, lon: 152.97 }) => ({ time: 1798250000 + Math.floor(ms / 1000), deviceMs: 100000 + ms, pos: p, hdop: 1, sats: 9 });
const away = (i) => ({ lat: -27.33 + i * 0.002, lon: 152.97 });   // 220 m apart
// Clear golf swings (a full turn after standing still) on four holes.
const golf = (seq0, up = STAND) => [0, 1, 2, 3].map((i) => encodeSwing(seq0 + i, cartCtx(i * 600000, away(i)), { turn: 1, still: 5, up }));

test('cart: the tracker\'s up comes from clear golf swings, and a swing made sitting down is not a shot', async () => {
  const { uprightAxis, tiltDeg, swingShape } = await import('../js/capturelog.js');
  const rows = (bytes) => bytes.map((b) => ({ ...decodeRecord(b), bytes: b, logId: 1 }));
  const seated = encodeSwing(20, cartCtx(2700000, away(6)), { up: SIT });                    // a bump in the cart, sitting
  const bunker = encodeSwing(21, cartCtx(3300000, away(8)), { turn: 1, still: 30, up: [0, 0.9, 0.44] });   // knees bent 26°: still standing
  const [s] = sessions(rows([encodeSession(1, true, cartCtx(0), 250, 1000), ...golf(2), seated, bunker]));
  assert.ok(s.up && tiltDeg(STAND, s.up) < 1, `up ${s.up}`);
  assert.ok(tiltDeg(swingShape(seated).gravity, s.up) > 70);
  assert.equal(s.notShot.get(20), 'cart');
  assert.equal(s.notShot.get(21), undefined);
  assert.equal([...s.notShot.values()].filter((v) => v === 'cart').length, 1);
  // The tracker turned over in the pocket halfway: the same axis.
  const flipped = [...golf(2).slice(0, 2), ...golf(4, STAND.map((v) => -v)).slice(2)];
  const up2 = uprightAxis(rows(flipped));
  assert.ok(tiltDeg(STAND, up2) < 1);
  // Under three clear swings: no axis, so nothing is hidden for sitting.
  const [few] = sessions(rows([encodeSession(1, true, cartCtx(0), 250, 1000), ...golf(2).slice(0, 2), seated]));
  assert.equal(few.up, null);
  assert.equal(few.notShot.get(20), undefined);
  // One seated "clear" swing among them doesn't tip the axis.
  assert.ok(tiltDeg(STAND, uprightAxis(rows([...golf(2), encodeSwing(9, cartCtx(9e6, away(12)), { turn: 1, still: 5, up: SIT })]))) < 1);
});

test('cart: a restart mid-round takes the log\'s up once one of its clear swings agrees; a session on a table doesn\'t', () => {
  const later = (ms) => cartCtx(5e6 + ms, away(20 + ms / 1e5));
  const bytes = [
    encodeSession(1, true, cartCtx(0), 250, 1000), ...golf(2),
    encodeSession(10, true, later(0), 250, 1000),                    // restarted on the 5th hole
    encodeSwing(11, later(100000), { turn: 1, still: 5, up: STAND }),
    encodeSwing(12, later(400000), { up: SIT }),                     // sitting in the cart
    encodeSession(20, true, later(9e6), 250, 1000),                  // at home, the tracker flat on a table
    encodeSwing(21, later(9.1e6), { up: [0, 0, 1] }),
  ];
  const [, restart, table] = sessions(bytes.map((b) => ({ ...decodeRecord(b), bytes: b, logId: 1 })));
  assert.ok(restart.up);
  assert.equal(restart.notShot.get(12), 'cart');
  assert.equal(table.up, null);
  assert.equal(table.notShot.get(21), undefined);
});

test('cart: rides from the track (sitting while the cart moves), and swings around them are not shots', async () => {
  const { encodeTrack, cartRides, CART } = await import('../js/capturelog.js');
  const start = 2400000, o = away(5);
  const step = (m) => ({ lat: o.lat + m / 111000, lon: o.lon });
  // A second a summary: 40 s standing, 24 s sitting while the cart drives
  // 96 m, 40 s standing, 16 s crouched over a putt in one place, 40 s standing.
  const plan = [['stand', 40], ['ride', 24], ['stand', 40], ['crouch', 16], ['stand', 40]];
  const secs = [];
  let metre = 0;
  for (const [what, n] of plan) for (let i = 0; i < n; i++) { secs.push({ what, gravity: what === 'stand' ? STAND : SIT, m: metre }); if (what === 'ride') metre += 4; }
  const tracks = [];
  for (let i = 0; i < secs.length; i += 8) {
    const part = secs.slice(i, i + 8);
    tracks.push(encodeTrack(100 + i / 8, cartCtx(start + i * 1000, step(part[0].m)), part, part[0].what === 'ride' ? 4 : 0.2));
  }
  const rideEnd = start + 64000, crouchEnd = start + 120000;
  const bytes = [
    encodeSession(1, true, cartCtx(0), 250, 1000), ...golf(2),
    encodeSwing(30, cartCtx(rideEnd + 3000, step(96)), { up: STAND }),                     // getting out: 3 s after standing up
    encodeSwing(31, cartCtx(rideEnd + 25000, away(9)), { turn: 1, still: 5, up: STAND }),   // a shot 25 s later
    encodeSwing(32, cartCtx(crouchEnd + 2000, away(11)), { up: STAND }),                   // 2 s after the crouch: no ride, so not hidden for it
    ...tracks,
  ];
  const [s] = sessions(bytes.map((b) => ({ ...decodeRecord(b), bytes: b, logId: 1 })));
  assert.equal(s.rides.length, 1);
  const r = s.rides[0];
  assert.equal(r.from, 100000 + start + 40000);
  assert.equal(r.to, 100000 + rideEnd);
  assert.ok(r.moved >= 80 && r.speed === 4, `moved ${r.moved} speed ${r.speed}`);
  assert.equal(s.notShot.get(30), 'cart');
  assert.equal(s.notShot.get(31), undefined);
  assert.notEqual(s.notShot.get(32), 'cart');
  // A ride needs CART.minMs of sitting: a short sit isn't one.
  assert.equal(cartRides(s.tracks.map((k) => ({ ...k, seconds: k.seconds.slice(0, 1) })), s.up).length, 0);
  assert.equal(CART.afterMs, 8000);
  // The export carries the axis, the rides and each swing's lean.
  const out = exportJson(bytes.map((b) => ({ ...decodeRecord(b), bytes: b, logId: 1 })));
  assert.equal(out.version, 11);
  const xs = out.logs[0].sessions[0];
  assert.equal(xs.upright_axis.length, 3);
  assert.equal(xs.cart_rides.length, 1);
  assert.ok(xs.cart_rides[0].start < xs.cart_rides[0].end);
  assert.equal(xs.swings.find((w) => w.seq === 30).not_shot, 'cart');
  assert.ok(xs.swings.every((w) => w.address_tilt_deg != null && w.address_gravity_g.length === 3));
});

test('same spot: a clear golf swing beats a knock or waggle beside it, even one as loud', () => {
  const p = { lat: -27.33, lon: 152.97 };
  const at = (ms) => cartCtx(9000000 + ms, p);
  const why = (...swings) => {
    const bytes = [encodeSession(1, true, cartCtx(0), 250, 1000), ...golf(2), ...swings];
    const [s] = sessions(bytes.map((b) => ({ ...decodeRecord(b), bytes: b, logId: 1 })));
    return [10, 11].map((q) => s.notShot.get(q));
  };
  const shot = encodeSwing(11, at(30000), { turn: 1, still: 5, impactMs: 25, up: STAND });
  // Walking into the swing, or a knock with no turn at all (never a shot from 0.35.0).
  assert.deepEqual(why(encodeSwing(10, at(0), { turn: 1, still: 60, up: STAND }), shot), ['same spot', undefined]);
  assert.deepEqual(why(encodeSwing(10, at(0), { still: 60, up: STAND }), shot), ['no turn', undefined]);
});

// ---------- a golf turn, and quiet swings (0.35.0) ----------
// Six columns a sample as a swing record's: turning about the vertical (z) at
// `dps` from `from` to `to` seconds from the peak, then the fastest rotation
// of all across it at 0 (the leg swinging round in the follow-through).
const imuOf = (dps, from, to, hz = 208) => Array.from({ length: 416 }, (_, i) => {
  const t = (i - 312) / hz;
  const turn = t >= from && t < to ? dps : 0, swing = 700 * Math.exp(-((t / 0.03) ** 2));
  return [Math.round(swing / 0.07), 0, Math.round(turn / 0.07), 0, 0, 2049];
});

test('a golf turn: the downswing counts wherever it came before the fastest moment', async () => {
  const { turnDeg, swungDeg, golfTurn, maybeGolf, TURN_SHOT, SWUNG } = await import('../js/capturelog.js');
  // 28 Dec: a drive's downswing half a second before the peak.
  const drive = imuOf(300, -0.5, -0.24);
  assert.ok(turnDeg(drive, 312) < 10, `fixed window ${turnDeg(drive, 312)}`);
  assert.ok(Math.abs(swungDeg(drive, 312) - 78) < 3, `best window ${swungDeg(drive, 312)}`);
  // Turning after the ball has gone, or a second before, says nothing.
  assert.ok(swungDeg(imuOf(300, 0.1, 0.4), 312) < 10);
  assert.ok(swungDeg(imuOf(300, -1.4, -1.1), 312) < 10);
  assert.equal(swungDeg([], 0), null);
  assert.ok(golfTurn({ turn: TURN_SHOT, swung: 0 }) && golfTurn({ turn: 12, swung: SWUNG }));
  assert.ok(!golfTurn({ turn: 30, swung: 60, build: 900 }));    // with the motion to look at, the build-up isn't asked
  assert.ok(golfTurn({ turn: 12, build: 420 }) && !golfTurn({ turn: 12, build: 381 }));   // a reject record has no motion
  assert.ok(maybeGolf({ turn: 26, swung: 10 }) && maybeGolf({ turn: 0, swung: 50 }) && !maybeGolf({ turn: 20, swung: 40 }));
});

const mkReject = (seq, ms, p, extra = {}) => ({ ...cartCtx(ms, p), logId: 1, kind: KIND.reject, type: 'reject', seq, crcOk: true, peakGyro: 700, impactLevel: 600,
  lowImpact: 300, buildup: 250, still: 8, jolt: 1, impactMs: 10, reasons: REJECT.noImpact, trigger: 250, turn: 60, ...extra });

test('no golf turn is not a shot, once the session knows which way is up', () => {
  const rows = (bytes) => bytes.map((b) => ({ ...decodeRecord(b), bytes: b, logId: 1 }));
  const waggle = encodeSwing(20, cartCtx(2700000, away(6)), { up: STAND });
  const [known] = sessions(rows([encodeSession(1, true, cartCtx(0), 250, 1000), ...golf(2), waggle]));
  assert.equal(known.notShot.get(20), 'no turn');
  // A left-hander turns the other way: no clear swings, no up, nothing lost.
  const left = [0, 1, 2, 3].map((i) => encodeSwing(2 + i, cartCtx(i * 600000, away(i)), { turn: -1, still: 5, up: STAND }));
  const [lefty] = sessions(rows([encodeSession(1, true, cartCtx(0), 250, 1000), ...left]));
  assert.equal(lefty.up, null);
  assert.equal(lefty.notShot.size, 0);
});

test('quiet swings: a reject that failed only the sound or the build-up rule, but turned like a golf swing', async () => {
  const { quietSwing, notShots } = await import('../js/capturelog.js');
  assert.ok(quietSwing(mkReject(1, 0)));
  assert.ok(!quietSwing(mkReject(1, 0, undefined, { impactLevel: 416 })));                      // a practice swing in the air
  assert.ok(!quietSwing(mkReject(1, 0, undefined, { turn: 12 })));                              // no turn
  assert.ok(!quietSwing(mkReject(1, 0, undefined, { still: 40 })));                             // not from an address
  assert.ok(quietSwing(mkReject(1, 0, undefined, { turn: 12, buildup: 420 })));                 // a drive whose turn the record missed
  assert.ok(quietSwing(mkReject(1, 0, undefined, { reasons: REJECT.noBuildup, impactLevel: 0 })));
  assert.ok(!quietSwing(mkReject(1, 0, undefined, { reasons: REJECT.moving })));
  assert.ok(!quietSwing(mkReject(1, 0, undefined, { reasons: REJECT.noImpact | REJECT.moving })));
  // From one spot, the one loud enough for the tracker's gate beats a quiet
  // practice swing, whichever is cleaner; of two quiet ones, the louder.
  const why = (...list) => [...notShots(list, new Map(), { up: [0, 0, 1] })];
  assert.deepEqual(why(mkReject(1, 0), mkReject(2, 30000, undefined, { impactLevel: 3200, lowImpact: 3300 })), [[1, 'same spot']]);
  assert.deepEqual(why(mkReject(1, 0, undefined, { impactLevel: 700 }), mkReject(2, 30000)), [[2, 'same spot']]);
});

test('presses made sitting in a cart are the pocket, not Trent: they label no swing', async () => {
  const { encodeTrack } = await import('../js/capturelog.js');
  const secs = Array.from({ length: 48 }, (_, i) => ({ gravity: i >= 8 && i < 40 ? SIT : STAND }));
  const tracks = [];
  for (let i = 0; i < 48; i += 8) tracks.push(encodeTrack(100 + i / 8, cartCtx(2400000 + i * 1000, { lat: -27.32 + Math.max(0, i - 8) * 4 / 111000, lon: 152.97 }), secs.slice(i, i + 8), 4));
  const bytes = [encodeSession(1, true, cartCtx(0), 250, 1000), ...golf(2),
    encodeSwing(30, cartCtx(2415000, { lat: -27.32, lon: 152.97 }), { up: SIT }),               // a bump in the ride
    encodeLabel(31, cartCtx(2418000, { lat: -27.32, lon: 152.97 }), 30),                         // the button squeezed 3 s later
    ...tracks];
  const [s] = sessions(bytes.map((b) => ({ ...decodeRecord(b), bytes: b, logId: 1 })));
  assert.equal(s.rides.length, 1);
  assert.equal(s.labels[0].inRide, true);
  assert.equal(s.labels[0].swingSeq, null);
  assert.equal(s.notShot.get(30), 'cart');
  assert.deepEqual([s.real, s.missed], [0, 0]);
});

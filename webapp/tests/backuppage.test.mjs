// The Backup, Tracker and Training data screens (0.26.0): the card file, bag,
// course server and sky scenes (views/backupart.js), the tracker kit and the
// swing trace (views/trackerart.js), the procedures behind them (export.js
// files for Claude, ui.js saveFiles, share.js needsShare, training.js
// sessions), the pages' small helpers, and everything loading without a
// browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { span, mix, clamp, ease, park } from '../js/scrollfx.js';
import {
  FILE, fileItems, fileLayout, backRim, fileHtml, clubKind, BAG, bagLayout, bagHtml,
  SHARE_BOX, sharePins, labelled, shareHtml, backupStageHtml, BACKUP_SCENES, SCENE_IDS,
} from '../js/views/backupart.js';
import {
  kitState, paintKit, satSpots, traceData, sampleTrace, traceAt, tracePaths, traceHtml, TRACE,
  trackerStageHtml, captureStageHtml, KIT_SCENE, kitScene, TRACE_SCENE,
} from '../js/views/trackerart.js';
import { FILES, fileDay, roundsSinceBackup, claudeFiles, csvText } from '../js/export.js';
import { saveFile, saveFiles } from '../js/ui.js';
import { needsShare } from '../js/share.js';
import { trackerActivity, roomMinutes, startBlock, startPractice, startRange, stopSession, savedSession } from '../js/training.js';
import { OP, RECORDING_KB_PER_MIN } from '../js/transport.js';
import { ROUND_GATE, ROUND_TRIGGER } from '../js/trackerround.js';
import { KIND } from '../js/capturelog.js';
import { LATEST_FIRMWARE, FIRMWARE_URL, DEFAULT_BAG } from '../js/config.js';
import { olderFirmware, stateText, readings, trackerView } from '../js/views/tracker.js';
import { pickSwing, sessionSummary, captureView } from '../js/views/capture.js';
import { backupState, backupView, importSheet, ALL_CLUBS } from '../js/views/backup.js';
import { letters, plural, whenText, ICON } from '../js/views/pagebits.js';
import { mountBackupFx, backupOpening, trackerOpening, captureOpening } from '../js/backupfx.js';

const finite = (s) => !/NaN|Infinity|undefined/.test(s);

// ---------- a stand-in for the page's elements ----------
class El {
  constructor({ dataset = {}, kids = {}, first = null } = {}) {
    const style = {};
    Object.defineProperty(style, 'setProperty', { value: (k, v) => { style[k] = v; } });
    this.style = style;
    this.dataset = dataset;
    this.attrs = {};
    this.cls = new Set();
    this.kids = kids;
    this.firstElementChild = first;
    this.anims = [];
  }
  get classList() {
    const c = this.cls;
    return { add: (x) => c.add(x), remove: (x) => c.delete(x), contains: (x) => c.has(x), toggle: (x, on) => { const v = on ?? !c.has(x); if (v) c.add(x); else c.delete(x); return v; } };
  }
  querySelector(s) { const k = this.kids[s]; return Array.isArray(k) ? k[0] ?? null : k ?? null; }
  querySelectorAll(s) { const k = this.kids[s]; return Array.isArray(k) ? k : k ? [k] : []; }
  setAttribute(n, v) { this.attrs[n] = String(v); }
  getAttribute(n) { return this.attrs[n] ?? null; }
  animate(frames, opts) { this.anims.push({ frames, opts }); return {}; }
}
const VH = 800;
const fx = {
  put: (el, prop, v) => { if (el) el.style[prop] = v; },
  attr: (el, n, v) => { if (el) el.setAttribute(n, v); },
  draw: (el, f) => { if (el) el.drawn = f; },
  span, mix, clamp, ease, park,
  parkT: (p, rate) => `translate3d(0, ${(-park(p, rate) * VH).toFixed(1)}px, 0)`,
};
const lift = (t) => Number(String(t).match(/translate3d\(0, ([-\d.]+)px/)?.[1] ?? NaN);

// ---------- the rounds in the card file ----------
const day = (d, h = 2) => new Date(Date.UTC(2026, 11, d, h)).toISOString();
function entries(n, { startDay = 24 } = {}) {
  // n rounds, newest first, a few days apart, back through November.
  return Array.from({ length: n }, (_, i) => {
    const date = new Date(Date.UTC(2026, 11, startDay - i * 4, 1)).toISOString();
    return { id: `r${i}`, date, courseName: 'Ashgrove Golf Club', score: 88 + (i % 5), toPar: 16 + (i % 5), cells: [0, 1, -1, 2], full: true, round: { finishedAt: date } };
  });
}

test('card file: newest rounds at the front, a divider behind each month, not in a backup marked, the front cards faced', () => {
  const list = entries(9);
  const items = fileItems(list, list[3].date);
  // Months: December's rounds, the December divider, November's, its divider.
  const kinds = items.map((x) => (x.kind === 'divider' ? x.mon : x.id));
  const decDiv = kinds.indexOf('DEC'), novDiv = kinds.indexOf('NOV');
  assert.ok(decDiv > 0 && novDiv > decDiv, kinds.join(' '));
  assert.ok(items.slice(0, decDiv).every((x) => new Date(x.mon === undefined ? 0 : list.find((e) => e.id === x.id).date).getUTCMonth() === 11));
  assert.equal(items.at(-1).kind, 'divider');
  // Rounds after the last backup are fresh; that one and older aren't.
  const fresh = items.filter((x) => x.kind === 'card' && x.fresh).map((x) => x.id);
  assert.deepEqual(fresh, ['r0', 'r1', 'r2']);
  // No backup yet: every round is fresh.
  assert.ok(fileItems(list, null).filter((x) => x.kind === 'card').every((x) => x.fresh));
  // Only the front cards carry their scores; the drawer holds at most FILE.max.
  assert.equal(items.filter((x) => x.face).length, FILE.faces);
  assert.equal(fileItems(entries(40), null).length, FILE.max);
  assert.deepEqual(fileItems([], null), []);
});

test('card file: the cards close up as the drawer fills and all stand inside it; the drawing has no gaps in its numbers', () => {
  for (const n of [1, 5, 9, 14, 18]) {
    const items = fileItems(entries(n), null);
    const lay = fileLayout(items);
    assert.equal(lay.length, items.length);
    for (let k = 1; k < lay.length; k++) assert.ok(lay[k].bottom < lay[k - 1].bottom, 'each further back');
    // All inside the drawer's sides (152..448) and above its floor.
    for (const L of lay) { assert.ok(L.x > 152 && L.x + L.w < 448, `${L.x} ${L.w}`); assert.ok(L.bottom <= FILE.bottom); }
    assert.ok(backRim(lay) > lay.at(-1).y, 'the back wall sits below the back card\'s top');
  }
  const html = fileHtml({ items: fileItems(entries(9), entries(9)[3].date), total: 22, safe: false, when: '20 DEC' });
  assert.ok(finite(html));
  assert.equal((html.match(/class="fc[ "]/g) ?? []).length, fileItems(entries(9), null).length);
  assert.equal((html.match(/class="fc-new"/g) ?? []).length, 3);
  assert.match(html, /class="fc-month">DEC<small>2026<\/small>/);
  // An empty drawer still draws.
  assert.ok(finite(fileHtml()));
});

test('bag: woods and the putter at the back, irons in the middle, wedges between the irons in front, every club inside the bag', () => {
  assert.equal(clubKind('Dr'), 'wood'); assert.equal(clubKind('3W'), 'wood'); assert.equal(clubKind('4H'), 'hybrid');
  assert.equal(clubKind('7i'), 'iron'); assert.equal(clubKind('PW'), 'wedge'); assert.equal(clubKind('56°'), 'wedge');
  const lay = bagLayout(DEFAULT_BAG);
  assert.equal(lay.length, DEFAULT_BAG.length + 1, 'and the putter');
  const putter = lay.find((c) => c.kind === 'putter');
  assert.equal(putter.row, 'back');
  assert.equal(putter.x, Math.max(...lay.filter((c) => c.row === 'back').map((c) => c.x)), 'at the back row\'s end');
  for (const c of lay) {
    assert.equal(c.row, { wood: 'back', hybrid: 'back', putter: 'back', iron: 'mid', wedge: 'front' }[c.kind]);
    assert.ok(Math.abs(c.x - BAG.cx) < BAG.rx - 10, `${c.name} at ${c.x}`);
    assert.ok(c.top < c.foot, 'head above the bag');
  }
  // Longer clubs stand taller.
  const top = (n) => lay.find((c) => c.name === n).top;
  assert.ok(top('Dr') < top('5i') && top('5i') < top('9i') && top('9i') < top('PW'));
  // No wedge stands right in front of an iron.
  const irons = lay.filter((c) => c.kind === 'iron').map((c) => c.x);
  for (const w of lay.filter((c) => c.kind === 'wedge')) assert.ok(irons.every((x) => Math.abs(x - w.x) >= 10), `${w.name} at ${w.x}`);
  // Every club Settings offers draws.
  const all = bagHtml(ALL_CLUBS);
  assert.ok(finite(all));
  assert.equal((all.match(/class="club-s"/g) ?? []).length, ALL_CLUBS.length + 1);
  // Irons left of the middle turn their toes to the left.
  const html = bagHtml(DEFAULT_BAG);
  const iron5 = html.slice(html.indexOf('data-club="5i"'), html.indexOf('data-club="6i"'));
  const iron9 = html.slice(html.indexOf('data-club="9i"'));
  assert.match(iron5, /matrix\(-1 0 0 1 56 0\)/);
  assert.doesNotMatch(iron9.slice(0, iron9.indexOf('</svg>')), /matrix\(-1/);
  assert.ok(finite(bagHtml([])));
});

test('course server: courses keep their places on the map but open out, each name clear of the others and on screen', () => {
  const O = { lat: -27.45, lon: 152.97 };
  const at = (e, n) => ({ lat: O.lat + n / 111195, lon: O.lon + e / (111195 * Math.cos((O.lat * Math.PI) / 180)) });
  // Five courses bunched in the north-east and two far away: the bunch still spreads.
  const courses = [
    ['a', 'Ashgrove Golf Club', 0, 0], ['b', 'Pine Rivers Golf Club', 400, 300], ['c', 'Virginia Golf Club', 600, 500],
    ['d', 'Minnippi Golf Course', 500, 200], ['e', 'Northside Par 3', 300, 600], ['f', 'Bayside', 9000, -6000], ['g', 'Riverside', -7000, 4000],
  ].map(([id, name, e, n]) => ({ id, name, centre: at(e, n), holes: [] }));
  const pins = sharePins(courses);
  assert.equal(pins.length, 7);
  for (const p of pins) assert.ok(p.x >= SHARE_BOX.x0 - 20 && p.x <= SHARE_BOX.x1 + 20 && p.y >= SHARE_BOX.y0 - 20 && p.y <= SHARE_BOX.y1 + 20, `${p.name} ${p.x} ${p.y}`);
  for (let i = 0; i < pins.length; i++) for (let j = i + 1; j < pins.length; j++) assert.ok(Math.hypot(pins[i].x - pins[j].x, pins[i].y - pins[j].y) >= 33, `${pins[i].name} and ${pins[j].name}`);
  // East stays east of west, north above south.
  const P = Object.fromEntries(pins.map((p) => [p.id, p]));
  assert.ok(P.f.x > P.a.x && P.g.x < P.a.x && P.g.y < P.a.y && P.f.y > P.a.y);
  // Names: none touching another or a pin, all inside a phone's screen.
  const names = labelled(pins);
  assert.ok(names.size >= 5, `${names.size} of 7 named`);
  const html = shareHtml(courses);
  assert.ok(finite(html));
  assert.equal((html.match(/class="pn-t"/g) ?? []).length, names.size);
  for (const [, l] of names) assert.ok(['start', 'middle', 'end'].includes(l.anchor));
  // One course sits in the middle; none draws nothing.
  assert.deepEqual(sharePins([courses[0]]).map((p) => [p.x, p.y]), [[(SHARE_BOX.x0 + SHARE_BOX.x1) / 2, (SHARE_BOX.y0 + SHARE_BOX.y1) / 2]]);
  assert.deepEqual(sharePins([{ id: 'z', name: 'Nowhere', holes: [] }]), []);
});

test('backup stage: the five scenes in page order', () => {
  const html = backupStageHtml({ file: { items: fileItems(entries(6), null), total: 6 }, bag: DEFAULT_BAG, courses: [] });
  assert.deepEqual([...html.matchAll(/data-scene="(\w+)"/g)].map((m) => m[1]), SCENE_IDS);
  assert.ok(finite(html));
  assert.ok(finite(backupStageHtml()));
});

test('backup scenes: the front cards tip forward in turn, the clubs rise one after another, the links draw up; Reduce Motion shows them still', () => {
  // The card file.
  const cards = Array.from({ length: 6 }, (_, k) => new El({ dataset: { k: String(k) }, first: new El() }));
  const file = new El({ kids: { '.l-file': new El(), '.fc': cards } });
  BACKUP_SCENES.file.update(file, fx, { p: 0.3 });
  assert.ok(cards.every((c) => c.firstElementChild.style.transform === 'none'), 'not yet');
  BACKUP_SCENES.file.update(file, fx, { p: 0.62 });
  assert.match(cards[0].firstElementChild.style.transform, /rotateX\(-8[0-6]/);
  assert.equal(cards[2].firstElementChild.style.transform, 'none');
  BACKUP_SCENES.file.update(file, fx, { p: 1.2 });
  assert.ok(cards.slice(0, 3).every((c) => Number(c.firstElementChild.style.opacity) === 0), 'three tipped');
  assert.equal(cards[3].firstElementChild.style.transform, 'none', 'the fourth stays');
  const fileStill = new El({ kids: { '.l-file': new El(), '.fc': cards.map(() => new El({ dataset: { k: '0' }, first: new El() })) } });
  BACKUP_SCENES.file.update(fileStill, fx, { p: 0.2, still: true });
  assert.equal(fileStill.querySelector('.l-file').style.transform, 'none');
  // The bag: its clubs rise in turn; with its title until p 0.15, then it parks.
  const clubs = Array.from({ length: 5 }, () => new El());
  const bag = new El({ kids: { '.l-bag': new El(), '.cl-in': clubs } });
  BACKUP_SCENES.bag.update(bag, fx, { p: -0.3 });
  const t0 = clubs.map((c) => parseFloat(String(c.style.transform).match(/, ([\d.]+)%/)?.[1] ?? 0));
  assert.ok(t0[0] < t0[4], 'the first is further out');
  BACKUP_SCENES.bag.update(bag, fx, { p: 0.2 });
  assert.ok(clubs.every((c) => c.style.transform === 'none'));
  // With the page until a little after most scenes park (p 0.15), so the
  // clubs stand in the open stretch under the title; then at its own pace.
  const liftAt = (p) => { BACKUP_SCENES.bag.update(bag, fx, { p }); return lift(bag.querySelector('.l-bag').style.transform); };
  assert.ok(Math.abs(liftAt(0.1) - liftAt(-0.1) + 0.2 * VH) < 0.01 * VH, 'with the page');
  assert.ok(Math.abs(liftAt(1.1) - liftAt(0.6) + 0.28 * 0.5 * VH) < 0.01 * VH, 'then at its own pace');
  // The course server's links draw up in turn.
  const links = Array.from({ length: 4 }, () => new El());
  const share = new El({ kids: { '.l-share': new El(), '.sh-link': links } });
  BACKUP_SCENES.share.update(share, fx, { p: -0.2 });
  assert.ok(links[0].drawn > links[3].drawn);
  BACKUP_SCENES.share.update(share, fx, { p: 0.3 });
  assert.ok(links.every((l) => l.drawn === 1));
  BACKUP_SCENES.share.update(share, fx, { p: -2, still: true });
  assert.ok(links.every((l) => l.drawn === 1));
  // The sky: nearer hills move faster.
  const look = new El({ kids: { '.l-near': new El(), '.l-mid': new El(), '.l-far': new El(), '.l-heaven': new El() } });
  BACKUP_SCENES.look.update(look, fx, { p: 0.8 });
  assert.ok(lift(look.querySelector('.l-near').style.transform) < lift(look.querySelector('.l-mid').style.transform));
  assert.ok(lift(look.querySelector('.l-mid').style.transform) < lift(look.querySelector('.l-far').style.transform));
  BACKUP_SCENES.look.update(look, fx, { p: 0.8, still: true });
  assert.equal(look.querySelector('.l-near').style.transform, 'none');
});

// ---------- the tracker kit ----------
const status = (o = {}) => ({ battery: 86, batteryMv: 4040, charging: false, sats: 7, gpsFix: true, gpsData: true, gyroPeak: 40, micLevel: 10, ...o });
const connected = (o = {}, c = {}) => ({ state: 'connected', status: status(o), capture: { session: false, recording: false, ...c }, sync: null });

test('kit: the light follows what the tracker is doing; satellites, battery, a swing and a sound as the scene shows them', () => {
  assert.equal(kitState({ state: 'idle' }).led, 'idle');
  assert.equal(kitState(connected()).led, 'conn');
  assert.equal(kitState({ ...connected(), sync: { got: 0 } }).led, 'sync');
  assert.equal(kitState(connected({}, { session: true })).led, 'round');
  assert.equal(kitState(connected({ roundActive: true })).led, 'round');
  assert.equal(kitState(connected({}, { session: true, recording: true })).led, 'rec');
  const k = kitState(connected({ sats: 30, battery: 140, gyroPeak: 3000, micLevel: 400 }));
  assert.equal(k.sats, 12); assert.equal(k.battery, 100); assert.equal(k.wob, 1); assert.equal(k.snd, 1);
  assert.equal(kitState({ state: 'idle' }).battery, null);
  assert.equal(satSpots().length, 12);
  // The satellites sit round the tracker, on the board and off the tracker itself.
  for (const [y, scale] of [[404, 1.18], [430, 1]]) {
    for (const sp of satSpots(y, scale)) {
      assert.ok(sp.x > 60 && sp.x < 540 && sp.y > 0 && sp.y < 844, `on the board: ${sp.x}, ${sp.y}`);
      // Outside the tracker as it lies tilted on the desk (about 280 × 104 there).
      assert.ok(((sp.x - 300) / (140 * scale)) ** 2 + ((sp.y - y - 10 * scale) / (52 * scale)) ** 2 > 1.2, `off the tracker: ${sp.x}, ${sp.y}`);
    }
  }
  // Painting it on the scene.
  const sats = Array.from({ length: 12 }, (_, i) => new El({ dataset: { i: String(i) } }));
  const locks = Array.from({ length: 12 }, (_, i) => new El({ dataset: { i: String(i) } }));
  const wob = new El(), ring = new El();
  const scene = new El({ kids: { '.sat': sats, '.lock': locks, '.kit-wob': wob, '.snd-ring': ring } });
  paintKit(scene, connected({ sats: 5, gyroPeak: 900, micLevel: 120 }));
  assert.ok(scene.cls.has('st-conn') && scene.cls.has('kit-on') && scene.cls.has('kit-fix') && scene.cls.has('kit-gps'));
  assert.equal(sats.filter((s) => s.cls.has('lit')).length, 5);
  assert.equal(locks.filter((s) => s.cls.has('lit')).length, 5);
  assert.equal(scene.style['--bat'], '0.860');
  assert.equal(wob.anims.length, 1, 'a swing rocks it');
  assert.equal(ring.anims.length, 1, 'a sound ripples');
  paintKit(scene, connected({ sats: 5, gpsFix: false, battery: 15 }, { session: true }));
  assert.ok(scene.cls.has('st-round') && !scene.cls.has('st-conn'));
  assert.equal(locks.filter((s) => s.cls.has('lit')).length, 0, 'no fix, no locks');
  assert.ok(scene.cls.has('kit-low'));
  paintKit(scene, { state: 'idle' });
  assert.ok(scene.cls.has('st-idle') && !scene.cls.has('kit-on'));
  assert.doesNotThrow(() => paintKit(null, connected()));
  // Under Reduce Motion the scene doesn't rock.
  const kitEl = () => new El({ kids: { '.l-kit': new El(), '.l-orb': new El(), '.l-sky': new El(), '.kit-dev': new El(), '.kit-wob': new El() } });
  const still = kitEl();
  KIT_SCENE.update(still, fx, { p: 0.2, still: true });
  paintKit(still, connected({ gyroPeak: 1500 }));
  assert.equal(still.querySelector('.kit-wob').anims.length, 0);
  // Standing as the page opens, whatever the scroll, so it's the layout the satellites are placed for.
  const opened = kitEl();
  KIT_SCENE.update(opened, fx, { p: 0.35 });
  for (const sel of ['.l-kit', '.l-orb', '.l-sky', '.kit-dev']) assert.equal(still.querySelector(sel).style.transform, opened.querySelector(sel).style.transform, sel);
  const moving = kitEl();
  KIT_SCENE.update(moving, fx, { p: 0.6 });
  assert.match(moving.querySelector('.kit-dev').style.transform, /^perspective\(1100px\) rotateX\([\d.]+deg\)/);
  assert.ok(lift(moving.querySelector('.l-kit').style.transform) < lift(moving.querySelector('.l-sky').style.transform), 'the desk faster than the sky');
  assert.equal(moving.querySelector('.l-orb').style.transform, moving.querySelector('.l-kit').style.transform, 'the orbits ride with the tracker');
  // The Backup page's tracker moves quicker once parked, to stay over its two cards.
  const quick = kitEl();
  kitScene({ rate: 0.6, sky: 0.3 }).update(quick, fx, { p: 0.6 });
  assert.ok(lift(quick.querySelector('.l-kit').style.transform) < lift(moving.querySelector('.l-kit').style.transform));
});

// ---------- the swing trace ----------
function swing({ n = 200, peakAt = 150, loudAt = 6 } = {}) {
  const gyro = Array.from({ length: n }, (_, i) => Math.round(1300 * Math.exp(-(((i - peakAt) / 14) ** 2)) + 20));
  const env = Array.from({ length: 40 }, (_, j) => (j === 30 ? 200 : 4));
  return { gyro, record: { imuPeakIndex: peakAt, env, envStartMs: -1500 + 0 * loudAt, envRateHz: 20 } };
}

test('trace: the rotation thinned with its peak kept, the sound in 20 ms bars, the strike from the loudest moment', () => {
  const d = traceData(swing());
  assert.ok(d.gyro.length <= 161);
  assert.ok(d.gyro.some(([x]) => Math.abs(x - 150 / 199) < 1e-9), 'the peak is kept');
  assert.equal(d.peakDps, 1320);
  assert.equal(d.bars.length, 100);
  // The loud sample: 30 samples at 20 Hz after -1.5 s = 0 ms, so the strike is at 0.
  assert.equal(d.impactMs, 0);
  assert.ok(Math.abs(d.impact - 0.75) < 1e-9);
  assert.equal(traceData(null), null);
  assert.equal(traceData({ gyro: [], record: {} }), null);
  // Quiet: no strike.
  const quiet = swing();
  quiet.record.env = quiet.record.env.map(() => 4);
  assert.equal(traceData(quiet).impact, null);
  // Between points, the height is in between.
  assert.equal(traceAt([[0, 0], [1, 1]], 0.25), 0.25);
  assert.equal(traceAt([[0.2, 0.5]], 0), 0.5);
  assert.equal(traceAt([], 0.5), 0);
  const s = sampleTrace();
  assert.ok(s.sample && s.gyro.length > 100 && s.bars.length === 100);
  const { line, area } = tracePaths(s);
  assert.ok(finite(line) && finite(area));
  const html = traceHtml(d);
  assert.ok(finite(html));
  assert.match(html, /1320 °\/s/);
  assert.match(html, /IMPACT 0 ms|IMPACT/);
  assert.ok(finite(traceHtml(null)), 'the made-up swing when there is none');
  assert.ok(finite(captureStageHtml(d)) && finite(trackerStageHtml()));
});

test('trace scene: the playhead runs along the swing as the page scrolls; Reduce Motion shows it whole where the page opens', () => {
  const ys = Array.from({ length: 101 }, (_, i) => String(TRACE.base - i));
  const mk = () => new El({ kids: { '.l-trace': new El(), '.sw-clip': new El(), '.sw-head': new El({ dataset: { ys: ys.join(',') } }), '.sw-head-d': new El() } });
  const at = (p, still = false) => { const el = mk(); TRACE_SCENE.update(el, fx, { p, still }); return el; };
  const x = (el) => Number(el.querySelector('.sw-clip').attrs.width);
  assert.equal(x(at(0.3)), TRACE.x0, 'not started as the page opens');
  assert.ok(x(at(0.8)) > TRACE.x0 && x(at(0.8)) < TRACE.x1);
  assert.equal(x(at(1.4)), TRACE.x1);
  const mid = at(0.775);   // halfway
  assert.equal(mid.querySelector('.sw-head-d').attrs.cy, String(TRACE.base - 50));
  assert.equal(at(1.4).querySelector('.sw-head').style.opacity, '0', 'the playhead goes at the end');
  const still = at(3, true);
  assert.equal(x(still), TRACE.x1);
  assert.equal(still.querySelector('.sw-head').style.opacity, '0');
  assert.equal(still.querySelector('.l-trace').style.transform, at(0.35).querySelector('.l-trace').style.transform, 'where it sits as the page opens');
});

// ---------- the files for Claude, and saving them ----------
test('files: the same names as before; the backup, CSV and training data for Claude, the training data only when there is some', () => {
  assert.equal(fileDay(new Date('2026-12-24T05:00:00Z')), '2026-12-24');
  assert.deepEqual(FILES.backup('2026-12-24'), { name: 'golf-tracker-backup-2026-12-24.json', type: 'application/json' });
  assert.deepEqual(FILES.csv('2026-12-24'), { name: 'golf-tracker-2026-12-24.csv', type: 'text/csv' });
  assert.deepEqual(FILES.capture('2026-12-24'), { name: 'golf-tracker-capture-2026-12-24.json', type: 'application/json' });
  const three = claudeFiles({ backup: '{"a":1}', csv: 'x,y', capture: '{"c":1}' }, '2026-12-24');
  assert.deepEqual(three.map((f) => f.key), ['backup', 'csv', 'capture']);
  assert.deepEqual(three.map((f) => f.name), ['golf-tracker-backup-2026-12-24.json', 'golf-tracker-2026-12-24.csv', 'golf-tracker-capture-2026-12-24.json']);
  assert.equal(three[1].text, 'x,y');
  assert.deepEqual(claudeFiles({ backup: '{}', csv: '', capture: null }, '2026-12-24').map((f) => f.key), ['backup', 'csv']);
  assert.equal(typeof csvText([]), 'string');
  // What a backup would add: started or finished since.
  const rounds = [{ id: 'a', date: day(1), finishedAt: day(1, 6) }, { id: 'b', date: day(10) }, { id: 'c', date: day(20) }];
  assert.deepEqual(roundsSinceBackup(rounds, null).map((r) => r.id), ['a', 'b', 'c']);
  assert.deepEqual(roundsSinceBackup(rounds, day(10, 5)).map((r) => r.id), ['c']);
  assert.deepEqual(roundsSinceBackup(rounds, day(1, 3)).map((r) => r.id), ['a', 'b', 'c'], 'finished after the backup');
  // The Backup card's state.
  assert.deepEqual(backupState(rounds, day(10, 5)), { total: 3, unsaved: 1, saved: 2, safe: false, last: day(10, 5) });
  assert.equal(backupState(rounds, day(21)).safe, true);
  assert.equal(backupState([], day(21)).safe, false, 'nothing to keep safe yet');
});

async function withBrowser(nav, fn) {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const hadDoc = 'document' in globalThis;
  const clicks = [];
  Object.defineProperty(globalThis, 'navigator', { value: nav, configurable: true, writable: true });
  globalThis.document = {
    createElement: () => ({ click() { clicks.push(this.download); }, remove() {} }),
    body: { appendChild() {} },
  };
  try { return await fn(clicks); } finally {
    if (saved) Object.defineProperty(globalThis, 'navigator', saved); else delete globalThis.navigator;
    if (!hadDoc) delete globalThis.document;
  }
}
const err = (name) => Object.assign(new Error(name), { name });
const files = claudeFiles({ backup: '{}', csv: 'a', capture: '{}' }, '2026-12-24');

test('saving: one share sheet for all three files; a closed sheet is not a save; a stale tap asks again; one at a time where that is all it takes', async () => {
  const shared = [];
  const nav = (o) => ({ canShare: ({ files: f }) => o.max == null || f.length <= o.max, share: async ({ files: f }) => { shared.push(f.map((x) => x.name)); if (o.fail) throw err(o.fail); } });
  assert.equal(await withBrowser(nav({}), () => saveFiles(files)), 'saved');
  assert.deepEqual(shared.at(-1), files.map((f) => f.name));
  assert.equal(await withBrowser(nav({ fail: 'AbortError' }), () => saveFiles(files)), 'cancelled');
  assert.equal(await withBrowser(nav({ fail: 'NotAllowedError' }), () => saveFiles(files)), 'again');
  assert.equal(await withBrowser(nav({ fail: 'TypeError' }), () => saveFiles(files)), 'one-by-one');
  assert.equal(await withBrowser(nav({ max: 1 }), () => saveFiles(files)), 'one-by-one');
  // No share sheet at all (a desktop browser): each file downloads.
  await withBrowser({}, async (clicks) => {
    assert.equal(await saveFiles(files), 'saved');
    assert.deepEqual(clicks, files.map((f) => f.name));
  });
  // One file: a closed share sheet is not a backup.
  assert.equal(await withBrowser(nav({ fail: 'AbortError' }), () => saveFile('b.json', '{}', 'application/json')), false);
  assert.equal(await withBrowser(nav({}), () => saveFile('b.json', '{}', 'application/json')), true);
  await withBrowser({}, async (clicks) => { assert.equal(await saveFile('b.json', '{}', 'application/json'), true); assert.deepEqual(clicks, ['b.json']); });
});

test('sharing: only courses with something new since they were last sent', () => {
  const green = { lat: -27.44, lon: 152.98 };
  const base = { id: 'c', name: 'Ashgrove', holes: [{ n: 1, par: 4, green, edits: { green: 1000 } }] };
  assert.equal(needsShare({ id: 'x', name: 'Empty', holes: [{ n: 1 }] }), false, 'nothing placed');
  assert.equal(needsShare(base), true, 'never sent');
  assert.equal(needsShare({ ...base, sharedKey: 'k', sharePushedTs: 2000 }), false, 'sent, not changed since');
  assert.equal(needsShare({ ...base, sharedKey: 'k', sharePushedTs: 500 }), true, 'changed since');
  assert.equal(needsShare({ ...base, sharedKey: 'k', sharePushedTs: 2000, edits: { rating: 3000 } }), true, 'its card changed since');
});

// ---------- practice and range sessions ----------
function fakeTracker(capture = {}) {
  const sent = [];
  const t = {
    state: 'connected', status: { firmware: '0.8.0' },
    capture: { enabled: true, session: false, recording: false, soundGate: ROUND_GATE, trigger: ROUND_TRIGGER, flashOk: true, usedKb: 100, totalKb: 2048, ...capture },
    sent,
    async send(op, arg) { sent.push([Object.keys(OP).find((k) => OP[k] === op), arg]); },
  };
  return t;
}
function fakeStore() {
  const m = new Map();
  return { m, async getSetting(k, d) { return m.has(k) ? m.get(k) : d; }, async setSetting(k, v) { m.set(k, v); } };
}
const now = () => new Date('2026-12-24T07:30:00Z');

test('sessions: what the tracker is doing, the room for practice, and why a session can\'t start', () => {
  assert.equal(trackerActivity(null), null);
  assert.equal(trackerActivity({ session: false }), null);
  assert.equal(trackerActivity({ session: true, recording: true }), 'practice');
  assert.equal(trackerActivity({ session: true, locked: true }), 'round');
  assert.equal(trackerActivity({ session: true, soundGate: 0 }), 'range');
  assert.equal(trackerActivity({ session: true, soundGate: 1000 }, { kind: 'range' }), 'range');
  assert.equal(trackerActivity({ session: true, soundGate: 1000 }), 'round');
  assert.equal(roomMinutes({ usedKb: 0, totalKb: 2048 }), Math.floor(2048 / RECORDING_KB_PER_MIN));
  assert.equal(roomMinutes({ usedKb: 2048, totalKb: 2048 }), 0);
  assert.equal(roomMinutes(null), 0);
  const c = fakeTracker().capture;
  assert.equal(startBlock({ capture: c, status: { firmware: '0.8.0' }, kind: 'practice' }), null);
  assert.match(startBlock({ capture: null, kind: 'range' }), /Connect/);
  assert.match(startBlock({ capture: c, status: { firmware: '0.8.0' }, roundInPlay: true, kind: 'range' }), /round is in play/);
  assert.match(startBlock({ capture: { ...c, session: true }, status: {}, kind: 'range' }), /already/);
  assert.match(startBlock({ capture: { ...c, flashOk: false }, status: {}, kind: 'range' }), /storage/);
  assert.match(startBlock({ capture: c, status: { firmware: '0.5.0' }, kind: 'practice' }), /0\.6\.0/);
  assert.equal(startBlock({ capture: c, status: { firmware: '0.5.0' }, kind: 'range' }), null);
});

test('practice: starting copies and clears the tracker by itself, then records; stopping ends it and syncs', async () => {
  const t = fakeTracker({ enabled: false }), store = fakeStore();
  let clears = 0, syncs = 0;
  const res = await startPractice({ t, store, now, clear: async () => { clears++; return { cleared: true }; } });
  assert.deepEqual(res, { cleared: true });
  assert.equal(clears, 1);
  assert.deepEqual(t.sent, [['setCapture', true], ['setRecording', 1], ['startRound', undefined]]);
  assert.deepEqual(await savedSession(store), { kind: 'practice', startedAt: '2026-12-24T07:30:00.000Z' });
  t.capture.session = true; t.capture.recording = true; t.sent.length = 0;
  const out = await stopSession({ t, store, pause: async () => {}, sync: async () => { syncs++; return { stored: 12, bad: 0, damaged: 0 }; } });
  assert.deepEqual(out, { stored: 12, bad: 0, damaged: 0 });
  assert.equal(syncs, 1);
  assert.deepEqual(t.sent, [['endRound', undefined], ['setRecording', 0]]);
  assert.equal(await savedSession(store), null);
  // Not connected: nothing is sent.
  await assert.rejects(startPractice({ t: { state: 'idle' }, store, clear: async () => ({}) }), /Connect/);
});

test('range: every full swing saved while it runs; stopping puts the impact level back as rounds had it', async () => {
  const t = fakeTracker({ soundGate: 1400, trigger: 400 }), store = fakeStore();
  await startRange({ t, store, now });
  assert.deepEqual(t.sent, [['setSoundGate', 0], ['setTrigger', ROUND_TRIGGER], ['startRound', undefined]]);
  assert.deepEqual(await savedSession(store), { kind: 'range', gate: 1400, startedAt: '2026-12-24T07:30:00.000Z' });
  t.capture.session = true; t.capture.soundGate = 0; t.sent.length = 0;
  await stopSession({ t, store, pause: async () => {}, sync: async () => ({ stored: 3 }) });
  assert.deepEqual(t.sent, [['endRound', undefined], ['setSoundGate', 1400]]);
  // A tracker left at no impact level by older app versions gets the rounds' level back.
  const old = fakeTracker({ soundGate: 0, session: true });
  await stopSession({ t: old, store: fakeStore(), pause: async () => {}, sync: async () => ({}) });
  assert.deepEqual(old.sent, [['endRound', undefined], ['setSoundGate', ROUND_GATE]]);
});

// ---------- the Tracker and Training data pages' helpers ----------
test('tracker page: an older firmware is spotted, the state line, and the gauges\' readings', () => {
  assert.equal(olderFirmware('0.7.1'), true);
  assert.equal(olderFirmware('0.8.0'), false);
  assert.equal(olderFirmware('0.10.0'), false);
  assert.equal(olderFirmware('0.8'), false);
  assert.equal(olderFirmware('1.0.0', '0.8.0'), false);
  // The latest firmware named here is the one the firmware build makes.
  const ini = readFileSync(new URL('../../firmware/platformio.ini', import.meta.url), 'utf8');
  const v = ['MAJOR', 'MINOR', 'PATCH'].map((k) => ini.match(new RegExp(`-DFW_${k}=(\\d+)`))[1]).join('.');
  assert.equal(LATEST_FIRMWARE, v);
  assert.match(FIRMWARE_URL, /^https:\/\/github\.com\/trentmac1\/golfStatTracker\/releases/);
  // The state line.
  assert.equal(stateText({ state: 'idle' }).text, 'Not connected');
  assert.equal(stateText({ state: 'connected', name: 'Golf Tracker', lastSeen: 1000 }, 2000).text, 'Connected to Golf Tracker');
  assert.equal(stateText({ state: 'connected', name: 'Pretend tracker', kind: 'fake', lastSeen: 1000 }, 2000).text, 'Connected to Pretend tracker');
  assert.match(stateText({ state: 'connected', name: 'Golf Tracker', lastSeen: 1000 }, 9000).text, /no update/);
  assert.equal(stateText({ state: 'lost' }).dot, 'warn');
  // Readings.
  const r = readings({ status: status({ battery: 15, gpsFix: false, buttonPresses: 1, timeOk: true }), live: {} }, { activity: 'practice' });
  assert.equal(r.text.bat, '15'); assert.equal(r.cls.bat, 'bad');
  assert.equal(r.text.batSub, '4.04 V');
  assert.equal(r.text.gpsSub, 'Searching · a clear sky helps');
  assert.equal(r.text.act, 'Practice'); assert.equal(r.cls.act, 'good');
  assert.equal(r.text.presses, '1');
  assert.equal(r.arc.bat, 0.15);
  const fix = readings({ status: status({ hdop: 0.9 }), live: { pos: { lat: -27.4, lon: 152.9 }, altitude: 41.4 } }, { phone: { lat: -27.4, lon: 152.90001, acc: 4 } });
  assert.equal(fix.text.gpsSub, 'Fix · HDOP 0.9');
  assert.equal(fix.text.alt, '41 m');
  assert.ok(Number(fix.text.gap) > 0.5 && Number(fix.text.gap) < 1.5);
  assert.equal(readings({ status: {}, live: {} }).text.act, 'Off');
});

test('training data page: the swing behind the page, and each session\'s kind and line', () => {
  const row = (seq, peakGyro, impactLevel, time, o = {}) => ({ kind: KIND.swing, seq, peakGyro, impactLevel, time, bytes: new Uint8Array(4), ...o });
  const rows = [row(1, 1500, 900, 100), row(2, 1200, 0, 300), row(3, 500, 0, 400), row(4, 1800, 900, 500, { damaged: true }), { kind: KIND.label, seq: 5, time: 600 }];
  assert.equal(pickSwing(rows).seq, 1, 'the latest strong swing with a strike heard');
  assert.equal(pickSwing(rows.filter((r) => r.seq !== 1)).seq, 3, 'else the latest one over 400 °/s');
  assert.equal(pickSwing([row(9, 200, 0, 1)]), null);
  const base = { labels: [], swings: [], real: 0, pressSeqs: new Set(), notShot: new Map(), strokes: [], tracks: [], rejects: [] };
  const practice = sessionSummary({ ...base, practice: true, recordedMs: 30 * 60000, labels: [{ double: false }, { double: false }, { double: true }] });
  assert.equal(practice.kind, 'practice'); assert.equal(practice.big, 3); assert.equal(practice.bigLabel, 'strokes');
  assert.match(practice.line, /^recorded 30 min · 2 putts · 1 chip/);
  const round = sessionSummary({ ...base, soundGate: 1000, swings: [{}, {}, {}], real: 1 });
  assert.equal(round.kind, 'round'); assert.equal(round.big, 3);
  assert.match(round.line, /1 labelled shot · 2 full shots/);
  const range = sessionSummary({ ...base, soundGate: 0, swings: [{}] });
  assert.deepEqual([range.kind, range.label, range.big, range.bigLabel], ['range', 'Range', 1, 'swing']);
});

test('page bits: counts in words, when as people say it, titles in letters, every icon drawn', () => {
  assert.equal(plural(1, 'round'), '1 round');
  assert.equal(plural(1200, 'swing'), '1,200 swings');
  assert.equal(plural(2, 'press', 'presses'), '2 presses');
  const at = new Date(2026, 11, 24, 15, 0);
  assert.match(whenText(new Date(2026, 11, 24, 9, 14).toISOString(), at), /^today, 9:14\s?am$/i);
  assert.match(whenText(new Date(2026, 11, 23, 18, 2).toISOString(), at), /^yesterday, 6:02\s?pm$/i);
  assert.doesNotMatch(whenText(new Date(2026, 11, 20, 8).toISOString(), at), /2026|today|yesterday/);
  assert.match(whenText(new Date(2025, 11, 20, 8).toISOString(), at), /2025/);
  assert.equal(whenText(null), '');
  assert.equal(whenText('nonsense'), '');
  const t = letters('Your bag');
  assert.match(t, /<span class="sr-only">Your bag<\/span>/);
  assert.equal((t.match(/class="ltr"/g) ?? []).length, 7);
  for (const [k, svg] of Object.entries(ICON)) assert.match(svg, /^<svg class="ic" viewBox="0 0 20 20"/, k);
});

// ---------- loading, caching and styles ----------
test('pages: the three screens and their motion load without a browser, the app routes to them, the service worker keeps their files', () => {
  for (const f of [backupView, trackerView, captureView, importSheet, mountBackupFx, backupOpening, trackerOpening, captureOpening]) assert.equal(typeof f, 'function');
  for (const c of DEFAULT_BAG) assert.ok(ALL_CLUBS.includes(c), c);
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  for (const f of ['./js/backupfx.js', './js/training.js', './js/views/backup.js', './js/views/backupart.js', './js/views/trackerart.js', './js/views/pagebits.js', './js/views/tracker.js', './js/views/capture.js']) assert.ok(sw.includes(`'${f}'`), `${f} is cached`);
  const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  assert.match(app, /import \{ backupView \} from '\.\/views\/backup\.js'/);
  assert.match(app, /'#\/settings': backupView|settings[^\n]*backupView/);
  // Versions match.
  const config = readFileSync(new URL('../js/config.js', import.meta.url), 'utf8');
  assert.equal(sw.match(/VERSION = 'v([\d.]+)'/)[1], config.match(/APP_VERSION = '([\d.]+)'/)[1]);
});

test('styles: the new scenes use their own class names, not the other pages\' ones', () => {
  const css = readFileSync(new URL('../css/app.css', import.meta.url), 'utf8');
  const block = css.slice(css.indexOf('backup, tracker and training data (0.26.0)'));
  assert.ok(block.length > 1000);
  // Classes other pages own: the Courses plates (.cp-), the Stats tracer
  // (.tr-), its clubs (.shaft), the home page's grass (.blade), Leaflet's
  // .map and the map marker's .flag, the Rounds petals (.pt), aim rings.
  for (const bare of ['cp-[\\w-]+', 'tr-[\\w-]+', 'shaft', 'blade', 'map', 'flag', 'pt', 'ring', 'tile', 'meter']) {
    assert.doesNotMatch(block, new RegExp(`(^|[},]\\s*)\\.${bare}\\s*[{,:]`, 'm'), `.${bare.replace(/\\\\/g, '')} reused`);
  }
});

// The tracker's scenes (0.26.0): the tracker itself under its satellites, on
// the Backup page's Tracker part and behind the Tracker screen, and a swing's
// trace behind Training data.
//
//   kit    the tracker in a clear case lying on the desk: the XIAO board with
//          its USB-C port and light, the GPS board with its ceramic patch
//          antenna, the battery under them. It's live: the light flashes as
//          the real one does (a slow blue breath connected, two flashes every
//          2 s in a round, three while recording), the battery bar fills to
//          its charge, a swing rocks it and a clap sends a ripple out. Round
//          it, satellites on their orbits light up one by one as the GPS
//          finds them and draw lines in to it once it has a fix; Bluetooth
//          rings pulse out while the phone is connected.
//   trace  a swing from the phone's training data as an instrument would draw
//          it: its rotation over the two seconds round the strike, the sound
//          under it as a waveform, the moment of impact marked. A playhead runs
//          along it as you scroll. A made-up swing until the phone has one.
//
// Board, helpers and conventions as the other scenes (statsart.js): a
// 600 × 844 board kept the screen's height; moving layers are .ly.mv; things
// that move by themselves are plain elements the compositor animates.
import { AW, AH, f1, esc, svg, orb, at, smoothPath, memo } from './statsart.js';

const $ = (root, sel) => { const m = memo(root); if (!m.has(sel)) m.set(sel, root.querySelector(sel)); return m.get(sel); };
const $$ = (root, sel) => { const m = memo(root); const k = `*${sel}`; if (!m.has(k)) m.set(k, [...root.querySelectorAll(sel)]); return m.get(k); };

// ---------- the tracker: its state, as the scene shows it ----------
// t: the shared tracker (transport.js). Pure, so it can be tested.
//   led     idle | conn | sync | round | rec   (the light's pattern)
//   sats    satellites in view (0..12 drawn), fix: has a position
//   battery 0..100 or null, charging
//   wob     how hard to rock it for the last second's swing (0..1)
//   snd     how loud the last second was (0..1)
export function kitState(t) {
  const on = t?.state === 'connected';
  const s = on ? t.status : null, c = on ? t.capture : null;
  const led = !on ? 'idle' : t.sync ? 'sync' : c?.recording ? 'rec' : (c?.session || s?.roundActive) ? 'round' : 'conn';
  return {
    led,
    on,
    sats: s ? Math.max(0, Math.min(12, s.sats | 0)) : 0,
    fix: !!s?.gpsFix,
    gps: !!s?.gpsData,
    battery: s && Number.isFinite(s.battery) ? Math.max(0, Math.min(100, s.battery)) : null,
    charging: !!s?.charging,
    wob: s ? Math.min(1, Math.max(0, (s.gyroPeak - 60) / 1400)) : 0,
    snd: s ? Math.min(1, Math.max(0, (s.micLevel - 18) / 200)) : 0,
  };
}

// Three orbits round the tracker (board units from its middle, times the
// kit's scale) and where the satellites sit on them, in the order they light
// up. They ride with the tracker, so a lit satellite's line stays on its
// antenna, and the spots keep clear of the tracker and of the words above it.
export const ORBITS = [
  { dy: 10, rx: 150, ry: 78, rot: -10 },
  { dy: 14, rx: 205, ry: 128, rot: 14 },
  { dy: 4, rx: 290, ry: 104, rot: -6 },
];
// Placed for the Tracker screen as it opens on phones 700 to 812 points tall:
// the first ones above the tracker and to the right of the words, the rest under it.
const ON_ORBIT = [[2, 294], [0, 259], [0, 315], [1, 83], [0, 135], [0, 235], [0, 345], [1, 47], [2, 104], [0, 75], [2, 68], [0, 105]];
const onOrbit = (o, deg, y, scale) => {
  const { dy, rx, ry, rot } = ORBITS[o];
  const a = (deg * Math.PI) / 180, r = (rot * Math.PI) / 180;
  const x = Math.cos(a) * rx * scale, yy = Math.sin(a) * ry * scale;
  return { x: 300 + x * Math.cos(r) - yy * Math.sin(r), y: y + dy * scale + x * Math.sin(r) + yy * Math.cos(r), o };
};
// y and scale: the kit's (kitHtml).
export const satSpots = (y = 404, scale = 1) => ON_ORBIT.map(([o, deg]) => onOrbit(o, deg, y, scale));
const orbitPath = (o, y, scale) =>
  `M${Array.from({ length: 49 }, (_, i) => { const q = onOrbit(o, i * 7.5, y, scale); return `${f1(q.x)} ${f1(q.y)}`; }).join('L')}Z`;

// The tracker, drawn on its own 240 × 150 sheet.
function deviceSvg(id) {
  const pads = (y) => Array.from({ length: 7 }, (_, i) => `<circle cx="${32 + i * 10}" cy="${y}" r="2.3"/>`).join('');
  return `<svg class="dev-svg" viewBox="0 0 240 150" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="${id}-case" x1="0" y1="0" x2="1" y2="1"><stop offset="0" class="cs-a"/><stop offset=".55" class="cs-b"/><stop offset="1" class="cs-c"/></linearGradient>
      <linearGradient id="${id}-bat" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="bat-a"/><stop offset="1" class="bat-b"/></linearGradient>
      <linearGradient id="${id}-shield" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f4f6f8"/><stop offset=".5" stop-color="#b9c0c8"/><stop offset="1" stop-color="#e3e7eb"/></linearGradient>
      <linearGradient id="${id}-patch" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e6d4a8"/><stop offset="1" stop-color="#c4ad7c"/></linearGradient>
      <linearGradient id="${id}-plate" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f3f5f6"/><stop offset=".6" stop-color="#cfd5da"/><stop offset="1" stop-color="#eef1f3"/></linearGradient>
      <radialGradient id="${id}-shadow" cx=".5" cy=".5" r=".5"><stop offset="0" class="ds-a"/><stop offset="1" class="ds-b"/></radialGradient>
    </defs>
    <ellipse class="dev-shadow" cx="124" cy="136" rx="124" ry="26" fill="url(#${id}-shadow)"/>
    <rect class="dev-case" x="6" y="8" width="228" height="128" rx="36" fill="url(#${id}-case)"/>
    <rect class="dev-bat" x="22" y="24" width="196" height="96" rx="11" fill="url(#${id}-bat)"/>
    <rect class="dev-band" x="30" y="102" width="180" height="11" rx="4"/>
    <rect class="dev-level" x="32" y="104" width="176" height="7" rx="3"/>
    <g class="dev-xiao">
      <rect class="pcb" x="26" y="33" width="76" height="62" rx="5"/>
      <g class="pads">${pads(33)}${pads(95)}</g>
      <rect class="usb" x="12" y="52" width="20" height="24" rx="5" fill="url(#${id}-plate)"/>
      <rect class="usb-in" x="14" y="58" width="8" height="12" rx="2"/>
      <rect class="shield" x="46" y="41" width="50" height="46" rx="4" fill="url(#${id}-shield)"/>
      <text class="silk" x="71" y="68">XIAO</text>
      <circle class="led" cx="38" cy="44" r="3.4"/>
    </g>
    <g class="dev-gnss">
      <rect class="pcb2" x="110" y="26" width="102" height="92" rx="6"/>
      <rect class="patch" x="125" y="36" width="72" height="72" rx="6" fill="url(#${id}-patch)"/>
      <rect class="patch-top" x="133" y="44" width="56" height="56" rx="3" fill="url(#${id}-plate)"/>
      <circle class="feed" cx="168" cy="79" r="4.4"/>
      <text class="silk" x="161" y="114">L76K</text>
    </g>
    <rect class="dev-btn" x="229" y="58" width="9" height="30" rx="3.5"/>
    <path class="dev-rim" d="M42 9.5H198A34.5 34.5 0 0 1 232.5 44"/>
  </svg>`;
}

// The kit: sky and satellites, Bluetooth rings, the tracker on the desk.
// opts.y: where the tracker sits on the board (its middle); opts.scale.
export function kitHtml({ id = 'kit', y = 430, scale = 1 } = {}) {
  const sats = satSpots(y, scale);
  const dw = 252 * scale, dh = dw * (150 / 240);
  const cx = 300, cy = y;
  const rings = [0, 1, 2].map((i) => `<i class="bt-ring r${i}" style="${at(cx - 120 * scale, cy - 120 * scale, 240 * scale, 240 * scale)}"></i>`).join('');
  // A lit satellite's line runs from its edge to the GPS antenna.
  const ax = cx + 18 * scale, ay = cy - 8 * scale;
  const lock = sats.map((s, i) => {
    const d = Math.hypot(ax - s.x, ay - s.y) || 1;
    return `<path class="lock" data-i="${i}" d="M${f1(s.x + ((ax - s.x) / d) * 10)} ${f1(s.y + ((ay - s.y) / d) * 10)}L${f1(ax)} ${f1(ay)}"/>`;
  }).join('');
  const satEls = sats.map((s, i) => `<g class="sat" data-i="${i}" transform="translate(${f1(s.x)} ${f1(s.y)})">
      <circle class="sat-glow" r="13"/><rect class="sat-pan" x="-15" y="-2.6" width="10" height="5.2" rx="1"/><rect class="sat-pan" x="5" y="-2.6" width="10" height="5.2" rx="1"/>
      <rect class="sat-body" x="-4.2" y="-4.2" width="8.4" height="8.4" rx="1.6"/></g>`).join('');
  const stars = Array.from({ length: 46 }, (_, i) => {
    const x = (i * 131.7) % AW, yy = 40 + ((i * 89.3) % 360);
    return `<circle cx="${f1(x)}" cy="${f1(yy)}" r="${(0.6 + (i % 4) * 0.35).toFixed(2)}"/>`;
  }).join('');
  return `
    ${orb('o1', 300, cy - 60, 300)}${orb('o2', 80, cy + 220, 230)}${orb('o3', 540, 150, 220)}
    <div class="ly mv l-sky">${svg(`<g class="kit-stars">${stars}</g>`)}</div>
    <div class="ly mv l-orb">${svg(`${ORBITS.map((_, o) => `<path class="orbit" d="${orbitPath(o, y, scale)}"/>`).join('')}<g class="locks">${lock}</g>${satEls}`)}</div>
    <div class="ly mv l-kit">
      <div class="kit-bt">${rings}</div>
      <div class="kit-dev" style="${at(cx - dw / 2, cy - dh / 2, dw, dh)}">
        <div class="kit-wob">${deviceSvg(id)}<i class="led-glow"></i><i class="snd-ring"></i></div>
      </div>
    </div>`;
}

// Puts the tracker's state on a kit scene: the light, the satellites, the
// battery, a rock for a swing, a ripple for a sound. Called on each status.
export function paintKit(scene, t) {
  if (!scene) return;
  const k = kitState(t);
  const was = scene._kit ?? {};
  scene._kit = k;
  if (was.led !== k.led) {
    for (const c of ['idle', 'conn', 'sync', 'round', 'rec']) scene.classList.toggle(`st-${c}`, c === k.led);
  }
  scene.classList.toggle('kit-on', k.on);
  scene.classList.toggle('kit-fix', k.fix);
  scene.classList.toggle('kit-gps', k.gps);
  scene.classList.toggle('kit-charging', k.charging);
  if (was.sats !== k.sats || was.fix !== k.fix) {
    for (const s of $$(scene, '.sat')) s.classList.toggle('lit', Number(s.dataset.i) < k.sats);
    for (const l of $$(scene, '.lock')) l.classList.toggle('lit', k.fix && Number(l.dataset.i) < k.sats);
  }
  scene.style.setProperty('--bat', k.battery == null ? '0' : (k.battery / 100).toFixed(3));
  scene.classList.toggle('kit-low', k.battery != null && k.battery <= 20);
  // A swing rocks it and a loud moment sends a ripple: replayed for each new reading.
  const dev = $(scene, '.kit-wob');
  if (dev && k.wob > 0.05 && dev.animate && !scene._still) {
    const a = 2 + k.wob * 9;
    dev.animate([{ transform: 'none' }, { transform: `rotate(${f1(-a)}deg)` }, { transform: `rotate(${f1(a * 0.6)}deg)` }, { transform: `rotate(${f1(-a * 0.25)}deg)` }, { transform: 'none' }],
      { duration: 900, easing: 'cubic-bezier(.3,.7,.3,1)' });
  }
  const ring = $(scene, '.snd-ring');
  if (ring && k.snd > 0.08 && ring.animate && !scene._still) {
    ring.animate([{ transform: 'scale(.3)', opacity: (0.25 + k.snd * 0.6).toFixed(2) }, { transform: `scale(${(1.2 + k.snd * 1.6).toFixed(2)})`, opacity: 0 }],
      { duration: 1100, easing: 'cubic-bezier(.2,.7,.3,1)' });
  }
}

// ---------- a swing's trace ----------
// A swing as the scene draws it, from swingTraces() (capturelog.js): the
// rotation's points on [0, 1] in time (-1.5 s to +0.5 s round the peak) and
// height, the sound's levels in time, and where the peak and the strike are.
const T0 = -1500, T1 = 500;
export function traceData(t) {
  if (!t?.gyro?.length || !t.record) return null;
  const r = t.record, n = t.gyro.length;
  const gMax = Math.max(400, ...t.gyro);
  // The rotation, thinned to at most 160 points (the peak kept).
  const step = Math.max(1, Math.ceil(n / 160));
  const gyro = [];
  for (let i = 0; i < n; i += step) gyro.push([i / (n - 1), t.gyro[i] / gMax]);
  const pi = r.imuPeakIndex ?? t.gyro.indexOf(Math.max(...t.gyro));
  if (!gyro.some(([x]) => Math.abs(x - pi / (n - 1)) < 1e-9)) gyro.push([pi / (n - 1), t.gyro[pi] / gMax]);
  gyro.sort((a, b) => a[0] - b[0]);
  // Sound: one bar per 20 ms, the loudest in it, on a square-root scale as stored.
  const bars = new Array(Math.round((T1 - T0) / 20)).fill(0);
  let loud = 0, loudAt = null;
  (r.env ?? []).forEach((v, j) => {
    const ms = r.envStartMs + (j * 1000) / r.envRateHz;
    const b = Math.floor((ms - T0) / 20);
    if (b >= 0 && b < bars.length) bars[b] = Math.max(bars[b], v / 255);
    if (v > loud) { loud = v; loudAt = ms; }
  });
  return {
    gyro, bars, peakDps: Math.round(Math.max(...t.gyro)),
    peak: pi / (n - 1),
    impact: loud >= 20 && loudAt != null ? (loudAt - T0) / (T1 - T0) : null,
    impactMs: loud >= 20 && loudAt != null ? Math.round(loudAt) : null,
  };
}
// A made-up full swing (until the phone has one): a slow takeaway, the turn
// building through the downswing to the strike, the follow-through.
export function sampleTrace() {
  const gyro = [];
  for (let i = 0; i <= 120; i++) {
    const x = i / 120, ms = T0 + x * (T1 - T0);
    const back = 0.16 * Math.exp(-(((ms + 900) / 260) ** 2));
    const down = ms <= 0 ? Math.exp(-((ms / 150) ** 2)) : Math.exp(-((ms / 260) ** 2));
    const wobble = 0.025 * Math.sin(i * 1.7) * Math.exp(-(((ms + 300) / 600) ** 2));
    gyro.push([x, Math.max(0, back + 0.96 * down + wobble + 0.02)]);
  }
  const bars = Array.from({ length: 100 }, (_, b) => {
    const ms = T0 + b * 20 + 10;
    const hit = ms >= 0 ? Math.exp(-((ms - 10) / 70)) : 0;
    return Math.min(1, 0.05 + 0.03 * Math.abs(Math.sin(b * 2.3)) + 0.9 * hit);
  });
  return { gyro, bars, peakDps: 1380, peak: 0.75, impact: 0.755, impactMs: 10, sample: true };
}

// The board's trace box: x from 70 to 530, rotation from y 500 (none) up to 300,
// and the sound under it.
export const TRACE = { x0: 70, x1: 530, base: 500, top: 300, wave: 566, waveH: 30 };
// The trace runs past a phone's edges; its labels stay inside them.
const LX0 = 116, LX1 = 484;
const tx = (f) => TRACE.x0 + f * (TRACE.x1 - TRACE.x0);
const ty = (v) => TRACE.base - v * (TRACE.base - TRACE.top);
// The rotation's height at time f (0..1), between its points.
export function traceAt(gyro, f) {
  if (!gyro.length) return 0;
  if (f <= gyro[0][0]) return gyro[0][1];
  for (let i = 1; i < gyro.length; i++) {
    const [x1, v1] = gyro[i];
    if (f <= x1) { const [x0, v0] = gyro[i - 1]; return x1 === x0 ? v1 : v0 + ((v1 - v0) * (f - x0)) / (x1 - x0); }
  }
  return gyro.at(-1)[1];
}
export function tracePaths(d) {
  const pts = d.gyro.map(([x, v]) => [tx(x), ty(v)]);
  const line = smoothPath(pts);
  const area = `${line}L${f1(tx(d.gyro.at(-1)[0]))} ${TRACE.base}L${f1(tx(d.gyro[0][0]))} ${TRACE.base}Z`;
  return { line, area };
}

export function traceHtml(d0, { id = 'trace' } = {}) {
  const d = d0 ?? sampleTrace();
  const { line, area } = tracePaths(d);
  const grid = [];
  for (let x = 30; x <= 570; x += 30) grid.push(`<path class="${(x - 70) % 115 === 0 ? 'gm' : 'gl'}" d="M${x} 150V720"/>`);
  for (let y = 160; y <= 720; y += 28) grid.push(`<path class="gl" d="M0 ${y}H${AW}"/>`);
  const ticks = [-1500, -1000, -500, 0, 500].map((ms) => {
    const x = tx((ms - T0) / (T1 - T0));
    return `<path class="sw-tick" d="M${f1(x)} ${TRACE.base}v8"/><text class="sw-tick-t" x="${f1(x)}" y="${TRACE.base + 24}">${ms === 0 ? '0' : `${ms > 0 ? '+' : '−'}${Math.abs(ms) / 1000} s`}</text>`;
  }).join('');
  const bw = (TRACE.x1 - TRACE.x0) / d.bars.length;
  const bars = d.bars.map((v, i) => {
    const h = Math.max(1.2, v * TRACE.waveH);
    return `<rect class="wv" x="${f1(TRACE.x0 + i * bw + bw * 0.18)}" y="${f1(TRACE.wave - h)}" width="${f1(bw * 0.64)}" height="${f1(h * 2)}" rx="${f1(Math.min(2, bw * 0.3))}" style="--i:${i}"/>`;
  }).join('');
  const px = tx(d.peak), py = ty(Math.max(...d.gyro.map(([, v]) => v)));
  const ix = d.impact != null ? tx(d.impact) : null;
  return `
    ${orb('o1', 300, 360, 320)}${orb('o2', 60, 640, 240)}${orb('o3', 560, 220, 220)}
    <div class="ly l-grid">${svg(`<g class="grid">${grid.join('')}</g>`)}</div>
    <div class="ly mv l-trace">${svg(`
      <defs>
        <linearGradient id="${id}-fill" gradientUnits="userSpaceOnUse" x1="0" y1="${TRACE.top}" x2="0" y2="${TRACE.base}"><stop offset="0" class="sf-a"/><stop offset="1" class="sf-b"/></linearGradient>
        <clipPath id="${id}-done"><rect class="sw-clip" x="0" y="0" width="${TRACE.x0}" height="${AH}"/></clipPath>
      </defs>
      <path class="sw-base" d="M${TRACE.x0} ${TRACE.base}H${TRACE.x1}"/>${ticks}
      <path class="sw-area" d="${area}" fill="url(#${id}-fill)"/>
      <path class="sw-dim" d="${line}"/>
      <g clip-path="url(#${id}-done)"><path class="sw-glow" d="${line}"/><path class="sw-line" d="${line}"/></g>
      <text class="sw-k" x="${LX0}" y="${TRACE.base + 24}">SOUND</text>
      <g class="wave">${bars}</g>
      ${ix != null ? `<path class="sw-imp" d="M${f1(ix)} ${TRACE.top - 6}V${TRACE.wave + TRACE.waveH + 6}"/><text class="sw-k imp${ix > LX1 - 104 ? ' r' : ''}" x="${f1(ix > LX1 - 104 ? ix - 8 : ix + 8)}" y="${TRACE.wave + TRACE.waveH + 20}">IMPACT${d.impactMs != null ? ` ${d.impactMs > 0 ? '+' : d.impactMs < 0 ? '−' : ''}${Math.abs(d.impactMs)} ms` : ''}</text>` : ''}
      <circle class="sw-peak" cx="${f1(px)}" cy="${f1(py)}" r="5"/>
      <text class="sw-k sw-pk${px > 380 ? ' r' : ''}" x="${f1(px > 380 ? px - 13 : px + 13)}" y="${f1(py + 4)}">${esc(String(d.peakDps))} °/s</text>
      <g class="sw-head" data-ys="${Array.from({ length: 101 }, (_, i) => f1(ty(traceAt(d.gyro, i / 100)))).join(',')}"><path class="sw-head-l" d="M0 ${TRACE.top - 14}V${TRACE.wave + TRACE.waveH + 6}"/><circle class="sw-head-d" cx="0" cy="${TRACE.base}" r="5.5"/></g>`)}
    </div>`;
}

// ---------- the stages ----------
export const trackerStageHtml = () =>
  `<div class="scn scn-kit kit-big st-idle" data-scene="kit"><div class="scn-art">${kitHtml({ id: 'tk', y: 424, scale: 1.18 })}</div></div><div class="stage-grain"></div>`;
export const captureStageHtml = (d) =>
  `<div class="scn scn-trace" data-scene="trace"><div class="scn-art">${traceHtml(d)}</div></div><div class="stage-grain"></div>`;

// ---------- what the scenes do with the scroll ----------
// The kit rides in with its title and parks; the tracker turns a little as
// you scroll, its orbits with it, and the stars drift slower. Under Reduce
// Motion it stands as the page opens (p 0.35), the layout the spots are for.
// rate: how fast the tracker moves once parked (the Backup page's is quicker,
// so it stays in the gap over its two cards); sky: the stars'.
export const kitScene = ({ rate = 0.32, sky = 0.12 } = {}) => ({
  update(el, fx, { p, still }) {
    const { put, clamp, mix, ease } = fx;
    el._still = !!still;
    const pk = still ? 0.35 : p;
    put($(el, '.l-kit'), 'transform', fx.parkT(pk, rate));
    put($(el, '.l-orb'), 'transform', fx.parkT(pk, rate));
    put($(el, '.l-sky'), 'transform', fx.parkT(pk, sky));
    const q = ease.inOut3(clamp((pk + 0.4) / 1.8));
    put($(el, '.kit-dev'), 'transform', `perspective(1100px) rotateX(${f1(mix(58, 40, q))}deg) rotateZ(${f1(mix(-26, -6, q))}deg) translate3d(0, ${f1(mix(26, 0, ease.out3(clamp((pk + 0.5) / 0.6))))}px, 0)`);
  },
});
export const KIT_SCENE = kitScene();

// The trace rides in and parks; the playhead runs along the swing from the
// takeaway to the follow-through as you read down the page.
export const TRACE_SCENE = {
  update(el, fx, { p, still }) {
    const { put, attr, clamp, ease } = fx;
    const f = still ? 1 : ease.inOut3(clamp((p - 0.3) / 0.95));
    // With Reduce Motion it stays where it sits as the page opens, between
    // the title and the caption.
    put($(el, '.l-trace'), 'transform', fx.parkT(still ? 0.35 : p, 0.3));
    const x = TRACE.x0 + f * (TRACE.x1 - TRACE.x0);
    attr($(el, '.sw-clip'), 'width', f1(x));
    const head = $(el, '.sw-head');
    attr(head, 'transform', `translate(${f1(x)} 0)`);
    const m = memo(el);
    if (!m.has('ys') && head) m.set('ys', String(head.dataset.ys ?? '').split(',').map(Number));
    const ys = m.get('ys') ?? [];
    if (ys.length) attr($(el, '.sw-head-d'), 'cy', f1(ys[Math.round(f * (ys.length - 1))]));
    put($(el, '.sw-head'), 'opacity', still || f >= 1 ? '0' : '1');
  },
};

// The Backup page's backgrounds (0.26.0): one scene for each part of the
// page, drawn in the theme's colours, behind frosted glass like the Stats,
// Home, Rounds and Courses pages. backupfx.js moves them with the scroll.
//
//   file   your rounds as a card file: a wooden drawer of scorecards, newest
//          at the front, each month behind a tabbed divider. Rounds that
//          aren't in a backup yet stand a little proud with a yellow tab;
//          backing up seats them and stamps the drawer's label. Scroll and
//          the front cards tip forward one by one, so you flick back through
//          your last few rounds.
//   kit    the tracker under its satellites (trackerart.js), live.
//   bag    your bag, the clubs you've picked standing in it (woods in their
//          covers at the back, irons, then wedges, and the putter). Pick a
//          club below and it drops into the bag or rises out of it.
//   share  your courses on a small map, each linked up to the course server,
//          with other players round it. Sharing sends a pulse up each link.
//   look   a green on a hill at the end of the day: the sun over it in Light,
//          the moon and stars in Dark. Switching rises the one in.
import { AW, AH, f1, esc, svg, orb, at, stops, smoothPath, memo } from './statsart.js';
import { shortName } from './coursesart.js';
import { kitHtml, kitScene } from './trackerart.js';

const $ = (root, sel) => { const m = memo(root); if (!m.has(sel)) m.set(sel, root.querySelector(sel)); return m.get(sel); };
const $$ = (root, sel) => { const m = memo(root); const k = `*${sel}`; if (!m.has(k)) m.set(k, [...root.querySelectorAll(sel)]); return m.get(k); };
const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const DOW = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

export const SCENE_IDS = ['file', 'kit', 'bag', 'share', 'look'];

// ---------- file: the card file ----------
// The drawer: its front face's top edge (the front cards stand behind it) and
// the front card. Cards further back sit higher (further into the drawer).
export const FILE = { cx: 300, rim: 520, face: 96, bottom: 558, w: 236, h: 172, faces: 4, max: 18 };

// Your rounds as the drawer holds them, front to back: each month's rounds,
// newest first, then that month's divider behind them. entries: rounds as the
// Rounds page has them (roundlist.js roundEntry), newest first. fresh: not in
// a backup yet. Only the first `faces` cards carry their scores.
export function fileItems(entries, lastBackup = null, { max = FILE.max, faces = FILE.faces } = {}) {
  const out = [];
  let month = null, cards = 0;
  for (const e of entries) {
    const d = new Date(e.date);
    const m = `${d.getFullYear()}-${d.getMonth()}`;
    if (month && m !== month) out.push(divider(month));
    month = m;
    if (out.length >= max) break;
    out.push({
      kind: 'card', id: e.id, day: d.getDate(), dow: DOW[d.getDay()], mon: MON[d.getMonth()],
      course: shortName(e.courseName ?? ''), score: e.score ?? null, toPar: e.toPar ?? null,
      cells: e.cells ?? [], full: !!e.full,
      fresh: !lastBackup || (e.round?.finishedAt ?? e.date) > lastBackup,
      face: cards < faces,
    });
    cards++;
    if (out.length >= max) break;
  }
  if (month && out.length < max) out.push(divider(month));
  return out;
}
function divider(key) {
  const [y, m] = key.split('-').map(Number);
  return { kind: 'divider', mon: MON[m], year: y, tone: m % 4 };
}

// Where each item stands: spacing closes up as the drawer fills.
export function fileLayout(items) {
  const n = items.length;
  const s = n <= 6 ? 10 : n <= 10 ? 8 : n <= 14 ? 6.8 : 5.8;
  return items.map((it, k) => {
    const w = FILE.w - k * 0.9;
    const h = it.kind === 'divider' ? FILE.h + 6 : FILE.h;
    const bottom = FILE.bottom - k * s;
    return { k, x: FILE.cx - w / 2, y: bottom - h, w, h, bottom, tab: it.kind === 'divider' ? (k * 7 + 1) % 3 : k % 3 };
  });
}
// The top of the drawer's back wall, a little below the back card's top.
export const backRim = (lay) => (lay.length ? lay.at(-1).y + 54 : FILE.rim - 70);

const cellCls = (v) => (v == null ? '' : v < 0 ? 'u' : v === 0 ? 'e' : v === 1 ? 'o' : 'o2');
function cardFace(it) {
  const tp = it.toPar == null ? '' : it.toPar === 0 ? 'E' : it.toPar > 0 ? `+${it.toPar}` : `−${Math.abs(it.toPar)}`;
  return `<span class="fc-face">
    <span class="fc-top"><b>${it.dow} ${it.day} ${it.mon}</b><em>${esc(it.course)}</em></span>
    <span class="fc-score"><b>${it.score ?? '–'}</b>${tp ? `<i class="${it.toPar < 0 ? 'u' : it.toPar === 0 ? 'e' : 'o'}">${tp}</i>` : ''}</span>
    <span class="fc-strip">${it.cells.slice(0, 18).map((v) => `<i class="${cellCls(v)}"></i>`).join('')}</span>
  </span>`;
}
function itemHtml(it, L) {
  const tabW = it.kind === 'divider' ? 58 : 32;
  const tabX = [16, (L.w - tabW) / 2, L.w - tabW - 16][L.tab];
  const tab = `<span class="fc-tab" style="left:${f1((tabX / L.w) * 100)}%;width:${f1((tabW / L.w) * 100)}%">${it.kind === 'divider' ? `${it.mon}` : it.day}</span>`;
  const cls = it.kind === 'divider' ? `fc fc-div t${it.tone}` : `fc${it.fresh ? ' fresh' : ''}${it.face ? ' faced' : ''}`;
  return `<div class="${cls}" style="${at(L.x, L.y, L.w, L.h)};--k:${L.k}" data-k="${L.k}"><div class="fc-in">${tab}
    ${it.kind === 'card' && it.fresh ? '<span class="fc-new"></span>' : ''}
    ${it.kind === 'divider' ? `<span class="fc-month">${it.mon}<small>${it.year}</small></span>` : it.face ? cardFace(it) : '<span class="fc-lines"></span>'}
  </div></div>`;
}

// The drawer of cards. data: { items, total, safe, when } (safe: everything
// is in a backup; when: the last backup's day, e.g. "24 DEC").
export function fileHtml({ items = [], total = 0, safe = false, when = '' } = {}) {
  const lay = fileLayout(items);
  const rimB = backRim(lay);
  const { rim, face } = FILE;
  const L = 152, R = 448, inL = 172, inR = 428;
  const grain = Array.from({ length: 9 }, (_, i) => {
    const y = rim + 10 + i * 10;
    return `<path d="M${L + 4} ${y}C${L + 70} ${y - 3 + (i % 3)} ${L + 160} ${y + 4} ${R - 4} ${y + (i % 2 ? -2 : 2)}"/>`;
  }).join('');
  const empty = !items.length;
  return `
    ${orb('o1', 300, 380, 300)}${orb('o2', 70, 640, 220)}${orb('o3', 540, 220, 230)}
    <div class="ly l-desk">${svg(`
      <defs>
        <radialGradient id="fl-shadow" cx=".5" cy=".5" r=".5">${stops([[0, 'var(--fl-shadow)', 0.55], [1, 'var(--fl-shadow)', 0]])}</radialGradient>
      </defs>
      <path class="fl-desk" d="M0 ${rim + 66}H${AW}V${AH}H0Z"/>
      <path class="fl-desk-edge" d="M0 ${rim + 66}H${AW}"/>`)}
    </div>
    <div class="ly mv l-file">
      ${svg(`
        <ellipse cx="300" cy="${rim + face + 6}" rx="190" ry="20" fill="url(#fl-shadow)"/>
        <path class="fl-inside" d="M${inL - 6} ${rim}L${inR + 6} ${rim}L${inR - 6} ${f1(rimB)}L${inL + 6} ${f1(rimB)}Z"/>
        <path class="fl-back" d="M${inL + 6} ${f1(rimB - 30)}H${inR - 6}V${f1(rimB)}H${inL + 6}Z"/>
        <path class="fl-rim" d="M${inL + 6} ${f1(rimB - 30)}H${inR - 6}V${f1(rimB - 25)}H${inL + 6}Z"/>
        <path class="fl-side" d="M${L} ${rim}L${inL - 6} ${rim}L${inL + 6} ${f1(rimB - 30)}L${inL} ${f1(rimB - 30)}Z"/>
        <path class="fl-side r" d="M${R} ${rim}L${inR + 6} ${rim}L${inR - 6} ${f1(rimB - 30)}L${inR} ${f1(rimB - 30)}Z"/>`)}
      <div class="fl-cards">${empty
        ? `<div class="fc faced fc-empty" style="${at(FILE.cx - FILE.w / 2, FILE.bottom - FILE.h, FILE.w, FILE.h)};--k:0" data-k="0"><div class="fc-in"><span class="fc-face"><span class="fc-top"><b>YOUR ROUNDS</b></span><span class="fc-hint">File in here as you play</span></span></div></div>`
        : lay.map((l, k) => itemHtml(items[k], l)).reverse().join('')}</div>
      ${svg(`
        <defs>
          <linearGradient id="fl-wood" x1="0" y1="0" x2="0" y2="1">${stops([[0, 'var(--wd-1)'], [0.12, 'var(--wd-2)'], [1, 'var(--wd-3)']])}</linearGradient>
          <linearGradient id="fl-brass" x1="0" y1="0" x2="1" y2="1">${stops([[0, '#f2dc9b'], [0.45, '#c9a24c'], [0.7, '#e8cd84'], [1, '#9c7a2e']])}</linearGradient>
        </defs>
        <path class="fl-face" d="M${L} ${rim}H${R}V${rim + face}H${L}Z" fill="url(#fl-wood)"/>
        <g class="fl-grain">${grain}</g>
        <path class="fl-lip" d="M${L} ${rim}H${R}"/>
        <rect x="246" y="${rim + 14}" width="108" height="40" rx="5" fill="url(#fl-brass)"/>
        <rect class="fl-label" x="252" y="${rim + 19}" width="96" height="30" rx="2.5"/>
        <text class="fl-l1" x="300" y="${rim + 30}">ROUNDS</text>
        <text class="fl-l2" x="300" y="${rim + 45}">${total}</text>
        <circle class="fl-screw" cx="250" cy="${rim + 34}" r="1.7"/><circle class="fl-screw" cx="350" cy="${rim + 34}" r="1.7"/>
        <path class="fl-pull" d="M282 ${rim + 66}a18 14 0 0 0 36 0" fill="none" stroke="url(#fl-brass)"/>
        <rect x="276" y="${rim + 61}" width="10" height="8" rx="2" fill="url(#fl-brass)"/><rect x="314" y="${rim + 61}" width="10" height="8" rx="2" fill="url(#fl-brass)"/>
        <g class="fl-pencil" transform="translate(470 ${rim + 118}) rotate(-18)"><rect x="-58" y="-5" width="96" height="10" rx="2"/><path class="tip" d="M38 -5L54 0L38 5Z"/><path class="lead" d="M50 -1.3L54 0L50 1.3Z"/><rect class="ferrule" x="-58" y="-5" width="10" height="10"/></g>`)}
      <div class="fl-stamp${safe ? ' on' : ''}" style="${at(318, rim + 2, 86, 46)}"><b>BACKED UP</b><small>${esc(when)}</small></div>
    </div>`;
}

// Backed up: the new cards drop into place, their tabs come off, and the
// drawer's label is stamped. Plays once (finished as it is with Reduce Motion).
export function stampFile(stage, when) {
  const scene = stage?.querySelector('.scn-file');
  if (!scene) return;
  const stamp = scene.querySelector('.fl-stamp');
  if (stamp) { const s = stamp.querySelector('small'); if (s) s.textContent = when; }
  scene.classList.remove('stamped');
  void scene.offsetWidth;   // restart the animation
  scene.classList.add('stamped');
  stamp?.classList.add('on');
  for (const c of scene.querySelectorAll('.fc.fresh')) c.classList.remove('fresh');
}

// ---------- bag: the clubs you carry ----------
// Which row a club stands in and how high its head sits (longer clubs stand
// taller). Names as Settings offers them (app.js ALL_CLUBS).
export function clubKind(name) {
  if (/^(Dr|\d+W)$/.test(name)) return 'wood';
  if (/^\d+H$/.test(name)) return 'hybrid';
  if (/^\d+i$/.test(name)) return 'iron';
  return 'wedge';
}
const LOFT = { PW: 46, AW: 50, GW: 52, SW: 56, LW: 60 };
// Woods stand tallest at the back, then the irons, then the wedges in front.
const headTop = (name) => {
  const k = clubKind(name);
  if (name === 'Dr') return 270;
  if (k === 'wood') return 280 + Number(name.replace('W', '')) * 3;
  if (k === 'hybrid') return 300 + Number(name.replace('H', '')) * 2.5;
  if (k === 'iron') return 304 + Number(name.replace('i', '')) * 4.6;
  const loft = LOFT[name] ?? Number(name.replace('°', ''));
  return 362 + (loft - 46) * 0.8;
};
export const BAG = { cx: 300, cuff: 458, rx: 120, ry: 34 };
// Rows across the bag's opening: [entry y, half width].
const ROWS = { back: [446, 78], mid: [458, 96], front: [470, 74] };
// The clubs in the bag, each with its slot: x, the head's top, the shaft's
// foot (in the bag), a slight lean outwards, and how it's drawn.
export function bagLayout(bag = []) {
  const rows = { back: [], mid: [], front: [] };
  for (const name of bag) {
    const k = clubKind(name);
    rows[k === 'wood' || k === 'hybrid' ? 'back' : k === 'iron' ? 'mid' : 'front'].push(name);
  }
  const out = [];
  for (const [row, names] of Object.entries(rows)) {
    const [entry, half] = ROWS[row];
    const n = names.length + (row === 'back' ? 1 : 0);   // the putter stands at the back's end
    const gap = n > 1 ? Math.min(34, (half * 2) / (n - 1)) : 0;
    // With as many in front as in the middle, the front row steps half a gap
    // across, so each wedge stands between two irons and not over one.
    const mid = rows.mid.length;
    const off = row === 'front' && mid > 1 && n > 1 && n % 2 === mid % 2 ? gap / 2 : 0;
    names.forEach((name, i) => {
      const x = BAG.cx + (i - (n - 1) / 2) * gap + off;
      out.push({ name, kind: clubKind(name), row, x, top: headTop(name), foot: entry, lean: (x - BAG.cx) * 0.075 });
    });
    if (row === 'back') {
      // Behind the irons, where its cover isn't hidden by them or hiding one.
      const x = BAG.cx + ((n - 1) / 2) * gap + (n === 1 ? 52 : 0);
      out.push({ name: 'Putter', kind: 'putter', row, x, top: 316, foot: entry, lean: (x - BAG.cx) * 0.075 });
    }
  }
  return out;
}
const label = (name) => (name === 'Dr' ? '1' : /W$|H$/.test(name) ? name.replace('W', '') : /i$/.test(name) ? name.replace('i', '') : name.replace('°', ''));
function headSvg(c, j) {
  const t = label(c.name);
  if (c.kind === 'wood' || c.kind === 'hybrid') {
    const big = c.name === 'Dr' ? 1.12 : c.kind === 'hybrid' ? 0.86 : 1;
    const tone = ['a', 'b', 'c'][j % 3];
    return `<g class="cover ${tone}" transform="translate(30 30) scale(${big}) translate(-30 -30)">
      <path class="cv" d="M30 6C46 6 54 18 53 32C52 44 44 52 39 58L37 74H23L21 58C16 52 8 44 7 32C6 18 14 6 30 6Z"/>
      <path class="rib" d="M11 26C22 30 38 30 49 26M9 36C21 41 39 41 51 36M13 46C24 51 36 51 47 46"/>
      <path class="cuffband" d="M21 60H39L38 70H22Z"/>
      <circle class="pom" cx="30" cy="6" r="7.5"/>
      <circle class="patch" cx="30" cy="32" r="9.5"/><text class="num" x="30" y="36">${esc(t)}</text>
    </g>`;
  }
  if (c.kind === 'putter') {
    return `<g class="cover p"><path class="cv" d="M8 40C8 22 18 12 30 12S52 22 52 40V44H8Z"/><path class="rib" d="M10 34H50"/><path class="cuffband" d="M24 44H36L35 72H25Z"/><text class="num" x="30" y="31">P</text></g>`;
  }
  // Irons and wedges: a chrome blade standing toe up out of the bag, face
  // out, its toe turned away from the middle of the bag.
  const b = bladeShape(c.kind);
  const flip = c.x < BAG.cx;
  const tx = flip ? 56 - b.num[0] : b.num[0];
  return `<g class="irn${c.kind === 'wedge' ? ' wg' : ''}">
    <g${flip ? ' transform="matrix(-1 0 0 1 56 0)"' : ''}>
      <path class="irn-hosel" d="M28 58L25.6 41"/>
      <path class="irn-hd" d="${b.d}"/><path class="irn-sole" d="${b.sole}"/><path class="irn-gr" d="${b.grooves}"/></g>
    <text class="irn-n" x="${f1(tx)}" y="${f1(b.num[1])}" transform="rotate(${flip ? -BLADE.ang : BLADE.ang} ${f1(tx)} ${f1(b.num[1])})">${esc(t)}</text>
  </g>`;
}
// The blade as it stands in the bag: the heel on the hosel at o, running out
// to the toe at ang degrees, with the sole along its top edge. [length, face
// height at the heel, at the toe]: wedges are shorter and taller.
const BLADE = { o: [25, 42], ang: -27, iron: [30, 14, 18], wedge: [27, 15, 21] };
const blades = new Map();
const bladeShape = (kind) => {
  const k = kind === 'wedge' ? 'wedge' : 'iron';
  if (!blades.has(k)) blades.set(k, drawBlade(BLADE[k]));
  return blades.get(k);
};
function drawBlade([L, H, Ht]) {
  const a = (BLADE.ang * Math.PI) / 180, u = [Math.cos(a), Math.sin(a)], n = [u[1], -u[0]];
  const P = (s, t) => [BLADE.o[0] + s * u[0] + t * n[0], BLADE.o[1] + s * u[1] + t * n[1]];
  const h = (s) => H + ((Ht - H) * s) / L;
  const pt = (q) => `${f1(q[0])} ${f1(q[1])}`;
  const heel = P(0, 0), toe = P(L, 0), toeTop = P(L - 3, Ht), heelTop = P(0, H);
  const d = `M${pt(heel)}L${pt(toe)}C${pt(P(L + 6, 1))} ${pt(P(L + 3, Ht + 1))} ${pt(toeTop)}L${pt(heelTop)}C${pt(P(-4, H - 1))} ${pt(P(-3, 1))} ${pt(heel)}Z`;
  const sole = `M${pt(P(2, H - 1.6))}L${pt(P(L - 4, Ht - 1.4))}`;
  const grooves = [0.3, 0.5, 0.7].map((k) => `M${pt(P(3, k * h(3)))}L${pt(P(L * 0.46, k * h(L * 0.46)))}`).join('');
  return { d, sole, grooves, num: P(L * 0.72, h(L * 0.72) * 0.5 - 3.6) };
}
function clubHtml(c, j) {
  const h = c.foot - c.top + 30;   // the shaft runs on into the bag
  return `<div class="club-s" data-club="${esc(c.name)}" style="${at(c.x - 30, c.top, 60, h)};--lean:${f1(c.lean)}deg">
    <div class="cl-in"><svg viewBox="0 0 60 ${f1(h)}" preserveAspectRatio="xMidYMin meet" aria-hidden="true" focusable="false">
      <path class="bshaft" d="M${c.kind === 'putter' ? 30 : c.kind === 'wood' || c.kind === 'hybrid' ? 30 : 28} ${c.kind === 'wood' || c.kind === 'hybrid' || c.kind === 'putter' ? 70 : 58}L30 ${f1(h)}"/>
      ${headSvg(c, j)}</svg></div></div>`;
}
export function bagHtml(bag = []) {
  const clubs = bagLayout(bag);
  const { cx, cuff, rx, ry } = BAG;
  return `
    ${orb('o1', 300, 360, 300)}${orb('o2', 60, 560, 220)}${orb('o3', 540, 700, 240)}
    <div class="ly mv l-bag">
      ${svg(`
        <defs><linearGradient id="bg-in" x1="0" y1="0" x2="0" y2="1">${stops([[0, 'var(--bg-deep)'], [1, 'var(--bg-dark)']])}</linearGradient>
          <linearGradient id="irn-g" x1=".1" y1="0" x2=".45" y2="1">${stops([[0, 'var(--ir-a)'], [0.42, 'var(--ir-b)'], [0.58, 'var(--ir-c)'], [1, 'var(--ir-d)']])}</linearGradient>
          <linearGradient id="wg-g" x1=".1" y1="0" x2=".45" y2="1">${stops([[0, 'var(--wg-a)'], [0.5, 'var(--wg-b)'], [1, 'var(--wg-c)']])}</linearGradient></defs>
        <ellipse class="bg-back" cx="${cx}" cy="${cuff}" rx="${rx}" ry="${ry}"/>
        <ellipse cx="${cx}" cy="${cuff + 3}" rx="${rx - 9}" ry="${ry - 7}" fill="url(#bg-in)"/>
        <path class="bg-div" d="M${cx - 70} ${cuff - 10}L${cx - 64} ${cuff + 14}M${cx + 70} ${cuff - 10}L${cx + 64} ${cuff + 14}M${cx - 96} ${cuff + 2}H${cx + 96}"/>`)}
      <div class="bag-clubs">${clubs.map(clubHtml).join('')}</div>
      ${svg(`
        <defs>
          <linearGradient id="bg-body" x1="0" y1="0" x2="1" y2="0">${stops([[0, 'var(--bg-dark)'], [0.22, 'var(--bg-main)'], [0.55, 'var(--bg-light)'], [0.85, 'var(--bg-main)'], [1, 'var(--bg-dark)']])}</linearGradient>
          <linearGradient id="bg-trim" x1="0" y1="0" x2="1" y2="0">${stops([[0, 'var(--bg-trim-d)'], [0.5, 'var(--bg-trim)'], [1, 'var(--bg-trim-d)']])}</linearGradient>
        </defs>
        <path class="bg-body" d="M${cx - rx} ${cuff}C${cx - rx + 2} ${cuff + 150} ${cx - rx + 14} ${cuff + 300} ${cx - rx + 18} ${AH + 40}H${cx + rx - 18}C${cx + rx - 14} ${cuff + 300} ${cx + rx - 2} ${cuff + 150} ${cx + rx} ${cuff}A${rx} ${ry} 0 0 1 ${cx - rx} ${cuff}Z" fill="url(#bg-body)"/>
        <path class="bg-band" d="M${cx - rx + 1} ${cuff + 52}C${cx - 60} ${cuff + 80} ${cx + 60} ${cuff + 80} ${cx + rx - 1} ${cuff + 52}V${cuff + 66}C${cx + 60} ${cuff + 94} ${cx - 60} ${cuff + 94} ${cx - rx + 1} ${cuff + 66}Z" fill="url(#bg-trim)"/>
        <path class="bg-front" d="M${cx - rx} ${cuff}A${rx} ${ry} 0 0 0 ${cx + rx} ${cuff}" />
        <path class="bg-stitch" d="M${cx - rx + 8} ${cuff + 8}A${rx - 8} ${ry - 4} 0 0 0 ${cx + rx - 8} ${cuff + 8}"/>
        <rect class="bg-pocket" x="${cx - 62}" y="${cuff + 128}" width="124" height="200" rx="26"/>
        <path class="bg-zip" d="M${cx - 50} ${cuff + 146}H${cx + 50}"/>
        <g class="bg-logo" transform="translate(${cx} ${cuff + 214})"><path class="pole" d="M-6 26V-22"/><path class="pennant" d="M-6 -22L20 -12L-6 -2Z"/><ellipse class="cup" cx="2" cy="27" rx="15" ry="4"/></g>
        <path class="bg-strap" d="M${cx + rx - 6} ${cuff + 40}C${cx + rx + 60} ${cuff + 120} ${cx + rx + 40} ${cuff + 300} ${cx + rx - 4} ${cuff + 360}"/>`)}
    </div>`;
}

// The bag after a change: clubs taken out drop into it, new ones rise out of
// it, the rest move along to make room.
export function setBag(stage, bag) {
  const scene = stage?.querySelector('.scn-bag');
  const host = scene?.querySelector('.bag-clubs');
  if (!host) return;
  const next = bagLayout(bag);
  const have = new Map([...host.querySelectorAll('.club-s')].map((el) => [el.dataset.club, el]));
  const tmp = document.createElement('div');
  next.forEach((c, j) => {
    const el = have.get(c.name);
    if (el && !el.classList.contains('gone')) {
      el.style.left = `${((c.x - 30) / AW) * 100}%`;
      el.style.setProperty('--lean', `${f1(c.lean)}deg`);
      have.delete(c.name);
      return;
    }
    el?.remove();
    tmp.innerHTML = clubHtml(c, j);
    const fresh = tmp.firstElementChild;
    fresh.classList.add('gone');
    host.appendChild(fresh);
    requestAnimationFrame(() => requestAnimationFrame(() => fresh.classList.remove('gone')));
  });
  for (const el of have.values()) {
    if (el.dataset.club === 'Putter') continue;
    el.classList.add('gone');
    setTimeout(() => { if (el.classList.contains('gone')) el.remove(); }, 900);
  }
}

// ---------- share: your courses and the course server ----------
// Your courses on a small map in the open stretch, each a pin, from their
// centres (a lone course in the middle).
export const SHARE_BOX = { x0: 160, x1: 440, y0: 372, y1: 474 };
export const HUB = { x: 300, y: 246 };
export function sharePins(courses) {
  const pts = courses.map((c) => ({ c, p: c.centre ?? c.holes?.find((h) => h.green)?.green ?? null })).filter((x) => x.p);
  if (!pts.length) return [];
  const lat0 = pts.reduce((a, x) => a + x.p.lat, 0) / pts.length;
  const kx = Math.cos((lat0 * Math.PI) / 180);
  const xs = pts.map((x) => x.p.lon * kx), ys = pts.map((x) => -x.p.lat);
  const [ax, bx, ay, by] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const { x0, x1, y0, y1 } = SHARE_BOX;
  const sc = Math.min((x1 - x0) / Math.max(1e-9, bx - ax), (y1 - y0) / Math.max(1e-9, by - ay));
  const mx = (ax + bx) / 2, my = (ay + by) / 2;
  // Half the map, half an even spread in the same order: courses keep their
  // places relative to each other, but a cluster of them opens out.
  const n = pts.length;
  const rank = (vs) => { const o = vs.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]); const r = []; o.forEach(([, i], k) => { r[i] = k / (n - 1); }); return r; };
  const rx = n > 1 ? rank(xs) : [0.5], ry = n > 1 ? rank(ys) : [0.5];
  const placed = pts.map((x, i) => ({
    id: x.c.id, name: shortName(x.c.name),
    x: n === 1 ? (x0 + x1) / 2 : ((x0 + x1) / 2 + (xs[i] - mx) * sc + x0 + rx[i] * (x1 - x0)) / 2,
    y: n === 1 ? (y0 + y1) / 2 : ((y0 + y1) / 2 + (ys[i] - my) * sc + y0 + ry[i] * (y1 - y0)) / 2,
  }));
  // Courses on top of each other (a few hundred metres apart) are nudged apart.
  for (let pass = 0; pass < 6; pass++) {
    for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++) {
      const a = placed[i], b = placed[j], d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d < 34) {
        const ux = d ? (b.x - a.x) / d : 1, uy = d ? (b.y - a.y) / d : 0, push = (34 - d) / 2;
        a.x -= ux * push; a.y -= uy * push; b.x += ux * push; b.y += uy * push;
      }
    }
  }
  return placed;
}
// Where each pin's name goes: under it, else to one side, else above, as long
// as it touches no other name or pin and stays on a phone's screen. A name
// with nowhere to go is left off. Gives id -> { x, y, anchor } (from the pin).
export function labelled(pins) {
  const boxes = [], out = new Map();
  const hit = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
  const pinBox = (p) => ({ x0: p.x - 13, x1: p.x + 13, y0: p.y - 33, y1: p.y + 4 });
  for (const p of pins) {
    const w = p.name.length * 6.6 + 4;
    const spots = [
      { x: 0, y: 18, anchor: 'middle', box: [-w / 2, w / 2, 7, 21] },
      { x: 16, y: -15, anchor: 'start', box: [14, 14 + w, -26, -12] },
      { x: -16, y: -15, anchor: 'end', box: [-14 - w, -14, -26, -12] },
      { x: 0, y: -39, anchor: 'middle', box: [-w / 2, w / 2, -50, -36] },
    ];
    for (const sp of spots) {
      const [a, b, c, d] = sp.box;
      const box = { x0: p.x + a, x1: p.x + b, y0: p.y + c, y1: p.y + d };
      if (box.x0 < 108 || box.x1 > 492) continue;
      if (boxes.some((o) => hit(o, box)) || pins.some((q) => hit(pinBox(q), box))) continue;
      boxes.push(box);
      out.set(p.id, { x: sp.x, y: sp.y, anchor: sp.anchor });
      break;
    }
  }
  return out;
}
const linkPath = (p) => {
  const mx = (p.x + HUB.x) / 2 + (p.x - HUB.x) * 0.35, my = (p.y + HUB.y) / 2 - 40;
  return `M${f1(p.x)} ${f1(p.y - 14)}Q${f1(mx)} ${f1(my)} ${HUB.x} ${HUB.y + 26}`;
};
// Other players' phones round the server, low enough to stay clear of the
// words under the title while the scene rides in with it.
const PLAYERS = [[196, 200], [404, 200], [142, 240], [458, 240], [126, 306], [474, 306]];
export function shareHtml(courses = []) {
  const pins = sharePins(courses);
  const shown = labelled(pins);
  const players = PLAYERS.map(([x, y], i) => `<path class="sh-pl-l" d="M${x} ${y}L${HUB.x} ${HUB.y}"/><g class="sh-pl" transform="translate(${x} ${y})" style="--i:${i}"><rect x="-6" y="-10" width="12" height="20" rx="3"/><circle cx="0" cy="6.5" r="1.2"/></g>`).join('');
  const dots = [];
  for (let x = 20; x < AW; x += 26) for (let y = 120; y < 720; y += 26) dots.push(`M${x} ${y}h.01`);
  return `
    ${orb('o1', 300, 300, 300)}${orb('o2', 80, 600, 230)}${orb('o3', 540, 640, 230)}
    <div class="ly l-dots">${svg(`<path class="sh-dots" d="${dots.join('')}"/>`)}</div>
    <div class="ly mv l-share">${svg(`
      <g class="sh-players">${players}</g>
      <circle class="sh-halo h2" cx="${HUB.x}" cy="${HUB.y}" r="78"/><circle class="sh-halo" cx="${HUB.x}" cy="${HUB.y}" r="52"/>
      <g class="sh-links">${pins.map((p) => `<path class="sh-link" data-id="${esc(p.id)}" d="${linkPath(p)}"/><path class="sh-pulse" data-id="${esc(p.id)}" d="${linkPath(p)}" pathLength="100"/>`).join('')}</g>
      <g class="sh-hub" transform="translate(${HUB.x} ${HUB.y})">
        <rect class="sv" x="-46" y="-30" width="92" height="18" rx="5"/><rect class="sv" x="-46" y="-9" width="92" height="18" rx="5"/><rect class="sv" x="-46" y="12" width="92" height="18" rx="5"/>
        <circle class="sv-led" cx="-34" cy="-21" r="2.6"/><circle class="sv-led b" cx="-34" cy="0" r="2.6"/><circle class="sv-led c" cx="-34" cy="21" r="2.6"/>
        <path class="sv-vent" d="M8 -21H36M8 0H36M8 21H36"/>
        <text class="sh-hub-t" y="52">COURSE SERVER</text>
      </g>
      <g class="sh-pins">${pins.map((p, i) => `<g class="sh-pin" data-id="${esc(p.id)}" transform="translate(${f1(p.x)} ${f1(p.y)})" style="--i:${i}">
        <path class="pn" d="M0 2C-9 -8 -12 -13 -12 -19A12 12 0 0 1 12 -19C12 -13 9 -8 0 2Z"/><circle class="pn-dot" cx="0" cy="-19" r="4.6"/>
        <path class="pn-tick" d="M-5 -19l3.4 3.4L5.4 -23"/>
        ${shown.has(p.id) ? ((t) => `<text class="pn-t" x="${t.x}" y="${t.y}" text-anchor="${t.anchor}">${esc(p.name.toUpperCase())}</text>`)(shown.get(p.id)) : ''}</g>`).join('')}</g>`)}
    </div>`;
}
// Sharing: each course's link lights as it goes up, and ticks when it's done.
export function shareState(stage, id, state) {
  const scene = stage?.querySelector('.scn-share');
  if (!scene) return;
  if (id == null) { scene.classList.toggle('sh-busy', state === 'busy'); return; }
  for (const el of scene.querySelectorAll(`[data-id="${CSS.escape(String(id))}"]`)) {
    el.classList.toggle('up', state === 'up');
    el.classList.toggle('ok', state === 'ok');
    el.classList.toggle('fail', state === 'fail');
  }
}

// ---------- look: day and night ----------
export function lookHtml() {
  const stars = Array.from({ length: 64 }, (_, i) => {
    const x = (i * 97.3 + 11) % AW, y = 60 + ((i * 53.9) % 330);
    return `<circle cx="${f1(x)}" cy="${f1(y)}" r="${(0.7 + (i % 5) * 0.3).toFixed(2)}" style="--i:${i % 7}"/>`;
  }).join('');
  const far = smoothPath([[-40, 520], [60, 488], [170, 502], [260, 470], [360, 492], [470, 462], [560, 486], [660, 470]]);
  const mid = smoothPath([[-40, 586], [80, 552], [190, 574], [300, 548], [420, 570], [520, 540], [660, 566]]);
  const near = smoothPath([[-40, 664], [90, 626], [210, 640], [300, 614], [400, 632], [520, 608], [660, 640]]);
  const trees = [[120, 494, 16], [146, 498, 12], [452, 470, 15], [474, 474, 11], [214, 492, 10]].map(([x, y, r]) =>
    `<ellipse cx="${x}" cy="${y - r * 0.8}" rx="${r}" ry="${r * 1.15}"/>`).join('');
  return `
    <div class="ly lk-sky"></div>
    <div class="ly mv l-heaven">${svg(`<g class="lk-stars">${stars}</g>`)}
      <i class="lk-sun"></i><i class="lk-moon"></i></div>
    ${orb('o1', 430, 260, 220)}
    <div class="ly mv l-far">${svg(`<path class="lk-far" d="${far}L660 ${AH}H-40Z"/><g class="lk-trees">${trees}</g>`)}</div>
    <div class="ly mv l-mid">${svg(`<path class="lk-mid" d="${mid}L660 ${AH}H-40Z"/>`)}</div>
    <div class="ly mv l-near">${svg(`<path class="lk-near" d="${near}L660 ${AH}H-40Z"/>
      <ellipse class="lk-green" cx="300" cy="620" rx="88" ry="15"/><ellipse class="lk-cup" cx="306" cy="620" rx="5" ry="1.8"/>
      <path class="lk-pole" d="M306 620V532"/>`)}
      <i class="flag" style="${at(306, 532, 42, 26)}"><svg viewBox="0 0 46 28" aria-hidden="true"><path d="M0 1C10 -1 18 5 28 3S40 2 46 4L44 23C36 21 28 25 18 24S6 21 0 23Z"/></svg></i>
    </div>`;
}
// After switching theme: the sun (or the moon and stars) rises in.
export function riseLook(stage) {
  const scene = stage?.querySelector('.scn-look');
  if (!scene) return;
  scene.classList.remove('lk-rise');
  void scene.offsetWidth;
  scene.classList.add('lk-rise');
  setTimeout(() => scene.classList.remove('lk-rise'), 2400);
}

// ---------- the stage ----------
// data: { file: fileHtml's data, bag, courses }
export function backupStageHtml(data = {}) {
  const art = {
    file: fileHtml(data.file),
    kit: kitHtml({ id: 'bk', y: 505 }),
    bag: bagHtml(data.bag),
    share: shareHtml(data.courses),
    look: lookHtml(),
  };
  return `${SCENE_IDS.map((id) => `<div class="scn scn-${id}${id === 'kit' ? ' st-idle' : ''}" data-scene="${id}"><div class="scn-art">${art[id]}</div></div>`).join('')}
    <div class="stage-grain"></div>`;
}

// ---------- what each scene does with the scroll ----------
// p: screen heights scrolled since the scene came in (see scrollfx.js).
export const BACKUP_SCENES = {
  file: {
    update(el, fx, { p, still }) {
      const { put, clamp, ease } = fx;
      put($(el, '.l-file'), 'transform', still ? 'none' : fx.parkT(p, 0.3));
      // Flick back through the front cards: each tips forward in turn.
      const cards = $$(el, '.fc');
      const n = Math.min(3, Math.max(0, cards.length - 1));
      const f = still ? 0 : clamp((p - 0.38) * 5, 0, n);
      for (const c of cards) {
        const k = Number(c.dataset.k);
        const tip = k < n ? ease.inOut3(clamp(f - k)) : 0;
        const inner = c.firstElementChild;
        put(inner, 'transform', tip ? `perspective(640px) translate3d(0, ${f1(tip * 26)}px, 0) rotateX(${f1(-tip * 86)}deg)` : 'none');
        put(inner, 'opacity', tip > 0.7 ? f1(1 - (tip - 0.7) / 0.3) : '1');
      }
    },
  },
  kit: kitScene({ rate: 0.6, sky: 0.3 }),
  bag: {
    update(el, fx, { p, still }) {
      const { put, span, ease } = fx;
      // It rides in with its title and parks a little later than most, so the
      // clubs stand in the open stretch under the title, not behind it.
      put($(el, '.l-bag'), 'transform', still ? 'none' : fx.parkT(p - 0.3, 0.28));
      // The clubs rise out of the bag one after another as it arrives.
      $$(el, '.cl-in').forEach((c, j) => {
        const r = still ? 1 : ease.out3(span(p, -0.42 + j * 0.022, -0.06 + j * 0.022));
        put(c, 'transform', r >= 1 ? 'none' : `translate3d(0, ${f1((1 - r) * 140)}%, 0)`);
      });
    },
  },
  share: {
    update(el, fx, { p, still }) {
      const { put, draw, span, ease } = fx;
      put($(el, '.l-share'), 'transform', still ? 'none' : fx.parkT(p - 0.3, 0.3));
      // The links draw up from each course to the server as it arrives.
      $$(el, '.sh-link').forEach((l, j) => draw(l, still ? 1 : ease.out3(span(p, -0.36 + j * 0.04, 0.02 + j * 0.04))));
    },
  },
  look: {
    update(el, fx, { p, still }) {
      const { put, mix, clamp } = fx;
      if (still) { for (const s of ['.l-far', '.l-mid', '.l-near', '.l-heaven']) put($(el, s), 'transform', 'none'); return; }
      put($(el, '.l-near'), 'transform', fx.parkT(p, 0.34));
      put($(el, '.l-mid'), 'transform', fx.parkT(p, 0.22));
      put($(el, '.l-far'), 'transform', fx.parkT(p, 0.12));
      // The sun (or the moon) sinks a little as you read on.
      put($(el, '.l-heaven'), 'transform', `${fx.parkT(p, 0.06)} translate3d(0, ${f1(mix(0, 44, clamp(p / 1.4)))}px, 0)`);
    },
  },
};

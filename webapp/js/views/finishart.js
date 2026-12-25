// The round's finish (0.29.0): the drawings. A paper scorecard (the club's
// card, printed in the course green, filled in in pencil), the golf pencil
// that totals it and signs it, the club's rubber stamp, the medals for
// personal bests, and the scenes behind the page:
//
//   Day        the round's day, as on its scorecard (cardart.js): the season
//              it was played, in its weather and wind
//   Bests      an honour board of the round's personal bests, in gold leaf
//              (silver in Dark), its lines going up one by one (the home
//              page's board, homeart.js)
//   Practice   the Stats page's scene for the part of the game to practise
//              (statsart.js): the putting green, the bunker, the approach
//              or the tee
//
// The card is three drawings on top of each other: the paper (printed once),
// the pencil's ink (scores, rings, totals) and the signature, so writing on
// it never redraws the paper. The pencil and the stamp are elements of their
// own, moved by transform (views/finish.js and finishfx.js move them).
import { f1, rng, esc, stops, tint, penCircle, penBox, at, orb, sceneArt, SCENES as STATS_SCENES } from './statsart.js';
import { HOME_SCENES } from './homeart.js';
import { daySceneHtml, CARD_SCENES } from './cardart.js';
import { holeLabel } from '../stats.js';
import { fitBox, strokePath } from '../signature.js';
import { placeName } from '../bests.js';

// ---------- the card ----------
// Card units: 360 across. A margin, a label column, nine holes, a total
// column; per nine a header band, par, score and (when the putts were kept)
// putts; then a footer with the signature, the stamp and the total.
export const C = { W: 360, x0: 12, lab: 38, col: 29, tot: 37, title: 46, head: 20, par: 18, score: 32, putts: 16, gap: 10, foot: 78 };
const X1 = C.W - C.x0;
const colX = (i) => C.x0 + C.lab + C.col * i;
const cx = (i) => colX(i) + C.col / 2;
const TX = colX(9), TCX = TX + C.tot / 2;
const pct = (v, of) => `${((v / of) * 100).toFixed(3)}%`;
export const toParWord = (v) => (v === 0 ? 'LEVEL PAR' : `${Math.abs(v)} ${v < 0 ? 'UNDER' : 'OVER'}`);
const toParShort = (v) => (v === 0 ? 'E' : v > 0 ? `+${v}` : `−${-v}`);

// Where everything goes for a round (r: deriveRound): the nines, the footer,
// each score's cell, the totals, the signature's box and the stamp.
export function cardLayout(r) {
  const holes = r.holes;
  const nines = [];
  for (let i = 0; i < holes.length; i += 9) nines.push(holes.slice(i, i + 9));
  if (!nines.length) nines.push([]);
  const putts = r.puttHoles > 0 && r.puttHoles >= Math.ceil(r.holesPlayed / 2);
  const bh = C.head + C.par + C.score + (putts ? C.putts : 0);
  let y = C.title, i = 0;
  const one = nines.length === 1;
  const blocks = nines.map((hs, k) => {
    const b = {
      k, y, holes: hs, label: one ? 'TOT' : k === 0 ? 'OUT' : k === 1 ? 'IN' : '+9',
      rows: { head: y, par: y + C.head, score: y + C.head + C.par, putts: y + C.head + C.par + C.score, end: y + bh },
      cells: hs.map((h, j) => ({ i: i + j, h, x: cx(j) })),
      score: hs.filter((h) => h.complete).reduce((a, h) => a + h.score, 0),
      par: hs.reduce((a, h) => a + h.par, 0),
      putts: hs.filter((h) => h.complete).reduce((a, h) => a + (h.putts ?? 0), 0),
      any: hs.some((h) => h.complete),
    };
    i += hs.length;
    y += bh + C.gap;
    return b;
  });
  const F = y - C.gap + 12;
  return {
    W: C.W, H: F + C.foot, F, putts, blocks, one,
    sigBox: { x: 22, y: F + 6, w: 160, h: 40 },
    sigLine: F + 49,
    stamp: { x: 234, y: F + 38, r: 35 },
    total: { x: 314, y: F + 38, box: { x: 282, y: F + 4, w: 66, h: 66 } },
  };
}

// Each score's tilt and nudge, so it looks written: the same for a hole every
// time (also on the share picture, views/shareart.js).
export const hand = (i, seed) => {
  const R = rng(seed * 31 + i * 7 + 5);
  return { tilt: (R() - 0.5) * 9, dx: (R() - 0.5) * 2.2, dy: (R() - 0.5) * 2.4, s: 0.94 + R() * 0.12 };
};
// Rings: circles under par, boxes over, two for an eagle or a double.
export function rings(x, y, d, big, seed) {
  if (!d) return [];
  const r = big ? 13 : 10.8, h = big ? 12.4 : 9.9;
  const one = d < 0 ? penCircle(x, y, r, seed) : penBox(x, y, h, seed);
  const two = Math.abs(d) >= 2 ? (d < 0 ? penCircle(x, y, r + 2.7, seed + 3) : penBox(x, y, h + 2.6, seed + 3)) : null;
  return [one, two].filter(Boolean);
}

// The paper: printed once (club, date, the grid, the holes, the pars).
function paperSvg({ L, course, round, when }) {
  const { blocks, F, H } = L;
  const grid = [], text = [];
  for (const b of blocks) {
    const { rows } = b;
    const top = rows.par, bot = rows.end;
    // Lines between the rows and the columns (under the dark band).
    for (const yy of [rows.score, rows.putts, ...(L.putts ? [rows.putts + C.putts] : [])].filter((v) => v < bot - 0.5)) grid.push(`M${C.x0} ${yy}H${X1}`);
    for (let j = 0; j <= 9; j++) grid.push(`M${colX(j)} ${top}V${bot}`);
    text.push(`<path class="fin-band" d="M${C.x0} ${rows.head}H${X1}V${rows.par}H${C.x0}Z"/>`);
    text.push(`<text class="fin-lab fin-hd" x="${C.x0 + 5}" y="${rows.head + 13.6}">HOLE</text>`);
    b.cells.forEach((c) => text.push(`<text class="fin-hn fin-c" x="${c.x}" y="${rows.head + 14}">${esc(holeLabel(c.h.hole))}</text>`));
    for (let j = b.cells.length; j < 9; j++) text.push(`<path class="fin-void" d="M${colX(j)} ${top}h${C.col}V${bot}h${-C.col}Z"/>`);
    text.push(`<text class="fin-hn fin-c tot" x="${TCX}" y="${rows.head + 14}">${b.label}</text>`);
    text.push(`<text class="fin-lab" x="${C.x0 + 5}" y="${rows.par + 12.6}">PAR</text>`);
    b.cells.forEach((c) => text.push(`<text class="fin-par fin-c" x="${c.x}" y="${rows.par + 13}">${c.h.par}</text>`));
    text.push(`<text class="fin-par fin-c" x="${TCX}" y="${rows.par + 13}">${b.par}</text>`);
    text.push(`<text class="fin-lab" x="${C.x0 + 5}" y="${rows.score + 19.5}">SCORE</text>`);
    if (L.putts) text.push(`<text class="fin-lab" x="${C.x0 + 5}" y="${rows.putts + 11.4}">PUTTS</text>`);
    text.push(`<rect class="fin-box" x="${C.x0}" y="${rows.head}" width="${X1 - C.x0}" height="${bot - rows.head}" rx="3"/>`);
    // The total column, a shade darker.
    text.push(`<path class="fin-totcol" d="M${TX} ${top}H${X1}V${bot}H${TX}Z"/>`);
  }
  const d = new Date(round.date);
  const ok = !Number.isNaN(d.getTime());
  const day = ok ? d.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }).toUpperCase() : '';
  const wk = ok ? d.toLocaleDateString('en-AU', { weekday: 'long' }).toUpperCase() : '';
  const club = String(course?.name ?? 'Golf club').toUpperCase();
  const tees = [round.tee?.name ? `${String(round.tee.name).toUpperCase()} TEES` : '', when].filter(Boolean).join(' · ');
  const { sigBox: sb, total: t } = L;
  return `<svg class="fin-paper" viewBox="0 0 ${C.W} ${H}" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="fin-pg" x1="0" y1="0" x2=".35" y2="1">${stops([[0, 'var(--fin-paper-1)'], [0.62, 'var(--fin-paper-2)'], [1, 'var(--fin-paper-3)']])}</linearGradient>
      <radialGradient id="fin-pv" cx=".5" cy=".42" r=".75">${stops([[0.6, 'var(--fin-paper-2)', 0], [1, 'var(--fin-edge)', 0.55]])}</radialGradient>
    </defs>
    <rect class="fin-sheet" width="${C.W}" height="${H}" rx="12" fill="url(#fin-pg)"/>
    <rect width="${C.W}" height="${H}" rx="12" fill="url(#fin-pv)"/>
    <rect class="fin-frame" x="5.5" y="5.5" width="${C.W - 11}" height="${H - 11}" rx="8"/>
    <g class="fin-crest" transform="translate(${C.x0 + 13} 23)"><circle r="10.5"/><path d="M-2.6 6V-6.4l7 2.6-7 2.6"/><path d="M-6 6h7.4"/></g>
    <text class="fin-club" x="${C.x0 + 30}" y="21">${esc(club.length > 30 ? `${club.slice(0, 29).trim()}…` : club)}</text>
    <text class="fin-small" x="${C.x0 + 30}" y="33.5">${esc(tees)}</text>
    <text class="fin-date fin-e" x="${X1}" y="21">${esc(day)}</text>
    <text class="fin-small fin-e" x="${X1}" y="33.5">${esc(wk)}</text>
    <path class="fin-grid" d="${grid.join('')}"/>
    ${text.join('')}
    <path class="fin-sigln" d="M${sb.x} ${L.sigLine}H${sb.x + sb.w}"/>
    <path class="fin-cross" d="M${sb.x + 1} ${L.sigLine - 9.5}l5.4 5.4m0 -5.4l-5.4 5.4"/>
    <text class="fin-lab" x="${sb.x}" y="${L.sigLine + 11.5}">PLAYER'S SIGNATURE</text>
    <rect class="fin-totbox" x="${t.box.x}" y="${t.box.y}" width="${t.box.w}" height="${t.box.h}" rx="4"/>
    <text class="fin-lab fin-c" x="${t.x}" y="${t.box.y + 12}">TOTAL</text>
  </svg>`;
}

// The pencil's ink: the scores, their rings, the putts, the totals. Each
// carries its place (data-i, data-b) for the pencil and the reveal.
function inkSvg({ L, r, seed }) {
  const out = [];
  const marks = [];
  for (const b of L.blocks) {
    const { rows } = b;
    for (const c of b.cells) {
      const h = c.h, k = hand(c.i, seed);
      const y = rows.score + C.score / 2;
      const txt = h.complete ? String(h.score) : h.started ? '·' : '';
      if (txt) {
        out.push(`<g class="fin-sc" data-i="${c.i}" transform="translate(${f1(c.x + k.dx)} ${f1(y + k.dy)}) rotate(${f1(k.tilt)}) scale(${k.s.toFixed(3)})"><text class="fin-c" y="7.6">${txt}</text></g>`);
      }
      if (h.complete) {
        rings(c.x + k.dx * 0.4, y + 0.2, h.toPar, h.score >= 10, seed * 13 + c.i * 7).forEach((d, j) => {
          marks.push(`<path class="fin-mk ${h.toPar < 0 ? 'under' : 'over'}" data-i="${c.i}" data-j="${j}" pathLength="1" d="${d}"/>`);
        });
        if (L.putts && h.putts != null) {
          out.push(`<text class="fin-pt fin-c" data-i="${c.i}" x="${f1(c.x + k.dx * 0.5)}" y="${rows.putts + 11.6}">${h.putts}</text>`);
        }
      }
    }
    const ty = rows.score + C.score / 2;
    if (b.any) out.push(`<g class="fin-bt" data-b="${b.k}" transform="translate(${f1(TCX)} ${f1(ty)}) rotate(${f1(hand(90 + b.k, seed).tilt * 0.5)})"><text class="fin-c" y="7" data-v="${b.score}">${b.score}</text></g>`);
    if (L.putts && b.any) out.push(`<text class="fin-pt fin-c" data-bp="${b.k}" x="${TCX}" y="${rows.putts + 11.6}">${b.putts}</text>`);
  }
  const t = L.total;
  const played = r.holesPlayed;
  const tp = played ? r.toPar : null;
  out.push(`<g class="fin-total" transform="translate(${t.x} ${t.y + 1}) rotate(-3)"><text class="fin-c" y="11" data-v="${played ? r.score : ''}">${played ? r.score : '–'}</text></g>`);
  if (tp != null) out.push(`<text class="fin-tp fin-c ${tp < 0 ? 'under' : tp === 0 ? 'even' : 'over'}" x="${t.x}" y="${t.box.y + t.box.h - 4.5}">${toParWord(tp)}</text>`);
  // Two strokes under the total, as a marker would.
  const ux = t.box.x + 10, uw = t.box.w - 20, uy = t.y + 14.5;
  const R = rng(seed + 77);
  const ul = (dy) => `M${f1(ux + R() * 2)} ${f1(uy + dy + R())}q${f1(uw * 0.5)} ${f1(-1.6 - R())} ${f1(uw - R() * 3)} ${f1(-0.6 + R() * 1.2)}`;
  return `<svg class="fin-ink" viewBox="0 0 ${C.W} ${L.H}" aria-hidden="true" focusable="false">
    <g class="fin-marks">${marks.join('')}</g>
    ${out.join('')}
    <path class="fin-ul" pathLength="1" d="${ul(0)}"/><path class="fin-ul" pathLength="1" d="${ul(3.3)}"/>
  </svg>`;
}

// The signature, fitted into its box on the card (one path a stroke).
export function sigPaths(L, sig) {
  if (!sig) return '';
  const fit = fitBox(sig, L.sigBox);
  return sig.strokes.map((s) => `<path pathLength="1" d="${strokePath(s, fit)}"/>`).join('');
}
export const sigSvg = (L, sig) => `<svg class="fin-sigsvg" viewBox="0 0 ${C.W} ${L.H}" aria-hidden="true" focusable="false"><g class="fin-sig">${sigPaths(L, sig)}</g></svg>`;

// A word that seeds the card's hand and the stamp's wear: the same round
// always looks the same.
export function seedOf(id) {
  let h = 2166136261;
  for (const ch of String(id ?? '')) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return (h >>> 0) % 100000;
}

// The whole card. when: "18 HOLES" or the like for under the club's name.
export function cardHtml({ L, course, round, r, sig, when = '' }) {
  const seed = seedOf(round.id);
  return `${paperSvg({ L, course, round, when })}${inkSvg({ L, r, seed })}${sigSvg(L, sig)}<i class="fin-grain" aria-hidden="true"></i>`;
}

// ---------- the stamp ----------
// Text round an arc, sized to fit: font size and letter spacing (card units).
const arcLen = (text, f, l) => text.length * (f * 0.5 + l) - l;
export function fitArc(text, max, fs = 9, ls = 1.6) {
  while (arcLen(text, fs, ls) > max && fs > 5.65) { fs -= 0.2; ls = Math.max(0.5, ls - 0.08); }
  return { fs: Math.round(fs * 10) / 10, ls: Math.round(ls * 100) / 100 };
}
// The club's name for the ring: whole if it fits at the smallest size, else
// without "Golf Club", else cut short.
export function ringName(club, max) {
  const name = String(club ?? '').toUpperCase().trim() || 'GOLF CLUB';
  if (arcLen(name, 5.6, 0.5) <= max) return name;
  const place = placeName(club).toUpperCase();
  if (arcLen(place, 5.6, 0.5) <= max) return place;
  let cut = place;
  while (cut.length > 4 && arcLen(`${cut}…`, 5.6, 0.5) > max) cut = cut.slice(0, -1).trimEnd();
  return `${cut}…`;
}
export const star = (x, y, r) => {
  const p = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.45 : r;
    p.push(`${f1(x + Math.cos(a) * rr)} ${f1(y + Math.sin(a) * rr)}`);
  }
  return `M${p.join('L')}Z`;
};
// The club's rubber stamp: a double ring, the club round the top, ROUND
// COMPLETE (PERSONAL BEST for a best round) round the foot, the day in the
// middle. Worn where the rubber didn't quite meet the card, and inked a
// little heavier on one side; the same wear for a round every time.
export function stampSvg({ club, date, best = false, seed = 1 }) {
  const R = rng(seed * 7 + 3);
  const name = ringName(club, 92);
  const top = fitArc(name, 92);
  const foot = best ? 'PERSONAL BEST' : 'ROUND COMPLETE';
  const bot = fitArc(foot, 80, 8.4, 1.5);
  const d = new Date(date);
  const ok = !Number.isNaN(d.getTime());
  const dayN = ok ? String(d.getDate()) : '';
  const mon = ok ? `${d.toLocaleDateString('en-AU', { month: 'short' }).toUpperCase().slice(0, 3)} ${d.getFullYear()}` : '';
  // Wear: specks where no ink took, a few scuffs on the rim, and the press
  // heavier on one side.
  let specks = '';
  for (let i = 0; i < 110; i++) {
    const a = R() * Math.PI * 2, dd = Math.sqrt(R()) * 48, rr = 0.22 + R() * R() * 1.05;
    specks += `<circle cx="${f1(Math.cos(a) * dd)}" cy="${f1(Math.sin(a) * dd)}" r="${rr.toFixed(2)}"/>`;
  }
  let scuffs = '';
  for (let i = 0; i < 6; i++) {
    const a0 = R() * Math.PI * 2, a1 = a0 + 0.08 + R() * 0.24, rr = 43 + R() * 4;
    scuffs += `<path d="M${f1(Math.cos(a0) * rr)} ${f1(Math.sin(a0) * rr)}A${f1(rr)} ${f1(rr)} 0 0 1 ${f1(Math.cos(a1) * rr)} ${f1(Math.sin(a1) * rr)}" stroke-width="${(0.8 + R() * 1.4).toFixed(2)}"/>`;
  }
  const ang = R() * Math.PI * 2;
  const gx = Math.cos(ang), gy = Math.sin(ang);
  const id = `fin-st${seed}`;
  return `<svg class="fin-st-ink" viewBox="-50 -50 100 100" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="${id}-p" gradientUnits="userSpaceOnUse" x1="${f1(gx * 50)}" y1="${f1(gy * 50)}" x2="${f1(-gx * 50)}" y2="${f1(-gy * 50)}">${stops([[0, '#fff'], [0.6, '#f2f2f2'], [1, '#b4b4b4']])}</linearGradient>
      <mask id="${id}-m" maskUnits="userSpaceOnUse" x="-50" y="-50" width="100" height="100">
        <rect x="-50" y="-50" width="100" height="100" fill="url(#${id}-p)"/>
        <g fill="#000">${specks}</g><g fill="none" stroke="#000">${scuffs}</g>
      </mask>
      <path id="${id}-t" d="M-33.6 0A33.6 33.6 0 0 1 33.6 0"/>
      <path id="${id}-b" d="M-39.6 0A39.6 39.6 0 0 0 39.6 0"/>
    </defs>
    <g mask="url(#${id}-m)">
      <circle class="fin-st-l" r="46.2" stroke-width="3.4"/>
      <circle class="fin-st-l" r="42" stroke-width="1.1"/>
      <circle class="fin-st-l" r="28.6" stroke-width="1.3"/>
      <text class="fin-st-t fin-c" style="font-size:${top.fs}px;letter-spacing:${top.ls}px"><textPath href="#${id}-t" startOffset="50%">${esc(name)}</textPath></text>
      <text class="fin-st-t fin-c" style="font-size:${bot.fs}px;letter-spacing:${bot.ls}px"><textPath href="#${id}-b" startOffset="50%">${foot}</textPath></text>
      <path class="fin-st-f" d="${star(-36.8, 0, 3.3)}${star(36.8, 0, 3.3)}"/>
      <g class="fin-st-flag"><path d="M-1.6 -12.4V-21.6"/><path class="fin-st-f" d="M-1.6 -21.8l6.6 2.4-6.6 2.4Z"/><path d="M-5 -12.4h6.8"/></g>
      <text class="fin-st-day fin-c" y="7.6">${dayN}</text>
      <text class="fin-st-mon fin-c" y="18.4">${mon}</text>
    </g>
  </svg>`;
}
// The stamp on the card, at its place (L.stamp), turned as it was pressed.
export function stampHtml(L, { club, date, best, seed }) {
  const s = L.stamp, turn = -16 + (rng(seed + 11)() - 0.5) * 12;
  return `<div class="fin-stamp${best ? ' best' : ''}" style="left:${pct(s.x, C.W)};top:${pct(s.y, L.H)};width:${pct(s.r * 2, C.W)};--turn:${f1(turn)}deg" aria-hidden="true">
    <i class="fin-st-sh"></i><i class="fin-st-ring"></i>${stampSvg({ club, date, best, seed })}</div>`;
}

// ---------- the pencil ----------
// A golf pencil, its point at the left, drawn along +x (as on the Stats
// page's scorecard); the element's left middle is the point.
export const PENCIL_LEN = 102; // card units
export const pencilHtml = () => `<div class="fin-pens" aria-hidden="true">
  <div class="fin-pencil-sh" style="width:${pct(PENCIL_LEN, C.W)}"><svg viewBox="0 -9 128 18" focusable="false"><path d="M0 0L7 -2.4L22 -6.5H124V6.5H22L7 2.4Z"/></svg></div>
  <div class="fin-pencil" style="width:${pct(PENCIL_LEN, C.W)}"><svg viewBox="0 -9 128 18" focusable="false">
    <defs><linearGradient id="fin-pen" x1="0" y1="0" x2="0" y2="1">${stops([[0, tint('#fff', 34, 'var(--flag)')], [0.45, 'var(--flag)'], [1, tint('var(--ink)', 24, 'var(--flag)')]])}</linearGradient></defs>
    <path class="fin-pc-wood" d="M6 -2.1L22 -6.5V6.5L6 2.1Z"/>
    <path class="fin-pc-lead" d="M0 0L7 -2.4V2.4Z"/>
    <rect x="22" y="-6.5" width="98" height="13" rx="1" fill="url(#fin-pen)"/>
    <path class="fin-pc-facet" d="M22 -2.2H120M22 2.2H120"/>
    <rect class="fin-pc-end" x="119" y="-6.5" width="5" height="13" rx="1.4"/>
  </svg></div>
</div>`;

// ---------- medals ----------
const mic = (d) => `<svg class="fin-mic" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${d}</svg>`;
export const MEDAL_ICONS = {
  trophy: mic('<path d="M8 4.5h8v4.6a4 4 0 0 1-8 0Z"/><path d="M8 6.4H5.4a2.6 2.6 0 0 0 3 3.4M16 6.4h2.6a2.6 2.6 0 0 1-3 3.4M12 13.2v3.6M8.6 19.6h6.8M9.6 16.8h4.8"/>'),
  flag: mic('<path d="M8 20V4"/><path d="M8 4.6h9l-2.6 3.4 2.6 3.4H8"/><path d="M4.6 20h7"/>'),
  drive: mic('<circle cx="15.4" cy="8.6" r="3.4"/><path d="M15.4 12v5.2M12.8 19.4h5.2M3.6 7.4h5M2.6 10.4h6M4.6 13.4h3.6"/>'),
  putt: mic('<ellipse cx="15.4" cy="17.4" rx="5.2" ry="1.6"/><circle cx="5.8" cy="15.8" r="1.9"/><path d="M8.4 16.2c2.2-.5 3.6-.6 4.8-.4" stroke-dasharray="1.2 1.8"/>'),
  putter: mic('<path d="M14.6 3.4 9.4 17.4"/><path d="M5.2 17.4h7.6a1.5 1.5 0 0 1 0 3H5.2Z"/><circle cx="17.4" cy="19" r="1.6"/>'),
  eagle: mic('<path d="M2.6 10.6c3.4-.2 5.8-2.6 9.4-2.6s6 2.4 9.4 2.6c-2.6 1.8-4.8 2.2-6.8 2.2l-2.6 3.4-2.6-3.4c-2 0-4.2-.4-6.8-2.2Z"/><circle cx="12" cy="5.8" r="1.4"/>'),
  bird: mic('<path d="M3.4 12.8c2.8-3.6 5.8-3.6 8.6-.4 2.8-3.2 5.8-3.2 8.6.4"/><path d="M12 12.4v3.2"/>'),
  holeout: mic('<path d="M5 18.6h14"/><path d="M9.2 18.6v-1.2a2.8 1 0 0 1 5.6 0v1.2"/><circle cx="12" cy="9.6" r="2.4"/><path d="M5.4 4.6c1.6 1.2 2.8 2.6 3.6 4.4M3.4 9c1.4.2 2.6.6 3.8 1.4"/>'),
  ace: mic('<path d="M5 19h14"/><path d="M9.2 19v-1.2a2.8 1 0 0 1 5.6 0V19"/><circle cx="12" cy="13.8" r="2.3"/><path d="M12 2.8l1.2 2.5 2.7.3-2 1.9.5 2.7L12 8.9l-2.4 1.3.5-2.7-2-1.9 2.7-.3Z"/>'),
  green: mic('<ellipse cx="12" cy="16" rx="8.4" ry="3.8"/><path d="M12 16V4.4l5 1.9-5 2"/>'),
  fairway: mic('<path d="M7.4 20.4c-1-5 4.2-7.6 2.4-12.2-.6-1.6-.6-3 .2-4M16.6 20.4c1-4.4-1.8-7.4.4-11.4.8-1.6.8-3.2 0-4.6"/>'),
  run: mic('<path d="M4 18h3.2v-3.4H4ZM10.4 18h3.2v-6.8h-3.2ZM16.8 18H20V6.4h-3.2Z"/>'),
  milestone: mic('<path d="M12 3.4 14.4 9l6 .4-4.6 3.8 1.5 5.9L12 16l-5.3 3.1 1.5-5.9L3.6 9.4l6-.4Z"/>'),
};
export function medalHtml(b) {
  const g = b.glyph ? String(b.glyph) : '';
  const face = g ? `<b class="fin-glyph${g.length > 2 ? ' sm' : ''}">${esc(g)}</b>` : MEDAL_ICONS[b.icon] ?? MEDAL_ICONS.milestone;
  return `<li class="fin-best ${b.tier === 'silver' ? 'silver' : 'gold'}" data-kind="${esc(b.kind)}">
    <span class="fin-medal" aria-hidden="true"><span class="fin-coin"><i class="fin-rim"></i>${face}<i class="fin-glint"></i></span></span>
    <span class="fin-best-t"><b>${esc(b.title)}</b><small>${esc(b.detail)}</small></span>
  </li>`;
}

// ---------- the scenes ----------
// The honour board for the round's bests (the home page's board, its
// classes and its motion: HOME_SCENES.scoring).
export function boardArt(bests, clubName) {
  const rows = bests.slice(0, 5);
  // As tall as its lines need (five fill it), standing just under the
  // section's title so they're seen going up before the medals come over.
  const W = 330, y0 = 186, step = 33, H = y0 + Math.max(0, rows.length - 1) * step + 56;
  const name = String(clubName ?? 'Your course').toUpperCase();
  const club = name.length > 24 ? `${name.slice(0, 23).trim()}…` : name;
  const leaf = (txt, x, y, cls, anchor = 'start') => `<text class="hb-t ${cls} cut" x="${x}" y="${f1(y + 1.3)}" text-anchor="${anchor}">${txt}</text><text class="hb-t ${cls}" x="${x}" y="${f1(y)}" text-anchor="${anchor}" fill="url(#hb-leaf)">${txt}</text>`;
  const row = (y, body) => `<div class="hb-row" style="top:${f1(((y - 24) / H) * 100)}%;height:${f1((34 / H) * 100)}%"><svg viewBox="0 ${f1(y - 24)} ${W} 34" aria-hidden="true" focusable="false">${body}</svg></div>`;
  const list = rows.map((b, i) => {
    const short = String(b.short ?? '').toUpperCase();
    const left = short.length > 17 ? `${short.slice(0, 16).trim()}…` : short;
    return row(y0 + i * step, `${leaf(esc(left), 34, y0 + i * step, 'd')}${leaf(esc(String(b.value ?? '')), 296, y0 + i * step, 's', 'end')}`);
  }).join('');
  const leaves = (side) => Array.from({ length: 5 }, (_, i) => {
    const a = (-100 - i * 26) * (Math.PI / 180);
    const x = W / 2 + side * Math.cos(a) * 26, y = 62 + Math.sin(a) * 24;
    return `<ellipse cx="${f1(x)}" cy="${f1(y)}" rx="6.4" ry="2.6" transform="rotate(${f1(side * (i * 26 + 10))} ${f1(x)} ${f1(y)})"/>`;
  }).join('');
  const grain = Array.from({ length: 9 }, (_, i) => {
    const x = 30 + i * 34 + (i % 3) * 4;
    return `M${x} 16C${x + 6} 90 ${x - 6} 190 ${x + 4} 260S${x - 2} 340 ${x + 3} 356`;
  }).join('');
  return `
    ${orb('o1', 300, 380, 300)}${orb('o2', 70, 700, 240)}${orb('o3', 560, 640, 200)}
    <i class="hb-spot" style="${at(60, 250, 480, 420)}"></i>
    <div class="ly mv l-board">
      <div class="hb" style="${at(135, 352, W, H)}">
        <svg viewBox="0 0 ${W} ${H}" aria-hidden="true" focusable="false">
          <defs>
            <linearGradient id="hb-leaf" x1="0" y1="0" x2="0" y2="1">${stops([[0, 'var(--leaf-1)'], [0.48, 'var(--leaf-2)'], [0.52, 'var(--leaf-3)'], [1, 'var(--leaf-2)']])}</linearGradient>
            <linearGradient id="hb-wood" x1="0" y1="0" x2="1" y2="1">${stops([[0, 'var(--hb-wood-1)'], [0.5, 'var(--hb-wood-2)'], [1, 'var(--hb-wood-3)']])}</linearGradient>
            <linearGradient id="hb-frame" x1="0" y1="0" x2="0" y2="1">${stops([[0, 'var(--hb-frame-1)'], [1, 'var(--hb-frame-2)']])}</linearGradient>
          </defs>
          <rect width="${W}" height="${H}" rx="10" fill="url(#hb-frame)"/>
          <rect class="hb-edge" x="1" y="1" width="${W - 2}" height="${H - 2}" rx="9.5"/>
          <rect x="13" y="13" width="${W - 26}" height="${H - 26}" rx="4" fill="url(#hb-wood)"/>
          <path class="hb-grain" d="${grain}"/>
          <rect class="hb-bevel" x="13" y="13" width="${W - 26}" height="${H - 26}" rx="4"/>
          <g class="hb-crest" fill="url(#hb-leaf)">${leaves(1)}${leaves(-1)}
            <path d="M${W / 2 - 1} 46V74h2V46Z"/><path d="M${W / 2 + 1} 46l13 4.5l-13 4.5Z"/><ellipse cx="${W / 2}" cy="75" rx="9" ry="2.4"/></g>
          ${leaf(esc(club), W / 2, 106, 'club', 'middle')}
          ${leaf('PERSONAL BESTS', W / 2, 140, 'title', 'middle')}
          <g class="hb-orn" stroke="url(#hb-leaf)"><path d="M52 157H${W / 2 - 14}M${W / 2 + 14} 157H${W - 52}"/></g>
          <path class="hb-diamond" d="M${W / 2} 151l6 6l-6 6l-6 -6Z" fill="url(#hb-leaf)"/>
          <g class="hb-orn" stroke="url(#hb-leaf)"><path d="M${W / 2 - 40} ${H - 30}H${W / 2 + 40}"/></g>
        </svg>
        ${list}
        <i class="hb-gloss"></i>
        <i class="hb-star" style="left:${f1((262 / W) * 100)}%;top:${f1(((y0 - 30) / H) * 100)}%"></i>
      </div>
    </div>`;
}

// Which Stats scene stands behind each part of the game to practise.
export const PRACTICE_SCENE = { tee: 'tee', safe: 'tee', a45: 'approach', a100: 'approach', a150: 'approach', sand: 'short', chip: 'short', p0: 'putting', p2: 'putting', p4: 'putting', p7: 'putting' };

// The stage: the day, then (if any) the bests' board, then the practice scene.
export function finishStageHtml({ season, round, bests = [], club = '', practice = null } = {}) {
  const kind = practice ? PRACTICE_SCENE[practice] ?? 'putting' : null;
  return `${daySceneHtml(season, round)}
    ${bests.length ? `<div class="scn hscn-scoring fscn-bests" data-scene="bests"><div class="scn-art">${boardArt(bests, club)}</div></div>` : ''}
    ${kind ? `<div class="scn scn-${kind} fscn-practice" data-scene="practice" data-kind="${kind}"><div class="scn-art">${sceneArt(kind)}</div></div>` : ''}
    <div class="stage-grain"></div>`;
}

export const FINISH_SCENES = {
  day: CARD_SCENES.day,
  bests: HOME_SCENES.scoring,
  practice: { update: (el, fx, info) => STATS_SCENES[el.dataset.kind]?.update(el, fx, info) },
};

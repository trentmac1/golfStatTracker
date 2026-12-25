// The round's share picture (0.30.0): the drawings. One tap on Share makes a
// picture of the round for Messages or Instagram, in one of two looks and
// two shapes:
//
//   Course   the course from above with the round played across it (each
//            hole's shots in the day's colour, its score on the green), the
//            score, the stats and the scorecard
//   Card     the round's paper scorecard, signed and stamped as at its
//            finish (finishart.js), lying on the table with the golf pencil
//            beside it, under the score
//
//   Story    1080 × 1920, for an Instagram story: what matters stays clear of
//            the bars Instagram lays over the top and foot
//   Post     1080 × 1350 (4:5), for a post or a message
//
// Each in the app's two themes: Light (the course green, paper and the
// flag's yellow) and Dark (charcoal, blue and moonlight).
//
// The picture is one self-contained SVG: no fonts (every word is outlines
// of Barlow Condensed, sharetext.js), no pictures inside it, nothing from the
// page's CSS, every id its own (`id`), so it draws the same inline in the
// share sheet (where parts of it move) as on the canvas that makes the JPEG
// (js/roundshare.js). Parts the sheet animates carry a data-sx attribute.
import { textSvg, arcTextSvg, measure, fitSize, clip, capHeight } from './sharetext.js';
import { C, cardLayout, hand, rings, sigPaths, seedOf, toParWord, ringName, star } from './finishart.js';
import { routing } from './cardart.js';
import { rng, smoothPath, penCircle, penBox } from './statsart.js';
import { holeLabel } from '../stats.js';

export const FORMATS = {
  story: { w: 1080, h: 1920, label: 'Story', top: 250, bottom: 1670 },
  post: { w: 1080, h: 1350, label: 'Post', top: 0, bottom: 1350 },
};
export const STYLES = { course: 'Course', card: 'Card' };

const f1 = (v) => (Math.round(v * 10) / 10).toString();
const f2 = (v) => (Math.round(v * 100) / 100).toString();
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const stopList = (list) => list.map(([o, c, a = 1]) => `<stop offset="${o}" stop-color="${c}"${a === 1 ? '' : ` stop-opacity="${a}"`}/>`).join('');
const linear = (id, [x1, y1, x2, y2], list, user = false) => `<linearGradient id="${id}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"${user ? ' gradientUnits="userSpaceOnUse"' : ''}>${stopList(list)}</linearGradient>`;
const radial = (id, [cx, cy, r], list, user = false) => `<radialGradient id="${id}" cx="${cx}" cy="${cy}" r="${r}"${user ? ' gradientUnits="userSpaceOnUse"' : ''}>${stopList(list)}</radialGradient>`;
const pathD = (pts) => `M${pts.map(([x, y]) => `${f1(x)} ${f1(y)}`).join('L')}`;
const closed = (pts) => smoothPath(pts, true);

// ---------- colours ----------
// Light: the app's Light colours (the course green of its bars, the flag's
// yellow, the paper card); Dark: its Dark ones (charcoal, the blues, the
// dark card). Course drawings keep their real colours in both, by moonlight
// in Dark, as on the scorecard's course scene.
export const PALETTES = {
  light: {
    id: 'light',
    bg: ['#0f3420', '#123d25', '#0a2616'], glow: '#2f7a46', vignette: '#04150b',
    ink: '#ffffff', soft: 'rgba(255,255,255,.68)', faint: 'rgba(255,255,255,.42)', rule: 'rgba(255,255,255,.16)',
    accent: '#ffc21a', onAccent: '#241c00',
    panel: 'rgba(255,255,255,.075)', panelEdge: 'rgba(255,255,255,.14)', panelHi: 'rgba(255,255,255,.18)',
    under: '#ff7a63', over: '#8db8ff', par: '#ffffff',
    map: {
      land: '#2b6a3a', landShade: '#06180d', wood: '#173f24', woodTop: '#1f5130', woodHi: '#2c6a3e', tree: '#1c4b2b', treeHi: '#2f6d40',
      fw: '#4f9b45', fwStripe: '#5aa84e', fwEdge: 'rgba(214,240,190,.22)', green: '#86d266', greenHi: '#b6ec8f', greenEdge: 'rgba(255,255,255,.92)',
      tee: '#67b257', sand: '#ebdcac', sandEdge: '#b9a46c', water: '#3f8fd4', waterHi: '#7fbcf0',
      number: 'rgba(255,255,255,.78)', halo: 'rgba(4,20,10,.75)', north: 'rgba(255,255,255,.7)',
      line: '#ffc21a', lineUnder: 'rgba(5,22,12,.82)', dot: '#ffffff',
      loop: 'rgba(255,255,255,.1)',
    },
    badge: { u: ['#d9432b', '#fff'], u2: ['#d9432b', '#fff'], e: ['#ffffff', '#123d25'], o: ['#e3ecf8', '#1f5fa8'], o2: ['#1f5fa8', '#fff'], ring: 'rgba(4,20,10,.55)' },
    table: ['#164a2c', '#0f3a22', '#0a2716'], tableHi: '#2d7a48',
  },
  dark: {
    id: 'dark',
    bg: ['#0e1420', '#131924', '#090c12'], glow: '#1d3a63', vignette: '#020407',
    ink: '#eef1f6', soft: 'rgba(238,241,246,.66)', faint: 'rgba(238,241,246,.4)', rule: 'rgba(238,241,246,.14)',
    accent: '#5ac8fa', onAccent: '#04131c',
    panel: 'rgba(255,255,255,.06)', panelEdge: 'rgba(255,255,255,.11)', panelHi: 'rgba(255,255,255,.14)',
    under: '#ff6961', over: '#a5b4fc', par: '#eef1f6',
    map: {
      land: '#1b3a2d', landShade: '#000000', wood: '#0e2118', woodTop: '#142d21', woodHi: '#1d3f2e', tree: '#13291e', treeHi: '#21422f',
      fw: '#285a44', fwStripe: '#2d6450', fwEdge: 'rgba(160,220,190,.16)', green: '#4a9a6b', greenHi: '#6fc08f', greenEdge: 'rgba(190,235,210,.7)',
      tee: '#336a4f', sand: '#8b8467', sandEdge: '#5e5843', water: '#22507f', waterHi: '#3f78b3',
      number: 'rgba(220,230,245,.72)', halo: 'rgba(2,5,10,.8)', north: 'rgba(220,230,245,.66)',
      line: '#5ac8fa', lineUnder: 'rgba(2,6,14,.85)', dot: '#eef6ff',
      loop: 'rgba(160,190,230,.1)',
    },
    badge: { u: ['#ff6961', '#1c0a09'], u2: ['#ff6961', '#1c0a09'], e: ['#eef1f6', '#131924'], o: ['#232a3a', '#a5b4fc'], o2: ['#a5b4fc', '#11141c'], ring: 'rgba(0,0,0,.55)' },
    table: ['#1a2130', '#141a26', '#0b0f17'], tableHi: '#27426b',
  },
};

// The paper card's colours (as on the finish page, finishart.js / app.css).
const PAPER = {
  light: {
    p1: '#fffdf8', p2: '#f8f3e4', p3: '#efe6cc', edge: '#cdbd94',
    print: '#123d25', print2: '#69826e', line: 'rgba(18,61,37,.22)', band: '#123d25', bandInk: '#ffffff', bandMuted: '#cfe3d4',
    lead: '#26292d', stamp: '#b42d18', gold: '#a26a00', under: '#b3301c', over: '#1f5fa8',
    printA: (a) => `rgba(18,61,37,${a})`, leadA: (a) => `rgba(38,41,45,${a})`, grain: 'rgba(60,45,20,.07)',
  },
  dark: {
    p1: '#2b3039', p2: '#23272f', p3: '#1d2027', edge: '#0b0d11',
    print: '#c9d6e8', print2: '#8b98ad', line: 'rgba(201,214,232,.15)', band: '#0d1728', bandInk: '#ffffff', bandMuted: '#a9b8cd',
    lead: '#eef2f8', stamp: '#ff6961', gold: '#ecc75f', under: '#ff6961', over: '#a5b4fc',
    printA: (a) => `rgba(201,214,232,${a})`, leadA: (a) => `rgba(238,242,248,${a})`, grain: 'rgba(255,255,255,.035)',
  },
};

// ---------- what the picture shows ----------
// From a round (r: deriveRound), its course, the saved signature and the
// round's personal bests (bests.js; the first is the biggest).
export function shareData({ round, course, r, sig = null, bests = [] }) {
  const done = r.holes.filter((h) => h.complete);
  const best = bests[0] ?? null;
  const d = new Date(round.date);
  const ok = !Number.isNaN(d.getTime());
  return {
    round, course, r, sig,
    club: String(course?.name ?? 'Golf club'),
    seed: seedOf(round.id),
    day: ok ? d.toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : '',
    tee: round.tee?.name ? `${round.tee.name} tees` : '',
    played: r.holesPlayed, n: r.holes.length,
    score: r.score, toPar: r.toPar,
    putts: r.puttHoles >= Math.ceil(r.holesPlayed / 2) && r.puttHoles > 0 ? r.putts : null,
    fairways: r.fairwayChances ? [r.fairwaysHit, r.fairwayChances] : null,
    greens: r.girChances ? [r.gir, r.girChances] : null,
    birdies: done.filter((h) => h.toPar < 0).length,
    best: best ? { title: best.title, gold: best.tier !== 'silver', score: ['milestone', 'par', 'best', 'course'].includes(best.kind) } : null,
    stampBest: bests.some((b) => ['milestone', 'par', 'best'].includes(b.kind)),
  };
}
const toParText = (v) => (v === 0 ? 'E' : v > 0 ? `+${v}` : `−${-v}`);
const holesText = (D) => (D.played === D.n ? `${D.n} holes` : `${D.played} of ${D.n} holes`);

// ---------- pieces ----------
// A line of text (sharetext.js) in a colour.
const T = (text, x, y, size, fill, { weight = 700, spacing = 0, anchor = 'start', extra = '' } = {}) =>
  textSvg(text, { x, y, size, weight, spacing, anchor, attrs: `fill="${fill}"${extra ? ` ${extra}` : ''}` });

// The background: the theme's deep colour, a glow behind the subject and a
// vignette, with a fine grain (a pattern of specks, not a filter).
function backdrop(id, W, H, P, { glowAt = [0.5, 0.42], glowR = 0.62 } = {}) {
  const R = rng(911);
  let specks = '';
  for (let i = 0; i < 70; i++) specks += `<circle cx="${f1(R() * 96)}" cy="${f1(R() * 96)}" r="${f2(0.4 + R() * 0.9)}" fill-opacity="${f2(0.25 + R() * 0.75)}"/>`;
  return {
    defs: `${linear(`${id}-bg`, [0, 0, 0.25, 1], [[0, P.bg[0]], [0.55, P.bg[1]], [1, P.bg[2]]])}
      ${radial(`${id}-glow`, [glowAt[0] * W, glowAt[1] * H, glowR * W], [[0, P.glow, 0.55], [1, P.glow, 0]], true)}
      ${radial(`${id}-vig`, [W / 2, H * 0.48, Math.max(W, H) * 0.72], [[0.55, P.vignette, 0], [1, P.vignette, 0.7]], true)}
      <pattern id="${id}-grain" width="96" height="96" patternUnits="userSpaceOnUse"><g fill="#fff">${specks}</g></pattern>`,
    under: `<rect width="${W}" height="${H}" fill="url(#${id}-bg)"/><rect width="${W}" height="${H}" fill="url(#${id}-glow)"/>`,
    over: `<rect width="${W}" height="${H}" fill="url(#${id}-grain)" opacity="${P.id === 'dark' ? 0.035 : 0.045}"/><rect width="${W}" height="${H}" fill="url(#${id}-vig)"/>`,
  };
}

// Faint contour lines across the background, as on a survey sheet (the
// scorecard's course scene has them too): wavering rings round a few hills
// (fx, fy as fractions of the picture, s their size).
function contours(W, H, P, seed, hills) {
  const R = rng(seed + 29);
  let d = '';
  for (const [fx, fy, s] of hills) {
    const cx = fx * W, cy = fy * H, ph = R() * 6, ph2 = R() * 6;
    for (let k = 1; k <= 8; k++) {
      const r = 40 * k * s;
      d += closed(Array.from({ length: 40 }, (_, j) => {
        const a = (j / 40) * Math.PI * 2;
        const w = 1 + 0.15 * Math.sin(3 * a + ph + k * 0.35) + 0.07 * Math.sin(5 * a + ph2 - k * 0.25);
        return [cx + Math.cos(a) * r * w * 1.3, cy + Math.sin(a) * r * w * 0.85];
      }));
    }
  }
  return `<path d="${d}" fill="none" stroke="${P.ink}" stroke-opacity="${P.id === 'dark' ? 0.04 : 0.05}" stroke-width="1.6"/>`;
}

// The club's name, the day and the tees, from (x, y) (the kicker's baseline).
function heading(D, P, x, y, w, { size = 34, sub = 30, align = 'start' } = {}) {
  const club = clip(D.club.toUpperCase(), w, { size, spacing: size * 0.2 });
  const line2 = clip([D.day, D.tee].filter(Boolean).join('  ·  '), w, { size: sub, weight: 600, spacing: 0.4 });
  return `<g data-sx="head">${T(club, x, y, size, P.accent, { spacing: size * 0.2, anchor: align })}
    ${T(line2, x, y + sub * 1.55, sub, P.soft, { weight: 600, spacing: 0.4, anchor: align })}</g>`;
}

// The score, big, with the score to par in a pill beside it and the holes
// under that. Returns { num (the score: the share sheet counts it up), pill
// (the score to par: it pops in when the count ends), holes, w, pillRight }.
function scoreBlock(D, P, x, base, size) {
  if (!D.played) return { num: T('–', x, base, size, P.ink), pill: '', holes: '', w: measure('–', { size }), pillRight: null };
  const s = String(D.score), sp = -size * 0.01;
  const w = measure(s, { size, spacing: sp });
  const num = T(s, x, base, size, P.ink, { spacing: sp, extra: `data-sx="count" data-v="${D.score}" data-size="${size}" data-spacing="${f2(sp)}" data-x="${f1(x)}" data-y="${f1(base)}"` });
  const tp = toParText(D.toPar);
  const ps = size * 0.24;
  const pw = measure(tp, { size: ps }) + ps * 0.9, ph = ps * 1.28;
  const px = x + w + size * 0.08, py = base - capHeight(size) + size * 0.02;
  const pill = `<g data-sx="topar" data-cx="${f1(px + pw / 2)}" data-cy="${f1(py + ph / 2)}"><rect x="${f1(px)}" y="${f1(py)}" width="${f1(pw)}" height="${f1(ph)}" rx="${f1(ph / 2)}" fill="${P.accent}"/>
    ${T(tp, px + pw / 2, py + ph / 2 + capHeight(ps) / 2, ps, P.onAccent, { anchor: 'middle' })}</g>`;
  const hs = size * 0.11;
  const holes = T(holesText(D).toUpperCase(), px + 2, py + ph + hs * 1.75, hs, P.soft, { weight: 600, spacing: hs * 0.18 });
  return { num, pill, holes, w: Math.max(w + size * 0.08 + pw, w), pillRight: px + pw };
}

// The round's personal best, if any, as a gold (or silver) ribbon.
function bestRibbon(D, P, x, y, maxW, { size = 28, id, align = 'start' } = {}) {
  if (!D.best) return '';
  const label = clip(D.best.title.toUpperCase(), maxW - size * 2.2, { size, spacing: size * 0.12 });
  const w = measure(label, { size, spacing: size * 0.12 }) + size * 2.2, h = size * 1.62;
  const x0 = align === 'middle' ? x - w / 2 : x;
  const g = D.best.gold ? ['#fff3c4', '#f2cf63', '#c9921f', '#8a5a07'] : ['#ffffff', '#e4e9ef', '#aeb8c4', '#6f7b89'];
  const ink = D.best.gold ? '#4a2f00' : '#2c3540';
  return `<g data-sx="best" data-cx="${f1(x0 + w / 2)}" data-cy="${f1(y + h / 2)}" data-w="${f1(w)}"><defs>${linear(`${id}-rib`, [0, 0, 0, 1], [[0, g[0]], [0.42, g[1]], [1, g[2]]])}</defs>
    <rect x="${f1(x0)}" y="${f1(y)}" width="${f1(w)}" height="${f1(h)}" rx="${f1(h / 2)}" fill="url(#${id}-rib)"/>
    <rect x="${f1(x0 + 1.5)}" y="${f1(y + 1.5)}" width="${f1(w - 3)}" height="${f1(h - 3)}" rx="${f1(h / 2 - 1.5)}" fill="none" stroke="${g[3]}" stroke-opacity=".35" stroke-width="2"/>
    <path d="${star(x0 + size * 0.95, y + h / 2, size * 0.42)}" fill="${ink}"/>
    ${T(label, x0 + size * 1.55, y + h / 2 + capHeight(size) / 2, size, ink, { spacing: size * 0.12 })}
    <clipPath id="${id}-ribc"><rect x="${f1(x0)}" y="${f1(y)}" width="${f1(w)}" height="${f1(h)}" rx="${f1(h / 2)}"/></clipPath>
    <g clip-path="url(#${id}-ribc)"><rect data-sx="glint" x="${f1(x0)}" y="${f1(y - h)}" width="${f1(h * 0.9)}" height="${f1(h * 3)}" fill="#fff" opacity="0" transform="rotate(20 ${f1(x0 + h * 0.45)} ${f1(y + h / 2)})"/></g></g>`;
}

// The stats: value over label, in columns from x across w.
function statRow(D, P, x, y, w, { size = 60, label = 24, align = 'middle' } = {}) {
  const items = [
    D.putts != null ? [String(D.putts), 'Putts'] : null,
    D.fairways ? [`${D.fairways[0]}/${D.fairways[1]}`, 'Fairways'] : null,
    D.greens ? [`${D.greens[0]}/${D.greens[1]}`, 'Greens'] : null,
    D.played ? [String(D.birdies), D.birdies === 1 ? 'Birdie' : 'Birdies'] : null,
  ].filter(Boolean).slice(0, 4);
  if (!items.length) return '';
  const col = w / items.length;
  return `<g data-sx="stats">${items.map(([v, l], i) => {
    const cx = align === 'middle' ? x + col * (i + 0.5) : x + col * i;
    return `${T(v, cx, y, size, P.ink, { anchor: align })}${T(l.toUpperCase(), cx, y + label * 1.6, label, P.soft, { weight: 600, spacing: label * 0.16, anchor: align })}`;
  }).join('')}</g>`;
}

// A frosted panel (the app's glass, flattened for a picture).
const panel = (x, y, w, h, P, r = 30, extra = '') => `<rect x="${f1(x)}" y="${f1(y)}" width="${f1(w)}" height="${f1(h)}" rx="${r}" fill="${P.panel}" stroke="${P.panelEdge}" stroke-width="1.5"${extra ? ` ${extra}` : ''}/>
  <path d="M${f1(x + r)} ${f1(y + 0.75)}H${f1(x + w - r)}" stroke="${P.panelHi}" stroke-width="1.5" stroke-linecap="round"/>`;

// The brand along the foot: the club crest's flag and the app's name.
function footer(P, W, y, { align = 'middle', x = W / 2, small = false } = {}) {
  const s = small ? 19 : 24, label = 'GOLF TRACKER', ic = small ? 12 : 15;
  const w = measure(label, { size: s, weight: 600, spacing: s * 0.3 }) + ic * 3;
  const x0 = align === 'middle' ? x - w / 2 : x;
  const crest = `<g transform="translate(${f1(x0 + ic)} ${f1(y - s * 0.36)}) scale(${f2(ic / 15)})" fill="none" stroke="${P.faint}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle r="15"/><path d="M-3.6 8.4V-9l9.6 3.6-9.6 3.6"/><path d="M-8.4 8.4h10.2"/></g>`;
  return `<g data-sx="foot">${crest}${T(label, x0 + ic * 3, y, s, P.faint, { weight: 600, spacing: s * 0.3 })}</g>`;
}

// ---------- the course from above ----------
// A wood's treetops as a pattern tile: crowns at random, those crossing an
// edge repeated at the opposite one, so the tile shows no seams.
function treePattern(id, P, size = 30, seed = 5) {
  const R = rng(seed), M = P.map;
  const crowns = [];
  for (let i = 0; i < 9; i++) crowns.push([R() * size, R() * size, size * (0.16 + R() * 0.1)]);
  const all = [];
  for (const [x, y, r] of crowns) for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) {
    const X = x + dx, Y = y + dy;
    if (X + r * 1.4 > 0 && X - r * 1.4 < size && Y + r * 1.4 > 0 && Y - r * 1.4 < size) all.push([X, Y, r]);
  }
  all.sort((a, b) => a[1] - b[1]);
  const body = all.map(([x, y, r]) => `<circle cx="${f1(x + r * 0.16)}" cy="${f1(y + r * 0.22)}" r="${f2(r)}" fill="${M.wood}" fill-opacity=".9"/><circle cx="${f1(x)}" cy="${f1(y)}" r="${f2(r * 0.92)}" fill="${M.woodTop}"/><circle cx="${f1(x - r * 0.3)}" cy="${f1(y - r * 0.32)}" r="${f2(r * 0.42)}" fill="${M.woodHi}" fill-opacity=".8"/>`).join('');
  return `<pattern id="${id}" width="${size}" height="${size}" patternUnits="userSpaceOnUse">${body}</pattern>`;
}

// A ring's long axis (degrees), for the mowing stripes across a fairway.
function ringAngle(pts) {
  let mx = 0, my = 0;
  for (const [x, y] of pts) { mx += x; my += y; }
  mx /= pts.length; my /= pts.length;
  let a = 0, b = 0, c = 0;
  for (const [x, y] of pts) { const dx = x - mx, dy = y - my; a += dx * dx; b += dx * dy; c += dy * dy; }
  return (0.5 * Math.atan2(2 * b, a - c) * 180) / Math.PI;
}

// A shot's flight seen from above: a gentle curve from a to b, bowed a
// little to the right of the line, as most shots fade.
function flightD(a, b, bow = 0.06) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
  const k = Math.min(bow * L, 26);
  const cx = (a[0] + b[0]) / 2 - (dy / L) * k, cy = (a[1] + b[1]) / 2 + (dx / L) * k;
  return `Q${f1(cx)} ${f1(cy)} ${f1(b[0])} ${f1(b[1])}`;
}

// Badges that would overlap (greens close together) pushed apart a little.
export function spreadBadges(list, r, frame) {
  const pts = list.map((b) => [...b.at]);
  for (let it = 0; it < 8; it++) {
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
      const dx = pts[j][0] - pts[i][0], dy = pts[j][1] - pts[i][1], d = Math.hypot(dx, dy);
      const need = r * 2.15;
      if (d >= need) continue;
      const ux = d ? dx / d : 1, uy = d ? dy / d : 0, push = (need - d) / 2;
      pts[i][0] -= ux * push; pts[i][1] -= uy * push;
      pts[j][0] += ux * push; pts[j][1] += uy * push;
    }
  }
  return pts.map(([x, y]) => [clamp(x, frame.x + r, frame.x + frame.w - r), clamp(y, frame.y + r, frame.y + frame.h - r)]);
}

// Which corner of the frame is clearest of the drawing (for the north arrow).
function clearCorner(frame, pts, inset) {
  const corners = [
    [frame.x + frame.w - inset, frame.y + inset], [frame.x + inset, frame.y + inset],
    [frame.x + frame.w - inset, frame.y + frame.h - inset], [frame.x + inset, frame.y + frame.h - inset],
  ];
  let best = corners[0], far = -1;
  for (const c of corners) {
    let near = Infinity;
    for (const p of pts) near = Math.min(near, Math.hypot(p[0] - c[0], p[1] - c[1]));
    if (near > far + 1) { far = near; best = c; }
  }
  return best;
}

// How far p is from the segment a–b.
function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
  const t = L ? clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L, 0, 1) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

// Points along a shot's flight (flightD's curve), to keep labels off it.
function flightPts(a, b, bow = 0.06) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
  const k = Math.min(bow * L, 26);
  const c = [(a[0] + b[0]) / 2 - (dy / L) * k, (a[1] + b[1]) / 2 + (dx / L) * k];
  return [0, 0.25, 0.5, 0.75, 1].map((t) => [
    (1 - t) ** 2 * a[0] + 2 * (1 - t) * t * c[0] + t * t * b[0],
    (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * c[1] + t * t * b[1],
  ]);
}

// Where each hole's number goes: by its tee, straight behind it when that's
// clear, else round to whichever side is clearest of the round's lines, dots
// and scores and of the numbers already placed, and never out of the frame.
// items: { tee, dir (the line of play's first step, unit), w, h, back };
// avoid: { segs: [a, b, r], dots: [p, r] }. Returns each number's centre.
export function placeNumbers(items, avoid, frame, pad = 4) {
  const placed = [];
  const offs = [0, 35, -35, 70, -70, 110, -110, 150, -150, 180];
  return items.map((it) => {
    const rho = Math.max(it.w, it.h) * 0.5;
    let best = null, low = Infinity;
    [it.back, it.back * 1.5].forEach((dist, di) => offs.forEach((off, oi) => {
      const a = Math.atan2(-it.dir[1], -it.dir[0]) + (off * Math.PI) / 180;
      const c = [it.tee[0] + Math.cos(a) * dist, it.tee[1] + Math.sin(a) * dist];
      let cost = oi * 4 + di * 60;
      const ox = Math.max(0, frame.x + pad - (c[0] - it.w / 2), c[0] + it.w / 2 - (frame.x + frame.w - pad));
      const oy = Math.max(0, frame.y + pad - (c[1] - it.h / 2), c[1] + it.h / 2 - (frame.y + frame.h - pad));
      cost += (ox + oy) * 500;
      for (const [p, q, r] of avoid.segs) { const k = rho + r - segDist(c, p, q); if (k > 0) cost += k * k; }
      for (const [p, r] of avoid.dots) { const k = rho + r - Math.hypot(c[0] - p[0], c[1] - p[1]); if (k > 0) cost += k * k * 2.5; }
      for (const [p, r] of placed) { const k = rho + r - Math.hypot(c[0] - p[0], c[1] - p[1]); if (k > 0) cost += k * k * 4; }
      if (cost < low) { low = cost; best = c; }
    }));
    best = [clamp(best[0], frame.x + it.w / 2, frame.x + frame.w - it.w / 2), clamp(best[1], frame.y + it.h / 2, frame.y + frame.h - it.h / 2)];
    placed.push([best, rho + 3]);
    return best;
  });
}

// The course and the round across it, fitted into frame {x, y, w, h}.
// Returns { defs, base (the course), top (the round: what the share sheet
// draws in), osm, rt }. The course's woods and ground fade out softly past
// the frame, as a map's edge would under a vignette.
export function courseSvg(D, P, frame, id, { scale = 1 } = {}) {
  const rt = routing(D.course, D.r, { frame, maxK: 4 });
  const M = P.map, k = rt.k;
  const u = scale; // picture units per "point": sizes of lines, dots and badges
  const defs = [treePattern(`${id}-trees`, P, 30 * u)];
  const ground = []; // under the fade
  const marks = []; // over it: the numbers and north
  const drawn = []; // points the drawing covers (to keep the north arrow clear)
  const lw = (rt.kind === 'loop' ? 6 : 4.2) * u;
  const br = 19 * u;
  // The scores' places (pushed apart where greens are close).
  const withBadge = rt.plays.filter((p) => p.badge);
  const spots = spreadBadges(withBadge.map((p) => p.badge), br, frame);
  // What labels keep off: the round's flights, its dots and its scores.
  const avoid = { segs: [], dots: spots.map((s) => [s, br + 3 * u]) };
  for (const p of rt.plays) {
    if (!p.pts) continue;
    for (let j = 1; j < p.pts.length; j++) {
      const q = p.shots ? flightPts(p.pts[j - 1], p.pts[j]) : [p.pts[j - 1], p.pts[j]];
      for (let t = 1; t < q.length; t++) avoid.segs.push([q[t - 1], q[t], lw / 2 + 4 * u]);
    }
    if (p.shots) for (const q of p.pts.slice(0, p.shots)) avoid.dots.push([q, 7 * u]);
  }
  if (rt.kind === 'map') {
    const m = rt.map;
    const landW = Math.max(26 * u, 70 * k);
    for (const p of m.land) drawn.push(...p);
    // The holes' ground, raised a little off the page by a soft shadow.
    ground.push(`<g fill="none" stroke-linecap="round" stroke-linejoin="round" stroke="${M.landShade}">${m.land.map((p) => `<path d="${pathD(p)}" stroke-width="${f1(landW + 30 * u)}" stroke-opacity=".1" transform="translate(0 ${f1(10 * u)})"/><path d="${pathD(p)}" stroke-width="${f1(landW + 12 * u)}" stroke-opacity=".16" transform="translate(0 ${f1(6 * u)})"/>`).join('')}</g>`);
    ground.push(`<g fill="none" stroke="${M.land}" stroke-linecap="round" stroke-linejoin="round">${m.land.map((p) => `<path d="${pathD(p)}" stroke-width="${f1(landW)}"/>`).join('')}</g>`);
    // Woods: a dark mass, then treetops over it.
    for (const w of m.woods) {
      const d = [...w.rings, ...w.holes].map(closed).join('');
      ground.push(`<path fill-rule="evenodd" fill="${M.wood}" d="${d}"/><path fill-rule="evenodd" fill="url(#${id}-trees)" d="${d}"/>`);
      for (const r of w.rings) drawn.push(...r.filter((_, i) => i % 4 === 0));
    }
    if (m.trees.length) {
      const r = Math.max(2.6 * u, 4.6 * k);
      ground.push(`<g fill="${M.landShade}" fill-opacity=".28">${m.trees.map(([x, y]) => `<circle cx="${f1(x + r * 0.2)}" cy="${f1(y + r * 0.3)}" r="${f1(r)}"/>`).join('')}</g>`);
      ground.push(`<g fill="${M.tree}">${m.trees.map(([x, y]) => `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(r * 0.94)}"/>`).join('')}</g>`);
      ground.push(`<g fill="${M.treeHi}">${m.trees.map(([x, y]) => `<circle cx="${f1(x - r * 0.3)}" cy="${f1(y - r * 0.3)}" r="${f1(r * 0.42)}"/>`).join('')}</g>`);
    }
    // Fairways, mown in stripes along their length.
    m.fairways.forEach((p, i) => {
      const d = closed(p);
      const pid = `${id}-fw${i}`;
      const sw = Math.max(6 * u, 9 * k);
      defs.push(`<pattern id="${pid}" width="${f1(sw * 2)}" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(${f1(ringAngle(p) + 90)})"><rect width="${f1(sw)}" height="10" fill="${M.fwStripe}"/></pattern>`);
      ground.push(`<path d="${d}" fill="${M.fw}" stroke="${M.fwEdge}" stroke-width="${f1(1.4 * u)}"/><path d="${d}" fill="url(#${pid})"/>`);
    });
    ground.push(...m.water.map((p) => `<path d="${closed(p)}" fill="${M.water}" stroke="${M.waterHi}" stroke-width="${f1(1.6 * u)}" stroke-opacity=".7"/>`));
    ground.push(...m.tees.map((t) => (t.ring ? `<path d="${closed(t.ring)}" fill="${M.tee}"/>` : `<circle cx="${f1(t.at[0])}" cy="${f1(t.at[1])}" r="${f1(Math.max(3 * u, 5 * k))}" fill="${M.tee}"/>`)));
    ground.push(...m.bunkers.map((p) => `<path d="${closed(p)}" fill="${M.sand}" stroke="${M.sandEdge}" stroke-width="${f1(1.1 * u)}"/>`));
    defs.push(radial(`${id}-gr`, [0.4, 0.36, 0.7], [[0, M.greenHi], [1, M.green]]));
    ground.push(...m.greens.map((g) => (g.ring ? `<path d="${closed(g.ring)}" fill="url(#${id}-gr)" stroke="${M.greenEdge}" stroke-width="${f1(1.8 * u)}"/>`
      : `<circle cx="${f1(g.at[0])}" cy="${f1(g.at[1])}" r="${f1(Math.max(5 * u, g.r))}" fill="url(#${id}-gr)" stroke="${M.greenEdge}" stroke-width="${f1(1.8 * u)}"/>`)));
    // Each hole's number by its tee, clear of the round and of each other.
    const ns = 21 * u;
    const items = [];
    m.routes.forEach((line, i) => {
      const n = m.numbers[i]?.n;
      if (n == null || line.length < 2) return;
      const [tx, ty] = line[0], [nx, ny] = line[1];
      const d = Math.hypot(nx - tx, ny - ty) || 1;
      items.push({ n, tee: line[0], dir: [(nx - tx) / d, (ny - ty) / d], w: measure(String(n), { size: ns }) + 8 * u, h: capHeight(ns) + 8 * u, back: landW / 2 + ns * 0.55 });
    });
    const at = placeNumbers(items, avoid, frame, 2 * u);
    marks.push(items.map((it, j) => T(String(it.n), at[j][0], at[j][1] + capHeight(ns) / 2, ns, M.number, { anchor: 'middle', extra: `stroke="${M.halo}" stroke-width="${f1((5 * u * 1000) / ns)}" stroke-linejoin="round" paint-order="stroke"` })).join(''));
  } else {
    // No map: the holes round a plain loop.
    drawn.push(...rt.guide);
    ground.push(`<path d="${closed(rt.guide)}" fill="none" stroke="${M.loop}" stroke-width="${f1(46 * u)}" stroke-linejoin="round"/>`);
    ground.push(`<path d="${closed(rt.guide)}" fill="none" stroke="${M.number}" stroke-opacity=".3" stroke-width="${f1(2 * u)}" stroke-dasharray="${f1(2 * u)} ${f1(10 * u)}" stroke-linecap="round"/>`);
    const cx = frame.x + frame.w / 2, cy = frame.y + frame.h / 2;
    marks.push(rt.plays.filter((p) => p.tee).map((p) => {
      const [x, y] = p.tee, d = Math.hypot(x - cx, y - cy) || 1, ns = 22 * u;
      return T(holeLabel(p.n), x + ((x - cx) / d) * 40 * u, y + ((y - cy) / d) * 40 * u + ns * 0.35, ns, M.number, { anchor: 'middle' });
    }).join(''));
  }
  // The round: each hole's shots as flights, a dot where each was played
  // from, the score on the green.
  const top = [];
  for (const p of rt.plays) {
    if (!p.pts) continue;
    const pts = p.pts;
    let d = `M${f1(pts[0][0])} ${f1(pts[0][1])}`;
    for (let j = 1; j < pts.length; j++) d += p.shots ? flightD(pts[j - 1], pts[j]) : `L${f1(pts[j][0])} ${f1(pts[j][1])}`;
    top.push(`<g data-sx="hole" data-i="${p.i}"><path d="${d}" fill="none" stroke="${M.lineUnder}" stroke-width="${f1(lw + 5 * u)}" stroke-linecap="round" stroke-linejoin="round" data-sx="under" pathLength="1"/>
      <path d="${d}" fill="none" stroke="${M.line}" stroke-width="${f1(lw)}" stroke-linecap="round" stroke-linejoin="round" data-sx="line" pathLength="1"/>
      ${p.shots ? pts.slice(0, p.shots).map((q, j) => `<circle cx="${f1(q[0])}" cy="${f1(q[1])}" r="${f1(5.2 * u)}" fill="${M.dot}" stroke="${M.lineUnder}" stroke-width="${f1(2.2 * u)}" data-sx="dot" data-i="${p.i}" data-at="${p.at[j].toFixed(3)}"/>`).join('') : ''}</g>`);
  }
  withBadge.forEach((p, j) => {
    const [x, y] = spots[j], cls = p.badge.cls.replace('b-', '');
    drawn.push([x, y]);
    const [fill, ink] = P.badge[cls] ?? P.badge.e;
    const ts = 25 * u;
    const extra = cls === 'u2' ? `<circle r="${f1(br + 4.5 * u)}" fill="none" stroke="${fill}" stroke-width="${f1(2.4 * u)}"/>` : '';
    top.push(`<g transform="translate(${f1(x)} ${f1(y)})"><g data-sx="badge" data-i="${p.i}"><circle cy="${f1(2.4 * u)}" r="${f1(br + 1)}" fill="${P.badge.ring}"/>${extra}<circle r="${f1(br)}" fill="${fill}"/>${T(String(p.badge.score), 0, ts * 0.355, ts, ink, { anchor: 'middle' })}</g></g>`);
  });
  // North, turned with the course, in the corner clearest of it.
  if (rt.kind === 'map') {
    const th = (rt.deg * Math.PI) / 180;
    const [nx, ny] = clearCorner(frame, drawn, 30 * u);
    marks.push(`<g transform="translate(${f1(nx)} ${f1(ny)})"><path transform="rotate(${f1(rt.deg)})" d="M0 ${f1(-17 * u)}L${f1(7.6 * u)} ${f1(7 * u)}L0 ${f1(2.6 * u)}L${f1(-7.6 * u)} ${f1(7 * u)}Z" fill="${M.north}"/>${T('N', 30 * u * Math.sin(th), -30 * u * Math.cos(th) + 7 * u, 19 * u, M.north, { anchor: 'middle' })}</g>`);
  }
  // The fade: opaque inside the frame (and a little past it), gone 46 points
  // further out, across and down (two masks, as one gradient can't do both).
  const fade = 46 * u, ex = 8 * u + fade;
  const gx = frame.x - ex, gy = frame.y - ex, gw = frame.w + ex * 2, gh = frame.h + ex * 2;
  const box = `x="${f1(gx)}" y="${f1(gy)}" width="${f1(gw)}" height="${f1(gh)}"`;
  defs.push(linear(`${id}-mfx`, [f1(gx), 0, f1(gx + gw), 0], [[0, '#fff', 0], [f2(fade / gw), '#fff'], [f2(1 - fade / gw), '#fff'], [1, '#fff', 0]], true));
  defs.push(linear(`${id}-mfy`, [0, f1(gy), 0, f1(gy + gh)], [[0, '#fff', 0], [f2(fade / gh), '#fff'], [f2(1 - fade / gh), '#fff'], [1, '#fff', 0]], true));
  defs.push(`<mask id="${id}-mx" maskUnits="userSpaceOnUse" ${box}><rect ${box} fill="url(#${id}-mfx)"/></mask><mask id="${id}-my" maskUnits="userSpaceOnUse" ${box}><rect ${box} fill="url(#${id}-mfy)"/></mask>`);
  return {
    defs: defs.join(''),
    base: `<g data-sx="course"><g mask="url(#${id}-mx)"><g mask="url(#${id}-my)">${ground.join('')}</g></g>${marks.join('')}</g>`,
    top: `<g data-sx="round">${top.join('')}</g>`, osm: rt.osm, rt,
  };
}

// ---------- the scorecard, compact (Course) ----------
// Two rows of nine (one for nine holes; odd lengths wrap): the holes, their
// pars and the scores, ringed as on the card (circles under par, boxes over),
// with the nine's total at the end, on a pane of glass.
export const STRIP = { pad: 22, rowH: 122, gap: 10 };
export const stripHeight = (n) => { const rows = Math.max(1, Math.ceil(n / 9)); return STRIP.pad * 2 + rows * STRIP.rowH + (rows - 1) * STRIP.gap; };
function scoreStrip(D, P, x, y, w) {
  const holes = D.r.holes;
  const rows = [];
  for (let i = 0; i < holes.length; i += 9) rows.push(holes.slice(i, i + 9));
  if (!rows.length) return { base: '', cells: '' };
  const h = stripHeight(holes.length);
  const lab = 70, tot = 88, ix = x + STRIP.pad, iw = w - STRIP.pad * 2, cell = (iw - lab - tot) / 9;
  const ps = 21, ss = 44;
  const base = [panel(x, y, w, h, P, 30)];
  const cells = [];
  rows.forEach((hs, k) => {
    const ry = y + STRIP.pad + k * (STRIP.rowH + STRIP.gap);
    const name = rows.length === 1 ? 'TOTAL' : k === 0 ? 'OUT' : k === 1 ? 'IN' : `+${9 * k}`;
    base.push(T('HOLE', ix, ry + 22, 16, P.faint, { weight: 600, spacing: 2.2 }));
    base.push(T('PAR', ix, ry + 48, 16, P.faint, { weight: 600, spacing: 2.2 }));
    const sy = ry + 92;
    hs.forEach((hh, j) => {
      const cx = ix + lab + cell * (j + 0.5), i = j + k * 9;
      base.push(T(holeLabel(hh.hole), cx, ry + 23, 21, P.soft, { anchor: 'middle' }));
      base.push(T(String(hh.par), cx, ry + 49, ps, P.faint, { weight: 600, anchor: 'middle' }));
      if (hh.complete) {
        const big = hh.score >= 10;
        const kk = hand(i, D.seed);
        cells.push(`<g data-sx="cell" data-i="${i}" data-score="${hh.score}" data-cx="${f1(cx)}" data-cy="${f1(sy)}">${T(String(hh.score), cx + kk.dx * 0.8, sy + ss * 0.36 + kk.dy * 0.5, ss * (big ? 0.82 : 1), P.ink, { anchor: 'middle' })}
          ${rings(cx, sy, hh.toPar, big, D.seed * 13 + i * 7).map((dd) => `<path d="${dd}" transform="translate(${f1(cx)} ${f1(sy)}) scale(1.95) translate(${f1(-cx)} ${f1(-sy)})" fill="none" stroke="${hh.toPar < 0 ? P.under : P.over}" stroke-width="1.05" stroke-linecap="round" stroke-linejoin="round" pathLength="1" data-sx="ring"/>`).join('')}</g>`);
      } else if (hh.started) cells.push(`<g data-sx="cell" data-i="${i}" data-cx="${f1(cx)}" data-cy="${f1(sy)}">${T('·', cx, sy + ss * 0.36, ss, P.faint, { anchor: 'middle' })}</g>`);
    });
    const tx = ix + iw - tot / 2;
    const sc = hs.filter((hh) => hh.complete).reduce((a, hh) => a + hh.score, 0);
    const par = hs.reduce((a, hh) => a + hh.par, 0);
    base.push(T(name, tx, ry + 23, 17, P.accent, { spacing: 2, anchor: 'middle' }));
    base.push(T(String(par), tx, ry + 49, ps, P.faint, { weight: 600, anchor: 'middle' }));
    if (hs.some((hh) => hh.complete)) cells.push(`<g data-sx="tot" data-k="${k}" data-last="${k * 9 + hs.length - 1}" data-cx="${f1(tx)}" data-cy="${f1(sy)}">${T(String(sc), tx, sy + ss * 0.36, ss, P.ink, { anchor: 'middle' })}</g>`);
    base.push(`<path d="M${f1(ix + lab - 10)} ${f1(ry + 62)}H${f1(ix + iw)}" stroke="${P.rule}" stroke-width="1.5"/>`);
    base.push(`<path d="M${f1(ix + iw - tot)} ${f1(ry + 4)}V${f1(ry + STRIP.rowH - 4)}" stroke="${P.rule}" stroke-width="1.5"/>`);
  });
  return { base: `<g data-sx="strip">${base.join('')}</g>`, cells: `<g data-sx="cells">${cells.join('')}</g>` };
}

// ---------- the paper card (Card) ----------
// The finish page's card (finishart.js), drawn for the picture: the same
// layout, hand and rings, the signature and the club's stamp, its colours
// written in and its words as outlines. Card units (360 across); the caller
// places and scales it. Returns { L, H, svg (the card), stamp (the stamp,
// for the share sheet to bring down), pencil (lying where it signed) }.
function paperCard(D, theme, id) {
  const Q = PAPER[theme];
  const L = cardLayout(D.r);
  const { blocks, H } = L;
  const X1 = C.W - C.x0;
  const colX = (i) => C.x0 + C.lab + C.col * i;
  const TX = colX(9), TCX = TX + C.tot / 2;
  const t = T;
  const out = [];
  const R = rng(D.seed + 5);
  let grain = '';
  for (let i = 0; i < 90; i++) grain += `<circle cx="${f1(R() * 60)}" cy="${f1(R() * 60)}" r="${f2(0.15 + R() * 0.35)}"/>`;
  out.push(`<defs>${linear(`${id}-pg`, [0, 0, 0.35, 1], [[0, Q.p1], [0.62, Q.p2], [1, Q.p3]])}
    ${radial(`${id}-pv`, [0.5, 0.42, 0.75], [[0.6, Q.p2, 0], [1, Q.edge, 0.55]])}
    <pattern id="${id}-pgr" width="60" height="60" patternUnits="userSpaceOnUse"><g fill="${Q.grain}">${grain}</g></pattern></defs>`);
  out.push(`<rect width="${C.W}" height="${H}" rx="12" fill="url(#${id}-pg)" stroke="${Q.edge}" stroke-opacity=".7" stroke-width=".6"/>`);
  out.push(`<rect width="${C.W}" height="${H}" rx="12" fill="url(#${id}-pv)"/><rect width="${C.W}" height="${H}" rx="12" fill="url(#${id}-pgr)"/>`);
  out.push(`<rect x="5.5" y="5.5" width="${C.W - 11}" height="${H - 11}" rx="8" fill="none" stroke="${Q.line}" stroke-width=".8"/>`);
  // The club's crest, name, tees and day.
  out.push(`<g transform="translate(${C.x0 + 13} 23)" fill="none" stroke="${Q.print}" stroke-linecap="round" stroke-linejoin="round"><circle r="10.5" stroke-width="1.1"/><path d="M-2.6 6V-6.4l7 2.6-7 2.6" stroke-width="1.2"/><path d="M-6 6h7.4" stroke-width="1.2"/></g>`);
  const d = new Date(D.round.date), ok = !Number.isNaN(d.getTime());
  const day = ok ? d.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }).toUpperCase() : '';
  const wk = ok ? d.toLocaleDateString('en-AU', { weekday: 'long' }).toUpperCase() : '';
  const dayW = measure(day, { size: 10.5, spacing: 1.5 });
  out.push(t(clip(D.club.toUpperCase(), X1 - (C.x0 + 30) - dayW - 12, { size: 12.5, spacing: 2.1 }), C.x0 + 30, 21, 12.5, Q.print, { spacing: 2.1 }));
  const tees = [D.round.tee?.name ? `${String(D.round.tee.name).toUpperCase()} TEES` : '', `${D.n} HOLES`].filter(Boolean).join(' · ');
  out.push(t(clip(tees, X1 - (C.x0 + 30) - 60, { size: 7.6, weight: 600, spacing: 1.5 }), C.x0 + 30, 33.5, 7.6, Q.print2, { weight: 600, spacing: 1.5 }));
  out.push(t(day, X1, 21, 10.5, Q.print, { spacing: 1.5, anchor: 'end' }));
  out.push(t(wk, X1, 33.5, 7.6, Q.print2, { weight: 600, spacing: 1.5, anchor: 'end' }));
  // The grid: per nine a dark band of hole numbers, par, score, putts.
  const grid = [];
  for (const b of blocks) {
    const { rows } = b, top = rows.par, bot = rows.end;
    for (const yy of [rows.score, rows.putts, ...(L.putts ? [rows.putts + C.putts] : [])].filter((v) => v < bot - 0.5)) grid.push(`M${C.x0} ${yy}H${X1}`);
    for (let j = 0; j <= 9; j++) grid.push(`M${colX(j)} ${top}V${bot}`);
    out.push(`<path d="M${C.x0} ${rows.head}H${X1}V${rows.par}H${C.x0}Z" fill="${Q.band}"/>`);
    out.push(t('HOLE', C.x0 + 5, rows.head + 13.6, 7.4, Q.bandMuted, { spacing: 1.2 }));
    b.cells.forEach((c) => out.push(t(holeLabel(c.h.hole), c.x, rows.head + 14, 10.5, Q.bandInk, { anchor: 'middle' })));
    for (let j = b.cells.length; j < 9; j++) out.push(`<path d="M${colX(j)} ${top}h${C.col}V${bot}h${-C.col}Z" fill="${Q.printA(0.05)}"/>`);
    out.push(t(b.label, TCX, rows.head + 14, 9, Q.bandMuted, { spacing: 1, anchor: 'middle' }));
    out.push(t('PAR', C.x0 + 5, rows.par + 12.6, 7.4, Q.print2, { spacing: 1.2 }));
    b.cells.forEach((c) => out.push(t(String(c.h.par), c.x, rows.par + 13, 10.5, Q.print2, { weight: 600, anchor: 'middle' })));
    out.push(t(String(b.par), TCX, rows.par + 13, 10.5, Q.print2, { weight: 600, anchor: 'middle' }));
    out.push(t('SCORE', C.x0 + 5, rows.score + 19.5, 7.4, Q.print2, { spacing: 1.2 }));
    if (L.putts) out.push(t('PUTTS', C.x0 + 5, rows.putts + 11.4, 7.4, Q.print2, { spacing: 1.2 }));
    out.push(`<rect x="${C.x0}" y="${rows.head}" width="${X1 - C.x0}" height="${bot - rows.head}" rx="3" fill="none" stroke="${Q.printA(0.38)}" stroke-width=".9"/>`);
    out.push(`<path d="M${TX} ${top}H${X1}V${bot}H${TX}Z" fill="${Q.printA(0.06)}"/>`);
  }
  out.push(`<path d="${grid.join('')}" fill="none" stroke="${Q.line}" stroke-width=".7"/>`);
  // The pencil's ink: scores (tilted as written), rings, putts, totals.
  for (const b of blocks) {
    const { rows } = b;
    for (const c of b.cells) {
      const hh = c.h, kk = hand(c.i, D.seed);
      const y = rows.score + C.score / 2;
      const txt = hh.complete ? String(hh.score) : hh.started ? '·' : '';
      if (txt) out.push(`<g transform="translate(${f1(c.x + kk.dx)} ${f1(y + kk.dy)}) rotate(${f1(kk.tilt)}) scale(${kk.s.toFixed(3)})">${t(txt, 0, 7.6, 21, Q.lead, { anchor: 'middle' })}</g>`);
      if (hh.complete) {
        rings(c.x + kk.dx * 0.4, y + 0.2, hh.toPar, hh.score >= 10, D.seed * 13 + c.i * 7).forEach((dd) => {
          out.push(`<path d="${dd}" fill="none" stroke="${hh.toPar < 0 ? Q.under : Q.over}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>`);
        });
        if (L.putts && hh.putts != null) out.push(t(String(hh.putts), c.x + kk.dx * 0.5, rows.putts + 11.6, 10.5, Q.leadA(0.7), { weight: 600, anchor: 'middle' }));
      }
    }
    const ty = rows.score + C.score / 2;
    if (b.any) out.push(`<g transform="translate(${f1(TCX)} ${f1(ty)}) rotate(${f1(hand(90 + b.k, D.seed).tilt * 0.5)})">${t(String(b.score), 0, 7, 18, Q.lead, { anchor: 'middle' })}</g>`);
    if (L.putts && b.any) out.push(t(String(b.putts), TCX, rows.putts + 11.6, 10.5, Q.leadA(0.7), { weight: 600, anchor: 'middle' }));
  }
  // The footer: the signature on its line, the total in its box.
  const sb = L.sigBox, tt = L.total;
  out.push(`<path d="M${sb.x} ${L.sigLine}H${sb.x + sb.w}" fill="none" stroke="${Q.printA(0.5)}" stroke-width=".8"/>`);
  out.push(`<path d="M${sb.x + 1} ${L.sigLine - 9.5}l5.4 5.4m0 -5.4l-5.4 5.4" fill="none" stroke="${Q.print2}" stroke-width=".9" stroke-linecap="round"/>`);
  out.push(t("PLAYER'S SIGNATURE", sb.x, L.sigLine + 11.5, 7.4, Q.print2, { spacing: 1.2 }));
  out.push(`<rect x="${tt.box.x}" y="${tt.box.y}" width="${tt.box.w}" height="${tt.box.h}" rx="4" fill="${Q.printA(0.04)}" stroke="${Q.printA(0.4)}" stroke-width=".9"/>`);
  out.push(t('TOTAL', tt.x, tt.box.y + 12, 7.4, Q.print2, { spacing: 1.2, anchor: 'middle' }));
  if (D.played) {
    out.push(`<g transform="translate(${tt.x} ${tt.y + 1}) rotate(-3)">${t(String(D.score), 0, 11, 34, Q.lead, { spacing: -0.4, anchor: 'middle' })}</g>`);
    out.push(t(toParWord(D.toPar), tt.x, tt.box.y + tt.box.h - 4.5, 8.6, D.toPar < 0 ? Q.under : D.toPar === 0 ? Q.print : Q.over, { spacing: 1.3, anchor: 'middle' }));
    const ux = tt.box.x + 10, uw = tt.box.w - 20, uy = tt.y + 14.5;
    const RU = rng(D.seed + 77);
    const ul = (dy) => `M${f1(ux + RU() * 2)} ${f1(uy + dy + RU())}q${f1(uw * 0.5)} ${f1(-1.6 - RU())} ${f1(uw - RU() * 3)} ${f1(-0.6 + RU() * 1.2)}`;
    out.push(`<path d="${ul(0)}${ul(3.3)}" fill="none" stroke="${Q.lead}" stroke-width="1.2" stroke-linecap="round"/>`);
  } else out.push(t('–', tt.x, tt.y + 12, 34, Q.lead, { anchor: 'middle' }));
  if (D.sig) out.push(`<g fill="none" stroke="${Q.lead}" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round">${sigPaths(L, D.sig).replace(/ pathLength="1"/g, '')}</g>`);
  // The pencil, put down where it signed: its point at the end of the
  // signature's line, lying away down to the right, clear of the stamp.
  const pen = { x: sb.x + sb.w - 4, y: L.sigLine - 5, a: 36 };
  return { L, H, svg: out.join(''), stamp: stampFor(L, D, theme, id), pen };
}

// The club's rubber stamp on the card (finishart.js stampSvg, drawn for the
// picture: the ring's words as outlines round the arcs). Card units; the
// outer group puts it in place, the inner one (data-sx="stamp") is what the
// share sheet brings down onto the card.
function stampFor(L, D, theme, id) {
  const Q = PAPER[theme];
  const s = L.stamp, best = D.stampBest;
  const R = rng(D.seed * 7 + 3);
  const turn = -16 + (rng(D.seed + 11)() - 0.5) * 12;
  const name = ringName(D.club, 92);
  const foot = best ? 'PERSONAL BEST' : 'ROUND COMPLETE';
  const fit = (text, max, fs, ls) => { while ((text.length * (fs * 0.5 + ls) - ls) > max && fs > 5.65) { fs -= 0.2; ls = Math.max(0.5, ls - 0.08); } return { fs, ls }; };
  const top = fit(name, 92, 9, 1.6), bot = fit(foot, 80, 8.4, 1.5);
  const d = new Date(D.round.date), ok = !Number.isNaN(d.getTime());
  const dayN = ok ? String(d.getDate()) : '';
  const mon = ok ? `${d.toLocaleDateString('en-AU', { month: 'short' }).toUpperCase().slice(0, 3)} ${d.getFullYear()}` : '';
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
  const ang = R() * Math.PI * 2, gx = Math.cos(ang), gy = Math.sin(ang);
  const ink = best ? Q.gold : Q.stamp;
  const k = (s.r * 2) / 100; // drawn in a 100 × 100 box, 2r across on the card
  const words = `${arcTextSvg(name, { r: 33.6, size: top.fs, spacing: top.ls, at: 'top' })}${arcTextSvg(foot, { r: 39.6 - bot.fs * 0.7, size: bot.fs, spacing: bot.ls, at: 'bottom' })}`;
  return `<g transform="translate(${f1(s.x)} ${f1(s.y)}) scale(${f2(k)})"><circle r="46" fill="none" stroke="${ink}" stroke-width="2.4" opacity="0" data-sx="ripple"/><g data-sx="stamp" data-turn="${f1(turn)}" data-o="${theme === 'dark' ? 0.86 : 0.92}" transform="rotate(${f1(turn)})" opacity="${theme === 'dark' ? 0.86 : 0.92}">
    <defs>${linear(`${id}-stp`, [f1(gx * 50), f1(gy * 50), f1(-gx * 50), f1(-gy * 50)], [[0, '#fff'], [0.6, '#f2f2f2'], [1, '#b4b4b4']], true)}
      <mask id="${id}-stm" maskUnits="userSpaceOnUse" x="-50" y="-50" width="100" height="100"><rect x="-50" y="-50" width="100" height="100" fill="url(#${id}-stp)"/><g fill="#000">${specks}</g><g fill="none" stroke="#000">${scuffs}</g></mask></defs>
    <g mask="url(#${id}-stm)" fill="${ink}">
      <circle r="46.2" fill="none" stroke="${ink}" stroke-width="3.4"/><circle r="42" fill="none" stroke="${ink}" stroke-width="1.1"/><circle r="28.6" fill="none" stroke="${ink}" stroke-width="1.3"/>
      ${words}
      <path d="${star(-36.8, 0, 3.3)}${star(36.8, 0, 3.3)}"/>
      <g stroke="${ink}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M-1.6 -12.4V-21.6" fill="none"/><path d="M-1.6 -21.8l6.6 2.4-6.6 2.4Z"/><path d="M-5 -12.4h6.8" fill="none"/></g>
      ${T(dayN, 0, 7.6, 25, ink, { spacing: -0.3, anchor: 'middle' })}
      ${T(mon, 0, 18.4, 7.4, ink, { spacing: 1.5, anchor: 'middle' })}
    </g></g></g>`;
}

// The golf pencil, its point at (0, 0) along +x, 102 card units long (the
// finish page's pencil, finishart.js), with its shadow on the card.
function pencilSvg(id, theme, shadowFilter) {
  const body = theme === 'dark' ? ['#a4e2ff', '#5ac8fa', '#2a7fa8'] : ['#ffe27a', '#ffc21a', '#b88600'];
  const k = 102 / 128;
  return `<defs>${linear(`${id}-pen`, [0, 0, 0, 1], [[0, body[0]], [0.45, body[1]], [1, body[2]]])}</defs>
    <g transform="translate(3.2 4.4) scale(${f2(k)})" opacity="${theme === 'dark' ? 0.6 : 0.36}"><path d="M0 0L7 -2.4L22 -6.5H124V6.5H22L7 2.4Z" fill="#000" filter="url(#${shadowFilter})"/></g>
    <g transform="scale(${f2(k)})"><path d="M6 -2.1L22 -6.5V6.5L6 2.1Z" fill="#e8cda4"/><path d="M0 0L7 -2.4V2.4Z" fill="#3a3a3a"/>
    <rect x="22" y="-6.5" width="98" height="13" rx="1" fill="url(#${id}-pen)"/>
    <path d="M22 -2.2H120M22 2.2H120" fill="none" stroke="rgba(14,33,22,.16)" stroke-width=".8"/>
    <rect x="119" y="-6.5" width="5" height="13" rx="1.4" fill="${theme === 'dark' ? '#2b6f8f' : '#8a6a14'}"/></g>`;
}

// A golf ball lying on the table, seen from above and lit from the top
// left: dimples placed evenly round the sphere (so they crowd and thin to
// slivers towards its edge), its shading and gloss, and its soft shadow.
// Centred on (0, 0), radius r.
function ballSvg(id, r, theme) {
  const dark = theme === 'dark';
  const R0 = (r * Math.PI) / 2, s = r * 0.2, dr = s * 0.37;
  const shade = [], lit = [];
  const n = Math.ceil(R0 / s) + 1;
  for (let row = -n; row <= n; row++) for (let col = -n; col <= n; col++) {
    const gx = (col + (row & 1) * 0.5) * s, gy = row * s * 0.866;
    const d = Math.hypot(gx, gy);
    if (d > R0 * 0.985) continue;
    const ux = d ? gx / d : 1, uy = d ? gy / d : 0;
    const rho = r * Math.sin(d / r), fore = Math.max(0.08, Math.cos(d / r));
    const x = ux * rho, y = uy * rho, a = f1((Math.atan2(uy, ux) * 180) / Math.PI);
    shade.push(`<ellipse transform="translate(${f2(x)} ${f2(y)}) rotate(${a})" rx="${f2(dr * fore)}" ry="${f2(dr)}"/>`);
    lit.push(`<ellipse transform="translate(${f2(x + dr * 0.28 * fore)} ${f2(y + dr * 0.3)}) rotate(${a})" rx="${f2(dr * fore * 0.78)}" ry="${f2(dr * 0.78)}"/>`);
  }
  const body = dark ? '#dfe4ec' : '#f6f7f4';
  return `<defs><clipPath id="${id}-bc"><circle r="${f1(r)}"/></clipPath>
      ${radial(`${id}-bs`, [0.36, 0.3, 0.78], [[0, '#fff', 0], [0.55, '#000', dark ? 0.12 : 0.06], [0.88, '#000', dark ? 0.42 : 0.26], [1, '#000', dark ? 0.6 : 0.4]])}
      ${radial(`${id}-bg`, [0.34, 0.28, 0.32], [[0, '#fff', 0.95], [1, '#fff', 0]])}
      <filter id="${id}-bb" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${f1(r * 0.16)}"/></filter>
      <filter id="${id}-bb2" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="${f1(r * 0.05)}"/></filter></defs>
    <ellipse cx="${f1(r * 0.22)}" cy="${f1(r * 0.32)}" rx="${f1(r * 1.04)}" ry="${f1(r * 0.96)}" fill="#000" opacity="${dark ? 0.7 : 0.45}" filter="url(#${id}-bb)"/>
    <circle cx="${f1(r * 0.07)}" cy="${f1(r * 0.1)}" r="${f1(r * 0.95)}" fill="#000" opacity="${dark ? 0.55 : 0.35}" filter="url(#${id}-bb2)"/>
    <g clip-path="url(#${id}-bc)"><circle r="${f1(r)}" fill="${body}"/>
      <g fill="#000" fill-opacity="${dark ? 0.16 : 0.1}">${shade.join('')}</g><g fill="#fff" fill-opacity="${dark ? 0.4 : 0.6}">${lit.join('')}</g>
      <circle r="${f1(r)}" fill="url(#${id}-bs)"/><circle r="${f1(r)}" fill="url(#${id}-bg)"/></g>`;
}

// A wooden tee lying on its side, its head at (0, 0) and its point along
// +x, 2.5 radii of the ball long (54 mm to the ball's 42.7), with its shadow.
function teeSvg(id, r, theme) {
  const dark = theme === 'dark';
  const w = dark ? ['#d8c7a6', '#a8916b', '#6e5b3e', '#584730'] : ['#fbe8c2', '#e4c28a', '#b48546', '#8d6431'];
  const L = r * 2.53, hw = r * 0.3, sw = r * 0.115;
  const d = `M0 ${f1(-hw)}L${f1(r * 0.07)} ${f1(-hw)}Q${f1(r * 0.3)} ${f1(-hw * 0.78)} ${f1(r * 0.46)} ${f1(-sw)}L${f1(L * 0.86)} ${f1(-sw * 0.78)}L${f1(L)} 0L${f1(L * 0.86)} ${f1(sw * 0.78)}L${f1(r * 0.46)} ${f1(sw)}Q${f1(r * 0.3)} ${f1(hw * 0.78)} ${f1(r * 0.07)} ${f1(hw)}L0 ${f1(hw)}Z`;
  return `<defs>${linear(`${id}-tw`, [0, 0, 0, 1], [[0, w[0]], [0.42, w[1]], [1, w[2]]])}
      <filter id="${id}-tb" x="-20%" y="-60%" width="140%" height="220%"><feGaussianBlur stdDeviation="${f1(r * 0.06)}"/></filter></defs>
    <path d="${d}" transform="translate(${f1(r * 0.08)} ${f1(r * 0.14)})" fill="#000" opacity="${dark ? 0.6 : 0.38}" filter="url(#${id}-tb)"/>
    <path d="${d}" fill="url(#${id}-tw)"/>
    <ellipse cx="${f1(r * 0.035)}" cy="0" rx="${f1(r * 0.05)}" ry="${f1(hw * 0.92)}" fill="${w[3]}" fill-opacity=".55"/>
    <path d="M${f1(r * 0.5)} ${f1(-sw * 0.45)}L${f1(L * 0.84)} ${f1(-sw * 0.36)}" stroke="#fff" stroke-opacity="${dark ? 0.18 : 0.35}" stroke-width="${f1(r * 0.03)}" stroke-linecap="round"/>`;
}

// ---------- the layouts ----------
// Each returns { defs (for what stays still), under (what stays still),
// topDefs, top (what the share sheet brings in, in its final place: the
// round across the course and the scores written on the strip, or the
// stamp and the pencil on the card; and in both the score, which counts
// up, its score to par and the ribbon) }.
function courseLayout(D, P, F, id) {
  const { w: W, h: H } = F;
  const story = F.h > 1500;
  const x0 = 72, inner = W - x0 * 2;
  // From the foot up: the scorecard, the score and stats, the course's name;
  // the course fills the rest above.
  const sh = stripHeight(D.n);
  const stripTop = (story ? F.bottom - 6 : H - 52) - sh;
  const scoreSize = story ? 230 : 176;
  const scoreBase = stripTop - (story ? 44 : 34);
  const capTop = scoreBase - capHeight(scoreSize);
  const sub = story ? 30 : 26, kick = story ? 34 : 30;
  const dateBase = capTop - (story ? 44 : 34);
  const kickBase = dateBase - sub * 1.55;
  const mapTop = story ? 150 : 46, mapBottom = kickBase - kick * 0.7 - (story ? 56 : 40);
  const frame = { x: 54, y: mapTop, w: W - 108, h: Math.max(240, mapBottom - mapTop) };
  const bd = backdrop(id, W, H, P, { glowAt: [0.5, (frame.y + frame.h / 2) / H], glowR: 0.7 });
  const map = courseSvg(D, P, frame, id, { scale: story ? 1.05 : 0.95 });
  const head = heading(D, P, x0, kickBase, inner, { size: kick, sub });
  const sb = scoreBlock(D, P, x0 - 6, scoreBase, scoreSize);
  const statsX = Math.max(sb.pillRight ?? x0 + sb.w, x0 + 300) + (story ? 34 : 26);
  const statsW = W - x0 - statsX + 10;
  const ribbon = D.best ? bestRibbon(D, P, statsX + 4, capTop - 2, statsW, { size: story ? 23 : 20, id }) : '';
  const stats = statRow(D, P, statsX, scoreBase - (story ? 40 : 30), statsW, { size: story ? 56 : 46, label: story ? 21 : 18 });
  const strip = scoreStrip(D, P, x0 - 18, stripTop, inner + 36);
  const credit = map.osm ? T('© OpenStreetMap contributors (ODbL)', story ? W - x0 : W - x0 + 12, story ? F.bottom + 56 : H - 16, story ? 19 : 16, P.faint, { weight: 600, spacing: 0.3, anchor: 'end' }) : '';
  const hills = story ? [[0.1, 0.06, 1.1], [0.95, 0.36, 1], [0.04, 0.66, 0.9], [0.9, 0.97, 1.2]] : [[0.08, 0.08, 0.9], [0.96, 0.62, 1], [0.12, 0.98, 1]];
  return {
    defs: `${bd.defs}${map.defs}`,
    under: `${bd.under}${contours(W, H, P, D.seed, hills)}${map.base}${bd.over}${head}${sb.holes}${stats}${strip.base}
      ${footer(P, W, story ? F.bottom + 120 : H - 16, { align: story ? 'middle' : 'start', x: story ? W / 2 : x0 - 12, small: !story })}${credit}`,
    topDefs: '',
    top: `${map.top}${strip.cells}${sb.num}${sb.pill}${ribbon}`,
  };
}

function cardLayoutPic(D, P, F, id, theme) {
  const { w: W, h: H } = F;
  const story = F.h > 1500;
  const top = story ? F.top + 10 : 62;
  const x0 = 72, inner = W - x0 * 2;
  const kick = story ? 34 : 30, sub = story ? 30 : 26;
  // A ball and a tee on the table at the top right, beside the score.
  const br = story ? 50 : 38;
  const ball = { x: W - x0 - br + 4, y: top + (story ? 92 : 70) };
  const head = heading(D, P, x0, top + kick * 0.7, inner - br * 2 - 40, { size: kick, sub });
  const scoreSize = story ? 240 : 168;
  const scoreBase = top + kick * 0.7 + sub * 1.55 + (story ? 48 : 34) + capHeight(scoreSize);
  const sb = scoreBlock(D, P, x0 - 6, scoreBase, scoreSize);
  const rx = Math.max(sb.pillRight ?? 0, x0 + sb.w) + 30;
  const ribbon = D.best ? bestRibbon(D, P, rx, scoreBase - (story ? 50 : 38), W - x0 - rx, { size: story ? 23 : 20, id }) : '';
  const tee = { x: ball.x - br * 1.05, y: ball.y + br * 0.95, a: 152 };
  const props = `<g transform="translate(${f1(tee.x)} ${f1(tee.y)}) rotate(${tee.a})">${teeSvg(`${id}-t`, br, theme)}</g><g transform="translate(${f1(ball.x)} ${f1(ball.y)})">${ballSvg(`${id}-b`, br, theme)}</g>`;
  const card = paperCard(D, theme, `${id}-c`);
  // The card across the picture, tilted a touch as if put down on the table.
  const statsH = story ? 150 : 0;
  const cardTop = scoreBase + (story ? 66 : 46);
  const avail = (story ? F.bottom : H - 34) - statsH - cardTop;
  const cs = Math.min((story ? 944 : 900) / C.W, avail / card.H);
  const cwF = C.W * cs, chF = card.H * cs;
  const cx = W / 2, cy = cardTop + chF / 2;
  const tilt = -1.6;
  const tf = `translate(${f1(cx)} ${f1(cy)}) rotate(${tilt}) translate(${f1(-cwF / 2)} ${f1(-chF / 2)}) scale(${f2(cs * 1000) / 1000})`;
  const bd = backdrop(id, W, H, P, { glowAt: [0.5, cy / H], glowR: 0.78 });
  const shadow = `<g transform="translate(${f1(cx)} ${f1(cy)}) rotate(${tilt})"><rect x="${f1(-cwF / 2 + 10)}" y="${f1(-chF / 2 + 34)}" width="${f1(cwF - 20)}" height="${f1(chF - 10)}" rx="26" fill="#000" opacity="${theme === 'dark' ? 0.75 : 0.5}" filter="url(#${id}-sh)"/>
    <rect x="${f1(-cwF / 2 + 3)}" y="${f1(-chF / 2 + 8)}" width="${f1(cwF - 6)}" height="${f1(chF - 2)}" rx="22" fill="#000" opacity="${theme === 'dark' ? 0.55 : 0.32}" filter="url(#${id}-sh2)"/></g>`;
  const stats = story ? statRow(D, P, x0, F.bottom - 52, inner, { size: 54, label: 21 }) : '';
  const pen = card.pen;
  return {
    defs: `${bd.defs}<filter id="${id}-sh" x="-20%" y="-20%" width="140%" height="150%"><feGaussianBlur stdDeviation="22"/></filter><filter id="${id}-sh2" x="-10%" y="-10%" width="120%" height="130%"><feGaussianBlur stdDeviation="5"/></filter>`,
    under: `${bd.under}${bd.over}${head}${sb.holes}${props}${shadow}<g transform="${tf}">${card.svg}</g>${stats}
      ${footer(P, W, story ? F.bottom + 120 : H - 16, { align: story ? 'middle' : 'start', x: story ? W / 2 : x0 - 12, small: !story })}`,
    topDefs: `<filter id="${id}-sh3" x="-20%" y="-60%" width="140%" height="220%"><feGaussianBlur stdDeviation="1.6"/></filter>`,
    top: `<g transform="${tf}">${card.stamp}<g transform="translate(${f1(pen.x)} ${f1(pen.y)}) rotate(${pen.a})"><g data-sx="pencil">${pencilSvg(`${id}-p`, theme, `${id}-sh3`)}</g></g></g>${sb.num}${sb.pill}${ribbon}`,
  };
}

// The whole picture. opts: format ('story' | 'post'), look ('course' |
// 'card'), theme ('light' | 'dark'), id (unique in the page: the share sheet
// shows several at once). Returns { w, h, svg (the whole picture, for the
// JPEG), base (all but what moves in), overlay (what moves in, in its final
// place, the same size) }.
export function shareSvg(D, { format = 'story', look = 'course', theme = 'light', id = 'shr' } = {}) {
  const F = FORMATS[format] ?? FORMATS.story;
  const P = PALETTES[theme] ?? PALETTES.light;
  const lay = look === 'card' ? cardLayoutPic(D, P, F, id, P.id) : courseLayout(D, P, F, id);
  const open = (defs, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${F.w}" height="${F.h}" viewBox="0 0 ${F.w} ${F.h}">${defs ? `<defs>${defs}</defs>` : ''}${body}</svg>`;
  return {
    w: F.w, h: F.h,
    svg: open(`${lay.defs}${lay.topDefs}`, `${lay.under}${lay.top}`),
    base: open(lay.defs, lay.under),
    overlay: open(lay.topDefs, lay.top),
  };
}

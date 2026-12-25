// Words for the share picture (0.30.0), drawn as outlines of the app's font.
//
// The picture is an SVG that the phone draws onto a canvas to make the JPEG
// it shares (js/roundshare.js). An SVG drawn as an image can't see the
// page's web fonts, and Safari can draw one before a font embedded in it has
// loaded (WebKit bug 219770), so every word in the picture is a path made
// from Barlow Condensed's own outlines (views/sharefont.js). The picture
// then looks the same on any phone, with or without signal, and the same in
// the preview as in the file.
//
// A character the table doesn't have is drawn as its plain letter (é as e,
// by Unicode decomposition), or left out.
import { FACES, UPM } from './sharefont.js';

const f1 = (v) => (Math.round(v * 10) / 10).toString();
const f4 = (v) => (Math.round(v * 10000) / 10000).toString();
const memo = new Map();

const face = (weight) => FACES[weight] ?? FACES[700];
// A character as its letter without accents ('é' → 'e'), for kerning and
// for characters the table doesn't have.
const plain = (ch) => ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
// Typographic stand-ins the table may not have.
const ALIAS = { '\u2011': '-', '\u2010': '-', '\u00a0': ' ', '\u202f': ' ', '\u2009': ' ', '\u2032': '’', '\u02bc': '’' };

// An outline moved by (dx, dy) font units: only its first M changes (the
// rest of the outline is relative).
function moved(d, dx, dy) {
  if (!d) return '';
  if (!dx && !dy) return d;
  const m = /^M(-?\d+(?:\.\d+)?)[ ,]?(-?\d+(?:\.\d+)?)/.exec(d);
  if (!m) return d;
  return `M${Math.round(Number(m[1]) + dx)} ${Math.round(Number(m[2]) + dy)}${d.slice(m[0].length)}`;
}

// A glyph's parts, with accented letters built from their pieces:
// [[outline, dx, dy], …].
function parts(F, name, dx = 0, dy = 0, out = [], depth = 0) {
  const g = F.g[name];
  if (!g || depth > 4) return out;
  if (typeof g[1] === 'string') { if (g[1]) out.push([g[1], dx, dy]); return out; }
  for (const [n, x, y] of g[1]) parts(F, n, dx + x, dy + y, out, depth + 1);
  return out;
}

// A character's glyph in a weight: { adv, d (at the origin), key (for kerning) }, or null.
export function glyph(ch, weight = 700) {
  const id = `${weight}|${ch}`;
  if (memo.has(id)) return memo.get(id);
  const F = face(weight);
  let c = ALIAS[ch] ?? ch;
  let name = F.map[c];
  if (!name) { const p = plain(c); if (p && F.map[p]) { c = p; name = F.map[p]; } }
  let out = null;
  if (name) {
    const ps = parts(F, name);
    out = { adv: F.g[name][0], d: ps.map(([d, x, y]) => moved(d, x, y)).join(''), key: plain(c) || c };
  }
  memo.set(id, out);
  return out;
}

// The glyphs of a line of text, each with its place along the line (font
// units from the start, kerning and letter spacing in), and the line's width.
export function layout(text, { weight = 700, size = 100, spacing = 0 } = {}) {
  const F = face(weight);
  const sp = (spacing * UPM) / size; // letter spacing in font units
  const out = [];
  let x = 0, prev = null;
  for (const ch of String(text ?? '')) {
    const g = glyph(ch, weight);
    if (!g) continue;
    if (prev) x += (F.k[prev.key + g.key] ?? 0) + sp;
    out.push({ g, x });
    x += g.adv;
    prev = g;
  }
  return { glyphs: out, width: x, scale: size / UPM };
}

// How wide a line of text is, in the picture's units.
export function measure(text, { weight = 700, size = 100, spacing = 0 } = {}) {
  const L = layout(text, { weight, size, spacing });
  return L.width * L.scale;
}

// The largest size (at most `size`, at least `min`) at which a line fits in
// `max` across.
export function fitSize(text, max, { weight = 700, size = 100, min = 8, spacing = 0 } = {}) {
  const w = measure(text, { weight, size, spacing });
  if (w <= max || !w) return size;
  return Math.max(min, Math.floor((size * max) / w * 10) / 10);
}

// A line of text cut short with an ellipsis so it fits in `max` across.
export function clip(text, max, opts = {}) {
  const t = String(text ?? '');
  if (measure(t, opts) <= max) return t;
  let s = t;
  while (s.length > 1 && measure(`${s.trimEnd()}…`, opts) > max) s = s.slice(0, -1);
  return `${s.trimEnd()}…`;
}

// A line of text as one SVG path, its baseline starting at (x, y) (or
// centred on x, or ending at it: anchor 'middle' or 'end'). attrs: the
// path's other attributes (fill, opacity, a class), as a string.
export function textSvg(text, { x = 0, y = 0, size = 100, weight = 700, spacing = 0, anchor = 'start', attrs = '' } = {}) {
  const L = layout(text, { weight, size, spacing });
  if (!L.glyphs.length) return '';
  const w = L.width * L.scale;
  const x0 = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x;
  const d = L.glyphs.map(({ g, x: gx }) => moved(g.d, gx, 0)).join('');
  if (!d) return '';
  return `<path${attrs ? ` ${attrs}` : ''} transform="translate(${f1(x0)} ${f1(y)}) scale(${f4(L.scale)})" d="${d}"/>`;
}

// A line's outline in font units from its start, as textSvg puts it in its
// path's d: for a number that changes as it counts up (the share sheet sets
// it on the same path, whose place and scale stay).
export function textD(text, { weight = 700, size = 100, spacing = 0 } = {}) {
  const L = layout(text, { weight, size, spacing });
  return L.glyphs.map(({ g, x }) => moved(g.d, x, 0)).join('');
}

// Text round an arc, as on a rubber stamp: centred on the top of a circle
// (reading clockwise, the letters standing outward) or on its foot (reading
// left to right along the bottom, the letters standing inward). (cx, cy):
// the circle's centre; r: the radius of the letters' baseline.
export function arcTextSvg(text, { cx = 0, cy = 0, r = 40, size = 10, weight = 700, spacing = 0, at = 'top', attrs = '' } = {}) {
  const L = layout(text, { weight, size, spacing });
  if (!L.glyphs.length) return '';
  const s = L.scale;
  const total = L.width * s;
  const out = [];
  for (const { g, x } of L.glyphs) {
    if (!g.d) continue;
    const mid = (x + g.adv / 2) * s - total / 2; // along the arc from its middle
    const a = mid / r; // radians
    let px, py, rot;
    if (at === 'top') { px = cx + r * Math.sin(a); py = cy - r * Math.cos(a); rot = a; }
    else { px = cx + r * Math.sin(a); py = cy + r * Math.cos(a); rot = -a; }
    const deg = (rot * 180) / Math.PI;
    out.push(`<path transform="translate(${f1(px)} ${f1(py)}) rotate(${f1(deg)}) scale(${f4(s)})" d="${moved(g.d, -g.adv / 2, 0)}"/>`);
  }
  return `<g${attrs ? ` ${attrs}` : ''}>${out.join('')}</g>`;
}

// The cap height of a weight at a size (for placing text by its top).
export const capHeight = (size, weight = 700) => (face(weight).cap * size) / UPM;

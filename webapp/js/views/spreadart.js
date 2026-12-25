// Each club's shot spread, drawn (0.33.0). Stats › Clubs: every club's oval
// on a range seen from above, you on the tee at the foot, each oval at the
// club's usual distance and to scale. A club's sheet: its shots round the
// spot they were meant to finish, the oval over them. The maths is in
// js/spread.js. Both are chalk on a mown range, the ovals in the aim circle's
// blue (they're what the aim circle on the hole map is sized from, near
// enough).
import { esc, m } from '../ui.js';
import { holeLabel } from '../stats.js';

const f1 = (v) => (Math.round(v * 10) / 10).toString();

// Where the line from an oval's centre towards (px, py) meets its edge.
// o: { x, y, rx, ry, rot } in drawing units, rot in degrees (SVG's rotate).
export function edgeToward(o, px, py) {
  const dx = px - o.x, dy = py - o.y, L = Math.hypot(dx, dy) || 1;
  const ux = dx / L, uy = dy / L;
  const r = (o.rot * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  const u = ux * c + uy * s, v = -ux * s + uy * c;
  const k = 1 / Math.sqrt((u / o.rx) ** 2 + (v / o.ry) ** 2);
  return [o.x + ux * k, o.y + uy * k];
}

// Labels down one side, each as near its own height as it can be without
// overlapping the one above (gap apart), and none past lo or hi.
export function stackLabels(want, gap, lo, hi) {
  const order = want.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y);
  let prev = -Infinity;
  for (const o of order) { o.y = Math.max(o.y, prev + gap, lo); prev = o.y; }
  let next = hi;
  for (const o of [...order].reverse()) { o.y = Math.min(o.y, next); next = o.y - gap; }
  const out = [];
  for (const o of order) out[o.i] = o.y;
  return out;
}

// Words for a sideways miss: "7 m right", "on line".
export const sideways = (x) => (Math.abs(x) < 0.5 ? 'on line' : `${m(Math.abs(x))} m ${x > 0 ? 'right' : 'left'}`);
const tagW = (t) => 14 + 7.6 * [...t].length;

// ---------- Stats › Clubs: the range ----------
// clubs: bagSpread() entries with an oval, longest first.
export function rangeSvg(clubs, { w = 340, h = 440 } = {}) {
  const list = clubs.filter((c) => c.oval && c.usual > 0);
  if (!list.length) return '';
  const top = 18, foot = 44, mid = w / 2, teeY = h - foot;
  const reach = Math.max(...list.map((c) => c.usual + c.oval.halfH));
  const step = reach > 140 ? 50 : 25;
  const maxM = Math.max(step * 2, Math.ceil((reach + 6) / step) * step);
  const wide = Math.max(1, ...list.map((c) => Math.abs(c.oval.cx) + c.oval.halfW));
  // One scale both ways, so each oval has its true shape; the ovals keep
  // clear of the columns their names sit in.
  const s = Math.min((teeY - top) / maxM, (mid - 66) / wide);
  const X = (x) => mid + x * s, Y = (d) => teeY - d * s;
  const band = step / 2;
  const bands = [];
  for (let d = 0, k = 0; Y(d) > 0; d += band, k++) if (k % 2) bands.push(`<rect class="spr-band" x="0" y="${f1(Math.max(0, Y(d + band)))}" width="${w}" height="${f1(Y(d) - Math.max(0, Y(d + band)))}"/>`);
  const lines = [];
  for (let d = step; d <= maxM; d += step) {
    lines.push(`<line class="spr-dl" x1="0" x2="${w}" y1="${f1(Y(d))}" y2="${f1(Y(d))}"/><text class="spr-dt" x="9" y="${f1(Y(d) - 5)}">${d} m</text>`);
  }
  // Each club: its oval, and its name to one side (the longest on the
  // right, then alternating), joined to the oval by a short line.
  const ov = list.map((c, i) => {
    const o = { x: X(c.oval.cx), y: Y(c.usual), rx: Math.max(2.5, c.oval.a * s), ry: Math.max(2.5, c.oval.b * s), rot: -c.oval.angle };
    return { c, o, side: i % 2 ? -1 : 1, hw: Math.max(2.5, c.oval.halfW * s), tw: tagW(c.club) };
  });
  const GAP = 22, TH = 19;
  for (const side of [1, -1]) {
    const mine = ov.filter((v) => v.side === side);
    const ys = stackLabels(mine.map((v) => v.o.y), GAP, top - 4 + TH / 2, teeY - TH / 2 - 4);
    mine.forEach((v, j) => { v.ty = ys[j]; });
  }
  for (const v of ov) {
    // The name's near edge: its column, or just clear of a wide oval.
    const near = v.side > 0 ? Math.min(w - 8 - v.tw, Math.max(mid + 60, v.o.x + v.hw + 12)) : Math.max(8 + v.tw, Math.min(mid - 60, v.o.x - v.hw - 12));
    v.tx = v.side > 0 ? near : near - v.tw; // the tag's left
    v.nx = near;
  }
  const ovals = ov.map((v) => `<g class="spr-club${v.c.n < 10 ? ' thin' : ''}" data-club="${esc(v.c.club)}"><g class="spr-ov"><ellipse class="spr-oval" cx="${f1(v.o.x)}" cy="${f1(v.o.y)}" rx="${f1(v.o.rx)}" ry="${f1(v.o.ry)}" transform="rotate(${f1(v.o.rot)} ${f1(v.o.x)} ${f1(v.o.y)})"/></g><circle class="spr-mid" cx="${f1(v.o.x)}" cy="${f1(v.o.y)}" r="1.9"/></g>`).join('');
  const tags = ov.map((v) => {
    const [ex, ey] = edgeToward(v.o, v.nx, v.ty);
    const lead = Math.hypot(v.nx - ex, v.ty - ey) > 4 ? `<path class="spr-lead" d="M${f1(ex)} ${f1(ey)}L${f1(v.nx)} ${f1(v.ty)}"/>` : '';
    return `<g class="spr-tag" data-club="${esc(v.c.club)}">${lead}<rect x="${f1(v.tx)}" y="${f1(v.ty - TH / 2)}" width="${f1(v.tw)}" height="${TH}" rx="${TH / 2}"/><text x="${f1(v.tx + v.tw / 2)}" y="${f1(v.ty + 4.4)}" text-anchor="middle">${esc(v.c.club)}</text></g>`;
  }).join('');
  const sr = list.map((c) => `<li>${esc(c.club)}: usually ${m(c.usual)} m. Four in five shots within ${m(2 * c.oval.halfW)} m left to right and ${m(2 * c.oval.halfH)} m long to short, ${sideways(c.oval.cx)} on average. ${c.n} shots.</li>`).join('');
  return `<svg class="spr-range" viewBox="0 0 ${w} ${h}" aria-hidden="true">
    <defs><linearGradient id="spr-grass-r" x1="0" y1="0" x2="0" y2="1"><stop class="spr-s1" offset="0"/><stop class="spr-s2" offset="1"/></linearGradient></defs>
    <rect class="spr-bg" width="${w}" height="${h}" fill="url(#spr-grass-r)"/>
    ${bands.join('')}
    <rect class="spr-teebox" x="0" y="${teeY}" width="${w}" height="${foot}"/>
    ${lines.join('')}
    <line class="spr-cl" x1="${mid}" x2="${mid}" y1="${f1(Y(maxM))}" y2="${teeY + foot / 2 - 7}"/><line class="spr-tee" x1="0" x2="${w}" y1="${teeY}" y2="${teeY}"/>
    <ellipse class="spr-shade" cx="${mid + 1.6}" cy="${teeY + foot / 2 + 3.2}" rx="5" ry="2.2"/><circle class="spr-ball" cx="${mid}" cy="${teeY + foot / 2}" r="4"/>
    <g class="spr-ovals">${ovals}</g><g class="spr-tags">${tags}</g>
  </svg><ul class="sr-only">${sr}</ul>`;
}

// ---------- a club's sheet: its shots ----------
const shortDay = (iso) => new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' });
const TARGET = { aim: 'the aim circle\'s spot', tapped: 'the target', flag: 'the flag', green: 'the middle of the green' };
const LIE = { green: 'on the green', fairway: 'fairway', rough: 'rough', bunker: 'bunker', water: 'water', tee: 'on a tee' };

// What a dot says when tapped: "12 Oct · hole 4 · 152 m · 6 m right, 9 m
// short of the flag · rough".
export function shotCaption(p, wild = false) {
  const depth = Math.abs(p.y) < 0.5 ? (p.aimed ? `level with ${TARGET[p.kind]}` : 'its usual distance')
    : p.aimed ? `${m(Math.abs(p.y))} m ${p.y > 0 ? 'past' : 'short of'} ${TARGET[p.kind]}`
      : `${m(Math.abs(p.y))} m ${p.y > 0 ? 'longer' : 'shorter'} than usual`;
  const lie = p.lie ? LIE[p.lie] ?? p.lie
    : p.landed === 'safe' ? (p.shot.isTee ? 'fairway' : '') : p.landed === 'off' ? (p.shot.isTee ? 'missed the fairway' : 'missed') : '';
  return [shortDay(p.item.round.date), `hole ${holeLabel(p.hole)}`, `${m(p.dist)} m`, `${sideways(p.x)}, ${depth}`, lie, wild ? 'wild, left out of the oval' : '']
    .filter(Boolean).join(' · ');
}

// One club's shots round the spot each was meant to finish (the cross),
// long up the page and right to the right, with its oval. points: the
// club's spreadPoints(); sp: clubSpread(points).
export function clubPlot(points, sp, { w = 340, h = 330 } = {}) {
  const c0x = w / 2, c0y = h / 2;
  const core = points.filter((_, j) => !sp.wild[j]);
  let R = Math.max(4, ...core.map((p) => Math.max(Math.abs(p.x), Math.abs(p.y))));
  if (sp.oval) R = Math.max(R, Math.abs(sp.oval.cx) + sp.oval.halfW, Math.abs(sp.oval.cy) + sp.oval.halfH);
  R *= 1.06;
  const ring = R <= 12 ? 5 : R <= 32 ? 10 : R <= 64 ? 20 : 25;
  R = Math.ceil(R / ring) * ring;
  const half = Math.min(c0x - 30, c0y - 26), s = half / R;
  const L = c0x - half, T = c0y - half;
  const bands = [];
  const bh = (ring / 2) * s;
  for (let k = -Math.ceil(c0y / bh); k * bh < c0y; k++) if (k % 2) bands.push(`<rect class="spr-band" x="0" y="${f1(c0y + k * bh)}" width="${w}" height="${f1(bh)}"/>`);
  // The rings' distances go on the diagonal with the fewest shots near it
  // (up and to the left for a slicer, say), the upper ones first.
  const quads = [[1, 1], [-1, 1], [1, -1], [-1, -1]];
  const [qx, qy] = quads.map((q) => [q, points.filter((p) => p.x * q[0] > 0 && p.y * q[1] > 0 && Math.abs(Math.abs(p.x) - Math.abs(p.y)) < R * 0.35).length])
    .reduce((a, b) => (b[1] < a[1] ? b : a))[0];
  const rings = [];
  for (let r = ring; r <= R + 1e-9; r += ring) {
    const pr = r * s, tx = c0x + qx * (pr * 0.707 + 3), ty = c0y - qy * (pr * 0.707 + 3) + (qy < 0 ? 8 : 0);
    rings.push(`<circle class="spr-ring" cx="${c0x}" cy="${c0y}" r="${f1(pr)}"/><text class="spr-rt" x="${f1(tx)}" y="${f1(ty)}" text-anchor="${qx > 0 ? 'start' : 'end'}">${r} m</text>`);
  }
  let oval = '';
  if (sp.oval) {
    const o = sp.oval, x = c0x + o.cx * s, y = c0y - o.cy * s;
    oval = `<g class="spr-ov"><ellipse class="spr-oval${sp.n < 10 ? ' thin' : ''}" cx="${f1(x)}" cy="${f1(y)}" rx="${f1(Math.max(2.5, o.a * s))}" ry="${f1(Math.max(2.5, o.b * s))}" transform="rotate(${f1(-o.angle)} ${f1(x)} ${f1(y)})"/></g>`;
  }
  // Wild ones first, then oldest to newest, so the latest sit on top.
  const order = points.map((p, j) => ({ p, wild: sp.wild[j] })).sort((a, b) => (a.wild === b.wild ? a.p.i - b.p.i : a.wild ? -1 : 1));
  const lo = 6;
  const dots = order.map(({ p, wild }) => {
    const x = c0x + p.x * s, y = c0y - p.y * s;
    const cx = Math.min(L + 2 * half - lo, Math.max(L + lo, x)), cy = Math.min(T + 2 * half - lo, Math.max(T + lo, y));
    const far = cx !== x || cy !== y;
    return `<g class="spr-pt${wild ? ' wild' : ''}" data-cap="${esc(shotCaption(p, wild))}"><circle class="spr-hit" cx="${f1(cx)}" cy="${f1(cy)}" r="11"/><circle class="spr-dot ${p.landed}${far ? ' far' : ''}" cx="${f1(cx)}" cy="${f1(cy)}" r="${far ? 4.2 : 5}"/></g>`;
  }).join('');
  const edge = (t, n, x, y, turn = 0) => `<text class="spr-edge" x="${x}" y="${y}" text-anchor="middle"${turn ? ` transform="rotate(${turn} ${x} ${y})"` : ''}>${t} <tspan class="spr-n">${n}</tspan></text>`;
  return `<svg class="spr-plot" viewBox="0 0 ${w} ${h}" aria-hidden="true">
    <defs><linearGradient id="spr-grass-p" x1="0" y1="0" x2="0" y2="1"><stop class="spr-s1" offset="0"/><stop class="spr-s2" offset="1"/></linearGradient></defs>
    <rect class="spr-bg" width="${w}" height="${h}" fill="url(#spr-grass-p)"/>
    ${bands.join('')}
    <line class="spr-axis" x1="${c0x}" x2="${c0x}" y1="${T}" y2="${T + 2 * half}"/><line class="spr-axis" x1="${L}" x2="${L + 2 * half}" y1="${c0y}" y2="${c0y}"/>
    ${rings.join('')}
    ${oval}
    <g class="spr-aim"><circle cx="${c0x}" cy="${c0y}" r="4.5"/><path d="M${c0x - 11} ${c0y}h5M${c0x + 6} ${c0y}h5M${c0x} ${c0y - 11}v5M${c0x} ${c0y + 6}v5"/></g>
    <g class="spr-pts">${dots}</g>
    ${edge('Long', sp.long, c0x, 17)}${edge('Short', sp.short, c0x, h - 9)}
    ${edge('Left', sp.left, 15, c0y, -90)}${edge('Right', sp.right, w - 15, c0y, 90)}
  </svg>`;
}

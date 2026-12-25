// The polish (0.31.0): the tab bar's icons and its lens (index.html,
// motion.js), the launch screen and the iPhone launch images (launch.js,
// launch/, theme.js), the fonts that come with the app (fonts/), and the
// taps you can feel (haptics.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { lensFrames, LENS_MS } from '../js/motion.js';
import { exitPlan, EXIT_MS, FONT_WAIT_MS, endLaunch } from '../js/launch.js';
import { launchImageFor, launchImages } from '../js/theme.js';
import { HAPTIC_TARGETS, hapticLabel, arm, followLink } from '../js/haptics.js';

const url = (f) => new URL(f, import.meta.url);
const read = (f) => readFileSync(url(f), 'utf8');
const html = read('../index.html');
const css = read('../css/app.css');
const sw = read('../sw.js');
const app = read('../js/app.js');

// ---------- fonts ----------
test('fonts: Barlow comes with the app, so it shows offline; nothing asks Google', () => {
  const faces = [...css.matchAll(/@font-face \{([^}]*)\}/g)].map((m) => m[1]);
  const want = { Barlow: ['400', '500', '600'], 'Barlow Condensed': ['500', '600', '700'] };
  for (const [family, weights] of Object.entries(want)) {
    for (const w of weights) assert.ok(faces.some((f) => f.includes(`font-family: '${family}'`) && f.includes(`font-weight: ${w};`)), `${family} ${w}`);
  }
  assert.equal(faces.length, 6);
  for (const f of faces) {
    assert.match(f, /font-display: swap/);
    const file = /url\(\.\.\/fonts\/([\w-]+\.woff2)\)/.exec(f)[1];
    const buf = readFileSync(url(`../fonts/${file}`));
    assert.equal(buf.subarray(0, 4).toString('latin1'), 'wOF2', `${file} is woff2`);
    assert.ok(buf.length < 40000, `${file} is a latin subset`);
    assert.ok(sw.includes(`'./fonts/${file}'`), `${file} is cached for offline`);
  }
  assert.ok(existsSync(url('../fonts/OFL.txt')), 'the licence travels with the fonts');
  assert.match(read('../fonts/OFL.txt'), /SIL OPEN FONT LICENSE Version 1\.1/);
  // Preloads are for faces that exist, and need crossorigin to be used.
  for (const m of html.matchAll(/<link rel="preload" href="fonts\/([\w-]+\.woff2)"([^>]*)>/g)) {
    assert.ok(faces.some((f) => f.includes(m[1])), `${m[1]} preloaded and used`);
    assert.match(m[2], /as="font" type="font\/woff2" crossorigin/);
  }
  for (const src of [html, css, sw]) assert.doesNotMatch(src, /googleapis|gstatic/);
  // The cache that held Google's fonts before is cleared.
  assert.match(sw, /OLD_FONTS = 'runtime-v1'/);
  assert.match(sw, /\|\| k === OLD_FONTS\) await caches\.delete\(k\)/);
});

// ---------- the tab bar ----------
test('tab bar: five tabs, each an icon over its name, in the order of the routes', () => {
  const nav = html.slice(html.indexOf('<nav class="tabbar"'), html.indexOf('</nav>'));
  const tabs = [...nav.matchAll(/<a href="([^"]+)" data-tab="(\w+)"><svg class="tab-ico tab-(\w+)" viewBox="0 0 24 24" aria-hidden="true">([\s\S]*?)<\/svg><span class="tab-t">(\w+)<\/span><\/a>/g)];
  assert.deepEqual(tabs.map((t) => [t[1], t[2], t[5]]), [
    ['#/', 'home', 'Home'], ['#/rounds', 'rounds', 'Rounds'], ['#/stats', 'stats', 'Stats'], ['#/courses', 'courses', 'Courses'], ['#/settings', 'settings', 'Backup'],
  ]);
  for (const [, , tab, icon, body] of tabs) {
    // Drawn in lines; the open tab's fill fades in (a duotone: soft plus solid).
    assert.match(body, /class="tab-ln/, `${tab}: lines`);
    assert.match(body, /class="tab-f/, `${tab}: a fill for when it's open`);
    // Each icon's own move when its tab opens.
    assert.match(css, new RegExp(`\\.tab-pop \\.tab-${icon}\\b|\\.tab-pop \\.tab-(door|write|pencil|col|flag|lid)\\b`), `${icon} moves`);
  }
  for (const part of ['home', 'door', 'write', 'pencil', 'col', 'flag', 'lid']) assert.match(css, new RegExp(`\\.tab-pop \\.tab-${part} \\{[^}]*animation: tab-`), `.tab-${part} has its move`);
  // The open tab is announced as the current page.
  assert.match(app, /setAttribute\('aria-current', 'page'\)/);
  // Under Reduce Motion the icons don't move.
  assert.match(css, /prefers-reduced-motion: reduce\) \{\s*\.tab-pop \.tab-ico, \.tab-pop \.tab-ico \* \{ animation: none !important; \}/);
  // Pages that sit on the bar leave room for its height.
  assert.match(css, /\.tabbar a \{[^}]*height: 54px/);
  assert.match(css, /\.pr-bar \{ position: sticky; bottom: calc\(62px \+ var\(--safe-b\)\)/);
  // Everything that stood clear of the old 43-point bar keeps its gap.
  assert.match(css, /padding-bottom: calc\(75px \+ var\(--safe-b\)\);/);
  assert.match(css, /\.toast \{\s*position: fixed; z-index: 2000; left: 12px; right: 12px; bottom: calc\(91px/);
  assert.match(css, /\.update-ready \{\s*position: fixed; left: 8px; right: 8px; bottom: calc\(87px/);
});

test('tab bar: the lens slides to the new tab, stretching on the way and settling', () => {
  const f = lensFrames(0, 1);
  assert.deepEqual(f.slide, [{ transform: 'translateX(0%)' }, { transform: 'translateX(100%)' }]);
  assert.equal(f.shape[0].transform, 'none');
  assert.equal(f.shape.at(-1).transform, 'none');
  const offs = f.shape.slice(1, -1).map((k) => k.offset);
  assert.deepEqual([...offs].sort((a, b) => a - b), offs);
  // A longer trip stretches it more, but never past half again its width.
  const sx = (a, b) => Number(/scale\(([\d.]+),/.exec(lensFrames(a, b).shape[1].transform)[1]);
  assert.ok(sx(0, 1) < sx(0, 2) && sx(0, 2) < sx(0, 3));
  assert.ok(sx(0, 4) <= 1.5 && sx(4, 0) === sx(0, 4));
  assert.deepEqual(lensFrames(3, 1).slide.map((k) => k.transform), ['translateX(300%)', 'translateX(100%)']);
  assert.ok(LENS_MS >= 300 && LENS_MS <= 600);
});

// ---------- the launch screen ----------
const launchMarkup = html.slice(html.indexOf('<div id="launch"'), html.indexOf('<main id="main">'));

test('launch: the first thing on the page, over everything, in the theme set before the first paint', () => {
  assert.match(html, /<body[^>]*>\s*<!--[\s\S]*?-->\s*<div id="launch" class="launch" aria-hidden="true">/);
  assert.ok(html.indexOf('theme-boot.js') < html.indexOf('css/app.css'), 'the theme is set before the styles draw');
  assert.match(css, /\.launch \{[^}]*position: fixed; inset: 0; z-index: 3000/);
  const z = (sel) => Number(new RegExp(`${sel} \\{[^}]*z-index: (\\d+)`).exec(css)[1]);
  assert.ok(z('\\.launch') > z('\\.tabbar') && z('\\.launch') > 2000, 'over the tab bar and the toasts');
  // Both themes: Light's bar green and Dark's navy.
  assert.match(css, /\.launch \{\s*--ls-bg: #123d25;/);
  assert.match(css, /:root\[data-theme="dark"\] \.launch \{ --ls-bg: #0d1728;/);
  // If the app never starts, the screen still clears.
  assert.match(css, /animation: ls-failsafe \.4s 9s forwards/);
  // The launch screen's classes are its own.
  for (const m of launchMarkup.matchAll(/class="([^"]+)"/g)) for (const c of m[1].split(' ')) assert.match(c, /^(launch|ls-[\w-]+)$/, `.${c}`);
  for (const k of css.matchAll(/@keyframes (ls-[\w-]+)/g)) assert.equal(css.split(`@keyframes ${k[1]} `).length, 2, `${k[1]} once`);
  // The app's name in its own type, drawn as outlines so it shows before
  // any font has loaded.
  assert.match(launchMarkup, /<svg class="ls-word" viewBox="[^"]+"><path d="M[^"]{400,}"/);
  // Opened once the first screen is drawn, failure or not.
  assert.match(app, /route\(\)\.finally\(\(\) => endLaunch\(\)\)/);
});

test('launch: the pin is pulled, then the screen lifts away; Reduce Motion fades it', () => {
  const plan = exitPlan();
  for (const [sel] of plan) if (sel) assert.ok(launchMarkup.includes(`class="${sel.slice(1)}"`) || launchMarkup.includes(` ${sel.slice(1)}"`) || new RegExp(`class="[^"]*\\b${sel.slice(1)}\\b`).test(launchMarkup), `${sel} is on the launch screen`);
  const end = ([, , t]) => (t.delay ?? 0) + t.duration;
  const screen = plan.find(([sel]) => sel === '');
  assert.equal(end(screen), Math.max(...plan.map(end)), 'the screen goes last');
  assert.equal(end(screen), EXIT_MS);
  assert.deepEqual(screen[1].map((k) => k.transform), ['none', 'translateY(-100%)']);
  // The pin is pressed into the cup before it comes up.
  const pin = plan.find(([sel]) => sel === '.ls-pin')[1];
  const ys = pin.map((k) => Number(/translateY\((-?[\d.]+)px\)/.exec(k.transform)?.[1] ?? 0));
  assert.ok(ys[1] > 0 && ys.at(-1) < -20);
  assert.ok(EXIT_MS <= 700, 'quick: the app is ready');
  const still = exitPlan(true);
  assert.equal(still.length, 1);
  assert.equal(still[0][0], '');
  assert.deepEqual(still[0][1], [{ opacity: 1 }, { opacity: 0 }]);
  assert.ok(FONT_WAIT_MS <= 1000);
});

test('launch: clears itself once, and quietly where it can\'t animate', async () => {
  globalThis.requestAnimationFrame ??= (cb) => setTimeout(cb, 0);
  let removed = 0;
  const classes = new Set();
  const el = { classList: { add: (c) => classes.add(c) }, querySelector: () => null, remove: () => { removed++; } };
  const doc = { getElementById: (id) => (id === 'launch' ? el : null), fonts: { ready: Promise.resolve() } };
  await endLaunch({ getElementById: () => null });
  await endLaunch(doc);
  assert.equal(removed, 1);
  assert.ok(classes.has('ls-out'));
  await endLaunch(doc);
  assert.equal(removed, 1);
});

// ---------- the iPhone launch images ----------
const startup = [...html.matchAll(/<link rel="apple-touch-startup-image" href="launch\/light-(\d+)x(\d+)\.png" media="\(device-width: (\d+)px\) and \(device-height: (\d+)px\) and \(-webkit-device-pixel-ratio: (\d)\) and \(orientation: portrait\)">/g)]
  .map((m) => m.slice(1).map(Number));

test('launch images: one per iPhone screen, the right size in pixels, in Light and Dark', () => {
  assert.ok(startup.length >= 11);
  assert.equal(startup.length, (html.match(/apple-touch-startup-image/g) ?? []).length);
  // Trent's iPhone 12 mini (375 x 812 points at 3x).
  assert.ok(startup.some(([, , w, h, d]) => w === 375 && h === 812 && d === 3));
  const seen = new Set();
  for (const [pw, ph, w, h, d] of startup) {
    assert.equal(pw, w * d);
    assert.equal(ph, h * d);
    assert.ok(!seen.has(`${w}x${h}@${d}`), 'each screen once');
    seen.add(`${w}x${h}@${d}`);
    for (const theme of ['light', 'dark']) {
      const file = url(`../launch/${theme}-${pw}x${ph}.png`);
      const buf = readFileSync(file);
      assert.equal(buf.subarray(1, 4).toString('latin1'), 'PNG');
      assert.equal(buf.readUInt32BE(16), pw, `${theme}-${pw}x${ph}.png width`);
      assert.equal(buf.readUInt32BE(20), ph, `${theme}-${pw}x${ph}.png height`);
      assert.ok(statSync(file).size < 200000, `${theme}-${pw}x${ph}.png is small`);
    }
  }
  // Nothing in launch/ that the links don't use.
  const files = readdirSync(url('../launch/')).sort();
  assert.deepEqual(files, startup.flatMap(([pw, ph]) => [`dark-${pw}x${ph}.png`, `light-${pw}x${ph}.png`]).sort());
  // iOS reads them when the app is added to the Home Screen: not worth a
  // place in the offline cache.
  assert.doesNotMatch(sw, /launch\//);
});

test('launch images: they follow the theme in use', () => {
  assert.equal(launchImageFor('launch/light-1125x2436.png', 'dark'), 'launch/dark-1125x2436.png');
  assert.equal(launchImageFor('launch/dark-1125x2436.png', 'golf'), 'launch/light-1125x2436.png');
  assert.equal(launchImageFor('launch/light-750x1334.png', 'nord'), 'launch/dark-750x1334.png');
  assert.equal(launchImageFor('launch/dark-750x1334.png', 'garbage'), 'launch/light-750x1334.png');
  assert.equal(launchImageFor('icons/apple-touch-icon.png', 'dark'), 'icons/apple-touch-icon.png');
  const links = startup.slice(0, 3).map(([pw, ph]) => {
    const l = { href: `launch/light-${pw}x${ph}.png`, getAttribute: () => l.href, setAttribute: (k, v) => { l.href = v; } };
    return l;
  });
  const doc = { querySelectorAll: (sel) => (sel === 'link[rel="apple-touch-startup-image"]' ? links : []) };
  launchImages('dark', doc);
  assert.ok(links.every((l) => l.href.startsWith('launch/dark-')));
  launchImages('golf', doc);
  assert.ok(links.every((l) => l.href.startsWith('launch/light-')));
  launchImages('dark', null);
});

// ---------- haptics ----------
// Just enough of a DOM to build labels and arm controls.
function fakeDoc() {
  const make = (tag) => {
    const el = {
      tagName: tag.toUpperCase(), nodeType: 1, attrs: {}, children: [], listeners: {}, parentElement: null, className: '',
      classList: { contains: (c) => el.className.split(' ').includes(c) },
      setAttribute: (k, v) => { el.attrs[k] = String(v); },
      getAttribute: (k) => el.attrs[k] ?? null,
      append: (c) => { c.parentElement = el; el.children.push(c); },
      addEventListener: (t, f) => { (el.listeners[t] ??= []).push(f); },
    };
    return el;
  };
  return { createElement: make };
}

test('haptics: the label is see-through, hidden from screen readers, and its switch can\'t take focus', () => {
  const label = hapticLabel(fakeDoc());
  assert.equal(label.tagName, 'LABEL');
  assert.equal(label.className, 'haptic');
  assert.equal(label.attrs['aria-hidden'], 'true');
  const [input] = label.children;
  assert.equal(input.tagName, 'INPUT');
  assert.equal(input.type, 'checkbox');
  assert.equal(input.attrs.switch, '');
  assert.equal(input.attrs.inert, '');
  assert.equal(input.tabIndex, -1);
  // The switch's own click, input and change stop at the switch.
  for (const t of ['click', 'input', 'change']) {
    let stopped = false;
    input.listeners[t][0]({ stopImmediatePropagation: () => { stopped = true; } });
    assert.ok(stopped, t);
  }
  // Styles: covering its control, the switch drawn (iOS only ticks a switch
  // it draws) but invisible, and gone from a disabled control.
  // label.haptic outranks a page's rules for a control's children (the
  // share button's .shr-go > *), which would pull it out of place.
  assert.match(css, /\nlabel\.haptic \{ position: absolute; inset: 0; z-index: 3;/);
  assert.match(css, /\.haptic > input \{[^}]*opacity: 0; pointer-events: none; \}/);
  assert.doesNotMatch(css, /\.haptic > input \{[^}]*display: none/);
  assert.match(css, /:disabled > \.haptic, \[aria-disabled="true"\] > \.haptic \{ display: none; \}/);
});

test('haptics: every control that ticks is drawn somewhere, and holds its label', () => {
  const src = readdirSync(url('../js/views/')).map((f) => read(`../js/views/${f}`)).join('\n') + read('../js/theme.js') + html;
  for (const sel of HAPTIC_TARGETS) {
    const cls = /^\.([\w-]+)/.exec(sel)?.[1];
    const attr = /^\[([\w-]+)(?:="([^"]+)")?\]$/.exec(sel);
    if (cls) assert.match(src, new RegExp(`class="([^"]*\\s)?${cls}[\\s"$]`), `${sel} is drawn`);
    else if (attr) assert.ok(src.includes(attr[2] ? `${attr[1]}="${attr[2]}"` : `${attr[1]}="`), `${sel} is drawn`);
    else assert.fail(`${sel}: unexpected selector`);
  }
  // Positioned so the label covers it: by the :where() rule (same order), or
  // by its own rules.
  const where = /:where\(([^{]*)\) \{ position: relative; \}/.exec(css)[1].split(',').map((s) => s.trim());
  const own = HAPTIC_TARGETS.filter((s) => !where.includes(s));
  assert.deepEqual(where, HAPTIC_TARGETS.filter((s) => where.includes(s)));
  for (const s of own) assert.match(css, new RegExp(`(^|\\n)${s.replace(/[.[\]"=]/g, '\\$&')} \\{ position: (absolute|relative|fixed|sticky);`), `${s} places itself`);
  // Only pages whose classes must stay in their own block (the finish, the
  // share sheet: their tests) place their own; the rest share the :where().
  for (const s of own) assert.match(s, /^\.(fin|shr)-/, `${s} belongs in the :where() rule`);
  // Wired up once the app starts; links with a label are followed.
  assert.match(app, /initHaptics\(\);\s*document\.addEventListener\('click', \(e\) => followLink\(e\)\);/);
});

test('haptics: arming labels each control once, leaves maps and outside links alone', () => {
  const doc = fakeDoc();
  const mk = (tag, { cls = '', href = null, inMap = false } = {}) => {
    const el = doc.createElement(tag);
    el.className = cls;
    if (href) el.attrs.href = href;
    el.matches = () => true;
    el.querySelector = (q) => (q === ':scope > .haptic' ? el.children.find((c) => c.className === 'haptic') ?? null : null);
    el.closest = (q) => (inMap && q.includes('.leaflet-container') ? {} : null);
    el.ownerDocument = doc;
    return el;
  };
  const root = mk('div');
  root.matches = () => false;
  const btn = mk('button'), tab = mk('a', { href: '#/stats' }), out = mk('a', { href: 'https://example.com' }), mapBtn = mk('button', { inMap: true });
  root.querySelectorAll = () => [btn, tab, out, mapBtn];
  assert.equal(arm(root), 2);
  assert.equal(btn.children.length, 1);
  assert.equal(tab.children.length, 1);
  assert.equal(out.children.length, 0);
  assert.equal(mapBtn.children.length, 0);
  assert.equal(arm(root), 0, 'once');
  assert.equal(arm(null), 0);
});

test('haptics: a tap on a link\'s label still follows the link', () => {
  const link = (href) => ({ getAttribute: () => href });
  const tap = (href, extra = {}) => ({ target: { closest: (q) => (q === '.haptic' ? { closest: (q2) => (q2 === 'a[href]' && href ? link(href) : null) } : null) }, defaultPrevented: false, ...extra });
  const loc = { hash: '#/rounds' };
  assert.equal(followLink(tap('#/stats'), loc), true);
  assert.equal(loc.hash, '#/stats');
  // Cancelled by the page, outside the app, or not on a label: left alone.
  assert.equal(followLink(tap('#/courses', { defaultPrevented: true }), loc), false);
  assert.equal(followLink(tap('https://example.com'), loc), false);
  assert.equal(followLink({ target: { closest: () => null } }, loc), false);
  assert.equal(followLink(tap(null), loc), false);
  assert.equal(loc.hash, '#/stats');
  // Home from the first screen (no hash yet) doesn't navigate again.
  const home = { hash: '' };
  let set = 0;
  const watched = { get hash() { return home.hash; }, set hash(v) { set++; home.hash = v; } };
  followLink(tap('#/'), watched);
  assert.equal(set, 0);
});

// ---------- shipping ----------
test('shipping: the new files are cached and the versions match', () => {
  for (const f of ['./js/haptics.js', './js/launch.js']) assert.ok(sw.includes(`'${f}'`), `${f} is cached`);
  const config = read('../js/config.js');
  assert.equal(sw.match(/VERSION = 'v([\d.]+)'/)[1], config.match(/APP_VERSION = '([\d.]+)'/)[1]);
  // The launch screen's colours start the app on Android too.
  assert.match(read('../manifest.webmanifest'), /"background_color": "#123d25"/);
});

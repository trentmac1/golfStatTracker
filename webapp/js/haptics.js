// Haptics (0.31.0): a light tap you can feel on the controls that change
// something: the tab bar, choices (Last 5 / Last 10 / All, putts, fairway,
// par), Mark ball, moving between holes, Start round and Finish round, and
// the share sheet's choices (Course or Scorecard, Story or Post, light or
// dark) and its Share button.
//
// iPhone: Safari (and every iPhone browser, Bluefy included, as they all run
// Safari's engine) has no navigator.vibrate. A native switch,
// <input type="checkbox" switch> (Safari 17.4), plays the system's light tap
// when a finger toggles it, and since iOS 26.5 only then: a script can no
// longer click one for you (WebKit gives a label's click to its switch as
// trusted only when the label's own click was a real tap). So each of those
// controls gets a see-through label holding a hidden switch, laid over it
// (.haptic). The finger lands on the label; the tap goes to the control's own
// handlers as before; then WebKit passes the tap on to the switch, which
// ticks, and that second click is stopped before any handler sees it. One
// light tap per tap, no patterns, and nothing for what happens later by
// itself (a shot arriving from the tracker, the finish's stamp landing):
// those can only buzz on Android. iOS Settings › Sounds & Haptics › System
// Haptics turns it off.
//
// Android: navigator.vibrate, for the same taps and for those later moments.

// The controls that tick. Anything matching gets the label as it's drawn.
export const HAPTIC_TARGETS = [
  '.tabbar a',
  '.seg > button',
  '.theme-card',
  '[data-a="mark"]',
  '[data-a="prev"]', '[data-a="next"]',
  '[data-a="finish"]',
  '[data-a="inc"]', '[data-a="dec"]',
  '[data-start]',
  '[data-pt="add"]', '[data-pt="undo"]',
  '.cf-home',
  '.rl-btn', '.rl-chip', '.rl-chip-clear',
  '.fin-sign',
  '.shr-look', '.shr-seg button', '[data-a="theme"]', '.shr-go',
];
const SELECTOR = HAPTIC_TARGETS.join(', ');

const isSwitch = (t) => t?.tagName === 'INPUT' && !!t.parentElement?.classList?.contains('haptic');

// The switch's own click (and its input and change) end at the switch: the
// control has already had the tap, and the tick played before this click
// was dispatched.
function stopHere(e) { e.stopImmediatePropagation(); }

// The label: hidden from screen readers (the control speaks for itself), its
// switch out of the tab order and unfocusable (inert), so the tap doesn't
// move focus. Built as elements so the switch carries its own stop: if a
// handler redraws the control first, the switch's click starts outside the
// page, where the window's listener can't see it.
export function hapticLabel(doc = globalThis.document) {
  const label = doc.createElement('label');
  label.className = 'haptic';
  label.setAttribute('aria-hidden', 'true');
  const input = doc.createElement('input');
  input.type = 'checkbox';
  input.setAttribute('switch', '');
  input.tabIndex = -1;
  input.setAttribute('inert', '');
  for (const type of ['click', 'input', 'change']) input.addEventListener(type, stopHere);
  label.append(input);
  return label;
}

// Gives el (and any matching control inside it) its label, once. Returns
// how many it labelled. The label covers its control, so the control must
// hold it: app.css gives every target position: relative unless its own
// rules place it (a :where() list kept to HAPTIC_TARGETS by the tests), which
// spares reading each control's style as it's drawn.
export function arm(el) {
  if (!el || el.nodeType !== 1 || el.classList.contains('haptic')) return 0;
  const list = el.matches(SELECTOR) ? [el] : [];
  for (const x of el.querySelectorAll(SELECTOR)) list.push(x);
  let n = 0;
  for (const x of list) {
    if (x.querySelector(':scope > .haptic') || x.closest('.haptic, .leaflet-container')) continue;
    // A link is followed by followLink(), which only knows links within the app.
    if (x.tagName === 'A' && !(x.getAttribute('href') ?? '').startsWith('#')) continue;
    x.append(hapticLabel(x.ownerDocument));
    n++;
  }
  return n;
}

// A short buzz where the phone allows one from script (Android). For moments
// that come later than a tap; on an iPhone it does nothing.
export function buzz(ms = 15) {
  try { globalThis.navigator?.vibrate?.(ms); } catch { /* no vibration API */ }
}

let started = false;
export function initHaptics(doc = globalThis.document, win = globalThis) {
  if (started || !doc?.body) return;
  started = true;
  arm(doc.body);
  // Views redraw by replacing their markup: label what's new, and a control
  // whose content was replaced (which takes its label with it).
  new win.MutationObserver((records) => {
    for (const r of records) {
      for (const node of r.addedNodes) if (node.nodeType === 1) arm(node);
      if (r.removedNodes.length && r.target.nodeType === 1 && r.target.matches?.(SELECTOR)) arm(r.target);
    }
  }).observe(doc.body, { childList: true, subtree: true });
  // Before any other listener: the window's capture phase comes first.
  for (const type of ['click', 'input', 'change']) win.addEventListener(type, (e) => { if (isSwitch(e.target)) e.stopImmediatePropagation(); }, true);
  // Android: the tap itself buzzes.
  doc.addEventListener('click', (e) => {
    if (e.isTrusted && !isSwitch(e.target) && e.target?.closest?.('.haptic')) buzz(8);
  }, true);
}

// The label inside a link takes the tap before the link does, so the link
// doesn't follow itself: app.js calls this for every click, after the
// page's own handlers (one that cancels the click keeps the page where it is).
export function followLink(e, loc = globalThis.location) {
  const a = e.target?.closest?.('.haptic')?.closest('a[href]');
  if (!a || e.defaultPrevented) return false;
  const href = a.getAttribute('href');
  if (!href.startsWith('#')) return false;
  if (loc.hash !== href && !(href === '#/' && (loc.hash === '' || loc.hash === '#'))) loc.hash = href;
  return true;
}

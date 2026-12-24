// The hole screen's motion (holefx.js) and its frame: without a browser the
// moves fall back to setting things straight away, and the header and sheet
// still report the room they take from the map.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tweenNumber, progress, flip, pop, sparkle, riseIn, rollHoleNumber, mountHoleChrome } from '../js/holefx.js';
import { fit } from '../js/map.js';
import { holeView } from '../js/views/hole.js';

const classes = () => {
  const set = new Set();
  return { set, add: (c) => set.add(c), remove: (c) => set.delete(c), contains: (c) => set.has(c), toggle: (c, on) => (on ?? !set.has(c) ? set.add(c) : set.delete(c)) };
};

test('in round: a distance shows its new value straight away when it can\'t roll', () => {
  const el = { textContent: '' };
  tweenNumber(el, 243.4);
  assert.equal(el.textContent, '243');
  tweenNumber(el, 241.6);
  assert.equal(el.textContent, '242');
  tweenNumber(el, null);
  assert.equal(el.textContent, '–');
  tweenNumber(el, 12.25, { fmt: (v) => v.toFixed(1) });
  assert.equal(el.textContent, '12.3');
  tweenNumber(null, 5); // nothing to write to: no error
});

test('in round: Mark ball fills in steps as GPS readings come in, ticks when saved, clears when not', () => {
  const props = {};
  const btn = { classList: classes(), style: { setProperty: (k, v) => { props[k] = v; } } };
  const bar = progress(btn, { want: 4 });
  assert.ok(btn.classList.contains('prog'));
  assert.equal(props['--prog'], '0.000');
  bar.fix(2);
  assert.equal(props['--prog'], '0.500');
  bar.fix(9);
  assert.equal(props['--prog'], '0.960'); // full only once the shot is saved
  bar.end(false);
  assert.ok(!btn.classList.contains('prog'));
  assert.equal(props['--prog'], '0.000');
  const ok = progress(btn);
  ok.fix(1);
  ok.end(true);
  assert.equal(props['--prog'], '1.000');
  assert.ok(btn.classList.contains('done'));
  // No button: a do-nothing bar.
  const none = progress(null);
  none.fix(3);
  none.end(true);
});

test('in round: the small moves do nothing without a browser rather than fail', () => {
  const el = { animate() { throw new Error('should not animate'); }, append() { throw new Error('should not add'); }, querySelector: () => null };
  flip(el, 1);
  pop(el);
  sparkle(el);
  riseIn([el]);
  rollHoleNumber(el, 'r1', 4, '4', 1);
  rollHoleNumber(el, 'r1', 5, '5', 1);
  flip(null, 1);
  pop(null);
});

test('in round: the header\'s height goes to --hh, and the header shows the distance once the sheet covers the map', () => {
  const saved = { add: globalThis.addEventListener, remove: globalThis.removeEventListener, raf: globalThis.requestAnimationFrame };
  const listeners = {};
  globalThis.addEventListener = (type, fn) => { listeners[type] = fn; };
  globalThis.removeEventListener = (type) => { delete listeners[type]; };
  const frames = [];
  globalThis.requestAnimationFrame = (fn) => { frames.push(fn); return frames.length; };
  const scroll = () => { listeners.scroll(); while (frames.length) frames.shift()(); };
  try {
    let sheetTop = 500;
    const vars = {};
    const hole = {
      classList: classes(),
      style: { setProperty: (k, v) => { vars[k] = v; } },
      querySelector: (s) => (s === '.hole-head' ? { offsetHeight: 80 } : s === '.hole-sheet' ? { getBoundingClientRect: () => ({ top: sheetTop }) } : null),
    };
    const seen = [];
    const chrome = mountHoleChrome(hole, { onCovered: (v) => seen.push(v) });
    assert.equal(vars['--hh'], '80px');
    assert.equal(chrome.hh(), 80);
    assert.equal(hole.classList.contains('covered'), false);
    // Scrolled until less than 120 px of map shows between the header and the sheet.
    sheetTop = 190;
    scroll();
    assert.equal(hole.classList.contains('covered'), true);
    sheetTop = 260;
    scroll();
    assert.equal(hole.classList.contains('covered'), false);
    // The full-screen map is never covered.
    sheetTop = 0;
    hole.classList.add('map-full');
    chrome.check();
    assert.equal(hole.classList.contains('covered'), false);
    assert.deepEqual(seen, [false, true, false]);
    chrome.destroy();
    assert.equal(listeners.scroll, undefined);
  } finally {
    globalThis.addEventListener = saved.add;
    globalThis.removeEventListener = saved.remove;
    globalThis.requestAnimationFrame = saved.raf;
  }
});

test('in round: fitting the map leaves room for the header over its top and the sheet over its foot', () => {
  const savedWindow = globalThis.window;
  globalThis.window = { L: { latLngBounds: (pts) => ({ pts }) } };
  try {
    let got = null;
    const map = { fitBounds: (b, o) => { got = o; }, setView: () => {} };
    assert.equal(fit(map, [{ lat: -27.4, lon: 152.9 }, { lat: -27.41, lon: 152.91 }], 18, { top: 90, bottom: 22 }), true);
    assert.deepEqual(got, { paddingTopLeft: [36, 126], paddingBottomRight: [36, 58], maxZoom: 18 });
    fit(map, [{ lat: -27.4, lon: 152.9 }, { lat: -27.41, lon: 152.91 }]);
    assert.deepEqual(got, { paddingTopLeft: [36, 36], paddingBottomRight: [36, 36], maxZoom: 18 });
    assert.equal(fit(map, [null]), false);
  } finally {
    globalThis.window = savedWindow;
  }
  assert.equal(typeof holeView, 'function');
});

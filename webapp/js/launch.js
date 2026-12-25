// The launch screen (0.31.0): index.html opens on #launch, the flag on its
// green in the theme's bar colour (theme-boot.js has set the theme before the
// first paint), so opening the app never shows a blank page. Once the first
// screen has drawn, the pin is pulled out of the cup and the launch screen
// lifts away to show it. On an iPhone the Home Screen app's own launch
// picture (launch/, apple-touch-startup-image) is a picture of this screen,
// so it hands over without a jump; theme.js points those pictures at the
// theme in use.

const reduced = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };

// The longest the launch screen waits for the fonts before it clears.
export const FONT_WAIT_MS = 700;

// The exit, as Web Animations keyframes for each part: [selector, frames,
// timing] ('' is the launch screen itself). The pin is pulled: pressed into
// the cup, then drawn up out of it, its flag flicking; then the screen lifts
// off the top like the Lock Screen, its shadow on the page it uncovers.
export const EXIT_MS = 600;
export function exitPlan(still = false) {
  if (still) return [['', [{ opacity: 1 }, { opacity: 0 }], { duration: 220, easing: 'ease-out' }]];
  return [
    ['.ls-pin', [
      { transform: 'none', easing: 'cubic-bezier(.3, 0, .4, 1)' },
      { transform: 'translateY(2.5px)', offset: 0.22, easing: 'cubic-bezier(.5, 0, .2, 1)' },
      { transform: 'translateY(-30px)' },
    ], { duration: 300 }],
    // Its shadow on the green goes with it.
    ['.ls-shade', [{ opacity: 1 }, { opacity: 0 }], { duration: 160, delay: 90, easing: 'ease-out' }],
    // From wherever its wave had got to.
    ['.ls-flag', [
      { transform: 'scaleX(.84) skewY(8deg)', offset: 0.45 },
      { transform: 'scaleX(.92) skewY(-2.5deg)' },
    ], { duration: 320, delay: 70, easing: 'ease-in-out' }],
    ['', [{ transform: 'none' }, { transform: 'translateY(-100%)' }], { duration: 380, delay: 220, easing: 'cubic-bezier(.5, 0, .75, .35)' }],
  ];
}

let ended = false;

// Called once the first screen has drawn. Resolves when the launch screen
// has gone. Safe to call more than once, or with no launch screen.
export async function endLaunch(doc = globalThis.document) {
  const el = doc?.getElementById?.('launch');
  if (!el || ended) return;
  ended = true;
  // Let the fonts arrive (they're on the phone, so this is quick) and the
  // first screen paint underneath before clearing.
  try { await Promise.race([doc.fonts?.ready, new Promise((r) => setTimeout(r, FONT_WAIT_MS))]); } catch { /* fine */ }
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  el.classList.add('ls-out');
  const still = reduced() || typeof el.animate !== 'function';
  let last = null;
  try {
    for (const [sel, frames, timing] of exitPlan(still)) {
      const part = sel ? el.querySelector(sel) : el;
      if (!part) continue;
      const a = part.animate(frames, { ...timing, fill: 'forwards' });
      if (!last || (timing.delay ?? 0) + timing.duration >= (last.t ?? 0)) last = { a, t: (timing.delay ?? 0) + timing.duration };
    }
  } catch { last = null; }
  try { await last?.a.finished; } catch { /* cancelled */ }
  el.remove();
}

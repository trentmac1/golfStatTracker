// Colour themes (Backup › Appearance): Light, the app's original Golf
// Tracker colours, and Dark, dark grey and blue (Trent's choice, 24 Dec
// 2026). The colours themselves are CSS variables in css/app.css, on :root
// for Light and :root[data-theme="dark"] for Dark; this file lists the themes
// and switches between them. The choice is saved as the 'theme' setting (so
// it travels in backups) and copied to localStorage, which js/theme-boot.js
// reads before the page draws so it opens in the right colours.

export const DEFAULT_THEME = 'golf';
export const THEME_KEY = 'golfTheme';

export const THEMES = [
  { id: 'golf', name: 'Light', dark: false },
  { id: 'dark', name: 'Dark', dark: true },
];

// The ten themes of 0.14.0 to 0.21.0: phones (and backups) that picked one
// land on Light or Dark. js/theme-boot.js has the same list for first paint.
export const LEGACY_DARK = ['dracula', 'monokai', 'nord', 'gruvbox-dark', 'ubuntu'];

export function themeId(id) {
  if (THEMES.some((t) => t.id === id)) return id;
  return LEGACY_DARK.includes(id) ? 'dark' : DEFAULT_THEME;
}

// Puts the theme on <html>, colours the phone's status bar to match and
// remembers it for the next launch.
export function applyTheme(id, doc = globalThis.document) {
  const t = themeId(id);
  if (!doc) return t;
  const html = doc.documentElement;
  if (t === DEFAULT_THEME) html.removeAttribute('data-theme');
  else html.setAttribute('data-theme', t);
  const bar = globalThis.getComputedStyle?.(html).getPropertyValue('--bar').trim();
  const meta = doc.querySelector('meta[name="theme-color"]');
  if (meta && bar) meta.setAttribute('content', bar);
  launchImages(t, doc);
  try { globalThis.localStorage?.setItem(THEME_KEY, t); } catch { /* private mode: fine */ }
  return t;
}

// The iPhone launch images (index.html, launch/): Light's or Dark's, to match
// the theme. An iPhone takes the one for its screen when the app is added to
// the Home Screen and keeps it, so the theme in use then is the one it opens in.
export function launchImageFor(href, t) {
  return String(href).replace(/(^|\/)(light|dark)-(\d+x\d+\.png)$/, `$1${themeId(t) === 'dark' ? 'dark' : 'light'}-$3`);
}
export function launchImages(t, doc = globalThis.document) {
  for (const l of doc?.querySelectorAll?.('link[rel="apple-touch-startup-image"]') ?? []) {
    const href = l.getAttribute('href');
    const next = launchImageFor(href, t);
    if (next !== href) l.setAttribute('href', next);
  }
}

// Switches theme with a crossfade where the browser can (view transitions:
// Safari 18, Chrome); otherwise straight away. Resolves with the theme set.
export async function switchTheme(id, { animate = true } = {}) {
  const doc = globalThis.document;
  let t = themeId(id);
  const still = (() => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return true; } })();
  if (!animate || still || typeof doc?.startViewTransition !== 'function') return applyTheme(t);
  doc.documentElement.classList.add('theme-fading');
  try {
    const vt = doc.startViewTransition(() => { t = applyTheme(t); });
    await vt.finished;
  } catch { t = applyTheme(t); }
  doc.documentElement.classList.remove('theme-fading');
  return t;
}

// The Settings picker: a small drawing of the app in each theme, Light then
// Dark, the current one ticked. Each drawing carries its theme's colours
// (.theme-golf / .theme-dark in app.css), whichever theme is on.
export function themePicker(current) {
  const cur = themeId(current);
  return `<div class="theme-pick" role="radiogroup" aria-label="Theme">${THEMES.map((t) => `
    <button type="button" class="theme-card${t.id === cur ? ' on' : ''}" role="radio" aria-checked="${t.id === cur}" data-theme-pick="${t.id}">
      <span class="tp-phone theme-${t.id}" aria-hidden="true">
        <i class="tp-sky"></i><i class="tp-sun"></i><i class="tp-hill"></i>
        <i class="tp-kicker"></i><i class="tp-title"></i>
        <i class="tp-tile a"></i><i class="tp-tile b"></i>
        <i class="tp-btn"></i><i class="tp-tabs"></i>
      </span>
      <span class="tp-name"><i class="tp-radio" aria-hidden="true"></i>${t.name}</span>
    </button>`).join('')}</div>`;
}

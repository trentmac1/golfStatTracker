// Colour themes (Settings › Appearance). The colours themselves are CSS
// variables in css/app.css under :root[data-theme="<id>"]; this file lists
// the themes and switches between them. The choice is saved as the 'theme'
// setting (so it travels in backups) and copied to localStorage, which
// js/theme-boot.js reads before the page draws so it opens in the right
// colours.

export const DEFAULT_THEME = 'golf';
export const THEME_KEY = 'golfTheme';

// Named after the VS Code / Linux themes they follow.
export const THEMES = [
  { id: 'golf', name: 'Golf Tracker (original)', dark: false },
  { id: 'solarized-light', name: 'Solarized Light', dark: false },
  { id: 'github-light', name: 'GitHub Light', dark: false },
  { id: 'catppuccin-latte', name: 'Catppuccin Latte', dark: false },
  { id: 'high-contrast-light', name: 'High Contrast Light', dark: false },
  { id: 'dracula', name: 'Dracula', dark: true },
  { id: 'monokai', name: 'Monokai', dark: true },
  { id: 'nord', name: 'Nord', dark: true },
  { id: 'gruvbox-dark', name: 'Gruvbox Dark', dark: true },
  { id: 'ubuntu', name: 'Ubuntu', dark: true },
];

export const themeId = (id) => (THEMES.some((t) => t.id === id) ? id : DEFAULT_THEME);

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
  try { globalThis.localStorage?.setItem(THEME_KEY, t); } catch { /* private mode: fine */ }
  return t;
}

// The Settings drop-down, light themes then dark.
export function themeOptions(current) {
  const opt = (t) => `<option value="${t.id}"${t.id === current ? ' selected' : ''}>${t.name}</option>`;
  return `<optgroup label="Light">${THEMES.filter((t) => !t.dark).map(opt).join('')}</optgroup>`
    + `<optgroup label="Dark">${THEMES.filter((t) => t.dark).map(opt).join('')}</optgroup>`;
}

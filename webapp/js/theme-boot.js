// Runs before the page draws (a plain script in <head>): opens the app in
// the theme chosen last time, so it doesn't flash the default colours.
// js/theme.js does the rest once the app has loaded. The dark themes of
// 0.14.0 to 0.21.0 open in Dark (the same list as LEGACY_DARK in theme.js).
(function () {
  try {
    var t = localStorage.getItem('golfTheme');
    if (/^(dark|dracula|monokai|nord|gruvbox-dark|ubuntu)$/.test(t || '')) document.documentElement.setAttribute('data-theme', 'dark');
  } catch (e) { /* private mode: default colours */ }
})();

// Runs before the page draws (a plain script in <head>): opens the app in
// the theme chosen last time, so it doesn't flash the default colours.
// js/theme.js does the rest once the app has loaded.
(function () {
  try {
    var t = localStorage.getItem('golfTheme');
    if (t && t !== 'golf' && /^[a-z-]+$/.test(t)) document.documentElement.setAttribute('data-theme', t);
  } catch (e) { /* private mode: default colours */ }
})();

/* Applies a saved light/dark choice before first paint (CSP forbids inline scripts).
   Without a saved choice the stylesheet follows prefers-color-scheme. */
(function () {
  try {
    var theme = localStorage.getItem('ahabito.theme');
    if (theme === 'light' || theme === 'dark') document.documentElement.setAttribute('data-theme', theme);
  } catch (error) { /* storage unavailable: follow the system */ }
}());

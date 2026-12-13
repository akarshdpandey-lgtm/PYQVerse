/* PYQVerse boot script (M10): loaded synchronously in <head> before the
   stylesheet so lang/theme are set pre-paint (no flash), and registers the
   service worker. This used to be inline <script> in index.html, which the
   CSP (script-src 'self', no unsafe-inline) silently blocked — the PWA
   service worker never registered in production. Keep this file external;
   do not inline it back. */
(function () {
  try {
    var l = localStorage.getItem("pyqverse-lang") || localStorage.getItem("pyqverse_lang");
    document.documentElement.lang = (l === "hi" || l === "en")
      ? l
      : ((navigator.language || "").toLowerCase().indexOf("hi") === 0 ? "hi" : "en");
  } catch (e) { /* storage unavailable: keep default lang */ }

  try {
    var t = localStorage.getItem("pyqverse_theme") ||
      (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    document.documentElement.dataset.theme = t;
  } catch (e) { /* storage unavailable: keep default theme */ }

  // Offline page retry button (was an inline onclick, CSP-blocked).
  document.addEventListener("DOMContentLoaded", function () {
    var btn = document.getElementById("retryBtn");
    if (btn) btn.addEventListener("click", function () { location.reload(); });
  });

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("/sw.js").catch(function () {});
    });
  }
})();

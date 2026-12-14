// Enable scroll reveals before first paint so cards never flash in visible
// and then hide. Kept in a static file (instead of an inline script) so the
// production Content-Security-Policy can stay `script-src 'self'`.
(function () {
  try {
    if (
      "IntersectionObserver" in window &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      document.documentElement.classList.add("reveal-enabled");
    }
  } catch (_) {
    // Older browsers simply skip the reveal animation.
  }
})();

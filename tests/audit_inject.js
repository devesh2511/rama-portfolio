/* Injected by tests/audit.py into a temp copy of each page. Never shipped. */
(function () {
  var errors = [];
  window.addEventListener("error", function (e) {
    errors.push(String(e.message || (e.target && e.target.src) || e));
  }, true);
  window.addEventListener("unhandledrejection", function (e) {
    errors.push("rejection: " + String(e.reason));
  });
  window.addEventListener("load", function () {
    setTimeout(function () {
      var de = document.documentElement;
      var broken = 0;
      document.querySelectorAll("img").forEach(function (img) {
        if (img.complete && img.naturalWidth === 0 && img.getAttribute("src")) broken++;
      });
      // resource load errors (e.g. blocked CDN script) are captured as error events with a target;
      // only count real script errors, not resource failures of optional CDN scripts
      var scriptErrors = errors.filter(function (m) { return m.indexOf("cdn.jsdelivr.net") === -1; });
      var over = de.scrollWidth - window.innerWidth;
      de.setAttribute("data-audit-overflow", String(over));
      if (over > 0) {
        var culprits = [];
        document.querySelectorAll("body *").forEach(function (el) {
          var r = el.getBoundingClientRect();
          if (r.right > window.innerWidth + 1 && culprits.length < 6) {
            culprits.push(el.tagName.toLowerCase() + "." + String(el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className).split(" ").join(".") + "@" + Math.round(r.right));
          }
        });
        de.setAttribute("data-audit-culprits", culprits.join(", "));
      }
      de.setAttribute("data-audit-broken", String(broken));
      de.setAttribute("data-audit-vw", String(window.innerWidth));
      de.setAttribute("data-audit-reduced", String(matchMedia("(prefers-reduced-motion: reduce)").matches));
      de.setAttribute("data-audit-errors", String(scriptErrors.length));
      de.setAttribute("data-audit-error-list", scriptErrors.join(" | ").slice(0, 400));
      de.setAttribute("data-audit-stitches", String(document.querySelectorAll(".stitch-layer path").length));
      if (window.parent !== window) {
        var out = {};
        ["overflow", "broken", "vw", "reduced", "errors", "error-list", "stitches", "culprits"].forEach(function (k) {
          out[k] = de.getAttribute("data-audit-" + k);
        });
        window.parent.postMessage({ audit: out }, "*");
      }
    }, 1500);
  });
})();

/* Mycela: hero bag opacity follows scroll, 50% -> 100%. */
(function () {
  "use strict";

  document.addEventListener("DOMContentLoaded", function () {
    var stage = document.querySelector(".bag-stage");
    var img = stage && stage.querySelector(".bag-cutout");
    if (!img || RS.reduced) return;
    stage.classList.add("js-fade");

    var ticking = false;
    function measure() {
      ticking = false;
      var vh = window.innerHeight;
      var docTop = img.getBoundingClientRect().top + window.scrollY;
      // start once the bag is on screen (or at once if it already is), finish a quarter-screen later
      var s0 = Math.max(0, docTop - 0.6 * vh);
      var s1 = s0 + 0.25 * vh;
      var p = Math.min(1, Math.max(0, (window.scrollY - s0) / (s1 - s0)));
      stage.style.setProperty("--bag-o", (0.5 + 0.5 * p).toFixed(3));
    }
    function onChange() {
      if (!ticking) { ticking = true; requestAnimationFrame(measure); }
    }
    window.addEventListener("scroll", onChange, { passive: true });
    window.addEventListener("resize", onChange);
    window.addEventListener("load", measure);
    window.addEventListener("pageshow", measure);
    measure();
  });
})();

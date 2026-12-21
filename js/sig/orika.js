/* Orika: build a Yoshimura diamond panel and fold it with scroll. */
(function () {
  "use strict";
  var SVGNS = "http://www.w3.org/2000/svg";
  var COLS = 6;

  /* One row: rhombi (faces a/b alternating) with triangles filling the gaps above and below. */
  function row(index) {
    var svg = document.createElementNS(SVGNS, "svg");
    svg.setAttribute("class", "fold-row");
    svg.setAttribute("viewBox", "0 0 300 50");
    svg.setAttribute("preserveAspectRatio", "none");
    var shift = index % 2 ? 25 : 0;
    for (var k = -1; k <= COLS; k++) {
      var x = k * 50 + shift;
      add(svg, [[x, 25], [x + 25, 0], [x + 50, 25], [x + 25, 50]], (k + index) % 2 ? "face-a" : "face-b");
      add(svg, [[x + 25, 0], [x + 50, 25], [x + 75, 0]], "face-c");
      add(svg, [[x + 25, 50], [x + 50, 25], [x + 75, 50]], "face-c");
    }
    return svg;
  }

  function add(svg, pts, cls) {
    var p = document.createElementNS(SVGNS, "polygon");
    p.setAttribute("points", pts.map(function (q) { return q.join(","); }).join(" "));
    p.setAttribute("class", cls);
    svg.appendChild(p);
  }

  document.addEventListener("DOMContentLoaded", function () {
    // iOS Safari only applies :active when the element has a touch listener; the hero case uses it to press in
    var heroPrint = document.querySelector(".orika-cutout");
    if (heroPrint) heroPrint.addEventListener("touchstart", function () {}, { passive: true });

    var stage = document.querySelector(".fold-stage");
    if (!stage) return;
    var panel = stage.querySelector(".fold-panel");
    for (var i = 0; i < 8; i++) panel.appendChild(row(i));
    var frames = Array.prototype.slice.call(stage.querySelectorAll(".fold-frame"));
    var volume = stage.querySelector(".fold-volume");

    if (RS.reduced) {
      // CSS holds the panel at half fold; show all frames
      if (volume) volume.textContent = "59%";
      return;
    }
    RS.scrollProgress(stage, function (p) {
      var fold = Math.sin(p * Math.PI);
      stage.style.setProperty("--fold", fold.toFixed(4));
      // frames follow how folded the case is: open, pressing, flat
      RS.flipbook(frames, Math.min(0.999, fold));
      if (volume) volume.textContent = Math.round(100 - 82 * fold) + "%";
    }, { mode: "pin" });
  });
})();

/* Mycela: build 72 radial gill lines behind the hero bag. CSS animates them on reveal. */
(function () {
  "use strict";
  var SVGNS = "http://www.w3.org/2000/svg";

  document.addEventListener("DOMContentLoaded", function () {
    var stage = document.querySelector(".gill-stage");
    if (!stage) return;
    var rnd = RS.rand(41);
    var svg = document.createElementNS(SVGNS, "svg");
    svg.setAttribute("class", "gills");
    svg.setAttribute("viewBox", "-100 -100 200 200");
    svg.setAttribute("aria-hidden", "true");
    for (var i = 0; i < 72; i++) {
      var a = (i * 5 * Math.PI) / 180;
      var inner = 16;
      var outer = 86 + (rnd() - 0.5) * 16;
      var line = document.createElementNS(SVGNS, "line");
      line.setAttribute("x1", (Math.cos(a) * inner).toFixed(2));
      line.setAttribute("y1", (Math.sin(a) * inner).toFixed(2));
      line.setAttribute("x2", (Math.cos(a) * outer).toFixed(2));
      line.setAttribute("y2", (Math.sin(a) * outer).toFixed(2));
      line.setAttribute("pathLength", "1");
      line.style.setProperty("--i", i);
      svg.appendChild(line);
    }
    stage.insertBefore(svg, stage.firstChild);
    stage.classList.add("js-gills");
  });
})();

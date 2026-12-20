/* Shared project-page behaviour: ruler numbers and stitches that tie sketches to the chosen piece. */
(function () {
  "use strict";

  var CELL = 40;

  function fillRuler(ruler) {
    ruler.textContent = "";
    var n = Math.ceil(ruler.offsetWidth / (CELL * 5));
    for (var i = 0; i <= n; i++) {
      var s = document.createElement("span");
      s.textContent = String(i * 5);
      s.style.cssText = "position:absolute;top:9px;transform:translateX(3px);line-height:1;left:" + i * CELL * 5 + "px";
      ruler.appendChild(s);
    }
  }

  /* Each [data-stitch] container gets one stitch through its [data-stitch-point] children, in DOM order. */
  function drawCluster(box, animate) {
    var svg = box.querySelector(":scope > .stitch-layer");
    if (!svg) return;
    svg.innerHTML = "";
    var b = box.getBoundingClientRect();
    var pts = Array.prototype.map.call(box.querySelectorAll("[data-stitch-point]"), function (el) {
      var r = el.getBoundingClientRect();
      return [r.left - b.left + r.width / 2, r.top - b.top + r.height / 2];
    });
    if (pts.length > 1) RS.stitch(svg, pts, { color: "var(--stitch, var(--accent))", width: 2, seed: 13, animate: animate });
  }

  document.addEventListener("DOMContentLoaded", function () {
    var ruler = document.querySelector(".project-top .mat-ruler");
    if (ruler) fillRuler(ruler);

    var boxes = Array.prototype.slice.call(document.querySelectorAll("[data-stitch]"));
    boxes.forEach(function (box) {
      box.setAttribute("data-reveal", "");
      box.addEventListener("rs:reveal", function () { box._drawn = true; drawCluster(box, true); });
      var redraw = RS.debounce(function () { if (box._drawn) drawCluster(box, false); }, 120);
      box.querySelectorAll("img").forEach(function (img) { img.addEventListener("load", redraw); });
    });
    RS.reveal(document);
    // images load lazily and change the layout; redraw once they have
    window.addEventListener("load", function () {
      boxes.forEach(function (box) { if (box._drawn) drawCluster(box, false); });
    });
    window.addEventListener("resize", RS.debounce(function () {
      if (ruler) fillRuler(ruler);
      boxes.forEach(function (box) { if (box._drawn) drawCluster(box, false); });
    }, 150));
  });
})();

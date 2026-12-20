/* Kura Kura: interpolate the hero's clip between a rectangle and a turtle-scute hexagon as you scroll. */
(function () {
  "use strict";

  // Six matching points: rectangle (with mid-side points) and the hexagon it pulls into.
  var RECT = [[0, 0], [100, 0], [100, 50], [100, 100], [0, 100], [0, 50]];
  var HEX = [[25, 6], [75, 6], [96, 50], [75, 94], [25, 94], [4, 50]];

  /* Point-wise linear blend of two equal-length polygons, as a CSS polygon() string. */
  function lerpPolygon(a, b, t) {
    return "polygon(" + a.map(function (p, i) {
      var x = p[0] + (b[i][0] - p[0]) * t;
      var y = p[1] + (b[i][1] - p[1]) * t;
      return x.toFixed(2) + "% " + y.toFixed(2) + "%";
    }).join(", ") + ")";
  }
  window.RS = window.RS || {};
  RS.lerpPolygon = lerpPolygon;

  document.addEventListener("DOMContentLoaded", function () {
    var stage = document.querySelector(".shell-stage");
    if (!stage) return;
    var shell = stage.querySelector(".shell");
    var frames = Array.prototype.slice.call(stage.querySelectorAll(".fold-frame"));
    var state = stage.querySelector(".shell-state");

    if (RS.reduced) {
      if (state) state.textContent = "in";
      return; // CSS shows the hexagon and all three frames
    }
    RS.scrollProgress(stage, function (p) {
      var t = Math.sin(p * Math.PI);
      stage.style.setProperty("--t", t.toFixed(4));
      shell.style.clipPath = lerpPolygon(RECT, HEX, t);
      RS.flipbook(frames, Math.min(0.999, t));
      if (state) state.textContent = t > 0.66 ? "in" : t > 0.33 ? "closing" : "out";
    }, { mode: "pin" });
  });
})();

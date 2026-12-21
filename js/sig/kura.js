/* Kura Kura: shell plates turn away from the hero bag cutout on arrival, and further down the page the
   shoe bag's clip moves between a rectangle and a turtle-scute hexagon as you scroll. */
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

  var SVGNS = "http://www.w3.org/2000/svg";

  /* Cover the hero cutout with a honeycomb of navy plates, clipped to the bag's own outline by an
     SVG alpha mask of the same image, then let them turn away in a wave that starts at the pinched
     flap and runs down the bag; once it is bare, the bag sways once from the hand.
     Plain SVG + CSS (no pixel reads, no CSS mask-image fetch), so it also works from file://. */
  function shellPlates(box) {
    var img = box.querySelector("img");
    var W = 446, H = 661, R = 30, w = Math.sqrt(3) * R;
    var ox = 300, oy = 78; // the flap, pinched between finger and thumb, in image pixels
    var svg = document.createElementNS(SVGNS, "svg");
    svg.setAttribute("class", "plates");
    svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    svg.setAttribute("aria-hidden", "true");
    var mask = document.createElementNS(SVGNS, "mask");
    mask.setAttribute("id", "kura-silhouette");
    mask.setAttribute("maskUnits", "userSpaceOnUse");
    mask.setAttribute("x", "0"); mask.setAttribute("y", "0");
    mask.setAttribute("width", W); mask.setAttribute("height", H);
    mask.style.maskType = "alpha";
    var sil = document.createElementNS(SVGNS, "image");
    sil.setAttribute("href", img.currentSrc || img.src);
    sil.setAttribute("width", W); sil.setAttribute("height", H);
    mask.appendChild(sil);
    var defs = document.createElementNS(SVGNS, "defs");
    defs.appendChild(mask);
    svg.appendChild(defs);
    var group = document.createElementNS(SVGNS, "g");
    group.setAttribute("mask", "url(#kura-silhouette)");
    svg.appendChild(group);
    var rnd = RS.rand ? RS.rand(5) : Math.random;
    var far = Math.hypot(Math.max(ox, W - ox), Math.max(oy, H - oy));
    for (var row = -1, y = 0; y < H + R; row++, y = row * 1.5 * R) {
      for (var x = (row % 2 ? w / 2 : 0) - w; x < W + w; x += w) {
        var pts = [];
        for (var k = 0; k < 6; k++) {
          var a = Math.PI / 180 * (60 * k - 90);
          pts.push((x + R * 1.03 * Math.cos(a)).toFixed(1) + "," + (y + R * 1.03 * Math.sin(a)).toFixed(1));
        }
        var poly = document.createElementNS(SVGNS, "polygon");
        poly.setAttribute("points", pts.join(" "));
        var d = Math.hypot(x - ox, y - oy) / far * 540 + rnd() * 80;
        poly.style.setProperty("--d", Math.round(d) + "ms");
        group.appendChild(poly);
      }
    }
    box.appendChild(svg);
    var started = false;
    function go() {
      if (started) return;
      started = true;
      requestAnimationFrame(function () { svg.classList.add("is-go"); });
      setTimeout(function () { box.classList.add("is-sway"); }, 820); // the lower tiers are still shedding
      setTimeout(function () { svg.remove(); }, 1200); // last plate: 620ms delay + 520ms turn
    }
    if (img.complete && img.naturalWidth) go();
    else { img.addEventListener("load", go); img.addEventListener("error", go); setTimeout(go, 1200); }
  }

  document.addEventListener("DOMContentLoaded", function () {
    var piece = document.querySelector("[data-scutes] .kura-piece-body");
    if (piece && !RS.reduced) shellPlates(piece);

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

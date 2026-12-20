/* The bench: ruler numbers, placing objects on the mat, and the stitches between them. */
(function () {
  "use strict";

  var CELL = 40;

  function fillRuler(ruler) {
    ruler.textContent = "";
    var n = Math.ceil(ruler.offsetWidth / (CELL * 5));
    for (var i = 0; i <= n; i++) {
      var s = document.createElement("span");
      s.textContent = String(i * 5);
      s.style.left = i * CELL * 5 + "px";
      ruler.appendChild(s);
    }
  }

  function center(el, box) {
    var r = el.getBoundingClientRect();
    return [r.left - box.left + r.width / 2, r.top - box.top + r.height / 2];
  }

  /* Curve through the sticker centres with a gentle sag between each pair. */
  function benchPoints(stage) {
    var box = stage.getBoundingClientRect();
    var rnd = RS.rand(23);
    var centers = Array.prototype.map.call(stage.querySelectorAll(".bench-sticker"), function (s) {
      return center(s, box);
    });
    var pts = [];
    centers.forEach(function (c, i) {
      pts.push(c);
      var next = centers[i + 1];
      if (!next) return;
      var dx = next[0] - c[0], dy = next[1] - c[1];
      var sag = (rnd() > 0.5 ? 1 : -1) * (0.12 + rnd() * 0.1);
      pts.push([c[0] + dx / 2 - dy * sag, c[1] + dy / 2 + dx * sag]);
    });
    return pts;
  }

  /* Narrow screens: one running stitch down the left gutter. */
  function gutterPoints(stage) {
    var box = stage.getBoundingClientRect();
    var objs = stage.querySelectorAll(".bench-object");
    var top = objs[0].getBoundingClientRect().top - box.top;
    var last = objs[objs.length - 1].getBoundingClientRect();
    var bottom = last.bottom - box.top;
    var x = parseFloat(getComputedStyle(stage).paddingInlineStart) / 2;
    var pts = [];
    for (var y = top, k = 0; y < bottom; y += 140, k++) pts.push([x + (k % 2 ? 4 : -4), y]);
    pts.push([x, bottom]);
    return pts;
  }

  function drawStitches(stage, animate) {
    var svg = stage.querySelector(".stitch-layer");
    svg.innerHTML = "";
    var narrow = window.matchMedia("(max-width: 699.98px)").matches;
    var pts = narrow ? gutterPoints(stage) : benchPoints(stage);
    if (pts.length > 1) RS.stitch(svg, pts, { color: "var(--haldi)", width: 2, seed: 5, animate: animate });
  }

  document.addEventListener("DOMContentLoaded", function () {
    var ruler = document.querySelector(".site-head .mat-ruler");
    if (ruler) fillRuler(ruler);

    var stage = document.querySelector(".bench-stage");
    if (!stage) return;
    stage.querySelectorAll(".bench-object").forEach(function (o, i) { o.style.setProperty("--i", i); });

    var drawn = false;
    function firstDraw() {
      if (drawn) return;
      drawn = true;
      drawStitches(stage, true);
    }

    if (RS.reduced) {
      firstDraw();
    } else {
      stage.classList.add("is-placing");
      stage.setAttribute("data-reveal", "");
      stage.addEventListener("rs:reveal", function () {
        stage.classList.add("is-placed");
        stage.classList.remove("is-placing");
        // stitch once the last object has landed (5 objects * 120ms stagger + 420ms)
        setTimeout(firstDraw, 700);
      });
      RS.reveal(stage.parentNode);
    }

    window.addEventListener("resize", RS.debounce(function () {
      if (ruler) fillRuler(ruler);
      if (drawn) drawStitches(stage, false);
    }, 150));
  });
})();

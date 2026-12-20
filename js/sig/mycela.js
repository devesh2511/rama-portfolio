/* Mycela: spore print entrance. Dots in the bag's own colours fall and settle into its shape,
   top first like spores dropping from under a cap, then the photo melts in over them. */
(function () {
  "use strict";
  var TARGET_DOTS = 9000;
  var SETTLE_MS = 900; // the last dot has landed by now
  var FALL_MS = 480;   // one dot's fall
  var MELT_MS = 340;   // a little longer than the CSS opacity transition, then the canvas goes

  function easeOut(t) { return 1 - Math.pow(1 - t, 3); }

  document.addEventListener("DOMContentLoaded", function () {
    var stage = document.querySelector(".bag-stage");
    var img = stage && stage.querySelector(".bag-cutout");
    if (!img) return;
    if (RS.reduced) { stage.dataset.spores = "skipped"; return; }
    stage.classList.add("js-spore");
    var canvas = null;

    function finish(state) {
      stage.dataset.spores = state;
      stage.classList.add("is-printed");
      if (canvas) {
        var done = canvas;
        canvas = null;
        setTimeout(function () { done.remove(); }, MELT_MS);
      }
    }

    function sampleDots(w, h, fall) {
      // one sampled pixel per dot, spaced so a bag of any size gets about TARGET_DOTS dots
      var gap = Math.max(3, Math.sqrt((w * h * 0.55) / TARGET_DOTS));
      var cols = Math.round(w / gap), rows = Math.round(h / gap);
      var probe = document.createElement("canvas");
      probe.width = cols;
      probe.height = rows;
      var pctx = probe.getContext("2d", { willReadFrequently: true });
      pctx.drawImage(img, 0, 0, cols, rows);
      var px = pctx.getImageData(0, 0, cols, rows).data; // throws if the canvas is tainted (file://)
      var rnd = RS.rand(7);
      var dots = [];
      for (var y = 0; y < rows; y++) {
        for (var x = 0; x < cols; x++) {
          var i = (y * cols + x) * 4;
          if (px[i + 3] < 140) continue;
          // land a little off the sampling grid so the settled print looks stippled, not pixelated
          var tx = (x + 0.5 + (rnd() - 0.5) * 0.7) * gap, ty = (y + 0.5 + (rnd() - 0.5) * 0.7) * gap + fall;
          dots.push({
            tx: tx,
            ty: ty,
            sx: tx + (rnd() - 0.5) * gap * 6,
            sy: ty - fall * (0.4 + rnd() * 0.6),
            delay: ((ty - fall) / h) * (SETTLE_MS - FALL_MS - 90) + rnd() * 90,
            color: "rgb(" + px[i] + "," + px[i + 1] + "," + px[i + 2] + ")",
          });
        }
      }
      return { dots: dots, size: Math.max(1.2, gap * 0.85) };
    }

    function run() {
      var w = img.offsetWidth, h = img.offsetHeight;
      if (!w || !h) { finish("skipped"); return; }
      var fall = Math.round(h * 0.22);
      var print = sampleDots(w, h, fall);
      var dpr = Math.min(window.devicePixelRatio || 1, 2);

      canvas = document.createElement("canvas");
      canvas.className = "spore-print";
      canvas.setAttribute("aria-hidden", "true");
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round((h + fall) * dpr);
      canvas.style.width = w + "px";
      canvas.style.height = h + fall + "px";
      canvas.style.left = img.offsetLeft + "px";
      canvas.style.top = img.offsetTop - fall + "px";
      stage.appendChild(canvas);
      var ctx = canvas.getContext("2d");
      ctx.scale(dpr, dpr);

      var s = print.size, half = s / 2, dots = print.dots, t0 = performance.now();
      function frame(now) {
        if (!canvas) return;
        var t = now - t0;
        ctx.clearRect(0, 0, w, h + fall);
        for (var k = 0; k < dots.length; k++) {
          var d = dots[k];
          var p = (t - d.delay) / FALL_MS;
          if (p <= 0) continue;
          if (p > 1) p = 1;
          var e = easeOut(p);
          ctx.globalAlpha = Math.min(1, p * 2.5);
          ctx.fillStyle = d.color;
          ctx.fillRect(d.sx + (d.tx - d.sx) * e - half, d.sy + (d.ty - d.sy) * e - half, s, s);
        }
        if (t < SETTLE_MS) requestAnimationFrame(frame);
        else finish("done");
      }
      requestAnimationFrame(frame);
    }

    var ready = img.decode ? img.decode() : Promise.resolve();
    ready.then(function () {
      try { run(); } catch (e) { finish("skipped"); }
    }, function () { finish("skipped"); });
  });
})();

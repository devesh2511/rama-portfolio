/* Mycela: spore print entrance. Dots in the bag's own colours fall and settle into its shape,
   top first like spores dropping from under a cap, then the photo melts in over them. */
(function () {
  "use strict";
  var TARGET_CELLS = 14000; // grid cells over the whole image box; the transparent ones draw nothing
  var SETTLE_MS = 1100; // the last dot has landed by now
  var FALL_MS = 600;    // one dot's fall
  var MELT_MS = 420;    // a little longer than the CSS opacity transition, then the canvas goes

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

    /* Each dot is a tiny tile of the photo itself, copied from the spot it lands on. Drawing an image into a
       canvas works everywhere; reading pixels back is blocked when the page is opened from disk (file://). */
    function makeDots(w, h, fall) {
      var gap = Math.max(3, Math.sqrt((w * h) / TARGET_CELLS));
      var cols = Math.round(w / gap), rows = Math.round(h / gap);
      var rnd = RS.rand(7);
      var dots = [];
      for (var y = 0; y < rows; y++) {
        for (var x = 0; x < cols; x++) {
          // land a little off the grid so the settled print looks stippled, not pixelated
          var tx = (x + 0.5 + (rnd() - 0.5) * 0.7) * gap, ty = (y + 0.5 + (rnd() - 0.5) * 0.7) * gap + fall;
          dots.push({
            srcX: x * gap,
            srcY: y * gap,
            tx: tx,
            ty: ty,
            sx: tx + (rnd() - 0.5) * gap * 8,
            sy: ty - fall * (0.35 + rnd() * 0.65),
            delay: ((ty - fall) / h) * (SETTLE_MS - FALL_MS - 120) + rnd() * 120,
          });
        }
      }
      return { dots: dots, gap: gap, size: Math.max(1.2, gap * 0.85) };
    }

    function run() {
      var w = img.offsetWidth, h = img.offsetHeight;
      if (!w || !h) { finish("skipped"); return; }
      var fall = Math.round(h * 0.35);
      var print = makeDots(w, h, fall);
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      // the photo at its on-screen size, for copying tiles from
      var sheet = document.createElement("canvas");
      sheet.width = Math.round(w * dpr);
      sheet.height = Math.round(h * dpr);
      sheet.getContext("2d").drawImage(img, 0, 0, sheet.width, sheet.height);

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

      var s = print.size, half = s / 2, dots = print.dots, src = print.gap * dpr, t0 = performance.now();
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
          ctx.drawImage(sheet, d.srcX * dpr, d.srcY * dpr, src, src,
            d.sx + (d.tx - d.sx) * e - half, d.sy + (d.ty - d.sy) * e - half, s, s);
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

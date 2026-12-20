/* Mycela: gill strands entrance. The bag is cut into thin vertical strands of its own photo, like the gills
   under a mushroom cap. Each drops in slack and sagging, then pulls taut into place, centre first and out to
   both edges, then the photo melts in over them. */
(function () {
  "use strict";
  var SETTLE_MS = 1500; // the last strand is taut by now
  var DROP_MS = 700;    // one strand's drop
  var MELT_MS = 420;    // a little longer than the CSS opacity transition, then the canvas goes
  var JITTER_MS = 120;  // so the strands don't open like a machine
  var SEGMENTS = 40;    // pieces per strand, so it can bend smoothly
  var SAG = 0.045;      // widest sideways sag, as a share of the bag's width
  var DROP = 0.2;       // how far above its place a strand starts, as a share of the bag's height
  var THIN = 0.45;      // a slack strand is this much narrower, so gaps show between threads until they pull taut
  var MAX_STRANDS = 180, MIN_STRANDS = 40, MIN_WIDTH = 2;

  function easeOut(t) { return 1 - Math.pow(1 - t, 3); }

  /* About one strand per 3.2px of bag, never more than 180 and never thinner than 2px. Neighbours sag to
     opposite sides by slightly different amounts, so the loose edge looks ruffled like gill edges. */
  function makeStrands(w) {
    var count = Math.round(Math.min(MAX_STRANDS, Math.max(MIN_STRANDS, w / 3.2)));
    count = Math.max(1, Math.min(count, Math.floor(w / MIN_WIDTH)));
    var sw = w / count, rnd = RS.rand(11), strands = [];
    for (var i = 0; i < count; i++) {
      var x = i * sw;
      strands.push({
        x: x,
        w: sw,
        amp: SAG * w * (0.6 + 0.4 * rnd()) * (i % 2 ? 1 : -1),
        delay: (Math.abs(x + sw / 2 - w / 2) / (w / 2)) * (SETTLE_MS - DROP_MS - JITTER_MS) + rnd() * JITTER_MS,
      });
    }
    return { strands: strands, count: count };
  }

  document.addEventListener("DOMContentLoaded", function () {
    var stage = document.querySelector(".bag-stage");
    var img = stage && stage.querySelector(".bag-cutout");
    if (!img) return;
    if (RS.reduced) { stage.dataset.gills = "skipped"; return; }
    stage.classList.add("js-gills");
    var canvas = null;

    function finish(state) {
      stage.dataset.gills = state;
      stage.classList.add("is-printed");
      if (canvas) {
        var done = canvas;
        canvas = null;
        setTimeout(function () { done.remove(); }, MELT_MS);
      }
    }

    /* Strands are cut from a copy of the photo at its on-screen size. Drawing an image into a canvas works
       everywhere; reading pixels back is blocked when the page is opened from disk (file://), so it never does. */
    function run() {
      var w = img.offsetWidth, h = img.offsetHeight;
      if (!w || !h) { finish("skipped"); return; }
      var gills = makeStrands(w), strands = gills.strands;
      var pad = Math.ceil(SAG * w), fall = Math.round(h * DROP);
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var sheet = document.createElement("canvas");
      sheet.width = Math.round(w * dpr);
      sheet.height = Math.round(h * dpr);
      sheet.getContext("2d").drawImage(img, 0, 0, sheet.width, sheet.height);

      canvas = document.createElement("canvas");
      canvas.className = "gill-strands";
      canvas.setAttribute("aria-hidden", "true");
      canvas.dataset.strands = gills.count;
      var cw = w + 2 * pad, ch = h + fall;
      canvas.width = Math.round(cw * dpr);
      canvas.height = Math.round(ch * dpr);
      canvas.style.width = cw + "px";
      canvas.style.height = ch + "px";
      canvas.style.left = img.offsetLeft - pad + "px";
      canvas.style.top = img.offsetTop - fall + "px";
      stage.appendChild(canvas);
      var ctx = canvas.getContext("2d");
      ctx.scale(dpr, dpr);

      // each strand's column in sheet pixels, snapped to device pixels and one wider so settled strands leave no seams
      for (var i = 0; i < strands.length; i++) {
        var s = strands[i];
        s.sx = Math.min(sheet.width - 1, Math.round(s.x * dpr));
        s.sw = Math.min(sheet.width - s.sx, Math.max(1, Math.round((s.x + s.w) * dpr) - s.sx) + 1);
        s.dx = s.sx / dpr;
        s.dw = s.sw / dpr;
      }
      // each strand's pieces start and end on whole rows of the sheet, so they tile exactly: an overlap would show
      // as a darker line while the strand is still fading in
      var rows = [];
      for (var r = 0; r <= SEGMENTS; r++) rows.push(Math.round(r * sheet.height / SEGMENTS));
      var t0 = performance.now();

      function frame(now) {
        if (!canvas) return;
        try { draw(now - t0); } catch (e) { finish("skipped"); return; } // never leave the photo hidden
        if (now - t0 < SETTLE_MS) requestAnimationFrame(frame);
        else finish("done");
      }

      function draw(t) {
        ctx.clearRect(0, 0, cw, ch);
        for (var i = 0; i < strands.length; i++) {
          var s = strands[i];
          var p = (t - s.delay) / DROP_MS;
          if (p <= 0) continue;
          if (p > 1) p = 1;
          var e = easeOut(p), slack = 1 - e;
          ctx.globalAlpha = Math.min(1, p * 2.2);
          var top = Math.round((fall - fall * slack) * dpr) / dpr;
          var dw = s.dw * (1 - THIN * slack), inset = (s.dw - dw) / 2;
          for (var k = 0; k < SEGMENTS; k++) {
            var r0 = rows[k], rh = rows[k + 1] - r0;
            var bend = s.amp * Math.sin(Math.PI * (r0 + rh / 2) / sheet.height) * slack;
            ctx.drawImage(sheet, s.sx, r0, s.sw, rh, pad + s.dx + inset + bend, top + r0 / dpr, dw, rh / dpr);
          }
        }
      }
      requestAnimationFrame(frame);
    }

    var ready = img.decode ? img.decode() : Promise.resolve();
    ready.then(function () {
      try { run(); } catch (e) { finish("skipped"); }
    }, function () { finish("skipped"); });
  });
})();

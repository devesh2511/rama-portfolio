/* Mycela: the hero bag arrives in pieces. Its leather panels (traced in mycela-panels.js) lie apart on the page,
   each a copy of the photo clipped to its outline, and are brought together in the order the bag is sewn as the
   hero is scrolled through; each seam is stitched in kraft cream thread once both its panels are in place.
   Everything is a function of scroll progress P (0 apart .. 1 whole), so scrolling back takes it apart again. */
(function () {
  "use strict";
  var SVGNS = "http://www.w3.org/2000/svg";
  var CX = 341, CY = 456;     // middle of the 682 x 912 photo: panels spread out from here, the group scales about it
  var MOVE_END = 0.55;        // all panels are in place by here, and stitched soon after; the rest of the hold shows the finished bag
  var OVERLAP = 0.4;          // how much one panel's move overlaps the next one's
  var SPREAD = 0.07 * 912;    // how far a panel lies from its place, in photo px
  var SMALL_BAG = 500;        // bags narrower than this (css px) spread less, so the pieces stay on screen
  var SCALE_APART = 0.85;     // the spread pieces lie a little smaller, so they fit the screen; full size once sewn
  var SEW = 0.05;             // the share of the scroll one seam takes to stitch

  function clamp(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function settle(v) { return v < 0.002 ? 0 : v > 0.998 ? 1 : v; } // sub-pixel scroll leftovers at either end
  function easeOut(t) { return 1 - Math.pow(1 - t, 3); }
  function el(name, attrs) {
    var n = document.createElementNS(SVGNS, name);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  }

  /* a panel's outline as points, walking its seams (a leading "-" walks one backwards) and its free edges */
  function outlinePoints(data, panel) {
    var pts = [];
    panel.outline.forEach(function (item) {
      var seg = typeof item === "string"
        ? (item.charAt(0) === "-" ? data.seams[item.slice(1)].slice().reverse() : data.seams[item])
        : item;
      pts = pts.concat(seg);
    });
    return pts;
  }
  function centroid(pts) {
    var a = 0, x = 0, y = 0;
    for (var i = 0; i < pts.length; i++) {
      var p = pts[i], q = pts[(i + 1) % pts.length], c = p[0] * q[1] - q[0] * p[1];
      a += c; x += (p[0] + q[0]) * c; y += (p[1] + q[1]) * c;
    }
    return [x / (3 * a), y / (3 * a)];
  }

  document.addEventListener("DOMContentLoaded", function () {
    var data = window.RS && RS.mycelaPanels;
    var stage = document.querySelector(".bag-stage");
    var img = stage && stage.querySelector(".bag-cutout");
    var track = document.querySelector(".hero-track");
    var hero = track && track.querySelector(".project-hero");
    if (!data || !img || !track || !hero) return;
    var shortScreen = window.matchMedia("(max-height: 500px)");
    var svg = null;

    function skip() {
      stage.classList.remove("js-panels", "is-whole", "is-done");
      track.classList.remove("js-pin");
      if (svg) { svg.remove(); svg = null; }
      stage.dataset.panels = "skipped";
    }

    try {
      svg = el("svg", { "class": "bag-panels", viewBox: "0 0 682 912", "aria-hidden": "true", focusable: "false" });
      var defs = el("defs", {}), pieces = el("g", { "class": "pieces" }), seamLayer = el("g", { "class": "seams" });
      svg.appendChild(defs);
      svg.appendChild(pieces);
      var rnd = RS.rand(5), panels = {}, list = [];
      var steps = Math.max.apply(null, data.panels.map(function (p) { return p.order; })) + 1;
      var span = MOVE_END / (1 + (steps - 1) * (1 - OVERLAP)), step = span * (1 - OVERLAP);

      if (!RS.reduced) {
        data.panels.forEach(function (p, i) {
          var pts = outlinePoints(data, p), c = centroid(pts);
          var clip = el("clipPath", { id: "mycela-panel-" + p.id, clipPathUnits: "userSpaceOnUse" });
          clip.appendChild(el("path", { d: "M" + pts.map(function (q) { return q[0] + " " + q[1]; }).join("L") + "Z" }));
          defs.appendChild(clip);
          var g = el("g", { "class": "panel", "data-panel": p.id });
          g.setAttribute("clip-path", "url(#mycela-panel-" + p.id + ")");
          g.appendChild(el("image", { href: img.currentSrc || img.src, x: 0, y: 0, width: 682, height: 912, preserveAspectRatio: "none" }));
          pieces.appendChild(g);
          // spread out from the middle of the bag; big panels turn less, so their far ends stay on screen
          var dx = c[0] - CX, dy = c[1] - CY, len = Math.sqrt(dx * dx + dy * dy) || 1, reach = 0;
          pts.forEach(function (q) { reach = Math.max(reach, Math.hypot(q[0] - c[0], q[1] - c[1])); });
          var turn = (3 + 3 * rnd()) * (i % 2 ? 1 : -1) * Math.min(1, 180 / reach);
          var start = p.order * step;
          panels[p.id] = { g: g, c: c, dir: [dx / len, dy / len], turn: turn, start: start, end: start + span };
          list.push(panels[p.id]);
        });
      }
      pieces.appendChild(seamLayer);
      stage.appendChild(svg); // the stitches need to be in the page to be measured

      // one stitch per seam, sewn once both its panels have landed
      var seams = Object.keys(data.seams).map(function (id) {
        var path = RS.stitch(seamLayer, data.seams[id], { color: "var(--paper)", width: 2, seed: id.length * 7 + 3, manual: true });
        path.setAttribute("class", "seam-stitch");
        path.setAttribute("data-seam", id);
        path.style.vectorEffect = "non-scaling-stroke"; // 2px wide, 7/6px dashes, whatever the bag's size
        var ends = data.panels.filter(function (p) {
          return p.outline.indexOf(id) >= 0 || p.outline.indexOf("-" + id) >= 0;
        }).map(function (p) { return panels[p.id] ? panels[p.id].end : 0; });
        return { path: path, from: Math.max.apply(null, ends) };
      });

      if (RS.reduced) {
        seams.forEach(function (s) { s.path.reveal(1); });
        stage.dataset.panels = "skipped";
        return;
      }
      stage.classList.add("js-panels");
    } catch (e) {
      skip();
      return;
    }

    var spread = SPREAD, heroTop = "";
    /* where the hero sticks: under the header, or higher when the hero is taller than the screen (phones), so it
       holds once the whole bag is in view. Measured on every update: web fonts and the header settle after load. */
    function layout() {
      spread = SPREAD * (img.offsetWidth < SMALL_BAG ? 0.6 : 1);
      var pin = !shortScreen.matches;
      track.classList.toggle("js-pin", pin);
      var top = pin ? Math.min(RS.headH, window.innerHeight - hero.offsetHeight) + "px" : "";
      if (top !== heroTop) { heroTop = top; track.style.setProperty("--hero-top", top); }
    }

    function progress() {
      if (track.classList.contains("js-pin")) {
        var top = parseFloat(track.style.getPropertyValue("--hero-top")) || 0;
        return settle(clamp((top - track.getBoundingClientRect().top) / ((track.offsetHeight - hero.offsetHeight) || 1)));
      }
      var end = hero.getBoundingClientRect().bottom + window.scrollY - RS.headH;
      return settle(clamp(window.scrollY / (end > 1 ? end : 1)));
    }

    function apply(P) {
      RS.mycelaProgress = P;
      var s = SCALE_APART + (1 - SCALE_APART) * easeOut(clamp(P / MOVE_END));
      pieces.setAttribute("transform", "translate(" + CX + " " + CY + ") scale(" + s.toFixed(4) + ") translate(" + -CX + " " + -CY + ")");
      list.forEach(function (p) {
        var away = 1 - easeOut(clamp((P - p.start) / (p.end - p.start)));
        if (away < 1e-4) { p.g.removeAttribute("transform"); return; }
        p.g.setAttribute("transform", "translate(" + (p.dir[0] * spread * away).toFixed(2) + " " + (p.dir[1] * spread * away).toFixed(2) +
          ") rotate(" + (p.turn * away).toFixed(3) + " " + p.c[0].toFixed(1) + " " + p.c[1].toFixed(1) + ")");
      });
      seams.forEach(function (sm) { sm.path.reveal(P >= 1 ? 1 : clamp((P - sm.from) / SEW)); });
      // once every panel is in place the photo shows under them, so the joins between clipped panels never show as lines
      stage.classList.toggle("is-whole", P >= MOVE_END);
      stage.classList.toggle("is-done", P >= 1);
      stage.dataset.panels = P <= 0 ? "apart" : P >= 1 ? "done" : "stitching";
    }

    var ticking = false;
    function update() { ticking = false; layout(); apply(progress()); }
    function request() { if (!ticking) { ticking = true; requestAnimationFrame(update); } }
    try {
      layout();
      apply(progress());
    } catch (e) {
      skip();
      return;
    }
    window.addEventListener("scroll", request, { passive: true });
    window.addEventListener("resize", request);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(request);
  });
})();

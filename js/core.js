/* RS: shared helpers. Plain script (no modules) so the site works from file://. */
(function () {
  "use strict";

  var mq = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
  var RS = (window.RS = window.RS || {});
  RS.reduced = !!(mq && mq.matches);
  if (mq && mq.addEventListener) {
    mq.addEventListener("change", function (e) { RS.reduced = e.matches; });
  }

  RS.debounce = function (fn, ms) {
    var t;
    return function () {
      var args = arguments, self = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(self, args); }, ms);
    };
  };

  function markIn(el) {
    if (el.classList.contains("is-in")) return;
    el.classList.add("is-in");
    el.dispatchEvent(new CustomEvent("rs:reveal", { bubbles: true }));
  }

  /* Adds .is-in to [data-reveal] elements once they enter the viewport. */
  RS.reveal = function (root) {
    var els = Array.prototype.slice.call((root || document).querySelectorAll("[data-reveal]"));
    if (RS.reduced || !("IntersectionObserver" in window)) {
      els.forEach(markIn);
      return;
    }
    // In view = 20% of the element visible, or (for elements much taller than the screen,
    // which can never be 20% visible) a third of the viewport filled by it.
    var steps = [];
    for (var s = 0; s <= 20; s++) steps.push(s / 100);
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        var vh = en.rootBounds ? en.rootBounds.height : window.innerHeight;
        if (en.intersectionRatio >= 0.2 || en.intersectionRect.height >= vh / 3) {
          markIn(en.target); io.unobserve(en.target);
        }
      });
    }, { threshold: steps });
    els.forEach(function (el) { io.observe(el); });
  };

  /* Seeded PRNG so stitches wobble the same way on every redraw. */
  RS.rand = function (seed) {
    var s = (seed >>> 0) || 1;
    return function () {
      s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
      return ((s >>> 0) % 10000) / 10000;
    };
  };

  function catmullRom(pts) {
    if (pts.length < 2) return "";
    var d = "M" + pts[0][0].toFixed(1) + " " + pts[0][1].toFixed(1);
    for (var i = 0; i < pts.length - 1; i++) {
      var p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
      var c1x = p1[0] + (p2[0] - p0[0]) / 6, c1y = p1[1] + (p2[1] - p0[1]) / 6;
      var c2x = p2[0] - (p3[0] - p1[0]) / 6, c2y = p2[1] - (p3[1] - p1[1]) / 6;
      d += " C" + [c1x, c1y, c2x, c2y, p2[0], p2[1]].map(function (n) { return n.toFixed(1); }).join(" ");
    }
    return d;
  }

  var SVGNS = "http://www.w3.org/2000/svg";
  var maskId = 0;

  /* Draw a hand-wobbly dashed saddle stitch through points. Returns the path.
     opts.animate: sew it in over 500ms. opts.manual: start unsewn; path.reveal(t) shows the first t (0..1) of it.
     opts.dash: the dash pattern (default "7 6"). */
  RS.stitch = function (svg, points, opts) {
    opts = opts || {};
    var color = opts.color || "currentColor";
    var width = opts.width || 2;
    var seed = opts.seed || 7;
    var rnd = RS.rand(seed);
    var path;

    if (window.rough && window.rough.svg) {
      var g = window.rough.svg(svg).curve(points, {
        stroke: color, strokeWidth: width, roughness: 0.9, bowing: 1.2,
        seed: seed, disableMultiStroke: true
      });
      path = g.querySelector("path");
      svg.appendChild(g);
    } else {
      var jittered = points.map(function (p, i) {
        if (i === 0 || i === points.length - 1) return p;
        return [p[0] + (rnd() - 0.5) * 3, p[1] + (rnd() - 0.5) * 3];
      });
      path = document.createElementNS(SVGNS, "path");
      path.setAttribute("d", catmullRom(jittered));
      path.setAttribute("stroke", color);
      path.setAttribute("stroke-width", String(width));
      svg.appendChild(path);
    }
    path.setAttribute("fill", "none");
    path.style.stroke = color; /* style, not attribute, so var(--token) works */
    path.setAttribute("stroke-dasharray", opts.dash || "7 6");
    path.setAttribute("stroke-linecap", "round");

    if ((opts.manual || (opts.animate && !RS.reduced)) && path.getTotalLength) {
      var len = path.getTotalLength();
      var id = "rs-stitch-mask-" + (++maskId);
      var mask = document.createElementNS(SVGNS, "mask");
      mask.setAttribute("id", id);
      mask.setAttribute("maskUnits", "userSpaceOnUse");
      var reveal = document.createElementNS(SVGNS, "path");
      reveal.setAttribute("d", path.getAttribute("d"));
      reveal.setAttribute("stroke", "#fff");
      reveal.setAttribute("stroke-width", String(width + 6));
      reveal.setAttribute("fill", "none");
      reveal.setAttribute("stroke-dasharray", len + " " + len);
      reveal.setAttribute("stroke-dashoffset", String(len));
      mask.appendChild(reveal);
      svg.appendChild(mask);
      (path.parentNode === svg ? path : path.parentNode).setAttribute("mask", "url(#" + id + ")");
      if (opts.manual) {
        path.reveal = function (t) { reveal.style.strokeDashoffset = String(len * (1 - Math.min(1, Math.max(0, t)))); };
      } else {
        reveal.animate(
          [{ strokeDashoffset: len }, { strokeDashoffset: 0 }],
          { duration: 500, delay: opts.delay || 0, easing: "cubic-bezier(.2,.8,.2,1)", fill: "forwards" }
        );
      }
    }
    return path;
  };

  /*
   * Scroll progress of el through the viewport, 0..1, rAF-throttled.
   * mode "through" (default): 0 when el's top meets the viewport bottom, 1 when its bottom meets the top.
   * mode "pin": 0 when el's top meets the bottom of the sticky header, 1 when its bottom meets the
   *             viewport bottom (for tall stages with a sticky inner pinned under the header).
   */
  /* Height of the sticky top strip, mirrored into --head-h so pinned stages sit below it. */
  RS.headH = 0;
  function syncHead() {
    var head = document.querySelector(".site-head, .project-top");
    RS.headH = head ? head.offsetHeight : 0;
    document.documentElement.style.setProperty("--head-h", RS.headH + "px");
    return head;
  }
  document.addEventListener("DOMContentLoaded", function () {
    var head = syncHead();
    if (head && "ResizeObserver" in window) new ResizeObserver(syncHead).observe(head);
    else window.addEventListener("resize", syncHead);
  });

  RS.scrollProgress = function (el, cb, opts) {
    var mode = (opts && opts.mode) || "through";
    if (RS.reduced) { cb(1); return function () {}; }
    var ticking = false;
    function measure() {
      ticking = false;
      var r = el.getBoundingClientRect();
      var vh = window.innerHeight;
      var room = vh - RS.headH; // visible height below the sticky header
      // a "pin" stage that is no taller than that room (short landscape screens) does not pin,
      // so it falls back to progress through the viewport
      var p = mode === "pin" && r.height - room > 40
        ? (RS.headH - r.top) / (r.height - room)
        : (vh - r.top) / (vh + r.height);
      cb(Math.min(1, Math.max(0, p)));
    }
    function onScroll() {
      if (!ticking) { ticking = true; requestAnimationFrame(measure); }
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    measure();
    return function () {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  };

  /* Show one frame of a sequence according to progress p. */
  RS.flipbook = function (frames, p) {
    var n = frames.length;
    if (!n) return;
    var idx = Math.min(n - 1, Math.floor(p * n));
    for (var i = 0; i < n; i++) frames[i].classList.toggle("is-active", i === idx);
  };

  document.addEventListener("DOMContentLoaded", function () { RS.reveal(); });
})();

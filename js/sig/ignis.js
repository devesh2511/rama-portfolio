/* Ignis: build the lava (a stream, two droplets, and the blobs that pool into the ingot), then play the forge
   sequence once when the hero comes into view. CSS does all the motion off the phase classes; this only
   adds them on a timeline, marks the end, and replays it. */
(function () {
  "use strict";
  var SVGNS = "http://www.w3.org/2000/svg";
  // phase classes and when they start (ms); they stay on until the end. See css/sig/ignis.css.
  var PHASES = [["is-pour", 0], ["is-cool", 900], ["is-draw", 2100], ["is-set", 3150], ["is-polish", 3550]];
  var END = 4200; // the polish has swept past
  var ALL = PHASES.map(function (p) { return p[0]; });

  // the ingot, in the photo's pixels: a rough bar lying over the middle of the nose pin
  var BLOBS = [
    [215, 668, 38, 260], [265, 655, 50, 180], [325, 646, 56, 120], [390, 650, 52, 220],
    [448, 662, 42, 330], [300, 690, 40, 400], [372, 692, 40, 470], [240, 690, 30, 540]
  ];
  var DROPS = [[312, 300, 12, 120, 330], [356, 290, 9, 260, 340]]; // cx, cy, r, delay, fall
  var POUR_X = 334, POUR_W = 30;

  function el(name, attrs) {
    var n = document.createElementNS(SVGNS, name);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  }

  function fill(group) {
    var pour = el("g", { "clip-path": "url(#forge-pour-clip)" });
    pour.appendChild(el("rect", { class: "stream", x: POUR_X - POUR_W / 2, y: 190, width: POUR_W, height: 460, rx: POUR_W / 2 }));
    group.appendChild(pour);
    DROPS.forEach(function (d) {
      var c = el("circle", { class: "drop", cx: d[0], cy: d[1], r: d[2] });
      c.style.setProperty("--delay", d[3] + "ms");
      c.style.setProperty("--fall", d[4] + "px");
      group.appendChild(c);
    });
    BLOBS.forEach(function (b) {
      var c = el("circle", { class: "blob", cx: b[0], cy: b[1], r: b[2] });
      c.style.setProperty("--delay", b[3] + "ms");
      group.appendChild(c);
    });
  }

  document.addEventListener("DOMContentLoaded", function () {
    var stage = document.querySelector(".forge-stage");
    if (!stage) return;
    var replay = document.querySelector(".forge-replay");
    var timers = [];
    var played = false;

    fill(stage.querySelector(".forge-rim"));
    fill(stage.querySelector(".forge-melt"));
    stage.classList.add("js-forge");
    stage.dataset.forge = "ready"; // tells the inline fallback in the page not to skip to the photo

    function stop() {
      timers.forEach(clearTimeout);
      timers = [];
    }

    function finish() {
      stop();
      ALL.forEach(function (c) { stage.classList.remove(c); });
      stage.classList.add("is-done", "has-played");
    }

    function play() {
      if (RS.reduced) { stage.classList.add("is-done"); return; }
      played = true;
      stop();
      stage.classList.add("no-anim");
      stage.classList.remove("is-done");
      ALL.forEach(function (c) { stage.classList.remove(c); });
      void stage.getBoundingClientRect(); // restart every animation from its first frame
      stage.classList.remove("no-anim");
      PHASES.forEach(function (p) {
        timers.push(setTimeout(function () { stage.classList.add(p[0]); }, p[1]));
      });
      timers.push(setTimeout(finish, END));
    }

    // a tab left in the background mid-pour comes back on the finished piece, not a half-cooled ingot
    document.addEventListener("visibilitychange", function () {
      if (document.hidden && timers.length) finish();
    });

    if (replay) replay.addEventListener("click", play);

    // start once most of the stage is on screen, so the pour isn't spent below the fold on short screens
    if (RS.reduced || !("IntersectionObserver" in window)) { play(); return; }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.intersectionRatio >= 0.6 && !played) { io.disconnect(); play(); }
      });
    }, { threshold: [0, 0.6, 1] });
    io.observe(stage);
  });
})();

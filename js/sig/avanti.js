/* Avanti: step the hero through cut -> lift -> fold -> tuck -> turn -> done (the folded box stays).
   CSS does all the motion; this only adds the step classes on a timeline and replays it. */
(function () {
  "use strict";

  var STEPS = [
    ["is-cut", 250],
    ["is-lift", 1000],
    ["is-fold", 1500],
    ["is-tuck", 2300],
    ["is-turn", 2450],
    ["is-done", 3250]
  ];

  document.addEventListener("DOMContentLoaded", function () {
    var stage = document.querySelector(".fold-stage");
    if (!stage) return;
    var replay = document.querySelector(".fold-replay");
    var timers = [];
    var played = false;

    function clear() {
      timers.forEach(clearTimeout);
      timers = [];
      stage.classList.add("no-anim");
      STEPS.forEach(function (s) { stage.classList.remove(s[0]); });
      void stage.offsetWidth; // commit the flat state before transitions come back
      stage.classList.remove("no-anim");
    }

    function play() {
      if (RS.reduced) return;
      played = true;
      clear();
      STEPS.forEach(function (s) {
        timers.push(setTimeout(function () {
          stage.classList.add(s[0]);
          // once it has played, the replay button stays put (and keeps keyboard focus) through replays
          if (s[0] === "is-done") stage.classList.add("has-played");
        }, s[1]));
      });
    }

    // a tab left in the background mid-fold should come back finished, not half folded
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden || !timers.length) return;
      timers.forEach(clearTimeout);
      timers = [];
      STEPS.forEach(function (s) { stage.classList.add(s[0]); });
      stage.classList.add("has-played");
    });

    if (replay) replay.addEventListener("click", play);

    if (stage.classList.contains("is-in")) play();
    else stage.addEventListener("rs:reveal", function () { if (!played) play(); });
  });
})();

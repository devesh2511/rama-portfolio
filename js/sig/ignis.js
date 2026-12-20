/* Ignis: pour seven drips of lava from a molten bar along the top of the hero. CSS animates the fall and the cooling. */
(function () {
  "use strict";
  var SVGNS = "http://www.w3.org/2000/svg";

  function el(name, attrs) {
    var n = document.createElementNS(SVGNS, name);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  }

  function pour(group, drips) {
    group.appendChild(el("rect", { x: -6, y: -6, width: 112, height: 18 }));
    drips.forEach(function (d) {
      var stream = el("rect", {
        class: "stream", x: (d.cx - d.r * 0.55).toFixed(2), y: 0,
        width: (d.r * 1.1).toFixed(2), height: (12 + d.drop).toFixed(2)
      });
      var drop = el("circle", { cx: d.cx.toFixed(2), cy: 12, r: d.r.toFixed(2) });
      [stream, drop].forEach(function (n) {
        n.style.setProperty("--delay", d.delay + "ms");
        n.style.setProperty("--d", d.drop.toFixed(2));
      });
      group.appendChild(stream);
      group.appendChild(drop);
    });
  }

  document.addEventListener("DOMContentLoaded", function () {
    var stage = document.querySelector(".lava-stage");
    if (!stage) return;
    var rnd = RS.rand(97);
    var drips = [];
    for (var i = 0; i < 7; i++) {
      drips.push({
        cx: 6 + i * 14.6 + (rnd() - 0.5) * 6,
        r: 4.5 + rnd() * 3.5,
        drop: 30 + rnd() * 55,           // 30-85% of the hero height
        delay: Math.round(rnd() * 150)   // 0-150ms
      });
    }
    pour(stage.querySelector(".lava-hot"), drips);
    pour(stage.querySelector(".lava-flow"), drips);
    if (!stage.classList.contains("is-in")) stage.classList.add("js-lava");
  });
})();

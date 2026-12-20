/* Avanti: arm the closed box (CSS opens it on reveal) and make the fanned cards jump to their route. */
(function () {
  "use strict";

  document.addEventListener("DOMContentLoaded", function () {
    var unbox = document.querySelector(".unbox");
    if (!unbox) return;
    if (!unbox.classList.contains("is-in")) unbox.classList.add("js-unbox");

    unbox.querySelectorAll(".fan-card").forEach(function (card) {
      card.addEventListener("click", function () {
        var target = document.getElementById(card.getAttribute("data-target"));
        if (!target) return;
        target.scrollIntoView({ behavior: RS.reduced ? "auto" : "smooth", block: "start" });
        target.setAttribute("tabindex", "-1");
        target.focus({ preventScroll: true });
      });
    });
  });
})();

/* One shared native <dialog> for viewing images large. Esc and backdrop click close it. */
(function () {
  "use strict";

  var dialog, img, caption, trigger;

  function build() {
    dialog = document.createElement("dialog");
    dialog.className = "lightbox";
    dialog.setAttribute("aria-label", "Image viewer");
    var close = document.createElement("button");
    close.className = "lightbox-close";
    close.type = "button";
    close.textContent = "close";
    close.addEventListener("click", function () { dialog.close(); });
    img = document.createElement("img");
    img.alt = "";
    caption = document.createElement("p");
    dialog.appendChild(close);
    dialog.appendChild(img);
    dialog.appendChild(caption);
    // a click on the dialog box itself (not its children) is a click on the backdrop
    dialog.addEventListener("click", function (e) { if (e.target === dialog) dialog.close(); });
    dialog.addEventListener("close", function () {
      img.removeAttribute("src");
      if (trigger) trigger.focus();
    });
    document.body.appendChild(dialog);
  }

  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a[data-lightbox]");
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
    if (!window.HTMLDialogElement) return; // fall back to opening the image
    e.preventDefault();
    if (!dialog) build();
    trigger = a;
    var thumb = a.querySelector("img");
    img.src = a.getAttribute("href");
    img.alt = thumb ? thumb.alt : "";
    caption.textContent = thumb ? thumb.alt : "";
    dialog.showModal();
  });
})();

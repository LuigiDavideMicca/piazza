// What the landing page asks of a browser, and no more: it ships no script of
// the app's. A button copies the command to install piazza, and each part of
// the page rises into view as it is reached. Without this file, or for
// whoever asked for less motion, every part is simply there.
(function () {
  var doc = document;

  doc.addEventListener("click", function (e) {
    var el = e.target instanceof Element ? e.target.closest("[data-copy]") : null;
    if (!el || !navigator.clipboard) return;
    var text = el.getAttribute("data-copy");
    navigator.clipboard.writeText(text).then(function () {
      var label = el.querySelector("[data-copy-label]");
      var was = label ? label.textContent : "";
      el.setAttribute("data-copied", "");
      if (label) label.textContent = el.getAttribute("data-copied-label") || was;
      setTimeout(function () {
        el.removeAttribute("data-copied");
        if (label) label.textContent = was;
      }, 1800);
    });
  });

  function reveal() {
    var items = doc.querySelectorAll("[data-reveal]");
    var still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still || !("IntersectionObserver" in window)) return;
    var seen = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          entry.target.setAttribute("data-seen", "");
          seen.unobserve(entry.target);
        });
      },
      { rootMargin: "0px 0px -8% 0px" },
    );
    // what is already on the screen is shown at once; the rest waits for its turn
    var fold = window.innerHeight;
    items.forEach(function (item) {
      if (item.getBoundingClientRect().top < fold) item.setAttribute("data-seen", "");
      else seen.observe(item);
    });
    doc.documentElement.setAttribute("data-reveal-ready", "");
  }

  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", reveal);
  else reveal();
})();

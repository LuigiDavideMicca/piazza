// the square keeps the hour of whoever is looking at it: the sky, the sun or
// the moon on its arc, and the hands of the campanile's clock. Loaded in the
// head, before the first paint, so a visitor at midnight never sees noon.
//
// And the paper, for whoever follows the hour - everybody, until they
// choose light, dark or their system's: dark at night, light by day. borgo
// knows only those three words, in its cookie borgo_theme; following the
// hour is having none of them, which borgo paints as its default, "system".
// Over that this writes data-paper, night or day, which style.scss reads
// before the system's choice, and the color-scheme the browser draws its
// own parts in. A page that is not "system" on <html> is a theme chosen,
// and is left to borgo.
(function () {
  var KEY = "piazza-phase";
  var PINNED = { alba: 0.07, giorno: 0.42, tramonto: 0.93, notte: 0.3 };
  var root = document.documentElement;
  var CHOSEN = /(?:^|;)\s*borgo_theme\s*=\s*"?(light|dark|system)"?\s*(?:;|$)/;

  function followsHour() {
    var theme = root.getAttribute("data-theme");
    if (theme !== null && theme !== "system") return false;
    try {
      return !CHOSEN.test(document.cookie);
    } catch (e) {
      return true;
    }
  }

  function paper(phase) {
    if (followsHour()) {
      var night = phase === "notte";
      if (root.dataset.paper !== (night ? "night" : "day")) root.dataset.paper = night ? "night" : "day";
      root.style.colorScheme = night ? "dark" : "light";
    } else if (root.dataset.paper) {
      // a theme chosen since: borgo painted it, color-scheme and all
      delete root.dataset.paper;
    }
  }

  function phaseAt(hour) {
    if (hour < 5) return "notte";
    if (hour < 8) return "alba";
    if (hour < 17) return "giorno";
    if (hour < 20) return "tramonto";
    return "notte";
  }

  function mode() {
    try {
      var saved = localStorage.getItem(KEY);
      return saved && PINNED[saved] !== undefined ? saved : "auto";
    } catch (e) {
      return "auto";
    }
  }

  function apply() {
    var now = new Date();
    var hour = now.getHours() + now.getMinutes() / 60;
    var chosen = mode();
    var phase = chosen === "auto" ? phaseAt(hour) : chosen;
    var daylight = hour >= 6 && hour < 20;
    // 0 at one horizon, 1 at the other: fourteen hours of sun, ten of moon
    var arc = daylight ? (hour - 6) / 14 : ((hour + 4) % 24) / 10;
    if (chosen !== "auto") arc = PINNED[chosen];
    root.dataset.phase = phase;
    root.dataset.phaseMode = chosen;
    root.style.setProperty("--orb-x", (5 + arc * 90).toFixed(2) + "%");
    root.style.setProperty("--orb-y", (82 - Math.sin(arc * Math.PI) * 66).toFixed(2) + "%");
    root.style.setProperty("--clock-h", (((hour % 12) / 12) * 360).toFixed(1) + "deg");
    root.style.setProperty("--clock-m", ((now.getMinutes() / 60) * 360).toFixed(1) + "deg");
    paper(phase);
  }

  apply();
  setInterval(apply, 30000);
  // borgo repaints <html> when a theme is chosen, here or in another tab
  // of this browser: the paper follows at once
  if (typeof MutationObserver === "function") {
    new MutationObserver(apply).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
  }

  window.piazzaPhase = {
    modes: ["auto", "alba", "giorno", "tramonto", "notte"],
    get: mode,
    set: function (next) {
      try {
        if (next === "auto") localStorage.removeItem(KEY);
        else localStorage.setItem(KEY, next);
      } catch (e) {}
      apply();
    },
    paint: apply,
  };
})();

// the square keeps the hour of whoever is looking at it: the sky, the sun or
// the moon on its arc, and the hands of the campanile's clock. Loaded in the
// head, before the first paint, so a visitor at midnight never sees noon.
(function () {
  var KEY = "piazza-phase";
  var PINNED = { alba: 0.07, giorno: 0.42, tramonto: 0.93, notte: 0.3 };
  var root = document.documentElement;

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
  }

  apply();
  setInterval(apply, 30000);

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
  };
})();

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
    titlebar(phase);
  }

  // The installed app on a desk that draws its own title bar
  // (window-controls-overlay, Chrome and Edge): <html data-titlebar> while
  // it does, which style.scss reads to keep the bar's room, and the theme
  // colour - the corner of the window's buttons - the top of the sky of the
  // hour, so that the buttons stand on the sky like the rest of the bar.
  // Only there: a phone's bars keep the colour index.html gives them
  var SKY_TOP = { alba: "#e3a39c", giorno: "#7fb9d6", tramonto: "#76507f", notte: "#0f1430" };
  var overlay = navigator.windowControlsOverlay;
  function titlebar(phase) {
    var drawn = !!(overlay && overlay.visible);
    if (drawn) root.dataset.titlebar = "";
    else delete root.dataset.titlebar;
    if (!drawn) return;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta && SKY_TOP[phase]) meta.setAttribute("content", SKY_TOP[phase]);
  }
  // the person hides the bar, or gives it back, with the chevron in it
  if (overlay && overlay.addEventListener) overlay.addEventListener("geometrychange", function () {
    titlebar(root.dataset.phase);
  });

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

// And one thing more, because this is the only script of piazza's that runs
// before the page is drawn: a browser on a desk that offers to install the
// app says so once, often before the page's own script has run. The offer
// is kept here for lib/desktop.ts, which shows its own button for it. On a
// phone the browser's own bar is left to say it.
if (window.addEventListener) {
  window.addEventListener("beforeinstallprompt", function (event) {
    if (/Android|Mobile/.test(navigator.userAgent)) return;
    event.preventDefault();
    window.__piazzaInstall = event;
  });
}

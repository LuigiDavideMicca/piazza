// The offline page: what the service worker shows in place of a page of
// piazza while the server cannot be reached. It reads what this browser
// kept of its person the last time there was a connection (lib/kept.ts) -
// the names of their rooms, and the words left for it in their language -
// and lets them write what will be sent when the connection is back
// (lib/outbox.ts sends it: this page only keeps it).
(function () {
  var NAME = "piazza";
  var VERSION = 1;
  var $ = function (id) {
    return document.getElementById(id);
  };
  var words = {};
  var say = function (text, vars) {
    var out = words[text] || text;
    Object.keys(vars || {}).forEach(function (name) {
      out = out.replace("{" + name + "}", vars[name]);
    });
    return out;
  };

  function open() {
    return new Promise(function (resolve, reject) {
      if (!("indexedDB" in window)) return reject(new Error("no database"));
      var request = indexedDB.open(NAME, VERSION);
      request.onupgradeneeded = function () {
        var db = request.result;
        if (!db.objectStoreNames.contains("kept")) db.createObjectStore("kept");
        if (!db.objectStoreNames.contains("outbox")) db.createObjectStore("outbox", { keyPath: "key" });
      };
      request.onsuccess = function () {
        resolve(request.result);
      };
      request.onerror = function () {
        reject(request.error);
      };
    });
  }
  function ask(db, store, mode, work) {
    return new Promise(function (resolve, reject) {
      var request = work(db.transaction(store, mode).objectStore(store));
      request.onsuccess = function () {
        resolve(request.result);
      };
      request.onerror = function () {
        reject(request.error);
      };
    });
  }
  function newKey() {
    var bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.prototype.map
      .call(bytes, function (b) {
        return ("0" + b.toString(16)).slice(-2);
      })
      .join("");
  }
  function el(tag, text, className) {
    var node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  var db = null;
  var me = 0;
  var current = null;

  function showWaiting() {
    if (!db || !current) return Promise.resolve();
    return ask(db, "outbox", "readonly", function (s) {
      return s.getAll();
    }).then(function (all) {
      var list = $("waiting");
      list.textContent = "";
      all
        .filter(function (w) {
          return w.userId === me && w.slug === current.slug && w.channelId === current.id && w.thread === 0;
        })
        .sort(function (a, b) {
          return a.at - b.at;
        })
        .forEach(function (w) {
          var row = el("li");
          row.appendChild(el("p", w.body, "waiting-body"));
          row.appendChild(el("p", say("Waiting to be sent"), "waiting-state"));
          var drop = el("button", say("Discard"), "plain");
          drop.type = "button";
          drop.addEventListener("click", function () {
            ask(db, "outbox", "readwrite", function (s) {
              return s.delete(w.key);
            }).then(showWaiting);
          });
          row.appendChild(drop);
          list.appendChild(row);
        });
    });
  }

  function openRoom(view, room) {
    current = { slug: view.slug, id: room.id };
    $("rooms").hidden = true;
    $("room").hidden = false;
    $("room-name").textContent = (room.kind === "dm" ? "" : "# ") + room.name + " · " + view.name;
    showWaiting();
    $("words").focus();
  }

  function showRooms(views) {
    var box = $("rooms");
    box.textContent = "";
    var slugs = Object.keys(views || {});
    if (slugs.length === 0) {
      box.appendChild(el("p", say("Nothing was kept on this device. Open piazza once with a connection, and your rooms will be here the next time there is none."), "nothing"));
      return;
    }
    // the page that was asked for, when it was a room: opened at once
    var asked = /^\/w\/([^/]+)\/c\/(\d+)/.exec(location.pathname);
    slugs
      .sort(function (a, b) {
        return views[b].at - views[a].at;
      })
      .forEach(function (slug) {
        var view = views[slug];
        var part = el("section", undefined, "workspace");
        part.appendChild(el("h2", view.name));
        var when = new Date(view.at).toLocaleString(document.documentElement.lang || undefined, { dateStyle: "medium", timeStyle: "short" });
        part.appendChild(el("p", say("As it was on {when}", { when: when }), "when"));
        [
          ["Rooms", function (r) { return r.kind !== "dm"; }],
          ["Conversations", function (r) { return r.kind === "dm"; }],
        ].forEach(function (group) {
          var rooms = view.rooms.filter(group[1]);
          if (rooms.length === 0) return;
          part.appendChild(el("h3", say(group[0])));
          var list = el("ul", undefined, "rooms");
          rooms.forEach(function (room) {
            var row = el("li");
            var button = el("button", undefined, "room");
            button.type = "button";
            button.appendChild(el("span", (room.kind === "dm" ? "" : "# ") + room.name, "room-name"));
            if (room.unread > 0) button.appendChild(el("span", String(room.unread > 99 ? "99+" : room.unread), room.mentions > 0 ? "count named" : "count"));
            button.addEventListener("click", function () {
              openRoom(view, room);
            });
            row.appendChild(button);
            list.appendChild(row);
            if (asked && asked[1] === slug && Number(asked[2]) === room.id) openRoom(view, room);
          });
          part.appendChild(list);
        });
        box.appendChild(part);
      });
  }

  function again() {
    $("state").textContent = "";
    // any answer at all from the server: the connection is back
    fetch("/api/instance", { cache: "no-store" })
      .then(function () {
        $("state").textContent = say("The connection is back.");
        location.reload();
      })
      .catch(function () {
        $("state").textContent = say("You are offline");
      });
  }

  $("again").addEventListener("click", again);
  window.addEventListener("online", again);
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible" && navigator.onLine !== false) again();
  });
  $("back").addEventListener("click", function () {
    current = null;
    $("room").hidden = true;
    $("rooms").hidden = false;
  });
  $("write").addEventListener("submit", function (event) {
    event.preventDefault();
    var body = $("words").value.trim();
    if (!body || !db || !current || !me) return;
    ask(db, "outbox", "readwrite", function (s) {
      return s.put({ key: newKey(), userId: me, slug: current.slug, channelId: current.id, thread: 0, alsoInRoom: false, body: body, at: Date.now() });
    }).then(function () {
      $("words").value = "";
      return showWaiting();
    });
  });

  try {
    me = Number(localStorage.getItem("piazza-me")) || 0;
  } catch (e) {
    me = 0;
  }
  open()
    .then(function (opened) {
      db = opened;
      return Promise.all([
        ask(db, "kept", "readonly", function (s) {
          return s.get("words");
        }),
        ask(db, "kept", "readonly", function (s) {
          return s.get("views");
        }),
      ]);
    })
    .then(function (found) {
      words = found[0] || {};
      if (words["@lang"]) document.documentElement.lang = words["@lang"];
      [
        ["title", "You are offline"],
        ["lead", "piazza cannot reach its server. These are your rooms as they were when you last had a connection. What you write here waits on this device, and is sent when the connection is back."],
        ["again", "Try again"],
        ["back", "Back to the rooms"],
        ["words-label", "Message"],
        ["keep", "Keep it to send"],
      ].forEach(function (pair) {
        $(pair[0]).textContent = say(pair[1]);
      });
      // nobody is signed in on this device: nothing of anybody is shown
      showRooms(me ? found[1] : {});
    })
    .catch(function () {
      showRooms({});
    });
})();

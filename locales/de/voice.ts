// German: talking aloud - a call in a room, its stage and what it says when something goes wrong
export const voice: Record<string, string> = {
  // the room's header and the line a call leaves in it
  "Show the call": "Anruf anzeigen",
  "Join the call": "Anruf beitreten",
  "Start a call": "Anruf starten",
  "Talk aloud: call {name}": "Sprechen: {name} anrufen",
  "Talk aloud: start a call in this room": "Sprechen: einen Anruf in diesem Raum starten",
  "A call is on here": "Hier läuft ein Anruf",
  "1 in the call": "1 im Anruf",
  "{n} in the call": "{n} im Anruf",
  "It is full: {n} people at most.": "Er ist voll: höchstens {n} Personen.",
  "Started a call. It is on now.": "Hat einen Anruf gestartet. Er läuft gerade.",
  "Started a call that nobody joined.": "Hat einen Anruf gestartet, dem niemand beigetreten ist.",
  "Started a call. It lasted {time}, with up to {n} people.": "Hat einen Anruf gestartet. Er dauerte {time}, mit bis zu {n} Personen.",

  // the stage
  "{name}'s screen": "Bildschirm von {name}",
  "muted": "stummgeschaltet",
  "connecting…": "wird verbunden…",
  "reconnecting…": "wird neu verbunden…",
  "could not connect": "Verbindung fehlgeschlagen",
  "What you are sending": "Was du sendest",
  "Your microphone is on": "Dein Mikrofon ist an",
  "You are muted": "Du bist stummgeschaltet",
  "Your camera is on": "Deine Kamera ist an",
  "You are sharing your screen": "Du teilst deinen Bildschirm",
  "Microphone and camera": "Mikrofon und Kamera",
  "Microphone": "Mikrofon",
  "the browser's choice": "Auswahl des Browsers",
  "Camera": "Kamera",
  "Sound and picture go from browser to browser, encrypted between them. The server does not receive them, and nothing is recorded.":
    "Ton und Bild gehen von Browser zu Browser, verschlüsselt zwischen ihnen. Der Server bekommt sie nicht, und nichts wird aufgezeichnet.",
  "A call holds up to {n} people: every browser sends to every other. A larger call needs a media server, which this piazza does not have.":
    "Ein Anruf fasst bis zu {n} Personen: Jeder Browser sendet an jeden anderen. Ein größerer Anruf braucht einen Medienserver, und den hat diese piazza nicht.",
  "Mute your microphone": "Mikrofon stummschalten",
  "Unmute your microphone": "Mikrofon wieder einschalten",
  "Turn your camera off": "Kamera ausschalten",
  "Turn your camera on": "Kamera einschalten",
  "Stop sharing your screen": "Bildschirmfreigabe beenden",
  "Share your screen": "Bildschirm teilen",
  "Leave the call": "Anruf verlassen",
  "Talking aloud": "Im Gespräch",
  "Make the call small": "Anruf verkleinern",
  "Joining the call…": "Beitritt zum Anruf…",
  "Waiting for an answer…": "Wartet auf Antwort…",
  "Nobody else is here yet. Whoever reads the room can join.": "Sonst ist noch niemand da. Wer den Raum liest, kann beitreten.",
  "Your browser and theirs could not reach each other. A call goes from browser to browser, and some networks do not let that through.":
    "Dein Browser und der der anderen konnten sich nicht erreichen. Ein Anruf geht von Browser zu Browser, und manche Netzwerke lassen das nicht durch.",
  "This server has no relay for such networks.": "Dieser Server hat kein Relay für solche Netzwerke.",
  "Open the call": "Anruf öffnen",

  // somebody calls you
  "{name} is calling you": "{name} ruft dich an",
  "Not now": "Nicht jetzt",

  // what goes wrong
  "You are no longer in this room, so you left its call.": "Du bist nicht mehr in diesem Raum, deshalb hast du seinen Anruf verlassen.",
  "You joined this call from another tab or device.": "Du bist diesem Anruf in einem anderen Tab oder auf einem anderen Gerät beigetreten.",
  "The call was cut off: the server lost it, as happens when it restarts. Start it again.":
    "Der Anruf wurde unterbrochen: Der Server hat ihn verloren, wie es bei einem Neustart passiert. Starte ihn noch einmal.",
  "The browser was not allowed to use the microphone. You can listen, and nobody hears you. Allow the microphone for this site in the browser, then press the microphone button.":
    "Der Browser durfte das Mikrofon nicht verwenden. Du kannst zuhören, aber niemand hört dich. Erlaube das Mikrofon für diese Website im Browser und drück dann auf den Mikrofon-Knopf.",
  "No microphone was found. You can listen, and nobody hears you.": "Es wurde kein Mikrofon gefunden. Du kannst zuhören, aber niemand hört dich.",
  "The microphone and the camera need a secure connection (https), which this page does not have. You can listen, and nobody hears you.":
    "Mikrofon und Kamera brauchen eine sichere Verbindung (https), und die hat diese Seite nicht. Du kannst zuhören, aber niemand hört dich.",
  "You are already in a call. Leave it first.": "Du bist schon in einem Anruf. Verlass ihn zuerst.",
  "This browser cannot make calls.": "Mit diesem Browser kann man nicht telefonieren.",
  "This call is full: {n} people is the most a call holds here. A larger call needs a media server, which this piazza does not have.":
    "Dieser Anruf ist voll: Mehr als {n} Personen fasst ein Anruf hier nicht. Ein größerer Anruf braucht einen Medienserver, und den hat diese piazza nicht.",
  "Could not join the call.": "Beitritt zum Anruf fehlgeschlagen.",
  "The server stopped hearing from this browser, and you left the call.": "Der Server hat von diesem Browser nichts mehr gehört, und du hast den Anruf verlassen.",
  "They cannot talk right now.": "Gerade kann die Person nicht sprechen.",
  "The browser was not allowed to use the camera. Allow it for this site in the browser, then press the camera button.":
    "Der Browser durfte die Kamera nicht verwenden. Erlaube sie für diese Website im Browser und drück dann auf den Kamera-Knopf.",
  "No camera was found.": "Es wurde keine Kamera gefunden.",
  "Somebody is already sharing a screen: one at a time.": "Jemand teilt schon einen Bildschirm: einer nach dem anderen.",
  "The screen was not shared.": "Der Bildschirm wurde nicht geteilt.",

  // the privacy page
  "{label}: who started it, in which room, when it began and ended, and how many people were in it at most. It is kept with the line the call leaves in the room, and deleted with that line. Who else joined is held in memory while the call lasts and is never written down.":
    "{label}: wer ihn gestartet hat, in welchem Raum, wann er begann und endete und wie viele Personen höchstens dabei waren. Das wird mit der Zeile gespeichert, die der Anruf im Raum hinterlässt, und mit dieser Zeile gelöscht. Wer sonst beigetreten ist, wird nur während des Anrufs im Arbeitsspeicher gehalten und nie gespeichert.",
  "That a call took place": "Dass ein Anruf stattgefunden hat",
  "{label} never reaches this server: sound, picture and a shared screen go from browser to browser, encrypted between them (DTLS-SRTP). Nothing is recorded.":
    "{label} erreicht nie diesen Server: Ton, Bild und ein geteilter Bildschirm gehen von Browser zu Browser, verschlüsselt zwischen ihnen (DTLS-SRTP). Nichts wird aufgezeichnet.",
  "What is said and shown in a call": "Was in einem Anruf gesagt und gezeigt wird",
  "{label}: to connect, the browsers in a call tell each other the network addresses they can be reached at. Those pass through this server, which hands them on and does not keep them, and the browsers of the other people in the call receive them.":
    "{label}: Um sich zu verbinden, teilen sich die Browser in einem Anruf gegenseitig die Netzwerkadressen mit, unter denen sie erreichbar sind. Diese laufen über diesen Server, der sie weiterreicht und nicht speichert, und die Browser der anderen Leute im Anruf bekommen sie.",
  "Network addresses in a call": "Netzwerkadressen in einem Anruf",
  "When you join a call, your browser asks a STUN server chosen by whoever runs this server which address it is seen at. That server sees your address, and nothing of the call.":
    "Wenn du einem Anruf beitrittst, fragt dein Browser einen STUN-Server, den die Betreiber dieses Servers gewählt haben, unter welcher Adresse er zu sehen ist. Dieser Server sieht deine Adresse und nichts vom Anruf.",
  "A call between browsers that cannot reach each other directly goes through a relay (TURN) set up for this server. It sees the addresses of the two browsers and how much passes between them. What passes is encrypted between the browsers: the relay cannot hear or see it.":
    "Ein Anruf zwischen Browsern, die sich nicht direkt erreichen, läuft über ein Relay (TURN), das für diesen Server eingerichtet ist. Es sieht die Adressen der beiden Browser und wie viel zwischen ihnen fließt. Was fließt, ist zwischen den Browsern verschlüsselt: Das Relay kann es weder hören noch sehen.",
  "Take the call": "Annehmen",
};

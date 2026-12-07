// Italian: talking aloud - a call in a room, its stage and what it says when something goes wrong
export const voice: Record<string, string> = {
  // the room's header and the line a call leaves in it
  "Show the call": "Mostra la chiamata",
  "Join the call": "Unisciti alla chiamata",
  "Start a call": "Avvia una chiamata",
  "Talk aloud: call {name}": "Parla a voce: chiama {name}",
  "Talk aloud: start a call in this room": "Parla a voce: avvia una chiamata in questa stanza",
  "A call is on here": "Qui c'è una chiamata in corso",
  "1 in the call": "1 in chiamata",
  "{n} in the call": "{n} in chiamata",
  "It is full: {n} people at most.": "È piena: al massimo {n} persone.",
  "Started a call. It is on now.": "Ha avviato una chiamata. È in corso adesso.",
  "Started a call that nobody joined.": "Ha avviato una chiamata a cui non si è unito nessuno.",
  "Started a call. It lasted {time}, with up to {n} people.": "Ha avviato una chiamata. È durata {time}, con un massimo di {n} persone.",

  // the stage
  "{name}'s screen": "Schermo di {name}",
  "muted": "microfono spento",
  "connecting…": "connessione in corso…",
  "reconnecting…": "riconnessione in corso…",
  "could not connect": "connessione non riuscita",
  "What you are sending": "Cosa stai trasmettendo",
  "Your microphone is on": "Il tuo microfono è acceso",
  "You are muted": "Hai il microfono spento",
  "Your camera is on": "La tua videocamera è accesa",
  "You are sharing your screen": "Stai condividendo il tuo schermo",
  "Microphone and camera": "Microfono e videocamera",
  "Microphone": "Microfono",
  "the browser's choice": "a scelta del browser",
  "Camera": "Videocamera",
  "Sound and picture go from browser to browser, encrypted between them. The server does not receive them, and nothing is recorded.":
    "Audio e video vanno da browser a browser, cifrati tra loro. Il server non li riceve, e niente viene registrato.",
  "A call holds up to {n} people: every browser sends to every other. A larger call needs a media server, which this piazza does not have.":
    "Una chiamata accoglie fino a {n} persone: ogni browser trasmette a tutti gli altri. Una chiamata più grande richiede un media server, che questa piazza non ha.",
  "Mute your microphone": "Spegni il microfono",
  "Unmute your microphone": "Riaccendi il microfono",
  "Turn your camera off": "Spegni la videocamera",
  "Turn your camera on": "Accendi la videocamera",
  "Stop sharing your screen": "Smetti di condividere lo schermo",
  "Share your screen": "Condividi lo schermo",
  "Leave the call": "Lascia la chiamata",
  "Talking aloud": "A voce",
  "Make the call small": "Rimpicciolisci la chiamata",
  "Joining the call…": "Ti stai unendo alla chiamata…",
  "Waiting for an answer…": "In attesa di risposta…",
  "Nobody else is here yet. Whoever reads the room can join.": "Qui non c'è ancora nessun altro. Chiunque legga la stanza può unirsi.",
  "Your browser and theirs could not reach each other. A call goes from browser to browser, and some networks do not let that through.":
    "Il tuo browser e il loro non sono riusciti a raggiungersi. Una chiamata va da browser a browser, e alcune reti non lo permettono.",
  "This server has no relay for such networks.": "Questo server non ha un relay per reti di questo tipo.",
  "Open the call": "Apri la chiamata",

  // somebody calls you
  "{name} is calling you": "{name} ti sta chiamando",
  "Not now": "Non ora",

  // what goes wrong
  "You are no longer in this room, so you left its call.": "Non fai più parte di questa stanza, quindi hai lasciato la sua chiamata.",
  "You joined this call from another tab or device.": "Partecipi a questa chiamata da un'altra scheda o da un altro dispositivo.",
  "The call was cut off: the server lost it, as happens when it restarts. Start it again.":
    "La chiamata si è interrotta: il server l'ha persa, come succede quando si riavvia. Avviala di nuovo.",
  "The browser was not allowed to use the microphone. You can listen, and nobody hears you. Allow the microphone for this site in the browser, then press the microphone button.":
    "Il browser non ha avuto il permesso di usare il microfono. Puoi ascoltare, ma nessuno ti sente. Consenti il microfono per questo sito nel browser, poi premi il pulsante del microfono.",
  "No microphone was found. You can listen, and nobody hears you.": "Non è stato trovato nessun microfono. Puoi ascoltare, ma nessuno ti sente.",
  "The microphone and the camera need a secure connection (https), which this page does not have. You can listen, and nobody hears you.":
    "Il microfono e la videocamera richiedono una connessione sicura (https), che questa pagina non ha. Puoi ascoltare, ma nessuno ti sente.",
  "You are already in a call. Leave it first.": "Sei già in una chiamata. Prima lasciala.",
  "This browser cannot make calls.": "Questo browser non può fare chiamate.",
  "This call is full: {n} people is the most a call holds here. A larger call needs a media server, which this piazza does not have.":
    "Questa chiamata è piena: qui una chiamata accoglie al massimo {n} persone. Una chiamata più grande richiede un media server, che questa piazza non ha.",
  "Could not join the call.": "Non è stato possibile unirsi alla chiamata.",
  "The server stopped hearing from this browser, and you left the call.": "Il server ha smesso di ricevere segnali da questo browser, e hai lasciato la chiamata.",
  "They cannot talk right now.": "In questo momento non può parlare.",
  "The browser was not allowed to use the camera. Allow it for this site in the browser, then press the camera button.":
    "Il browser non ha avuto il permesso di usare la videocamera. Consentila per questo sito nel browser, poi premi il pulsante della videocamera.",
  "No camera was found.": "Non è stata trovata nessuna videocamera.",
  "Somebody is already sharing a screen: one at a time.": "Qualcuno sta già condividendo uno schermo: uno alla volta.",
  "The screen was not shared.": "Lo schermo non è stato condiviso.",

  // the privacy page
  "{label}: who started it, in which room, when it began and ended, and how many people were in it at most. It is kept with the line the call leaves in the room, and deleted with that line. Who else joined is held in memory while the call lasts and is never written down.":
    "{label}: chi l'ha avviata, in quale stanza, quando è iniziata e quando è finita, e quante persone vi hanno partecipato al massimo. Viene conservato insieme alla riga che la chiamata lascia nella stanza, ed eliminato con quella riga. Chi altro si è unito resta in memoria finché dura la chiamata e non viene mai scritto da nessuna parte.",
  "That a call took place": "Il fatto che ci sia stata una chiamata",
  "{label} never reaches this server: sound, picture and a shared screen go from browser to browser, encrypted between them (DTLS-SRTP). Nothing is recorded.":
    "{label} non arriva mai a questo server: l'audio, il video e uno schermo condiviso vanno da browser a browser, cifrati tra loro (DTLS-SRTP). Niente viene registrato.",
  "What is said and shown in a call": "Ciò che si dice e si mostra in una chiamata",
  "{label}: to connect, the browsers in a call tell each other the network addresses they can be reached at. Those pass through this server, which hands them on and does not keep them, and the browsers of the other people in the call receive them.":
    "{label}: per collegarsi, i browser di una chiamata si comunicano gli indirizzi di rete a cui sono raggiungibili. Questi indirizzi passano da questo server, che li inoltra e non li conserva, e li ricevono i browser delle altre persone nella chiamata.",
  "Network addresses in a call": "Gli indirizzi di rete in una chiamata",
  "When you join a call, your browser asks a STUN server chosen by whoever runs this server which address it is seen at. That server sees your address, and nothing of the call.":
    "Quando ti unisci a una chiamata, il tuo browser chiede a un server STUN, scelto da chi gestisce questo server, con quale indirizzo viene visto. Quel server vede il tuo indirizzo, e niente della chiamata.",
  "A call between browsers that cannot reach each other directly goes through a relay (TURN) set up for this server. It sees the addresses of the two browsers and how much passes between them. What passes is encrypted between the browsers: the relay cannot hear or see it.":
    "Una chiamata tra browser che non riescono a raggiungersi direttamente passa da un relay (TURN) configurato per questo server. Il relay vede gli indirizzi dei due browser e quanti dati passano tra loro. Ciò che passa è cifrato tra i browser: il relay non può né sentirlo né vederlo.",
  "Take the call": "Rispondi",
};

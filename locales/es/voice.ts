// Spanish: talking aloud - a call in a room, its stage and what it says when something goes wrong
export const voice: Record<string, string> = {
  // the room's header and the line a call leaves in it
  "Show the call": "Mostrar la llamada",
  "Join the call": "Unirse a la llamada",
  "Start a call": "Iniciar una llamada",
  "Talk aloud: call {name}": "Hablar de viva voz: llamar a {name}",
  "Talk aloud: start a call in this room": "Hablar de viva voz: iniciar una llamada en esta sala",
  "A call is on here": "Aquí hay una llamada en curso",
  "1 in the call": "1 en la llamada",
  "{n} in the call": "{n} en la llamada",
  "It is full: {n} people at most.": "Está llena: {n} personas como máximo.",
  "Started a call. It is on now.": "Inició una llamada. Está en curso ahora.",
  "Started a call that nobody joined.": "Inició una llamada a la que no se unió nadie.",
  "Started a call. It lasted {time}, with up to {n} people.": "Inició una llamada. Duró {time}, con un máximo de {n} personas.",

  // the stage
  "{name}'s screen": "Pantalla de {name}",
  "muted": "micrófono apagado",
  "connecting…": "conectando…",
  "reconnecting…": "reconectando…",
  "could not connect": "no se pudo conectar",
  "What you are sending": "Lo que estás enviando",
  "Your microphone is on": "Tu micrófono está encendido",
  "You are muted": "Tienes el micrófono apagado",
  "Your camera is on": "Tu cámara está encendida",
  "You are sharing your screen": "Estás compartiendo tu pantalla",
  "Microphone and camera": "Micrófono y cámara",
  "Microphone": "Micrófono",
  "the browser's choice": "a elección del navegador",
  "Camera": "Cámara",
  "Sound and picture go from browser to browser, encrypted between them. The server does not receive them, and nothing is recorded.":
    "El sonido y la imagen van de navegador a navegador, cifrados entre ellos. El servidor no los recibe, y no se graba nada.",
  "A call holds up to {n} people: every browser sends to every other. A larger call needs a media server, which this piazza does not have.":
    "En una llamada caben hasta {n} personas: cada navegador envía a todos los demás. Una llamada más grande necesita un servidor de medios, que esta piazza no tiene.",
  "Mute your microphone": "Apagar el micrófono",
  "Unmute your microphone": "Volver a encender el micrófono",
  "Turn your camera off": "Apagar la cámara",
  "Turn your camera on": "Encender la cámara",
  "Stop sharing your screen": "Dejar de compartir la pantalla",
  "Share your screen": "Compartir la pantalla",
  "Leave the call": "Salir de la llamada",
  "Talking aloud": "De viva voz",
  "Make the call small": "Minimizar la llamada",
  "Joining the call…": "Uniéndote a la llamada…",
  "Waiting for an answer…": "Esperando respuesta…",
  "Nobody else is here yet. Whoever reads the room can join.": "Todavía no hay nadie más aquí. Quien lea la sala puede unirse.",
  "Your browser and theirs could not reach each other. A call goes from browser to browser, and some networks do not let that through.":
    "Tu navegador y el suyo no lograron conectarse entre sí. Una llamada va de navegador a navegador, y algunas redes no lo permiten.",
  "This server has no relay for such networks.": "Este servidor no tiene un relay para ese tipo de redes.",
  "Open the call": "Abrir la llamada",

  // somebody calls you
  "{name} is calling you": "{name} te está llamando",
  "Not now": "Ahora no",

  // what goes wrong
  "You are no longer in this room, so you left its call.": "Ya no estás en esta sala, así que saliste de su llamada.",
  "You joined this call from another tab or device.": "Te uniste a esta llamada desde otra pestaña u otro dispositivo.",
  "The call was cut off: the server lost it, as happens when it restarts. Start it again.":
    "La llamada se cortó: el servidor la perdió, como ocurre cuando se reinicia. Iníciala de nuevo.",
  "The browser was not allowed to use the microphone. You can listen, and nobody hears you. Allow the microphone for this site in the browser, then press the microphone button.":
    "El navegador no obtuvo permiso para usar el micrófono. Puedes escuchar, pero nadie te oye. Permite el micrófono para este sitio en el navegador y luego pulsa el botón del micrófono.",
  "No microphone was found. You can listen, and nobody hears you.": "No se encontró ningún micrófono. Puedes escuchar, pero nadie te oye.",
  "The microphone and the camera need a secure connection (https), which this page does not have. You can listen, and nobody hears you.":
    "El micrófono y la cámara necesitan una conexión segura (https), que esta página no tiene. Puedes escuchar, pero nadie te oye.",
  "You are already in a call. Leave it first.": "Ya estás en una llamada. Sal de ella primero.",
  "This browser cannot make calls.": "Este navegador no puede hacer llamadas.",
  "This call is full: {n} people is the most a call holds here. A larger call needs a media server, which this piazza does not have.":
    "Esta llamada está llena: aquí en una llamada caben {n} personas como máximo. Una llamada más grande necesita un servidor de medios, que esta piazza no tiene.",
  "Could not join the call.": "No fue posible unirse a la llamada.",
  "The server stopped hearing from this browser, and you left the call.": "El servidor dejó de recibir señales de este navegador, y saliste de la llamada.",
  "They cannot talk right now.": "Ahora mismo no puede hablar.",
  "The browser was not allowed to use the camera. Allow it for this site in the browser, then press the camera button.":
    "El navegador no obtuvo permiso para usar la cámara. Permítela para este sitio en el navegador y luego pulsa el botón de la cámara.",
  "No camera was found.": "No se encontró ninguna cámara.",
  "Somebody is already sharing a screen: one at a time.": "Alguien ya está compartiendo una pantalla: de una en una.",
  "The screen was not shared.": "La pantalla no se compartió.",

  // the privacy page
  "{label}: who started it, in which room, when it began and ended, and how many people were in it at most. It is kept with the line the call leaves in the room, and deleted with that line. Who else joined is held in memory while the call lasts and is never written down.":
    "{label}: quién la inició, en qué sala, cuándo empezó y cuándo terminó, y cuántas personas hubo en ella como máximo. Se guarda junto con la línea que la llamada deja en la sala, y se elimina con esa línea. Quién más se unió se mantiene en memoria mientras dura la llamada y nunca se escribe en ningún sitio.",
  "That a call took place": "El hecho de que hubo una llamada",
  "{label} never reaches this server: sound, picture and a shared screen go from browser to browser, encrypted between them (DTLS-SRTP). Nothing is recorded.":
    "{label} nunca llega a este servidor: el sonido, la imagen y una pantalla compartida van de navegador a navegador, cifrados entre ellos (DTLS-SRTP). No se graba nada.",
  "What is said and shown in a call": "Lo que se dice y se muestra en una llamada",
  "{label}: to connect, the browsers in a call tell each other the network addresses they can be reached at. Those pass through this server, which hands them on and does not keep them, and the browsers of the other people in the call receive them.":
    "{label}: para conectarse, los navegadores de una llamada se comunican entre sí las direcciones de red por las que se puede llegar a ellos. Esas direcciones pasan por este servidor, que las reenvía y no las guarda, y las reciben los navegadores de las demás personas de la llamada.",
  "Network addresses in a call": "Las direcciones de red en una llamada",
  "When you join a call, your browser asks a STUN server chosen by whoever runs this server which address it is seen at. That server sees your address, and nothing of the call.":
    "Cuando te unes a una llamada, tu navegador le pregunta a un servidor STUN, elegido por quien administra este servidor, con qué dirección se le ve. Ese servidor ve tu dirección, y nada de la llamada.",
  "A call between browsers that cannot reach each other directly goes through a relay (TURN) set up for this server. It sees the addresses of the two browsers and how much passes between them. What passes is encrypted between the browsers: the relay cannot hear or see it.":
    "Una llamada entre navegadores que no pueden conectarse directamente pasa por un relay (TURN) configurado para este servidor. El relay ve las direcciones de los dos navegadores y cuántos datos pasan entre ellos. Lo que pasa va cifrado entre los navegadores: el relay no puede oírlo ni verlo.",
  "Take the call": "Contestar",
};

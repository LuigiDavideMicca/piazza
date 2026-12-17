// Spanish: retention by room and by kind, legal holds, reported messages, tokens of one's own, the server's settings, the accessibility page
export const governance: Record<string, string> = {
  // how long things are kept: the workspace's rules, a room's own, and what saving them would delete
  "Messages in rooms are kept": "Los mensajes de las salas se conservan",
  "Conversations between people are kept": "Las conversaciones entre personas se conservan",
  "Conversations between people are kept for good.": "Las conversaciones entre personas se conservan para siempre.",
  "Conversations between people are kept {n} days.": "Las conversaciones entre personas se conservan {n} días.",
  "as long as the rooms": "tanto como las salas",
  "as long as the message": "tanto como el mensaje",
  "Files stay on their messages": "Los archivos siguen en sus mensajes",
  "Files leave their messages after {n} days.": "Los archivos se quitan de sus mensajes a los {n} días.",
  "Voice messages stay": "Los mensajes de voz se quedan",
  "Voice messages leave after {n} days.": "Los mensajes de voz desaparecen a los {n} días.",
  "Save: what is older goes now and does not come back": "Guardar: lo más antiguo desaparece ahora y no vuelve",
  "See what this would delete": "Ver qué se eliminaría",
  "Nothing is old enough for these rules yet: saving them deletes nothing now.":
    "Todavía no hay nada lo bastante antiguo para estas reglas: guardarlas no elimina nada por ahora.",
  "Saved now, these rules would delete:": "Guardadas ahora, estas reglas eliminarían:",
  "messages in rooms: {n}": "mensajes de salas: {n}",
  "messages between people: {n}": "mensajes entre personas: {n}",
  "files taken off messages that stay: {n}": "archivos quitados de mensajes que se quedan: {n}",
  "voice messages: {n}": "mensajes de voz: {n}",
  "The oldest of them is from {when}.": "El más antiguo es del {when}.",
  "Past their day and kept because they are pinned: {n}.": "Pasado su día, pero conservados por estar fijados: {n}.",
  "Kept by a legal hold: {n}.": "Conservados por una retención legal: {n}.",
  "Past its time a message is deleted with its files, for everybody and for good. A pinned message stays: pinning is how something is said to matter past its day. A legal hold suspends all of this for the rooms and the people it names.":
    "Pasado su tiempo, un mensaje se elimina con sus archivos, para todos y para siempre. Un mensaje fijado se queda: fijarlo es la manera de decir que importa más allá de su día. Una retención legal suspende todo esto para las salas y las personas que indica.",
  "Rooms with a rule of their own": "Salas con regla propia",
  "None: every room follows the workspace.": "Ninguna: todas las salas siguen al espacio de trabajo.",
  "Everything said in it is kept.": "Se conserva todo lo que se dice en ella.",
  "follow the workspace": "seguir al espacio de trabajo",
  "Its messages are kept": "Sus mensajes se conservan",
  "yes: what is older in that room goes now and does not come back": "sí: lo más antiguo de esa sala desaparece ahora y no vuelve",
  "Set the room's rule": "Establecer la regla de la sala",
  "On this server a new workspace keeps messages {n} days until its owner decides otherwise.":
    "En este servidor, un espacio de trabajo nuevo conserva los mensajes {n} días hasta que su propietario decida otra cosa.",

  // legal holds
  "Legal holds": "Retenciones legales",
  "While a hold stands, retention deletes nothing it covers, a message somebody deletes leaves the room and is kept aside for the export, and the room cannot be deleted, and the workspace cannot be closed. A hold keeps: it shows nobody anything they could not read before. Only owners see this list, and setting or releasing a hold is written in the security log.":
    "Mientras una retención está en vigor, los plazos de conservación no eliminan nada de lo que cubre, un mensaje que alguien elimina sale de la sala y se guarda aparte para la exportación, y no se puede eliminar la sala ni cerrar el espacio de trabajo. Una retención conserva: no le muestra a nadie nada que no pudiera leer antes. Solo los propietarios ven esta lista, y establecer o levantar una retención queda escrito en el registro de seguridad.",
  "No hold stands.": "No hay ninguna retención en vigor.",
  "everything said in {name}": "todo lo que se dijo en {name}",
  "everything {name} wrote": "todo lo que escribió {name}",
  "set by {who} on {when}": "establecida por {who} el {when}",
  "released by {who}": "levantada por {who}",
  "deleted since and kept aside: {n}": "eliminados desde entonces y guardados aparte: {n}",
  "yes: what it kept aside is destroyed, and retention runs again": "sí: lo que guardó aparte se destruye, y los plazos de conservación vuelven a correr",
  "Release": "Levantar",
  "Hold": "Retener",
  "what a person wrote": "lo que escribió una persona",
  "Person": "Persona",
  "Why {aside}": "Motivo {aside}",
  "(the matter's name, not its story)": "(el nombre del asunto, no su historia)",
  "Set the hold": "Establecer la retención",
  "Released holds: {n}": "Retenciones levantadas: {n}",

  // reporting a message, and what the admins do with a report
  "Report to the admins": "Denunciar ante los administradores",
  "What is wrong with it": "Qué tiene de malo",
  "Spam": "Spam",
  "Abuse or harassment": "Insultos o acoso",
  "Against the law": "Contrario a la ley",
  "Something else": "Otra cosa",
  "In your words {aside}": "Con tus palabras {aside}",
  "(a few will do)": "(bastan unas pocas)",
  "The admins of this workspace see the message, your name and what you write here. Whoever wrote the message is not told who reported it.":
    "Los administradores de este espacio de trabajo ven el mensaje, tu nombre y lo que escribas aquí. A quien escribió el mensaje no se le dice quién lo denunció.",
  "If it is against the law, you can also write to whoever runs this server: {contact}.":
    "Si es contrario a la ley, también puedes escribir a quien administra este servidor: {contact}.",
  "Send the report": "Enviar la denuncia",
  "Reported. An admin will look at it, and you will be told what was decided.":
    "Denunciado. Un administrador lo revisará, y se te dirá qué se decidió.",
  "What you reported": "Lo que has denunciado",
  "You have reported nothing here. To report a message, open its three dots.":
    "Aquí no has denunciado nada. Para denunciar un mensaje, abre sus tres puntos.",
  "A report that was decided is kept for 180 days, then deleted with the copy of the message it held.":
    "Una denuncia ya decidida se conserva 180 días, y después se elimina junto con la copia del mensaje que contenía.",
  "Reports": "Denuncias",
  "Waiting": "Pendientes",
  "Decided": "Decididas",
  "A report shows you the message that was reported, as it was then. What was said around it is shown only where you can read the room already: a report opens no room to anybody.":
    "Una denuncia te muestra el mensaje denunciado, tal como era entonces. Lo que se dijo a su alrededor solo se muestra donde ya puedes leer la sala: una denuncia no le abre ninguna sala a nadie.",
  "No report is waiting.": "No hay ninguna denuncia pendiente.",
  "No report has been decided yet.": "Todavía no se ha decidido ninguna denuncia.",
  "reported by {who} on {when}": "denunciado por {who} el {when}",
  "a conversation you are in": "una conversación en la que estás",
  "a conversation you are not in": "una conversación en la que no estás",
  "a private room you are not in": "una sala privada en la que no estás",
  "(no words)": "(sin texto)",
  "The message is no longer in its room.": "El mensaje ya no está en su sala.",
  "What was said around it": "Lo que se dijo a su alrededor",
  "Open it in its room": "Abrirlo en su sala",
  "A word for whoever reported it {aside}": "Unas palabras para quien lo denunció {aside}",
  "Remove the message": "Quitar el mensaje",
  "Resolve": "Resolver",
  "Dismiss": "Desestimar",
  "waiting for an admin": "pendiente de un administrador",
  "resolved": "resuelta",
  "resolved: the message was removed": "resuelta: el mensaje se quitó",
  "dismissed: the message was left as it is": "desestimada: el mensaje se dejó como está",

  // the letter to whoever reported
  "Your report in {workspace} was looked at": "Se ha revisado tu denuncia en {workspace}",
  "The message you reported was removed.": "El mensaje que denunciaste se ha quitado.",
  "An admin looked at the message you reported and dealt with it.": "Un administrador revisó el mensaje que denunciaste y se ocupó de él.",
  "An admin looked at the message you reported and left it as it is.": "Un administrador revisó el mensaje que denunciaste y lo dejó como está.",
  "What you reported and what was answered: {link}": "Lo que denunciaste y lo que se te respondió: {link}",

  // tokens of one's own
  "Your tokens": "Tus tokens",
  "A token lets a script of yours read and write in this workspace as you, by sending {header} to the same api this page uses. It opens the rooms you can read and nothing else: no settings, no people, no other workspace. Give it the least it needs and the shortest life that will do.":
    "Un token permite que un script tuyo lea y escriba en este espacio de trabajo en tu nombre, enviando {header} a la misma api que usa esta página. Abre las salas que tú puedes leer y nada más: ni la configuración, ni las personas, ni ningún otro espacio de trabajo. Dale lo mínimo que necesite y la vida más corta que baste.",
  "Personal tokens are switched off on this server: the ones listed open nothing.":
    "Los tokens personales están desactivados en este servidor: los de la lista no abren nada.",
  "{name} is made. It is shown now and never again: only a fingerprint of it is kept.":
    "{name} ya está creado. Se muestra ahora y nunca más: solo se conserva su huella.",
  "You have no token here.": "Aquí no tienes ningún token.",
  "What it is for": "Para qué sirve",
  "It may": "Puede",
  "read": "leer",
  "write": "escribir",
  "reads": "lee",
  "writes": "escribe",
  "It lasts": "Dura",
  "Make a token": "Crear un token",
  "runs out on {when}": "caduca el {when}",
  "ran out on {when}": "caducó el {when}",
  "Withdraw": "Retirar",
  "yes: it opens nothing from now": "sí: desde ahora no abre nada",
  "Everybody's tokens": "Los tokens de todos",
  "As an owner you see the tokens people made here, never the tokens themselves, and can withdraw any of them. Making, withdrawing and each day's first use are in the security log.":
    "Como propietario ves los tokens que la gente ha creado aquí, nunca los tokens en sí, y puedes retirar cualquiera de ellos. La creación, la retirada y el primer uso de cada día quedan en el registro de seguridad.",
  "Nobody else has a token here.": "Aquí nadie más tiene un token.",

  // the server's settings, on the instance's admin page
  "Server settings": "Configuración del servidor",
  "What is decided here holds at once, with no restart, and stands before the same variable in {env}; taken back, {env} holds again. Secrets, the addresses of other services and what guards the door - how people sign in, the second step, how long a browser stays signed in, who the admins are - are not here on purpose: they stay in {env}. Every change is written in the security log.":
    "Lo que se decide aquí vale al instante, sin reiniciar, y prevalece sobre la misma variable de {env}; si se retira, vuelve a valer {env}. Los secretos, las direcciones de otros servicios y lo que guarda la puerta - cómo se inicia sesión, el segundo paso, cuánto tiempo mantiene un navegador la sesión iniciada, quiénes son los administradores - no están aquí a propósito: se quedan en {env}. Cada cambio queda escrito en el registro de seguridad.",
  "Who comes in": "Quién entra",
  "Limits": "Límites",
  "What is switched on": "Qué está activado",
  "What the public pages say": "Qué dicen las páginas públicas",
  "Who may create an account": "Quién puede crear una cuenta",
  "Who may open a workspace": "Quién puede crear un espacio de trabajo",
  "Who may bring a workspace in from an archive": "Quién puede importar un espacio de trabajo desde un archivo",
  "The most one file may weigh": "El peso máximo de un archivo",
  "The most a workspace's files may weigh (0: no limit)": "El peso máximo de los archivos de un espacio de trabajo (0: sin límite)",
  "The most workspaces one person may open (0: no limit)": "El máximo de espacios de trabajo que puede crear una persona (0: sin límite)",
  "The most people in one workspace (0: no limit)": "El máximo de personas en un espacio de trabajo (0: sin límite)",
  "The most an archive to import may weigh": "El peso máximo de un archivo que se importa",
  "The longest a voice message may be": "La duración máxima de un mensaje de voz",
  "Search inside files": "Búsqueda dentro de los archivos",
  "Tokens of a member's own": "Tokens personales de los miembros",
  "Reporting a message to the admins": "Denuncia de mensajes ante los administradores",
  "The security log is kept (0: for good)": "El registro de seguridad se conserva (0: para siempre)",
  "A draft left untouched is kept": "Un borrador que nadie toca se conserva",
  "The smallest count the statistics show as it is": "El recuento más pequeño que las estadísticas muestran tal cual",
  "A new workspace keeps its messages (0: for good)": "Un espacio de trabajo nuevo conserva sus mensajes (0: para siempre)",
  "Where to write about something against the law: an email address or an https page":
    "Dónde escribir sobre algo contrario a la ley: una dirección de correo o una página https",
  "What the accessibility page says of this server": "Qué dice de este servidor la página de accesibilidad",
  "What is known not to be accessible yet, in a few sentences": "Lo que se sabe que aún no es accesible, en pocas frases",
  "anybody": "cualquiera",
  "whoever holds an invite": "quien tenga una invitación",
  "nobody": "nadie",
  "anybody signed in": "cualquiera con la sesión iniciada",
  "instance admins only": "solo los administradores de la instancia",
  "whoever may open a workspace": "quien pueda crear un espacio de trabajo",
  "off": "desactivado",
  "nobody has checked it yet": "nadie lo ha comprobado todavía",
  "partly conforms to WCAG 2.1 AA": "cumple en parte las WCAG 2.1 AA",
  "fully conforms to WCAG 2.1 AA": "cumple plenamente las WCAG 2.1 AA",
  "MB": "MB",
  "days": "días",
  "seconds": "segundos",
  "nothing": "nada",
  "somebody": "alguien",
  "back to .env": "volver a .env",
  "Decided here by {who} on {when}. In .env: {value}.": "Decidido aquí por {who} el {when}. En .env: {value}.",
  "As .env says.": "Como dice .env.",

  // the accessibility page
  "Accessibility": "Accesibilidad",
  "What this server aims for, where it stands, and whom to tell when something is in your way.":
    "A qué aspira este servidor, en qué punto está, y a quién decírselo cuando algo te estorba.",
  "What it aims for": "A qué aspira",
  "This server runs piazza {version}. piazza is built to be used with a keyboard alone, with a screen reader, at any zoom and with motion reduced, and aims at the Web Content Accessibility Guidelines (WCAG) 2.1, level AA, which is what the European standard EN 301 549 asks of a web application.":
    "Este servidor ejecuta piazza {version}. piazza está hecho para usarse solo con el teclado, con un lector de pantalla, con cualquier nivel de zoom y con el movimiento reducido, y aspira a cumplir las Pautas de Accesibilidad para el Contenido Web (WCAG) 2.1, nivel AA, que es lo que la norma europea EN 301 549 pide a una aplicación web.",
  "Where it stands": "En qué punto está",
  "{operator} states that this server fully conforms to WCAG 2.1, level AA.":
    "{operator} declara que este servidor cumple plenamente las WCAG 2.1, nivel AA.",
  "{operator} states that this server partly conforms to WCAG 2.1, level AA: most of it meets the guidelines, and what is listed below does not yet.":
    "{operator} declara que este servidor cumple en parte las WCAG 2.1, nivel AA: la mayor parte cumple las pautas, y lo que se enumera a continuación todavía no.",
  "{operator} has not yet published an assessment of this server against WCAG 2.1. Until there is one, this page claims no level of conformance.":
    "{operator} todavía no ha publicado una evaluación de este servidor frente a las WCAG 2.1. Mientras no la haya, esta página no declara ningún nivel de conformidad.",
  "What is known not to work yet": "Lo que se sabe que aún no funciona",
  "Tell us": "Cuéntanoslo",
  "If something here cannot be reached, read or done with the tools you use, write to {operator} at {email}: say which page and what you use to browse. You will be answered by a person.":
    "Si hay algo aquí a lo que no puedes llegar, que no puedes leer o que no puedes hacer con las herramientas que usas, escribe a {operator} a {email}: di en qué página y qué usas para navegar. Te responderá una persona.",
  "If something here cannot be reached, read or done with the tools you use, tell whoever runs this server: say which page and what you use to browse.":
    "Si hay algo aquí a lo que no puedes llegar, que no puedes leer o que no puedes hacer con las herramientas que usas, díselo a quien administra este servidor: di en qué página y qué usas para navegar.",
  "A fault in piazza itself, on any server, can also be reported where its {source} is kept.":
    "Un fallo del propio piazza, en cualquier servidor, también se puede comunicar allí donde se guarda su {source}.",
  "If you are not answered": "Si no recibes respuesta",
  "If the answer does not settle it, you may turn to the body that enforces accessibility law in {country}.":
    "Si la respuesta no lo resuelve, puedes acudir al organismo que vela por el cumplimiento de la ley de accesibilidad en este país: {country}.",
  "If the answer does not settle it, you may turn to the body that enforces accessibility law where this server is run.":
    "Si la respuesta no lo resuelve, puedes acudir al organismo que vela por el cumplimiento de la ley de accesibilidad en el país desde el que se administra este servidor.",

  // Privacy and Terms
  "A workspace's owner may set how long things are kept: one time for the rooms, another for a single room, another for conversations face to face, and shorter ones for files and for voice messages. Past its time a message is deleted for everybody, with its files; a pinned message stays. Ask the owners of your workspace what they set.":
    "El propietario de un espacio de trabajo puede fijar cuánto tiempo se conservan las cosas: un plazo para las salas, otro para una sala concreta, otro para las conversaciones directas, y plazos más cortos para los archivos y para los mensajes de voz. Pasado su tiempo, un mensaje se elimina para todos, con sus archivos; un mensaje fijado se queda. Pregunta a los propietarios de tu espacio de trabajo qué han establecido.",
  "An owner may also place a legal hold on a room, or on what one person wrote, when the law requires it to be kept - a dispute, an audit, a request from an authority. While the hold stands, nothing it covers is deleted by those times, and a message deleted by hand leaves the room but is kept aside, readable by nobody in the app and included in the owners' export, until the hold is released; it is then destroyed. Only the owners see which holds stand, and placing or releasing one is written in the security log.":
    "Un propietario también puede establecer una retención legal sobre una sala, o sobre lo que escribió una persona, cuando la ley exige conservarlo: un litigio, una auditoría, un requerimiento de una autoridad. Mientras la retención está en vigor, esos plazos no eliminan nada de lo que cubre, y un mensaje eliminado a mano sale de la sala pero se guarda aparte, sin que nadie pueda leerlo en la aplicación e incluido en la exportación de los propietarios, hasta que se levanta la retención; entonces se destruye. Solo los propietarios ven qué retenciones están en vigor, y establecer o levantar una queda escrito en el registro de seguridad.",
  "An owner of a workspace can export its rooms, public and private, the private rooms they are not in included: taking an export is written in the security log, where every owner of the workspace reads it. No export holds a conversation face to face: only the people in it read it.":
    "Un propietario de un espacio de trabajo puede exportar sus salas, públicas y privadas, incluidas las salas privadas en las que no está: cada exportación queda escrita en el registro de seguridad, donde la leen todos los propietarios del espacio de trabajo. Ninguna exportación contiene una conversación directa: solo la leen las personas que participan en ella.",
  "A message somebody reports is read by the admins and owners of its workspace, as it was when it was reported, even where it was said in a private room or face to face. They are shown that message and nothing else of a place they are not in.":
    "Un mensaje que alguien denuncia lo leen los administradores y propietarios de su espacio de trabajo, tal como era cuando se denunció, aunque se dijera en una sala privada o en una conversación directa. Se les muestra ese mensaje y nada más de un lugar en el que no están.",
  "Tokens of your own": "Tokens personales",
  "{label}, if you make one to run a script as yourself: its name, what it may do, the day it runs out and when it was last used. The token itself is not kept, only a fingerprint of it (SHA-256). An owner of the workspace sees that you have one and can withdraw it.":
    "{label}, si creas uno para ejecutar un script en tu nombre: su nombre, lo que puede hacer, el día en que caduca y cuándo se usó por última vez. El token en sí no se guarda, solo su huella (SHA-256). Un propietario del espacio de trabajo ve que tienes uno y puede retirarlo.",
  "A message you report": "Un mensaje que denuncias",
  "{label}: that you reported it, what kind of thing you said is wrong and what you wrote about it, and a copy of the message as it was then. The admins and owners of the workspace read these; whoever wrote the message is not told who reported it. A report is deleted, with that copy, 180 days after an admin decided it.":
    "{label}: que lo denunciaste, qué dijiste que tiene de malo y lo que escribiste al respecto, y una copia del mensaje tal como era entonces. Lo leen los administradores y propietarios del espacio de trabajo; a quien escribió el mensaje no se le dice quién lo denunció. Una denuncia se elimina, con esa copia, 180 días después de que un administrador la decida.",
  "Reporting something": "Denunciar algo",
  "A message that breaks these rules can be reported to the admins of its workspace from the three dots beside it: they look at it, decide, and you are told what they decided.":
    "Un mensaje que incumple estas normas se puede denunciar ante los administradores de su espacio de trabajo desde los tres puntos que tiene al lado: lo revisan, deciden, y se te dice qué decidieron.",
  "A message that breaks these rules is reported to the admins of its workspace, by writing to them.":
    "Un mensaje que incumple estas normas se denuncia ante los administradores de su espacio de trabajo, escribiéndoles.",
  "For something on this server that is against the law, anybody - with an account here or without - can write to {contact}. Say where it is (the workspace and the room, or an address), why you believe it is illegal, and how to reach you. A notice is read by a person, answered, and acted on without undue delay; whoever posted what is removed is told why, where that is possible.":
    "Si algo en este servidor es contrario a la ley, cualquiera - con cuenta aquí o sin ella - puede escribir a {contact}. Di dónde está (el espacio de trabajo y la sala, o una dirección), por qué crees que es ilegal, y cómo contactar contigo. Una notificación la lee una persona, se responde y se actúa sobre ella sin dilación indebida; a quien publicó lo que se retira se le dice por qué, cuando es posible.",

  // the security log and the workspace's record: what follows a person's name
  "Tokens": "Tokens",
  "Messages deleted by an admin": "Mensajes eliminados por un administrador",
  "deleted a message": "eliminó un mensaje",
  "deleted a message of": "eliminó un mensaje de",
  "closed a question of": "cerró una pregunta de",
  "changed the room": "cambió la sala",
  "deleted the room": "eliminó la sala",
  "let into a private room": "dejó entrar en una sala privada a",
  "took out of a room": "sacó de una sala a",
  "set a legal hold on": "estableció una retención legal sobre",
  "released the legal hold on": "levantó la retención legal sobre",
  "reported": "denunció un mensaje en",
  "resolved a report about": "resolvió una denuncia sobre",
  "dismissed a report about": "desestimó una denuncia sobre",
  "changed a setting of the server:": "cambió un ajuste del servidor:",
  "made a token of their own:": "creó un token personal:",
  "withdrew a token of": "retiró un token de",
  "used a token of their own for the first time today:": "usó un token personal por primera vez hoy:",

  // refusals
  "a conversation has no rule of its own: the workspace has one for all of them": "una conversación no tiene regla propia: el espacio de trabajo tiene una para todas",
  "a number of days from 1 to 3650, or nothing to keep files as long as their messages": "un número de días de 1 a 3650, o nada para conservar los archivos tanto como sus mensajes",
  "that is a lot of previews": "son muchas vistas previas",
  "could not count that": "no se pudo hacer el recuento",
  "a hold is on a room or on a person": "una retención se establece sobre una sala o sobre una persona",
  "a legal hold covers what was said in this room: an owner releases it before the room is deleted":
    "una retención legal cubre lo que se dijo en esta sala: un propietario tiene que levantarla antes de que se elimine la sala",
  "this workspace has a legal hold standing: its owners release it before it is closed":
    "este espacio de trabajo tiene una retención legal en vigor: sus propietarios tienen que levantarla antes de que se cierre",
  "this workspace has a legal hold standing: release it before closing the workspace":
    "este espacio de trabajo tiene una retención legal en vigor: levántala antes de cerrar el espacio de trabajo",
  "the reason is at most 200 characters: the name of the matter, not its story": "el motivo tiene como máximo 200 caracteres: el nombre del asunto, no su historia",
  "the reason is at most {n} characters": "el motivo tiene como máximo {n} caracteres",
  "that is already under a hold": "eso ya está bajo una retención",
  "that is the most holds a workspace keeps at once: release one first": "es el máximo de retenciones que un espacio de trabajo mantiene a la vez: levanta una primero",
  "that is a lot of holds": "son muchas retenciones",
  "no such hold, or it was released already": "esa retención no existe, o ya se levantó",
  "no such person in this workspace": "esa persona no está en este espacio de trabajo",
  "could not read the holds": "no se pudieron leer las retenciones",
  "could not set the hold": "no se pudo establecer la retención",
  "reporting a message is switched off on this server": "la denuncia de mensajes está desactivada en este servidor",
  "that message is yours: you can edit or delete it": "ese mensaje es tuyo: puedes editarlo o eliminarlo",
  "choose what is wrong with it": "elige qué tiene de malo",
  "say what kind of thing is wrong: spam, abuse, against the law, or something else": "di qué tiene de malo: spam, insultos, contrario a la ley, u otra cosa",
  "say in a few words what is wrong with it": "di en pocas palabras qué tiene de malo",
  "the note is at most {n} characters": "la nota tiene como máximo {n} caracteres",
  "you reported this message already: the admins have it": "ya denunciaste este mensaje: los administradores lo tienen",
  "the admins have many reports waiting: try again once they have looked at some":
    "los administradores tienen muchas denuncias pendientes: inténtalo de nuevo cuando hayan revisado algunas",
  "that is a lot of reports": "son muchas denuncias",
  "a report is resolved or dismissed": "una denuncia se resuelve o se desestima",
  "no such report, or somebody decided it already": "esa denuncia no existe, o alguien ya la decidió",
  "could not read the reports": "no se pudieron leer las denuncias",
  "could not send the report": "no se pudo enviar la denuncia",
  "personal tokens are switched off on this server": "los tokens personales están desactivados en este servidor",
  "a token needs a name of 1 to 60 characters: what it is for": "un token necesita un nombre de 1 a 60 caracteres: para qué sirve",
  "say what the token may do: read, write, or both": "di qué puede hacer el token: leer, escribir, o las dos cosas",
  "a token lasts from 1 to {n} days": "un token dura de 1 a {n} días",
  "{n} tokens is the most one person keeps in a workspace: withdraw one first": "{n} tokens es el máximo que una persona mantiene en un espacio de trabajo: retira uno primero",
  "that token has run out: make a new one": "ese token ha caducado: crea uno nuevo",
  "that is a lot of tokens": "son muchos tokens",
  "no such token": "ese token no existe",
  "could not list the tokens": "no se pudieron listar los tokens",
  "could not make the token": "no se pudo crear el token",
  "no such setting: what is not in the list is decided in .env": "ese ajuste no existe: lo que no está en la lista se decide en .env",
  "{key} cannot be that: {why}": "{key} no puede tener ese valor: {why}",
  "that is too long for a setting": "es demasiado largo para un ajuste",
  "could not read the settings": "no se pudieron leer los ajustes",
  "could not save the setting": "no se pudo guardar el ajuste",
};

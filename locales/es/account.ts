// Spanish: signing in and up, the account's own page, the list of workspaces, the instance's admin page
export const account: Record<string, string> = {
  // said in more than one place
  Admin: "Administración",
  Workspaces: "Espacios de trabajo",
  You: "Tú",
  "log out": "cerrar sesión",
  "Your workspaces": "Tus espacios de trabajo",
  "Back to your workspaces": "Volver a tus espacios de trabajo",
  "Create an account": "Crear una cuenta",
  "Continue with {sso}": "Continuar con {sso}",
  Email: "Correo electrónico",
  Password: "Contraseña",
  Name: "Nombre",
  "Your password": "Tu contraseña",
  "New password": "Nueva contraseña",
  "at least 10 characters": "al menos 10 caracteres",
  "Change the password": "Cambiar la contraseña",
  "This link is spent": "Este enlace ya no es válido",
  "that did not work": "no funcionó",
  "unknown action": "acción desconocida",
  "the connection dropped": "se cortó la conexión",
  "too much is happening at once. Try again in a moment": "demasiadas solicitudes a la vez. Inténtalo de nuevo en un momento",
  owner: "propietario",
  admin: "administrador",
  member: "miembro",
  guest: "invitado",

  // log in
  "Welcome back": "Hola de nuevo",
  "Username or email": "Nombre de usuario o correo electrónico",
  "The code your authenticator shows": "El código que muestra tu aplicación de autenticación",
  "Six digits, or one of the codes you kept for a lost phone. Type your password again with it.":
    "Seis dígitos, o uno de los códigos que guardaste por si perdías el teléfono. Junto con el código, escribe de nuevo tu contraseña.",
  "Forgot your password?": "¿Olvidaste tu contraseña?",
  "New here? {link}.": "¿Primera vez aquí? {link}.",
  "Password changed. Log in with the new one.": "Contraseña cambiada. Inicia sesión con la nueva.",
  "Address confirmed. Log in to carry on.": "Dirección confirmada. Inicia sesión para continuar.",
  "Your account and what was only yours are deleted. Arrivederci.": "Tu cuenta y lo que era solo tuyo se han eliminado. Arrivederci.",
  "That sign-in did not complete. Try it again.": "El inicio de sesión no se completó. Inténtalo de nuevo.",
  "That sign-in ran out of time. Begin it again.": "Se agotó el tiempo para iniciar sesión. Empieza de nuevo.",
  "The sign-in service has confirmed who you are. This server asks for your second step as well.":
    "El servicio de inicio de sesión ha confirmado quién eres. Este servidor pide además tu segundo paso.",
  "Six digits, or one of the codes you kept for a lost phone.": "Seis dígitos, o uno de los códigos que guardaste por si perdías el teléfono.",
  "this server asks for a second step at sign-in: set yours up to go on":
    "este servidor pide un segundo paso al iniciar sesión: configura el tuyo para continuar",
  "The sign-in service could not be reached. Try again in a moment, or use your password.":
    "No se pudo contactar con el servicio de inicio de sesión. Inténtalo de nuevo en un momento, o usa tu contraseña.",
  "The sign-in service has not confirmed your email address, so it names no account here.":
    "El servicio de inicio de sesión no ha confirmado tu dirección de correo, así que aquí no corresponde a ninguna cuenta.",
  "Accounts on this server are for other addresses than the one you signed in with.":
    "Las cuentas de este servidor están reservadas a direcciones distintas de la que usaste para iniciar sesión.",
  "There is no account here for that address. This server makes new ones from an invite link: follow yours and create the account there, then sign in this way.":
    "Aquí no hay ninguna cuenta para esa dirección. En este servidor las cuentas nuevas se crean desde un enlace de invitación: abre el tuyo y crea la cuenta allí; después, inicia sesión de esta manera.",
  "wrong name or password": "nombre o contraseña incorrectos",
  "too many attempts. Try again in a minute": "demasiados intentos. Inténtalo de nuevo en un minuto",
  "too many people are signing in at once. Try again in a moment": "demasiadas personas están iniciando sesión a la vez. Inténtalo de nuevo en un momento",

  // sign up
  "By invitation": "Con invitación",
  "The square is full": "La plaza está llena",
  "Accounts on this server start from an invite link. Ask somebody who is already inside to write you one, and open it.":
    "En este servidor las cuentas empiezan con un enlace de invitación. Pide a alguien que ya esté dentro que te cree uno, y ábrelo.",
  "This server is not taking new accounts.": "Este servidor no admite cuentas nuevas.",
  "Whoever runs it answers at {link}.": "Quien lo administra responde en {link}.",
  "Already have an account? {link}.": "¿Ya tienes una cuenta? {link}.",
  "Already have one? {link}.": "¿Ya tienes una? {link}.",
  "Take a house on the square": "Instálate en la plaza",
  "This is the first account of this server: it will be its admin.": "Esta es la primera cuenta de este servidor: será la que lo administre.",
  "Your name": "Tu nombre",
  Username: "Nombre de usuario",
  "a letter goes there to confirm it is yours": "allí llegará un correo para confirmar que es tuya",
  "how you get back in if the password is lost": "así vuelves a entrar si pierdes la contraseña",
  "what people type after @ to call you": "lo que los demás escriben después de @ para mencionarte",
  "Create the account": "Crear la cuenta",
  "Accounts here are for addresses at {domains}.": "Aquí las cuentas están reservadas a direcciones de {domains}.",
  "By creating an account you agree to the {terms} of this server and to how it handles what you write, which the {privacy} page sets out.":
    "Al crear una cuenta aceptas los {terms} de este servidor y la forma en que trata lo que escribes, descrita en la página de {privacy}.",
  terms: "términos",
  privacy: "privacidad",
  "could not create the account": "no se pudo crear la cuenta",
  "too many people are signing up at once. Try again in a moment": "demasiadas personas están creando una cuenta a la vez. Inténtalo de nuevo en un momento",

  // a forgotten password
  "This server sends no mail, so a reset link has to be handed to you. Ask whoever runs it at {link}: they can write you one from the admin page.":
    "Este servidor no envía correos, así que alguien tiene que darte el enlace para restablecer la contraseña. Pídeselo a quien lo administra, en {link}: puede crearte uno desde la página de administración.",
  "This server sends no mail, so a reset link has to be handed to you. Ask whoever runs it: they can write you one from the admin page.":
    "Este servidor no envía correos, así que alguien tiene que darte el enlace para restablecer la contraseña. Pídeselo a quien lo administra: puede crearte uno desde la página de administración.",
  "Back to log in": "Volver al inicio de sesión",
  "check your inbox": "revisa tu correo",
  "A letter is on its way": "Hay un correo en camino",
  "If {email} has an account here, a link to choose a new password was just sent to it. It works once, for an hour.":
    "Si {email} tiene una cuenta aquí, acabamos de enviarle un enlace para elegir una nueva contraseña. Funciona una sola vez, durante una hora.",
  "Nothing after a few minutes? Look in the spam folder, or {link}.": "¿No llega nada después de unos minutos? Mira en la carpeta de spam, o {link}.",
  "try again": "inténtalo de nuevo",
  "Write the address your account was made with, and a link to choose a new password will go to it.":
    "Escribe la dirección con la que creaste tu cuenta: allí llegará un enlace para elegir una nueva contraseña.",
  "Send the link": "Enviar el enlace",
  "Remembered it? {link}.": "¿Ya la recuerdas? {link}.",
  "A reset link works once, and for a limited time. This one was used already, or has expired.":
    "Un enlace de restablecimiento funciona una sola vez, y durante un tiempo limitado. Este ya se usó, o ha expirado.",
  "Ask for a new one": "Pedir uno nuevo",
  "Choose a new password": "Elige una nueva contraseña",
  "Ciao {name}. Every browser signed in with the old one will be signed out.": "Hola, {name}. Se cerrará la sesión en todos los navegadores que entraron con la contraseña anterior.",
  "And again": "Repítela",
  "the two passwords are not the same": "las dos contraseñas no coinciden",

  // confirming an address
  "It was used already, or it has expired. A new one is a click away, from your workspaces page.":
    "Ya se usó, o ha expirado. Puedes pedir uno nuevo con un clic, desde la página de tus espacios de trabajo.",
  "one more step": "un paso más",
  "Is this address yours?": "¿Esta dirección es tuya?",
  "Confirm it, and this server knows where to reach you if the password is ever lost.":
    "Confírmala, y este servidor sabrá dónde encontrarte si alguna vez pierdes la contraseña.",
  "Yes, confirm it": "Sí, confirmarla",

  // an invite
  "No room yet": "Todavía no hay sitio",
  "{workspace} is full. Your invite still stands: ask {person} to make room, then open this link again.":
    "{workspace} está completo. Tu invitación sigue en pie: pide a {person} que haga sitio y vuelve a abrir este enlace.",
  "This door is closed": "Esta puerta está cerrada",
  "The invite was used, revoked, or has expired. Ask whoever sent it for a new one.":
    "La invitación ya se usó, se revocó o ha expirado. Pide una nueva a quien te la envió.",
  "{person} invites you to": "{person} te invita a",
  "You would join as {role}, and see the rooms you are let into.": "Entrarías como {role}, y verías las salas a las que te dejen entrar.",
  "You would join as {role}.": "Entrarías como {role}.",
  "Walk in as {name}": "Entrar como {name}",
  "I have one": "Ya tengo una",

  // the list of workspaces
  "Address confirmed.": "Dirección confirmada.",
  "Confirm your address.": "Confirma tu dirección.",
  "A letter went to {email} with a link: it is how you get back in if the password is lost, and it is asked before you open a workspace.":
    "Enviamos a {email} un correo con un enlace: sirve para volver a entrar si pierdes la contraseña, y la confirmación se pide antes de abrir un espacio de trabajo.",
  "A letter went to {email} with a link: it is how you get back in if the password is lost.":
    "Enviamos a {email} un correo con un enlace: sirve para volver a entrar si pierdes la contraseña.",
  "Sent again: look in the spam folder too.": "Enviado de nuevo: mira también en la carpeta de spam.",
  "Send it again": "Enviarlo de nuevo",
  "wrong address?": "¿dirección equivocada?",
  "You are not in a workspace yet.": "Todavía no formas parte de ningún espacio de trabajo.",
  "Open one below, or follow an invite link somebody sent you.": "Crea uno aquí abajo, o sigue un enlace de invitación que te hayan enviado.",
  "Follow an invite link somebody sent you.": "Sigue un enlace de invitación que te hayan enviado.",
  "Open a new one": "Crear uno nuevo",
  "A workspace is a square of your own: you own it, you invite who walks in, and you can take it with you or close it.":
    "Un espacio de trabajo es una plaza propia: es tuya, tú invitas a quien entra, y puedes llevártela o cerrarla.",
  Address: "Dirección",
  "2 to 39 characters: letters, digits and dashes": "De 2 a 39 caracteres: letras, dígitos y guiones",
  Open: "Crear",
  "Opening a workspace: {why}.": "Crear un espacio de trabajo: {why}.",
  "the letter could not be sent": "no se pudo enviar el correo",
  "could not create the workspace": "no se pudo crear el espacio de trabajo",

  // the page nobody finds, and the one that broke
  "No such street": "Esta calle no existe",
  "This address leads nowhere on the square. It may have been a room that closed, or a link somebody mistyped.":
    "Esta dirección no lleva a ninguna parte de la plaza. Quizá era una sala que se cerró, o un enlace mal escrito.",
  "The bell cracked": "Se agrietó la campana",
  "Something failed on our side while answering. Nothing you wrote was lost by reloading; try again in a moment.":
    "Algo falló de nuestro lado al responder. Al recargar no se pierde nada de lo que escribiste; inténtalo de nuevo en un momento.",

  // you: the face and the name
  "Your face": "Tu cara",
  "uploading…": "subiendo…",
  "Change the picture": "Cambiar la imagen",
  "Upload a picture": "Subir una imagen",
  "remove it": "quitarla",
  "A png, jpeg, webp or gif up to 4 MB. Without one you keep your maiolica tile.":
    "Un png, jpeg, webp o gif de hasta 4 MB. Si no subes ninguna, conservas tu azulejo de mayólica.",
  "a picture may weigh up to 4 MB": "una imagen puede ocupar hasta 4 MB",
  "that picture could not be saved": "no se pudo guardar esa imagen",
  "How people see you": "Cómo te ven los demás",
  Status: "Estado",
  "Pick a status emoji": "Elige un emoji para tu estado",
  "At lunch, back at three": "Comiendo, vuelvo a las tres",
  "Status text": "Texto del estado",
  clear: "quitar",
  "It stays": "Se mantiene",
  "until you change it": "hasta que lo cambies",
  "for half an hour": "durante media hora",
  "for an hour": "durante una hora",
  "for four hours": "durante cuatro horas",
  "for a day": "durante un día",
  "for a week": "durante una semana",
  "this one ends by itself": "este termina solo",
  "About you": "Sobre ti",
  "What you do, where you are, what to ask you about": "A qué te dedicas, dónde estás, qué se te puede preguntar",
  "Your username is @{username}. It is how people mention you, and it does not change.":
    "Tu nombre de usuario es @{username}. Así te mencionan los demás, y no cambia.",
  "Saved. Everyone sees it now.": "Guardado. Ahora lo ve todo el mundo.",
  Save: "Guardar",
  "Saved.": "Guardado.",

  // you: the address and the password
  "Email address": "Dirección de correo",
  confirmed: "confirmada",
  "not confirmed": "sin confirmar",
  "Nobody in your workspaces sees it.": "Nadie la ve en tus espacios de trabajo.",
  "It is where a password reset goes.": "Ahí llega el enlace para restablecer la contraseña.",
  "This server sends no mail: it is how whoever runs it knows the account is yours.":
    "Este servidor no envía correos: la dirección le sirve a quien lo administra para saber que la cuenta es tuya.",
  "Send the confirmation again": "Enviar de nuevo la confirmación",
  "Sent. Look in the spam folder too.": "Enviada. Mira también en la carpeta de spam.",
  "Change it": "Cambiarla",
  "New address": "Nueva dirección",
  "Change the address": "Cambiar la dirección",
  "Changed. A letter went to the new address to confirm it.": "Cambiada. Enviamos un correo a la nueva dirección para confirmarla.",
  "Changed.": "Cambiada.",
  "Current password": "Contraseña actual",
  "New password, again": "Nueva contraseña, otra vez",
  "Changed. Every other browser was signed out.": "Cambiada. Se cerró la sesión en todos los demás navegadores.",
  "the two new passwords are not the same": "las dos contraseñas nuevas no coinciden",

  // you: this browser, and the others
  "This browser, and the others": "Este navegador, y los demás",
  Notifications: "Notificaciones",
  "When somebody mentions you or writes to you face to face and you are not looking: with a tab in the background, and with every tab closed, on this device. What is sent is sealed for this browser alone.":
    "Cuando alguien te menciona o te escribe en una conversación directa y no estás mirando: con una pestaña en segundo plano, y con todas las pestañas cerradas, en este dispositivo. Lo que se envía va cifrado solo para este navegador.",
  "this browser has no notifications": "este navegador no admite notificaciones",
  "the browser said no: allow notifications for this site to switch them on": "el navegador dijo que no: permite las notificaciones de este sitio para activarlas",
  "On while a tab is open. With every tab closed: {why}.": "Activadas mientras haya una pestaña abierta. Con todas las pestañas cerradas: {why}.",
  "this browser cannot be reached while it is closed": "no se puede llegar a este navegador mientras está cerrado",
  "this server cannot reach closed browsers right now": "ahora mismo este servidor no puede llegar a los navegadores cerrados",
  "the browser did not let itself be subscribed": "el navegador no aceptó la suscripción",
  "A letter when you are away": "Un correo cuando no estás",
  "When somebody mentions you or writes to you and you are not here, an email goes to {email}. One per room every quarter of an hour, at most.":
    "Cuando alguien te menciona o te escribe y no estás aquí, se envía un correo a {email}. Como máximo, uno por sala cada cuarto de hora.",
  "When somebody mentions you or writes to you and you are not here. It needs a confirmed address: confirm yours above.":
    "Cuando alguien te menciona o te escribe y no estás aquí. Hace falta una dirección confirmada: confirma la tuya más arriba.",
  "A letter a day about what waits": "Un correo al día sobre lo que te espera",
  "Once a day at most, and only when something is unread: how much, in which rooms, and the way there. Nothing of what was said is in the letter.":
    "Como máximo una vez al día, y solo si hay algo sin leer: cuánto, en qué salas y cómo llegar. En el correo no hay nada de lo que se dijo.",
  "Once a day at most, when something is unread. It needs a confirmed address: confirm yours above.":
    "Como máximo una vez al día, si hay algo sin leer. Hace falta una dirección confirmada: confirma la tuya más arriba.",
  "Not to be rung": "No molestar",
  "Between these hours, every day, nothing rings and no letter is written: what is said is still counted and waits for you. The hours are read on the clock of the place you name.":
    "Entre estas horas, todos los días, nada suena y no se envía ningún correo: lo que se diga se sigue contando y te espera. Las horas se leen en el reloj del lugar que indiques.",
  From: "Desde",
  To: "Hasta",
  "Where you are": "Dónde estás",
  "And right now": "Y ahora mismo",
  "ring again": "volver a sonar",
  "ring as usual": "sonar como siempre",
  "quiet for an hour": "silencio durante una hora",
  "quiet for two hours": "silencio durante dos horas",
  "quiet for eight hours": "silencio durante ocho horas",
  "quiet for a day": "silencio durante un día",
  "You asked for quiet, and it is on now.": "Pediste silencio, y ahora está activado.",
  "The language piazza speaks to you in. What people write is theirs, in theirs.":
    "El idioma en que piazza te habla. Lo que escriben los demás se queda en su idioma.",
  "as your browser asks": "el que pida tu navegador",
  "The hour of the square": "La hora de la plaza",
  "It follows the clock on your wall, unless you would rather it always be one hour.":
    "Sigue la hora de tu reloj, a menos que prefieras que sea siempre la misma.",
  "Signed in somewhere you should not be?": "¿Tienes una sesión abierta donde no deberías?",
  "Sign every other browser out. This one stays.": "Cierra la sesión en todos los demás navegadores. Este se queda.",
  "Done. Only this browser is signed in.": "Hecho. Solo este navegador tiene la sesión iniciada.",
  "Sign the others out": "Cerrar sesión en los demás",

  // you: the second step, and where you are signed in
  "A second step at sign-in": "Segundo paso al iniciar sesión",
  "It is on. These ten codes are for the day the phone is not with you: each signs you in once, in place of the app's digits. Keep them somewhere that is not this computer. They are shown now and never again.":
    "Está activado. Estos diez códigos son para el día en que no tengas el teléfono contigo: cada uno te permite iniciar sesión una vez, en lugar de los dígitos de la aplicación. Guárdalos en un lugar que no sea este equipo. Se muestran ahora y nunca más.",
  "Recovery codes": "Códigos de recuperación",
  "I have kept them": "Ya los tengo guardados",
  "On: after your password, the six digits your authenticator app shows are asked. Turning it off takes your password.":
    "Activado: después de tu contraseña se piden los seis dígitos que muestra tu aplicación de autenticación. Para desactivarlo hace falta tu contraseña.",
  "Turn it off": "Desactivarlo",
  "In your authenticator app, add an account by scanning this code, by {link}, or by typing this key:":
    "En tu aplicación de autenticación, añade una cuenta escaneando este código, con {link}, o escribiendo esta clave:",
  "QR code to scan with your authenticator app": "Código QR para escanear con tu aplicación de autenticación",
  "This server asks for it: once it is off, you set it up again before anything else opens.":
    "Este servidor lo exige: si lo desactivas, tendrás que configurarlo de nuevo antes de poder hacer nada más.",
  "Set up your second step": "Configura tu segundo paso",
  "This server asks every account for a second step at sign-in. Set yours up to go on: until then, nothing else here opens.":
    "Este servidor pide a todas las cuentas un segundo paso al iniciar sesión. Configura el tuyo para continuar: hasta entonces, aquí no se abre nada más.",
  "This server asks its admins for a second step at sign-in. Set yours up to go on: until then, nothing else here opens.":
    "Este servidor pide a sus administradores un segundo paso al iniciar sesión. Configura el tuyo para continuar: hasta entonces, aquí no se abre nada más.",
  "this link": "este enlace",
  "The six digits it shows now": "Los seis dígitos que muestra ahora",
  "Turn it on": "Activarlo",
  "Other browsers you are signed in with will be signed out.": "Se cerrará la sesión en los demás navegadores en los que la tengas iniciada.",
  "Off: your password alone signs you in. With a second step, whoever learns the password still needs your phone. It works with any authenticator app.":
    "Desactivado: basta tu contraseña para iniciar sesión. Con un segundo paso, quien descubra la contraseña sigue necesitando tu teléfono. Funciona con cualquier aplicación de autenticación.",
  "Set it up": "Configurarlo",
  "{browser} on {system}": "{browser} en {system}",
  "a browser that does not say": "un navegador que no se identifica",
  "Where you are signed in": "Dónde tienes la sesión iniciada",
  "this one": "este",
  "signed in {when}": "inicio de sesión: {when}",
  "last here {when}": "última visita: {when}",
  "yes, sign it out": "sí, cerrar su sesión",
  "sign it out": "cerrar su sesión",

  // you: your data
  "Your data": "Tus datos",
  "Take a copy": "Descargar una copia",
  "Your profile, the workspaces you are in and every message you wrote, as one JSON file.":
    "Tu perfil, los espacios de trabajo en los que estás y todos los mensajes que escribiste, en un solo archivo JSON.",
  Download: "Descargar",
  "Delete your account": "Eliminar tu cuenta",
  'Your account, your profile and your place in every workspace go, and so do the workspaces only you are in. What you said in rooms other people still read stays, signed "deleted user". There is no undo.':
    "Desaparecen tu cuenta, tu perfil y tu lugar en cada espacio de trabajo, y también los espacios de trabajo en los que solo estás tú. Lo que dijiste en salas que otras personas siguen leyendo se queda, firmado «deleted user». No se puede deshacer.",
  "I want to delete it": "Quiero eliminarla",
  'Type "delete" to confirm': "Escribe «delete» para confirmar",
  'type "delete" to confirm': "escribe «delete» para confirmar",
  "Delete my account for good": "Eliminar mi cuenta para siempre",

  // the instance's admin page
  "this instance": "esta instancia",
  people: "personas",
  workspaces: "espacios de trabajo",
  messages: "mensajes",
  files: "archivos",
  "Accounts: {state}": "Creación de cuentas: {state}",
  "anybody may create one": "abierta a cualquiera",
  "by invite link only": "solo con enlace de invitación",
  closed: "cerrada",
  "Mail: {state}": "Envío de correo: {state}",
  on: "activado",
  "off - resets are handed over as links, from this page": "desactivado: los restablecimientos se entregan en mano como enlaces, desde esta página",
  "Attempt limits: {state}": "Límite de intentos: {state}",
  "off - switch RATE_LIMITS back on before anybody else can reach this server":
    "desactivado: vuelve a activar RATE_LIMITS antes de que nadie más pueda llegar a este servidor",
  "Suspended accounts: {n}": "Cuentas suspendidas: {n}",
  "Second step at sign-in: {state}": "Segundo paso al iniciar sesión: {state}",
  "asked of every account": "se pide a todas las cuentas",
  "asked of instance admins": "se pide a los administradores de la instancia",
  "each account decides for itself": "cada cuenta decide por sí misma",
  "accounts without one: {n}": "cuentas que no lo tienen: {n}",
  "After {sso}: {state}": "Después de {sso}: {state}",
  "piazza asks for its own second step too": "piazza pide también su propio segundo paso",
  "the second step is left to the sign-in service: piazza asks for none":
    "el segundo paso se deja al servicio de inicio de sesión: piazza no pide ninguno",
  "A reset link for @{username}.": "Un enlace de restablecimiento para @{username}.",
  "Hand it over yourself: it works once, for a day, and whoever holds it sets the password.":
    "Entrégalo tú: funciona una sola vez, durante un día, y quien lo tenga establece la contraseña.",
  "Reset link": "Enlace de restablecimiento",
  "What to look at": "Qué mirar",
  People: "Personas",
  "What was done": "Qué se hizo",
  "Nothing earlier.": "Nada anterior.",
  "Nothing has been done from this page yet.": "Todavía no se ha hecho nada desde esta página.",
  "What admins did from this page, newest first. Actions are recorded, never what anybody said.":
    "Lo que hicieron los administradores desde esta página, de lo más reciente a lo más antiguo. Se registran las acciones, nunca lo que alguien dijo.",
  Earlier: "Anteriores",
  "A name, a username or an address": "Un nombre, un nombre de usuario o una dirección",
  "A name or an address": "Un nombre o una dirección",
  Find: "Buscar",
  "Nothing by that name.": "Nada con ese nombre.",
  "{shown} earlier, of {total}.": "{shown} anteriores, de {total}.",
  "The latest {shown} of {total}.": "Lo más reciente: {shown} de {total}.",
  "{total} in all.": "{total} en total.",
  "(you)": "(tú)",
  suspended: "cuenta suspendida",
  "(not confirmed)": "(sin confirmar)",
  "since {when}": "desde el {when}",
  "1 workspace": "1 espacio de trabajo",
  "{n} workspaces": "{n} espacios de trabajo",
  "1 message": "1 mensaje",
  "{n} messages": "{n} mensajes",
  "reset link": "enlace de restablecimiento",
  "yes, remove admin": "sí, quitar como administrador",
  "yes, make admin": "sí, hacer administrador",
  "remove admin": "quitar como administrador",
  "make admin": "hacer administrador",
  "let back in": "readmitir",
  "yes, suspend": "sí, suspender",
  suspend: "suspender",
  "yes: they lost the phone and the codes": "sí: perdió el teléfono y los códigos",
  "second step off": "desactivar segundo paso",
  "yes, delete the account": "sí, eliminar la cuenta",
  delete: "eliminar",
  "owned by {owners}": "propiedad de {owners}",
  "owned by nobody": "sin propietario",
  "{n} people": "{n} personas",
  "{size} of files": "{size} en archivos",
  "last word {when}": "último mensaje: {when}",
  "silent so far": "en silencio hasta ahora",
  "yes, delete it and its files": "sí, eliminarlo con sus archivos",
  "Suspended: signed out everywhere, and kept out.": "Cuenta suspendida: sesión cerrada en todas partes, y sin acceso.",
  "Let back in.": "Acceso restablecido.",
  "They are an instance admin now.": "Ahora administra la instancia.",
  "No longer an instance admin.": "Ya no administra la instancia.",
  "Their second step is off: the password alone signs them in, until they set it up again.":
    "Su segundo paso está desactivado: basta la contraseña para iniciar sesión, hasta que lo configure de nuevo.",
  "Account deleted.": "Cuenta eliminada.",
  "Workspace deleted, with its rooms and files.": "Espacio de trabajo eliminado, con sus salas y archivos.",

  // a guest's invite, with a last day
  "You would join as {role} until {date}, and see the rooms you are let into.":
    "Entrarías como {role} hasta el {date}, y verías las salas a las que te den acceso.",
};

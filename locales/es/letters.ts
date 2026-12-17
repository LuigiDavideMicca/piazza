// Spanish: what piazza writes to somebody away from the page - its letters, and what it tells a closed browser
export const letters: Record<string, string> = {
  // a forgotten password
  "Reset your piazza password": "Restablece tu contraseña de piazza",
  "Ciao {name},": "Hola, {name}:",
  "somebody, hopefully you, asked to reset the password of your piazza account. Choose a new one here:":
    "Alguien, esperamos que tú, ha pedido restablecer la contraseña de tu cuenta de piazza. Elige una nueva aquí:",
  "The link works once, for an hour. If it was not you, ignore this letter: the password stays as it is.":
    "El enlace funciona una sola vez, durante una hora. Si no has sido tú, ignora este correo: la contraseña se queda como está.",

  // confirming an address
  "Confirm your address on piazza": "Confirma tu dirección en piazza",
  "confirm that this address is yours by opening this link:": "Confirma que esta dirección es tuya abriendo este enlace:",
  "It works for three days. If you did not create an account on piazza, ignore this letter: nothing happens without the link.":
    "Funciona durante tres días. Si no has creado una cuenta en piazza, ignora este correo: sin el enlace no pasa nada.",

  // an invite
  "{by} invites you to join {workspace}, a workspace on piazza, as {role}.":
    "{by} te invita a unirte a {workspace}, un espacio de trabajo en piazza, como {role}.",
  "{by} invites you to join {workspace}, a workspace on piazza, as {role} until {date}.":
    "{by} te invita a unirte a {workspace}, un espacio de trabajo en piazza, como {role} hasta el {date}.",
  "{by} invites you to {workspace} on piazza": "{by} te invita a {workspace} en piazza",
  "Walk in through this link:": "Entra por este enlace:",
  "It opens the door once, until {date}. If you do not know {by}, ignore this letter.":
    "Abre la puerta una sola vez, hasta el {date}. Si no conoces a {by}, ignora este correo.",

  // somebody named you, or wrote to you, while you were away
  "(a file)": "(un archivo)",
  "{name} mentioned you in #{room}": "{name} te ha mencionado en #{room}",
  "{name}, in #{room}:": "{name}, en #{room}:",
  "{name}, in a conversation with you:": "{name}, en una conversación contigo:",
  "Read it and answer:": "Léelo y responde:",
  "You are getting this because you were not around when it was said. One letter per room every quarter of an hour, at most.":
    "Recibes este correo porque no estabas cuando se escribió. Como máximo, un correo por sala cada cuarto de hora.",
  "To stop them: {link}": "Para dejar de recibirlos: {link}",
  "a conversation with you": "una conversación contigo",

  // a letter a day about what waits
  "1 message is waiting for you": "Te espera 1 mensaje",
  "{n} messages are waiting for you": "Te esperan {n} mensajes",
  "Since the last letter, in the rooms you read:": "Desde el último correo, en tus salas:",
  "One letter a day at most, and none when nothing waits. To stop them: {link}":
    "Como máximo un correo al día, y ninguno si no hay nada esperándote. Para dejar de recibirlos: {link}",
  "{name} in #{room}": "{name} en #{room}",

  // a call, a reminder
  "Open piazza to answer": "Abre piazza para responder",
  "About a message you asked to be reminded of": "Sobre un mensaje del que pediste un recordatorio",
  Reminder: "Recordatorio",

  // a date, as a letter writes it
  "{d} {month} {y}": "{d} de {month} de {y}",
  January: "enero",
  February: "febrero",
  March: "marzo",
  April: "abril",
  May: "mayo",
  June: "junio",
  July: "julio",
  August: "agosto",
  September: "septiembre",
  October: "octubre",
  November: "noviembre",
  December: "diciembre",

  // the language, in your settings
  "Its letters, and what it tells a closed browser, are written in it too.":
    "Sus correos, y los avisos que llegan con el navegador cerrado, también se escriben en este idioma.",

  // claiming what an import kept
  "What {name} wrote in {workspace} before it came to piazza is waiting for you there, under your name.": "Lo que {name} escribió en {workspace} antes de llegar a piazza te espera allí, con tu nombre.",
};

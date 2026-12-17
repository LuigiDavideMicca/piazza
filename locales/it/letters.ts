// Italian: what piazza writes to somebody away from the page - its letters, and what it tells a closed browser
export const letters: Record<string, string> = {
  // a forgotten password
  "Reset your piazza password": "Reimposta la tua password di piazza",
  "Ciao {name},": "Ciao {name},",
  "somebody, hopefully you, asked to reset the password of your piazza account. Choose a new one here:":
    "qualcuno, speriamo tu, ha chiesto di reimpostare la password del tuo account piazza. Scegline una nuova qui:",
  "The link works once, for an hour. If it was not you, ignore this letter: the password stays as it is.":
    "Il link funziona una volta sola, per un'ora. Se non l'hai chiesto tu, ignora questa email: la password resta com'è.",

  // confirming an address
  "Confirm your address on piazza": "Conferma il tuo indirizzo su piazza",
  "confirm that this address is yours by opening this link:": "conferma che questo indirizzo è tuo aprendo questo link:",
  "It works for three days. If you did not create an account on piazza, ignore this letter: nothing happens without the link.":
    "Funziona per tre giorni. Se non hai creato un account su piazza, ignora questa email: senza il link non succede nulla.",

  // an invite
  "{by} invites you to join {workspace}, a workspace on piazza, as {role}.":
    "{by} ti invita a entrare in {workspace}, un'area di lavoro su piazza, come {role}.",
  "{by} invites you to join {workspace}, a workspace on piazza, as {role} until {date}.":
    "{by} ti invita a entrare in {workspace}, un'area di lavoro su piazza, come {role} fino al giorno {date}.",
  "{by} invites you to {workspace} on piazza": "{by} ti invita in {workspace} su piazza",
  "Walk in through this link:": "Entra da questo link:",
  "It opens the door once, until {date}. If you do not know {by}, ignore this letter.":
    "Apre la porta una volta sola, fino al giorno {date}. Se non conosci {by}, ignora questa email.",

  // somebody wrote while you were away
  "(a file)": "(un file)",
  "{name} mentioned you in #{room}": "{name} ti ha menzionato in #{room}",
  "{name}, in #{room}:": "{name}, in #{room}:",
  "{name}, in a conversation with you:": "{name}, in una conversazione con te:",
  "Read it and answer:": "Leggi e rispondi:",
  "You are getting this because you were not around when it was said. One letter per room every quarter of an hour, at most.":
    "Ricevi questa email perché non c'eri quando è stato scritto. Al massimo un'email per stanza ogni quarto d'ora.",
  "To stop them: {link}": "Per non riceverle più: {link}",
  "a conversation with you": "una conversazione con te",

  // a letter a day about what waits
  "1 message is waiting for you": "Ti aspetta 1 messaggio",
  "{n} messages are waiting for you": "Ti aspettano {n} messaggi",
  "Since the last letter, in the rooms you read:": "Dall'ultima email, nelle stanze che leggi:",
  "One letter a day at most, and none when nothing waits. To stop them: {link}":
    "Al massimo un'email al giorno, e nessuna quando non c'è niente che ti aspetta. Per non riceverle più: {link}",

  // what a closed browser is told
  "{name} in #{room}": "{name} in #{room}",
  "Open piazza to answer": "Apri piazza per rispondere",
  "About a message you asked to be reminded of": "Il promemoria che hai chiesto per un messaggio",
  Reminder: "Promemoria",

  // a date
  "{d} {month} {y}": "{d} {month} {y}",
  January: "gennaio",
  February: "febbraio",
  March: "marzo",
  April: "aprile",
  May: "maggio",
  June: "giugno",
  July: "luglio",
  August: "agosto",
  September: "settembre",
  October: "ottobre",
  November: "novembre",
  December: "dicembre",

  // the settings page
  "Its letters, and what it tells a closed browser, are written in it too.":
    "Anche le email e le notifiche che arrivano a browser chiuso sono scritte in questa lingua.",

  // claiming what an import kept
  "What {name} wrote in {workspace} before it came to piazza is waiting for you there, under your name.": "Ciò che {name} ha scritto in {workspace} prima del passaggio a piazza ti aspetta lì, a tuo nome.",
};

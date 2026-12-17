// German: what piazza writes to somebody away from the page - its letters, and what it tells a closed browser
export const letters: Record<string, string> = {
  // a forgotten password
  "Reset your piazza password": "Dein piazza-Passwort zurücksetzen",
  "Ciao {name},": "Hallo {name},",
  "somebody, hopefully you, asked to reset the password of your piazza account. Choose a new one here:":
    "jemand, hoffentlich du, hat darum gebeten, das Passwort deines piazza-Kontos zurückzusetzen. Hier kannst du ein neues wählen:",
  "The link works once, for an hour. If it was not you, ignore this letter: the password stays as it is.":
    "Der Link gilt eine Stunde lang und nur einmal. Wenn du es nicht warst, ignoriere diese E-Mail: Das Passwort bleibt, wie es ist.",

  // confirming an address
  "Confirm your address on piazza": "Bestätige deine E-Mail-Adresse auf piazza",
  "confirm that this address is yours by opening this link:": "bestätige, dass diese Adresse dir gehört, indem du diesen Link öffnest:",
  "It works for three days. If you did not create an account on piazza, ignore this letter: nothing happens without the link.":
    "Er gilt drei Tage lang. Wenn du kein Konto auf piazza angelegt hast, ignoriere diese E-Mail: Ohne den Link passiert nichts.",

  // an invite
  "{by} invites you to join {workspace}, a workspace on piazza, as {role}.":
    "{by} lädt dich als {role} in {workspace} ein, einen Workspace auf piazza.",
  "{by} invites you to join {workspace}, a workspace on piazza, as {role} until {date}.":
    "{by} lädt dich als {role} in {workspace} ein, einen Workspace auf piazza – befristet bis zum {date}.",
  "{by} invites you to {workspace} on piazza": "{by} lädt dich in {workspace} auf piazza ein",
  "Walk in through this link:": "Komm über diesen Link herein:",
  "It opens the door once, until {date}. If you do not know {by}, ignore this letter.":
    "Er öffnet die Tür ein einziges Mal und gilt bis zum {date}. Wenn du {by} nicht kennst, ignoriere diese E-Mail.",

  // somebody wrote while you were away
  "(a file)": "(eine Datei)",
  "{name} mentioned you in #{room}": "{name} hat dich in #{room} erwähnt",
  "{name}, in #{room}:": "{name}, in #{room}:",
  "{name}, in a conversation with you:": "{name}, in einer Unterhaltung mit dir:",
  "Read it and answer:": "Hier lesen und antworten:",
  "You are getting this because you were not around when it was said. One letter per room every quarter of an hour, at most.":
    "Du bekommst diese E-Mail, weil du nicht da warst, als es geschrieben wurde. Höchstens eine E-Mail pro Raum und Viertelstunde.",
  "To stop them: {link}": "Abbestellen: {link}",
  "a conversation with you": "Unterhaltung mit dir",

  // a letter a day about what waits
  "1 message is waiting for you": "1 Nachricht wartet auf dich",
  "{n} messages are waiting for you": "{n} Nachrichten warten auf dich",
  "Since the last letter, in the rooms you read:": "Seit der letzten E-Mail, in den Räumen, die du liest:",
  "One letter a day at most, and none when nothing waits. To stop them: {link}":
    "Höchstens eine E-Mail am Tag, und keine, wenn nichts wartet. Abbestellen: {link}",

  // what a closed browser is told
  "{name} in #{room}": "{name} in #{room}",
  "Open piazza to answer": "Öffne piazza, um zu antworten",
  "About a message you asked to be reminded of": "Zu einer Nachricht, an die du erinnert werden wolltest",
  Reminder: "Erinnerung",

  // a date
  "{d} {month} {y}": "{d}. {month} {y}",
  January: "Januar",
  February: "Februar",
  March: "März",
  April: "April",
  May: "Mai",
  June: "Juni",
  July: "Juli",
  August: "August",
  September: "September",
  October: "Oktober",
  November: "November",
  December: "Dezember",

  // the settings page
  "Its letters, and what it tells a closed browser, are written in it too.":
    "Auch die E-Mails und die Benachrichtigungen bei geschlossenem Browser kommen in dieser Sprache.",

  // claiming what an import kept
  "What {name} wrote in {workspace} before it came to piazza is waiting for you there, under your name.": "Was {name} in {workspace} geschrieben hat, bevor der Workspace zu piazza kam, wartet dort unter deinem Namen auf dich.",
};

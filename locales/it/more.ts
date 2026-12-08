// Italian: the sections of the sidebar, drafts that follow a person to their other devices, and the statistics of a workspace
export const more: Record<string, string> = {
  // refusals
  "a section's name is 1 to 40 characters": "il nome di una sezione può avere da 1 a 40 caratteri",
  "up to 50 sections in a workspace": "al massimo 50 sezioni in un'area di lavoro",
  "you have a section by that name already": "hai già una sezione con questo nome",
  "could not read your sections": "non è stato possibile leggere le tue sezioni",
  "no such section": "questa sezione non esiste",
  "could not read the draft": "non è stato possibile leggere la bozza",
  "could not save the draft": "non è stato possibile salvare la bozza",
  "you keep your drafts on this device only: Settings says so": "le tue impostazioni dicono di tenere le bozze solo su questo dispositivo",
  "thread must be a number": "il thread deve essere un numero",
  "the message answered is not in this room": "il messaggio a cui rispondi non è in questa stanza",
  "could not read the statistics": "non è stato possibile leggere le statistiche",
  '"day" or "week"': '"day" o "week"',
  '"periods" or "rooms"': '"periods" o "rooms"',
  "a day written as 2026-12-31": "una data nel formato 2026-12-31",
  "a range of up to two years, its first day before its last": "un intervallo di due anni al massimo, con il primo giorno prima dell'ultimo",

  // the sections of the sidebar
  "Name of the section": "Nome della sezione",
  "Options of the section {section}": "Opzioni della sezione {section}",
  "Move up": "Sposta su",
  "Move down": "Sposta giù",
  "yes, delete it: its rooms go back where they were": "sì, eliminala: le sue stanze tornano dov'erano",
  "Delete the section": "Elimina la sezione",
  "Drag a room here, or move it from its header.": "Trascina qui una stanza, o spostala dalla sua intestazione.",
  "Move a room here from its header.": "Sposta qui una stanza dalla sua intestazione.",
  "Name of the new section": "Nome della nuova sezione",
  "New section": "Nuova sezione",
  "Clients, Team…": "Clienti, Team…",
  Cancel: "Annulla",
  "The section of your sidebar {room} is in": "La sezione della tua barra laterale in cui si trova {room}",
  "in no section": "in nessuna sezione",

  // drafts
  "Keep drafts on this device only": "Tieni le bozze solo su questo dispositivo",
  "What you start writing stays in the browser you write it in, and nowhere else. Another device does not see it.":
    "Quello che inizi a scrivere resta nel browser in cui lo scrivi, e da nessun'altra parte. Un altro dispositivo non lo vede.",
  "What you start writing is kept for you on this server, so that you can finish it on another device. Only you can read it; it goes when you send it, and after {n} days untouched.":
    "Quello che inizi a scrivere viene conservato per te su questo server, così puoi finirlo su un altro dispositivo. Solo tu puoi leggerlo; sparisce quando lo invii, e dopo {n} giorni senza modifiche.",
  "Your profile, the workspaces you are in, every message you wrote, the sections of your sidebar and your drafts, as one JSON file.":
    "Il tuo profilo, le aree di lavoro in cui sei, ogni messaggio che hai scritto, le sezioni della tua barra laterale e le tue bozze, in un unico file JSON.",

  // statistics
  Statistics: "Statistiche",
  "How {workspace} is used, in counts: what was written and sent, by how many people, and how it grows.":
    "Come viene usata {workspace}, in numeri: cosa è stato scritto e inviato, da quante persone, e come cresce.",
  "{title}: {last} at the end of the range, at most {most}.": "{title}: {last} alla fine dell'intervallo, al massimo {most}.",
  "{title}: {sum} over {n} periods, at most {most} in one.": "{title}: {sum} in {n} periodi, al massimo {most} in un periodo.",
  "fewer than {n}": "meno di {n}",
  "Dashed: fewer than {n}, held back so that nobody can be picked out.": "Tratteggiato: meno di {n}, nascosto perché nessuno sia identificabile.",
  "30 days": "30 giorni",
  "90 days": "90 giorni",
  "A year": "Un anno",
  Accounts: "Account",
  "People who wrote": "Persone che hanno scritto",
  "each person once, in however many workspaces": "ogni persona contata una sola volta, anche se è in più aree di lavoro",
  "Files sent": "File inviati",
  "Size of all files sent": "Dimensione di tutti i file inviati",
  "Voice messages": "Messaggi vocali",
  Calls: "Chiamate",
  By: "Per",
  day: "giorno",
  week: "settimana",
  "Counts only: nobody's own messages, no list of who wrote most, nothing that was said. Where fewer than {n} people wrote in a room on a day, nothing of what happened there is shown, and it is left out of every total. Days are in UTC, and counted every hour.":
    "Solo conteggi: nessun messaggio dei singoli, nessuna classifica di chi scrive di più, niente di ciò che è stato detto. Dove meno di {n} persone hanno scritto in una stanza in un giorno, non si vede niente di ciò che vi è successo, ed è escluso da ogni totale. I giorni sono in UTC e i conteggi si aggiornano ogni ora.",
  "Nothing counted in this range yet. The first count is made within an hour of the start.": "Ancora nessun conteggio in questo intervallo. Il primo arriva entro un'ora dall'avvio.",
  "The same numbers as a table": "Gli stessi numeri in una tabella",
  "By {period}": "Per {period}",
  "Week of": "Settimana del",
  Day: "Giorno",
  "New accounts": "Nuovi account",
  Joined: "Entrati",
  "By workspace": "Per area di lavoro",
  "By room": "Per stanza",
  "The workspaces where something was written in the range, the busiest first.": "Le aree di lavoro in cui è stato scritto qualcosa nell'intervallo, prima le più attive.",
  "Public rooms by name. Private rooms are counted together, and so are conversations: none of them is named here.":
    "Le stanze pubbliche per nome. Le stanze private sono contate insieme, e così le conversazioni: nessuna di esse è nominata qui.",
  "Nothing was written in the range.": "Non è stato scritto nulla nell'intervallo.",
  "a room since deleted": "una stanza poi eliminata",
  "Private rooms, together": "Stanze private (tutte insieme)",
  "Conversations, together": "Conversazioni (tutte insieme)",
  "Download as CSV": "Scarica come CSV",
  "The workspaces as CSV": "Le aree di lavoro come CSV",
  "The rooms as CSV": "Le stanze come CSV",

  // the privacy page
  "Your drafts": "Le tue bozze",
  "{label}: what you have started writing in a room or a thread and not sent yet, so that you can finish it on another device: words only, never a file. Only you can read it. It goes when you send it, when you can no longer read the room, and after {n} days untouched. If you choose in your settings to keep drafts on your device only, it never reaches this server.":
    "{label}: quello che hai iniziato a scrivere in una stanza o in un thread e non hai ancora inviato, così puoi finirlo su un altro dispositivo: solo parole, mai un file. Solo tu puoi leggerlo. Sparisce quando lo invii, quando non puoi più leggere la stanza, e dopo {n} giorni senza modifiche. Se nelle impostazioni scegli di tenere le bozze solo sul tuo dispositivo, non arriva mai a questo server.",
  "How you arranged your sidebar": "Come hai organizzato la tua barra laterale",
  "{label}: the sections you made of it and the rooms in each. Only you see them, and they are in your copy of your data.":
    "{label}: le sezioni che ci hai creato e le stanze in ognuna. Le vedi solo tu, e sono nella copia dei tuoi dati.",
  "A copy of a draft is kept on this server too, for your other devices, unless you choose otherwise in your settings; signing out forgets the drafts this browser kept.":
    "Una copia delle bozze viene conservata anche su questo server, per gli altri tuoi dispositivi, a meno che tu non scelga diversamente nelle impostazioni; quando esci, questo browser dimentica le bozze che aveva conservato.",
  "A workspace's owners and admins see statistics of it, which are counts: messages, files, calls and members by day or week, and by public room. They never say who wrote what or how much any one person wrote, and a count among fewer than {n} people is held back, and left out of every total.":
    "I proprietari e gli amministratori di un'area di lavoro ne vedono le statistiche, che sono conteggi: messaggi, file, chiamate e membri per giorno o per settimana, e per stanza pubblica. Non dicono mai chi ha scritto cosa né quanto ha scritto una singola persona, e un conteggio che riguarda meno di {n} persone resta nascosto ed è escluso da ogni totale.",

  // the security log
  "downloaded the statistics": "ha scaricato le statistiche",
};

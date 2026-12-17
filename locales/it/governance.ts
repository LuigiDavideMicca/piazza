// Italian: retention by room and by kind, legal holds, reported messages, tokens of one's own, the server's settings, the accessibility page
export const governance: Record<string, string> = {
  // how long things are kept: the workspace's rules, a room's own, and what saving them would delete
  "Messages in rooms are kept": "I messaggi nelle stanze si conservano",
  "Conversations between people are kept": "Le conversazioni tra persone si conservano",
  "Conversations between people are kept for good.": "Le conversazioni tra persone si conservano per sempre.",
  "Conversations between people are kept {n} days.": "Le conversazioni tra persone si conservano {n} giorni.",
  "as long as the rooms": "quanto le stanze",
  "as long as the message": "quanto il messaggio",
  "Files stay on their messages": "I file restano allegati ai messaggi",
  "Files leave their messages after {n} days.": "I file vengono rimossi dai messaggi dopo {n} giorni.",
  "Voice messages stay": "I messaggi vocali restano",
  "Voice messages leave after {n} days.": "I messaggi vocali spariscono dopo {n} giorni.",
  "Save: what is older goes now and does not come back": "Salva: ciò che è più vecchio sparisce adesso e non torna più",
  "See what this would delete": "Guarda che cosa verrebbe eliminato",
  "Nothing is old enough for these rules yet: saving them deletes nothing now.":
    "Per ora niente è abbastanza vecchio per queste regole: salvarle adesso non elimina nulla.",
  "Saved now, these rules would delete:": "Salvate adesso, queste regole eliminerebbero:",
  "messages in rooms: {n}": "messaggi nelle stanze: {n}",
  "messages between people: {n}": "messaggi tra persone: {n}",
  "files taken off messages that stay: {n}": "file rimossi da messaggi che restano: {n}",
  "voice messages: {n}": "messaggi vocali: {n}",
  "The oldest of them is from {when}.": "Il più vecchio: {when}.",
  "Past their day and kept because they are pinned: {n}.": "Scaduti, ma conservati perché fissati: {n}.",
  "Kept by a legal hold: {n}.": "Trattenuti da un vincolo di conservazione: {n}.",
  "Past its time a message is deleted with its files, for everybody and for good. A pinned message stays: pinning is how something is said to matter past its day. A legal hold suspends all of this for the rooms and the people it names.":
    "Passato il suo tempo un messaggio viene eliminato con i suoi file, per tutti e per sempre. Un messaggio fissato resta: fissarlo è il modo per dire che conta oltre il suo giorno. Un vincolo di conservazione sospende tutto questo per le stanze e le persone che indica.",
  "Rooms with a rule of their own": "Stanze con una regola propria",
  "None: every room follows the workspace.": "Nessuna: ogni stanza segue l'area di lavoro.",
  "Everything said in it is kept.": "Tutto ciò che vi si dice si conserva.",
  "follow the workspace": "segui l'area di lavoro",
  "Its messages are kept": "I suoi messaggi si conservano",
  "yes: what is older in that room goes now and does not come back": "sì: ciò che è più vecchio in quella stanza sparisce adesso e non torna più",
  "Set the room's rule": "Imposta la regola della stanza",
  "On this server a new workspace keeps messages {n} days until its owner decides otherwise.":
    "Su questo server una nuova area di lavoro conserva i messaggi {n} giorni, finché il proprietario non decide diversamente.",

  // legal holds
  "Legal holds": "Vincoli di conservazione",
  "While a hold stands, retention deletes nothing it covers, a message somebody deletes leaves the room and is kept aside for the export, and the room cannot be deleted, and the workspace cannot be closed. A hold keeps: it shows nobody anything they could not read before. Only owners see this list, and setting or releasing a hold is written in the security log.":
    "Finché un vincolo è in vigore, i tempi di conservazione non eliminano nulla di ciò che copre, un messaggio eliminato da qualcuno esce dalla stanza e viene messo da parte per l'esportazione, e non si può eliminare la stanza né chiudere l'area di lavoro. Un vincolo conserva: non mostra a nessuno nulla che non potesse già leggere. Solo i proprietari vedono questo elenco, e ogni vincolo posto o sciolto viene scritto nel registro di sicurezza.",
  "No hold stands.": "Nessun vincolo in vigore.",
  "everything said in {name}": "tutto ciò che è stato detto in {name}",
  "everything {name} wrote": "tutto ciò che ha scritto {name}",
  "set by {who} on {when}": "posto da {who}, {when}",
  "released by {who}": "sciolto da {who}",
  "deleted since and kept aside: {n}": "eliminati da allora e messi da parte: {n}",
  "yes: what it kept aside is destroyed, and retention runs again": "sì: ciò che aveva messo da parte viene distrutto, e i tempi di conservazione tornano a valere",
  "Release": "Sciogli",
  "Hold": "Conserva",
  "what a person wrote": "ciò che ha scritto una persona",
  "Person": "Persona",
  "Why {aside}": "Motivo {aside}",
  "(the matter's name, not its story)": "(il nome della questione, non la sua storia)",
  "Set the hold": "Poni il vincolo",
  "Released holds: {n}": "Vincoli sciolti: {n}",

  // reporting a message, and what the admins do with a report
  "Report to the admins": "Segnala agli amministratori",
  "What is wrong with it": "Che cosa non va",
  "Spam": "Spam",
  "Abuse or harassment": "Abusi o molestie",
  "Against the law": "Contro la legge",
  "Something else": "Altro",
  "In your words {aside}": "Con parole tue {aside}",
  "(a few will do)": "(ne bastano poche)",
  "The admins of this workspace see the message, your name and what you write here. Whoever wrote the message is not told who reported it.":
    "Gli amministratori di quest'area di lavoro vedono il messaggio, il tuo nome e ciò che scrivi qui. A chi ha scritto il messaggio non viene detto chi l'ha segnalato.",
  "If it is against the law, you can also write to whoever runs this server: {contact}.":
    "Se è contro la legge, puoi scrivere anche a chi gestisce questo server: {contact}.",
  "Send the report": "Invia la segnalazione",
  "Reported. An admin will look at it, and you will be told what was decided.":
    "Segnalazione inviata. Un amministratore la esaminerà, e ti verrà comunicato che cosa è stato deciso.",
  "What you reported": "Cosa hai segnalato",
  "You have reported nothing here. To report a message, open its three dots.":
    "Qui non hai segnalato nulla. Per segnalare un messaggio, apri i suoi tre puntini.",
  "A report that was decided is kept for 180 days, then deleted with the copy of the message it held.":
    "Una segnalazione su cui è stato deciso si conserva per 180 giorni, poi viene eliminata insieme alla copia del messaggio che conteneva.",
  "Reports": "Segnalazioni",
  "Waiting": "In attesa",
  "Decided": "Decise",
  "A report shows you the message that was reported, as it was then. What was said around it is shown only where you can read the room already: a report opens no room to anybody.":
    "Una segnalazione ti mostra il messaggio segnalato, così com'era allora. Ciò che è stato detto intorno si vede solo dove puoi già leggere la stanza: una segnalazione non apre nessuna stanza a nessuno.",
  "No report is waiting.": "Nessuna segnalazione in attesa.",
  "No report has been decided yet.": "Nessuna segnalazione è ancora stata decisa.",
  "reported by {who} on {when}": "segnalato da {who}, {when}",
  "a conversation you are in": "una conversazione di cui fai parte",
  "a conversation you are not in": "una conversazione di cui non fai parte",
  "a private room you are not in": "una stanza privata di cui non fai parte",
  "(no words)": "(nessun testo)",
  "The message is no longer in its room.": "Il messaggio non è più nella sua stanza.",
  "What was said around it": "Cosa è stato detto intorno",
  "Open it in its room": "Aprilo nella sua stanza",
  "A word for whoever reported it {aside}": "Una parola per chi l'ha segnalato {aside}",
  "Remove the message": "Rimuovi il messaggio",
  "Resolve": "Risolvi",
  "Dismiss": "Respingi",
  "waiting for an admin": "in attesa di un amministratore",
  "resolved": "risolta",
  "resolved: the message was removed": "risolta: il messaggio è stato rimosso",
  "dismissed: the message was left as it is": "respinta: il messaggio è rimasto com'è",

  // the letter to whoever reported
  "Your report in {workspace} was looked at": "La tua segnalazione in {workspace} è stata esaminata",
  "The message you reported was removed.": "Il messaggio che hai segnalato è stato rimosso.",
  "An admin looked at the message you reported and dealt with it.": "Un amministratore ha esaminato il messaggio che hai segnalato e se n'è occupato.",
  "An admin looked at the message you reported and left it as it is.": "Un amministratore ha esaminato il messaggio che hai segnalato e l'ha lasciato com'è.",
  "What you reported and what was answered: {link}": "Cosa hai segnalato e cosa ti è stato risposto: {link}",

  // tokens of one's own
  "Your tokens": "I tuoi token",
  "A token lets a script of yours read and write in this workspace as you, by sending {header} to the same api this page uses. It opens the rooms you can read and nothing else: no settings, no people, no other workspace. Give it the least it needs and the shortest life that will do.":
    "Un token permette a un tuo script di leggere e scrivere in quest'area di lavoro a nome tuo, inviando {header} alla stessa api che usa questa pagina. Apre le stanze che puoi leggere e nient'altro: niente impostazioni, niente persone, nessun'altra area di lavoro. Dagli solo i permessi che gli servono e la durata più breve possibile.",
  "Personal tokens are switched off on this server: the ones listed open nothing.":
    "Su questo server i token personali sono disattivati: quelli in elenco non aprono nulla.",
  "{name} is made. It is shown now and never again: only a fingerprint of it is kept.":
    "{name} è stato creato. Viene mostrato adesso e mai più: se ne conserva solo un'impronta.",
  "You have no token here.": "Qui non hai nessun token.",
  "What it is for": "A cosa serve",
  "It may": "Può",
  "read": "leggere",
  "write": "scrivere",
  "reads": "legge",
  "writes": "scrive",
  "It lasts": "Dura",
  "Make a token": "Crea un token",
  "runs out on {when}": "scade: {when}",
  "ran out on {when}": "scaduto: {when}",
  "Withdraw": "Ritira",
  "yes: it opens nothing from now": "sì: da adesso non apre più nulla",
  "Everybody's tokens": "I token di tutti",
  "As an owner you see the tokens people made here, never the tokens themselves, and can withdraw any of them. Making, withdrawing and each day's first use are in the security log.":
    "Da proprietario vedi i token che le persone hanno creato qui, mai i token stessi, e puoi ritirarne uno qualsiasi. La creazione, il ritiro e il primo uso di ogni giorno sono nel registro di sicurezza.",
  "Nobody else has a token here.": "Qui nessun altro ha un token.",

  // the server's settings, on the instance's admin page
  "Server settings": "Impostazioni del server",
  "What is decided here holds at once, with no restart, and stands before the same variable in {env}; taken back, {env} holds again. Secrets, the addresses of other services and what guards the door - how people sign in, the second step, how long a browser stays signed in, who the admins are - are not here on purpose: they stay in {env}. Every change is written in the security log.":
    "Ciò che si decide qui vale subito, senza riavvio, e prevale sulla stessa variabile in {env}; se lo ritiri, torna a valere {env}. I segreti, gli indirizzi degli altri servizi e ciò che protegge la porta - come si fa l'accesso, il secondo passaggio, per quanto un browser resta connesso, chi sono gli amministratori - non sono qui di proposito: restano in {env}. Ogni modifica viene scritta nel registro di sicurezza.",
  "Who comes in": "Chi entra",
  "Limits": "Limiti",
  "What is switched on": "Cosa è attivo",
  "What the public pages say": "Cosa dicono le pagine pubbliche",
  "Who may create an account": "Chi può creare un account",
  "Who may open a workspace": "Chi può aprire un'area di lavoro",
  "Who may bring a workspace in from an archive": "Chi può importare un'area di lavoro da un archivio",
  "The most one file may weigh": "Il peso massimo di un singolo file",
  "The most a workspace's files may weigh (0: no limit)": "Il peso massimo dei file di un'area di lavoro (0: nessun limite)",
  "The most workspaces one person may open (0: no limit)": "Il numero massimo di aree di lavoro che una persona può aprire (0: nessun limite)",
  "The most people in one workspace (0: no limit)": "Il numero massimo di persone in un'area di lavoro (0: nessun limite)",
  "The most an archive to import may weigh": "Il peso massimo di un archivio da importare",
  "The longest a voice message may be": "La durata massima di un messaggio vocale",
  "Search inside files": "Ricerca dentro i file",
  "Tokens of a member's own": "Token personali dei membri",
  "Reporting a message to the admins": "Segnalazione dei messaggi agli amministratori",
  "The security log is kept (0: for good)": "Il registro di sicurezza si conserva (0: per sempre)",
  "A draft left untouched is kept": "Una bozza non più modificata si conserva",
  "The smallest count the statistics show as it is": "Il conteggio più piccolo che le statistiche mostrano così com'è",
  "A new workspace keeps its messages (0: for good)": "Una nuova area di lavoro conserva i suoi messaggi (0: per sempre)",
  "Where to write about something against the law: an email address or an https page":
    "Dove scrivere per qualcosa che è contro la legge: un indirizzo email o una pagina https",
  "What the accessibility page says of this server": "Cosa dice di questo server la pagina sull'accessibilità",
  "What is known not to be accessible yet, in a few sentences": "Ciò che si sa non essere ancora accessibile, in poche frasi",
  "anybody": "chiunque",
  "whoever holds an invite": "chi ha un invito",
  "nobody": "nessuno",
  "anybody signed in": "chiunque abbia fatto l'accesso",
  "instance admins only": "solo gli amministratori dell'istanza",
  "whoever may open a workspace": "chi può aprire un'area di lavoro",
  "off": "non attiva",
  "nobody has checked it yet": "nessuno l'ha ancora verificato",
  "partly conforms to WCAG 2.1 AA": "parzialmente conforme a WCAG 2.1 AA",
  "fully conforms to WCAG 2.1 AA": "pienamente conforme a WCAG 2.1 AA",
  "MB": "MB",
  "days": "giorni",
  "seconds": "secondi",
  "nothing": "niente",
  "somebody": "qualcuno",
  "back to .env": "torna a .env",
  "Decided here by {who} on {when}. In .env: {value}.": "Deciso qui da {who}, {when}. In .env: {value}.",
  "As .env says.": "Come dice .env.",

  // the accessibility page
  "Accessibility": "Accessibilità",
  "What this server aims for, where it stands, and whom to tell when something is in your way.":
    "A cosa punta questo server, a che punto è, e a chi dirlo quando qualcosa ti è d'ostacolo.",
  "What it aims for": "A cosa punta",
  "This server runs piazza {version}. piazza is built to be used with a keyboard alone, with a screen reader, at any zoom and with motion reduced, and aims at the Web Content Accessibility Guidelines (WCAG) 2.1, level AA, which is what the European standard EN 301 549 asks of a web application.":
    "Questo server esegue piazza {version}. piazza è costruita per essere usata con la sola tastiera, con un lettore di schermo, a qualsiasi livello di zoom e con le animazioni ridotte, e punta alle Linee guida per l'accessibilità dei contenuti web (WCAG) 2.1, livello AA, cioè a quanto la norma europea EN 301 549 chiede a un'applicazione web.",
  "Where it stands": "A che punto è",
  "{operator} states that this server fully conforms to WCAG 2.1, level AA.":
    "{operator} dichiara che questo server è pienamente conforme alle WCAG 2.1, livello AA.",
  "{operator} states that this server partly conforms to WCAG 2.1, level AA: most of it meets the guidelines, and what is listed below does not yet.":
    "{operator} dichiara che questo server è parzialmente conforme alle WCAG 2.1, livello AA: la maggior parte rispetta le linee guida, e ciò che è elencato qui sotto non ancora.",
  "{operator} has not yet published an assessment of this server against WCAG 2.1. Until there is one, this page claims no level of conformance.":
    "{operator} non ha ancora pubblicato una valutazione di questo server rispetto alle WCAG 2.1. Finché non ce n'è una, questa pagina non dichiara alcun livello di conformità.",
  "What is known not to work yet": "Ciò che si sa che ancora non funziona",
  "Tell us": "Faccelo sapere",
  "If something here cannot be reached, read or done with the tools you use, write to {operator} at {email}: say which page and what you use to browse. You will be answered by a person.":
    "Se qui c'è qualcosa che non riesci a raggiungere, leggere o fare con gli strumenti che usi, scrivi a {operator} all'indirizzo {email}: indica quale pagina e che cosa usi per navigare. Ti risponderà una persona.",
  "If something here cannot be reached, read or done with the tools you use, tell whoever runs this server: say which page and what you use to browse.":
    "Se qui c'è qualcosa che non riesci a raggiungere, leggere o fare con gli strumenti che usi, dillo a chi gestisce questo server: indica quale pagina e che cosa usi per navigare.",
  "A fault in piazza itself, on any server, can also be reported where its {source} is kept.":
    "Un difetto di piazza in sé, su qualsiasi server, si può segnalare anche dove si trova il suo {source}.",
  "If you are not answered": "Se non ricevi risposta",
  "If the answer does not settle it, you may turn to the body that enforces accessibility law in {country}.":
    "Se la risposta non risolve la questione, puoi rivolgerti all'autorità che fa rispettare la legge sull'accessibilità in questo paese: {country}.",
  "If the answer does not settle it, you may turn to the body that enforces accessibility law where this server is run.":
    "Se la risposta non risolve la questione, puoi rivolgerti all'autorità che fa rispettare la legge sull'accessibilità nel paese in cui questo server è gestito.",

  // Privacy and Terms
  "A workspace's owner may set how long things are kept: one time for the rooms, another for a single room, another for conversations face to face, and shorter ones for files and for voice messages. Past its time a message is deleted for everybody, with its files; a pinned message stays. Ask the owners of your workspace what they set.":
    "Il proprietario di un'area di lavoro può stabilire per quanto si conservano le cose: un tempo per le stanze, un altro per una singola stanza, un altro per le conversazioni a tu per tu, e tempi più brevi per i file e per i messaggi vocali. Passato il suo tempo un messaggio viene eliminato per tutti, con i suoi file; un messaggio fissato resta. Chiedi ai proprietari della tua area di lavoro che cosa hanno stabilito.",
  "An owner may also place a legal hold on a room, or on what one person wrote, when the law requires it to be kept - a dispute, an audit, a request from an authority. While the hold stands, nothing it covers is deleted by those times, and a message deleted by hand leaves the room but is kept aside, readable by nobody in the app and included in the owners' export, until the hold is released; it is then destroyed. Only the owners see which holds stand, and placing or releasing one is written in the security log.":
    "Un proprietario può anche porre un vincolo di conservazione su una stanza, o su ciò che una persona ha scritto, quando la legge impone di conservarlo: una controversia, una verifica, la richiesta di un'autorità. Finché il vincolo è in vigore, quei tempi non eliminano nulla di ciò che copre, e un messaggio eliminato a mano esce dalla stanza ma viene messo da parte, non leggibile da nessuno nell'app e incluso nell'esportazione dei proprietari, finché il vincolo non viene sciolto; a quel punto viene distrutto. Solo i proprietari vedono quali vincoli sono in vigore, e ogni vincolo posto o sciolto viene scritto nel registro di sicurezza.",
  "An owner of a workspace can export its rooms, public and private, the private rooms they are not in included: taking an export is written in the security log, where every owner of the workspace reads it. No export holds a conversation face to face: only the people in it read it.":
    "Chi è proprietario di un'area di lavoro può esportarne le stanze, pubbliche e private, comprese le stanze private di cui non fa parte: ogni esportazione viene scritta nel registro di sicurezza, dove la legge ogni proprietario dell'area di lavoro. Nessuna esportazione contiene una conversazione a tu per tu: la leggono solo le persone che vi partecipano.",
  "A message somebody reports is read by the admins and owners of its workspace, as it was when it was reported, even where it was said in a private room or face to face. They are shown that message and nothing else of a place they are not in.":
    "Un messaggio segnalato viene letto dagli amministratori e dai proprietari della sua area di lavoro, così com'era al momento della segnalazione, anche se è stato scritto in una stanza privata o in una conversazione a tu per tu. Vedono quel messaggio e nient'altro di un luogo di cui non fanno parte.",
  "Tokens of your own": "Token personali",
  "{label}, if you make one to run a script as yourself: its name, what it may do, the day it runs out and when it was last used. The token itself is not kept, only a fingerprint of it (SHA-256). An owner of the workspace sees that you have one and can withdraw it.":
    "{label}, se ne crei uno per far girare uno script a nome tuo: il suo nome, che cosa può fare, il giorno in cui scade e quando è stato usato l'ultima volta. Il token in sé non viene conservato, solo una sua impronta (SHA-256). Un proprietario dell'area di lavoro vede che ne hai uno e può ritirarlo.",
  "A message you report": "Un messaggio che segnali",
  "{label}: that you reported it, what kind of thing you said is wrong and what you wrote about it, and a copy of the message as it was then. The admins and owners of the workspace read these; whoever wrote the message is not told who reported it. A report is deleted, with that copy, 180 days after an admin decided it.":
    "{label}: il fatto che l'hai segnalato, che cosa hai indicato che non va e che cosa hai scritto in proposito, e una copia del messaggio com'era allora. Li leggono gli amministratori e i proprietari dell'area di lavoro; a chi ha scritto il messaggio non viene detto chi l'ha segnalato. Una segnalazione viene eliminata, con quella copia, 180 giorni dopo la decisione di un amministratore.",
  "Reporting something": "Segnalare qualcosa",
  "A message that breaks these rules can be reported to the admins of its workspace from the three dots beside it: they look at it, decide, and you are told what they decided.":
    "Un messaggio che viola queste regole si può segnalare agli amministratori della sua area di lavoro dai tre puntini accanto: lo esaminano, decidono, e ti viene comunicato che cosa hanno deciso.",
  "A message that breaks these rules is reported to the admins of its workspace, by writing to them.":
    "Un messaggio che viola queste regole si segnala agli amministratori della sua area di lavoro, scrivendo a loro.",
  "For something on this server that is against the law, anybody - with an account here or without - can write to {contact}. Say where it is (the workspace and the room, or an address), why you believe it is illegal, and how to reach you. A notice is read by a person, answered, and acted on without undue delay; whoever posted what is removed is told why, where that is possible.":
    "Per qualcosa che su questo server è contro la legge, chiunque - con o senza un account qui - può scrivere a {contact}. Indica dove si trova (l'area di lavoro e la stanza, o un indirizzo), perché ritieni che sia illegale, e come contattarti. Una segnalazione viene letta da una persona, riceve risposta e vi si dà seguito senza indebito ritardo; a chi ha pubblicato ciò che viene rimosso si dice il perché, dove è possibile.",

  // the security log and the workspace's record: what follows a person's name
  "Tokens": "Token",
  "Messages deleted by an admin": "Messaggi eliminati da un amministratore",
  "deleted a message": "ha eliminato un messaggio",
  "deleted a message of": "ha eliminato un messaggio di",
  "closed a question of": "ha chiuso una domanda di",
  "changed the room": "ha modificato la stanza",
  "deleted the room": "ha eliminato la stanza",
  "let into a private room": "ha fatto entrare in una stanza privata",
  "took out of a room": "ha tolto da una stanza",
  "set a legal hold on": "ha posto un vincolo di conservazione su",
  "released the legal hold on": "ha sciolto il vincolo di conservazione su",
  "reported": "ha segnalato un messaggio in",
  "resolved a report about": "ha risolto una segnalazione su",
  "dismissed a report about": "ha respinto una segnalazione su",
  "changed a setting of the server:": "ha cambiato un'impostazione del server:",
  "made a token of their own:": "ha creato un token personale:",
  "withdrew a token of": "ha ritirato un token di",
  "used a token of their own for the first time today:": "ha usato un token personale per la prima volta oggi:",

  // refusals
  "a conversation has no rule of its own: the workspace has one for all of them": "una conversazione non ha una regola propria: l'area di lavoro ne ha una per tutte",
  "a number of days from 1 to 3650, or nothing to keep files as long as their messages": "un numero di giorni da 1 a 3650, oppure niente per conservare i file quanto i loro messaggi",
  "that is a lot of previews": "sono tante anteprime",
  "could not count that": "non è stato possibile fare il conteggio",
  "a hold is on a room or on a person": "un vincolo riguarda una stanza o una persona",
  "a legal hold covers what was said in this room: an owner releases it before the room is deleted":
    "un vincolo di conservazione copre ciò che è stato detto in questa stanza: un proprietario deve scioglierlo prima che la stanza venga eliminata",
  "this workspace has a legal hold standing: its owners release it before it is closed":
    "quest'area di lavoro ha un vincolo di conservazione in vigore: i proprietari devono scioglierlo prima che venga chiusa",
  "this workspace has a legal hold standing: release it before closing the workspace":
    "quest'area di lavoro ha un vincolo di conservazione in vigore: scioglilo prima di chiudere l'area di lavoro",
  "the reason is at most 200 characters: the name of the matter, not its story": "il motivo può avere al massimo 200 caratteri: il nome della questione, non la sua storia",
  "the reason is at most {n} characters": "il motivo può avere al massimo {n} caratteri",
  "that is already under a hold": "c'è già un vincolo in vigore",
  "that is the most holds a workspace keeps at once: release one first": "è il numero massimo di vincoli che un'area di lavoro può avere insieme: prima sciogline uno",
  "that is a lot of holds": "sono tanti vincoli",
  "no such hold, or it was released already": "questo vincolo non esiste, o è già stato sciolto",
  "no such person in this workspace": "in quest'area di lavoro questa persona non c'è",
  "could not read the holds": "non è stato possibile leggere i vincoli",
  "could not set the hold": "non è stato possibile porre il vincolo",
  "reporting a message is switched off on this server": "su questo server la segnalazione dei messaggi è disattivata",
  "that message is yours: you can edit or delete it": "quel messaggio è tuo: puoi modificarlo o eliminarlo",
  "choose what is wrong with it": "scegli che cosa non va",
  "say what kind of thing is wrong: spam, abuse, against the law, or something else": "indica che cosa non va: spam, abusi, contro la legge, o altro",
  "say in a few words what is wrong with it": "di' in poche parole che cosa non va",
  "the note is at most {n} characters": "la nota può avere al massimo {n} caratteri",
  "you reported this message already: the admins have it": "hai già segnalato questo messaggio: gli amministratori l'hanno ricevuto",
  "the admins have many reports waiting: try again once they have looked at some":
    "gli amministratori hanno molte segnalazioni in attesa: riprova quando ne avranno esaminata qualcuna",
  "that is a lot of reports": "sono tante segnalazioni",
  "a report is resolved or dismissed": "una segnalazione può essere risolta o respinta",
  "no such report, or somebody decided it already": "questa segnalazione non esiste, o qualcuno ha già deciso",
  "could not read the reports": "non è stato possibile leggere le segnalazioni",
  "could not send the report": "non è stato possibile inviare la segnalazione",
  "personal tokens are switched off on this server": "su questo server i token personali sono disattivati",
  "a token needs a name of 1 to 60 characters: what it is for": "un token ha bisogno di un nome da 1 a 60 caratteri: a cosa serve",
  "say what the token may do: read, write, or both": "indica che cosa può fare il token: leggere, scrivere, o entrambe le cose",
  "a token lasts from 1 to {n} days": "un token dura da 1 a {n} giorni",
  "{n} tokens is the most one person keeps in a workspace: withdraw one first": "{n} token sono il massimo che una persona può avere in un'area di lavoro: prima ritirane uno",
  "that token has run out: make a new one": "quel token è scaduto: creane uno nuovo",
  "that is a lot of tokens": "sono tanti token",
  "no such token": "questo token non esiste",
  "could not list the tokens": "non è stato possibile elencare i token",
  "could not make the token": "non è stato possibile creare il token",
  "no such setting: what is not in the list is decided in .env": "questa impostazione non esiste: ciò che non è nell'elenco si decide in .env",
  "{key} cannot be that: {why}": "{key} non può avere quel valore: {why}",
  "that is too long for a setting": "è troppo lungo per un'impostazione",
  "could not read the settings": "non è stato possibile leggere le impostazioni",
  "could not save the setting": "non è stato possibile salvare l'impostazione",
};

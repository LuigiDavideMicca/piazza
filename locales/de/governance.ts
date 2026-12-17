// German: retention by room and by kind, legal holds, reported messages, tokens of one's own, the server's settings, the accessibility page
export const governance: Record<string, string> = {
  // how long things are kept: the workspace's rules, a room's own, and what saving them would delete
  "Messages in rooms are kept": "Nachrichten in Räumen werden aufbewahrt",
  "Conversations between people are kept": "Unterhaltungen zwischen Personen werden aufbewahrt",
  "Conversations between people are kept for good.": "Unterhaltungen zwischen Personen werden für immer aufbewahrt.",
  "Conversations between people are kept {n} days.": "Unterhaltungen zwischen Personen werden {n} Tage aufbewahrt.",
  "as long as the rooms": "so lange wie die Räume",
  "as long as the message": "so lange wie die Nachricht",
  "Files stay on their messages": "Dateien bleiben an ihren Nachrichten",
  "Files leave their messages after {n} days.": "Dateien werden nach {n} Tagen von ihren Nachrichten entfernt.",
  "Voice messages stay": "Sprachnachrichten bleiben",
  "Voice messages leave after {n} days.": "Sprachnachrichten verschwinden nach {n} Tagen.",
  "Save: what is older goes now and does not come back": "Speichern: Was älter ist, verschwindet jetzt und kommt nicht zurück",
  "See what this would delete": "Ansehen, was dabei gelöscht würde",
  "Nothing is old enough for these rules yet: saving them deletes nothing now.":
    "Noch ist nichts alt genug für diese Regeln: Speichern löscht jetzt nichts.",
  "Saved now, these rules would delete:": "Würdest du diese Regeln jetzt speichern, würde Folgendes gelöscht:",
  "messages in rooms: {n}": "Nachrichten in Räumen: {n}",
  "messages between people: {n}": "Nachrichten zwischen Personen: {n}",
  "files taken off messages that stay: {n}": "Dateien, die von bleibenden Nachrichten entfernt werden: {n}",
  "voice messages: {n}": "Sprachnachrichten: {n}",
  "The oldest of them is from {when}.": "Die älteste davon ist vom {when}.",
  "Past their day and kept because they are pinned: {n}.": "Abgelaufen, aber behalten, weil angeheftet: {n}.",
  "Kept by a legal hold: {n}.": "Durch eine Aufbewahrungssperre behalten: {n}.",
  "Past its time a message is deleted with its files, for everybody and for good. A pinned message stays: pinning is how something is said to matter past its day. A legal hold suspends all of this for the rooms and the people it names.":
    "Nach Ablauf ihrer Zeit wird eine Nachricht mit ihren Dateien gelöscht, für alle und für immer. Eine angeheftete Nachricht bleibt: Mit dem Anheften zeigt man, dass etwas über den Tag hinaus wichtig ist. Eine Aufbewahrungssperre setzt all das für die Räume und Personen aus, die sie nennt.",
  "Rooms with a rule of their own": "Räume mit eigener Regel",
  "None: every room follows the workspace.": "Keine: Jeder Raum folgt der Regel des Workspaces.",
  "Everything said in it is kept.": "Alles, was darin gesagt wird, wird aufbewahrt.",
  "follow the workspace": "der Regel des Workspaces folgen",
  "Its messages are kept": "Seine Nachrichten werden aufbewahrt",
  "yes: what is older in that room goes now and does not come back": "ja: Was in diesem Raum älter ist, verschwindet jetzt und kommt nicht zurück",
  "Set the room's rule": "Regel des Raums festlegen",
  "On this server a new workspace keeps messages {n} days until its owner decides otherwise.":
    "Auf diesem Server bewahrt ein neuer Workspace Nachrichten {n} Tage auf, bis sein Inhaber etwas anderes festlegt.",

  // legal holds
  "Legal holds": "Aufbewahrungssperren",
  "While a hold stands, retention deletes nothing it covers, a message somebody deletes leaves the room and is kept aside for the export, and the room cannot be deleted, and the workspace cannot be closed. A hold keeps: it shows nobody anything they could not read before. Only owners see this list, and setting or releasing a hold is written in the security log.":
    "Solange eine Sperre besteht, löscht die Aufbewahrungsfrist nichts, was sie abdeckt, eine Nachricht, die jemand löscht, verlässt den Raum und wird für den Export beiseitegelegt, und weder lässt sich der Raum löschen noch der Workspace schließen. Eine Sperre bewahrt auf: Sie zeigt niemandem etwas, das er vorher nicht lesen konnte. Nur Inhaber sehen diese Liste, und jedes Setzen oder Aufheben einer Sperre steht im Sicherheitsprotokoll.",
  "No hold stands.": "Es besteht keine Sperre.",
  "everything said in {name}": "alles, was in {name} gesagt wurde",
  "everything {name} wrote": "alles, was {name} geschrieben hat",
  "set by {who} on {when}": "gesetzt von {who}, {when}",
  "released by {who}": "aufgehoben von {who}",
  "deleted since and kept aside: {n}": "seitdem gelöscht und beiseitegelegt: {n}",
  "yes: what it kept aside is destroyed, and retention runs again": "ja: Was sie beiseitegelegt hat, wird vernichtet, und die Aufbewahrungsfristen laufen wieder",
  "Release": "Aufheben",
  "Hold": "Sperre für",
  "what a person wrote": "was eine Person geschrieben hat",
  "Person": "Person",
  "Why {aside}": "Warum {aside}",
  "(the matter's name, not its story)": "(nur die Bezeichnung des Vorgangs, keine Details)",
  "Set the hold": "Sperre setzen",
  "Released holds: {n}": "Aufgehobene Sperren: {n}",

  // reporting a message, and what the admins do with a report
  "Report to the admins": "An die Admins melden",
  "What is wrong with it": "Was stimmt damit nicht",
  "Spam": "Spam",
  "Abuse or harassment": "Missbrauch oder Belästigung",
  "Against the law": "Rechtswidrig",
  "Something else": "Etwas anderes",
  "In your words {aside}": "In deinen Worten {aside}",
  "(a few will do)": "(ein paar Worte reichen)",
  "The admins of this workspace see the message, your name and what you write here. Whoever wrote the message is not told who reported it.":
    "Die Admins dieses Workspaces sehen die Nachricht, deinen Namen und was du hier schreibst. Wer die Nachricht geschrieben hat, erfährt nicht, wer sie gemeldet hat.",
  "If it is against the law, you can also write to whoever runs this server: {contact}.":
    "Wenn es rechtswidrig ist, kannst du auch an die Betreiber dieses Servers schreiben: {contact}.",
  "Send the report": "Meldung senden",
  "Reported. An admin will look at it, and you will be told what was decided.":
    "Gemeldet. Ein Admin sieht es sich an, und du erfährst, was entschieden wurde.",
  "What you reported": "Was du gemeldet hast",
  "You have reported nothing here. To report a message, open its three dots.":
    "Du hast hier nichts gemeldet. Um eine Nachricht zu melden, öffne ihre drei Punkte.",
  "A report that was decided is kept for 180 days, then deleted with the copy of the message it held.":
    "Eine entschiedene Meldung wird 180 Tage aufbewahrt und dann mit der darin enthaltenen Kopie der Nachricht gelöscht.",
  "Reports": "Meldungen",
  "Waiting": "Offen",
  "Decided": "Entschieden",
  "A report shows you the message that was reported, as it was then. What was said around it is shown only where you can read the room already: a report opens no room to anybody.":
    "Eine Meldung zeigt dir die gemeldete Nachricht so, wie sie damals war. Was drumherum gesagt wurde, siehst du nur, wo du den Raum ohnehin lesen kannst: Eine Meldung öffnet niemandem einen Raum.",
  "No report is waiting.": "Keine offene Meldung.",
  "No report has been decided yet.": "Noch keine Meldung entschieden.",
  "reported by {who} on {when}": "gemeldet von {who}, {when}",
  "a conversation you are in": "eine Unterhaltung, in der du bist",
  "a conversation you are not in": "eine Unterhaltung, in der du nicht bist",
  "a private room you are not in": "ein privater Raum, in dem du nicht bist",
  "(no words)": "(kein Text)",
  "The message is no longer in its room.": "Die Nachricht ist nicht mehr in ihrem Raum.",
  "What was said around it": "Was drumherum gesagt wurde",
  "Open it in its room": "In ihrem Raum öffnen",
  "A word for whoever reported it {aside}": "Ein paar Worte für die meldende Person {aside}",
  "Remove the message": "Nachricht entfernen",
  "Resolve": "Erledigen",
  "Dismiss": "Zurückweisen",
  "waiting for an admin": "wartet auf einen Admin",
  "resolved": "erledigt",
  "resolved: the message was removed": "erledigt: Die Nachricht wurde entfernt",
  "dismissed: the message was left as it is": "zurückgewiesen: Die Nachricht bleibt, wie sie ist",

  // the letter to whoever reported
  "Your report in {workspace} was looked at": "Deine Meldung in {workspace} wurde geprüft",
  "The message you reported was removed.": "Die Nachricht, die du gemeldet hast, wurde entfernt.",
  "An admin looked at the message you reported and dealt with it.": "Ein Admin hat sich die gemeldete Nachricht angesehen und sich darum gekümmert.",
  "An admin looked at the message you reported and left it as it is.": "Ein Admin hat sich die gemeldete Nachricht angesehen und sie so gelassen, wie sie ist.",
  "What you reported and what was answered: {link}": "Was du gemeldet hast und was geantwortet wurde: {link}",

  // tokens of one's own
  "Your tokens": "Deine Tokens",
  "A token lets a script of yours read and write in this workspace as you, by sending {header} to the same api this page uses. It opens the rooms you can read and nothing else: no settings, no people, no other workspace. Give it the least it needs and the shortest life that will do.":
    "Mit einem Token kann ein Skript von dir in diesem Workspace in deinem Namen lesen und schreiben, indem es {header} an dieselbe API sendet, die diese Seite benutzt. Er öffnet die Räume, die du lesen kannst, und sonst nichts: keine Einstellungen, keine Personen, keinen anderen Workspace. Gib ihm so wenig Rechte wie nötig und eine so kurze Laufzeit wie möglich.",
  "Personal tokens are switched off on this server: the ones listed open nothing.":
    "Persönliche Tokens sind auf diesem Server ausgeschaltet: Die aufgeführten öffnen nichts.",
  "{name} is made. It is shown now and never again: only a fingerprint of it is kept.":
    "{name} ist angelegt. Er wird jetzt angezeigt und nie wieder: Gespeichert wird nur ein Fingerabdruck davon.",
  "You have no token here.": "Du hast hier keinen Token.",
  "What it is for": "Wofür er gedacht ist",
  "It may": "Er darf",
  "read": "lesen",
  "write": "schreiben",
  "reads": "liest",
  "writes": "schreibt",
  "It lasts": "Laufzeit",
  "Make a token": "Token anlegen",
  "runs out on {when}": "läuft ab: {when}",
  "ran out on {when}": "abgelaufen: {when}",
  "Withdraw": "Zurückziehen",
  "yes: it opens nothing from now": "ja: Ab jetzt öffnet er nichts mehr",
  "Everybody's tokens": "Tokens aller Personen",
  "As an owner you see the tokens people made here, never the tokens themselves, and can withdraw any of them. Making, withdrawing and each day's first use are in the security log.":
    "Als Inhaber siehst du die Tokens, die Leute hier angelegt haben, aber nie die Tokens selbst, und kannst jeden davon zurückziehen. Anlegen, Zurückziehen und die erste Nutzung jedes Tages stehen im Sicherheitsprotokoll.",
  "Nobody else has a token here.": "Sonst hat hier niemand einen Token.",

  // the server's settings, on the instance's admin page
  "Server settings": "Server-Einstellungen",
  "What is decided here holds at once, with no restart, and stands before the same variable in {env}; taken back, {env} holds again. Secrets, the addresses of other services and what guards the door - how people sign in, the second step, how long a browser stays signed in, who the admins are - are not here on purpose: they stay in {env}. Every change is written in the security log.":
    "Was hier festgelegt wird, gilt sofort, ohne Neustart, und hat Vorrang vor derselben Variable in {env}; nimmst du es zurück, gilt wieder {env}. Secrets, die Adressen anderer Dienste und alles, was die Tür bewacht – wie man sich anmeldet, der zweite Schritt, wie lange ein Browser angemeldet bleibt, wer Admin ist –, sind mit Absicht nicht hier: Sie bleiben in {env}. Jede Änderung steht im Sicherheitsprotokoll.",
  "Who comes in": "Wer hereinkommt",
  "Limits": "Grenzen",
  "What is switched on": "Was eingeschaltet ist",
  "What the public pages say": "Was die öffentlichen Seiten sagen",
  "Who may create an account": "Wer ein Konto anlegen darf",
  "Who may open a workspace": "Wer einen Workspace eröffnen darf",
  "Who may bring a workspace in from an archive": "Wer einen Workspace aus einem Archiv importieren darf",
  "The most one file may weigh": "Höchstgröße einer einzelnen Datei",
  "The most a workspace's files may weigh (0: no limit)": "Höchstgröße aller Dateien eines Workspaces (0: keine Grenze)",
  "The most workspaces one person may open (0: no limit)": "Höchstzahl an Workspaces, die eine Person eröffnen darf (0: keine Grenze)",
  "The most people in one workspace (0: no limit)": "Höchstzahl an Personen in einem Workspace (0: keine Grenze)",
  "The most an archive to import may weigh": "Höchstgröße eines Archivs für den Import",
  "The longest a voice message may be": "Höchstlänge einer Sprachnachricht",
  "Search inside files": "Suche in Dateien",
  "Tokens of a member's own": "Persönliche Tokens von Mitgliedern",
  "Reporting a message to the admins": "Nachrichten an die Admins melden",
  "The security log is kept (0: for good)": "Das Sicherheitsprotokoll wird aufbewahrt (0: für immer)",
  "A draft left untouched is kept": "Ein unveränderter Entwurf wird aufbewahrt",
  "The smallest count the statistics show as it is": "Die kleinste Zahl, die die Statistiken unverändert zeigen",
  "A new workspace keeps its messages (0: for good)": "Ein neuer Workspace bewahrt seine Nachrichten auf (0: für immer)",
  "Where to write about something against the law: an email address or an https page":
    "Wohin man bei Rechtswidrigem schreibt: eine E-Mail-Adresse oder eine https-Seite",
  "What the accessibility page says of this server": "Was die Seite zur Barrierefreiheit über diesen Server sagt",
  "What is known not to be accessible yet, in a few sentences": "Was bekanntermaßen noch nicht barrierefrei ist, in ein paar Sätzen",
  "anybody": "alle",
  "whoever holds an invite": "wer eine Einladung hat",
  "nobody": "niemand",
  "anybody signed in": "alle Angemeldeten",
  "instance admins only": "nur Instanz-Admins",
  "whoever may open a workspace": "wer einen Workspace eröffnen darf",
  "off": "aus",
  "nobody has checked it yet": "noch nicht geprüft",
  "partly conforms to WCAG 2.1 AA": "teilweise konform mit WCAG 2.1 AA",
  "fully conforms to WCAG 2.1 AA": "vollständig konform mit WCAG 2.1 AA",
  "MB": "MB",
  "days": "Tage",
  "seconds": "Sekunden",
  "nothing": "nichts",
  "somebody": "jemand",
  "back to .env": "zurück zu .env",
  "Decided here by {who} on {when}. In .env: {value}.": "Hier festgelegt von {who}, {when}. In .env: {value}.",
  "As .env says.": "Wie in .env festgelegt.",

  // the accessibility page
  "Accessibility": "Barrierefreiheit",
  "What this server aims for, where it stands, and whom to tell when something is in your way.":
    "Was dieser Server anstrebt, wo er steht und wem du Bescheid gibst, wenn dir etwas im Weg steht.",
  "What it aims for": "Was er anstrebt",
  "This server runs piazza {version}. piazza is built to be used with a keyboard alone, with a screen reader, at any zoom and with motion reduced, and aims at the Web Content Accessibility Guidelines (WCAG) 2.1, level AA, which is what the European standard EN 301 549 asks of a web application.":
    "Auf diesem Server läuft piazza {version}. piazza ist dafür gebaut, nur mit der Tastatur, mit einem Screenreader, bei jeder Vergrößerung und mit reduzierter Bewegung benutzt zu werden, und strebt die Web Content Accessibility Guidelines (WCAG) 2.1, Stufe AA, an, also das, was die europäische Norm EN 301 549 von einer Webanwendung verlangt.",
  "Where it stands": "Wo er steht",
  "{operator} states that this server fully conforms to WCAG 2.1, level AA.":
    "Wie {operator} erklärt, ist dieser Server vollständig konform mit WCAG 2.1, Stufe AA.",
  "{operator} states that this server partly conforms to WCAG 2.1, level AA: most of it meets the guidelines, and what is listed below does not yet.":
    "Wie {operator} erklärt, ist dieser Server teilweise konform mit WCAG 2.1, Stufe AA: Das meiste erfüllt die Richtlinien, das unten Aufgeführte noch nicht.",
  "{operator} has not yet published an assessment of this server against WCAG 2.1. Until there is one, this page claims no level of conformance.":
    "Eine Bewertung dieses Servers nach WCAG 2.1 hat {operator} noch nicht veröffentlicht. Bis es eine gibt, beansprucht diese Seite keine Konformitätsstufe.",
  "What is known not to work yet": "Was bekanntermaßen noch nicht funktioniert",
  "Tell us": "Sag uns Bescheid",
  "If something here cannot be reached, read or done with the tools you use, write to {operator} at {email}: say which page and what you use to browse. You will be answered by a person.":
    "Wenn du hier etwas mit deinen Hilfsmitteln nicht erreichen, lesen oder tun kannst, schreib an {operator} unter {email}: Sag, welche Seite es ist und womit du surfst. Dir antwortet ein Mensch.",
  "If something here cannot be reached, read or done with the tools you use, tell whoever runs this server: say which page and what you use to browse.":
    "Wenn du hier etwas mit deinen Hilfsmitteln nicht erreichen, lesen oder tun kannst, sag es den Betreibern dieses Servers: welche Seite es ist und womit du surfst.",
  "A fault in piazza itself, on any server, can also be reported where its {source} is kept.":
    "Fehler in piazza selbst, egal auf welchem Server, kannst du auch dort melden, wo sein {source} liegt.",
  "If you are not answered": "Wenn du keine Antwort bekommst",
  "If the answer does not settle it, you may turn to the body that enforces accessibility law in {country}.":
    "Wenn die Antwort die Sache nicht klärt, kannst du dich an die zuständige Durchsetzungsstelle für Barrierefreiheit wenden ({country}).",
  "If the answer does not settle it, you may turn to the body that enforces accessibility law where this server is run.":
    "Wenn die Antwort die Sache nicht klärt, kannst du dich an die Stelle wenden, die das Recht zur Barrierefreiheit in dem Land durchsetzt, in dem dieser Server betrieben wird.",

  // Privacy and Terms
  "A workspace's owner may set how long things are kept: one time for the rooms, another for a single room, another for conversations face to face, and shorter ones for files and for voice messages. Past its time a message is deleted for everybody, with its files; a pinned message stays. Ask the owners of your workspace what they set.":
    "Der Inhaber eines Workspaces kann festlegen, wie lange etwas aufbewahrt wird: eine Frist für die Räume, eine andere für einen einzelnen Raum, eine weitere für Unterhaltungen unter vier Augen und kürzere für Dateien und Sprachnachrichten. Nach Ablauf ihrer Zeit wird eine Nachricht für alle gelöscht, mit ihren Dateien; eine angeheftete Nachricht bleibt. Frag die Inhaber deines Workspaces, was sie eingestellt haben.",
  "An owner may also place a legal hold on a room, or on what one person wrote, when the law requires it to be kept - a dispute, an audit, a request from an authority. While the hold stands, nothing it covers is deleted by those times, and a message deleted by hand leaves the room but is kept aside, readable by nobody in the app and included in the owners' export, until the hold is released; it is then destroyed. Only the owners see which holds stand, and placing or releasing one is written in the security log.":
    "Ein Inhaber kann auch eine Aufbewahrungssperre auf einen Raum legen, oder auf das, was eine Person geschrieben hat, wenn das Gesetz die Aufbewahrung verlangt – ein Rechtsstreit, eine Prüfung, eine Anfrage einer Behörde. Solange die Sperre besteht, löschen diese Fristen nichts, was sie abdeckt, und eine von Hand gelöschte Nachricht verlässt den Raum, wird aber beiseitegelegt, in der App für niemanden lesbar und im Export der Inhaber enthalten, bis die Sperre aufgehoben wird; dann wird sie vernichtet. Nur die Inhaber sehen, welche Sperren bestehen, und jedes Setzen oder Aufheben steht im Sicherheitsprotokoll.",
  "An owner of a workspace can export its rooms, public and private, the private rooms they are not in included: taking an export is written in the security log, where every owner of the workspace reads it. No export holds a conversation face to face: only the people in it read it.":
    "Ein Inhaber eines Workspaces kann seine Räume exportieren, öffentliche und private, auch die privaten, in denen er nicht ist: Jeder Export steht im Sicherheitsprotokoll, wo alle Inhaber des Workspaces ihn lesen. Kein Export enthält eine Unterhaltung unter vier Augen: Die lesen nur die Leute, die darin sind.",
  "A message somebody reports is read by the admins and owners of its workspace, as it was when it was reported, even where it was said in a private room or face to face. They are shown that message and nothing else of a place they are not in.":
    "Eine gemeldete Nachricht lesen die Admins und Inhaber ihres Workspaces, so wie sie zum Zeitpunkt der Meldung war, auch wenn sie in einem privaten Raum oder unter vier Augen geschrieben wurde. Sie sehen diese Nachricht und sonst nichts von einem Ort, an dem sie nicht sind.",
  "Tokens of your own": "Persönliche Tokens",
  "{label}, if you make one to run a script as yourself: its name, what it may do, the day it runs out and when it was last used. The token itself is not kept, only a fingerprint of it (SHA-256). An owner of the workspace sees that you have one and can withdraw it.":
    "{label}, wenn du einen anlegst, um ein Skript in deinem Namen laufen zu lassen: sein Name, was er darf, der Tag, an dem er abläuft, und wann er zuletzt benutzt wurde. Der Token selbst wird nicht gespeichert, nur ein Fingerabdruck davon (SHA-256). Ein Inhaber des Workspaces sieht, dass du einen hast, und kann ihn zurückziehen.",
  "A message you report": "Eine Nachricht, die du meldest",
  "{label}: that you reported it, what kind of thing you said is wrong and what you wrote about it, and a copy of the message as it was then. The admins and owners of the workspace read these; whoever wrote the message is not told who reported it. A report is deleted, with that copy, 180 days after an admin decided it.":
    "{label}: dass du sie gemeldet hast, was deiner Angabe nach nicht stimmt und was du dazu geschrieben hast, und eine Kopie der Nachricht, wie sie damals war. Das lesen die Admins und Inhaber des Workspaces; wer die Nachricht geschrieben hat, erfährt nicht, wer sie gemeldet hat. Eine Meldung wird samt dieser Kopie 180 Tage nach der Entscheidung eines Admins gelöscht.",
  "Reporting something": "Etwas melden",
  "A message that breaks these rules can be reported to the admins of its workspace from the three dots beside it: they look at it, decide, and you are told what they decided.":
    "Eine Nachricht, die gegen diese Regeln verstößt, kannst du über die drei Punkte daneben an die Admins ihres Workspaces melden: Sie sehen sie sich an, entscheiden, und du erfährst, wie.",
  "A message that breaks these rules is reported to the admins of its workspace, by writing to them.":
    "Eine Nachricht, die gegen diese Regeln verstößt, meldest du den Admins ihres Workspaces, indem du ihnen schreibst.",
  "For something on this server that is against the law, anybody - with an account here or without - can write to {contact}. Say where it is (the workspace and the room, or an address), why you believe it is illegal, and how to reach you. A notice is read by a person, answered, and acted on without undue delay; whoever posted what is removed is told why, where that is possible.":
    "Wegen etwas Rechtswidrigem auf diesem Server kann jeder – mit oder ohne Konto hier – an {contact} schreiben. Sag, wo es ist (Workspace und Raum, oder eine Adresse), warum du es für illegal hältst und wie man dich erreicht. Ein Hinweis wird von einem Menschen gelesen, beantwortet und ohne unangemessene Verzögerung bearbeitet; wer das Entfernte gepostet hat, erfährt, wo möglich, warum.",

  // the security log and the workspace's record: what follows a person's name
  "Tokens": "Tokens",
  "Messages deleted by an admin": "Von einem Admin gelöschte Nachrichten",
  "deleted a message": "hat eine Nachricht gelöscht",
  "deleted a message of": "hat eine Nachricht gelöscht, geschrieben von",
  "closed a question of": "hat eine Umfrage geschlossen, gestellt von",
  "changed the room": "hat den Raum geändert",
  "deleted the room": "hat den Raum gelöscht",
  "let into a private room": "hat in einen privaten Raum gelassen:",
  "took out of a room": "hat aus einem Raum entfernt:",
  "set a legal hold on": "hat eine Aufbewahrungssperre gesetzt:",
  "released the legal hold on": "hat eine Aufbewahrungssperre aufgehoben:",
  "reported": "hat eine Nachricht gemeldet:",
  "resolved a report about": "hat eine Meldung erledigt:",
  "dismissed a report about": "hat eine Meldung zurückgewiesen:",
  "changed a setting of the server:": "hat eine Server-Einstellung geändert:",
  "made a token of their own:": "hat einen persönlichen Token angelegt:",
  "withdrew a token of": "hat einen Token zurückgezogen, angelegt von",
  "used a token of their own for the first time today:": "hat heute zum ersten Mal einen persönlichen Token benutzt:",

  // refusals
  "a conversation has no rule of its own: the workspace has one for all of them": "eine Unterhaltung hat keine eigene Regel: Der Workspace hat eine für alle",
  "a number of days from 1 to 3650, or nothing to keep files as long as their messages": "eine Zahl von Tagen zwischen 1 und 3650, oder nichts, um Dateien so lange wie ihre Nachrichten aufzubewahren",
  "that is a lot of previews": "zu viele Vorschauen auf einmal",
  "could not count that": "das konnte nicht gezählt werden",
  "a hold is on a room or on a person": "eine Sperre gilt für einen Raum oder eine Person",
  "a legal hold covers what was said in this room: an owner releases it before the room is deleted":
    "eine Aufbewahrungssperre deckt ab, was in diesem Raum gesagt wurde: Ein Inhaber muss sie aufheben, bevor der Raum gelöscht wird",
  "this workspace has a legal hold standing: its owners release it before it is closed":
    "für diesen Workspace besteht eine Aufbewahrungssperre: Seine Inhaber müssen sie aufheben, bevor er geschlossen wird",
  "this workspace has a legal hold standing: release it before closing the workspace":
    "für diesen Workspace besteht eine Aufbewahrungssperre: Heb sie auf, bevor du den Workspace schließt",
  "the reason is at most 200 characters: the name of the matter, not its story": "der Grund hat höchstens 200 Zeichen: nur die Bezeichnung des Vorgangs, keine Details",
  "the reason is at most {n} characters": "der Grund hat höchstens {n} Zeichen",
  "that is already under a hold": "dafür besteht schon eine Sperre",
  "that is the most holds a workspace keeps at once: release one first": "mehr Sperren kann ein Workspace nicht gleichzeitig haben: Heb zuerst eine auf",
  "that is a lot of holds": "zu viele Sperren auf einmal",
  "no such hold, or it was released already": "diese Sperre gibt es nicht, oder sie wurde schon aufgehoben",
  "no such person in this workspace": "diese Person gibt es in diesem Workspace nicht",
  "could not read the holds": "die Sperren konnten nicht gelesen werden",
  "could not set the hold": "die Sperre konnte nicht gesetzt werden",
  "reporting a message is switched off on this server": "das Melden von Nachrichten ist auf diesem Server ausgeschaltet",
  "that message is yours: you can edit or delete it": "das ist deine eigene Nachricht: Du kannst sie bearbeiten oder löschen",
  "choose what is wrong with it": "wähle, was damit nicht stimmt",
  "say what kind of thing is wrong: spam, abuse, against the law, or something else": "gib an, was nicht stimmt: Spam, Missbrauch, rechtswidrig oder etwas anderes",
  "say in a few words what is wrong with it": "sag in ein paar Worten, was damit nicht stimmt",
  "the note is at most {n} characters": "die Notiz hat höchstens {n} Zeichen",
  "you reported this message already: the admins have it": "du hast diese Nachricht schon gemeldet: Sie liegt den Admins vor",
  "the admins have many reports waiting: try again once they have looked at some":
    "bei den Admins warten viele Meldungen: Versuch es wieder, wenn sie sich einige angesehen haben",
  "that is a lot of reports": "zu viele Meldungen auf einmal",
  "a report is resolved or dismissed": "eine Meldung wird erledigt oder zurückgewiesen",
  "no such report, or somebody decided it already": "diese Meldung gibt es nicht, oder jemand hat sie schon entschieden",
  "could not read the reports": "die Meldungen konnten nicht gelesen werden",
  "could not send the report": "die Meldung konnte nicht gesendet werden",
  "personal tokens are switched off on this server": "persönliche Tokens sind auf diesem Server ausgeschaltet",
  "a token needs a name of 1 to 60 characters: what it is for": "ein Token braucht einen Namen mit 1 bis 60 Zeichen: wofür er ist",
  "say what the token may do: read, write, or both": "gib an, was der Token darf: lesen, schreiben oder beides",
  "a token lasts from 1 to {n} days": "ein Token gilt 1 bis {n} Tage",
  "{n} tokens is the most one person keeps in a workspace: withdraw one first": "{n} Tokens sind das Maximum pro Person in einem Workspace: Zieh zuerst einen zurück",
  "that token has run out: make a new one": "dieser Token ist abgelaufen: Leg einen neuen an",
  "that is a lot of tokens": "zu viele Tokens auf einmal",
  "no such token": "diesen Token gibt es nicht",
  "could not list the tokens": "die Tokens konnten nicht aufgelistet werden",
  "could not make the token": "der Token konnte nicht angelegt werden",
  "no such setting: what is not in the list is decided in .env": "diese Einstellung gibt es nicht: Was nicht in der Liste steht, wird in .env festgelegt",
  "{key} cannot be that: {why}": "{key} kann diesen Wert nicht haben: {why}",
  "that is too long for a setting": "das ist zu lang für eine Einstellung",
  "could not read the settings": "die Einstellungen konnten nicht gelesen werden",
  "could not save the setting": "die Einstellung konnte nicht gespeichert werden",
};

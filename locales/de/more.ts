// German: the sections of the sidebar, drafts that follow a person to their other devices, and the statistics of a workspace
export const more: Record<string, string> = {
  // refusals
  "a section's name is 1 to 40 characters": "der Name eines Abschnitts hat 1 bis 40 Zeichen",
  "up to 50 sections in a workspace": "höchstens 50 Abschnitte pro Workspace",
  "you have a section by that name already": "du hast schon einen Abschnitt mit diesem Namen",
  "could not read your sections": "deine Abschnitte konnten nicht gelesen werden",
  "no such section": "diesen Abschnitt gibt es nicht",
  "could not read the draft": "der Entwurf konnte nicht gelesen werden",
  "could not save the draft": "der Entwurf konnte nicht gespeichert werden",
  "you keep your drafts on this device only: Settings says so": "du behältst deine Entwürfe nur auf diesem Gerät: So steht es in den Einstellungen",
  "thread must be a number": "thread muss eine Zahl sein",
  "the message answered is not in this room": "die Nachricht, auf die geantwortet wird, ist nicht in diesem Raum",
  "could not read the statistics": "die Statistiken konnten nicht gelesen werden",
  '"day" or "week"': '„day“ oder „week“',
  '"periods" or "rooms"': '„periods“ oder „rooms“',
  "a day written as 2026-12-31": "ein Datum im Format 2026-12-31",
  "a range of up to two years, its first day before its last": "ein Zeitraum von höchstens zwei Jahren, der erste Tag vor dem letzten",

  // the sections of the sidebar
  "Name of the section": "Name des Abschnitts",
  "Options of the section {section}": "Optionen des Abschnitts {section}",
  "Move up": "Nach oben",
  "Move down": "Nach unten",
  "yes, delete it: its rooms go back where they were": "ja, löschen: Seine Räume kommen dorthin zurück, wo sie waren",
  "Delete the section": "Abschnitt löschen",
  "Drag a room here, or move it from its header.": "Zieh einen Raum hierher oder verschieb ihn über seine Kopfzeile.",
  "Move a room here from its header.": "Verschieb einen Raum über seine Kopfzeile hierher.",
  "Name of the new section": "Name des neuen Abschnitts",
  "New section": "Neuer Abschnitt",
  "Clients, Team…": "Kunden, Team…",
  Cancel: "Abbrechen",
  "The section of your sidebar {room} is in": "Der Abschnitt deiner Seitenleiste, in dem {room} ist",
  "in no section": "in keinem Abschnitt",

  // drafts
  "Keep drafts on this device only": "Entwürfe nur auf diesem Gerät behalten",
  "What you start writing stays in the browser you write it in, and nowhere else. Another device does not see it.":
    "Was du zu schreiben beginnst, bleibt in dem Browser, in dem du schreibst, und nirgends sonst. Ein anderes Gerät sieht es nicht.",
  "What you start writing is kept for you on this server, so that you can finish it on another device. Only you can read it; it goes when you send it, and after {n} days untouched.":
    "Was du zu schreiben beginnst, wird für dich auf diesem Server gespeichert, damit du es auf einem anderen Gerät fertig schreiben kannst. Nur du kannst es lesen; es verschwindet, wenn du es sendest, und nach {n} Tagen ohne Änderung.",
  "Your profile, the workspaces you are in, every message you wrote, the sections of your sidebar and your drafts, as one JSON file.":
    "Dein Profil, die Workspaces, in denen du bist, jede Nachricht, die du geschrieben hast, die Abschnitte deiner Seitenleiste und deine Entwürfe, als eine JSON-Datei.",

  // statistics
  Statistics: "Statistiken",
  "How {workspace} is used, in counts: what was written and sent, by how many people, and how it grows.":
    "Wie {workspace} genutzt wird, in Zahlen: was geschrieben und gesendet wurde, von wie vielen Leuten und wie es wächst.",
  "{title}: {last} at the end of the range, at most {most}.": "{title}: {last} am Ende des Zeitraums, höchstens {most}.",
  "{title}: {sum} over {n} periods, at most {most} in one.": "{title}: {sum} in {n} Zeitabschnitten, höchstens {most} in einem.",
  "fewer than {n}": "weniger als {n}",
  "Dashed: fewer than {n}, held back so that nobody can be picked out.": "Gestrichelt: weniger als {n}, zurückgehalten, damit niemand erkennbar wird.",
  "30 days": "30 Tage",
  "90 days": "90 Tage",
  "A year": "Ein Jahr",
  Accounts: "Konten",
  "People who wrote": "Leute, die geschrieben haben",
  "each person once, in however many workspaces": "jede Person einmal, egal in wie vielen Workspaces",
  "Files sent": "Gesendete Dateien",
  "Size of all files sent": "Größe aller gesendeten Dateien",
  "Voice messages": "Sprachnachrichten",
  Calls: "Anrufe",
  By: "Pro",
  day: "Tag",
  week: "Woche",
  "Counts only: nobody's own messages, no list of who wrote most, nothing that was said. Where fewer than {n} people wrote in a room on a day, nothing of what happened there is shown, and it is left out of every total. Days are in UTC, and counted every hour.":
    "Nur Zahlen: keine Nachrichten einzelner Personen, keine Liste, wer am meisten schreibt, nichts von dem, was gesagt wurde. Wo an einem Tag weniger als {n} Leute in einem Raum geschrieben haben, wird nichts davon angezeigt, und es fehlt in jeder Summe. Tage sind in UTC und werden stündlich gezählt.",
  "Nothing counted in this range yet. The first count is made within an hour of the start.": "In diesem Zeitraum wurde noch nichts gezählt. Die erste Zählung kommt innerhalb einer Stunde nach dem Start.",
  "The same numbers as a table": "Dieselben Zahlen als Tabelle",
  "By {period}": "Pro {period}",
  "Week of": "Woche ab",
  Day: "Tag",
  "New accounts": "Neue Konten",
  Joined: "Beigetreten",
  "By workspace": "Nach Workspace",
  "By room": "Nach Raum",
  "The workspaces where something was written in the range, the busiest first.": "Die Workspaces, in denen im Zeitraum etwas geschrieben wurde, die aktivsten zuerst.",
  "Public rooms by name. Private rooms are counted together, and so are conversations: none of them is named here.":
    "Öffentliche Räume mit Namen. Private Räume werden zusammen gezählt, Unterhaltungen ebenso: Keiner davon wird hier genannt.",
  "Nothing was written in the range.": "Im Zeitraum wurde nichts geschrieben.",
  "a room since deleted": "ein inzwischen gelöschter Raum",
  "Private rooms, together": "Private Räume, zusammen",
  "Conversations, together": "Unterhaltungen, zusammen",
  "Download as CSV": "Als CSV herunterladen",
  "The workspaces as CSV": "Die Workspaces als CSV",
  "The rooms as CSV": "Die Räume als CSV",

  // the privacy page
  "Your drafts": "Deine Entwürfe",
  "{label}: what you have started writing in a room or a thread and not sent yet, so that you can finish it on another device: words only, never a file. Only you can read it. It goes when you send it, when you can no longer read the room, and after {n} days untouched. If you choose in your settings to keep drafts on your device only, it never reaches this server.":
    "{label}: was du in einem Raum oder Thread angefangen und noch nicht gesendet hast, damit du es auf einem anderen Gerät fertig schreiben kannst: nur Text, nie eine Datei. Nur du kannst es lesen. Es verschwindet, wenn du es sendest, wenn du den Raum nicht mehr lesen kannst, und nach {n} Tagen ohne Änderung. Wenn du in deinen Einstellungen wählst, Entwürfe nur auf deinem Gerät zu behalten, erreicht es diesen Server nie.",
  "How you arranged your sidebar": "Wie du deine Seitenleiste geordnet hast",
  "{label}: the sections you made of it and the rooms in each. Only you see them, and they are in your copy of your data.":
    "{label}: die Abschnitte, die du angelegt hast, und die Räume in jedem. Nur du siehst sie, und sie sind in der Kopie deiner Daten.",
  "A copy of a draft is kept on this server too, for your other devices, unless you choose otherwise in your settings; signing out forgets the drafts this browser kept.":
    "Eine Kopie eines Entwurfs wird auch auf diesem Server gespeichert, für deine anderen Geräte, außer du wählst in deinen Einstellungen etwas anderes; beim Abmelden vergisst dieser Browser die Entwürfe, die er gespeichert hat.",
  "A workspace's owners and admins see statistics of it, which are counts: messages, files, calls and members by day or week, and by public room. They never say who wrote what or how much any one person wrote, and a count among fewer than {n} people is held back, and left out of every total.":
    "Die Inhaber und Admins eines Workspaces sehen seine Statistiken, und das sind Zahlen: Nachrichten, Dateien, Anrufe und Mitglieder pro Tag oder Woche und pro öffentlichem Raum. Sie sagen nie, wer was geschrieben hat oder wie viel eine einzelne Person geschrieben hat, und eine Zahl, die weniger als {n} Leute betrifft, wird zurückgehalten und fehlt in jeder Summe.",

  // the security log
  "downloaded the statistics": "hat die Statistiken heruntergeladen",
};

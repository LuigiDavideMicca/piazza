// German: 0.9 - the attack round: limits on uploads, sign-ins and archives, and the export that skips a file it cannot read
export const limits: Record<string, string> = {
  "a NUL character is not text": "ein NUL-Zeichen ist kein Text",
  "too many failed sign-ins for this account": "zu viele fehlgeschlagene Anmeldungen für dieses Konto",
  "a piece of this import is already on its way": "ein Teil dieses Imports ist schon unterwegs",
  "could not read the piece": "der Teil konnte nicht gelesen werden",
  "this server is short of disk space: no file is taken until some is freed": "auf diesem Server wird der Speicherplatz knapp: Bis wieder etwas frei ist, wird keine Datei angenommen",
  "you have uploaded the {n} MB of files one person may upload here in a day: try again tomorrow": "du hast die {n} MB an Dateien hochgeladen, die eine Person hier pro Tag hochladen darf: Versuch es morgen wieder",
  "an emoji is at most {n} pixels on a side": "ein Emoji ist höchstens {n} Pixel breit und hoch",
  "a face is at most {n} pixels on a side": "ein Profilbild ist höchstens {n} Pixel breit und hoch",
  "The most one person may upload in a day, in every workspace together (0: no limit)": "Wie viel eine Person pro Tag hochladen darf, in allen Workspaces zusammen (0: keine Grenze)",
  "{n} files could not be read on this server and are not in the export: their messages still name them, and the server's log says which.": "{n} Dateien konnten auf diesem Server nicht gelesen werden und sind nicht im Export: Ihre Nachrichten nennen sie weiterhin, und das Log des Servers sagt, welche es sind.",
  "1 file could not be read on this server and is not in the export: its message still names it, and the server's log says which.": "1 Datei konnte auf diesem Server nicht gelesen werden und ist nicht im Export: Ihre Nachricht nennt sie weiterhin, und das Log des Servers sagt, welche es ist.",
};

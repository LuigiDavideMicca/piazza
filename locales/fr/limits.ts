// French: 0.9 - the attack round: limits on uploads, sign-ins and archives, and the export that skips a file it cannot read
export const limits: Record<string, string> = {
  "a NUL character is not text": "un caractère NUL n'est pas du texte",
  "too many failed sign-ins for this account": "trop de connexions échouées pour ce compte",
  "a piece of this import is already on its way": "une partie de cette importation est déjà en route",
  "could not read the piece": "impossible de lire cette partie",
  "this server is short of disk space: no file is taken until some is freed": "ce serveur manque d'espace disque : aucun fichier n'est accepté tant qu'il n'y en a pas de libéré",
  "you have uploaded the {n} MB of files one person may upload here in a day: try again tomorrow": "vous avez envoyé les {n} Mo de fichiers qu'une personne peut envoyer ici en un jour : réessayez demain",
  "an emoji is at most {n} pixels on a side": "un emoji fait au plus {n} pixels de côté",
  "a face is at most {n} pixels on a side": "une photo de profil fait au plus {n} pixels de côté",
  "The most files one person may upload in a day, in every workspace together (0: no limit)": "Le maximum de fichiers qu'une personne peut envoyer en un jour, dans tous les espaces de travail réunis (0 : pas de limite)",
  "{n} files could not be read on this server and are not in the export: their messages still name them, and the server's log says which.": "{n} fichiers ne peuvent pas être lus sur ce serveur et ne sont pas dans l'export : leurs messages les nomment encore, et le journal du serveur dit lesquels.",
};

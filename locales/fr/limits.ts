// French: 0.9 - the attack round: limits on uploads, sign-ins and archives, and the export that skips a file it cannot read
export const limits: Record<string, string> = {
  "a NUL character is not text": "un caractère NUL n'est pas du texte",
  "too many failed sign-ins for this account": "trop de tentatives de connexion échouées pour ce compte",
  "a piece of this import is already on its way": "une partie de cette importation est déjà en cours d'envoi",
  "could not read the piece": "impossible de lire cette partie",
  "this server is short of disk space: no file is taken until some is freed": "ce serveur manque d'espace disque : aucun fichier n'est accepté tant que de la place n'a pas été libérée",
  "you have uploaded the {n} MB of files one person may upload here in a day: try again tomorrow": "vous avez atteint la limite de {n} Mo de fichiers envoyés par personne et par jour : réessayez demain",
  "an emoji is at most {n} pixels on a side": "un emoji fait au plus {n} pixels de côté",
  "a face is at most {n} pixels on a side": "une photo de profil fait au plus {n} pixels de côté",
  "The most one person may upload in a day, in every workspace together (0: no limit)": "Le volume maximal qu'une personne peut envoyer par jour, tous espaces de travail confondus (0 : pas de limite)",
  "{n} files could not be read on this server and are not in the export: their messages still name them, and the server's log says which.": "{n} fichiers n'ont pas pu être lus sur ce serveur et ne figurent pas dans l'export : leurs messages les mentionnent toujours, et le journal du serveur indique lesquels.",
  "1 file could not be read on this server and is not in the export: its message still names it, and the server's log says which.": "1 fichier n'a pas pu être lu sur ce serveur et ne figure pas dans l'export : son message le mentionne toujours, et le journal du serveur indique lequel.",
};

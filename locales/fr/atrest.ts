// French: files encrypted where they are kept - the privacy page's sentence and the admin page's line
export const atrest: Record<string, string> = {
  "Files - attachments, pictures, emoji, and the words read out of documents for search - are kept encrypted where this server stores them, with a key kept apart from them: a copy of the disk or of the storage alone does not open them. The server opens a file to show it to whoever may see it, so {operator} can read them too. Their names and sizes, and the messages themselves, are not encrypted this way.": "Les fichiers (pièces jointes, images, emoji, et le texte extrait des documents pour la recherche) sont stockés chiffrés là où ce serveur les conserve, avec une clé gardée à part : une copie du disque ou du stockage ne suffit pas à les ouvrir. Le serveur ouvre un fichier pour le montrer aux personnes autorisées à le voir, donc {operator} peut aussi les lire. Leurs noms et leurs tailles, ainsi que les messages eux-mêmes, ne sont pas chiffrés de cette façon.",
  "Files are kept as they were sent, on this server's disk or in the storage it uses.": "Les fichiers sont stockés tels qu'ils ont été envoyés, sur le disque de ce serveur ou dans le stockage qu'il utilise.",
  "Files at rest: {state}": "Fichiers stockés : {state}",
  "kept as they were sent - set DATA_KEY to seal them": "stockés tels qu'ils ont été envoyés - définissez DATA_KEY pour les chiffrer",
  "sealed with key {key}, and what was kept before is being sealed": "chiffrés avec la clé {key}, et ce qui était stocké auparavant est en cours de chiffrement",
  "sealed with key {key}": "chiffrés avec la clé {key}",
  "files that cannot be opened: {n}, named in the log": "fichiers impossibles à ouvrir : {n}, nommés dans le journal",
};

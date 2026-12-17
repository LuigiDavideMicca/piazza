// Spanish: 0.9 - the attack round: limits on uploads, sign-ins and archives, and the export that skips a file it cannot read
export const limits: Record<string, string> = {
  "a NUL character is not text": "un carácter NUL no es texto",
  "too many failed sign-ins for this account": "demasiados inicios de sesión fallidos para esta cuenta",
  "a piece of this import is already on its way": "ya está llegando una parte de esta importación",
  "could not read the piece": "no se pudo leer la parte",
  "this server is short of disk space: no file is taken until some is freed": "este servidor se está quedando sin espacio en disco: no se acepta ningún archivo hasta que se libere algo",
  "you have uploaded the {n} MB of files one person may upload here in a day: try again tomorrow": "has subido los {n} MB de archivos que una persona puede subir aquí en un día: inténtalo de nuevo mañana",
  "an emoji is at most {n} pixels on a side": "un emoji tiene como máximo {n} píxeles por lado",
  "a face is at most {n} pixels on a side": "una imagen de perfil tiene como máximo {n} píxeles por lado",
  "The most one person may upload in a day, in every workspace together (0: no limit)": "Lo máximo que una persona puede subir al día, sumando todos los espacios de trabajo (0: sin límite)",
  "{n} files could not be read on this server and are not in the export: their messages still name them, and the server's log says which.": "{n} archivos no se pueden leer en este servidor y no están en la exportación: sus mensajes siguen mencionándolos, y el registro del servidor indica cuáles.",
  "1 file could not be read on this server and is not in the export: its message still names it, and the server's log says which.": "1 archivo no se puede leer en este servidor y no está en la exportación: su mensaje sigue mencionándolo, y el registro del servidor indica cuál.",
};

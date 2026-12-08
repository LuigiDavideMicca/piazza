// Spanish: the sections of the sidebar, drafts that follow a person to their other devices, and the statistics of a workspace
export const more: Record<string, string> = {
  // refusals
  "a section's name is 1 to 40 characters": "el nombre de una sección tiene entre 1 y 40 caracteres",
  "up to 50 sections in a workspace": "como máximo 50 secciones por espacio de trabajo",
  "you have a section by that name already": "ya tienes una sección con ese nombre",
  "could not read your sections": "no se pudieron leer tus secciones",
  "no such section": "esa sección no existe",
  "could not read the draft": "no se pudo leer el borrador",
  "could not save the draft": "no se pudo guardar el borrador",
  "you keep your drafts on this device only: Settings says so": "guardas tus borradores solo en este dispositivo: así lo indicaste en la Configuración",
  "thread must be a number": "el hilo debe ser un número",
  "the message answered is not in this room": "el mensaje al que respondes no está en esta sala",
  "could not read the statistics": "no se pudieron leer las estadísticas",
  '"day" or "week"': '"day" o "week"',
  '"periods" or "rooms"': '"periods" o "rooms"',
  "a day written as 2026-12-31": "una fecha con el formato 2026-12-31",
  "a range of up to two years, its first day before its last": "un intervalo de dos años como máximo, con el primer día antes del último",

  // the sections of the sidebar
  "Name of the section": "Nombre de la sección",
  "Options of the section {section}": "Opciones de la sección {section}",
  "Move up": "Subir",
  "Move down": "Bajar",
  "yes, delete it: its rooms go back where they were": "sí, elimínala: sus salas vuelven a donde estaban",
  "Delete the section": "Eliminar la sección",
  "Drag a room here, or move it from its header.": "Arrastra una sala aquí, o muévela desde su cabecera.",
  "Move a room here from its header.": "Mueve una sala aquí desde su cabecera.",
  "Name of the new section": "Nombre de la nueva sección",
  "New section": "Nueva sección",
  "Clients, Team…": "Clientes, Equipo…",
  Cancel: "Cancelar",
  "The section of your sidebar {room} is in": "La sección de tu barra lateral en la que está {room}",
  "in no section": "en ninguna sección",

  // drafts
  "Keep drafts on this device only": "Guardar los borradores solo en este dispositivo",
  "What you start writing stays in the browser you write it in, and nowhere else. Another device does not see it.":
    "Lo que empiezas a escribir se queda en el navegador donde lo escribes, y en ningún otro sitio. Otro dispositivo no lo ve.",
  "What you start writing is kept for you on this server, so that you can finish it on another device. Only you can read it; it goes when you send it, and after {n} days untouched.":
    "Lo que empiezas a escribir se guarda para ti en este servidor, para que puedas terminarlo en otro dispositivo. Solo tú puedes leerlo; se borra cuando lo envías o tras {n} días sin tocarlo.",
  "Your profile, the workspaces you are in, every message you wrote, the sections of your sidebar and your drafts, as one JSON file.":
    "Tu perfil, los espacios de trabajo en los que estás, cada mensaje que escribiste, las secciones de tu barra lateral y tus borradores, en un solo archivo JSON.",

  // statistics
  Statistics: "Estadísticas",
  "How {workspace} is used, in counts: what was written and sent, by how many people, and how it grows.":
    "Cómo se usa {workspace}, en cifras: lo que se escribió y se envió, cuántas personas lo hicieron y cómo crece.",
  "{title}: {last} at the end of the range, at most {most}.": "{title}: {last} al final del intervalo, como máximo {most}.",
  "{title}: {sum} over {n} periods, at most {most} in one.": "{title}: {sum} en {n} periodos, como máximo {most} en uno.",
  "fewer than {n}": "menos de {n}",
  "Dashed: fewer than {n}, held back so that nobody can be picked out.": "Línea discontinua: menos de {n}, oculto para que nadie pueda ser identificado.",
  "30 days": "30 días",
  "90 days": "90 días",
  "A year": "Un año",
  Accounts: "Cuentas",
  "People who wrote": "Personas que escribieron",
  "each person once, in however many workspaces": "cada persona cuenta una sola vez, sin importar en cuántos espacios de trabajo",
  "Files sent": "Archivos enviados",
  "Size of all files sent": "Tamaño de todos los archivos enviados",
  "Voice messages": "Mensajes de voz",
  Calls: "Llamadas",
  By: "Por",
  day: "día",
  week: "semana",
  "Counts only: nobody's own messages, no list of who wrote most, nothing that was said. Where fewer than {n} people wrote in a room on a day, nothing of what happened there is shown, and it is left out of every total. Days are in UTC, and counted every hour.":
    "Solo recuentos: ni los mensajes de nadie, ni una lista de quién escribió más, ni nada de lo que se dijo. Si un día escribieron en una sala menos de {n} personas, no se muestra nada de lo que pasó allí ese día, y queda fuera de todos los totales. Los días van en UTC y se cuentan cada hora.",
  "Nothing counted in this range yet. The first count is made within an hour of the start.": "Todavía no hay nada contado en este intervalo. El primer recuento se hace en la hora siguiente al arranque.",
  "The same numbers as a table": "Las mismas cifras en una tabla",
  "By {period}": "Por {period}",
  "Week of": "Semana del",
  Day: "Día",
  "New accounts": "Cuentas nuevas",
  Joined: "Se unieron",
  "By workspace": "Por espacio de trabajo",
  "By room": "Por sala",
  "The workspaces where something was written in the range, the busiest first.": "Los espacios de trabajo donde se escribió algo en el intervalo, los más activos primero.",
  "Public rooms by name. Private rooms are counted together, and so are conversations: none of them is named here.":
    "Las salas públicas por su nombre. Las salas privadas se cuentan juntas, y también las conversaciones: aquí no se nombra ninguna.",
  "Nothing was written in the range.": "No se escribió nada en el intervalo.",
  "a room since deleted": "una sala que ya no existe",
  "Private rooms, together": "Salas privadas, en conjunto",
  "Conversations, together": "Conversaciones, en conjunto",
  "Download as CSV": "Descargar como CSV",
  "The workspaces as CSV": "Los espacios de trabajo como CSV",
  "The rooms as CSV": "Las salas como CSV",

  // the privacy page
  "Your drafts": "Tus borradores",
  "{label}: what you have started writing in a room or a thread and not sent yet, so that you can finish it on another device: words only, never a file. Only you can read it. It goes when you send it, when you can no longer read the room, and after {n} days untouched. If you choose in your settings to keep drafts on your device only, it never reaches this server.":
    "{label}: lo que empezaste a escribir en una sala o en un hilo y aún no enviaste, para que puedas terminarlo en otro dispositivo: solo texto, nunca un archivo. Solo tú puedes leerlo. Se borra cuando lo envías, cuando ya no puedes leer la sala o tras {n} días sin tocarlo. Si en tu configuración eliges guardar los borradores solo en tu dispositivo, nunca llega a este servidor.",
  "How you arranged your sidebar": "Cómo ordenaste tu barra lateral",
  "{label}: the sections you made of it and the rooms in each. Only you see them, and they are in your copy of your data.":
    "{label}: las secciones que creaste en ella y las salas de cada una. Solo las ves tú, y se incluyen en la copia de tus datos.",
  "A copy of a draft is kept on this server too, for your other devices, unless you choose otherwise in your settings; signing out forgets the drafts this browser kept.":
    "Una copia de cada borrador se guarda también en este servidor, para tus otros dispositivos, salvo que elijas otra cosa en tu configuración; al cerrar sesión, este navegador olvida los borradores que guardaba.",
  "A workspace's owners and admins see statistics of it, which are counts: messages, files, calls and members by day or week, and by public room. They never say who wrote what or how much any one person wrote, and a count among fewer than {n} people is held back, and left out of every total.":
    "Los propietarios y administradores de un espacio de trabajo ven sus estadísticas, que son recuentos: mensajes, archivos, llamadas y miembros por día o por semana, y por sala pública. Nunca dicen quién escribió qué ni cuánto escribió cada persona, y un recuento entre menos de {n} personas queda oculto y fuera de todos los totales.",

  // the security log
  "downloaded the statistics": "descargó las estadísticas",
};

// the stream of events a token listens on, and the api's reference (0.8)
export const bots: Record<string, string> = {
  "A token can also listen: {stream} sends what happens in the rooms it reads, as it happens. Every route, and which of them a token reaches, is in {reference}; this server gives the same as {spec}.":
    "Un token también puede escuchar: {stream} envía lo que pasa en las salas que lee, mientras pasa. Cada ruta, y cuáles alcanza un token, está en {reference}; este servidor da lo mismo como {spec}.",
  "the api's reference":
    "la referencia de la api",
  "the stream of events is for a token: a page hears its rooms on its own socket":
    "el flujo de eventos es para un token: una página escucha sus salas en su propio socket",
  "ask for events the stream sends, by name, separated by commas":
    "pide eventos que el flujo envía, por nombre, separados por comas",
  "that is as many streams as a token, or an account, holds at once: close one first":
    "ya son todos los flujos que un token, o una cuenta, mantiene a la vez: cierra uno primero",
  "A bot of the workspace, and a script somebody runs with a token of their own, may listen to the rooms they can read as things happen there: the messages, the reactions and, when it asks for them, who is typing and who is around - what that bot or that person would see on the page, and only while they may see it. Nothing more is kept for them.":
    "Un bot del espacio de trabajo, y un script que alguien usa con un token propio, pueden escuchar las salas que pueden leer mientras pasan las cosas: los mensajes, las reacciones y, si lo pide, quién está escribiendo y quién está presente - lo que ese bot o esa persona vería en la página, y solo mientras pueda verlo. No se guarda nada más para ellos.",
};

// the stream of events a token listens on, and the api's reference (0.8)
export const bots: Record<string, string> = {
  "A token can also listen: {stream} sends what happens in the rooms it reads, as it happens. Every route, and which of them a token reaches, is in {reference}; this server gives the same as {spec}.":
    "Um token também pode ouvir: {stream} envia o que acontece nas salas que ele lê, à medida que acontece. Cada rota, e quais um token alcança, está em {reference}; este servidor oferece o mesmo como {spec}.",
  "the api's reference":
    "a referência da API",
  "the stream of events is for a token: a page hears its rooms on its own socket":
    "o fluxo de eventos é para um token: uma página ouve as suas salas no próprio socket",
  "ask for events the stream sends, by name, separated by commas":
    "peça eventos que o fluxo envia, pelo nome, separados por vírgulas",
  "that is as many streams as a token, or an account, holds at once: close one first":
    "já são todos os fluxos que um token, ou uma conta, mantém ao mesmo tempo: feche um primeiro",
  "A bot of the workspace, and a script somebody runs with a token of their own, may listen to the rooms they can read as things happen there: the messages, the reactions and, when it asks for them, who is typing and who is around - what that bot or that person would see on the page, and only while they may see it. Nothing more is kept for them.":
    "Um bot do espaço de trabalho, e um script que alguém usa com um token próprio, podem ouvir as salas que podem ler enquanto as coisas acontecem lá: as mensagens, as reações e, se pedirem, quem está escrevendo e quem está presente - o que esse bot ou essa pessoa veria na página, e só enquanto puder ver. Nada mais é guardado para eles.",
};

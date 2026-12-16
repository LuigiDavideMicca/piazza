// the stream of events a token listens on, and the api's reference (0.8)
export const bots: Record<string, string> = {
  "A token can also listen: {stream} sends what happens in the rooms it reads, as it happens. Every route, and which of them a token reaches, is in {reference}; this server gives the same as {spec}.":
    "Токен может и слушать: {stream} присылает то, что происходит в комнатах, которые он читает, в тот же момент. Все маршруты и то, какие из них доступны токену, описаны в {reference}; этот сервер отдаёт то же самое как {spec}.",
  "the api's reference":
    "справочнике API",
  "the stream of events is for a token: a page hears its rooms on its own socket":
    "поток событий — для токена: страница слушает свои комнаты через собственный сокет",
  "ask for events the stream sends, by name, separated by commas":
    "укажите события, которые присылает поток, по именам через запятую",
  "that is as many streams as a token, or an account, holds at once: close one first":
    "это предел потоков, которые токен или учётная запись держат одновременно: сначала закройте один",
  "A bot of the workspace, and a script somebody runs with a token of their own, may listen to the rooms they can read as things happen there: the messages, the reactions and, when it asks for them, who is typing and who is around - what that bot or that person would see on the page, and only while they may see it. Nothing more is kept for them.":
    "Бот пространства и скрипт, который кто-то запускает со своим токеном, могут слушать комнаты, которые им доступны, пока там что-то происходит: сообщения, реакции и, если попросят, кто печатает и кто на месте - то же, что этот бот или этот человек увидел бы на странице, и только пока ему это видно. Больше для них ничего не хранится.",
};

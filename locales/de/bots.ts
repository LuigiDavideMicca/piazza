// the stream of events a token listens on, and the api's reference (0.8)
export const bots: Record<string, string> = {
  "A token can also listen: {stream} sends what happens in the rooms it reads, as it happens. Every route, and which of them a token reaches, is in {reference}; this server gives the same as {spec}.":
    "Ein Token kann auch zuhören: {stream} sendet in Echtzeit, was in den Räumen passiert, die er liest. Jede Route und welche davon ein Token erreicht, steht in {reference}; dieser Server liefert dasselbe als {spec}.",
  "the api's reference":
    "der API-Referenz",
  "the stream of events is for a token: a page hears its rooms on its own socket":
    "der Event-Stream ist für Tokens: Eine Seite hört ihre Räume über ihren eigenen Socket",
  "ask for events the stream sends, by name, separated by commas":
    "fordere die Events, die der Stream senden soll, per Namen an, durch Kommas getrennt",
  "that is as many streams as a token, or an account, holds at once: close one first":
    "so viele Streams kann ein Token oder ein Konto gleichzeitig offen halten: Schließ zuerst einen",
  "A bot of the workspace, and a script somebody runs with a token of their own, may listen to the rooms they can read as things happen there: the messages, the reactions and, when it asks for them, who is typing and who is around - what that bot or that person would see on the page, and only while they may see it. Nothing more is kept for them.":
    "Ein Bot des Workspaces und ein Skript, das jemand mit einem eigenen Token laufen lässt, dürfen den Räumen zuhören, die sie lesen können, während dort etwas passiert: die Nachrichten, die Reaktionen und, wenn danach gefragt wird, wer gerade tippt und wer da ist – was dieser Bot oder diese Person auf der Seite sehen würde, und nur, solange sie es sehen dürfen. Für sie wird nichts weiter gespeichert.",
};

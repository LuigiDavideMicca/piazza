// the stream of events a token listens on, and the api's reference (0.8)
export const bots: Record<string, string> = {
  "A token can also listen: {stream} sends what happens in the rooms it reads, as it happens. Every route, and which of them a token reaches, is in {reference}; this server gives the same as {spec}.":
    "Un token può anche ascoltare: {stream} invia quello che succede nelle stanze che legge, mentre succede. Ogni percorso, e quali raggiunge un token, è in {reference}; questo server offre lo stesso in formato {spec}.",
  "the api's reference":
    "il riferimento dell'api",
  "the stream of events is for a token: a page hears its rooms on its own socket":
    "il flusso di eventi è per un token: una pagina ascolta le sue stanze sul proprio socket",
  "ask for events the stream sends, by name, separated by commas":
    "chiedi eventi che il flusso invia, per nome, separati da virgole",
  "that is as many streams as a token, or an account, holds at once: close one first":
    "sono già tutti i flussi che un token, o un account, tiene aperti insieme: chiudine uno prima",
  "A bot of the workspace, and a script somebody runs with a token of their own, may listen to the rooms they can read as things happen there: the messages, the reactions and, when it asks for them, who is typing and who is around - what that bot or that person would see on the page, and only while they may see it. Nothing more is kept for them.":
    "Un bot dell'area di lavoro, e uno script che qualcuno usa con un proprio token, possono ascoltare le stanze che possono leggere mentre vi succedono le cose: i messaggi, le reazioni e, se lo chiede, chi sta scrivendo e chi è presente - quello che quel bot o quella persona vedrebbe sulla pagina, e solo finché può vederlo. Per loro non si conserva nient'altro.",
};

// Italian: signing in and up, the account's own page, the list of workspaces, the instance's admin page
export const account: Record<string, string> = {
  // said in more than one place
  Admin: "Amministrazione",
  Workspaces: "Aree di lavoro",
  You: "Tu",
  "log out": "esci",
  "Your workspaces": "Le tue aree di lavoro",
  "Back to your workspaces": "Torna alle tue aree di lavoro",
  "Create an account": "Crea un account",
  "Continue with {sso}": "Continua con {sso}",
  Email: "Email",
  Password: "Password",
  Name: "Nome",
  "Your password": "La tua password",
  "New password": "Nuova password",
  "at least 10 characters": "almeno 10 caratteri",
  "Change the password": "Cambia la password",
  "This link is spent": "Questo link non è più valido",
  "that did not work": "non ha funzionato",
  "unknown action": "azione sconosciuta",
  "the connection dropped": "è caduta la connessione",
  "too much is happening at once. Try again in a moment": "troppe richieste insieme. Riprova tra un momento",
  owner: "proprietario",
  admin: "amministratore",
  member: "membro",
  guest: "ospite",

  // log in
  "Welcome back": "Di nuovo in piazza",
  "Username or email": "Nome utente o email",
  "The code your authenticator shows": "Il codice che mostra la tua app di autenticazione",
  "Six digits, or one of the codes you kept for a lost phone. Type your password again with it.":
    "Sei cifre, oppure uno dei codici che hai messo da parte per quando non hai il telefono. Insieme al codice, scrivi di nuovo la password.",
  "Forgot your password?": "Hai dimenticato la password?",
  "New here? {link}.": "Prima volta qui? {link}.",
  "Password changed. Log in with the new one.": "Password cambiata. Accedi con quella nuova.",
  "Address confirmed. Log in to carry on.": "Indirizzo confermato. Accedi per continuare.",
  "Your account and what was only yours are deleted. Arrivederci.": "Il tuo account e ciò che era soltanto tuo sono stati eliminati. Arrivederci.",
  "That sign-in did not complete. Try it again.": "L'accesso non è andato a buon fine. Riprova.",
  "That sign-in ran out of time. Begin it again.": "Il tempo per completare l'accesso è scaduto. Ricomincia.",
  "The sign-in service has confirmed who you are. This server asks for your second step as well.":
    "Il servizio di accesso ha confermato chi sei. Questo server chiede anche il tuo secondo passaggio.",
  "Six digits, or one of the codes you kept for a lost phone.":
    "Sei cifre, oppure uno dei codici che hai messo da parte per quando non hai il telefono.",
  "this server asks for a second step at sign-in: set yours up to go on":
    "questo server chiede un secondo passaggio all'accesso: configura il tuo per continuare",
  "The sign-in service could not be reached. Try again in a moment, or use your password.":
    "Il servizio di accesso non è raggiungibile. Riprova tra un momento, oppure usa la password.",
  "The sign-in service has not confirmed your email address, so it names no account here.":
    "Il servizio di accesso non ha confermato il tuo indirizzo email, quindi qui non corrisponde a nessun account.",
  "Accounts on this server are for other addresses than the one you signed in with.":
    "Gli account su questo server sono riservati a indirizzi diversi da quello con cui hai fatto l'accesso.",
  "There is no account here for that address. This server makes new ones from an invite link: follow yours and create the account there, then sign in this way.":
    "Qui non c'è un account per quell'indirizzo. Su questo server i nuovi account nascono da un link d'invito: apri il tuo e crea l'account da lì, poi accedi in questo modo.",
  "wrong name or password": "nome o password errati",
  "too many attempts. Try again in a minute": "troppi tentativi. Riprova tra un minuto",
  "too many people are signing in at once. Try again in a moment": "troppe persone stanno accedendo insieme. Riprova tra un momento",

  // sign up
  "By invitation": "Su invito",
  "The square is full": "La piazza è piena",
  "Accounts on this server start from an invite link. Ask somebody who is already inside to write you one, and open it.":
    "Su questo server gli account nascono da un link d'invito. Chiedi a qualcuno che è già dentro di preparartene uno, e aprilo.",
  "This server is not taking new accounts.": "Questo server non accetta nuovi account.",
  "Whoever runs it answers at {link}.": "Chi lo gestisce risponde a {link}.",
  "Already have an account? {link}.": "Hai già un account? {link}.",
  "Already have one? {link}.": "Ne hai già uno? {link}.",
  "Take a house on the square": "Prendi casa in piazza",
  "This is the first account of this server: it will be its admin.": "Questo è il primo account di questo server: ne sarà l'amministratore.",
  "Your name": "Il tuo nome",
  Username: "Nome utente",
  "a letter goes there to confirm it is yours": "lì arriva un'email per confermare che è tuo",
  "how you get back in if the password is lost": "serve per rientrare se perdi la password",
  "what people type after @ to call you": "ciò che gli altri scrivono dopo la @ per chiamarti",
  "Create the account": "Crea l'account",
  "Accounts here are for addresses at {domains}.": "Qui gli account sono riservati agli indirizzi di {domains}.",
  "By creating an account you agree to the {terms} of this server and to how it handles what you write, which the {privacy} page sets out.":
    "Creando un account accetti i {terms} di questo server e il modo in cui tratta ciò che scrivi, descritto nella pagina sulla {privacy}.",
  terms: "termini",
  privacy: "privacy",
  "could not create the account": "non è stato possibile creare l'account",
  "too many people are signing up at once. Try again in a moment": "troppe persone stanno creando un account insieme. Riprova tra un momento",

  // a forgotten password
  "This server sends no mail, so a reset link has to be handed to you. Ask whoever runs it at {link}: they can write you one from the admin page.":
    "Questo server non invia email, quindi il link per reimpostare la password deve dartelo qualcuno. Chiedi a chi lo gestisce, all'indirizzo {link}: può prepararne uno dalla pagina di amministrazione.",
  "This server sends no mail, so a reset link has to be handed to you. Ask whoever runs it: they can write you one from the admin page.":
    "Questo server non invia email, quindi il link per reimpostare la password deve dartelo qualcuno. Chiedi a chi lo gestisce: può prepararne uno dalla pagina di amministrazione.",
  "Back to log in": "Torna all'accesso",
  "check your inbox": "controlla la posta",
  "A letter is on its way": "Un'email è in arrivo",
  "If {email} has an account here, a link to choose a new password was just sent to it. It works once, for an hour.":
    "Se {email} ha un account qui, a quell'indirizzo abbiamo appena inviato un link per scegliere una nuova password. Funziona una volta sola, per un'ora.",
  "Nothing after a few minutes? Look in the spam folder, or {link}.": "Dopo qualche minuto non è arrivato niente? Guarda nella cartella dello spam, oppure {link}.",
  "try again": "riprova",
  "Write the address your account was made with, and a link to choose a new password will go to it.":
    "Scrivi l'indirizzo con cui hai creato l'account: lì arriverà un link per scegliere una nuova password.",
  "Send the link": "Invia il link",
  "Remembered it? {link}.": "Ti è tornata in mente? {link}.",
  "A reset link works once, and for a limited time. This one was used already, or has expired.":
    "Un link di reimpostazione funziona una volta sola, e per un tempo limitato. Questo è già stato usato, oppure è scaduto.",
  "Ask for a new one": "Chiedine uno nuovo",
  "Choose a new password": "Scegli una nuova password",
  "Ciao {name}. Every browser signed in with the old one will be signed out.": "Ciao {name}. Tutti i browser in cui avevi fatto l'accesso con la vecchia password verranno disconnessi.",
  "And again": "Ripetila",
  "the two passwords are not the same": "le due password non coincidono",

  // confirming an address
  "It was used already, or it has expired. A new one is a click away, from your workspaces page.":
    "È già stato usato, oppure è scaduto. Per averne uno nuovo basta un clic, dalla pagina delle tue aree di lavoro.",
  "one more step": "ancora un passaggio",
  "Is this address yours?": "Questo indirizzo è tuo?",
  "Confirm it, and this server knows where to reach you if the password is ever lost.":
    "Confermalo, così questo server sa dove trovarti se un giorno perdi la password.",
  "Yes, confirm it": "Sì, confermalo",

  // an invite
  "No room yet": "Non c'è ancora posto",
  "{workspace} is full. Your invite still stands: ask {person} to make room, then open this link again.":
    "{workspace} è al completo. Il tuo invito resta valido: chiedi a {person} di fare posto, poi riapri questo link.",
  "This door is closed": "Questa porta è chiusa",
  "The invite was used, revoked, or has expired. Ask whoever sent it for a new one.":
    "L'invito è stato usato, revocato, oppure è scaduto. Chiedine uno nuovo a chi te l'ha mandato.",
  "{person} invites you to": "{person} ti invita in",
  "You would join as {role}, and see the rooms you are let into.": "Entreresti come {role}, e vedresti le stanze in cui ti fanno entrare.",
  "You would join as {role}.": "Entreresti come {role}.",
  "Walk in as {name}": "Entra come {name}",
  "I have one": "Ne ho già uno",

  // the list of workspaces
  "Address confirmed.": "Indirizzo confermato.",
  "Confirm your address.": "Conferma il tuo indirizzo.",
  "A letter went to {email} with a link: it is how you get back in if the password is lost, and it is asked before you open a workspace.":
    "Abbiamo inviato a {email} un'email con un link: serve per rientrare se perdi la password, e la conferma ti viene chiesta prima di aprire un'area di lavoro.",
  "A letter went to {email} with a link: it is how you get back in if the password is lost.":
    "Abbiamo inviato a {email} un'email con un link: serve per rientrare se perdi la password.",
  "Sent again: look in the spam folder too.": "Inviata di nuovo: guarda anche nella cartella dello spam.",
  "Send it again": "Inviala di nuovo",
  "wrong address?": "indirizzo sbagliato?",
  "You are not in a workspace yet.": "Non fai ancora parte di nessuna area di lavoro.",
  "Open one below, or follow an invite link somebody sent you.": "Aprine una qui sotto, oppure segui un link d'invito che ti hanno mandato.",
  "Follow an invite link somebody sent you.": "Segui un link d'invito che ti hanno mandato.",
  "Open a new one": "Aprine una nuova",
  "A workspace is a square of your own: you own it, you invite who walks in, and you can take it with you or close it.":
    "Un'area di lavoro è una piazza tutta tua: è tua, inviti tu chi entra, e puoi portarla con te o chiuderla.",
  Address: "Indirizzo",
  "2 to 39 characters: letters, digits and dashes": "Da 2 a 39 caratteri: lettere, cifre e trattini",
  Open: "Apri",
  "Opening a workspace: {why}.": "Aprire un'area di lavoro: {why}.",
  "the letter could not be sent": "non è stato possibile inviare l'email",
  "could not create the workspace": "non è stato possibile creare l'area di lavoro",

  // the page nobody finds, and the one that broke
  "No such street": "Questa via non esiste",
  "This address leads nowhere on the square. It may have been a room that closed, or a link somebody mistyped.":
    "Questo indirizzo non porta da nessuna parte, in piazza. Forse era una stanza che è stata chiusa, o un link scritto male.",
  "The bell cracked": "La campana si è incrinata",
  "Something failed on our side while answering. Nothing you wrote was lost by reloading; try again in a moment.":
    "Qualcosa è andato storto dalla nostra parte mentre rispondevamo. Ricaricando la pagina non perdi nulla di ciò che hai scritto; riprova tra un momento.",

  // you: the face and the name
  "Your face": "Il tuo volto",
  "uploading…": "carico…",
  "Change the picture": "Cambia l'immagine",
  "Upload a picture": "Carica un'immagine",
  "remove it": "rimuovila",
  "A png, jpeg, webp or gif up to 4 MB. Without one you keep your maiolica tile.":
    "Un'immagine png, jpeg, webp o gif fino a 4 MB. Se non ne carichi una, resta la tua piastrella di maiolica.",
  "a picture may weigh up to 4 MB": "un'immagine può pesare al massimo 4 MB",
  "that picture could not be saved": "non è stato possibile salvare l'immagine",
  "How people see you": "Come ti vedono gli altri",
  Status: "Stato",
  "Pick a status emoji": "Scegli un'emoji per lo stato",
  "At lunch, back at three": "A pranzo, torno alle tre",
  "Status text": "Testo dello stato",
  clear: "togli",
  "It stays": "Resta",
  "until you change it": "finché non lo cambi",
  "for half an hour": "per mezz'ora",
  "for an hour": "per un'ora",
  "for four hours": "per quattro ore",
  "for a day": "per un giorno",
  "for a week": "per una settimana",
  "this one ends by itself": "questo finisce da solo",
  "About you": "Qualcosa su di te",
  "What you do, where you are, what to ask you about": "Di cosa ti occupi, dove sei, cosa ti si può chiedere",
  "Your username is @{username}. It is how people mention you, and it does not change.":
    "Il tuo nome utente è @{username}. È così che gli altri ti menzionano, e non cambia.",
  "Saved. Everyone sees it now.": "Salvato. Ora lo vedono tutti.",
  Save: "Salva",
  "Saved.": "Salvato.",

  // you: the address and the password
  "Email address": "Indirizzo email",
  confirmed: "confermato",
  "not confirmed": "non confermato",
  "Nobody in your workspaces sees it.": "Nelle tue aree di lavoro non lo vede nessuno.",
  "It is where a password reset goes.": "È lì che arriva il link per reimpostare la password.",
  "This server sends no mail: it is how whoever runs it knows the account is yours.":
    "Questo server non invia email: l'indirizzo serve a chi lo gestisce per sapere che l'account è tuo.",
  "Send the confirmation again": "Invia di nuovo la conferma",
  "Sent. Look in the spam folder too.": "Inviata. Guarda anche nella cartella dello spam.",
  "Change it": "Cambialo",
  "New address": "Nuovo indirizzo",
  "Change the address": "Cambia l'indirizzo",
  "Changed. A letter went to the new address to confirm it.": "Cambiato. Abbiamo inviato un'email al nuovo indirizzo per confermarlo.",
  "Changed.": "Cambiato.",
  "Current password": "Password attuale",
  "New password, again": "Ripeti la nuova password",
  "Changed. Every other browser was signed out.": "Cambiata. Tutti gli altri browser sono stati disconnessi.",
  "the two new passwords are not the same": "le due nuove password non coincidono",

  // you: this browser, and the others
  "This browser, and the others": "Questo browser, e gli altri",
  Notifications: "Notifiche",
  "When somebody mentions you or writes to you face to face and you are not looking: with a tab in the background, and with every tab closed, on this device. What is sent is sealed for this browser alone.":
    "Quando qualcuno ti menziona o ti scrive in una conversazione e tu non stai guardando: con una scheda in secondo piano, e anche con tutte le schede chiuse, su questo dispositivo. Ciò che viene inviato è cifrato solo per questo browser.",
  "this browser has no notifications": "questo browser non supporta le notifiche",
  "the browser said no: allow notifications for this site to switch them on": "il browser ha detto di no: consenti le notifiche per questo sito per attivarle",
  "On while a tab is open. With every tab closed: {why}.": "Attive finché una scheda è aperta. Con tutte le schede chiuse: {why}.",
  "this browser cannot be reached while it is closed": "questo browser non è raggiungibile quando è chiuso",
  "this server cannot reach closed browsers right now": "in questo momento il server non riesce a raggiungere i browser chiusi",
  "the browser did not let itself be subscribed": "il browser non ha accettato l'iscrizione",
  "A letter when you are away": "Un'email quando non ci sei",
  "When somebody mentions you or writes to you and you are not here, an email goes to {email}. One per room every quarter of an hour, at most.":
    "Quando qualcuno ti menziona o ti scrive e tu non ci sei, parte un'email per {email}. Al massimo una per stanza ogni quarto d'ora.",
  "When somebody mentions you or writes to you and you are not here. It needs a confirmed address: confirm yours above.":
    "Quando qualcuno ti menziona o ti scrive e tu non ci sei. Serve un indirizzo confermato: conferma il tuo qui sopra.",
  "A letter a day about what waits": "Un'email al giorno su ciò che ti aspetta",
  "Once a day at most, and only when something is unread: how much, in which rooms, and the way there. Nothing of what was said is in the letter.":
    "Al massimo una volta al giorno, e solo se c'è qualcosa di non letto: quanto, in quali stanze, e come arrivarci. Nell'email non c'è nulla di ciò che è stato detto.",
  "Once a day at most, when something is unread. It needs a confirmed address: confirm yours above.":
    "Al massimo una volta al giorno, se c'è qualcosa di non letto. Serve un indirizzo confermato: conferma il tuo qui sopra.",
  "Not to be rung": "Non disturbare",
  "Between these hours, every day, nothing rings and no letter is written: what is said is still counted and waits for you. The hours are read on the clock of the place you name.":
    "Tra questi orari, ogni giorno, niente suona e nessuna email parte: ciò che viene detto è comunque contato e ti aspetta. Gli orari valgono secondo l'ora del luogo che indichi.",
  From: "Dalle",
  To: "Alle",
  "Where you are": "Dove ti trovi",
  "And right now": "E adesso",
  "ring again": "torna a suonare",
  "ring as usual": "suona come sempre",
  "quiet for an hour": "silenzio per un'ora",
  "quiet for two hours": "silenzio per due ore",
  "quiet for eight hours": "silenzio per otto ore",
  "quiet for a day": "silenzio per un giorno",
  "You asked for quiet, and it is on now.": "Hai chiesto silenzio, e adesso è attivo.",
  "The language piazza speaks to you in. What people write is theirs, in theirs.":
    "La lingua in cui piazza ti parla. Ciò che le persone scrivono resta loro, nella loro lingua.",
  "as your browser asks": "quella che chiede il tuo browser",
  "The hour of the square": "L'ora della piazza",
  "It follows the clock on your wall, unless you would rather it always be one hour.":
    "Segue l'orologio di casa tua, a meno che tu non preferisca che sia sempre la stessa ora.",
  "Signed in somewhere you should not be?": "Hai un accesso aperto dove non dovresti?",
  "Sign every other browser out. This one stays.": "Disconnetti tutti gli altri browser. Questo resta.",
  "Done. Only this browser is signed in.": "Fatto. L'accesso resta solo su questo browser.",
  "Sign the others out": "Disconnetti gli altri",

  // you: the second step, and where you are signed in
  "A second step at sign-in": "Secondo passaggio all'accesso",
  "It is on. These ten codes are for the day the phone is not with you: each signs you in once, in place of the app's digits. Keep them somewhere that is not this computer. They are shown now and never again.":
    "È attivo. Questi dieci codici servono per il giorno in cui non hai il telefono con te: ognuno ti fa accedere una volta sola, al posto delle cifre dell'app. Conservali in un posto che non sia questo computer. Li vedi adesso e mai più.",
  "Recovery codes": "Codici di recupero",
  "I have kept them": "Li ho messi al sicuro",
  "On: after your password, the six digits your authenticator app shows are asked. Turning it off takes your password.":
    "Attivo: dopo la password ti vengono chieste le sei cifre che mostra la tua app di autenticazione. Per disattivarlo serve la password.",
  "Turn it off": "Disattivalo",
  "In your authenticator app, add an account by scanning this code, by {link}, or by typing this key:":
    "Nella tua app di autenticazione, aggiungi un account inquadrando questo codice, con {link}, oppure scrivendo questa chiave:",
  "QR code to scan with your authenticator app": "Codice QR da inquadrare con la tua app di autenticazione",
  "This server asks for it: once it is off, you set it up again before anything else opens.":
    "Questo server lo richiede: se lo disattivi, dovrai configurarlo di nuovo prima di poter fare altro.",
  "Set up your second step": "Configura il tuo secondo passaggio",
  "This server asks every account for a second step at sign-in. Set yours up to go on: until then, nothing else here opens.":
    "Questo server chiede a ogni account un secondo passaggio all'accesso. Configura il tuo per continuare: fino ad allora, qui non si apre nient'altro.",
  "This server asks its admins for a second step at sign-in. Set yours up to go on: until then, nothing else here opens.":
    "Questo server chiede ai suoi amministratori un secondo passaggio all'accesso. Configura il tuo per continuare: fino ad allora, qui non si apre nient'altro.",
  "this link": "questo link",
  "The six digits it shows now": "Le sei cifre che mostra adesso",
  "Turn it on": "Attivalo",
  "Other browsers you are signed in with will be signed out.": "Gli altri browser con cui hai fatto l'accesso verranno disconnessi.",
  "Off: your password alone signs you in. With a second step, whoever learns the password still needs your phone. It works with any authenticator app.":
    "Non attivo: per accedere basta la password. Con un secondo passaggio, chi scopre la password ha comunque bisogno del tuo telefono. Funziona con qualsiasi app di autenticazione.",
  "Set it up": "Configuralo",
  "{browser} on {system}": "{browser} su {system}",
  "a browser that does not say": "un browser che non dice chi è",
  "Where you are signed in": "Dove hai fatto l'accesso",
  "this one": "questo",
  "signed in {when}": "accesso: {when}",
  "last here {when}": "ultima visita: {when}",
  "yes, sign it out": "sì, disconnettilo",
  "sign it out": "disconnettilo",

  // you: your data
  "Your data": "I tuoi dati",
  "Take a copy": "Scarica una copia",
  "Your profile, the workspaces you are in and every message you wrote, as one JSON file.":
    "Il tuo profilo, le aree di lavoro di cui fai parte e tutti i messaggi che hai scritto, in un unico file JSON.",
  Download: "Scarica",
  "Delete your account": "Elimina il tuo account",
  'Your account, your profile and your place in every workspace go, and so do the workspaces only you are in. What you said in rooms other people still read stays, signed "deleted user". There is no undo.':
    'Il tuo account, il tuo profilo e il tuo posto in ogni area di lavoro spariscono, insieme alle aree di lavoro in cui ci sei solo tu. Ciò che hai detto nelle stanze che altre persone leggono ancora resta, firmato "deleted user". Non si può annullare.',
  "I want to delete it": "Voglio eliminarlo",
  'Type "delete" to confirm': 'Scrivi "delete" per confermare',
  'type "delete" to confirm': 'scrivi "delete" per confermare',
  "Delete my account for good": "Elimina definitivamente il mio account",

  // the instance's admin page
  "this instance": "questa istanza",
  people: "persone",
  workspaces: "aree di lavoro",
  messages: "messaggi",
  files: "file",
  "Accounts: {state}": "Creazione di account: {state}",
  "anybody may create one": "aperta a chiunque",
  "by invite link only": "solo con un link d'invito",
  closed: "chiusa",
  "Mail: {state}": "Posta: {state}",
  on: "attiva",
  "off - resets are handed over as links, from this page": "non attiva - le reimpostazioni si consegnano a mano come link, da questa pagina",
  "Attempt limits: {state}": "Limitazione dei tentativi: {state}",
  "off - switch RATE_LIMITS back on before anybody else can reach this server":
    "non attiva - riattiva RATE_LIMITS prima che chiunque altro possa raggiungere questo server",
  "Suspended accounts: {n}": "Account sospesi: {n}",
  "Second step at sign-in: {state}": "Secondo passaggio all'accesso: {state}",
  "asked of every account": "richiesto a ogni account",
  "asked of instance admins": "richiesto agli amministratori dell'istanza",
  "each account decides for itself": "ogni account decide per sé",
  "accounts without one: {n}": "account che non ce l'hanno: {n}",
  "After {sso}: {state}": "Dopo {sso}: {state}",
  "piazza asks for its own second step too": "piazza chiede anche il proprio secondo passaggio",
  "the second step is left to the sign-in service: piazza asks for none":
    "il secondo passaggio è lasciato al servizio di accesso: piazza non ne chiede",
  "A reset link for @{username}.": "Un link di reimpostazione per @{username}.",
  "Hand it over yourself: it works once, for a day, and whoever holds it sets the password.":
    "Consegnalo tu: funziona una volta sola, per un giorno, e chi lo ha in mano imposta la password.",
  "Reset link": "Link di reimpostazione",
  "What to look at": "Cosa guardare",
  People: "Persone",
  "What was done": "Cosa è stato fatto",
  "Nothing earlier.": "Niente di precedente.",
  "Nothing has been done from this page yet.": "Da questa pagina non è ancora stato fatto niente.",
  "What admins did from this page, newest first. Actions are recorded, never what anybody said.":
    "Ciò che gli amministratori hanno fatto da questa pagina, dal più recente. Si registrano le azioni, mai ciò che qualcuno ha detto.",
  Earlier: "Precedenti",
  "A name, a username or an address": "Un nome, un nome utente o un indirizzo",
  "A name or an address": "Un nome o un indirizzo",
  Find: "Cerca",
  "Nothing by that name.": "Niente con questo nome.",
  "{shown} earlier, of {total}.": "{shown} precedenti, su {total}.",
  "The latest {shown} of {total}.": "Gli ultimi {shown} su {total}.",
  "{total} in all.": "{total} in tutto.",
  "(you)": "(tu)",
  suspended: "sospeso",
  "(not confirmed)": "(non confermato)",
  "since {when}": "dal {when}",
  "1 workspace": "1 area di lavoro",
  "{n} workspaces": "{n} aree di lavoro",
  "1 message": "1 messaggio",
  "{n} messages": "{n} messaggi",
  "reset link": "link di reimpostazione",
  "yes, remove admin": "sì, revoca amministratore",
  "yes, make admin": "sì, rendi amministratore",
  "remove admin": "revoca amministratore",
  "make admin": "rendi amministratore",
  "let back in": "riammetti",
  "yes, suspend": "sì, sospendi",
  suspend: "sospendi",
  "yes: they lost the phone and the codes": "sì: ha perso il telefono e i codici",
  "second step off": "disattiva il secondo passaggio",
  "yes, delete the account": "sì, elimina l'account",
  delete: "elimina",
  "owned by {owners}": "di proprietà di {owners}",
  "owned by nobody": "senza proprietario",
  "{n} people": "{n} persone",
  "{size} of files": "{size} di file",
  "last word {when}": "ultimo messaggio: {when}",
  "silent so far": "finora in silenzio",
  "yes, delete it and its files": "sì, eliminala con i suoi file",
  "Suspended: signed out everywhere, and kept out.": "Sospeso: disconnesso ovunque, e tenuto fuori.",
  "Let back in.": "Riammesso.",
  "They are an instance admin now.": "Ora è amministratore dell'istanza.",
  "No longer an instance admin.": "Non è più amministratore dell'istanza.",
  "Their second step is off: the password alone signs them in, until they set it up again.":
    "Il suo secondo passaggio non è più attivo: per accedere basta la password, finché non lo configura di nuovo.",
  "Account deleted.": "Account eliminato.",
  "Workspace deleted, with its rooms and files.": "Area di lavoro eliminata, con le sue stanze e i suoi file.",

  // a guest's invite, with a last day
  "You would join as {role} until {date}, and see the rooms you are let into.":
    "Entreresti come {role} fino al {date}, e vedresti le stanze in cui vieni fatto entrare.",
};

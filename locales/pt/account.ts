// Portuguese: signing in and up, the account's own page, the list of workspaces, the instance's admin page
export const account: Record<string, string> = {
  // said in more than one place
  Admin: "Administração",
  Workspaces: "Espaços de trabalho",
  You: "Você",
  "log out": "sair",
  "Your workspaces": "Seus espaços de trabalho",
  "Back to your workspaces": "Voltar aos seus espaços de trabalho",
  "Create an account": "Criar uma conta",
  "Continue with {sso}": "Continuar com {sso}",
  Email: "E-mail",
  Password: "Senha",
  Name: "Nome",
  "Your password": "Sua senha",
  "New password": "Nova senha",
  "at least 10 characters": "pelo menos 10 caracteres",
  "Change the password": "Mudar a senha",
  "This link is spent": "Este link já não vale",
  "that did not work": "não deu certo",
  "unknown action": "ação desconhecida",
  "the connection dropped": "a conexão caiu",
  "too much is happening at once. Try again in a moment": "há pedidos demais ao mesmo tempo. Tente de novo daqui a pouco",
  owner: "proprietário",
  admin: "administrador",
  member: "membro",
  guest: "convidado",

  // log in
  "Welcome back": "Que bom ver você de novo",
  "Username or email": "Nome de usuário ou e-mail",
  "The code your authenticator shows": "O código que seu app de autenticação mostra",
  "Six digits, or one of the codes you kept for a lost phone. Type your password again with it.":
    "Seis dígitos, ou um dos códigos que você guardou para o dia em que ficasse sem o telefone. Junto com o código, escreva a senha de novo.",
  "Forgot your password?": "Esqueceu a senha?",
  "New here? {link}.": "Primeira vez aqui? {link}.",
  "Password changed. Log in with the new one.": "Senha alterada. Entre com a nova.",
  "Address confirmed. Log in to carry on.": "Endereço confirmado. Entre para continuar.",
  "Your account and what was only yours are deleted. Arrivederci.": "Sua conta e o que era só seu foram apagados. Arrivederci.",
  "That sign-in did not complete. Try it again.": "A entrada não foi concluída. Tente de novo.",
  "That sign-in ran out of time. Begin it again.": "O tempo para concluir a entrada acabou. Comece de novo.",
  "The sign-in service has confirmed who you are. This server asks for your second step as well.":
    "O serviço de autenticação confirmou quem você é. Este servidor pede também a sua segunda etapa.",
  "Six digits, or one of the codes you kept for a lost phone.":
    "Seis dígitos, ou um dos códigos que você guardou para o dia em que ficasse sem o telefone.",
  "this server asks for a second step at sign-in: set yours up to go on":
    "este servidor pede uma segunda etapa ao entrar: configure a sua para continuar",
  "The sign-in service could not be reached. Try again in a moment, or use your password.":
    "Não foi possível falar com o serviço de autenticação. Tente de novo daqui a pouco, ou use sua senha.",
  "The sign-in service has not confirmed your email address, so it names no account here.":
    "O serviço de autenticação não confirmou seu endereço de e-mail, por isso não dá para ligá-lo a nenhuma conta aqui.",
  "Accounts on this server are for other addresses than the one you signed in with.":
    "As contas deste servidor são para endereços diferentes daquele com que você entrou.",
  "There is no account here for that address. This server makes new ones from an invite link: follow yours and create the account there, then sign in this way.":
    "Não há conta aqui para esse endereço. Neste servidor, as contas novas nascem de um link de convite: abra o seu e crie a conta por lá, depois entre desta forma.",
  "wrong name or password": "nome ou senha incorretos",
  "too many attempts. Try again in a minute": "tentativas demais. Tente de novo daqui a um minuto",
  "too many people are signing in at once. Try again in a moment": "há gente demais entrando ao mesmo tempo. Tente de novo daqui a pouco",

  // sign up
  "By invitation": "Só com convite",
  "The square is full": "A praça está cheia",
  "Accounts on this server start from an invite link. Ask somebody who is already inside to write you one, and open it.":
    "Neste servidor, as contas nascem de um link de convite. Peça um a alguém que já está dentro, e abra-o.",
  "This server is not taking new accounts.": "Este servidor não está aceitando contas novas.",
  "Whoever runs it answers at {link}.": "Quem cuida dele responde em {link}.",
  "Already have an account? {link}.": "Já tem uma conta? {link}.",
  "Already have one? {link}.": "Já tem uma? {link}.",
  "Take a house on the square": "Venha morar na praça",
  "This is the first account of this server: it will be its admin.": "Esta é a primeira conta deste servidor: será a administradora dele.",
  "Your name": "Seu nome",
  Username: "Nome de usuário",
  "a letter goes there to confirm it is yours": "um e-mail vai para lá, para confirmar que o endereço é seu",
  "how you get back in if the password is lost": "é por onde você volta a entrar se perder a senha",
  "what people type after @ to call you": "o que as pessoas escrevem depois do @ para chamar você",
  "Create the account": "Criar a conta",
  "Accounts here are for addresses at {domains}.": "Aqui as contas são para endereços de {domains}.",
  "By creating an account you agree to the {terms} of this server and to how it handles what you write, which the {privacy} page sets out.":
    "Ao criar uma conta, você aceita os {terms} deste servidor e a forma como ele trata o que você escreve, descrita na página de {privacy}.",
  terms: "termos",
  privacy: "privacidade",
  "could not create the account": "não foi possível criar a conta",
  "too many people are signing up at once. Try again in a moment": "há gente demais criando conta ao mesmo tempo. Tente de novo daqui a pouco",

  // a forgotten password
  "This server sends no mail, so a reset link has to be handed to you. Ask whoever runs it at {link}: they can write you one from the admin page.":
    "Este servidor não envia e-mails, por isso o link de redefinição precisa ser entregue a você por alguém. Peça a quem cuida dele, em {link}: dá para criar um na página de administração.",
  "This server sends no mail, so a reset link has to be handed to you. Ask whoever runs it: they can write you one from the admin page.":
    "Este servidor não envia e-mails, por isso o link de redefinição precisa ser entregue a você por alguém. Peça a quem cuida dele: dá para criar um na página de administração.",
  "Back to log in": "Voltar para a entrada",
  "check your inbox": "confira sua caixa de entrada",
  "A letter is on its way": "Um e-mail está a caminho",
  "If {email} has an account here, a link to choose a new password was just sent to it. It works once, for an hour.":
    "Se {email} tem uma conta aqui, um link para escolher uma nova senha acaba de ser enviado para esse endereço. Funciona uma única vez e vale por uma hora.",
  "Nothing after a few minutes? Look in the spam folder, or {link}.": "Nada depois de alguns minutos? Olhe na pasta de spam, ou {link}.",
  "try again": "tente de novo",
  "Write the address your account was made with, and a link to choose a new password will go to it.":
    "Escreva o endereço com que sua conta foi criada, e um link para escolher uma nova senha será enviado para ele.",
  "Send the link": "Enviar o link",
  "Remembered it? {link}.": "Lembrou? {link}.",
  "A reset link works once, and for a limited time. This one was used already, or has expired.":
    "Um link de redefinição funciona uma única vez, e por tempo limitado. Este já foi usado, ou expirou.",
  "Ask for a new one": "Pedir um novo",
  "Choose a new password": "Escolha uma nova senha",
  "Ciao {name}. Every browser signed in with the old one will be signed out.": "Olá, {name}. Todos os navegadores que entraram com a senha antiga serão desconectados.",
  "And again": "Repita a senha",
  "the two passwords are not the same": "as duas senhas não são iguais",

  // confirming an address
  "It was used already, or it has expired. A new one is a click away, from your workspaces page.":
    "Ele já foi usado, ou expirou. Um novo está a um clique, na página dos seus espaços de trabalho.",
  "one more step": "só mais um passo",
  "Is this address yours?": "Este endereço é seu?",
  "Confirm it, and this server knows where to reach you if the password is ever lost.":
    "Confirme, e este servidor saberá onde encontrar você se um dia a senha se perder.",
  "Yes, confirm it": "Sim, confirmar",

  // an invite
  "No room yet": "Ainda não há lugar",
  "{workspace} is full. Your invite still stands: ask {person} to make room, then open this link again.":
    "Não há mais lugar em {workspace}. Seu convite continua valendo: peça a {person} para liberar um lugar, depois abra este link de novo.",
  "This door is closed": "Esta porta está fechada",
  "The invite was used, revoked, or has expired. Ask whoever sent it for a new one.":
    "O convite foi usado, revogado, ou expirou. Peça um novo a quem o enviou.",
  "{person} invites you to": "{person} convida você para",
  "You would join as {role}, and see the rooms you are let into.": "Você entraria como {role}, e veria as salas em que deixarem você entrar.",
  "You would join as {role}.": "Você entraria como {role}.",
  "Walk in as {name}": "Entrar como {name}",
  "I have one": "Já tenho uma",

  // the list of workspaces
  "Address confirmed.": "Endereço confirmado.",
  "Confirm your address.": "Confirme seu endereço.",
  "A letter went to {email} with a link: it is how you get back in if the password is lost, and it is asked before you open a workspace.":
    "Um e-mail com um link foi enviado para {email}: é por ele que você volta a entrar se perder a senha, e a confirmação é pedida antes de você abrir um espaço de trabalho.",
  "A letter went to {email} with a link: it is how you get back in if the password is lost.":
    "Um e-mail com um link foi enviado para {email}: é por ele que você volta a entrar se perder a senha.",
  "Sent again: look in the spam folder too.": "Enviado de novo: olhe também na pasta de spam.",
  "Send it again": "Enviar de novo",
  "wrong address?": "endereço errado?",
  "You are not in a workspace yet.": "Você ainda não faz parte de nenhum espaço de trabalho.",
  "Open one below, or follow an invite link somebody sent you.": "Abra um abaixo, ou siga um link de convite que alguém enviou a você.",
  "Follow an invite link somebody sent you.": "Siga um link de convite que alguém enviou a você.",
  "Open a new one": "Abrir um novo",
  "A workspace is a square of your own: you own it, you invite who walks in, and you can take it with you or close it.":
    "Um espaço de trabalho é uma praça só sua: ela pertence a você, é você quem convida quem entra, e você pode levá-la com você ou fechá-la.",
  Address: "Endereço",
  "2 to 39 characters: letters, digits and dashes": "De 2 a 39 caracteres: letras, dígitos e hifens",
  Open: "Abrir",
  "Opening a workspace: {why}.": "Abrir um espaço de trabalho: {why}.",
  "the letter could not be sent": "não foi possível enviar o e-mail",
  "could not create the workspace": "não foi possível criar o espaço de trabalho",

  // the page nobody finds, and the one that broke
  "No such street": "Essa rua não existe",
  "This address leads nowhere on the square. It may have been a room that closed, or a link somebody mistyped.":
    "Este endereço não leva a lugar nenhum da praça. Talvez fosse uma sala que fechou, ou um link que alguém escreveu errado.",
  "The bell cracked": "O sino rachou",
  "Something failed on our side while answering. Nothing you wrote was lost by reloading; try again in a moment.":
    "Algo falhou do nosso lado na hora de responder. Recarregar a página não faz perder nada do que você escreveu; tente de novo daqui a pouco.",

  // you: the face and the name
  "Your face": "Seu rosto",
  "uploading…": "enviando…",
  "Change the picture": "Trocar a imagem",
  "Upload a picture": "Enviar uma imagem",
  "remove it": "remover",
  "A png, jpeg, webp or gif up to 4 MB. Without one you keep your maiolica tile.":
    "Um png, jpeg, webp ou gif de até 4 MB. Sem imagem, você fica com seu azulejo de maiólica.",
  "a picture may weigh up to 4 MB": "uma imagem pode pesar até 4 MB",
  "that picture could not be saved": "não foi possível salvar essa imagem",
  "How people see you": "Como as pessoas veem você",
  Status: "Status",
  "Pick a status emoji": "Escolher um emoji para o status",
  "At lunch, back at three": "No almoço, volto às três",
  "Status text": "Texto do status",
  clear: "limpar",
  "It stays": "Fica",
  "until you change it": "até você mudar",
  "for half an hour": "por meia hora",
  "for an hour": "por uma hora",
  "for four hours": "por quatro horas",
  "for a day": "por um dia",
  "for a week": "por uma semana",
  "this one ends by itself": "este termina sozinho",
  "About you": "Sobre você",
  "What you do, where you are, what to ask you about": "O que você faz, onde está, o que podem perguntar a você",
  "Your username is @{username}. It is how people mention you, and it does not change.":
    "Seu nome de usuário é @{username}. É assim que as pessoas mencionam você, e ele não muda.",
  "Saved. Everyone sees it now.": "Salvo. Agora todos veem.",
  Save: "Salvar",
  "Saved.": "Salvo.",

  // you: the address and the password
  "Email address": "Endereço de e-mail",
  confirmed: "confirmado",
  "not confirmed": "não confirmado",
  "Nobody in your workspaces sees it.": "Ninguém nos seus espaços de trabalho vê esse endereço.",
  "It is where a password reset goes.": "É para lá que vai a redefinição de senha.",
  "This server sends no mail: it is how whoever runs it knows the account is yours.":
    "Este servidor não envia e-mails: o endereço serve para quem cuida dele saber que a conta é sua.",
  "Send the confirmation again": "Enviar a confirmação de novo",
  "Sent. Look in the spam folder too.": "Enviada. Olhe também na pasta de spam.",
  "Change it": "Mudar",
  "New address": "Novo endereço",
  "Change the address": "Mudar o endereço",
  "Changed. A letter went to the new address to confirm it.": "Alterado. Um e-mail foi enviado ao novo endereço para confirmá-lo.",
  "Changed.": "Alterado.",
  "Current password": "Senha atual",
  "New password, again": "Nova senha, de novo",
  "Changed. Every other browser was signed out.": "Alterada. Todos os outros navegadores foram desconectados.",
  "the two new passwords are not the same": "as duas senhas novas não são iguais",

  // you: this browser, and the others
  "This browser, and the others": "Este navegador, e os outros",
  Notifications: "Notificações",
  "When somebody mentions you or writes to you face to face and you are not looking: with a tab in the background, and with every tab closed, on this device. What is sent is sealed for this browser alone.":
    "Quando alguém menciona você ou escreve para você numa conversa e você não está olhando: com uma aba em segundo plano, e também com todas as abas fechadas, neste dispositivo. O que é enviado vai cifrado só para este navegador.",
  "this browser has no notifications": "este navegador não tem notificações",
  "the browser said no: allow notifications for this site to switch them on": "o navegador disse não: permita as notificações deste site para ativá-las",
  "On while a tab is open. With every tab closed: {why}.": "Ativas enquanto houver uma aba aberta. Com todas as abas fechadas: {why}.",
  "this browser cannot be reached while it is closed": "não dá para alcançar este navegador enquanto ele está fechado",
  "this server cannot reach closed browsers right now": "no momento, este servidor não consegue alcançar navegadores fechados",
  "the browser did not let itself be subscribed": "o navegador não aceitou a inscrição",
  "A letter when you are away": "Um e-mail quando você não está",
  "When somebody mentions you or writes to you and you are not here, an email goes to {email}. One per room every quarter of an hour, at most.":
    "Quando alguém menciona você ou escreve para você e você não está aqui, um e-mail vai para {email}. No máximo um por sala a cada quinze minutos.",
  "When somebody mentions you or writes to you and you are not here. It needs a confirmed address: confirm yours above.":
    "Quando alguém menciona você ou escreve para você e você não está aqui. É preciso um endereço confirmado: confirme o seu acima.",
  "A letter a day about what waits": "Um e-mail por dia sobre o que está à sua espera",
  "Once a day at most, and only when something is unread: how much, in which rooms, and the way there. Nothing of what was said is in the letter.":
    "No máximo uma vez por dia, e só quando há algo por ler: quanto, em quais salas, e o caminho até lá. Nada do que foi dito vai no e-mail.",
  "Once a day at most, when something is unread. It needs a confirmed address: confirm yours above.":
    "No máximo uma vez por dia, quando há algo por ler. É preciso um endereço confirmado: confirme o seu acima.",
  "Not to be rung": "Não perturbar",
  "Between these hours, every day, nothing rings and no letter is written: what is said is still counted and waits for you. The hours are read on the clock of the place you name.":
    "Entre estas horas, todos os dias, nada toca e nenhum e-mail é enviado: o que for dito continua sendo contado e fica à sua espera. As horas valem pelo relógio do lugar que você indicar.",
  From: "De",
  To: "Até",
  "Where you are": "Onde você está",
  "And right now": "E agora",
  "ring again": "voltar a tocar",
  "ring as usual": "tocar como sempre",
  "quiet for an hour": "silêncio por uma hora",
  "quiet for two hours": "silêncio por duas horas",
  "quiet for eight hours": "silêncio por oito horas",
  "quiet for a day": "silêncio por um dia",
  "You asked for quiet, and it is on now.": "Você pediu silêncio, e ele está valendo agora.",
  "The language piazza speaks to you in. What people write is theirs, in theirs.":
    "A língua em que piazza fala com você. O que as pessoas escrevem é delas, na língua delas.",
  "as your browser asks": "a que seu navegador pede",
  "The hour of the square": "A hora da praça",
  "It follows the clock on your wall, unless you would rather it always be one hour.":
    "Ela acompanha o relógio da sua parede, a menos que você prefira que seja sempre a mesma hora.",
  "Signed in somewhere you should not be?": "Deixou a conta aberta onde não devia?",
  "Sign every other browser out. This one stays.": "Desconecte todos os outros navegadores. Este continua.",
  "Done. Only this browser is signed in.": "Pronto. Só este navegador continua conectado.",
  "Sign the others out": "Desconectar os outros",

  // you: the second step, and where you are signed in
  "A second step at sign-in": "Uma segunda etapa ao entrar",
  "It is on. These ten codes are for the day the phone is not with you: each signs you in once, in place of the app's digits. Keep them somewhere that is not this computer. They are shown now and never again.":
    "Está ativa. Estes dez códigos são para o dia em que o telefone não estiver com você: cada um vale uma entrada, no lugar dos dígitos do app. Guarde-os em algum lugar que não seja este computador. Eles aparecem agora e nunca mais.",
  "Recovery codes": "Códigos de recuperação",
  "I have kept them": "Já guardei",
  "On: after your password, the six digits your authenticator app shows are asked. Turning it off takes your password.":
    "Ativa: depois da senha, são pedidos os seis dígitos que seu app de autenticação mostra. Para desativá-la é preciso a senha.",
  "Turn it off": "Desativar",
  "In your authenticator app, add an account by scanning this code, by {link}, or by typing this key:":
    "No seu app de autenticação, adicione uma conta lendo este código, por {link}, ou escrevendo esta chave:",
  "QR code to scan with your authenticator app": "Código QR para ler com seu app de autenticação",
  "This server asks for it: once it is off, you set it up again before anything else opens.":
    "Este servidor exige a segunda etapa: se você a desativar, terá de configurá-la de novo antes de fazer qualquer outra coisa.",
  "Set up your second step": "Configure sua segunda etapa",
  "This server asks every account for a second step at sign-in. Set yours up to go on: until then, nothing else here opens.":
    "Este servidor pede a todas as contas uma segunda etapa ao entrar. Configure a sua para continuar: até lá, nada mais se abre aqui.",
  "This server asks its admins for a second step at sign-in. Set yours up to go on: until then, nothing else here opens.":
    "Este servidor pede a quem o administra uma segunda etapa ao entrar. Configure a sua para continuar: até lá, nada mais se abre aqui.",
  "this link": "este link",
  "The six digits it shows now": "Os seis dígitos que ele mostra agora",
  "Turn it on": "Ativar",
  "Other browsers you are signed in with will be signed out.": "Os outros navegadores em que você entrou serão desconectados.",
  "Off: your password alone signs you in. With a second step, whoever learns the password still needs your phone. It works with any authenticator app.":
    "Desativada: basta a senha para entrar. Com uma segunda etapa, quem descobrir a senha ainda precisa do seu telefone. Funciona com qualquer app de autenticação.",
  "Set it up": "Configurar",
  "{browser} on {system}": "{browser} em {system}",
  "a browser that does not say": "um navegador que não diz qual é",
  "Where you are signed in": "Onde sua conta está aberta",
  "this one": "este",
  "signed in {when}": "entrada: {when}",
  "last here {when}": "última visita: {when}",
  "yes, sign it out": "sim, desconectar",
  "sign it out": "desconectar",

  // you: your data
  "Your data": "Seus dados",
  "Take a copy": "Leve uma cópia",
  "Your profile, the workspaces you are in and every message you wrote, as one JSON file.":
    "Seu perfil, os espaços de trabalho de que você faz parte e todas as mensagens que escreveu, num único arquivo JSON.",
  Download: "Baixar",
  "Delete your account": "Apagar sua conta",
  'Your account, your profile and your place in every workspace go, and so do the workspaces only you are in. What you said in rooms other people still read stays, signed "deleted user". There is no undo.':
    "Sua conta, seu perfil e seu lugar em cada espaço de trabalho vão embora, e também os espaços de trabalho em que só você está. O que você disse em salas que outras pessoas ainda leem fica, assinado “deleted user”. Não há como desfazer.",
  "I want to delete it": "Quero apagá-la",
  'Type "delete" to confirm': "Escreva “delete” para confirmar",
  'type "delete" to confirm': "escreva “delete” para confirmar",
  "Delete my account for good": "Apagar minha conta para sempre",

  // the instance's admin page
  "this instance": "esta instância",
  people: "pessoas",
  workspaces: "espaços de trabalho",
  messages: "mensagens",
  files: "arquivos",
  "Accounts: {state}": "Criação de contas: {state}",
  "anybody may create one": "aberta a qualquer pessoa",
  "by invite link only": "só por link de convite",
  closed: "fechada",
  "Mail: {state}": "Envio de e-mails: {state}",
  on: "ativo",
  "off - resets are handed over as links, from this page": "desativado - as redefinições são entregues como links, a partir desta página",
  "Attempt limits: {state}": "Limite de tentativas: {state}",
  "off - switch RATE_LIMITS back on before anybody else can reach this server":
    "desativado - reative RATE_LIMITS antes que mais alguém tenha acesso a este servidor",
  "Suspended accounts: {n}": "Contas suspensas: {n}",
  "Second step at sign-in: {state}": "Segunda etapa ao entrar: {state}",
  "asked of every account": "pedida a todas as contas",
  "asked of instance admins": "pedida a quem administra a instância",
  "each account decides for itself": "cada conta decide por si",
  "accounts without one: {n}": "contas sem ela: {n}",
  "After {sso}: {state}": "Depois da entrada com {sso}: {state}",
  "piazza asks for its own second step too": "piazza também pede uma segunda etapa própria",
  "the second step is left to the sign-in service: piazza asks for none":
    "a segunda etapa fica com o serviço de autenticação: piazza não pede nenhuma",
  "A reset link for @{username}.": "Um link de redefinição para @{username}.",
  "Hand it over yourself: it works once, for a day, and whoever holds it sets the password.":
    "A entrega é com você: ele funciona uma única vez, vale por um dia, e quem o tiver em mãos define a senha.",
  "Reset link": "Link de redefinição",
  "What to look at": "O que ver",
  People: "Pessoas",
  "What was done": "O que foi feito",
  "Nothing earlier.": "Nada mais antigo.",
  "Nothing has been done from this page yet.": "Ainda não foi feito nada a partir desta página.",
  "What admins did from this page, newest first. Actions are recorded, never what anybody said.":
    "O que os administradores fizeram a partir desta página, do mais recente ao mais antigo. Ficam registradas as ações, nunca o que alguém disse.",
  Earlier: "Anteriores",
  "A name, a username or an address": "Um nome, um nome de usuário ou um endereço",
  "A name or an address": "Um nome ou um endereço",
  Find: "Pesquisar",
  "Nothing by that name.": "Nada com esse nome.",
  "{shown} earlier, of {total}.": "{shown} anteriores, de {total}.",
  "The latest {shown} of {total}.": "{shown} mais recentes, de {total}.",
  "{total} in all.": "{total} ao todo.",
  "(you)": "(você)",
  suspended: "conta suspensa",
  "(not confirmed)": "(não confirmado)",
  "since {when}": "desde {when}",
  "1 workspace": "1 espaço de trabalho",
  "{n} workspaces": "{n} espaços de trabalho",
  "1 message": "1 mensagem",
  "{n} messages": "{n} mensagens",
  "reset link": "link de redefinição",
  "yes, remove admin": "sim, tirar a administração",
  "yes, make admin": "sim, tornar administrador",
  "remove admin": "tirar a administração",
  "make admin": "tornar administrador",
  "let back in": "readmitir",
  "yes, suspend": "sim, suspender",
  suspend: "suspender",
  "yes: they lost the phone and the codes": "sim: a pessoa perdeu o telefone e os códigos",
  "second step off": "desativar a segunda etapa",
  "yes, delete the account": "sim, apagar a conta",
  delete: "apagar",
  "owned by {owners}": "pertence a {owners}",
  "owned by nobody": "sem proprietário",
  "{n} people": "pessoas: {n}",
  "{size} of files": "{size} em arquivos",
  "last word {when}": "última mensagem: {when}",
  "silent so far": "em silêncio até agora",
  "yes, delete it and its files": "sim, apagar com seus arquivos",
  "Suspended: signed out everywhere, and kept out.": "Conta suspensa: desconectada em toda parte, e mantida do lado de fora.",
  "Let back in.": "Conta readmitida.",
  "They are an instance admin now.": "Agora a conta administra a instância.",
  "No longer an instance admin.": "A conta já não administra a instância.",
  "Their second step is off: the password alone signs them in, until they set it up again.":
    "A segunda etapa desta conta está desativada: basta a senha para entrar, até que seja configurada de novo.",
  "Account deleted.": "Conta apagada.",
  "Workspace deleted, with its rooms and files.": "Espaço de trabalho apagado, com suas salas e arquivos.",

  // a guest's invite, with a last day
  "You would join as {role} until {date}, and see the rooms you are let into.": "Você entraria como {role} até {date}, e veria as salas em que for colocado.",
};

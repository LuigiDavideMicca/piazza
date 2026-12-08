// Portuguese: the sections of the sidebar, drafts that follow a person to their other devices, and the statistics of a workspace
export const more: Record<string, string> = {
  // refusals
  "a section's name is 1 to 40 characters": "o nome de uma seção tem de 1 a 40 caracteres",
  "up to 50 sections in a workspace": "no máximo 50 seções por espaço de trabalho",
  "you have a section by that name already": "você já tem uma seção com esse nome",
  "could not read your sections": "não foi possível ler suas seções",
  "no such section": "essa seção não existe",
  "could not read the draft": "não foi possível ler o rascunho",
  "could not save the draft": "não foi possível salvar o rascunho",
  "you keep your drafts on this device only: Settings says so": "seus rascunhos ficam só neste dispositivo: foi o que você escolheu nas Configurações",
  "thread must be a number": "o tópico deve ser um número",
  "the message answered is not in this room": "a mensagem respondida não está nesta sala",
  "could not read the statistics": "não foi possível ler as estatísticas",
  '"day" or "week"': '"day" ou "week"',
  '"periods" or "rooms"': '"periods" ou "rooms"',
  "a day written as 2026-12-31": "um dia escrito como 2026-12-31",
  "a range of up to two years, its first day before its last": "um intervalo de até dois anos, com o primeiro dia antes do último",

  // the sections of the sidebar
  "Name of the section": "Nome da seção",
  "Options of the section {section}": "Opções da seção {section}",
  "Move up": "Mover para cima",
  "Move down": "Mover para baixo",
  "yes, delete it: its rooms go back where they were": "sim, excluir: as salas voltam para onde estavam",
  "Delete the section": "Excluir a seção",
  "Drag a room here, or move it from its header.": "Arraste uma sala para cá, ou mova-a pelo cabeçalho dela.",
  "Move a room here from its header.": "Mova uma sala para cá pelo cabeçalho dela.",
  "Name of the new section": "Nome da nova seção",
  "New section": "Nova seção",
  "Clients, Team…": "Clientes, Equipe…",
  Cancel: "Cancelar",
  "The section of your sidebar {room} is in": "A seção da sua barra lateral em que {room} está",
  "in no section": "em nenhuma seção",

  // drafts
  "Keep drafts on this device only": "Guardar rascunhos só neste dispositivo",
  "What you start writing stays in the browser you write it in, and nowhere else. Another device does not see it.":
    "O que você começa a escrever fica no navegador em que você escreve, e em nenhum outro lugar. Outros dispositivos não veem.",
  "What you start writing is kept for you on this server, so that you can finish it on another device. Only you can read it; it goes when you send it, and after {n} days untouched.":
    "O que você começa a escrever fica guardado para você neste servidor, para que possa terminar em outro dispositivo. Só você pode ler; é apagado quando você envia, ou depois de {n} dias sem alterações.",
  "Your profile, the workspaces you are in, every message you wrote, the sections of your sidebar and your drafts, as one JSON file.":
    "Seu perfil, os espaços de trabalho em que você está, cada mensagem que escreveu, as seções da sua barra lateral e seus rascunhos, em um único arquivo JSON.",

  // statistics
  Statistics: "Estatísticas",
  "How {workspace} is used, in counts: what was written and sent, by how many people, and how it grows.":
    "Como {workspace} é usado, em números: o que foi escrito e enviado, por quantas pessoas, e como cresce.",
  "{title}: {last} at the end of the range, at most {most}.": "{title}: {last} no fim do intervalo, no máximo {most}.",
  "{title}: {sum} over {n} periods, at most {most} in one.": "{title}: {sum} em {n} períodos, no máximo {most} em um.",
  "fewer than {n}": "menos de {n}",
  "Dashed: fewer than {n}, held back so that nobody can be picked out.": "Tracejado: menos de {n}, ocultado para que ninguém possa ser identificado.",
  "30 days": "30 dias",
  "90 days": "90 dias",
  "A year": "Um ano",
  Accounts: "Contas",
  "People who wrote": "Pessoas que escreveram",
  "each person once, in however many workspaces": "cada pessoa contada uma só vez, em quantos espaços de trabalho estiver",
  "Files sent": "Arquivos enviados",
  "Size of all files sent": "Tamanho de todos os arquivos enviados",
  "Voice messages": "Mensagens de voz",
  Calls: "Chamadas",
  By: "Por",
  day: "dia",
  week: "semana",
  "Counts only: nobody's own messages, no list of who wrote most, nothing that was said. Where fewer than {n} people wrote in a room on a day, nothing of what happened there is shown, and it is left out of every total. Days are in UTC, and counted every hour.":
    "Só contagens: nenhuma mensagem de ninguém, nenhuma lista de quem escreve mais, nada do que foi dito. Onde menos de {n} pessoas escreveram em uma sala em um dia, nada do que aconteceu ali é mostrado, e fica fora de todos os totais. Os dias seguem o UTC, e a contagem é atualizada a cada hora.",
  "Nothing counted in this range yet. The first count is made within an hour of the start.": "Ainda nada contado neste intervalo. A primeira contagem é feita até uma hora depois da inicialização.",
  "The same numbers as a table": "Os mesmos números em uma tabela",
  "By {period}": "Por {period}",
  "Week of": "Semana de",
  Day: "Dia",
  "New accounts": "Contas novas",
  Joined: "Entraram",
  "By workspace": "Por espaço de trabalho",
  "By room": "Por sala",
  "The workspaces where something was written in the range, the busiest first.": "Os espaços de trabalho onde algo foi escrito no intervalo, os mais ativos primeiro.",
  "Public rooms by name. Private rooms are counted together, and so are conversations: none of them is named here.":
    "As salas públicas pelo nome. As salas privadas são contadas juntas, e as conversas também: nenhuma delas é nomeada aqui.",
  "Nothing was written in the range.": "Nada foi escrito no intervalo.",
  "a room since deleted": "uma sala já excluída",
  "Private rooms, together": "Salas privadas, juntas",
  "Conversations, together": "Conversas, juntas",
  "Download as CSV": "Baixar como CSV",
  "The workspaces as CSV": "Os espaços de trabalho como CSV",
  "The rooms as CSV": "As salas como CSV",

  // the privacy page
  "Your drafts": "Seus rascunhos",
  "{label}: what you have started writing in a room or a thread and not sent yet, so that you can finish it on another device: words only, never a file. Only you can read it. It goes when you send it, when you can no longer read the room, and after {n} days untouched. If you choose in your settings to keep drafts on your device only, it never reaches this server.":
    "{label}: o que você começou a escrever em uma sala ou em um tópico e ainda não enviou, para que possa terminar em outro dispositivo: só texto, nunca um arquivo. Só você pode ler. É apagado quando você envia, quando você deixa de ter acesso à sala ou depois de {n} dias sem alterações. Se nas configurações você escolher guardar os rascunhos só no seu dispositivo, ele nunca chega a este servidor.",
  "How you arranged your sidebar": "Como você organizou sua barra lateral",
  "{label}: the sections you made of it and the rooms in each. Only you see them, and they are in your copy of your data.":
    "{label}: as seções que você criou nela e as salas de cada uma. Só você as vê, e elas estão na sua cópia dos seus dados.",
  "A copy of a draft is kept on this server too, for your other devices, unless you choose otherwise in your settings; signing out forgets the drafts this browser kept.":
    "Uma cópia de cada rascunho também fica neste servidor, para seus outros dispositivos, a menos que você escolha outra coisa nas configurações; ao sair da conta, este navegador esquece os rascunhos que tinha guardado.",
  "A workspace's owners and admins see statistics of it, which are counts: messages, files, calls and members by day or week, and by public room. They never say who wrote what or how much any one person wrote, and a count among fewer than {n} people is held back, and left out of every total.":
    "Os proprietários e administradores de um espaço de trabalho veem as estatísticas dele, que são contagens: mensagens, arquivos, chamadas e membros por dia ou por semana, e por sala pública. Elas nunca dizem quem escreveu o quê nem quanto uma pessoa escreveu, e uma contagem entre menos de {n} pessoas fica oculta e fora de todos os totais.",

  // the security log
  "downloaded the statistics": "baixou as estatísticas",
};

// Russian: the sections of the sidebar, drafts that follow a person to their other devices, and the statistics of a workspace
export const more: Record<string, string> = {
  // refusals
  "a section's name is 1 to 40 characters": "название раздела — от 1 до 40 символов",
  "up to 50 sections in a workspace": "не больше 50 разделов в пространстве",
  "you have a section by that name already": "у вас уже есть раздел с таким названием",
  "could not read your sections": "не удалось прочитать ваши разделы",
  "no such section": "такого раздела нет",
  "could not read the draft": "не удалось прочитать черновик",
  "could not save the draft": "не удалось сохранить черновик",
  "you keep your drafts on this device only: Settings says so": "вы храните черновики только на этом устройстве: так указано в Настройках",
  "thread must be a number": "ветка должна быть числом",
  "the message answered is not in this room": "сообщения, на которое вы отвечаете, нет в этой комнате",
  "could not read the statistics": "не удалось прочитать статистику",
  '"day" or "week"': '"day" или "week"',
  '"periods" or "rooms"': '"periods" или "rooms"',
  "a day written as 2026-12-31": "день в формате 2026-12-31",
  "a range of up to two years, its first day before its last": "промежуток не длиннее двух лет, первый день раньше последнего",

  // the sections of the sidebar
  "Name of the section": "Название раздела",
  "Options of the section {section}": "Действия с разделом {section}",
  "Move up": "Переместить выше",
  "Move down": "Переместить ниже",
  "yes, delete it: its rooms go back where they were": "да, удалить: его комнаты вернутся на прежние места",
  "Delete the section": "Удалить раздел",
  "Drag a room here, or move it from its header.": "Перетащите сюда комнату или переместите её через заголовок комнаты.",
  "Move a room here from its header.": "Переместите сюда комнату через её заголовок.",
  "Name of the new section": "Название нового раздела",
  "New section": "Новый раздел",
  "Clients, Team…": "Клиенты, Команда…",
  Cancel: "Отмена",
  "The section of your sidebar {room} is in": "Раздел боковой панели, в котором находится {room}",
  "in no section": "без раздела",

  // drafts
  "Keep drafts on this device only": "Хранить черновики только на этом устройстве",
  "What you start writing stays in the browser you write it in, and nowhere else. Another device does not see it.":
    "То, что вы начали писать, остаётся в браузере, где вы это пишете, и больше нигде. На других устройствах этого не видно.",
  "What you start writing is kept for you on this server, so that you can finish it on another device. Only you can read it; it goes when you send it, and after {n} days untouched.":
    "То, что вы начали писать, хранится для вас на этом сервере, чтобы вы могли закончить на другом устройстве. Прочитать это можете только вы; черновик исчезает, когда вы его отправляете, а также после {n} дн. без изменений.",
  "Your profile, the workspaces you are in, every message you wrote, the sections of your sidebar and your drafts, as one JSON file.":
    "Ваш профиль, пространства, в которых вы состоите, все ваши сообщения, разделы боковой панели и черновики — одним файлом JSON.",

  // statistics
  Statistics: "Статистика",
  "How {workspace} is used, in counts: what was written and sent, by how many people, and how it grows.":
    "Как используется {workspace}, в цифрах: что написано и отправлено, сколькими людьми и как оно растёт.",
  "{title}: {last} at the end of the range, at most {most}.": "{title}: {last} в конце периода, максимум — {most}.",
  "{title}: {sum} over {n} periods, at most {most} in one.": "{title}: всего {sum}, периодов: {n}, максимум за один — {most}.",
  "fewer than {n}": "меньше {n}",
  "Dashed: fewer than {n}, held back so that nobody can be picked out.": "Пунктир: меньше {n} — скрыто, чтобы никого нельзя было вычислить.",
  "30 days": "30 дней",
  "90 days": "90 дней",
  "A year": "Год",
  Accounts: "Учётные записи",
  "People who wrote": "Авторы сообщений",
  "each person once, in however many workspaces": "каждый человек один раз, в скольких бы пространствах он ни был",
  "Files sent": "Отправленные файлы",
  "Size of all files sent": "Размер всех отправленных файлов",
  "Voice messages": "Голосовые сообщения",
  Calls: "Звонки",
  By: "По",
  day: "дням",
  week: "неделям",
  "Counts only: nobody's own messages, no list of who wrote most, nothing that was said. Where fewer than {n} people wrote in a room on a day, nothing of what happened there is shown, and it is left out of every total. Days are in UTC, and counted every hour.":
    "Только подсчёты: ни одного сообщения, никакого списка самых активных авторов, ничего из сказанного. Если в комнате за день писали меньше {n} человек, ничего из происходившего там не показывается и не входит ни в один итог. Дни считаются по UTC, подсчёт обновляется каждый час.",
  "Nothing counted in this range yet. The first count is made within an hour of the start.": "В этом промежутке пока ничего не подсчитано. Первый подсчёт делается в течение часа после запуска.",
  "The same numbers as a table": "Те же цифры таблицей",
  "By {period}": "По {period}",
  "Week of": "Неделя с",
  Day: "День",
  "New accounts": "Новые учётные записи",
  Joined: "Присоединились",
  "By workspace": "По пространствам",
  "By room": "По комнатам",
  "The workspaces where something was written in the range, the busiest first.": "Пространства, где что-то писали в этом промежутке, сначала самые активные.",
  "Public rooms by name. Private rooms are counted together, and so are conversations: none of them is named here.":
    "Открытые комнаты — по названию. Закрытые комнаты считаются вместе, как и личная переписка: ничьи названия здесь не показываются.",
  "Nothing was written in the range.": "В этом промежутке ничего не писали.",
  "a room since deleted": "уже удалённая комната",
  "Private rooms, together": "Закрытые комнаты, вместе",
  "Conversations, together": "Личная переписка, вместе",
  "Download as CSV": "Скачать в CSV",
  "The workspaces as CSV": "Пространства в CSV",
  "The rooms as CSV": "Комнаты в CSV",

  // the privacy page
  "Your drafts": "Ваши черновики",
  "{label}: what you have started writing in a room or a thread and not sent yet, so that you can finish it on another device: words only, never a file. Only you can read it. It goes when you send it, when you can no longer read the room, and after {n} days untouched. If you choose in your settings to keep drafts on your device only, it never reaches this server.":
    "{label}: то, что вы начали писать в комнате или ветке и ещё не отправили, — чтобы вы могли закончить на другом устройстве. Только текст, никогда не файлы. Прочитать это можете только вы. Черновик удаляется, когда вы его отправляете, когда вы теряете доступ к комнате, а также после {n} дн. без изменений. Если в настройках выбрано хранить черновики только на вашем устройстве, на этот сервер он не попадает вовсе.",
  "How you arranged your sidebar": "Как вы устроили боковую панель",
  "{label}: the sections you made of it and the rooms in each. Only you see them, and they are in your copy of your data.":
    "{label}: созданные вами разделы и комнаты в каждом. Их видите только вы, и они есть в копии ваших данных.",
  "A copy of a draft is kept on this server too, for your other devices, unless you choose otherwise in your settings; signing out forgets the drafts this browser kept.":
    "Копия черновика хранится и на этом сервере, для других ваших устройств, если в настройках вы не выбрали иначе; при выходе из аккаунта этот браузер забывает сохранённые в нём черновики.",
  "A workspace's owners and admins see statistics of it, which are counts: messages, files, calls and members by day or week, and by public room. They never say who wrote what or how much any one person wrote, and a count among fewer than {n} people is held back, and left out of every total.":
    "Владельцы и администраторы пространства видят его статистику — только подсчёты: сообщения, файлы, звонки и участники по дням или неделям и по открытым комнатам. Из неё никогда не видно, кто что написал и сколько написал отдельный человек, а подсчёт, в который вошло меньше {n} человек, скрывается и не входит ни в один итог.",

  // the security log
  "downloaded the statistics": "скачивает статистику",
};

// Russian: talking aloud - a call in a room, its stage and what it says when something goes wrong
export const voice: Record<string, string> = {
  "Show the call": "Показать звонок",
  "Join the call": "Присоединиться к звонку",
  "Start a call": "Начать звонок",
  "Talk aloud: call {name}": "Голосовой звонок: {name}",
  "Talk aloud: start a call in this room": "Голосовой звонок: начать звонок в этой комнате",
  "A call is on here": "Здесь идёт звонок",
  "1 in the call": "в звонке: 1",
  "{n} in the call": "в звонке: {n}",
  "It is full: {n} people at most.": "Мест нет: в звонке не больше {n} человек.",
  "Started a call. It is on now.": "Начат звонок. Он идёт прямо сейчас.",
  "Started a call that nobody joined.": "Начат звонок, к которому никто не присоединился.",
  "Started a call. It lasted {time}, with up to {n} people.": "Начат звонок. Он длился {time}, в нём было до {n} человек.",
  "{name}'s screen": "Экран: {name}",
  "muted": "микрофон выключен",
  "connecting…": "соединяемся…",
  "reconnecting…": "восстанавливаем связь…",
  "could not connect": "не удалось соединиться",
  "What you are sending": "Что вы передаёте",
  "Your microphone is on": "Ваш микрофон включён",
  "You are muted": "Ваш микрофон выключен",
  "Your camera is on": "Ваша камера включена",
  "You are sharing your screen": "Вы показываете свой экран",
  "Microphone and camera": "Микрофон и камера",
  "Microphone": "Микрофон",
  "the browser's choice": "по выбору браузера",
  "Camera": "Камера",
  "Sound and picture go from browser to browser, encrypted between them. The server does not receive them, and nothing is recorded.":
    "Звук и изображение идут от браузера к браузеру и зашифрованы между ними. Сервер их не получает, и ничего не записывается.",
  "A call holds up to {n} people: every browser sends to every other. A larger call needs a media server, which this piazza does not have.":
    "В звонке помещается до {n} человек: каждый браузер передаёт данные всем остальным. Чтобы собрать больше людей, нужен медиасервер, а у этой piazza его нет.",
  "Mute your microphone": "Выключить микрофон",
  "Unmute your microphone": "Включить микрофон",
  "Turn your camera off": "Выключить камеру",
  "Turn your camera on": "Включить камеру",
  "Stop sharing your screen": "Перестать показывать экран",
  "Share your screen": "Показать свой экран",
  "Leave the call": "Выйти из звонка",
  "Talking aloud": "Разговор вслух",
  "Make the call small": "Свернуть звонок",
  "Joining the call…": "Присоединяемся к звонку…",
  "Waiting for an answer…": "Ждём ответа…",
  "Nobody else is here yet. Whoever reads the room can join.":
    "Больше здесь пока никого нет. Присоединиться может любой, у кого есть доступ к этой комнате.",
  "Your browser and theirs could not reach each other. A call goes from browser to browser, and some networks do not let that through.":
    "Ваш браузер и браузер собеседника не смогли связаться друг с другом. Звонок идёт от браузера к браузеру, а некоторые сети такого не пропускают.",
  "This server has no relay for such networks.": "У этого сервера нет ретранслятора для таких сетей.",
  "Open the call": "Открыть звонок",
  "{name} is calling you": "Вам звонит {name}",
  "Not now": "Не сейчас",
  "You are no longer in this room, so you left its call.": "Вас больше нет в этой комнате, поэтому вы вышли и из звонка в ней.",
  "You joined this call from another tab or device.": "Вы присоединились к этому звонку с другой вкладки или другого устройства.",
  "The call was cut off: the server lost it, as happens when it restarts. Start it again.":
    "Звонок оборвался: сервер его потерял, как бывает при перезапуске. Начните его заново.",
  "The browser was not allowed to use the microphone. You can listen, and nobody hears you. Allow the microphone for this site in the browser, then press the microphone button.":
    "Браузеру не разрешили пользоваться микрофоном. Вы можете слушать, но вас никто не слышит. Разрешите в браузере микрофон для этого сайта, затем нажмите кнопку микрофона.",
  "No microphone was found. You can listen, and nobody hears you.": "Микрофон не найден. Вы можете слушать, но вас никто не слышит.",
  "The microphone and the camera need a secure connection (https), which this page does not have. You can listen, and nobody hears you.":
    "Микрофону и камере нужно защищённое соединение (https), а у этой страницы его нет. Вы можете слушать, но вас никто не слышит.",
  "You are already in a call. Leave it first.": "Вы уже в звонке. Сначала выйдите из него.",
  "This browser cannot make calls.": "Этот браузер не умеет звонить.",
  "This call is full: {n} people is the most a call holds here. A larger call needs a media server, which this piazza does not have.":
    "В этом звонке нет мест: здесь в звонке помещается не больше {n} человек. Чтобы собрать больше людей, нужен медиасервер, а у этой piazza его нет.",
  "Could not join the call.": "Не удалось присоединиться к звонку.",
  "The server stopped hearing from this browser, and you left the call.":
    "Сервер перестал получать сигналы от этого браузера, и вы вышли из звонка.",
  "They cannot talk right now.": "Собеседник сейчас не может говорить.",
  "The browser was not allowed to use the camera. Allow it for this site in the browser, then press the camera button.":
    "Браузеру не разрешили пользоваться камерой. Разрешите её в браузере для этого сайта, затем нажмите кнопку камеры.",
  "No camera was found.": "Камера не найдена.",
  "Somebody is already sharing a screen: one at a time.": "Кто-то уже показывает экран: одновременно можно показывать только один.",
  "The screen was not shared.": "Показ экрана не начался.",
  "{label}: who started it, in which room, when it began and ended, and how many people were in it at most. It is kept with the line the call leaves in the room, and deleted with that line. Who else joined is held in memory while the call lasts and is never written down.":
    "{label}: кто его начал, в какой комнате, когда он начался и закончился и сколько человек было в нём самое большее. Это хранится вместе со строкой, которую звонок оставляет в комнате, и удаляется вместе с ней. Сведения о том, кто ещё присоединялся, хранятся в памяти, пока идёт звонок, и никогда никуда не записываются.",
  "That a call took place": "Сам факт звонка",
  "{label} never reaches this server: sound, picture and a shared screen go from browser to browser, encrypted between them (DTLS-SRTP). Nothing is recorded.":
    "{label} никогда не попадает на этот сервер: звук, изображение и показываемый экран идут от браузера к браузеру и зашифрованы между ними (DTLS-SRTP). Ничего не записывается.",
  "What is said and shown in a call": "Сказанное и показанное в звонке",
  "{label}: to connect, the browsers in a call tell each other the network addresses they can be reached at. Those pass through this server, which hands them on and does not keep them, and the browsers of the other people in the call receive them.":
    "{label}: чтобы соединиться, браузеры участников звонка сообщают друг другу сетевые адреса, по которым с ними можно связаться. Адреса проходят через этот сервер, который передаёт их дальше и не хранит, и их получают браузеры остальных участников звонка.",
  "Network addresses in a call": "Сетевые адреса в звонке",
  "When you join a call, your browser asks a STUN server chosen by whoever runs this server which address it is seen at. That server sees your address, and nothing of the call.":
    "Когда вы присоединяетесь к звонку, ваш браузер спрашивает у STUN-сервера, выбранного тем, кто управляет этим сервером, под каким адресом браузер виден. STUN-сервер видит ваш адрес — и ничего из самого звонка.",
  "A call between browsers that cannot reach each other directly goes through a relay (TURN) set up for this server. It sees the addresses of the two browsers and how much passes between them. What passes is encrypted between the browsers: the relay cannot hear or see it.":
    "Звонок между браузерами, которые не могут связаться напрямую, идёт через ретранслятор (TURN), настроенный для этого сервера. Ретранслятор видит адреса обоих браузеров и объём того, что между ними проходит. Всё, что проходит, зашифровано между браузерами: услышать или увидеть это ретранслятор не может.",
  "Take the call": "Ответить",
};
